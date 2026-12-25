import assert from 'node:assert/strict';
import test from 'node:test';

import type { NotificationItem } from './notificationCore';
import { muteMatches, notificationIdentity, type NotificationMuteKey } from '~/schemas/notificationMutes';
import { muteChoices } from './noticeMuteCopy';
import { NOTIFICATION_TEST_IMAGE, dontShowAgainFromLink, notificationRowFields } from './notificationRowFields';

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

test("the banner's \"Don't show again\" link asks first and never acts for an id that is not the viewer's", () => {
	const none = () => false;
	// The server reads the id among the viewer's own rows: an unknown id, or another account's, gives no row.
	assert.deepEqual(dontShowAgainFromLink(null, none), { kind: 'missing' });
	assert.deepEqual(dontShowAgainFromLink(undefined, none), { kind: 'missing' });

	// A message from the app: nothing to choose, and it still asks.
	const reminder = base({ id: 'lopu-reminder-1', type: 'lopu-reminder', category: 'system', actorId: 'thingtime', actorUsername: null, actorName: null, title: 'Water the garden' });
	const simple = dontShowAgainFromLink(reminder, none);
	assert.equal(simple.kind, 'ask');
	if (simple.kind !== 'ask') return;
	assert.equal(simple.request.confirm, true);
	assert.equal(simple.request.label, 'Water the garden');
	assert.deepEqual(simple.request.key, notificationIdentity(reminder));
	assert.deepEqual(muteChoices(simple.request.key, simple.request.label, simple.request.actorName), []);

	// From a person: the dialog with the person, thread and type tick boxes.
	const person = dontShowAgainFromLink(base({ postId: 'p1', targetId: 'c1' }), none);
	assert.equal(person.kind, 'ask');
	if (person.kind !== 'ask') return;
	assert.equal(person.request.confirm, true);
	assert.deepEqual(
		muteChoices(person.request.key, person.request.label, person.request.actorName).map((choice) => choice.id),
		['person', 'thread', 'type']
	);

	// Already off, by any mute that covers it: it says so and asks nothing.
	const whole: NotificationMuteKey = { surface: 'notification', type: 'comment', subType: null, actorId: null };
	const off = dontShowAgainFromLink(base({ postId: 'p1' }), (key) => muteMatches(whole, key));
	assert.equal(off.kind, 'off');
	assert.equal(dontShowAgainFromLink(reminder, (key) => muteMatches(whole, key)).kind, 'ask', 'a mute of another type does not cover it');

	// A saved message with nothing to name it cannot be turned off.
	assert.deepEqual(dontShowAgainFromLink(base({ type: 'system-message', category: 'system', actorId: 'thingtime', title: '✨', preview: null }), none), { kind: 'missing' });
});
