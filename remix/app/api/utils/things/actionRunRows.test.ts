import assert from 'node:assert/strict';
import test from 'node:test';

import { deleteRunRows } from './actionRunRows';

test('more run rows than the delete cascade walks go in bounded batches, and nothing else does', async () => {
	const row = (_id: number, targetId: string, thingtime: string, family?: string) => ({ _id, targetId, thingtime: [thingtime], crystal: { family } });
	const runs = Array.from({ length: 10_500 }, (_, index) => (index % 2 ? row(index, 'act', 'action-run') : row(index, 'act', 'acl-entry', 'receipt')));
	const kept = [row(-1, 'act', 'comment'), row(-2, 'act', 'acl-entry', 'run'), row(-3, 'act', 'acl-entry'), row(-4, 'other', 'action-run')];
	let rows: any[] = [...runs, ...kept];
	const batches: number[] = [];
	const matches = (query: any) => (doc: any) => doc.targetId === query.targetId && query.thingtime.$in.includes(doc.thingtime[0]) &&
		query.$or.some((part: any) => ('thingtime' in part ? doc.thingtime[0] === part.thingtime : doc.crystal.family === part['crystal.family']));
	await deleteRunRows({
		find: (query: any) => ({ limit: (count: number) => ({ toArray: async () => rows.filter(matches(query)).slice(0, count) }) }),
		deleteMany: async (query: any) => { const ids = new Set(query._id.$in); batches.push(ids.size); rows = rows.filter((doc) => !(ids.has(doc._id) && matches(query)(doc))); }
	}, 'act');
	assert.deepEqual(rows, kept);
	assert.equal(Math.max(...batches), 1000);
});
