import { findUserById } from '../auth/users';
import { getThingsCollection } from '../mongodb/collections';
import { batchedLookup, batchedThingLookup, withFriendIds, withThingLink, canViewInherited, fail, isFail, mayNamePart, toPublicThings, type Fail, type ThingDoc, type Viewer } from '../things/things';
import { lendsAudience, recordsPart } from '../things/sharedParts';
import { idComesFirst } from '../webpages/componentResolutionCore';
import { compositionReferences, computedActionKeys, type CompositionReference } from './sharedCompositionCore';
import type { ComputedActions } from '~/components/ComponentsLibrary/componentTemplate';
import { canForkThing } from '~/components/Sharing/forkThingCore';
import { compositionAttachmentIds } from './compositionMediaCore';
import { accountFeatureLimits } from '../subscriptions/accountFeatureLimits';
import { exceedsLimit, featureLimitRefusal } from '../subscriptions/featureLimits';
import { SERVER_HOLD_MS, SERVER_SCAN_MS, SHARED_READ_MS, WorkGuardError } from '../../../utils/workGuard';
import { canViewHomeAttachmentTarget, type AttachmentAccessDocument } from '../attachments/attachmentAccess';

/** Everything a collaborator's save adds has to be something they can already use.
 * What a visitor is given is compared first, then every position a control or a
 * file can be written in, so moving a stored reference from a position that gives
 * visitors nothing to one that does still counts as adding it. */
export const validateSharedReferenceAdditions = async (viewer: Viewer, doc: ThingDoc, crystal: Record<string, unknown>): Promise<Fail | null> =>
	(await validateAdditions(viewer, doc, crystal, false)) ?? validateAdditions(viewer, doc, crystal, true);

const COMPUTED_ACTION = 'The Action of this control is chosen by a value, so only the owner can add it or change that value. Ask the owner to do it, or name an Action you can use directly on the control.';

// A capability may name a schema only as a label. It includes nothing.
const withoutLabels = (crystal: Record<string, any>): Record<string, any> =>
	Array.isArray(crystal.capabilities) ? { ...crystal, capabilities: crystal.capabilities.map(({ schemas: _labels, ...capability }: Record<string, unknown>) => capability) } : crystal;

/** Whom the owner's names are read as. A token with a limit finds what its owner
 * would find, and is then asked about each part. */
const ownerReader = async (id: string): Promise<Viewer> => withFriendIds({ id, username: (await findUserById(id))?.username });

/** The record of things/sharedParts.ts for one save. `token` is an access token
 * with a read limit that saves its owner's document: it may only add parts it can
 * read itself, and answers for all of them when the document may reach new
 * readers (`widens`). For any other save only an existing record grows, by the
 * parts that this save adds. */
export const recordSharedParts = async (token: Viewer, doc: ThingDoc, crystal: Record<string, unknown>, widens: boolean): Promise<Fail | Pick<ThingDoc, 'sharedPartIds' | 'sharedPartTokens'>> => {
	const owner = await ownerReader(doc.ownerId);
	const before = widens ? { ...doc, crystal: {} } : doc, after = { ...doc, crystal };
	const names = (value: ThingDoc) => new Set(compositionReferences(value.thingtime, value.crystal || {}).map(({ kind, ref, args }) => `${kind}:${ref}:${JSON.stringify(args)}`));
	if (token) {
		const plain = (value: ThingDoc) => ({ ...value, crystal: withoutLabels(value.crystal || {}) }), root = plain(before), next = plain(after).crystal;
		// A position that gives readers nothing counts when it is written, not when the audience grows.
		const denied = (await validateAdditions(token, root, next, false, owner)) ?? (await validateAdditions(token, plain(doc), next, true, owner));
		if (denied) return denied.status === 403 && denied.error !== COMPUTED_ACTION
			? fail(403, 'This token may only name Things that exist and that it can read itself. Name another one, or let the owner add it.') : denied;
	}
	const collection = await getThingsCollection(), lookup = referenceLookup(collection);
	const parts = async (root: ThingDoc) => {
		const composition = await resolveCompositionFromRoot(owner, root, collection, lookup);
		if (isFail(composition)) return composition;
		const given = [...composition.requiredReferences].filter((ref) => composition.references.has(ref));
		return { composition, given, media: new Set(compositionMediaBoundaries(composition, true).keys()) };
	};
	try {
		const previous = await parts(before), next = await parts(after);
		if (isFail(previous) || isFail(next)) return token ? (isFail(previous) ? previous : next as Fail) : {};
		const known = new Set(previous.given), idOf = (ref: string) => next.composition.references.get(ref)!.shareId;
		const added = [...next.given.filter((ref) => !known.has(ref)).map(idOf), ...[...next.media].filter((id) => !previous.media.has(id))];
		if (!doc.sharedPartIds) {
			// The owner approved what was there, so the first record starts with it.
			const had = names(before);
			if (!token || (!added.length && ![...names(after)].some((name) => !had.has(name)))) return {};
			return { sharedPartIds: [...new Set([...next.given.map(idOf), ...next.media])], sharedPartTokens: [token.pat!.tokenId] };
		}
		const kept = doc.sharedPartIds.filter((id) => next.composition.docs.has(id) || next.media.has(id));
		return {
			sharedPartIds: [...new Set([...kept, ...added])],
			...(token ? { sharedPartTokens: [...new Set([...(doc.sharedPartTokens || []), token.pat!.tokenId])] } : {})
		};
	} catch (error) {
		// Too much to read. The owner's save goes on, and the record stays as it is.
		if (!token) return {};
		if (error instanceof WorkGuardError) return fail(422, 'This is too complex to check for this token. The owner can still save it.');
		throw error;
	}
};

