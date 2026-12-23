// "Copy this app" end to end, with two synthetic accounts. Real APIs only, on a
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
const copy = (who: Who, id: string, extra: any = {}) => send(who, '/api/v1/things/fork', { id, scope: 'app', ...extra });

// ── a synthetic app with saved rows ─────────────────────────────────────────
const app = await create(author, 'folder', { name: 'Rounds', icon: '🚚', builderApp: true });
const parts = await create(author, 'folder', { name: 'Parts' }, { folderId: app.id });
const customers = await create(author, 'folder', { name: 'Customers of the author' }, { folderId: app.id });
const schema = await create(author, 'schema', { name: `ca-stop-${randomUUID().slice(0, 6)}`, fields: ['title', 'note'].map((name) => ({ name, type: 'string' })) }, { folderId: parts.id });
const settings = await create(author, 'data', { title: 'Author settings', schema: schema.crystal.name, schemaId: schema.id }, { folderId: app.id });
const row = await create(author, 'data', { title: 'Author stop in the app folder', schema: schema.crystal.name, schemaId: schema.id }, { folderId: customers.id });
const can = (name: string) => [{ capability: `things.${name}`, schemas: [schema.id] }];
const act = (name: string, inputs: string[], steps: any[], capabilities: any[], extra: any = {}) =>
	create(author, 'action', { name, actionKey: `ca-${randomUUID()}`, inputs: inputs.map((input) => ({ name: input, type: 'string' })), steps, capabilities, appData: true, ...extra }, { folderId: parts.id });
const save = await act('Save stop', ['title'], [{ op: 'things.create', schema: schema.id, values: { title: '$input.title' } }, { op: 'return', value: '$step.1' }], can('create'));
await act('List stops', [], [{ op: 'things.search', schema: schema.id }, { op: 'return', value: '$step.1' }], can('read'));
await act('Read settings', [], [{ op: 'things.get', id: settings.id }, { op: 'return', value: '$step.1' }], can('read'));
const rollOver = await act('Roll over', [], [{ op: 'return', value: 1 }], []);
await act('Nothing uses me', [], [{ op: 'return', value: 2 }], []);
const list = await create(author, 'component', { name: 'Stop list', componentKey: `ca-${randomUUID()}`, render: { tag: 'div', children: [{ tag: 'button', ttAction: save.id, children: ['Save'] }, { tag: 'a', props: { href: '/p/HELP' }, children: ['Help'] }] } }, { folderId: parts.id });
const putAway = await create(author, 'component', { name: 'Put away', componentKey: `ca-${randomUUID()}`, render: { tag: 'div', children: ['old'] } }, { folderId: parts.id });
await good(author, '/api/v1/things/bulk', { op: 'archive', ids: [putAway.id] });
const activationAction = { action: rollOver.id, cadence: 'day', timeZone: 'Australia/Brisbane' };
const page = await create(author, 'webpage', { name: 'Board', blocks: [{ id: 'b1', type: 'component', component: list.id }], activationAction }, { folderId: app.id, acl: ['tt:all'] });
const help = await create(author, 'webpage', { name: 'Help', blocks: [{ id: 'b1', type: 'text', text: `Go back to /p/${page.id}` }] }, { folderId: app.id });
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
const definitions = (await tree(author, app.id)).filter(isDefinition);
await share([app]);
const counted = await copy(copier, app.id, { preview: true });
// The page shares what it uses: its Component, that Component's Action and the schema.
assert.deepEqual(counted.data.refused, ['1 page in this app is not shared with you.', '4 Actions in this app are not shared with you.']);
assert.equal(JSON.stringify(counted.data).includes('Nothing uses me'), false, 'a private part is counted, never named');
const ownFolders = async (who: Account): Promise<any[]> => (await good(who, '/api/v1/things?thingtime=folder&limit=50')).things.filter((thing: any) => thing.author.id === who.id);
assert.equal(named(await ownFolders(copier), 'Rounds').length, 0);
passed('an app that cannot be read whole is refused with a list, and nothing is written');

