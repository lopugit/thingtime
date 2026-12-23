import assert from 'node:assert/strict';
import test from 'node:test';
import { aclAllows, aclCapabilityFor, sanitizeAcl } from '../../../schemas/registry';
import { aclEntryId, aclEntryPrefix, candidateEntriesFor, grantBaseline, grantFamilyMatch, grantFields, isGrantFamily, replaceRelationalAcl, runGrantAllows, sanitizeRunEntries } from './relationalAcl';
import type { ThingDoc } from './things';

const root = (patch: Partial<ThingDoc> = {}): ThingDoc => ({ shareId: 'act', ownerId: 'owner', acl: ['tt:user'], thingtime: ['action'], crystal: {}, createdAt: new Date(), updatedAt: new Date(), ...patch });
const collection = (docs: any[] = []) => {
  const rows = [...docs];
  const matches = (row: any, query: any) => Object.entries(query).every(([key, value]: any) => {
    const actual = key.split('.').reduce((v: any, part: string) => v?.[part], row);
    if (value?.$ne !== undefined) return actual !== value.$ne;
    if (value?.$in) return value.$in.includes(actual ?? null);
    return Array.isArray(actual) ? actual.includes(value) : actual === value;
  });
  return {
    rows,
    async deleteMany(query: any) { for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], query)) rows.splice(i, 1); },
    async insertMany(values: any[]) { rows.push(...values); },
    async findOne(query: any) { return rows.find((row) => matches(row, query)) || null; },
    find(query: any) { return { async *[Symbol.asyncIterator]() { yield* rows.filter((row) => matches(row, query)); } }; }
  };
};
const visitor = (patch = {}) => ({ id: 'bob-id', username: 'bob', groupIds: new Set<string>(), ...patch });

test('audience and token row identities are unchanged; run rows cannot collide with them', () => {
  assert.equal(aclEntryId('act', 'g', 'tt:user/bob'), 'acl-entry:3:act:g:tt:user/bob');
  assert.equal(aclEntryPrefix('act', 'g', 'token'), 'acl-entry:3:act:token:g:');
  assert.equal(aclEntryId('act', 'g', 'tt:user/bob', 'run'), 'acl-entry:3:act:run:g:tt:user/bob');
  assert.deepEqual(grantFamilyMatch('audience'), { 'crystal.family': { $in: ['audience', null] } });
  assert.deepEqual(grantFamilyMatch('token'), { 'crystal.family': 'token' });
  assert.deepEqual(grantFamilyMatch('run'), { 'crystal.family': 'run' });
  for (const family of ['execute', '', undefined, 'constructor', 'toString']) {
    assert.equal(isGrantFamily(family), false);
    assert.throws(() => grantFields(family as any), /Unknown grant family/);
  }
});

test('the audience vocabulary never learns about run', () => {
  assert.equal(aclCapabilityFor(['tt:custom', 'tt:user/bob/run'], visitor() as any, 'owner'), 'none');
  assert.equal(aclAllows(['tt:custom', 'tt:user/bob/run'], visitor() as any, 'owner', 'act'), false);
  assert.equal(Array.isArray(sanitizeAcl(['tt:custom', 'tt:user/bob/run'])), false);
  assert.equal(candidateEntriesFor(visitor({ groupIds: new Set(['g1']) }) as any).some((entry) => /run/.test(entry)), false);
});

test('run entries name one person or group and nothing else', () => {
  assert.deepEqual(sanitizeRunEntries(['tt:user/Bob', 'tt:user/bob', 'tt:group/AbC']), ['tt:user/bob', 'tt:group/AbC']);
  for (const bad of [[], 'tt:user/bob', ['tt:all'], ['tt:user'], ['-tt:user/bob'], ['tt:user/bob/write'], ['tt:group/g/run'], ['tt:token/x'], ['tt:hidden'], [1], ['tt:user/']]) assert.equal(sanitizeRunEntries(bad), null, JSON.stringify(bad));
});

test('run grants never write the audience, its fence, tokens or a run value on the root', async () => {
  const things = collection();
  const doc = root({ aclWriteFenceAfter: new Date(5), tokenAcl: ['tt:token/a'], createdByTokenId: 'legacy' } as any);
  const before = structuredClone(doc);
  assert.deepEqual(grantBaseline(doc, 'run'), []);
  await replaceRelationalAcl(things, doc, ['tt:user/bob', 'tt:group/g'], {}, 'run');
  const { runAclGeneration, runAclRevision, runAclEntryCount, ...rest } = doc as any;
  assert.deepEqual(rest, before);
  assert.ok(runAclGeneration && runAclRevision);
  assert.equal(runAclEntryCount, 2);
  assert.ok(things.rows.every((row) => row.crystal.family === 'run' && row.shareId.startsWith('acl-entry:3:act:run:')));
});

test('only a live, exact grant allows a run', async () => {
  const things = collection();
  const doc = root();
  assert.equal(await runGrantAllows(things, doc, visitor()), false, 'no generation');
  await replaceRelationalAcl(things, doc, ['tt:user/bob', 'tt:group/g'], {}, 'run');
  things.rows.push({ ...doc }, { shareId: 'g', thingtime: ['group'], ownerId: 'owner' });
  assert.equal(await runGrantAllows(things, doc, visitor()), true);
  assert.equal(await runGrantAllows(things, doc, visitor({ username: 'eve' })), false);
  assert.equal(await runGrantAllows(things, doc, visitor({ username: 'eve', groupIds: new Set(['g']) })), true);
  assert.equal(await runGrantAllows(things, doc, visitor({ id: 'owner' })), false, 'the owner runs their own Action directly');
  things.rows.find((row) => row.shareId === 'g').ownerId = 'mallory';
  assert.equal(await runGrantAllows(things, doc, visitor({ username: 'eve', groupIds: new Set(['g']) })), false, 'a group must belong to the Action owner');
  things.rows.find((row) => row.crystal?.entry === 'tt:user/bob').crystal.revoked = true;
  assert.equal(await runGrantAllows(things, doc, visitor()), false, 'revoked');
  things.rows.find((row) => row.crystal?.entry === 'tt:user/bob').crystal.revoked = false;
  things.rows.find((row) => row.shareId === 'act').runAclRevision = 'newer';
  assert.equal(await runGrantAllows(things, doc, visitor()), false, 'grants changed since the root was read');
});
