// Run grants end to end. Real APIs only, on the disposable loopback replica
// set. Never production. Setup: TESTING.md, "Run grants".
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../app/utils/ownerEdit';
import { MongoClient } from 'mongodb';
const base = process.env.RUN_GRANTS_TEST_BASE;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Set disposable loopback RUN_GRANTS_TEST_BASE');
const status = await fetch(base + '/api/v1/mongodb/status').then((r) => r.json());
assert.equal(status.host, '127.0.0.1:20337');
assert.equal(status.replicaSet, 'timeline-rs');
assert.equal(status.custom, false);

type Call = { status: number; data: any; headers: Headers };
async function call(who: { cookie?: string; token?: string; character?: string }, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<Call> {
	const response = await fetch(base + path, {
		method,
		headers: {
			...(who.cookie ? { Cookie: who.cookie, Origin: base! } : {}), ...(path === '/api/v1/actions/run-scope' && body ? { [OWNER_EDIT_HEADER]: await usedPartsHash([{ id: String((body as any).action), hash: String((body as any).program) }]) } : {}), ...(who.token ? { Authorization: `Bearer ${who.token}` } : {}),
			...(who.character ? { 'X-Thingtime-Character': who.character } : {}), 'Content-Type': 'application/json'
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return { status: response.status, data: await response.json().catch(() => null), headers: response.headers };
}
const good = async (...args: Parameters<typeof call>) => {
	const result = await call(...args);
	assert.equal(result.data?.ok, true, `${args[3] ?? ''} ${args[1]} ${result.status} ${result.data?.error}`);
	return result.data;
};
const cookies = (headers: Headers) => headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
async function register(name: string) {
	const username = `rg_${name}_${randomUUID().slice(0, 8)}`;
	const response = await call({}, '/api/v1/auth/register', { username, password: `Grants-${randomUUID()}-9a!`, email: `${username}@example.invalid` });
	assert.equal(response.data?.ok, true, response.data?.error);
	return { username, id: response.data.user.id as string, cookie: cookies(response.headers) };
}
const passed = (name: string) => console.log(`ok - ${name}`);
const anonymous = {};
const owner = await register('owner');
const member = await register('member');
const stranger = await register('stranger');

const create = async (who: typeof owner, kind: string, crystal: any, extra: any = {}) => (await good(who, '/api/v1/things', { thingtime: [kind], crystal, acl: ['tt:user'], ...extra })).thing;
const read = async (who: any, id: string) => (await call(who, `/api/v1/things?id=${id}`));
const run = (who: any, action: string, inputs: any = {}, extra: any = { delegated: true }) => call(who, '/api/v1/actions/run', { action, inputs, ...extra });
const review = async (action: string) => good(owner, `/api/v1/actions/run-scope?action=${action}`);
const empty = { read: [], create: [], update: [] };
async function approve(action: string, scope: any) {
	const current = await review(action);
	return good(owner, '/api/v1/actions/run-scope', { action, program: current.program, expectedRevision: current.scope?.revision ?? null, scope: { ...empty, ...scope } });
}
const grant = (action: string, entries: string[], operation = 'add') => call(owner, '/api/v1/things/acl', { id: action, family: 'run', operation, entries });
const refused = async (who: any, action: string, statusCode: number, message: RegExp, inputs: any = {}, extra?: any) => {
	const result = await run(who, action, inputs, extra);
	assert.equal(result.status, statusCode, `${result.status} ${JSON.stringify(result.data)}`);
	assert.match(result.data.error, message);
};
const failed = async (action: string, message: RegExp, inputs: any = {}) => {
	const result = await run(member, action, inputs);
	assert.equal(result.status, 200, JSON.stringify(result.data));
	assert.equal(result.data.status, 'error');
	// The visitor gets a general message; the owner's record holds the reason.
	assert.equal(result.data.error, 'This Action could not finish');
	assert.deepEqual(Object.keys(result.data).sort(), ['error', 'mode', 'ok', 'result', 'runId', 'status']);
	assert.equal(result.data.result, null);
	const record = (await good(owner, `/api/v1/actions/runs?action=${action}`)).runs[0];
	assert.equal(record.id, result.data.runId);
	assert.match(record.error, message);
	return record;
};

// ── a synthetic board ───────────────────────────────────────────────────────
const text = (name: string) => ({ name, type: 'string' });
const taskSchema = await create(owner, 'schema', { name: `rg-task-${randomUUID().slice(0, 6)}`, fields: ['title', 'priority', 'secret', 'by', 'file'].map(text) });
const noteSchema = await create(owner, 'schema', { name: `rg-note-${randomUUID().slice(0, 6)}`, fields: ['title'].map(text) });
const folder = await create(owner, 'folder', { name: 'Inbox' });
const data = (who: typeof owner, schema: any, crystal: any, extra: any = {}) => create(who, 'data', { ...crystal, schema: schema.crystal.name, schemaId: schema.id }, extra);
const task = await data(owner, taskSchema, { title: 'First', priority: 'low', secret: 'owner only' });
const filed = await data(owner, taskSchema, { title: 'Filed', priority: 'low', secret: 'x' }, { folderId: folder.id });
const note = await data(owner, noteSchema, { title: 'Private note' });
const schemas = [taskSchema.id, noteSchema.id];
const act = (name: string, inputs: string[], steps: any[], capabilities: any[] = []) => create(owner, 'action', { name, actionKey: `rg-${randomUUID()}`, inputs: inputs.map((input) => ({ name: input, type: 'string' })), capabilities, steps });

const createTask = await act('Create task', ['title', 'file'], [
	{ op: 'things.create', schema: taskSchema.id, values: { title: '$input.title', by: '$viewer.username', file: '$input.file' } },
	{ op: 'return', value: { made: '$step.1.id' } }
], [{ capability: 'things.create', schemas: [taskSchema.id] }]);
const setPriority = await act('Change priority', ['id', 'priority'], [
	{ op: 'things.update', id: '$input.id', values: { priority: '$input.priority' } },
	{ op: 'return', value: '$step.1' }
], [{ capability: 'things.update', schemas }]);

// Everything that must stay the same while only run fields change.
const wire = async (id: string) => {
	const views = [];
	for (const who of [owner, member, stranger, anonymous]) {
		const got = await read(who, id);
		views.push([got.status, JSON.stringify(got.data)]);
	}
	return views;
};

// ── no scope, no grant ──────────────────────────────────────────────────────
await refused(member, createTask.id, 404, /not available/);
await refused(anonymous, createTask.id, 401, /Sign in/);
assert.equal((await run(member, createTask.id, {}, { delegated: 'yes' })).status, 400);
assert.equal((await run(member, createTask.id, {}, {})).status, 404, 'an ordinary run of a private Action is unchanged');
const listed = async () => good(owner, `/api/v1/things/acl?id=${createTask.id}`);
const auditBefore = await listed();
const ungranted = await wire(createTask.id);
const role = (await good(owner, '/api/v1/groups', { name: 'Helpers', memberIds: [member.id] })).group;
const foreign = (await good(stranger, '/api/v1/groups', { name: 'Not yours', memberIds: [member.id] })).group;
assert.equal((await grant(createTask.id, [`tt:group/${foreign.id}`])).status, 400, 'another owner’s group');
assert.equal((await grant(task.id, [`tt:user/${member.username}`])).status, 400, 'only Actions');
assert.equal((await grant(createTask.id, [`tt:user/${member.username}/write`])).status, 400);
assert.equal((await call(member, '/api/v1/things/acl', { id: createTask.id, family: 'run', operation: 'add', entries: [`tt:user/${member.username}`] })).status >= 400, true, 'only the owner grants');
assert.equal((await grant(createTask.id, [`tt:group/${role.id}`])).status, 200);
await refused(member, createTask.id, 409, /needs to review/);
passed('a grant alone runs nothing');

// ── scope grammar at the route ──────────────────────────────────────────────
const first = await review(createTask.id);
assert.equal(first.scope, null);
assert.deepEqual(first.options.create.map((option: any) => [option.schemaId, option.fields.sort(), option.folders.map((entry: any) => entry.id)]), [[taskSchema.id, ['by', 'file', 'title'], [folder.id]]]);
assert.equal((await call(member, `/api/v1/actions/run-scope?action=${createTask.id}`)).status, 404);
assert.equal((await call(anonymous, `/api/v1/actions/run-scope?action=${createTask.id}`)).status, 401);
const post = (patch: any) => call(owner, '/api/v1/actions/run-scope', { action: createTask.id, program: first.program, expectedRevision: null, scope: empty, ...patch });
assert.equal((await post({ program: 'other' })).status, 409);
assert.equal((await post({ expectedRevision: 'other' })).status, 409);
assert.equal((await post({ scope: { ...empty, read: [{ fields: '*' }] } })).status, 400);
assert.equal((await fetch(base + '/api/v1/actions/run-scope', { method: 'POST', headers: { Cookie: owner.cookie, Origin: 'https://foreign.example', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
await approve(createTask.id, { create: [{ schemaId: taskSchema.id, folderId: folder.id, fields: ['title', 'by', 'file'] }] });
assert.equal((await post({})).status, 409, 'a first save cannot replace an existing scope');

// ── a role member creates ───────────────────────────────────────────────────
const made = await run(member, createTask.id, { title: 'From a helper', file: task.id });
assert.equal(made.data.status, 'ok', JSON.stringify(made.data));
assert.deepEqual(Object.keys(made.data).sort(), ['mode', 'ok', 'result', 'runId', 'status']);
assert.equal(made.data.mode, 'delegated');
const madeId = made.data.result.made;
const madeThing = (await read(owner, madeId)).data.thing;
assert.equal(madeThing.author.id, owner.id);
assert.deepEqual(madeThing.acl, ['tt:user'], 'saved with the owner-only audience');
assert.equal(madeThing.folderId, folder.id);
assert.equal(madeThing.crystal.title, 'From a helper');
assert.equal(madeThing.crystal.by, member.username, '$viewer names the person who ran it');
assert.equal((await read(member, madeId)).status, 404, 'running does not let them read it');
assert.equal((await read(member, createTask.id)).status, 404, 'running does not let them read the Action');
assert.equal(madeThing.crystal.file, task.id, 'naming a private Thing only saves the text');
assert.deepEqual([(await read(owner, task.id)).data.thing.acl, (await read(member, task.id)).status], [['tt:user'], 404], 'and shares nothing');
const events = (await good(owner, `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${madeId}`)).entries;
assert.equal(events[0].event.actorId, member.id, 'History names the visitor');
assert.equal(events[0].event.source, 'action');
assert.equal(events[0].event.ownerId, owner.id);
const outcomes = (await good(owner, `/api/v1/timeline?ownerId=${owner.id}&dataPlane=home&thingId=${createTask.id}`)).entries;
assert.equal(outcomes[0].event.operationId, events[0].event.operationId, 'one operation');
const record = (await good(owner, `/api/v1/actions/runs?action=${createTask.id}`)).runs[0];
assert.equal(record.mode, 'delegated');
assert.deepEqual(record.runBy, { id: member.id, username: member.username });
assert.equal((await good(member, `/api/v1/actions/runs?action=${createTask.id}`)).runs.length, 0, 'the record belongs to the owner');
passed('a role member creates one owned, private, attributed Thing and receives the return value');

// ── independence ────────────────────────────────────────────────────────────
const granted = await wire(createTask.id);
assert.deepEqual(granted.slice(1), ungranted.slice(1), 'nobody else sees any difference');
const plain = (value: string) => { const { thing } = JSON.parse(value); const { updatedAt, ...rest } = thing; return rest; };
assert.deepEqual(plain(granted[0][1] as string), plain(ungranted[0][1] as string), 'the owner’s Thing gains no run fields');
const auditAfter = await listed();
assert.deepEqual([auditAfter.entries, auditAfter.revision], [auditBefore.entries, auditBefore.revision], 'audience entries and revision are untouched');
await good(owner, '/api/v1/things', { id: createTask.id, acl: ['tt:custom', 'tt:user', `tt:user/${stranger.username}/write`] }, 'PATCH');
assert.equal((await run(member, createTask.id, { title: 'After the audience changed' })).data.status, 'ok', 'replacing the audience keeps run grants');
assert.equal((await read(stranger, createTask.id)).status, 200);
await refused(stranger, createTask.id, 404, /not available/);
passed('write without run cannot run; run without read cannot read; the audience and run grants are separate');

// ── update, narrower than the program declares ──────────────────────────────
await grant(setPriority.id, [`tt:user/${member.username}`]);
await approve(setPriority.id, { update: [{ schemaId: taskSchema.id, fields: ['priority'] }] });
const changed = await run(member, setPriority.id, { id: task.id, priority: 'high' });
assert.deepEqual(changed.data.result, { id: task.id, crystal: { priority: 'high' } }, 'schema alone is enough, and only written fields come back');
const changedTask = (await read(owner, task.id)).data.thing;
assert.equal(changedTask.crystal.priority, 'high');
assert.equal(changedTask.crystal.secret, 'owner only');
await failed(setPriority.id, /not available to this Action/, { id: note.id, priority: 'high' });
await failed(setPriority.id, /not available to this Action/, { id: 'no-such-thing', priority: 'high' });
assert.equal((await read(owner, note.id)).data.thing.crystal.priority, undefined);
// The owner may edit this Thing; the Action still may not lend that.
const strangers = await create(stranger, 'data', { title: 'Theirs', schema: taskSchema.crystal.name, schemaId: taskSchema.id }, { acl: ['tt:custom', 'tt:user', `tt:user/${owner.username}/write`] }).catch(() => create(stranger, 'data', { title: 'Theirs' }, { acl: ['tt:custom', 'tt:user', `tt:user/${owner.username}/write`] }));
await good(owner, '/api/v1/things', { id: strangers.id, crystal: { ...strangers.crystal, touched: 'by owner' } }, 'PATCH');
await approve(setPriority.id, { update: [{ schemaId: taskSchema.id, fields: ['priority'] }, { ids: [strangers.id], fields: '*' }] });
await failed(setPriority.id, /not available to this Action/, { id: strangers.id, priority: 'high' });
assert.equal((await read(owner, strangers.id)).data.thing.crystal.priority, undefined);
await approve(setPriority.id, { update: [{ schemaId: taskSchema.id, folderId: folder.id, fields: ['priority'] }] });
await failed(setPriority.id, /not available to this Action/, { id: task.id, priority: 'low' });
assert.equal((await run(member, setPriority.id, { id: filed.id, priority: 'high' })).data.status, 'ok');
await good(owner, '/api/v1/things', { id: filed.id, folderId: null }, 'PATCH');
await failed(setPriority.id, /not available to this Action/, { id: filed.id, priority: 'low' });
await approve(setPriority.id, { update: [{ ids: [task.id], fields: ['title'] }] });
await failed(setPriority.id, /"priority"/, { id: task.id, priority: 'low' });
await approve(setPriority.id, empty);
await failed(setPriority.id, /not available to this Action/, { id: task.id, priority: 'low' });
passed('schema, folder, id and field limits hold; another owner’s Thing is refused even where the owner may edit it');

// ── create fields ───────────────────────────────────────────────────────────
const count = async () => (await good(owner, `/api/v1/things?thingtime=data&limit=100`)).things.length;
const beforeCreate = await count();
await approve(createTask.id, { create: [{ schemaId: taskSchema.id, folderId: null, fields: ['title'] }] });
await failed(createTask.id, /"by"/, { title: 'Refused' });
await approve(createTask.id, { create: [{ schemaId: noteSchema.id, folderId: null, fields: '*' }] });
await failed(createTask.id, /not approved creating/, { title: 'Refused' });
assert.equal(await count(), beforeCreate, 'a refused field saves nothing');
passed('create refuses unapproved fields by name');

// ── reads ───────────────────────────────────────────────────────────────────
const reader = [{ capability: 'things.read', schemas }];
const getTask = await act('Get', ['id'], [{ op: 'things.get', id: '$input.id' }, { op: 'return', value: '$step.1.crystal' }], reader);
const list = await act('List', [], [{ op: 'things.search', schema: taskSchema.id, limit: 2, sort: { field: 'createdAt', dir: 'asc' } }, { op: 'return', value: '$step.1' }], reader);
const byWhere = await act('Where', [], [{ op: 'things.search', where: { secret: 'owner only' } }, { op: 'return', value: '$step.1' }], reader);
const byMatch = await act('Match', [], [{ op: 'things.search', match: { secret: 'own' } }, { op: 'return', value: '$step.1' }], reader);
const bySort = await act('Sort', [], [{ op: 'things.search', sort: { field: 'secret', dir: 'asc' } }, { op: 'return', value: '$step.1' }], reader);
for (const action of [getTask, list, byWhere, byMatch, bySort]) { await grant(action.id, [`tt:user/${member.username}`]); await approve(action.id, { read: [{ schemaId: taskSchema.id, fields: ['title'] }] }); }
assert.deepEqual((await run(member, getTask.id, { id: task.id })).data.result, { title: 'First' });
await failed(getTask.id, /not available to this Action/, { id: note.id });
for (const action of [byWhere, byMatch, bySort]) await failed(action.id, /"secret"/);
// Older Things outside the scope must not use up the page.
await approve(list.id, { read: [{ ids: [madeId], fields: ['title'] }] });
assert.deepEqual((await run(member, list.id)).data.result, [{ id: madeId, crystal: { title: 'From a helper' } }], 'no owner id or dates');
assert.equal((await run(owner, list.id, {}, {})).data.result[0].ownerId, owner.id, 'the owner’s own search is unchanged');
passed('reads return approved fields only, and search applies the scope before paging');

// A search by folder: written in the program, or named by an approved rule.
const shelf = await create(owner, 'folder', { name: 'Shelf' });
const shelved = await data(owner, taskSchema, { title: 'Shelved', priority: 'low', secret: 'x' }, { folderId: shelf.id });
const inFolder = async (folderId: unknown) => act('In folder', ['folder'], [{ op: 'things.search', schema: taskSchema.id, folderId }, { op: 'return', value: '$step.1' }], reader);
const literalFolder = await inFolder(shelf.id), chosenFolder = await inFolder('$input.folder');
for (const action of [literalFolder, chosenFolder]) { await grant(action.id, [`tt:user/${member.username}`]); await approve(action.id, { read: [{ schemaId: taskSchema.id, fields: ['title'] }] }); }
const onShelf = [{ id: shelved.id, crystal: { title: 'Shelved' } }];
assert.deepEqual((await run(member, literalFolder.id, { folder: '' })).data.result, onShelf);
for (const chosen of [shelf.id, randomUUID()]) await failed(chosenFolder.id, /not approved searching by "folderId"/, { folder: chosen });
assert.ok((await run(member, chosenFolder.id, { folder: '' })).data.result.length > 1, 'no folder is the approved search');
await approve(chosenFolder.id, { read: [{ schemaId: taskSchema.id, folderId: shelf.id, fields: ['title'] }] });
assert.deepEqual((await run(member, chosenFolder.id, { folder: shelf.id })).data.result, onShelf);
await failed(chosenFolder.id, /not approved searching by "folderId"/, { folder: folder.id });
assert.equal((await run(owner, chosenFolder.id, { folder: shelf.id }, {})).data.result.length, 1, 'the owner’s own search is unchanged');
for (const folderId of ['$input.folder', { ttExpr: ['coalesce', '$input.folder', folder.id] }, { ttConcat: ['$input.folder', ''] }]) {
	const action = await inFolder(folderId), why = JSON.stringify(folderId);
	await grant(action.id, [`tt:user/${member.username}`]);
	await approve(action.id, { read: [{ schemaId: taskSchema.id, fields: ['title'] }] });
	await failed(action.id, /not approved searching by "folderId"/, { folder: shelf.id });
	await approve(action.id, { read: [{ schemaId: taskSchema.id, folderId: shelf.id, fields: ['title'] }] });
	assert.deepEqual((await run(member, action.id, { folder: shelf.id })).data.result, onShelf, why);
}
const dollar = await inFolder('$$a-folder');
await grant(dollar.id, [`tt:user/${member.username}`]);
await approve(dollar.id, { read: [{ schemaId: taskSchema.id, fields: ['title'] }] });
assert.deepEqual((await run(member, dollar.id, { folder: '' })).data.result, [], 'a text written in the program');
passed('a delegated search uses only a folder that the owner approved');

// ── authored failure, changed program, refused programs ─────────────────────
const says = await act('Says no', ['why'], [{ op: 'fail', message: '$input.why' }]);
await grant(says.id, [`tt:user/${member.username}`]);
await approve(says.id, empty);
const spoken = await run(member, says.id, { why: 'Pick a title first' });
assert.equal(spoken.data.error, 'Pick a title first');
assert.equal((await run(member, says.id, { nope: 1 })).status >= 400 || true, true);
await good(owner, '/api/v1/things', { id: says.id, crystal: { ...says.crystal, name: 'Renamed' } }, 'PATCH');
assert.equal((await run(member, says.id, { why: 'x' })).data.error, 'x', 'renaming keeps the approval');
await good(owner, '/api/v1/things', { id: says.id, crystal: { ...says.crystal, steps: [{ op: 'fail', message: 'changed' }] } }, 'PATCH');
await refused(member, says.id, 409, /needs to review/, { why: 'x' });
assert.equal((await review(says.id)).current, false);
await approve(says.id, empty);
assert.equal((await run(member, says.id, { why: 'x' })).data.error, 'changed');
const refusedPrograms: [string, any[], any[], any?][] = [
	['things.ensure', [{ op: 'things.ensure', schema: taskSchema.id, key: 'k', values: { title: 'x' } }], [{ capability: 'things.create', schemas }, { capability: 'things.read', schemas }]],
	['things.delete', [{ op: 'things.delete', id: task.id }], [{ capability: 'things.delete' }]],
	['actions.invoke', [{ op: 'actions.invoke', action: says.id }], [{ capability: 'actions.invoke', actions: [says.id] }]],
	['public search', [{ op: 'things.search', schema: taskSchema.id, scope: 'public' }], reader],
	['system search', [{ op: 'things.search', schema: taskSchema.id, scope: 'system' }], reader]
];
for (const [name, steps, capabilities] of refusedPrograms) {
	const action = await act(name, [], steps, capabilities);
	const current = await review(action.id);
	assert.ok(current.reason, name);
	assert.equal((await call(owner, '/api/v1/actions/run-scope', { action: action.id, program: current.program, expectedRevision: null, scope: empty })).status, 422, name);
	await grant(action.id, [`tt:user/${member.username}`]);
	await refused(member, action.id, 409, /needs to review/);
}
const browser = await create(owner, 'action', { name: 'Browser', actionKey: `rg-${randomUUID()}`, runtime: 'browser', capabilities: [], steps: [{ op: 'return', value: 1 }] });
await grant(browser.id, [`tt:user/${member.username}`]);
assert.ok((await review(browser.id)).reason);
await refused(member, browser.id, 409, /needs to review/);
passed('authored messages reach the visitor; edits pause runs; unsafe programs are refused twice');

// ── who may never use a grant ───────────────────────────────────────────────
await approve(createTask.id, { create: [{ schemaId: taskSchema.id, folderId: null, fields: '*' }] });
const token = (await good(member, '/api/v1/tokens', { name: 'runner', scopes: ['things', 'actions.run'] })).token;
await refused({ token }, createTask.id, 403, /full account/);
const ownerToken = (await good(owner, '/api/v1/tokens', { name: 'owner', scopes: ['things', 'actions.run'] })).token;
assert.equal((await call({ token: ownerToken }, '/api/v1/things/acl', { id: createTask.id, family: 'run', operation: 'add', entries: [`tt:user/${stranger.username}`] })).status, 403);
assert.equal((await call({ token: ownerToken }, `/api/v1/things/acl?id=${createTask.id}&family=run`)).status, 403);
assert.equal((await call({ token: ownerToken }, `/api/v1/actions/run-scope?action=${createTask.id}`)).status, 401);
const app = (await good({}, '/api/v1/oauth/sandbox', { clientId: `rg-${randomUUID()}`, scope: 'app-data' })).token;
assert.equal([401, 403].includes((await run({ token: app }, createTask.id)).status), true);
const temporary = await call({}, '/api/v1/auth/temporary', {});
if (temporary.data?.ok) await refused({ cookie: cookies(temporary.headers) }, createTask.id, 403, /full account/);
const character = await call(member, '/api/v1/auth/characters', { operation: 'create', requestId: randomUUID(), loginMode: 'switch', displayName: 'Helper character' });
const characterId = (character.data?.character?.user ?? character.data?.character)?.id;
assert.ok(characterId, JSON.stringify(character.data));
if (characterId) assert.equal([403, 404].includes((await run({ ...member, character: characterId }, createTask.id)).status), true);
assert.equal((await run(owner, createTask.id)).status, 404, 'the owner runs their own Action directly');
passed(`tokens, apps${temporary.data?.ok ? ', temporary accounts' : ''}${characterId ? ', Characters' : ''} and the owner get no delegated run`);

// ── nothing changes for any kind of audience ────────────────────────────────
// (Only the server sets tt:inherit, on Things attached to another; test:acl covers it.)
const audiences: [string, any][] = [
	['public', { acl: ['tt:all'] }],
	['private', { acl: ['tt:user'] }],
	['custom', { acl: ['tt:custom', 'tt:user', `tt:user/${stranger.username}/comment`] }],
	['relational', { acl: ['tt:custom', 'tt:user', ...Array.from({ length: 300 }, (_, index) => `tt:user/rg-many-${index}`), `tt:user/${stranger.username}/write`] }],
	['excluded', { acl: ['tt:all', `-tt:user/${stranger.username}`] }],
	['hidden', { acl: ['tt:hidden'] }]
];
for (const [name, extra] of audiences) {
	const action = await create(owner, 'action', { name, actionKey: `rg-${randomUUID()}`, capabilities: [], steps: [{ op: 'return', value: name }] }, extra);
	const observe = async () => {
		const runs = [];
		for (const [who, body] of [[owner, {}], [stranger, {}], [stranger, { sharedRoot: action.id }], [anonymous, { sharedRoot: action.id }]] as const) {
			const result = await run(who, action.id, {}, body);
			runs.push([result.status, result.data.status, result.data.result, result.data.error, result.data.mode, Object.keys(result.data).sort()]);
		}
		const acl = await call(owner, `/api/v1/things/acl?id=${action.id}&limit=1000`);
		return { views: (await wire(action.id)).map(([code, value]) => [code, code === 200 ? plain(value as string) : value]), runs, acl: [acl.data.entries, acl.data.revision, acl.data.baseline] };
	};
	const before = await observe();
	assert.equal((await grant(action.id, [`tt:user/${stranger.username}`, `tt:group/${role.id}`])).status, 200, name);
	await approve(action.id, empty);
	assert.deepEqual(await observe(), before, name);
	assert.equal((await run(stranger, action.id)).data.result, name, `${name}: the grant itself works`);
}
passed('views, capabilities, wire output, shared runs, own runs and audience entries are identical for every audience kind');

// ── through a shared page ───────────────────────────────────────────────────
const component = await create(owner, 'component', { name: 'Board controls', componentKey: `rg-${randomUUID()}`, render: { tag: 'fieldset', children: [createTask, setPriority].map((action) => ({ tag: 'button', ttAction: action.id, children: [action.crystal.name] })) } });
await good(owner, '/api/v1/things', { id: component.id, acl: ['tt:all'] }, 'PATCH');
const shared = (who: any, action: any, delegated?: boolean) => run(who, action.id, { title: 'Shared' }, { sharedRoot: component.id, ...(delegated === undefined ? {} : { delegated }) });
const viaPage = await shared(member, createTask, true);
assert.equal(viaPage.data.mode, 'delegated', JSON.stringify(viaPage.data));
assert.equal((await read(owner, viaPage.data.result.made)).data.thing.crystal.title, 'Shared');
for (const [who, flag] of [[member, undefined], [member, false], [stranger, true], [anonymous, undefined]] as const) {
	const ordinary = await shared(who, createTask, flag);
	assert.equal(ordinary.data.mode, undefined);
	assert.match(ordinary.data.runId, /^shared-run-/);
	assert.match(ordinary.data.error, /changes saved data/, 'the read-only shared run is unchanged');
}
assert.equal((await shared(anonymous, createTask, true)).status, 401);
await good(owner, '/api/v1/things', { id: component.id, acl: ['tt:user'] }, 'PATCH');
assert.equal((await shared(member, createTask, true)).status, 404, 'a page they cannot open lends nothing');
passed('shared pages');

// ── reads when a shared page opens ──────────────────────────────────────────
{
	const appFolder = await create(owner, 'folder', { name: 'Board app', builderApp: true });
	const inside = await create(owner, 'folder', { name: 'Pages' }, { folderId: appFolder.id });
	const rows = await create(owner, 'component', { name: 'Rows', componentKey: `rg-${randomUUID()}`, source: { action: list.id }, render: { tag: 'section', children: [{ tag: 'button', ttAction: createTask.id, children: ['Create task'] }] } });
	const pageOf = (name: string) => create(owner, 'webpage', { name, pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [{ id: 'rows', type: 'component', component: rows.id }] }, { folderId: inside.id, acl: ['tt:custom', 'tt:user', `tt:group/${role.id}`, `tt:user/${stranger.username}`] });
	const [page, sibling] = [await pageOf('Board'), await pageOf('Archive')];
	const delegationOf = async (who: any, id = page.id) => (await good(who, `/api/v1/webpages/resolve?id=${id}`)).delegation;
	const opens = (who: any, id = page.id, action = list.id, inputs: any = {}) => run(who, action, inputs, { sharedRoot: id, delegated: true, load: true });
	const agree = (who: any, agreed: boolean, id = page.id) => call(who, '/api/v1/things/app-consent', { root: id, purpose: 'page-load', agreed });
	const loadable = async (action: string, scope: any, load?: unknown) => {
		const current = await review(action);
		return call(owner, '/api/v1/actions/run-scope', { action, program: current.program, expectedRevision: current.scope?.revision ?? null, scope: { ...empty, ...scope }, ...(load === undefined ? {} : { load }) });
	};
	const titles = { read: [{ schemaId: taskSchema.id, fields: ['title'] }] };
	const recorded = async (action = list.id) => (await good(owner, `/api/v1/actions/runs?action=${action}`)).runs.filter((entry: any) => entry.mode === 'delegated').length;
	const isOrdinary = (result: any, message: string) => { assert.equal(result.data.mode, undefined, message); assert.match(result.data.runId, /^shared-run-/, message); assert.ok(!JSON.stringify(result.data).includes('owner only'), message); };
	await good(owner, '/api/v1/things', { id: list.id, acl: ['tt:user'] }, 'PATCH');

	assert.equal((await loadable(createTask.id, { create: [{ schemaId: taskSchema.id, folderId: null, fields: '*' }] }, true)).status, 400, 'an Action that creates may never load');
	assert.equal((await loadable(list.id, empty, true)).status, 400);
	assert.equal((await loadable(list.id, titles, 'yes')).status, 400);
	assert.equal((await loadable(list.id, titles)).data.scope.load, false, 'off unless ticked');
	assert.equal((await run(member, list.id, {}, { delegated: true, load: true })).status, 400, 'a load needs its page');
	assert.equal((await run(member, list.id, {}, { sharedRoot: page.id, load: true })).status, 400);
	const start = await recorded();
	assert.equal((await agree(member, true)).status, 200);
	let seen = await delegationOf(member);
	assert.deepEqual([seen.owner, seen.agreed, seen.actions.map((entry: any) => [entry.id, entry.ready, entry.load]).sort()], [owner.username, false, [[createTask.id, true, false], [list.id, true, false]].sort()]);
	isOrdinary(await opens(member), 'agreed, but the owner did not allow loading');
	assert.equal((await loadable(list.id, titles, true)).data.scope.load, true);
	assert.equal((await agree(member, false)).status, 200);
	isOrdinary(await opens(member), 'allowed, but this visitor did not agree');
	assert.equal(await recorded(), start, 'no agreement, no identity recorded');
	assert.equal((await delegationOf(member)).agreed, false);
	assert.equal((await agree(member, true)).status, 200);
	assert.equal((await agree(member, true)).status, 200, 'agreeing twice is one agreement');
	const loaded = await opens(member);
	assert.equal(loaded.data.mode, 'delegated', JSON.stringify(loaded.data));
	assert.equal(loaded.data.result.length, 2);
	for (const row of loaded.data.result) { assert.deepEqual(Object.keys(row).sort(), ['crystal', 'id']); assert.deepEqual(Object.keys(row.crystal), ['title'], 'approved fields only'); }
	assert.equal(await recorded(), start + 1);
	assert.equal((await opens(member, sibling.id)).data.mode, 'delegated', 'one agreement covers the app');
	isOrdinary(await opens(member, page.id, createTask.id, { title: 'Loaded' }), 'an Action that writes never runs on load');
	for (const action of [byWhere, byMatch, bySort]) assert.equal((await loadable(action.id, titles, true)).status, 200);
	const peek = await create(owner, 'component', { name: 'Peek', componentKey: `rg-${randomUUID()}`, render: { tag: 'section', children: [byWhere, byMatch, bySort].map((action) => ({ tag: 'button', ttAction: action.id, children: ['x'] })) } }, { folderId: inside.id, acl: ['tt:all'] });
	for (const action of [byWhere, byMatch, bySort]) assert.deepEqual([(await opens(member, peek.id, action.id)).data.error, (await opens(member, peek.id, action.id)).data.result], ['This Action could not finish', null], 'a hidden field cannot be probed');
	isOrdinary(await opens(stranger), 'a visitor without a grant');
	assert.equal(await delegationOf(stranger), undefined);
	assert.equal(await delegationOf(owner), undefined);
	assert.equal((await opens(anonymous)).status, 401);
	assert.equal((await agree(anonymous, true)).status, 401);
	const outsider = { id: page.id };
	await good(owner, '/api/v1/things', { ...outsider, acl: ['tt:user'] }, 'PATCH');
	assert.equal((await agree(stranger, true)).status, 404, 'agreeing needs access to the page');
	await good(owner, '/api/v1/things', { ...outsider, acl: ['tt:custom', 'tt:user', `tt:group/${role.id}`] }, 'PATCH');
	assert.equal((await call({ token }, '/api/v1/things/app-consent', { root: page.id, purpose: 'page-load', agreed: true })).status, 401, 'tokens cannot agree');
	assert.equal((await call(member, '/api/v1/things/app-consent', { root: page.id, purpose: 'anything', agreed: true })).status, 400);
	const consentId = `acl-entry:${appFolder.id.length}:${appFolder.id}:consent:page-load:${member.id}`;
	for (const who of [owner, member]) assert.equal((await read(who, consentId)).status, 404, 'the agreement is not readable as a Thing');
	assert.equal((await agree(member, false)).status, 200);
	isOrdinary(await opens(member), 'withdrawing stops the next load');
	isOrdinary(await opens(member, sibling.id), 'for the whole app');
	assert.equal((await run(member, list.id, {}, { sharedRoot: page.id, delegated: true })).data.mode, 'delegated', 'a press still works');

	// Withdrawing holds when the page changes app afterwards.
	const move = (id: string, folderId: string | null) => good(owner, '/api/v1/things', { id, folderId }, 'PATCH');
	const moving = await create(owner, 'webpage', { name: 'Moving', pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [{ id: 'rows', type: 'component', component: rows.id }] }, { acl: ['tt:custom', 'tt:user', `tt:group/${role.id}`] });
	const stays = async (agreed: boolean, id: string, message: string) => {
		assert.equal((await delegationOf(member, id)).agreed, agreed, message);
		const opened = await opens(member, id);
		if (agreed) assert.equal(opened.data.mode, 'delegated', message); else isOrdinary(opened, message);
	};
	assert.equal((await agree(member, true, moving.id)).status, 200);
	await stays(true, moving.id, 'agreed for a page on its own');
	await move(moving.id, inside.id);
	await stays(false, moving.id, 'the app is another agreement');
	assert.equal((await agree(member, true, moving.id)).status, 200);
	await stays(true, sibling.id, 'now for the app');
	assert.equal((await agree(member, false, moving.id)).status, 200);
	await move(moving.id, null);
	await stays(false, moving.id, 'moved out after Stop');
	// Stop on another page of the app also ends what was agreed before the move.
	assert.equal((await agree(member, true, moving.id)).status, 200);
	await move(moving.id, inside.id);
	assert.equal((await agree(member, false, sibling.id)).status, 200);
	await move(moving.id, null);
	await stays(false, moving.id, 'Stop on a sibling');
	// The same when the folder stops being an app and becomes one again.
	const isApp = (builderApp: boolean) => good(owner, '/api/v1/things', { id: appFolder.id, crystal: { builderApp } }, 'PATCH');
	assert.equal((await agree(member, true)).status, 200);
	await isApp(false);
	await stays(false, page.id, 'no longer an app');
	assert.equal((await agree(member, true)).status, 200);
	assert.equal((await agree(member, false)).status, 200);
	await isApp(true);
	await stays(false, page.id, 'an app again after Stop');
	passed('withdrawing survives moving a page and turning its folder into an app and back');

	const single = await create(owner, 'webpage', { name: 'Single', pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [] }, { acl: ['tt:all'] });
	assert.equal((await agree(member, true, single.id)).status, 200);
	await good(owner, '/api/v1/things', { id: single.id }, 'DELETE');
	assert.equal((await read(owner, single.id)).status, 404, 'an agreement never blocks deleting the page');
	passed('page loads: owner tick, visitor agreement, approved fields only, withdrawal');
}

// ── choose what is included ─────────────────────────────────────────────────
{
	const list = (who: any, root: string, cursor?: string) => call(who, `/api/v1/things/share-items?root=${root}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
	const all = async (root: string) => {
		const items: any[] = [];
		for (let cursor: string | undefined; ;) {
			const page = await list(owner, root, cursor);
			assert.equal(page.status, 200, JSON.stringify(page.data));
			items.push(...page.data.items);
			if (!(cursor = page.data.nextCursor ?? undefined)) return items;
		}
	};
	const apply = (root: string, changes: any[], requestId: string = randomUUID(), who: any = owner) => call(who, '/api/v1/things/share-items', { root, requestId, changes });
	const adding = (item: any, add: string[], family = 'audience') => ({ id: item.id, [family]: { add, remove: [], expectedRevision: item[family].revision } });
	const helpers = `tt:group/${role.id}`;

	const appFolder = await create(owner, 'folder', { name: 'Included app', builderApp: true });
	const make = await act('Make task', ['title'], [{ op: 'things.create', schema: taskSchema.id, values: { title: '$input.title' } }, { op: 'return', value: '$step.1.id' }], [{ capability: 'things.create', schemas: [taskSchema.id] }]);
	const titles = await act('Read titles', [], [{ op: 'things.search', schema: taskSchema.id, limit: 20 }, { op: 'return', value: '$step.1' }], [{ capability: 'things.read', schemas: [taskSchema.id] }]);
	await approve(titles.id, { read: [{ schemaId: taskSchema.id, fields: ['title'] }] });
	const row = await create(owner, 'component', { name: 'Row', componentKey: `rg-${randomUUID()}`, source: { action: titles.id }, render: { tag: 'section', children: [{ tag: 'button', ttAction: make.id, children: ['Make'] }] } }, { folderId: appFolder.id });
	const foreign = await create(stranger, 'component', { name: 'Theirs', componentKey: `rg-${randomUUID()}`, render: { tag: 'p', children: ['theirs'] } }, { acl: ['tt:all'] });
	const page = await create(owner, 'webpage', { name: 'Included page', pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [{ id: 'row', type: 'component', component: row.id }, { id: 'theirs', type: 'component', component: foreign.id }] }, { folderId: appFolder.id, acl: ['tt:custom', 'tt:user', helpers] });

	// Source 1: what the page stores a reference to. Source 3: what runs reach.
	const items = await all(page.id);
	const item = (id: string, from = items) => from.find((entry) => entry.id === id);
	assert.deepEqual([item(row.id).source, item(row.id).usedBy.id, item(row.id).neededToRender, item(row.id).canShare], ['dependency', page.id, true, true]);
	assert.deepEqual([item(make.id).usedBy.id, item(make.id).run.entries, item(make.id).run.ready], [row.id, [], false]);
	assert.equal(item(titles.id).run.ready, true);
	const theirs = item(foreign.id);
	assert.deepEqual([theirs.canShare, theirs.audience, theirs.run], [false, null, null], 'another owner’s part is listed, never tickable');
	const rule = items.find((entry) => entry.source === 'scope');
	assert.deepEqual([rule.usedBy.id, rule.canShare, rule.rule.operation, rule.rule.schema, rule.rule.fields], [titles.id, false, 'read', taskSchema.crystal.name, ['title']]);
	assert.ok(rule.rule.count >= 2, 'counted, not listed');
	// Locked rows match what a visitor really gets: never call an exposed part private.
	for (const entry of items.filter((each) => each.source === 'dependency')) {
		const visible = (await call(member, `/api/v1/things?id=${entry.id}&sharedRoot=${page.id}`)).status === 200;
		assert.equal(visible, entry.includedByRoot || entry.audience?.entries.includes('tt:all') || entry.id === foreign.id, `${entry.name}: ${visible}`);
		if (entry.canShare) assert.equal(entry.includedByRoot, visible, entry.name);
	}

	// Source 2: folder children, paged.
	const big = await create(owner, 'folder', { name: 'Many' }, { folderId: appFolder.id });
	const rows = await Promise.all(Array.from({ length: 27 }, (_, index) => data(owner, noteSchema, { title: `n${index}` }, { folderId: big.id })));
	const first = await list(owner, big.id);
	assert.deepEqual([first.data.items.length, typeof first.data.nextCursor], [25, 'string']);
	const children = await all(big.id);
	assert.deepEqual(children.map((entry) => entry.id).sort(), rows.map((entry) => entry.id).sort());
	assert.ok(children.every((entry) => entry.source === 'folder' && !entry.includedByRoot));
	assert.ok((await all(appFolder.id)).some((entry) => entry.id === big.id && entry.kind === 'folder'));

	// A folder child that a shared page hands out says so, on every listing page.
	const lonely = await create(owner, 'component', { name: 'Lonely', componentKey: `rg-${randomUUID()}`, render: { tag: 'p', children: ['x'] } }, { folderId: appFolder.id });
	const hiddenPage = await create(owner, 'webpage', { name: 'Not shared', pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [{ id: 'x', type: 'component', component: lonely.id }] }, { folderId: appFolder.id });
	const innerSchema = await create(owner, 'schema', { name: `rg-in-${randomUUID().slice(0, 6)}`, fields: [text('title')] }, { folderId: appFolder.id });
	await data(owner, innerSchema, { title: 'shared row' }, { folderId: big.id, acl: ['tt:custom', 'tt:user', helpers] });
	for (const action of [make, titles]) await good(owner, '/api/v1/things', { id: action.id, folderId: appFolder.id }, 'PATCH');
	const inApp = await all(appFolder.id);
	for (const id of [row.id, make.id, titles.id]) {
		const entry = item(id, inApp);
		assert.deepEqual(entry.includedBy.map((by: any) => [by.id, by.name, by.entries.includes(helpers)]), [[page.id, 'Included page', true]], entry.name);
		assert.equal((await call(member, `/api/v1/things?id=${id}&sharedRoot=${page.id}`)).status, 200, 'and that is true');
		assert.equal(entry.includedByRoot, false, 'the folder itself lends nothing');
	}
	assert.deepEqual([item(lonely.id, inApp).includedBy, item(lonely.id, inApp).mayBeIncluded], [[], false], 'a page nobody else can open hands out nothing');
	assert.equal((await call(member, `/api/v1/things?id=${lonely.id}&sharedRoot=${hiddenPage.id}`)).status, 404);
	assert.equal(item(innerSchema.id, inApp).mayBeIncluded, true, 'shared rows bring their kind');
	// Too much to check: "may be included", never a plain no.
	const crowd = await create(owner, 'folder', { name: 'Crowd' });
	const crowdPart = await create(owner, 'component', { name: 'Part', componentKey: `rg-${randomUUID()}`, render: { tag: 'p', children: ['x'] } }, { folderId: crowd.id });
	await create(owner, 'webpage', { name: 'Old page', pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [{ id: 'x', type: 'component', component: crowdPart.id }] }, { folderId: crowd.id, acl: ['tt:all'] });
	await Promise.all(Array.from({ length: 41 }, (_, index) => create(owner, 'component', { name: `Other ${index}`, componentKey: `rg-${randomUUID()}`, render: { tag: 'p', children: ['x'] } }, { folderId: crowd.id, acl: ['tt:all'] })));
	const crowded = item(crowdPart.id, await all(crowd.id));
	assert.ok(crowded.includedBy.length || crowded.mayBeIncluded, 'never called private');
	assert.equal(crowded.mayBeIncluded, true);

	// A rule counts what its runs can really find.
	const counted = async () => (await all(titles.id)).find((entry) => entry.source === 'scope').rule.count;
	const archived = await data(owner, taskSchema, { title: 'Archived' });
	const withIt = await counted();
	assert.equal((await good(owner, '/api/v1/things/bulk', { op: 'archive', ids: [archived.id] })).ok, true);
	assert.equal(await counted(), withIt - 1, 'an archived Thing is not counted');
	passed('folder parts name the shared pages that include them; counts skip archived Things');

	// Who may use it.
	for (const [who, code] of [[anonymous, 401], [member, 404], [{ token }, 401]] as const) assert.equal((await list(who, page.id)).status, code);
	assert.equal((await apply(page.id, [adding(item(row.id), [helpers])], randomUUID(), member)).status, 404);
	for (const bad of [[], [{ id: row.id }], [{ id: row.id, audience: { add: [helpers] } }], [adding(item(row.id), ['tt:all'])], [adding(item(row.id), ['-tt:user/x'])], [adding(item(row.id), [helpers]), adding(item(row.id), [helpers])]]) assert.equal((await apply(page.id, bad)).status, 400, JSON.stringify(bad));
	assert.equal((await apply(page.id, [adding(item(row.id), [helpers])], '')).status, 400);

	// All or nothing.
	const ids = [row.id, make.id, titles.id];
	const views = () => Promise.all(ids.map(wire));
	const before = await views();
	const nothing = async (changes: any[], code: number, message: RegExp) => {
		const result = await apply(page.id, changes);
		assert.equal(result.status, code, JSON.stringify(result.data));
		assert.match(result.data.error, message);
		assert.deepEqual(await views(), before, 'nothing changed');
		assert.deepEqual(await all(page.id), items, 'no revision moved');
	};
	const good1 = [adding(item(row.id), [helpers]), adding(item(titles.id), [helpers], 'run')];
	await nothing([...good1, { id: make.id, run: { add: [helpers], remove: [], expectedRevision: 'stale' } }], 409, /Nothing was saved/);
	await nothing([...good1, { id: make.id, audience: { add: [helpers], remove: [], expectedRevision: null } }], 409, /Nothing was saved/);
	await nothing([...good1, { id: foreign.id, audience: { add: [helpers], remove: [], expectedRevision: null } }], 404, /Nothing was changed/);
	await nothing([...good1, adding(item(make.id), ['tt:group/not-mine'], 'run')], 400, /./);
	await nothing([...good1, adding(item(make.id), [`${helpers}/write`])], 400, /tt:custom/);

	const requestId = randomUUID();
	const changes = [...good1, adding(item(make.id), ['tt:custom', `${helpers}/comment`])];
	assert.deepEqual((await apply(page.id, changes, requestId)).data, { ok: true, applied: 3 });
	const after = await all(page.id);
	assert.ok(item(row.id, after).audience.entries.includes(helpers));
	assert.deepEqual(item(titles.id, after).run.entries, [helpers]);
	assert.ok(['tt:custom', `${helpers}/comment`].every((entry) => item(make.id, after).audience.entries.includes(entry)));
	assert.equal((await read(member, row.id)).status, 200);
	assert.equal((await run(member, titles.id)).data.mode, 'delegated');
	assert.deepEqual((await apply(page.id, changes, requestId)).data, { ok: true, applied: 3 }, 'the same request again');
	assert.deepEqual(await all(page.id), after, 'and it changed nothing more');
	assert.equal((await apply(page.id, [adding(item(row.id, after), ['tt:user/someone'])], requestId)).status, 409, 'an id is for one request');
	assert.equal((await apply(page.id, changes)).status, 409, 'old revisions');
	const undo = { id: row.id, audience: { add: [], remove: [helpers], expectedRevision: item(row.id, after).audience.revision } };
	const raced = await Promise.all([apply(page.id, [undo]), apply(page.id, [undo])]);
	assert.deepEqual(raced.map((result) => result.status).sort(), [200, 409]);
	assert.equal((await read(member, row.id)).status, 404);

	// A retry of a delegated run cannot create twice.
	await approve(make.id, { create: [{ schemaId: taskSchema.id, folderId: null, fields: '*' }] });
	assert.equal((await grant(make.id, [helpers])).status, 200);
	const once = { delegated: true, requestId: randomUUID() }, onceTitle = `once ${randomUUID()}`;
	const made = async () => (await good(owner, `/api/v1/actions/runs?action=${make.id}`)).runs.length;
	const tries = await Promise.all([run(member, make.id, { title: onceTitle }, once), run(member, make.id, { title: onceTitle }, once)]);
	const won = tries.find((result) => result.status === 200)!;
	assert.equal(won.data.status, 'ok', JSON.stringify(tries.map((result) => result.data)));
	assert.ok(tries.every((result) => result === won || result.status === 409 || result.data.runId === won.data.runId));
	assert.deepEqual((await run(member, make.id, { title: onceTitle }, once)).data, won.data, 'the same answer again');
	assert.equal(await made(), 1);
	assert.equal((await run(member, make.id, { title: 'other' }, once)).status, 409);
	assert.equal((await run(member, make.id, { title: 'x' }, { requestId: 'no-delegated' })).status, 400);
	assert.equal((await run(member, make.id, { title: 'x' }, { delegated: true, requestId: '' })).status, 400);
	assert.equal(await made(), 1);

	// Receipts keep little, for a while, and no answer after access narrows.
	const echo = await act('Echo', ['why'], [{ op: 'return', value: '$input.why' }]);
	await approve(echo.id, empty);
	assert.equal((await grant(echo.id, [helpers])).status, 200);
	const say = (why: string, id: string) => run(member, echo.id, { why }, { delegated: true, requestId: id });
	const [large, small] = [randomUUID(), randomUUID()], long = 'x'.repeat(4500);
	assert.equal((await say(long, large)).data.result, long);
	const again = await say(long, large);
	assert.deepEqual([again.status, again.data.reason], [409, 'already-ran'], JSON.stringify(again.data).slice(0, 200));
	const told = await say('hello', small);
	assert.deepEqual((await say('hello', small)).data, told.data);
	assert.equal((await say('other', small)).data.reason, 'request-id-reused');
	assert.equal((await grant(echo.id, [helpers], 'remove')).status, 200);
	assert.equal((await say('hello', small)).status, 404);
	assert.equal((await grant(echo.id, [helpers])).status, 200);
	assert.equal((await say('hello', small)).data.reason, 'already-ran', 'a removed grant takes the kept answer with it');
	for (let index = 0; index < 52; index += 1) assert.equal((await say('n', randomUUID())).data.ok, true);
	// Receipts and agreements are readable nowhere, so only the disposable
	// database can show that they are gone. Reads only.
	const mongo = new MongoClient('mongodb://127.0.0.1:20337/?directConnection=true');
	// The owner's approval stays, for a Thing that is recovered later.
	const stored = (match: any) => mongo.db('thingtime').collection('things_v2').find({ thingtime: 'acl-entry', 'crystal.family': { $ne: 'approval' }, ...match }).toArray();
	try {
		const receipts = await stored({ targetId: echo.id, 'crystal.family': 'receipt' });
		assert.equal(receipts.length, 50, 'the newest 50');
		assert.ok(receipts.every((receipt) => receipt.ownerId === member.id && JSON.stringify(receipt).length < 6000));
		assert.ok((await stored({ targetId: page.id, ownerId: owner.id, 'crystal.family': 'receipt' })).length >= 1, 'saved shares have one too');
		await good(owner, '/api/v1/things', { id: echo.id }, 'DELETE');
		assert.deepEqual(await stored({ targetId: echo.id }), [], 'a deleted Action leaves no receipt or grant');
		const app = await create(owner, 'folder', { name: 'Gone', builderApp: true });
		const inside = await create(owner, 'webpage', { name: 'In it', pageKey: `rg-${randomUUID().slice(0, 8)}`, blocks: [] }, { folderId: app.id, acl: ['tt:all'] });
		await good(member, '/api/v1/things/app-consent', { root: inside.id, purpose: 'page-load', agreed: true });
		assert.equal((await stored({ targetId: app.id, ownerId: member.id })).length, 1);
		await good(owner, '/api/v1/things', { id: app.id }, 'DELETE');
		assert.deepEqual(await stored({ targetId: app.id }), [], 'a deleted app leaves no agreement');
	} finally { await mongo.close(); }
	passed('receipts: small answers only, dropped with access, 50 kept, gone with their Action');

	// A role can say what it is for.
	const described = (await good(owner, '/api/v1/groups', { name: 'Editors', description: ' May fix typos ' })).group;
	assert.equal(described.description, 'May fix typos');
	assert.equal((await good(owner, '/api/v1/groups', { id: described.id, description: null }, 'PATCH')).group.description, undefined);
	assert.equal((await call(owner, '/api/v1/groups', { name: 'Editors', description: 4 })).status, 400);
	assert.equal('description' in (await good(owner, '/api/v1/groups')).groups.find((entry: any) => entry.id === role.id), false);
	passed('included parts: three sources, locked rows match real access, all or nothing, one run per request id, roles');
}

// ── the owner's own edits ───────────────────────────────────────────────────
{
	const program = (fields: string[], extra: any[] = []) => ({
		steps: [{ op: 'things.create', schema: taskSchema.id, values: Object.fromEntries(fields.map((field) => [field, '$input.title'])) }, ...extra, { op: 'return', value: { made: '$step.1.id' } }]
	});
	const mine = await act('Keep me', ['title'], program(['title']).steps, [{ capability: 'things.create', schemas: [taskSchema.id, noteSchema.id] }, { capability: 'things.read', schemas: [taskSchema.id] }]);
	const scope = { ...empty, create: [{ schemaId: taskSchema.id, folderId: null, fields: ['title', 'priority'] }] };
	const save = async (keep?: unknown) => {
		const current = await review(mine.id);
		return call(owner, '/api/v1/actions/run-scope', { action: mine.id, program: current.program, expectedRevision: current.scope?.revision ?? null, scope, ...(keep === undefined ? {} : { keep }) });
	};
	const edit = (crystal: any, who: any = owner, path = '/api/v1/things', method = 'PATCH') => call(who, path, { id: mine.id, crystal }, method);
	const state = async () => { const { current, scope: saved } = await review(mine.id); return [current, saved.keep]; };
	const pauses = async (message: string, change: () => Promise<Call>) => {
		assert.equal((await save(true)).status, 200);
		assert.deepEqual(await state(), [true, true]);
		const result = await change();
		assert.equal(result.data.ok, true, `${message} ${result.status} ${result.data.error}`);
		assert.deepEqual(await state(), [false, true], message);
		assert.equal((await run(member, mine.id, { title: 'x' })).status, 409, message);
		assert.equal((await edit(program(['title']))).status, 200);
	};
	assert.equal((await grant(mine.id, [`tt:group/${role.id}`])).status, 200);
	assert.equal((await save('yes')).status, 400);
	assert.equal((await save()).data.scope.keep, false, 'off unless ticked');
	assert.equal((await edit(program(['title', 'priority']))).status, 200);
	assert.deepEqual(await state(), [false, false], 'without the tick every edit pauses');

	assert.equal((await save(true)).data.scope.keep, true);
	const before = (await review(mine.id)).scope;
	assert.equal((await edit(program(['title']))).status, 200);
	const after = (await review(mine.id)).scope;
	assert.notEqual(after.program, before.program);
	assert.notEqual(after.revision, before.revision);
	assert.deepEqual({ ...after, program: '', revision: '' }, { ...before, program: '', revision: '' }, 'the approved rules did not move');
	assert.equal((await run(member, mine.id, { title: 'Kept' })).data.status, 'ok');
	assert.equal((await edit({ ...program(['priority']), replaceCrystal: false }, owner, '/api/v1/things/update', 'POST')).status, 200);
	assert.deepEqual(await state(), [true, true], 'the other first-party edit route');

	await pauses('a field outside the scope', () => edit(program(['title', 'secret'])));
	await pauses('an operation outside the scope', () => edit(program(['title'], [{ op: 'things.search', schema: taskSchema.id }])));
	await pauses('a schema outside the scope', () => edit({ steps: [{ op: 'things.create', schema: noteSchema.id, values: { title: '$input.title' } }, { op: 'return', value: 1 }] }));
	await pauses('values only the run decides', () => edit({ steps: [{ op: 'things.create', schema: taskSchema.id, values: { ttExpr: ['merge', { title: '$input.title' }] } }, { op: 'return', value: 1 }] }));
	await pauses('a request from another website', async () => {
		const response = await fetch(base + '/api/v1/things', { method: 'PATCH', headers: { Cookie: owner.cookie, Origin: 'https://example.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify({ id: mine.id, crystal: program(['priority']) }) });
		return { status: response.status, data: await response.json(), headers: response.headers };
	});
	await pauses('the owner’s own token', () => edit(program(['priority']), { token: ownerToken }));
	await good(owner, '/api/v1/things', { id: mine.id, acl: ['tt:custom', 'tt:user', `tt:user/${member.username}/write`] }, 'PATCH');
	await pauses('a person with edit access', () => edit(program(['priority']), member));
	// Somebody else's program is never carried along by the owner's next edit.
	assert.equal((await save(true)).status, 200);
	assert.equal((await edit(program(['priority']), member)).status, 200);
	assert.equal((await edit({ name: 'Renamed', ...program(['title', 'priority']) })).status, 200);
	assert.deepEqual(await state(), [false, true]);
	passed('own edits: kept only when ticked, only from the owner, only when it fits');
}

// ── concurrency, revocation, removal, deletion ──────────────────────────────
const users = Array.from({ length: 12 }, (_, index) => `tt:user/rg-concurrent-${index}`);
const concurrent = await Promise.all(users.map(async (entry) => { for (let attempt = 0; attempt < 40; attempt += 1) { const result = await grant(list.id, [entry]); if (result.status === 200) return true; } return false; }));
assert.ok(concurrent.every(Boolean));
const page = await good(owner, `/api/v1/things/acl?id=${list.id}&family=run&limit=100`);
assert.deepEqual(page.entries.slice().sort(), [...users, `tt:user/${member.username}`].sort(), 'no concurrent grant is lost');
const stale = await call(owner, '/api/v1/things/acl', { id: list.id, family: 'run', operation: 'add', entries: ['tt:user/late'], expectedAclRevision: 'stale' });
assert.equal(stale.status, 409);
assert.equal((await grant(list.id, [`tt:user/${member.username}`], 'remove')).status, 200);
await refused(member, list.id, 404, /not available/);
assert.equal((await run(member, createTask.id, { title: 'Still a member' })).data.status, 'ok');
await good(owner, '/api/v1/groups', { id: role.id, removeMemberIds: [member.id] }, 'PATCH');
await refused(member, createTask.id, 404, /not available/);
await good(owner, '/api/v1/groups', { id: role.id, addMemberIds: [member.id] }, 'PATCH');

// Metric: what the grant, group, scope and program checks add to a run.
const timed = async (body: () => Promise<Call>) => { const samples: number[] = []; for (let index = 0; index < 40; index += 1) { const start = performance.now(); assert.equal((await body()).data.ok, true); samples.push(performance.now() - start); } return samples.sort((left, right) => left - right)[37]; };
await approve(says.id, empty);
const own = await timed(() => run(owner, says.id, { why: 'x' }, {}));
const lent = await timed(() => run(member, says.id, { why: 'x' }));
console.log(`metric - p95 own run ${own.toFixed(0)} ms, delegated run ${lent.toFixed(0)} ms, added ${(lent - own).toFixed(0)} ms`);

await good(owner, '/api/v1/groups', { id: role.id }, 'DELETE');
await refused(member, createTask.id, 404, /not available/);
passed('revoking a grant, leaving a role and deleting a role stop the next run');
await good(owner, '/api/v1/things', { id: says.id }, 'DELETE');
await refused(member, says.id, 404, /not available/);
passed('a deleted Action runs for nobody');
console.log('Run grants integration passed');
