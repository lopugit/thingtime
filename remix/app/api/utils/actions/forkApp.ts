import { randomUUID } from 'node:crypto';
import { canForkThing } from '../../../components/Sharing/forkThingCore';
import { BUILDER_CONTENT_KINDS } from '../../../schemas/builderThing';
import { folderThingMatch } from '../../../schemas/folderThing';
import { getThingsCollection } from '../mongodb/collections';
import { accountFeatureLimits } from '../subscriptions/accountFeatureLimits';
import { exceedsLimit, featureLimitRefusal } from '../subscriptions/featureLimits';
import { appRootOf } from '../things/appConsent';
import { appNameFor } from '../things/appDataFolder';
import { appDataThingIds, isAppDataRoot } from '../things/appDataMembership';
import { canViewInherited, fail, isFail, withThingLink, type Fail, type ThingDoc, type Viewer } from '../things/things';
import { appActivation, appPartName, appPartOf, appRefusals, copiedActivation, copiedAppFolder, isAppDefinition, rewriteAppLinks, selectAppProgram } from './forkAppCore';
import { copiedThingId } from './forkCompositionCore';
import { forkComposition, production, type ForkDependencies } from './forkComposition';
import { resolveSharedComposition, type SharedComposition } from './sharedComposition';

const has = (doc: ThingDoc, kind: string): boolean => doc.thingtime.includes(kind);
const IDS_PER_READ = 500;
const READS_AT_ONCE = 32;
// The host ends a request at 300 s. This leaves time to remove a copy that
// did not finish, and it is a clock, never a number of Things.
const COPY_MS = 180_000;

type Things = Awaited<ReturnType<typeof getThingsCollection>>;

async function* inFolders(things: Things, ownerId: string, folderIds: string[], match: Record<string, unknown>, projection?: Record<string, 1>) {
	for (let from = 0; from < folderIds.length; from += IDS_PER_READ)
		yield* things.find({ ...match, ownerId, folderId: { $in: folderIds.slice(from, from + IDS_PER_READ) } } as any, projection ? { projection } : {}).sort({ createdAt: 1, shareId: 1 }) as unknown as AsyncIterable<ThingDoc>;
}

/** The app's folder and every folder in it, nearest first. A folder that holds
 * somebody's saved data is not part of the program, so it is not opened. */
const readFolders = async (things: Things, root: ThingDoc): Promise<Map<string, ThingDoc>> => {
	const folders = new Map([[root.shareId, root]]);
	for (let level = [root.shareId]; level.length;) {
		const next: string[] = [];
		for await (const folder of inFolders(things, root.ownerId, level, folderThingMatch()))
			if (!isAppDataRoot(folder) && !folders.has(folder.shareId)) { folders.set(folder.shareId, folder); next.push(folder.shareId); }
		level = next;
	}
	return folders;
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
	/** Its folders that this person may read, by id, without the app folder. */
	folders: Map<string, ThingDoc>;
	/** The nearest of those folders that each Thing or folder is in. */
	folderOf: Map<string, string>;
	composition: SharedComposition;
	/** The Thing through which this person may read each part and its files. */
	readRoots: Map<string, string>;
	rowsLeft: number;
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
	const folders = appFolder ? await readFolders(things, appFolder) : new Map<string, ThingDoc>();
	const openFolders = await readable([...folders.values()], viewer);
	const folder = appFolder && openFolders.has(appFolder.shareId) ? appFolder : null;

	// An archived part is put away: it comes along when something still uses it.
	const definitions = new Map<string, ThingDoc>(isFolder ? [] : [[asked.shareId, asked]]);
	for await (const doc of inFolders(things, root.ownerId, [...folders.keys()], { thingtime: { $in: PROGRAM_ORDER }, libraryArchived: { $ne: true } }))
		if (isAppDefinition(doc) && !definitions.has(doc.shareId)) definitions.set(doc.shareId, doc);
	if (!definitions.size) return fail(422, 'This app has no pages or parts to copy yet');
	const open = await readable([...definitions.values()], viewer);

	// Pages first: a page also gives access to the parts that only it shares.
	const ordered = [...definitions.values()].sort((a, b) => PROGRAM_ORDER.indexOf(appPartOf(a) as any) - PROGRAM_ORDER.indexOf(appPartOf(b) as any));
	const docs = new Map<string, ThingDoc>(), readRoots = new Map<string, string>(), references = new Map<string, ThingDoc>(), requiredReferences = new Set<string>();
	const contexts = new Map<string, Map<string, Record<string, unknown> | undefined>>();
	for (const definition of ordered) {
		if (docs.has(definition.shareId) || !open.has(definition.shareId)) continue;
		const part = await resolveSharedComposition(viewer, definition.shareId, { contentRoot: true });
		if (isFail(part)) {
			if (part.status !== 404) return part;
			continue;
		}
		for (const [shareId, doc] of part.docs) if (!docs.has(shareId)) { docs.set(shareId, doc); readRoots.set(shareId, definition.shareId); }
		for (const [key, doc] of part.references) if (!references.has(key)) references.set(key, doc);
		for (const key of part.requiredReferences) requiredReferences.add(key);
		for (const [shareId, found] of part.contexts) {
			if (!contexts.has(shareId)) contexts.set(shareId, new Map());
			for (const context of found) contexts.get(shareId)!.set(JSON.stringify(context) ?? '', context);
		}
	}

	const entryId = appFolder?.crystal?.metadata?.entryPointThingId ?? appFolder?.crystal?.metadata?.entryPageId;
	const start = (has(asked, 'webpage') && asked) || definitions.get(entryId) || ordered[0];
	const { composition, rows, missing } = selectAppProgram(ordered.filter((doc) => docs.has(doc.shareId)), {
		root: start, docs, references, requiredReferences, data: new Map(), actions: new Map(), children: new Map(), boundaries: new Map(),
		contexts: new Map([...contexts].map(([shareId, found]) => [shareId, [...found.values()]]))
	}, await appDataThingIds(things, [...docs.values()]));
	const { copiedThings } = await accountFeatureLimits(viewer);
	if (exceedsLimit(copiedThings, composition.docs.size)) return fail(422, featureLimitRefusal('copiedThings', copiedThings));

	const folderOf = new Map<string, string>();
	for (const doc of [...folders.values(), ...composition.docs.values()]) {
		let place = doc.ownerId === root.ownerId && doc.shareId !== root.id ? doc.folderId : null;
		while (place && folders.has(place) && !openFolders.has(place)) place = folders.get(place)!.folderId;
		if (place && place !== root.id && folders.has(place)) folderOf.set(doc.shareId, place);
	}
	return {
		id, viewer, rootId: root.id, folder, folderOf, composition, readRoots,
		name: await appNameFor(things, viewer, asked, root),
		folders: new Map([...folders].filter(([shareId]) => shareId !== root.id && openFolders.has(shareId))),
		rowsLeft: rows.size,
		refused: appRefusals(ordered.filter((doc) => !docs.has(doc.shareId)), missing, composition.docs, !appFolder || !!folder)
	};
};

