import { bindSuiteComponentRefs } from '~/schemas/suiteComponentBindings';
import type { DemoBlock } from '~/schemas/webpageDemos';
import { getThingsCollection } from '../mongodb/collections';
import { createThing, fail, isFail, updateThing, type Fail, type Viewer } from '../things/things';
import { ACL_OWNER } from '~/schemas/registry';
import { materializeSuite, suiteEntryPageKey, suiteSlug, type BehaviourSuite } from '~/schemas/behaviourSuites';
// Import the app-suite REGISTRY, not just the lookup: registration is a
// module side effect, and this route can be the first server module to run
// after a dev rebuild — without this import `pokeworld` would 404 here until
// some other module (seed, demos) happened to load the apps.
import { ALL_SUITES } from '~/schemas/appSuites/index';

// Server-side suite / app install: the suite's OWN-mode bundle written into
// the viewer's things through the ordinary create/update utils — the same
// path the gallery's part-by-part client install takes (FUNDAMENTALS §2), in
// ONE request and IDEMPOTENTLY. Every part has a stable key inside the
// viewer's things (schema by crystal.name, component by componentKey, action
// by actionKey, page by pageKey, sample data by its suiteSample stamp), so a
// second install UPDATES the existing thing in place instead of minting a
// duplicate: re-installing after the catalog changed is how an installed app
// picks up a new version, and the viewer keeps their data things.
//
// Reads here are the viewer's own docs by key (bounded, indexed on
// ownerId + thingtime); every write goes through createThing / updateThing,
// so ACL, quota, storage accounting and the kind gates all apply exactly as
// they would by hand.

export type InstallSuiteResult = {
	ok: true;
	suite: string;
	title: string;
	created: number;
	updated: number;
	// suite part key → the viewer's thing id
	schemaIds: Record<string, string>;
	componentIds: Record<string, string>;
	actionIds: Record<string, string>;
	pageIds: Record<string, string>;
	dataIds: string[];
	entryPageId: string;
	// the URL every viewer's copy answers at (/p/<entryPageKey>)
	entryPageKey: string;
	// the viewer's Builder app folder holding an app suite's parts; null for
	// suites without an app
	appId: string | null;
};

type OwnDoc = { shareId: string; folderId: string | null; crystal: Record<string, unknown> };

const ownDoc = (doc: any): OwnDoc => ({ shareId: doc.shareId, folderId: doc.folderId ?? null, crystal: doc.crystal || {} });

const ownDocsByKey = async (viewerId: string, kind: string, field: string, keys: string[]): Promise<Map<string, OwnDoc>> => {
	const out = new Map<string, OwnDoc>();
	if (!keys.length) return out;
	const things = await getThingsCollection();
	const docs = await things
		.find({ ownerId: viewerId, thingtime: kind, [`crystal.${field}`]: { $in: keys } } as any, { projection: { shareId: 1, folderId: 1, crystal: 1, createdAt: 1 } })
		.sort({ 'crystal.version': -1, createdAt: -1 })
		.limit(keys.length * 8)
		.toArray();
	for (const doc of docs as any[]) {
		const key = typeof doc.crystal?.[field] === 'string' ? doc.crystal[field] : null;
		// newest revision wins, exactly like the executor's actionKey resolution
		if (key && !out.has(key)) out.set(key, ownDoc(doc));
	}
	return out;
};

const SAMPLE_STAMP = 'suiteSample';
// crystal.metadata[APP_MARKER] = suite key: finds the same Builder app folder
// again on every install, whatever the viewer has renamed it to
const APP_MARKER = 'suiteKey';

const ownSuiteApp = async (viewerId: string, suiteKey: string): Promise<OwnDoc | null> => {
	const things = await getThingsCollection();
	const doc = await things.findOne(
		{ ownerId: viewerId, thingtime: 'folder', 'crystal.builderApp': true, [`crystal.metadata.${APP_MARKER}`]: suiteKey } as any,
		{ projection: { shareId: 1, folderId: 1, crystal: 1 }, sort: { createdAt: 1 } }
	);
	return doc ? ownDoc(doc) : null;
};

const thingExists = async (shareId: string): Promise<boolean> =>
	!!(await (await getThingsCollection()).findOne({ shareId } as any, { projection: { _id: 1 } }));

