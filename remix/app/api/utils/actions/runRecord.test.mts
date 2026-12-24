import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const collections = await import('../mongodb/collections');
const limits = await import('../subscriptions/accountFeatureLimits');
const { DEFAULT_FEATURE_LIMITS } = await import('../subscriptions/featureLimits');
const url = (path: string) => new URL(path, import.meta.url).href;
let failure: unknown = null;
const action = { shareId: 'act', ownerId: 'me', thingtime: ['action'], acl: ['tt:user'], updatedAt: new Date(), createdAt: new Date(), crystal: { name: 'Echo', inputs: [{ name: 'word', type: 'string' }], capabilities: [], steps: [{ op: 'return', value: '$input.word' }] } };
const none = { sort() { return this; }, skip() { return this; }, limit() { return this; }, project() { return this; }, batchSize() { return this; }, async *[Symbol.asyncIterator]() { yield* [] as unknown[]; }, toArray: async () => [] as unknown[] };
const things = {
	findOne: async (query: any) => (query.shareId === 'act' ? action : null), find: () => none, aggregate: () => none, deleteOne: async () => ({}), deleteMany: async () => ({}),
	insertOne: async () => { if (failure) throw failure; return {}; }
};
mock.module(url('../mongodb/collections.ts'), { namedExports: { ...collections, getThingsCollection: async () => things, getHomeThingsCollection: async () => things } });
mock.module(url('../subscriptions/accountFeatureLimits.ts'), { namedExports: { ...limits, accountFeatureLimits: async () => DEFAULT_FEATURE_LIMITS } });
mock.module(url('../timeline/actionOutcome.ts'), { namedExports: { actionTimelineRecorder: { begin: async () => null, finish: async () => undefined } } });
mock.module(url('../notifications/notifications.ts'), { namedExports: { emitSystemNotification: async () => {} } });
const { runAction } = await import(url('./execute.ts?run-record'));

test('a run record that cannot be saved is logged and named in the reply, and the run still answers', async (context) => {
	const logged = context.mock.method(console, 'error', () => {});
	const run = () => runAction({ id: 'me' } as any, { action: 'act', inputs: { word: 'private words' } }) as Promise<any>;
	const saved = await run();
	assert.deepEqual([saved.status, saved.result, 'runSaved' in saved], ['ok', 'private words', false], JSON.stringify(saved));
	assert.equal(logged.mock.callCount(), 0);
	failure = Object.assign(new RangeError('nested too deep near "private words"'), { code: 15 });
	const lost = await run();
	assert.deepEqual([lost.ok, lost.status, lost.result, lost.runSaved], [true, 'ok', 'private words', false]);
	assert.deepEqual(logged.mock.calls.map((call) => call.arguments[1]), [{ actionId: 'act', runId: lost.runId, reason: 'RangeError', code: 15 }]);
	assert.doesNotMatch(JSON.stringify(logged.mock.calls[0].arguments), /private/);
});
