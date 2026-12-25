import assert from 'node:assert/strict';
import test from 'node:test';
import { NOTIFICATION_TYPES } from './registry';
import { TURNED_OFF_NOTICE_TYPE, canTurnOff, failureMark, isMuted, isPersonNotification, muteKeysFor, normalizeNoticeText, noticeIdentity, notificationIdentity, parseMuteInput, type NotificationMuteKey } from './notificationMutes';

const mute = (type: string, subType: string | null = null, actorId: string | null = null): NotificationMuteKey => ({ surface: 'notification', type, subType, actorId });

test('a derived key ignores names, numbers, emoji, case and spacing', () => {
	assert.equal(normalizeNoticeText('  Saved “Tomato bed”  ✨ '), 'saved *');
	assert.equal(normalizeNoticeText('Saved "Peas" ✨'), 'saved *');
	assert.equal(normalizeNoticeText('12 files, 3.5 MB sent to @ada_pine 🎉'), '# files, # mb sent to *');
	assert.equal(normalizeNoticeText('👩‍👩‍👧 Family group ready 🇦🇺 1️⃣'), 'family group ready #');
	assert.equal(normalizeNoticeText('Couldn’t copy — it’s busy'), 'couldn’t copy — it’s busy');
	assert.equal(normalizeNoticeText("Couldn't open 'My page' today"), "couldn't open * today");
	assert.equal(normalizeNoticeText('s/tide_pools now belongs to @bo 👑'), '* now belongs to *');
	assert.equal(normalizeNoticeText('Joined #general-2 🎉'), 'joined *');
	assert.equal(normalizeNoticeText('Copy this link: https://example.test/p/1?a=2'), 'copy this link: *');
	assert.equal(normalizeNoticeText(undefined), '');
	assert.ok(normalizeNoticeText('word '.repeat(200)).length <= 200);
});

test('a toast is keyed by status and title, then by description, and explicit keys win', () => {
	assert.deepEqual(noticeIdentity({ status: 'info', description: 'Device File Syncing has been started for all configs' }), {
		surface: 'toast', type: 'toast:info', subType: 'device file syncing has been started for all configs', actorId: null
	});
	assert.equal(noticeIdentity({ title: 'Hello' }).type, 'toast:note');
	assert.deepEqual(noticeIdentity({ type: 'toast:file-sync', title: 'Anything 12' }), { surface: 'toast', type: 'toast:file-sync', subType: null, actorId: null });
	assert.equal(noticeIdentity({ type: 'toast:x', subType: 'one' }).subType, 'one');
	// A success and an error with the same words are different kinds.
	assert.notDeepEqual(noticeIdentity({ status: 'error', title: 'A' }), noticeIdentity({ status: 'success', title: 'A' }));
});

test('a mute matches by type, then by sub type and person when it names them', () => {
	const key = mute('comment', 'post-1', 'ada');
	assert.ok(isMuted([mute('comment')], key));
	assert.ok(isMuted([mute('comment', null, 'ada')], key));
	assert.ok(isMuted([mute('comment', 'post-1')], key));
	assert.ok(isMuted([mute('comment', 'post-1', 'ada')], key));
	assert.ok(!isMuted([mute('comment', null, 'bo'), mute('comment', 'post-2'), mute('comment', 'post-1', 'bo'), mute('reply')], key));
	assert.ok(!isMuted([{ ...mute('comment'), surface: 'toast' }], key));
	assert.ok(!isMuted([mute('comment', 'post-1')], mute('comment')), 'a narrow mute never silences the whole type');
	// The server's constant-size lookup asks for exactly the mutes that match.
	assert.equal(muteKeysFor(key).length, 4);
	for (const candidate of muteKeysFor(key)) assert.ok(isMuted([candidate], key));
	assert.equal(muteKeysFor(mute('login-success')).length, 1);
});

