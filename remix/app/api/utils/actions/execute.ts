import { approvalHash, readApproval, reviewNeeded, type ReviewNeeded } from '../things/contentApproval';
import { askForReview } from '../things/contentReview';
import { isPrivateActivationPage, stableActivationEnsureBatch, stableActivationEnsureKey } from '~/schemas/webpageActivation';
import { contentExecutionHeld, type ContentExecutionHold } from '../things/contentExecutionGate';
import { validateRunInputs } from './actionInputs';
import { browserActionMinimumVersion } from '~/schemas/actionRequestPagination';
import { actionPermissionFail } from './actionPermissions';
import { capabilitySatisfies } from '../capabilities/capabilityContract';
import { usesAppDataFolder, type PreparedBrowserAction } from '~/schemas/browserActions';
import { runLookup } from './lookup';
import { revealUserVaultValue } from '../lopu/userVault';
import { randomUUID } from 'node:crypto';
import { withTimelineMutationContext } from '../timeline/mutationContext';
import { actionTimelineRecorder } from '../timeline/actionOutcome';
import type { ActionTimelineReport } from '../../../timeline/actionOutcome';
import { StorageMutationError } from '../storage/storageCore';

import {
	ACL_ALL,
	ACL_OWNER,
	MAX_ACTION_RUN_ERROR_CHARS,
	MAX_ACTION_RUN_HISTORY,
	MAX_ACTION_RUNS_RETAINED,
	MAX_ACTION_TRACE_ENTRIES,
	actionRunLimits,
	actionStepFailure,
	deriveActionEffects,
	parseActionRef,
	sanitizeActionCrystal,
	type ActionCapabilityEntry,
	type ActionEffects,
	type ActionStep
} from '~/schemas/registry';
import { accountFeatureLimits } from '../subscriptions/accountFeatureLimits';
import { UNLIMITED, exceedsLimit, featureLimitsToWire, isUnlimited, tighterLimit, withinLimit, type FeatureLimits, type LimitValue } from '../subscriptions/featureLimits';
import { freeHeapBytes } from '../serverWorkGuard';
import { HOST_RUN_MS, SERVER_HOLD_MS, WorkGuardError, createWorkGuard, type WorkGuard } from '../../../utils/workGuard';
import { evaluateExpression, type ExpressionContext, type ExpressionLambdaScope } from '~/schemas/actionExpressions';
import { getThingsCollection } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { newThingDoc } from '../messenger/shared';
import {
	ACTION_RESERVED_ID_PREFIX,
	createThing,
	canViewInherited,
	deleteThing,
	ensureOwnedDataThing,
	findTokenReadable,
	fail,
	getThing,
	isFail,
	limitedCredential,
	updateThing,
	type AppWritten,
	type Fail,
	type PublicThing,
	type ThingDoc,
	type Viewer
} from '../things/things';
import { appDataMarks, type AppDataMark } from '../things/appDataMembership';
import { emitSystemNotification } from '../notifications/notifications';
import { RUN_REVIEW_NEEDED, actionProgramHash } from './runScope';
import { idComesFirst } from '../webpages/componentResolutionCore';
import { bindPacks } from './packs/index';
import type { SharedComposition } from './sharedComposition';
import { sharedOperationAllowed } from './sharedCompositionCore';

/** The mark that a projected Thing already carries, for the row that a program returns. */
const markOf = ({ appData, appWritten }: AppDataMark): AppDataMark => ({ ...(appData ? { appData } : {}), ...(appWritten ? { appWritten } : {}) });

// The Action Thing executor — the run-time half of the bounded-execution
// contract (save-time lives in registry.ts sanitizeActionCrystal).
//
// Invariants (PRs/action-thing-v1-design.md):
// - Capabilities only NARROW: every operation delegates to the ordinary
//   things utils as the invoking user, so ACL, quotas, schema validation and
//   storage accounting always apply. An action can never do something its
//   invoker couldn't do by hand.
// - Closed vocabulary: an op that isn't in the sanitized program cannot run,
//   and authored programs have no arbitrary fetch, env access or raw Mongo
//   writes. Registered lookup adapters alone can use owner-scoped Vault
//   credentials for a fixed provider destination.
// - One shared budget per root invocation: deadline, operation count, depth,
//   child-action count, and (v2) expression evaluations. actions.invoke and
//   each recurse with the SAME budget object, so A→B→A terminates by
//   construction (and direct cycles are refused with a clear error before the
//   budget even drains).
// - v2 compute: step values may hold `{ ttExpr: [fn, ...args] }` expressions
//   over the closed catalogue in schemas/actionExpressions.ts (math, logic,
//   text, list, object, date, random, and the domain packs bound in
//   ./packs). Expressions are pure: they read refs and return values, never
//   touch the database, and are bounded by a per-run node budget. Pack calls
//   count as operations because they are the only non-trivial CPU.
// - Every run lands one protected action-run thing (targetId = the action),
//   owner-private, storageClass 'control' like the CI event family —
//   operational telemetry with hard size caps, not billable content. Because
//   'control' also means "outside the storage ledger", the trail is bounded by
//   COUNT as well as by bytes: writeRunRecord keeps the newest
//   MAX_ACTION_RUNS_RETAINED per (owner, action). That prune only fires during
//   a run OF THAT ACTION, so the other end of the lifecycle is the delete
//   cascade — action-run rides CASCADE_CHILD_THINGTIME, so deleting an action
//   takes its trail with it instead of stranding unaccounted records that
//   nothing would prune again (and that the owner could never remove, the kind
//   being protected). The cascade can only take the trail it can SEE, and this
//   record is written when the run ENDS, so writeRunRecord closes its own half:
//   a record whose action went away mid-run deletes itself.

export type ActionRunTraceEntry = {
	step: string;
	op: string;
	ms: number;
	target?: string;
	note?: string;
	/** The step only read, although its kind can also write. */
	reads?: true;
};

// Trusted server-side policy only. No HTTP request can supply these hooks.
export type ActionOperationPolicy = {
  step: (operation: string) => Promise<void>;
  create: (schemaId: string, values: Record<string, unknown>, step: string) => Promise<{ acl: string[]; shareId?: string; crystal?: Record<string, unknown>; folderId?: string | null; appWritten?: AppWritten }>;
  access: (id: string, operation: 'read' | 'update' | 'delete') => Promise<void>;
  /** A returned revision becomes the write's precondition. */
  update: (id: string, values: Record<string, unknown>, current: ActionTarget) => Promise<{ expectedUpdatedAt: string; appWritten?: AppWritten } | void>;
  /** Returned clauses join the query before sort, skip and limit. `fields` are the crystal fields it filters or sorts by. `folderId` is a folder chosen at run time, not one written in the program. */
  search: (schema: unknown, scope: unknown, fields: string[], folderId?: string) => Promise<Record<string, unknown>[] | void>;
  /** Cuts a target to what the program may read, before any later step sees it. */
  project?: (target: ActionTarget, written?: Record<string, unknown>) => Record<string, unknown>;
};
export type ActionTarget = { id: string; crystal: unknown; folderId?: string | null; updatedAt?: string };

/** One run with the owner's authority, requested by another person
 * (delegatedRun.ts). Data operations belong to the owner; `visitor` is only
 * named: in `$viewer`, in History and on the owner's run record. */
export type DelegatedRunContext = { actionId: string; program: string; visitor: { id: string; username: string | null }; /** A page opened; nobody pressed anything. */ load?: true };

/** The app this run was started from (appDataRun.ts), worked out by the server
 * from the opened page. No request field can supply a folder. */
export type AppRunContext = {
	/** The runner's own data folder for that app, made on first use. */
	folder: () => Promise<Fail | { ok: true; folderId: string }>;
	/** Keeps every data step of an Action with `appData` inside that folder. */
	confine: (folderId: string) => ActionOperationPolicy;
	/** Somebody else's Action, as the opened page includes it, and the schemas it names. */
	included?: { action: ThingDoc; references: Map<string, ThingDoc> };
	/** Lets the caller name the run before it starts. */
	runId?: string;
	/** The caller asked for a confined run, so an Action without `appData` is refused. */
	required?: boolean;
};
const APP_PAGE_NEEDED = 'This Action uses your app data folder, so run it from its app’s page while signed in with your full account';

type ActionBudget = {
	app?: AppRunContext & { folderId?: string };
	operationPolicy?: ActionOperationPolicy;
	assertAuthorized?: () => Promise<void>;
	// who `$viewer` names when it is not the account the data operations use
	actor?: DelegatedRunContext['visitor'];
	usedLookup?: boolean;
	deadline: number;
	// null = unlimited: the check is skipped and nothing is counted down.
	opsRemaining: LimitValue;
	maxDepth: LimitValue;
	childActionsRemaining: LimitValue;
	maxResultBytes: LimitValue;
	maxInputBytes: LimitValue;
	tier: FeatureLimits;
	guard: WorkGuard;
	opsUsed: number;
	depthUsed: number;
	childActionsUsed: number;
	trace: ActionRunTraceEntry[];
	children: Map<string, ActionProgram>; // read before the first step (childrenWait)
	/** The person's own Action: they approve each Action that it calls, whoever wrote it. */
	approvedOnly: boolean;
	stack: string[]; // action shareIds currently executing (cycle refusal)
	// delegated run (a ttAction click): every action resolved anywhere in this
	// invocation tree must be one the invoker owns
	ownedOnly: boolean;
	shared?: SharedComposition;
	// expression evaluations left for the whole run (shared like the rest)
	expressionNodes: { nodes: LimitValue };
};

type ActionProgram = {
	id: string;
	hash: string;
	ownerId?: string;
	name: string;
	crystal: Record<string, unknown>;
	steps: ActionStep[];
	capabilities: ActionCapabilityEntry[];
	inputs: Record<string, unknown>[];
};

