import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  buildLimitlessMutationPreview,
  renderThingtimeMcpUi,
  compileThingtimeCapability,
  normalizeLimitlessMutationOperations
} from './pluginLimitlessCore';

const MCP_LAB_SCRIPT_HASH = 'sha256-u2nxr8dImPCLSxjUCevujlU4SLEOkXAjG27WMv0X58w=';

test('the Limitless Lab CSP hash matches the shipped MCP App module', () => {
  const script = renderThingtimeMcpUi().match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'review app module is present');
  assert.equal(`sha256-${createHash('sha256').update(script).digest('base64')}`, MCP_LAB_SCRIPT_HASH);
});

test('mutation plans assign stable create ids, support more than 25 operations, and touch each Thing once', () => {
  const normalized = normalizeLimitlessMutationOperations([
    { action: 'create', thing: { thingtime: ['data'], crystal: { name: 'One' } } },
    { action: 'update', id: 'existing', patch: { crystal: { done: true } } }
  ]);
  assert.equal(normalized.ok, true);
  if (normalized.ok) {
    assert.equal(typeof normalized.value[0].id, 'string');
    assert.equal(normalized.value[0].thing?.shareId, normalized.value[0].id);
  }
  assert.equal(normalizeLimitlessMutationOperations([
    { action: 'update', id: 'same', patch: {} },
    { action: 'delete', id: 'same' }
  ]).ok, false);
  assert.equal(normalizeLimitlessMutationOperations(
    Array.from({ length: 61 }, (_, index) => ({ action: 'delete', id: `thing-${index}` }))
  ).ok, true);
  assert.equal(normalizeLimitlessMutationOperations([
    { action: 'delete', id: 'one', expectedUpdatedAt: 'not-a-date' }
  ]).ok, false);
});

