import assert from 'node:assert/strict';
import test from 'node:test';

import {
	DRAWER_LAYOUT_DEFAULT_NAME,
	defaultDrawerLayoutId,
	drawerLayoutFromLocal,
	drawerLayoutLocalWrites,
	mergeDrawerLayouts,
	normalizeDrawerLayoutSettings,
	projectDrawerLayoutConfig,
	stableJson,
	type DrawerLayoutConfig,
	type DrawerLayoutSettings,
	type DrawerLayoutSyncRecord
} from './drawerLayoutConfig';
import { DrawerLayoutConflictError, createDrawerLayoutSync, type DrawerLayoutTransport } from './drawerLayoutSync';

const layout = (patch: Partial<DrawerLayoutSettings> = {}) => normalizeDrawerLayoutSettings({ ...normalizeDrawerLayoutSettings({}), ...patch });

test('local drawer settings map to one synced layout and back', () => {
	const local = {
		open: true,
		selectedItem: 'lopu',
		width: 360,
		opens: { direction: 'right' },
		toplevelitems: { limit: 7 },
		searchClosesDrawer: false,
		userDrawerOrdering: { toplevel: ['feed', 'home'], __proto__: ['x'] },
		collapsedGroups: { tools: true },
		closeOnClick: { feed: false, bogus: 'yes' },
		customItems: [{ id: 'custom-a', title: 'Routes', emoji: '🌴', tooltip: '', url: '/p/routes' }]
	};
	const synced = drawerLayoutFromLocal(local);
	assert.deepEqual(synced.ordering, { toplevel: ['feed', 'home'] });
	assert.deepEqual(synced.closeOnClick, { feed: false });
	assert.equal(synced.direction, 'right');
	assert.equal(synced.topLevelLimit, 7);
	assert.equal(synced.width, 360);
	assert.equal(synced.customItems.length, 1);
	// open/selectedItem are view state for one tab and never travel
	assert.equal('open' in synced, false);
	assert.equal('selectedItem' in synced, false);
	const writes = Object.fromEntries(drawerLayoutLocalWrites(synced, { ...synced, direction: 'left', width: 300 }));
	assert.deepEqual(writes, { 'opens.direction': 'left', width: 300 });
});

test('three-way merge keeps each side’s own edits, per ordering list', () => {
	const base = layout({ ordering: { toplevel: ['home', 'feed'], lopu: ['a', 'b'] }, width: 300 });
	const local = { ...base, ordering: { toplevel: ['feed', 'home'], lopu: ['a', 'b'] }, direction: 'right' as const };
	const remote = { ...base, ordering: { toplevel: ['home', 'feed'], lopu: ['b', 'a'] }, width: 420 };
	const merged = mergeDrawerLayouts(base, local, remote);
	assert.deepEqual(merged.ordering, { toplevel: ['feed', 'home'], lopu: ['b', 'a'] });
	assert.equal(merged.direction, 'right');
	assert.equal(merged.width, 420);
	// a local reset (all lists cleared) removes the lists it had seen
	const reset = mergeDrawerLayouts(base, { ...base, ordering: {} }, { ...remote, ordering: { ...remote.ordering, things: ['x'] } });
	assert.deepEqual(reset.ordering, { things: ['x'] });
	assert.equal(stableJson({ b: 1, a: [2] }), stableJson({ a: [2], b: 1 }));
});

test('only the owner’s own drawer settings-config Things are accepted', () => {
	const thing = { id: 'cfg', updatedAt: 'r1', author: { id: 'me' }, thingtime: ['settings-config'], crystal: { surface: 'drawer', name: ' Work ', settings: { width: 999 } } };
	assert.deepEqual(projectDrawerLayoutConfig(thing, 'me')?.name, 'Work');
	assert.equal(projectDrawerLayoutConfig(thing, 'me')?.settings.width, 520);
	assert.equal(projectDrawerLayoutConfig(thing, 'someone-else'), null);
	assert.equal(projectDrawerLayoutConfig({ ...thing, crystal: { ...thing.crystal, surface: 'editor' } }, 'me'), null);
	assert.equal(projectDrawerLayoutConfig({ ...thing, thingtime: ['webpage'] }, 'me'), null);
});

test('the default layout ID is deterministic per account', async () => {
	const a = await defaultDrawerLayoutId('user-1');
	assert.equal(a, await defaultDrawerLayoutId('user-1'));
	assert.notEqual(a, await defaultDrawerLayoutId('user-2'));
	assert.match(a, /^settings-config-drawer-[0-9a-f]{40}$/);
});

// ---- engine, against an in-memory Things server shared by several devices ----