export type RunActionResult =
	| PreparedBrowserAction
	| ReviewNeeded
	| Fail
	| {
			ok: true;
			runId: string;
			/** Set only when this run is missing from the run history. */
			runSaved?: false;
			status: 'ok' | 'error';
			actionId: string;
			result: unknown;
			cache?: 'no-store';
			history?: ActionTimelineReport;
			error?: string;
			durationMs: number;
			opsUsed: number;
			depthUsed: number;
			childActionsUsed: number;
			trace: ActionRunTraceEntry[];
			// delegated runs only: the error text comes from the program's own fail step
			authoredFailure?: true;
	  };

// Thrown inside step execution and converted into an error run record — never
// escapes runAction.
class ActionRunError extends Error {}
// Text the Action's author wrote for the person running it.
class AuthoredActionFailure extends ActionRunError {}

const guardMessage = (error: WorkGuardError): string =>
	error.reason === 'time'
		? `One calculation held the server for more than ${SERVER_HOLD_MS / 1000} seconds without a pause. Split it across several steps.`
		: 'One calculation needs more memory than the server has free. Split it across several steps.';

const runError = (message: string): never => {
	throw new ActionRunError(message);
};
// Out of time or budget, or outside what the program declares: this ends the
// run, also past a step with onError: "continue".
class ActionRunEnded extends ActionRunError {}
const runEnded = (message: string): never => {
	throw new ActionRunEnded(message);
};
const STEP_COULD_NOT_FINISH = 'This step could not finish';

const jsonBytes = (value: unknown): number => {
	try {
		const encoded = JSON.stringify(value);
		return typeof encoded === 'string' ? encoded.length : 0;
	} catch {
		return Number.MAX_SAFE_INTEGER;
	}
};

// ── program resolution ──────────────────────────────────────────────────────

const capabilityOf = (capabilities: ActionCapabilityEntry[], capability: string): ActionCapabilityEntry | null =>
	capabilities.find((entry) => entry.capability === capability) || null;

// A public projection names no author for a Thing of Thingtime. Only Thingtime
// makes Actions and schemas whose id starts with their kind.
const ownerOf = (thing: PublicThing, kind: 'action' | 'schema'): string | undefined =>
	thing.author?.id ?? (thing.id.startsWith(`${kind}-`) ? 'system' : undefined);

// Whether this person holds the name, also when the token in use may not read
// the Thing that holds it. The reference is then missing, never somebody else's.
const ownNameHeld = async (ownerId: string, kind: 'action' | 'schema', name: string): Promise<boolean> =>
	!!(await (await getThingsCollection()).findOne({ ownerId, thingtime: kind, [`crystal.${kind === 'action' ? 'actionKey' : 'name'}`]: name } as any, { projection: { _id: 1 } }));

// Resolve "<shareId>" or "<actionKey>" to a runnable action program.
//
// TWO MODES, because the reference arrives from two very different places:
// - Deliberate (`/actions` inspector): the viewer read the program's derived
//   effects and pressed Run, so a FOREIGN readable action resolves by id.
// - Delegated (`ownedOnly` — a ttAction click inside rendered component
//   markup): the viewer approved a control, not a program. Markup can name any
//   id, so an id lookup here is owner-pinned like the actionKey branch already
//   is. Otherwise foreign markup could lend the viewer's authority to a
//   stranger's program — exactly the hijack the key branch was hardened
//   against, reintroduced through the id path.
// actionKey ALWAYS resolves owner-scoped, in both modes, and before the id of
// an Action of another person, or of one that gives way (things/nameOrder.ts).
const resolveActionProgram = async (
	viewer: Viewer,
	reference: string,
	options?: { ownedOnly?: boolean; privateRevision?: string; shared?: SharedComposition; parentId?: string; included?: ThingDoc; inspect?: true; approvedOnly?: boolean }
): Promise<Fail | ActionProgram> => {
	if (!viewer) return fail(401, 'Running actions requires signing in');
	const trimmed = typeof reference === 'string' ? reference.trim() : '';
	if (!trimmed) return fail(400, 'Which action? Pass its id or actionKey');

	type Found = { id: string; thingtime?: string[]; ownerId?: string; crystal: Record<string, unknown>; executionHold?: ContentExecutionHold; executionHeld?: boolean };
	let doc: Found | null = null, byItsId: Found | null = null;
	if (options?.included) {
		doc = { id: options.included.shareId, thingtime: options.included.thingtime, ownerId: options.included.ownerId, crystal: options.included.crystal || {}, executionHold: (options.included as any).executionHold };
	} else if (options?.shared) {
		const included = options.parentId
			? options.shared.children.get(`${options.parentId}:${trimmed}`)
			: options.shared.actions.get(trimmed);
		if (!included) return fail(404, 'This action is not included in the shared app');
		doc = { id: included.shareId, thingtime: included.thingtime, ownerId: included.ownerId, crystal: included.crystal || {}, executionHold: (included as any).executionHold };
	} else if (options?.privateRevision) {
		const result = await getThing(viewer, trimmed);
		if (result.ok && result.thing.id === trimmed && result.thing.author?.id === viewer.id &&
			result.thing.thingtime.includes('action') && isPrivateActivationPage(result.thing.acl) &&
			result.thing.updatedAt === options.privateRevision) {
			const action = result.thing;
			doc = { id: action.id, thingtime: action.thingtime, ownerId: viewer.id, crystal: action.crystal, executionHeld: action.executionHeld };
		}
	} else if (options?.ownedOnly) {
		const [own] = await findTokenReadable({ shareId: trimmed, ownerId: viewer.id, thingtime: 'action' }, viewer, { limit: 1 });
		if (own) {
			const found = { id: own.shareId, thingtime: own.thingtime, ownerId: own.ownerId, crystal: (own.crystal || {}) as Record<string, unknown>, executionHold: own.executionHold };
			if (idComesFirst(own, viewer.id)) doc = found;
			else byItsId = found;
		}
	} else {
		const byId = await getThing(viewer, trimmed);
		if (byId.ok !== false && byId.thing && Array.isArray(byId.thing.thingtime) && byId.thing.thingtime.includes('action')) {
			const found = { id: byId.thing.id, thingtime: byId.thing.thingtime, ownerId: ownerOf(byId.thing, 'action'), crystal: (byId.thing.crystal || {}) as Record<string, unknown>, executionHeld: byId.thing.executionHeld };
			if (idComesFirst({ ownerId: ownerOf(byId.thing, 'action'), givesWay: byId.thing.givesWay }, viewer.id)) doc = found;
			else byItsId = found;
		}
	}
	if (!doc && !options?.privateRevision) {
		// Nothing index-enforces per-owner actionKey uniqueness, so several
		// Actions can hold it: things/nameOrder.ts says which one answers.
		const [own] = await findTokenReadable({ ownerId: viewer.id, thingtime: 'action', 'crystal.actionKey': trimmed }, viewer,
			{ named: 'action', limit: 1 });
		doc = own ? { id: own.shareId, thingtime: own.thingtime, ownerId: own.ownerId, crystal: (own.crystal || {}) as Record<string, unknown>, executionHold: own.executionHold }
			: byItsId && !(await ownNameHeld(viewer.id, 'action', trimmed)) ? byItsId : null;
	}
	if (!doc) {
		return fail(
			404,
			options?.ownedOnly
				? `No action you own matches "${trimmed.slice(0, 80)}" — a component control can only run your own actions`
				: `No runnable action matches "${trimmed.slice(0, 80)}"`
		);
	}

	// Every ID/key/shared/child path and browser preparation reaches this
	// resolver. Current ACL resolution above remains mandatory; a held graph
	// never lends its invoker authority before durable completion.
	if (doc.executionHeld === true || await contentExecutionHeld(doc)) return fail(409, 'This content is still restoring; actions are unavailable until verification completes');

	// Re-sanitize so run-time enforces the exact save-time contract (steps
	// grammar, capability coverage, ref validity) even for legacy documents.
	const sanitized = sanitizeActionCrystal(doc.crystal);
	if (isFail(sanitized)) return fail(422, `This action no longer passes the program grammar: ${sanitized.error}`);
	const crystal = sanitized.crystal;
	// The owner's own Action needs actions.run only. A called Action passes here too.
	const denied = doc.ownerId === viewer.id ? null : actionPermissionFail(viewer.pat, crystal.capabilities);
	if (denied) return denied;
	// The owner's own Action, however it is reached, and each Action that it calls:
	// read here, so this is the program that runs.
	if ((doc.ownerId === viewer.id || options?.approvedOnly) && !options?.inspect) {
		const { approved, writer } = await readApproval(await getThingsCollection(), { shareId: doc.id, ownerId: doc.ownerId ?? '', thingtime: doc.thingtime, crystal: doc.crystal }, viewer.id);
		// A limited token that starts an Action itself may also run what it wrote.
		if (!approved && (options?.ownedOnly || !writer || writer !== limitedCredential(viewer, null))) return reviewNeeded(`/actions/${encodeURIComponent(doc.id)}`, [doc.id], `The Action “${typeof crystal.name === 'string' ? crystal.name : 'Action'}” has changes that you have not approved.`);
	}
	return {
		id: doc.id,
		hash: approvalHash(doc),
		ownerId: doc.ownerId,
		name: typeof crystal.name === 'string' ? crystal.name : 'Action',
		crystal,
		steps: (crystal.steps || []) as ActionStep[],
		capabilities: (crystal.capabilities || []) as ActionCapabilityEntry[],
		inputs: (crystal.inputs || []) as Record<string, unknown>[]
	};
};

// ── input validation ────────────────────────────────────────────────────────

// ── reference resolution ────────────────────────────────────────────────────

type StepScope = {
	inputs: Record<string, unknown>;
	// index n-1 = the (JSON-safe) result of step n
	steps: unknown[];
	viewer: { id: string; username: string | null };
	appFolderId?: string;
	expressions: ExpressionContext;
};

