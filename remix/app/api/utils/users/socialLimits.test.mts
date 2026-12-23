import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let following = false;
let friend: any = null;
let notifications = 0;
let rows: any[] = [];
let groupRoots: any[] = [];
let memberships: any[] = [];
let queries = 0, walks = 0;
let tooLarge = (_ids: string[]) => false;
const collection = {
  collectionName: 'things_physical',
  // What the server does with this $graphLookup: follow every matching row once, checking no owner.
  aggregate: (stages: any[]) => {
    queries += 1; walks += 1;
    const lookup = stages.find((stage) => stage.$graphLookup).$graphLookup;
    assert.equal(lookup.from, 'things_physical');
    assert.deepEqual([lookup.connectFromField, lookup.connectToField], ['crystal.groupId', 'targetId']);
    assert.deepEqual(lookup.restrictSearchWithMatch, { thingtime: 'group-member', 'crystal.memberGroupId': { $exists: true } });
    if (tooLarge(lookup.startWith.$literal)) return { toArray: async () => { throw Object.assign(new Error('private detail'), { codeName: 'ExceededMemoryLimit' }); } };
    const found = new Set<any>(), seen = new Set<string>();
    let frontier: string[] = groupRoots.some((row) => row.shareId === stages[0].$match.shareId) ? lookup.startWith.$literal : [];
    while (frontier.length) {
      const level = frontier, next = memberships.filter((row) => row.crystal.memberGroupId !== undefined && level.includes(row.targetId) && !found.has(row));
      level.forEach((id) => seen.add(id));
      next.forEach((row) => found.add(row));
      frontier = next.map((row) => row.crystal.groupId).filter((id) => !seen.has(id));
    }
    // Any order, so the resolver cannot lean on it.
    return { toArray: async () => [...found].reverse() };
  },
  countDocuments: async () => 10001,
  findOne: async () => friend,
  insertOne: async (doc: any) => { friend = { ...doc, _id: 'relationship' }; },
  find: (query: any) => {
    queries += 1;
    const selected = query.thingtime === 'group' ? groupRoots.filter(row => query.ownerId ? row.ownerId === query.ownerId : query.shareId.$in.includes(row.shareId)) : query.thingtime === 'group-member' ? memberships.filter(row => row.targetId === query.targetId) : rows;
    const cursor = { project: () => cursor, batchSize: () => cursor, toArray: async () => selected };
    return cursor;
  }
};
mock.module(new URL('../mongodb/collections.ts', import.meta.url).href, {
  namedExports: { getHomeThingsCollection: async () => collection, getUsersCollection: async () => collection }
});
mock.module(new URL('../auth/users.ts', import.meta.url).href, {
  namedExports: { findUserById: async () => null, findUserByUsername: async () => null }
});
mock.module(new URL('../messenger/follows.ts', import.meta.url).href, {
  namedExports: {
    isFollowing: async () => following,
    toggleFollow: async (_viewer: string, input: { follow: boolean }) => {
      const created = !following && input.follow;
      following = input.follow;
      return { ok: true, following, created };
    }
  }
});
mock.module(new URL('../mongodb/relationshipLookup.ts', import.meta.url).href, {
  namedExports: { relationshipLookupFilter: async () => ({}) }
});
mock.module(new URL('../notifications/notifications.ts', import.meta.url).href, {
  namedExports: { emitNotification: async () => { notifications += 1; } }
});
const { setFollow, friendAction, friendIdsOf, groupIdsOf } = await import('./social.ts');
beforeEach(() => { following = false; friend = null; notifications = 0; rows = []; groupRoots=[]; memberships=[]; queries = walks = 0; tooLarge = () => false; });

