import assert from 'node:assert/strict';
import test from 'node:test';
import { draftFromReview, entryChanges, savedFromDraft, scopeFromDraft } from './runAccessCore';

const option = (schemaId: string) => ({ schemaId, schema: schemaId, fields: ['title', 'status'], folders: [{ id: 'f1', name: 'One' }, { id: 'f2', name: 'Two' }] });
const options = { read: [option('tasks')], create: [option('tasks')], update: [option('tasks')] };
const saved = (scope: any) => ({ options, scope: { revision: 'r', program: 'p', read: [], create: [], update: [], ...scope } });

test('nothing is ticked for the owner', () => {
  const draft = draftFromReview({ options, scope: null });
  assert.deepEqual(draft, { ticks: {}, other: [], load: false, keep: false });
  assert.deepEqual(scopeFromDraft(options, draft), { read: [], create: [], update: [] });
});

test('every saved scope survives being opened and saved without widening', () => {
  const scopes: any[] = [
    { read: [{ schemaId: 'tasks', fields: ['title'] }], create: [{ schemaId: 'tasks', folderId: 'f1', fields: ['title'] }] },
    { update: [{ schemaId: 'tasks', folderId: 'f1', fields: ['title'] }, { schemaId: 'tasks', folderId: 'f2', fields: ['title'] }] },
    // Different fields per folder must never merge into one wider rule.
    { update: [{ schemaId: 'tasks', folderId: 'f1', fields: ['title'] }, { schemaId: 'tasks', folderId: 'f2', fields: ['status'] }] },
    { read: [{ schemaId: 'tasks', fields: '*' }, { ids: ['x'], fields: ['title'] }, { schemaId: 'gone', fields: ['a'] }] },
    { read: [{ schemaId: 'tasks', folderId: 'unknown', fields: ['title'] }], create: [{ schemaId: 'tasks', folderId: null, fields: ['title'] }, { schemaId: 'tasks', folderId: 'f1', fields: ['status'] }] },
    { read: [{ schemaId: 'tasks', fields: ['hidden'] }] }
  ];
  for (const scope of scopes) assert.deepEqual(scopeFromDraft(options, draftFromReview(saved(scope))), { read: [], create: [], update: [], ...scope }, JSON.stringify(scope));
});

test('unticking a kept rule removes it, and people change by exact entry', () => {
  const draft = draftFromReview(saved({ read: [{ ids: ['x'], fields: '*' }] }));
  draft.other[0].on = false;
  assert.deepEqual(scopeFromDraft(options, draft).read, []);
  assert.deepEqual(entryChanges(['a', 'b'], new Set(['b', 'c'])), { add: ['c'], remove: ['a'] });
});

test('keeping access after own edits is off until ticked, and survives saving again', () => {
  assert.equal(savedFromDraft(options, draftFromReview(saved({}))).keep, false);
  assert.equal(savedFromDraft(options, draftFromReview(saved({ keep: true }))).keep, true);
});

test('page loading is kept only while the scope reads and changes nothing', () => {
  const read = [{ schemaId: 'tasks', fields: ['title'] }], update = [{ schemaId: 'tasks', fields: ['title'] }];
  assert.equal(savedFromDraft(options, draftFromReview(saved({ read, load: true }))).load, true);
  assert.equal(savedFromDraft(options, draftFromReview(saved({ read }))).load, false, 'off until ticked');
  assert.equal(savedFromDraft(options, draftFromReview(saved({ read, update, load: true }))).load, false);
  assert.equal(savedFromDraft(options, draftFromReview(saved({ load: true }))).load, false);
});