// `reader` finds what the stored names mean. It differs from the viewer only for
// an access token with a read limit.
const validateAdditions = async (viewer: Viewer, doc: ThingDoc, crystal: Record<string, unknown>, every: boolean, reader = viewer): Promise<Fail | null> => {
	const found = (value: Record<string, unknown>) => compositionReferences(doc.thingtime || [], value).filter((reference) => every || !reference.unshared);
	const before = new Set(found(doc.crystal || {}).map(({ kind, ref }) => `${kind}:${ref}`));
	const collection = await getThingsCollection();
	for (const { kind, ref, optional } of found(crystal)) {
		if (kind === 'component' || before.has(`${kind}:${ref}`)) continue;
		const stored = (match: Record<string, unknown>) => collection.findOne({ thingtime: kind, ...match } as any, { sort: { 'crystal.version': -1, updatedAt: -1 } }) as unknown as Promise<ThingDoc | null>;
		const byId = await stored({ shareId: ref });
		const named = kind === 'action' ? { ownerId: doc.ownerId, 'crystal.actionKey': ref } : kind === 'schema' ? { ownerId: { $in: [doc.ownerId, 'system'] }, 'crystal.name': ref } : null;
		const child = (named && !(byId && idComesFirst(byId, doc.ownerId)) && await stored(named)) || byId;
		if (!child && optional) continue;
		if (!child || !(await mayNamePart(viewer, child))) return fail(403, 'Only the owner can include a private dependency you cannot already read');
	}
	// A page's args are interpreted by its stored components. Compare the same
	// contained render contexts on both sides, not raw argument URL strings.
	const lookupCache = referenceLookup(collection);
	const previous = await resolveCompositionFromRoot(reader, doc, collection, lookupCache, every);
	if (isFail(previous)) return previous;
	const next = await resolveCompositionFromRoot(reader, { ...doc, crystal }, collection, lookupCache, every);
	if (isFail(next)) return next;
	try {
		const stored = previous.computed && computedActionKeys(previous.computed);
		if (stored && next.computed) for (const key of computedActionKeys(next.computed)) if (!stored.has(key)) return fail(403, COMPUTED_ACTION);
	} catch (error) {
		if (error instanceof WorkGuardError) return fail(422, 'This is too complex to check for shared editing. The owner can still save it.');
		throw error;
	}
	for (const ref of next.requiredReferences) {
		if (!previous.requiredReferences.has(ref) && !next.references.has(ref)) return fail(403, 'A new dependency is unavailable to this composition');
	}
	for (const child of next.docs.values()) {
		if (previous.docs.has(child.shareId)) continue;
		if (await mayNamePart(viewer, child)) continue;
		// An independently readable foreign component already publishes its own
		// authored children. Inclusion must not require their standalone ACLs.
		const boundaries = next.boundaries.get(child.shareId) || [];
		let readableBoundary = false;
		for (const boundary of boundaries) if (boundary.shareId !== doc.shareId && await mayNamePart(viewer, boundary)) readableBoundary = true;
		if (!readableBoundary) return fail(403, 'Only the owner can include a private dependency you cannot already read');
	}
	// A definition whose files cannot all be read is refused, never half checked.
	const media = async (root: ThingDoc) => {
		try {
			if (!root.thingtime.includes('webpage')) return compositionAttachmentIds(root.thingtime || [], root.crystal || {}, { every });
			return new Set(compositionMediaBoundaries(root === doc ? previous : next, true, every).keys());
		} catch {
			return fail(422, 'This is too complex to check for shared editing. The owner can still save it.');
		}
	};
	const previousMedia = await media(doc);
	if (isFail(previousMedia)) return previousMedia;
	const nextMedia = await media({ ...doc, crystal });
	if (isFail(nextMedia)) return nextMedia;
	const mediaBoundaries = compositionMediaBoundaries(next, false, every);
	for (const id of nextMedia) {
		if (previousMedia.has(id)) continue;
		const attachment = await collection.findOne({ shareId: id, thingtime: 'attachment' } as any) as unknown as ThingDoc | null;
		if (attachment && await mayNamePart(viewer, attachment)) continue;
		let readableBoundary = false;
		for (const boundary of mediaBoundaries.get(id) || []) {
			if (attachment?.ownerId === boundary.ownerId && boundary.shareId !== doc.shareId && await mayNamePart(viewer, boundary)) readableBoundary = true;
		}
		if (!readableBoundary) return fail(403, 'Only the owner can include private media you cannot already read');
	}
	return null;
};

