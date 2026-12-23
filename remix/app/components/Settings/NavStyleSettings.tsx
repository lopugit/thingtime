import React from 'react';
import { Button, Flex, Switch, Text } from '@chakra-ui/react';
import { useNavigate } from 'react-router';

import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { installSuiteOnServer } from '../Builder/installSuite';
import { loadWebpageClient } from '../Builder/useWebpage';
import { useLopu } from '../Lopu/useLopu';
import { NAV_VARIANT_LABELS, NAV_VARIANT_OPTIONS, isBuilderNavVariant } from '../Nav/navVariant';
import { useInterfaceSync } from '../Nav/InterfaceSyncHost';
import { useNavVariant, useProfileLayout } from '../Nav/useNavVariant';
import { aclForAudience } from '../Sharing/audienceCore';
import { PROFILE_PAGE_KEY, acceptResolvedNav, profilePageSharing } from '../Shell/shellNavDocument';
import { useElectronDesktop } from '../Shell/ShellProvider';
import type { SettingRowModel } from './settingsRows';

const THINGTIME_APP = 'thingtime';

// The parts a viewer can open in the Builder; each is a page of the Thingtime app.
type Part = 'app' | 'nav' | 'drawer' | 'thing' | 'profile' | 'things' | 'feed' | 'messages' | 'notifications' | 'search' | 'schemas' | 'components' | 'lopu' | 'passwords' | 'docs' | 'fields' | 'nested' | 'settings';
const PART_NAMES: Record<Part, string> = { app: 'the app layout', nav: 'the navbar', drawer: 'the drawer', thing: 'the Thing page', profile: 'the profile page', things: 'the Things page', feed: 'the feed', messages: 'Messages', notifications: 'the notifications page', search: 'the search page', schemas: 'the schemas page', components: 'the Components page', lopu: 'the Lopu page', passwords: 'the passwords page', docs: 'the docs home', fields: 'the field rows', nested: 'the Thing data rows', settings: 'the settings' };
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
	['fields', 'Customise password entries in Builder'],
	['nested', 'Customise Thing data in Builder'],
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

// The viewer's own saved profile page and who may read it.
type OwnProfilePage = { status: 'loading' | 'missing' | 'error' } | { status: 'ready'; id: string; acl: string[] };

const SHARING_HINTS = {
	private: 'Visitors see your profile in their own layout.',
	public: 'Anyone who can see your profile sees your layout. The page and what it names (its Components, its Actions and any data picked by ID) become readable by them. Lists and searches still show only what each visitor may see.',
	custom: 'Shared with a custom audience'
};

/** Settings, Appearance: whether visitors see the viewer's customised profile
 * page (that page's own audience), and whether the viewer sees other people's.
 * `active`: whether the tab shows, so the page loads only then. */
export const useProfileLayoutRows = (active: boolean): SettingRowModel[] => {
	const user = useCurrentUser();
	const viewerId = user && !user.temporary ? user.id : null;
	const dataPlane = useDataPlane() || 'home';
	const scope = viewerId ? `${dataPlane}:${viewerId}` : null;
	const api = useApi();
	const lopu = useLopu();
	const { layout, setLayout } = useProfileLayout();
	const [loaded, setLoaded] = React.useState<{ scope: string | null; page: OwnProfilePage }>({ scope: null, page: { status: 'loading' } });
	const [saving, setSaving] = React.useState(false);
	const page: OwnProfilePage = loaded.scope === scope ? loaded.page : { status: 'loading' };

	React.useEffect(() => {
		if (!active || !scope || !viewerId) return;
		const controller = new AbortController();
		void loadWebpageClient({ kind: 'id', id: PROFILE_PAGE_KEY }, controller.signal).then((result) => {
			if (controller.signal.aborted) return;
			const id = result.status === 'ready' ? acceptResolvedNav(result.data, viewerId, PROFILE_PAGE_KEY)?.pageId : null;
			const acl = result.status === 'ready' ? result.data.page?.acl : undefined;
			setLoaded({ scope, page: result.status === 'error' || (id && !acl) ? { status: 'error' } : id && acl ? { status: 'ready', id, acl } : { status: 'missing' } });
		});
		return () => controller.abort();
	}, [active, scope, viewerId]);

	const setShared = async (shared: boolean) => {
		if (page.status !== 'ready' || saving) return;
		const acl = aclForAudience(shared ? 'public' : 'private', page.acl.filter((entry) => entry !== 'tt:inherit'));
		const show = (next: string[]) => setLoaded((previous) => (previous.scope === scope ? { scope, page: { ...page, acl: next } } : previous));
		show(acl);
		setSaving(true);
		try {
			const response: any = await api.v1.things.bulk({ op: 'share', ids: [page.id], acl });
			if (!response?.ok || response.succeeded !== 1) throw new Error(response?.results?.find((result: any) => !result.ok)?.error || response?.error);
			window.dispatchEvent(new CustomEvent('thingtime:webpage-saved', { detail: { pageKey: PROFILE_PAGE_KEY, siteRoute: null } }));
		} catch (err: any) {
			show(page.acl);
			lopu({ title: 'Could not change who sees your profile layout', description: err?.error || err?.message || 'Please try again in a moment.', status: 'error' });
		} finally {
			setSaving(false);
		}
	};

	const sharing = page.status === 'ready' ? profilePageSharing(page.acl) : 'private';
	const ownHint = page.status === 'missing' ? 'Customise your profile page first.' : page.status === 'error' ? 'Your profile page could not be loaded. Open settings again to retry.' : SHARING_HINTS[sharing];

	return [
		...(viewerId
			? [
					{
						id: 'shareProfileLayout',
						label: 'Show my customised profile to visitors',
						hint: ownHint,
						switch: { checked: sharing !== 'private', disabled: page.status !== 'ready' || saving, onChange: (checked: boolean) => void setShared(checked) }
					}
				]
			: []),
		{
			id: 'profileLayouts',
			label: 'Show other people’s profile layouts',
			hint: 'Off: every profile uses your own layout.',
			switch: { checked: layout === 'owner', onChange: (checked) => setLayout(checked ? 'owner' : 'mine') }
		}
	];
};
