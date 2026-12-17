import React from 'react';
import { Button, Flex } from '@chakra-ui/react';
import { useNavigate } from 'react-router';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { installSuiteOnServer } from '../Builder/installSuite';
import { useLopu } from '../Lopu/useLopu';
import { NAV_VARIANTS, NAV_VARIANT_LABELS, isBuilderNavVariant } from '../Nav/navVariant';
import { useNavVariant } from '../Nav/useNavVariant';
import { useElectronDesktop } from '../Shell/ShellProvider';
import { SettingRow } from './SettingsSection';

const THINGTIME_APP = 'thingtime';

/** Settings, Appearance: which navbar the app draws, and ways into the
 * Builder to change the chosen one and the drawer. */
export const NavStyleSettingRow = ({ onNavigate }: { onNavigate?: () => void }) => {
	const { variant, setVariant } = useNavVariant();
	const user = useCurrentUser();
	const signedIn = !!user && !user.temporary;
	const electron = useElectronDesktop();
	const navigate = useNavigate();
	const lopu = useLopu();
	// Which page is being opened: the navbar's or the drawer's.
	const [opening, setOpening] = React.useState<'nav' | 'drawer' | null>(null);

	// Install the Thingtime app only where the viewer has no copy yet (their
	// edits are kept), then open their own copy of this navbar's (or the
	// drawer's) page.
	const customise = async (part: 'nav' | 'drawer') => {
		if (!isBuilderNavVariant(variant) || opening) return;
		setOpening(part);
		try {
			const installed = await installSuiteOnServer(THINGTIME_APP, { onlyMissing: true });
			const pageId = installed.pageIds?.[part === 'drawer' ? 'drawer' : `nav-${variant}`];
			if (!pageId) throw new Error('missing page');
			onNavigate?.();
			navigate(`/builder?page=${encodeURIComponent(pageId)}`);
		} catch {
			lopu({ title: part === 'drawer' ? 'Could not open the drawer in the Builder' : 'Could not open the navbar in the Builder', description: 'The Thingtime app could not be installed. Try again in a moment.', status: 'error' });
		} finally {
			setOpening(null);
		}
	};

	const hint = electron
		? 'The desktop app keeps the classic navbar for now; this choice applies in the browser'
		: isBuilderNavVariant(variant)
			? signedIn
				? 'Built with the Builder: customise your own copy'
				: 'Built with the Builder: sign in to customise it'
			: 'The look of the bar at the top of every page';

	return (
		<SettingRow label="Navigation style" hint={hint}>
			<Flex columnGap={1} rowGap={1} flexWrap="wrap" justifyContent="flex-end">
				{NAV_VARIANTS.map((option) => (
					<Button key={option} size="xs" variant={variant === option ? 'solid' : 'ghost'} aria-pressed={variant === option} onClick={() => setVariant(option)}>
						{NAV_VARIANT_LABELS[option]}
					</Button>
				))}
				{isBuilderNavVariant(variant) && signedIn ? (
					<>
						<Button size="xs" variant="outline" isLoading={opening === 'nav'} isDisabled={opening === 'drawer'} loadingText="Opening" onClick={() => void customise('nav')}>
							Customise in Builder
						</Button>
						<Button size="xs" variant="outline" isLoading={opening === 'drawer'} isDisabled={opening === 'nav'} loadingText="Opening" onClick={() => void customise('drawer')}>
							Customise drawer in Builder
						</Button>
					</>
				) : null}
			</Flex>
		</SettingRow>
	);
};
