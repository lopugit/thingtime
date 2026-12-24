import { setItemMakingRoom } from '../../hooks/localCache';
import React from 'react';

// Full-width posts. A post's owner can set crystal.width = 'full' so its card
// spans the whole content area of the page instead of the 680px reading
// column: an interactive Thing (a side-scroller, a map, a dashboard) or wide
// media then gets whatever resolution the window has. The card's text,
// actions and comments stay in a centred reading column (POST_READING_WIDTH);
// only the stage (linked Things, gallery, photos) uses the full width.
//
// Pages keep their own centred columns, so the card measures its way out: it
// reads the page's content box and its own column, then sets a margin and a
// width. Nothing about the page layout changes for ordinary posts.

export const POST_READING_WIDTH = 680;

// The content area a full-width card fills. A page with its own side column
// (a subspace sidebar) marks its post column with data-tt-post-bleed so cards
// stop at that column instead of sliding under the sidebar.
export const POST_BLEED_SELECTOR = '[data-tt-post-bleed], .mainFlexChildrenContainer';

export const POST_FULL_WIDTH_REQUIREMENTS = {
	'api.things': '1.75.0',
	'api.things-update': '1.35.0'
} as const;

type Edge = { left: number; width: number };

// Where the card sits so that it covers `root`, measured from its own column.
export const fullBleedBox = (root: Edge, column: Edge): { marginLeft: number; width: number } => ({
	marginLeft: Math.round((root.left - column.left) * 100) / 100,
	width: Math.max(0, Math.round(root.width * 100) / 100)
});

// The one rule the card uses: the owner asked for it, the surface allows it
// (feeds, profiles and the post page; never a nested or compact card) and the
// viewer has not turned full-width posts off for this browser.
export const postSpansFullWidth = (input: { width?: unknown; surfaceAllows?: boolean; preference: boolean }): boolean =>
	input.width === 'full' && !!input.surfaceAllows && input.preference;

// Measures the card out to the page's content box. Returns a ref for the card.
export const useFullBleed = (enabled: boolean) => {
	const ref = React.useRef<HTMLDivElement | null>(null);
	React.useLayoutEffect(() => {
		const element = ref.current;
		const column = element?.parentElement;
		const root = element?.closest(POST_BLEED_SELECTOR);
		if (!enabled || !element || !column || !root) return;
		const measure = () => {
			const box = fullBleedBox(root.getBoundingClientRect(), column.getBoundingClientRect());
			element.style.marginLeft = `${box.marginLeft}px`;
			element.style.width = `${box.width}px`;
			element.style.maxWidth = 'none';
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(root);
		observer.observe(column);
		return () => {
			observer.disconnect();
			element.style.marginLeft = '';
			element.style.width = '';
			element.style.maxWidth = '';
		};
	}, [enabled]);
	return ref;
};

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;
const browserStorage = (): PreferenceStorage | null => (typeof window === 'undefined' ? null : window.localStorage);

// A per-browser on/off choice about posts (Settings → Things), on by default
// and read synchronously so the first paint already has the final layout.
export const postPreference = (key: string, changeEvent: string) => {
	let memory: boolean | null = null;
	const read = (storage: PreferenceStorage | null = browserStorage()): boolean => {
		if (memory !== null) return memory;
		try {
			return storage?.getItem(key) !== 'off';
		} catch {
			return true;
		}
	};
	const write = (on: boolean, storage: PreferenceStorage | null = browserStorage()): boolean => {
		try {
			if (!storage) throw new Error('no storage');
			setItemMakingRoom(storage, key, on ? 'on' : 'off');
			memory = null;
		} catch {
			// storage disabled: this tab keeps the choice in memory
			memory = on;
		}
		if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(changeEvent));
		return on;
	};
	const subscribe = (listener: () => void) => {
		const onStorage = (event: StorageEvent) => {
			if (event.key === null || event.key === key) listener();
		};
		window.addEventListener(changeEvent, listener);
		window.addEventListener('storage', onStorage);
		return () => {
			window.removeEventListener(changeEvent, listener);
			window.removeEventListener('storage', onStorage);
		};
	};
	const usePreference = (): boolean => React.useSyncExternalStore(subscribe, () => read(), () => true);
	return { read, write, usePreference };
};

export const POST_WIDTH_PREFERENCE_KEY = 'tt-post-full-width-v1';
export const { read: readFullWidthPosts, write: writeFullWidthPosts, usePreference: useFullWidthPosts } = postPreference(POST_WIDTH_PREFERENCE_KEY, 'tt-post-full-width');

// Not in postDesign.ts, which the server imports: this needs React.
// "Show custom post designs" (Settings → Things → Post designs).
export const POST_DESIGN_PREFERENCE_KEY = 'tt-post-designs-v1';
export const { read: readPostDesigns, write: writePostDesigns, usePreference: usePostDesigns } = postPreference(POST_DESIGN_PREFERENCE_KEY, 'tt-post-designs');
