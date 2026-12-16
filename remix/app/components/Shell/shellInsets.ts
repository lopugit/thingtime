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

/** Publish insets on the document root, or clear them (null) for the classic navbar. */
export const applyShellInsets = (root: StyleTarget, insets: ShellInsets | null): void => {
	if (!insets) {
		for (const name of SHELL_INSET_PROPERTIES) root.style.removeProperty(name);
		return;
	}
	root.style.setProperty('--tt-shell-inset-top', `${insets.top}px`);
	root.style.setProperty('--tt-shell-inset-bottom', `${insets.bottom}px`);
	root.style.setProperty('--tt-nav-clearance', `${insets.top}px`);
};

// The last measured insets per navbar style, so a reload reserves the right
// space before the navbar module has loaded and been measured.
const SHELL_INSET_CACHE_KEY = 'tt-shell-insets';

const isInsets = (value: unknown): value is ShellInsets =>
	!!value && typeof value === 'object' && Number.isFinite((value as ShellInsets).top) && Number.isFinite((value as ShellInsets).bottom);

export const readShellInsetCache = (variant: string): ShellInsets | null => {
	const cached = readLocalCache<Record<string, unknown>>(SHELL_INSET_CACHE_KEY)?.[variant];
	return isInsets(cached) ? { top: Math.max(0, cached.top), bottom: Math.max(0, cached.bottom) } : null;
};

export const writeShellInsetCache = (variant: string, insets: ShellInsets): void => {
	const all = readLocalCache<Record<string, unknown>>(SHELL_INSET_CACHE_KEY);
	writeLocalCache(SHELL_INSET_CACHE_KEY, { ...(all && typeof all === 'object' ? all : {}), [variant]: insets });
};

/** A `$ui` command input names `drawer.toggle`. */
export const isDrawerToggleInput = (raw: string | null): boolean => {
	if (!raw) return false;
	try {
		const input = JSON.parse(raw);
		return !!input && input.op === 'command' && input.name === 'drawer.toggle';
	} catch {
		return false;
	}
};
