import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { reviewableProgram } from './runScope';

// The states a route test cannot set up: a custom database, content held by an
// unfinished creation, and access that changes while the program is running.

const crystal = { name: 'A', actionKey: 'a', inputs: [], capabilities: [], steps: [{ op: 'return', value: 1 }] };
const state = { custom: false, held: false, granted: true, reads: 0, runs: [] as any[] };
const scopeRow = { crystal: { family: 'run-scope', program: (reviewableProgram(crystal) as any).program, revision: 'r1', read: [], create: [], update: [] } };
const action = { shareId: 'act', ownerId: 'owner', thingtime: ['action'], crystal, runAclGeneration: 'g', runAclRevision: 'r' };
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => state.custom } });
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => ({ findOne: async (query: any) => { state.reads += 1; return query.shareId === 'act' ? action : scopeRow; } }) } });
mock.module('../things/contentExecutionGate', { namedExports: { contentExecutionHeld: async () => state.held } });
mock.module('../things/relationalAcl', { namedExports: { runGrantAllows: async () => state.granted } });
mock.module('../auth/users', { namedExports: { findUserById: async () => ({ username: 'olive' }) } });
mock.module('../users/social', { namedExports: { groupIdsOf: async () => new Set() } });
mock.module('./execute', { namedExports: { resolveSchemaRef: async () => null, runAction: async (...args: any[]) => { state.runs.push(args); return { ok: true, status: 'ok', runId: 'run', result: 1, trace: ['private'], targets: ['private'] }; } } });
const { runDelegatedAction } = await import('./delegatedRun');
const visitor = { id: 'bob-id', username: 'bob' };
const attempt = () => runDelegatedAction(visitor, { action: 'act' }) as Promise<any>;

test('a custom database has no delegated runs and is not even read', async () => {
  state.custom = true; state.reads = 0;
  assert.equal((await attempt()).status, 404);
  assert.equal(state.reads, 0);
  state.custom = false;
});

test('held content is not run', async () => {
  state.held = true;
  assert.equal((await attempt()).status, 409);
  state.held = false;
  assert.equal(state.runs.length, 0);
});

test('the program runs as its owner, and access is checked again during the run', async () => {
  assert.deepEqual(await attempt(), { ok: true, runId: 'run', status: 'ok', mode: 'delegated', result: 1 }, 'no trace or targets');
  const [viewer, , shared, context] = state.runs[0];
  assert.equal(viewer.id, 'owner');
  assert.equal(shared, undefined);
  assert.deepEqual(context.delegated, { actionId: 'act', program: scopeRow.crystal.program, visitor });
  await context.assertAuthorized();
  state.granted = false;
  await assert.rejects(context.assertAuthorized(), /changed while/);
  state.granted = true;
  scopeRow.crystal.revision = 'r2';
  await assert.rejects(context.assertAuthorized(), /changed while/, 'a new approval ends runs under the old one');
  scopeRow.crystal.revision = 'r1';
  action.crystal = { ...crystal, steps: [{ op: 'return', value: 2 }] };
  await assert.rejects(context.assertAuthorized(), /changed while/);
});
