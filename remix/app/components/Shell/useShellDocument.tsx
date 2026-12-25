import React from 'react';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { loadWebpageClient } from '../Builder/useWebpage';
import { acceptResolvedNav, readNavDocumentCache, writeNavDocumentCache, type ShellNavDocument } from './shellNavDocument';

const REFRESH_ON_FOCUS_AFTER_MS = 15_000;

/** The viewer's own saved page for an app-shell surface (pageKey), painted
 * from cache and refreshed in the background; `fallback` (the code-defined
 * Component, memoised by the caller) until and unless one exists, and always
 * while `enabled` is false. */
export const useShellDocument = (pageKey: string, cacheKeyFor: (viewerId: string, dataPlane: string) => string, fallback: ShellNavDocument, enabled = true): ShellNavDocument => {
	const user = useCurrentUser();
	const viewerId = enabled && user && !user.temporary ? user.id : null;
	const dataPlane = useDataPlane();
	const cacheKey = viewerId ? cacheKeyFor(viewerId, dataPlane || 'home') : null;
	const [loaded, setLoaded] = React.useState<{ key: string | null; document: ShellNavDocument | null }>(() => ({ key: cacheKey, document: cacheKey ? readNavDocumentCache(cacheKey) : null }));
	// A new viewer or data plane paints its own cached copy at once; another
	// viewer's page never shows.
	const saved = loaded.key === cacheKey ? loaded.document : cacheKey ? readNavDocumentCache(cacheKey) : null;

	React.useEffect(() => {
		if (!cacheKey || !viewerId) return;
		let generation = 0;
		let controller: AbortController | null = null;
		let lastAt = 0;
		const refresh = async (first = false) => {
			controller?.abort();
			const request = (controller = new AbortController());
			const mine = ++generation;
			lastAt = Date.now();
			const result = await loadWebpageClient({ kind: 'id', id: pageKey }, request.signal, { viewerId, dataPlane, ahead: first });
			if (mine !== generation || request.signal.aborted) return;
			// An outage keeps the cached copy; only a definite answer replaces it.
			if (result.status === 'error') return;
			const accepted = result.status === 'ready' ? acceptResolvedNav(result.data, viewerId, pageKey) : null;
			writeNavDocumentCache(cacheKey, accepted);
			setLoaded({ key: cacheKey, document: accepted });
		};
		void refresh(true);
		const onSaved = (event: Event) => {
			const key = (event as CustomEvent<{ pageKey?: string | null }>).detail?.pageKey;
			if (!key || key === pageKey) void refresh();
		};
		const onFocus = () => {
			if (Date.now() - lastAt > REFRESH_ON_FOCUS_AFTER_MS) void refresh();
		};
		window.addEventListener('thingtime:webpage-saved', onSaved);
		window.addEventListener('focus', onFocus);
		return () => {
			generation += 1;
			controller?.abort();
			window.removeEventListener('thingtime:webpage-saved', onSaved);
			window.removeEventListener('focus', onFocus);
		};
	}, [cacheKey, viewerId, dataPlane, pageKey]);

	return saved || fallback;
};