test('large relational social graphs accept another follow or friendship without duplicate notices', async () => {
  const viewer = { id: 'viewer', username: 'viewer' }, target = { _id: 'target', username: 'target' };
  assert.deepEqual(await setFollow(viewer, target, true), { ok: true, following: true, followerCount: 10001 });
  assert.equal((await setFollow(viewer, target, true)).ok, true);
  assert.equal(notifications, 1);
  assert.deepEqual(await friendAction(viewer, target, 'request'), { ok: true, friendState: 'pending-outgoing' });
  assert.equal(friend.ownerId, 'viewer');
  assert.equal(friend.targetId, 'target');
  assert.deepEqual(await friendAction(viewer, target, 'request'), { ok: true, friendState: 'pending-outgoing' });
  assert.equal(notifications, 2);
  assert.equal((await setFollow(viewer, { _id: 'viewer' }, true)).ok, false);
  assert.equal((await friendAction(viewer, target, 'invented')).ok, false);
});

test('authorization preload preserves memberships beyond the former 2000 boundary', async () => {
  rows = Array.from({ length: 2105 }, (_, i) => ({ ownerId: 'viewer', targetId: `friend-${i}`, crystal: { groupId: `group-${i}` } }));
  groupRoots=rows.map((row,i)=>({shareId:`group-${i}`,ownerId:'group-owner'}));
  memberships=rows.map(row=>({targetId:'viewer',ownerId:'group-owner',crystal:row.crystal}));
  const friends = await friendIdsOf('viewer'), groups = await groupIdsOf('viewer');
  assert.equal(friends.size, 2105);
  assert.equal(groups.size, 2105);
  assert(friends.has('friend-2104'));
  assert(groups.has('group-2104'));
});


test('group owners are implicit members; unrelated audiences and revoked/deleted groups stay excluded', async () => {
  groupRoots=[{shareId:'owned',ownerId:'viewer'},{shareId:'joined',ownerId:'other'},{shareId:'unrelated',ownerId:'other'},{shareId:'wrong-owner',ownerId:'other'}];
  memberships=[{targetId:'viewer',ownerId:'other',crystal:{groupId:'joined'}},{targetId:'someone-else',ownerId:'other',crystal:{groupId:'unrelated'}},{targetId:'viewer',ownerId:'former-owner',crystal:{groupId:'wrong-owner'}},{targetId:'viewer',ownerId:'other',crystal:{groupId:'deleted'}}];
  assert.deepEqual([...await groupIdsOf('viewer')].sort(),['joined','owned']);
  memberships=memberships.filter(row=>row.crystal.groupId!=='joined');
  assert.deepEqual([...await groupIdsOf('viewer')],['owned']);
  groupRoots=groupRoots.filter(root=>root.shareId!=='owned');
  assert.equal((await groupIdsOf('viewer')).size,0);
});

const joined = (groupId: string, ownerId = 'owner') => ({ targetId: 'viewer', ownerId, crystal: { groupId } });
const inside = (inner: string, outer: string, ownerId = 'owner') => ({ targetId: inner, ownerId, crystal: { groupId: outer, memberGroupId: inner } });
const resolved = async () => [...await groupIdsOf('viewer')].sort();

test('people in an inner group belong to every group above it, and lose it at the first missing link', async () => {
  groupRoots = ['a', 'b', 'c', 'beside'].map((shareId) => ({ shareId, ownerId: 'owner' }));
  memberships = [joined('a'), inside('a', 'b'), inside('b', 'c'), inside('beside', 'c')];
  assert.deepEqual(await resolved(), ['a', 'b', 'c'], 'membership goes up only, never sideways or down');
  const all = memberships, roots = groupRoots;
  memberships = all.filter((row) => row.targetId !== 'viewer');
  assert.deepEqual(await resolved(), []);
  memberships = all.filter((row) => row.targetId !== 'b');
  assert.deepEqual(await resolved(), ['a', 'b']);
  memberships = all;
  groupRoots = roots.filter((root) => root.shareId !== 'b');
  assert.deepEqual(await resolved(), ['a'], 'a deleted group in the middle confers nothing');
  groupRoots = roots.filter((root) => root.shareId !== 'a');
  assert.deepEqual(await resolved(), [], 'a deleted inner group confers nothing');
});

