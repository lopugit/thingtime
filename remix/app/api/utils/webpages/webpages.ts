import { accountFeatureLimits } from '../subscriptions/accountFeatureLimits';
import { featureLimitsToWire, type FeatureLimitsWire } from '../subscriptions/featureLimits';
import { webpageComponentRefs } from '../../../timeline/componentBindings.ts';
import { aclMarkerClause, relationalAclCandidateStages } from '../things/relationalAcl';
import { getThingsCollection } from '../mongodb/collections';
import {
	fail,
	isFail,
	canViewInherited,
	batchedThingLookup,
	findViewableThing,
	withThingLink,
	toPublicThings,
	visibilityQueryFor,
	withMatch,
	withFriendIds,
	type Fail,
	type PublicThing,
	type ThingDoc,
	type Viewer
} from '../things/things';
import {
	COMPONENT_KEY_PATTERN,
	MAX_WEBPAGE_ROUTE_CHARS,
	WEBPAGE_ROUTE_PATTERN
} from '~/schemas/registry';
import { idComesFirst, selectComponent } from './componentResolutionCore';
import type { DrawnContent } from '../actions/renderedRun';
import { contentExecutionHeld } from '../things/contentExecutionGate';
import { givesWay, nameOrderStages } from '../things/nameOrder';
import { lendsAudience } from '../things/sharedParts';
import { thingAtAccountAddress, thingByOwnUrlName, thingBySharedUrlName } from '../things/urlNames';
import { urlNameProblem } from '../things/urlNameRules';

// Read model for the block-based site builder: resolve ONE webpage thing
// (a standalone /p/ page by shareId, the site page bound to an app route, or
// the site-global block doc) together with every component thing its blocks
// reference — one batched component query, so the client renders a whole
// page from a single request with no N+1.
//
// Site pages personalise per viewer: a viewer-owned webpage with the same
// siteRoute/pageKey outranks the seeded system default (webpage-route-<key>),
// so "editing the site" forks the system doc into the viewer's own Things and
// never mutates shared state.

export const SITE_GLOBAL_PAGE_KEY = 'site-global';
// The Thingtime app suite's profile page (suite `thingtime`, page `profile`).
export const PROFILE_PAGE_KEY = 'thingtime-profile';

const MAX_SHARE_ID_LOOKUP_CHARS = 128;

export type ResolveWebpageResult = {
	ok: true;
	page: PublicThing | null;
	// user = the viewer's personal doc; system = the seeded site default
	source: 'user' | 'system' | null;
	components: PublicThing[];
	// componentRef (as written in blocks) → resolved component thing id
	refs: Record<string, string | null>;
	// The page owner's tier limits for drawing this page, never the visitor's.
	featureLimits: FeatureLimitsWire;
	/** On the viewer's own page and on Thingtime's: what a run from it sends back. */
	drawn?: DrawnContent;
};

const collectComponentRefs = (blocks: unknown, refs: Set<string>): void => { for (const ref of webpageComponentRefs(blocks)) refs.add(ref); };

