const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { CommanderFileHistory } = require('../lib/commander-file-history.cjs');
const { TimelineSources, deviceThing } = require('../lib/timeline-sources.cjs');

const INDEXER = path.resolve(__dirname, '../../filesystem-indexer/target/debug/commander-indexer');
const VERSION = '1.0.0';

async function setup(t, { kinds = ['file'], node = null } = {}) {
	const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'thingtime-timeline-sources-')));
	t.after(() => fs.rm(temp, { recursive: true, force: true }));
	const resources = path.join(temp, 'Applications', 'Commander.app', 'Contents', 'Resources');
	await fs.mkdir(resources, { recursive: true });
	await fs.symlink(INDEXER, path.join(resources, 'commander-indexer'));
	const files = new CommanderFileHistory({ home: temp, identify: async (bundle) => (bundle.startsWith(temp) ? 'com.thingtime.Commander' : null) });
	files.applications = [path.join(temp, 'Applications', 'Commander.app')];
	const database = files.database;
	await fs.mkdir(path.dirname(database), { recursive: true });
	const root = path.join(temp, 'root');
	await fs.mkdir(root);
	const index = (changedPaths) => {
		const request = { id: 'index', operation: 'index', configuration: { sources: [{ id: 'filesystem:/', root, kinds }], customIgnores: [], ...(changedPaths ? { changedPaths } : {}) } };
		execFileSync(INDEXER, ['serve', '--database', database], { input: JSON.stringify(request) + '\n' });
	};
	const revealed = [];
	const opened = [];
	const sources = new TimelineSources({
		files,
		userData: temp,
		reveal: (filePath) => revealed.push(filePath),
		openExternal: async (url) => opened.push(url),
		node,
		deviceKey: async () => 'TEST-MAC',
		now: () => new Date('2026-12-20T00:00:00.000Z')
	});
	return { temp, root, index, sources, revealed, opened };
}

test('publishes Commander file history as events about device Things', async (t) => {
	const { temp, root, index, sources, revealed, opened } = await setup(t);
	const file = path.join(root, 'notes.txt');
	await fs.writeFile(file, 'one');
	index();
	await fs.writeFile(file, 'one, then two');
	index([file]);
	await fs.rm(file);
	index([file]);

	const list = await sources.request({ version: VERSION, action: 'list' });
	assert.equal(list.sources.length, 1);
	const [source] = list.sources;
	assert.match(source.store, /^device:[0-9a-f]{24}$/);
	assert.deepEqual([source.id, source.label, source.types], ['commander-files', 'Files on this Mac', ['file', 'folder', 'app']]);

	const page = await sources.request({ version: VERSION, action: 'read', source: source.id, limit: 10 });
	assert.equal(page.available, true);
	const [removed, changed, added] = page.events;
	const deviceId = source.store.slice('device:'.length);
	const thingId = deviceThing(deviceId, file);
	assert.deepEqual(page.events.map((event) => [event.operation, event.label, event.thingId, event.store]), [
		['delete', 'Removed on this Mac', thingId, source.store],
		['update', 'Changed on this Mac', thingId, source.store],
		['create', 'Added on this Mac', thingId, source.store]
	]);
	assert.equal(added.before, null);
	assert.equal(added.after.value.size, 3);
	assert.deepEqual([changed.before.value.size, changed.after.value.size], [3, 13]);
	assert.deepEqual(changed.parentIds, [added.id]);
	assert.deepEqual([removed.before.value.size, removed.after], [13, null]);
	const [thing] = page.things;
	assert.deepEqual(thing, { id: thingId, type: 'file', parentId: deviceThing(deviceId, root), store: source.store, name: 'notes.txt', path: file });

	// One Thing's history, and actions only on Things this source returned.
	const only = await sources.request({ version: VERSION, action: 'read', source: source.id, thingId });
	assert.equal(only.events.length, 3);
	const unknown = `${source.store}:${'0'.repeat(32)}`;
	assert.deepEqual(await sources.request({ version: VERSION, action: 'read', source: source.id, thingId: unknown }), { version: VERSION, available: false, reason: 'unknown-thing' });
	await assert.rejects(sources.request({ version: VERSION, action: 'reveal', source: source.id, thingId: unknown }), /Open that file in History first/);
	await assert.rejects(sources.request({ version: VERSION, action: 'reveal', source: source.id, thingId: `device:other:${'0'.repeat(32)}` }), /not on this device/);
	await sources.request({ version: VERSION, action: 'reveal', source: source.id, thingId });
	await sources.request({ version: VERSION, action: 'open-commander', source: source.id, thingId });
	assert.deepEqual(revealed, [file]);
	assert.deepEqual(opened, [`com.thingtime.commander://search?q=${encodeURIComponent(file)}`]);

	// Notes and names stay on this device, with the Thing.
	const noted = await sources.request({ version: VERSION, action: 'note', source: source.id, thingId, eventId: changed.id, text: 'Draft two' });
	assert.equal(noted.notes[0].text, 'Draft two');
	await sources.request({ version: VERSION, action: 'name', source: source.id, thingId, eventId: changed.id, name: '  Second draft ' });
	const again = await sources.request({ version: VERSION, action: 'read', source: source.id, limit: 10 });
	assert.deepEqual(again.notes[changed.id].map((note) => note.text), ['Draft two']);
	assert.equal(again.names[changed.id], 'Second draft');
	const saved = JSON.parse(await fs.readFile(path.join(temp, 'device-things.json'), 'utf8'));
	assert.equal(saved.things[thingId].names[changed.id], 'Second draft');
	await sources.request({ version: VERSION, action: 'remove-note', source: source.id, thingId, eventId: changed.id, noteId: noted.notes[0].id });
	await sources.request({ version: VERSION, action: 'name', source: source.id, thingId, eventId: changed.id, name: null });
	const cleared = await sources.request({ version: VERSION, action: 'read', source: source.id, limit: 10 });
	assert.deepEqual([cleared.notes, cleared.names], [{}, {}]);
	await assert.rejects(sources.request({ version: VERSION, action: 'note', source: source.id, thingId, eventId: changed.id, text: ' ' }), /needs text/);
	await assert.rejects(sources.request({ version: VERSION, action: 'note', source: source.id, thingId, eventId: 'device:other:history:1', text: 'x' }), /not on this device/);
});

