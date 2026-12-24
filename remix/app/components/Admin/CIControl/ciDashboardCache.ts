import localforage from 'localforage';

import type { CiControlResponse } from './types';

// The last CI dashboard response, one entry per admin account. It grows with
// the repository to several million characters, so it stays out of
// localStorage, which drafts and page state share. IndexedDB only: localforage
// would otherwise fall back to localStorage.
const store = localforage.createInstance({ name: 'thingtime-ci-dashboard', storeName: 'responses_v2', driver: localforage.INDEXEDDB });

export const readCiDashboardCache = async (accountId: string): Promise<CiControlResponse | null> => {
	try {
		const cached = await store.getItem<CiControlResponse>(accountId);
		return cached?.ok && cached.dashboard ? cached : null;
	} catch {
		return null;
	}
};

/** Logout calls this. */
export const clearCiDashboardCache = async (): Promise<void> => {
	try {
		await store.clear();
	} catch {
		// storage unavailable, so nothing was kept
	}
};

export const writeCiDashboardCache = async (accountId: string, response: CiControlResponse): Promise<void> => {
	try {
		await store.setItem(accountId, response);
	} catch {
		// storage full or unavailable — the live request still paints
	}
};
