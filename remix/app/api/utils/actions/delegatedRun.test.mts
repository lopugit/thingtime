import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { reviewableProgram } from './runScope';

// The states a route test cannot set up: a custom database, content held by an
// unfinished creation, and access that changes while the program is running.

const crystal = { name: 'A', actionKey: 'a', inputs: [], capabilities: [], steps: [{ op: 'return', value: 1 }] };
const state = { custom: false, held: false, granted: true, reads: 0, runs: [] as any[], agreed: false, answer: null as any, large: false, approved: true, asked: [] as any[] };
const scopeRow = { crystal: { family: 'run-scope', program: (reviewableProgram(crystal) as any).program, revision: 'r1', read: [], create: [], update: [] } };
const action = { shareId: 'act', ownerId: 'owner', thingtime: ['action'], crystal, runAclGeneration: 'g', runAclRevision: 'r' };
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => state.custom } });
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => ({ findOne: async (query: any) => { state.reads += 1; return query.shareId === 'act' ? action : scopeRow; } }) } });
mock.module('../things/contentExecutionGate', { namedExports: { contentExecutionHeld: async () => state.held } });
mock.module('../things/relationalAcl', { namedExports: { runGrantAllows: async () => state.granted } });
mock.module('../things/appConsent', { namedExports: { appRootOf: async () => ({ id: 'app', ownerId: 'owner' }), hasAppConsent: async () => state.agreed } });
mock.module('../things/contentApproval', { namedExports: { readApproval: async () => ({ approved: state.approved, settled: state.approved }), reviewNeeded: (path: string, documents: string[]) => ({ review: { path, documents } }) } });
mock.module('../things/contentReview', { namedExports: { askForReview: async (_owner: unknown, waits: any) => { state.asked.push(waits.review); return waits; } } });
mock.module('./renderedRun', { namedExports: { drawnWaits: () => ({}), pageWaits: async () => [] } });
const receipts = new Map<string, any>();
mock.module('../things/requestReceipt', { namedExports: {
	receiptBody: (value: unknown) => JSON.stringify(value),
	keptAnswer: (answer: unknown) => (state.large ? {} : { answer }), pruneReceipts: async () => {}, forgetAnswers: async () => {},
	claimReceipt: async (_: any, user: string, purpose: string, id: string, _target: string, receipt: any) => { const key = [user, purpose, id].join(); if (receipts.has(key)) return false; receipts.set(key, { ...receipt }); return true; },
	readReceipt: async (_: any, ...key: string[]) => receipts.get(key.join()) ?? null,
	finishReceipt: async (_: any, user: string, purpose: string, id: string, outcome: unknown) => { receipts.get([user, purpose, id].join()).outcome = outcome; },
	releaseReceipt: async (_: any, ...key: string[]) => { receipts.delete(key.join()); }
} });
mock.module('../auth/users', { namedExports: { findUserById: async () => ({ username: 'olive' }) } });
mock.module('../users/social', { namedExports: { groupIdsOf: async () => new Set() } });
mock.module('./execute', { namedExports: { resolveSchemaRef: async () => null, runAction: async (...args: any[]) => { state.runs.push(args); if (state.answer) return state.answer(); return { ok: true, status: 'ok', runId: 'run', result: 1, trace: ['private'], targets: ['private'] }; } } });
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
  state.approved = false;
  const waits = await open();
  assert.deepEqual([waits.ok, waits.status, waits.granted, 'waits' in waits, state.asked], [false, 409, true, false, [{ path: '/actions/act', documents: ['act'] }]], 'a granted load waits with its Action');
  state.approved = true;
  assert.equal((await open('someone-else')).ok, false, 'the agreement names the page owner only');
  state.agreed = false;
  await assert.rejects(assertAuthorized(), /changed while/, 'withdrawing stops a load that is running');
  await refusedLoad('not agreed');
  assert.equal(state.runs.length, before + 1);
  delete saved.load; saved.read = []; state.runs.length = 0;
});

test('one run per request id, whatever happened to the answer', async () => {
  const send = (requestId: string, inputs: unknown = { title: 'x' }) => runDelegatedAction(visitor, { action: 'act', inputs, requestId }) as Promise<any>;
  const first = await send('one');
  assert.deepEqual(await send('one'), first);
  assert.equal(state.runs.length, 1, 'the second answer came from the receipt');
  assert.match((await send('one', { title: 'y' })).error, /other inputs/);
  scopeRow.crystal.revision = 'r9';
  assert.match((await send('one')).error, /already ran/, 'nothing is shown under a changed scope');
  scopeRow.crystal.revision = 'r1';
  state.granted = false;
  assert.equal((await send('one')).status, 404, 'a receipt is not access');
  state.granted = true;
  let finish = () => {};
  state.answer = () => new Promise((resolve) => { finish = () => resolve({ ok: true, status: 'ok', runId: 'slow', result: 2 }); });
  const slow = send('two');
  while (state.runs.length < 2) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([(await send('two')).status, state.runs.length], [409, 2], 'still running');
  finish(); await slow;
  state.answer = () => { throw new Error('connection lost'); };
  await assert.rejects(send('three'));
  assert.equal((await send('three')).reason, 'result-unknown');
  assert.equal(state.runs.length, 3, 'an unknown end is never repeated');
  state.answer = () => ({ ok: false, status: 400, error: 'title is required' });
  assert.equal((await send('four')).status, 400);
  state.answer = null;
  assert.equal((await send('four')).ok, true, 'refused before any step: the id is still free');
  state.large = true;
  assert.equal((await send('five')).ok, true);
  assert.equal((await send('five')).reason, 'already-ran', 'a large answer is not kept');
  state.large = false;
  state.runs.length = 0;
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