export type SharedComposition = {
	root: ThingDoc;
	actions: Map<string, ThingDoc>;
	children: Map<string, ThingDoc>;
	data: Map<string, ThingDoc>;
	docs: Map<string, ThingDoc>;
	references: Map<string, ThingDoc>;
	requiredReferences: Set<string>;
	contexts: Map<string, (Record<string, unknown> | undefined)[]>;
	/** Freshly authorized audience roots, never execution identities. */
	boundaries: Map<string, Set<ThingDoc>>;
	/** Filled only for the save check. */
	computed?: ComputedActions;
};

type FindThing = (id: string) => Promise<ThingDoc | null>;

/** References followed together. A processing batch, not a limit. */
const FOLLOW_TOGETHER = 250;

/** Finds the documents that stored references name. What is asked for at the
 * same moment is read in one query, which decides nothing about access: every
 * document found is judged on its own, for each person. Make a new one for each
 * request and visitor, so that no answer is older than the request. */
const referenceLookup = (collection: Awaited<ReturnType<typeof getThingsCollection>>) => {
	const things = batchedThingLookup();
	const names = new Map<string, FindThing>(), judged = new WeakMap<ThingDoc, Map<string, Promise<boolean>>>();
	return {
		thing: things,
		/** One answer per document, person and way to reach the document. */
		judge: (doc: ThingDoc, how: string, answer: () => Promise<boolean>): Promise<boolean> => {
			if (!judged.has(doc)) judged.set(doc, new Map());
			const answers = judged.get(doc)!;
			if (!answers.has(how)) answers.set(how, answer());
			return answers.get(how)!;
		},
		byId: async (kind: string, id: string, ownerId?: string): Promise<ThingDoc | null> => {
			const doc = await things(id);
			return doc && [doc.thingtime].flat().includes(kind) && (!ownerId || doc.ownerId === ownerId) ? doc : null;
		},
		/** The newest version that an owner saved under a name. */
		byName: (kind: string, ownerId: string, name: string): Promise<ThingDoc | null> => {
			const scope = `${kind}:${ownerId}`, field = `crystal.${kind === 'schema' ? 'name' : `${kind}Key`}`;
			if (!names.has(scope)) names.set(scope, batchedLookup(async (wanted) => {
				const found = await collection.aggregate([
					{ $match: { ownerId, thingtime: kind, [field]: { $in: wanted } } },
					{ $group: { _id: `$${field}`, docs: { $topN: { n: 1, sortBy: { 'crystal.version': -1, updatedAt: -1, shareId: 1 }, output: '$$ROOT' } } } }
				]).toArray();
				return new Map(found.map(({ _id, docs }) => [_id as unknown as string, docs[0] as ThingDoc]));
			}));
			return names.get(scope)!(name);
		}
	};
};

