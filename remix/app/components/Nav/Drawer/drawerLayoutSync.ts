import {
	DRAWER_LAYOUT_DEFAULT_NAME,
	defaultDrawerLayoutId,
	drawerLayoutIsCustomized,
	mergeDrawerLayouts,
	newDrawerLayoutId,
	sameDrawerLayout,
	type DrawerLayoutConfig,
	type DrawerLayoutSettings,
	type DrawerLayoutSyncRecord
} from './drawerLayoutConfig';

/** The server rejected a write made against an older revision (HTTP 409). */
export class DrawerLayoutConflictError extends Error {
	constructor(message = 'The drawer layout changed on another device.') {
		super(message);
		this.name = 'DrawerLayoutConflictError';
	}
}

/** Generic Things reads and revision-fenced writes for drawer layout Things. */
export type DrawerLayoutTransport = {
	read: (id: string, signal?: AbortSignal) => Promise<DrawerLayoutConfig | null>;
	list: (signal?: AbortSignal) => Promise<DrawerLayoutConfig[]>;
	create: (input: { id: string; name: string; settings: DrawerLayoutSettings }, signal?: AbortSignal) => Promise<DrawerLayoutConfig>;
	update: (input: { id: string; revision: string; name?: string; settings?: DrawerLayoutSettings }, signal?: AbortSignal) => Promise<DrawerLayoutConfig>;
	remove: (input: { id: string; revision: string }, signal?: AbortSignal) => Promise<void>;
};

/** This device's working drawer settings and the layout it follows. Writes
 * resolve once the local tree reflects them. */
export type DrawerLayoutLocal = {
	read: () => { layout: DrawerLayoutSettings; sync: DrawerLayoutSyncRecord | null };
	apply: (layout: DrawerLayoutSettings) => Promise<void>;
	setSync: (record: DrawerLayoutSyncRecord) => Promise<void>;
};

export type DrawerLayoutSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export type DrawerLayoutSyncState = {
	status: DrawerLayoutSyncStatus;
	activeId: string | null;
	activeName: string | null;
	/** Null until the account's layouts have been listed. */
	configs: DrawerLayoutConfig[] | null;
	error: string | null;
	/** Set once when adopting the account layout kept a copy of this device's own. */
	savedDeviceLayout: string | null;
	lastSyncedAt: number | null;
};

export type DrawerLayoutSyncDeps = {
	ownerId: string;
	transport: DrawerLayoutTransport;
	local: DrawerLayoutLocal;
	/** Serializes work across this device's tabs (navigator.locks when present). */
	lock?: <T>(work: () => Promise<T>) => Promise<T>;
	now?: () => number;
	defaultId?: (ownerId: string) => Promise<string>;
	newId?: () => string;
	/** Name for the copy of a device's own layout kept on first sync. */
	deviceLayoutName?: () => string;
};

const INITIAL_STATE: DrawerLayoutSyncState = {
	status: 'idle',
	activeId: null,
	activeName: null,
	configs: null,
	error: null,
	savedDeviceLayout: null,
	lastSyncedAt: null
};

const messageOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/**
 * Keeps every device that follows one layout ID converged:
 *
 * - pull: read the followed layout; three-way merge it with this device's
 *   unsynced edits (base = the last synced version) and push the result back
 *   if it differs from the server's copy.
 * - push: write local edits with the last revision; a 409 re-reads, merges
 *   and retries, so concurrent edits on two devices both survive.
 * - first sync: adopt the account's deterministic default layout, or, if that
 *   was deleted, the account's most recently changed layout (creating the
 *   default from this device's drawer only when the account has none). A device
 *   whose own layout differs keeps it as a separate saved layout.
 *
 * Every operation runs one at a time within the tab and under `lock` across
 * the device's tabs. Nothing here schedules work: the host decides when to
 * pull (load, drawer open, returning to a window) and pushes after edits.
 */
