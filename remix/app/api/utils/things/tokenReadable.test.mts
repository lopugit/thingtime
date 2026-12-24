import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

// Action steps query through findTokenReadable. Without a read limit it is the
// one query it always was; with a limit, pages count the readable rows.
let rows: any[] = [], calls: any[] = [];
const cursorOf = (match: any) => {
	const call: any = { match };
	calls.push(call);
	const cursor: any = { [Symbol.asyncIterator]: async function* () { yield* rows; }, close: async () => { call.closed = true; },
		project: () => cursor, toArray: async () => rows.slice(call.skip || 0, (call.skip || 0) + (call.limit ?? rows.length)) };
	for (const name of ['sort', 'skip', 'limit', 'batchSize']) cursor[name] = (value: any) => { call[name] = value; return cursor; };
	return cursor;
};
const collection = { find: cursorOf, findOne: async (match: any) => { calls.push({ findOne: match }); return null; } };
mock.module('../mongodb/collections', { namedExports: { getThingsCollection: async () => collection, getHomeThingsCollection: async () => collection, getUsersCollection: async () => collection,
	withMongoTransaction: async () => null, withHomeMongoTransaction: async () => null, STORAGE_CLASS_CONTENT: 'content' } });
mock.module('../mongodb/legacyThingLayout', { namedExports: { legacyThingReadsRequired: async () => false } });
mock.module('../mongodb/endpoint', { namedExports: { isCustomMongoEndpointActive: () => false } });
const { findTokenReadable } = await import('./things');

const date = new Date('2026-12-24T00:00:00Z');
const row = (index: number) => ({ shareId: `row-${index}`, ownerId: 'me', thingtime: ['data'], crystal: {}, schemaVersion: 2, createdAt: date, updatedAt: date, acl: index % 2 ? ['tt:user'] : ['tt:all'] });
const viewer = (pat?: any) => ({ id: 'me', username: 'me', friendIds: new Set(), groupIds: new Set(), ...(pat ? { pat: { tokenId: 'token', onlyCreatedThings: false, sandboxReads: false, visibility: 'all', ...pat } } : {}) }) as any;
const match = { ownerId: 'me', thingtime: 'data' }, page = { sort: { createdAt: -1 as const, shareId: 1 as const }, skip: 2, limit: 3 };
beforeEach(() => { rows = Array.from({ length: 250 }, (_, index) => row(index)); calls = []; });

test('a session and a token without a read limit run the one ordinary query', async () => {
	for (const pat of [undefined, {}, { onlyCreatedThings: true }]) {
		calls = [];
		const found = await findTokenReadable(match, viewer(pat), { ...page, check: () => assert.fail('no cursor') });
		assert.deepEqual(calls, [{ match, ...page }], JSON.stringify(pat));
		assert.deepEqual(found.map((doc) => doc.shareId), ['row-2', 'row-3', 'row-4']);
	}
});
test('a limited token pages over the rows it may read', async () => {
	const ids = async (skip: number, limit: number) => (await findTokenReadable(match, viewer({ visibility: 'private' }), { ...page, skip, limit })).map((doc) => doc.shareId);
	assert.deepEqual(await ids(0, 2), ['row-1', 'row-3']);
	assert.deepEqual(await ids(2, 2), ['row-5', 'row-7']);
	assert.equal((await ids(0, 500)).length, 125);
	assert.deepEqual(await ids(124, 5), ['row-249']);
	assert.ok(calls.filter((call) => call.sort).every((call) => call.closed), 'every cursor is closed');
});
test('a search that runs out of time is an error, never a short list', async () => {
	let left = 2;
	await assert.rejects(findTokenReadable(match, viewer({ visibility: 'private' }), { ...page, skip: 0, limit: 500, check: () => { if (!left--) throw new Error('Time budget exhausted'); } }), /Time budget exhausted/);
	assert.equal(calls.find((call) => call.sort)!.closed, true);
});
