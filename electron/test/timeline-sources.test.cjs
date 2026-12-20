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

async function setup(t) {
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
		const request = { id: 'index', operation: 'index', configuration: { sources: [{ id: 'filesystem:/', root, kinds: ['file'] }], customIgnores: [], ...(changedPaths ? { changedPaths } : {}) } };
		execFileSync(INDEXER, ['serve', '--database', database], { input: JSON.stringify(request) + '\n' });
	};
	const revealed = [];
	const opened = [];
	const sources = new TimelineSources({
		files,
		userData: temp,
		reveal: (filePath) => revealed.push(filePath),
		openExternal: async (url) => opened.push(url),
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
