import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

// onError: "continue" on a server step: a child that fails becomes the step's
// result. The run still ends when it is out of budget, and without the field.

const collections = await import('../mongodb/collections');
const limits = await import('../subscriptions/accountFeatureLimits');
const { DEFAULT_FEATURE_LIMITS } = await import('../subscriptions/featureLimits');
const url = (path: string) => new URL(path, import.meta.url).href;
const at = new Date('2026-12-26T00:00:00Z');
let parentSteps: Record<string, unknown>[] = [], childSteps: Record<string, unknown>[] = [], parentLimits: Record<string, unknown> | undefined;
const doc = (shareId: string, crystal: Record<string, unknown>) => ({ shareId, ownerId: 'me', thingtime: ['action'], acl: ['tt:user'], updatedAt: at, createdAt: at, crystal });
const parent = () => doc('act', { name: 'Batch', capabilities: [{ capability: 'actions.invoke', actions: ['child'] }], steps: parentSteps, ...(parentLimits ? { limits: parentLimits } : {}) });
const child = () => doc('child', { name: 'One', inputs: [{ name: 'item', type: 'string' }], capabilities: [{ capability: 'things.read' }], steps: childSteps });
const none = { sort() { return this; }, skip() { return this; }, limit() { return this; }, project() { return this; }, batchSize() { return this; }, async *[Symbol.asyncIterator]() { yield* [] as unknown[]; }, toArray: async () => [] as unknown[] };
const things = {
	findOne: async (query: any) => (query.shareId === 'act' ? parent() : query.shareId === 'child' ? child() : null),
	find: () => none, aggregate: () => none,
	insertOne: async () => ({}), deleteOne: async () => ({}), deleteMany: async () => ({})
};
mock.module(url('../mongodb/collections.ts'), { namedExports: { ...collections, getThingsCollection: async () => things, getHomeThingsCollection: async () => things } });
mock.module(url('../subscriptions/accountFeatureLimits.ts'), { namedExports: { ...limits, accountFeatureLimits: async () => DEFAULT_FEATURE_LIMITS } });
mock.module(url('../timeline/actionOutcome.ts'), { namedExports: { actionTimelineRecorder: { begin: async () => null, finish: async () => undefined } } });
mock.module(url('../notifications/notifications.ts'), { namedExports: { emitSystemNotification: async () => {} } });
const { runAction } = await import(url('./execute.ts?step-on-error'));

const refuseB = [{ op: 'fail', when: { ttExpr: ['eq', '$input.item', 'b'] }, message: 'The saved place is a different place' }, { op: 'return', value: { done: '$input.item' } }];
const each = (onError?: string) => ({ op: 'each', list: ['a', 'b', 'c'], action: 'child', inputs: { item: '$item' }, ...(onError ? { onError } : {}) });
const run = async (steps: Record<string, unknown>[], inner = refuseB, context?: any, sharedOf?: () => any, runLimits?: Record<string, unknown>) => {
	parentSteps = steps; childSteps = inner; parentLimits = runLimits;
	return await runAction({ id: 'me' } as any, { action: 'act', inputs: {} }, sharedOf?.(), context) as any;
};
const failure = (error: string) => ({ failed: true, status: null, error });

test('a batch of three records the one failed child and finishes the other two', async () => {
	const result = await run([each('continue'), { op: 'return', value: '$step.1' }]);
	assert.equal(result.status, 'ok', JSON.stringify(result));
	assert.deepEqual(result.result, [{ done: 'a' }, failure('The saved place is a different place'), { done: 'c' }]);
	assert.match(result.trace.find((entry: any) => entry.op === 'each').note, /3 items, 1 failed/);
});

test('without onError the run ends at the failed child, in each and in actions.invoke', async () => {
	const batch = await run([each(), { op: 'return', value: '$step.1' }]);
	assert.deepEqual([batch.status, batch.result, batch.error], ['error', null, 'The saved place is a different place']);
	const one = await run([{ op: 'actions.invoke', action: 'child', inputs: { item: 'b' } }, { op: 'return', value: 'reached' }]);
	assert.deepEqual([one.status, one.result], ['error', null]);
});

test('actions.invoke records a failed child and the next step reads it', async () => {
	const result = await run([{ op: 'actions.invoke', action: 'child', inputs: { item: 'b' }, onError: 'continue' }, { op: 'return', value: { failed: '$step.1.failed', error: '$step.1.error' } }]);
	assert.deepEqual([result.status, result.result], ['ok', { failed: true, error: 'The saved place is a different place' }]);
});

test('a spent budget still ends the run', async () => {
	const result = await run([each('continue'), { op: 'return', value: '$step.1' }], refuseB, undefined, undefined, { maxChildActions: 1 });
	assert.deepEqual([result.status, result.error], ['error', 'Child-action budget exhausted']);
});

test('a shared run records only the program’s own words', async () => {
	const shared = () => ({ root: { shareId: 'page', ownerId: 'me' }, actions: new Map([['act', parent()]]), children: new Map([['act:child', child()]]), data: new Map(), references: new Map() });
	const authored = await run([each('continue'), { op: 'return', value: '$step.1' }], refuseB, undefined, shared);
	assert.deepEqual(authored.result?.[1], failure('The saved place is a different place'), JSON.stringify(authored));
	const engine = await run([each('continue'), { op: 'return', value: '$step.1' }], [{ op: 'things.get', id: '$input.item' }], undefined, shared);
	assert.deepEqual(engine.result, ['a', 'b', 'c'].map(() => failure('This step could not finish')), JSON.stringify(engine));
	const own = await run([each('continue'), { op: 'return', value: '$step.1' }], [{ op: 'things.get', id: '$input.item' }]);
	assert.match(own.result[0].error, /get failed/);
});
