import assert from 'node:assert/strict';
import test from 'node:test';
import { delegatedPolicy } from './delegatedRun';
import { actionProgramHash, runScopeRefusal, sanitizeRunScope, type RunScope } from './runScope';

const crystal = (patch: Record<string, unknown> = {}) => ({ name: 'A', inputs: [], capabilities: [], steps: [{ op: 'return', value: 1 }], ...patch });

test('the approval covers behaviour, not wording', () => {
  const hash = actionProgramHash(crystal());
  assert.equal(actionProgramHash(crystal({ name: 'B', description: 'x', version: 9 })), hash);
  assert.equal(actionProgramHash({ steps: [{ value: 1, op: 'return' }], capabilities: [], inputs: [], name: 'A' }), hash, 'key order');
  for (const patch of [{ steps: [{ op: 'return', value: 2 }] }, { inputs: [{ name: 'a' }] }, { capabilities: [{ capability: 'things.read' }] }, { limits: { timeoutMs: 1 } }, { runtime: 'browser' }])
    assert.notEqual(actionProgramHash(crystal(patch)), hash, JSON.stringify(patch));
});

test('operations that would lend more than Things are refused', () => {
  assert.equal(runScopeRefusal(crystal()), null);
  assert.match(runScopeRefusal(crystal({ runtime: 'browser' }))!, /browser/);
  for (const op of ['http.request', 'lookup', 'things.ensure', 'things.delete', 'actions.invoke', 'each', 'something.new']) assert.match(runScopeRefusal(crystal({ steps: [{ op }] }))!, /Step 1/, op);
  for (const scope of ['public', 'system']) assert.ok(runScopeRefusal(crystal({ steps: [{ op: 'things.search', scope }] })));
  assert.equal(runScopeRefusal(crystal({ steps: [{ op: 'things.search', scope: 'own' }, { op: 'things.get' }, { op: 'things.create' }, { op: 'things.update' }, { op: 'compute' }, { op: 'fail' }] })), null);
});

test('scope grammar is strict', () => {
  const empty = { read: [], create: [], update: [] };
  assert.equal(sanitizeRunScope(empty).ok, true);
  assert.equal(sanitizeRunScope({ ...empty, read: [{ schemaId: 's', fields: ['a'] }] }).ok, true, 'schema alone');
  for (const bad of [null, [], {}, { ...empty, delete: [] }, { ...empty, read: {} }, { ...empty, read: [{ fields: '*' }] }, { ...empty, read: [{ ids: [], fields: '*' }] },
    { ...empty, read: [{ schemaId: 's' }] }, { ...empty, read: [{ schemaId: '', folderId: 'f', fields: '*' }] }, { ...empty, read: [{ schemaId: { $ne: 1 }, fields: '*' }] }, { ...empty, update: [{ ids: [{ $gt: '' }], fields: '*' }] },
    { ...empty, create: [{ schemaId: 's', fields: '*' }] }, { ...empty, create: [{ schemaId: 's', folderId: null, ids: ['x'], fields: '*' }] }, { ...empty, create: [{ folderId: null, fields: '*' }] }, { ...empty, update: [{ schemaId: 's', fields: ['a', 1] }] }])
    assert.equal(sanitizeRunScope(bad).ok, false, JSON.stringify(bad));
});

const updatedAt = new Date('2026-12-23T00:00:00.000Z');
const docs: Record<string, any> = {
  task: { shareId: 'task', folderId: null, updatedAt, crystal: { schemaId: 'tasks', schema: 'task', title: 'T', secret: 'S', priority: 1 } },
  moved: { shareId: 'moved', folderId: 'elsewhere', updatedAt, crystal: { schemaId: 'notes', title: 'N' } }
};
const policy = (patch: Partial<RunScope>) => delegatedPolicy({ read: [], create: [], update: [], ...patch }, async (id) => docs[id] ?? null);
const asTarget = (id: string) => ({ id, crystal: docs[id].crystal, folderId: docs[id].folderId, updatedAt: updatedAt.toISOString() });

