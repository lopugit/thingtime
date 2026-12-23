import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
let docs: any[] = [];
let insertBatchSizes: number[] = [];
const authorizationWrites: any[] = [];
let authorizationMatch = true;
const matches = (doc: any, query: any): boolean => Object.entries(query).every(([key, expected]: any) => {
  const value = key.split('.').reduce((at, part) => at?.[part], doc);
  if (expected && typeof expected === 'object' && '$exists' in expected) return (value !== undefined) === expected.$exists;
  return expected && typeof expected === 'object' && '$in' in expected ? expected.$in.includes(value) : Array.isArray(value) ? value.includes(expected) : value === expected;
});
const collection = {
  find(query: any) {
    let limit = Infinity;
    const cursor = { sort: () => cursor, project: () => cursor, batchSize: () => cursor,
      limit: (value: number) => { limit = value; return cursor; },
      toArray: async () => docs.filter(doc => matches(doc, query)).slice(0, limit) };
    return cursor;
  },
  findOne: async (query: any) => docs.find(doc => matches(doc, query)) || null,
  insertOne: async (doc: any) => { docs.push(doc); },
  insertMany: async (rows: any[]) => { insertBatchSizes.push(rows.length); docs.push(...rows); },
  findOneAndUpdate: async (query: any, patch: any) => { const doc = docs.find(doc => matches(doc, query)); if (doc) { for (const [key, value] of Object.entries(patch.$set)) { const parts = key.split('.'); if (parts.length === 2) doc[parts[0]][parts[1]] = value; else doc[key] = value; } } return doc || null; },
  countDocuments: async (query: any) => docs.filter(doc => matches(doc, query)).length,
  updateOne: async (query: any, patch: any, options: any) => { if (patch.$set?.authorizationFence) { authorizationWrites.push({query,patch,options}); if (!authorizationMatch) return {matchedCount:0}; } const doc = docs.find(doc => matches(doc, query)); if (!doc) return { matchedCount: 0 }; Object.assign(doc, patch.$set); return { matchedCount: 1 }; },
  updateMany: async (query: any, patch: any, options: any) => { authorizationWrites.push({query,patch,options}); if (!authorizationMatch) return {matchedCount:0}; const found = docs.filter(doc => matches(doc, query)); for (const doc of found) Object.assign(doc, patch.$set); return { matchedCount: found.length }; },
  deleteMany: async (query: any) => { docs = docs.filter(doc => !matches(doc, query)); },
  deleteOne: async (query: any) => { const index = docs.findIndex(doc => matches(doc, query)); if (index < 0) return { deletedCount: 0 }; docs.splice(index, 1); return { deletedCount: 1 }; }
};
mock.module(new URL('../mongodb/collections.ts', import.meta.url).href, { namedExports: { getThingsCollection: async () => collection, withMongoTransaction: async (work: any) => work({ inTransaction: () => true }) } });
mock.module(new URL('../storage/accountedThings.ts', import.meta.url).href, { namedExports: {
  insertAccountedThing: (things: any, doc: any, options: any) => things.insertOne(doc, options),
  insertAccountedThings: (things: any, rows: any[], options: any) => things.insertMany(rows, options),
  updateAccountedThing: (things: any, query: any, patch: any, options: any) => things.updateOne(query, patch, options),
  deleteAccountedThing: (things: any, query: any, options: any) => things.deleteOne(query, options),
  deleteAccountedThings: (things: any, query: any, options: any) => things.deleteMany(query, options)
} });
mock.module(new URL('../auth/users.ts', import.meta.url).href, { namedExports: { findUserById: async (id: string) => id === 'missing' ? null : { _id: id } } });
mock.module(new URL('../users/social.ts', import.meta.url).href, { namedExports: { friendIdsOf: async () => new Set(), groupIdsOf: async () => new Set() } });
mock.module(new URL('../things/things.ts', import.meta.url).href, { namedExports: { resolveProfiles: async (ids: string[]) => new Map(ids.map(id => [id, { id }])) } });
const { createGroup, deleteGroup, listGroups, updateGroup, fenceOwnedGroup } = await import('./groups.ts');
beforeEach(() => { docs = []; insertBatchSizes = []; authorizationWrites.length = 0; authorizationMatch = true; });
test('relational groups and member lists remain reachable beyond former caps', async () => {
  const now = new Date();
  docs = Array.from({ length: 70 }, (_, i) => ({ shareId: `group-${i}`, thingtime: ['group'], ownerId: 'owner', crystal: { name: `Group ${i}` }, createdAt: now, updatedAt: now }));
  const members = Array.from({ length: 251 }, (_, i) => `member-${i}`);
  const created = await createGroup('owner', { name: 'Large group', memberIds: members });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.group.memberCount, 251);
  assert.equal(created.group.members.length, 251);
  assert.ok(insertBatchSizes.every(size => size <= 100));
  assert.equal((await listGroups('owner')).groups.length, 71);
  const updated = await updateGroup('owner', created.group.id, { memberIds: members.slice(10).concat('new-member') });
  assert.equal(updated.ok, true);
  if (updated.ok && 'group' in updated) assert.equal(updated.group.memberCount, 242);
  assert.equal((await listGroups('other')).groups.length, 0);
});
test('incremental member deltas cross the old request boundary without duplicate grants', async () => {
  const created = await createGroup('owner', { name: 'Large group' });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const members = Array.from({ length: 2200 }, (_, i) => `member-${String(i).padStart(30, '0')}`);
  for (let offset = 0; offset < members.length; offset += 100) {
    const batch = members.slice(offset, offset + 100);
    const added = await updateGroup('owner', created.group.id, { addMemberIds: batch });
    assert.equal(added.ok, true);
    const replay = await updateGroup('owner', created.group.id, { addMemberIds: batch });
    assert.equal(replay.ok, true);
  }
  assert.equal(docs.filter(doc => matches(doc, { thingtime: 'group-member', ownerId: 'owner' })).length, 2200);
  const removed = await updateGroup('owner', created.group.id, { removeMemberIds: members.slice(0, 200) });
  assert.equal(removed.ok, true);
  assert.equal((await listGroups('owner')).groups[0].memberCount, 2000);
  assert.equal((await updateGroup('other', created.group.id, { addMemberIds: ['member-foreign'] })).ok, false);
  assert.equal((await listGroups('other')).groups.length, 0);
});
test('large membership validation still rejects unknown users and excludes owner', async () => {
  const invalid = await createGroup('owner', { name: 'Group', memberIds: [...Array.from({ length: 150 }, (_, i) => `member-${i}`), 'missing'] });
  assert.equal(invalid.ok, false);
  assert.equal(docs.length, 0);
  const created = await createGroup('owner', { name: 'Group', memberIds: ['owner', 'member', 'member'] });
  assert.equal(created.ok, true);
  if (created.ok) assert.equal(created.group.memberCount, 1);
});


