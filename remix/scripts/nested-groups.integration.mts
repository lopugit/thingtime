// Groups inside groups, end to end. Real APIs only, against a loopback server
// on a disposable loopback replica set. Never production. Setup: TESTING.md,
// "Groups inside a group".
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { OWNER_EDIT_HEADER, usedPartsHash } from '../app/utils/ownerEdit';

const base = process.env.NESTED_GROUPS_TEST_BASE;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Set disposable loopback NESTED_GROUPS_TEST_BASE');
const database = await fetch(base + '/api/v1/mongodb/status').then((response) => response.json());
assert.match(database.host, /^(127\.0\.0\.1|localhost):\d+$/, 'the database must be local');
assert.equal(database.custom, false);

type Account = { id: string; username: string; cookie: string; token?: string };
const call = async (who: Partial<Account>, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
	const response = await fetch(base + path, {
		method,
		// A resolution that never ended would hang here.
		signal: AbortSignal.timeout(20_000),
		headers: { 'Content-Type': 'application/json', ...(who.cookie ? { Cookie: who.cookie, Origin: base } : {}), ...(path === '/api/v1/actions/run-scope' && body ? { [OWNER_EDIT_HEADER]: await usedPartsHash([{ id: String((body as any).action), hash: String((body as any).program) }]) } : {}), ...(who.token ? { Authorization: `Bearer ${who.token}` } : {}) },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return { status: response.status, data: await response.json().catch(() => null) as any, headers: response.headers };
};
const good = async (...args: Parameters<typeof call>) => {
	const result = await call(...args);
	assert.equal(result.data?.ok, true, `${args[3] ?? ''} ${args[1]} ${result.status} ${result.data?.error}`);
	return result.data;
};
const register = async (name: string): Promise<Account> => {
	const username = `ng_${name}_${randomUUID().slice(0, 8)}`;
	const { data, headers } = await call({}, '/api/v1/auth/register', { username, password: `Nested-${randomUUID()}-9a!`, email: `${username}@example.invalid` });
	assert.equal(data?.ok, true, data?.error);
	return { username, id: data.user.id, cookie: headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
};
const passed = (name: string) => console.log(`ok - ${name}`);

const owner = await register('owner'), member = await register('member'), outsider = await register('outsider');
const path = '/api/v1/groups';
const groups = async (who = owner) => (await good(who, path)).groups as any[];
const group = async (id: string) => (await groups()).find((entry) => entry.id === id);
const make = async (name: string, input: any = {}, who = owner) => (await good(who, path, { name, ...input })).group;
const patch = async (id: string, input: any) => (await good(owner, path, { id, ...input }, 'PATCH')).membership;
const remove = (id: string) => good(owner, path, { id }, 'DELETE');
const refused = async (who: Account, input: any, status = 400) => {
	const result = await call(who, path, input, 'PATCH');
	assert.equal(result.status, status, JSON.stringify(result.data));
	return String(result.data.error);
};
const usedBytes = async () => {
	const { storage } = (await call(owner, '/api/v1/auth/me')).data.user;
	assert.equal(storage.status, 'ready');
	return storage.usedBytes as number;
};
const made: string[] = [];
const share = async (title: string, groupId: string, suffix = '') => {
	const { thing } = await good(owner, '/api/v1/things', { thingtime: ['data'], crystal: { title }, acl: ['tt:custom', 'tt:user', `tt:group/${groupId}${suffix}`] });
	made.push(thing.id);
	return thing.id as string;
};
const reads = async (who: Partial<Account>, id: string) => {
	const { status, data } = await call(who, `/api/v1/things?id=${id}`);
	return status === 200 && data?.ok === true && (data.thing ?? data.things?.[0])?.id === id;
};
const access = async (id: string, expected: boolean, when: string) => {
	assert.equal(await reads(member, id), expected, `member, ${when}`);
	assert.equal(await reads(outsider, id), false, `outsider, ${when}`);
	assert.equal(await reads({}, id), false, `signed out, ${when}`);
	assert.equal(await reads(owner, id), true, `owner, ${when}`);
};

// Before any other write, because saved Things keep history that is charged too.
// A new account gets its first folder just after it signs up; wait for that.
let baseline = await usedBytes();
for (let wait = 0; !baseline && wait < 60; wait++) {
	await new Promise((resolve) => setTimeout(resolve, 500));
	baseline = await usedBytes();
}
{
	const first = await make('First', { memberIds: [member.id] });
	const alone = await usedBytes();
	const second = await make('Second', { memberIds: [member.id], memberGroupIds: [first.id] });
	const both = await usedBytes();
	await patch(first.id, { addMemberGroupIds: [second.id] });
	assert.ok(baseline < alone && alone < both && both < await usedBytes(), 'groups and nested rows are charged');
	await patch(first.id, { removeMemberGroupIds: [second.id] });
	assert.equal(await usedBytes(), both);
	await remove(second.id);
	assert.equal(await usedBytes(), alone);
	const third = await make('Third', { memberGroupIds: [first.id] });
	const outerOnly = await usedBytes() - alone;
	await remove(first.id);
	assert.ok(await usedBytes() - baseline < outerOnly, 'deleting the inner group refunds the row in the outer one');
	await remove(third.id);
	assert.equal(await usedBytes(), baseline);
}
passed('nested rows are charged and refunded exactly');

let inner = await make('Inner', { memberIds: [member.id] });
let outer = await make('Outer', { memberGroupIds: [inner.id] });
assert.deepEqual(outer.memberGroups, [{ id: inner.id, name: 'Inner' }]);
assert.deepEqual([outer.memberCount, outer.members], [0, []]);
let thing = await share('Shared with Outer', outer.id);
await access(thing, true, 'in Inner, which is in Outer');
const beside = await share('Shared with Inner', inner.id);
await access(beside, true, 'a direct grant still works');
passed('a person in the inner group reads what the outer group was given');

await patch(inner.id, { removeMemberIds: [member.id] });
await access(thing, false, 'removed from Inner');
await patch(inner.id, { addMemberIds: [member.id] });
await access(thing, true, 'added again');
assert.deepEqual(await patch(outer.id, { removeMemberGroupIds: [inner.id] }), { id: outer.id, memberCount: 0, memberGroupCount: 0 });
await access(thing, false, 'Inner removed from Outer');
assert.deepEqual(await patch(outer.id, { addMemberGroupIds: [inner.id] }), { id: outer.id, memberCount: 0, memberGroupCount: 1 });
assert.deepEqual(await patch(outer.id, { addMemberGroupIds: [inner.id] }), { id: outer.id, memberCount: 0, memberGroupCount: 1 }, 'a replay adds nothing');
await access(thing, true, 'Inner added again');
await remove(inner.id);
await access(thing, false, 'Inner deleted');
assert.deepEqual((await group(outer.id)).memberGroups, []);
assert.equal((await patch(outer.id, { removeMemberGroupIds: [inner.id] })).memberGroupCount, 0, 'removing a deleted group is accepted');
inner = await make('Inner', { memberIds: [member.id] });
await patch(outer.id, { addMemberGroupIds: [inner.id] });
await access(thing, true, 'a new Inner');
await remove(outer.id);
await access(thing, false, 'Outer deleted');
passed('every way to break the link revokes access on the next request');

outer = await make('Outer', { memberGroupIds: [inner.id] });
thing = await share('Shared with the new Outer', outer.id);
await patch(inner.id, { addMemberGroupIds: [outer.id] });
const started = Date.now();
await access(thing, true, 'Inner and Outer contain each other');
assert.ok(Date.now() - started < 10_000);
await patch(inner.id, { removeMemberIds: [member.id] });
await access(thing, false, 'a cycle keeps nobody in');
await patch(inner.id, { addMemberIds: [member.id], removeMemberGroupIds: [outer.id] });
passed('a cycle ends and grants only real members');

for (const input of [{ addMemberGroupIds: [outer.id] }, { memberGroupIds: [outer.id] }]) assert.match(await refused(owner, { id: outer.id, ...input }), /cannot be a member of itself/);
const foreign = await make('Theirs', { memberIds: [member.id] }, outsider), missing = randomUUID();
assert.equal(await refused(owner, { id: outer.id, addMemberGroupIds: [foreign.id] }), `Unknown group id: ${foreign.id}`);
assert.equal(await refused(owner, { id: outer.id, addMemberGroupIds: [missing] }), `Unknown group id: ${missing}`);
assert.equal((await call(owner, path, { name: 'No', memberGroupIds: [foreign.id] })).data.error, `Unknown group id: ${foreign.id}`);
for (const input of [{ addMemberGroupIds: [foreign.id] }, { memberGroupIds: [] }, { addMemberIds: [outsider.id] }]) assert.equal(await refused(outsider, { id: outer.id, ...input }, 404), 'Group not found');
assert.match(await refused(owner, { id: outer.id, memberGroupIds: [], addMemberIds: [member.id] }), /replacement or member deltas/);
assert.match(await refused(owner, { id: outer.id, addMemberGroupIds: [inner.id], removeMemberGroupIds: [inner.id] }), /added and removed together/);
assert.match(await refused(owner, { id: outer.id, addMemberGroupIds: 'x' }), /list of group ids/);
assert.equal((await call(owner, '/api/v1/things', { thingtime: ['group-member'], crystal: { groupId: outer.id, memberGroupId: inner.id } })).data?.ok, false, 'generic writes cannot forge a row');
assert.equal((await groups(outsider)).length, 1);
assert.deepEqual(await groups(member), [], 'a member is not shown the lists that hold them');
for (const who of [member, outsider]) assert.equal(await reads(who, outer.id), false, 'the group itself is not readable either');
await access(thing, true, 'refusals changed nothing');
passed('itself, foreign, missing and mixed changes are refused');

assert.equal((await call(outsider, path, { id: outer.id }, 'DELETE')).status, 404);
assert.equal((await call({}, path)).status, 401);
assert.equal((await call({}, path, { name: 'No', memberGroupIds: [inner.id] })).status, 401);
assert.equal((await group(outer.id)).name, 'Outer');
await access(thing, true, 'other visitors changed nothing');
passed('a non-owner cannot delete a group, and a signed-out visitor cannot use groups');

const pat = (await good(owner, '/api/v1/tokens', { name: 'Nested groups', scopes: ['things'] })).token as string;
const app = (await good({}, '/api/v1/oauth/sandbox', { clientId: `ng-${randomUUID()}`, scope: 'app-data' })).token as string;
assert.equal((await call({ token: pat }, '/api/v1/things', { thingtime: ['data'], crystal: { title: 'Allowed' } })).data?.ok, true, 'the token itself works');
for (const token of [pat, app]) {
	assert.equal((await call({ token }, path)).status, 401);
	assert.equal((await call({ token }, path, { name: 'No', memberGroupIds: [inner.id] })).status, 401);
	assert.equal((await call({ token }, path, { id: outer.id, addMemberGroupIds: [inner.id] }, 'PATCH')).status, 401);
	assert.equal((await call({ token }, path, { id: outer.id }, 'DELETE')).status, 401);
	for (const body of [
		{ thingtime: ['group'], crystal: { name: 'No' } },
		{ thingtime: ['group-member'], targetId: inner.id, crystal: { groupId: outer.id, memberGroupId: inner.id } }
	]) assert.notEqual((await call({ token }, '/api/v1/things', body)).data?.ok, true, `${body.thingtime} through the general API`);
	assert.notEqual((await call({ token }, '/api/v1/things', { id: outer.id, crystal: { name: 'No' } }, 'PATCH')).data?.ok, true, 'a group cannot be edited as a Thing');
	assert.notEqual((await call({ token }, '/api/v1/things', { id: outer.id }, 'DELETE')).data?.ok, true, 'or deleted as one');
}
assert.equal((await group(outer.id)).name, 'Outer');
await access(thing, true, 'tokens changed nothing');
passed('a token or app cannot write a group or a membership row');

await good(owner, path, { id: outer.id, memberIds: [outsider.id] }, 'PATCH');
let read = await group(outer.id);
assert.deepEqual([read.memberCount, read.members.map((entry: any) => entry.id), read.memberGroups], [1, [outsider.id], [{ id: inner.id, name: 'Inner' }]]);
await good(owner, path, { id: outer.id, memberGroupIds: [] }, 'PATCH');
read = await group(outer.id);
assert.deepEqual([read.memberCount, read.memberGroups], [1, []]);
await good(owner, path, { id: outer.id, memberIds: [], memberGroupIds: [inner.id] }, 'PATCH');
read = await group(outer.id);
assert.deepEqual([read.memberCount, read.memberGroups.length], [0, 1]);
assert.deepEqual((await good(owner, `${path}/audience-sources`)).groups.find((entry: any) => entry.id === outer.id).memberGroups, [{ id: inner.id, name: 'Inner' }]);
passed('people and nested groups are replaced and counted separately');

const top = await make('Top', { memberGroupIds: [outer.id] });
const high = await share('Shared with Top', top.id, '/comment');
await access(high, true, 'three levels');
assert.equal((await call(member, '/api/v1/things/comment', { id: high, text: 'From three levels down' })).status < 300, true, 'the granted capability carries through');
await patch(inner.id, { removeMemberIds: [member.id] });
await access(high, false, 'removed at the bottom');
await patch(inner.id, { addMemberIds: [member.id] });
passed('three levels grant, and removal at the bottom revokes');

// Depth is chosen by the owner, not by the member: 30 levels, one request each.
const chain = [await make('Level 1', { memberIds: [member.id] })];
while (chain.length < 30) chain.push(await make(`Level ${chain.length + 1}`, { memberGroupIds: [chain.at(-1).id] }));
const deep = await share('Shared with the outermost', chain.at(-1).id);
await access(deep, true, '30 levels');
await patch(chain[15].id, { removeMemberGroupIds: [chain[14].id] });
await access(deep, false, 'a link missing in the middle');
await patch(chain[15].id, { addMemberGroupIds: [chain[14].id] });
await access(deep, true, 'the link is back');
await patch(chain[0].id, { removeMemberIds: [member.id] });
await access(deep, false, 'removed from the innermost');
for (const level of chain) await remove(level.id);
passed('a chain of 30 groups grants, and breaks at any link');

// A run grant to the outer group reaches the inner group's people too.
const action = (await good(owner, '/api/v1/things', { thingtime: ['action'], acl: ['tt:user'], crystal: { name: 'Say hi', actionKey: `ng-${randomUUID()}`, inputs: [], capabilities: [], steps: [{ op: 'return', value: 'hi' }] } })).thing.id;
const review = await good(owner, `/api/v1/actions/run-scope?action=${action}`);
await good(owner, '/api/v1/actions/run-scope', { action, program: review.program, expectedRevision: review.scope?.revision ?? null, scope: { read: [], create: [], update: [] } });
await good(owner, '/api/v1/things/acl', { id: action, family: 'run', operation: 'add', entries: [`tt:group/${top.id}`] });
const run = async (who: Account) => (await call(who, '/api/v1/actions/run', { action, inputs: {}, delegated: true })).status;
assert.deepEqual([await run(member), await run(outsider)], [200, 404]);
await patch(outer.id, { removeMemberGroupIds: [inner.id] });
assert.equal(await run(member), 404, 'breaking the link in the middle stops the run');
await patch(outer.id, { addMemberGroupIds: [inner.id] });
passed('run grants follow nested groups');

// Nesting and deleting the same group at once leaves no row behind.
for (let round = 0; round < 5; round++) {
	const racing = await make(`Racing ${round}`);
	const [nested, deleted] = await Promise.all([call(owner, path, { id: top.id, addMemberGroupIds: [racing.id] }, 'PATCH'), call(owner, path, { id: racing.id }, 'DELETE')]);
	assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
	assert.ok([200, 400].includes(nested.status), JSON.stringify(nested.data));
}
assert.equal((await patch(top.id, { addMemberIds: [] })).memberGroupCount, 1);
passed('a delete racing a nest leaves no orphan row');

for (const id of [...made, action]) await good(owner, '/api/v1/things', { id }, 'DELETE');
await remove(top.id);
await remove(outer.id);
await remove(inner.id);
assert.deepEqual(await groups(), []);
passed('everything the test made is gone');
