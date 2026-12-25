import { ACL_OWNER, isProtectedThingtime } from '~/schemas/registry';
import { findUserById } from '../auth/users';
import { getThingsCollection } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { readApproval, reviewNeeded } from '../things/contentApproval';
import { contentExecutionHeld } from '../things/contentExecutionGate';
import { appRootOf, hasAppConsent } from '../things/appConsent';
import { trustedOwnData } from '../things/appDataMembership';
import { runGrantAllows } from '../things/relationalAcl';
import { claimReceipt, finishReceipt, keptAnswer, pruneReceipts, readReceipt, receiptBody, releaseReceipt } from '../things/requestReceipt';
import type { ThingDoc, UpdatedAction, Viewer } from '../things/things';
import { groupIdsOf } from '../users/social';
import { resolveSchemaRef, runAction, type ActionOperationPolicy, type ActionTarget } from './execute';
import { drawnWaits, pageWaits } from './renderedRun';
import { askForReview } from '../things/contentReview';
import type { SharedComposition } from './sharedComposition';
import {
	ORDINARY, PAGE_REVIEW_NEEDED, RUN_REVIEW_NEEDED, allowsField, matchingRules, mayLoad, readRunScope, reviewableProgram, ruleClause, runScopeRefusal, sanitizeRunScope, writeRunScope,
	type RunCreateRule, type RunScope, type RunTargetRule, type SavedRunScope
} from './runScope';

// One Action, run with its owner's authority, for a person the owner chose.
//
// The run grant decides who, the saved scope decides what, and both are read
// again before every step. The viewer passed to the executor is the OWNER, so
// nothing here may rely on the ordinary permission checks alone: the owner can
// read and write far more than the approved scope.

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

const NOT_AVAILABLE = 'This Action is not available to you';
const COULD_NOT_FINISH = 'This Action could not finish';
const OUT_OF_SCOPE = 'That Thing is not available to this Action. It can only use Things its owner owns and has approved';

export type DelegatedVisitor = { id: string; username: string };

const quoted = (fields: string[]): string => fields.map((field) => `"${field.slice(0, 80)}"`).join(', ');