test('targets outside the scope and Things the owner does not own answer alike', async () => {
  const read = policy({ read: [{ schemaId: 'tasks', fields: ['title'] }] });
  await read.access('task', 'read');
  const messages = await Promise.all(['moved', 'foreign'].map((id) => read.access(id, 'read').then(() => '', (error) => error.message)));
  assert.ok(messages[0]); assert.equal(messages[0], messages[1]);
  await assert.rejects(read.access('task', 'update'), /not available/, 'reading never implies updating');
  await assert.rejects(read.access('task', 'delete'), /cannot delete/);
  await assert.rejects(policy({ read: [{ schemaId: 'notes', folderId: 'here', fields: '*' }] }).access('moved', 'read'), /not available/, 'conditions in one rule all apply');
  await policy({ read: [{ ids: ['moved'], fields: '*' }] }).access('moved', 'read');
});

test('reads carry only approved fields', () => {
  const read = policy({ read: [{ schemaId: 'tasks', fields: ['title'] }] });
  assert.deepEqual(read.project!(asTarget('task')), { title: 'T' });
  assert.throws(() => read.project!(asTarget('moved')), /not available/, 'moved out of scope after the check');
  assert.deepEqual(policy({}).project!(asTarget('task'), { priority: 1 }), { priority: 1 }, 'an update shows only what it wrote');
});

test('create refuses an unapproved field by name and never drops it', async () => {
  const create = policy({ create: [{ schemaId: 'tasks', folderId: 'inbox', fields: ['title'] }] });
  assert.deepEqual(await create.create('tasks', { title: 'x' }, '1'), { acl: ['tt:user'], folderId: 'inbox' });
  await assert.rejects(create.create('tasks', { title: 'x', priority: 9 }, '1'), /"priority"/);
  await assert.rejects(create.create('notes', { title: 'x' }, '1'), /not approved creating/);
  await assert.rejects(create.create('tasks', { title: 'x', schemaId: 'notes' }, '1'), /schema/);
});

test('update refuses unapproved fields, combined rules and a changed Thing', async () => {
  const update = policy({ update: [{ schemaId: 'tasks', fields: ['priority'] }, { ids: ['task'], fields: ['title'] }] });
  assert.deepEqual(await update.update('task', { priority: 2 }, asTarget('task')), { expectedUpdatedAt: updatedAt.toISOString() });
  await assert.rejects(update.update('task', { secret: 'x' }, asTarget('task')), /"secret"/);
  await assert.rejects(update.update('task', { priority: 2, title: 'x' }, asTarget('task')), /together/);
  await assert.rejects(update.update('task', { priority: 2 }, { ...asTarget('task'), updatedAt: new Date(1).toISOString() }), /changed while/);
  await assert.rejects(policy({ update: [{ schemaId: 'tasks', fields: '*' }] }).update('task', { schemaId: 'notes' }, asTarget('task')), /schema/);
});

test('search puts the scope inside the query and refuses hidden filter fields', async () => {
  const search = policy({ read: [{ schemaId: 'tasks', fields: ['title'] }, { folderId: 'f', fields: ['title', 'secret'] }] });
  const both = await search.search('tasks', 'own', ['title']) as any[];
  assert.deepEqual(both[1], { appWritten: { $exists: false } }, 'nothing that an app wrote');
  assert.deepEqual(both[2], { $or: [{ 'crystal.schemaId': 'tasks' }, { folderId: 'f' }] });
  assert.deepEqual((await search.search('tasks', 'own', ['secret']) as any[])[2], { $or: [{ folderId: 'f' }] }, 'only rules that may see the field');
  await assert.rejects(search.search('tasks', 'own', ['priority']), /"priority"/);
  await assert.rejects(policy({}).search('tasks', 'own', []), /not approved/, 'an empty list allows nothing');
  assert.equal((await search.search('tasks', 'own', ['title'], 'f') as any[]).length, 3, 'a folder that a read rule names');
  await assert.rejects(search.search('tasks', 'own', ['title'], 'elsewhere'), /not approved searching by "folderId"/);
});