const createServer = () => {
	const things = new Map<string, DrawerLayoutConfig>();
	let tick = 0;
	let writes = 0;
	const transport: DrawerLayoutTransport = {
		async read(id) {
			const config = things.get(id);
			return config ? structuredClone(config) : null;
		},
		async list() {
			return [...things.values()].map((config) => structuredClone(config));
		},
		async create({ id, name, settings }) {
			if (things.has(id)) throw new DrawerLayoutConflictError();
			writes++;
			const config = { id, name, revision: `r${++tick}`, settings: normalizeDrawerLayoutSettings(settings) };
			things.set(id, config);
			return structuredClone(config);
		},
		async update({ id, revision, name, settings }) {
			const current = things.get(id);
			if (!current) throw new Error('missing');
			if (current.revision !== revision) throw new DrawerLayoutConflictError();
			writes++;
			const next = { ...current, revision: `r${++tick}`, ...(name !== undefined ? { name } : {}), ...(settings ? { settings: normalizeDrawerLayoutSettings(settings) } : {}) };
			things.set(id, next);
			return structuredClone(next);
		},
		async remove({ id, revision }) {
			const current = things.get(id);
			if (current && current.revision !== revision) throw new DrawerLayoutConflictError();
			things.delete(id);
		}
	};
	return { things, transport, writes: () => writes };
};

const createDevice = (server: ReturnType<typeof createServer>, initial: Partial<DrawerLayoutSettings> = {}, name = 'Device') => {
	const store: { layout: DrawerLayoutSettings; sync: DrawerLayoutSyncRecord | null } = { layout: layout(initial), sync: null };
	let ids = 0;
	const sync = createDrawerLayoutSync({
		ownerId: 'owner',
		transport: server.transport,
		local: {
			read: () => ({ layout: store.layout, sync: store.sync }),
			apply: async (next) => {
				store.layout = normalizeDrawerLayoutSettings(next);
			},
			setSync: async (record) => {
				store.sync = record;
			}
		},
		newId: () => `settings-config-drawer-${name.toLowerCase()}-${++ids}`,
		deviceLayoutName: () => `${name} layout`
	});
	return {
		store,
		sync,
		edit(patch: Partial<DrawerLayoutSettings>) {
			store.layout = normalizeDrawerLayoutSettings({ ...store.layout, ...patch });
		}
	};
};

test('the first device creates the account default; a different device adopts it and keeps its own copy', async () => {
	const server = createServer();
	const desktop = createDevice(server, { ordering: { toplevel: ['home', 'feed', 'messages'] } }, 'Desktop');
	await desktop.sync.pull();
	const defaultId = await defaultDrawerLayoutId('owner');
	assert.equal(desktop.store.sync?.configId, defaultId);
	assert.equal(server.things.get(defaultId)?.name, DRAWER_LAYOUT_DEFAULT_NAME);
	assert.deepEqual(server.things.get(defaultId)?.settings.ordering, { toplevel: ['home', 'feed', 'messages'] });

	const phone = createDevice(server, { ordering: { toplevel: ['connections', 'subspaces'] }, customItems: [{ id: 'custom-routes', title: 'Routes Planner', emoji: '🌴', tooltip: '', url: '/p/routes' }] }, 'iPhone');
	await phone.sync.pull();
	assert.equal(phone.store.sync?.configId, defaultId, 'devices share one layout by default');
	assert.deepEqual(phone.store.layout.ordering, { toplevel: ['home', 'feed', 'messages'] });
	assert.deepEqual(phone.store.layout.customItems, []);
	const kept = [...server.things.values()].find((config) => config.name === 'iPhone layout');
	assert.ok(kept, 'the phone’s previous layout is kept as a restorable layout');
	assert.equal(kept.settings.customItems[0]?.title, 'Routes Planner');
	assert.equal(phone.sync.getState().savedDeviceLayout, 'iPhone layout');

	// A stock device adopts without creating a pointless copy.
	const tablet = createDevice(server, {}, 'Tablet');
	await tablet.sync.pull();
	assert.equal([...server.things.values()].filter((config) => config.name === 'Tablet layout').length, 0);
});

test('edits on one device reach every device following the same layout ID', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	const phone = createDevice(server, {}, 'Phone');
	await desktop.sync.pull();
	await phone.sync.pull();

	desktop.edit({ ordering: { toplevel: ['things', 'home'] }, width: 410 });
	assert.equal(desktop.sync.dirty(), true);
	await desktop.sync.push();
	assert.equal(desktop.sync.dirty(), false);

	await phone.sync.pull();
	assert.deepEqual(phone.store.layout.ordering, { toplevel: ['things', 'home'] });
	assert.equal(phone.store.layout.width, 410);
	assert.equal(phone.sync.dirty(), false);
});

test('concurrent edits to different settings on two devices both survive', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	const phone = createDevice(server, {}, 'Phone');
	await desktop.sync.pull();
	await phone.sync.pull();

	desktop.edit({ ordering: { toplevel: ['feed', 'home'], lopu: ['b'] } });
	phone.edit({ ordering: { things: ['z', 'y'] }, direction: 'right' });
	await desktop.sync.push();
	await phone.sync.push(); // 409 → re-read → merge → retry
	await desktop.sync.pull();

	const expected = { toplevel: ['feed', 'home'], lopu: ['b'], things: ['z', 'y'] };
	for (const device of [desktop, phone]) {
		assert.deepEqual(device.store.layout.ordering, expected);
		assert.equal(device.store.layout.direction, 'right');
		assert.equal(device.sync.dirty(), false);
	}
	const shared = server.things.get(desktop.store.sync!.configId)!;
	assert.deepEqual(shared.settings.ordering, expected);
});

