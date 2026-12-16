import React from 'react';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { CommanderV2 } from '../Commander/CommanderV2';
import { Nav } from '../Nav/Nav';
import { isBuilderNavVariant, readNavVariantCache } from '../Nav/navVariant';
import { useNavVariant } from '../Nav/useNavVariant';
import { isElectronDesktop, useElectronDesktop } from './ShellProvider';
import { applyShellInsets, readShellInsetCache } from './shellInsets';

const loadShellNavHost = () => import('./ShellNavHost');
// Start fetching the navbar module as this file loads when the cached choice
// is a Builder navbar, so it is usually ready by the first render.
if (typeof window !== 'undefined' && readNavVariantCache() !== 'classic' && !isElectronDesktop()) void loadShellNavHost();
const ShellNavHost = React.lazy(loadShellNavHost);

/** The app navbar: the classic Nav, or the chosen Builder navbar. The desktop
 * app keeps the classic navbar, which also draws its window titlebar. */
export const AppNav = () => {
	const { variant } = useNavVariant();
	const electron = useElectronDesktop();
	const user = useCurrentUser();
	const builder = !electron && isBuilderNavVariant(variant);

	// Reserve the last measured space before the navbar module loads; clear
	// everything when the classic navbar returns.
	React.useLayoutEffect(() => {
		if (!builder) return;
		const root = document.documentElement;
		const cached = readShellInsetCache(variant);
		if (cached) applyShellInsets(root, cached);
		root.classList.add('tt-shell-nav');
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
			<React.Suspense fallback={null}>
				<ShellNavHost key={variant} variant={variant} />
			</React.Suspense>
		</>
	);
};
