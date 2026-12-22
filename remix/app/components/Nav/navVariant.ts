import { readLocalCache, writeLocalCache } from '~/hooks/localCache';

// Which navbar the app shell draws. `classic` is the built-in Nav.tsx; the
// others are saved Builder pages (see components/Shell/ShellNavHost). Two
// preferences decide it: the interface mode (native, the default, or builder)
// at thingtime.settings.interface.mode and the Builder navbar style at
// thingtime.settings.nav.variant. The resulting navbar is mirrored into the
// synchronous tt-nav-variant cache so the first paint already shows it instead
// of flashing the classic one while the localforage blob loads. The desktop app
// always draws Classic (Shell/AppNav.tsx).

export const NAV_VARIANTS = ['classic', 'halo', 'command', 'orbit'] as const;

export type NavVariant = (typeof NAV_VARIANTS)[number];

export type BuilderNavVariant = Exclude<NavVariant, 'classic'>;

export const DEFAULT_NAV_VARIANT: NavVariant = 'classic';

/** The Builder navbar drawn in builder mode until a style is chosen. */
export const DEFAULT_BUILDER_NAV_VARIANT: BuilderNavVariant = 'command';

export const NAV_VARIANT_LABELS: Record<NavVariant, string> = {
	classic: 'Classic',
	halo: 'Halo',
	command: 'Command',
	orbit: 'Orbit'
};

export const NAV_VARIANT_SETTING_PATH = 'settings.nav.variant';

export const NAV_VARIANT_CACHE_KEY = 'tt-nav-variant';

// The whole interface: the built-in React components or Builder blocks.
export const INTERFACE_MODES = ['native', 'builder'] as const;

export type InterfaceMode = (typeof INTERFACE_MODES)[number];

export const INTERFACE_MODE_SETTING_PATH = 'settings.interface.mode';

// Whose layout another person's profile uses: the one they share (the default) or the viewer's own.
export type ProfileLayout = 'owner' | 'mine';

export const PROFILE_LAYOUT_SETTING_PATH = 'settings.interface.profileLayout';

export const normalizeProfileLayout = (value: unknown): ProfileLayout => (value === 'mine' ? 'mine' : 'owner');

export const isNavVariant = (value: unknown): value is NavVariant => typeof value === 'string' && (NAV_VARIANTS as readonly string[]).includes(value);

export const normalizeNavVariant = (value: unknown): NavVariant => (isNavVariant(value) ? value : DEFAULT_NAV_VARIANT);

export const isBuilderNavVariant = (value: NavVariant): value is BuilderNavVariant => value !== 'classic';

export const isInterfaceMode = (value: unknown): value is InterfaceMode => value === 'native' || value === 'builder';

export type NavPreference = {
	mode: InterfaceMode;
	/** The navbar drawn: Classic in native mode, else the Builder style. */
	variant: NavVariant;
	/** The Builder style builder mode draws, kept while native mode is on. */
	builderVariant: BuilderNavVariant;
};

/** Resolve the saved interface mode and navbar style. A saved Builder style
 * without a saved mode means builder (people who chose one before the mode
 * existed keep it); nothing saved means native. */
export const resolveNavPreference = (storedMode: unknown, storedVariant: unknown): NavPreference => {
	const style = isNavVariant(storedVariant) && isBuilderNavVariant(storedVariant) ? storedVariant : null;
	const mode: InterfaceMode = isInterfaceMode(storedMode) ? storedMode : style ? 'builder' : 'native';
	const builderVariant = style || DEFAULT_BUILDER_NAV_VARIANT;
	return { mode, variant: mode === 'native' ? 'classic' : builderVariant, builderVariant };
};

/** What choosing a navbar saves. Classic only switches to native mode, so the
 * Builder style stays for switching back; a Builder style is saved with builder mode. */
export const navVariantChoice = (variant: NavVariant): { mode: InterfaceMode; builderVariant?: BuilderNavVariant } =>
	isBuilderNavVariant(variant) ? { mode: 'builder', builderVariant: variant } : { mode: 'native' };

export const readNavVariantCache = (): NavVariant => normalizeNavVariant(readLocalCache<string>(NAV_VARIANT_CACHE_KEY));

export const writeNavVariantCache = (variant: NavVariant): void => writeLocalCache(NAV_VARIANT_CACHE_KEY, variant);

// The saved Builder page for a variant. It matches suiteAppPageKey('thingtime',
// 'nav-<variant>') for the thingtime app suite, so installing the suite and
// opening this key in the Builder edit the same page the navbar renders.
export const navVariantPageKey = (variant: BuilderNavVariant): string => `thingtime-nav-${variant}`;