test('nested groups never cross owners, and malformed rows are ignored', async () => {
  groupRoots = [{ shareId: 'a', ownerId: 'owner' }, { shareId: 'theirs', ownerId: 'thief' }, { shareId: 'b', ownerId: 'owner' }];
  memberships = [joined('a'),
    inside('a', 'theirs', 'thief'), inside('a', 'theirs', 'owner'), // foreign outer, whoever the row says owns it
    inside('a', 'b', 'thief'), // a row from another owner
    { targetId: 'a', ownerId: 'owner', crystal: { groupId: 'b', memberGroupId: 'other' } },
    { targetId: 'a', ownerId: 'owner', crystal: { memberGroupId: 'a' } }];
  assert.deepEqual(await resolved(), ['a']);
});

test('cycles end, and nesting costs nothing to a viewer who joined no group', async () => {
  groupRoots = [{ shareId: 'a', ownerId: 'owner' }, { shareId: 'b', ownerId: 'owner' }, { shareId: 'mine', ownerId: 'viewer' }];
  memberships = [joined('a'), inside('a', 'b'), inside('b', 'a'), inside('a', 'a')];
  assert.deepEqual(await resolved(), ['a', 'b', 'mine']);
  assert.equal(walks, 1);
  queries = walks = 0;
  memberships = memberships.slice(1);
  assert.deepEqual(await resolved(), ['mine']);
  assert.deepEqual([queries, walks], [2, 0]);
});

test('the depth somebody else chose adds no queries, and a broken link hides everything above it', async () => {
  const cost = async (depth: number) => {
    const ids = Array.from({ length: depth }, (_, n) => `g${String(n).padStart(3, '0')}`);
    groupRoots = ids.map((shareId) => ({ shareId, ownerId: 'owner' }));
    memberships = [joined(ids[0]), ...ids.slice(1).map((id, n) => inside(ids[n], id))];
    queries = 0;
    assert.deepEqual(await resolved(), ids);
    return queries;
  };
  assert.deepEqual([await cost(2), await cost(50)], [5, 5]);
  groupRoots[20].ownerId = 'thief';
  assert.equal((await resolved()).length, 20, 'a foreign group in the middle');
  groupRoots.splice(20, 1);
  assert.equal((await resolved()).length, 20, 'a deleted group in the middle');
});

test('a chain too large to walk costs only its own owner the nested groups', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  groupRoots = [...['a1', 'a2', 'a3'].map((shareId) => ({ shareId, ownerId: 'A' })), ...['b1', 'b2', 'b3'].map((shareId) => ({ shareId, ownerId: 'B' })), { shareId: 'mine', ownerId: 'viewer' }];
  memberships = [joined('a1', 'A'), joined('b1', 'B'), joined('a3', 'A'), inside('a1', 'a2', 'A'), inside('b1', 'b2', 'B'), inside('b2', 'b3', 'B')];
  const normal = await resolved();
  assert.deepEqual(normal, ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'mine']);
  assert.deepEqual([walks, warn.mock.callCount()], [1, 0]);

  walks = 0;
  tooLarge = (ids) => ids.includes('a1') && ids.includes('b1');
  assert.deepEqual(await resolved(), normal, 'one lookup per owner finds the same groups');
  assert.deepEqual([walks, warn.mock.callCount()], [3, 1]);

  tooLarge = (ids) => ids.includes('a1');
  assert.deepEqual(await resolved(), ['a1', 'a3', 'b1', 'b2', 'b3', 'mine'], 'A keeps its direct groups only');
  tooLarge = () => true;
  assert.deepEqual(await resolved(), ['a1', 'a3', 'b1', 'mine'], 'the request still succeeds');
  assert.equal(warn.mock.callCount(), 3, 'one line per resolve');
  assert.doesNotMatch(JSON.stringify(warn.mock.calls.map((entry) => entry.arguments)), /a1|b1|private/);
});
