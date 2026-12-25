import { randomUUID } from 'node:crypto';
import { canForkThing } from '../../../components/Sharing/forkThingCore';
import { BUILDER_CONTENT_KINDS } from '../../../schemas/builderThing';
import { folderThingMatch } from '../../../schemas/folderThing';
import { ACL_HIDDEN } from '../../../schemas/registry';
import { getThingsCollection } from '../mongodb/collections';
import { accountFeatureLimits } from '../subscriptions/accountFeatureLimits';
import { exceedsLimit, featureLimitRefusal } from '../subscriptions/featureLimits';
import { appRootOf } from '../things/appConsent';
import { appNameFor } from '../things/appDataFolder';
import { isAppDataRoot } from '../things/appDataMembership';
import { answersFirst } from '../things/nameOrder';
import { rootAcl } from '../things/relationalAcl';
import { primaryUrlNames } from '../things/urlNameRows';
import { canViewInherited, fail, isFail, resolveProfiles, withThingLink, type Fail, type ThingDoc, type Viewer } from '../things/things';
import { NO_START_PAGE, SHARED_BY_LINK, appActivation, appPartName, appPartOf, appPartsNamedBy, appRefusals, copiedActivation, copiedAppFolder, drawnActions, isAppDefinition, rewriteAppPart, selectAppProgram, type AppLinks } from './forkAppCore';
import { copiedThingId } from './forkCompositionCore';
import { forkComposition, production, type ForkDependencies } from './forkComposition';
import { resolveSharedComposition, type SharedComposition } from './sharedComposition';

const has = (doc: ThingDoc, kind: string): boolean => doc.thingtime.includes(kind);
const IDS_PER_READ = 500;
const READS_AT_ONCE = 32;
const byLink = (doc: ThingDoc): boolean => rootAcl(doc).includes(ACL_HIDDEN);

const namesOf = async (things: Things, docs: ThingDoc[]): Promise<Map<string, string>> => {
	const owners = await resolveProfiles(docs.map(({ ownerId }) => ownerId)), found = new Map<string, string>();
	for (let from = 0; from < docs.length; from += IDS_PER_READ) {
		const part = docs.slice(from, from + IDS_PER_READ), names = await primaryUrlNames(things, part.map(({ shareId }) => shareId));
		for (const { shareId, ownerId } of part) {
			const username = owners.get(ownerId)?.username, name = names.get(shareId);
			if (username && name) found.set(`${username}/${name}`, shareId);
		}
	}
	return found;
};

type Things = Awaited<ReturnType<typeof getThingsCollection>>;

async function* inFolders(things: Things, ownerId: string, folderIds: string[], match: Record<string, unknown>, projection?: Record<string, 1>) {
	for (let from = 0; from < folderIds.length; from += IDS_PER_READ)
		yield* things.find({ ...match, ownerId, folderId: { $in: folderIds.slice(from, from + IDS_PER_READ) } } as any, projection ? { projection } : {}).sort({ createdAt: 1, shareId: 1 }) as unknown as AsyncIterable<ThingDoc>;
}

/** The app's folder and every folder in it, nearest first. A folder that holds
 * somebody's saved data is not part of the program, so it is not opened. Archiving
 * a folder marks only the folder, so `putAway` also names the folders inside it. */
const readFolders = async (things: Things, root: ThingDoc): Promise<{ folders: Map<string, ThingDoc>; putAway: Set<string> }> => {
	const folders = new Map([[root.shareId, root]]), putAway = new Set<string>();
	for (let level = [root.shareId]; level.length;) {
		const next: string[] = [];
		for await (const folder of inFolders(things, root.ownerId, level, folderThingMatch()))
			if (!isAppDataRoot(folder) && !folders.has(folder.shareId)) {
				folders.set(folder.shareId, folder);
				next.push(folder.shareId);
				if (folder.libraryArchived || putAway.has(folder.folderId!)) putAway.add(folder.shareId);
			}
		level = next;
	}
	return { folders, putAway };
};

const readable = async (docs: ThingDoc[], viewer: Viewer): Promise<Set<string>> => {
	const seen = new Set<string>();
	for (let from = 0; from < docs.length; from += READS_AT_ONCE)
		await Promise.all(docs.slice(from, from + READS_AT_ONCE).map(async (doc) => { if (await canViewInherited(doc, viewer)) seen.add(doc.shareId); }));
	return seen;
};

const PROGRAM_ORDER = [...BUILDER_CONTENT_KINDS];

