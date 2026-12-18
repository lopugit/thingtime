import { BrowserExtensionAccountBridge } from './components/Passwords/BrowserExtensionAccountBridge';
import { ThingDraftsProvider } from './drafts/ThingDrafts';
import { MobileDevicePresenceBootstrap } from './components/Devices/MobileDevicePresenceBootstrap';
import { NativeSyncBootstrap } from './fileSync/NativeSyncBootstrap';
import { SyncStartupNotice } from './fileSync/SyncStartupNotice';
import { RemoteSyncBootstrap } from './fileSync/RemoteSyncBootstrap';
import { PAGE_VIEWPORT_CSS } from './components/Layout/pageViewport';
import { LOPU_WINDOW_Z } from './components/Nav/Drawer/useDrawer';
import { useBackgroundRefresh } from '~/hooks/useBackgroundRefresh';
import { Outlet, ScrollRestoration, useLoaderData, useLocation, useRevalidator } from 'react-router';
import { scrollRestorationKey } from '~/components/Shell/scrollRestorationKey';
import { Box } from '@chakra-ui/react';
import { Analytics } from '@vercel/analytics/react';
import React from 'react';
import { pageTitle } from './utils/pageTitle';

import type { RootLoaderData } from './root-data.server';
import { GlobalStyles } from './globals/GlobalStyles';
import { Main } from './components/Layout/Main';
import { AppNav } from './components/Shell/AppNav';
import { ShellProvider } from './components/Shell/ShellProvider';
import { NavVariantSync } from './components/Nav/useNavVariant';
import { InterfaceSyncHost } from './components/Nav/InterfaceSyncHost';
import { DrawerSystem } from './components/Nav/Drawer/DrawerSystem';
import { ChakraWrapper } from './Providers/Chakra/ChakraWrapper';
import { ThingtimeProvider } from './Providers/ThingtimeProvider';
import { SharePreviewHost } from './components/Sharing/SharePreviewHost';
import { TimelineHost } from './components/Timeline/TimelineHost';
import { ThingReplicaSyncHost } from './storage/ThingReplicaSyncHost';
import { TimelineProvider } from './timeline/TimelineProvider';
import { CurrentPageBuilderProvider, CurrentPageBuilderToggle } from './components/Builder/CurrentPageBuilder';
import { BUILDER_OVERLAY_CHROME_CSS } from './components/Builder/BuilderOverlayHost';
import { DevKit } from './components/DevKit/DevKit';
import { ElectronBridgeHost } from './components/Electron/ElectronBridgeHost';
import { NativeBridgeHost } from './components/NativeBridge/NativeBridgeHost';
import { LidarScanProvider } from './components/NativeBridge/LidarScanProvider';
import { VisualSettingsHost } from './components/VisualSettings/VisualSettingsHost';
import { ThemeHost } from './components/ThemeSettings/ThemeHost';
import { ConfettiCanvas } from './components/Landing/ConfettiCanvas';
import { EasterEggs } from './components/EasterEggs/EasterEggs';
import { LopuPositionSync } from './components/Lopu/useLopuPosition';
import { MessengerNotifications } from './components/Messenger/MessengerNotifications';
import { MentionAutocompleteHost } from './components/Mentions/MentionAutocompleteHost';
import { AutoLoginPopup } from './components/Account/AutoLoginPopup';
import { WatchPendingApprovals } from './components/Watch/WatchPendingApprovals';
import { SiteBlocksHost } from './components/Builder/SiteBlocksHost';
import { LopuPageTracker } from './components/Lopu/useLopuPages';
import { LopuHost } from './components/Lopu/LopuHost';
import { rememberAuthReturnTo } from './utils/authReturn';
import { bindTransferIdentity } from './utils/thingTransfer/intent';
import { rootIdentity } from './utils/rootIdentity';
import { RootRecovery } from './components/Layout/RootRecovery';
import { scheduleSessionRecoveryReset } from './utils/sessionRecovery';

const setThingtime = (glob: any) => {
  try {
    glob.meta = {
      tmp: {},
      subscribers: {},
      state: {},
      db: {},
      stats: {
        db: {},
        limit: 9999,
        maxDepth: 99,
        count: 0
      },
      things: {}
    };
  } catch {
    // Global setup is best-effort in browser and server-like runtimes.
  }
};

