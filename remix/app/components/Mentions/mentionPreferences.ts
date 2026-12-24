import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';

// Per-browser @mention suggestion preferences (Settings → Things → Mentions).
// Synchronous localStorage store (the filePreviewPreferences pattern) so the
// app-wide autocomplete knows on its very first keystroke whether to open.
// These control SUGGESTIONS only: a typed `@username` is always a mention —
// it still links and notifies exactly as the shared grammar says.

export type MentionSuggestionPreferences = {
	// open the people dropdown while typing `@name` anywhere
	enabled: boolean;
	// also in one-line fields (titles, captions, bios); multi-line fields,
	// rich text and messages are governed by `enabled` alone
	singleLineFields: boolean;
	// how many people the dropdown lists
	maxResults: number;
};

export const MENTION_RESULT_COUNTS = [4, 6, 8, 10] as const;
export const MENTION_PREFERENCES_KEY = 'tt-mention-preferences-v1';
export const DEFAULT_MENTION_PREFERENCES: MentionSuggestionPreferences = { enabled: true, singleLineFields: true, maxResults: 6 };
const CHANGE_EVENT = 'tt-mention-preferences';

export const normalizeMentionPreferences = (value: unknown): MentionSuggestionPreferences => {
	const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const flag = (key: 'enabled' | 'singleLineFields') => (typeof record[key] === 'boolean' ? (record[key] as boolean) : DEFAULT_MENTION_PREFERENCES[key]);
	const count = Number(record.maxResults);
	return {
		enabled: flag('enabled'),
		singleLineFields: flag('singleLineFields'),
		maxResults: (MENTION_RESULT_COUNTS as readonly number[]).includes(count) ? count : DEFAULT_MENTION_PREFERENCES.maxResults
	};
};

let cachedRaw: string | null | undefined;
let cachedValue = DEFAULT_MENTION_PREFERENCES;

export const readMentionPreferences = (): MentionSuggestionPreferences => {
	let raw: string | null = null;
	try {
		raw = typeof window === 'undefined' ? null : window.localStorage.getItem(MENTION_PREFERENCES_KEY);
	} catch {
		// storage disabled: the in-memory value written by this tab stays current
		return cachedValue;
	}
	if (raw === cachedRaw) return cachedValue;
	cachedRaw = raw;
	try {
		cachedValue = normalizeMentionPreferences(raw ? JSON.parse(raw) : null);
	} catch {
		cachedValue = DEFAULT_MENTION_PREFERENCES;
	}
	return cachedValue;
};

export const writeMentionPreferences = (patch: Partial<MentionSuggestionPreferences>): void => {
	const next = normalizeMentionPreferences({ ...readMentionPreferences(), ...patch });
	try {
		setItemMakingRoom(window.localStorage, MENTION_PREFERENCES_KEY, JSON.stringify(next));
	} catch {
		cachedRaw = JSON.stringify(next);
		cachedValue = next;
	}
	window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
};

const subscribe = (listener: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null || event.key === MENTION_PREFERENCES_KEY) listener();
	};
	window.addEventListener(CHANGE_EVENT, listener);
	window.addEventListener('storage', onStorage);
	return () => {
		window.removeEventListener(CHANGE_EVENT, listener);
		window.removeEventListener('storage', onStorage);
	};
};

export const useMentionPreferences = (): MentionSuggestionPreferences =>
	React.useSyncExternalStore(subscribe, readMentionPreferences, () => DEFAULT_MENTION_PREFERENCES);
