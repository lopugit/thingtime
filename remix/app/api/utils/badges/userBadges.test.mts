import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

// The real audience evaluator (things.ts) and the real route run here; only
// storage, the session lookup and the rate limiter are replaced.
let content: any[] = [], home: any[] = [], reads: Array<{ plane: string; query: any }> = [];
let session: any = null;

const value = (row: any, key: string) => key.split('.').reduce((v, part) => v?.[part], row);
const same = (a: any, b: any) => (Buffer.isBuffer(a?.buffer) ? !!b?.buffer && Buffer.compare(a.buffer, b.buffer) === 0 : a === b);
const equal = (actual: any, expected: any): boolean =>
  expected === null ? actual == null : Array.isArray(actual) ? actual.some((item) => same(item, expected)) : same(actual, expected);
const matches = (row: any, query: any): boolean => Object.entries(query).every(([key, expected]: any) => {
  if (key === '$or') return expected.some((q: any) => matches(row, q));
  const actual = value(row, key);
  if (expected && Object.getPrototypeOf(expected) === Object.prototype) return Object.entries(expected).every(([op, operand]: any) => {
    if (op === '$in') return operand.some((item: any) => equal(actual, item));
    if (op === '$ne') return !equal(actual, operand);
    if (op === '$gt') return actual > operand;
    if (op === '$exists') return (actual !== undefined) === operand;
    throw new Error(`Unexpected query operator ${op}`);
  });
  return equal(actual, expected);
});
const collection = (plane: string, rows: () => any[]) => ({
  find: (query: any) => {
    reads.push({ plane, query });
    let found = rows().filter((row) => matches(row, query));
    const cursor: any = {
      project: () => cursor, batchSize: () => cursor, limit: () => cursor,
      async *[Symbol.asyncIterator]() { yield* found; },
      sort: (order: Record<string, number>) => {
        found = [...found].sort((a, b) => Object.keys(order).reduce((r, key) => r || (value(a, key) < value(b, key) ? -1 : value(a, key) > value(b, key) ? 1 : 0), 0));
        return cursor;
      },
      toArray: async () => found
    };
    return cursor;
  },
  distinct: async (key: string, query: any) => [...new Set(rows().filter((row) => matches(row, query)).map((row) => value(row, key)))],
  findOne: async (query: any) => rows().find((row) => matches(row, query)) || null,
  insertOne: async (doc: any) => {
    if (rows().some((row) => row.uniqueKeys?.some((key: any) => equal(doc.uniqueKeys, key)))) throw Object.assign(new Error('duplicate'), { code: 11000 });
    rows().push(doc);
  },
  updateOne: async (query: any, update: any) => {
    const row = rows().find((entry) => matches(entry, query));
    if (row) for (const [key, next] of Object.entries(update.$set)) {
      const path = key.split('.'), last = path.pop()!;
      path.reduce((v, part) => v[part], row)[last] = next;
    }
    return { matchedCount: row ? 1 : 0 };
  },
  deleteOne: async (query: any) => {
    const index = rows().findIndex((row) => matches(row, query));
    if (index >= 0) rows().splice(index, 1);
    return { deletedCount: index >= 0 ? 1 : 0 };
  }
});
const contentPlane = collection('content', () => content), homePlane = collection('home', () => home), empty = collection('users', () => []);
mock.module('../mongodb/collections', { namedExports: {
  getThingsCollection: async () => contentPlane, getHomeThingsCollection: async () => homePlane, getUsersCollection: async () => empty,
  ensureThingAclWriteFence: async () => {}, withMongoTransaction: async () => { throw new Error('No transactions'); }
} });
mock.module('../mongodb/legacyThingLayout', { namedExports: { legacyThingReadsRequired: async () => false } });
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => false } });
mock.module('../auth/getCurrentUser', { namedExports: { getCurrentUser: async () => session } });
mock.module('../rateLimit/enforce', { namedExports: { enforceRateLimit: async () => ({ allowed: true }), rateLimitedResponseInit: () => ({ status: 429 }) } });