/** An app as one person may copy it. Every read is checked again each time. */
export type ForkApp = {
	/** The Thing that was opened, and this person with the link to it. */
	id: string;
	viewer: NonNullable<Viewer>;
	name: string;
	/** The id of the app: its folder, or the page that has no app folder. */
	rootId: string;
	/** The app's folder, when this person may read it. */
	folder: ThingDoc | null;
	/** The folders in it, by id. One that this person may not read has no name
	 * here, and is made only when a part names it, because an Action saves in it. */
	folders: Map<string, ThingDoc>;
	/** The nearest folder this person may read that each Thing or folder is in. */
	folderOf: Map<string, string>;
	composition: SharedComposition;
	/** The id behind the primary `<username>/<name>` of each part. */
	urlNames: ReadonlyMap<string, string>;
	/** The Actions of the app's owner that its folders name by key. */
	held: ReadonlySet<string>;
	/** The Thing through which this person may read each part and its files. */
	readRoots: Map<string, string>;
	rowsLeft: number;
	/** How many parts are shared only by link and named by nothing that is copied.
	 * This person has no link to them, so they are told the number and no more. */
	leftOut: number;
	refused: string[];
};

export const resolveForkApp = async (viewerInput: Viewer, id: string): Promise<ForkApp | Fail> => {
	const things = await getThingsCollection();
	const viewer = withThingLink(viewerInput, id);
	const asked = await things.findOne({ shareId: id } as any) as unknown as ThingDoc | null;
	if (!asked || !(await canViewInherited(asked, viewer))) return fail(404, 'Shared app not found');
	const isFolder = has(asked, 'folder');
	if (isFolder ? asked.crystal?.builderApp !== true || !!asked.folderId : !isAppDefinition(asked) || !canForkThing(asked))
		return fail(422, isFolder ? 'This folder is not an app. Copy the folder itself.' : 'Open a page of the app, or its folder, to copy the whole app.');

	const root = isFolder ? { id: asked.shareId, ownerId: asked.ownerId } : await appRootOf(things, asked);
	const appFolder = isFolder ? asked : root.id === asked.shareId ? null : await things.findOne({ shareId: root.id, ownerId: root.ownerId } as any) as unknown as ThingDoc;
	const { folders, putAway } = appFolder ? await readFolders(things, appFolder) : { folders: new Map<string, ThingDoc>(), putAway: new Set<string>() };
	const openFolders = await readable([...folders.values()], viewer);
	const folder = appFolder && openFolders.has(appFolder.shareId) ? appFolder : null;

	// An archived part, or one in an archived folder, is put away: it comes along
	// when something still uses it.
	const definitions = new Map<string, ThingDoc>(isFolder ? [] : [[asked.shareId, asked]]);
	for await (const doc of inFolders(things, root.ownerId, [...folders.keys()].filter((folderId) => !putAway.has(folderId)), { thingtime: { $in: PROGRAM_ORDER }, libraryArchived: { $ne: true } }))
		if (isAppDefinition(doc) && !definitions.has(doc.shareId)) definitions.set(doc.shareId, doc);
	if (!definitions.size) return fail(422, 'This app has no pages or parts to copy yet');
	const open = await readable([...definitions.values()], viewer);

	// Pages first: a page also gives access to the parts that only it shares.
	const ordered = [...definitions.values()].sort((a, b) => PROGRAM_ORDER.indexOf(appPartOf(a) as any) - PROGRAM_ORDER.indexOf(appPartOf(b) as any));
	const docs = new Map<string, ThingDoc>(), readRoots = new Map<string, string>(), references = new Map<string, ThingDoc>(), requiredReferences = new Set<string>();
	const contexts = new Map<string, Map<string, Record<string, unknown> | undefined>>();
	// It reads the part as somebody who has the link to it.
	const include = async (id: string): Promise<Fail | null> => {
		if (docs.has(id)) return null;
		const part = await resolveSharedComposition(viewer, id, { contentRoot: true });
		if (isFail(part)) return part.status === 404 ? null : part;
		for (const [shareId, doc] of part.docs) if (!docs.has(shareId)) { docs.set(shareId, doc); readRoots.set(shareId, id); }
		for (const [key, doc] of part.references) if (!references.has(key)) references.set(key, doc);
		for (const key of part.requiredReferences) requiredReferences.add(key);
		for (const [shareId, found] of part.contexts) {
			if (!contexts.has(shareId)) contexts.set(shareId, new Map());
			for (const context of found) contexts.get(shareId)!.set(JSON.stringify(context) ?? '', context);
		}
		return null;
	};
	for (const { shareId } of ordered) {
		const failed = open.has(shareId) && await include(shareId);
		if (failed) return failed;
	}

	const entry = definitions.get(appFolder?.crystal?.metadata?.entryPointThingId ?? appFolder?.crystal?.metadata?.entryPageId);
	const shared: SharedComposition = { root: (has(asked, 'webpage') && asked) || entry || ordered[0], docs, references, requiredReferences,
		data: new Map(), actions: new Map(), children: new Map(), boundaries: new Map(), contexts: new Map() };
	const closed = (): ThingDoc[] => ordered.filter((doc) => !docs.has(doc.shareId) && byLink(doc));
	// The link to an app's folder is not a link to what is in it. A part that is
	// shared by link opens when the app leads there: the folder names its start
	// page, and each part reached from it names the next ones.
	const linked = isFolder && byLink(asked);
	if (linked && entry && closed().length) {
		const ids = new Map([...definitions.keys()].map((shareId) => [shareId, shareId])), pages = await namesOf(things, ordered);
		// A key that two pages have says nothing about which one is meant.
		const keyOf = (doc: ThingDoc) => has(doc, 'webpage') && typeof doc.crystal?.pageKey === 'string' ? doc.crystal.pageKey : null;
		const keys = ordered.map(keyOf);
		for (const doc of ordered) { const key = keyOf(doc); if (key && keys.indexOf(key) === keys.lastIndexOf(key)) pages.set(key, doc.shareId); }
		const reached = new Set<string>(), scanned = new Set<string>();
		for (let next = [entry.shareId]; next.length;) {
			for (const shareId of next) {
				reached.add(shareId);
				const failed = await include(shareId);
				if (failed) return failed;
			}
			const named = new Set<string>();
			for (const doc of selectAppProgram(ordered.filter(({ shareId }) => reached.has(shareId) && docs.has(shareId)), shared).composition.docs.values()) {
				if (scanned.has(doc.shareId)) continue;
				scanned.add(doc.shareId);
				// A page key can be guessed, so only the app's owner can lead there with one.
				for (const shareId of appPartsNamedBy(doc, { ids, pages: doc.ownerId === root.ownerId ? pages : new Map() })) named.add(shareId);
			}
			next = [...named].filter((shareId) => !reached.has(shareId));
		}
	}

	const { composition, rows, missing } = selectAppProgram(ordered.filter((doc) => docs.has(doc.shareId)),
		{ ...shared, contexts: new Map([...contexts].map(([shareId, found]) => [shareId, [...found.values()]])) });
	const { copiedThings } = await accountFeatureLimits(viewer);
	if (exceedsLimit(copiedThings, composition.docs.size)) return fail(422, featureLimitRefusal('copiedThings', copiedThings));

	const folderOf = new Map<string, string>();
	for (const doc of [...folders.values(), ...composition.docs.values()]) {
		let place = doc.ownerId === root.ownerId && doc.shareId !== root.id ? doc.folderId : null;
		while (place && folders.has(place) && !openFolders.has(place)) place = folders.get(place)!.folderId;
		if (place && place !== root.id && folders.has(place)) folderOf.set(doc.shareId, place);
	}
	const drawn = [...folders.values()].filter(({ shareId }) => openFolders.has(shareId)).flatMap(({ crystal }) => drawnActions(crystal));
	const held = new Set<string>();
	if (drawn.length) for await (const doc of things.find({ ownerId: root.ownerId, thingtime: 'action', 'crystal.actionKey': { $in: drawn } } as any, { projection: { 'crystal.actionKey': 1 } })) held.add((doc as any).crystal.actionKey);
	const leftOut = closed().length;
	return {
		id, viewer, rootId: root.id, folder, folderOf, composition, held, readRoots, urlNames: await namesOf(things, [...composition.docs.values()]),
		name: await appNameFor(things, viewer, asked, root),
		folders: new Map([...folders].filter(([shareId]) => shareId !== root.id).map(([shareId, doc]) => [shareId, openFolders.has(shareId) ? doc : { ...doc, crystal: { name: 'Folder' } }])),
		// An Action can also read a page or a folder by its id, and those are copied.
		rowsLeft: [...rows].filter((row) => !composition.docs.has(row) && !folders.has(row)).length,
		leftOut,
		refused: appRefusals(ordered.filter((doc) => !docs.has(doc.shareId) && !byLink(doc)), !leftOut || (linked && entry) ? null : linked ? NO_START_PAGE : SHARED_BY_LINK, missing, composition.docs, !appFolder || !!folder)
	};
};