/** What a shared page includes for its visitor. Naming a Thing gives nobody
 * access to it: besides the visitor, the people whose documents could receive it
 * must be able to read it now. Pass `path`, the owners from the root to the
 * document that names it, only for a Thing of that document's own owner.
 * Otherwise every owner of a part of the page counts. */
const compositionMembership = (visitor: Viewer, authors: ReadonlySet<string>) => {
	const anyone: Viewer = { id: '', linkKeys: visitor?.linkKeys, linkThingIds: visitor?.linkThingIds };
	const readers = new Map<string, Promise<Viewer>>();
	const reader = (id: string) => {
		if (!readers.has(id)) readers.set(id, findUserById(id).then((user) => withFriendIds({ id, username: user?.username })));
		return readers.get(id)!;
	};
	const membership = {
		/** An answer that another owner found later could change. */
		judged: false,
		includes: async (ownerId: string, canRead: (who: string, reader: Viewer) => Promise<boolean>, path?: readonly string[]): Promise<boolean> => {
			const others = [...(path ?? authors)].filter((id) => id !== ownerId && id !== 'system');
			if (path && !others.length) return true;
			if (await canRead('anyone', anyone)) return true;
			if (!path) membership.judged = true;
			for (const id of others) if (!(await canRead(`author ${id}`, await reader(id)))) return false;
			return true;
		}
	};
	return membership;
};
type Membership = ReturnType<typeof compositionMembership>;

// Rebuilt per invocation: a revoked link/group grant cannot keep using an
// earlier resolver response as a capability. The root's owner is a lookup
// namespace, NEVER an execution identity.
export const resolveSharedComposition = async (viewer: Viewer, id: string, options: { contentRoot?: boolean } = {}): Promise<SharedComposition | Fail> => {
	const collection = await getThingsCollection();
	const root = await collection.findOne({ shareId: id } as any) as unknown as ThingDoc | null;
	viewer = withThingLink(viewer, id);
	if (!root || !(await canViewInherited(root, viewer)) || !(options.contentRoot ? canForkThing(root) : root.thingtime?.some((kind) => ['webpage', 'component', 'action'].includes(kind)))) {
		return fail(404, 'Shared app not found');
	}
	// The owner chose what their own page names.
	if (viewer?.id && viewer.id === root.ownerId) return resolveCompositionFromRoot(viewer, root, collection);
	const authors = new Set([root.ownerId]), membership = compositionMembership(viewer, authors), stored = referenceLookup(collection);
	for (;;) {
		const known = authors.size;
		membership.judged = false;
		const composition = await resolveCompositionFromRoot(viewer, root, collection, stored, false, membership);
		if (isFail(composition)) return composition;
		for (const doc of composition.docs.values()) if (!doc.thingtime.some((kind) => kind === 'data' || kind === 'schema')) authors.add(doc.ownerId);
		if (!membership.judged || authors.size === known) return composition;
	}
};