// Resolve every distinct component ref in one batched query. Priority per
// ref: shareId of the page's owner or Thingtime → seeded platform doc
// (component-<ref>) → that owner's latest componentKey match → any other
// visible shareId.
const resolveComponents = async (...args: Parameters<typeof pickComponents>): Promise<{ components: PublicThing[]; refs: Record<string, string | null> }> => {
	const { docs, refs } = await pickComponents(...args);
	return { components: args[3]?.capture ? docs.map(doc => ({ id: doc.shareId, crystal: doc.crystal })) as PublicThing[] : await toPublicThings(docs, args[0]), refs };
};
const pickComponents = async (
	viewer: Viewer,
	page: ThingDoc | null,
	inheritAudience = true,
	storage?: { collection: any; session: any; capture: true }
): Promise<{ docs: ThingDoc[]; refs: Record<string, string | null> }> => {
	const wanted = new Set<string>();
	collectComponentRefs(page?.crystal?.blocks, wanted);
	if (!wanted.size) return { docs: [], refs: {} };

	const refs = [...wanted];
	const slugRefs = refs.filter((ref) => COMPONENT_KEY_PATTERN.test(ref));
	const collection = storage?.collection ?? await getThingsCollection();
	const visibility = visibilityQueryFor(viewer, []);
	// Only a stored, authorised composition delegates its audience. The demo
	// block-list helper has no root authority and retains viewer-local lookup.
	const root = page?.shareId && page.ownerId && await canViewInherited(page, viewer) ? page : null;
	const compositionOwnerId = root?.ownerId || viewer?.id || null;

	const arms: Record<string, unknown>[] = [];
	// exact shareId hits ride the ordinary visibility fence
	if (visibility) arms.push(withMatch({ shareId: { $in: refs } }, visibility));
	else arms.push(withMatch({ shareId: { $in: refs } }, aclMarkerClause('tt:all')));
	if (root) arms.push({ shareId: { $in: refs }, ownerId: root.ownerId });
	// seeded platform docs are system-owned tt:all — match them directly so a
	// logged-out viewer still resolves the catalog
	if (slugRefs.length) {
		arms.push({ shareId: { $in: slugRefs.map((ref) => `component-${ref}`) }, ownerId: 'system' });
		if (compositionOwnerId) arms.push({ ownerId: compositionOwnerId, 'crystal.componentKey': { $in: slugRefs } });
	}

	// Bound per identity, not by arbitrary total revisions: many versions of
	// one component must never crowd a different required component out.
	const exactIds = [...refs, ...slugRefs.map((ref) => `component-${ref}`)];
	const docs = (await collection.aggregate([
		// Restrict identities before joining, then apply the audience superset.
		{ $match: { thingtime: 'component', $or: [
			{ shareId: { $in: exactIds } },
			...(compositionOwnerId && slugRefs.length ? [{ ownerId: compositionOwnerId, 'crystal.componentKey': { $in: slugRefs } }] : [])
		] } },
		...relationalAclCandidateStages(collection.collectionName, viewer),
		{ $match: { $or: arms } },
		{ $unset: '_aclCandidate' },
		...nameOrderStages('component'),
		{ $group: { _id: { $cond: [
			{ $in: ['$shareId', exactIds] }, { exact: '$shareId' },
			{ owner: '$ownerId', key: { $ifNull: ['$crystal.componentKey', '$shareId'] } }
		] }, doc: { $first: '$$ROOT' } } },
		{ $replaceRoot: { newRoot: '$doc' } },
		{ $limit: refs.length * 3 }
	], storage ? { session: storage.session } : {}).toArray()) as unknown as ThingDoc[];

	const lookup = batchedThingLookup();
	let permitted = (await Promise.all(docs.map(async (doc) => {
		// A root can include its own components regardless of their standalone
		// audience. Never borrow the author's identity: that would expose keys,
		// token grants, or foreign private components. Preserve the child's
		// moderation checks and judge its audience through the authorised root.
		const inherited = inheritAudience && root && doc.ownerId === root.ownerId && lendsAudience(root, doc);
		const candidate = inherited ? { ...doc, acl: ['tt:inherit'], aclGeneration: undefined, aclBaseline: undefined, aclBaselineVersion: undefined, targetId: root.shareId } : doc;
		const allowed = await canViewInherited(candidate, viewer, (id) => id === root?.shareId ? Promise.resolve(root) : lookup(id));
		return allowed ? doc : null;
	}))).filter((doc): doc is ThingDoc => !!doc);

	// Another person's Component that is not public: the page's own list decides.
	if (root && inheritAudience && !storage && viewer?.id && viewer.id !== root.ownerId) {
		// One signed-out person for all of them, so their audiences are read together.
		const anyone: Viewer = { id: '' };
		const asked = await Promise.all(permitted.map(async (doc) => doc.ownerId !== root.ownerId && doc.ownerId !== 'system' && !(await canViewInherited(doc, anyone, lookup))));
		if (asked.includes(true)) {
			// Loaded here because sharedComposition reaches this file through attachment access.
			const { resolveSharedComposition } = await import('../actions/sharedComposition');
			const composition = await resolveSharedComposition(viewer, root.shareId, { contentRoot: true });
			permitted = permitted.filter((doc, index) => !asked[index] || (!isFail(composition) && composition.docs.has(doc.shareId)));
		}
	}

	const resolved: Record<string, string | null> = Object.create(null);
	const picked = new Map<string, ThingDoc>();
	for (const ref of refs) {
		const doc = selectComponent(ref, permitted, compositionOwnerId, docs);
		resolved[ref] = doc?.shareId || null;
		if (doc?.shareId) picked.set(doc.shareId, doc);
	}

	return { docs: [...picked.values()], refs: resolved };
};