const resolvePath = (root: unknown, path: string[]): unknown => {
	let current = root;
	for (const segment of path) {
		if (current === null || typeof current !== 'object') return undefined;
		if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
};

const resolveValue = (value: unknown, scope: StepScope, lambda?: ExpressionLambdaScope): unknown => {
	if (typeof value === 'string') {
		if (value.startsWith('$$')) return value.slice(1);
		const ref = parseActionRef(value);
		if (isFail(ref)) return runError(ref.error);
		if (!ref) return value;
		if (ref.kind === 'now') return new Date().toISOString();
		// hasOwnProperty-gated like resolvePath: validateRunInputs builds this
		// object literal, so an unsupplied input whose name collides with an
		// Object.prototype member (notably a boolean `__proto__`, whose own-key
		// assignment is a silent no-op) must read as undefined, never as the
		// inherited member.
		if (ref.kind === 'input') {
			return Object.prototype.hasOwnProperty.call(scope.inputs, ref.name) ? scope.inputs[ref.name] : undefined;
		}
		if (ref.kind === 'viewer') return scope.viewer[ref.field];
		if (ref.kind === 'app') return scope.appFolderId ?? runError(APP_PAGE_NEEDED);
		if (ref.kind === 'item') {
			if (!lambda) return runError(`${value.slice(0, 40)} is only bound inside an each step or a list lambda`);
			return ref.path.length ? resolvePath(lambda.item, ref.path) : lambda.item;
		}
		if (ref.kind === 'index') {
			if (!lambda) return runError('$index is only bound inside an each step or a list lambda');
			return lambda.index;
		}
		const stepResult = scope.steps[ref.step - 1];
		if (stepResult === undefined) return runError(`$step.${ref.step} has no result yet`);
		return ref.path.length ? resolvePath(stepResult, ref.path) : stepResult;
	}
	if (Array.isArray(value)) return value.map((entry) => resolveValue(entry, scope, lambda));
	if (value && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const keys = Object.keys(record);
		if (keys.length === 1 && keys[0] === 'ttConcat' && Array.isArray(record.ttConcat)) {
			return record.ttConcat
				.map((part) => {
					const resolved = resolveValue(part, scope, lambda);
					return resolved === undefined || resolved === null ? '' : String(resolved);
				})
				.join('');
		}
		if (keys.length === 1 && keys[0] === 'ttExpr' && Array.isArray(record.ttExpr)) {
			return evaluateExpression(record.ttExpr, scope.expressions, lambda);
		}
		const resolved: Record<string, unknown> = {};
		for (const key of keys) {
			const entry = resolveValue(record[key], scope, lambda);
			if (entry !== undefined) resolved[key] = entry;
		}
		return resolved;
	}
	return value;
};

const truthy = (value: unknown): boolean => {
	if (value === null || value === undefined) return false;
	if (typeof value === 'string') return value.trim() !== '' && value !== 'false' && value !== '0';
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === 'object') return Object.keys(value as object).length > 0;
	return !!value;
};

// ── schema + capability helpers ─────────────────────────────────────────────

type ResolvedSchema = { id: string; name: string };

// A step's schema ref is a schema thing shareId or its crystal.name. Data
// things created by the executor are stamped exactly the way the schema form
// publishes them (crystal.schema = name, crystal.schemaId = shareId).
export const resolveSchemaRef = async (viewer: Viewer, ref: string): Promise<ResolvedSchema> => {
	const byId = await getThing(viewer, ref);
	let byItsId: ResolvedSchema | null = null;
	if (byId.ok !== false && byId.thing && Array.isArray(byId.thing.thingtime) && byId.thing.thingtime.includes('schema')) {
		const crystal = (byId.thing.crystal || {}) as Record<string, unknown>;
		const found = { id: byId.thing.id, name: typeof crystal.name === 'string' ? crystal.name : ref };
		if (idComesFirst({ ownerId: ownerOf(byId.thing, 'schema'), givesWay: byId.thing.givesWay }, viewer!.id)) return found;
		byItsId = found;
	}
	const things = await getThingsCollection();
	const [own] = await findTokenReadable({ ownerId: viewer!.id, thingtime: 'schema', 'crystal.name': ref }, viewer, { named: 'schema', limit: 1 });
	if (own) {
		const crystal = (own.crystal || {}) as Record<string, unknown>;
		return { id: own.shareId, name: typeof crystal.name === 'string' ? crystal.name : ref };
	}
	// A seeded system schema is addressable by its NAME too (its shareId is
	// `schema-<slug>` and its crystal.name the slug), so an installed program
	// that names a public shape still resolves when the viewer owns no copy.
	const seeded = await things.findOne({ ownerId: 'system', thingtime: 'schema', 'crystal.name': ref } as any);
	if (seeded) {
		const crystal = (seeded.crystal || {}) as Record<string, unknown>;
		return { id: seeded.shareId, name: typeof crystal.name === 'string' ? crystal.name : ref };
	}
	if (byItsId && !(await ownNameHeld(viewer!.id, 'schema', ref))) return byItsId;
	return runError(`Schema "${ref.slice(0, 80)}" was not found (pass a schema thing id or one of your schema names)`) as never;
};

/** This person's own schema with this name in any letter case. */
export const ownSchemaInAnyCase = async (viewer: Viewer, ref: string): Promise<string | null> => {
	const name = ref.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const [own] = await findTokenReadable({ ownerId: viewer!.id, thingtime: 'schema', 'crystal.name': { $regex: `^\\s*${name}\\s*$`, $options: 'i' } }, viewer, { named: 'schema', limit: 1 });
	return own?.shareId ?? null;
};

// Actions read and write Data Things only — the same kind boundary that
// things.create (`thingtime: ['data']`) and things.search (`thingtime:
// 'data'`) already enforce. things.get/things.update/things.delete resolve a
// target by dynamic id, and a schema scope only constrains BY schema;
// non-data kinds (action, schema, post, component, folder) carry no schema,
// so a schema check alone can't hold this line. Requiring the resolved target
// to be a data thing keeps every data-op inside one kind and out of the
// program's own definition and other kinds. Data things carry 'data' in
// `thingtime`.
const isDataThing = (thingtime: unknown): boolean => Array.isArray(thingtime) && thingtime.includes('data');

// Run-time defense-in-depth on top of the save-time coverage check: when a
// capability carries a schema scope, the CONCRETE thing an op touched must
// match it (save time can only check literal step.schema strings).
const schemaScopeAllows = (entry: ActionCapabilityEntry | null, candidates: (string | null | undefined)[]): boolean => {
	if (!entry || !entry.schemas || !entry.schemas.length) return true;
	return candidates.some((candidate) => typeof candidate === 'string' && entry.schemas!.includes(candidate));
};

const schemaIdentityOf = (crystal: unknown): (string | null)[] => {
	if (!crystal || typeof crystal !== 'object') return [null];
	const record = crystal as Record<string, unknown>;
	return [
		typeof record.schema === 'string' ? record.schema : null,
		typeof record.schemaId === 'string' ? record.schemaId : null
	];
};

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const scalarFilterValue = (value: unknown, label: string): string | number | boolean | null => {
	if (value === null || value === undefined) return null;
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
	return runError(`${label} resolved to a non-scalar filter value`);
};

// ── the engine ──────────────────────────────────────────────────────────────

const assertTime = (budget: ActionBudget): void => {
	if (Date.now() > budget.deadline) runEnded('Time budget exhausted');
};

/** How old a found row must be to have been there when the page read its sources. */
const ENSURED_BEFORE_MS = 60_000;

const consumeOp = (budget: ActionBudget): void => {
	assertTime(budget);
	if (!isUnlimited(budget.opsRemaining)) {
		if (budget.opsRemaining <= 0) runEnded('Operation budget exhausted');
		budget.opsRemaining -= 1;
	}
	budget.opsUsed += 1;
};

const pushTrace = (budget: ActionBudget, entry: ActionRunTraceEntry): void => {
	if (budget.trace.length < MAX_ACTION_TRACE_ENTRIES) budget.trace.push(entry);
};

const stepValueLabel = (value: unknown): string => {
	if (typeof value === 'string') return value.slice(0, 200);
	try {
		return JSON.stringify(value).slice(0, 200);
	} catch {
		return 'a value';
	}
};

