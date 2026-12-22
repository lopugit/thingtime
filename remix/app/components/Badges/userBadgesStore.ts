import React from 'react';
import { IncompatibleThingtimeCapabilityError } from '~/api/utils/capabilities/requireCapability.client';
import { useCharacterScope } from '~/components/Characters/CharacterScope';
import { pruneCacheNamespace, readStampedCache, writeStampedCache } from '~/hooks/localCache';
import { listUserBadges } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { rootIdentity } from '~/utils/rootIdentity';
import { createUserBadgesStore, type PersistedUserBadges, type UserBadge, type UserBadgesStore } from './userBadgesCore';

// The badges beside people's names. Every name asks this store, which sends one
// request per batch of names and keeps the answers for the viewer, the API
// origin and the database they were read from. Nothing polls.

const CACHE_PREFIX = 'tt-user-badges:';
// Viewers kept in this browser's storage (accounts switched between).
const CACHED_SCOPES = 4;

const stores = new Map<string, UserBadgesStore>();
// Origins whose API has no badges: not asked again until the page reloads.
const unsupported = new Set<string>();

// A login, logout, account switch or database change drops everything in memory.
rootIdentity.subscribe(() => {
	if (rootIdentity.read().pending) stores.clear();
});

const storeFor = (scope: { origin: string; viewer: string; plane: string | null; characterId?: string; includeHidden: boolean }): UserBadgesStore => {
	const { origin, viewer, plane, characterId, includeHidden } = scope;
	const scopeKey = JSON.stringify([origin, viewer, plane]);
	const key = `${scopeKey}:${includeHidden}`;
	const existing = stores.get(key);
	if (existing) return existing;
	const cacheKey = `${CACHE_PREFIX}${scopeKey}`;
	const store = createUserBadgesStore({
		load: async (userIds) => {
			const { generation, pending } = rootIdentity.read();
			const assertViewer = () => {
				if (pending || rootIdentity.read().generation !== generation) throw new Error('The account changed.');
			};
			assertViewer();
			try {
				const response = await listUserBadges({ userIds, includeHidden }, { characterId });
				assertViewer();
				return response;
			} catch (error) {
				if (error instanceof IncompatibleThingtimeCapabilityError) unsupported.add(origin);
				throw error;
			}
		},
		// Hidden badges are only for the recipient and admins, so they stay in memory.
		persistence: includeHidden
			? undefined
			: {
					read: () => readStampedCache<PersistedUserBadges>(cacheKey),
					write: (value) => {
						writeStampedCache(cacheKey, value);
						pruneCacheNamespace(CACHE_PREFIX, cacheKey, CACHED_SCOPES);
					}
				}
	});
	stores.set(key, store);
	return store;
};

export type UserBadgesState = { badges: readonly UserBadge[] | undefined; failed: boolean; supported: boolean };

/** A person's badges with the state a settings or admin list needs. No id, no request. */
export const useUserBadgesState = (userId: string | null | undefined, options?: { includeHidden?: boolean }): UserBadgesState => {
	const viewer = useCurrentUser()?.id ?? 'anon';
	const characterId = useCharacterScope()?.id;
	const plane = useDataPlane();
	const origin = typeof window === 'undefined' ? '' : window.location.origin;
	// While the account is changing nothing is asked; the new viewer's store loads once it is known.
	const changing = React.useSyncExternalStore(rootIdentity.subscribe, () => rootIdentity.read().pending, () => false);
	const store = storeFor({ origin, viewer, plane, characterId, includeHidden: options?.includeHidden === true });
	const badges = React.useSyncExternalStore(store.subscribe, () => (userId && !unsupported.has(origin) ? store.get(userId) : undefined), () => undefined);
	const failed = React.useSyncExternalStore(store.subscribe, () => !!userId && store.failed(userId), () => false);
	const supported = React.useSyncExternalStore(store.subscribe, () => !unsupported.has(origin), () => true);
	React.useEffect(() => {
		if (userId && !changing && !unsupported.has(origin)) store.request(userId);
	}, [store, userId, origin, changing]);
	return { badges, failed, supported };
};

/** A person's badges, or undefined until they are known. */
export const useUserBadges = (userId: string | null | undefined): readonly UserBadge[] | undefined => useUserBadgesState(userId).badges;

/** Read one person's badges again, wherever they show. */
export const invalidateUserBadges = (userId: string): void => stores.forEach((store) => store.invalidate(userId));

/** Paint a badge as shown or hidden before the server answers. */
export const setUserBadgeHiddenLocally = (userId: string, assignmentId: string, hidden: boolean): void => stores.forEach((store) => store.setHidden(userId, assignmentId, hidden));
