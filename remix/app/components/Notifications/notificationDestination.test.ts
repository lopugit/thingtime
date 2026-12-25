import assert from 'node:assert/strict';
import test from 'node:test';

import { notificationDoc, SYSTEM_NOTIFICATION_ACTOR, type EmitNotificationInput } from '~/api/utils/notifications/notifications';
import { buildApnsPayload } from '~/api/utils/notifications/apns';
import { NOTIFICATION_TYPES, type NotificationType } from '~/schemas/registry';
import { NOTIFICATION_HISTORY_PATH, notificationDestination } from '~/utils/notificationDestination';

const rick = { id: 'rick-id', username: 'rick', displayName: 'Rick' }, mods = { id: 'space', displayName: 's/cats mods' };
type Written = Partial<EmitNotificationInput> & { opens: string };

// What the server writes for each kind (every emitNotification… call), and the
// page a click opens. A new kind fails here until it has a row and a page.
const ROWS: Record<NotificationType, Written[]> = {
	'device-alert': [{ actor: SYSTEM_NOTIFICATION_ACTOR, targetId: 'mac', href: '/things?device=mac', opens: '/things?device=mac' }],
	'chat-message': [
		{ targetId: 'c1', href: '/messages?chat=c1', opens: '/messages?chat=c1' },
		{ targetId: 'c1', href: '/messages?chat=c1&thread=m1', opens: '/messages?chat=c1&thread=m1' }
	],
	'chat-request': [{ targetId: 'c1', href: '/messages?view=requests', opens: '/messages?view=requests&chat=c1' }],
	'friend-request': [{ targetId: 'rick-id', opens: '/profile/rick' }],
	'friend-accepted': [{ targetId: 'rick-id', opens: '/profile/rick' }],
	'new-follower': [{ targetId: 'rick-id', opens: '/profile/rick' }],
	'post-from-followed': [{ targetId: 'p1', postId: 'p1', opens: '/post/p1' }],
	'post-from-friend': [{ targetId: 'p1', postId: 'p1', opens: '/post/p1' }],
	comment: [{ targetId: 'comment', postId: 'p1', opens: '/post/p1?comment=comment' }],
	reply: [{ targetId: 'reply', postId: 'comment', opens: '/post/comment?comment=reply' }],
	reaction: [{ targetId: 'p1', postId: 'p1', preview: '🔥', opens: '/post/p1' }],
	share: [{ targetId: 'share', postId: 'share', opens: '/post/share' }],
	mention: [
		{ targetId: 'p1', postId: 'p1', opens: '/post/p1' },
		{ targetId: 'comment', postId: 'p1', opens: '/post/p1?comment=comment' },
		{ targetId: 'c1', href: '/messages?chat=c1', opens: '/messages?chat=c1' }
	],
	question: [{ targetId: 'q1', title: 'Ship the map', href: '/p/task-page?taskId=t1', opens: '/p/task-page?taskId=t1' }],
	'connection-message': [
		{ actor: { id: 'token:t1', displayName: 'Connection “CI”' }, title: 'Build finished', href: '/things', opens: '/things' },
		{ actor: { id: 'token:t1', displayName: 'Connection “CI”' }, title: 'Build finished', opens: NOTIFICATION_HISTORY_PATH }
	],
	// Nothing sends this kind yet: it opens the person who caused it.
	groups: [{ targetId: 'g1', opens: '/profile/rick' }],
	'subspace-join-request': [{ targetId: 'space', preview: 's/cats · asked to join', opens: '/s/cats' }],
	'subspace-join-accepted': [{ actor: mods, targetId: 'space', preview: 's/cats · you are in', opens: '/s/cats' }],
	'subspace-post-removed': [{ actor: mods, targetId: 'p1', postId: 'p1', preview: 's/cats · spam', opens: '/post/p1' }],
	'subspace-report': [{ targetId: 'p1', postId: 'p1', preview: 's/cats · spam', opens: '/post/p1' }],
	'subspace-role': [{ targetId: 'space', preview: 's/cats · you are now a moderator', opens: '/s/cats' }],
	'subspace-ban': [{ actor: mods, targetId: 'space', preview: 's/cats · you were banned', opens: '/s/cats' }],
	'action-run': [
		{ actor: SYSTEM_NOTIFICATION_ACTOR, href: '/actions/digest', opens: '/actions/digest' },
		{ actor: SYSTEM_NOTIFICATION_ACTOR, href: '/things?folder=f1', opens: '/things?folder=f1' }
	],
	'recording-reminder': [{ actor: SYSTEM_NOTIFICATION_ACTOR, targetId: 'todo', href: '/lopu/recordings', opens: '/lopu/recordings' }],
	'lopu-reminder': [{ actor: SYSTEM_NOTIFICATION_ACTOR, targetId: 't1', href: '/thing/t1', opens: '/thing/t1' }],
	'lopu-message': [{ actor: SYSTEM_NOTIFICATION_ACTOR, targetId: 'm1', href: '/lopu/c1', opens: '/lopu/c1' }],
	'login-success': [{ actor: SYSTEM_NOTIFICATION_ACTOR, href: '/settings', opens: '/settings' }],
	'agent-request': [{ actor: SYSTEM_NOTIFICATION_ACTOR, href: '/agent-requests?request=r1', opens: '/agent-requests?request=r1' }],
	'system-message': [
		{ actor: SYSTEM_NOTIFICATION_ACTOR, href: '/messages?chat=c1', opens: '/messages?chat=c1' },
		// "Account created": a note about nothing that can be opened.
		{ actor: SYSTEM_NOTIFICATION_ACTOR, title: 'Account created', opens: NOTIFICATION_HISTORY_PATH }
	]
};

test('every notification kind the server writes opens its own page, from a click and from a push', () => {
	for (const type of NOTIFICATION_TYPES) {
		const rows = ROWS[type];
		assert.ok(rows?.length, `${type} has no destination: add the row the server writes and the page it opens`);
		for (const { opens, ...written } of rows) {
			const input = { recipientId: 'olive', type, actor: rick, ...written } as EmitNotificationInput;
			const { crystal, targetId } = notificationDoc(input, new Date());
			assert.equal(notificationDestination({ ...crystal, targetId }), opens, type);
			assert.equal(buildApnsPayload({ ...input, notificationId: 'n1' }).url, opens, `${type} push`);
		}
	}
});

test('an older or damaged row opens what it still names, else the notification history', () => {
	assert.equal(notificationDestination({ type: 'chat-request', href: '/messages?view=requests' }), '/messages?view=requests');
	assert.equal(notificationDestination({ type: 'chat-message' }), '/messages');
	assert.equal(notificationDestination({ type: 'comment', postId: 'p/1' }), '/post/p%2F1');
	assert.equal(notificationDestination({ type: 'comment', actorUsername: 'rick' }), '/profile/rick');
	assert.equal(notificationDestination({ type: 'subspace-role', targetId: 'space', preview: 'no slug' }), NOTIFICATION_HISTORY_PATH);
	assert.equal(notificationDestination({ type: 'a-kind-this-version-does-not-know' }), NOTIFICATION_HISTORY_PATH);
	assert.equal(notificationDestination({ type: 'system-message', href: '/\\evil.example' }), NOTIFICATION_HISTORY_PATH);
});
