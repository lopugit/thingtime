import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';

// Per-browser link-preview preferences (Settings → Appearance → Link previews).
// Synchronous like the file-preview preferences, so the first render already
// knows whether players and auto-detection are on.

export type LinkPreviewPreferences = {
	/** Add a preview block when a link is typed or pasted into an editor. */
	autoAdd: boolean;
	/** Play YouTube, Vimeo, … inline (click to load); off shows link cards only. */
	inlinePlayers: boolean;
	/** Also show players for video links written in a post's text. */
	playersForTextLinks: boolean;
};

export const LINK_PREVIEW_PREFERENCES_KEY = 'tt-link-preview-preferences-v1';
export const DEFAULT_LINK_PREVIEW_PREFERENCES: LinkPreviewPreferences = { autoAdd: true, inlinePlayers: true, playersForTextLinks: true };
const CHANGE_EVENT = 'tt-link-preview-preferences';

export const normalizeLinkPreviewPreferences = (value: unknown): LinkPreviewPreferences => {
	const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const flag = (key: keyof LinkPreviewPreferences) => (typeof record[key] === 'boolean' ? (record[key] as boolean) : DEFAULT_LINK_PREVIEW_PREFERENCES[key]);
	return { autoAdd: flag('autoAdd'), inlinePlayers: flag('inlinePlayers'), playersForTextLinks: flag('playersForTextLinks') };
};

let cachedRaw: string | null | undefined;
let cachedValue = DEFAULT_LINK_PREVIEW_PREFERENCES;

export const readLinkPreviewPreferences = (): LinkPreviewPreferences => {
	let raw: string | null = null;
	try {
		raw = typeof window === 'undefined' ? null : window.localStorage.getItem(LINK_PREVIEW_PREFERENCES_KEY);
	} catch {
		return cachedValue;
	}
	if (raw === cachedRaw) return cachedValue;
	cachedRaw = raw;
	try {
		cachedValue = normalizeLinkPreviewPreferences(raw ? JSON.parse(raw) : null);
	} catch {
		cachedValue = DEFAULT_LINK_PREVIEW_PREFERENCES;
	}
	return cachedValue;
};

export const writeLinkPreviewPreferences = (patch: Partial<LinkPreviewPreferences>): void => {
	const next = normalizeLinkPreviewPreferences({ ...readLinkPreviewPreferences(), ...patch });
	try {
		setItemMakingRoom(window.localStorage, LINK_PREVIEW_PREFERENCES_KEY, JSON.stringify(next));
	} catch {
		cachedRaw = JSON.stringify(next);
		cachedValue = next;
	}
	window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
};

const subscribe = (listener: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null || event.key === LINK_PREVIEW_PREFERENCES_KEY) listener();
	};
	window.addEventListener(CHANGE_EVENT, listener);
	window.addEventListener('storage', onStorage);
	return () => {
		window.removeEventListener(CHANGE_EVENT, listener);
		window.removeEventListener('storage', onStorage);
	};
};

export const useLinkPreviewPreferences = (): LinkPreviewPreferences =>
	React.useSyncExternalStore(subscribe, readLinkPreviewPreferences, () => DEFAULT_LINK_PREVIEW_PREFERENCES);
