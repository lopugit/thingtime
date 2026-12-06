import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareTokenReadGrants, replaceRelationalAcl, tokenReadFenceBlocks, tokenReadFenceOf, tokenReadProven } from './relationalAcl';
import type { ThingDoc } from './things';

// In-memory stand-in for the things collection: grant rows are written by the
// real replaceRelationalAcl writer, so the ids the fence looks up are exactly
// the ids production writes.
const store = () => {
  const rows: any[] = [];
  const queries: any[] = [];
  const matches = (row: any, query: any) => Object.entries(query).every(([key, value]: [string, any]) => {
    const actual = key.split('.').reduce((current: any, part) => current?.[part], row);
    if (value && typeof value === 'object' && '$in' in value) return value.$in.includes(actual);
    if (value && typeof value === 'object' && '$ne' in value) return actual !== value.$ne;
    if (value && typeof value === 'object' && '$exists' in value) return (actual !== undefined) === value.$exists;
    if (value && typeof value === 'object' && '$or' in value) return true;
    return Array.isArray(actual) ? actual.includes(value) : actual === value;
  });
  return {
    rows,
    queries,
    collection: {
      async deleteMany(filter: any) { for (let i = rows.length - 1; i >= 0; i--) if (rows[i].targetId === filter.targetId && rows[i].ownerId === filter.ownerId && rows[i].crystal.family === 'token') rows.splice(i, 1); },
      async insertMany(values: any[]) { rows.push(...values); },
      find(query: any) {
        queries.push(query);
        const { $or: _ignored, ...rest } = query;
        const found = rows.filter(row => matches(row, rest));
        return { async *[Symbol.asyncIterator]() { yield* found; } };
      }
    }
  };
};

const thing = (shareId: string, patch: Partial<ThingDoc> = {}): ThingDoc =>
  ({ shareId, ownerId: 'owner', acl: ['tt:user'], thingtime: ['data'], crystal: {}, createdAt: new Date(), updatedAt: new Date(), ...patch }) as ThingDoc;
const fenced = (tokenId = 't1') => ({ pat: { tokenId, sandboxReads: true } });

test('only sandboxReads tokens are read-fenced', () => {
  assert.equal(tokenReadFenceOf(null), null);
  assert.equal(tokenReadFenceOf({ pat: null }), null);
  assert.equal(tokenReadFenceOf({ pat: { tokenId: 't1' } }), null);
  assert.equal(tokenReadFenceOf({ pat: { tokenId: 't1', sandboxReads: false } }), null);
  assert.equal(tokenReadFenceOf(fenced()), 't1');
  // Sessions and unfenced tokens never pay for or depend on a proof.
  assert.equal(tokenReadFenceBlocks({ pat: { tokenId: 't1' } }, thing('a')), false);
});

test('a fenced token reads only things carrying its grant, proven in one batched lookup', async () => {
  const s = store();
  const granted = thing('granted');
  const other = thing('other');
  const someoneElse = thing('someone-else');
  await replaceRelationalAcl(s.collection, granted, ['tt:token/t1'], {}, 'token');
  await replaceRelationalAcl(s.collection, other, ['tt:token/t2'], {}, 'token');
  // no token grants at all on someoneElse
  const docs = [granted, other, someoneElse];
  // Fail closed before preparation.
  for (const doc of docs) assert.equal(tokenReadFenceBlocks(fenced(), doc), true, doc.shareId);
  await prepareTokenReadGrants(s.collection, docs, fenced());
  assert.equal(s.queries.length, 1, 'one query for the whole page');
  assert.equal(tokenReadFenceBlocks(fenced(), granted), false);
  assert.equal(tokenReadFenceBlocks(fenced(), other), true);
  assert.equal(tokenReadFenceBlocks(fenced(), someoneElse), true);
  // A proof is bound to its token: another fenced token is still blocked.
  assert.equal(tokenReadProven(granted, 't2'), false);
});

test('a proof expires with the grant generation it was made for', async () => {
  const s = store();
  const doc = thing('doc');
  await replaceRelationalAcl(s.collection, doc, ['tt:token/t1'], {}, 'token');
  await prepareTokenReadGrants(s.collection, [doc], fenced());
  assert.equal(tokenReadProven(doc, 't1'), true);
  // The owner removes the grant: new generation, stale proof must not count.
  await replaceRelationalAcl(s.collection, doc, [], {}, 'token');
  assert.equal(tokenReadProven(doc, 't1'), false);
  await prepareTokenReadGrants(s.collection, [doc], fenced());
  assert.equal(tokenReadProven(doc, 't1'), false);
});

test('legacy inline grants and creator stamps still prove reads', () => {
  assert.equal(tokenReadProven(thing('legacy', { tokenAcl: ['tt:token/t1'] } as any), 't1'), true);
  assert.equal(tokenReadProven(thing('stamped', { createdByTokenId: 't1' } as any), 't1'), true);
  assert.equal(tokenReadProven(thing('legacy-other', { tokenAcl: ['tt:token/t9'] } as any), 't1'), false);
});

test('preparation is batched for arbitrarily large pages', async () => {
  const s = store();
  const docs = Array.from({ length: 600 }, (_, index) => thing(`doc-${index}`));
  for (const doc of docs.slice(0, 300)) await replaceRelationalAcl(s.collection, doc, ['tt:token/t1'], {}, 'token');
  for (const doc of docs.slice(300)) await replaceRelationalAcl(s.collection, doc, ['tt:token/t2'], {}, 'token');
  s.queries.length = 0;
  await prepareTokenReadGrants(s.collection, docs, fenced());
  assert.equal(s.queries.length, 3, '600 ids in 250-id batches');
  assert.equal(docs.filter(doc => !tokenReadFenceBlocks(fenced(), doc)).length, 300);
});
