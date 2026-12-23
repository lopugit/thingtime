import assert from 'node:assert/strict';
import test from 'node:test';
import { appActivation, appRefusals, copiedActivation, copiedAppFolder, isAppDefinition, rewriteAppLinks, selectAppProgram } from './forkAppCore';
import type { SharedComposition } from './sharedComposition';

const thing = (shareId: string, kind: string, crystal: any = {}, extra: any = {}): any => ({ shareId, ownerId: 'author', thingtime: [kind], crystal, ...extra });
const composed = (docs: any[], edges: [string, string, string, any?][], optional: string[] = []): SharedComposition => ({
	root: docs[0], docs: new Map(docs.map((doc) => [doc.shareId, doc])), actions: new Map(), children: new Map(), contexts: new Map(), boundaries: new Map(),
	data: new Map(docs.filter((doc) => doc.thingtime.includes('data')).map((doc) => [doc.shareId, doc])),
	references: new Map(edges.filter(([, , , doc]) => doc).map(([parent, kind, ref, doc]) => [`${parent}:${kind}:${ref}`, doc])),
	requiredReferences: new Set(edges.map(([parent, kind, ref]) => `${parent}:${kind}:${ref}`).filter((key) => !optional.includes(key)))
});

test('a definition is a page, Component, Action or schema; a row never is', () => {
	for (const kind of ['webpage', 'component', 'action', 'schema']) assert.equal(isAppDefinition(thing('a', kind)), true);
	for (const kind of ['data', 'post', 'folder', 'attachment', 'theme']) assert.equal(isAppDefinition(thing('a', kind)), false);
	assert.equal(isAppDefinition(thing('a', 'webpage', {}, { targetId: 'post' })), false);
	assert.equal(isAppDefinition({ thingtime: ['webpage', 'builder-thing'] }), true);
});

test('rows stay behind: in a data folder, written by an app, or of a schema that belongs to the app', () => {
	const stop = thing('stop-schema', 'schema', { name: 'stop' }), other = thing('other-schema', 'schema', { name: 'note' });
	const page = thing('page', 'webpage'), action = thing('act', 'action');
	const rows = [
		thing('in-folder', 'data', { title: 'saved' }), thing('by-id', 'data', { schemaId: 'stop-schema' }), thing('by-name', 'data', { schema: 'stop' }),
		thing('hidden-schema', 'data', { schemaId: 'not-readable' })
	];
	const kept = [thing('plain', 'data', { title: 'help text' }), thing('foreign', 'data', { schemaId: 'other-schema' })];
	const { composition, rows: left, missing } = selectAppProgram([page, action, stop], composed([page, action, stop, ...rows, ...kept, other], [
		['page', 'action', 'act', action], ['act', 'schema', 'stop', stop], ...[...rows, ...kept].map((row): any => ['act', 'data', row.shareId, row]),
		['by-id', 'schema', 'stop-schema', stop], ['hidden-schema', 'schema', 'not-readable'], ['foreign', 'schema', 'other-schema', other], ['act', 'data', 'unreadable-row']
	]), new Set(['in-folder']));
	assert.deepEqual([...composition.docs.keys()], ['page', 'act', 'stop-schema', 'plain', 'foreign', 'other-schema']);
	assert.deepEqual([...left].sort(), ['by-id', 'by-name', 'hidden-schema', 'in-folder', 'unreadable-row']);
	assert.deepEqual(missing, [], 'a row that nobody else may read does not stop the copy');
	assert.ok([...composition.requiredReferences].every((key) => composition.references.has(key)), 'what is left can be copied whole');
	assert.deepEqual([...composition.data.keys()], ['plain', 'foreign']);
});

test('what only a row reaches stays behind with it, and unused definitions come along', () => {
	const own = thing('own', 'schema', { name: 'own' }), unused = thing('unused', 'action'), action = thing('act', 'action');
	const row = thing('row', 'data', { schemaId: 'own' }), drawn = thing('drawn', 'component');
	const { composition } = selectAppProgram([action, unused, own], composed([action, row, drawn, own, unused], [['act', 'data', 'row', row], ['row', 'schema', 'own', own], ['row', 'component', 'drawn', drawn]]), new Set());
	assert.deepEqual([...composition.docs.keys()], ['act', 'unused', 'own']);
});

test('every missing part is listed with who uses it, and a private folder is not counted', () => {
	const page = thing('page', 'webpage', { name: 'Board' });
	const { missing, composition } = selectAppProgram([page], composed([page], [['page', 'action', 'save:stop'], ['page', 'component', 'list']], ['page:component:list']), new Set());
	assert.deepEqual(missing, [{ parent: 'page', kind: 'action', ref: 'save:stop' }], 'an optional reference is not required');
	const line = 'The page “Board” uses the Action “save:stop”, which is missing or not shared with you.';
	const unreadable = [thing('x', 'component', { name: 'Secret' }), thing('y', 'component'), thing('z', 'schema')];
	assert.deepEqual(appRefusals(unreadable, missing, composition.docs, true), ['2 Components in this app are not shared with you.', '1 schema in this app is not shared with you.', line]);
	assert.deepEqual(appRefusals(unreadable, missing, composition.docs, false), ['Some parts of this app are private.', line]);
	assert.deepEqual(appRefusals([], [], composition.docs, true), []);
});

