import { findUserById } from '../auth/users';
import { getThingsCollection } from '../mongodb/collections';
import { batchedThingLookup, withFriendIds, withThingLink, canViewInherited, fail, isFail, toPublicThings, type Fail, type ThingDoc, type Viewer } from '../things/things';
import { idComesFirst } from '../webpages/componentResolutionCore';
import { compositionReferences, computedActionKeys } from './sharedCompositionCore';
import type { ComputedActions } from '~/components/ComponentsLibrary/componentTemplate';
import { canForkThing } from '~/components/Sharing/forkThingCore';
import { compositionAttachmentIds } from './compositionMediaCore';
import { accountFeatureLimits } from '../subscriptions/accountFeatureLimits';
import { exceedsLimit, featureLimitRefusal } from '../subscriptions/featureLimits';
import { SERVER_HOLD_MS, SHARED_READ_MS, WorkGuardError } from '../../../utils/workGuard';
import { canViewHomeAttachmentTarget, type AttachmentAccessDocument } from '../attachments/attachmentAccess';

/** Everything a collaborator's save adds has to be something they can already use.
 * What a visitor is given is compared first, then every position a control or a
 * file can be written in, so moving a stored reference from a position that gives
 * visitors nothing to one that does still counts as adding it. */
export const validateSharedReferenceAdditions = async (viewer: Viewer, doc: ThingDoc, crystal: Record<string, unknown>): Promise<Fail | null> =>
	(await validateAdditions(viewer, doc, crystal, false)) ?? validateAdditions(viewer, doc, crystal, true);