const REFUSED = 'You cannot copy this app yet. Ask its owner to share the missing parts.';
export type AppFail = Fail & { refused?: string[] };
const refusal = (app: ForkApp): AppFail => ({ ...fail(403, REFUSED), refused: app.refused });

/** What a copy would hold. Reads only. */
export const previewForkApp = (app: ForkApp): AppFail | {
	ok: true; name: string; parts: Record<string, number>; rowsLeft: number; activations: { page: string; action: string; cadence: 'open' | 'day' }[];
} => {
	if (app.refused.length) return refusal(app);
	const parts: Record<string, number> = {};
	for (const doc of app.composition.docs.values()) parts[appPartOf(doc)] = (parts[appPartOf(doc)] || 0) + 1;
	const activations = [...app.composition.docs.values()].flatMap((page) => {
		const activation = appActivation(page, app.composition.docs);
		return activation ? [{ page: appPartName(page), action: appPartName(activation.action), cadence: activation.config.cadence }] : [];
	});
	return { ok: true, name: app.name, parts, rowsLeft: app.rowsLeft, activations };
};

/** Copy the app into a new private folder. `activation` turns the pages'
 * automatic runs on for the copy: they then run as the person who copied it. */
export const forkApp = async (app: ForkApp, options: { activation?: boolean } = {}, deps: ForkDependencies = production, resolve = resolveForkApp): Promise<AppFail | { ok: true; id: string; pageId?: string; copied: number; ids: string[]; filesCopied: number }> => {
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
	let targets: Map<string, string> | undefined;
	const targetsFor = (ids: ReadonlyMap<string, string>) => targets ??= new Map([
		...[...composition.docs.values()].flatMap((doc) => [doc.crystal?.pageKey, doc.shareId].filter((key) => typeof key === 'string').map((key): [string, string] => [key, ids.get(doc.shareId)!])),
		...folderIds
	]);
	let pageId: string | undefined;
	const result = await forkComposition(viewer, composition, {
		...deps,
		revalidate: async () => {
			const fresh = await resolve(viewer, app.id);
			return isFail(fresh) ? fresh : fresh.refused.length ? refusal(fresh) : fresh.composition;
		}
	}, {
		timeLimitMs: COPY_MS,
		readRoot: (id) => app.readRoots.get(id) || composition.root.shareId,
		folderFor, folderIds,
		folders: (ids) => {
			pageId = entry && ids.get(entry);
			const saved = app.folder?.crystal?.metadata;
			const entryPoint = app.folder ? ids.get(saved?.entryPointThingId ?? saved?.entryPageId) : pageId;
			const copy = { docs: composition.docs, ids, targets: targetsFor(ids) };
			return [
				{ shareId: folderId, crystal: { ...copiedAppFolder(app.name, app.folder?.crystal || null, { ...copy, entryPoint }), builderApp: true } },
				...[...app.folders.values()].filter(({ shareId }) => needed.has(shareId)).map(({ shareId, crystal }) =>
					({ shareId: newFolders.get(shareId)!, folderId: folderFor(shareId), crystal: copiedAppFolder(appPartName({ crystal }), crystal || null, copy) }))
			];
		},
		finish: (doc, crystal, ids) => {
			const linked = has(doc, 'webpage') || has(doc, 'component') ? { ...rewriteAppLinks(crystal, targetsFor(ids)), ...(crystal.forkOf ? { forkOf: crystal.forkOf } : {}) } : crystal;
			const activation = options.activation ? copiedActivation(doc, composition.docs, ids) : null;
			return activation ? { ...linked, activationAction: activation } : linked;
		}
	});
	return isFail(result) ? result : { ...result, id: folderId, ...(pageId ? { pageId } : {}) };
};