test('a copied automatic run starts the copied Action and never reads the author’s settings', () => {
	const action = thing('act', 'action', { actionKey: 'roll-over' }), other = thing('else', 'action', { actionKey: 'roll-over' }, { ownerId: 'somebody' });
	const page = (activationAction: any) => thing('page', 'webpage', { activationAction });
	const docs = new Map([['else', other], ['act', action], ['page', page({})]]);
	const ids = new Map([['act', 'new-act'], ['stop-schema', 'new-schema']]);
	const daily = { action: 'roll-over', cadence: 'day', timeZone: 'Australia/Brisbane', inputs: { schema: 'stop-schema', days: 7, word: 'act-now' } };
	assert.deepEqual(copiedActivation(page({ ...daily, cutoffTime: { thingId: 'settings', schemaId: 'stop-schema', field: 'time' } }), docs, ids),
		{ action: 'new-act', cadence: 'day', timeZone: 'Australia/Brisbane', inputs: { schema: 'new-schema', days: 7, word: 'act-now' } });
	assert.equal(copiedActivation(page({ ...daily, cutoffTime: '04:30' }), docs, ids)!.cutoffTime, '04:30');
	assert.equal(appActivation(page({ action: 'gone', cadence: 'open' }), docs), null);
	assert.equal(appActivation(page(undefined), docs), null);
	assert.equal(appActivation(page({ action: 'act' }), docs), null, 'an invalid setting is not a run');
});

test('links and whole ids follow the copy; words, files and other sites do not', () => {
	const id = 'a1b2c3d4-0000-4000-8000-000000000001', copy = 'b1b2c3d4-0000-4000-8000-000000000002';
	const targets = new Map([[id, copy], ['board', 'new-board'], ['app-1', 'new-app']]);
	const link = (value: string) => rewriteAppLinks(value, targets);
	assert.equal(link(`/p/${id}?tab=1#x`), `/p/${copy}?tab=1#x`);
	assert.equal(link('/p/board'), '/p/new-board');
	assert.equal(link('/builder?app=app-1&page=board'), '/builder?app=new-app&page=new-board');
	assert.equal(link(`Open "/thing/${id}" now`), `Open "/thing/${copy}" now`);
	assert.equal(link(`https://thingtime.com/p/${id}`), `https://thingtime.com/p/${copy}`);
	assert.equal(link('https://example.com/p/board'), 'https://example.com/p/board');
	assert.equal(link(id), copy);
	for (const same of ['board', `x${id}`, `note ${id}`, `/api/v1/attachments/content?id=${id}`, '/p/{page}', '/p/other', '/builder?kind=page']) assert.equal(link(same), same);
	assert.deepEqual(rewriteAppLinks({ a: [{ href: '/p/board' }, 3, null], [id]: true }, targets), { a: [{ href: '/p/new-board' }, 3, null], [id]: true });
});

test('a copied folder keeps how the app looks and drops how it was installed', () => {
	const page = thing('page', 'webpage'), action = thing('act', 'action', { actionKey: 'go' });
	const copy = { docs: new Map([['page', page], ['act', action]]), ids: new Map([['page', 'new-page'], ['act', 'new-act'], ['face', 'new-face']]), targets: new Map([['page', 'new-page']]), entryPoint: 'new-page' };
	const source = { name: 'Routes', icon: '🚚', description: 'Plan a day', iconUrl: '/api/v1/attachments/content?id=att', builderApp: true,
		metadata: { suiteKey: 'jims', builtinRevisions: { a: 1 }, installByDefault: true, appData: true, entryPointThingId: 'page', interactive: true, home: '/p/page' },
		renderComponent: { render: { tag: 'button', ttAction: 'go' } } };
	const folder: any = copiedAppFolder('Routes', source, copy);
	assert.deepEqual(folder, { name: 'Routes', icon: '🚚', description: 'Plan a day', metadata: { interactive: true, home: '/p/new-page', entryPointThingId: 'new-page' }, renderComponent: { render: { tag: 'button', ttAction: 'new-act' } } });
	assert.equal((copiedAppFolder('R', { iconUrl: 'https://example.com/i.png' }, copy) as any).iconUrl, 'https://example.com/i.png');
	assert.deepEqual((copiedAppFolder('R', { renderComponent: { id: 'face' } }, copy) as any).renderComponent, { id: 'new-face' });
	assert.deepEqual(copiedAppFolder('Only a name', null, { ...copy, entryPoint: undefined }), { name: 'Only a name' }, 'a private folder gives nothing else away');
	assert.equal(source.metadata.suiteKey, 'jims');
});