export const installSuiteForViewer = async (viewer: Viewer, key: unknown, options: { onlyMissing?: boolean } = {}): Promise<Fail | InstallSuiteResult> => {
	if (!viewer?.id) return fail(401, 'Sign in to install a suite');
	const suiteKey = typeof key === 'string' ? key.trim() : '';
	const suite: BehaviourSuite | null = suiteKey ? ALL_SUITES.find((entry) => entry.key === suiteKey) || null : null;
	if (!suite) return fail(404, `No suite matches "${suiteKey.slice(0, 40)}"`);

	const bundle = materializeSuite(suite, 'own');
	let created = 0;
	let updated = 0;
	let appId: string | null = null;

	const upsert = async (kind: string, existing: OwnDoc | undefined, crystal: Record<string, unknown>, label: string): Promise<string> => {
		if (existing) {
			// same content → nothing to write; otherwise refresh in place
			const keepCrystal = options.onlyMissing || JSON.stringify(existing.crystal) === JSON.stringify(crystal);
			// a root-level part joins the app; one the viewer filed elsewhere stays put
			const adopt = appId !== null && existing.folderId === null;
			if (keepCrystal && !adopt) return existing.shareId;
			const result = await updateThing(viewer, existing.shareId, { ...(keepCrystal ? {} : { crystal }), ...(adopt ? { folderId: appId } : {}) });
			if (isFail(result)) {
				// A move alone never stops an install (an older crystal may no longer
				// pass today's validator): the part stays where it was.
				if (keepCrystal) return existing.shareId;
				throw new Error(`${label}: ${result.error}`);
			}
			updated += 1;
			return existing.shareId;
		}
		const result = await createThing(viewer.id, { thingtime: [kind], crystal, acl: [ACL_OWNER], folderId: appId }, viewer);
		if (isFail(result)) throw new Error(`${label}: ${result.error}`);
		created += 1;
		return (result as { ok: true; doc: { shareId: string } }).doc.shareId;
	};

	try {
		// pages keep their pageKey: that is what makes /p/<pageKey> resolve the
		// viewer's copy ahead of the seeded one
		const pageByKey = await ownDocsByKey(viewer.id, 'webpage', 'pageKey', bundle.pages.map((page) => page.pageKey));

		// An app suite lives in one Builder app folder per viewer, made first so
		// every part can be created inside it.
		let app = bundle.app ? await ownSuiteApp(viewer.id, suite.key) : null;
		let appCreated = false;
		if (bundle.app && !app) {
			const entryId = pageByKey.get(bundle.pages[0].pageKey)?.shareId;
			const metadata = { [APP_MARKER]: suite.key, ...(entryId ? { entryPointThingId: entryId } : {}) };
			const result = await createThing(viewer.id, { thingtime: ['folder'], crystal: { name: suite.title, builderApp: true, metadata }, folderId: null, acl: [ACL_OWNER] }, viewer);
			if (isFail(result)) throw new Error(`app folder: ${result.error}`);
			app = ownDoc((result as { ok: true; doc: unknown }).doc);
			appCreated = true;
			created += 1;
		}
		appId = app?.shareId ?? null;

		// schemas first — their ids stamp the sample data exactly as the
		// executor stamps things it creates
		const schemaByName = await ownDocsByKey(viewer.id, 'schema', 'name', bundle.schemas.map((schema) => schema.crystal.name as string));
		const schemaIds: Record<string, string> = {};
		for (const schema of bundle.schemas) {
			schemaIds[schema.key] = await upsert('schema', schemaByName.get(schema.crystal.name as string), schema.crystal, `schema ${schema.slug}`);
		}

		const componentByKey = await ownDocsByKey(viewer.id, 'component', 'componentKey', bundle.components.map((component) => component.crystal.componentKey as string));
		const componentIds: Record<string, string> = {};
		for (const component of bundle.components) {
			componentIds[component.key] = await upsert('component', componentByKey.get(component.crystal.componentKey as string), component.crystal, `component ${component.slug}`);
		}

		const actionByKey = await ownDocsByKey(viewer.id, 'action', 'actionKey', bundle.actions.map((action) => action.crystal.actionKey as string));
		const actionIds: Record<string, string> = {};
		for (const action of bundle.actions) {
			actionIds[action.key] = await upsert('action', actionByKey.get(action.crystal.actionKey as string), action.crystal, `action ${action.slug}`);
		}

		// sample data is seeded ONCE per suite — a viewer's edits to their
		// samples are theirs, and a re-install must never clobber them
		const sampleStamps = bundle.data.map((entry) => `${suite.key}:${entry.index + 1}`);
		const sampleByStamp = await ownDocsByKey(viewer.id, 'data', SAMPLE_STAMP, sampleStamps);
		const dataIds: string[] = [];
		for (const entry of bundle.data) {
			const stamp = `${suite.key}:${entry.index + 1}`;
			const existing = sampleByStamp.get(stamp);
			// passing the existing crystal back keeps the viewer's edits
			const crystal = existing ? existing.crystal : { ...entry.crystal, schemaId: schemaIds[entry.schemaKey], [SAMPLE_STAMP]: stamp };
			dataIds.push(await upsert('data', existing, crystal, `data ${entry.shareId}`));
		}

		const pageIds: Record<string, string> = {};
		for (const page of bundle.pages) {
			const bindings = Object.fromEntries(Object.entries(componentIds).map(([key, id]) => [suiteSlug(suite.key, key), id]));
			const crystal = { ...page.crystal, blocks: bindSuiteComponentRefs(page.crystal.blocks as DemoBlock[], bindings), forkOf: page.shareId };
			pageIds[page.key] = await upsert('webpage', pageByKey.get(page.pageKey), crystal, `page ${page.slug}`);
		}
		const entryPageId = pageIds[bundle.pages[0].key];

		// Point the app at its entry page only when it has no entry point, or its
		// entry point was deleted; a viewer's own choice of entry stays.
		if (app) {
			const metadata = (app.crystal.metadata as Record<string, unknown> | undefined) || {};
			const current = metadata.entryPointThingId ?? metadata.entryPageId;
			const valid = typeof current === 'string' && current !== '' && (current === entryPageId || (await thingExists(current)));
			if (!valid) {
				const result = await updateThing(viewer, app.shareId, { crystal: { metadata: { ...metadata, entryPointThingId: entryPageId } } });
				if (isFail(result)) throw new Error(`app folder: ${result.error}`);
				if (!appCreated) updated += 1;
			}
		}

		return {
			ok: true,
			suite: suite.key,
			title: suite.title,
			created,
			updated,
			schemaIds,
			componentIds,
			actionIds,
			pageIds,
			dataIds,
			entryPageId,
			entryPageKey: suiteEntryPageKey(suite),
			appId
		};
	} catch (error) {
		return fail(422, `Install stopped: ${(error instanceof Error ? error.message : String(error)).slice(0, 400)}`);
	}
};