test('validates requests at the bridge', async (t) => {
	const { sources } = await setup(t);
	await assert.rejects(sources.request({ version: '2.0.0', action: 'list' }), /Unsupported/);
	await assert.rejects(sources.request({ version: VERSION, action: 'read', source: 'mail' }), /Unknown Timeline source/);
	await assert.rejects(sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 0 }), /page size/);
	await assert.rejects(sources.request({ version: VERSION, action: 'read', source: 'commander-files', thingId: '../etc' }), /Invalid Thing/);
	await assert.rejects(sources.request({ version: VERSION, action: 'delete', source: 'commander-files', thingId: 'device:a:b', eventId: 'x' }), /Unsupported/);
});

/** A stand-in for Thingtime Node: records each save and answers like the server. */
function fakeNode({ paired = ['mac-device'], owners = { 'mac-device': 'owner-1' }, paused = new Set() } = {}) {
	const bodies = [];
	return {
		bodies,
		paused,
		pairedDeviceIds: async () => paired,
		save: async ({ ownerId, deviceId, body }) => {
			if (owners[deviceId] !== ownerId) throw Object.assign(new Error('Pair this Mac with the selected account first.'), { code: 'not_paired' });
			bodies.push({ deviceId, body: JSON.parse(JSON.stringify(body)) });
			const skipped = [...body.things.map((thing) => thing.id), ...body.events.map((event) => event.thingId)].filter((id) => paused.has(id));
			return { ok: true, saved: body.things.map((thing) => thing.id), paused: [...new Set(skipped)], events: body.events.length };
		}
	};
}

test('Save to account uploads a file record, its history, notes and names, then only new changes', async (t) => {
	const node = fakeNode({ paired: ['other-account-device', 'mac-device'], owners: { 'other-account-device': 'owner-2', 'mac-device': 'owner-1' } });
	const { root, index, sources } = await setup(t, { node });
	const file = path.join(root, 'notes.txt');
	await fs.writeFile(file, 'one');
	index();
	await fs.writeFile(file, 'one, then two');
	index([file]);
	const list = await sources.request({ version: VERSION, action: 'list' });
	assert.equal(list.sources[0].saves, true);
	const page = await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 10 });
	const thingId = page.things[0].id;
	const [changed, added] = page.events;
	await sources.request({ version: VERSION, action: 'name', source: 'commander-files', thingId, eventId: changed.id, name: 'Second draft' });
	await sources.request({ version: VERSION, action: 'note', source: 'commander-files', thingId, eventId: changed.id, text: 'Checked' });
	await assert.rejects(sources.request({ version: VERSION, action: 'save', source: 'commander-files', thingId }), /Sign in/);

	const saved = await sources.request({ version: VERSION, action: 'save', source: 'commander-files', thingId, ownerId: 'owner-1' });
	assert.equal(saved.ok, true);
	assert.equal(saved.saved.status, 'syncing');
	// The other account's device was refused, so the save used this account's device.
	assert.ok(node.bodies.every((sent) => sent.deviceId === 'mac-device'));
	const [things, events] = node.bodies.map((sent) => sent.body);
	assert.deepEqual(things.things.map((thing) => [thing.id, thing.type, thing.parentId, thing.name, thing.path, thing.size]), [[thingId, 'file', null, 'notes.txt', file, 13]]);
	assert.deepEqual(events.events.map((event) => [event.id, event.ownerId, event.actorId, event.source, 'store' in event]), [
		[added.id, 'owner-1', 'owner-1', 'client', false],
		[changed.id, 'owner-1', 'owner-1', 'client', false]
	]);
	assert.deepEqual(events.notes[changed.id].map((note) => note.text), ['Checked']);
	assert.equal(events.names[changed.id], 'Second draft');
	const shown = await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 10 });
	assert.equal(shown.saved[thingId].status, 'syncing');
	assert.ok(!JSON.stringify(shown.saved).includes(root), 'History gets no paths or account ids from the storage state');

	// Later runs send only what changed since.
	node.bodies.length = 0;
	await sources.sync();
	assert.equal(node.bodies.length, 0);
	await fs.writeFile(file, 'one, then two, then three');
	index([file]);
	await sources.sync();
	assert.deepEqual(node.bodies.map((sent) => sent.body.things.map((found) => found.size)), [[25], [null]], 'the new size, then the saved Thing named again');
	const sentEvents = node.bodies.flatMap((sent) => sent.body.events);
	assert.deepEqual(sentEvents.map((event) => event.operation), ['update']);
	assert.deepEqual(sentEvents[0].parentIds, [changed.id]);

	// Keep on this device stops uploads.
	await sources.request({ version: VERSION, action: 'keep', source: 'commander-files', thingId });
	node.bodies.length = 0;
	await fs.writeFile(file, 'four');
	index([file]);
	await sources.sync();
	assert.equal(node.bodies.length, 0);
	assert.equal((await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 10 })).saved[thingId].status, 'kept');
});