// Internal only: reads pass the freshly authorized stored root above. The
// write validator passes its already-authorized before/after draft solely to
// compare dependencies; no request can supply a replacement root to reads.
// Only that comparison passes `every`, which treats an unshared reference like
// any other. Reads follow one with the viewer's own access and nothing more.
const resolveCompositionFromRoot = async (
	viewer: Viewer, root: ThingDoc, collection: Awaited<ReturnType<typeof getThingsCollection>>,
	stored = referenceLookup(collection), every = false, membership?: Membership
): Promise<SharedComposition | Fail> => {
	const result: SharedComposition = { root, actions: new Map(), children: new Map(), data: new Map(), docs: new Map([[root.shareId, root]]), references: new Map(), requiredReferences: new Set(), contexts: new Map(), boundaries: new Map([[root.shareId, new Set([root])]]), ...(every ? { computed: { keys: [], feeds: new Map() } } : {}) };
	if (root.thingtime.includes('action')) {
		result.actions.set(root.shareId, root);
		if (typeof root.crystal?.actionKey === 'string') result.actions.set(root.crystal.actionKey, root);
	}
	type Step = { doc: ThingDoc; boundary?: ThingDoc; args?: Record<string, unknown>; path: string[]; key: string;
		/** The page that gave the args, when it records which parts it shares. */
		from?: ThingDoc };
	const queue: Step[] = [];
	const enqueue = (step: Omit<Step, 'key'>) => queue.push({ ...step, key: JSON.stringify([step.doc.shareId, step.boundary?.shareId, step.args, step.path, step.from?.shareId]) });
	enqueue({ doc: root, boundary: root, path: [root.ownerId] });
	const seen = new Set<string>();
	// How much one shared page may depend on is its owner's tier setting. The
	// clocks only stop a page built to keep the server busy on every visit.
	const { sharedDependencies } = await accountFeatureLimits({ id: root.ownerId });
	const until = Date.now() + SHARED_READ_MS;
	let scanned = 0;
	const tooSlow = () => fail(422, 'This page refers to more than the server can look up in one visit');
	type Found = { child: ThingDoc; childBoundary: ThingDoc } | null;
	/** What a document names without the args of the page around it. */
	const own = new Map<string, Set<string>>();
	const ownReferences = ({ shareId, thingtime, crystal }: ThingDoc): Set<string> => {
		if (!own.has(shareId)) {
			let names: string[] = [];
			try { names = compositionReferences(thingtime || [], crystal || {}).map(({ kind, ref }) => `${kind}:${ref}`); } catch { /* fails closed */ }
			own.set(shareId, new Set(names));
		}
		return own.get(shareId)!;
	};
	/** What one reference includes. The answer depends on nothing that the walk
	 * below changes, so many references can be followed at once. */
	const follow = async (step: Step, reference: CompositionReference): Promise<Found> => {
		const { doc: parent, boundary, path } = step;
		const { kind, ref } = reference;
		const unshared = !!reference.unshared && !every;
		const byId = () => stored.byId(kind, ref), exact = await byId();
		const idFirst = kind === 'data' || (!!exact && idComesFirst(exact, parent.ownerId));
		const queries = idFirst ? [byId] : [];
		if (kind === 'component') queries.push(() => stored.byId(kind, `component-${ref}`, 'system'));
		if (kind !== 'data') queries.push(() => stored.byName(kind, parent.ownerId, ref));
		if (kind === 'schema') queries.push(() => stored.byName(kind, 'system', ref));
		// A name keeps its meaning for a reader who may not use the Thing that
		// holds it: the reference is then missing.
		let held = false;
		if (!idFirst) {
			// The page or part around this one may have written the reference.
			if (exact) for (const ownerId of path) if (ownerId !== parent.ownerId && ownerId !== exact.ownerId && await stored.byName(kind, ownerId, ref)) held = true;
			queries.push(byId);
		}
		for (const query of queries) {
			if (query === byId && held) break;
			const found = await query();
			if (!found) continue;
			held = true;
			// Same-author descendants inherit the current audience. A foreign
			// public/group-readable node starts its own boundary; its authored
			// children work exactly as when that node is opened independently.
			const inherited = !unshared && boundary && parent.ownerId === boundary.ownerId && found.ownerId === boundary.ownerId && found.shareId !== boundary.shareId &&
				lendsAudience(parent, found) && (!step.from || lendsAudience(step.from, found) || ownReferences(parent).has(`${kind}:${ref}`));
			const candidate = inherited ? { ...found, acl: ['tt:inherit'], aclGeneration: undefined, aclBaseline: undefined, aclBaselineVersion: undefined, targetId: boundary.shareId } : found;
			const find: FindThing = async (target) => {
				const doc = boundary && target === boundary.shareId ? boundary : await stored.thing(target);
				return doc && { ...doc };
			};
			// A proof of access is kept on the document object, for the last person it
			// was made for, so every check gets its own copy: many run at once.
			const canRead = (who: string, reader: Viewer, doc: ThingDoc) =>
				stored.judge(found, JSON.stringify([who, boundary?.shareId, doc === found]), () => canViewInherited({ ...doc }, reader, find));
			// A published document brings its own parts, but a data Thing is judged by its own audience.
			const part = inherited && kind !== 'data' ? candidate : found;
			if (await canRead('visitor', viewer, candidate) && (!membership || await membership.includes(found.ownerId, (who, reader) => canRead(who, reader, part), inherited ? path : undefined))) {
				return { child: found, childBoundary: inherited ? boundary : found };
			}
		}
		return null;
	};
	type Scan = { references: CompositionReference[]; found: Promise<Found>[]; held: number; error?: unknown };
	const scans = new Map<string, Scan>();
	const scan = ({ doc, args, key }: Step): Scan => {
		const known = scans.get(key);
		if (known) return known;
		const next: Scan = { references: [], found: [], held: 0 }, started = performance.now();
		try {
			next.references = compositionReferences(doc.thingtime || [], doc.crystal || {}, args, undefined, result.computed);
		} catch (error) {
			next.error = error;
		}
		next.held = performance.now() - started;
		scans.set(key, next);
		return next;
	};
	// Follows the next references of one document together with those of the
	// documents queued behind it. The walk still takes every answer, and meets
	// every limit, in its own order.
	const followAhead = async (from: number) => {
		const batch: Promise<Found>[] = [];
		for (let index = from, held = 0; index < queue.length && batch.length < FOLLOW_TOGETHER && held < SERVER_SCAN_MS; index += 1) {
			const step = queue[index];
			if (index > from && seen.has(step.key)) continue;
			if (!scans.has(step.key)) held += scan(step).held;
			const { references, found } = scan(step);
			while (found.length < references.length && batch.length < FOLLOW_TOGETHER) {
				const next = follow(step, references[found.length]);
				found.push(next);
				batch.push(next);
			}
		}
		await Promise.all(batch);
	};
	for (let index = 0; index < queue.length; index += 1) {
		const step = queue[index];
		const { doc: parent, args, path } = step;
		if (seen.has(step.key)) continue;
		seen.add(step.key);
		if (exceedsLimit(sharedDependencies, result.docs.size - 1)) return fail(422, featureLimitRefusal('sharedDependencies', sharedDependencies));
		const contexts = result.contexts.get(parent.shareId) || [];
		contexts.push(args);
		result.contexts.set(parent.shareId, contexts);
		const current = scan(step);
		if (current.error) {
			if (current.error instanceof WorkGuardError) return tooSlow();
			throw current.error;
		}
		scanned += current.held;
		for (const [at, reference] of current.references.entries()) {
			if (scanned > SERVER_HOLD_MS || Date.now() > until) return tooSlow();
			const { kind, ref } = reference;
			if (!reference.optional && (!reference.unshared || every)) result.requiredReferences.add(`${parent.shareId}:${kind}:${ref}`);
			if (at >= current.found.length) await followAhead(index);
			const found = await current.found[at];
			if (!found) continue;
			const { child, childBoundary } = found;
			result.docs.set(child.shareId, child);
			const boundaries = result.boundaries.get(child.shareId) || new Set<ThingDoc>();
			boundaries.add(childBoundary);
			result.boundaries.set(child.shareId, boundaries);
			result.references.set(`${parent.shareId}:${kind}:${ref}`, child);
			if (kind === 'action' && !reference.unshared) {
				result.children.set(`${parent.shareId}:${ref}`, child);
				if (!parent.thingtime.includes('action')) {
					const existing = result.actions.get(ref);
					if (existing && existing.shareId !== child.shareId) return fail(422, 'Ambiguous shared action reference; use explicit action ids');
					result.actions.set(ref, child);
				}
			}
			if (kind === 'data') result.data.set(child.shareId, child);
			// The saved component remains independently usable as well as at each
			// persisted page instance. Defaults are not replaced by the first block.
			const childPath = [...new Set([...path, child.ownerId])].sort();
			if (kind === 'component' && reference.args) enqueue({ doc: child, boundary: childBoundary, path: childPath });
			// Page-authored overrides cannot borrow a foreign component author's
			// private namespace. They may select independently readable nodes only.
			const trustedArgs = kind !== 'component' || !reference.args || parent.ownerId === child.ownerId;
			enqueue({ doc: child, boundary: trustedArgs ? childBoundary : undefined, ...(kind === 'component' ? { args: reference.args } : {}), ...(reference.args && parent.sharedPartIds ? { from: parent } : {}), path: childPath });
		}
		scans.delete(step.key);
	}
	// A control may also name an included Action by its id. What a reference
	// means comes first.
	for (const action of [...result.actions.values()]) if (!result.actions.has(action.shareId)) result.actions.set(action.shareId, action);
	return result;
};