const { assignUserBadge, listBadgesForUsers, unassignUserBadge } = await import('./userBadges');
const { action, loader } = await import('../../../routes/api/v1/users/badges/_badges');
const { getThing } = await import('../things/things');

const date = new Date('2026-12-01T00:00:00Z');
const thing = (shareId: string, crystal: any, over: any = {}) => ({
  shareId, ownerId: 'author', thingtime: ['data'], acl: ['tt:all'], schemaVersion: 2, crystal, createdAt: date, updatedAt: date, ...over
});
const component = (shareId: string, over: any = {}) =>
  thing(shareId, { name: 'Synthetic', args: [{ name: 'label', type: 'text', default: 'x' }], render: { tag: 'span', children: ['{label}'] }, source: 'never projected' }, { thingtime: ['component'], ...over });
const admin = { id: 'admin', username: 'admin' };
const ana = { id: 'ana', username: 'ana', isAdmin: false };
const bob = { id: 'bob', username: 'bob', isAdmin: false };
const assign = async (badgeId: string, userId = 'ana') => {
  const result = await assignUserBadge({ admin, userId, badgeId });
  if (result.ok === false) assert.fail(result.error);
  return result;
};
const badgeRows = () => home.filter((row) => row.thingtime.includes('user-badge'));
const get = async (query: string, as: any = null) => {
  session = as;
  const response = await loader({ request: new Request(`https://badges.test/api/v1/users/badges?${query}`) });
  return { response, body: await response.json() as any };
};
const post = async (body: unknown, as: any = null) => {
  session = as;
  const response = await action({ request: new Request('https://badges.test/api/v1/users/badges', { method: 'POST', body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};

beforeEach(() => {
  session = null; reads = [];
  home = ['ana', 'bob', 'admin'].map((id) => thing(id, { username: id }, { thingtime: ['user'], ownerId: id }));
  content = [
    thing('account', { renderComponent: { id: 'drawing' } }, { thingtime: ['user'] }),
    component('drawing'),
    thing('badge', { name: 'Test badge', description: 'For tests', label: 'T', renderComponent: { id: 'drawing' } })
  ];
});

test('assigning writes one protected row and repeats return it', async () => {
  const first = await assign('badge');
  assert.deepEqual({ ...first, assignment: { ...first.assignment, id: null } },
    { ok: true, created: true, warnings: [], assignment: { id: null, userId: 'ana', badgeId: 'badge', hidden: false } });
  const again = await assignUserBadge({ admin, username: 'ana', badgeId: 'badge' });
  assert.ok(again.ok);
  assert.equal(again.created, false);
  assert.equal(again.assignment.id, first.assignment.id);
  assert.equal(badgeRows().length, 1);
  const [row] = badgeRows();
  assert.deepEqual([row.thingtime, row.ownerId, row.targetId, row.acl], [['user-badge'], 'admin', 'ana', ['tt:user']]);
  assert.equal(content.some((row) => row.thingtime.includes('user-badge')), false, 'assignments never enter the selected content plane');
});

test('a list carries everything needed to draw a referenced badge and answers every asked user', async () => {
  const { assignment } = await assign('badge');
  const { response, body } = await get('userIds=ana,bob,ana');
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(body.users, { ana: [{ id: assignment.id, badgeId: 'badge' }], bob: [] });
  assert.deepEqual(body.badges.badge, {
    id: 'badge', name: 'Test badge', description: 'For tests',
    thing: { name: 'Test badge', description: 'For tests', label: 'T' },
    component: { name: 'Synthetic', args: content.find((row) => row.shareId === 'drawing').crystal.args, render: { tag: 'span', children: ['{label}'] } }
  });
});

test('embedded definitions and Component Things both draw; anything else is refused', async () => {
  content.push(
    thing('embedded', { title: 'Inline', renderComponent: { render: { tag: 'b', children: ['{title}'] }, savedArgs: { a: 1 } } }),
    thing('plain', { name: 'No renderer' }),
    thing('broken', { renderComponent: { id: 'missing' } }),
    thing('null-renderer', { name: 'n', render: { tag: 'i' }, renderComponent: null }, { thingtime: ['component'] })
  );
  await assign('embedded');
  await assign('drawing');
  const { body } = await get('userIds=ana');
  assert.deepEqual(body.badges.embedded.component, { render: { tag: 'b', children: ['{title}'] }, savedArgs: { a: 1 } });
  assert.deepEqual(body.badges.embedded.thing, { title: 'Inline' });
  assert.equal(body.badges.embedded.name, 'Inline');
  assert.deepEqual(body.badges.drawing.thing, {}, 'a Component draws with its own defaults');
  assert.equal('source' in body.badges.drawing.component, false);
  for (const badgeId of ['plain', 'broken', 'null-renderer']) {
    const refused = await assignUserBadge({ admin, userId: 'ana', badgeId });
    assert.equal(refused.ok === false && refused.status, 400, badgeId);
  }
  for (const input of [{ userId: 'ana', badgeId: 'nowhere' }, { userId: 'ana', badgeId: 'account' }, { userId: 'nobody', badgeId: 'badge' }]) {
    const refused = await assignUserBadge({ admin, ...input });
    assert.equal(refused.ok === false && refused.status, 404);
  }
});

test('private and unlisted badges or Components are never disclosed by an assignment', async () => {
  content.push(
    thing('private', { name: 'P', renderComponent: { id: 'drawing' } }, { acl: ['tt:user'], ownerId: 'admin' }),
    thing('unlisted', { name: 'U', renderComponent: { id: 'drawing' } }, { acl: ['tt:hidden', 'tt:user'], ownerId: 'admin', linkKey: 'k' }),
    component('unlisted-drawing', { acl: ['tt:hidden', 'tt:user'], ownerId: 'admin', linkKey: 'k' }),
    thing('half', { name: 'H', renderComponent: { id: 'unlisted-drawing' } }),
    thing('held-by-app', { name: 'A', renderComponent: { id: 'drawing' } }, { appId: 'app' })
  );
  for (const id of ['private', 'unlisted']) assert.match((await assign(id)).warnings.join(), /badge Thing is not public/);
  assert.match((await assign('half')).warnings.join(), /Component that draws this badge is not public/);
  for (const viewer of [null, ana]) {
    const { body } = await get('userIds=ana&includeHidden=1', viewer);
    assert.deepEqual(body, { ok: true, users: { ana: [] }, badges: {} });
  }
  const { body } = await get('userIds=ana', { ...admin, isAdmin: true });
  assert.deepEqual(Object.keys(body.badges).sort(), ['half', 'private', 'unlisted'], 'the owner still sees their own');
  // Another person's unlisted Thing cannot be assigned by guessing its id.
  content.push(thing('foreign', { renderComponent: { id: 'drawing' } }, { acl: ['tt:hidden', 'tt:user'], linkKey: 'k' }));
  for (const badgeId of ['foreign', 'held-by-app']) {
    const refused = await assignUserBadge({ admin, userId: 'ana', badgeId });
    assert.equal(refused.ok === false && refused.status, 404, badgeId);
  }
});

test('only the recipient hides a badge, and only they or an admin can list it afterwards', async () => {
  const { assignment } = await assign('badge');
  const hide = { action: 'visibility', id: assignment.id, hidden: true };
  assert.equal((await post(hide)).status, 401);
  assert.equal((await post(hide, bob)).status, 403);
  assert.equal((await post(hide, { ...admin, isAdmin: true })).status, 403);
  assert.equal((await post({ ...hide, hidden: 'yes' }, ana)).status, 400);
  assert.equal((await post({ ...hide, id: 'missing' }, ana)).status, 404);
  assert.deepEqual((await post(hide, ana)).body, { ok: true, assignment: { ...assignment, hidden: true } });

  const none = { ok: true, users: { ana: [] }, badges: {} };
  assert.deepEqual((await get('userIds=ana&includeHidden=1')).body, none);
  assert.deepEqual((await get('userIds=ana&includeHidden=1', bob)).body, none);
  assert.deepEqual((await get('userIds=ana', ana)).body, none);
  for (const viewer of [ana, { ...admin, isAdmin: true }]) {
    const { body } = await get('userIds=ana&includeHidden=1', viewer);
    assert.deepEqual(body.users.ana, [{ id: assignment.id, badgeId: 'badge', hidden: true }]);
    assert.ok(body.badges.badge);
  }
  await post({ ...hide, hidden: false }, ana);
  assert.equal((await get('userIds=ana')).body.users.ana.length, 1);
});

test('assign and unassign need an admin session, and unknown actions are refused', async () => {
  const body = { action: 'assign', userId: 'ana', badgeId: 'badge' };
  assert.equal((await post(body)).status, 401);
  assert.equal((await post(body, ana)).status, 403);
  assert.equal((await post({ ...body, action: 'unassign' }, ana)).status, 403);
  assert.equal(badgeRows().length, 0);
  const root = { ...admin, isAdmin: true };
  assert.equal((await post({ action: 'toString' }, root)).status, 400);
  assert.equal((await post(body, root)).body.created, true);
  assert.deepEqual((await post({ ...body, action: 'unassign' }, root)).body, { ok: true, removed: true });
  const { assignment } = await assign('badge');
  assert.deepEqual(await unassignUserBadge({ id: assignment.id }), { ok: true, removed: true });
  assert.deepEqual(await unassignUserBadge({ id: assignment.id }), { ok: true, removed: false });
  assert.equal((await unassignUserBadge({})).ok, false);
});

test('an admin lists their own badges and assigned ones; nobody else can', async () => {
  const root = { ...admin, isAdmin: true };
  const mine = (id: string, crystal: any, over: any = {}) => content.push(thing(id, crystal, { ownerId: 'admin', acl: ['tt:user'], ...over }));
  mine('mine', { name: 'Mine', description: 'Early helper', label: 'LBL', renderComponent: { id: 'drawing' } });
  mine('mine-plain', { name: 'No renderer' });
  mine('mine-broken', { name: 'Broken', renderComponent: { id: 'missing' } });
  mine('mine-in-app', { name: 'App', renderComponent: { id: 'drawing' } }, { appId: 'app' });
  content.push(
    component('foreign-drawing', { acl: ['tt:user'] }),
    thing('foreign', { name: 'Foreign', renderComponent: { id: 'drawing' } }),
    thing('foreign-private', { name: 'Secret', renderComponent: { id: 'drawing' } }, { acl: ['tt:user'] })
  );
  mine('mine-undrawable', { name: 'Undrawable', renderComponent: { id: 'foreign-drawing' } });
  await assign('badge'); await assign('badge', 'bob'); await assign('mine');
  home.push({ shareId: 'old-row', thingtime: ['user-badge'], targetId: 'ana', crystal: { userId: 'ana', badgeId: 'foreign-private', hidden: false }, createdAt: date });

  const { response, body } = await get('candidates=1', root);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual([Object.keys(body), body.badges.map((entry: any) => entry.id), body.nextCursor], [['ok', 'badges', 'nextCursor'], ['badge', 'mine'], null]);
  assert.deepEqual(body.badges[0], (await get('userIds=ana', root)).body.badges.badge, 'the same definition the list returns');

  for (const [q, ids] of [['MINE', ['mine']], ['early HELP', ['mine']], ['lbl', ['mine']], ['for tests', ['badge']], ['  ', ['badge', 'mine']], ['.*', []]] as const) {
    assert.deepEqual((await get(`candidates=1&q=${encodeURIComponent(q)}`, root)).body.badges.map((entry: any) => entry.id), ids, q);
  }

  reads = [];
  for (const [viewer, status] of [[null, 401], [ana, 403]] as const) {
    const refused = await get('candidates=1', viewer);
    assert.deepEqual([refused.response.status, refused.body.ok, 'badges' in refused.body], [status, false, false]);
  }
  assert.equal(reads.length, 0, 'a refusal reads nothing');
});

test('candidates page through every badge once, searched or not', async () => {
  const root = { ...admin, isAdmin: true };
  for (let index = 100; index < 160; index += 1) {
    content.push(thing(`own-${index}`, { name: index % 3 ? 'Odd' : 'Third', renderComponent: { id: index === 130 ? 'missing' : 'drawing' } }, { ownerId: 'admin' }));
  }
  const all = async (query: string) => {
    const pages: string[][] = [];
    for (let cursor: string | null = ''; cursor !== null; ) {
      const { body } = await get(`candidates=1${query}&cursor=${cursor}`, root);
      pages.push(body.badges.map((entry: any) => entry.id));
      cursor = body.nextCursor;
    }
    return pages;
  };
  const drawable = Array.from({ length: 60 }, (_, index) => index + 100).filter((index) => index !== 130);
  const pages = await all('');
  assert.deepEqual(pages.map((page) => page.length), [20, 20, 19]);
  assert.deepEqual(pages.flat(), drawable.map((index) => `own-${index}`));
  // Exactly one full page of matches ends without an empty extra page.
  const thirds = drawable.filter((index) => index % 3 === 0).map((index) => `own-${index}`);
  assert.deepEqual(await all('&q=third'), [thirds]);
  assert.equal(thirds.length, 20);
  assert.equal((await get('candidates=1&cursor=%24ne', root)).response.status, 400);
});

test('malformed ids are ignored and never reach a query', async () => {
  const { body } = await get(`userIds=ana,,$ne,a.b,has%20space,${'x'.repeat(129)}`);
  assert.deepEqual(body.users, { ana: [] });
  assert.deepEqual((await get('userIds=')).body, { ok: true, users: {}, badges: {} });
  assert.deepEqual((await listBadgesForUsers({ viewer: null, userIds: [null, {}, 4, '__proto__'] })).users, Object.fromEntries([['__proto__', []]]));
});

test('large id lists are chunked with a constant number of reads and stable order', async () => {
  const ids = Array.from({ length: 1200 }, (_, index) => `user-${index}`);
  for (let index = 0; index < 600; index += 1) content.push(thing(`badge-${index}`, { name: `B${index}`, renderComponent: { id: 'drawing' } }));
  const row = (id: string, userId: string, badgeId: string, day: number) => home.push({ shareId: id, thingtime: ['user-badge'], targetId: userId,
    crystal: { userId, badgeId, hidden: false }, createdAt: new Date(2026, 0, day) });
  ids.forEach((id, index) => row(`row-${index}`, id, `badge-${index % 600}`, 5));
  row('later', 'user-0', 'badge-1', 9); row('a-tie', 'user-0', 'badge-2', 5); row('first', 'user-0', 'badge-3', 1);
  reads = [];
  const result = await listBadgesForUsers({ viewer: null, userIds: ids });
  assert.equal(Object.keys(result.users).length, 1200);
  assert.equal(Object.keys(result.badges).length, 600);
  assert.deepEqual(result.users['user-0'].map((entry) => entry.id), ['first', 'a-tie', 'row-0', 'later']);
  assert.ok(reads.every(({ query }) => (query.targetId || query.shareId).$in.length <= 500));
  assert.deepEqual([reads.filter((read) => read.plane === 'home').length, reads.filter((read) => read.plane === 'content').length], [3, 3]);
});

test('assignment rows are unreachable through generic exact reads, even for their owner', async () => {
  await assign('badge');
  const [row] = badgeRows();
  content.push(row);
  const direct = await getThing(admin, row.shareId);
  assert.equal(direct.ok === false && direct.status, 404);
});
