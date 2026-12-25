import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let users: any[] = [];
let lookups = 0;
let lookupFails = false;
let saved: any[] = [];
let pushed: any[] = [];
let emailed: any[] = [];
const things = {
	findOne: async () => null,
	insertOne: async (doc: any) => { saved.push(doc); },
	insertMany: async (docs: any[]) => { saved.push(...docs); },
	find: () => ({ project: () => ({ toArray: async () => {
		lookups += 1;
		if (lookupFails) throw new Error('Synthetic lookup failure');
		return users;
	} }) })
};
mock.module('../mongodb/collections.ts', { namedExports: {
	getHomeThingsCollection: async () => things, getUsersCollection: async () => things, withHomeMongoTransaction: async (fn: any) => fn({})
} });
mock.module('../auth/users.ts', { namedExports: { getUserNotificationPrefs: async () => ({}) } });
mock.module('./emails.ts', { namedExports: {
	maybeEmailNotification: async (input: any) => { emailed.push(input); },
	emailNotificationsBulk: async (_recipients: any, base: any) => { emailed.push(base); }
} });
mock.module('./apns.ts', { namedExports: { sendNotificationPush: async (input: any) => { pushed.push(input); } } });
const { emitNotification, emitNotificationOnce, emitNotificationsBulk, emitSystemNotification } = await import('./notifications.ts');

const actor = { id: 'character', username: 'character-1f2e' };
const input = { recipientId: 'owner', type: 'mention' as const, actor };
const names = () => [saved[0].crystal.actorName, pushed[0].actor.displayName, emailed[0].actor.displayName];
beforeEach(() => {
	users = [{ shareId: 'character', crystal: { username: 'character-1f2e', displayName: 'Map review' } }];
	lookups = 0; lookupFails = false; saved = []; pushed = []; emailed = [];
});

test('the row, the push and the email carry the live display name when the caller gave none', async () => {
	await emitNotification(input);
	assert.deepEqual(names(), ['Map review', 'Map review', 'Map review']);
	assert.equal(saved[0].crystal.actorUsername, 'character-1f2e');
	assert.equal(lookups, 1);
});
test('a once-only and a fan-out notification get the same name with one lookup each', async () => {
	await emitNotificationOnce('event', async () => input);
	assert.deepEqual(names(), ['Map review', 'Map review', 'Map review']);
	assert.equal(lookups, 1);
	saved = []; pushed = []; emailed = []; lookups = 0;
	await emitNotificationsBulk([{ recipientId: 'owner', type: 'comment' }, { recipientId: 'friend', type: 'comment' }], { actor });
	assert.deepEqual(names(), ['Map review', 'Map review', 'Map review']);
	assert.equal(saved.length, 2);
	assert.equal(lookups, 1);
});
test('a given name is kept without a lookup, and Lopu never needs one', async () => {
	await emitNotification({ ...input, actor: { ...actor, displayName: 'Given name' } });
	assert.deepEqual(names(), ['Given name', 'Given name', 'Given name']);
	await emitSystemNotification({ recipientId: 'owner', type: 'login-success', title: 'Signed in' });
	assert.equal(saved[1].crystal.actorName, 'Lopu');
	assert.equal(lookups, 0);
});
test('no display name, or a failed lookup, still saves and sends with the username', async () => {
	users = [];
	await emitNotification(input);
	lookupFails = true;
	await emitNotification(input);
	assert.deepEqual(saved.map((doc) => doc.crystal.actorName), ['character-1f2e', 'character-1f2e']);
	assert.equal(pushed.length, 2);
});
test('nobody is looked up for an empty fan-out or a notification to oneself', async () => {
	await emitNotificationsBulk([{ recipientId: 'character', type: 'comment' }], { actor });
	await emitNotification({ ...input, recipientId: 'character' });
	assert.equal(lookups + saved.length, 0);
});
