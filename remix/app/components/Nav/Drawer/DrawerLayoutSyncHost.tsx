import React from 'react';

import { activityEvents } from '~/activity/activityManager';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { useLopu } from '~/components/Lopu/useLopu';
import { useThingtime } from '~/components/Thingtime/useThingtime';
import { subscribeBackgroundRefresh } from '~/hooks/backgroundRefresh';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { drawerLayoutFromLocal, drawerLayoutLocalWrites, normalizeDrawerLayoutSyncRecord, stableJson } from './drawerLayoutConfig';
import { createDrawerLayoutSync, type DrawerLayoutSync, type DrawerLayoutSyncState } from './drawerLayoutSync';
import { createDrawerLayoutTransport } from './drawerLayoutTransport';
import { useDrawer } from './useDrawer';

/** Synced drawer layouts — see drawerLayoutConfig.ts for the model. */

type ActiveDrawerLayoutSync = { ownerId: string; sync: DrawerLayoutSync };
let active: ActiveDrawerLayoutSync | null = null;
const activeListeners = new Set<() => void>();
const setActive = (next: ActiveDrawerLayoutSync | null) => {
	active = next;
	for (const listener of activeListeners) listener();
};
const subscribeActive = (listener: () => void) => {
	activeListeners.add(listener);
	return () => {
		activeListeners.delete(listener);
	};
};

const IDLE: DrawerLayoutSyncState = { status: 'idle', activeId: null, activeName: null, configs: null, error: null, savedDeviceLayout: null, lastSyncedAt: null };

/** The signed-in account's layout sync, or null for guests. */
export function useDrawerLayoutSync(): { ownerId: string; sync: DrawerLayoutSync; state: DrawerLayoutSyncState } | null {
	const entry = React.useSyncExternalStore(subscribeActive, () => active, () => null);
	const subscribe = React.useCallback((listener: () => void) => entry?.sync.subscribe(listener) ?? (() => {}), [entry]);
	const state = React.useSyncExternalStore(subscribe, () => entry?.sync.getState() ?? IDLE, () => IDLE);
	return entry ? { ...entry, state } : null;
}

// Pull again when someone touches the drawer after being away from this
// window (another device may have changed the layout meanwhile). This is a
// user action, not a timer: nothing runs while nobody uses the drawer.
let awaySinceLastPull = false;
let lastPullAt = 0;
const PULL_THROTTLE_MS = 5_000;
const pullFromUser = () => {
	const entry = active;
	if (!entry || Date.now() - lastPullAt < PULL_THROTTLE_MS) return;
	lastPullAt = Date.now();
	awaySinceLastPull = false;
	void entry.sync.pull().catch(() => {});
};

/** Called when the pointer or focus enters the drawer panel. */
export function noteDrawerInteraction() {
	if (awaySinceLastPull) pullFromUser();
}

const LOCAL_WRITE = { ignoreUndoRedo: true, namespace: 'drawer' } as const;
const PUSH_DEBOUNCE_MS = 600;
// Admin → Automation decides whether returning to a window (and a slow
// visible-window refresh) re-reads the layout. Off by default, like every
// other repeating browser refresh.
const RETURN_REFRESH_MS = 60_000;

const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

const deviceLabel = () => {
	const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
	if (/iPhone/.test(agent)) return 'iPhone';
	if (/iPad/.test(agent)) return 'iPad';
	if (/Android/.test(agent)) return 'Android';
	if (/Mac/.test(agent)) return 'Mac';
	if (/Windows/.test(agent)) return 'Windows';
	if (/Linux/.test(agent)) return 'Linux';
	return 'Device';
};

