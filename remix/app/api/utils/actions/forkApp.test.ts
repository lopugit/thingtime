import assert from 'node:assert/strict';
import test from 'node:test';
import { forkApp, previewForkApp, type ForkApp } from './forkApp';
import { SHARED_BY_LINK } from './forkAppCore';
import type { ForkDependencies } from './forkComposition';
import { parseForkScope } from '../../../routes/api/v1/things/fork/_fork';

const url = (id: string) => `/api/v1/attachments/content?id=${id}`;
const thing = (shareId: string, kind: string, crystal: any, folderId: string | null = 'app'): any => ({ shareId, ownerId: 'author', thingtime: [kind], acl: ['tt:all'], crystal, folderId });
const folder = (shareId: string, name: string, parent: string | null, extra: any = {}) => thing(shareId, 'folder', { name, ...extra }, parent);

const fixture = () => {
	const app = folder('app', 'Routes', null, { builderApp: true, icon: '🚚', metadata: { suiteKey: 'built-in', entryPointThingId: 'page' } });
	const folders = new Map([['parts', folder('parts', 'Parts', 'app')], ['deep', folder('deep', 'Deep', 'parts')], ['saves', folder('saves', 'Saves', 'app')], ['empty', folder('empty', 'Customer 12', 'app')]]);
	const page = thing('page', 'webpage', { name: 'Board', pageKey: 'board', activationAction: { action: 'roll', cadence: 'open' }, blocks: [
		{ type: 'component', component: 'list' }, { type: 'text', html: '<a href="/p/help">Help</a>' }, { type: 'media', src: url('att_photo') }
	] });
	const help = thing('help', 'webpage', { name: 'Help', pageKey: 'help', blocks: [{ type: 'text', html: 'Back to /p/page' }] });
	const list = thing('list', 'component', { name: 'List', render: { tag: 'button', ttAction: 'save' } }, 'deep');
	const save = thing('save', 'action', { name: 'Save', actionKey: 'save', runtime: 'browser', steps: [
		{ op: 'http.request', method: 'POST', path: '/api/v1/things', body: { thingtime: ['data'], folderId: 'saves', crystal: { schemaId: 'stop-schema' } } }, { op: 'return', value: '/p/help' }
	], capabilities: [{ capability: 'http.request', schemas: ['stop'] }] }, 'parts');
	const roll = thing('roll', 'action', { name: 'Roll over', actionKey: 'roll', steps: [] });
	const stop = thing('stop-schema', 'schema', { name: 'stop' }, null);
	const docs = new Map([page, help, list, save, roll, stop].map((doc) => [doc.shareId, doc]));
	const state: ForkApp = {
		id: 'app', viewer: { id: 'copier' } as any, name: 'Routes', rootId: 'app', folder: app, folders, held: new Set(), urlNames: new Map(), rowsLeft: 2, leftOut: 1, refused: [],
		folderOf: new Map([['list', 'deep'], ['save', 'parts'], ['deep', 'parts']]), readRoots: new Map([['page', 'page'], ['list', 'page']]),
		composition: { root: page, docs, actions: new Map(), children: new Map(), data: new Map(), contexts: new Map(), boundaries: new Map(),
			references: new Map([['page:component:list', list], ['list:action:save', save], ['save:schema:stop', stop]]), requiredReferences: new Set(['page:component:list']) }
	};
	const created: any[] = [], removed: string[] = [], copied: any[] = [], asked: string[] = [];
	let serial = 0;
	const deps: ForkDependencies = {
		uuid: () => `new-${++serial}`, waits: async () => false, revalidate: async () => assert.fail('an app is checked as an app'), listBoundFiles: async () => [],
		inspect: async (_owner, ids) => ({ ok: true, hasAny: !!ids.length, hasVisual: !!ids.length }) as any, inspectComment: async () => assert.fail(),
		bind: () => async () => {}, bindComment: () => async () => {},
		copyFile: async (viewer, id) => { assert.deepEqual([...viewer!.linkThingIds!], [viewer!.sharedRoot], 'a file is read by the link to its page'); copied.push([viewer!.sharedRoot, id]); return { ok: true, id: `copy-${id}`, attachment: {} } as any; },
		removeFile: async () => ({ ok: true, deferred: false }) as any,
		create: async (ownerId, input) => { const doc: any = { ...input, ownerId }; created.push(doc); return { ok: true, doc } as any; },
		remove: async (_viewer, id) => { removed.push(id as string); return { ok: true } as any; }
	};
	const again = async (_viewer: any, id: string) => { asked.push(id); return state; };
	return { state, deps, created, removed, copied, asked, again, by: (name: string) => created.find((doc) => doc.crystal.name === name) };
};

test('one copy makes a private app folder with every definition, and no rows', async () => {
	const f = fixture(), before = JSON.stringify([...f.state.composition.docs]);
	const result = await forkApp(f.state, {}, f.deps, f.again);
	assert.equal(result.ok, true, (result as any).error); if (!result.ok) return;
	const app = f.created[0];
	assert.deepEqual([result.id, result.copied, result.ids.length, result.filesCopied, result.leftOut], [app.shareId, 6, 10, 1, 1]);
	assert.deepEqual([app.thingtime, app.folderId, app.crystal], [['folder'], undefined, { name: 'Routes', icon: '🚚', builderApp: true, metadata: { entryPointThingId: result.pageId } }]);
	assert.ok(f.created.every((doc) => doc.ownerId === 'copier' && doc.acl.join() === 'tt:user' && !doc.thingtime.includes('data')));
	assert.equal(new Set(f.created.map((doc) => doc.shareId)).size, 10);
	assert.deepEqual(f.created.slice(0, 4).map((doc) => doc.crystal.name), ['Routes', 'Parts', 'Deep', 'Saves'], 'a folder that nothing in the app uses keeps its name to itself');
	assert.deepEqual([f.by('Parts').folderId, f.by('Deep').folderId, f.by('List').folderId, f.by('Save').folderId, f.by('Board').folderId], [app.shareId, f.by('Parts').shareId, f.by('Deep').shareId, f.by('Parts').shareId, app.shareId]);
	assert.equal(f.by('Board').shareId, result.pageId);
	assert.deepEqual(f.asked, ['app', 'app', 'app'], 'every read is checked before, between and after the writes');
	assert.equal(JSON.stringify([...f.state.composition.docs]), before);
});

