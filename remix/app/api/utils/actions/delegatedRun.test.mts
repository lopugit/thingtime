import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { reviewableProgram } from './runScope';

// The states a route test cannot set up: a custom database, content held by an
// unfinished creation, and access that changes while the program is running.

const crystal = { name: 'A', actionKey: 'a', inputs: [], capabilities: [], steps: [{ op: 'return', value: 1 }] };
const state = { custom: false, held: false, granted: true, reads: 0, runs: [] as any[], agreed: false };
const scopeRow = { crystal: { family: 'run-scope', program: (reviewableProgram(crystal) as any).program, revision: 'r1', read: [], create: [], update: [] } };
const action = { shareId: 'act', ownerId: 'owner', thingtime: ['action'], crystal, runAclGeneration: 'g', runAclRevision: 'r' };
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => state.custom } });
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => ({ findOne: async (query: any) => { state.reads += 1; return query.shareId === 'act' ? action : scopeRow; } }) } });
mock.module('../things/contentExecutionGate', { namedExports: { contentExecutionHeld: async () => state.held } });
mock.module('../things/relationalAcl', { namedExports: { runGrantAllows: async () => state.granted } });
mock.module('../things/appConsent', { namedExports: { appRootOf: async () => ({ id: 'app', ownerId: 'owner' }), hasAppConsent: async () => state.agreed } });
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

test('a page load needs the owner’s tick, the visitor’s agreement and the page owner’s own Action', async () => {
  const saved = scopeRow.crystal as any, before = state.runs.length;
  const open = (ownerId = 'owner') => runDelegatedAction(visitor, { action: 'act', loadedBy: { shareId: 'page', ownerId } as any }) as Promise<any>;
  const refusedLoad = async (why: string) => { const result = await open(); assert.deepEqual([result.ok, result.granted], [false, false], why); };
  state.agreed = true;
  await refusedLoad('not ticked');
  saved.load = true;
  await refusedLoad('no read rule, so the tick does not count');
  saved.read = [{ schemaId: 's', fields: ['title'] }];
  assert.equal((await open()).ok, true);
  const { assertAuthorized, delegated } = state.runs.at(-1)[3];
  assert.equal(delegated.load, true);
  assert.equal((await open('someone-else')).ok, false, 'the agreement names the page owner only');
  state.agreed = false;
  await assert.rejects(assertAuthorized(), /changed while/, 'withdrawing stops a load that is running');
  await refusedLoad('not agreed');
  assert.equal(state.runs.length, before + 1);
  delete saved.load; saved.read = []; state.runs.length = 0;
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