test('Sync this folder saves the folder and everything in it, nested, and stops when the account pauses it', async (t) => {
	const node = fakeNode();
	const { root, index, sources } = await setup(t, { kinds: ['file', 'directory'], node });
	const folder = path.join(root, 'docs');
	await fs.mkdir(path.join(folder, 'deep'), { recursive: true });
	await fs.writeFile(path.join(folder, 'a.txt'), 'a');
	await fs.writeFile(path.join(folder, 'deep', 'b.txt'), 'b');
	await fs.writeFile(path.join(root, 'outside.txt'), 'c');
	index();
	const page = await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 50 });
	const thing = (filePath) => page.things.find((found) => found.path === filePath);
	const folderId = thing(folder).id;
	assert.equal(thing(folder).type, 'folder');
	await sources.request({ version: VERSION, action: 'save', source: 'commander-files', thingId: folderId, ownerId: 'owner-1' });
	const sentThings = node.bodies[0].body.things;
	assert.deepEqual(sentThings.map((found) => [path.relative(root, found.path), found.parentId === null ? null : sentThings.find((parent) => parent.id === found.parentId) && path.relative(root, sentThings.find((parent) => parent.id === found.parentId).path)]), [
		['docs', null],
		['docs/a.txt', 'docs'],
		['docs/deep', 'docs'],
		['docs/deep/b.txt', 'docs/deep']
	]);
	assert.ok(!node.bodies.some((sent) => sent.body.events.some((event) => event.after?.value.path === path.join(root, 'outside.txt'))));
	const inside = await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 50 });
	assert.equal(inside.saved[thing(path.join(folder, 'a.txt')).id].via, folderId);
	assert.equal(inside.saved[thing(path.join(root, 'outside.txt')).id], undefined);

	// Keep on this device chosen in the account: the next upload is refused, so this Mac stops.
	node.paused.add(folderId);
	await fs.writeFile(path.join(folder, 'a.txt'), 'changed');
	index([path.join(folder, 'a.txt')]);
	await sources.sync();
	assert.equal((await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 50 })).saved[folderId].status, 'kept');
});

test('a Mac that is not paired with the account records why it could not save', async (t) => {
	const node = fakeNode({ paired: [] });
	const { root, index, sources } = await setup(t, { node });
	await fs.writeFile(path.join(root, 'a.txt'), 'a');
	index();
	const page = await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 10 });
	const reply = await sources.request({ version: VERSION, action: 'save', source: 'commander-files', thingId: page.things[0].id, ownerId: 'owner-1' });
	assert.equal(reply.ok, false);
	assert.match(reply.saved.error, /Pair this Mac/);
});

test('without Thingtime Node the source stays read-only', async (t) => {
	const { root, index, sources } = await setup(t);
	await fs.writeFile(path.join(root, 'a.txt'), 'a');
	index();
	assert.equal((await sources.request({ version: VERSION, action: 'list' })).sources[0].saves, undefined);
	const page = await sources.request({ version: VERSION, action: 'read', source: 'commander-files', limit: 10 });
	await assert.rejects(sources.request({ version: VERSION, action: 'save', source: 'commander-files', thingId: page.things[0].id, ownerId: 'owner-1' }), /installed Thingtime app/);
});
