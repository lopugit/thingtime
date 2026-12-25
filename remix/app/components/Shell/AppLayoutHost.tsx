import React from 'react';
import { Outlet, ScrollRestoration } from 'react-router';
import { Box } from '@chakra-ui/react';
import { Analytics } from '@vercel/analytics/react';
import { scrollRestorationKey } from './scrollRestorationKey';

import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { CurrentPageBuilderToggle } from '../Builder/CurrentPageBuilder';
import { SiteBlocksHost } from '../Builder/SiteBlocksHost';
import { BrowserExtensionAccountBridge } from '../Passwords/BrowserExtensionAccountBridge';
import { MobileDevicePresenceBootstrap } from '../Devices/MobileDevicePresenceBootstrap';
import { NativeSyncBootstrap } from '~/fileSync/NativeSyncBootstrap';
import { SyncStartupNotice } from '~/fileSync/SyncStartupNotice';
import { RemoteSyncBootstrap } from '~/fileSync/RemoteSyncBootstrap';
import { MainContent, MainFooter, MainFrame } from '../Layout/Main';
import { AppNav } from './AppNav';
import { ShellProvider, useElectronDesktop } from './ShellProvider';
import { NavVariantSync, useNavVariant } from '../Nav/useNavVariant';
import { isBuilderNavVariant, navVariantPageKey } from '../Nav/navVariant';
import { InterfaceSyncHost } from '../Nav/InterfaceSyncHost';
import { DrawerSystem } from '../Nav/Drawer/DrawerSystem';
import { CopyAppHost } from '../Builder/CopyAppHost';
import { SharePreviewHost } from '../Sharing/SharePreviewHost';
import { UrlNamesHost } from '../Sharing/UrlNamesHost';
import { NoticeMuteHost } from '../Notifications/NoticeMuteHost';
import { TimelineHost } from '../Timeline/TimelineHost';
import { ThingReplicaSyncHost } from '~/storage/ThingReplicaSyncHost';
import { DevKit } from '../DevKit/DevKit';
import { ElectronBridgeHost } from '../Electron/ElectronBridgeHost';
import { NativeBridgeHost } from '../NativeBridge/NativeBridgeHost';
import { VisualSettingsHost } from '../VisualSettings/VisualSettingsHost';
import { ThemeHost } from '../ThemeSettings/ThemeHost';
import { ConfettiCanvas } from '../Landing/ConfettiCanvas';
import { EasterEggs } from '../EasterEggs/EasterEggs';
import { LopuPositionSync } from '../Lopu/useLopuPosition';
import { MessengerNotifications } from '../Messenger/MessengerNotifications';
import { MentionAutocompleteHost } from '../Mentions/MentionAutocompleteHost';
import { AutoLoginPopup } from '../Account/AutoLoginPopup';
import { WatchPendingApprovals } from '../Watch/WatchPendingApprovals';
import { LopuPageTracker } from '../Lopu/useLopuPages';
import { LopuHost } from '../Lopu/LopuHost';
import { APP_LAYOUT_PAGE_KEY, BUILT_IN_APP_LAYOUT, acceptAppLayout, appLayoutDocumentCacheKey, type AppRegionKey } from '~/schemas/thingtimeApp/appLayout';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { askWebpagesAhead } from '../Builder/webpageReads';
import { DRAWER_PAGE_KEY } from './shellNavDocument';
import { useShellDocument } from './useShellDocument';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import { settingsPageKey } from '../Settings/settingsDocument';

// The root draws the Thingtime app's layout (schemas/thingtimeApp/appLayout.ts) through the Builder
// renderer. Each native block draws one region from the registry below; the
// built-in layout draws exactly what root.tsx drew before it became data.
// Regions only ever draw here: Builder pages, the Builder canvas and site
// pages pass their own renderNative, so a page can never draw the app's page
// outlet or a global host.

/** What the regions need from the root. */
// Vercel serves /_vercel/insights only to its own deployments. The desktop
// app's local server answers that script with the HTML shell, which the
// browser fails to parse ("Unexpected token '<'").
export const VercelAnalytics = () => (useElectronDesktop() ? null : <Analytics />);

export type RootApp = {
	/** False on the first render, before effects run. */
	mounted: boolean;
	/** Focused auth surfaces (authorize, invite, pairing, /t/ pages): no app shell. */
	popup: boolean;
	/** The password manager screens. */
	passwordSurface: boolean;
	/** /t/ standalone pages. */
	standalone: boolean;
	/** The signed-in person on the home data plane, for device sync. */
	nativeOwner: string | undefined;
	generation: number;
	dataPlane: string | undefined;
	pathname: string;
};

