import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { DEFAULT_BUILDER_NAV_VARIANT, isBuilderNavVariant, isNavVariant, type BuilderNavVariant, type InterfaceMode } from './navVariant';

/**
 * The interface style (the Builder navbar; the mode is always Builder Thingtime) on
 * every device, by choice.
 *
 * By default each device keeps its own style in its account-scoped tree
 * (settings.interface.mode, settings.nav.variant). "Same on all my devices"
 * saves the style in one private settings-config Thing (surface `interface`,
 * the kind synced drawer layouts use), and every device of the account follows
 * it when it loads, unless that device chose "this device only"
 * (settings.interface.sync = 'device'). Pulls happen on load only: no polling.
 */
export const INTERFACE_SURFACE = 'interface';
export const INTERFACE_SYNC_SETTING_PATH = 'settings.interface.sync';
const SETTINGS_CONFIG_KIND = 'settings-config';
/** settings-config Things, exact owner-library kind lists and revision-fenced writes. */
const THINGS_REQUIREMENT = { feature: 'api.things', minimum: '1.70.0' } as const;

export type InterfaceStyle = { mode: InterfaceMode; builderVariant: BuilderNavVariant };
export type InterfaceConfig = InterfaceStyle & { id: string; revision: string; createdAt: string };

const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);

export const normalizeInterfaceStyle = (value: unknown): InterfaceStyle => {
	const settings = isRecord(value) ? value : {};
	const variant = settings.builderVariant;
	return {
		// Native mode is no longer drawn: a config saved in it keeps its Builder style.
		mode: 'builder',
		builderVariant: isNavVariant(variant) && isBuilderNavVariant(variant) ? variant : DEFAULT_BUILDER_NAV_VARIANT
	};
};

/** The account's interface config in a Things read, or null for anything else. */
export const projectInterfaceConfig = (thing: unknown, ownerId: string): InterfaceConfig | null => {
	if (!isRecord(thing) || typeof thing.id !== 'string' || !thing.id || typeof thing.updatedAt !== 'string') return null;
	if (!isRecord(thing.author) || thing.author.id !== ownerId) return null;
	if (!Array.isArray(thing.thingtime) || !thing.thingtime.includes(SETTINGS_CONFIG_KIND)) return null;
	if (!isRecord(thing.crystal) || thing.crystal.surface !== INTERFACE_SURFACE) return null;
	return { id: thing.id, revision: thing.updatedAt, createdAt: typeof thing.createdAt === 'string' ? thing.createdAt : '', ...normalizeInterfaceStyle(thing.crystal.settings) };
};

/** The oldest config wins, so two devices that both created one converge on the same one. */
export const pickInterfaceConfig = (configs: InterfaceConfig[]): InterfaceConfig | null =>
	[...configs].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1))[0] || null;

export const sameInterfaceStyle = (a: InterfaceStyle, b: InterfaceStyle): boolean => a.mode === b.mode && a.builderVariant === b.builderVariant;

export class InterfaceConfigConflict extends Error {}

export type InterfaceTransport = {
	find: (signal?: AbortSignal) => Promise<InterfaceConfig | null>;
	create: (style: InterfaceStyle) => Promise<InterfaceConfig>;
	update: (config: InterfaceConfig, style: InterfaceStyle) => Promise<InterfaceConfig>;
};

/** The interface config through the ordinary private Things API, fenced to this account and data plane. */
export const createInterfaceTransport = (
	ownerId: string,
	dataPlane: string | null,
	fetcher: typeof fetch = fetch,
	requireCapability: (feature: string, minimum: string) => Promise<unknown> = requireThingtimeCapability
): InterfaceTransport => {
	const headers: Record<string, string> = {
		Accept: 'application/json',
		'Content-Type': 'application/json',
		'X-Thingtime-Expected-Actor': ownerId,
		...(dataPlane ? { 'X-Thingtime-Expected-Data-Plane': dataPlane } : {})
	};
	const request = async (path: string, init: RequestInit = {}) => {
		await requireCapability(THINGS_REQUIREMENT.feature, THINGS_REQUIREMENT.minimum);
		const response = await fetcher(path, { ...init, headers, credentials: 'same-origin', cache: 'no-store' });
		const data = await response.json().catch(() => null);
		if (response.status === 409) throw new InterfaceConfigConflict();
		if (!response.ok || !data?.ok) throw new Error('The interface style could not be synced. This device keeps its own style.');
		return data;
	};
	const project = (thing: unknown): InterfaceConfig => {
		const config = projectInterfaceConfig(thing, ownerId);
		if (!config) throw new Error('That interface style does not belong to this account.');
		return config;
	};
	const crystal = (style: InterfaceStyle) => ({ name: 'Interface style', surface: INTERFACE_SURFACE, schemaVersion: 1, settings: style });
	return {
		async find(signal) {
			const configs: InterfaceConfig[] = [];
			let cursor: string | null = null;
			do {
				const query = new URLSearchParams({ thingtime: SETTINGS_CONFIG_KIND, limit: '100', ...(cursor ? { cursor } : {}) });
				const data = await request(`/api/v1/things?${query}`, { signal });
				for (const thing of Array.isArray(data.things) ? data.things : []) {
					const config = projectInterfaceConfig(thing, ownerId);
					if (config) configs.push(config);
				}
				cursor = typeof data.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
			} while (cursor);
			return pickInterfaceConfig(configs);
		},
		async create(style) {
			const data = await request('/api/v1/things', { method: 'POST', body: JSON.stringify({ thingtime: [SETTINGS_CONFIG_KIND], crystal: crystal(style), acl: ['tt:user'] }) });
			return project(data.thing);
		},
		async update(config, style) {
			// PATCH merges top-level crystal keys: settings is replaced whole.
			const data = await request('/api/v1/things', { method: 'PATCH', body: JSON.stringify({ id: config.id, crystal: { settings: style }, expectedUpdatedAt: config.revision }) });
			return project(data.thing);
		}
	};
};
