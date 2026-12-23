import React from 'react';

import type { FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { pruneCacheNamespace } from '~/hooks/localCache';
import { loadWebpageClient } from '../Builder/useWebpage';
import { acceptOwnerProfile, OWNER_PROFILE_CACHE_PREFIX, ownerProfileDocumentCacheKey, readNavDocumentCache, writeNavDocumentCache, type ShellNavDocument } from './shellNavDocument';

const REFRESH_ON_FOCUS_AFTER_MS = 15_000;
// One key per profile opened: keep a few, so they never fill the browser's storage.
const MAX_CACHED_PROFILES = 12;

type OwnerProfile = { key: string | null; document: ShellNavDocument | null; limits?: FeatureLimits };

const EMPTY: OwnerProfile = { key: null, document: null };

/** The profile page `ownerId` shares with this viewer (`pageId`, from the
 * server's profile answer), painted from cache and refreshed in the
 * background. A null `pageId` for a known owner means nothing is shared, so
 * the cached copy goes too. */
export const useOwnerProfileDocument = (pageId: string | null, ownerId: string | null): { document: ShellNavDocument | null; limits?: FeatureLimits; pending: boolean } => {
	const viewerId = useCurrentUser()?.id || null;
	const dataPlane = useDataPlane() || 'home';
	const cacheKey = ownerId ? ownerProfileDocumentCacheKey(viewerId, ownerId, dataPlane) : null;
	const key = cacheKey && pageId ? `${cacheKey}:${pageId}` : null;
	const cached = React.useMemo(() => {
		const document = cacheKey && pageId ? readNavDocumentCache(cacheKey) : null;
		return document?.pageId === pageId ? document : null;
	}, [cacheKey, pageId]);
	const [loaded, setLoaded] = React.useState<OwnerProfile>(EMPTY);

	React.useEffect(() => {
		if (!cacheKey || !ownerId) return;
		if (!pageId) {
			writeNavDocumentCache(cacheKey, null);
			return;
		}
		let generation = 0;
		let controller: AbortController | null = null;
		let lastAt = 0;
		const refresh = async () => {
			controller?.abort();
			const request = (controller = new AbortController());
			const mine = ++generation;
			lastAt = Date.now();
			const result = await loadWebpageClient({ kind: 'id', id: pageId }, request.signal);
			if (mine !== generation || request.signal.aborted) return;
			// An outage keeps the copy on screen; only a definite answer replaces it.
			if (result.status === 'error') {
				setLoaded((previous) => (previous.key === key ? previous : { key, document: cached }));
				return;
			}
			const document = result.status === 'ready' ? acceptOwnerProfile(result.data, ownerId) : null;
			writeNavDocumentCache(cacheKey, document);
			pruneCacheNamespace(OWNER_PROFILE_CACHE_PREFIX, cacheKey, MAX_CACHED_PROFILES);
			setLoaded({ key, document, limits: result.status === 'ready' ? result.data.featureLimits : undefined });
		};
		void refresh();
		const onFocus = () => {
			if (Date.now() - lastAt > REFRESH_ON_FOCUS_AFTER_MS) void refresh();
		};
		window.addEventListener('focus', onFocus);
		return () => {
			generation += 1;
			controller?.abort();
			window.removeEventListener('focus', onFocus);
		};
	}, [cacheKey, key, pageId, ownerId, cached]);

	if (!key) return { document: null, pending: false };
	if (loaded.key === key) return { document: loaded.document, limits: loaded.limits, pending: false };
	return { document: cached, pending: !cached };
};