/** A stored page and each Component that it draws for this viewer. */
export const pageDocuments = async (viewer: Viewer, page: ThingDoc): Promise<ThingDoc[]> => [page, ...(await pickComponents(await withFriendIds(viewer), page)).docs];

/** Same resolver and audience boundary as the live page, reading component
 * definitions in the content transaction. Only approved render fields leave. */
export const resolvePageComponentCapture = async (collection: any, session: any, page: ThingDoc) =>
 resolveComponents(await withFriendIds({ id: page.ownerId }), page, true, { collection, session, capture: true });

// Shared writers can edit the included content, but cannot use a new guessed
// author-local ref to publish an unrelated private component. Only the owner
// can delegate their private component audience by adding it to a page.
export const validateSharedComponentAdditions = async (
	viewer: Viewer,
	page: ThingDoc,
	crystal: Record<string, unknown>
): Promise<Fail | null> => {
	if (JSON.stringify(page.crystal?.activationAction ?? null) !== JSON.stringify(crystal.activationAction ?? null))
		return fail(403, 'Only the page owner can change its activation Action');
	const previous = new Set<string>();
	const next = new Set<string>();
	collectComponentRefs(page.crystal?.blocks, previous);
	collectComponentRefs(crystal.blocks, next);
	const additions = [...next].filter((ref) => !previous.has(ref));
	if (!additions.length) return null;
	const blocks = additions.map((component) => ({ type: 'component', component }));
	const resolved = await resolveComponents(await withFriendIds(viewer), { ...page, crystal: { blocks } }, false);
	return additions.every((ref) => !!resolved.refs[ref]) ? null : fail(403, 'Only the owner can include a private component you cannot already read');
};

// Same batched resolution for a block list that is not a stored page — the
// demo library resolves the library components its catalog demos reference so
// a gallery thumbnail draws the same component things /p/ would.
export const resolveBlockComponents = async (
	viewer: Viewer,
	blocks: unknown
): Promise<{ components: PublicThing[]; refs: Record<string, string | null> }> =>
	resolveComponents(viewer, { crystal: { blocks } } as unknown as ThingDoc);

const resolvedPage = async (
	viewer: Viewer,
	doc: ThingDoc | null,
	source: 'user' | 'system' | null,
	asked: boolean
): Promise<ResolveWebpageResult | Fail> => {
	if (doc && !(await canViewInherited(doc, viewer))) return fail(404, 'Webpage not found');
	const { docs, refs } = await pickComponents(viewer, doc);
	// One round of database reads for the page and its Components together.
	const components = await toPublicThings(doc ? [...docs, doc] : docs, viewer);
	const page = (doc && components.pop()) || null;
	// Loaded here because renderedRun reaches this file for the parts of a page.
	const drawn = asked && viewer?.id && doc && [viewer.id, 'system'].includes(doc.ownerId) ? await (await import('../actions/renderedRun')).drawnContent(viewer.id, doc.shareId, [doc, ...docs]) : undefined;
	return { ok: true, page, source: page ? source : null, components, refs, featureLimits: featureLimitsToWire(await accountFeatureLimits({ id: doc?.ownerId })), ...(drawn ? { drawn } : {}) };
};

const ownOrSystemPage = (viewer: Viewer, docs: ThingDoc[]): { doc: ThingDoc | null; source: 'user' | 'system' | null } => {
	const own = viewer?.id ? docs.find((doc) => doc.ownerId === viewer.id) : null;
	if (own) return { doc: own, source: 'user' };
	const system = docs.find((doc) => doc.ownerId === 'system');
	return system ? { doc: system, source: 'system' } : { doc: null, source: null };
};

// Viewer-owned doc outranks the seeded system default. Both arms are cheap
// exact matches; private user docs are fine because they are the viewer's own.
const findSitePage = async (
	viewer: Viewer,
	match: Record<string, unknown>
): Promise<{ doc: ThingDoc | null; source: 'user' | 'system' | null }> => {
	const collection = await getThingsCollection();
	const owners: string[] = viewer?.id ? [viewer.id, 'system'] : ['system'];
	const docs = (await collection.aggregate([
		{ $match: { ...match, thingtime: 'webpage', ownerId: { $in: owners } } },
		...nameOrderStages('webpage'),
		{ $group: { _id: '$ownerId', doc: { $first: '$$ROOT' } } },
		{ $replaceRoot: { newRoot: '$doc' } }
	]).toArray()) as unknown as ThingDoc[];
	return ownOrSystemPage(viewer, docs);
};