try {
  setThingtime(window);
} catch {
  setThingtime(globalThis);
}

export default function App() {
  const rootData = useLoaderData() as RootLoaderData & { clientIdentityGeneration: number };
  const identity = React.useSyncExternalStore(rootIdentity.subscribe, rootIdentity.read, rootIdentity.read);
  React.useLayoutEffect(() => { rootIdentity.confirm(rootData.clientIdentityGeneration); }, [rootData.clientIdentityGeneration]);
  React.useEffect(() => {
    if (!identity.pending) return scheduleSessionRecoveryReset();
  }, [identity.pending]);
  const { envFromCookie, titlePrefix } = rootData;
  const { pathname, search, hash } = useLocation();
  const isStandalonePage = pathname.startsWith('/t/');
  const isPasswordSurface = pathname === '/passwords' || pathname === '/settings/passwords';
  const isAuthorizePopup = isStandalonePage || pathname === '/share' || pathname === '/invite' || pathname === '/authorize' || pathname === '/passwords/provider' || pathname === '/watch/pair' || pathname.startsWith('/pair/');
  const revalidator = useRevalidator();
  const [mounted, setMounted] = React.useState(false);
  React.useLayoutEffect(() => bindTransferIdentity(rootIdentity, rootData.user?.id, rootData.clientIdentityGeneration),
    [rootData.user?.id, rootData.clientIdentityGeneration]);

  React.useEffect(() => {
    setMounted(true);

    try {
      window.envFromCookie = {
        ...window.env,
        ...envFromCookie
      };
      window.env = {
        ...window.env,
        BRANCH_NAME: envFromCookie?.THINGTIME_BRANCH_NAME || 'git/unknown'
      };
    } catch {
      // Ignore non-browser runtimes.
    }
  }, [envFromCookie]);

  React.useEffect(() => {
    // Invite fragments are bearer credentials, never persist them as return-to hints.
    if (pathname === '/invite') return;
    rememberAuthReturnTo(`${pathname}${search}${hash}`);
  }, [hash, pathname, search]);

  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      // the generated marketing pages set their own title + meta description
      // (components/Marketing/MarketingShell.tsx useMarketingSeo). Match the
      // four registered routes exactly: a bare startsWith('/marketing') also
      // swallows /marketingfoo, which the '*' catch-all renders as the tree
      // viewer — nothing would then set its title and the tab would keep the
      // previous page's one.
      if (pathname === '/marketing' || pathname.startsWith('/marketing/')) return;
      document.title = pageTitle(pathname, titlePrefix);
    }
  }, [pathname, titlePrefix]);

  React.useEffect(() => {
    const refreshRootData = () => {
      revalidator.revalidate();
    };

    window.addEventListener('thingtime:root-data-refresh', refreshRootData);
    return () => window.removeEventListener('thingtime:root-data-refresh', refreshRootData);
  }, [revalidator]);

  useBackgroundRefresh('root-data', () => revalidator.state === 'idle' ? revalidator.revalidate() : undefined, 60_000, false);

  if (identity.pending && rootData.clientIdentityGeneration !== identity.generation) return <RootRecovery refreshing />;

  const nativeOwner = !identity.pending && rootData.dataPlane === 'home' && rootData.user?.accountKind === 'user' &&
    !rootData.user.temporary && !rootData.user.isCharacter ? rootData.user.id : undefined;

  return (
    <ChakraWrapper>
      <GlobalStyles />
      <style>{`
        ${PAGE_VIEWPORT_CSS}
        ${BUILDER_OVERLAY_CHROME_CSS}
        html[data-lopu-docked] #lopuPageViewport:not([data-lopu-split]) [data-testid="site-edit-pill"],
        html[data-lopu-docked] #lopuPageViewport:not([data-lopu-split]) [class~="tt.devKit"],
        html[data-lopu-sheet="open"] [data-testid="site-edit-pill"] { z-index: ${LOPU_WINDOW_Z - 1} !important; }
      `}</style>
      <ThingtimeProvider key={rootData.user?.id || 'guest'} accountId={rootData.user?.id} storageKey={rootData.user?.id ? `thingtime:account:${rootData.user.id}` : 'thingtime'}>
        <CurrentPageBuilderProvider accountId={rootData.user?.id}>
        <ThingDraftsProvider>
         <TimelineProvider>
         <LidarScanProvider ownerId={nativeOwner} generation={identity.generation}>
         {mounted && !isAuthorizePopup ? <><TimelineHost /><ThingReplicaSyncHost ownerId={nativeOwner} generation={identity.generation} dataPlane={rootData.dataPlane} /><SharePreviewHost /></> : null}
        <VisualSettingsHost />
        {mounted ? <BrowserExtensionAccountBridge /> : null}
        <LopuPageTracker />
        <ThemeHost />
        {/* Mirrors settings.lopu.position into the cache useLopu reads at fire time. */}
        <LopuPositionSync />
        {/* Mirrors settings.nav.variant into the cache the first frame reads. */}
        <NavVariantSync />
        {/* Follows the account's interface style when this device opted in. */}
        {mounted ? <InterfaceSyncHost /> : null}
        {mounted ? <ElectronBridgeHost /> : null}
        {mounted && nativeOwner ?
          <><MobileDevicePresenceBootstrap ownerId={nativeOwner} generation={identity.generation} />
          <NativeSyncBootstrap ownerId={nativeOwner} generation={identity.generation} />
          <SyncStartupNotice ownerId={nativeOwner} generation={identity.generation} />
          <RemoteSyncBootstrap ownerId={nativeOwner} generation={identity.generation} /></> : null}
        {mounted ? <NativeBridgeHost /> : null}
        {/* Invite signup and authorization/pairing use a focused auth
            surface with their own chrome, so the app shell (nav, drawer trigger,
            DevKit bubble, Main's footer + its 900px spacer) stays out of it. */}
        {/* The app shell: navbar commands, the `shell` template scope and the
            shared notifications store, around the navbar and the page. */}
        <ShellProvider enabled={!isAuthorizePopup}>
        <div id="lopuPageViewport">
        {isAuthorizePopup || isPasswordSurface ? null : <DevKit />}
        {isAuthorizePopup ? null : <AppNav />}
        <div id="lopuPageScroll">
        {isAuthorizePopup ? (
          <>
            {pathname === '/passwords/provider' && nativeOwner ? (
              <Box display="flex" justifyContent="flex-end" px={4} pt={2} _empty={{ display: 'none' }}>
                <CurrentPageBuilderToggle />
              </Box>
            ) : null}
            <Outlet />
          </>
        ) : (
          <Main>
            {/* Per-route and global blocks render around the native screen. */}
            <SiteBlocksHost>
              <Outlet />
            </SiteBlocksHost>
          </Main>
        )}
        </div>
        {isAuthorizePopup ? null : <DrawerSystem />}
        </div>
        </ShellProvider>
        {/* 🦄 Lopu: global floating launcher + draggable chat window (hidden on /lopu). */}
        {mounted && !isAuthorizePopup && !isPasswordSurface ? <LopuHost /> : null}
        {/* ⌘K quick switcher — global palette; renders nothing until opened. */}
        {/* Messenger: global new-message watcher (Lopu toasts + unread badge). */}
        {mounted && !isAuthorizePopup ? <MessengerNotifications /> : null}
        {/* @mention people suggestions for every prose field in the app. */}
        {mounted && !isAuthorizePopup && !isPasswordSurface ? <MentionAutocompleteHost /> : null}
        {mounted && !isAuthorizePopup ? <WatchPendingApprovals /> : null}
        {/* Signed out here but signed in on another Thingtime deployment →
            "continue as" suggestions (cross-deployment auto-login). */}
        {mounted && !isAuthorizePopup ? <AutoLoginPopup /> : null}
        {/* App-wide confetti canvas + easter eggs (🥚 party mode, window.tt). */}
        {!isStandalonePage ? <ConfettiCanvas /> : null}
        {mounted && !isStandalonePage ? <EasterEggs /> : null}
         </LidarScanProvider>
         </TimelineProvider>
        </ThingDraftsProvider>
        </CurrentPageBuilderProvider>
      </ThingtimeProvider>
      <ScrollRestoration getKey={scrollRestorationKey} />
      {mounted ? <Analytics /> : null}
    </ChakraWrapper>
  );
}