/** Pure policy over an approved scope; `load` reads one raw stored Thing. */
export const delegatedPolicy = (scope: RunScope, load: (id: string) => Promise<ThingDoc | null>): ActionOperationPolicy => {
	const refuse = (message: string): never => { throw new Error(message); };
	const inScope = (rules: RunTargetRule[], target: ActionTarget): RunTargetRule[] => {
		const rulesFor = matchingRules(rules, target);
		return rulesFor.length ? rulesFor : refuse(OUT_OF_SCOPE);
	};
	const target = async (id: string, rules: RunTargetRule[]) => {
		const doc = await load(id);
		// Missing, another owner's and out of scope all answer the same.
		if (!doc) return refuse(OUT_OF_SCOPE);
		return { doc, rules: inScope(rules, { id: doc.shareId, crystal: doc.crystal, folderId: doc.folderId }) };
	};
	return {
		step: async () => {},
		access: async (id, operation) => {
			if (operation === 'delete') refuse('This Action cannot delete Things for other people');
			await target(id, operation === 'update' ? scope.update : scope.read);
		},
		create: async (schemaId, values) => {
			// The step's schema decides these; a different value would be dropped.
			if (values.schemaId !== undefined && values.schemaId !== schemaId) refuse('This Action cannot change which schema a Thing uses');
			const names = Object.keys(values);
			const rules = scope.create.filter((rule) => rule.schemaId === schemaId);
			if (!rules.length) refuse('The owner has not approved creating this kind of Thing');
			const rule = rules.find((entry: RunCreateRule) => names.every((name) => allowsField(entry, name)));
			if (!rule) return refuse(`The owner has not approved setting ${quoted(names.filter((name) => !rules.some((entry) => allowsField(entry, name))).slice(0, 5)) || 'these fields together'}`);
			return { acl: [ACL_OWNER], folderId: rule.folderId };
		},
		update: async (id, values, current) => {
			const found = await target(id, scope.update);
			const updatedAt = new Date(found.doc.updatedAt).toISOString();
			if (!current.updatedAt || new Date(current.updatedAt).toISOString() !== updatedAt) refuse('That Thing changed while this Action was running. Try again.');
			const before = (found.doc.crystal || {}) as Record<string, unknown>;
			if (['schema', 'schemaId'].some((key) => values[key] !== undefined && values[key] !== before[key])) refuse('This Action cannot change which schema a Thing uses');
			// All values must fit one rule: two narrow approvals never add up to a wider one.
			const names = Object.keys(values);
			if (!found.rules.some((rule) => names.every((name) => allowsField(rule, name))))
				refuse(`The owner has not approved changing ${quoted(names.filter((name) => !found.rules.some((rule) => allowsField(rule, name))).slice(0, 5)) || 'these fields together'}`);
			return { expectedUpdatedAt: updatedAt };
		},
		search: async (_schema, _scope, fields, folderId) => {
			// Filtering or sorting by a hidden field would reveal its value.
			const rules = scope.read.filter((rule) => fields.every((field) => allowsField(rule, field)));
			if (!rules.length) {
				const hidden = fields.filter((field) => !scope.read.some((rule) => allowsField(rule, field)));
				refuse(scope.read.length && hidden.length ? `The owner has not approved searching by ${quoted(hidden)}` : 'The owner has not approved this search');
			}
			if (folderId && !rules.some((rule) => rule.folderId === folderId)) refuse(`The owner has not approved searching by ${quoted(['folderId'])}`);
			return [ORDINARY, trustedOwnData(), { $or: rules.map(ruleClause) }];
		},
		project: (thing, written) => {
			const crystal = (thing.crystal || {}) as Record<string, unknown>;
			const rules = matchingRules(scope.read, thing);
			// A Thing that left the approved scope since the check is out of reach.
			if (!written && !rules.length) refuse(OUT_OF_SCOPE);
			return Object.fromEntries(Object.entries(crystal).filter(([field]) =>
				rules.some((rule) => allowsField(rule, field)) || (!!written && Object.prototype.hasOwnProperty.call(written, field))));
		}
	};
};

type Authorized = { ok: true; action: ThingDoc; owner: { id: string; username: string }; scope: SavedRunScope; program: string; revision: string };
type Refused = Fail & { granted: boolean; waits?: { id: string; owner: { id: string; username: string } } };

/** Everything that must be true now: the Action, the grant, the scope and the program.
 * `loadedBy` is the stored page that opened, when nobody pressed anything. Then the
 * owner must also have allowed it, and the visitor must have agreed for this app. */
const authorize = async (visitor: DelegatedVisitor, actionId: string, loadedBy?: ThingDoc): Promise<Authorized | Refused> => {
	const missing: Refused = { ...fail(404, NOT_AVAILABLE), granted: false };
	if (isCustomMongoEndpointActive()) return missing;
	const things = await getThingsCollection();
	const action = await things.findOne({ ...ORDINARY, shareId: actionId, thingtime: 'action' } as any) as unknown as ThingDoc | null;
	if (!action || action.ownerId === visitor.id || !await runGrantAllows(things, action, { ...visitor, groupIds: action.runAclGeneration ? await groupIdsOf(visitor.id) : new Set() })) return missing;
	const review: Refused = { ...fail(409, RUN_REVIEW_NEEDED), granted: true };
	const [scope, owner] = await Promise.all([readRunScope(things, action), findUserById(action.ownerId)]);
	// The agreement names the page's owner, so only that owner's Actions count.
	if (loadedBy && (!scope?.load || loadedBy.ownerId !== action.ownerId || !await hasAppConsent(things, visitor.id, await appRootOf(things, loadedBy), 'page-load'))) return missing;
	if (await contentExecutionHeld(action as any)) return review;
	if (!scope || !owner) return review;
	// The scope is bound to the program, the approval to all that the owner saw.
	if (!(await readApproval(things, action, action.ownerId)).approved) return { ...review, waits: { id: action.shareId, owner: { id: action.ownerId, username: owner.username } } };
	const reviewed = reviewableProgram(action.crystal);
	if (reviewed.ok === false || reviewed.program !== scope.program || runScopeRefusal(reviewed.crystal)) return review;
	return { ok: true, action, owner: { id: action.ownerId, username: owner.username }, scope, program: scope.program, revision: scope.revision };
};

