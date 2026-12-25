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
// Each tab stores only the keys it changed, so tabs do not undo each other.
//
// The URL always wins: a value in the address is never replaced by a stored
// one. Values are the same short page-state strings the address carries; no
// Action result, credential or private data is stored by this feature. Keys
// carry the viewer id ("anon" when signed out), so one account never reads
// another's values, and signing out removes the signed-in copies.
//
// A step with `item` persists that item's own state instead, under the same
// two options and the same rules: see "Per-item state" below.

import { reduceLocalUi, itemName } from '../Actions/localUiAction';
import { setItemMakingRoom } from '../../hooks/localCache';
import { DEFAULT_FEATURE_LIMITS, type FeatureLimits } from '../../api/utils/subscriptions/featureLimits';

export type PersistStorage = 'local' | 'session';
export type PersistScope = 'page' | 'suite';
export type PersistMode = { storage: PersistStorage; scope: PersistScope };

export const PAGE_STATE_PREFIX = 'tt-page-state:';
export const SUITE_STATE_PREFIX = 'tt-suite-state:';
const ANON = 'anon';
const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const RESERVED = new Set(['key', 'mode', '__proto__', 'constructor', 'prototype']);

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & Partial<Pick<Storage, 'key' | 'length'>>;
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

/** Write the current value of each key in `modes` to its slot; empty values and
 * forgotten keys are removed, and every other stored key stays. Never throws (private mode, a full store). */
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
			if (Object.keys(next).length) setItemMakingRoom(store, slot.key, JSON.stringify(next));
			else store.removeItem(slot.key);
		} catch {}
	}
};

/** What one visit to a page remembers. `asked` has the keys a `persist` step
 * named since the last write; `saved` has the values this tab last read from
 * the store or wrote to it. */
export type KeptPageState = { from: PersistedPageState; modes: Map<string, PersistMode | false>; asked: Set<string>; saved: Readonly<Record<string, string>> };

/** `shown` is the page state the visit starts with. A value the address gave
 * instead of the stored one counts as a change, so it is stored once. */
export const beginPageState = (from: PersistedPageState, shown: Readonly<Record<string, string>>): KeptPageState => ({
	from,
	modes: new Map(from.modes),
	asked: new Set(),
	saved: Object.fromEntries(Object.entries(shown).map(([key, value]) => [key, from.modes.has(key) ? from.values[key] : value]))
});

/** Call with each page-state step. True when the step asks to store or forget. */
export const notePageState = (kept: KeptPageState, input: Record<string, unknown>): boolean => {
	const mode = persistModeOf(input);
	if (mode === null) return false;
	for (const key of changedKeys(input)) {
		kept.modes.set(key, mode);
		kept.asked.add(key);
	}
	return true;
};

/** Store the remembered keys this tab changed since its last write. The other
 * stored keys stay as they are, because another tab may have changed them. */
export const keepPageState = (kept: KeptPageState, viewerId: string | null, pageId: string | null, suiteKey: string | null, values: Readonly<Record<string, string>>, stores?: PersistStores): void => {
	const changed = new Map([...kept.modes].filter(([key]) => kept.asked.has(key) || (values[key] ?? '') !== (kept.saved[key] ?? '')));
	kept.asked.clear();
	kept.saved = values;
	for (const [key, mode] of changed) if (!mode) kept.modes.delete(key);
	if (changed.size) writePersistedPageState(viewerId, pageId, suiteKey, changed, values, stores);
};

// ── Per-item state ──────────────────────────────────────────────────────────
// One record per place that holds item state (a Component on the page, or the
// page's own expanded lists), beside the page's or suite's record and under
// the same viewer key, so signing out removes both:
//
//   tt-page-state:<viewer>:<page>:items:<instance>
//   { "items": { "<item>": { "values": { "folded": true }, "at": <ms>, "listed": true } }, "from": "<source>" }
//
// An item missing from a list is usually only on another page, filtered out or
// not loaded, so entries stay until the list proves the item is gone: a fresh
// load of the whole list (CompleteList) that no longer has an item an earlier
// whole load of the same source had. `listed` and `from` record that earlier
// load; `at` keeps an entry written after the request began.

