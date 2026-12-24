import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';

// Settings → Appearance → Show user badges. Per-browser, on by default (the
// Feed/postWidth.ts pattern): synchronous, so names paint right the first time.

export const USER_BADGES_PREFERENCE_KEY = 'tt-show-user-badges-v1';
const CHANGE_EVENT = 'tt-show-user-badges';

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;
const browserStorage = (): PreferenceStorage | null => (typeof window === 'undefined' ? null : window.localStorage);
let memory: boolean | null = null;

export const readShowUserBadges = (storage: PreferenceStorage | null = browserStorage()): boolean => {
	if (memory !== null) return memory;
	try {
		return storage?.getItem(USER_BADGES_PREFERENCE_KEY) !== 'off';
	} catch {
		return true;
	}
};

export const writeShowUserBadges = (on: boolean, storage: PreferenceStorage | null = browserStorage()): void => {
	try {
		if (!storage) throw new Error('no storage');
		setItemMakingRoom(storage, USER_BADGES_PREFERENCE_KEY, on ? 'on' : 'off');
		memory = null;
	} catch {
		// storage disabled: this tab keeps the choice in memory
		memory = on;
	}
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
};

const subscribe = (listener: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null || event.key === USER_BADGES_PREFERENCE_KEY) listener();
	};
	window.addEventListener(CHANGE_EVENT, listener);
	window.addEventListener('storage', onStorage);
	return () => {
		window.removeEventListener(CHANGE_EVENT, listener);
		window.removeEventListener('storage', onStorage);
	};
};

export const useShowUserBadges = (): boolean => React.useSyncExternalStore(subscribe, () => readShowUserBadges(), () => true);