type DelegatedOutcome = { ok: true; runId: string; status: 'ok' | 'error'; mode: 'delegated'; result: unknown; error?: string };
/** Why a repeated request id got no answer, for the page that sent it. */
export type RepeatReason = 'result-unknown' | 'already-ran' | 'request-id-reused';
export type DelegatedRunResult = (Fail & { granted: boolean; reason?: RepeatReason | 'owner_review_needed' }) | DelegatedOutcome;

export const runDelegatedAction = async (visitor: DelegatedVisitor, request: { action: string; inputs?: unknown; page?: { root: ThingDoc; viewer: NonNullable<Viewer> }; loadedBy?: ThingDoc; requestId?: string }): Promise<DelegatedRunResult> => {
	const authorized = await authorize(visitor, request.action, request.loadedBy);
	// A page that may not load this way keeps its ordinary read-only run. One whose
	// Action waits for its owner does not: what is on the screen stays.
	if (authorized.ok === false) {
		const { waits, ...refusal } = authorized;
		if (waits) await askForReview(waits.owner, reviewNeeded(`/actions/${encodeURIComponent(waits.id)}`, [waits.id], ''));
		return refusal;
	}
	const { action, owner, scope, program, revision } = authorized;
	const things = await getThingsCollection();
	// One run per request id. Claimed before the first step, so a run whose end
	// nobody saw is reported as unknown and never repeated.
	const { requestId } = request, purpose = `run:${action.shareId}`;
	if (requestId) {
		const refuse = (reason: RepeatReason, error: string) => ({ ...fail(409, error), granted: true, reason });
		const body = receiptBody(request.inputs ?? null);
		if (!await claimReceipt(things, visitor.id, purpose, requestId, action.shareId, { body })) {
			const receipt = await readReceipt(things, visitor.id, purpose, requestId);
			if (receipt && receipt.body !== body) return refuse('request-id-reused', 'This request id was already used with other inputs');
			const earlier = receipt?.outcome as { revision: string; answer?: DelegatedOutcome } | undefined;
			if (!earlier) return refuse('result-unknown', 'This was already sent and its result is not known. Check whether it worked before trying again.');
			// Its fields were approved under another scope: say it ran, show nothing.
			if (earlier.revision !== revision) return refuse('already-ran', 'This already ran. What it may show you has changed since then.');
			return earlier.answer ?? refuse('already-ran', 'This already ran. Its answer was not kept.');
		}
	}
	const waiting = request.page ? await pageWaits(request.page.viewer, request.page.root) : [];
	if (request.page && waiting.length) {
		await askForReview(owner, drawnWaits(request.page.root.shareId, waiting));
		if (requestId) await releaseReceipt(things, visitor.id, purpose, requestId);
		return { ...fail(409, PAGE_REVIEW_NEEDED), granted: true, reason: 'owner_review_needed' };
	}
	const policy = delegatedPolicy(scope, async (id) => {
		const doc = await things.findOne({ ...ORDINARY, ...trustedOwnData(), shareId: id, thingtime: 'data', ownerId: owner.id } as any) as unknown as ThingDoc | null;
		return doc && !isProtectedThingtime(doc.thingtime || []) ? doc : null;
	});
	const result = await runAction(owner, { action: action.shareId, inputs: request.inputs }, undefined, {
		delegated: { actionId: action.shareId, program, visitor, ...(request.loadedBy ? { load: true as const } : {}) },
		operationPolicy: policy,
		assertAuthorized: async () => {
			const current = await authorize(visitor, action.shareId, request.loadedBy);
			if (current.ok === false || current.revision !== revision || current.program !== program) throw new Error('Access to this Action changed while it was running');
		}
	});
	// The executor refuses only before the first step, so these may be tried again.
	if (requestId && (result.ok === false || result.status === 'prepared')) await releaseReceipt(things, visitor.id, purpose, requestId);
	// Only the program's own words and its return value reach the visitor. The
	// owner sees the full error and trace on the run record.
	if (result.ok === false) return { ...fail(result.status, result.status === 400 || result.error === RUN_REVIEW_NEEDED ? result.error : COULD_NOT_FINISH), granted: true };
	if (result.status === 'prepared') return { ...fail(409, RUN_REVIEW_NEEDED), granted: true };
	const run: DelegatedOutcome = {
		ok: true, runId: result.runId, status: result.status, mode: 'delegated', result: result.result,
		...(result.status === 'error' ? { error: result.authoredFailure && result.error ? result.error : COULD_NOT_FINISH } : {})
	};
	// The run is over either way; without this a retry says the result is unknown.
	if (requestId) {
		await finishReceipt(things, visitor.id, purpose, requestId, { revision, ...keptAnswer(run) }).catch(() => {});
		await pruneReceipts(things, visitor.id, action.shareId);
	}
	return run;
};