const REFUSED = 'You cannot copy this app yet. Ask its owner to share the missing parts.';
const REFUSED_FROM_HERE = 'You cannot copy the whole app from here.';
export type AppFail = Fail & { refused?: string[] };
const refusal = (app: ForkApp): AppFail => ({ ...fail(403, app.refused.every((line) => line === SHARED_BY_LINK) ? REFUSED_FROM_HERE : REFUSED), refused: app.refused });

/** What a copy would hold. Reads only. */
export const previewForkApp = (app: ForkApp): AppFail | {
	ok: true; name: string; parts: Record<string, number>; rowsLeft: number; leftOut: number; activations: { page: string; action: string; cadence: 'open' | 'day' }[];
} => {
	if (app.refused.length) return refusal(app);
	const parts: Record<string, number> = {};
	for (const doc of app.composition.docs.values()) parts[appPartOf(doc)] = (parts[appPartOf(doc)] || 0) + 1;
	const activations = [...app.composition.docs.values()].flatMap((page) => {
		const activation = appActivation(page, app.composition.docs);
		return activation ? [{ page: appPartName(page), action: appPartName(activation.action), cadence: activation.config.cadence }] : [];
	});
	return { ok: true, name: app.name, parts, rowsLeft: app.rowsLeft, leftOut: app.leftOut, activations };
};

