import React from 'react';

import { isElectronDesktop } from '~/utils/electronBridge';
import { useElectronDesktop } from '../../Shell/ShellProvider';
import { isBuilderNavVariant, readNavVariantCache } from '../navVariant';
import { useNavVariant } from '../useNavVariant';
import { DrawerContent } from './DrawerContent';
import type { DrawerVariant } from './useDrawerMenu';

// The drawer body inside the panel and the hover popup: the native body, or in
// Builder Thingtime the Builder drawer (Shell/ShellDrawerHost.tsx). The panel
// chrome around it stays native either way. The desktop app keeps the native
// body, as it keeps the classic navbar.

const loadShellDrawerHost = () => import('../../Shell/ShellDrawerHost');
// Start fetching the Builder drawer as this file loads when the saved interface
// is Builder Thingtime, so it is usually ready before the drawer first opens.
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellDrawerHost();
const ShellDrawerHost = React.lazy(loadShellDrawerHost);

export const DrawerBody = ({ variant, onNavigate }: { variant: DrawerVariant; onNavigate?: () => void }) => {
	const { mode } = useNavVariant();
	const electron = useElectronDesktop();
	const native = <DrawerContent variant={variant} onNavigate={onNavigate} />;
	if (mode !== 'builder' || electron) return native;
	// Until its module arrives the native body shows, so the panel is never empty.
	return (
		<React.Suspense fallback={native}>
			<ShellDrawerHost variant={variant} onNavigate={onNavigate} />
		</React.Suspense>
	);
};
