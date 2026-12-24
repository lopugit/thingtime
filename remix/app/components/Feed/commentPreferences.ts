import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';

// Per-browser comment preferences (Settings → Things → Comments). Synchronous
// localStorage store (the mentionPreferences pattern) so every post card knows
// on its FIRST paint whether its conversation starts open — no flash of a
// closed panel that then opens.
//
// Conversation pages (/post/:id, /media/:id, a Thing's discussion) always open
// their comments; these preferences govern the cards in feeds and lists.

export type CommentPreferences = {
	// show each post's comments + the comment box without clicking 💬
	openByDefault: boolean;
	// how many comments a conversation shows before "Show previous comments"
	initialCount: number;
	// write comments and replies in the full editor (formatting, attachments,
	// tags) instead of the one-line box
	fullEditor: boolean;
};

export const COMMENT_INITIAL_COUNTS = [1, 2, 3, 5, 10] as const;
export const COMMENT_PREFERENCES_KEY = 'tt-comment-preferences-v1';
export const DEFAULT_COMMENT_PREFERENCES: CommentPreferences = { openByDefault: true, initialCount: 5, fullEditor: true };
const CHANGE_EVENT = 'tt-comment-preferences';

export const normalizeCommentPreferences = (value: unknown): CommentPreferences => {
	const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const count = Number(record.initialCount);
	return {
		openByDefault: typeof record.openByDefault === 'boolean' ? record.openByDefault : DEFAULT_COMMENT_PREFERENCES.openByDefault,
		initialCount: (COMMENT_INITIAL_COUNTS as readonly number[]).includes(count) ? count : DEFAULT_COMMENT_PREFERENCES.initialCount,
		fullEditor: typeof record.fullEditor === 'boolean' ? record.fullEditor : DEFAULT_COMMENT_PREFERENCES.fullEditor
	};
};

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

const browserStorage = (): PreferenceStorage | null => (typeof window === 'undefined' ? null : window.localStorage);

let cachedRaw: string | null | undefined;
let cachedValue = DEFAULT_COMMENT_PREFERENCES;

export const readCommentPreferences = (storage: PreferenceStorage | null = browserStorage()): CommentPreferences => {
	let raw: string | null = null;
	try {
		raw = storage ? storage.getItem(COMMENT_PREFERENCES_KEY) : null;
	} catch {
		// storage disabled: the in-memory value written by this tab stays current
		return cachedValue;
	}
	if (raw === cachedRaw) return cachedValue;
	cachedRaw = raw;
	try {
		cachedValue = normalizeCommentPreferences(raw ? JSON.parse(raw) : null);
	} catch {
		cachedValue = DEFAULT_COMMENT_PREFERENCES;
	}
	return cachedValue;
};

export const writeCommentPreferences = (patch: Partial<CommentPreferences>, storage: PreferenceStorage | null = browserStorage()): CommentPreferences => {
	const next = normalizeCommentPreferences({ ...readCommentPreferences(storage), ...patch });
	const serialized = JSON.stringify(next);
	try {
		if (!storage) throw new Error('no storage');
		setItemMakingRoom(storage, COMMENT_PREFERENCES_KEY, serialized);
	} catch {
		cachedRaw = serialized;
		cachedValue = next;
	}
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
	return next;
};

const subscribe = (listener: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null || event.key === COMMENT_PREFERENCES_KEY) listener();
	};
	window.addEventListener(CHANGE_EVENT, listener);
	window.addEventListener('storage', onStorage);
	return () => {
		window.removeEventListener(CHANGE_EVENT, listener);
		window.removeEventListener('storage', onStorage);
	};
};

export const useCommentPreferences = (): CommentPreferences =>
	React.useSyncExternalStore(subscribe, () => readCommentPreferences(), () => DEFAULT_COMMENT_PREFERENCES);

// The single rule PostCard uses for its first paint: a conversation page or
// the subspace "expand all comments" view always opens; any other card follows
// the viewer's preference.
export const commentsStartOpen = (input: { conversationPage?: boolean; expandAll?: boolean; preferences: CommentPreferences }): boolean =>
	!!input.conversationPage || !!input.expandAll || input.preferences.openByDefault;
