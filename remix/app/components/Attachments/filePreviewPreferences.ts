import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';

// Per-browser preferences for decoded file previews (Settings → Appearance →
// File previews). Stored like the media-cache preferences: synchronous, so the
// first render already knows whether a file row starts expanded.

export type FilePreviewStartView = 'readable' | 'hex';
export type FilePreviewPreferences = {
	// Decode untyped files in place; off restores plain download rows.
	enabled: boolean;
	// Expand previews automatically in posts, comments and messages too.
	expandInPosts: boolean;
	wrap: boolean;
	startView: FilePreviewStartView;
};

export const FILE_PREVIEW_PREFERENCES_KEY = 'tt-file-preview-preferences-v1';
export const DEFAULT_FILE_PREVIEW_PREFERENCES: FilePreviewPreferences = { enabled: true, expandInPosts: false, wrap: true, startView: 'readable' };
const CHANGE_EVENT = 'tt-file-preview-preferences';

export const normalizeFilePreviewPreferences = (value: unknown): FilePreviewPreferences => {
	const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const flag = (key: 'enabled' | 'expandInPosts' | 'wrap') => (typeof record[key] === 'boolean' ? (record[key] as boolean) : DEFAULT_FILE_PREVIEW_PREFERENCES[key]);
	return {
		enabled: flag('enabled'),
		expandInPosts: flag('expandInPosts'),
		wrap: flag('wrap'),
		startView: record.startView === 'hex' ? 'hex' : 'readable'
	};
};

let cachedRaw: string | null | undefined;
let cachedValue = DEFAULT_FILE_PREVIEW_PREFERENCES;

export const readFilePreviewPreferences = (): FilePreviewPreferences => {
	let raw: string | null = null;
	try {
		raw = typeof window === 'undefined' ? null : window.localStorage.getItem(FILE_PREVIEW_PREFERENCES_KEY);
	} catch {
		// Storage disabled: the in-memory value written by this tab stays current.
		return cachedValue;
	}
	if (raw === cachedRaw) return cachedValue;
	cachedRaw = raw;
	try {
		cachedValue = normalizeFilePreviewPreferences(raw ? JSON.parse(raw) : null);
	} catch {
		cachedValue = DEFAULT_FILE_PREVIEW_PREFERENCES;
	}
	return cachedValue;
};

export const writeFilePreviewPreferences = (patch: Partial<FilePreviewPreferences>): void => {
	const next = normalizeFilePreviewPreferences({ ...readFilePreviewPreferences(), ...patch });
	try {
		setItemMakingRoom(window.localStorage, FILE_PREVIEW_PREFERENCES_KEY, JSON.stringify(next));
	} catch {
		// Storage disabled: keep this tab consistent in memory.
		cachedRaw = JSON.stringify(next);
		cachedValue = next;
	}
	window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
};

const subscribe = (listener: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null || event.key === FILE_PREVIEW_PREFERENCES_KEY) listener();
	};
	window.addEventListener(CHANGE_EVENT, listener);
	window.addEventListener('storage', onStorage);
	return () => {
		window.removeEventListener(CHANGE_EVENT, listener);
		window.removeEventListener('storage', onStorage);
	};
};

export const useFilePreviewPreferences = (): FilePreviewPreferences =>
	React.useSyncExternalStore(subscribe, readFilePreviewPreferences, () => DEFAULT_FILE_PREVIEW_PREFERENCES);
