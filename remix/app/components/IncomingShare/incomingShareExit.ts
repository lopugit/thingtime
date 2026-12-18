/** Where the `/share` composer is running. The route hides the app shell, so
 * each host needs its own exit:
 * - `desktop-window`: the Mac app's separate share window (Electron preload
 *   exposes both `thingtimeShare` and `thingtimeDesktop`). Close the window;
 *   its navigation guard refuses other app routes.
 * - `share-extension`: the iOS Share extension's own web view. It injects only
 *   `thingtimeShare` and already shows a native Cancel, so no in-page exit.
 * - `app`: the main iOS app (a reopened saved share), browsers and PWAs.
 *   Go home, replacing the composer entry. Going back is not used: it can
 *   land on the sign-in page used mid-share. The saved share stays
 *   available to reopen until it is completed. */
export type IncomingShareHost = 'desktop-window' | 'share-extension' | 'app';

type HostWindow = {
 thingtimeShare?: unknown;
 thingtimeDesktop?: unknown;
 thingtimeNativeBridge?: { isNativeWebView?: boolean };
};

export function incomingShareHost(win: HostWindow | undefined): IncomingShareHost {
 if (!win?.thingtimeShare) return 'app';
 if (win.thingtimeDesktop) return 'desktop-window';
 if (win.thingtimeNativeBridge?.isNativeWebView) return 'app';
 return 'share-extension';
}

export type IncomingShareExit = 'close-window' | 'home' | 'none';

export function incomingShareExit(host: IncomingShareHost): IncomingShareExit {
 return host === 'share-extension' ? 'none' : host === 'desktop-window' ? 'close-window' : 'home';
}

export const incomingShareCloseLabel = (complete: boolean) => complete ? 'Done' : 'Close';