test('stored notifications use the person, the thread or the title', () => {
	assert.deepEqual(notificationIdentity({ type: 'comment', actorId: 'ada', targetId: 'c1', postId: 'p1' }), mute('comment', 'p1', 'ada'));
	assert.deepEqual(notificationIdentity({ type: 'chat-message', actorId: 'ada', targetId: 'chat1' }), mute('chat-message', 'chat1', 'ada'));
	assert.deepEqual(notificationIdentity({ type: 'new-follower', actorId: 'bo', targetId: 'me' }), mute('new-follower', null, 'bo'));
	assert.deepEqual(notificationIdentity({ type: 'post-from-friend', actorId: 'bo', postId: 'p2' }), mute('post-from-friend', null, 'bo'));
	assert.deepEqual(notificationIdentity({ type: 'action-run', actorId: 'thingtime', title: '⚡ “Water” ran 3 times' }), mute('action-run', '* ran # times'));
	assert.deepEqual(notificationIdentity({ type: 'login-success', actorId: 'thingtime', title: 'Signed in' }), mute('login-success'));
	for (const type of NOTIFICATION_TYPES) assert.equal(typeof isPersonNotification(type), 'boolean');
});

test('a saved toast has the same key as the toast itself', () => {
	const live = noticeIdentity({ status: 'success', title: 'Saved “Peas” ✨' });
	assert.deepEqual(notificationIdentity({ type: 'system-message', title: 'Saved “Peas” ✨', outcome: 'ok' }), live);
	assert.deepEqual(notificationIdentity({ type: 'system-message', title: 'x', noticeType: live.type, noticeSubType: live.subType }), live);
	assert.deepEqual(notificationIdentity({ type: 'system-message', title: 'x', noticeType: 'chat-message', noticeSubType: 'chat1' }), mute('chat-message', 'chat1'));
});

test('turning one error off leaves every other error on', () => {
	const error = (description?: string) => noticeIdentity({ status: 'error', title: 'That didn’t work 😔', description });
	const off = [error('Pick a date first.')];
	assert.equal(isMuted(off, error('Pick a date first.')), true);
	for (const other of [error('The address was not found.'), error()]) assert.equal(isMuted(off, other), false);
	assert.equal(isMuted([error()], error('Pick a date first.')), false);
	// The same reason with another number is still the same error.
	assert.deepEqual(error('Row 4 is empty.'), error('Row 5 is empty.'));
	// The reason itself is not part of the key.
	assert.doesNotMatch(error('Token abc-secret was refused.').subType || '', /secret|token|refused/);
	assert.equal(noticeIdentity({ status: 'error', title: '😔' }).subType, null);
	// An older history row holds the reason but no key.
	assert.deepEqual(notificationIdentity({ type: 'system-message', title: 'That didn’t work 😔', detail: 'Pick a date first.', outcome: 'error' }), off[0]);
	// Two Actions that fail for the same reason are two messages.
	const press = (action: string) => noticeIdentity({ status: 'error', title: 'That didn’t work 😔', description: 'No access.', subType: `${action} ${failureMark('No access.')}` });
	assert.equal(isMuted([press('save-stop')], press('delete-stop')), false);
	// Other messages keep their title as the key.
	assert.deepEqual(noticeIdentity({ status: 'success', title: 'Saved', description: 'One' }), noticeIdentity({ status: 'success', title: 'Saved', description: 'Two' }));
});

test('the confirmation, and a message with no words, offer nothing to turn off', () => {
	assert.equal(canTurnOff(noticeIdentity({ type: TURNED_OFF_NOTICE_TYPE })), false);
	assert.equal(canTurnOff(noticeIdentity({ status: 'info', title: '✨' })), false, 'turning this off would hide every info message');
	assert.equal(canTurnOff(noticeIdentity({ status: 'info', title: 'Saved' })), true);
	assert.equal(canTurnOff(mute('login-success')), true);
});

test('request parsing refuses unknown keys, bad types and the saved-toast type', () => {
	assert.deepEqual(parseMuteInput({ type: 'comment', actorId: 'ada' }), { ...mute('comment', null, 'ada'), label: null });
	assert.equal(parseMuteInput({ type: 'toast:info', subType: 'x', label: 'X' })?.surface, 'toast');
	for (const bad of [null, [], {}, { type: 'system-message' }, { type: TURNED_OFF_NOTICE_TYPE }, { type: 'Bad Type' }, { type: 'comment', surface: 'toast' }, { type: 'comment', subType: 'x'.repeat(201) }, { type: 'comment', actorId: 4 }, { type: 'comment', ownerId: 'x' }])
		assert.equal(parseMuteInput(bad), null, JSON.stringify(bad));
});