/** What a visitor may do through one opened page. For display only: every run is
 * authorized again. Null when none of the page owner's Actions are theirs to run. */
export type PageDelegation = {
	owner: string;
	/** The visitor agreed that this app's reads may run when it opens. */
	agreed: boolean;
	actions: { id: string; name: string; refs: string[]; ready: boolean; load: boolean }[];
};

export const pageDelegation = async (visitor: DelegatedVisitor, viewer: NonNullable<Viewer>, page: { id: string; ownerId: string }, compose: () => Promise<Fail | SharedComposition>): Promise<PageDelegation | null> => {
	if (page.ownerId === visitor.id || page.ownerId === 'system' || isCustomMongoEndpointActive()) return null;
	const things = await getThingsCollection();
	// Most owners granted nothing: answer them without walking the page.
	if (!await things.findOne({ ...ORDINARY, ownerId: page.ownerId, thingtime: 'action', runAclGeneration: { $exists: true } } as any, { projection: { _id: 1 } })) return null;
	const composition = await compose();
	if ('error' in composition) return null;
	const refs = new Map<string, string[]>();
	for (const [ref, action] of composition.actions) if (action.ownerId === page.ownerId && action.runAclGeneration) refs.set(action.shareId, [...(refs.get(action.shareId) ?? []), ref]);
	const actions: PageDelegation['actions'] = [];
	let owner = '';
	for (const [id, names] of refs) {
		const current = await authorize(visitor, id);
		if (current.ok === false && !current.granted) continue;
		const name = composition.actions.get(id)?.crystal?.name;
		if (current.ok) owner = current.owner.username;
		actions.push({ id, name: typeof name === 'string' ? name : 'Action', refs: names, ready: current.ok, load: current.ok && current.scope.load });
	}
	if (!actions.length) return null;
	if (actions.some((action) => action.ready) && (await pageWaits(viewer, composition.root)).length) for (const action of actions) action.ready = action.load = false;
	return {
		owner: owner || (await findUserById(page.ownerId))?.username || '', actions,
		agreed: actions.some((action) => action.load) && await hasAppConsent(things, visitor.id, await appRootOf(things, composition.root), 'page-load')
	};
};

// ── the owner's review ──────────────────────────────────────────────────────

/** One thing the program does to one schema, for the owner to tick. */
export type RunScopeOption = { schemaId: string; schema: string; fields: string[]; folders: { id: string; name: string }[] };
export type RunScopeReview = {
	ok: true;
	actionId: string;
	/** Send this back when saving: it names exactly the program that was reviewed. */
	program: string;
	/** Why nobody else can run this program, or null. */
	reason: string | null;
	scope: SavedRunScope | null;
	/** False when the Action changed after the owner approved it. */
	current: boolean;
	options: Record<keyof RunScope, RunScopeOption[]>;
	/** Operations whose schema the program does not declare; they need rules by folder or id. */
	undeclared: (keyof RunScope)[];
};

