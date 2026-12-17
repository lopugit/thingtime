import React from 'react';
import { useLocation, useNavigate } from 'react-router';

import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useTtTheme } from '~/hooks/useTtTheme';
import { isElectronDesktop } from '~/utils/electronBridge';
import { getUserDisplayName } from '~/utils/userIdentity';
import { useLopuStreamingActivity } from '../Lopu/LopuActivityBadge';
import { useLopu } from '../Lopu/useLopu';
import { isLopuHostHiddenOnPath, useLopuSettings } from '../Lopu/useLopuSettings';
import { useUnicornGallop } from '../Nav/Nav';
import { NavLogoMark, NavPageMenuAnchor, currentPageTitle, type NavPageMenuAnchorHandle } from '../Nav/NavLogoMenu';
import { NotificationsProvider, useNotifications } from '../Nav/NotificationsBell';
import { navPagePlace } from '../Nav/navPageMenu';
import { useNavVariant } from '../Nav/useNavVariant';
import { useDrawer, useIsMobileViewport } from '../Nav/Drawer/useDrawer';
import { useThingtime } from '../Thingtime/useThingtime';
import { runShellCommand, type ShellCommandHandlers, type ShellPreferenceKey } from './shellCommands';
import { ShellCommandContext, ShellSlotContext, publishShellScope, type ShellCommandRunner, type ShellSlots } from './shellContext';
import { shellIconSlot } from './ShellIconSlot';
import { buildShellScope, shellEditTarget, shellEditorTarget } from './shellScope';

// The app shell: the closed command registry behind `$ui` op `command`, and the
// live `shell` template scope. Mounted once in root.tsx around the navbar and
// the page, so a saved navbar, a page and the classic Nav share one
// notifications store and one page menu.

const useDocumentTitle = (pathname: string) => {
	const [title, setTitle] = React.useState(currentPageTitle);
	React.useEffect(() => {
		const read = () => setTitle(currentPageTitle());
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.head, { childList: true, subtree: true, characterData: true });
		return () => observer.disconnect();
	}, [pathname]);
	return title;
};

