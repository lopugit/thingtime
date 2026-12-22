'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createWebBundleUpdater, parseManifest, isNewer } = require('../lib/web-bundle-update.cjs');

const ORIGIN = 'https://thingtime.example';
const sha = (text) => createHash('sha256').update(text).digest('hex');

function build(files, { builtAt, gitCommit, desktopContract = 1 }) {
	const manifest = { schemaVersion: 1, desktopContract, builtAt, gitCommit, files: {} };
	for (const [file, text] of Object.entries(files)) manifest.files[file] = { sha256: sha(text), size: Buffer.byteLength(text) };
	return { manifest, files };
}

function fakeFetch(site) {
	const calls = [];
	const fetchImpl = async (url) => {
		const { pathname } = new URL(url);
		calls.push(pathname);
		if (pathname === '/desktop-web-bundle.json') {
			return site.manifest ? new Response(JSON.stringify(site.manifest)) : new Response('', { status: 404 });
		}
		const body = site.files?.[pathname];
		return body === undefined ? new Response('', { status: 404 }) : new Response(site.tamper?.[pathname] ?? body);
	};
	return { fetchImpl, calls };
}

function fakeResponse() {
	return {
		status: 0, headers: null, body: null,
		writeHead(status, headers) { this.status = status; this.headers = headers; },
		end(body) { this.body = body ? Buffer.from(body).toString('utf8') : ''; }
	};
}

async function serve(updater, url, headers = {}) {
	const response = fakeResponse();
	const handled = await updater.handle({ method: 'GET', url, headers }, response);
	return handled ? response : null;
}

async function setup(t, site, overrides = {}) {
	const storeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-web-bundle-'));
	t.after(() => fs.rm(storeDir, { recursive: true, force: true }));
	const { fetchImpl, calls } = fakeFetch(site);
	const state = { origin: ORIGIN, enabled: true };
	const updater = createWebBundleUpdater({
		storeDir,
		origin: () => state.origin,
		enabled: () => state.enabled,
		bundled: () => ({ builtAt: '2026-12-01T00:00:00.000Z', gitCommit: 'bundled' }),
		fetch: fetchImpl,
		...overrides
	});
	return { updater, storeDir, calls, state };
}

test('a newer build downloads, verifies and serves its shell and assets', async (t) => {
	const site = build({ '/index.html': '<html>new</html>', '/assets/app-1.js': 'app1' }, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'new' });
	const { updater } = await setup(t, site);
	assert.equal(updater.buildId(), 'bundled');
	assert.equal((await updater.check()).status, 'updated');
	assert.equal(updater.buildId(), 'new');

	const shell = await serve(updater, '/things/abc', { 'sec-fetch-dest': 'document' });
	assert.equal(shell.body, '<html>new</html>');
	assert.equal(shell.headers['Cache-Control'], 'no-store');
	assert.equal((await serve(updater, '/assets/app-1.js')).body, 'app1');
	// API calls, unknown files and other requests fall through to Nitro.
	assert.equal(await serve(updater, '/api/v1/things', { 'sec-fetch-dest': 'document' }), null);
	assert.equal(await serve(updater, '/assets/other.js'), null);
	assert.equal(await serve(updater, '/favicon.ico', { 'sec-fetch-dest': 'document' }), null);
	assert.equal(await serve(updater, '/credentials/import', { 'sec-fetch-dest': 'document' }), null);
});

test('a build that is not newer than the installed bundle is ignored', async (t) => {
	const older = build({ '/index.html': 'old' }, { builtAt: '2026-11-01T00:00:00.000Z', gitCommit: 'older' });
	const { updater, calls } = await setup(t, older);
	assert.equal((await updater.check()).status, 'current');
	assert.deepEqual(calls, ['/desktop-web-bundle.json']);
	assert.equal(await serve(updater, '/', { 'sec-fetch-dest': 'document' }), null);
});

test('a checksum mismatch activates nothing', async (t) => {
	const site = build({ '/index.html': 'new', '/assets/a.js': 'good' }, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'new' });
	site.tamper = { '/assets/a.js': 'evil' };
	const { updater } = await setup(t, site);
	assert.equal((await updater.check()).status, 'error');
	assert.equal(updater.buildId(), 'bundled');
});

test('a different desktopContract is never applied', async (t) => {
	const site = build({ '/index.html': 'new' }, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'new', desktopContract: 2 });
	const { updater } = await setup(t, site);
	assert.equal((await updater.check()).status, 'incompatible');
	assert.equal(updater.buildId(), 'bundled');
});

test('turning the setting off or switching origin serves the installed bundle again', async (t) => {
	const site = build({ '/index.html': 'new' }, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'new' });
	const { updater, state } = await setup(t, site);
	await updater.check();
	state.enabled = false;
	assert.equal(updater.buildId(), 'bundled');
	assert.equal(await serve(updater, '/', { 'sec-fetch-dest': 'document' }), null);
	state.enabled = true;
	state.origin = 'https://preview.example';
	assert.equal(updater.buildId(), 'bundled');
	state.origin = null; // local runtime: no remote origin
	assert.equal((await updater.check()).status, 'disabled');
});

test('the active build survives a restart and the previous build keeps its assets for open pages', async (t) => {
	const first = build({ '/index.html': 'one', '/assets/one.js': 'chunk1' }, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'one' });
	const site = { ...first };
	const { updater, storeDir } = await setup(t, site);
	await updater.check();
	const second = build({ '/index.html': 'two', '/assets/two.js': 'chunk2' }, { builtAt: '2026-12-11T00:00:00.000Z', gitCommit: 'two' });
	Object.assign(site, second);
	assert.equal((await updater.check()).status, 'updated');
	assert.equal((await serve(updater, '/assets/one.js')).body, 'chunk1');
	assert.equal((await serve(updater, '/assets/two.js')).body, 'chunk2');

	const restarted = createWebBundleUpdater({
		storeDir,
		origin: () => ORIGIN,
		bundled: () => ({ builtAt: '2026-12-01T00:00:00.000Z' }),
		fetch: async () => { throw new Error('offline'); }
	});
	await restarted.load();
	assert.equal(restarted.buildId(), 'two');
	assert.equal((await serve(restarted, '/', { accept: 'text/html' })).body, 'two');
});

test('manifest parsing rejects traversal and malformed entries', () => {
	const good = build({ '/index.html': 'x' }, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'g' }).manifest;
	assert.ok(parseManifest(good));
	assert.equal(parseManifest({ ...good, files: { ...good.files, '/../etc/passwd': good.files['/index.html'] } }), null);
	assert.equal(parseManifest({ ...good, files: { '/index.html': { sha256: 'nope', size: 1 } } }), null);
	assert.equal(parseManifest({ ...good, files: {} }), null);
	assert.equal(isNewer(good, { builtAt: '2026-12-10T00:00:00.000Z', gitCommit: 'g' }), false);
});

test('main process serves the overlay before Nitro and reloads a window on navigation after an update', async () => {
	const source = await fs.readFile(path.join(__dirname, '..', 'main.cjs'), 'utf8');
	assert.match(source, /handleRequest: \(request, response\) => webBundleUpdater\.handle\(request, response\)/u);
	assert.match(source, /did-navigate-in-page/u);
	assert.match(source, /watchWebBundleNavigation\(mainWindow\.webContents\)/u);
	assert.match(source, /localRuntime\?\.runningEnabled\) return null/u);
});