test('layouts are hot-swappable: devices on different IDs do not affect each other', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	const phone = createDevice(server, {}, 'Phone');
	await desktop.sync.pull();
	await phone.sync.pull();
	const defaultId = desktop.store.sync!.configId;

	desktop.edit({ width: 480 });
	const work = await desktop.sync.saveAsNew('Work');
	assert.equal(desktop.store.sync?.configId, work.id);
	assert.equal(server.things.get(work.id)?.settings.width, 480);
	// pending edits were pushed to the old layout before forking
	assert.equal(server.things.get(defaultId)?.settings.width, 480);

	desktop.edit({ direction: 'right' });
	await desktop.sync.push();
	await phone.sync.pull();
	assert.equal(phone.store.layout.direction, 'left', 'the phone still follows the default layout');

	await phone.sync.switchTo(work.id);
	assert.equal(phone.store.layout.direction, 'right');
	assert.equal(phone.store.sync?.configId, work.id);

	await phone.sync.switchTo(defaultId);
	assert.equal(phone.store.layout.direction, 'left', 'switching back restores the other layout wholesale');
});

test('a deleted layout falls back to the account default without resurrecting it', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	const phone = createDevice(server, {}, 'Phone');
	await desktop.sync.pull();
	const defaultId = desktop.store.sync!.configId;
	desktop.edit({ width: 444 });
	const travel = await desktop.sync.saveAsNew('Travel');
	await phone.sync.pull();
	await phone.sync.switchTo(travel.id);

	await desktop.sync.switchTo(defaultId);
	await assert.rejects(phone.sync.remove(travel.id), /Switch to another layout/);
	await desktop.sync.list();
	await desktop.sync.remove(travel.id);
	assert.equal(server.things.has(travel.id), false);

	const before = server.things.size;
	await phone.sync.pull();
	assert.equal(phone.store.sync?.configId, defaultId);
	assert.equal(server.things.size, before, 'no copy of the deleted layout is created');
});

test('renaming the followed layout keeps following it without a merge pass', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	await desktop.sync.pull();
	await desktop.sync.list();
	const id = desktop.store.sync!.configId;
	const renamed = await desktop.sync.rename(id, '  Everyday  ');
	assert.equal(renamed.name, 'Everyday');
	assert.equal(desktop.store.sync?.revision, renamed.revision);
	assert.equal(desktop.sync.getState().activeName, 'Everyday');
	const writes = server.writes();
	await desktop.sync.push();
	assert.equal(server.writes(), writes, 'nothing to push after a rename');
});

test('a failed write keeps the edit local and reports the error', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	await desktop.sync.pull();
	const update = server.transport.update;
	server.transport.update = async () => {
		throw new Error('offline');
	};
	desktop.edit({ width: 333 });
	await assert.rejects(desktop.sync.push(), /offline/);
	assert.equal(desktop.sync.getState().status, 'error');
	assert.equal(desktop.store.layout.width, 333);
	assert.equal(desktop.sync.dirty(), true);
	server.transport.update = update;
	await desktop.sync.push();
	assert.equal(desktop.sync.getState().status, 'synced');
	assert.equal(server.things.get(desktop.store.sync!.configId)?.settings.width, 333);
});

test('stored settings use entry lists so any menu or group key is valid Thing data', async () => {
	const { drawerLayoutCrystal } = await import('./drawerLayoutConfig');
	const settings = layout({ ordering: { toplevel: ['home'] }, collapsedGroups: { 'lopu:Agents & tools': true }, closeOnClick: { feed: false } });
	const crystal = drawerLayoutCrystal(' Phone ', settings);
	assert.equal(crystal.name, 'Phone');
	assert.deepEqual(crystal.settings.collapsedGroups, [{ key: 'lopu:Agents & tools', value: true }]);
	assert.deepEqual(crystal.settings.ordering, [{ key: 'toplevel', value: ['home'] }]);
	const roundTrip = projectDrawerLayoutConfig({ id: 'cfg', updatedAt: 'r1', author: { id: 'me' }, thingtime: ['settings-config'], crystal }, 'me');
	assert.deepEqual(roundTrip?.settings, settings);
});

test('a new device joins the most recently changed layout when the default was deleted', async () => {
	const server = createServer();
	const desktop = createDevice(server, {}, 'Desktop');
	await desktop.sync.pull();
	const defaultId = desktop.store.sync!.configId;
	desktop.edit({ width: 460 });
	const desk = await desktop.sync.saveAsNew('Desk');
	await desktop.sync.list();
	await desktop.sync.remove(defaultId);

	const phone = createDevice(server, {}, 'Phone');
	await phone.sync.pull();
	assert.equal(phone.store.sync?.configId, desk.id, 'joins the layout the other devices use');
	assert.equal(phone.store.layout.width, 460);
	assert.equal(server.things.has(defaultId), false, 'no second default is created');
});
