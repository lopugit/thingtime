import assert from 'node:assert/strict';
import test from 'node:test';
import { SHARED_BY_LINK, appActivation, appPartsNamedBy, appRefusals, copiedActivation, copiedAppFolder, isAppDefinition, rewriteAppLinks, rewriteAppPart, selectAppProgram } from './forkAppCore';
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

test('no data Thing comes along, whatever its schema is, where it is or who wrote it', () => {
	const stop = thing('stop-schema', 'schema', { name: 'stop' }), other = thing('other-schema', 'schema', { name: 'note' });
	// Archived, so it is not one of the definitions, but the row still names it.
	const old = thing('old-schema', 'schema', { name: 'old-stop' }, { libraryArchived: true });
	const page = thing('page', 'webpage'), action = thing('act', 'action', { capabilities: [{ capability: 'things.read', schemas: ['app.settings'] }] });
	const rows = [
		thing('by-id', 'data', { schemaId: 'stop-schema' }), thing('by-name', 'data', { schema: 'stop' }), thing('hidden-schema', 'data', { schemaId: 'not-readable' }),
		thing('archived-schema', 'data', { schemaId: 'old-schema', schema: 'old-stop' }), thing('label-schema', 'data', { schema: 'app.settings', phone: 'synthetic' }),
		thing('no-schema', 'data', { title: 'saved' }), thing('foreign', 'data', { schemaId: 'other-schema' }), thing('written', 'data', {}, { appWritten: { rootId: 'app' } })
	];
	const { composition, rows: left, missing } = selectAppProgram([page, action, stop], composed([page, action, stop, ...rows, old, other], [
		['page', 'action', 'act', action], ['act', 'schema', 'stop', stop], ['act', 'schema', 'app.settings'], ...rows.map((row): any => ['act', 'data', row.shareId, row]),
		['by-id', 'schema', 'stop-schema', stop], ['hidden-schema', 'schema', 'not-readable'], ['archived-schema', 'schema', 'old-schema', old], ['foreign', 'schema', 'other-schema', other], ['act', 'data', 'unreadable-row']
	], ['act:schema:app.settings']));
	assert.deepEqual([...composition.docs.keys()], ['page', 'act', 'stop-schema']);
	assert.deepEqual([...left].sort(), [...rows.map((row) => row.shareId), 'unreadable-row'].sort(), 'every one of them is counted for the dialog');
	assert.deepEqual(missing, [], 'a row that nobody else may read does not stop the copy');
	assert.ok([...composition.requiredReferences].every((key) => composition.references.has(key)), 'what is left can be copied whole');
	assert.equal(composition.data.size, 0);
});

test('what only a row reaches stays behind with it, and unused definitions come along', () => {
	const own = thing('own', 'schema', { name: 'own' }), unused = thing('unused', 'action'), action = thing('act', 'action');
	const row = thing('row', 'data', { schemaId: 'own' }), drawn = thing('drawn', 'component');
	const { composition } = selectAppProgram([action, unused, own], composed([action, row, drawn, own, unused], [['act', 'data', 'row', row], ['row', 'schema', 'own', own], ['row', 'component', 'drawn', drawn]]));
	assert.deepEqual([...composition.docs.keys()], ['act', 'unused', 'own']);
});