/** Copy the app into a new private folder. `activation` turns the pages'
 * automatic runs on for the copy: they then run as the person who copied it. */
export const forkApp = async (app: ForkApp, options: { activation?: boolean } = {}, deps: ForkDependencies = production, resolve = resolveForkApp): Promise<AppFail | { ok: true; id: string; pageId?: string; copied: number; ids: string[]; filesCopied: number; leftOut: number }> => {
	if (app.refused.length) return refusal(app);
	const { composition, viewer } = app;
	const folderId = copiedThingId(randomUUID());
	// A folder comes along when it holds a part, or when a part names it, because
	// an Action may save into it. It arrives empty of rows.
	const named = new Set([...composition.docs.values()].flatMap((doc) => JSON.stringify(doc.crystal || {}).match(/[\w-]+/g) || []));
	const needed = new Set<string>();
	const keep = (id?: string) => { for (let place = id; place && !needed.has(place); place = app.folderOf.get(place)) needed.add(place); };
	for (const id of composition.docs.keys()) keep(app.folderOf.get(id));
	for (const id of app.folders.keys()) if (named.has(id)) keep(id);
	const newFolders = new Map([...needed].map((id) => [id, copiedThingId(randomUUID())]));
	const folderFor = (id: string): string => newFolders.get(app.folderOf.get(id) || '') || folderId;
	// The page of an app without a folder is a part, not a folder.
	const folderIds = new Map([...(composition.docs.has(app.rootId) ? [] : [[app.rootId, folderId] as [string, string]]), ...newFolders]);

	const entry = has(composition.root, 'webpage') ? composition.root.shareId : undefined;
	let links: AppLinks | undefined;
	const linksFor = (ids: ReadonlyMap<string, string>) => links ??= {
		ids: new Map([...[...composition.docs.keys()].map((id): [string, string] => [id, ids.get(id)!]), ...folderIds]),
		// The page that answers to its key comes last, so a link to the key leads to its copy.
		pages: new Map([...[...app.urlNames].map(([name, id]): [string, string] => [name, ids.get(id)!]), ...[...composition.docs.values()].sort((a, b) => answersFirst('webpage')(b, a)).flatMap((doc) => typeof doc.crystal?.pageKey === 'string' ? [[doc.crystal.pageKey, ids.get(doc.shareId)!] as [string, string]] : [])])
	};
	let pageId: string | undefined;
	const result = await forkComposition(viewer, composition, {
		...deps,
		revalidate: async () => {
			const fresh = await resolve(viewer, app.id);
			return isFail(fresh) ? fresh : fresh.refused.length ? refusal(fresh) : fresh.composition;
		}
	}, {
		ownerId: app.folder?.ownerId ?? composition.root.ownerId,
		readRoot: (id) => app.readRoots.get(id) || composition.root.shareId,
		folderFor, folderIds,
		folders: (ids) => {
			pageId = entry && ids.get(entry);
			const saved = app.folder?.crystal?.metadata;
			const entryPoint = app.folder ? ids.get(saved?.entryPointThingId ?? saved?.entryPageId) : pageId;
			const copy = { ownerId: app.folder?.ownerId ?? composition.root.ownerId, docs: composition.docs, ids, links: linksFor(ids), held: app.held };
			return [
				{ shareId: folderId, from: app.folder, crystal: { ...copiedAppFolder(app.name, app.folder?.crystal || null, { ...copy, entryPoint }), builderApp: true } },
				...[...app.folders.values()].filter(({ shareId }) => needed.has(shareId)).map((from) =>
					({ from, shareId: newFolders.get(from.shareId)!, folderId: folderFor(from.shareId), crystal: copiedAppFolder(appPartName(from), from.crystal || null, copy) }))
			];
		},
		finish: (doc, crystal, ids) => {
			const linked = rewriteAppPart(doc, crystal, linksFor(ids));
			const activation = options.activation ? copiedActivation(doc, composition.docs, ids) : null;
			return activation ? { ...linked, activationAction: activation } : linked;
		}
	});
	return isFail(result) ? result : { ...result, id: folderId, ...(pageId ? { pageId } : {}), leftOut: app.leftOut };
};
