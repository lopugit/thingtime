import assert from 'node:assert/strict';
import test from 'node:test';

import type { NotificationItem } from './notificationCore';
import { NOTIFICATION_TEST_IMAGE, notificationRowFields } from './notificationRowFields';

const base = (over: Partial<NotificationItem>): NotificationItem =>
	({
		id: 'n1',
		type: 'comment',
		category: 'social',
		readAt: null,
		createdAt: '2026-12-18T01:00:00.000Z',
		actorId: 'u1',
		actorUsername: 'ada',
		actorName: 'ada lovelace',
		actorAvatarUrl: null,
		preview: 'Love this',
		detail: null,
		...over
	}) as NotificationItem;

test('notification row fields: a person, unread, with a detail line', () => {
	const row = notificationRowFields(base({}));
	assert.equal(row.state, 'unread');
	assert.equal(row.unread, true);
	assert.equal(row.system, false);
	assert.equal(row.photo, '');
	assert.equal(row.initial, 'A');
	assert.ok(row.actor);
	assert.equal(row.actorId, 'u1');
	assert.equal(notificationRowFields(base({ type: 'subspace-ban', actorId: 'space', actorUsername: null })).actorId, '', 'a mod team is not a person');
	assert.ok(row.label.endsWith(' (unread)'));
	assert.equal(row.detail, 'Love this');
	assert.equal(row.rich, false);
	assert.equal(row.image, '');
	assert.ok(row.time && row.category.includes(' '));
});

test('notification row fields: a photo replaces the letter; reactions have no detail; errors are flagged', () => {
	const photo = notificationRowFields(base({ actorAvatarUrl: ' https://example.com/a.png ' }));
	assert.equal(photo.photo, 'https://example.com/a.png');
	assert.equal(photo.initial, '');
	assert.equal(notificationRowFields(base({ type: 'reaction', preview: '❤️' })).detail, '');
	assert.equal(notificationRowFields(base({ outcome: 'error' } as Partial<NotificationItem>)).error, true);
});

test('notification row fields: a read note from Lopu with a rich body and the test picture', () => {
	const row = notificationRowFields(
		base({ type: 'system', category: 'system', readAt: '2026-12-18T02:00:00.000Z', actorAvatarUrl: 'https://example.com/a.png', richText: '**hi**', image: NOTIFICATION_TEST_IMAGE } as Partial<NotificationItem>)
	);
	assert.equal(row.system, true);
	assert.equal(row.actorId, '');
	assert.equal(row.photo, '');
	assert.equal(row.initial, '');
	assert.equal(row.rich, true);
	assert.equal(row.detail, '');
	assert.equal(row.image, NOTIFICATION_TEST_IMAGE);
	assert.equal(row.unread, false);
	assert.ok(!row.label.endsWith('(unread)'));
	// Any other picture is not drawn.
	assert.equal(notificationRowFields(base({ image: 'https://example.com/x.png' } as Partial<NotificationItem>)).image, '');
});

test('notification row fields: a row offers "Don\'t show again", or says it is off', () => {
	const mute = { surface: 'notification' as const, type: 'comment', subType: null, actorId: 'u1' };
	assert.deepEqual([notificationRowFields(base({})).canTurnOff, notificationRowFields(base({})).turnedOff], [true, false]);
	assert.deepEqual([notificationRowFields(base({}), [mute]).canTurnOff, notificationRowFields(base({}), [mute]).turnedOff], [false, true]);
	assert.equal(notificationRowFields(base({ actorId: 'u2' }), [mute]).canTurnOff, true);
	const confirmation = notificationRowFields(base({ type: 'system-message', category: 'system', title: 'Turned off', noticeType: 'toast:turned-off' }));
	assert.deepEqual([confirmation.canTurnOff, confirmation.turnedOff], [false, false]);
});
