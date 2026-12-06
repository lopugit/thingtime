// Activation links carry no provider response, session identifier, receipt or URL.
export const browserReturnLinks = {
  desktop: 'thingtime-desktop://browser-return',
  ios: 'thingtime://browser-return',
  android: 'thingtime-android://browser-return'
} as const;

export type BrowserReturnTarget = keyof typeof browserReturnLinks;

export function isBrowserReturnTarget(value: unknown): value is BrowserReturnTarget {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(browserReturnLinks, value);
}

export const BROWSER_RETURN_VERSION = '2.3.0';
export const BROWSER_RETURN_TIMEOUT_MS = 15 * 60 * 1000;
