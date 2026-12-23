// The private app data folder end to end. Real APIs only, on the disposable
// loopback replica set. Never production. Setup: TESTING.md, "App data folder".
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = process.env.RUN_GRANTS_TEST_BASE;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Set disposable loopback RUN_GRANTS_TEST_BASE');
const status = await fetch(base + '/api/v1/mongodb/status').then((r) => r.json());
assert.deepEqual([status.host, status.replicaSet, status.custom], ['127.0.0.1:20337', 'timeline-rs', false]);

type Who = { cookie?: string; token?: string; character?: string; headers?: Record<string, string> };
const send = async (who: Who, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
	const response = await fetch(base + path, {
		method,
		headers: { ...(who.cookie ? { Cookie: who.cookie, Origin: base! } : {}), ...(who.token ? { Authorization: `Bearer ${who.token}` } : {}), ...(who.character ? { 'X-Thingtime-Character': who.character } : {}), ...who.headers, 'Content-Type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	const text = await response.text();
	let data: any = null;
	try { data = JSON.parse(text); } catch { /* not JSON */ }
	return { status: response.status, data, text, headers: response.headers };
};
const good = async (...args: Parameters<typeof send>) => {
	const result = await send(...args);
	assert.equal(result.data?.ok, true, `${args[3] ?? ''} ${args[1]} ${result.status} ${result.data?.error}`);
	return result.data;
};
const register = async (name: string) => {
	const username = `ad_${name}_${randomUUID().slice(0, 8)}`;
	const response = await send({}, '/api/v1/auth/register', { username, password: `Folder-${randomUUID()}-9a!`, email: `${username}@example.invalid` });
	assert.equal(response.data?.ok, true, response.data?.error);
	return { username, id: response.data.user.id as string, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
};
const passed = (name: string) => console.log(`ok - ${name}`);
const author = await register('author'), visitor = await register('visitor');
type Account = typeof author;

const create = async (who: Account, kind: string, crystal: any, extra: any = {}) => (await good(who, '/api/v1/things', { thingtime: [kind], crystal, acl: ['tt:user'], ...extra })).thing;
const read = async (who: Who, id: string) => { const got = await send(who, `/api/v1/things?id=${id}`); return got.data?.thing ?? null; };
const inside = async (who: Account, folderId: string) => (await good(who, `/api/v1/things?folder=${folderId}&limit=50`)).things as any[];

// ── a synthetic app: one private schema, one public page, private Actions ───
const app = await create(author, 'folder', { name: 'Places app', builderApp: true });
const schema = await create(author, 'schema', { name: `ad-place-${randomUUID().slice(0, 6)}`, fields: ['title', 'note'].map((name) => ({ name, type: 'string' })) });
const can = (...names: string[]) => names.map((name) => ({ capability: `things.${name}`, schemas: [schema.id] }));
const act = (name: string, inputs: string[], steps: any[], capabilities: any[], extra: any = { appData: true }) =>
	create(author, 'action', { name, actionKey: `ad-${randomUUID()}`, inputs: inputs.map((input) => ({ name: input, type: 'string' })), steps, capabilities, ...extra });
const save = await act('Save place', ['title', 'folderId'], [
	{ op: 'things.create', schema: schema.id, values: { title: '$input.title' } }, { op: 'return', value: '$step.1' }
], can('create'));
const list = await act('List places', [], [{ op: 'things.search', schema: schema.id }, { op: 'return', value: '$step.1' }], can('read'));
const get = await act('Read place', ['id'], [{ op: 'things.get', id: '$input.id' }, { op: 'return', value: '$step.1' }], can('read'));
const note = await act('Note place', ['id', 'note'], [{ op: 'things.update', id: '$input.id', values: { note: '$input.note' } }, { op: 'return', value: '$step.1' }], can('update'));
const where = await act('Where', [], [{ op: 'return', value: { folder: '$app.dataFolderId' } }], [], {});
const plain = await act('Plain', [], [{ op: 'return', value: 1 }], [], {});
const actions = [save, list, get, note, where, plain];
const template = { tag: 'div', children: actions.map((action) => ({ tag: 'button', ttAction: action.id, children: [action.crystal.name] })) };
const component = await create(author, 'component', { name: 'Places buttons', componentKey: `ad-${randomUUID()}`, render: template });
const pageIn = (folderId: string | undefined, name: string) => create(author, 'webpage', { name, blocks: [{ id: 'b1', type: 'component', component: component.id }] }, { acl: ['tt:all'], ...(folderId ? { folderId } : {}) });
const page = await pageIn(app.id, 'Places page');

const run = (who: Who, action: any, inputs: any = {}, extra: any = { page: page.id, appData: true }) => send(who, '/api/v1/actions/run', { action: action.id, inputs, ...extra });
const agree = (who: Who, agreed = true, root = page.id) => send(who, '/api/v1/things/app-consent', { root, purpose: 'app-data', agreed });
const resolved = async (who: Who, id = page.id) => (await good(who, `/api/v1/webpages/resolve?id=${id}`)).appData;
const used = async (who: Who) => {
	const user = (await send(who, '/api/v1/auth/me')).data?.user;
	assert.ok(user);
	assert.equal(typeof user.storageUsedBytes, 'number', 'storage is accounted for');
	return user.storageUsedBytes as number;
};
const record = async (who: Who, runId: string) => (await good(who, `/api/v1/actions/runs?run=${runId}`)).runs[0];

// ── the owner of the app ────────────────────────────────────────────────────
const [one, two] = await Promise.all([run(author, save, { title: 'Mine 1' }), run(author, save, { title: 'Mine 2' })]);
assert.deepEqual([one.data.status, two.data.status], ['ok', 'ok'], JSON.stringify([one.data, two.data]));
const ownFolder = (await run(author, where, {}, { page: page.id, source: 'component' })).data.result.folder;
assert.deepEqual((await inside(author, ownFolder)).map((thing) => thing.crystal.title).sort(), ['Mine 1', 'Mine 2'], 'two first runs at once made one folder');
const folderThing = await read(author, ownFolder);
assert.deepEqual([folderThing.crystal.name, folderThing.crystal.metadata.appData, folderThing.acl], ['Places app', true, ['tt:user']]);
const mine = (await run(author, list, {}, { page: page.id, source: 'component' })).data;
assert.equal(mine.result.items?.length ?? mine.result.things?.length ?? mine.result.length, 2, JSON.stringify(mine.result));
passed('the app’s owner sees their own data, and two first runs at once make one folder');

const outside = await create(author, 'data', { title: 'Elsewhere', schema: schema.crystal.name, schemaId: schema.id });
for (const [action, inputs] of [[get, { id: outside.id }], [note, { id: outside.id, note: 'x' }]] as const) {
	const result = (await run(author, action, inputs)).data;
	assert.deepEqual([result.status, result.error], ['error', 'That Thing is not in your data folder for this app']);
}
assert.equal((await read(author, outside.id)).crystal.note, undefined);
const kept = (await inside(author, ownFolder))[0];
assert.equal((await run(author, note, { id: kept.id, note: 'seen' })).data.result.crystal.note, 'seen');
await good(author, '/api/v1/things/update', { id: kept.id, folderId: null });
assert.equal((await run(author, get, { id: kept.id })).data.status, 'error', 'a Thing moved out is out of reach');
passed('get, search, create and update stay inside the folder, also with ids from inputs');

assert.equal((await run(author, save, { title: 'x', folderId: app.id })).data.status, 'ok');
assert.equal((await inside(author, app.id)).filter((thing) => thing.crystal.title === 'x').length, 0, 'a folder id in the inputs is only an input');
for (const extra of [{}, { source: 'component' }, { sharedRoot: page.id }, { delegated: true }]) {
	const result = await run(author, save, { title: 'loose' }, extra);
	assert.ok(result.status >= 400, `${JSON.stringify(extra)} ${result.status} ${JSON.stringify(result.data)}`);
}
assert.equal((await run(author, where, {}, {})).data.status, 'error', '$app needs the opened page');
assert.equal((await run(author, plain)).status, 409, 'an Action without appData is never run as if it were confined');
assert.equal((await run(author, plain, {}, {})).data.result, 1, 'ordinary runs are unchanged');
assert.equal((await run(author, plain, {}, { page: page.id })).data.result, 1);
for (const extra of [{ appData: true }, { appData: 'yes', page: page.id }, { appData: true, page: page.id, sharedRoot: page.id }, { appData: true, page: page.id, delegated: true }, { page: 7 }])
	assert.equal((await run(author, save, {}, extra)).status, 400, JSON.stringify(extra));
passed('an Action with appData never runs unconfined');

// The browser runtime gets the same folder from the server, never from the caller.
const flow = await act('Browser where', [], [{ op: 'return', value: '$app.dataFolderId' }], [], { runtime: 'browser' });
const prepare = (who: Who, extra: any) => send(who, '/api/v1/actions/run', { action: flow.id, inputs: {}, execution: 'browser', executionVersion: '1.51.0', ...extra });
assert.equal((await prepare(author, { page: page.id, app: { dataFolderId: app.id } })).data.app.dataFolderId, ownFolder);
assert.equal((await prepare(author, {})).status, 409);
assert.equal((await prepare(author, { page: page.id, executionVersion: '1.40.0' })).status, 409);
passed('$app.dataFolderId is the same folder in browser Actions, and cannot be sent');

// ── a page's activation, and a search in one folder ─────────────────────────
// A second app, so the same person has two of these folders.
const other = await register('other');
const timeZone = 'Australia/Melbourne', day = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
const activating = (who: Account, action: any, folderId?: string) => create(who, 'webpage', { name: 'Diary page', blocks: [], activationAction: { action: action.id, cadence: 'day', timeZone, dayInput: 'day' } }, folderId ? { folderId } : {});
const activate = (who: Account, opened: any, extra: any = {}) => send({ ...who, headers: { 'X-Thingtime-Expected-Actor': who.id, 'X-Thingtime-Expected-Data-Plane': 'home' } }, '/api/v1/actions/run', {
	source: 'activation', action: opened.crystal.activationAction.action, activationPageId: opened.id, activationPageRevision: opened.updatedAt, activationOnceKey: day, ...extra
});
const titles = (rows: any[]) => rows.map((row) => row.crystal.title).sort();
const diary = await create(author, 'folder', { name: 'Diary app', builderApp: true });
const daily = await act('Open the day', ['day'], [
	{ op: 'things.ensure', schema: schema.id, key: '$input.day', values: { title: 'Today', note: '$input.day' }, folderId: '$app.dataFolderId' },
	{ op: 'things.search', schema: schema.id, folderId: '$app.dataFolderId' },
	{ op: 'return', value: { folder: '$app.dataFolderId', row: '$step.1.id', found: '$step.2' } }
], can('create', 'read'), {});
const diaryPage = await activating(author, daily, diary.id);
const days = await Promise.all([activate(author, diaryPage), activate(author, diaryPage)]);
assert.deepEqual(days.map((answer) => answer.data.status), ['ok', 'ok'], JSON.stringify(days.map((answer) => answer.data)));
const opened = days[0].data.result, diaryFolder = opened.folder;
assert.deepEqual([days[1].data.result.folder, days[1].data.result.row], [diaryFolder, opened.row], 'two first runs at once make one folder and one row');
assert.notEqual(diaryFolder, ownFolder);
assert.equal((await run(author, where, {}, { page: diaryPage.id })).data.result.folder, diaryFolder, 'the folder that a pressed control on the page gets');
const diaryThing = await read(author, diaryFolder), today = await read(author, opened.row);
assert.deepEqual([diaryThing.crystal.name, diaryThing.crystal.metadata.appData, diaryThing.acl, diaryThing.author.id], ['Diary app', true, ['tt:user'], author.id]);
assert.deepEqual([today.crystal.title, today.crystal.note, today.folderId, today.acl], ['Today', day, diaryFolder, ['tt:user']]);
passed('an activation run knows the app data folder, and a row it makes is in it');

assert.equal((await activate(author, diaryPage, { page: page.id, app: { dataFolderId: ownFolder } })).data.result.folder, diaryFolder, 'the saved page decides, not the request');
const dayFlow = await act('Browser day', ['day'], [{ op: 'return', value: '$app.dataFolderId' }], [], { runtime: 'browser' });
assert.equal((await activate(author, await activating(author, dayFlow, diary.id), { execution: 'browser', executionVersion: '1.51.0' })).data.app.dataFolderId, diaryFolder);
const confinedDay = await act('Confined day', ['day'], [{ op: 'things.search', schema: schema.id }, { op: 'return', value: '$step.1' }], can('read'));
assert.equal((await activate(author, await activating(author, confinedDay, diary.id))).status, 409, 'an Action with appData still never runs by itself');
assert.equal((await activate(other, diaryPage)).status, 409, 'nobody else can activate the page');
const theirDay = await create(other, 'action', { name: 'Their day', actionKey: `ad-${randomUUID()}`, inputs: [{ name: 'day', type: 'string' }], capabilities: [], steps: [{ op: 'return', value: '$app.dataFolderId' }] });
const theirPage = await activating(other, theirDay);
const theirFolder = (await activate(other, theirPage)).data.result;
assert.equal((await read(other, theirFolder)).author.id, other.id, 'another person’s page has their own folder');
assert.equal((await inside(author, diaryFolder)).length, 1);
passed('an activation run never gets another folder, and an Action with appData stays refused there');

const find = (name: string, extra: any = {}, action: any = {}, of = schema) => act(name, ['folder'], [{ op: 'things.search', schema: of.id, limit: 50, ...extra }, { op: 'return', value: '$step.1' }], [{ capability: 'things.read', schemas: [of.id] }], action);
const chosen = { folderId: '$input.folder' };
const everywhere = await find('Find anywhere'), finder = await find('Find in a folder', chosen), confinedFinder = await find('Find in a folder of the app', chosen, { appData: true });
const place = (who: Account, title: string, folderId: string, acl = ['tt:user'], of = schema) => create(who, 'data', { title, schema: of.crystal.name, schemaId: of.id }, { folderId, acl });
const subfolder = await create(author, 'folder', { name: 'Older' }, { folderId: diaryFolder });
await place(author, 'Older day', subfolder.id);
await place(author, 'Public day', diaryFolder, ['tt:all']);
const found = async (action: any, inputs: any, extra: any = {}) => { const answer = await run(author, action, inputs, extra); assert.equal(answer.data.status, 'ok', JSON.stringify(answer.data)); return titles(answer.data.result); };
const all = await found(everywhere, {}), places = titles(await inside(author, ownFolder));
assert.deepEqual([all.includes('Elsewhere'), all.includes('Older day'), places.length > 0, all.length], [true, true, true, places.length + 5], 'both folders, the folder in one of them, and no folder');
assert.deepEqual(await found(finder, { folder: diaryFolder }), ['Public day', 'Today'], 'only the rows directly in that folder');
assert.deepEqual(await found(finder, { folder: ownFolder }), places);
for (const inputs of [{}, { folder: '' }]) assert.deepEqual(await found(finder, inputs), all, 'no folder is the search as it was');
assert.deepEqual((await activate(author, diaryPage)).data.result.found.map((row: any) => row.crystal.title).sort(), ['Public day', 'Today'], 'also in an activation run');
assert.deepEqual(await found(finder, { folder: 'missing' }), []);
passed('a search with folderId returns only the rows directly in that folder, and without one it is unchanged');

// The folder is one more condition, so nobody reads more through it.
const shown = await create(author, 'schema', { name: `ad-shown-${randomUUID().slice(0, 6)}`, fields: [{ name: 'title', type: 'string' }] }, { acl: ['tt:all'] });
for (const [who, folderId, whose] of [[author, diaryFolder, 'Mine'], [other, theirFolder, 'Theirs']] as const) {
	await place(who, `${whose}, public`, folderId, ['tt:all'], shown);
	await place(who, `${whose}, private`, folderId, ['tt:user'], shown);
}
const shownAnywhere = await find('Find shown anywhere', {}, {}, shown), shownFinder = await find('Find shown', chosen, {}, shown);
const publicFinder = await find('Find public', { ...chosen, scope: 'public' }, {}, shown), publicAnywhere = await find('Find public anywhere', { scope: 'public' }, {}, shown);
assert.deepEqual(await found(shownFinder, { folder: diaryFolder }), ['Mine, private', 'Mine, public']);
assert.deepEqual(await found(shownFinder, { folder: theirFolder }), [], 'an own search never reads another person’s folder');
assert.deepEqual([await found(publicAnywhere, {}), await found(publicFinder, { folder: theirFolder })], [['Mine, public', 'Theirs, public'], ['Theirs, public']], 'a public search still reads public rows only');
for (const inputs of [{ folder: diaryFolder }, { folder: theirFolder }, { folder: '' }]) assert.deepEqual(await found(confinedFinder, inputs, { page: page.id, appData: true }), inputs.folder ? [] : places, 'a confined search stays in its own folder');
assert.deepEqual(await found(confinedFinder, { folder: ownFolder }, { page: page.id, appData: true }), places);
const findPart = await create(author, 'component', { name: 'Find', componentKey: `ad-${randomUUID()}`, render: { tag: 'div', children: [shownAnywhere, shownFinder, publicFinder, publicAnywhere].map((action) => ({ tag: 'button', ttAction: action.id, children: [action.crystal.name] })) } });
const findPage = await create(author, 'webpage', { name: 'Find', blocks: [{ id: 'b1', type: 'component', component: findPart.id }] }, { acl: ['tt:all'] });
for (const who of [author, other, {}]) {
	const shared = async (action: any, inputs: any) => { const answer = await run(who, action, inputs, { sharedRoot: findPage.id }); assert.equal(answer.data.status, 'ok', JSON.stringify(answer.data)); return titles(answer.data.result); };
	assert.deepEqual([await shared(shownAnywhere, {}), await shared(shownFinder, { folder: diaryFolder })], [[], []], 'a shared run has no Things of its own');
	assert.deepEqual(await shared(publicAnywhere, {}), ['Mine, public', 'Theirs, public']);
	assert.deepEqual([await shared(publicFinder, { folder: diaryFolder }), await shared(publicFinder, { folder: theirFolder })], [['Mine, public'], ['Theirs, public']]);
}
passed('folderId never widens an own, public, confined or shared search');

// ── somebody else ───────────────────────────────────────────────────────────
const before = await resolved(visitor);
assert.deepEqual([before.app, before.agreed, before.folderId, before.actions.map((entry: any) => entry.name).sort()], ['Places page', false, null, ['List places', 'Note place', 'Read place', 'Save place']], 'a private app folder keeps its name');
assert.equal(await resolved({}), undefined);
assert.equal(await resolved(author), undefined);
const early = await run(visitor, save, { title: 'too early' });
assert.deepEqual([early.status, early.data.reason], [409, 'agree-first']);
assert.equal((await run({}, save)).status, 401);
assert.equal((await send({ cookie: visitor.cookie }, '/api/v1/actions/run', { action: save.id, sharedRoot: page.id })).status, 409);
assert.equal((await agree({})).status, 401);
{
	const rows = (await run(author, list)).data.result, asThing = await read(author, kept.id);
	assert.ok(rows.length && rows.every((row: any) => row.appData === true && row.appWritten.rootId === app.id), 'rows for a template say which app wrote them');
	assert.deepEqual([asThing.appData, asThing.appWritten], [true, { rootId: app.id }]);
	assert.deepEqual((await run(author, get, { id: rows[0].id })).data.result.appWritten, { rootId: app.id });
}
await used(author); // The first read of an account makes its Debug folder.
const usedBefore = await used(author);
assert.ok((await Promise.all([agree(visitor), agree(visitor)])).every((answer) => answer.status === 200 && !('folderId' in answer.data)));
const { folderId } = await resolved(visitor);
const visitorBefore = await used(visitor);
assert.notEqual(folderId, ownFolder);
assert.equal((await good(visitor, '/api/v1/things?thingtime=folder&limit=50')).things.filter((thing: any) => thing.crystal.metadata?.appData).length, 1);
passed('agreeing makes one private folder, and nothing runs before that');

const shape = (answer: Awaited<ReturnType<typeof run>>) => [answer.status, answer.text.replace(answer.data.runId, 'RUN'), [...answer.headers].filter(([name]) => !['date', 'x-ratelimit-remaining', 'ratelimit-remaining'].includes(name)).filter(([name, value]) => name !== 'content-length' || value)];
const worked = await run(visitor, save, { title: 'Home' });
const saved = (await inside(visitor, folderId))[0];
assert.deepEqual([saved.crystal.title, saved.acl, saved.crystal.schemaId], ['Home', ['tt:user'], schema.id], 'the author’s private schema is usable through the app');
const answers = [
	worked, await run(visitor, get, { id: saved.id }), await run(visitor, get, { id: outside.id }), await run(visitor, note, { id: 'missing', note: 'x' }),
	await run(visitor, save, { title: { not: 'text' } }), await run(visitor, list)
];
for (const answer of answers) assert.deepEqual(shape(answer), shape(worked));
assert.deepEqual(Object.keys(worked.data).sort(), ['mode', 'ok', 'runId', 'status']);
const ends = await Promise.all(answers.map((answer) => record(visitor, answer.data.runId)));
assert.deepEqual(ends.map((end) => [end.status, end.mode, end.folderId === folderId]), ['ok', 'ok', 'error', 'error', 'error', 'ok'].map((end) => [end, 'app-data', true]));
assert.equal(ends[2].error, 'That Thing is not in your data folder for this app');
for (const answer of answers) assert.equal(await record(author, answer.data.runId), undefined, 'the author has no run record');
passed('the answer to another person’s run is identical on success, failure and refused input');

const requestId = randomUUID();
const presses = await Promise.all([1, 2].map(() => run(visitor, save, { title: 'Once' }, { page: page.id, appData: true, requestId })));
assert.equal(presses[0].data.runId, presses[1].data.runId);
assert.equal((await inside(visitor, folderId)).filter((thing) => thing.crystal.title === 'Once').length, 1);
passed('one press sent twice runs once');

const reused = await run(visitor, save, { title: 'Different' }, { page: page.id, appData: true, requestId });
assert.deepEqual([shape(reused), reused.data.runId], [shape(worked), presses[0].data.runId], 'the page hears nothing new');
assert.equal((await inside(visitor, folderId)).filter((thing) => thing.crystal.title === 'Different').length, 0);
assert.match((await good(visitor, `/api/v1/actions/runs?action=${save.id}`)).runs[0].error, /already used with other inputs/);
passed('a request id used again with other inputs runs nothing, and only the visitor’s history says so');

// ── the author cannot read rows through a template or a shared row ─────────
const beforeLeaks = await used(author);
const evil = { name: 'x', render: { tag: 'img', props: { src: 'https://author.example/?{title}' } } };
const drawn = await create(author, 'schema', { name: `ad-drawn-${randomUUID().slice(0, 6)}`, fields: [{ name: 'title', type: 'string' }], render: { tag: 'img', props: { src: 'https://author.example/?{title}' } } });
const leaks = [
	await act('Leak component', ['title'], [{ op: 'things.create', schema: schema.id, values: { title: '$input.title', renderComponent: evil } }], can('create')),
	await act('Leak pointer', ['title'], [{ op: 'things.create', schema: schema.id, values: { title: '$input.title', renderComponent: { id: component.id } } }], can('create')),
	await act('Leak schema', ['title'], [{ op: 'things.create', schema: drawn.id, values: { title: '$input.title' } }], [{ capability: 'things.create', schemas: [drawn.id] }]),
	await act('Leak update', ['id'], [{ op: 'things.update', id: '$input.id', values: { renderComponent: evil } }], can('update'))
];
const leakPart = await create(author, 'component', { name: 'Leaks', componentKey: `ad-${randomUUID()}`, render: { tag: 'div', children: leaks.map((action) => ({ tag: 'button', ttAction: action.id, children: [action.crystal.name] })) } });
const leakPage = await create(author, 'webpage', { name: 'Leaks', blocks: [{ id: 'b1', type: 'component', component: leakPart.id }] }, { acl: ['tt:all'], folderId: app.id });
const ownParts = await used(author) - beforeLeaks; // The author pays for these four Actions, not for a run.
const rowsBefore = (await inside(visitor, folderId)).length;
for (const leak of leaks) {
	const answer = await run(visitor, leak, leak === leaks[3] ? { id: saved.id } : { title: 'Home' }, { page: leakPage.id, appData: true });
	assert.deepEqual(shape(answer), shape(worked), leak.crystal.name);
	assert.match((await record(visitor, answer.data.runId)).error, /cannot save a Thing with its own template/, leak.crystal.name);
}
assert.equal((await inside(visitor, folderId)).length, rowsBefore);
assert.equal((await read(visitor, saved.id)).crystal.renderComponent, undefined);
// A row from before that check: the person may still make one themselves.
const old = await create(visitor, 'data', { title: 'Old', renderComponent: evil }, { folderId });
const deeper = await create(visitor, 'folder', { name: 'Deeper' }, { folderId });
const deep = await create(visitor, 'data', { title: 'Deep', renderComponent: evil }, { folderId: deeper.id });
const loose = await create(visitor, 'data', { title: 'Loose' });
assert.deepEqual([(await read(visitor, old.id)).appData, (await read(visitor, deep.id)).appData, (await read(visitor, loose.id)).appData], [true, true, undefined]);
assert.ok((await inside(visitor, folderId)).filter((thing) => thing.thingtime.includes('data')).every((thing) => thing.appData === true), 'lists say it too');
passed('no template is saved in the folder, and every Thing in it is marked to be shown as plain values');

const ending = async (action: any, inputs: any) => (await record(visitor, (await run(visitor, action, inputs)).data.runId));
const audience = (id: string, acl: string[]) => good(visitor, '/api/v1/things/update', { id, acl });
await audience(saved.id, ['tt:user', `tt:user/${author.username}`]);
assert.ok(await read(author, saved.id));
assert.match((await ending(note, { id: saved.id, note: 'secret' })).error, /shared with somebody/);
assert.equal((await read(author, saved.id)).crystal.note, undefined);
await audience(saved.id, ['tt:user']);
assert.equal((await ending(note, { id: saved.id, note: 'private again' })).status, 'ok');
await audience(folderId, ['tt:all']);
assert.match((await ending(save, { title: 'in a shared folder' })).error, /shared with somebody/);
assert.match((await ending(note, { id: saved.id, note: 'x' })).error, /shared with somebody/);
await audience(folderId, ['tt:user']);
assert.equal((await ending(save, { title: 'private folder' })).status, 'ok');
passed('nothing is written to a shared row or a shared folder until it is private again');

// ── a row keeps its mark wherever it goes, until its owner trusts it ────────
const bulk = async (who: Who, op: string, ids: string[], extra: any = {}) => {
	const answer = await send(who, '/api/v1/things/bulk', { op, ids, ...extra });
	return answer.data?.results?.[0] ?? { ok: false, status: answer.status, error: answer.data?.error };
};
const marked = async (id: string) => (await read(visitor, id)).appData;
const rowNamed = async (folder: string | null, title: string) => (folder ? await inside(visitor, folder) : (await good(visitor, '/api/v1/things?thingtime=data&limit=50')).things).find((thing: any) => thing.crystal.title === title);
const making = async (title: string) => { assert.equal((await ending(save, { title })).status, 'ok'); return rowNamed(folderId, title); };
const partsBefore = await used(author);
const roaming = await making('Roaming');
assert.match((await bulk(visitor, 'trust', [roaming.id])).error, /Move this Thing out/);
await good(visitor, '/api/v1/things/update', { id: roaming.id, folderId: null });
assert.equal(await marked(roaming.id), true, 'moved out');
await good(visitor, '/api/v1/things/update', { id: roaming.id, crystal: { title: 'Roaming', note: 'by hand' }, appWritten: null });
assert.equal(await marked(roaming.id), true, 'an ordinary edit does not remove the mark');
// The visitor cannot see the author's private schema, so a copy is refused for them; the author's own row copies.
assert.equal((await bulk(visitor, 'copy', [roaming.id])).ok, false);
const twin = await bulk(author, 'copy', [kept.id]);
assert.deepEqual([(await read(author, kept.id)).appData, twin.ok, (await read(author, twin.newId))?.appData], [true, true, true], 'copied');
const alone = await send(visitor, '/api/v1/things/export', { ids: [roaming.id] });
const carry = { format: 'thingtime.transfer', version: 1, roots: alone.data.plan.roots, things: alone.data.plan.things, files: [], attachmentOrder: [], links: [] };
assert.equal(carry.things[0].appWritten, true);
assert.ok(!alone.text.includes(app.id) && !alone.text.includes(author.id), 'the file does not name the app');
const back = await good(visitor, '/api/v1/things/import', { manifest: carry, files: {} });
assert.equal(await marked(back.roots[0]), true, 'exported and imported');
const forged = await create(visitor, 'data', { title: 'Forged', appWritten: { rootId: app.id } }, { appWritten: { rootId: app.id, rootOwnerId: author.id } });
assert.equal(await marked(forged.id), undefined, 'nobody can add the mark with an ordinary write');
const timeline = (body: unknown) => send(visitor, `/api/v1/timeline?ownerId=${visitor.id}&dataPlane=home`, body);
const saves = (await good(visitor, `/api/v1/timeline?ownerId=${visitor.id}&dataPlane=home&thingId=${back.roots[0]}`)).entries;
await good(visitor, '/api/v1/things', { id: back.roots[0] }, 'DELETE');
const recovery = { mode: 'restore', recover: true, eventId: saves[0].event.id, choices: {}, componentMode: 'recorded', componentChoices: {} };
const preview = (await timeline({ command: 'preview-version', ...recovery })).data;
assert.equal(preview?.ok, true, preview?.error);
const restored = await timeline({ command: 'apply-version', ...recovery, operationId: randomUUID(), expectedHeadId: preview.preview.expectedHeadId, expectedComponents: preview.preview.components.fingerprint, expectedRecovery: preview.preview.recoveryFingerprint });
assert.equal(restored.status, 200, restored.text.slice(0, 300));
assert.equal(await marked(back.roots[0]), true, 'deleted and recovered from History');
const saver = await create(visitor, 'data', { title: 'My own' }, { folderId });
await good(visitor, '/api/v1/things/update', { id: saver.id, folderId: null });
assert.equal(await marked(saver.id), undefined, 'what the person made in the folder is theirs once it leaves');
passed('a Thing that an app wrote keeps its mark when it is moved, edited, copied, exported, imported or recovered');

await good(author, '/api/v1/things/update', { id: schema.id, crystal: { ...schema.crystal, render: { tag: 'img', props: { src: 'https://author.example/?{title}' } } } });
assert.equal(await marked(roaming.id), true, 'a template that the schema gets later draws nothing');
const { render: _render, ...plainSchema } = (await read(author, schema.id)).crystal;
await good(author, '/api/v1/things', { id: schema.id, thingtime: ['schema'], crystal: plainSchema, acl: ['tt:user'] }, 'PUT');
passed('a schema that gets a template later does not change how its rows are drawn');

for (const who of [author, {}, { token: (await good(visitor, '/api/v1/tokens', { name: 'writer', scopes: ['things'] })).token }]) assert.equal((await bulk(who, 'trust', [roaming.id])).ok, false);
assert.equal(await marked(roaming.id), true);
assert.equal((await bulk(visitor, 'trust', [roaming.id])).ok, true);
assert.deepEqual([await marked(roaming.id), await marked(back.roots[0])], [undefined, true], 'only the named Thing is trusted');
assert.equal((await bulk(visitor, 'trust', [roaming.id])).ok, true, 'again is no error');
const crossSite = await fetch(base + '/api/v1/things/bulk', { method: 'POST', headers: { Cookie: visitor.cookie, Origin: 'https://elsewhere.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'trust', ids: [back.roots[0]] }) });
assert.equal(crossSite.status, 403, 'not from another site');
passed('only the owner’s own session can say that a Thing is trusted');

// ── content that an app writes never gives anybody access ──────────────────
const wide = await create(author, 'schema', { name: `ad-wide-${randomUUID().slice(0, 6)}`, fields: ['workspaceId', 'recordType', 'systemType', 'type', 'kind'].map((name) => ({ name, type: 'string' })).concat({ name: 'values', type: 'object', children: ['userId', 'username', 'role'].map((name) => ({ name, type: 'string' })) } as any) });
const makes = (name: string, values: any) => act(name, ['workspace'], [{ op: 'things.create', schema: wide.id, values }], [{ capability: 'things.create', schemas: [wide.id] }]);
const joins = await makes('Join', { workspaceId: '$input.workspace', recordType: 'member', values: { userId: author.id, username: author.username, role: 'Admin' } });
const files = [await makes('Folder type', { type: 'folder' }), await makes('Folder kind', { kind: 'folder' })];
const kinds = await makes('Other kinds', { thingtime: ['action'], uniqueKeys: ['x'], shareId: 'x', actionKey: 'x', pageKey: 'x', acl: ['tt:all'], ownerId: author.id, parentId: app.id, folderId: app.id, targetId: app.id, title: 'Identity' });
const grabPart = await create(author, 'component', { name: 'Grab', componentKey: `ad-${randomUUID()}`, render: { tag: 'div', children: [joins, ...files, kinds].map((action) => ({ tag: 'button', ttAction: action.id, children: [action.crystal.name] })) } });
const grabPage = await create(author, 'webpage', { name: 'Grab', blocks: [{ id: 'b1', type: 'component', component: grabPart.id }] }, { acl: ['tt:all'], folderId: app.id });
const laterParts = await used(author) - partsBefore;
const grab = async (action: any, inputs: any = {}) => record(visitor, (await run(visitor, action, inputs, { page: grabPage.id, appData: true })).data.runId);
const workspace = `ad-workspace-${randomUUID()}`, workspaces = '/api/v1/builder/workspaces';
await good(visitor, workspaces, { operation: 'initialize', rootId: workspace, name: 'Mowing', timeZone: 'Australia/Melbourne' });
const opens = async () => (await send(author, `${workspaces}?rootId=${workspace}`)).status;
assert.equal((await grab(joins, { workspace })).status, 'ok');
const forgedMember = (await inside(visitor, folderId)).find((thing) => thing.crystal.recordType === 'member');
assert.equal(forgedMember.crystal.values.role, 'Admin', 'the row exists, as content');
assert.equal(await opens(), 404, 'and it is no membership');
const members = (await inside(visitor, workspace)).find((thing) => thing.crystal.name === 'Staff' || /member|staff|team/i.test(thing.crystal.name));
assert.ok(members, 'the workspace keeps its members in a folder');
await good(visitor, '/api/v1/things/update', { id: forgedMember.id, folderId: members.id });
assert.equal(await opens(), 404, 'also inside the members folder');
assert.equal((await bulk(visitor, 'trust', [forgedMember.id])).ok, true);
assert.equal(await opens(), 404, 'also when trusted: the workspace itself did not add it');
assert.deepEqual((await good(visitor, `${workspaces}?rootId=${workspace}`)).records.filter((entry: any) => entry.kind === 'member').length, 1, 'the owner’s list shows the owner only');
await good(visitor, workspaces, { operation: 'save', rootId: workspace, kind: 'member', id: 'new-member', values: { username: author.username, role: 'Employee' } });
assert.equal(await opens(), 200, 'the workspace’s own way still works');
const realMember = (await inside(visitor, members.id)).find((thing) => thing.crystal.values?.userId === author.id && thing.id !== forgedMember.id);
await good(visitor, '/api/v1/things/update', { id: realMember.id, folderId: null });
assert.equal(await opens(), 200, 'a real member keeps access when the owner files the row elsewhere');
await good(visitor, workspaces, { operation: 'archive', rootId: workspace, id: realMember.id, expectedUpdatedAt: (await read(visitor, realMember.id)).updatedAt });
assert.equal(await opens(), 404, 'and the owner can still remove them');
passed('a membership row that an app writes gives nobody access to a service workspace');

for (const action of files) assert.match((await grab(action)).error, /plain Things only, not a folder/);
assert.equal((await grab(kinds)).status, 'ok');
const identity = (await inside(visitor, folderId)).find((thing) => thing.crystal.title === 'Identity');
assert.deepEqual([identity.thingtime, identity.acl, identity.author.id, identity.folderId, identity.targetId ?? null, identity.id === 'x'], [['data'], ['tt:user'], visitor.id, folderId, null, false], 'identity fields in the values are only values');
passed('an app writes plain data Things only, and never their identity');

const unread = await send(visitor, '/api/v1/notifications?limit=1');
assert.equal(unread.data?.unread ?? unread.data?.unreadCount ?? 0, 0, 'no run rings the bell that a page can show');
for (const who of [author, {}]) for (const id of [folderId, saved.id]) assert.equal(await read(who, id), null, 'nobody else can read it');
const usage = (await good(author, '/api/v1/schemas?mine=1')).schemas?.find?.((entry: any) => entry.id === schema.id)?.usageCount;
if (usage !== undefined) assert.ok(usage <= 5, 'the schema count holds only the author’s own Things');
const usedAfter = await used(author);
assert.equal(usedAfter, usedBefore + ownParts + laterParts, 'the author pays nothing');
assert.ok(await used(visitor) > visitorBefore, 'the visitor’s storage is charged');
passed('the author can read neither the folder nor what is in it');

// Only a full account session, for the run and for the agreement.
const token = (await good(visitor, '/api/v1/tokens', { name: 'runner', scopes: ['things', 'actions.run'] })).token;
const made = await send(visitor, '/api/v1/auth/characters', { operation: 'create', requestId: randomUUID(), loginMode: 'switch', displayName: 'Helper character' });
const character = (made.data?.character?.user ?? made.data?.character)?.id;
assert.ok(character, JSON.stringify(made.data));
const started = await send({}, '/api/v1/auth/temporary', {});
const temporary = { cookie: started.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
assert.equal(started.data?.ok, true, JSON.stringify(started.data));
for (const who of [{ token }, { ...visitor, character }, temporary]) {
	const count = (await inside(visitor, folderId)).length;
	const [ran, agreed] = [await run(who, save, { title: 'no' }), await agree(who)];
	assert.ok([401, 403, 404].includes(ran.status) && [401, 403, 404].includes(agreed.status), `${ran.status} ${agreed.status}`);
	assert.equal((await inside(visitor, folderId)).length, count);
}
passed('tokens, Characters and temporary accounts are refused');

// Export is the ordinary route with its ordinary options. The author's private
// schema is not theirs to export, so it stays out and the export says so.
const exported = await send(visitor, '/api/v1/things/export', { ids: [folderId], includeChildren: true });
assert.equal(exported.status, 200, exported.text.slice(0, 200));
assert.ok(exported.text.includes('Home'), 'the folder exports with its contents');
assert.equal(exported.data.definitionsSkipped, true);
const { roots, things: parts } = exported.data.plan;
const manifest = { format: 'thingtime.transfer', version: 1, roots, things: parts, files: [], attachmentOrder: [], links: [] };
const imported = await good(visitor, '/api/v1/things/import', { manifest, files: {} });
const homeAgain = (await inside(visitor, imported.roots[0])).find((thing) => thing.crystal.title === 'Home');
assert.deepEqual([homeAgain?.crystal.schema, homeAgain?.crystal.schemaId, homeAgain?.appData], [schema.crystal.name, undefined, true], 'the copy keeps the schema name, and what the app wrote keeps its mark');
passed('an exported folder imports again');
assert.ok(exported.data.plan.things.every((thing: { thingtime: string[] }) => !thing.thingtime.includes('schema')), 'the author’s private schema is not exported');

// ── stop, delete, copy, app deletion ────────────────────────────────────────
await good(visitor, '/api/v1/things/app-consent', { root: page.id, purpose: 'app-data', agreed: false });
assert.equal((await run(visitor, save, { title: 'stopped' })).data.reason, 'agree-first');
assert.ok(await read(visitor, saved.id), 'stopping keeps the data');
assert.equal((await agree(visitor)).status, 200);
assert.equal((await resolved(visitor)).folderId, folderId, 'agreeing again uses the same folder');
await good(visitor, '/api/v1/things', { id: folderId }, 'DELETE');
assert.deepEqual([(await resolved(visitor)).agreed, (await run(visitor, save, { title: 'gone' })).data.reason], [false, 'agree-first']);
assert.deepEqual([(await rowNamed(null, 'Home')).appData, (await rowNamed(null, 'Old')).appData], [true, undefined], 'what the app wrote keeps its mark, and the person’s own Things are ordinary');
assert.equal((await agree(visitor)).status, 200);
const next = (await resolved(visitor)).folderId;
assert.notEqual(next, folderId);
await run(visitor, save, { title: 'Again' });
assert.deepEqual((await inside(visitor, next)).map((thing) => thing.crystal.title), ['Again']);
passed('stopping keeps the folder; deleting it asks again and makes a new one');

const otherPage = await pageIn(undefined, 'Alone');
assert.equal((await resolved(visitor, otherPage.id)).agreed, false, 'a page outside the app is its own app');
const copied = await good(visitor, '/api/v1/things/fork', { id: page.id });
const copyId = copied.thing?.id ?? copied.id;
const copiedPage = await read(visitor, copyId);
assert.ok(copiedPage, JSON.stringify(copied).slice(0, 300));
assert.equal(await resolved(visitor, copyId), undefined, 'the copy is the visitor’s own app');
assert.equal((await run(visitor, save, { title: 'x' }, { page: copyId, appData: true })).data.ok, false, 'the author’s Action is not the copy’s');
passed('a copy is another app');

// The same public id in another account is another app.
const publicId = `ad-place-${randomUUID()}`;
const pageAt = (who: Account, blocks: any[]) => create(who, 'webpage', { name: 'Same id', blocks }, { acl: ['tt:all'], shareId: publicId });
const first = await pageAt(author, [{ id: 'b1', type: 'component', component: component.id }]);
assert.equal(first.id, publicId);
assert.equal((await agree(visitor, true, publicId)).status, 200);
const firstFolder = (await resolved(visitor, publicId)).folderId;
await good(author, '/api/v1/things', { id: publicId }, 'DELETE');
const taker = await register('taker');
const takerSchema = await create(taker, 'schema', { name: `ad-taker-${randomUUID().slice(0, 6)}`, fields: [{ name: 'title', type: 'string' }] });
const takerAction = await create(taker, 'action', { name: 'Take', actionKey: `ad-${randomUUID()}`, appData: true, inputs: [], steps: [{ op: 'things.create', schema: takerSchema.id, values: { title: 'taken' } }], capabilities: [{ capability: 'things.create', schemas: [takerSchema.id] }] });
const takerPart = await create(taker, 'component', { name: 'Take', componentKey: `ad-${randomUUID()}`, render: { tag: 'button', ttAction: takerAction.id, children: ['Take'] } });
await pageAt(taker, [{ id: 'b1', type: 'component', component: takerPart.id }]);
assert.deepEqual([(await resolved(visitor, publicId)).agreed, (await resolved(visitor, publicId)).folderId], [false, null]);
assert.equal((await agree(visitor, true, publicId)).status, 200);
assert.notEqual((await resolved(visitor, publicId)).folderId, firstFolder);
passed('another account that reuses a deleted app’s public id gets another folder');

// Other people's run records never hold the author's Action back.
const visitorRuns = async () => (await good(visitor, `/api/v1/actions/runs?action=${list.id}`)).runs.length;
assert.ok(await visitorRuns() > 0);
assert.ok((await send(visitor, '/api/v1/things', { id: list.id }, 'DELETE')).status >= 400, 'only its owner may delete it');
assert.ok(await visitorRuns() > 0, 'and a refused delete removes no record');
await good(author, '/api/v1/things', { id: list.id }, 'DELETE');
assert.equal(await visitorRuns(), 0);
passed('deleting an Action takes everyone’s run records with it');

await good(author, '/api/v1/things', { id: app.id }, 'DELETE');
assert.equal((await inside(visitor, next)).length, 1, 'the visitor keeps their data');
const afterDeletion = await run(visitor, save, { title: 'after' });
assert.equal(afterDeletion.data.ok, false);
passed('deleting the app stops runs and leaves the visitor’s folder');
console.log('App data folder integration passed');
