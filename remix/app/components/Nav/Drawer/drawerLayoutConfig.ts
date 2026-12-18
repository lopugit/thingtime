import { normalizeCustomDrawerItems, type CustomDrawerItem } from './drawerCustomItems';
import { clampDrawerWidth, normalizeDrawerTopLevelLimit, type DrawerDirection, type DrawerTopLevelLimit } from './drawerPreferences';

/**
 * Synced drawer layouts.
 *
 * A drawer layout is an ordinary private Thing (kind `settings-config`,
 * `crystal.surface: 'drawer'`) written through the generic Things API, so it
 * shows up in the owner's library, keeps the ordinary revision fence and needs
 * no settings-specific endpoint. `surface` names which settings the config
 * holds, so other surfaces can reuse the same kind later.
 *
 * Each device remembers which layout ID it uses (settings.drawer.layoutSync in
 * the account-scoped local tree). Every device on the same ID pushes its edits
 * to that Thing and pulls the others' edits, merging per setting against the
 * last version it synced so two devices editing different things both keep
 * their change. View state (open, selected section) stays per tab.
 */
/** Registered in schemas/registry.ts (api.things 1.70.0). */
export const SETTINGS_CONFIG_KIND = 'settings-config';
export const DRAWER_LAYOUT_SURFACE = 'drawer';
export const DRAWER_LAYOUT_SCHEMA_VERSION = 1;
export const DRAWER_LAYOUT_DEFAULT_NAME = 'Default layout';

export type DrawerLayoutSettings = {
	ordering: Record<string, string[]>;
	customItems: CustomDrawerItem[];
	closeOnClick: Record<string, boolean>;
	collapsedGroups: Record<string, boolean>;
	topLevelLimit: DrawerTopLevelLimit;
	searchClosesDrawer: boolean;
	direction: DrawerDirection;
	width: number;
};

export const DRAWER_LAYOUT_KEYS = ['ordering', 'customItems', 'closeOnClick', 'collapsedGroups', 'topLevelLimit', 'searchClosesDrawer', 'direction', 'width'] as const;
export type DrawerLayoutKey = (typeof DRAWER_LAYOUT_KEYS)[number];

/** Where each synced value lives under this device's thingtime.settings.drawer. */
export const DRAWER_LAYOUT_LOCAL_PATHS: Readonly<Record<DrawerLayoutKey, string>> = Object.freeze({
	ordering: 'userDrawerOrdering',
	customItems: 'customItems',
	closeOnClick: 'closeOnClick',
	collapsedGroups: 'collapsedGroups',
	topLevelLimit: 'toplevelitems.limit',
	searchClosesDrawer: 'searchClosesDrawer',
	direction: 'opens.direction',
	width: 'width'
});

/** Map-valued settings merge per entry; everything else is one value. */
const MAP_KEYS: ReadonlySet<DrawerLayoutKey> = new Set(['ordering', 'closeOnClick', 'collapsedGroups']);
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Maps travel as `{key, value}` entry lists inside the Thing: group keys such
 * as `lopu:Agents` are not plain identifiers, which the data codec requires of
 * object keys. Both shapes are read; locally they are ordinary objects. */
const mapEntries = (value: unknown): [string, unknown][] => {
	if (Array.isArray(value)) return value.flatMap((entry) => (isRecord(entry) && typeof entry.key === 'string' ? [[entry.key, entry.value] as [string, unknown]] : []));
	return isRecord(value) ? Object.entries(value) : [];
};

const toEntries = (value: Record<string, unknown>) =>
	Object.keys(value)
		.sort()
		.map((key) => ({ key, value: value[key] }));

const stringLists = (value: unknown): Record<string, string[]> => {
	const result: Record<string, string[]> = {};
	for (const [key, list] of mapEntries(value)) {
		if (UNSAFE_KEYS.has(key) || !Array.isArray(list)) continue;
		result[key] = [...new Set(list.filter((id): id is string => typeof id === 'string'))];
	}
	return result;
};

const booleans = (value: unknown): Record<string, boolean> => {
	const result: Record<string, boolean> = {};
	for (const [key, flag] of mapEntries(value)) if (!UNSAFE_KEYS.has(key) && typeof flag === 'boolean') result[key] = flag;
	return result;
};

export function normalizeDrawerLayoutSettings(value: unknown): DrawerLayoutSettings {
	const source = isRecord(value) ? value : {};
	return {
		ordering: stringLists(source.ordering),
		customItems: normalizeCustomDrawerItems(source.customItems),
		closeOnClick: booleans(source.closeOnClick),
		collapsedGroups: booleans(source.collapsedGroups),
		topLevelLimit: normalizeDrawerTopLevelLimit(source.topLevelLimit),
		searchClosesDrawer: source.searchClosesDrawer !== false,
		direction: source.direction === 'right' ? 'right' : 'left',
		width: clampDrawerWidth(source.width)
	};
}

/** The synced subset of a device's local settings.drawer tree. */
export function drawerLayoutFromLocal(drawer: unknown): DrawerLayoutSettings {
	const local = isRecord(drawer) ? drawer : {};
	return normalizeDrawerLayoutSettings({
		ordering: local.userDrawerOrdering,
		customItems: local.customItems,
		closeOnClick: local.closeOnClick,
		collapsedGroups: local.collapsedGroups,
		topLevelLimit: isRecord(local.toplevelitems) ? local.toplevelitems.limit : undefined,
		searchClosesDrawer: local.searchClosesDrawer,
		direction: isRecord(local.opens) ? local.opens.direction : undefined,
		width: local.width
	});
}

