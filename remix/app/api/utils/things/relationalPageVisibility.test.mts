import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

// A page of records with relational (custom) audiences must cost a constant
// number of database reads, not several per record: production pages of 500
// such records queued thousands of reads behind a 10-connection pool.
let rows: any[] = [], reads: any[] = [], pipelines: any[] = [];
const value = (row: any, key: string) => key.split('.').reduce((v, part) => v?.[part], row);
const equal = (actual: any, expected: any): boolean => expected === null ? actual == null : Array.isArray(actual) ? actual.includes(expected) : actual === expected;
const matches = (row: any, query: any): boolean => Object.entries(query).every(([key, expected]: any) => {
  if (key === '$or') return expected.some((q: any) => matches(row, q));
  const actual = value(row, key);
  if (expected && typeof expected === 'object' && !Array.isArray(expected)) return Object.entries(expected).every(([op, operand]: any) => {
    if (op === '$in') return operand.some((item: any) => equal(actual, item));
    if (op === '$ne') return !equal(actual, operand);
    throw new Error(`Unexpected query operator ${op}`);
  });
  return equal(actual, expected);
});
const cursorOf = (query: any) => {
  const found = () => rows.filter(row => matches(row, query));
  const cursor: any = { project: () => cursor, batchSize: () => cursor, toArray: async () => found(), [Symbol.asyncIterator]: async function* () { yield* found(); } };
  return cursor;
};
const collection = {
  find: (query: any) => { reads.push(query); return cursorOf(query); },
  findOne: async (query: any) => { reads.push(query); return rows.find(row => matches(row, query)) || null; },
  // the URL names of a page of Things; no record here has one
  aggregate: (pipeline: any) => { pipelines.push(pipeline); return { toArray: async () => [] }; }
};
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => collection, getHomeThingsCollection: async () => collection, getUsersCollection: async () => collection, withMongoTransaction: async () => { throw new Error('No writes'); } } });
mock.module('../mongodb/legacyThingLayout', { namedExports: { legacyThingReadsRequired: async () => false } });
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => false } });
const { canViewInherited, batchedThingLookup, toPublicThings } = await import('./things');
const { aclEntryId, legacyAclFence } = await import('./relationalAcl');

const date = new Date('2026-12-17T00:00:00Z');
const baseline = ['tt:user', 'tt:custom'];
const record = (id: string, grantee: string | null) => {
  const doc = { shareId: id, ownerId: 'author', thingtime: ['data'], crystal: {}, schemaVersion: 2, createdAt: date, updatedAt: date,
    acl: legacyAclFence(baseline), aclBaseline: baseline, aclBaselineVersion: 1, aclGeneration: `gen-${id}`, aclRevision: `rev-${id}`, aclEntryCount: grantee ? 1 : 0 };
  const entry = grantee && { shareId: aclEntryId(id, doc.aclGeneration, `tt:user/${grantee}`), thingtime: ['acl-entry'], ownerId: 'author', targetId: id, parentId: id,
    crystal: { family: 'audience', revision: doc.aclGeneration, entry: `tt:user/${grantee}` } };
  return [doc, ...(entry ? [entry] : [])];
};
// a bare request viewer, as routes build it: friends, groups, subspace roles
// and external accounts load lazily on the first relational record
const viewer = () => ({ id: 'reader-id', username: 'reader' });
const verdicts = (docs: any[], as: any) => { const lookup = batchedThingLookup(); return Promise.all(docs.map(doc => canViewInherited(doc, as, lookup))); };

beforeEach(() => { rows = []; reads = []; pipelines = []; });

test('a 500-record page of relational audiences costs constant reads with unchanged verdicts', async () => {
  for (let i = 0; i < 500; i += 1) rows.push(...record(`granted-${i}`, 'reader'));
  const docs = rows.filter(row => row.thingtime[0] === 'data');
  const result = await verdicts(docs, viewer());
  assert.equal(result.filter(Boolean).length, 500);
  // 4 viewer enrichment reads + 1 external-account read + a few chunked ACL
  // point lookups and root re-reads. Before batching this was 7 per record.
  assert.ok(reads.length <= 20, `expected constant reads, got ${reads.length}`);
});

test('records without a grant for this viewer stay hidden inside a batched page', async () => {
  rows.push(...record('granted', 'reader'), ...record('other', 'someone-else'), ...record('none', null));
  const docs = rows.filter(row => row.thingtime[0] === 'data');
  assert.deepEqual(await verdicts(docs, viewer()), [true, false, false]);
  // a stale proof never survives: a changed root revision denies after re-reading
  const stale = { ...docs[0], aclRevision: 'rev-old' };
  assert.deepEqual(await verdicts([stale], viewer()), [false]);
});

test('the public projection reads a page of relational ACLs by target id, never one $or branch per record', async () => {
  for (let i = 0; i < 500; i += 1) rows.push(...record(`granted-${i}`, 'reader'));
  const docs = rows.filter(row => row.thingtime[0] === 'data');
  const things = await toPublicThings(docs, viewer());
  assert.deepEqual(things[0].acl, ['tt:user', 'tt:custom', 'tt:user/reader']);
  const aclReads = reads.filter(query => query.thingtime === 'acl-entry');
  assert.equal(aclReads.some(query => query.$or), false);
  assert.ok(aclReads.length <= 2, `expected chunked target reads, got ${aclReads.length}`);
  assert.equal(pipelines.length, 1, 'one read for the URL names of the whole page');
  assert.deepEqual(pipelines[0][0], { $match: { shareId: { $in: docs.map(doc => doc.shareId) } } });
});

test('a later page on the same viewer object reads the viewer memberships again', async () => {
  rows.push(...record('granted', 'reader'));
  const docs = rows.filter(row => row.thingtime[0] === 'data');
  const same = viewer();
  assert.deepEqual(await verdicts(docs, same), [true]);
  const first = reads.length;
  assert.deepEqual(await verdicts(docs, same), [true]);
  // only loads still in flight are shared: friends, groups, group members and
  // subspace roles are four fresh reads, so a revoked membership cannot linger
  assert.ok(reads.length >= first + 4, `expected fresh membership reads, got ${reads.length - first}`);
});