// ── B copies A's app ────────────────────────────────────────────────────────
await share([...definitions, parts]);
const preview = await good(copier, '/api/v1/things/fork', { id: page.id, scope: 'app', preview: true });
assert.deepEqual([preview.name, preview.parts, preview.rowsLeft, preview.activations], ['Rounds', { webpage: 2, component: 1, action: 5, schema: 1 }, 1, [{ page: 'Board', action: 'Roll over', cadence: 'day' }]]);
const made = await good(copier, '/api/v1/things/fork', { id: page.id, scope: 'app' });
assert.deepEqual([made.copied, made.filesCopied], [9, 0]);
const copied = await tree(copier, made.id), folder = await read(copier, made.id);
assert.deepEqual([folder.crystal.name, folder.crystal.icon, folder.crystal.builderApp, folder.crystal.metadata], ['Rounds', '🚚', true, { entryPointThingId: made.pageId }]);
assert.deepEqual(copied.map((thing) => thing.crystal.name).filter((name) => !name.startsWith('ca-stop')).sort(), ['Board', 'Help', 'List stops', 'Nothing uses me', 'Parts', 'Read settings', 'Roll over', 'Save stop', 'Stop list']);
assert.ok([folder, ...copied].every((thing) => thing.author.id === copier.id && thing.acl.join() === 'tt:user' && !thing.thingtime.includes('data')));
const originals = new Set([app, ...definitions, parts, settings, row].map((thing) => thing.id));
assert.ok(copied.every((thing) => !originals.has(thing.id)));
const left = JSON.stringify(copied.map(({ crystal: { forkOf, ...crystal } }) => crystal)).match(/[\w-]{20,}/g)!.filter((id) => originals.has(id));
assert.deepEqual([...new Set(left)], [settings.id], 'only the row that stayed behind is still named');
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
for (const id of [settings.id, row.id, (await dataFolders(author))[0].id]) assert.equal(await read(copier, id), null, 'the author’s rows stay the author’s');
for (const id of [made.id, made.pageId, mineSave.id, saved.id]) assert.equal(await read(author, id), null, 'the author sees nothing of the copy');
assert.equal(JSON.stringify((await tree(author, app.id)).filter((thing) => thing.thingtime.includes('data'))), JSON.stringify(JSON.parse(authorBefore).filter((thing: any) => thing.thingtime.includes('data'))));
passed('the copy runs its own Actions on its own schemas and its own empty data folder');

// ── the choice, a copy of the copy, and the end of sharing ──────────────────
const withRuns = await good(copier, '/api/v1/things/fork', { id: app.id, scope: 'app', activation: true });
const second = await tree(copier, withRuns.id);
assert.deepEqual(one(second, 'Board').crystal.activationAction, { ...activationAction, action: one(second, 'Roll over').id });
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

await share([page], ['tt:user']);
assert.equal((await copy(copier, page.id)).status, 404);
assert.equal((await copy(copier, app.id)).status, 403);
assert.equal((await run(copier, mineSave, made.pageId, { title: 'Still mine' })).data.status, 'ok');
passed('taking the sharing back stops new copies and leaves the old one working');
const single = await good(author, '/api/v1/things/fork', { id: page.id });
assert.ok(single.copied < 9 && (await read(author, single.id)).folderId === null, 'copying one page is unchanged');
passed('a copy of one page is what it was');

// ── how long a larger app takes ─────────────────────────────────────────────
const many = Number(process.env.COPY_APP_PARTS || 0);
if (many) {
	for (let n = 0; n < many; n += 1) await create(author, 'component', { name: `Part ${n}`, componentKey: `ca-${n}-${randomUUID()}`, render: { tag: 'p', children: [`Part ${n}`] } }, { folderId: parts.id });
	const started = Date.now(), large = await good(author, '/api/v1/things/fork', { id: app.id, scope: 'app' });
	console.log(`ok - copied ${large.copied} parts in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
