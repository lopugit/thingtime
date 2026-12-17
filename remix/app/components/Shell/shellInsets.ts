import { readLocalCache, writeLocalCache } from '~/hooks/localCache';

// Page content stays clear of an app-shell navbar through two measured CSS
// variables. Authored regions mark themselves with
// data-user-shell-inset="top" | "bottom"; the host measures them and publishes
//   --tt-shell-inset-top     distance from the layer's top edge to the bottom of the top region
//   --tt-shell-inset-bottom  distance from the top of the bottom region to the viewport bottom
// and points the existing --tt-nav-clearance (which every page already uses
// under the classic 54px bar) at the top inset. With the classic navbar none of
// them is set, so the stylesheet default applies.

export type RectLike = { top: number; bottom: number; width: number; height: number };

export type ShellInsets = { top: number; bottom: number };

const visible = (rect: RectLike) => rect.width > 0 && rect.height > 0;

// A region touching the layer's edge reserves from that edge to its far side
// (safe area included); one that does not, its own height only, so a region
// drawn in the wrong place can never cover most of the page.
const EDGE_SLACK_PX = 1;

/** Insets for one layer: `layer.top` is its top edge, `layer.bottom` the
 * viewport bottom. Regions hidden at this width (display:none) count as 0. */
export const measureShellInsets = (layer: { top: number; bottom: number }, tops: RectLike[], bottoms: RectLike[]): ShellInsets => {
	const top = tops.filter(visible).reduce((most, rect) => Math.max(most, rect.top <= layer.top + EDGE_SLACK_PX ? rect.bottom - layer.top : rect.height), 0);
	const bottom = bottoms.filter(visible).reduce((most, rect) => Math.max(most, rect.bottom >= layer.bottom - EDGE_SLACK_PX ? layer.bottom - rect.top : rect.height), 0);
	return { top: Math.max(0, Math.ceil(top)), bottom: Math.max(0, Math.ceil(bottom)) };
};

type StyleTarget = { style: { setProperty: (name: string, value: string) => void; removeProperty: (name: string) => void } };

export const SHELL_INSET_PROPERTIES = ['--tt-shell-inset-top', '--tt-shell-inset-bottom', '--tt-nav-clearance'] as const;

// Pixels, or a CSS length (the built-in defaults below need the safe area).
type InsetValues = { top: number | string; bottom: number | string };
const css = (value: number | string) => (typeof value === 'number' ? `${value}px` : value);

/** Publish insets on the document root, or clear them (null) for the classic navbar. */
export const applyShellInsets = (root: StyleTarget, insets: InsetValues | null): void => {
	if (!insets) {
		for (const name of SHELL_INSET_PROPERTIES) root.style.removeProperty(name);
		return;
	}
	root.style.setProperty('--tt-shell-inset-top', css(insets.top));
	root.style.setProperty('--tt-shell-inset-bottom', css(insets.bottom));
	root.style.setProperty('--tt-nav-clearance', css(insets.top));
};

/** What a built-in navbar (schemas/thingtimeApp/navComponents.ts) covers before
 * its first measure: the 52px top bar in every style, and on a phone Orbit's
 * dock (26px + 62px + 12px padding and the bottom safe area). Each also shows
 * its own drawer control at every width. */
export const defaultShellFrame = (variant: string, mobile: boolean): InsetValues & { drawerControl: boolean } => ({
	top: 52,
	bottom: variant === 'orbit' && mobile ? 'calc(100px + env(safe-area-inset-bottom, 0px))' : 0,
	drawerControl: true
});

// The last measured frame per navbar style (insets, and whether the navbar
// shows its own drawer control), so a reload reserves the right space and hides
// the floating drawer button before the navbar module has loaded and measured.
const SHELL_INSET_CACHE_KEY = 'tt-shell-insets';

export type ShellFrame = ShellInsets & { drawerControl: boolean };

const isInsets = (value: unknown): value is ShellInsets =>
	!!value && typeof value === 'object' && Number.isFinite((value as ShellInsets).top) && Number.isFinite((value as ShellInsets).bottom);

export const readShellInsetCache = (variant: string): ShellFrame | null => {
	const cached = readLocalCache<Record<string, unknown>>(SHELL_INSET_CACHE_KEY)?.[variant];
	if (!isInsets(cached)) return null;
	// Entries written before drawerControl was recorded: every built-in navbar has one.
	const drawerControl = (cached as Partial<ShellFrame>).drawerControl !== false;
	return { top: Math.max(0, cached.top), bottom: Math.max(0, cached.bottom), drawerControl };
};

export const writeShellInsetCache = (variant: string, frame: ShellFrame): void => {
	const all = readLocalCache<Record<string, unknown>>(SHELL_INSET_CACHE_KEY);
	writeLocalCache(SHELL_INSET_CACHE_KEY, { ...(all && typeof all === 'object' ? all : {}), [variant]: frame });
};

/** A `$ui` command input (a control's data-tt-action-inputs) names `name`. */
export const isShellCommandInput = (raw: string | null, name: string): boolean => {
	if (!raw) return false;
	try {
		const input = JSON.parse(raw);
		return !!input && input.op === 'command' && input.name === name;
	} catch {
		return false;
	}
};

/** A `$ui` command input names `drawer.toggle`. */
export const isDrawerToggleInput = (raw: string | null): boolean => isShellCommandInput(raw, 'drawer.toggle');