test('owned-group fences touch the exact current root and deny deletion or wrong ownership', async () => {
  docs = [{ _id: 'physical-group', shareId: 'group', thingtime: ['group'], ownerId: 'owner' }];
  const session = { inTransaction: () => true };
  assert.equal(await fenceOwnedGroup('owner', 'group', session, 'token'), true);
  assert.deepEqual(authorizationWrites[0].query, { _id: 'physical-group', shareId: 'group', thingtime: 'group', ownerId: 'owner' });
  assert.equal(authorizationWrites[0].options.session, session);
  assert.match(authorizationWrites[0].patch.$set.authorizationFence, /^token:[a-f0-9-]{36}$/);
  assert.equal(await fenceOwnedGroup('other', 'group', session, 'token'), false);
  authorizationMatch = false;
  assert.equal(await fenceOwnedGroup('owner', 'group', session, 'token'), false);
  docs = [];
  assert.equal(await fenceOwnedGroup('owner', 'group', session, 'token'), false);
  await assert.rejects(fenceOwnedGroup('owner', 'group', {}, 'token'), /active transaction/);
});

const nested = async (name: string, input: any = {}, owner = 'owner') => {
  const created = await createGroup(owner, { name, ...input });
  assert.equal(created.ok, true, created.ok ? '' : created.error);
  return (created as any).group;
};
const groupNamed = async (name: string) => (await listGroups('owner')).groups.find((group) => group.name === name)!;
const rowsOf = (kind: 'user' | 'group') => docs.filter((doc) => matches(doc, { thingtime: 'group-member', 'crystal.memberGroupId': { $exists: kind === 'group' } }));

test('a group inside a group is one relational row, separate from the people list', async () => {
  const inner = await nested('Inner', { memberIds: ['m1', 'm2'] });
  const outer = await nested('Outer', { memberIds: ['m3'], memberGroupIds: [inner.id, inner.id] });
  assert.deepEqual(outer.memberGroups, [{ id: inner.id, name: 'Inner' }]);
  assert.equal(outer.memberCount, 1);
  assert.deepEqual(outer.members.map((member: any) => member.id), ['m3']);
  const [row] = rowsOf('group');
  assert.equal(rowsOf('group').length, 1);
  assert.deepEqual({ ownerId: row.ownerId, targetId: row.targetId, crystal: row.crystal }, { ownerId: 'owner', targetId: inner.id, crystal: { groupId: outer.id, memberGroupId: inner.id } });
  assert.ok(rowsOf('user').every((entry) => !('memberGroupId' in entry.crystal)));

  // Replacing one list leaves the other alone, in both directions.
  await updateGroup('owner', outer.id, { memberIds: [] });
  assert.deepEqual((await groupNamed('Outer')).memberGroups, [{ id: inner.id, name: 'Inner' }]);
  await updateGroup('owner', outer.id, { memberIds: ['m4', 'm5'] });
  await updateGroup('owner', outer.id, { memberGroupIds: [] });
  assert.deepEqual([(await groupNamed('Outer')).memberCount, (await groupNamed('Outer')).memberGroups], [2, []]);

  const change = { addMemberGroupIds: [inner.id] };
  const counts = { ok: true, membership: { id: outer.id, memberCount: 2, memberGroupCount: 1 } };
  assert.deepEqual(await updateGroup('owner', outer.id, change), counts);
  assert.deepEqual(await updateGroup('owner', outer.id, change), counts, 'a replay adds nothing');
  // A user delta naming the inner group's id removes no nested row.
  assert.deepEqual(await updateGroup('owner', outer.id, { removeMemberIds: [inner.id] }), counts);
  assert.deepEqual(await updateGroup('owner', outer.id, { removeMemberGroupIds: [inner.id, 'long-gone'] }), { ok: true, membership: { id: outer.id, memberCount: 2, memberGroupCount: 0 } });
});