const executeProgram = async (
	viewer: Viewer,
	program: ActionProgram,
	inputs: Record<string, unknown>,
	budget: ActionBudget,
	stepPrefix: string
): Promise<unknown> => {
	// Composition note: an invoked child runs on its OWN declaration, not the
	// intersection with its parent's. That is deliberate — `actions.invoke:
	// [child]` IS the parent's disclosure that the child runs, and the child's
	// own program page carries its effects. No privilege boundary rides on it
	// either way: every op executes as the invoker under the ordinary ACL.
	// What the parent must NOT do is assert absolute negatives it cannot know
	// ("Cannot create things") while invoking a child that does — that half is
	// enforced in actionInspect.actionCannotAccess.
	if (program.crystal.runtime === 'browser') runError('Browser actions must run in the browser, not inside a server program');
	const effective = program.capabilities;
	if (budget.stack.includes(program.id)) {
		runEnded(`Recursive invocation refused: ${program.id} is already running (stack: ${budget.stack.join(' → ')})`);
	}
	budget.stack.push(program.id);
	const depth = budget.stack.length - 1;
	if (depth > budget.depthUsed) budget.depthUsed = depth;
	try {
		if (depth && program.crystal.appData === true) runError(APP_PAGE_NEEDED);
		if (budget.app && !budget.app.folderId && usesAppDataFolder(program.steps)) {
			const folder = await budget.app.folder();
			if (isFail(folder)) runError(`Your app data folder is not available: ${folder.error}`);
			else budget.app.folderId = folder.folderId;
		}
		// Schemas come from the opened app when the program is somebody else's.
		const schemaOf = async (ref: string): Promise<ResolvedSchema & { doc?: ThingDoc }> => {
			const doc = (budget.shared?.references ?? budget.app?.included?.references)?.get(`${program.id}:schema:${ref}`);
			return doc ? { id: doc.shareId, name: typeof doc.crystal?.name === 'string' ? doc.crystal.name : ref, doc } : resolveSchemaRef(viewer, ref);
		};
		const scope: StepScope = {
			inputs,
			steps: [],
			viewer: budget.actor ?? { id: viewer!.id, username: viewer!.username ?? null },
			appFolderId: budget.app?.folderId,
			expressions: {
				resolve: (value, lambda) => resolveValue(value, scope, lambda),
				budget: budget.expressionNodes,
				packs: bindPacks({ random: Math.random, now: () => new Date() }),
				onPackCall: () => consumeOp(budget),
				maxListItems: budget.tier.actionListItems,
				maxTextChars: budget.tier.actionComputedTextChars,
				checkpoint: budget.guard.step,
				allocate: budget.guard.allocate,
				random: Math.random,
				fail: runError
			}
		};
		let returned: unknown = null;

		// The one composition primitive shared by actions.invoke and each.
		const invokeChild = async (label: string, actionRef: string, rawInputs: unknown, childProgram?: ActionProgram): Promise<{ program: ActionProgram; result: unknown }> => {
			if (exceedsLimit(budget.maxDepth, budget.stack.length)) runEnded(`Depth budget exhausted (max ${budget.maxDepth})`);
			if (!isUnlimited(budget.childActionsRemaining)) {
				if (budget.childActionsRemaining <= 0) runEnded('Child-action budget exhausted');
				budget.childActionsRemaining -= 1;
			}
			budget.childActionsUsed += 1;
			const invokeScope = capabilityOf(effective, 'actions.invoke');
			if (!invokeScope) runEnded(`Step ${label} invokes without an actions.invoke capability in the inherited envelope`);
			if (invokeScope!.actions?.length && !invokeScope!.actions.includes(actionRef)) {
				runEnded(`Step ${label} invokes "${actionRef}" outside the declared actions.invoke allowlist`);
			}
			// A child named by the PARENT's program text is a deliberate
			// composition, so it resolves the same way the parent did.
			let child = childProgram;
			if (!child) {
				const resolved = budget.children.get(actionRef) ?? await resolveActionProgram(viewer, actionRef, { ownedOnly: budget.ownedOnly, shared: budget.shared, parentId: program.id, approvedOnly: budget.approvedOnly });
				if (isFail(resolved)) runError(`Step ${label} invoke failed: ${resolved.error}`);
				child = resolved as ActionProgram;
			}
			const declaredInputCap = (child.crystal.limits as Record<string, unknown> | undefined)?.maxInputBytes;
			const childInputCap = tighterLimit(budget.maxInputBytes, typeof declaredInputCap === 'number' && Number.isFinite(declaredInputCap) ? declaredInputCap : UNLIMITED);
			if (!isUnlimited(childInputCap) && exceedsLimit(childInputCap, jsonBytes(rawInputs ?? {}))) runError(`Step ${label} invoke inputs exceed the ${childInputCap}-byte cap`);
			const childInputs = validateRunInputs(child.inputs, rawInputs, budget.tier.actionInputTextChars);
			if (isFail(childInputs)) runError(`Step ${label} invoke inputs invalid: ${childInputs.error}`);
			if (childInputs.ok && !isUnlimited(childInputCap) && exceedsLimit(childInputCap, jsonBytes(childInputs.inputs))) runError(`Step ${label} resolved inputs exceed the ${childInputCap}-byte cap`);
			const result = await executeProgram(viewer, child, (childInputs as { ok: true; inputs: Record<string, unknown> }).inputs, budget, label);
			return { program: child, result };
		};

		for (let index = 0; index < program.steps.length; index += 1) {
			await budget.assertAuthorized?.();
			const step = program.steps[index];
			await budget.operationPolicy?.step(step.op);
			const label = stepPrefix ? `${stepPrefix}.${index + 1}` : String(index + 1);
			const startedAt = Date.now();
			budget.guard.resume();
			let target: string | undefined;
			let note: string | undefined;
			let reads: true | undefined;
			// `onError: "continue"`: a child that failed becomes the step's result.
			// What the child already wrote stays written, and nothing runs again.
			const recorded = (error: unknown) => {
				if (step.onError !== 'continue' || !(error instanceof ActionRunError) || error instanceof ActionRunEnded) throw error;
				// Somebody running this with the owner's access reads only the program's own words.
				return actionStepFailure(error instanceof AuthoredActionFailure || !(budget.actor || budget.shared) ? error.message : STEP_COULD_NOT_FINISH);
			};

			// `when` — branching by omission: a falsy guard skips the step and
			// its result reads null. Guards resolve before the op is charged.
			if (step.when !== undefined && !truthy(resolveValue(step.when, scope))) {
				scope.steps[index] = null;
				pushTrace(budget, { step: label, op: step.op, ms: Date.now() - startedAt, note: 'skipped' });
				continue;
			}
			if (budget.shared && !sharedOperationAllowed(step.op)) {
				runError('This control changes saved data. Fork the app to make your own editable copy.');
			}

			if (step.op === 'return') {
				returned = resolveValue(step.value, scope);
				scope.steps[index] = returned;
				pushTrace(budget, { step: label, op: step.op, ms: Date.now() - startedAt });
				break;
			}

			consumeOp(budget);

			if (step.op === 'lookup') {
				budget.usedLookup = true;
				if (budget.shared || program.ownerId !== viewer?.id) runError('Lookups require an action you own and your own Vault credential');
				if (!capabilityOf(effective, 'lookup')?.providers?.includes(String(step.provider))) runError('Lookup provider is outside the declared capability');
				const credential = await revealUserVaultValue(viewer!.id, String(step.credentialId));
				if (!credential) runError('Lookup credential is unavailable in your Vault');
				scope.steps[index] = await runLookup({ provider: step.provider, query: resolveValue(step.query, scope), credential: credential!, deadline: budget.deadline });
			} else if (step.op === 'compute') {
				scope.steps[index] = resolveValue(step.value, scope) ?? null;
			} else if (step.op === 'fail') {
				const message = resolveValue(step.message, scope);
				if (typeof message === 'string' && message.trim()) throw new AuthoredActionFailure(message.slice(0, MAX_ACTION_RUN_ERROR_CHARS));
				runError(`Step ${label} refused the run`);
			} else if (step.op === 'things.ensure') {
				if (budget.operationPolicy) runError(`Step ${label} cannot ensure Things in a restricted Action run`);
				const schema = await resolveSchemaRef(viewer, String(step.schema));
				for (const capability of ['things.create', 'things.read']) {
					const entry = capabilityOf(effective, capability);
					if (!entry || !schemaScopeAllows(entry, [schema.name, schema.id])) {
						runError(`Step ${label} ensures "${schema.name}" outside the declared ${capability} schema scope`);
					}
				}
				const prepare = (itemLabel: string, lambda?: ExpressionLambdaScope) => {
					const key = resolveValue(step.key, scope, lambda);
					if (typeof key !== 'string' || !key.trim() || exceedsLimit(budget.tier.actionTextChars, key.length)) {
						return runError(`Step ${itemLabel} key must resolve to non-empty text within the Action value budget`);
					}
					const resolved = resolveValue(step.values, scope, lambda);
					if (!resolved || typeof resolved !== 'object' || Array.isArray(resolved)) {
						return runError(`Step ${itemLabel} values resolved to non-object data`);
					}
					const values = resolved as Record<string, unknown>;
					const folderId = resolveValue(step.folderId, scope, lambda);
					if (step.folderId !== undefined && (typeof folderId !== 'string' || !folderId.trim())) {
						return runError(`Step ${itemLabel} folderId resolved to a non-string or empty id`);
					}
					const match = Array.isArray(step.matchFields) ? Object.fromEntries(step.matchFields.map(field => {
						const value = Object.prototype.hasOwnProperty.call(values, field) ? values[field] : undefined;
						if (typeof value !== 'string' && typeof value !== 'boolean' && (typeof value !== 'number' || !Number.isFinite(value))) {
							return runError(`Step ${itemLabel} matching field ${field} needs a scalar creation value`);
						}
						return [field, value];
					})) as Record<string, string | number | boolean> : undefined;
					return { label: itemLabel, key: key.trim(), values, folderId: typeof folderId === 'string' ? folderId.trim() : undefined, match };
				};
				reads = true;
				const ensure = async (entry: ReturnType<typeof prepare>) => {
					const ensured = await ensureOwnedDataThing(
						viewer!, { actionId: program.id, key: entry.key }, schema, entry.values, entry.folderId, entry.match, () => assertTime(budget)
					);
					if (ensured.ok === false) return runError(`Step ${entry.label} ensure failed: ${ensured.error}`);
					const doc = ensured.doc;
					// A page skips its second read for this. A row made a moment ago, as in another tab,
					// can be missing from what the page read before the run.
					if (!ensured.found || !(startedAt - new Date(doc.createdAt).getTime() > ENSURED_BEFORE_MS)) reads = undefined;
					return { id: doc.shareId, crystal: doc.crystal, schema: schema.name, schemaId: schema.id, ...(await appDataMarks(await getThingsCollection(), [doc as any], viewer?.id))(doc as any) };
				};
				if (step.each === undefined) {
					const result = await ensure(prepare(label));
					target = result.id;
					scope.steps[index] = result;
				} else {
					const items = resolveValue(step.each, scope);
					if (!Array.isArray(items)) return runError(`Step ${label} each must resolve to a list`);
					if (exceedsLimit(budget.opsRemaining, items.length)) return runEnded(`Step ${label} exceeds the remaining operation budget; use smaller batches`);
					const entries = items.map((item, position) => prepare(`${label}[${position}]`, { item, index: position }));
					if (new Set(entries.map(entry => entry.key)).size !== entries.length) return runError(`Step ${label} has duplicate ensure keys`);
					const results = [];
					for (const entry of entries) {
						await budget.assertAuthorized?.();
						consumeOp(budget);
						results.push(await ensure(entry));
						if (!isUnlimited(budget.maxResultBytes) && exceedsLimit(budget.maxResultBytes, jsonBytes(results))) return runEnded(`Step ${entry.label} batch result exceeds the Action result budget`);
					}
					scope.steps[index] = results;
					note = `${results.length} items`;
				}
			} else if (step.op === 'things.create') {
				const schema = await schemaOf(String(step.schema));
				// Save-time coverage proves the program's OWN declaration; this
				// re-check is what binds a child frame to the inherited envelope.
				const createScope = capabilityOf(effective, 'things.create');
				if (!createScope) runError(`Step ${label} creates without a things.create capability in the inherited envelope`);
				if (!schemaScopeAllows(createScope, [schema.name, schema.id])) {
					runError(`Step ${label} creates "${schema.name}" outside the declared things.create schema scope`);
				}
				const values = resolveValue(step.values, scope);
				if (!values || typeof values !== 'object' || Array.isArray(values)) runError(`Step ${label} values resolved to non-object data`);
				const policyCreate = await budget.operationPolicy?.create(schema.id, values as Record<string, unknown>, label);
				const created = await createThing(
					viewer!.id,
					{
						thingtime: ['data'],
						// Actions mint PRIVATE. createThing's standalone-content
						// default is the public audience, which is the right default
						// for something a human posts and the WRONG one for something
						// a program mints on their behalf: "capabilities only narrow"
						// means a run must never produce a wider audience than the
						// invoker asked for, and a step that copies a read into a new
						// thing would otherwise republish it to the world. An explicit
						// audience is a v2 grammar question (declared + derived as an
						// effect), never an implicit default.
						acl: policyCreate?.acl ?? [ACL_OWNER],
						...(policyCreate?.shareId ? { shareId: policyCreate.shareId } : {}),
						...(policyCreate?.folderId ? { folderId: policyCreate.folderId } : {}),
						// scope/provenance stamps spread LAST so no resolved value
						// can clobber them (SchemaThingForm posture)
						crystal: { ...(values as Record<string, unknown>), ...policyCreate?.crystal, schema: schema.name, schemaId: schema.id }
					},
					viewer,
					null,
					{ ...(schema.doc ? { includedSchema: schema.doc } : {}), appWritten: policyCreate?.appWritten }
				);
				if (isFail(created)) runError(`Step ${label} create failed: ${created.error}`);
				const doc = (created as { ok: true; doc: { shareId: string; crystal?: unknown; createdAt?: Date } }).doc;
				target = doc.shareId;
				scope.steps[index] = { id: doc.shareId, crystal: doc.crystal || values, schema: schema.name, schemaId: schema.id, ...(policyCreate?.appWritten ? { appData: true, appWritten: { rootId: policyCreate.appWritten.rootId } } : {}) };
			} else if (step.op === 'things.get') {
				const id = resolveValue(step.id, scope);
				if (typeof id !== 'string' || !id.trim()) runError(`Step ${label} id resolved to a non-string`);
				await budget.operationPolicy?.access(String(id), 'read');
				if (step.ownedFolderId !== undefined && budget.shared) runError(`Step ${label} owned-folder reads require the owning session`);
				const included = budget.shared?.data.get(String(id));
				const got = included
					? { ok: true as const, thing: { id: included.shareId, thingtime: included.thingtime, crystal: included.crystal, ...(await appDataMarks(await getThingsCollection(), [included], null))(included) } }
					: await getThing(viewer, String(id));
				if (got.ok === false) runError(`Step ${label} get failed: ${got.error}`);
				const thing = (got as { ok: true; thing: AppDataMark & { id: string; thingtime: string[]; crystal: unknown; author?: { id?: string } | null; folderId?: string | null } }).thing;
				const crystal = budget.operationPolicy?.project ? budget.operationPolicy.project(thing) : thing.crystal;
				if (!isDataThing(thing.thingtime)) {
					runError(`Step ${label} read "${thing.id}" is not a data thing — actions read and write Data Things only`);
				}
				const readScope = capabilityOf(effective, 'things.read');
				if (!schemaScopeAllows(readScope, schemaIdentityOf(thing.crystal))) {
					runError(`Step ${label} read "${thing.id}" outside the declared things.read schema scope`);
				}
				if (step.ownedFolderId !== undefined) {
					const folder = resolveValue(step.ownedFolderId, scope);
					if (typeof folder !== 'string' || !folder.trim() || !viewer?.id || thing.author?.id !== viewer?.id || thing.folderId !== folder) {
						runError(`Step ${label} requires an owned Data Thing in the selected folder`);
					}
				}
				target = thing.id;
				scope.steps[index] = { id: thing.id, thingtime: thing.thingtime, crystal, ...markOf(thing), ...(step.ownedFolderId !== undefined ? { ownedFolderVerified: true } : {}) };
			} else if (step.op === 'things.search') {
				const folder = step.folderId === undefined ? null : resolveValue(step.folderId, scope) ?? null;
				if (folder !== null && typeof folder !== 'string') runError(`Step ${label} folderId resolved to a non-string`);
				const folderId = String(folder ?? '').trim();
				const policyClauses = await budget.operationPolicy?.search(step.schema, step.scope, [
					...Object.keys((step.where as Record<string, unknown>) || {}),
					...Object.keys((step.match as Record<string, unknown>) || {}),
					...(step.sort && !['createdAt', 'updatedAt'].includes((step.sort as { field: string }).field) ? [(step.sort as { field: string }).field] : [])
				], typeof step.folderId === 'string' && !parseActionRef(step.folderId) ? '' : folderId);
				// Scope 'own' (default) = YOUR OWN data things; 'public' = tt:all
				// data things of ONE schema from ANYONE; 'system' = tt:all data
				// things of ONE schema that the SEED owns (the sanitizer requires
				// the schema for both cross-owner scopes). All three keep ACL
				// trivially correct without dragging the full search pipeline into
				// the executor: own docs are yours, public and system docs are
				// already world-readable.
				//
				// 'system' is not a convenience alias for 'public'. `crystal.schema`
				// is a free-form field on the open `data` crystal and a seeded
				// schema is world-readable, so ANY signed-in account can publish a
				// public data thing wearing a platform schema's stamp. A platform
				// program that reads its own seeded corpus in 'public' scope reads
				// a corpus strangers can write into — and with the default
				// newest-first sort, a forged row sorts ABOVE the seeded one.
				// 20 is the page a search returns when its author asks for no size.
				const limit = tighterLimit(typeof step.limit === 'number' ? step.limit : 20, budget.tier.actionSearchResults) as number;
				const offset = typeof step.offset === 'number' ? step.offset : 0;
				if (exceedsLimit(budget.tier.actionSearchOffset, offset)) runError(`Step ${label} offset exceeds the ${budget.tier.actionSearchOffset}-result limit`);
				const scopeKind = step.scope === 'public' || step.scope === 'system' ? step.scope : 'own';
				const clauses: Record<string, unknown>[] = [...(policyClauses || [])];
				if (typeof step.schema === 'string') {
					// Resolve the schema through this program's freshly authorized
					// stored edge, without changing the search's account/ACL scope.
					const schema = await schemaOf(step.schema);
					clauses.push({ $or: [{ 'crystal.schemaId': schema.id }, { 'crystal.schema': schema.name }] });
				}
				// A scoped things.read capability constrains the QUERY too — a bare
				// search step must not read outside the declared scope while the
				// inspector shows the narrow one (things.get closes this same gap
				// via schemaScopeAllows below; search needs both halves).
				const readScope = capabilityOf(effective, 'things.read');
				if (readScope?.schemas?.length) {
					clauses.push({
						$or: readScope.schemas.flatMap((ref) => [{ 'crystal.schemaId': ref }, { 'crystal.schema': ref }])
					});
				}
				// where: equality on crystal fields; match: case-insensitive
				// substring. Field names were pattern-checked at save time.
				if (step.where && typeof step.where === 'object') {
					for (const [field, raw] of Object.entries(step.where as Record<string, unknown>)) {
						clauses.push({ [`crystal.${field}`]: scalarFilterValue(resolveValue(raw, scope), `Step ${label} where.${field}`) });
					}
				}
				if (step.match && typeof step.match === 'object') {
					for (const [field, raw] of Object.entries(step.match as Record<string, unknown>)) {
						const needle = String(scalarFilterValue(resolveValue(raw, scope), `Step ${label} match.${field}`) ?? '');
						if (needle.trim()) clauses.push({ [`crystal.${field}`]: { $regex: escapeRegExp(needle), $options: 'i' } });
					}
				}
				// folderId: rows directly in that folder. It joins every other
				// condition, so it can only leave rows out, never let one in.
				if (folderId) clauses.push({ folderId });
				const filter: Record<string, unknown> = {
					thingtime: 'data',
					...(scopeKind === 'public'
						? { acl: ACL_ALL }
						: scopeKind === 'system'
							? { acl: ACL_ALL, ownerId: 'system' }
							: { ownerId: viewer!.id }),
					...(clauses.length ? { $and: clauses } : {})
				};
				const sortSpec = step.sort as { field: string; dir: string } | undefined;
				const sortField = sortSpec ? (sortSpec.field === 'createdAt' || sortSpec.field === 'updatedAt' ? sortSpec.field : `crystal.${sortSpec.field}`) : 'createdAt';
				const sortDir = sortSpec?.dir === 'asc' ? 1 : -1;
				const things = await getThingsCollection();
				let docs = (
					await findTokenReadable(filter, viewer, {
						sort: { [sortField]: sortDir, shareId: 1 }, skip: offset, limit,
						check: () => assertTime(budget)
					})
				).filter((doc: any) => schemaScopeAllows(readScope, schemaIdentityOf(doc.crystal)));
				if (budget.shared) {
					const permissions = await Promise.all(docs.map((doc: any) => canViewInherited(doc, null)));
					docs = docs.filter((_doc: any, index: number) => permissions[index]);
				}
				if (budget.operationPolicy && !policyClauses) for (const doc of docs) await budget.operationPolicy.access(String(doc.shareId), 'read');
				note = `${docs.length} match${docs.length === 1 ? '' : 'es'}${scopeKind === 'own' ? '' : ` (${scopeKind})`}`;
				const project = budget.operationPolicy?.project, appMark = await appDataMarks(things, docs as any, viewer?.id);
				// A projecting policy lends approved fields only: like things.get, no owner id or dates.
				scope.steps[index] = docs.map((doc: any) => project
					? { id: doc.shareId, crystal: project({ id: doc.shareId, crystal: doc.crystal, folderId: doc.folderId }), ...appMark(doc) }
					: { id: doc.shareId, crystal: doc.crystal || {}, createdAt: doc.createdAt, ownerId: doc.ownerId, ...appMark(doc) });
			} else if (step.op === 'things.update') {
				const id = resolveValue(step.id, scope);
				if (typeof id !== 'string' || !id.trim()) runError(`Step ${label} id resolved to a non-string`);
				await budget.operationPolicy?.access(String(id), 'update');
				const current = await getThing(viewer, String(id));
				if (current.ok === false) runError(`Step ${label} update target unreadable: ${current.error}`);
				const currentThing = (current as { ok: true; thing: { id: string; thingtime?: string[]; crystal: unknown; folderId?: string | null; updatedAt?: string } }).thing;
				if (!isDataThing(currentThing.thingtime)) {
					runError(`Step ${label} update target "${currentThing.id}" is not a data thing — actions read and write Data Things only`);
				}
				const updateScope = capabilityOf(effective, 'things.update');
				if (!schemaScopeAllows(updateScope, schemaIdentityOf(currentThing.crystal))) {
					runError(`Step ${label} updates "${currentThing.id}" outside the declared things.update schema scope`);
				}
				const values = resolveValue(step.values, scope);
				if (!values || typeof values !== 'object' || Array.isArray(values)) runError(`Step ${label} values resolved to non-object data`);
				// Re-stamp provenance from the CURRENT doc: updateThing merges the
				// crystal, so a resolved value named schema/schemaId would relabel
				// the thing into a different schema and out of the scope check on
				// every later step and run (things.create guards this by spreading
				// its stamps last — this is the update-path equivalent).
				//
				// COPY first. `values` is only a fresh object when the program wrote
				// an object literal; a whole-value ref (`values: "$step.2.crystal"`)
				// or an expression that returns a reference (`{ ttExpr: ['get', …] }`)
				// hands back the LIVE object held in scope.steps, and stamping it in
				// place would rewrite an earlier step's recorded result — a later
				// `$step.2.crystal` read, or a returned `$step.2`, would silently
				// carry (or lose) schema/schemaId. Spreading keeps the stamp local
				// to this update, exactly like the things.create path above.
				const precondition = await budget.operationPolicy?.update(String(id), values as Record<string, unknown>, currentThing);
				const patch: Record<string, unknown> = { ...(values as Record<string, unknown>) };
				const currentCrystal = (currentThing.crystal || {}) as Record<string, unknown>;
				if (typeof currentCrystal.schema === 'string') patch.schema = currentCrystal.schema;
				else delete patch.schema;
				if (typeof currentCrystal.schemaId === 'string') patch.schemaId = currentCrystal.schemaId;
				else delete patch.schemaId;
				// A token without things.read cannot save an Action that declares it,
				// so an Action that does may return what it read.
				const updated = await updateThing(viewer, String(id), { crystal: patch }, { ...precondition, wholeAnswer: !!capabilityOf(effective, 'things.read') });
				if (isFail(updated)) runError(`Step ${label} update failed: ${updated.error}`);
				const thing = (updated as { ok: true; thing: AppDataMark & { id: string; crystal: unknown; folderId?: string | null } }).thing;
				target = thing.id;
				scope.steps[index] = thing.crystal === undefined
					? { ...thing }
					: { id: thing.id, crystal: budget.operationPolicy?.project ? budget.operationPolicy.project(thing, values as Record<string, unknown>) : thing.crystal, ...markOf(thing) };
			} else if (step.op === 'things.delete') {
				const id = resolveValue(step.id, scope);
				if (typeof id !== 'string' || !id.trim()) runError(`Step ${label} id resolved to a non-string`);
				await budget.operationPolicy?.access(String(id), 'delete');
				const current = await getThing(viewer, String(id));
				if (current.ok === false) runError(`Step ${label} delete target unreadable: ${current.error}`);
				const currentThing = (current as { ok: true; thing: { id: string; thingtime?: string[]; crystal: unknown; author?: { id?: string } } }).thing;
				if (!isDataThing(currentThing.thingtime)) {
					runError(`Step ${label} delete target "${currentThing.id}" is not a data thing — actions read and write Data Things only`);
				}
				// Deletes are OWN data only: the delete util enforces ownership
				// itself, but refusing early keeps the message honest and the
				// scope check meaningful.
				if (currentThing.author?.id && currentThing.author.id !== viewer!.id) {
					runError(`Step ${label} cannot delete "${currentThing.id}" — actions delete only your own data things`);
				}
				const deleteScope = capabilityOf(effective, 'things.delete');
				if (!deleteScope) runError(`Step ${label} deletes without a things.delete capability in the inherited envelope`);
				if (!schemaScopeAllows(deleteScope, schemaIdentityOf(currentThing.crystal))) {
					runError(`Step ${label} deletes "${currentThing.id}" outside the declared things.delete schema scope`);
				}
				const deleted = await deleteThing(viewer, String(id));
				if (isFail(deleted)) runError(`Step ${label} delete failed: ${deleted.error}`);
				target = currentThing.id;
				scope.steps[index] = { id: currentThing.id, deleted: true };
			} else if (step.op === 'actions.invoke') {
				const rawInputs = step.inputs === undefined ? {} : resolveValue(step.inputs, scope);
				try {
					const invoked = await invokeChild(label, String(step.action), rawInputs);
					target = invoked.program.id;
					scope.steps[index] = invoked.result;
				} catch (error) {
					scope.steps[index] = recorded(error);
					note = 'failed';
				}
			} else if (step.op === 'each') {
				const list = resolveValue(step.list, scope);
				if (!Array.isArray(list)) runError(`Step ${label} list resolved to ${stepValueLabel(list)} — each needs a list`);
				const items = withinLimit(list as unknown[], tighterLimit(typeof step.max === 'number' ? step.max : UNLIMITED, budget.tier.actionEachItems));
				// resolve the child ONCE; every element still consumes a child
				// budget slot and runs on the shared envelope
				const resolved = budget.children.get(String(step.action)) ?? await resolveActionProgram(viewer, String(step.action), { ownedOnly: budget.ownedOnly, shared: budget.shared, parentId: program.id, approvedOnly: budget.approvedOnly });
				if (isFail(resolved)) runError(`Step ${label} invoke failed: ${resolved.error}`);
				const child = resolved as ActionProgram;
				const results: unknown[] = [];
				let failures = 0;
				for (let position = 0; position < items.length; position += 1) {
					const lambda: ExpressionLambdaScope = { item: items[position], index: position };
					const rawInputs = step.inputs === undefined ? {} : resolveValue(step.inputs, scope, lambda);
					try {
						const invoked = await invokeChild(`${label}[${position}]`, String(step.action), rawInputs, child);
						results.push(invoked.result ?? null);
					} catch (error) {
						results.push(recorded(error));
						failures += 1;
					}
				}
				target = child.id;
				note = `${items.length} item${items.length === 1 ? '' : 's'}${(list as unknown[]).length > items.length ? ` (of ${(list as unknown[]).length})` : ''}${failures ? `, ${failures} failed` : ''}`;
				scope.steps[index] = results;
			}

			pushTrace(budget, { step: label, op: step.op, ms: Date.now() - startedAt, ...(target ? { target } : {}), ...(note ? { note } : {}), ...(reads ? { reads } : {}) });
			if (!isUnlimited(budget.maxResultBytes) && exceedsLimit(budget.maxResultBytes, jsonBytes(scope.steps[index]))) {
				runEnded(`Step ${label} result exceeds the ${budget.maxResultBytes}-byte cap`);
			}
		}
		return returned;
	} finally {
		budget.stack.pop();
	}
};