export function createDrawerLayoutSync(deps: DrawerLayoutSyncDeps) {
	const { transport, local } = deps;
	const now = deps.now ?? Date.now;
	const lock = deps.lock ?? (<T>(work: () => Promise<T>) => work());
	let state: DrawerLayoutSyncState = INITIAL_STATE;
	const subscribers = new Set<() => void>();
	let queue: Promise<unknown> = Promise.resolve();
	let disposed = false;

	const setState = (patch: Partial<DrawerLayoutSyncState>) => {
		if (disposed) return;
		state = { ...state, ...patch };
		for (const subscriber of subscribers) subscriber();
	};

	const noteConfig = (config: DrawerLayoutConfig) => {
		const configs = state.configs ? [config, ...state.configs.filter((row) => row.id !== config.id)] : state.configs;
		const active = local.read().sync?.configId === config.id;
		setState({ configs, ...(active ? { activeId: config.id, activeName: config.name } : {}) });
	};

	/** One operation at a time; a failure never blocks later operations. */
	const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
		const run = queue.then(
			() => lock(work),
			() => lock(work)
		);
		queue = run.catch(() => undefined);
		return run;
	};

	const tracked = async <T>(work: () => Promise<T>, fallback: string): Promise<T> => {
		setState({ status: 'syncing', error: null });
		try {
			const result = await work();
			const sync = local.read().sync;
			setState({ status: 'synced', lastSyncedAt: now(), activeId: sync?.configId ?? state.activeId });
			return result;
		} catch (error) {
			if (!isAbort(error)) setState({ status: 'error', error: messageOf(error, fallback) });
			throw error;
		}
	};

	/**
	 * Bring this device and the followed layout to the same settings. `remote`
	 * is a freshly read copy (or null to start from the local record).
	 */
	const converge = async (remote: DrawerLayoutConfig | null): Promise<'done' | 'missing'> => {
		let conflicts = 0;
		let writes = 0;
		for (;;) {
			let { layout, sync } = local.read();
			if (!sync) return 'done';
			if (remote) {
				if (remote.id !== sync.configId) return 'done';
				if (remote.revision !== sync.revision) {
					const merged = mergeDrawerLayouts(sync.base, layout, remote.settings);
					await local.apply(merged);
					sync = { configId: remote.id, revision: remote.revision, base: remote.settings };
					await local.setSync(sync);
					layout = local.read().layout;
				}
				noteConfig(remote);
				remote = null;
			}
			if (sameDrawerLayout(layout, sync.base)) return 'done';
			// An edit made while a write was in flight is pushed on the next
			// pass; a bound keeps a stream of edits from monopolising the queue.
			if (writes++ >= 4) return 'done';
			try {
				const saved = await transport.update({ id: sync.configId, revision: sync.revision, settings: layout });
				if (local.read().sync?.configId !== saved.id) return 'done';
				await local.setSync({ configId: saved.id, revision: saved.revision, base: saved.settings });
				noteConfig(saved);
			} catch (error) {
				if (!(error instanceof DrawerLayoutConflictError) || ++conflicts > 2) throw error;
				remote = await transport.read(sync.configId);
				if (!remote) return 'missing';
			}
		}
	};

	const deviceLayoutName = deps.deviceLayoutName ?? (() => `This device's layout (saved ${new Date(now()).toISOString().slice(0, 10)})`);

	/** Follow the account's default layout, creating it from this device if needed. */
	const adoptDefault = async (keepDeviceLayout: boolean) => {
		const defaultId = await (deps.defaultId ?? defaultDrawerLayoutId)(deps.ownerId);
		const { layout } = local.read();
		let remote = await transport.read(defaultId);
		// The default was deleted but the account still has layouts: join the
		// one most recently changed, which is what the owner's other devices use.
		if (!remote) remote = (await transport.list()).reduce<DrawerLayoutConfig | null>((latest, config) => (!latest || config.revision > latest.revision ? config : latest), null);
		if (!remote) {
			try {
				const created = await transport.create({ id: defaultId, name: DRAWER_LAYOUT_DEFAULT_NAME, settings: layout });
				await local.setSync({ configId: created.id, revision: created.revision, base: created.settings });
				noteConfig(created);
				setState({ activeId: created.id, activeName: created.name });
				// Edits made while the create was in flight follow normally.
				await converge(null);
				return;
			} catch (error) {
				// Another device created it first, or the response was lost:
				// adopt whatever committed rather than creating a second default.
				remote = await transport.read(defaultId).catch(() => null);
				if (!remote) throw error;
			}
		}
		const current = local.read().layout;
		if (keepDeviceLayout && drawerLayoutIsCustomized(current) && !sameDrawerLayout(current, remote.settings)) {
			const saved = await transport.create({ id: (deps.newId ?? newDrawerLayoutId)(), name: deviceLayoutName(), settings: current });
			noteConfig(saved);
			setState({ savedDeviceLayout: saved.name });
		}
		await local.apply(remote.settings);
		await local.setSync({ configId: remote.id, revision: remote.revision, base: remote.settings });
		noteConfig(remote);
		setState({ activeId: remote.id, activeName: remote.name });
	};

	const pullOnce = async () => {
		const { sync } = local.read();
		if (!sync) return adoptDefault(true);
		const remote = await transport.read(sync.configId);
		// The followed layout was deleted (or is no longer readable): fall back
		// to the account default without resurrecting the deleted layout.
		if (!remote || (await converge(remote)) === 'missing') return adoptDefault(false);
	};

	return {
		getState: () => state,
		subscribe(listener: () => void) {
			subscribers.add(listener);
			return () => {
				subscribers.delete(listener);
			};
		},
		/** Read the followed layout and merge it with this device's edits. */
		pull: () => exclusive(() => tracked(pullOnce, 'The drawer layout could not be synced.')),
		/** Write this device's unsynced edits to the followed layout. */
		push: () =>
			exclusive(() =>
				tracked(async () => {
					if (!local.read().sync) return pullOnce();
					if ((await converge(null)) === 'missing') await adoptDefault(false);
				}, 'Your drawer changes could not be synced. They are kept on this device.')
			),
		/** True when this device holds edits the followed layout has not seen. */
		dirty() {
			const { layout, sync } = local.read();
			return !!sync && !sameDrawerLayout(layout, sync.base);
		},
		list: () =>
			exclusive(async () => {
				const configs = await transport.list();
				const activeId = local.read().sync?.configId ?? null;
				const active = configs.find((config) => config.id === activeId);
				setState({ configs, ...(active ? { activeId: active.id, activeName: active.name } : {}) });
				return configs;
			}),
		/** Follow another saved layout on this device (and its other tabs). */
		switchTo: (id: string) =>
			exclusive(() =>
				tracked(async () => {
					const { sync } = local.read();
					if (sync?.configId === id) return;
					// Unsynced edits belong to the layout they were made in. If that
					// layout was deleted meanwhile there is nothing left to save into.
					if (sync) await converge(null);
					const remote = await transport.read(id);
					if (!remote) throw new Error('That drawer layout no longer exists.');
					await local.apply(remote.settings);
					await local.setSync({ configId: remote.id, revision: remote.revision, base: remote.settings });
					noteConfig(remote);
					setState({ activeId: remote.id, activeName: remote.name });
				}, 'The drawer layout could not be switched.')
			),
		/** Save this device's current drawer as a new layout and follow it. */
		saveAsNew: (name: string) =>
			exclusive(() =>
				tracked(async () => {
					if (local.read().sync) await converge(null).catch(() => 'done');
					const created = await transport.create({ id: (deps.newId ?? newDrawerLayoutId)(), name, settings: local.read().layout });
					await local.setSync({ configId: created.id, revision: created.revision, base: created.settings });
					noteConfig(created);
					setState({ activeId: created.id, activeName: created.name });
					await converge(null);
					return created;
				}, 'The drawer layout could not be saved.')
			),
		rename: (id: string, name: string) =>
			exclusive(() =>
				tracked(async () => {
					const trimmed = name.trim();
					if (!trimmed) throw new Error('Enter a name for this drawer layout.');
					let current = state.configs?.find((config) => config.id === id) ?? (await transport.read(id));
					for (let attempt = 0; ; attempt++) {
						if (!current) throw new Error('That drawer layout no longer exists.');
						try {
							const saved = await transport.update({ id, revision: current.revision, name: trimmed });
							const sync = local.read().sync;
							// A name-only write: keep following without a merge pass.
							if (sync?.configId === id && sync.revision === current.revision) await local.setSync({ ...sync, revision: saved.revision });
							noteConfig(saved);
							return saved;
						} catch (error) {
							if (!(error instanceof DrawerLayoutConflictError) || attempt > 0) throw error;
							current = await transport.read(id);
						}
					}
				}, 'The drawer layout could not be renamed.')
			),
		remove: (id: string) =>
			exclusive(() =>
				tracked(async () => {
					if (local.read().sync?.configId === id) throw new Error('This device uses that layout. Switch to another layout before deleting it.');
					let current = state.configs?.find((config) => config.id === id) ?? (await transport.read(id));
					for (let attempt = 0; ; attempt++) {
						if (!current) break;
						try {
							await transport.remove({ id, revision: current.revision });
							break;
						} catch (error) {
							if (!(error instanceof DrawerLayoutConflictError) || attempt > 0) throw error;
							current = await transport.read(id);
						}
					}
					setState({ configs: state.configs?.filter((config) => config.id !== id) ?? null });
				}, 'The drawer layout could not be deleted.')
			),
		acknowledgeSavedDeviceLayout() {
			setState({ savedDeviceLayout: null });
		},
		dispose() {
			disposed = true;
			subscribers.clear();
		}
	};
}

export type DrawerLayoutSync = ReturnType<typeof createDrawerLayoutSync>;