const validateAdditions = async (viewer: Viewer, doc: ThingDoc, crystal: Record<string, unknown>, every: boolean): Promise<Fail | null> => {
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
		if (!child || !(await canViewInherited(child, viewer))) return fail(403, 'Only the owner can include a private dependency you cannot already read');
	}
	// A page's args are interpreted by its stored components. Compare the same
	// contained render contexts on both sides, not raw argument URL strings.
	const lookupCache = new Map<string, Promise<ThingDoc | null>>();
	const previous = await resolveCompositionFromRoot(viewer, doc, collection, lookupCache, every);
	if (isFail(previous)) return previous;
	const next = await resolveCompositionFromRoot(viewer, { ...doc, crystal }, collection, lookupCache, every);
	if (isFail(next)) return next;
	try {
		const stored = previous.computed && computedActionKeys(previous.computed);
		if (stored && next.computed) for (const key of computedActionKeys(next.computed)) if (!stored.has(key)) return fail(403, 'The Action of this control is chosen by a value, so only the owner can add it or change that value. Ask the owner to do it, or name an Action you can use directly on the control.');
	} catch (error) {
		if (error instanceof WorkGuardError) return fail(422, 'This is too complex to check for shared editing. The owner can still save it.');
		throw error;
	}
	for (const ref of next.requiredReferences) {
		if (!previous.requiredReferences.has(ref) && !next.references.has(ref)) return fail(403, 'A new dependency is unavailable to this composition');
	}
	for (const child of next.docs.values()) {
		if (previous.docs.has(child.shareId)) continue;
		if (await canViewInherited(child, viewer)) continue;
		// An independently readable foreign component already publishes its own
		// authored children. Inclusion must not require their standalone ACLs.
		const boundaries = next.boundaries.get(child.shareId) || [];
		let readableBoundary = false;
		for (const boundary of boundaries) if (boundary.shareId !== doc.shareId && await canViewInherited(boundary, viewer)) readableBoundary = true;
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
		if (attachment && await canViewInherited(attachment, viewer)) continue;
		let readableBoundary = false;
		for (const boundary of mediaBoundaries.get(id) || []) {
			if (attachment?.ownerId === boundary.ownerId && boundary.shareId !== doc.shareId && await canViewInherited(boundary, viewer)) readableBoundary = true;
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
		includes: async (doc: ThingDoc, find: FindThing, path?: readonly string[]): Promise<boolean> => {
			const others = [...(path ?? authors)].filter((id) => id !== doc.ownerId && id !== 'system');
			if (path && !others.length) return true;
			if (await canViewInherited(doc, anyone, find)) return true;
			if (!path) membership.judged = true;
			for (const id of others) if (!(await canViewInherited(doc, await reader(id), find))) return false;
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
	const authors = new Set([root.ownerId]), cache = new Map<string, Promise<ThingDoc | null>>();
	for (;;) {
		const membership = compositionMembership(viewer, authors), known = authors.size;
		const composition = await resolveCompositionFromRoot(viewer, root, collection, cache, false, membership);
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
	cache = new Map<string, Promise<ThingDoc | null>>(), every = false, membership?: Membership
): Promise<SharedComposition | Fail> => {
	const result: SharedComposition = { root, actions: new Map(), children: new Map(), data: new Map(), docs: new Map([[root.shareId, root]]), references: new Map(), requiredReferences: new Set(), contexts: new Map(), boundaries: new Map([[root.shareId, new Set([root])]]), ...(every ? { computed: { keys: [], feeds: new Map() } } : {}) };
	if (root.thingtime.includes('action')) {
		result.actions.set(root.shareId, root);
		if (typeof root.crystal?.actionKey === 'string') result.actions.set(root.crystal.actionKey, root);
	}
	const queue: { doc: ThingDoc; boundary?: ThingDoc; args?: Record<string, unknown>; path: string[] }[] = [{ doc: root, boundary: root, path: [root.ownerId] }];
	const seen = new Set<string>();
	const lookup = batchedThingLookup();
	// How much one shared page may depend on is its owner's tier setting. The
	// clocks only stop a page built to keep the server busy on every visit.
	const { sharedDependencies } = await accountFeatureLimits({ id: root.ownerId });
	const until = Date.now() + SHARED_READ_MS;
	let scanned = 0;
	const tooSlow = () => fail(422, 'This page refers to more than the server can look up in one visit');
	for (let index = 0; index < queue.length; index += 1) {
		const { doc: parent, boundary, args, path } = queue[index];
		const contextKey = JSON.stringify([parent.shareId, boundary?.shareId, args, path]);
		if (seen.has(contextKey)) continue;
		seen.add(contextKey);
		if (exceedsLimit(sharedDependencies, result.docs.size - 1)) return fail(422, featureLimitRefusal('sharedDependencies', sharedDependencies));
		const contexts = result.contexts.get(parent.shareId) || [];
		contexts.push(args);
		result.contexts.set(parent.shareId, contexts);
		const started = performance.now();
		let references: ReturnType<typeof compositionReferences>;
		try {
			references = compositionReferences(parent.thingtime || [], parent.crystal || {}, args, undefined, result.computed);
		} catch (error) {
			if (error instanceof WorkGuardError) return tooSlow();
			throw error;
		}
		scanned += performance.now() - started;
		for (const reference of references) {
			if (scanned > SERVER_HOLD_MS || Date.now() > until) return tooSlow();
			const { kind, ref } = reference;
			const unshared = !!reference.unshared && !every;
			if (!reference.optional && !unshared) result.requiredReferences.add(`${parent.shareId}:${kind}:${ref}`);
			const queries: Record<string, unknown>[] = [{ shareId: ref, thingtime: kind }];
			if (kind === 'component') queries.push({ shareId: `component-${ref}`, ownerId: 'system', thingtime: kind });
			if (kind !== 'data') queries.push({ ownerId: parent.ownerId, thingtime: kind, [`crystal.${kind === 'schema' ? 'name' : `${kind}Key`}`]: ref });
			if (kind === 'schema') queries.push({ ownerId: 'system', thingtime: 'schema', 'crystal.name': ref });
			let child: ThingDoc | null = null;
			let childBoundary: ThingDoc | undefined;
			const [byId] = queries;
			const first = (query: Record<string, unknown>): Promise<ThingDoc | null> => {
				const cacheKey = JSON.stringify(query);
				if (!cache.has(cacheKey)) cache.set(cacheKey, collection.findOne(query as any, { sort: { 'crystal.version': -1, updatedAt: -1, shareId: 1 } }) as unknown as Promise<ThingDoc | null>);
				return cache.get(cacheKey)!;
			};
			// A name keeps its meaning for a reader who may not use the Thing that
			// holds it: the reference is then missing.
			let held = false;
			for (const query of queries) {
				const found = await first(query);
				if (!found) continue;
				if (query === byId && queries.at(-1) !== byId && !idComesFirst(found, parent.ownerId)) {
					queries.push(byId);
					// The page or part around this one may have written the reference.
					for (const ownerId of path) if (ownerId !== parent.ownerId && await first({ ownerId, thingtime: kind, [`crystal.${kind === 'schema' ? 'name' : `${kind}Key`}`]: ref })) held = true;
					continue;
				}
				if (query === byId && held) break;
				held = true;
				// Same-author descendants inherit the current audience. A foreign
				// public/group-readable node starts its own boundary; its authored
				// children work exactly as when that node is opened independently.
				const inherited = !unshared && boundary && parent.ownerId === boundary.ownerId && found.ownerId === boundary.ownerId && found.shareId !== boundary.shareId;
				const candidate = inherited ? { ...found, acl: ['tt:inherit'], aclGeneration: undefined, aclBaseline: undefined, aclBaselineVersion: undefined, targetId: boundary.shareId } : found;
				const find: FindThing = (target) => boundary && target === boundary.shareId ? Promise.resolve(boundary) : lookup(target);
				// A published document brings its own parts, but a data Thing is judged by its own audience.
				if (await canViewInherited(candidate, viewer, find) && (!membership || await membership.includes(inherited && kind !== 'data' ? candidate : found, find, inherited ? path : undefined))) {
					child = found;
					childBoundary = inherited ? boundary : found;
					break;
				}
			}
			if (!child) continue;
			result.docs.set(child.shareId, child);
			const boundaries = result.boundaries.get(child.shareId) || new Set<ThingDoc>();
			boundaries.add(childBoundary!);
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
			if (kind === 'component' && reference.args) queue.push({ doc: child, boundary: childBoundary, path: childPath });
			// Page-authored overrides cannot borrow a foreign component author's
			// private namespace. They may select independently readable nodes only.
			const trustedArgs = kind !== 'component' || !reference.args || parent.ownerId === child.ownerId;
			queue.push({ doc: child, boundary: trustedArgs ? childBoundary : undefined, ...(kind === 'component' ? { args: reference.args } : {}), path: childPath });
		}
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
