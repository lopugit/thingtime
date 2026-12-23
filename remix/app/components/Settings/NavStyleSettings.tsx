import React from 'react';
import { Button, Flex, Switch, Text } from '@chakra-ui/react';
import { useNavigate } from 'react-router';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { installSuiteOnServer } from '../Builder/installSuite';
import { useLopu } from '../Lopu/useLopu';
import { NAV_VARIANT_LABELS, NAV_VARIANT_OPTIONS, isBuilderNavVariant } from '../Nav/navVariant';
import { useInterfaceSync } from '../Nav/InterfaceSyncHost';
import { useNavVariant } from '../Nav/useNavVariant';
import { useElectronDesktop } from '../Shell/ShellProvider';
import type { SettingRowModel } from './settingsRows';

const THINGTIME_APP = 'thingtime';

// The parts a viewer can open in the Builder; each is a page of the Thingtime app.
type Part = 'app' | 'nav' | 'drawer' | 'thing' | 'profile' | 'things' | 'feed' | 'messages' | 'notifications' | 'search' | 'schemas' | 'components' | 'lopu' | 'passwords' | 'docs' | 'settings';
const PART_NAMES: Record<Part, string> = { app: 'the app layout', nav: 'the navbar', drawer: 'the drawer', thing: 'the Thing page', profile: 'the profile page', things: 'the Things page', feed: 'the feed', messages: 'Messages', notifications: 'the notifications page', search: 'the search page', schemas: 'the schemas page', components: 'the Components page', lopu: 'the Lopu page', passwords: 'the passwords page', docs: 'the docs home', settings: 'the settings' };
const CUSTOMISE: [Part, string][] = [
	['app', 'Customise app layout in Builder'],
	['nav', 'Customise in Builder'],
	['drawer', 'Customise drawer in Builder'],
	['thing', 'Customise Thing page in Builder'],
	['profile', 'Customise profile page in Builder'],
	['things', 'Customise Things page in Builder'],
	['feed', 'Customise feed in Builder'],
	['messages', 'Customise Messages in Builder'],
	['notifications', 'Customise notifications in Builder'],
	['search', 'Customise search in Builder'],
	['schemas', 'Customise schemas in Builder'],
	['components', 'Customise Components page in Builder'],
	['lopu', 'Customise Lopu page in Builder'],
	['passwords', 'Customise passwords page in Builder'],
	['docs', 'Customise docs home in Builder'],
	// Each settings category is its own page; this opens Appearance's, and the Builder's page list has the rest.
	['settings', 'Customise settings in Builder']
];

/** Settings, Appearance: the row choosing which navbar the app draws, with
 * ways into the Builder to change the chosen one and the drawer. */
export const useNavStyleRow = (onNavigate?: () => void): SettingRowModel => {
	const { variant, setVariant } = useNavVariant();
	const user = useCurrentUser();
	const signedIn = !!user && !user.temporary;
	const electron = useElectronDesktop();
	const navigate = useNavigate();
	const lopu = useLopu();
	const sync = useInterfaceSync();
	// Which page is being opened: the app layout's, the navbar's, the drawer's, the Thing page's, the profile's, the Things page's, the feed's, Messages' or the settings'.
	const [opening, setOpening] = React.useState<Part | null>(null);

	// Install the Thingtime app only where the viewer has no copy yet (their
	// edits are kept), then open their own copy of this navbar's (or the
	// drawer's, or the Thing page's) page.
	const customise = async (part: Part) => {
		if (!isBuilderNavVariant(variant) || opening) return;
		setOpening(part);
		try {
			const installed = await installSuiteOnServer(THINGTIME_APP, { onlyMissing: true });
			const pageId = installed.pageIds?.[part === 'nav' ? `nav-${variant}` : part === 'settings' ? 'settings-appearance' : part];
			if (!pageId) throw new Error('missing page');
			onNavigate?.();
			navigate(`/builder?page=${encodeURIComponent(pageId)}`);
		} catch {
			lopu({ title: `Could not open ${PART_NAMES[part]} in the Builder`, description: 'The Thingtime app could not be installed. Try again in a moment.', status: 'error' });
		} finally {
			setOpening(null);
		}
	};

	const hint = electron
		? 'The desktop app keeps its titlebar navbar for now; this choice applies in the browser'
		: isBuilderNavVariant(variant)
			? signedIn
				? 'Built with the Builder: customise your own copy'
				: 'Built with the Builder: sign in to customise it'
			: 'The look of the bar at the top of every page';

	return {
		id: 'navStyle',
		label: 'Navigation style',
		hint,
		control: (
			<Flex columnGap={1} rowGap={1} flexWrap="wrap" justifyContent="flex-end">
				{NAV_VARIANT_OPTIONS.map((option) => (
					<Button key={option} size="xs" variant={variant === option ? 'solid' : 'ghost'} aria-pressed={variant === option} onClick={() => setVariant(option)}>
						{NAV_VARIANT_LABELS[option]}
					</Button>
				))}
				{isBuilderNavVariant(variant) && signedIn ? (
					<>
						{CUSTOMISE.map(([part, label]) => (
							<Button key={part} size="xs" variant="outline" isLoading={opening === part} isDisabled={!!opening && opening !== part} loadingText="Opening" onClick={() => void customise(part)}>
								{label}
							</Button>
						))}
					</>
				) : null}
				{sync.available ? (
					<Flex as="label" width="100%" justifyContent="flex-end" alignItems="center" gap={2} fontSize="12px" cursor="pointer" title="On (the default): every device you sign in on uses the style you picked most recently, unless you turn this off there. Off: this device keeps its own style.">
						<Switch size="sm" isChecked={sync.following} isDisabled={sync.busy} onChange={(event) => void sync.setFollowing(event.target.checked)} data-testid="interface-sync" />
						Same on all my devices
					</Flex>
				) : null}
				{sync.error ? (
					<Text width="100%" textAlign="right" fontSize="11px" color="var(--tt-danger, #d6455a)">
						{sync.error}
					</Text>
				) : null}
			</Flex>
		)
	};
};