// ── run records ─────────────────────────────────────────────────────────────

// The run record is a debug copy outside the storage ledger, so it keeps small
// values and only notes the size of larger ones. The caller always gets the
// whole result.
const RUN_RECORD_INPUT_BYTES = 64 * 1024;
const RUN_RECORD_RESULT_BYTES = 256 * 1024;

const capBytes = (value: unknown, maxBytes: number): unknown => {
	if (value === undefined) return null;
	return jsonBytes(value) <= maxBytes ? value ?? null : { truncated: true, bytes: jsonBytes(value) };
};

export const writeRunRecord = async (
	viewer: Viewer,
	actionId: string,
	crystal: Record<string, unknown>,
	runId: string
): Promise<boolean> => {
	// The runner's inputs and result can be in the error text, so only its kind is logged.
	const lost = (error: any) => {
		console.error('[actions] a run record could not be saved', { actionId, runId, reason: String(error?.name || 'Error'), code: error?.code ?? null });
		return false;
	};
	let things: Awaited<ReturnType<typeof getThingsCollection>>;
	try { things = await getThingsCollection(); }
	catch (error) { return lost(error); }
	// Direct insert (newThingDoc posture): action-run is PROTECTED, so
	// createThing refuses it by design. storageClass control = operational
	// telemetry (CI-event precedent), hard-capped by the byte limits above.
	const saved = await things
		.insertOne({
			...newThingDoc('action-run', { ownerId: viewer!.id, targetId: actionId, crystal, shareId: runId }),
			storageClass: 'control'
		} as any)
		.then(() => true, lost); // a failed audit write must not mask the run result

	// The record lands at the END of the run, so the action it names can have
	// been deleted at any point WHILE the program was executing (a run gets up
	// to timeoutMs). The delete cascade only takes the trail it can SEE:
	// discoverCascadeDescendants and deleteDrainedRootAtomically both snapshot
	// before this insert exists. createThing survives that race because it
	// transacts its insert together with a touch of the target doc, so a
	// concurrent cascade cannot commit an orphan between the two writes
	// (things.ts) — this direct insert writes no parent doc, so there is no
	// write conflict to make Mongo retry either side.
	//
	// An orphan is PERMANENT: the retention prune only ever fires during a run
	// OF THAT ACTION (gone), action-run is PROTECTED so no route lets its owner
	// delete one, and storageClass 'control' keeps it off the storage ledger.
	// So reconcile in the direction the delete already chose. Deliberately NOT
	// owner-scoped: a public action is owned by its author while the run record
	// is owned by the invoker.
	//
	// This closes the realistic window — the whole duration of the run. It does
	// not close commit ordering: a record that lands after the root-delete
	// transaction's snapshot but is read back before that transaction commits
	// still strands. That residue is one round trip wide instead of one run
	// wide, and the cascade owns the other interleaving — a record committed
	// before the snapshot BLOCKS the root delete, and the re-walk removes it.
	try {
		const parent = await things.findOne({ shareId: actionId } as any, { projection: { _id: 1 } });
		if (!parent) {
			await things.deleteOne({ shareId: runId, thingtime: 'action-run' } as any);
			return false;
		}
	} catch {
		// best-effort like the insert — never mask the run result
	}

	// Bound accumulation (issueAppToken posture): keep the newest N records for
	// this (owner, action) and drop the rest. The CI-event precedent this kind
	// borrows its storageClass from is written by trusted webhook deliveries as
	// ownerId 'system'; THIS one is minted by an authenticated user at up to
	// actions.run's 60/min, and 'control' takes it out of the storage ledger
	// entirely — so per-record byte caps alone leave the trail unbounded.
	// Same scope, filter and sort as listActionRuns, so what survives is
	// exactly what the history endpoint can still show.
	//
	// Best-effort like the insert: a failed prune must not mask the run result.
	// Racing runs of one action can briefly overshoot N (each keeps its own
	// newest-N view); the next run prunes the drift. Deleting directly is
	// correct here for the same reason inserting directly is — these records
	// were never ledger-accounted, so there is nothing to refund.
	try {
		const scope = { ownerId: viewer!.id, thingtime: 'action-run', targetId: actionId };
		const keep = await things
			.find(scope as any, { projection: { shareId: 1 } })
			.sort({ createdAt: -1, shareId: 1 })
			.limit(MAX_ACTION_RUNS_RETAINED)
			.toArray();
		// Never widen to "delete everything" on an empty read: $nin: [] matches
		// every doc in scope, so a read that came back empty for any reason
		// other than "there are none" would take the whole trail with it.
		if (keep.length >= MAX_ACTION_RUNS_RETAINED) {
			await things.deleteMany({ ...scope, shareId: { $nin: keep.map((doc: any) => doc.shareId) } } as any);
		}
	} catch {
		// leave the surplus for the next run to prune
	}
	return saved;
};

