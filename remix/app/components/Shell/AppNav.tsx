import React from 'react';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { CommanderV2 } from '../Commander/CommanderV2';
import { isMobileViewportNow } from '../Nav/Drawer/useDrawer';
import { Nav } from '../Nav/Nav';
import { isBuilderNavVariant, readNavVariantCache } from '../Nav/navVariant';
import { useNavVariant } from '../Nav/useNavVariant';
import { isElectronDesktop, useElectronDesktop } from './ShellProvider';
import { applyShellInsets, defaultShellFrame, readShellInsetCache } from './shellInsets';

const loadShellNavHost = () => import('./ShellNavHost');
// Start fetching the navbar module as this file loads (at boot, before the
// first render) when the first paint will draw a Builder navbar, so it is
// usually ready by the first render.
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellNavHost();
const ShellNavHost = React.lazy(loadShellNavHost);

/** The app navbar: the classic Nav, or the chosen Builder navbar. The desktop
 * app keeps the classic navbar, which also draws its window titlebar. */
export const AppNav = () => {
	const { variant } = useNavVariant();
	const electron = useElectronDesktop();
	const user = useCurrentUser();
	const builder = !electron && isBuilderNavVariant(variant);

	// Before the navbar module has loaded and measured itself, reserve its space
	// and hide the floating drawer button from the last measure (or the built-in
	// navbar's frame on a first visit), so nothing shifts or flashes. Clear
	// everything when the classic navbar returns.
	React.useLayoutEffect(() => {
		if (!builder) return;
		const root = document.documentElement;
		root.classList.add('tt-shell-nav');
		// Layout effects run children first: when the module was already loaded,
		// the navbar has just measured itself, so keep that.
		if (!root.style.getPropertyValue('--tt-shell-inset-top')) {
			const frame = readShellInsetCache(variant) || defaultShellFrame(variant, isMobileViewportNow());
			applyShellInsets(root, frame);
			root.classList.toggle('tt-shell-drawer-control', frame.drawerControl);
		}
		return () => {
			applyShellInsets(root, null);
			root.classList.remove('tt-shell-nav', 'tt-shell-drawer-control');
		};
	}, [builder, variant]);

	if (!builder) return <Nav />;
	return (
		<>
			{/* The Commander stays mounted: ⌘K and `search.open` open it. */}
			<CommanderV2 key={user?.id || 'anonymous'} global id="nav" />
			{/* The space is already reserved; the bar draws when its module arrives. */}
			<React.Suspense fallback={null}>
				<ShellNavHost key={variant} variant={variant} />
			</React.Suspense>
		</>
	);
};
