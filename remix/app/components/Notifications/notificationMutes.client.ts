import React from 'react';

import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { isMuted, noticeSurfaceOf, sameMuteKey, type NotificationMute, type NotificationMuteInput, type NotificationMuteKey } from '~/schemas/notificationMutes';

// The browser's copy of what this account turned off with "Don't show again".
// One small store: it seeds synchronously from local storage, so a message can
// be checked at the moment it would show, and reads the server again in the
// background. Each account (and origin) has its own copy. The server decides
// again for everything it delivers; this copy only decides what to draw here.

export const NOTIFICATION_MUTES_REQUIREMENTS = { 'api.notifications-mutes': '1.0.0' } as const;
const PATH = '/api/v1/notifications/mutes';
const EMPTY: readonly NotificationMute[] = [];

const cacheKey = (userId: string) => `tt-notification-mutes:${window.location.origin}:${userId}`;

let owner: string | null = null;
let mutes: readonly NotificationMute[] = EMPTY;
// Counts local changes, so a read that started before one cannot undo it.
let changes = 0;
const listeners = new Set<() => void>();

const publish = (next: readonly NotificationMute[]) => {
	mutes = next;
	if (owner) writeLocalCache(cacheKey(owner), next);
	listeners.forEach((listener) => listener());
};

/** Switch to an account. Its stored copy is there at once; no account clears it. */
const use = (userId: string | null) => {
	if (owner === userId) return;
	owner = userId;
	changes++;
	const stored = userId ? readLocalCache<NotificationMute[]>(cacheKey(userId)) : null;
	mutes = Array.isArray(stored) ? stored : EMPTY;
};

const send = async (method: 'GET' | 'POST' | 'DELETE', body?: unknown, query = ''): Promise<any> => {
	await requireThingtimeCapability('api.notifications-mutes', NOTIFICATION_MUTES_REQUIREMENTS['api.notifications-mutes']);
	const response = await fetch(`${PATH}${query}`, {
		method,
		credentials: 'same-origin',
		cache: 'no-store',
		...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
	});
	const data = await response.json().catch(() => null);
	if (!response.ok || !data?.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Please try again in a moment.');
	return data;
};

/** The bell, the history page and Settings read again after a change is saved. */
export const NOTIFICATION_MUTES_CHANGED = 'thingtime:notification-mutes-changed';
const announce = (userId: string) => {
	for (const name of [NOTIFICATION_MUTES_CHANGED, 'thingtime:notification-recorded']) window.dispatchEvent(new CustomEvent(name, { detail: { userId } }));
};

export const isNoticeMuted = (userId: string | undefined, key: NotificationMuteKey): boolean => {
	if (!userId || typeof window === 'undefined') return false;
	use(userId);
	return isMuted(mutes, key);
};

export const refreshNotificationMutes = async (userId: string): Promise<void> => {
	use(userId);
	const started = changes;
	const loaded: NotificationMute[] = [];
	let cursor: string | null = null;
	do {
		const page: any = await send('GET', undefined, `?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
		loaded.push(...page.mutes);
		cursor = page.nextCursor;
	} while (cursor && owner === userId && started === changes);
	if (owner === userId && started === changes) publish(loaded);
};

/** Turn things off now, then save. Returns the saved mutes; throws after undoing the change. */
export const turnOffNotices = async (userId: string, input: NotificationMuteInput[], actorName: string | null = null): Promise<NotificationMute[]> => {
	use(userId);
	changes++;
	const drafts = input.map(
		({ type, subType = null, actorId = null, label = null }, index): NotificationMute => ({
			id: `draft-${changes}-${index}`,
			surface: noticeSurfaceOf(type),
			type,
			subType,
			actorId,
			label,
			actorName: actorId ? actorName : null,
			createdAt: new Date().toISOString()
		})
	);
	const isDraft = (mute: NotificationMute) => drafts.some((draft) => draft.id === mute.id);
	publish([...drafts, ...mutes]);
	try {
		const saved: NotificationMute[] = (await send('POST', { mutes: input })).mutes;
		if (owner === userId) {
			changes++;
			publish([...saved, ...mutes.filter((mute) => !isDraft(mute) && !saved.some((other) => sameMuteKey(other, mute)))]);
			announce(userId);
		}
		return saved;
	} catch (error) {
		if (owner === userId) publish(mutes.filter((mute) => !isDraft(mute)));
		throw error;
	}
};

/** Turn the named mutes, or everything, back on. Throws after undoing the change. */
export const turnOnNotices = async (userId: string, which: string[] | 'all'): Promise<void> => {
	use(userId);
	changes++;
	const removed = which === 'all' ? mutes : mutes.filter((mute) => which.includes(mute.id));
	publish(which === 'all' ? EMPTY : mutes.filter((mute) => !which.includes(mute.id)));
	try {
		await send('DELETE', which === 'all' ? { all: true } : { ids: which });
		changes++;
		if (owner === userId) {
			// A read that ended before the server deleted them put these rows back.
			publish(mutes.filter((mute) => !removed.some((gone) => gone.id === mute.id)));
			announce(userId);
		}
	} catch (error) {
		if (owner === userId) publish([...mutes, ...removed].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
		throw error;
	}
};

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => void listeners.delete(listener);
};

/** What `userId` turned off, newest first. Repaints on every change. */
export const useNotificationMutes = (userId: string | undefined): readonly NotificationMute[] =>
	React.useSyncExternalStore(
		subscribe,
		() => {
			use(userId || null);
			return mutes;
		},
		() => EMPTY
	);

/** Another tab saved a change: take its copy. */
export const adoptStoredMutes = (userId: string, storageKey: string | null): void => {
	if (owner !== userId || storageKey !== cacheKey(userId)) return;
	changes++;
	mutes = readLocalCache<NotificationMute[]>(storageKey) || EMPTY;
	listeners.forEach((listener) => listener());
};

/** One press of "Don't show again": what was shown, and who it was from. */
export type DontShowAgainRequest = {
	key: NotificationMuteKey;
	label: string;
	actorName?: string | null;
	// Ask first, even for a message from the app: the press was not on this screen (a banner's link).
	confirm?: boolean;
};
export const DONT_SHOW_AGAIN = 'thingtime:dont-show-again';
export const dontShowAgain = (request: DontShowAgainRequest) => window.dispatchEvent(new CustomEvent(DONT_SHOW_AGAIN, { detail: request }));
