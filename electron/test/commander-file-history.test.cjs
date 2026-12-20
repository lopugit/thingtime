const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { CommanderFileHistory, parseFileHistoryRequest } = require('../lib/commander-file-history.cjs');

const INDEXER = path.resolve(__dirname, '../../filesystem-indexer/target/debug/commander-indexer');

async function home(t, binary) {
	const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'thingtime-file-history-')));
	t.after(() => fs.rm(temp, { recursive: true, force: true }));
	const resources = path.join(temp, 'Applications', 'Commander.app', 'Contents', 'Resources');
	await fs.mkdir(resources, { recursive: true });
	if (binary) await fs.symlink(binary, path.join(resources, 'commander-indexer'));
	const history = new CommanderFileHistory({ home: temp, identify: async (bundle) => (bundle.startsWith(temp) ? 'com.thingtime.Commander' : null) });
	history.applications = [path.join(temp, 'Applications', 'Commander.app')];
	return { temp, history };
}

function index(database, root, changedPaths, customIgnores = []) {
	const request = { id: 'index', operation: 'index', configuration: { sources: [{ id: 'filesystem:/', root, kinds: ['file'] }], customIgnores, ...(changedPaths ? { changedPaths } : {}) } };
	execFileSync(INDEXER, ['serve', '--database', database], { input: JSON.stringify(request) + '\n' });
}

test('validates requests at the bridge', () => {
	assert.deepEqual(parseFileHistoryRequest({ version: '1.0.0' }), { before: Number.MAX_SAFE_INTEGER, limit: 100, path: null, under: null, includeIgnored: false });
	assert.throws(() => parseFileHistoryRequest({ version: '1.0.0', includeIgnored: 'yes' }));
	assert.throws(() => parseFileHistoryRequest({ version: '2.0.0' }));
	assert.throws(() => parseFileHistoryRequest({ version: '1.0.0', before: -1 }));
	assert.throws(() => parseFileHistoryRequest({ version: '1.0.0', limit: 0 }));
	assert.throws(() => parseFileHistoryRequest({ version: '1.0.0', path: 'relative/file.txt' }));
});

test('reports a missing Commander, and never creates an index Commander has not made', async (t) => {
	const missing = await home(t, null);
	assert.deepEqual(await missing.history.request({ version: '1.0.0' }), { version: '1.0.0', available: false, reason: 'commander-missing' });
	const fake = path.join(missing.temp, 'fake-indexer');
	await fs.writeFile(fake, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
	const notIndexed = await home(t, fake);
	assert.deepEqual(await notIndexed.history.request({ version: '1.0.0' }), { version: '1.0.0', available: false, reason: 'not-indexed' });
	await assert.rejects(fs.access(notIndexed.history.database));
});

test('asks for a Commander update when its indexer cannot page newest first', async (t) => {
	const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'thingtime-file-history-old-')));
	t.after(() => fs.rm(temp, { recursive: true, force: true }));
	const old = path.join(temp, 'old-indexer');
	await fs.writeFile(old, '#!/bin/sh\nread line\necho \'{"id":"file-history","ok":true,"result":{"entries":[],"next":null}}\'\n', { mode: 0o755 });
	const { history } = await home(t, old);
	await fs.mkdir(path.dirname(history.database), { recursive: true });
	await fs.writeFile(history.database, '');
	assert.deepEqual(await history.request({ version: '1.0.0' }), { version: '1.0.0', available: false, reason: 'commander-outdated' });
});

test('reads added, changed and removed files newest first, in pages and per file', async (t) => {
	try {
		await fs.access(INDEXER);
	} catch {
		return t.skip('build commander-indexer first: cargo build -p commander-indexer');
	}
	const { temp, history } = await home(t, INDEXER);
	const root = path.join(temp, 'files');
	await fs.mkdir(root);
	const report = path.join(root, 'report.txt');
	await fs.writeFile(report, 'one');
	await fs.writeFile(path.join(root, 'notes.txt'), 'notes');
	await fs.mkdir(path.dirname(history.database), { recursive: true });
	index(history.database, root);
	await fs.writeFile(report, 'changed size');
	index(history.database, root, [report]);
	await fs.rm(report);
	index(history.database, root, [report]);

	const first = await history.request({ version: '1.0.0', limit: 2 });
	assert.equal(first.available, true);
	assert.deepEqual(first.entries.map((entry) => entry.event), ['removed', 'changed']);
	assert.equal(first.entries[0].path, report);
	assert.ok(first.entries[0].indexedAtMs > 0);
	const rest = await history.request({ version: '1.0.0', before: first.next });
	assert.deepEqual(rest.entries.map((entry) => entry.event), ['added', 'added']);
	assert.equal(rest.next, null);
	const file = await history.request({ version: '1.0.0', path: report });
	assert.deepEqual(file.entries.map((entry) => entry.event), ['removed', 'changed', 'added']);

	// History follows the ignore rules the files were last indexed with, and keeps every row.
	index(history.database, root, null, [{ kind: 'glob', pattern: 'notes.txt' }]);
	const visible = await history.request({ version: '1.0.0' });
	assert.ok(visible.entries.every((entry) => !entry.path.endsWith('notes.txt')));
	const all = await history.request({ version: '1.0.0', includeIgnored: true });
	assert.deepEqual(all.entries.filter((entry) => entry.path.endsWith('notes.txt')).map((entry) => entry.event), ['removed', 'added']);
});
