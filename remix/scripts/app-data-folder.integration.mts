// The private app data folder end to end. Real APIs only, on the disposable
// loopback replica set. Never production. Setup: TESTING.md, "App data folder".
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = process.env.RUN_GRANTS_TEST_BASE;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Set disposable loopback RUN_GRANTS_TEST_BASE');
const status = await fetch(base + '/api/v1/mongodb/status').then((r) => r.json());
assert.deepEqual([status.host, status.replicaSet, status.custom], ['127.0.0.1:20337', 'timeline-rs', false]);

type Who = { cookie?: string; token?: string; character?: string };
const send = async (who: Who, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
	const response = await fetch(base + path, {
		method,
		headers: { ...(who.cookie ? { Cookie: who.cookie, Origin: base! } : {}), ...(who.token ? { Authorization: `Bearer ${who.token}` } : {}), ...(who.character ? { 'X-Thingtime-Character': who.character } : {}), 'Content-Type': 'application/json' },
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

const unread = await send(visitor, '/api/v1/notifications?limit=1');
assert.equal(unread.data?.unread ?? unread.data?.unreadCount ?? 0, 0, 'no run rings the bell that a page can show');
for (const who of [author, {}]) for (const id of [folderId, saved.id]) assert.equal(await read(who, id), null, 'nobody else can read it');
const usage = (await good(author, '/api/v1/schemas?mine=1')).schemas?.find?.((entry: any) => entry.id === schema.id)?.usageCount;
if (usage !== undefined) assert.ok(usage <= 5, 'the schema count holds only the author’s own Things');
const usedAfter = await used(author);
assert.equal(usedAfter, usedBefore, 'the author pays nothing');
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
assert.ok(exported.data.plan.things.every((thing: { thingtime: string[] }) => !thing.thingtime.includes('schema')), 'the author’s private schema is not exported');

// ── stop, delete, copy, app deletion ────────────────────────────────────────
await good(visitor, '/api/v1/things/app-consent', { root: page.id, purpose: 'app-data', agreed: false });
assert.equal((await run(visitor, save, { title: 'stopped' })).data.reason, 'agree-first');
assert.ok(await read(visitor, saved.id), 'stopping keeps the data');
assert.equal((await agree(visitor)).status, 200);
assert.equal((await resolved(visitor)).folderId, folderId, 'agreeing again uses the same folder');
await good(visitor, '/api/v1/things', { id: folderId }, 'DELETE');
assert.deepEqual([(await resolved(visitor)).agreed, (await run(visitor, save, { title: 'gone' })).data.reason], [false, 'agree-first']);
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

await good(author, '/api/v1/things', { id: app.id }, 'DELETE');
assert.equal((await inside(visitor, next)).length, 1, 'the visitor keeps their data');
const afterDeletion = await run(visitor, save, { title: 'after' });
assert.equal(afterDeletion.data.ok, false);
passed('deleting the app stops runs and leaves the visitor’s folder');
console.log('App data folder integration passed');
