import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationIdentity, type NotificationMute } from '~/schemas/notificationMutes';
import { describeMute, muteChoices, muteChoicesNote, mutesToSave, type MuteChoiceId } from './noticeMuteCopy';

const comment = notificationIdentity({ type: 'comment', actorId: 'ada', targetId: 'c1', postId: 'p1' });
const label = 'Ada Pine commented on your post';

test('a person’s comment offers that person, that post and the whole type', () => {
	const choices = muteChoices(comment, label, 'Ada Pine');
	assert.deepEqual(choices.map((choice) => choice.label), ['From Ada Pine only', 'This post only', 'All comments']);
	const save = (...ids: MuteChoiceId[]) => mutesToSave(choices, new Set(ids));
	assert.deepEqual(save(), []);
	assert.deepEqual(save('person'), [{ type: 'comment', actorId: 'ada', label }]);
	assert.deepEqual(save('thread'), [{ type: 'comment', subType: 'p1', label }]);
	assert.equal(save('person', 'thread').length, 2);
	assert.deepEqual(save('person', 'type'), [{ type: 'comment' }], 'the whole type covers the rest');
	assert.equal(muteChoicesNote(choices, new Set(['person'])), '');
	assert.match(muteChoicesNote(choices, new Set(['person', 'type'])), /All comments.*already covers/);
	assert.match(muteChoicesNote(choices, new Set(['person', 'thread'])), /Both/);
});

test('a follow has no thread, and a message from the app asks nothing', () => {
	assert.deepEqual(muteChoices(notificationIdentity({ type: 'new-follower', actorId: 'bo', targetId: 'me' }), 'x', 'Bo').map((choice) => choice.id), ['person', 'type']);
	assert.deepEqual(muteChoices(notificationIdentity({ type: 'login-success', title: 'Signed in' }), 'x'), []);
	assert.deepEqual(muteChoices({ surface: 'toast', type: 'toast:info', subType: 'saved', actorId: null }, 'Saved'), []);
});

test('Settings names each mute in plain words', () => {
	const mute = (over: Partial<NotificationMute>): NotificationMute => ({ id: 'm', surface: 'notification', type: 'comment', subType: null, actorId: null, label: null, actorName: null, createdAt: '', ...over });
	assert.deepEqual(describeMute(mute({})), { title: 'Comments', hint: 'All of them' });
	assert.deepEqual(describeMute(mute({ actorId: 'ada', actorName: 'Ada Pine', label })), { title: 'Comments', hint: 'From Ada Pine only' });
	assert.deepEqual(describeMute(mute({ subType: 'p1', label })), { title: 'Comments', hint: `One post: ${label}` });
	assert.deepEqual(describeMute(mute({ surface: 'toast', type: 'toast:file-sync-started', label: 'File sync has started' })), { title: 'File sync has started', hint: 'Message on screen' });
	assert.equal(describeMute(mute({ surface: 'toast', type: 'toast:file-sync-started' })).title, 'file sync started');
});