/** Key-order-insensitive JSON, so `{a, b}` and `{b, a}` compare equal. */
export function stableJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
	if (isRecord(value))
		return `{${Object.keys(value)
			.filter((key) => value[key] !== undefined)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
			.join(',')}}`;
	return JSON.stringify(value ?? null);
}

const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);

export const sameDrawerLayout = (a: DrawerLayoutSettings, b: DrawerLayoutSettings) => same(normalizeDrawerLayoutSettings(a), normalizeDrawerLayoutSettings(b));

/** Path writes (relative to settings.drawer) that make the local drawer match `next`. */
export function drawerLayoutLocalWrites(current: DrawerLayoutSettings, next: DrawerLayoutSettings): [string, unknown][] {
	return DRAWER_LAYOUT_KEYS.filter((key) => !same(current[key], next[key])).map((key) => [DRAWER_LAYOUT_LOCAL_PATHS[key], next[key]]);
}

const mergeMap = (base: Record<string, unknown>, local: Record<string, unknown>, remote: Record<string, unknown>) => {
	const result: Record<string, unknown> = { ...remote };
	for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
		if (same(local[key], base[key])) continue;
		if (key in local) result[key] = local[key];
		else delete result[key];
	}
	return result;
};

/**
 * Three-way merge of one layout: settings this device changed since `base`
 * (the version it last synced) keep the local value, everything else takes the
 * remote value. Map-valued settings merge per entry, so one device reordering
 * the Lopu submenu and another reordering the top level both survive.
 */
export function mergeDrawerLayouts(base: DrawerLayoutSettings, local: DrawerLayoutSettings, remote: DrawerLayoutSettings): DrawerLayoutSettings {
	const merged: Record<string, unknown> = { ...remote };
	for (const key of DRAWER_LAYOUT_KEYS) {
		if (MAP_KEYS.has(key)) merged[key] = mergeMap(base[key] as Record<string, unknown>, local[key] as Record<string, unknown>, remote[key] as Record<string, unknown>);
		else if (!same(local[key], base[key])) merged[key] = local[key];
	}
	return normalizeDrawerLayoutSettings(merged);
}

export type DrawerLayoutConfig = {
	id: string;
	/** The Thing's updatedAt: the revision fence for the next write. */
	revision: string;
	name: string;
	settings: DrawerLayoutSettings;
};

/** Accept only the owner's own drawer `settings-config` Things. */
export function projectDrawerLayoutConfig(thing: unknown, ownerId: string): DrawerLayoutConfig | null {
	if (!isRecord(thing) || typeof thing.id !== 'string' || !thing.id || typeof thing.updatedAt !== 'string') return null;
	if (!isRecord(thing.author) || thing.author.id !== ownerId) return null;
	if (!Array.isArray(thing.thingtime) || !thing.thingtime.includes(SETTINGS_CONFIG_KIND)) return null;
	const crystal = isRecord(thing.crystal) ? thing.crystal : null;
	if (!crystal || crystal.surface !== DRAWER_LAYOUT_SURFACE) return null;
	const name = typeof crystal.name === 'string' && crystal.name.trim() ? crystal.name.trim() : 'Drawer layout';
	return { id: thing.id, revision: thing.updatedAt, name, settings: normalizeDrawerLayoutSettings(crystal.settings) };
}

/** The stored shape of a layout's settings (maps as entry lists). */
export function drawerLayoutStoredSettings(settings: DrawerLayoutSettings) {
	const normalized = normalizeDrawerLayoutSettings(settings);
	return {
		...normalized,
		ordering: toEntries(normalized.ordering),
		closeOnClick: toEntries(normalized.closeOnClick),
		collapsedGroups: toEntries(normalized.collapsedGroups)
	};
}

export function drawerLayoutCrystal(name: string, settings: DrawerLayoutSettings) {
	return {
		name: name.trim() || 'Drawer layout',
		surface: DRAWER_LAYOUT_SURFACE,
		schemaVersion: DRAWER_LAYOUT_SCHEMA_VERSION,
		settings: drawerLayoutStoredSettings(settings)
	};
}

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * Every device of one account first adopts the same deterministic layout ID,
 * so devices share one layout until someone deliberately switches. A lost or
 * duplicate create resolves to the same Thing instead of a second default.
 */
export async function defaultDrawerLayoutId(ownerId: string, subtle: SubtleCrypto = globalThis.crypto.subtle): Promise<string> {
	const digest = await subtle.digest('SHA-256', new TextEncoder().encode(`thingtime:settings-config:drawer:${ownerId}`));
	return `settings-config-drawer-${hex(digest).slice(0, 40)}`;
}

export function newDrawerLayoutId(random: () => string = () => globalThis.crypto.randomUUID()): string {
	return `settings-config-drawer-${random().replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`;
}

/** What this device persists about the layout it follows (settings.drawer.layoutSync). */
export type DrawerLayoutSyncRecord = {
	configId: string;
	/** Revision of the version last read from or written to the server. */
	revision: string;
	/** Settings at `revision`: the base of the next three-way merge. */
	base: DrawerLayoutSettings;
};

export function normalizeDrawerLayoutSyncRecord(value: unknown): DrawerLayoutSyncRecord | null {
	if (!isRecord(value) || typeof value.configId !== 'string' || !value.configId || typeof value.revision !== 'string' || !value.revision) return null;
	return { configId: value.configId, revision: value.revision, base: normalizeDrawerLayoutSettings(value.base) };
}

/** True when a device holds anything beyond the stock drawer. */
export function drawerLayoutIsCustomized(settings: DrawerLayoutSettings): boolean {
	return !sameDrawerLayout(settings, normalizeDrawerLayoutSettings({}));
}
