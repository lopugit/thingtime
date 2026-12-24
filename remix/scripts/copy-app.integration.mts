// "Copy this app" end to end, with synthetic accounts. Real APIs only, on a
// disposable loopback replica set. Never production. Setup: TESTING.md, "Copy this app".
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = process.env.COPY_APP_TEST_BASE;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Set disposable loopback COPY_APP_TEST_BASE');
const status = await fetch(base + '/api/v1/mongodb/status').then((r) => r.json());
assert.match(status.host, /^127\.0\.0\.1:\d+$/);
assert.deepEqual([!!status.replicaSet, status.custom], [true, false]);

type Who = { cookie?: string };
const send = async (who: Who, path: string, body?: unknown) => {
	const response = await fetch(base + path, {
		method: body === undefined ? 'GET' : 'POST', headers: { ...(who.cookie ? { Cookie: who.cookie, Origin: base! } : {}), 'Content-Type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return { status: response.status, data: await response.json().catch(() => null) as any, headers: response.headers };
};
const good = async (...args: Parameters<typeof send>) => {
	const result = await send(...args);
	assert.equal(result.data?.ok, true, `${args[1]} ${result.status} ${JSON.stringify(result.data)}`);
	return result.data;
};
const register = async (name: string) => {
	const username = `ca_${name}_${randomUUID().slice(0, 8)}`;
	const response = await send({}, '/api/v1/auth/register', { username, password: `Copy-${randomUUID()}-9a!`, email: `${username}@example.invalid` });
	assert.equal(response.data?.ok, true, response.data?.error);
	return { username, id: response.data.user.id as string, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
};
const passed = (name: string) => console.log(`ok - ${name}`);
const author = await register('author'), copier = await register('copier');
type Account = typeof author;
const create = async (who: Account, kind: string, crystal: any, extra: any = {}) => (await good(who, '/api/v1/things', { thingtime: [kind], crystal, acl: ['tt:user'], ...extra })).thing;
const read = async (who: Who, id: string) => (await send(who, `/api/v1/things?id=${id}`)).data?.thing ?? null;
const inside = async (who: Account, folderId: string): Promise<any[]> => {
	const found: any[] = [];
	for (let cursor = ''; ;) {
		const page = await good(who, `/api/v1/things?folder=${folderId}&limit=50${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
		found.push(...page.things);
		if (!page.nextCursor) return found;
		cursor = page.nextCursor;
	}
};
const tree = async (who: Account, folderId: string): Promise<any[]> => (await Promise.all((await inside(who, folderId)).map(async (thing) => [thing, ...(thing.thingtime.includes('folder') ? await tree(who, thing.id) : [])]))).flat();
const named = (things: any[], name: string) => things.filter((thing) => thing.crystal.name === name || thing.crystal.title === name);
const one = (things: any[], name: string) => { const found = named(things, name); assert.equal(found.length, 1, `${name}: ${found.length}`); return found[0]; };
const ownedBy = async (who: Account): Promise<number> => (await good(who, '/api/v1/things?count=true&libraryArchive=active')).count;
const copy = (who: Who, id: string, extra: any = {}) => send(who, '/api/v1/things/fork', { id, scope: 'app', ...extra });

// ── a synthetic app with saved rows ─────────────────────────────────────────
const app = await create(author, 'folder', { name: 'Rounds', icon: '🚚', builderApp: true });
const parts = await create(author, 'folder', { name: 'Parts' }, { folderId: app.id });
const customers = await create(author, 'folder', { name: 'Customers of the author' }, { folderId: app.id });
// An Action can use an id as an object key only when it starts with a letter.
const makeSchema = async (): Promise<any> => {
	const made = await create(author, 'schema', { name: `ca-stop-${randomUUID().slice(0, 6)}`, fields: ['title', 'note'].map((name) => ({ name, type: 'string' })) });
	return /^[a-z]/.test(made.id) ? made : makeSchema();
};
const schema = await makeSchema(), oldSchema = await create(author, 'schema', { name: `ca-old-${randomUUID().slice(0, 6)}`, fields: [{ name: 'title', type: 'string' }] }, { folderId: parts.id });
await good(author, '/api/v1/things/update', { id: schema.id, folderId: parts.id });
const settings = await create(author, 'data', { title: 'Author settings', schema: schema.crystal.name, schemaId: schema.id }, { folderId: app.id });
// Rows that no schema in use marks: its schema is archived, is only a label, or is not there.
const unmarked = [
	await create(author, 'data', { title: 'Author row of an archived schema', schema: oldSchema.crystal.name, schemaId: oldSchema.id }, { folderId: app.id }),
	await create(author, 'data', { title: 'Author row with a label', schema: 'ca.settings' }, { folderId: app.id }),
	await create(author, 'data', { title: 'Author row without a schema' }, { folderId: app.id })
];
await good(author, '/api/v1/things/bulk', { op: 'archive', ids: [oldSchema.id] });
const saves = await create(author, 'folder', { name: 'Saves of the author' }, { folderId: app.id });
const oldFolder = await create(author, 'folder', { name: 'Old drafts' }, { folderId: app.id });
const row = await create(author, 'data', { title: 'Author stop in the app folder', schema: schema.crystal.name, schemaId: schema.id }, { folderId: customers.id });
const can = (name: string) => [{ capability: `things.${name}`, schemas: [schema.id] }];
const act = (name: string, inputs: string[], steps: any[], capabilities: any[], extra: any = {}) =>
	create(author, 'action', { name, actionKey: `ca-${randomUUID()}`, inputs: inputs.map((input) => ({ name: input, type: 'string' })), steps, capabilities, appData: true, ...extra }, { folderId: parts.id });
const save = await act('Save stop', ['title'], [{ op: 'things.create', schema: schema.id, values: { title: '$input.title' } }, { op: 'return', value: '$step.1' }], can('create'));
await act('List stops', [], [{ op: 'things.search', schema: schema.id }, { op: 'return', value: '$step.1' }], can('read'));
await act('Read settings', [], [...[settings, ...unmarked].map((thing) => ({ op: 'things.get', id: thing.id })), { op: 'return', value: '$step.1' }], [{ capability: 'things.read', schemas: [schema.id, 'ca.settings'] }]);
const bySchema = await act('Greeting by schema', [], [{ op: 'return', value: { [schema.id]: { title: 'hello' } } }], []);
await act('Save in the folder', [], [{ op: 'http.request', method: 'POST', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.28.0', body: { thingtime: ['data'], folderId: saves.id, crystal: { title: 'saved by request' } } }, { op: 'return', value: '$step.1' }],
	[{ capability: 'http.request', endpoints: ['POST /api/v1/things'] }], { runtime: 'browser', appData: undefined });
const rollOver = await act('Roll over', [], [{ op: 'return', value: 1 }], []);
await act('Nothing uses me', [], [{ op: 'return', value: 2 }], []);
const list = await create(author, 'component', { name: 'Stop list', componentKey: `ca-${randomUUID()}`, render: { tag: 'div', children: [{ tag: 'button', ttAction: save.id, children: ['Save'] }, { tag: 'a', props: { href: '/p/HELP' }, children: ['Help'] }] } }, { folderId: parts.id });
const putAway = await create(author, 'component', { name: 'Put away', componentKey: `ca-${randomUUID()}`, render: { tag: 'div', children: ['old'] } }, { folderId: parts.id });
await good(author, '/api/v1/things/bulk', { op: 'archive', ids: [putAway.id] });
// Archiving a folder marks only the folder. One part in it is still used, and one is not.
const greeting = await create(author, 'component', { name: 'Greeting', componentKey: `ca-${randomUUID()}`, source: { action: bySchema.id }, render: { tag: 'p', children: [`{result.${schema.id}.title}`] } }, { folderId: oldFolder.id });
await create(author, 'webpage', { name: 'Private draft', blocks: [] }, { folderId: oldFolder.id });
await good(author, '/api/v1/things/bulk', { op: 'archive', ids: [oldFolder.id] });
const activationAction = { action: rollOver.id, cadence: 'day', timeZone: 'Australia/Brisbane', readAfter: [rollOver.id] };
const page = await create(author, 'webpage', { name: 'Board', blocks: [{ id: 'b1', type: 'component', component: list.id }], activationAction }, { folderId: app.id, acl: ['tt:all'] });
const help = await create(author, 'webpage', { name: 'Help', blocks: [{ id: 'b1', type: 'text', text: `Go back to /p/${page.id}` }, { id: 'b2', type: 'component', component: greeting.id }] }, { folderId: app.id });
await good(author, '/api/v1/things/update', { id: list.id, crystal: JSON.parse(JSON.stringify(list.crystal).replace('/p/HELP', `/p/${help.id}`)) });
await good(author, '/api/v1/things/update', { id: app.id, crystal: { ...app.crystal, metadata: { entryPointThingId: page.id, suiteKey: 'not-yours' } } });
const run = (who: Who, action: any, onPage: string, inputs: any = {}, extra: any = {}) => send(who, '/api/v1/actions/run', { action: action.id, inputs, page: onPage, appData: true, ...extra });
assert.equal((await run(author, save, page.id, { title: 'Author stop in the data folder' })).data.status, 'ok');
const authorBefore = JSON.stringify(await tree(author, app.id));

// ── who may copy ────────────────────────────────────────────────────────────
assert.equal((await copy({}, page.id)).status, 401);
for (const extra of [{ scope: 'all' }, { preview: 1 }, { scope: undefined, activation: true }]) assert.equal((await copy(copier, page.id, extra)).status, 400, JSON.stringify(extra));
assert.equal((await copy(copier, app.id)).status, 404, 'a private folder is not there');
const refused = await copy(copier, page.id, { preview: true });
assert.deepEqual([refused.status, refused.data.refused], [403, ['Some parts of this app are private.']]);
assert.equal((await copy(copier, page.id)).status, 403);
const share = async (things: any[], acl = ['tt:all']) => { for (const thing of things) await good(author, '/api/v1/things/update', { id: thing.id, acl }); };
const isDefinition = (thing: any) => ['webpage', 'component', 'action', 'schema'].some((kind) => thing.thingtime.includes(kind));
const definitions = (await tree(author, app.id)).filter((thing) => isDefinition(thing) && thing.folderId !== oldFolder.id && thing.id !== oldSchema.id);
await share([app]);
const counted = await copy(copier, app.id, { preview: true });
// The page shares what it uses: its Component, that Component's Action and the schema.
assert.deepEqual(counted.data.refused, ['1 page in this app is not shared with you.', '6 Actions in this app are not shared with you.']);
assert.equal(JSON.stringify(counted.data).includes('Nothing uses me'), false, 'a private part is counted, never named');
const ownFolders = async (who: Account): Promise<any[]> => (await good(who, '/api/v1/things?thingtime=folder&limit=50')).things.filter((thing: any) => thing.author.id === who.id);
assert.equal(named(await ownFolders(copier), 'Rounds').length, 0);
passed('an app that cannot be read whole is refused with a list, and nothing is written');

// ── B copies A's app ────────────────────────────────────────────────────────
await share([...definitions, parts]);
const preview = await good(copier, '/api/v1/things/fork', { id: page.id, scope: 'app', preview: true });
assert.deepEqual([preview.name, preview.parts, preview.rowsLeft, preview.activations], ['Rounds', { webpage: 2, component: 2, action: 7, schema: 1 }, 4, [{ page: 'Board', action: 'Roll over', cadence: 'day' }]]);
const made = await good(copier, '/api/v1/things/fork', { id: page.id, scope: 'app' });
assert.deepEqual([made.copied, made.filesCopied], [12, 0]);
const copied = await tree(copier, made.id), folder = await read(copier, made.id);
assert.deepEqual([folder.crystal.name, folder.crystal.icon, folder.crystal.builderApp, folder.crystal.metadata], ['Rounds', '🚚', true, { entryPointThingId: made.pageId }]);
assert.deepEqual(copied.map((thing) => thing.crystal.name).filter((name) => !name.startsWith('ca-stop')).sort(), ['Board', 'Folder', 'Greeting', 'Greeting by schema', 'Help', 'List stops', 'Nothing uses me', 'Parts', 'Read settings', 'Roll over', 'Save in the folder', 'Save stop', 'Stop list']);
assert.ok([folder, ...copied].every((thing) => thing.author.id === copier.id && thing.acl.join() === 'tt:user' && !thing.thingtime.includes('data')));
const originals = new Set([app, ...definitions, greeting, parts, saves, oldFolder, oldSchema, settings, ...unmarked, row].map((thing) => thing.id));
assert.ok(copied.every((thing) => !originals.has(thing.id)));
const left = JSON.stringify(copied.map(({ crystal: { forkOf, ...crystal } }) => crystal)).match(/[\w-]{20,}/g)!.filter((id) => originals.has(id));
assert.deepEqual([...new Set(left)].sort(), [settings, ...unmarked].map((thing) => thing.id).sort(), 'only the rows that stayed behind are still named');
assert.equal(one(copied, 'Board').crystal.activationAction, undefined);
assert.ok(JSON.stringify(one(copied, 'Stop list').crystal).includes(`/p/${one(copied, 'Help').id}`));
passed('one copy brings every page, Component, Action and schema, used or not, and no rows');

const dataFolders = async (who: Account) => (await ownFolders(who)).filter((thing) => thing.crystal.metadata?.appData);
assert.equal((await dataFolders(copier)).length, 0, 'the data folder is made when the copy first needs it');
const mineSave = one(copied, 'Save stop'), mineList = one(copied, 'List stops'), mineSchema = copied.find((thing) => thing.thingtime.includes('schema'));
const rowsOf = async (who: Who, action: any, onPage: string) => {
	const { data } = await run(who, action, onPage, {}, { source: 'component' });
	assert.equal(data.status, 'ok', JSON.stringify(data));
	return (data.result.items ?? data.result.things ?? data.result) as any[];
};
assert.deepEqual(await rowsOf(copier, mineList, made.pageId), [], 'the copy starts empty');
assert.equal((await run(copier, mineSave, made.pageId, { title: 'Copier stop' })).data.status, 'ok');
const [saved] = await rowsOf(copier, mineList, made.pageId);
assert.deepEqual([saved.crystal.title, saved.crystal.schemaId, (await read(copier, saved.id)).author.id], ['Copier stop', mineSchema.id, copier.id]);
assert.deepEqual((await dataFolders(copier)).map((thing: any) => thing.id), [(await read(copier, saved.id)).folderId]);
for (const id of [settings.id, ...unmarked.map((thing) => thing.id), row.id, (await dataFolders(author))[0].id]) assert.equal(await read(copier, id), null, 'the author’s rows stay the author’s');
for (const id of [made.id, made.pageId, mineSave.id, saved.id]) assert.equal(await read(author, id), null, 'the author sees nothing of the copy');
assert.equal(JSON.stringify((await tree(author, app.id)).filter((thing) => thing.thingtime.includes('data'))), JSON.stringify(JSON.parse(authorBefore).filter((thing: any) => thing.thingtime.includes('data'))));
const greeted = await run(copier, one(copied, 'Greeting by schema'), made.pageId, {}, { source: 'component' });
assert.deepEqual(greeted.data.result, { [mineSchema.id]: { title: 'hello' } });
assert.deepEqual(one(copied, 'Greeting').crystal.render.children, [`{result.${mineSchema.id}.title}`], 'what is drawn reads the key that the copied Action returns');
passed('the copy runs its own Actions on its own schemas and its own empty data folder');

// The author's folder is private, so the copy has an empty one without its name.
const posted = await good(copier, '/api/v1/things', one(copied, 'Save in the folder').crystal.steps[0].body);
assert.deepEqual([posted.thing.folderId, posted.thing.author.id], [one(copied, 'Folder').id, copier.id]);
assert.equal((await inside(author, saves.id)).length, 0);
passed('an Action that saves in a private folder of the app saves in the copy');

// ── the choice, a copy of the copy, and the end of sharing ──────────────────
const withRuns = await good(copier, '/api/v1/things/fork', { id: app.id, scope: 'app', activation: true });
const second = await tree(copier, withRuns.id);
assert.deepEqual(one(second, 'Board').crystal.activationAction, { ...activationAction, action: one(second, 'Roll over').id, readAfter: [one(second, 'Roll over').id] });
passed('the automatic run is off by default, and on for a copy that asked for it');

const again = await good(copier, '/api/v1/things/fork', { id: made.id, scope: 'app' });
const third = await tree(copier, again.id);
assert.deepEqual([again.copied, third.length], [made.copied, copied.length]);
assert.equal(third.some((thing) => thing.id === saved.id || thing.crystal.title === 'Copier stop'), false);
assert.deepEqual(await rowsOf(copier, one(third, 'List stops'), again.pageId), [], 'a copy of the copy starts empty too');
assert.equal((await run(copier, one(third, 'Save stop'), again.pageId, { title: 'Third' })).data.status, 'ok');
assert.equal((await rowsOf(copier, one(third, 'List stops'), again.pageId)).length, 1);
assert.deepEqual((await rowsOf(copier, mineList, made.pageId)).map((thing) => thing.crystal.title), ['Copier stop']);
passed('a copy of the copy works, and each copy keeps its own rows');

// ── an app that is shared by link ───────────────────────────────────────────
const visitor = await register('visitor');
const linked = await create(author, 'folder', { name: 'Linked', builderApp: true });
const startAt = (folder: any, page?: any) => good(author, '/api/v1/things/update', { id: folder.id, crystal: { ...folder.crystal, metadata: page ? { entryPointThingId: page.id } : {} } });
const inner = await create(author, 'folder', { name: 'Inner' }, { folderId: linked.id });
const hello = await create(author, 'action', { name: 'Hello', actionKey: `ca-${randomUUID()}`, inputs: [], steps: [{ op: 'return', value: 1 }], capabilities: [] }, { folderId: inner.id });
const next = await create(author, 'webpage', { name: 'Second', blocks: [{ id: 'b1', type: 'text', text: 'two' }] }, { folderId: linked.id });
const first = await create(author, 'webpage', { name: 'First', blocks: [{ id: 'b1', type: 'text', text: `Go on to /p/${next.id} or run /thing/${hello.id}` }] }, { folderId: linked.id });
await startAt(linked, first);
await good(author, '/api/v1/things/bulk', { op: 'share', ids: [linked.id], acl: ['tt:hidden'], recursive: true });
const byPage = await copy(visitor, first.id, { preview: true });
assert.deepEqual([byPage.status, byPage.data.error, byPage.data.refused], [403, 'You cannot copy the whole app from here.', ['Some parts of this app are shared only by link. Open the link to the app’s folder, or ask its owner to share the parts with you.']]);
const byFolder = await good(visitor, '/api/v1/things/fork', { id: linked.id, scope: 'app' });
assert.deepEqual([byFolder.copied, (await tree(visitor, byFolder.id)).map((thing) => thing.crystal.name).sort()], [3, ['First', 'Hello', 'Second']], 'a folder that is shared by link gives no name away');
await share([hello], ['tt:user']);
assert.deepEqual((await copy(visitor, linked.id, { preview: true })).data.refused, ['1 Action in this app is not shared with you.'], 'a link opens nothing that is private');
await share([hello], ['tt:hidden']);
await share([linked]);
assert.equal((await copy(visitor, linked.id, { preview: true })).data.refused[0].startsWith('Some parts of this app are shared only by link.'), true, 'a public folder is no link to the parts');
await share([linked], ['tt:user']);
assert.equal((await copy(visitor, linked.id)).status, 404);
passed('a link to the app folder copies an app that is shared by link');

// ── the link to the folder is not a link to every part ──────────────────────
const guest = await register('guest');
const makePage = (name: string, text: string, folder: any, pageKey?: string) => create(author, 'webpage', { name, ...(pageKey ? { pageKey } : {}), blocks: [{ id: 'b1', type: 'text', text }] }, { folderId: folder.id, acl: ['tt:hidden'] });
const tour = await create(author, 'folder', { name: 'Tour', builderApp: true }, { acl: ['tt:hidden'] });
const draftKey = `ca-draft-${randomUUID().slice(0, 8)}`;
const opening = await makePage('Opening', 'Welcome', tour), draft = await makePage('Unfinished thoughts', 'Not ready', tour, draftKey);
await startAt(tour, opening);
const secrets = [draft.id, draftKey, 'Unfinished'];
const silent = (data: any) => assert.ok(secrets.every((secret) => !JSON.stringify(data).includes(secret)), 'the answer says how many, and nothing else');
const guestStart = await ownedBy(guest);
const looked = await good(guest, '/api/v1/things/fork', { id: tour.id, scope: 'app', preview: true });
assert.deepEqual([looked.parts, looked.leftOut], [{ webpage: 1 }, 1]);
const toured = await good(guest, '/api/v1/things/fork', { id: tour.id, scope: 'app' });
assert.deepEqual([toured.copied, toured.leftOut, (await tree(guest, toured.id)).map((thing) => thing.crystal.name), await ownedBy(guest)], [1, 1, ['Opening'], guestStart + 3], 'the folder, the page, and the Timeline folder that the first save of an account makes');
for (const answer of [looked, toured, await tree(guest, toured.id), (await send(guest, `/api/v1/things?folder=${tour.id}`)).data]) silent(answer);
passed('a page that is shared by link and that nothing names is left out, and the answer only counts it');

const guideKey = `ca-guide-${randomUUID().slice(0, 8)}`;
const chained = await makePage('Chained', 'The end', tour), behind = await makePage('Behind the draft', 'Hidden', tour), byId = await makePage('Named by id', 'Here', tour);
await makePage('Named by key', `Then /p/${chained.id}`, tour, guideKey);
await good(author, '/api/v1/things/update', { id: draft.id, crystal: { ...draft.crystal, blocks: [{ id: 'b1', type: 'text', text: `See /p/${behind.id}` }] } });
await good(author, '/api/v1/things/update', { id: opening.id, crystal: { ...opening.crystal, blocks: [{ id: 'b1', type: 'text', text: `Read /p/${guideKey}` }, { id: 'b2', type: 'text', text: `Or /p/${byId.id}` }] } });
const further = await good(guest, '/api/v1/things/fork', { id: tour.id, scope: 'app' });
const furtherParts = await tree(guest, further.id);
assert.deepEqual([further.copied, further.leftOut, furtherParts.map((thing) => thing.crystal.name).sort()], [4, 2, ['Chained', 'Named by id', 'Named by key', 'Opening']]);
assert.ok(JSON.stringify(one(furtherParts, 'Opening').crystal).includes(`/p/${one(furtherParts, 'Named by key').id}`));
secrets.push(behind.id, 'Behind');
silent([further, furtherParts]);
passed('the start page leads to parts by page key and by id, and those to the next ones, but not what only a left-out page names');

// The key of a page can be guessed, so it opens nothing from another person's part.
const planted = await create(guest, 'component', { name: 'Planted', componentKey: `ca-${randomUUID()}`, render: { tag: 'p', children: [`/p/${draftKey}`] } }, { acl: ['tt:all'] });
const openingNow = (await read(author, opening.id)).crystal;
await good(author, '/api/v1/things/update', { id: opening.id, crystal: { ...openingNow, blocks: [...openingNow.blocks, { id: 'b3', type: 'component', component: planted.id }] } });
assert.deepEqual([(await good(guest, '/api/v1/things/fork', { id: tour.id, scope: 'app', preview: true })).leftOut], [2]);
const guestBefore = await ownedBy(guest);
await startAt(tour);
const lost = await copy(guest, tour.id);
assert.deepEqual([lost.status, lost.data.refused], [403, ['Some parts of this app are shared only by link, and the app has no start page that leads to them. Ask its owner to choose a start page, or to share the parts with you.']]);
assert.equal(await ownedBy(guest), guestBefore);
silent(lost.data);
passed('without a start page the link to the folder opens nothing, and the answer says so');
const whole = await good(author, '/api/v1/things/fork', { id: tour.id, scope: 'app' });
assert.deepEqual([whole.copied, whole.leftOut], [7, 0]);
passed('the owner copies all of their own app');

// ── a page that names another person's parts ────────────────────────────────
// Naming a part gives nobody access to it: the page's author and the copier must both be able to read it.
const card = await create(copier, 'component', { name: 'Card of another person', componentKey: `ca-${randomUUID()}`, render: { tag: 'p', children: ['card'] } });
const reply = await create(copier, 'action', { name: 'Reply of another person', actionKey: `ca-${randomUUID()}`, inputs: [], steps: [{ op: 'return', value: 3 }], capabilities: [] });
const naming = await create(author, 'folder', { name: 'Names others', builderApp: true }, { acl: ['tt:all'] });
const names = await create(author, 'webpage', { name: 'Uses them', blocks: [{ id: 'b1', type: 'component', component: card.id }, { id: 'b2', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': reply.id } }] }, { folderId: naming.id, acl: ['tt:all'] });
const lend = async (acl: string[]) => { for (const thing of [card, reply]) await good(copier, '/api/v1/things/update', { id: thing.id, acl }); };
const ownedBefore = await ownedBy(visitor);
const namesRefused = async (id: string, extra: any = {}) => {
	const { status, data } = await copy(visitor, id, extra);
	assert.deepEqual([status, data], [403, { ok: false, status: 403, error: 'You cannot copy this app yet. Ask its owner to share the missing parts.', refused: [
		`The page “Uses them” uses the Component “${card.id}”, which is missing or not shared with you.`, `The page “Uses them” uses the Action “${reply.id}”, which is missing or not shared with you.`
	] }]);
	assert.equal(await ownedBy(visitor), ownedBefore, 'no folder, page or part is left behind');
};
await namesRefused(naming.id, { preview: true });
await namesRefused(names.id);
await lend(['tt:custom', `tt:user/${visitor.username}`]);
assert.ok(await read(visitor, card.id) && await read(visitor, reply.id) && !await read(author, card.id), 'the copier can read them now, and the page’s author cannot');
await namesRefused(names.id);
await lend(['tt:all']);
const withOthers = await good(visitor, '/api/v1/things/fork', { id: names.id, scope: 'app' });
const withOthersParts = await tree(visitor, withOthers.id);
assert.deepEqual([withOthers.copied, withOthersParts.map((thing) => thing.crystal.name).sort(), await ownedBy(visitor)], [3, [card, reply, names].map((thing) => thing.crystal.name).sort(), ownedBefore + 4]);
assert.ok(withOthersParts.every((thing) => thing.author.id === visitor.id && ![card.id, reply.id, names.id].includes(thing.id)));
passed('a page that names another person’s part is refused until everybody concerned can read it, and nothing is left behind');

// ── names that are also ids of another person's Things ─────────────────────
const other = await register('other'), fresh = () => `ca-${randomUUID().slice(0, 13)}`;
const keys = { action: fresh(), component: fresh(), webpage: fresh(), schema: fresh() }, lone = fresh();
const theirs: Record<string, any> = {
	action: { name: 'Other Action', actionKey: fresh(), inputs: [], steps: [{ op: 'return', value: 'other' }], capabilities: [] }, component: { name: 'Other part', componentKey: fresh(), render: { tag: 'p', children: ['other'] } },
	webpage: { name: 'Other page', blocks: [] }, schema: { name: fresh(), fields: [] }
};
for (const [kind, id] of [...Object.entries(keys), ['action', lone]]) await good(other, '/api/v1/things', { shareId: id, thingtime: [kind], crystal: theirs[kind], acl: ['tt:all'] });
const same = await create(author, 'folder', { name: 'Same names', builderApp: true, renderComponent: { render: { tag: 'button', ttAction: keys.action, children: ['Go'] } } }, { acl: ['tt:all'] });
const make = (kind: string, crystal: any, acl = ['tt:all']) => create(author, kind, crystal, { folderId: same.id, acl });
const go = await make('action', { name: 'Own Action', actionKey: keys.action, inputs: [], steps: [{ op: 'return', value: 'own' }], capabilities: [] });
await make('schema', { name: keys.schema, fields: [{ name: 'title', type: 'string' }] });
await make('action', { name: 'Own adding', actionKey: fresh(), inputs: [], steps: [{ op: 'things.create', schema: keys.schema, values: { title: 'x' } }], capabilities: [{ capability: 'things.create', schemas: [keys.schema] }] });
await make('component', { name: 'Own part', componentKey: keys.component, render: { tag: 'button', ttAction: keys.action, children: ['own'] } });
await make('webpage', { name: 'Own page', pageKey: keys.webpage, blocks: [] });
const starts = await make('webpage', { name: 'Start', blocks: [{ id: 'b1', type: 'component', component: keys.component }, { id: 'b2', type: 'text', text: `See /p/${keys.webpage}` }], activationAction: { action: keys.action, cadence: 'open', readAfter: [keys.action] } });
await startAt(same, starts);
const looks = await good(visitor, '/api/v1/things/fork', { id: same.id, scope: 'app', preview: true });
assert.deepEqual(looks.activations, [{ page: 'Start', action: 'Own Action', cadence: 'open' }]);
const sameCopy = await good(visitor, '/api/v1/things/fork', { id: same.id, scope: 'app', activation: true });
const sameParts = await tree(visitor, sameCopy.id), start = one(sameParts, 'Start').crystal, newGo = one(sameParts, 'Own Action').id;
assert.deepEqual(sameParts.map((thing) => thing.crystal.name).filter((name) => !name.startsWith(keys.schema)).sort(), ['Own Action', 'Own adding', 'Own page', 'Own part', 'Start']);
assert.equal(sameParts.length, 6);
assert.deepEqual([start.blocks[0].component, start.blocks[1].text, start.activationAction], [one(sameParts, 'Own part').id, `See /p/${one(sameParts, 'Own page').id}`, { action: newGo, cadence: 'open', readAfter: [newGo] }]);
assert.deepEqual([one(sameParts, 'Own part').crystal.render.ttAction, (await read(visitor, sameCopy.id)).crystal.renderComponent.render.ttAction], [newGo, newGo]);
assert.equal((await run(visitor, one(sameParts, 'Own Action'), sameCopy.pageId, {}, { appData: false })).data.result, 'own');
assert.equal((await run(visitor, one(sameParts, 'Own adding'), sameCopy.pageId, {}, { appData: false })).data.status, 'ok');
passed('a copy takes the parts of the app’s owner when an id of another person’s Thing equals their name');

// Only an Action of the page's owner starts by itself, in the original and in a copy.
await good(author, '/api/v1/things/update', { id: starts.id, crystal: { ...starts.crystal, blocks: [...starts.crystal.blocks, { id: 'b3', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': lone } }], activationAction: { action: lone, cadence: 'open', readAfter: [lone] } } });
assert.deepEqual((await good(visitor, '/api/v1/things/fork', { id: same.id, scope: 'app', preview: true })).activations, []);
const loneCopy = await good(visitor, '/api/v1/things/fork', { id: same.id, scope: 'app', activation: true });
const loneStart = one(await tree(visitor, loneCopy.id), 'Start').crystal;
assert.equal(loneStart.activationAction, undefined);
assert.equal(loneStart.blocks[2].props['data-tt-action'], one(await tree(visitor, loneCopy.id), 'Other Action').id, 'a button may use it');
// The owner's Action is outside the app and private: the folder's button is then missing.
const face = fresh();
await good(other, '/api/v1/things', { shareId: face, thingtime: ['action'], crystal: { ...theirs.action, actionKey: fresh() }, acl: ['tt:all'] });
const drawing = async () => { const { id } = await good(visitor, '/api/v1/things/fork', { id: same.id, scope: 'app' }); return (await read(visitor, id)).crystal.renderComponent.render.ttAction; };
await good(author, '/api/v1/things/update', { id: same.id, crystal: { ...(await read(author, same.id)).crystal, renderComponent: { render: { tag: 'button', ttAction: face, children: ['Go'] } } } });
assert.equal(await drawing(), face);
await create(author, 'action', { name: 'Kept apart', actionKey: face, inputs: [], steps: [{ op: 'return', value: 'own' }], capabilities: [] });
assert.equal(await drawing(), '');
passed('an Action of another person starts nothing in a copy, and a name of the owner stays the owner’s');

await share([page], ['tt:user']);
assert.equal((await copy(copier, page.id)).status, 404);
assert.equal((await copy(copier, app.id)).status, 403);
assert.equal((await run(copier, mineSave, made.pageId, { title: 'Still mine' })).data.status, 'ok');
passed('taking the sharing back stops new copies and leaves the old one working');
const single = await good(author, '/api/v1/things/fork', { id: page.id });
assert.ok(single.copied < made.copied && (await read(author, single.id)).folderId === null, 'copying one page is unchanged');
passed('a copy of one page is what it was');

// ── how long a larger app takes ─────────────────────────────────────────────
const many = Number(process.env.COPY_APP_PARTS || 0);
if (many) {
	for (let n = 0; n < many; n += 1) await create(author, 'component', { name: `Part ${n}`, componentKey: `ca-${n}-${randomUUID()}`, render: { tag: 'p', children: [`Part ${n}`] } }, { folderId: parts.id });
	const started = Date.now(), large = await good(author, '/api/v1/things/fork', { id: app.id, scope: 'app' });
	console.log(`ok - copied ${large.copied} parts in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
