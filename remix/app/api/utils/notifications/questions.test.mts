import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let saved: any[] = [];
let pushed: any[] = [];
let insertFails = false;
const things = {
	findOne: async () => null,
	insertOne: async (doc: any) => {
		if (insertFails) throw new Error('Synthetic storage failure');
		if (saved.some((other) => JSON.stringify(other.uniqueKeys) === JSON.stringify(doc.uniqueKeys))) throw Object.assign(new Error(), { code: 11000 });
		saved.push(doc);
	},
	updateMany: async (filter: any, { $set }: any) => {
		for (const doc of saved)
			if (doc.ownerId === filter.ownerId && doc.targetId === filter.targetId && doc.readAt === filter.readAt && doc.crystal.type === filter['crystal.type'] && doc.thingtime.includes(filter.thingtime)) Object.assign(doc, $set);
	}
};
mock.module('../mongodb/collections.ts', { namedExports: { getHomeThingsCollection: async () => things, getUsersCollection: async () => things, withHomeMongoTransaction: async (fn: any) => fn({}) } });
mock.module('../auth/users.ts', { namedExports: { getUserNotificationPrefs: async () => ({}) } });
mock.module('./emails.ts', { namedExports: { maybeEmailNotification: async () => {}, emailNotificationsBulk: async () => {} } });
mock.module('./apns.ts', { namedExports: { sendNotificationPush: async (input: any) => { pushed.push(input); } } });
const { emitQuestionNotification, markQuestionNotificationRead } = await import('./questions.ts');

const asked = { recipientId: 'owner', asker: { id: 'agent', username: 'character-1', displayName: 'Map review' }, about: 'Ship the map', question: 'Soft or bold?', href: '/p/task?taskId=t1' };
beforeEach(() => { saved = []; pushed = []; insertFails = false; });

test('a question notifies its addressee once, from the asker, with a link and a push', async () => {
	await emitQuestionNotification('q1', async () => asked);
	await emitQuestionNotification('q1', async () => ({ ...asked, question: 'Changed text' }));
	assert.equal(saved.length, 1);
	assert.equal(pushed.length, 1);
	const [{ ownerId, targetId, readAt, crystal }] = saved;
	assert.deepEqual({ ownerId, targetId, readAt }, { ownerId: 'owner', targetId: 'q1', readAt: null });
	assert.deepEqual(crystal, { type: 'question', actorId: 'agent', actorName: 'Map review', actorUsername: 'character-1', title: 'Ship the map', preview: 'Soft or bold?', detail: 'Soft or bold?', href: '/p/task?taskId=t1' });
	await emitQuestionNotification('q2', async () => asked);
	assert.equal(saved.length, 2);
});
test('credentials in a question are redacted in the row and the push', async () => {
	await emitQuestionNotification('q1', async () => ({ ...asked, question: 'Use Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456 ?' }));
	assert.doesNotMatch(JSON.stringify([saved, pushed]), /abcdefghijklmnop/);
});
test('an answered question sends nothing, also when the answer arrives before the push', async () => {
	await emitQuestionNotification('q1', async () => null);
	assert.equal(saved.length, 0);
	let reads = 0;
	await emitQuestionNotification('q1', async () => (reads++ ? null : asked));
	assert.equal(saved.length, 1);
	assert.equal(pushed.length, 0);
});
test('an answer marks only that question of that person as read', async () => {
	for (const [id, recipientId] of [['q1', 'owner'], ['q2', 'owner'], ['q3', 'friend']]) await emitQuestionNotification(id, async () => ({ ...asked, recipientId }));
	saved.push({ ...saved[0], readAt: null, crystal: { type: 'comment' } });
	await markQuestionNotificationRead('owner', 'q1');
	assert.deepEqual(saved.map((doc) => !!doc.readAt), [true, false, false, false]);
});
test('a failed save never reaches the caller', async () => {
	insertFails = true;
	await emitQuestionNotification('q1', async () => asked);
	assert.equal(pushed.length, 0);
});
