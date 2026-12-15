'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const { AppAutoUpdater, MAX_APPLY_ATTEMPTS, mainRelease, newestMainRelease, releaseIsNewer } = require('../lib/app-auto-update.cjs');
const { getCachedBundles } = require('../lib/release-cache.cjs');

const commit = (digit) => digit.repeat(40);
const assetFor = (tag) => [
	{ name: `Thingtime-Electron-App-Release-${tag}-macos-arm64-0.dmg`, browser_download_url: `https://github.com/lopugit/thingtime/releases/download/${tag}/a.dmg`, size: 10 },
	{ name: `Thingtime-Electron-App-Release-${tag}-macos-arm64-1.zip`, browser_download_url: `https://github.com/lopugit/thingtime/releases/download/${tag}/a.zip`, size: 20 },
	{ name: `Thingtime-Recovery-App-Release-${tag}-macos-arm64.zip`, browser_download_url: `https://github.com/lopugit/thingtime/releases/download/${tag}/r.zip`, size: 5 }
];
function rawRelease(build, sha, overrides = {}) {
	const tag = `electron-v0.1.2+build.${build}.g${sha.slice(0, 12)}`;
	return { assets: assetFor(tag), draft: false, id: build, prerelease: false, published_at: '2026-12-14T12:00:00Z', tag_name: tag, target_commitish: sha, ...overrides };
}

test('only non-prerelease main-lane tags with a matching commit and desktop ZIP are update candidates', () => {
	const main = mainRelease(rawRelease(128, commit('a')));
	assert.equal(main.buildNumber, 128);
	assert.equal(main.commit, commit('a'));
	assert.match(main.asset.name, /macos-arm64-1\.zip$/u);
	assert.equal(mainRelease(rawRelease(128, commit('a'), { prerelease: true })), null);
	assert.equal(mainRelease(rawRelease(128, commit('a'), { draft: true })), null);
	assert.equal(mainRelease(rawRelease(128, commit('a'), { target_commitish: 'main' })), null);
	assert.equal(mainRelease(rawRelease(128, commit('a'), { target_commitish: commit('b') })), null);
	assert.equal(mainRelease({ ...rawRelease(128, commit('a')), tag_name: 'electron-v0.1.2-pr.9.feature.gaaaaaaaaaaaa' }), null);
	assert.equal(mainRelease({ ...rawRelease(128, commit('a')), tag_name: 'electron-v0.1.2+build.128.gaaaaaaaaaaaa.unsigned' }), null);
	assert.equal(mainRelease({ ...rawRelease(128, commit('a')), tag_name: 'commander-v1.0.0' }), null);
	assert.equal(mainRelease(rawRelease(128, commit('a'), { assets: assetFor('x').slice(2) })), null);
	assert.equal(newestMainRelease([rawRelease(127, commit('b')), rawRelease(128, commit('a')), rawRelease(129, commit('c'), { prerelease: true })]).buildNumber, 128);
});

test('newer means a higher main build, a descendant commit, or a later publish for diverged local builds', async () => {
	const release = mainRelease(rawRelease(128, commit('a')));
	const never = async () => assert.fail('no compare expected');
	assert.equal(await releaseIsNewer(null, release, never), false);
	assert.equal(await releaseIsNewer({ tag: release.tag }, release, never), false);
	assert.equal(await releaseIsNewer({ tag: 'electron-v0.1.2+build.127.gbbbbbbbbbbbb', commit: commit('b') }, release, never), true);
	assert.equal(await releaseIsNewer({ tag: 'electron-v0.1.2+build.129.gcccccccccccc', commit: commit('c') }, release, never), false);
	const local = { builtAt: '2026-12-14T04:00:00Z', commit: commit('d'), tag: null };
	const calls = [];
	const compare = (status) => async (base, head) => {
		calls.push([base, head]);
		return status;
	};
	assert.equal(await releaseIsNewer(local, release, compare('behind')), true);
	assert.deepEqual(calls[0], [commit('a'), commit('d')]);
	assert.equal(await releaseIsNewer(local, release, compare('ahead')), false);
	assert.equal(await releaseIsNewer(local, release, compare('identical')), false);
	assert.equal(await releaseIsNewer(local, release, compare('diverged')), true);
	assert.equal(await releaseIsNewer({ ...local, builtAt: '2026-12-15T00:00:00Z' }, release, compare('diverged')), false);
	assert.equal(await releaseIsNewer(local, release, async () => { throw new Error('offline'); }), true);
});

function writeApp(appPath, metadata) {
	fs.mkdirSync(path.join(appPath, 'Contents', 'Resources', 'web'), { recursive: true });
	fs.mkdirSync(path.join(appPath, 'Contents', 'MacOS'), { recursive: true });
	fs.writeFileSync(path.join(appPath, 'Contents', 'MacOS', 'Thingtime'), '#!/bin/sh\n', { mode: 0o755 });
	fs.writeFileSync(path.join(appPath, 'Contents', 'Resources', 'web', 'metadata.json'), JSON.stringify(metadata));
}

