import React from 'react';
import { ITEM_STATES, itemName } from '../Actions/localUiAction';
import { useFeatureLimits } from './featureLimitsContext';
import { changedKeys, persistModeOf, readPersistedItemStates, writePersistedItemStates, type CompleteList, type ItemStateChanges, type PersistMode } from './persistedPageState';
import { useWebpageRuntime } from './webpageRuntime';

/** The expanded rows a Component is drawn in, so each repeat keeps its own
 * item state. Null inside a row whose identity does not survive a reload. */
export const RowPath = React.createContext<string | null>('');
export const rowPathOf = (parent: string | null, key: unknown): string | null =>
	parent === null || (typeof key !== 'string' && typeof key !== 'number') ? null : `${parent}/${JSON.stringify(String(key))}`;

/** On a source's scope: set while its result is a fresh load of the whole list. */
export const WHOLE_LIST = Symbol('whole-list');
export type WholeList = Omit<CompleteList, 'has'>;

const NO_VALUES: Record<string, unknown> = {};
const NOTHING_STORED = { values: NO_VALUES, modes: new Map<string, Map<string, PersistMode>>() };

const collectValues = (value: unknown, into: Set<string>): Set<string> => {
	if (typeof value === 'string' || typeof value === 'number') into.add(String(value));
	else if (value && typeof value === 'object') for (const entry of Object.values(value)) collectValues(entry, into);
	return into;
};

const valueAt = (states: unknown, item: string, key: string): unknown => {
	const state = states && Object.prototype.hasOwnProperty.call(states, item) ? (states as Record<string, Record<string, unknown>>)[item] : undefined;
	return state && Object.prototype.hasOwnProperty.call(state, key) ? state[key] : undefined;
};

/** Remembered item state (`$ui` steps with `item` and `persist`) for one place
 * that holds local state. `values` is what a new `identity` starts with, so a
 * restored card is right in its first draw. `instance` names the place on its
 * page and `suiteInstance` across a suite; null remembers nothing. */
export const usePersistedItemStates = (identity: object, instance: string | null, suiteInstance: string) => {
	const { pageId, suiteKey, viewer, edit } = useWebpageRuntime();
	const viewerId = viewer.id;
	const limits = useFeatureLimits();
	const path = React.useContext(RowPath);
	const place = instance === null || path === null || !pageId ? null : path;
	const home = React.useMemo(
		() => (place === null ? null : { viewerId, pageId, suiteKey, instance: `${instance}${place}`, suiteInstance: `${suiteInstance}${place}` }),
		[viewerId, pageId, suiteKey, instance, suiteInstance, place]
	);
	// Read again for each identity, so another tab's change shows on a new visit.
	const stored = React.useMemo(() => {
		if (!home) return NOTHING_STORED;
		const { states, modes } = readPersistedItemStates(home, limits);
		return modes.size ? { values: { [ITEM_STATES]: states } as Record<string, unknown>, modes } : NOTHING_STORED;
		// eslint-disable-next-line react-hooks/exhaustive-deps -- identity is the visit
	}, [identity, home]);
	const begin = () => ({
		stored,
		modes: new Map<string, Map<string, PersistMode | false>>([...stored.modes].map(([item, keys]) => [item, new Map(keys)])),
		asked: new Set<PersistMode | false>(),
		saved: stored.values[ITEM_STATES],
		list: null as WholeList | null
	});
	const kept = React.useRef<ReturnType<typeof begin> | null>(null);
	if (kept.current?.stored !== stored || !kept.current) kept.current = begin();
	const [asks, setAsks] = React.useState(0);
	/** Call with each local step before it is reduced. */
	const note = React.useCallback((input: Record<string, unknown>) => {
		const mode = home && input.item !== undefined ? persistModeOf(input) : null;
		const item = itemName(input.item);
		if (mode === null || item === null || kept.current?.stored !== stored) return;
		const { modes, asked } = kept.current;
		const keys = modes.get(item) ?? new Map<string, PersistMode | false>();
		// A new object per step marks its keys as asked for, even when the value
		// stays the same (a move from one store to the other).
		const own = mode && { ...mode };
		asked.add(own);
		for (const key of changedKeys(input)) keys.set(key, own);
		if (keys.size) modes.set(item, keys);
		setAsks((count) => count + 1);
	}, [home, stored]);
	return { values: stored.values, note, home, kept, asks, limits, inMemory: !!edit };
};

/** Keep the stored copies in step with `states`. `list` says that `source` is
 * a fresh load of the whole list, which proves which items are gone. */
export const useKeepItemStates = ({ home, kept, asks, limits, inMemory }: ReturnType<typeof usePersistedItemStates>, states: unknown, list?: WholeList, source?: unknown): void => {
	React.useEffect(() => {
		const current = kept.current;
		if (!home || !current || !current.modes.size) return;
		// The Builder's Edit mode never writes. What it changed counts as saved,
		// so leaving Edit does not write it either.
		if (inMemory) {
			current.asked.clear();
			current.saved = states;
			return;
		}
		const changes: ItemStateChanges = new Map();
		for (const [item, keys] of current.modes)
			for (const [key, mode] of keys) {
				const value = valueAt(states, item, key);
				if (!current.asked.has(mode) && Object.is(value, valueAt(current.saved, item, key))) continue;
				if (!changes.has(item)) changes.set(item, new Map());
				changes.get(item)!.set(key, { mode, value });
				if (!mode) keys.delete(key);
			}
		current.asked.clear();
		current.saved = states;
		if (!changes.size && (!list || current.list === list)) return;
		current.list = list ?? null;
		let present: Set<string> | undefined;
		writePersistedItemStates(home, changes, list ? { ...list, has: (item) => (present ??= collectValues(source, new Set())).has(item) } : null, limits);
	}, [home, kept, asks, limits, inMemory, states, list, source]);
};