export function DrawerLayoutSyncHost() {
	const user = useCurrentUser();
	const dataPlane = useDataPlane();
	const { thingtime, thingtimeRef, setThingtime, loading, canPersistThingtime } = useThingtime();
	const { open } = useDrawer();
	const lopu = useLopu();
	const ownerId = user?.id && !user.temporary ? user.id : null;
	const ready = !!ownerId && !loading && !!canPersistThingtime && !!setThingtime && !!thingtimeRef;

	const sync = React.useMemo(() => {
		if (!ready || !ownerId) return null;
		const lockName = `tt-drawer-layout-sync:${ownerId}`;
		return createDrawerLayoutSync({
			ownerId,
			transport: createDrawerLayoutTransport(
				{ ownerId, dataPlane },
				{ fetch: (input, init) => globalThis.fetch(input, init), requireCapability: (feature, minimum) => requireThingtimeCapability(feature, minimum) }
			),
			local: {
				read: () => {
					const drawer = thingtimeRef.current?.settings?.drawer;
					return { layout: drawerLayoutFromLocal(drawer), sync: normalizeDrawerLayoutSyncRecord(drawer?.layoutSync) };
				},
				apply: async (next) => {
					const current = drawerLayoutFromLocal(thingtimeRef.current?.settings?.drawer);
					for (const [path, value] of drawerLayoutLocalWrites(current, next)) setThingtime(`settings.drawer.${path}`, structuredClone(value), LOCAL_WRITE);
					await settle();
				},
				setSync: async (record) => {
					// Cloned so the merge base never aliases a live drawer value.
					setThingtime('settings.drawer.layoutSync', structuredClone(record), LOCAL_WRITE);
					await settle();
				}
			},
			// One tab at a time per device; the others see the result through the
			// shared local tree instead of repeating the same write.
			lock: <T,>(work: () => Promise<T>): Promise<T> =>
				typeof navigator !== 'undefined' && navigator.locks?.request ? (navigator.locks.request(lockName, work) as Promise<T>) : work(),
			deviceLayoutName: () => `${deviceLabel()} layout (saved ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })})`
		});
	}, [ready, ownerId, dataPlane, thingtimeRef, setThingtime]);

	React.useEffect(() => {
		if (!sync || !ownerId) return;
		setActive({ ownerId, sync });
		// The view loads once when the app opens.
		lastPullAt = Date.now();
		void sync.pull().catch(() => {});
		const stopRefresh = subscribeBackgroundRefresh(`settings-sync:drawer:${ownerId}`, () => sync.pull(), RETURN_REFRESH_MS, false);
		return () => {
			stopRefresh();
			sync.dispose();
			if (active?.sync === sync) setActive(null);
		};
	}, [sync, ownerId]);

	// Opening the drawer is the moment its layout matters: re-read it then.
	const wasOpen = React.useRef(open);
	React.useEffect(() => {
		if (open && !wasOpen.current) pullFromUser();
		wasOpen.current = open;
	}, [open]);

	// Remember that this window was left, so the next touch of the drawer
	// re-reads the layout; and push edits held back while the window was hidden.
	React.useEffect(() => {
		if (!sync) return;
		const away = () => {
			awaySinceLastPull = true;
		};
		const visibility = () => {
			if (document.visibilityState === 'hidden') away();
			else if (sync.dirty()) void sync.push().catch(() => {});
		};
		const windowEvents = activityEvents(window, 'events:components/Nav/Drawer/DrawerLayoutSyncHost', 'Drawer layout sync');
		const documentEvents = activityEvents(document, 'events:components/Nav/Drawer/DrawerLayoutSyncHost', 'Drawer layout sync');
		windowEvents.addEventListener('blur', away);
		documentEvents.addEventListener('visibilitychange', visibility);
		return () => {
			windowEvents.removeEventListener('blur', away);
			documentEvents.removeEventListener('visibilitychange', visibility);
		};
	}, [sync]);

	// Push this device's edits shortly after they settle. Only a visible tab
	// pushes, so other open tabs (which receive the same edit through the
	// local tree) do not repeat the write.
	// Keyed on the root: path writes update nested objects in place, so only
	// the root tree's identity reliably changes with each write.
	const localKey = React.useMemo(() => {
		const drawer = thingtime?.settings?.drawer;
		return `${stableJson(drawerLayoutFromLocal(drawer))}|${stableJson(drawer?.layoutSync ?? null)}`;
	}, [thingtime]);
	React.useEffect(() => {
		if (!sync || !sync.dirty()) return;
		const timer = window.setTimeout(() => {
			if (document.visibilityState === 'visible' && sync.dirty()) void sync.push().catch(() => {});
		}, PUSH_DEBOUNCE_MS);
		return () => window.clearTimeout(timer);
	}, [sync, localKey]);

	// Tell the user once when first sync kept this device's own layout.
	const state = React.useSyncExternalStore(
		React.useCallback((listener: () => void) => sync?.subscribe(listener) ?? (() => {}), [sync]),
		() => sync?.getState() ?? IDLE,
		() => IDLE
	);
	React.useEffect(() => {
		if (!sync || !state.savedDeviceLayout) return;
		lopu({
			title: 'Your drawer now syncs across devices ✨',
			description: `This device's previous layout was kept as “${state.savedDeviceLayout}”. Switch to it any time in Settings → Drawer layouts.`,
			status: 'success',
			duration: 12000
		});
		sync.acknowledgeSavedDeviceLayout();
	}, [sync, state.savedDeviceLayout, lopu]);

	return null;
}