// ── entry point ─────────────────────────────────────────────────────────────

/** Reads each Action that this one can call, at any depth, into `children`. Answers
 * the first that waits for a review, so that no step runs before one that cannot.
 * The run then uses what was read here: an Action writes data only, never an Action. */
const childrenWait = async (viewer: Viewer, program: ActionProgram, options: { ownedOnly: boolean; approvedOnly: boolean }, children: Map<string, ActionProgram>): Promise<ReviewNeeded | null> => {
	for (const step of program.steps) {
		const reference = step.op === 'actions.invoke' || step.op === 'each' ? String(step.action) : null;
		if (!reference || children.has(reference)) continue;
		const child = await resolveActionProgram(viewer, reference, options);
		// Any other refusal belongs to its step, which may never run.
		if (isFail(child)) { if ('reason' in child && child.reason === 'review_needed') return child as ReviewNeeded; continue; }
		children.set(reference, child);
		const waits = await childrenWait(viewer, child, options, children);
		if (waits) return waits;
	}
	return null;
};

export type InspectActionProgramResult = Fail | {
	ok: true; id: string; name: string; actionKey: string | null; effects: ActionEffects;
	runtime: 'browser' | 'server'; inputs: Record<string, unknown>[];
	/** Of the program that was read (`approvalHash`): a changed one has another. */
	hash: string;
};