/** Where one Component or page surface keeps its items' state. */
export type ItemStateHome = { viewerId: string | null; pageId: string | null; suiteKey: string | null; instance: string; suiteInstance: string };
/** A fresh load that had every item there is: when it was asked for, which
 * source it was, and whether an item is in it. */
export type CompleteList = { began: number; from: string; has: (item: string) => boolean };
export type ItemStateChanges = Map<string, Map<string, { mode: PersistMode | false; value: unknown }>>;
export type PersistedItemStates = { states: Record<string, Record<string, unknown>>; modes: Map<string, Map<string, PersistMode>> };
type StoredItem = { values: Record<string, unknown>; at: number; listed?: boolean };
type ItemRecord = { items: Map<string, StoredItem>; from?: string };

const itemSlotsFor = (home: ItemStateHome): Slot[] =>
	slotsFor(home.viewerId, home.pageId, home.suiteKey).map((slot) => ({ ...slot, key: `${slot.key}:items:${slot.scope === 'suite' ? home.suiteInstance : home.instance}` }));

const readItemRecord = (store: StorageLike | null, key: string, limits: FeatureLimits): ItemRecord => {
	const record: ItemRecord = { items: new Map() };
	try {
		const parsed = JSON.parse(store?.getItem(key) || 'null');
		if (typeof parsed?.from === 'string') record.from = parsed.from;
		for (const [item, entry] of Object.entries<any>(parsed?.items ?? {})) {
			if (itemName(item) === null) continue;
			// The rules a step is held to decide what a stored value may be too.
			const values = reduceLocalUi({}, {}, { op: 'patch', values: entry?.values }, limits);
			if (Object.keys(values).length) record.items.set(item, { values, at: Number(entry.at) || 0, ...(entry.listed === true ? { listed: true } : {}) });
		}
	} catch {}
	return record;
};

/** Every stored item value for this place, and where each lives. */
export const readPersistedItemStates = (home: ItemStateHome, limits: FeatureLimits = DEFAULT_FEATURE_LIMITS, stores: PersistStores = browserStores()): PersistedItemStates => {
	const states = new Map<string, Record<string, unknown>>();
	const modes: PersistedItemStates['modes'] = new Map();
	for (const slot of itemSlotsFor(home))
		for (const [item, { values }] of readItemRecord(stores[slot.storage], slot.key, limits).items) {
			states.set(item, { ...states.get(item), ...values });
			const keys = modes.get(item) ?? new Map<string, PersistMode>();
			for (const key of Object.keys(values)) keys.set(key, { storage: slot.storage, scope: slot.scope });
			modes.set(item, keys);
		}
	return { states: Object.fromEntries(states), modes };
};

/** Store the changed values and, after a load of the whole list, drop the
 * items that left it. Reads each record again first and changes only what is
 * named, so another tab's entries stay. Never throws. */
export const writePersistedItemStates = (home: ItemStateHome, changes: ItemStateChanges, list: CompleteList | null, limits: FeatureLimits = DEFAULT_FEATURE_LIMITS, stores: PersistStores = browserStores()): void => {
	for (const slot of itemSlotsFor(home)) {
		const store = stores[slot.storage];
		if (!store) continue;
		const { items, from } = readItemRecord(store, slot.key, limits);
		if (!items.size && !changes.size) continue;
		for (const [item, keys] of changes) {
			const entry: StoredItem = { ...items.get(item), values: { ...items.get(item)?.values }, at: Date.now() };
			for (const [key, { mode, value }] of keys) {
				if (mode && mode.storage === slot.storage && mode.scope === slot.scope && value !== undefined && value !== '') entry.values[key] = value;
				else delete entry.values[key];
			}
			if (Object.keys(entry.values).length) items.set(item, entry);
			else items.delete(item);
		}
		if (list)
			for (const [item, entry] of items) {
				if (list.has(item)) entry.listed = true;
				else if (from !== list.from) delete entry.listed;
				else if (entry.listed && entry.at < list.began) items.delete(item);
			}
		try {
			if (items.size) setItemMakingRoom(store, slot.key, JSON.stringify({ items: Object.fromEntries(items), from: list?.from ?? from }));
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