const compositionMediaBoundaries = (composition: SharedComposition, includeUntrusted = false, every = false): Map<string, Set<ThingDoc>> => {
	const ids = new Map<string, Set<ThingDoc>>();
	for (const doc of composition.docs.values()) {
		// Writes inspect all rendered page overrides, but discovery alone never
		// assigns an audience. Foreign override IDs retain an empty grant set.
		if (includeUntrusted && doc.thingtime.includes('webpage')) {
			for (const id of compositionAttachmentIds(doc.thingtime, doc.crystal || {}, {
				component: (ref) => composition.references.get(`${doc.shareId}:component:${ref}`)?.crystal,
				every
			})) if (!ids.has(id)) ids.set(id, new Set());
		}
		const boundaries = [...(composition.boundaries.get(doc.shareId) || [])].filter((boundary) => boundary.ownerId === doc.ownerId);
		if (!boundaries.length) continue;
		const media = new Set<string>();
		const options = {
			found: media,
			every,
			component: (ref: string) => {
				const child = composition.references.get(`${doc.shareId}:component:${ref}`);
				// A foreign template does not acquire authority to select unrelated
				// private uploads belonging to the root's owner.
				return child?.ownerId === doc.ownerId ? child.crystal : undefined;
			}
		};
		if (includeUntrusted) compositionAttachmentIds(doc.thingtime || [], doc.crystal || {}, options);
		else {
			// A visitor keeps what a stopped scan found; the rest is not granted.
			try { compositionAttachmentIds(doc.thingtime || [], doc.crystal || {}, options); } catch { /* fails closed */ }
		}
		for (const id of media) {
			if (!includeUntrusted && !recordsPart(doc, id)) continue;
			const audience = ids.get(id) || new Set<ThingDoc>();
			for (const boundary of boundaries) audience.add(boundary);
			ids.set(id, audience);
		}
	}
	return ids;
};