async function fixture(t, options = {}) {
	const root = await mkdtemp(path.join(os.tmpdir(), 'thingtime-auto-update-'));
	t.after(() => rm(root, { force: true, recursive: true }));
	const targetApp = path.join(root, 'Applications', 'Thingtime.app');
	writeApp(targetApp, { builtAt: '2026-12-14T00:00:00Z', desktopRelease: { tag: 'electron-v0.1.2+build.127.gbbbbbbbbbbbb' }, gitCommit: commit('b') });
	const release = rawRelease(128, commit('a'));
	const candidate = path.join(root, 'candidate', 'Thingtime.app');
	writeApp(candidate, { desktopRelease: { tag: options.bundledTag || release.tag_name }, gitCommit: options.bundledCommit || commit('a') });
	const archive = path.join(root, 'candidate.zip');
	assert.equal(spawnSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', candidate, archive]).status, 0);
	const archiveSize = fs.statSync(archive).size;
	release.assets[1].size = archiveSize;
	const spawned = [];
	let enabled = true;
	const updater = new AppAutoUpdater({
		cacheRoot: () => path.join(root, 'cache'),
		downloadFile: async (url, destination, { expectedBytes }) => {
			assert.equal(url, release.assets[1].browser_download_url);
			assert.equal(expectedBytes, archiveSize);
			fs.copyFileSync(archive, destination);
		},
		enabled: () => enabled,
		fetchJson: async (url) => {
			if (url.endsWith('/releases/latest')) return release;
			if (url.includes('/compare/main...')) return { status: options.onMain || 'behind' };
			throw new Error(`unexpected ${url}`);
		},
		readTeam: (appPath) => (appPath === targetApp ? 'TEAM123456' : options.candidateTeam || 'TEAM123456'),
		repoApi: 'https://api.github.com/repos/lopugit/thingtime',
		spawnInstaller: (entry, spawnOptions) => spawned.push({ entry, spawnOptions }),
		targetApp: () => targetApp,
		verifyApp: async () => {}
	});
	return { release, root, setEnabled: (value) => { enabled = value; }, spawned, targetApp, updater };
}

test('a newer main release is downloaded, verified against the installed team and build, then staged', async (t) => {
	const { root, spawned, targetApp, updater } = await fixture(t);
	const status = await updater.check();
	assert.equal(status.state, 'staged', status.lastError);
	assert.equal(status.staged.version, '0.1.2+build.128.gaaaaaaaaaaaa');
	const cached = getCachedBundles(path.join(root, 'cache'));
	assert.equal(cached.length, 2, 'staged release plus a recovery copy of the installed app');
	assert.ok(cached.some((entry) => entry.tag === 'installed-0.1.2+build.127.gbbbbbbbbbbbb'));
	assert.equal(fs.readdirSync(path.join(root, 'cache', 'downloads')).length, 0);
	assert.equal((await updater.check()).state, 'staged', 'a second check reuses the staged bundle');

	assert.equal(updater.applyOnQuit({ relaunch: false }), true);
	assert.equal(spawned.length, 1);
	assert.equal(spawned[0].spawnOptions.relaunch, false);
	assert.equal(spawned[0].spawnOptions.expectedTeam, 'TEAM123456');
	assert.equal(spawned[0].spawnOptions.targetDir, path.dirname(targetApp));
	assert.equal(spawned[0].spawnOptions.resultPath, path.join(root, 'cache', 'auto-update-result.json'));
	assert.match(spawned[0].entry.appPath, /bundles\/electron-v0\.1\.2-build\.128/u);

	// The installer replaced the app: the next launch clears the staged update.
	writeApp(targetApp, { desktopRelease: { tag: 'electron-v0.1.2+build.128.gaaaaaaaaaaaa' }, gitCommit: commit('a') });
	fs.writeFileSync(path.join(root, 'cache', 'auto-update-result.json'), '{"ok":true}');
	const after = await updater.check();
	assert.equal(after.state, 'current');
	assert.equal(after.staged, null);
	assert.equal(after.lastError, null);
});

test('a staged update is retried at most a few times and skipped once another version is installed', async (t) => {
	const { spawned, updater } = await fixture(t);
	await updater.check();
	for (let attempt = 0; attempt < MAX_APPLY_ATTEMPTS; attempt += 1) assert.equal(updater.applyOnQuit(), true);
	assert.equal(updater.applyOnQuit(), false);
	assert.equal(spawned.length, MAX_APPLY_ATTEMPTS);
	assert.equal((await updater.check()).state, 'failed');

	const fresh = await fixture(t);
	await fresh.updater.check();
	writeApp(fresh.targetApp, { gitCommit: commit('e') });
	assert.equal(fresh.updater.applyOnQuit(), false);
	assert.equal(fresh.spawned.length, 0);
});

test('turning automatic updates off stops both downloads and installation', async (t) => {
	const { setEnabled, spawned, updater } = await fixture(t);
	await updater.check();
	setEnabled(false);
	assert.equal(updater.applyOnQuit(), false);
	assert.equal(spawned.length, 0);
	assert.equal((await updater.check()).state, 'disabled');
});

for (const [label, options, message] of [
	['a release that is not on main', { onMain: 'diverged' }, /not on main/u],
	['a release signed by another team', { candidateTeam: 'OTHERTEAM1' }, /Developer ID team/u],
	['a bundle whose metadata names another build', { bundledCommit: commit('f') }, /does not contain the build/u]
]) {
	test(`${label} is refused and nothing is staged`, async (t) => {
		const { root, updater } = await fixture(t, options);
		const status = await updater.check();
		assert.equal(status.state, 'error');
		assert.match(status.lastError, message);
		assert.equal(status.staged, null);
		assert.equal(getCachedBundles(path.join(root, 'cache')).filter((entry) => entry.tag?.startsWith('electron-v')).length, 0);
		assert.equal(updater.applyOnQuit(), false);
	});
}

test('automatic updates do nothing when the app is not the installed copy', async () => {
	const updater = new AppAutoUpdater({ cacheRoot: () => os.tmpdir(), enabled: () => true, targetApp: () => null });
	assert.equal((await updater.check()).state, 'unsupported');
	assert.equal(updater.applyOnQuit(), false);
});
