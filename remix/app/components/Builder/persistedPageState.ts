// Persisted page state — page values that survive a reload or a later visit,
// for signed-out visitors too (filters, sort order, a chosen profile).
//
//   { "op": "set", "scope": "page", "key": "sort", "value": "price", "persist": "local" }
//   { "op": "set", "scope": "page", "key": "body", "value": "van", "persist": "session", "persistScope": "suite" }
//
// `persist` picks the browser store: "local" keeps the value across visits,
// "session" until the tab closes. `persistScope: "suite"` shares the value with
// every page of the same app suite (app-level context); the default is this
// page only. Once a key is persisted, every later change to it (a Clear button,
// a pager, an unpersisted control) keeps the stored copy in step, and a value
// cleared to "" is forgotten. `persist: false` on a change forgets the key.
//
// The URL always wins: a value in the address is never replaced by a stored
// one. Values are the same short page-state strings the address carries; no
// Action result, credential or private data is stored by this feature. Keys
// carry the viewer id ("anon" when signed out), so one account never reads
// another's values, and signing out removes the signed-in copies.

export type PersistStorage = 'local' | 'session';
export type PersistScope = 'page' | 'suite';
export type PersistMode = { storage: PersistStorage; scope: PersistScope };

export const PAGE_STATE_PREFIX = 'tt-page-state:';
export const SUITE_STATE_PREFIX = 'tt-suite-state:';
const ANON = 'anon';
const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const RESERVED = new Set(['key', 'mode', '__proto__', 'constructor', 'prototype']);

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type PersistStores = { local: StorageLike | null; session: StorageLike | null };

export const browserStores = (): PersistStores => {
	const pick = (name: 'localStorage' | 'sessionStorage'): StorageLike | null => {
		try {
			return typeof window === 'undefined' ? null : window[name];
		} catch {
			return null;
		}
	};
	return { local: pick('localStorage'), session: pick('sessionStorage') };
};

export const persistedStateKey = (scope: PersistScope, viewerId: string | null, id: string): string =>
	`${scope === 'suite' ? SUITE_STATE_PREFIX : PAGE_STATE_PREFIX}${viewerId || ANON}:${id}`;

/** The persist mode an operation asks for, or null (none), or false (forget). */
export const persistModeOf = (input: Record<string, unknown>): PersistMode | false | null => {
	if (input.persist === false) return false;
	if (input.persist !== 'local' && input.persist !== 'session') return null;
	return { storage: input.persist, scope: input.persistScope === 'suite' ? 'suite' : 'page' };
};

/** The page-state keys an operation changes. */
export const changedKeys = (input: Record<string, unknown>): string[] => {
	if (input.op === 'patch' && input.values && typeof input.values === 'object' && !Array.isArray(input.values)) return Object.keys(input.values);
	if (input.op === 'reset') return Array.isArray(input.keys) ? input.keys.filter((key): key is string => typeof key === 'string') : [];
	if (input.op === 'query' && input.params && typeof input.params === 'object' && !Array.isArray(input.params)) return Object.keys(input.params);
	return typeof input.key === 'string' ? [input.key] : [];
};

type Slot = { storage: PersistStorage; scope: PersistScope; key: string };
const slotsFor = (viewerId: string | null, pageId: string | null, suiteKey: string | null): Slot[] => {
	const slots: Slot[] = [];
	// Later slots win: suite under page, local under session.
	for (const storage of ['local', 'session'] as const) {
		if (suiteKey) slots.push({ storage, scope: 'suite', key: persistedStateKey('suite', viewerId, suiteKey) });
		if (pageId) slots.push({ storage, scope: 'page', key: persistedStateKey('page', viewerId, pageId) });
	}
	return slots;
};

const readSlot = (store: StorageLike | null, key: string): Record<string, string> => {
	if (!store) return {};
	try {
		const raw = store.getItem(key);
		const parsed = raw ? JSON.parse(raw) : null;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		const out: Record<string, string> = {};
		for (const [name, value] of Object.entries(parsed)) if (KEY.test(name) && !RESERVED.has(name) && typeof value === 'string') out[name] = value;
		return out;
	} catch {
		return {};
	}
};

export type PersistedPageState = { values: Record<string, string>; modes: Map<string, PersistMode> };

/** Every stored value for this viewer, page and suite, and where each lives. */
export const readPersistedPageState = (viewerId: string | null, pageId: string | null, suiteKey: string | null, stores: PersistStores = browserStores()): PersistedPageState => {
	const values: Record<string, string> = {};
	const modes = new Map<string, PersistMode>();
	for (const slot of slotsFor(viewerId, pageId, suiteKey))
		for (const [name, value] of Object.entries(readSlot(stores[slot.storage], slot.key))) {
			values[name] = value;
			modes.set(name, { storage: slot.storage, scope: slot.scope });
		}
	return { values, modes };
};

/** Write each persisted key's current value to its slot; empty values and
 * forgotten keys are removed. Never throws (private mode, a full store). */
export const writePersistedPageState = (
	viewerId: string | null,
	pageId: string | null,
	suiteKey: string | null,
	modes: ReadonlyMap<string, PersistMode | false>,
	values: Readonly<Record<string, string>>,
	stores: PersistStores = browserStores()
): void => {
	for (const slot of slotsFor(viewerId, pageId, suiteKey)) {
		const store = stores[slot.storage];
		if (!store) continue;
		const stored = readSlot(store, slot.key);
		const next: Record<string, string> = { ...stored };
		let changed = false;
		for (const [name, mode] of modes) {
			const here = !!mode && mode.storage === slot.storage && mode.scope === slot.scope;
			const value = here && Object.prototype.hasOwnProperty.call(values, name) ? values[name] : '';
			if (value !== '') {
				if (next[name] !== value) {
					next[name] = value;
					changed = true;
				}
			} else if (Object.prototype.hasOwnProperty.call(next, name)) {
				delete next[name];
				changed = true;
			}
		}
		if (!changed) continue;
		try {
			if (Object.keys(next).length) store.setItem(slot.key, JSON.stringify(next));
			else store.removeItem(slot.key);
		} catch {}
	}
};

/** Remove the signed-in viewers' stored page state (sign-out on a shared
 * browser). Signed-out visitors' own preferences stay. */
export const clearSignedInPageState = (): void => {
	if (typeof window === 'undefined') return;
	for (const name of ['localStorage', 'sessionStorage'] as const) {
		try {
			const store = window[name];
			const doomed: string[] = [];
			for (let index = 0; index < store.length; index++) {
				const key = store.key(index);
				if (!key) continue;
				const prefix = key.startsWith(PAGE_STATE_PREFIX) ? PAGE_STATE_PREFIX : key.startsWith(SUITE_STATE_PREFIX) ? SUITE_STATE_PREFIX : null;
				if (prefix && !key.startsWith(`${prefix}${ANON}:`)) doomed.push(key);
			}
			for (const key of doomed) store.removeItem(key);
		} catch {}
	}
};
