import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const collections = await import('../mongodb/collections');
const limits = await import('../subscriptions/accountFeatureLimits');
const { DEFAULT_FEATURE_LIMITS } = await import('../subscriptions/featureLimits');
const { approvalHash } = await import('../things/contentApproval');
const url = (path: string) => new URL(path, import.meta.url).href;
let failure: unknown = null;
const action = { shareId: 'act', ownerId: 'me', thingtime: ['action'], acl: ['tt:user'], updatedAt: new Date(), createdAt: new Date(), crystal: { name: 'Echo', inputs: [{ name: 'word', type: 'string' }], capabilities: [], steps: [{ op: 'return', value: '$input.word' }] } };
const flow = { ...action, shareId: 'flow', crystal: { ...action.crystal, name: 'Flow', runtime: 'browser' } };
const approved = { crystal: { family: 'approval', hash: approvalHash(flow), changedByOthers: false, everChangedByOthers: false } };
const none = { sort() { return this; }, skip() { return this; }, limit() { return this; }, project() { return this; }, batchSize() { return this; }, async *[Symbol.asyncIterator]() { yield* [] as unknown[]; }, toArray: async () => [] as unknown[] };
const rows = (list: unknown[]) => ({ ...none, async *[Symbol.asyncIterator]() { yield* list; }, toArray: async () => list });
const things = {
	findOne: async (query: any) => (query.shareId === 'act' ? action : query.shareId === 'flow' ? flow : String(query.shareId).includes('approval') ? approved : null),
	find: (query: any) => (JSON.stringify(query).includes('"flow"') ? rows([flow]) : none), aggregate: () => none, deleteOne: async () => ({}), deleteMany: async () => ({}),
	insertOne: async () => { if (failure) throw failure; return {}; }
};
mock.module(url('../mongodb/collections.ts'), { namedExports: { ...collections, getThingsCollection: async () => things, getHomeThingsCollection: async () => things } });
mock.module(url('../subscriptions/accountFeatureLimits.ts'), { namedExports: { ...limits, accountFeatureLimits: async () => DEFAULT_FEATURE_LIMITS } });
mock.module(url('../timeline/actionOutcome.ts'), { namedExports: { actionTimelineRecorder: { begin: async () => null, finish: async () => undefined } } });
mock.module(url('../notifications/notifications.ts'), { namedExports: { emitSystemNotification: async () => {} } });
const { runAction } = await import(url('./execute.ts?run-record'));
const { runWithMongoEndpoint } = await import('../mongodb/endpoint');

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

test('a browser Action is handed out on the home database only; a server Action runs on both', async () => {
	process.env.MONGODB_CONNECTION_STRING = 'mongodb://home.test/thingtime';
	const run = (id: string, database?: string) => runWithMongoEndpoint(database ? { url: database, savedId: null } : null, () =>
		runAction({ id: 'me' } as any, { action: id, inputs: { word: 'hi' }, ...(id === 'flow' ? { source: 'component' } : {}), execution: 'browser', executionVersion: '1.11.0' }, undefined, { firstPartyActorId: 'me' } as any)) as Promise<any>;
	failure = null;
	for (const home of [undefined, process.env.MONGODB_CONNECTION_STRING]) { const ready = await run('flow', home); assert.equal(ready.status, 'prepared', JSON.stringify(ready)); }
	const refused = await run('flow', 'mongodb://other.test/thingtime');
	assert.deepEqual([refused.ok, refused.status, 'program' in refused], [false, 409, false], JSON.stringify(refused));
	assert.match(refused.error, /home database/);
	assert.equal((await run('act', 'mongodb://other.test/thingtime')).result, 'hi');
});
