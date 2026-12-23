import { readLocalCache, writeLocalCache } from '~/hooks/localCache';

// Which navbar the app shell draws. The app draws Builder Thingtime: a saved
// Builder navbar (see components/Shell/ShellNavHost), Halo until another style
// is chosen at thingtime.settings.nav.variant. `classic` is the built-in
// Nav.tsx with the native pages: it is no longer offered as a choice, and a
// saved native mode gets Halo, but the desktop app still draws it because its
// bar sits inside the window titlebar (Shell/AppNav.tsx). The navbar drawn is
// mirrored into the synchronous tt-nav-variant cache so the first paint already
// shows it while the localforage blob loads.

export const NAV_VARIANTS = ['classic', 'halo', 'command', 'orbit'] as const;

export type NavVariant = (typeof NAV_VARIANTS)[number];

export type BuilderNavVariant = Exclude<NavVariant, 'classic'>;

/** The navbar drawn until a style is chosen. */
export const DEFAULT_BUILDER_NAV_VARIANT: BuilderNavVariant = 'halo';

export const DEFAULT_NAV_VARIANT: NavVariant = DEFAULT_BUILDER_NAV_VARIANT;

/** The navbars a person can choose. Classic stays in the code for the desktop app only. */
export const NAV_VARIANT_OPTIONS: readonly BuilderNavVariant[] = ['halo', 'command', 'orbit'];

export const NAV_VARIANT_LABELS: Record<NavVariant, string> = {
	classic: 'Classic',
	halo: 'Halo',
	command: 'Command',
	orbit: 'Orbit'
};

export const NAV_VARIANT_SETTING_PATH = 'settings.nav.variant';

export const NAV_VARIANT_CACHE_KEY = 'tt-nav-variant';

// The whole interface: the built-in React components or Builder blocks. Only
// builder is drawn now; native stays as a stored value older devices may send.
export const INTERFACE_MODES = ['native', 'builder'] as const;

export type InterfaceMode = (typeof INTERFACE_MODES)[number];

export const INTERFACE_MODE_SETTING_PATH = 'settings.interface.mode';

// Whose layout another person's profile uses: the one they share (the default) or the viewer's own.
export type ProfileLayout = 'owner' | 'mine';

export const PROFILE_LAYOUT_SETTING_PATH = 'settings.interface.profileLayout';

export const normalizeProfileLayout = (value: unknown): ProfileLayout => (value === 'mine' ? 'mine' : 'owner');

export const isNavVariant = (value: unknown): value is NavVariant => typeof value === 'string' && (NAV_VARIANTS as readonly string[]).includes(value);

export const isBuilderNavVariant = (value: NavVariant): value is BuilderNavVariant => value !== 'classic';

/** A chosen navbar; Classic and anything unknown read as the default. */
export const normalizeNavVariant = (value: unknown): BuilderNavVariant => (isNavVariant(value) && isBuilderNavVariant(value) ? value : DEFAULT_BUILDER_NAV_VARIANT);

export const isInterfaceMode = (value: unknown): value is InterfaceMode => value === 'native' || value === 'builder';

export type NavPreference = {
	mode: InterfaceMode;
	/** The navbar drawn. */
	variant: NavVariant;
	/** The chosen Builder style. */
	builderVariant: BuilderNavVariant;
};

/** Resolve the saved navbar style. Everyone gets Builder Thingtime. A saved
 * native mode (the old default, synced to every device) gets Halo: the
 * Builder style stored beside it was the old default, not a choice on view. */
export const resolveNavPreference = (storedMode: unknown, storedVariant: unknown): NavPreference => {
	const builderVariant = storedMode === 'native' ? DEFAULT_BUILDER_NAV_VARIANT : normalizeNavVariant(storedVariant);
	return { mode: 'builder', variant: builderVariant, builderVariant };
};

/** What choosing a navbar saves: the style, with builder mode. */
export const navVariantChoice = (variant: NavVariant): { mode: InterfaceMode; builderVariant: BuilderNavVariant } => ({ mode: 'builder', builderVariant: normalizeNavVariant(variant) });

export const readNavVariantCache = (): BuilderNavVariant => normalizeNavVariant(readLocalCache<string>(NAV_VARIANT_CACHE_KEY));

export const writeNavVariantCache = (variant: NavVariant): void => writeLocalCache(NAV_VARIANT_CACHE_KEY, variant);

// The saved Builder page for a variant. It matches suiteAppPageKey('thingtime',
// 'nav-<variant>') for the thingtime app suite, so installing the suite and
// opening this key in the Builder edit the same page the navbar renders.
export const navVariantPageKey = (variant: BuilderNavVariant): string => `thingtime-nav-${variant}`;