test('every missing part is listed with who uses it, and a private folder is not counted', () => {
	const page = thing('page', 'webpage', { name: 'Board' });
	const { missing, composition } = selectAppProgram([page], composed([page], [['page', 'action', 'save:stop'], ['page', 'component', 'list']], ['page:component:list']));
	assert.deepEqual(missing, [{ parent: 'page', kind: 'action', ref: 'save:stop' }], 'an optional reference is not required');
	const line = 'The page “Board” uses the Action “save:stop”, which is missing or not shared with you.';
	const unreadable = [thing('x', 'component', { name: 'Secret' }), thing('y', 'component'), thing('z', 'schema')];
	assert.deepEqual(appRefusals(unreadable, null, missing, composition.docs, true), ['2 Components in this app are not shared with you.', '1 schema in this app is not shared with you.', line]);
	assert.deepEqual(appRefusals(unreadable, null, missing, composition.docs, false), ['Some parts of this app are private.', line]);
	assert.deepEqual(appRefusals([], null, [], composition.docs, true), []);
	assert.deepEqual(appRefusals([], SHARED_BY_LINK, [], composition.docs, false), [SHARED_BY_LINK], 'parts that are shared by link are not called private');
	assert.deepEqual(appRefusals(unreadable.slice(2), SHARED_BY_LINK, missing, composition.docs, true), ['1 schema in this app is not shared with you.', SHARED_BY_LINK, line]);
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
	assert.deepEqual(copiedActivation(page({ ...daily, readAfter: ['act', 'act-key', 'elsewhere'] }), new Map([...docs, ['keyed', thing('keyed', 'action', { actionKey: 'act-key' })]]), new Map([...ids, ['keyed', 'new-keyed']]))!.readAfter,
		['new-act', 'new-keyed', 'elsewhere'], 'the list names the copied Actions, as the copied sources do');
	assert.deepEqual(copiedActivation(page({ ...daily, readAfter: [] }), docs, ids)!.readAfter, []);
	assert.equal(appActivation(page({ action: 'gone', cadence: 'open' }), docs), null);
	assert.equal(appActivation(page(undefined), docs), null);
	assert.equal(appActivation(page({ action: 'act' }), docs), null, 'an invalid setting is not a run');
});

test('links and ids follow the copy; words, files and other sites do not', () => {
	const id = 'a1b2c3d4-0000-4000-8000-000000000001', copy = 'b1b2c3d4-0000-4000-8000-000000000002';
	const longKey = 'jims-board-of-the-week-1a2b3c4d';
	const links = { ids: new Map([[id, copy], ['app-1', 'new-app']]), pages: new Map([['board', 'new-board'], [longKey, 'new-week']]) };
	const link = (value: string) => rewriteAppLinks(value, links);
	assert.equal(link(`/p/${id}?tab=1#x`), `/p/${copy}?tab=1#x`);
	assert.equal(link('/p/board'), '/p/new-board');
	assert.equal(link('/builder?app=app-1&page=board'), '/builder?app=new-app&page=new-board');
	assert.equal(link(`Open "/thing/${id}" now`), `Open "/thing/${copy}" now`);
	assert.equal(link(`https://thingtime.com/p/${id}`), `https://thingtime.com/p/${copy}`);
	assert.equal(link('https://example.com/p/board'), 'https://example.com/p/board');
	assert.equal(link(id), copy);
	assert.equal(link(`{result.${id}.title} (${id}) %2F${id}`), `{result.${copy}.title} (${copy}) %2F${copy}`, 'as in the steps of a copied Action');
	assert.equal(link(longKey), 'new-week');
	for (const same of ['board', 'app-1', `x${id}`, `${id}_x`, `See ${longKey}`, '/api/v1/attachments/content?id=a1b2c3d4-0000-4000-8000-00000000000f', '/p/{page}', '/p/other', '/builder?kind=page']) assert.equal(link(same), same);
	assert.deepEqual(rewriteAppLinks({ a: [{ href: '/p/board' }, 3, null], [id]: true, board: 1, '/p/board': 2 }, links), { a: [{ href: '/p/new-board' }, 3, null], [copy]: true, board: 1, '/p/new-board': 2 });
});

test('a link with a username and a URL name follows the copy as a whole', () => {
	const links = { ids: new Map(), pages: new Map([['ada', 'new-ada'], ['ada/board', 'new-board'], ['a.da-b_c/board', 'new-dots']]) };
	const link = (value: string) => rewriteAppLinks(value, links);
	assert.equal(link('/p/ada/board?tab=1'), '/p/new-board?tab=1');
	assert.equal(link('Open "/thing/ada/board"'), 'Open "/thing/new-board"');
	assert.equal(link('/p/ada'), '/p/new-ada');
	assert.equal(link('See /p/ada.'), 'See /p/new-ada.');
	assert.equal(link('/p/a.da-b_c/board#x'), '/p/new-dots#x');
	for (const same of ['/p/ada/other', '/p/bob/board', 'https://example.com/p/ada/board']) assert.equal(link(same), same);
});