export const compositionMediaIds = (composition: SharedComposition): Set<string> => new Set(compositionMediaBoundaries(composition).keys());

// Contextual reads do not alter standalone ACLs. Only a stored dependency of
// the freshly authorized root can be projected; arbitrary ids fail closed.
export const getSharedCompositionThing = async (viewer: Viewer, id: string, rootId: string) => {
	const composition = await resolveSharedComposition(viewer, rootId, { contentRoot: true });
	if (isFail(composition)) return composition;
	const doc = composition.docs.get(id);
	if (!doc) return fail(404, 'Shared dependency not found');
	return { ok: true as const, thing: (await toPublicThings([doc], viewer))[0] };
};

// The attachment service still owns ready-state, moderation, object-version,
// expiry and home-storage checks. This only substitutes the composition's read
// audience for a same-author post-purpose object attached to a contained Thing
// or explicitly embedded by one. Neither path changes the stored upload ACL.
export const createCanViewSharedCompositionAttachment = (resolve = resolveSharedComposition, independentlyVisible = canViewHomeAttachmentTarget) => async (viewer: Viewer, attachment: AttachmentAccessDocument, rootId: string): Promise<boolean> => {
	if (!attachment.targetId) return false;
	const composition = await resolve(viewer, rootId, { contentRoot: true });
	if (isFail(composition)) return false;
	const boundTarget = composition.docs.get(attachment.targetId);
	const inheritablePurpose = !attachment.attachmentPurpose || attachment.attachmentPurpose === 'post';
	if (inheritablePurpose) {
		const bound = boundTarget?.ownerId === attachment.ownerId ? composition.boundaries.get(boundTarget.shareId) : undefined;
		const audiences = bound || compositionMediaBoundaries(composition).get(attachment.shareId) || [];
		for (const boundary of audiences) {
			if (!boundary.ownerId || attachment.ownerId !== boundary.ownerId) continue;
			if (await canViewInherited({ ...attachment, acl: ['tt:inherit'], aclGeneration: undefined, aclBaseline: undefined, aclBaselineVersion: undefined, targetId: boundary.shareId } as ThingDoc, viewer,
				(id) => Promise.resolve(id === boundary.shareId ? boundary : null))) return true;
		}
	}
	// Public profile media, comment chains and independently accessible foreign
	// content keep their ordinary access. The root grants no extra authority.
	return viewer?.id === attachment.ownerId || independentlyVisible(viewer, attachment);
};

export const canViewSharedCompositionAttachment = createCanViewSharedCompositionAttachment();