const RootAppContext = React.createContext<RootApp | null>(null);
const useRootApp = (): RootApp => {
	const app = React.useContext(RootAppContext);
	if (!app) throw new Error('App regions draw only inside AppLayoutHost');
	return app;
};

type Region = React.ComponentType<{ children?: React.ReactNode }>;
type Gate = (app: RootApp) => boolean;

const live: Gate = (app) => app.mounted && !app.popup;
const shelled: Gate = (app) => !app.popup;
const owner: Gate = (app) => app.mounted && !!app.nativeOwner;
const always: Gate = () => true;

/** A region that draws `draw` while `gate` holds, and nothing otherwise. */
const region = (name: string, gate: Gate, draw: (app: RootApp, children: React.ReactNode) => React.ReactNode): Region => {
	const Region = ({ children }: { children?: React.ReactNode }) => {
		const app = useRootApp();
		return gate(app) ? <>{draw(app, children)}</> : null;
	};
	Region.displayName = `AppRegion(${name})`;
	return Region;
};

/** Every region of the app layout, by key. Frames wrap their child regions. */
export const APP_REGION_COMPONENTS: Record<AppRegionKey, Region> = {
	timeline: region('timeline', live, () => <TimelineHost />),
	'replica-sync': region('replica-sync', live, (app) => <ThingReplicaSyncHost ownerId={app.nativeOwner} generation={app.generation} dataPlane={app.dataPlane} />),
	'share-preview': region('share-preview', live, () => <SharePreviewHost />),
	'url-names': region('url-names', live, () => <UrlNamesHost />),
	// "Don't show again" on every message, in every window that can show one.
	'notice-mutes': region('notice-mutes', always, () => <NoticeMuteHost />),
	'copy-app': region('copy-app', live, () => <CopyAppHost />),
	'visual-settings': region('visual-settings', always, () => <VisualSettingsHost />),
	'browser-extension': region('browser-extension', (app) => app.mounted, () => <BrowserExtensionAccountBridge />),
	'lopu-page-tracker': region('lopu-page-tracker', always, () => <LopuPageTracker />),
	theme: region('theme', always, () => <ThemeHost />),
	// Mirrors settings.lopu.position into the cache useLopu reads at fire time.
	'lopu-position': region('lopu-position', always, () => <LopuPositionSync />),
	// Mirrors settings.nav.variant into the cache the first frame reads.
	'nav-variant': region('nav-variant', always, () => <NavVariantSync />),
	// Follows the account's interface style unless this device opted out.
	'interface-sync': region('interface-sync', (app) => app.mounted, () => <InterfaceSyncHost />),
	'electron-bridge': region('electron-bridge', (app) => app.mounted, () => <ElectronBridgeHost />),
	'device-presence': region('device-presence', owner, (app) => <MobileDevicePresenceBootstrap ownerId={app.nativeOwner!} generation={app.generation} />),
	'native-sync': region('native-sync', owner, (app) => <NativeSyncBootstrap ownerId={app.nativeOwner!} generation={app.generation} />),
	'sync-startup-notice': region('sync-startup-notice', owner, (app) => <SyncStartupNotice ownerId={app.nativeOwner!} generation={app.generation} />),
	'remote-sync': region('remote-sync', owner, (app) => <RemoteSyncBootstrap ownerId={app.nativeOwner!} generation={app.generation} />),
	'native-bridge': region('native-bridge', (app) => app.mounted, () => <NativeBridgeHost />),
	// The app shell: navbar commands, the `shell` template scope and the
	// shared notifications store, around the navbar and the page. Invite
	// signup and authorization/pairing use a focused auth surface with their
	// own chrome, so the shell's navbar, drawer and DevKit stay out of it.
	shell: region('shell', always, (app, children) => (
		<ShellProvider enabled={!app.popup}>
			<div id="lopuPageViewport">{children}</div>
		</ShellProvider>
	)),
	devkit: region('devkit', (app) => !app.popup && !app.passwordSurface, () => <DevKit />),
	nav: region('nav', shelled, () => <AppNav />),
	'page-scroll': region('page-scroll', always, (_app, children) => <div id="lopuPageScroll">{children}</div>),
	main: region('main', always, (app, children) => (app.popup ? children : <MainFrame>{children}</MainFrame>)),
	page: region('page', always, (app) =>
		app.popup ? (
			<>
				{app.pathname === '/passwords/provider' && app.nativeOwner ? (
					<Box display="flex" justifyContent="flex-end" px={4} pt={2} _empty={{ display: 'none' }}>
						<CurrentPageBuilderToggle />
					</Box>
				) : null}
				<Outlet />
			</>
		) : (
			<MainContent>
				{/* Per-route and global blocks render around the native screen. */}
				<SiteBlocksHost>
					<Outlet />
				</SiteBlocksHost>
			</MainContent>
		)
	),
	footer: region('footer', shelled, () => <MainFooter />),
	drawer: region('drawer', shelled, () => <DrawerSystem />),
	// 🦄 Lopu: global floating launcher + draggable chat window (hidden on /lopu).
	lopu: region('lopu', (app) => live(app) && !app.passwordSurface, () => <LopuHost />),
	// Messenger: global new-message watcher (Lopu toasts + unread badge).
	'messenger-notifications': region('messenger-notifications', live, () => <MessengerNotifications />),
	// @mention people suggestions for every prose field in the app.
	mentions: region('mentions', (app) => live(app) && !app.passwordSurface, () => <MentionAutocompleteHost />),
	'watch-approvals': region('watch-approvals', live, () => <WatchPendingApprovals />),
	// Signed out here but signed in on another Thingtime deployment →
	// "continue as" suggestions (cross-deployment auto-login).
	'auto-login': region('auto-login', live, () => <AutoLoginPopup />),
	// App-wide confetti canvas + easter eggs (🥚 party mode, window.tt).
	confetti: region('confetti', (app) => !app.standalone, () => <ConfettiCanvas />),
	'easter-eggs': region('easter-eggs', (app) => app.mounted && !app.standalone, () => <EasterEggs />),
	'scroll-restoration': region('scroll-restoration', always, () => <ScrollRestoration getKey={scrollRestorationKey} />),
	analytics: region('analytics', (app) => app.mounted, () => <VercelAnalytics />)
};

