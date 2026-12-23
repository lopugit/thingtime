import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const collections = await import('../mongodb/collections');
const history = await import('../timeline/recordMutation');
const storage = await import('../storage/userStorage');
const layout = await import('../mongodb/legacyThingLayout');
const url = (path: string) => new URL(path, import.meta.url).href;
const session = { inTransaction: () => true };
const action = { _id: 'mongo-act', shareId: 'act', ownerId: 'me', thingtime: ['action'], acl: ['tt:user'], crystal: { name: 'Echo' }, updatedAt: new Date(), createdAt: new Date() };
let root: any = action, rows: any[] = [], refuse = false;
const events: string[] = [];
const runRow = (query: any) => !!query.$or && JSON.stringify(query).includes('receipt');
const things = {
	findOne: async (query: any) => (root && (query.shareId === 'act' || query._id === 'mongo-act') ? root : null),
	findOneAndDelete: async () => { events.push('root'); const gone = root; root = null; return gone; },
	find: (query: any) => {
		// The cascade must not see run rows: the run history goes after it.
		if (!runRow(query) && query.thingtime?.$in?.includes('action-run')) assert.ok(query.thingtime.$nin.includes('action-run'));
		const found = runRow(query) ? rows : [];
		return { project() { return this; }, sort() { return this; }, batchSize() { return this; }, limit() { return this; }, toArray: async () => [...found], async *[Symbol.asyncIterator]() { yield* [] as any[]; } };
	},
	deleteMany: async (query: any) => { if (runRow(query)) { events.push('history'); rows = []; } return {}; },
	updateOne: async () => ({ matchedCount: 1 })
};
mock.module(url('../mongodb/collections.ts'), { namedExports: { ...collections, getThingsCollection: async () => things, getHomeThingsCollection: async () => things,
	withMongoTransaction: async (work: any) => { if (refuse) throw new Error('the cascade failed'); return work(session); } } });
mock.module(url('../timeline/recordMutation.ts'), { namedExports: { ...history, recordThingMutation: async () => ({ event: { id: 'history' } }) } });
mock.module(url('../mongodb/legacyThingLayout.ts'), { namedExports: { ...layout, legacyThingReadsRequired: async () => false } });
mock.module(url('../storage/userStorage.ts'), { namedExports: { ...storage, adjustUserStorageInSession: async () => {}, applyUserStorageDeltasInSession: async () => {} } });
const { deleteThing } = await import(url('./things.ts?run-history'));

test('a failed delete keeps the run history of the Action that remains', async () => {
	rows = [{ _id: 1 }];
	refuse = true;
	await deleteThing('me', 'act').then((result) => assert.equal(result.ok, false), () => {});
	assert.deepEqual([root?.shareId, rows.length, events], ['act', 1, []]);
	refuse = false;
	assert.deepEqual(await deleteThing('me', 'act'), { ok: true });
	assert.deepEqual([root, rows, events], [null, [], ['root', 'history']], 'the history goes after the Action');
});