const ownedAction = async (owner: DelegatedVisitor, actionId: string) => {
	const things = await getThingsCollection();
	const action = await things.findOne({ ...ORDINARY, shareId: actionId, ownerId: owner.id, thingtime: 'action' } as any) as unknown as ThingDoc | null;
	return { things, action };
};

type Capabilities = { capability: string; schemas?: string[] }[];
/** What one step does to Things. fields is null when only the run decides them. */
const usesOf = (step: Record<string, any>, capabilities: Capabilities): { operation: keyof RunScope; refs: string[]; fields: string[] | null } | null => {
	const operation = step.op === 'things.create' ? 'create' : step.op === 'things.update' ? 'update' : ['things.get', 'things.search'].includes(step.op) ? 'read' : null;
	if (!operation) return null;
	return {
		operation, refs: typeof step.schema === 'string' ? [step.schema] : capabilities.find((entry) => entry.capability === `things.${operation}`)?.schemas ?? [],
		fields: operation === 'read'
			? [...Object.keys(step.where || {}), ...Object.keys(step.match || {}), ...(step.sort && !['createdAt', 'updatedAt'].includes(step.sort.field) ? [step.sort.field] : [])]
			: step.values && typeof step.values === 'object' && !Array.isArray(step.values) && !step.values.ttExpr ? Object.keys(step.values) : null
	};
};

/** Every step names a schema and fields that one approved rule covers. Anything
 * that cannot be shown to fit does not. Runs are held to the scope regardless. */
const programFitsScope = async (owner: DelegatedVisitor, crystal: Record<string, unknown>, scope: RunScope): Promise<boolean> => {
	if (runScopeRefusal(crystal)) return false;
	for (const step of (crystal.steps || []) as Record<string, any>[]) {
		const uses = usesOf(step, (crystal.capabilities || []) as Capabilities);
		if (!uses) continue;
		if (!uses.refs.length) return false;
		for (const ref of uses.refs) {
			const schemaId = await resolveSchemaRef(owner, ref).then((schema) => schema.id, () => null);
			const rules = scope[uses.operation] as { schemaId?: string; fields: string[] | '*' }[];
			if (!schemaId || !rules.some((rule) => rule.schemaId === schemaId && (uses.fields ? uses.fields.every((field) => allowsField(rule, field)) : rule.fields === '*'))) return false;
		}
	}
	return true;
};

/** After the owner's own edit: keep runs on when the owner asked for that, the
 * program before the edit was the approved one, and the new one still fits. The
 * caller proves it was the owner (ownProgramEdit.ts). Every other case leaves
 * the approval on the old program, which pauses runs. */
export const keepRunsAfterOwnEdit = async (owner: DelegatedVisitor, edit: UpdatedAction): Promise<void> => {
	if (edit.ownerId !== owner.id) return;
	const things = await getThingsCollection();
	const scope = await readRunScope(things, edit);
	if (!scope?.keep) return;
	const [before, after] = [reviewableProgram(edit.before), reviewableProgram(edit.after)];
	if (before.ok === false || after.ok === false || before.program !== scope.program || after.program === scope.program) return;
	if (!await programFitsScope(owner, after.crystal, scope)) return;
	const { revision, program: _program, ...rules } = scope;
	await writeRunScope(things, edit, rules, after.program, revision);
};

