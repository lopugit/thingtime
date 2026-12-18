import React from 'react';

import { useThingtime } from '~/components/Thingtime/useThingtime';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { isElectronDesktop } from '~/utils/electronBridge';
import { INTERFACE_MODE_SETTING_PATH, NAV_VARIANT_SETTING_PATH, resolveNavPreference, writeNavVariantCache } from './navVariant';
import { INTERFACE_SYNC_SETTING_PATH, InterfaceConfigConflict, createInterfaceTransport, sameInterfaceStyle, type InterfaceConfig, type InterfaceStyle, type InterfaceTransport } from './interfaceSync';

/** Interface style on all devices — see interfaceSync.ts for the model. */

type SyncState = { ownerId: string | null; transport: InterfaceTransport | null; config: InterfaceConfig | null; deviceOnly: boolean; busy: boolean; error: string | null };
const IDLE: SyncState = { ownerId: null, transport: null, config: null, deviceOnly: false, busy: false, error: null };

let state: SyncState = IDLE;
const listeners = new Set<() => void>();
const publish = (next: SyncState) => {
	state = next;
	for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
const read = () => state;

const SAVE = { ignoreUndoRedo: true, namespace: 'nav' } as const;
type SetThingtime = ReturnType<typeof useThingtime>['setThingtime'];

const localStyle = (thingtime: any): InterfaceStyle => {
	const { mode, builderVariant } = resolveNavPreference(thingtime?.settings?.interface?.mode, thingtime?.settings?.nav?.variant);
	return { mode, builderVariant };
};

const applyStyle = (style: InterfaceStyle, setThingtime: SetThingtime) => {
	writeNavVariantCache(style.mode === 'builder' ? style.builderVariant : 'classic');
	setThingtime?.(NAV_VARIANT_SETTING_PATH, style.builderVariant, SAVE);
	setThingtime?.(INTERFACE_MODE_SETTING_PATH, style.mode, SAVE);
};

// Write the style to the account's config: one write at a time, and after a
// conflict (another device wrote first) once more over its newer revision.
let writes: Promise<unknown> = Promise.resolve();
const writeStyle = (style: InterfaceStyle): Promise<InterfaceConfig | null> => {
	const run = async () => {
		const { transport, ownerId } = state;
		if (!transport) return null;
		const save = async (config: InterfaceConfig | null) => (config ? transport.update(config, style) : transport.create(style));
		let saved: InterfaceConfig;
		try {
			saved = await save(state.config);
		} catch (error) {
			if (!(error instanceof InterfaceConfigConflict)) throw error;
			saved = await save(await transport.find());
		}
		if (state.ownerId === ownerId) publish({ ...state, config: saved, error: null });
		return saved;
	};
	const next = writes.then(run, run);
	writes = next.catch(() => {});
	return next;
};

/** Called when this device changes its style: the account's config follows while this device does. */
export const pushInterfaceStyle = (style: InterfaceStyle): void => {
	if (!state.transport || !state.config || state.deviceOnly || sameInterfaceStyle(state.config, style)) return;
	writeStyle(style).catch((error) => publish({ ...state, error: error instanceof Error ? error.message : 'The interface style could not be synced.' }));
};

/** For Settings: whether this device follows the account's style, and the switch. */
export const useInterfaceSync = () => {
	const current = React.useSyncExternalStore(subscribe, read, () => IDLE);
	const { thingtime, setThingtime } = useThingtime();
	const setFollowing = React.useCallback(
		async (on: boolean) => {
			const { transport } = state;
			if (!transport || state.busy) return;
			if (!on) {
				setThingtime?.(INTERFACE_SYNC_SETTING_PATH, 'device', SAVE);
				publish({ ...state, deviceOnly: true, error: null });
				return;
			}
			publish({ ...state, busy: true, error: null });
			try {
				// This device's style becomes the account's (its existing config, so
				// there is only ever one), then this device follows it.
				if (!state.config) {
					const existing = await transport.find();
					if (state.transport !== transport) return;
					publish({ ...state, config: existing });
				}
				await writeStyle(localStyle(thingtime));
				setThingtime?.(INTERFACE_SYNC_SETTING_PATH, 'account', SAVE);
				publish({ ...state, deviceOnly: false, busy: false });
			} catch (error) {
				publish({ ...state, busy: false, error: error instanceof Error ? error.message : 'The interface style could not be synced.' });
			}
		},
		[thingtime, setThingtime]
	);
	return { available: !!current.transport, following: !!current.config && !current.deviceOnly, busy: current.busy, error: current.error, setFollowing };
};

/** Mounted once: on load, a device that follows the account takes its style. */
export function InterfaceSyncHost() {
	const user = useCurrentUser();
	const ownerId = user && !user.temporary ? user.id : null;
	const dataPlane = useDataPlane();
	const { thingtime, setThingtime, loading } = useThingtime();
	const deviceOnly = thingtime?.settings?.interface?.sync === 'device';
	const latest = React.useRef({ thingtime, setThingtime });
	latest.current = { thingtime, setThingtime };

	React.useEffect(() => {
		// The desktop app keeps the native interface, so it neither follows nor writes.
		if (!ownerId || loading || isElectronDesktop()) {
			if (state !== IDLE) publish(IDLE);
			return;
		}
		const transport = createInterfaceTransport(ownerId, dataPlane);
		// Keep what this account's config was known to be, so the switch does not flicker.
		publish({ ...IDLE, ownerId, transport, deviceOnly, config: state.ownerId === ownerId ? state.config : null });
		if (deviceOnly) return;
		const controller = new AbortController();
		transport
			.find(controller.signal)
			.then((config) => {
				if (controller.signal.aborted || state.transport !== transport) return;
				publish({ ...state, config });
				if (config && !sameInterfaceStyle(config, localStyle(latest.current.thingtime))) applyStyle(config, latest.current.setThingtime);
			})
			.catch(() => {
				// Offline or an older origin: this device keeps its own style.
			});
		return () => controller.abort();
	}, [ownerId, loading, dataPlane, deviceOnly]);

	return null;
}