test('the copy uses its own parts, folders and pages', async () => {
	const f = fixture();
	await forkApp(f.state, {}, f.deps, f.again);
	const [page, help, step] = [f.by('Board'), f.by('Help'), f.by('Save').crystal.steps[0]];
	assert.equal(page.crystal.blocks[0].component, f.by('List').shareId);
	assert.equal(page.crystal.blocks[1].html, `<a href="/p/${help.shareId}">Help</a>`);
	assert.equal(page.crystal.blocks[2].src, url('copy-att_photo'));
	assert.equal(help.crystal.blocks[0].html, `Back to /p/${page.shareId}`);
	assert.equal(page.crystal.forkOf, 'page');
	assert.equal(f.by('List').crystal.render.ttAction, f.by('Save').shareId);
	assert.deepEqual(step.body, { thingtime: ['data'], folderId: f.by('Saves').shareId, crystal: { schemaId: f.created.find((doc) => doc.thingtime.includes('schema')).shareId } }, 'an Action saves in the copied folder');
	assert.equal(f.by('Save').crystal.steps[1].value, `/p/${help.shareId}`);
	assert.deepEqual(f.copied, [['page', 'att_photo']], 'a file is read through the page that shares it');
});

test('the automatic run is off unless the copier turns it on, and then runs the copied Action', async () => {
	const off = fixture(), on = fixture();
	await forkApp(off.state, {}, off.deps, off.again);
	await forkApp(on.state, { activation: true }, on.deps, on.again);
	assert.equal(off.by('Board').crystal.activationAction, undefined);
	assert.deepEqual(on.by('Board').crystal.activationAction, { action: on.by('Roll over').shareId, cadence: 'open' });
	assert.equal('activationAction' in on.by('Help').crystal, false);
});

test('an app that cannot be copied whole is refused with the list, before any write', async () => {
	const f = fixture();
	f.state.refused = ['1 Action in this app is not shared with you.'];
	for (const result of [previewForkApp(f.state), await forkApp(f.state, {}, f.deps, f.again)]) {
		assert.equal(result.ok, false);
		assert.deepEqual([(result as any).status, (result as any).refused], [403, f.state.refused]);
		assert.match((result as any).error, /Ask its owner/);
	}
	assert.equal((previewForkApp({ ...f.state, refused: [SHARED_BY_LINK] }) as any).error, 'You cannot copy the whole app from here.', 'parts that are shared by link are not missing');
	assert.deepEqual([f.created, f.copied, f.asked], [[], [], []]);
});

test('sharing that ends during the copy removes the copy, parts first and folders last', async () => {
	const f = fixture();
	let calls = 0;
	const result = await forkApp(f.state, {}, f.deps, async () => ++calls === 3 ? { ...f.state, refused: ['Some parts of this app are private.'] } : f.state);
	assert.equal(result.ok, false);
	assert.equal(f.created.length, 10);
	assert.deepEqual(f.removed, f.created.map((doc) => doc.shareId).reverse());
});

test('a page without an app folder becomes an app, and a private folder gives only the page’s name', async () => {
	const f = fixture();
	Object.assign(f.state, { id: 'page', rootId: 'page', folder: null, folders: new Map(), folderOf: new Map(), name: 'Board' });
	const result = await forkApp(f.state, {}, f.deps, f.again);
	assert.equal(result.ok, true); if (!result.ok) return;
	assert.deepEqual(f.created[0].crystal, { name: 'Board', builderApp: true, metadata: { entryPointThingId: result.pageId } });
	assert.ok(f.created.slice(1).every((doc) => doc.folderId === result.id));
	assert.equal(f.created.some((doc) => doc.shareId === undefined), false);
});

test('the preview counts the parts, says what stays, and names each automatic run', () => {
	const f = fixture();
	assert.deepEqual(previewForkApp(f.state), { ok: true, name: 'Routes', parts: { webpage: 2, component: 1, action: 2, schema: 1 }, rowsLeft: 2, leftOut: 1, activations: [{ page: 'Board', action: 'Roll over', cadence: 'open' }] });
});

test('the request takes one scope, and its two choices only with that scope', () => {
	assert.deepEqual(parseForkScope({ id: 'a' }), { app: false, preview: false, activation: false });
	assert.deepEqual(parseForkScope({ scope: 'app' }), { app: true, preview: false, activation: false });
	assert.deepEqual(parseForkScope({ scope: 'app', preview: true, activation: false }), { app: true, preview: true, activation: false });
	for (const body of [{ scope: 'folder' }, { scope: null }, { preview: true }, { activation: true }, { activation: false }, { scope: 'app', activation: 'yes' }, { scope: 'app', preview: 1 }]) assert.equal(parseForkScope(body as any), null, JSON.stringify(body));
});
