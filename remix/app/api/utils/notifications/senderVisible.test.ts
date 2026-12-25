import assert from 'node:assert/strict';
import test from 'node:test';

import { notificationHeadline, type NotificationItem } from '~/components/Notifications/notificationCore';
import { describeMute, muteChoices } from '~/components/Notifications/noticeMuteCopy';
import { EMAIL_DEFAULT_OFF_TYPES, NOTIFICATION_TYPES, normalizeNotificationPrefs, type NotificationType } from '~/schemas/registry';
import { isPersonNotification } from '~/schemas/notificationMutes';
import { renderNotificationEmailTemplate } from '../email/templates';
import { buildApnsPayload } from './apns';

const alert = (type: NotificationType, title: string | null) =>
	buildApnsPayload({ recipientId: 'owner', notificationId: 'n1', type, title, preview: 'Soft or bold?', actor: { id: 'a1', username: 'character-1', displayName: 'Map review' } }).aps.alert as { title: string; subtitle?: string; body?: string };
const email = (type: string, headline: string | null) =>
	renderNotificationEmailTemplate({ type, actorName: 'Map review', headline, preview: 'Soft or bold?', ctaUrl: 'https://thingtime.test/p/1', ctaLabel: 'Open', settingsUrl: 'https://thingtime.test/settings' });
const row = (type: string, title: string | null) => ({ type, title, preview: 'Soft or bold?', actorId: 'a1', actorName: 'Map review', actorUsername: 'character-1' }) as NotificationItem;

test('a title never replaces the sender, except on a system note', () => {
	for (const type of NOTIFICATION_TYPES) {
		const push = alert(type, 'Ship the map');
		if (!isPersonNotification(type)) {
			assert.equal(push.title, 'Ship the map', type);
			assert.equal(email(type, 'Ship the map').subject, 'Ship the map', type);
			continue;
		}
		assert.match(push.title, /^Map review /, type);
		assert.equal(push.subtitle, 'Ship the map', type);
		// A removal email says “A moderator” on purpose.
		if (type === 'subspace-post-removed') continue;
		const { subject, text } = email(type, 'Ship the map');
		assert.match(subject, /Map review/, type);
		assert.match(text.split('\n')[0], /Map review/, type);
	}
	assert.equal(alert('mention', null).subtitle, undefined);
});

test('questions and connection messages say what they are about', () => {
	assert.deepEqual(notificationHeadline(row('question', 'Ship the map')), { actor: 'Map review', text: 'has a question about “Ship the map”' });
	assert.deepEqual(notificationHeadline(row('question', null)), { actor: 'Map review', text: 'has a question for you' });
	assert.equal(email('question', 'Ship the map').subject, 'Map review has a question about “Ship the map”');
	assert.deepEqual(notificationHeadline(row('connection-message', 'Build finished')), { actor: 'Map review', text: 'sent you: Build finished' });
	assert.deepEqual(alert('question', 'Ship the map'), { title: 'Map review has a question for you', subtitle: 'Ship the map', body: 'Soft or bold?' });
});

test('both kinds push by default, and email is opt-in', () => {
	const prefs = normalizeNotificationPrefs(null);
	for (const type of ['question', 'connection-message']) {
		assert.equal(prefs.push[type], true);
		assert.equal(prefs.email[type], false);
		assert.ok(EMAIL_DEFAULT_OFF_TYPES.includes(type));
	}
});

test('turning off one connection names that connection, not a person', () => {
	const [choice] = muteChoices({ surface: 'notification', type: 'connection-message', subType: null, actorId: 'token:t1' }, 'label', 'Connection “CI”');
	assert.deepEqual([choice.label, choice.hint], ['From Connection “CI” only', 'Other messages from your connections still show.']);
	const mute = { id: 'm1', surface: 'notification' as const, type: 'connection-message', subType: null, actorId: 'token:t1', label: 'Connection “CI” sent you: Build finished', actorName: null, createdAt: '' };
	assert.equal(describeMute(mute).hint, 'From one connection only: Connection “CI” sent you: Build finished');
	assert.equal(describeMute({ ...mute, type: 'comment', actorName: 'Rick', label: 'Rick commented' }).hint, 'From Rick only');
});
