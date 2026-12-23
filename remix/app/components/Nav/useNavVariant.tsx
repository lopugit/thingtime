import React from 'react';

import { useThingtime } from '~/components/Thingtime/useThingtime';
import { pushInterfaceStyle } from './InterfaceSyncHost';
import { INTERFACE_CHOSEN_AT_SETTING_PATH } from './interfaceSync';
import {
	INTERFACE_MODE_SETTING_PATH,
	NAV_VARIANT_SETTING_PATH,
	PROFILE_LAYOUT_SETTING_PATH,
	navVariantChoice,
	normalizeNavVariant,
	normalizeProfileLayout,
	readNavVariantCache,
	resolveNavPreference,
	writeNavVariantCache,
	type InterfaceMode,
	type ProfileLayout
} from './navVariant';

const SAVE = { ignoreUndoRedo: true, namespace: 'nav' } as const;

// Navigation style (and the interface mode saved with it), persisted at
// thingtime.settings.nav.variant and thingtime.settings.interface.mode the same way as the Lopu position: out of
// the undo timeline, broadcast across tabs, and the navbar they resolve to is
// mirrored into the synchronous cache that paints the first frame.
export const useNavVariant = () => {
	const { thingtime, setThingtime, loading } = useThingtime();

	const storedMode = thingtime?.settings?.interface?.mode;
	const storedVariant = thingtime?.settings?.nav?.variant;
	// The cached navbar stands in for both until the saved preferences load.
	const { mode, variant, builderVariant } =
		loading && typeof storedMode === 'undefined' && typeof storedVariant === 'undefined' ? resolveNavPreference(undefined, readNavVariantCache()) : resolveNavPreference(storedMode, storedVariant);

	React.useEffect(() => {
		if (loading) return;
		writeNavVariantCache(variant);
	}, [loading, variant]);

	const setVariant = React.useCallback(
		(value: unknown) => {
			// Classic is no longer offered: an old saved page asking for it keeps the current style.
			if (value === 'classic') return;
			const next = normalizeNavVariant(value);
			const choice = navVariantChoice(next);
			writeNavVariantCache(next);
			setThingtime?.(NAV_VARIANT_SETTING_PATH, choice.builderVariant, SAVE);
			setThingtime?.(INTERFACE_MODE_SETTING_PATH, choice.mode, SAVE);
			// The newest choice wins across devices (interfaceSync.ts), so stamp it.
			const chosenAt = new Date().toISOString();
			setThingtime?.(INTERFACE_CHOSEN_AT_SETTING_PATH, chosenAt, SAVE);
			pushInterfaceStyle({ mode: choice.mode, builderVariant: choice.builderVariant, chosenAt });
		},
		[setThingtime]
	);

	// Native mode is no longer drawn: any mode saves builder with the chosen style.
	const setMode = React.useCallback((_value: InterfaceMode) => setVariant(builderVariant), [setVariant, builderVariant]);

	return { variant, setVariant, mode, setMode, builderVariant, loading };
};

/** Whose layout other people's profiles use; `ready` once the saved choice is known. */
export const useProfileLayout = () => {
	const { thingtime, setThingtime, loading } = useThingtime();
	const stored = thingtime?.settings?.interface?.profileLayout;
	const setLayout = React.useCallback((value: ProfileLayout) => setThingtime?.(PROFILE_LAYOUT_SETTING_PATH, value, SAVE), [setThingtime]);
	return { layout: normalizeProfileLayout(stored), setLayout, ready: !loading || typeof stored !== 'undefined' };
};

// Mounted once under ThingtimeProvider so the first-paint cache follows the
// persisted preference (another tab, a restored snapshot) with no settings open.
export const NavVariantSync = () => {
	useNavVariant();
	return null;
};
