import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { DEFAULT_BUILDER_NAV_VARIANT, isBuilderNavVariant, isNavVariant, type BuilderNavVariant, type InterfaceMode } from './navVariant';

/**
 * The interface style (the Builder navbar; the mode is always Builder Thingtime) on
 * every device.
 *
 * Each device keeps its style in its account-scoped tree (settings.interface.mode,
 * settings.nav.variant). "Same on all my devices" is on by default: the style is
 * also saved in one private settings-config Thing (surface `interface`, the kind
 * synced drawer layouts use), and every device of the account follows it when
 * it loads, unless that device turned the switch off
 * (settings.interface.sync = 'device'). Pulls happen on load only: no polling.
 *
 * The newest choice wins. A device stamps settings.interface.chosenAt when its
 * viewer picks a style, and the saved style carries the stamp of the choice it
 * holds. On load a device whose own choice is newer saves it for the account;
 * otherwise it takes the account's. A style picked before stamps existed has no
 * time: it ranks above the built-in default (never chosen) and below any
 * stamped choice, and between two of them the account's saved one (the first
 * device to load) wins.
 */
export const INTERFACE_SURFACE = 'interface';
export const INTERFACE_SYNC_SETTING_PATH = 'settings.interface.sync';
export const INTERFACE_CHOSEN_AT_SETTING_PATH = 'settings.interface.chosenAt';
const SETTINGS_CONFIG_KIND = 'settings-config';
/** settings-config Things, exact owner-library kind lists and revision-fenced writes. */
const THINGS_REQUIREMENT = { feature: 'api.things', minimum: '1.70.0' } as const;

export type InterfaceStyle = { mode: InterfaceMode; builderVariant: BuilderNavVariant };
/** A style and when the viewer picked it (null: before stamps existed, or never). */
export type InterfaceChoice = InterfaceStyle & { chosenAt: string | null };
export type InterfaceConfig = InterfaceChoice & { id: string; revision: string; createdAt: string };

const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);

export const sameInterfaceStyle = (a: InterfaceStyle, b: InterfaceStyle): boolean => a.mode === b.mode && a.builderVariant === b.builderVariant;

export const normalizeInterfaceStyle = (value: unknown): InterfaceStyle => {
	const settings = isRecord(value) ? value : {};
	const variant = settings.builderVariant;
	return {
		// Native mode is no longer drawn. A config saved in it gets Halo: its Builder
		// style was the old default, not a choice on view (navVariant.ts).
		mode: 'builder',
		builderVariant: settings.mode !== 'native' && isNavVariant(variant) && isBuilderNavVariant(variant) ? variant : DEFAULT_BUILDER_NAV_VARIANT
	};
};

/** A valid ISO time, normalised so stamps compare as strings; null for anything else. */
export const readChosenAt = (value: unknown): string | null => {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
	const time = Date.parse(value);
	return Number.isNaN(time) ? null : new Date(time).toISOString();
};

const DEFAULT_STYLE = normalizeInterfaceStyle(undefined);

const choiceRank = (choice: InterfaceChoice): string => (choice.chosenAt ? `2:${choice.chosenAt}` : sameInterfaceStyle(choice, DEFAULT_STYLE) ? '0:' : '1:');

/** Whether `a` was picked more recently than `b`; a tie keeps `b`. */
export const newerChoice = (a: InterfaceChoice, b: InterfaceChoice): boolean => choiceRank(a) > choiceRank(b);

export type InterfaceLoadStep = 'save' | 'take' | 'keep';

/**
 * What a device that follows the account does when it loads: save its own
 * choice for the account (none saved yet, or its own is newer), take the
 * account's, or keep what it has (the same style and stamp).
 */
export const interfaceLoadStep = (saved: InterfaceConfig | null, local: InterfaceChoice): InterfaceLoadStep => {
	if (!saved || newerChoice(local, saved)) return 'save';
	return sameInterfaceStyle(saved, local) && saved.chosenAt === local.chosenAt ? 'keep' : 'take';
};

/** The account's interface config in a Things read, or null for anything else. */
export const projectInterfaceConfig = (thing: unknown, ownerId: string): InterfaceConfig | null => {
	if (!isRecord(thing) || typeof thing.id !== 'string' || !thing.id || typeof thing.updatedAt !== 'string') return null;
	if (!isRecord(thing.author) || thing.author.id !== ownerId) return null;
	if (!Array.isArray(thing.thingtime) || !thing.thingtime.includes(SETTINGS_CONFIG_KIND)) return null;
	if (!isRecord(thing.crystal) || thing.crystal.surface !== INTERFACE_SURFACE) return null;
	const settings = thing.crystal.settings;
	return {
		id: thing.id,
		revision: thing.updatedAt,
		createdAt: typeof thing.createdAt === 'string' ? thing.createdAt : '',
		...normalizeInterfaceStyle(settings),
		chosenAt: readChosenAt(isRecord(settings) ? settings.chosenAt : null)
	};
};

/** The oldest config wins, so two devices that both created one converge on the same one. */
export const pickInterfaceConfig = (configs: InterfaceConfig[]): InterfaceConfig | null =>
	[...configs].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1))[0] || null;


export class InterfaceConfigConflict extends Error {}

export type InterfaceTransport = {
	find: (signal?: AbortSignal) => Promise<InterfaceConfig | null>;
	create: (choice: InterfaceChoice) => Promise<InterfaceConfig>;
	update: (config: InterfaceConfig, choice: InterfaceChoice) => Promise<InterfaceConfig>;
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
	const settings = ({ mode, builderVariant, chosenAt }: InterfaceChoice) => ({ mode, builderVariant, ...(chosenAt ? { chosenAt } : {}) });
	const crystal = (choice: InterfaceChoice) => ({ name: 'Interface style', surface: INTERFACE_SURFACE, schemaVersion: 1, settings: settings(choice) });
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
		async create(choice) {
			const data = await request('/api/v1/things', { method: 'POST', body: JSON.stringify({ thingtime: [SETTINGS_CONFIG_KIND], crystal: crystal(choice), acl: ['tt:user'] }) });
			return project(data.thing);
		},
		async update(config, choice) {
			// PATCH merges top-level crystal keys: settings is replaced whole.
			const data = await request('/api/v1/things', { method: 'PATCH', body: JSON.stringify({ id: config.id, crystal: { settings: settings(choice) }, expectedUpdatedAt: config.revision }) });
			return project(data.thing);
		}
	};
};