/** The id of an owner's saved profile page, only when this viewer may open it.
 * "No page" and "not shared with you" both answer null, so a private page is
 * never revealed. A hidden page stays null: its exact link was not presented. */
export const visibleProfilePageId = async (ownerId: string, viewer: Viewer): Promise<string | null> => {
	const { doc, source } = await findSitePage({ id: ownerId }, { 'crystal.pageKey': PROFILE_PAGE_KEY });
	if (!doc || source !== 'user' || (await contentExecutionHeld(doc))) return null;
	return (await canViewInherited(doc, await withFriendIds(viewer))) ? doc.shareId : null;
};

/** Of the pages a viewer can see that carry one page key (in the order of nameOrder.ts), the
 * one a shared `/p/<pageKey>` link opens: only when every match has the same
 * owner. Two owners' pages with the same key resolve neither, so a stranger who
 * shares a same-key page can never take over another owner's link. */
export const sharedPageForKey = <T extends { ownerId?: string | null }>(visible: readonly T[]): T | null =>
	visible.length && visible.every((doc) => doc.ownerId === visible[0].ownerId) ? visible[0] : null;

// A page shared with the viewer answers its key with the same audience check as
// opening it by id: the visibility superset in the query, then canViewInherited
// on each candidate (resultFor checks the chosen one again).
const findSharedPageByKey = async (viewer: Viewer, pageKey: string): Promise<ThingDoc | null> => {
	const collection = await getThingsCollection();
	const visibility = visibilityQueryFor(viewer, []);
	const candidates = (await collection.aggregate([
		{ $match: { thingtime: 'webpage', 'crystal.pageKey': pageKey } },
		...relationalAclCandidateStages(collection.collectionName, viewer),
		{ $match: visibility || aclMarkerClause('tt:all') },
		{ $unset: '_aclCandidate' },
		...nameOrderStages('webpage'),
		// enough to see a second owner; processing batch, not a page-count limit
		{ $limit: 16 }
	]).toArray()) as unknown as ThingDoc[];
	const visible: ThingDoc[] = [];
	// No link grant here: knowing a key is not holding a hidden page's exact link.
	for (const doc of candidates) if (await canViewInherited(doc, viewer)) visible.push(doc);
	const page = sharedPageForKey(visible);
	// A page that gives way answers only when nobody else holds the key. That can
	// also be a page which this viewer may not open.
	if (page && givesWay(page)) {
		const first = await firstPageWithKey(page.ownerId, pageKey);
		if (first && !givesWay(first)) return null;
	}
	return page;
};
const firstPageWithKey = async (ownerId: string, pageKey: string): Promise<ThingDoc | null> => (await (await getThingsCollection()).aggregate([
	{ $match: { thingtime: 'webpage', 'crystal.pageKey': pageKey, ownerId } },
	...nameOrderStages('webpage'),
	{ $limit: 1 }
]).toArray())[0] as unknown as ThingDoc ?? null;

