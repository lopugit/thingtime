import type { Location } from 'react-router';

const shownPaths = new Map<string, string>();

/** The address bar shows `shown` while the router still has `opened`; a reload opens `shown`. */
export const noteShownPath = (opened: string, shown: string) => { shownPaths.set(opened, shown); };

/**
 * The key ScrollRestoration saves and restores a scroll position under.
 *
 * React Router gives the location of every full page load the key "default",
 * so all the documents opened in one tab share a single saved position: a
 * fresh load of /settings#lopu-credits restored where the previous page was
 * scrolled (often the top) once the router settled, after the page had
 * already scrolled to the section. Full loads are keyed by their URL instead,
 * so a reload still returns to where it was; in-app navigations keep their
 * own per-entry key.
 */
export const scrollRestorationKey = (location: Pick<Location, 'key' | 'pathname' | 'search' | 'hash'>): string =>
	location.key === 'default' ? `${shownPaths.get(location.pathname) ?? location.pathname}${location.search}${location.hash}` : location.key;
