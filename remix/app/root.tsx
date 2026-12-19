import { ThingDraftsProvider } from './drafts/ThingDrafts';
import { PAGE_VIEWPORT_CSS } from './components/Layout/pageViewport';
import { LOPU_WINDOW_Z } from './components/Nav/Drawer/useDrawer';
import { useBackgroundRefresh } from '~/hooks/useBackgroundRefresh';
import { useLoaderData, useLocation, useRevalidator } from 'react-router';
import React from 'react';
import { pageTitle } from './utils/pageTitle';

import type { RootLoaderData } from './root-data.server';
import { GlobalStyles } from './globals/GlobalStyles';
import { AppLayoutHost, type RootApp } from './components/Shell/AppLayoutHost';
import { ChakraWrapper } from './Providers/Chakra/ChakraWrapper';
import { ThingtimeProvider } from './Providers/ThingtimeProvider';
import { TimelineProvider } from './timeline/TimelineProvider';
import { CurrentPageBuilderProvider } from './components/Builder/CurrentPageBuilder';
import { BUILDER_OVERLAY_CHROME_CSS } from './components/Builder/BuilderOverlayHost';
import { LidarScanProvider } from './components/NativeBridge/LidarScanProvider';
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

  const nativeOwnerId = !identity.pending && rootData.dataPlane === 'home' && rootData.user?.accountKind === 'user' &&
    !rootData.user.temporary && !rootData.user.isCharacter ? rootData.user.id : undefined;
  const app = React.useMemo<RootApp>(() => ({
    mounted,
    popup: isAuthorizePopup,
    passwordSurface: isPasswordSurface,
    standalone: isStandalonePage,
    nativeOwner: nativeOwnerId,
    generation: identity.generation,
    dataPlane: rootData.dataPlane,
    pathname
  }), [mounted, isAuthorizePopup, isPasswordSurface, isStandalonePage, nativeOwnerId, identity.generation, rootData.dataPlane, pathname]);

  if (identity.pending && rootData.clientIdentityGeneration !== identity.generation) return <RootRecovery refreshing />;

  // The layout itself is Builder data: the Thingtime app's page document
  // (schemas/thingtimeApp/appLayout.ts), drawn region by region.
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
              <LidarScanProvider ownerId={nativeOwnerId} generation={identity.generation}>
                <AppLayoutHost app={app} />
              </LidarScanProvider>
            </TimelineProvider>
          </ThingDraftsProvider>
        </CurrentPageBuilderProvider>
      </ThingtimeProvider>
    </ChakraWrapper>
  );
}