export const resolveWebpage = async (
	viewer: Viewer,
	query: { id?: unknown; path?: unknown; global?: unknown; drawn?: true }
): Promise<ResolveWebpageResult | Fail> => {
	const resultFor = (as: Viewer, doc: ThingDoc | null, source: 'user' | 'system' | null) => resolvedPage(as, doc, source, !!query.drawn);
	viewer = await withFriendIds(viewer);
	if (query.global === '1' || query.global === 'true' || query.global === true) {
		const { doc, source } = await findSitePage(viewer, { 'crystal.pageKey': SITE_GLOBAL_PAGE_KEY });
		return resultFor(viewer, doc, source);
	}

	if (query.path !== undefined && query.path !== null && query.path !== '') {
		const path = typeof query.path === 'string' ? query.path.trim() : '';
		if (!path || path.length > MAX_WEBPAGE_ROUTE_CHARS || !WEBPAGE_ROUTE_PATTERN.test(path)) {
			return fail(400, 'path must be an app route like /status');
		}
		const { doc, source } = await findSitePage(viewer, { 'crystal.siteRoute': path });
		return resultFor(viewer, doc, source);
	}

	const id = typeof query.id === 'string' ? query.id.trim() : '';
	if (!id) return fail(400, 'Pass id=<shareId>, path=</route>, or global=1');
	// A chosen URL name (things/urlNames.ts): `<username>/<name>`, or the viewer's
	// own `<name>`. It opens a page only for a viewer who can already see it.
	const addressed = await thingAtAccountAddress(viewer, id);
	if (addressed !== undefined) {
		if (!addressed?.thingtime?.includes('webpage')) return fail(404, 'Webpage not found');
		// A name is not the exact link; the id of the page is.
		return resultFor(addressed.shareId === id ? withThingLink(viewer, id) : viewer, addressed, viewer?.id && addressed.ownerId === viewer.id ? 'user' : 'system');
	}
	const ownNamed = await thingByOwnUrlName(viewer, id);
	const named = ownNamed?.thingtime?.includes('webpage') ? ownNamed : null;
	if ((id.length > MAX_SHARE_ID_LOOKUP_CHARS && urlNameProblem(id)) || /[$\s]/.test(id)) return fail(400, 'id must be a webpage shareId');

	const collection = await getThingsCollection();
	const visibility = visibilityQueryFor(viewer, []);
	const match = visibility
		? withMatch({ shareId: id, thingtime: 'webpage' }, visibility)
		: withMatch({ shareId: id, thingtime: 'webpage' }, aclMarkerClause('tt:all'));
	const isKey = id.length <= MAX_WEBPAGE_ROUTE_CHARS && COMPONENT_KEY_PATTERN.test(id);
	// One read for both meanings of the reference: the id, and the page key of
	// the viewer's own page or of Thingtime's.
	const found = (await collection.aggregate([
		{ $match: { $or: [match, ...(isKey ? [{ thingtime: 'webpage', 'crystal.pageKey': id, ownerId: { $in: viewer?.id ? [viewer.id, 'system'] : ['system'] } }] : [])] } },
		...nameOrderStages('webpage')
	]).toArray()) as unknown as ThingDoc[];
	const exact = found.find((page) => page.shareId === id) ?? null;
	const keyed = ownOrSystemPage(viewer, found.filter((page) => page.crystal?.pageKey === id)).doc;
	let doc = exact && idComesFirst(exact, viewer?.id) ? exact : (named ?? keyed ?? exact);

	// A direct canonical id opens an unlisted page. This exact lookup never
	// changes feed/search visibility or the separate route/page-key resolver.
	if (!doc) {
		const byKey = await findViewableThing(id, viewer);
		if (byKey && (byKey.thingtime || []).includes('webpage')) doc = byKey;
	}
	// For another person too, a page that gives way answers by its id only when
	// its owner has no page with that key.
	if (doc && isKey && doc.shareId === id && doc.ownerId !== viewer?.id && givesWay(doc) && ((await firstPageWithKey(doc.ownerId, id)) ?? doc).shareId !== id) doc = null;

	// PAGE KEYS personalise like site routes: `/p/<pageKey>` (or the seeded
	// `/p/webpage-<pageKey>`) resolves the VIEWER'S OWN page carrying that
	// pageKey ahead of the system-seeded one. This is what makes an installed
	// app suite work — its pages link to each other by key, the seeded copy
	// answers for visitors, and the moment a viewer installs the suite the same
	// URLs serve their own (interactive) twins. After those, a page the viewer
	// can already open by id answers its key too, when only one owner's
	// visible pages carry it.
	let sharedByKey = false;
	if (doc && doc === exact && doc.ownerId === 'system') {
		const pageKey = doc.crystal?.pageKey;
		if (typeof pageKey === 'string' && pageKey.length <= MAX_WEBPAGE_ROUTE_CHARS && COMPONENT_KEY_PATTERN.test(pageKey))
			doc = (await findSitePage(viewer, { 'crystal.pageKey': pageKey })).doc ?? doc;
	}
	// Neither the viewer's own nor a system page: a page shared with the viewer
	// answers its key, as it already answers its id.
	if (!doc && isKey) { doc = await findSharedPageByKey(viewer, id); sharedByKey = !!doc; }
	if (!doc) {
		const shared = await thingBySharedUrlName(viewer, id);
		if (shared?.thingtime?.includes('webpage')) { doc = shared; sharedByKey = true; }
	}
	if (!doc) return fail(404, 'Webpage not found');
	// source 'user' means "the VIEWER owns this and saves update it in place".
	// Someone else's shared page must report as 'system' so a viewer who edits
	// it takes the fork path (their own twin) instead of a doomed update.
	const source: 'user' | 'system' = viewer?.id && doc.ownerId === viewer.id ? 'user' : 'system';
	// A key is not the exact link: a page found by key renders without link grants.
	return resultFor(sharedByKey ? viewer : withThingLink(viewer, doc.shareId), doc, source);
};
