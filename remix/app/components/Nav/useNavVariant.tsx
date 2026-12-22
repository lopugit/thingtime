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

// Interface mode and navigation style, persisted at thingtime.settings.interface.mode
// and thingtime.settings.nav.variant the same way as the Lopu position: out of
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
			const next = normalizeNavVariant(value);
			const choice = navVariantChoice(next);
			writeNavVariantCache(next);
			if (choice.builderVariant) setThingtime?.(NAV_VARIANT_SETTING_PATH, choice.builderVariant, SAVE);
			setThingtime?.(INTERFACE_MODE_SETTING_PATH, choice.mode, SAVE);
			// The newest choice wins across devices (interfaceSync.ts), so stamp it.
			const chosenAt = new Date().toISOString();
			setThingtime?.(INTERFACE_CHOSEN_AT_SETTING_PATH, chosenAt, SAVE);
			pushInterfaceStyle({ mode: choice.mode, builderVariant: choice.builderVariant || builderVariant, chosenAt });
		},
		[setThingtime, builderVariant]
	);

	const setMode = React.useCallback((value: InterfaceMode) => setVariant(value === 'builder' ? builderVariant : 'classic'), [setVariant, builderVariant]);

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