const reviewOptions = async (owner: DelegatedVisitor, crystal: Record<string, unknown>) => {
	const things = await getThingsCollection();
	const steps = (crystal.steps || []) as Record<string, any>[];
	const capabilities = (crystal.capabilities || []) as Capabilities;
	const options: RunScopeReview['options'] = { read: [], create: [], update: [] };
	const undeclared = new Set<keyof RunScope>();
	const wanted = { read: new Map<string, Set<string>>(), create: new Map<string, Set<string>>(), update: new Map<string, Set<string>>() };
	for (const step of steps) {
		const uses = usesOf(step, capabilities);
		if (!uses) continue;
		const { operation, refs } = uses, literal = uses.fields ?? [];
		if (!refs.length) undeclared.add(operation);
		for (const ref of refs) {
			const fields = wanted[operation].get(ref) ?? new Set<string>();
			literal.forEach((field) => fields.add(field));
			// Values computed as a whole can name any field of the schema.
			if (operation === 'read' || !literal.length) fields.add('*');
			wanted[operation].set(ref, fields);
		}
	}
	for (const operation of ['read', 'create', 'update'] as const) {
		for (const [ref, names] of wanted[operation]) {
			let schema: { id: string; name: string };
			try { schema = await resolveSchemaRef(owner, ref); } catch { continue; }
			const known = options[operation].find((entry) => entry.schemaId === schema.id);
			const stored = names.has('*') ? await things.findOne({ shareId: schema.id, thingtime: 'schema' } as any, { projection: { 'crystal.fields.name': 1 } }) as any : null;
			const fields = [...new Set([...(known?.fields ?? []), ...(stored?.crystal?.fields ?? []).map((field: any) => field.name), ...names])].filter((name) => typeof name === 'string' && name !== '*');
			if (known) { known.fields = fields; continue; }
			const folderIds = (await things.distinct('folderId', { ...ORDINARY, ownerId: owner.id, thingtime: 'data', 'crystal.schemaId': schema.id } as any)).filter((id: unknown) => typeof id === 'string');
			const folders = folderIds.length ? await things.find({ shareId: { $in: folderIds }, ownerId: owner.id, thingtime: 'folder' } as any).project({ shareId: 1, 'crystal.name': 1 }).toArray() : [];
			options[operation].push({ schemaId: schema.id, schema: schema.name, fields,
				folders: folders.map((folder: any) => ({ id: folder.shareId, name: typeof folder.crystal?.name === 'string' ? folder.crystal.name : 'Folder' })) });
		}
	}
	return { options, undeclared: [...undeclared] };
};

export const reviewRunScope = async (owner: DelegatedVisitor, actionId: string): Promise<Fail | RunScopeReview> => {
	const { things, action } = await ownedAction(owner, actionId);
	if (!action) return fail(404, 'Action not found');
	const reviewed = reviewableProgram(action.crystal);
	if (reviewed.ok === false) return reviewed;
	const reason = runScopeRefusal(reviewed.crystal);
	const [scope, review] = await Promise.all([
		readRunScope(things, action),
		reason ? { options: { read: [], create: [], update: [] }, undeclared: [] } : reviewOptions(owner, reviewed.crystal)
	]);
	return { ok: true, actionId: action.shareId, program: reviewed.program, reason, scope, current: scope?.program === reviewed.program, ...review };
};

export const saveRunScope = async (
	owner: DelegatedVisitor,
	input: { action: string; program: unknown; expectedRevision: unknown; scope: unknown; load?: unknown; keep?: unknown }
): Promise<Fail | { ok: true; actionId: string; scope: SavedRunScope }> => {
	const parsed = sanitizeRunScope(input.scope);
	if (parsed.ok === false) return parsed;
	if (typeof input.program !== 'string' || (input.expectedRevision !== null && typeof input.expectedRevision !== 'string'))
		return fail(400, 'Pass the program and revision you reviewed');
	const load = input.load ?? false, keep = input.keep ?? false;
	if (typeof load !== 'boolean' || typeof keep !== 'boolean') return fail(400, 'load and keep must be true or false');
	if (load && !mayLoad(parsed.scope)) return fail(400, 'Only an Action that reads, and creates or changes nothing, may load when the page opens');
	const { things, action } = await ownedAction(owner, input.action);
	if (!action) return fail(404, 'Action not found');
	const reviewed = reviewableProgram(action.crystal);
	if (reviewed.ok === false) return reviewed;
	const reason = runScopeRefusal(reviewed.crystal);
	if (reason) return fail(422, reason);
	const { program, expectedRevision } = input;
	if (reviewed.program !== program) return fail(409, 'This Action changed. Reload it and review it again.');
	const saved = await writeRunScope(things, action, { ...parsed.scope, load, keep }, reviewed.program, expectedRevision as string | null);
	if (saved.ok === false) return saved;
	return { ok: true, actionId: action.shareId, scope: saved.scope };
};