const useElectronDesktop = () => {
	const [electron, setElectron] = React.useState(isElectronDesktop);
	React.useEffect(() => {
		const read = () => setElectron(isElectronDesktop());
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, []);
	return electron;
};

const ShellScopePublisher = ({ electron, pageMenuOpen }: { electron: boolean; pageMenuOpen: boolean }) => {
	const { pathname } = useLocation();
	const user = useCurrentUser();
	const claimedUser = user?.temporary ? null : user;
	const mobile = useIsMobileViewport();
	const { open, direction } = useDrawer();
	const lopuSettings = useLopuSettings();
	const notifications = useNotifications();
	// The same store the classic Lopu button's activity badge reads.
	const lopuBusy = useLopuStreamingActivity();
	const { variant, mode } = useNavVariant();
	const { preset } = useTtTheme();
	const title = useDocumentTitle(pathname);
	const scope = React.useMemo(
		() =>
			buildShellScope({
				path: pathname,
				place: navPagePlace(pathname),
				title,
				mobile,
				electron,
				drawerOpen: !!open,
				drawerDirection: direction === 'right' ? 'right' : 'left',
				lopuOpen: !!lopuSettings.open && !lopuSettings.settings?.minimised,
				lopuAvailable: !isLopuHostHiddenOnPath(pathname),
				lopuBusy,
				unread: notifications?.unread || 0,
				pageMenuOpen,
				accountName: claimedUser ? getUserDisplayName(claimedUser) : null,
				navVariant: variant,
				interfaceMode: mode,
				themePreset: preset
			}),
		[pathname, title, mobile, electron, open, direction, lopuSettings.open, lopuSettings.settings?.minimised, lopuBusy, notifications?.unread, pageMenuOpen, claimedUser, variant, mode, preset]
	);
	React.useEffect(() => publishShellScope(scope), [scope]);
	React.useEffect(() => () => publishShellScope(null), []);
	return null;
};

const ShellCommands = ({ onPageMenuOpenChange, children }: { onPageMenuOpenChange: (open: boolean) => void; children: React.ReactNode }) => {
	const { pathname } = useLocation();
	const navigate = useNavigate();
	const api = useApi();
	const user = useCurrentUser();
	const lopu = useLopu();
	const { thingtime } = useThingtime();
	const { toggleOpen, openSearch, setDirection } = useDrawer();
	const { toggleOpen: toggleLopu } = useLopuSettings();
	const notifications = useNotifications();
	const { setVariant, setMode } = useNavVariant();
	const { setPreset } = useTtTheme();
	const { onLogoClick, galloping } = useUnicornGallop();
	const pageMenu = React.useRef<NavPageMenuAnchorHandle>(null);
	const homeOrigin = React.useRef<HTMLElement | null>(null);

	// The 7-click gallop plays on the control that sent `home.open`.
	React.useEffect(() => {
		const target = homeOrigin.current;
		if (!target || !galloping) return;
		target.style.animation = 'tt-gallop 1.1s ease-in-out';
		return () => {
			target.style.animation = '';
		};
	}, [galloping]);

	const latest = {
		pathname,
		navigate,
		lopu,
		handlers: {
			'drawer.toggle': () => toggleOpen(),
			'history.back': () => navigate(-1),
			'history.forward': () => navigate(1),
			'page.reload': () => window.location.reload(),
			'search.open': () => openSearch(),
			'lopu.toggle': () => toggleLopu(),
			'home.open': ({ origin }) => {
				homeOrigin.current = origin instanceof HTMLElement ? origin : null;
				onLogoClick();
				if (pathname !== '/') navigate('/');
			},
			'edit.toggle': () => {
				const to = shellEditTarget(pathname, !!thingtime?.get?.('thingtimeUrlPageVisible'));
				if (to) navigate(to);
			},
			'editor.toggle': () => {
				const to = shellEditorTarget(pathname);
				if (to) navigate(to);
			},
			'notifications.toggle': ({ origin }) => {
				if (!notifications) return;
				notifications.toggleList(origin);
			},
			'page-menu.toggle': ({ origin }) => pageMenu.current?.toggle(origin)
		} satisfies ShellCommandHandlers,
		setPreference: (key: ShellPreferenceKey, value: string) => {
			if (key === 'nav.variant') setVariant(value);
			else if (key === 'interface.mode') setMode(value === 'builder' ? 'builder' : 'native');
			else if (key === 'drawer.direction') setDirection(value === 'right' ? 'right' : 'left');
			else if (key === 'theme.preset') {
				// Same as Settings, Appearance: a preset also clears the saved active theme.
				setPreset(value);
				if (user && !user.temporary) api.v1.themes.setActive({ themeId: null }).catch(() => {});
			}
		}
	};
	const latestRef = React.useRef(latest);
	latestRef.current = latest;

	const run = React.useCallback<ShellCommandRunner>((input, origin, trusted) => {
		const current = latestRef.current;
		runShellCommand(input, origin, {
			handlers: current.handlers,
			setPreference: current.setPreference,
			trusted,
			notify: (notice) => current.lopu({ ...notice })
		});
	}, []);

	return (
		<ShellCommandContext.Provider value={run}>
			{children}
			<NavPageMenuAnchor ref={pageMenu} onOpenChange={onPageMenuOpenChange} />
		</ShellCommandContext.Provider>
	);
};

/** Wrap the navbar and the page. `enabled` is false on focused auth surfaces
 * (the authorize popup), where there is no navbar and nothing polls. */
export const ShellProvider = ({ enabled = true, children }: { enabled?: boolean; children: React.ReactNode }) => {
	const electron = useElectronDesktop();
	// `synced` stays true once the page menu has opened, as the classic logo's.
	const [pageMenu, setPageMenu] = React.useState({ open: false, synced: false });
	const onPageMenuOpenChange = React.useCallback((open: boolean) => setPageMenu((previous) => (previous.open === open ? previous : { open, synced: previous.synced || open })), []);
	// The viewer's saved navigation logo fills data-user-shell-slot="logo" in the
	// navbar host, live pages and Builder previews alike. Like the classic logo,
	// it paints from this browser's cached copy and mounts the account document
	// (another device's edits) only once the page menu has been opened.
	const slots = React.useMemo<ShellSlots>(() => ({ logo: <NavLogoMark sync={pageMenu.synced} />, icon: shellIconSlot }), [pageMenu.synced]);
	if (!enabled) return <>{children}</>;
	return (
		<ShellSlotContext.Provider value={slots}>
			<NotificationsProvider>
				<ShellCommands onPageMenuOpenChange={onPageMenuOpenChange}>{children}</ShellCommands>
				<ShellScopePublisher electron={electron} pageMenuOpen={pageMenu.open} />
			</NotificationsProvider>
		</ShellSlotContext.Provider>
	);
};

export { isElectronDesktop, useElectronDesktop };
