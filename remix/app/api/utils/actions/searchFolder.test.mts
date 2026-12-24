import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

// A search step with folderId sends the same query as without it, plus one more
// required condition. So it can only return fewer rows, whoever's run it is.

const collections = await import('../mongodb/collections');
const limits = await import('../subscriptions/accountFeatureLimits');
const { DEFAULT_FEATURE_LIMITS } = await import('../subscriptions/featureLimits');
const url = (path: string) => new URL(path, import.meta.url).href;
const at = new Date('2026-12-24T00:00:00Z');
let step: Record<string, unknown> = {}, confined = false, searches: any[] = [];
const action = () => ({
	shareId: 'act', ownerId: 'me', thingtime: ['action'], acl: ['tt:user'], updatedAt: at, createdAt: at,
	crystal: { name: 'Find', inputs: [{ name: 'folder', type: 'string' }], capabilities: [{ capability: 'things.read', schemas: ['place'] }], ...(confined ? { appData: true } : {}), steps: [
		{ op: 'compute', value: { none: null, number: 7 } }, { op: 'things.search', schema: 'place', where: { state: 'open' }, match: { title: 'x' }, ...step }
	] }
});
const schema = { shareId: 'place', ownerId: 'system', thingtime: ['schema'], acl: ['tt:all'], updatedAt: at, createdAt: at, crystal: { name: 'place', fields: [] } };
const none = { sort() { return this; }, skip() { return this; }, limit() { return this; }, project() { return this; }, batchSize() { return this; }, async *[Symbol.asyncIterator]() { yield* [] as unknown[]; }, toArray: async () => [] as unknown[] };
const things = {
	findOne: async (query: any) => (query.shareId === 'act' ? action() : JSON.stringify(query).includes('"place"') ? schema : null),
	find: (query: any) => { if (query.thingtime === 'data') searches.push(query); return none; },
	// A name lookup (things/nameOrder.ts) reads with an aggregation.
	aggregate: () => none,
	insertOne: async () => ({}), deleteOne: async () => ({}), deleteMany: async () => ({})
};
mock.module(url('../mongodb/collections.ts'), { namedExports: { ...collections, getThingsCollection: async () => things, getHomeThingsCollection: async () => things } });
mock.module(url('../subscriptions/accountFeatureLimits.ts'), { namedExports: { ...limits, accountFeatureLimits: async () => DEFAULT_FEATURE_LIMITS } });
mock.module(url('../timeline/actionOutcome.ts'), { namedExports: { actionTimelineRecorder: { begin: async () => null, finish: async () => undefined } } });
mock.module(url('../notifications/notifications.ts'), { namedExports: { emitSystemNotification: async () => {} } });
const { runAction } = await import(url('./execute.ts?search-folder'));
const { appDataPolicy } = await import('./appDataRun');

const approved = { ownerId: 'me', 'crystal.approved': true };
const shared = () => ({ root: { shareId: 'page', ownerId: 'me' }, actions: new Map([['act', action()]]), children: new Map(), data: new Map(), references: new Map() });
const app = {
	folder: async () => ({ ok: true, folderId: 'mine', created: false, root: { id: 'app', ownerId: 'me' } }),
	confine: (id: string) => appDataPolicy(id, { thing: async () => null, folder: async () => null, templated: async () => false }, { rootId: 'app', rootOwnerId: 'me' })
};
const kinds: [string, any, any, Record<string, unknown>][] = [
	['an ordinary run', undefined, undefined, { ownerId: 'me' }],
	['a run from the runner’s own page', undefined, { app }, { ownerId: 'me' }],
	['a shared run', shared, undefined, { ownerId: '' }],
	['a run for somebody else', undefined, { operationPolicy: { step: async () => {}, access: async () => {}, search: async () => [approved] } }, { ownerId: 'me' }],
	['a run confined to an app data folder', undefined, { app, confined: true }, { ownerId: 'me' }]
];
const search = async (extra: Record<string, unknown>, sharedOf: any, context: any, inputs: Record<string, unknown> = {}) => {
	step = extra; confined = !!context?.confined; searches = [];
	const run = await runAction({ id: 'me' } as any, { action: 'act', inputs }, sharedOf?.(), context) as any;
	return { run, query: searches[0] };
};

test('folderId adds one required condition and changes nothing else', async () => {
	for (const [name, sharedOf, context, owner] of kinds) for (const scope of context?.confined ? [{}] : [{}, { scope: 'public' }, { scope: 'system' }]) {
		const label = `${name} ${JSON.stringify(scope)}`;
		const { $and: before, ...rest } = (await search(scope, sharedOf, context)).query;
		if (!('scope' in scope)) assert.equal(rest.ownerId, owner.ownerId, label);
		const { $and: after, ...same } = (await search({ ...scope, folderId: '$input.folder' }, sharedOf, context, { folder: ' chosen ' })).query;
		assert.deepEqual([same, after], [rest, [...before, { folderId: 'chosen' }]], label);
	}
});

test('no folder, or an empty one, is the search without it', async () => {
	for (const [name, sharedOf, context] of kinds) {
		const { run, query } = await search({}, sharedOf, context);
		assert.ok(query, `${name} ${JSON.stringify(run)}`);
		for (const [folderId, inputs] of [['', {}], [null, {}], ['$input.folder', {}], ['$input.folder', { folder: '  ' }], ['$step.1.none', {}]] as const)
			assert.deepEqual((await search({ folderId }, sharedOf, context, inputs)).query, query, `${name} ${folderId}`);
	}
});

test('a confined run stays in its own folder, whatever folder it asks for', async () => {
	const { query } = await search({ folderId: '$input.folder' }, undefined, { app, confined: true }, { folder: 'elsewhere' });
	assert.deepEqual(query.$and.filter((clause: any) => 'folderId' in clause), [{ folderId: 'mine' }, { folderId: 'elsewhere' }]);
});

test('$app.dataFolderId is the folder, and never a shared run’s', async () => {
	assert.deepEqual((await search({ folderId: '$app.dataFolderId' }, undefined, { app })).query.$and.at(-1), { folderId: 'mine' });
	for (const [sharedOf, context] of [[shared, { app }], [undefined, undefined]]) {
		const { run, query } = await search({ folderId: '$app.dataFolderId' }, sharedOf, context);
		assert.deepEqual([run.status, query], ['error', undefined]);
		assert.match(run.error, /app data folder/);
	}
});

test('a value that is not text stops the step instead of searching everywhere', async () => {
	const { run, query } = await search({ folderId: '$step.1.number' }, undefined, undefined);
	assert.deepEqual([run.status, query], ['error', undefined]);
	assert.match(run.error, /folderId resolved to a non-string/);
});