const renderRegion = (key: string, _block: WebpageBlock, children?: React.ReactNode): React.ReactNode => {
	const Region = Object.prototype.hasOwnProperty.call(APP_REGION_COMPONENTS, key) ? APP_REGION_COMPONENTS[key as AppRegionKey] : null;
	return Region ? <Region>{children}</Region> : null;
};

// shortcut: blocks a viewer adds beside the regions draw, but no page Action
// surface wraps the layout, so their Actions do not run; add one when someone
// needs interactive blocks in the app layout itself.
const LayoutDocument = ({ document }: { document: typeof BUILT_IN_APP_LAYOUT }) => (
	<WebpageBlocksRenderer blocks={document.blocks} componentsByRef={document.componentsByRef} renderNative={renderRegion} chrome={null} bare />
);

/** A saved layout that fails to draw falls back to the built-in one. */
class SavedLayoutBoundary extends React.Component<{ resetKey: unknown; children: React.ReactNode }, { failed: unknown }> {
	state = { failed: null as unknown };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	componentDidUpdate(previous: { resetKey: unknown }) {
		if (previous.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: null });
	}
	render() {
		return this.state.failed ? <LayoutDocument document={BUILT_IN_APP_LAYOUT} /> : this.props.children;
	}
}

// The drawer's own menu (Nav/Drawer/CustomDrawerItems.tsx), a settings document.
const DRAWER_MENU_PAGE_KEY = settingsPageKey('custom-drawer-menu');

/** The app's layout: the built-in one, or in Builder Thingtime the viewer's
 * own saved copy (page `thingtime-app`) when it keeps every region. */
export const AppLayoutHost = ({ app }: { app: RootApp }) => {
	const { variant } = useNavVariant();
	const builder = !useElectronDesktop() && isBuilderNavVariant(variant);
	const user = useCurrentUser();
	const dataPlane = useDataPlane();
	const viewerId = builder && !app.popup && user && !user.temporary ? user.id : null;
	// The navbar, the drawer and its menu load after the layout, each as a module
	// of its own. Asked for here, their pages come in the layout's one request.
	// Before useShellDocument, whose first read takes its answer from this.
	React.useEffect(() => {
		if (viewerId && isBuilderNavVariant(variant)) askWebpagesAhead([APP_LAYOUT_PAGE_KEY, navVariantPageKey(variant), DRAWER_PAGE_KEY, DRAWER_MENU_PAGE_KEY], { viewerId, dataPlane });
	}, [viewerId, dataPlane, variant]);
	const saved = useShellDocument(APP_LAYOUT_PAGE_KEY, appLayoutDocumentCacheKey, BUILT_IN_APP_LAYOUT, builder);
	const document = React.useMemo(() => (builder && acceptAppLayout(saved)) || BUILT_IN_APP_LAYOUT, [builder, saved]);
	return (
		<RootAppContext.Provider value={app}>
			<SavedLayoutBoundary resetKey={document}>
				<LayoutDocument document={document} />
			</SavedLayoutBoundary>
		</RootAppContext.Provider>
	);
};
