import React from 'react';

import { useThingtime } from '~/components/Thingtime/useThingtime';
import { NAV_VARIANT_SETTING_PATH, normalizeNavVariant, readNavVariantCache, writeNavVariantCache, type NavVariant } from './navVariant';

// Navigation style preference, persisted at thingtime.settings.nav.variant the
// same way as the Lopu position: out of the undo timeline, broadcast across
// tabs, and mirrored into the synchronous cache that paints the first frame.
export const useNavVariant = () => {
	const { thingtime, setThingtime, loading } = useThingtime();

	const stored = thingtime?.settings?.nav?.variant;
	const variant: NavVariant = loading && typeof stored === 'undefined' ? readNavVariantCache() : normalizeNavVariant(stored);

	React.useEffect(() => {
		if (loading) return;
		writeNavVariantCache(variant);
	}, [loading, variant]);

	const setVariant = React.useCallback(
		(value: unknown) => {
			const next = normalizeNavVariant(value);
			writeNavVariantCache(next);
			setThingtime?.(NAV_VARIANT_SETTING_PATH, next, { ignoreUndoRedo: true, namespace: 'nav' });
		},
		[setThingtime]
	);

	return { variant, setVariant, loading };
};

// Mounted once under ThingtimeProvider so the first-paint cache follows the
// persisted preference (another tab, a restored snapshot) with no settings open.
export const NavVariantSync = () => {
	useNavVariant();
	return null;
};