test('each kind of part names the copy in its own way', () => {
	const id = 'a1b2c3d4-0000-4000-8000-000000000001', copy = 'b1b2c3d4-0000-4000-8000-000000000002';
	const links = { ids: new Map([[id, copy]]), pages: new Map([['help', copy]]) };
	assert.deepEqual(rewriteAppPart(thing('c', 'component'), { forkOf: id, render: { ttMap: { [id]: `{result.${id}.title}` } } }, links), { forkOf: id, render: { ttMap: { [copy]: `{result.${copy}.title}` } } });
	assert.deepEqual(rewriteAppPart(thing('a', 'action'), { steps: [{ op: 'things.search', where: { [id]: 1 } }, { op: 'return', value: '/p/help' }] }, links),
		{ steps: [{ op: 'things.search', where: { [id]: 1 } }, { op: 'return', value: `/p/${copy}` }] }, 'the ids in an Action are already done, and its row fields stay');
	assert.deepEqual(rewriteAppPart(thing('s', 'schema'), { fields: [{ name: id }], render: { href: '/p/help' } }, links), { fields: [{ name: id }], render: { href: `/p/${copy}` } });
	assert.deepEqual(rewriteAppPart(thing('s', 'schema'), { fields: [] }, links), { fields: [] });
});

test('a part names another one by an id or an address, and in no other way', () => {
	const id = 'a1b2c3d4-0000-4000-8000-000000000001', chosen = 'draft-1', key = 'b1b2c3d4-0000-4000-8000-000000000002';
	const links = { ids: new Map([[id, id], [chosen, chosen]]), pages: new Map([['help', key]]) };
	const named = (kind: string, crystal: any) => [...appPartsNamedBy(thing('x', kind, crystal), links)];
	assert.deepEqual(named('webpage', { blocks: [{ text: 'Read /p/help' }, { props: { href: `/thing/${id}` } }] }), [key, id]);
	assert.deepEqual(named('component', { render: { ttMap: { [id]: 'yes' } } }), [id]);
	assert.deepEqual(named('action', { steps: [{ op: 'return', value: `/builder?page=${chosen}` }] }), [chosen]);
	for (const crystal of [{ name: 'help' }, { text: `The word ${chosen}, https://example.com/p/help` }, { text: `x${id}` }, { forkOf: id }]) assert.deepEqual(named('webpage', crystal), []);
	assert.deepEqual(named('schema', { fields: [{ name: id }] }), [], 'a field is not a link');
});

test('a copied folder keeps how the app looks and drops how it was installed', () => {
	const page = thing('page', 'webpage'), action = thing('act', 'action', { actionKey: 'go' });
	const copy = { ownerId: page.ownerId, docs: new Map([['page', page], ['act', action]]), ids: new Map([['page', 'new-page'], ['act', 'new-act'], ['face', 'new-face']]), links: { ids: new Map([['page', 'new-page']]), pages: new Map() }, held: new Set<string>(), entryPoint: 'new-page' };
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

test('a copied automatic run and a drawn folder keep the owner’s Action when another person’s Action has that name as its id', () => {
	const own = thing('own', 'action', { actionKey: 'go' }), other = { ...thing('go', 'action'), ownerId: 'somebody-else' };
	// The owner's own one that gives way answers by its id after the name.
	const limited = { ...thing('go', 'action', { actionKey: 'x' }), limitedCreator: 'a-token' };
	const page = thing('page', 'webpage', { activationAction: { action: 'go', cadence: 'open', readAfter: ['go'] } });
	const ids = new Map([['own', 'new-own'], ['go', 'new-go']]);
	const drawn = { renderComponent: { render: { tag: 'button', ttAction: 'go' } } }, links = { ids: new Map(), pages: new Map() };
	const names = new Set(['go']), nobody = new Set<string>();
	const cases: [any[], Set<string>, string | null, string][] = [
		[[other, own], names, 'new-own', 'new-own'], [[own, other], names, 'new-own', 'new-own'],
		// The owner's Action could not be read, or nobody of the app holds the name.
		[[other], names, null, ''], [[other], nobody, null, 'new-go'],
		[[limited, own], names, 'new-own', 'new-own'], [[limited], names, 'new-go', ''], [[limited], nobody, 'new-go', 'new-go']
	];
	for (const [docs, held, run, button] of cases) {
		const included = new Map(docs.map((doc) => [doc.shareId, doc]));
		assert.deepEqual(copiedActivation(page, included, ids), run && { action: run, cadence: 'open', readAfter: [run] });
		assert.deepEqual((copiedAppFolder('R', drawn, { ownerId: page.ownerId, docs: included, ids, links, held }) as any).renderComponent.render.ttAction, button);
	}
});
