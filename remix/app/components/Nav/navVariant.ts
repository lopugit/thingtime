import { readLocalCache, writeLocalCache } from '~/hooks/localCache';

// Which navbar the app shell draws. `classic` is the built-in Nav.tsx; the
// others are saved Builder pages (see components/Shell/ShellNavHost). The
// preference lives at thingtime.settings.nav.variant and is mirrored into the
// synchronous tt-nav-variant cache so the first paint already shows the chosen
// navbar instead of flashing the classic one while the localforage blob loads.

export const NAV_VARIANTS = ['classic', 'halo', 'command', 'orbit'] as const;

export type NavVariant = (typeof NAV_VARIANTS)[number];

export type BuilderNavVariant = Exclude<NavVariant, 'classic'>;

export const DEFAULT_NAV_VARIANT: NavVariant = 'classic';

export const NAV_VARIANT_LABELS: Record<NavVariant, string> = {
	classic: 'Classic',
	halo: 'Halo',
	command: 'Command',
	orbit: 'Orbit'
};

export const NAV_VARIANT_SETTING_PATH = 'settings.nav.variant';

export const NAV_VARIANT_CACHE_KEY = 'tt-nav-variant';

export const isNavVariant = (value: unknown): value is NavVariant => typeof value === 'string' && (NAV_VARIANTS as readonly string[]).includes(value);

export const normalizeNavVariant = (value: unknown): NavVariant => (isNavVariant(value) ? value : DEFAULT_NAV_VARIANT);

export const isBuilderNavVariant = (value: NavVariant): value is BuilderNavVariant => value !== 'classic';

export const readNavVariantCache = (): NavVariant => normalizeNavVariant(readLocalCache<string>(NAV_VARIANT_CACHE_KEY));

export const writeNavVariantCache = (variant: NavVariant): void => writeLocalCache(NAV_VARIANT_CACHE_KEY, variant);

// The saved Builder page for a variant. It matches suiteAppPageKey('thingtime',
// 'nav-<variant>') for the thingtime app suite, so installing the suite and
// opening this key in the Builder edit the same page the navbar renders.
export const navVariantPageKey = (variant: BuilderNavVariant): string => `thingtime-nav-${variant}`;