test('nesting refuses itself, unknown and foreign groups alike, and mixed changes', async () => {
  const mine = await nested('Mine'), other = await nested('Other');
  const foreign = await nested('Foreign', {}, 'somebody-else');
  const refusal = async (id: string, input: any) => {
    const result = await updateGroup('owner', id, input);
    assert.equal(result.ok, false);
    return result.ok ? '' : `${result.status} ${result.error}`;
  };
  assert.equal(await refusal(mine.id, { addMemberGroupIds: [mine.id] }), '400 A group cannot be a member of itself');
  assert.equal(await refusal(mine.id, { memberGroupIds: [mine.id] }), '400 A group cannot be a member of itself');
  assert.equal(await refusal(mine.id, { addMemberGroupIds: [foreign.id] }), `400 Unknown group id: ${foreign.id}`);
  assert.equal(await refusal(mine.id, { addMemberGroupIds: ['nope'] }), '400 Unknown group id: nope');
  assert.equal(await refusal(mine.id, { memberGroupIds: null }), '400 memberGroupIds must be a list of group ids');
  assert.equal(await refusal(mine.id, { addMemberGroupIds: [other.id], removeMemberGroupIds: [other.id] }), '400 A group cannot be added and removed together');
  for (const mixed of [{ memberIds: [], addMemberGroupIds: [other.id] }, { memberGroupIds: [], addMemberIds: ['m1'] }]) assert.match(await refusal(mine.id, mixed), /^400 Choose/);
  assert.match(await refusal(foreign.id, { addMemberGroupIds: ['nope'] }), /^404/, 'ownership of the edited group is checked first');
  assert.equal((await createGroup('owner', { name: 'New', memberGroupIds: [foreign.id] })).ok, false);
  assert.equal(rowsOf('group').length, 0);
});

test('a nested group deleted during the write is refused, and deletion clears rows on both sides', async () => {
  const inner = await nested('Inner'), outer = await nested('Outer');
  authorizationMatch = false;
  assert.deepEqual(await updateGroup('owner', outer.id, { addMemberGroupIds: [inner.id] }), { ok: false, status: 400, error: `Unknown group id: ${inner.id}` });
  assert.equal(rowsOf('group').length, 0);
  authorizationMatch = true;
  await updateGroup('owner', outer.id, { addMemberGroupIds: [inner.id] });
  await updateGroup('owner', inner.id, { addMemberGroupIds: [outer.id] });
  assert.equal(rowsOf('group').length, 2, 'a cycle may be written');
  assert.equal((await deleteGroup('owner', inner.id)).ok, true);
  assert.equal(rowsOf('group').length, 0);
  assert.deepEqual((await groupNamed('Outer')).memberGroups, []);
});

test('deleting a group that belongs to somebody else answers 404 and removes nothing', async () => {
  const inner = await nested('Inner'), outer = await nested('Outer', { memberGroupIds: [inner.id] });
  const before = structuredClone(docs);
  const result = await deleteGroup('somebody-else', outer.id);
  assert.equal(result.ok === false && result.status, 404);
  assert.deepEqual(docs, before);
});

test('only newly nested groups are held, a hundred at a time, and a refusal writes nothing', async () => {
  const now = new Date();
  const ids = Array.from({ length: 251 }, (_, i) => `inner-${i}`);
  docs = ids.map((shareId) => ({ shareId, thingtime: ['group'], ownerId: 'owner', crystal: { name: shareId }, createdAt: now, updatedAt: now }));
  const outer = await nested('Outer', { memberGroupIds: ids.slice(0, 250) });
  assert.deepEqual(authorizationWrites.map((write) => write.query.shareId.$in.length), [100, 100, 50]);
  assert.ok(authorizationWrites.every((write) => write.query.ownerId === 'owner' && write.options.session.inTransaction()));
  authorizationWrites.length = 0;
  await updateGroup('owner', outer.id, { memberGroupIds: ids });
  assert.deepEqual(authorizationWrites.map((write) => write.query.shareId.$in), [['inner-250']], 'groups already inside are not held again');
  authorizationWrites.length = 0;
  await updateGroup('owner', outer.id, { memberGroupIds: ids.slice(1) });
  assert.equal(authorizationWrites.length, 0, 'a removal holds nothing');
  authorizationMatch = false;
  const before = structuredClone(docs);
  assert.deepEqual(await updateGroup('owner', outer.id, { memberGroupIds: ids, name: 'Refused' }), { ok: false, status: 400, error: 'Unknown group id: inner-0' });
  assert.deepEqual(docs, before);
});
