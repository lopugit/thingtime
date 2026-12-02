import { SETTINGS_CONFIG_KIND, drawerLayoutCrystal, drawerLayoutStoredSettings, projectDrawerLayoutConfig, type DrawerLayoutConfig } from './drawerLayoutConfig';
import { DrawerLayoutConflictError, type DrawerLayoutTransport } from './drawerLayoutSync';

/** settings-config Things (1.70.0), exact `?ids=` reads, owner-library kind lists and revision-fenced writes. */
export const DRAWER_LAYOUT_THINGS_REQUIREMENT = { feature: 'api.things', minimum: '1.70.0' } as const;

export type DrawerLayoutTransportScope = {
	ownerId: string;
	/** Fences writes to the data plane this page loaded with. */
	dataPlane?: string | null;
};

export type DrawerLayoutTransportDeps = {
	fetch: typeof fetch;
	/** Resolves when the selected origin supports the generic Things contract. */
	requireCapability: (feature: string, minimum: string) => Promise<unknown>;
};

/**
 * Drawer layouts travel through the ordinary private Things API: no
 * settings-specific endpoint, the owner's ACL (`tt:user`), the Things revision
 * fence for concurrent devices, and the account/data-plane request fences.
 */
export function createDrawerLayoutTransport(scope: DrawerLayoutTransportScope, deps: DrawerLayoutTransportDeps): DrawerLayoutTransport {
	const headers: Record<string, string> = {
		Accept: 'application/json',
		'Content-Type': 'application/json',
		'X-Thingtime-Expected-Actor': scope.ownerId,
		...(scope.dataPlane ? { 'X-Thingtime-Expected-Data-Plane': scope.dataPlane } : {})
	};

	const request = async (path: string, init: RequestInit & { signal?: AbortSignal } = {}) => {
		await deps.requireCapability(DRAWER_LAYOUT_THINGS_REQUIREMENT.feature, DRAWER_LAYOUT_THINGS_REQUIREMENT.minimum);
		init.signal?.throwIfAborted();
		const response = await deps.fetch(path, { ...init, headers, credentials: 'same-origin', cache: 'no-store' });
		const data = await response.json().catch(() => null);
		if (response.status === 409) throw new DrawerLayoutConflictError();
		if (!response.ok || !data?.ok) {
			throw new Error(response.status === 401 ? 'Sign in again to sync your drawer layout.' : 'The drawer layout service is unavailable. Your drawer still works on this device.');
		}
		return data;
	};

	const project = (thing: unknown): DrawerLayoutConfig => {
		const config = projectDrawerLayoutConfig(thing, scope.ownerId);
		if (!config) throw new Error('That drawer layout does not belong to this account.');
		return config;
	};

	return {
		async read(id, signal) {
			const data = await request(`/api/v1/things?ids=${encodeURIComponent(JSON.stringify([id]))}`, { signal });
			const thing = Array.isArray(data.things) ? data.things[0] : null;
			return thing ? projectDrawerLayoutConfig(thing, scope.ownerId) : null;
		},
		async list(signal) {
			const configs: DrawerLayoutConfig[] = [];
			const seen = new Set<string>();
			let cursor: string | null = null;
			// Follow every page: the owner decides how many layouts they keep.
			do {
				const query = new URLSearchParams({ thingtime: SETTINGS_CONFIG_KIND, limit: '100', ...(cursor ? { cursor } : {}) });
				const data = await request(`/api/v1/things?${query}`, { signal });
				for (const thing of Array.isArray(data.things) ? data.things : []) {
					const config = projectDrawerLayoutConfig(thing, scope.ownerId);
					if (config && !seen.has(config.id)) {
						seen.add(config.id);
						configs.push(config);
					}
				}
				cursor = typeof data.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
			} while (cursor);
			return configs;
		},
		async create(input, signal) {
			const data = await request('/api/v1/things', {
				method: 'POST',
				signal,
				body: JSON.stringify({ shareId: input.id, thingtime: [SETTINGS_CONFIG_KIND], crystal: drawerLayoutCrystal(input.name, input.settings), acl: ['tt:user'] })
			});
			return project(data.thing);
		},
		async update(input, signal) {
			const crystal: Record<string, unknown> = {};
			if (input.name !== undefined) crystal.name = input.name.trim() || 'Drawer layout';
			if (input.settings !== undefined) crystal.settings = drawerLayoutStoredSettings(input.settings);
			// PATCH merges top-level crystal keys, so `settings` is replaced whole
			// while the name and surface stay as they are.
			const data = await request('/api/v1/things', {
				method: 'PATCH',
				signal,
				body: JSON.stringify({ id: input.id, crystal, expectedUpdatedAt: input.revision })
			});
			return project(data.thing);
		},
		async remove(input, signal) {
			await request('/api/v1/things', {
				method: 'DELETE',
				signal,
				body: JSON.stringify({ id: input.id, expectedUpdatedAt: input.revision })
			});
		}
	};
}