// The program's identity + derived effects WITHOUT running it — what Lopu's
// confirmation gate reads before run_action (a deleting program needs the
// user's approval first). Same deliberate-path resolution as runAction.
export const inspectActionProgram = async (viewer: Viewer, reference: string): Promise<InspectActionProgramResult> => {
	const program = await resolveActionProgram(viewer, reference, { inspect: true });
	if (isFail(program)) return program;
	return {
		ok: true,
		id: program.id,
		name: program.name,
		actionKey: typeof program.crystal.actionKey === 'string' ? program.crystal.actionKey : null,
		runtime: program.crystal.runtime === 'browser' ? 'browser' : 'server',
		inputs: program.inputs,
		effects: deriveActionEffects(program.steps),
		hash: program.hash
	};
};

export const newActionRunId = (key: string = randomUUID()): string => `${ACTION_RESERVED_ID_PREFIX}run-${key}`;

const executeActionRun = async (
	viewer: Viewer,
	request: { action?: unknown; inputs?: unknown; source?: unknown; execution?: unknown; executionVersion?: unknown },
	shared?: SharedComposition,
	context?: { firstPartyActorId?: string; activation?: { actionRevision: string; dayInput?: string }; browserOnly?: boolean; assertAuthorized?: () => Promise<void>; operationPolicy?: ActionOperationPolicy; delegated?: DelegatedRunContext; app?: AppRunContext }
): Promise<RunActionResult> => {
	// Shared programs receive neither the author's nor the visitor's private
	// account authority. Only stored composition reads are added below.
	if (shared) viewer = { id: '' };
	if (!viewer) return fail(401, 'Running actions requires signing in');
	// 'component' = the delegated path (a click inside rendered markup). The
	// flag only ever NARROWS resolution, so honouring a client-supplied value
	// is safe: the viewer's own client always sends it, and a caller who omits
	// it is acting as themselves on their own behalf.
	const activation = request.source === 'activation';
	if (activation && (shared || viewer.pat || context?.firstPartyActorId !== viewer.id || !context.activation?.actionRevision))
		return fail(403, 'Page activation requires the current owning account and saved opt-in');
	const delegated = context?.delegated;
	const ownedOnly = request.source === 'component' || activation || !!delegated;
	const app = shared ? undefined : context?.app;
	const program = await resolveActionProgram(viewer, typeof request.action === 'string' ? request.action : '', { ownedOnly, privateRevision: activation ? context?.activation?.actionRevision : undefined, shared, included: app?.included?.action });
	if (isFail(program)) return program;
	// `appData` is a promise about where data goes, so it never runs without its folder.
	const confined = program.crystal.appData === true;
	if (confined && (!app || activation || delegated)) return fail(409, APP_PAGE_NEEDED);
	if (!confined && app?.required) return fail(409, 'This Action does not keep its data in an app data folder');
	// Run exactly the program the owner approved, even if it changed a moment ago.
	if (delegated && (program.id !== delegated.actionId || actionProgramHash(program.crystal) !== delegated.program))
		return fail(409, RUN_REVIEW_NEEDED);

	// Automatic and retried runs may read and ensure a stable identity, never
	// invoke an arbitrary child program or repeat a non-idempotent effect.
	if (activation && program.steps.some(step => !['compute', 'fail', 'return', 'things.get', 'things.search', 'things.ensure'].includes(step.op) &&
		!(step.op === 'http.request' && step.method === 'GET')))
		return fail(403, 'Page activation can only read or ensure saved data');
	if (activation && program.steps.some(step => step.op === 'things.ensure' &&
		!(step.each === undefined
			? stableActivationEnsureKey(step.key, context?.activation?.dayInput)
			: stableActivationEnsureBatch(step.key, step.each, context?.activation?.dayInput))))
		return fail(403, 'Page activation ensure needs a literal key, the saved civil-date input, or keys from its civil-date range');

	// The person running an Action supplies the tier. A visitor using a shared
	// page runs on its owner's plan, like everything else on that page.
	const tier = await accountFeatureLimits(shared ? { id: shared.root.ownerId } : { id: viewer.id });
	const limits = actionRunLimits(program.crystal, tier);

	if (!isUnlimited(limits.maxInputBytes) && exceedsLimit(limits.maxInputBytes, jsonBytes(request.inputs ?? {}))) {
		return fail(413, `Inputs exceed this action's ${limits.maxInputBytes}-byte cap`);
	}
	const validated = validateRunInputs(program.inputs, request.inputs, tier.actionInputTextChars);
	if (isFail(validated)) return validated;
	if (!isUnlimited(limits.maxInputBytes) && exceedsLimit(limits.maxInputBytes, jsonBytes(validated.inputs))) return fail(413, `Resolved inputs exceed this action's ${limits.maxInputBytes}-byte cap`);
	if (context?.browserOnly && program.crystal.runtime !== 'browser') return fail(409, 'Use a browser Action when composing browser flows');
	if (program.crystal.runtime === 'browser') {
		if (shared || program.ownerId !== viewer.id || viewer.pat || context?.firstPartyActorId !== viewer.id) return fail(403, 'Browser flows require your own Action and a first-party session');
		// Account routes always answer from the home database, so a browser run works only there.
		if (isCustomMongoEndpointActive()) return fail(409, 'Browser flows run only on the home database. Select the home database to run this Action');
		if (request.execution !== 'browser') return fail(409, 'This Action runs in the browser. Use a client supporting api.actions-run 1.7.0');
		if (browserActionMinimumVersion(program.crystal) !== '1.7.0' && !capabilitySatisfies(typeof request.executionVersion === 'string' ? request.executionVersion : undefined, browserActionMinimumVersion(program.crystal)))
			return fail(409, `This Action needs a client supporting api.actions-run ${browserActionMinimumVersion(program.crystal)} for its configured limits`);
		// The client never chooses the folder: it is worked out here from the opened page.
		let appFolderId: string | undefined;
		if (usesAppDataFolder(program.steps)) {
			if (!app) return fail(409, APP_PAGE_NEEDED);
			const folder = await app.folder();
			if (isFail(folder)) return folder;
			appFolderId = folder.folderId;
		}
		// This is preparation, not execution. Do not record a successful run.
		return { ok: true, status: 'prepared', execution: 'browser', actionId: program.id, viewer: { id: viewer.id, username: viewer.username }, program: program.crystal, inputs: validated.inputs, featureLimits: featureLimitsToWire(tier), ...(appFolderId ? { app: { dataFolderId: appFolderId } } : {}) };
	}

	let appFolderId: string | undefined;
	if (confined && app) {
		const folder = await app.folder();
		if (isFail(folder)) return folder;
		appFolderId = folder.folderId;
	}
	const children = new Map<string, ActionProgram>(), approvedOnly = !shared && program.ownerId === viewer.id;
	const waits = shared ? null : await childrenWait(viewer, program, { ownedOnly, approvedOnly }, children);
	if (waits) return waits;
	const runId = shared ? `shared-run-${randomUUID()}` : app?.runId ?? newActionRunId();
	let admission: Awaited<ReturnType<typeof actionTimelineRecorder.begin>> | null = null;
	if (!shared) {
		try { admission = await actionTimelineRecorder.begin(viewer.id, program.id, runId, program.name); }
		catch (error) {
			return fail(error instanceof StorageMutationError ? error.status : 503,
				'Action did not run because its History could not be saved. Check account storage and try again.');
		}
	}
	const startedAt = new Date();
	const budget: ActionBudget = {
		assertAuthorized: context?.assertAuthorized,
		operationPolicy: appFolderId ? app!.confine(appFolderId) : context?.operationPolicy,
		app: app && { ...app, folderId: appFolderId },
		actor: delegated?.visitor,
		// Unlimited time still ends with the host's own request limit.
		deadline: Date.now() + (tighterLimit(limits.timeoutMs, HOST_RUN_MS) as number),
		opsRemaining: limits.maxOperations,
		maxDepth: limits.maxDepth,
		childActionsRemaining: limits.maxChildActions,
		maxResultBytes: limits.maxResultBytes,
		maxInputBytes: limits.maxInputBytes,
		tier,
		guard: createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes: freeHeapBytes }),
		opsUsed: 0,
		depthUsed: 0,
		childActionsUsed: 0,
		trace: [],
		children,
		approvedOnly,
		stack: [],
		ownedOnly,
		shared,
		expressionNodes: { nodes: tier.actionComputeNodes }
	};

	let status: 'ok' | 'error' = 'ok';
	let result: unknown = null;
	let errorMessage: string | undefined;
	let authoredFailure = false;
	try {
		result = await executeProgram(viewer, program, validated.inputs, budget, '');
		if (!isUnlimited(limits.maxResultBytes) && exceedsLimit(limits.maxResultBytes, jsonBytes(result))) {
			status = 'error';
			errorMessage = `Result exceeds the ${limits.maxResultBytes}-byte cap`;
			result = null;
		}
	} catch (error) {
		status = 'error';
		authoredFailure = error instanceof AuthoredActionFailure;
		errorMessage = (error instanceof WorkGuardError ? guardMessage(error) : error instanceof Error ? error.message : String(error)).slice(0, MAX_ACTION_RUN_ERROR_CHARS);
		result = null;
	}
	const durationMs = Math.max(0, Date.now() - startedAt.getTime());
	const history = admission ? await actionTimelineRecorder.finish(admission, {
		status, durationMs, opsUsed: budget.opsUsed, depthUsed: budget.depthUsed, childActionsUsed: budget.childActionsUsed
	}) : undefined;

	// The bounded debug cache is supplementary. Canonical Timeline outcomes
	// survive pruning/deleting this cache and omit its sensitive runtime data.
	const recorded = shared || await writeRunRecord(viewer, program.id, {
		status,
		...(delegated ? { mode: 'delegated', runBy: delegated.visitor } : appFolderId ? { mode: 'app-data', folderId: appFolderId } : {}),
		startedAt: startedAt.toISOString(),
		durationMs,
		opsUsed: budget.opsUsed,
		depthUsed: budget.depthUsed,
		childActionsUsed: budget.childActionsUsed,
		...(errorMessage ? { error: errorMessage } : {}),
		inputs: capBytes(validated.inputs, RUN_RECORD_INPUT_BYTES),
		result: budget.usedLookup ? { omitted: 'External lookup results are transient' } : capBytes(result, RUN_RECORD_RESULT_BYTES),
		trace: budget.trace
	}, runId);

	// Save every ordinary run, including successful component refreshes.
	// Quiet delivery never means missing history. Await the non-throwing writer
	// so a serverless response cannot cut off the history write. Shared runs
	// are anonymous, ephemeral interactions and never write account history.
	if (!shared) {
		const actionKey =
			typeof program.crystal.actionKey === 'string' && program.crystal.actionKey.trim() ? program.crystal.actionKey.trim() : program.id;
		const opsLabel = `${budget.opsUsed} op${budget.opsUsed === 1 ? '' : 's'}`;
		await emitSystemNotification({
			// A page opening must not ring the owner's bell each time, even when it fails.
			// Somebody else's page can show an unread count, so its app-data runs never change one.
			historyOnly: (ownedOnly && status === 'ok') || !!delegated?.load || !!app?.included,
			recipientId: viewer.id,
			type: 'action-run',
			title: status === 'ok' ? `Action “${program.name}” finished ✅` : `Action “${program.name}” failed 🌧️`,
			preview: status === 'ok' ? `${durationMs} ms · ${opsLabel}` : errorMessage || 'The run stopped with an error.',
			href: app?.included && appFolderId ? `/things?folder=${encodeURIComponent(appFolderId)}` : `/actions/${encodeURIComponent(actionKey)}`,
			targetId: runId,
			outcome: status
		}).catch(() => {});
	}

	return {
		ok: true,
		runId,
		...(recorded ? {} : { runSaved: false as const }),
		...(history ? { history } : {}),
		status,
		actionId: program.id,
		...(budget.usedLookup ? { cache: 'no-store' as const } : {}),
		result,
		...(errorMessage ? { error: errorMessage } : {}),
		durationMs,
		opsUsed: budget.opsUsed,
		depthUsed: budget.depthUsed,
		childActionsUsed: budget.childActionsUsed,
		trace: budget.trace,
		...(delegated && authoredFailure ? { authoredFailure: true as const } : {})
	};
};

