import { timeAgo } from '~/components/Feed/feedTypes';
import type { ShellNotificationRow } from '~/components/Shell/shellScope';
import { NOTIFICATION_CATEGORY_META } from '~/schemas/registry';
import { canTurnOff, isMuted, notificationIdentity, type NotificationMuteKey } from '~/schemas/notificationMutes';
import { dontShowAgain, type DontShowAgainRequest } from './notificationMutes.client';
import { NOTIFICATION_HISTORY_PATH } from '~/utils/notificationDestination';
import { isSystemNotification, notificationCategory, notificationEmoji, notificationHeadline, notificationHref, type NotificationItem } from './notificationCore';

// The illustration a test notification carries; no other image is drawn.
export const NOTIFICATION_TEST_IMAGE = '/notification-test.svg';

const absoluteTime = (iso: string): string => {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
};

/**
 * One notification as plain fields: what the history page's row shows, so the
 * native row (NotificationRow.tsx) and the Builder page's row template
 * (schemas/thingtimeApp/notificationsPageComponent.ts) draw the same thing.
 */
export const notificationRowFields = (item: NotificationItem, mutes: readonly NotificationMuteKey[] = []): ShellNotificationRow => {
	const key = notificationIdentity(item);
	const turnedOff = isMuted(mutes, key);
	const headline = notificationHeadline(item);
	const system = isSystemNotification(item);
	const category = NOTIFICATION_CATEGORY_META[notificationCategory(item)];
	const unread = !item.readAt;
	const photo = system ? '' : (item.actorAvatarUrl || '').trim();
	const name = item.actorName || item.actorUsername || '?';
	const rich = !!item.richText;
	return {
		id: item.id,
		label: `${headline.actor ? `${headline.actor} ${headline.text}` : headline.text}${unread ? ' (unread)' : ''}`,
		state: unread ? 'unread' : notificationHref(item) === NOTIFICATION_HISTORY_PATH ? 'quiet' : 'read',
		unread,
		system,
		photo,
		initial: system || photo ? '' : name.trim().charAt(0).toUpperCase() || '?',
		emoji: notificationEmoji(item.type),
		actor: headline.actor || '',
		// A mod team acts as its subspace: it has no username and is not a person.
		actorId: headline.actor && item.actorUsername ? item.actorId : '',
		text: headline.text,
		rich,
		detail: rich || item.type === 'reaction' ? '' : item.detail || item.preview || '',
		error: item.outcome === 'error',
		image: item.image === NOTIFICATION_TEST_IMAGE ? NOTIFICATION_TEST_IMAGE : '',
		time: timeAgo(item.createdAt),
		timeTitle: absoluteTime(item.createdAt),
		createdAt: item.createdAt,
		category: `${category.emoji} ${category.label}`,
		canTurnOff: !turnedOff && canTurnOff(key),
		turnedOff
	};
};

/** "Don't show again" on a bell or history row. */
export const turnOffNotification = (item: NotificationItem): void => {
	const { actor, text } = notificationHeadline(item);
	dontShowAgain({ key: notificationIdentity(item), label: actor ? `${actor} ${text}` : text, actorName: actor });
};

/**
 * What the "Don't show again" link of a push banner does (/notifications?dontShowAgain=<id>).
 * `item` is the viewer's own notification with that id, read from the server:
 * none means the id is unknown or another account's. A link never turns
 * anything off by itself: it asks, because anyone can send a link.
 */
export const dontShowAgainFromLink = (
	item: NotificationItem | null | undefined,
	muted: (key: NotificationMuteKey) => boolean
): { kind: 'missing' } | { kind: 'off'; label: string } | { kind: 'ask'; request: DontShowAgainRequest } => {
	if (!item) return { kind: 'missing' };
	const key = notificationIdentity(item);
	const { actor, text } = notificationHeadline(item);
	const label = actor ? `${actor} ${text}` : text;
	if (muted(key)) return { kind: 'off', label };
	if (!canTurnOff(key)) return { kind: 'missing' };
	return { kind: 'ask', request: { key, label, actorName: actor, confirm: true } };
};
