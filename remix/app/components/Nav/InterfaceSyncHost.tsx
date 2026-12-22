import React from 'react';

import { useThingtime } from '~/components/Thingtime/useThingtime';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { isElectronDesktop } from '~/utils/electronBridge';
import { INTERFACE_MODE_SETTING_PATH, NAV_VARIANT_SETTING_PATH, resolveNavPreference, writeNavVariantCache } from './navVariant';
import {
	INTERFACE_CHOSEN_AT_SETTING_PATH,
	INTERFACE_SYNC_SETTING_PATH,
	InterfaceConfigConflict,
	createInterfaceTransport,
	interfaceLoadStep,
	readChosenAt,
	type InterfaceChoice,
	type InterfaceConfig,
	type InterfaceTransport
} from './interfaceSync';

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

const localChoice = (thingtime: any): InterfaceChoice => {
	const { mode, builderVariant } = resolveNavPreference(thingtime?.settings?.interface?.mode, thingtime?.settings?.nav?.variant);
	return { mode, builderVariant, chosenAt: readChosenAt(thingtime?.settings?.interface?.chosenAt) };
};

const applyChoice = (choice: InterfaceChoice, setThingtime: SetThingtime) => {
	writeNavVariantCache(choice.mode === 'builder' ? choice.builderVariant : 'classic');
	setThingtime?.(NAV_VARIANT_SETTING_PATH, choice.builderVariant, SAVE);
	setThingtime?.(INTERFACE_MODE_SETTING_PATH, choice.mode, SAVE);
	// This device now holds the account's choice, so it is no newer than it.
	setThingtime?.(INTERFACE_CHOSEN_AT_SETTING_PATH, choice.chosenAt, SAVE);
};

// Write the style to the account's config: one write at a time, and after a
// conflict (another device wrote first) once more over its newer revision.
let writes: Promise<unknown> = Promise.resolve();
const writeChoice = (choice: InterfaceChoice): Promise<InterfaceConfig | null> => {
	// The account that made the choice: a queued write must not reach the next one.
	const { transport, ownerId } = state;
	const run = async () => {
		if (!transport || state.ownerId !== ownerId) return null;
		const save = async (config: InterfaceConfig | null) => (config ? transport.update(config, choice) : transport.create(choice));
		let saved: InterfaceConfig;
		try {
			// A pick can come before the load's read returned, or after it failed: read
			// first, so the account's existing config is updated, not duplicated.
			saved = await save(state.config || (await transport.find()));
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

const reportError = (error: unknown) => publish({ ...state, error: error instanceof Error ? error.message : 'The interface style could not be synced.' });

/** Called when this device's viewer picks a style: the account's follows while this device does. */
export const pushInterfaceStyle = (choice: InterfaceChoice): void => {
	// No check against state.config: an earlier pick may still be queued to change it.
	if (!state.transport || state.deviceOnly) return;
	writeChoice(choice).catch(reportError);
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
				// there is only ever one), as a new choice, then this device follows it.
				if (!state.config) {
					const existing = await transport.find();
					if (state.transport !== transport) return;
					publish({ ...state, config: existing });
				}
				const chosenAt = new Date().toISOString();
				setThingtime?.(INTERFACE_CHOSEN_AT_SETTING_PATH, chosenAt, SAVE);
				await writeChoice({ ...localChoice(thingtime), chosenAt });
				setThingtime?.(INTERFACE_SYNC_SETTING_PATH, 'account', SAVE);
				publish({ ...state, deviceOnly: false, busy: false });
			} catch (error) {
				publish({ ...state, busy: false, error: error instanceof Error ? error.message : 'The interface style could not be synced.' });
			}
		},
		[thingtime, setThingtime]
	);
	// On by default: a device follows the account unless it turned the switch off.
	return { available: !!current.transport, following: !!current.transport && !current.deviceOnly, busy: current.busy, error: current.error, setFollowing };
};

/** Mounted once: on load, a device that follows the account saves or takes the newest choice. */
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
			.then((found) => {
				if (controller.signal.aborted || state.transport !== transport) return;
				// A choice this device saved while the read was in flight is newer than the read.
				const config = state.config || found;
				publish({ ...state, config });
				const local = localChoice(latest.current.thingtime);
				const step = interfaceLoadStep(config, local);
				// None saved yet (an account from before sync was on by default), or this
				// device picked more recently: its choice becomes the account's.
				if (step === 'save') writeChoice(local).catch(reportError);
				else if (step === 'take' && config) applyChoice(config, latest.current.setThingtime);
			})
			.catch(() => {
				// Offline or an older origin: this device keeps its own style.
			});
		return () => controller.abort();
	}, [ownerId, loading, dataPlane, deviceOnly]);

	return null;
}