export const runAction = (...args: Parameters<typeof executeActionRun>): Promise<RunActionResult> =>
	withTimelineMutationContext(args[2] ? null : args[0]?.id ?? null, 'action', async () => {
		const result = await executeActionRun(...args), viewer = args[0];
		return result.ok === false && 'reason' in result && result.reason === 'review_needed' && viewer ? askForReview(viewer, result as ReviewNeeded, !viewer.pat && !args[3]?.delegated) : result;
	}, args[3]?.delegated?.visitor.id);

// ── run history ─────────────────────────────────────────────────────────────

export type ActionRunSummary = {
	id: string;
	actionId: string | null;
	status: string;
	startedAt: string | null;
	durationMs: number | null;
	opsUsed: number | null;
	error: string | null;
	// set when another person ran it with the owner's authority
	mode?: 'delegated' | 'app-data';
	// set when the run kept its data in the runner's own app data folder
	folderId?: string;
	runBy?: { id: string; username: string | null };
	trace: ActionRunTraceEntry[];
	result: unknown;
	inputs: unknown;
	createdAt: string | null;
};

// action-run is PROTECTED (invisible to generic reads), so history has its
// own read model: the viewer's OWN runs, optionally for one action, newest
// first. One indexed query ({ targetId, thingtime, createdAt } is covered by
// the shared child index).
export const listActionRuns = async (
	viewer: Viewer,
	query: { action?: string | null; run?: string | null; limit?: number }
): Promise<Fail | { ok: true; runs: ActionRunSummary[] }> => {
	if (!viewer) return fail(401, 'Sign in to see your action runs');
	const limit = Math.max(1, Math.min(Number(query.limit) || 20, MAX_ACTION_RUN_HISTORY));
	const filter: Record<string, unknown> = { ownerId: viewer.id, thingtime: 'action-run' };
	if (typeof query.action === 'string' && query.action.trim()) filter.targetId = query.action.trim();
	if (typeof query.run === 'string' && query.run.trim()) filter.shareId = query.run.trim();
	const things = await getThingsCollection();
	const docs = await things
		.find(filter as any)
		.sort({ createdAt: -1, shareId: 1 })
		.limit(limit)
		.toArray();
	return {
		ok: true,
		runs: docs.map((doc: any) => {
			const crystal = (doc.crystal || {}) as Record<string, unknown>;
			return {
				id: doc.shareId,
				actionId: doc.targetId || null,
				status: typeof crystal.status === 'string' ? crystal.status : 'ok',
				startedAt: typeof crystal.startedAt === 'string' ? crystal.startedAt : null,
				durationMs: typeof crystal.durationMs === 'number' ? crystal.durationMs : null,
				opsUsed: typeof crystal.opsUsed === 'number' ? crystal.opsUsed : null,
				error: typeof crystal.error === 'string' ? crystal.error : null,
				...(crystal.mode === 'delegated' ? { mode: 'delegated' as const, runBy: crystal.runBy as ActionRunSummary['runBy'] } : {}),
				...(crystal.mode === 'app-data' ? { mode: 'app-data' as const, ...(typeof crystal.folderId === 'string' ? { folderId: crystal.folderId } : {}) } : {}),
				trace: Array.isArray(crystal.trace) ? (crystal.trace as ActionRunTraceEntry[]) : [],
				result: crystal.result ?? null,
				inputs: crystal.inputs ?? null,
				createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null
			};
		})
	};
};