test('mutation previews capture before, after, preconditions, and a reverse-order undo plan', () => {
  const built = buildLimitlessMutationPreview({
    accountId: 'personal',
    now: new Date('2026-08-30T00:00:00.000Z'),
    operations: [
      { action: 'update', id: 'one', patch: { crystal: { done: true } } },
      { action: 'delete', id: 'two' }
    ],
    beforeById: new Map([
      ['one', { id: 'one', thingtime: ['data'], targetId: 'project-1', crystal: { name: 'One', done: false }, updatedAt: '2026-08-29T00:00:00.000Z' }],
      ['two', { id: 'two', thingtime: ['data'], crystal: { name: 'Two' }, updatedAt: '2026-08-29T01:00:00.000Z' }]
    ])
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.value.operations[0].expectedUpdatedAt, '2026-08-29T00:00:00.000Z');
  assert.deepEqual(built.value.operations[0].after?.crystal, { name: 'One', done: true });
  assert.deepEqual(built.value.inverseOperations.map((operation) => [operation.action, operation.id]), [
    ['create', 'two'],
    ['update', 'one']
  ]);
  assert.deepEqual(built.value.inverseOperations[1].patch?.thingtime, ['data']);
  assert.equal(built.value.inverseOperations[1].patch?.targetId, 'project-1');
});

test('previewed updates fail closed when the exact version is missing or already stale', () => {
  const withoutVersion = buildLimitlessMutationPreview({
    accountId: 'personal',
    operations: [{ action: 'update', id: 'one', patch: { crystal: { done: true } } }],
    beforeById: new Map([['one', { id: 'one', crystal: { done: false } }]])
  });
  assert.deepEqual(withoutVersion, { ok: false, error: 'thing_missing_updated_at:one' });

  const stale = buildLimitlessMutationPreview({
    accountId: 'personal',
    operations: [{ action: 'delete', id: 'one', expectedUpdatedAt: '2026-08-28T00:00:00.000Z' }],
    beforeById: new Map([['one', { id: 'one', crystal: {}, updatedAt: '2026-08-29T00:00:00.000Z' }]])
  });
  assert.deepEqual(stale, { ok: false, error: 'thing_changed:one' });
});

test('Capability Things compile only registered mutations and exact input placeholders', () => {
  const compiled = compileThingtimeCapability({
    thing: {
      id: 'capability-1',
      thingtime: ['data'],
      crystal: {
        schema: 'Thingtime Capability',
        capabilityVersion: 1,
        name: 'Archive an item',
        operations: [{ action: 'update', id: { $input: 'thingId' }, patch: { crystal: { archived: { $input: 'archived' } } } }]
      }
    },
    inputs: { thingId: 'todo-1', archived: true }
  });
  assert.deepEqual(compiled, {
    ok: true,
    value: {
      name: 'Archive an item',
      operations: [{ action: 'update', id: 'todo-1', patch: { crystal: { archived: true } } }]
    }
  });

  const unsafe = compileThingtimeCapability({
    thing: {
      thingtime: ['data'],
      crystal: {
        schema: 'Thingtime Capability',
        capabilityVersion: 1,
        operations: [{ action: 'update', id: 'todo-1', patch: { crystal: { exploit: { $where: 'run code' } } } }]
      }
    },
    inputs: {}
  });
  assert.equal(unsafe.ok, false);
  if (!unsafe.ok) assert.match(unsafe.error, /only use the exact/);
});


test('workflow expansion preserves large editable block trees and deep own-property bindings', () => {
  const leaves = Array.from({ length: 1300 }, (_, n) => ({ id: `leaf-${n}`, type: 'text', text: 'editable ' + 'é'.repeat(60) }));
  let tree: unknown[] = leaves;
  for (let depth = 0; depth < 12; depth += 1) tree = [{ id: `container-${depth}`, type: 'container', children: tree }];
  const blocks = [...tree, { id: 'binding', type: 'text', text: { $input: 'a.b.c.d.e.f.g' } }];
  const compiled = compileThingtimeCapability({
    thing: { thingtime: ['data'], crystal: { schema: 'Thingtime Capability', capabilityVersion: 1, operations: [
      { action: 'create', thing: { shareId: 'large-page', thingtime: ['webpage'], crystal: { blocks } } }
    ] } },
    inputs: { a: { b: { c: { d: { e: { f: { g: 'bound' } } } } } } }
  });
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;
  const page = compiled.value.operations[0].thing;
  assert.ok(Buffer.byteLength(JSON.stringify(page)) > 136 * 1024);
  assert.deepEqual(page?.crystal, { blocks: [...tree, { id: 'binding', type: 'text', text: 'bound' }] });
  assert.equal(normalizeLimitlessMutationOperations([{ action: 'update', id: 'allowed', patch: { id: 'different' } }]).ok, false);
});

test('a Capability that an app wrote does not start until its owner trusts it', () => {
  const thing = { id: 'c', thingtime: ['data'], crystal: { schema: 'Thingtime Capability', capabilityVersion: 1, name: 'Tidy', operations: [] } };
  const refused = compileThingtimeCapability({ thing: { ...thing, appData: true }, inputs: {} });
  assert.match(refused.ok === false ? refused.error : '', /An app wrote this Capability/);
  const own = compileThingtimeCapability({ thing, inputs: {} });
  assert.doesNotMatch(own.ok === false ? own.error : '', /An app wrote/);
});

test('a delete offers no undo for what an app wrote, because creating it again would lose the mark', () => {
  const at = '2026-12-24T00:00:00.000Z';
  const row = (id: string, extra = {}) => ({ id, thingtime: ['data'], crystal: { title: id }, updatedAt: at, ...extra });
  const built = buildLimitlessMutationPreview({
    accountId: 'account', operations: [{ action: 'delete', id: 'own' }, { action: 'delete', id: 'written' }, { action: 'update', id: 'edited', patch: { tags: ['x'] } }],
    beforeById: new Map([['own', row('own')], ['written', row('written', { appData: true })], ['edited', row('edited', { appData: true })]])
  });
  assert.ok(built.ok);
  if (!built.ok) return;
  assert.deepEqual(built.value.inverseOperations.map((operation) => [operation.action, operation.id]), [['update', 'edited'], ['create', 'own']]);
  assert.match(built.value.operations[1].summary, /recover it from History/);
});
