'use strict';

const assert = require('node:assert/strict');
const { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');

const separate = require('../lib/separate-apps.cjs');

const MAIN = 'f194e9bed46d0123456789abcdef0123456789ab';
const BRANCH = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567';
const STABLE_PORTS = [28630, 28631, 28632, 28640, 28641, 28642];

const localBuild = (overrides = {}) => ({ branch: 'main', commit: MAIN, dirty: false, releaseVersion: null, separateApps: 1, ...overrides });

test('the stable guard accepts a clean build of freshly fetched origin/main', () => {
	assert.deepEqual(separate.stableSourceVerdict(localBuild(), { originMain: MAIN }), { allowed: true, kind: 'main-build' });
	// A worktree branch name does not matter when the commit is origin/main itself.
	assert.equal(separate.stableSourceVerdict(localBuild({ branch: 'claude/some-worktree' }), { originMain: MAIN }).allowed, true);
});

test('the stable guard refuses branch commits, missing commits, dirty trees and an unfetched main', () => {
	// The 13 December 2026 incident: a feature-branch build installed over the stable app.
	const incident = localBuild({ branch: 'codex/linked-mac-display-power', commit: BRANCH });
	const verdict = separate.stableSourceVerdict(incident, { originMain: MAIN });
	assert.equal(verdict.allowed, false);
	const message = separate.stableRefusal(incident, verdict, 'Use the separate app.');
	assert.match(message, /codex\/linked-mac-display-power at 0a1b2c3d4e5f/u);
	assert.match(message, /origin\/main is f194e9bed46d/u);
	assert.match(message, /Use the separate app\.$/u);

	assert.equal(separate.stableSourceVerdict(localBuild({ commit: null }), { originMain: MAIN }).allowed, false);
	assert.match(separate.stableSourceVerdict(localBuild({ commit: null }), { originMain: MAIN }).reason, /no source commit/u);
	assert.match(separate.stableSourceVerdict(localBuild({ dirty: true }), { originMain: MAIN }).reason, /uncommitted/u);
	assert.match(separate.stableSourceVerdict(localBuild({ dirty: null }), { originMain: MAIN }).reason, /clean/u);
	assert.match(separate.stableSourceVerdict(localBuild(), { originMain: null }).reason, /could not be fetched/u);
});

test('releases replace the stable app only when they are notarized main releases', () => {
	const main = localBuild({ releaseVersion: '0.1.2+build.128.gf194e9bed46d' });
	assert.deepEqual(separate.stableSourceVerdict(main, { notarized: true }), { allowed: true, kind: 'main-release' });
	assert.equal(separate.stableSourceVerdict(main, { notarized: false }).allowed, false);
	const pr = localBuild({ branch: 'codex/x', commit: BRANCH, releaseVersion: '0.1.2-pr.1639.codex-x.g0a1b2c3d4e5f' });
	assert.equal(separate.stableSourceVerdict(pr, { notarized: true }).allowed, false);
	const unsigned = localBuild({ releaseVersion: '0.1.2+build.128.gf194e9bed46d.unsigned' });
	assert.equal(separate.stableSourceVerdict(unsigned, { notarized: true }).allowed, false);
	// Older CI releases recorded a 7-character commit.
	assert.equal(separate.stableSourceVerdict(localBuild({ commit: 'f194e9b', releaseVersion: '0.1.2+build.128.gf194e9bed46d' }), { notarized: true }).allowed, true);
	assert.equal(separate.stableSourceVerdict(localBuild({ commit: null, releaseVersion: '0.1.2+build.128.gf194e9bed46d' }), { notarized: true }).allowed, false);
	const mismatched = localBuild({ commit: BRANCH, releaseVersion: '0.1.2+build.128.gf194e9bed46d' });
	assert.equal(separate.stableSourceVerdict(mismatched, { notarized: true }).allowed, false);
	assert.equal(separate.isMainReleaseVersion('0.1.2+build.128.gf194e9bed46d'), true);
	assert.equal(separate.isMainReleaseVersion('0.1.2-pr.1639.codex-x.g0a1b2c3d4e5f'), false);
});

test('each separate app gets its own name, path, bundle identifier, profile and ports', () => {
	const home = '/private/synthetic-home';
	const first = separate.separateAppIdentity('pr-1639', home);
	const second = separate.separateAppIdentity('codex-linked-mac-display-power', home);
	assert.equal(first.name, 'Thingtime (pr-1639)');
	assert.equal(first.appPath, '/private/synthetic-home/Applications/Thingtime (pr-1639).app');
	assert.match(first.bundleIdentifier, /^com\.thingtime\.desktop\.separate\.[0-9a-f]{12}$/u);
	assert.match(first.profile, /Thingtime Separate Apps\/pr-1639\/profile$/u);
	for (const key of ['name', 'appPath', 'bundleIdentifier', 'profile', 'root']) assert.notEqual(first[key], second[key]);
	assert.notEqual(first.bundleIdentifier, separate.STABLE_BUNDLE_IDENTIFIER);
	assert.deepEqual(first, separate.separateAppIdentity('pr-1639', home));
	for (const invalid of ['', '..', '../Thingtime', 'Bad Name', 'a'.repeat(49)]) assert.throws(() => separate.separateAppIdentity(invalid, home));

	const ports = separate.separateAppPorts('pr-1639');
	const values = [ports.rendererPort, ports.apiPort, ports.databasePort];
	assert.equal(new Set(values).size, 3);
	for (const port of STABLE_PORTS) assert.equal(values.includes(port), false);
	const next = separate.separateAppPorts('pr-1639', new Set(values));
	assert.equal([next.rendererPort, next.apiPort, next.databasePort].some((port) => values.includes(port)), false);
});

test('separate app names derive from the build and are slug-safe', () => {
	assert.equal(separate.defaultSeparateSlug({ releaseVersion: '0.1.2-pr.1639.codex-x.g0a1b2c3d4e5f' }), 'pr-1639');
	assert.equal(separate.defaultSeparateSlug({ releaseVersion: '0.1.2+build.128.gf194e9bed46d' }), 'main');
	assert.equal(separate.defaultSeparateSlug({ branch: 'codex/Linked_Mac display' }), 'codex-linked-mac-display');
	assert.equal(separate.defaultSeparateSlug({ branch: 'HEAD', commit: BRANCH }), '0a1b2c3d4e5f');
	assert.equal(separate.defaultSeparateSlug({}), 'build');
});

test('the runtime marker is honoured only when it matches its identity and avoids stable ports', () => {
	const home = mkdtempSync(path.join(tmpdir(), 'tt-separate-marker-home-'));
	const resources = mkdtempSync(path.join(tmpdir(), 'tt-separate-marker-'));
	try {
		assert.equal(separate.readSeparateAppMarker(resources, home), null);
		const identity = separate.separateAppIdentity('pr-1639', home);
		const marker = { format: 1, slug: 'pr-1639', bundleIdentifier: identity.bundleIdentifier, rendererPort: 31000, apiPort: 31001, databasePort: 31002 };
		const write = (value) => writeFileSync(path.join(resources, separate.SEPARATE_MARKER), typeof value === 'string' ? value : JSON.stringify(value));
		write(marker);
		assert.equal(separate.readSeparateAppMarker(resources, home).profile, identity.profile);
		for (const damaged of [
			{ ...marker, bundleIdentifier: separate.STABLE_BUNDLE_IDENTIFIER },
			{ ...marker, apiPort: 28631 },
			{ ...marker, databasePort: marker.apiPort },
			{ ...marker, format: 2 },
			'{'
		]) {
			write(damaged);
			assert.throws(() => separate.readSeparateAppMarker(resources, home), /damaged/u);
		}
	} finally {
		rmSync(home, { force: true, recursive: true });
		rmSync(resources, { force: true, recursive: true });
	}
});

function makeBuild(root, source) {
	const app = path.join(root, 'build', 'Thingtime.app');
	mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
	mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
	mkdirSync(path.join(app, 'Contents', 'Helpers', 'Thingtime Node.app'), { recursive: true });
	mkdirSync(path.join(app, 'Contents', 'PlugIns', 'ThingtimeShare.appex'), { recursive: true });
	writeFileSync(path.join(app, 'bundle-id.txt'), separate.STABLE_BUNDLE_IDENTIFIER);
	writeFileSync(path.join(app, 'Contents', 'MacOS', 'Thingtime'), '#!/bin/sh\n', { mode: 0o755 });
	return { app, source };
}

function separateOptions(home, build, overrides = {}) {
	return {
		home,
		sourceApp: build.app,
		identifierReader: (app) => readFileSync(path.join(app, 'bundle-id.txt'), 'utf8'),
		verifyApp: () => {},
		copyApp: (from, to) => cpSync(from, to, { recursive: true }),
		editInfoPlist: (app, identity) => writeFileSync(path.join(app, 'bundle-id.txt'), identity.bundleIdentifier),
		signApp: () => {},
		registerApp: () => {},
		runningPids: () => [],
		readSource: () => build.source,
		signingIdentity: '-',
		...overrides
	};
}

test('separate installs sit beside the stable app with their own identity, data and ports', async () => {
	const { installSeparateApp, listSeparateApps } = await import('../scripts/separate-app.mjs');
	const home = mkdtempSync(path.join(tmpdir(), 'tt-separate-install-'));
	try {
		const stable = path.join(home, 'Applications', 'Thingtime.app');
		mkdirSync(stable, { recursive: true });
		writeFileSync(path.join(stable, 'marker.txt'), 'stable');

		const pr = makeBuild(path.join(home, 'pr'), localBuild({ branch: 'codex/x', commit: BRANCH, releaseVersion: '0.1.2-pr.1639.codex-x.g0a1b2c3d4e5f' }));
		const branch = makeBuild(path.join(home, 'branch'), localBuild({ branch: 'codex/linked-mac-display-power', commit: BRANCH }));
		const first = installSeparateApp(separateOptions(home, pr));
		const second = installSeparateApp(separateOptions(home, branch));

		assert.equal(first.slug, 'pr-1639');
		assert.equal(second.slug, 'codex-linked-mac-display-power');
		for (const key of ['app', 'bundleIdentifier', 'profile']) assert.notEqual(first[key], second[key]);
		const firstPorts = Object.values(first.ports);
		assert.equal(Object.values(second.ports).some((port) => firstPorts.includes(port)), false);
		for (const record of [first, second]) {
			assert.notEqual(record.app, stable);
			assert.equal(Object.values(record.ports).some((port) => STABLE_PORTS.includes(port)), false);
			assert.equal(existsSync(path.join(record.app, 'Contents', 'Helpers', 'Thingtime Node.app')), false);
			assert.equal(existsSync(path.join(record.app, 'Contents', 'PlugIns', 'ThingtimeShare.appex')), false);
			const marker = separate.readSeparateAppMarker(path.join(record.app, 'Contents', 'Resources'), home);
			assert.equal(marker.bundleIdentifier, record.bundleIdentifier);
			assert.equal(marker.profile, record.profile);
		}
		assert.equal(readFileSync(path.join(stable, 'marker.txt'), 'utf8'), 'stable');
		assert.deepEqual(listSeparateApps({ home, runningPids: () => [] }).map((entry) => entry.slug).sort(), ['codex-linked-mac-display-power', 'pr-1639']);

		// Updating keeps the slot's ports; a running copy is never replaced.
		const updated = installSeparateApp(separateOptions(home, pr));
		assert.equal(updated.updated, true);
		assert.deepEqual(updated.ports, first.ports);
		assert.throws(() => installSeparateApp(separateOptions(home, pr, { runningPids: () => [4321] })), /Quit Thingtime \(pr-1639\)/u);
	} finally {
		rmSync(home, { force: true, recursive: true });
	}
});

test('builds without separate-app support are refused because they would share stable data', async () => {
	const { installSeparateApp } = await import('../scripts/separate-app.mjs');
	const home = mkdtempSync(path.join(tmpdir(), 'tt-separate-old-'));
	try {
		const old = makeBuild(home, localBuild({ branch: 'codex/old', commit: BRANCH, separateApps: 0 }));
		assert.throws(() => installSeparateApp(separateOptions(home, old)), /predates separate apps/u);
		assert.equal(existsSync(path.join(home, 'Applications')), false);
	} finally {
		rmSync(home, { force: true, recursive: true });
	}
});

test('removing a separate app deletes only its own app and data', async () => {
	const { installSeparateApp, removeSeparateApp } = await import('../scripts/separate-app.mjs');
	const home = mkdtempSync(path.join(tmpdir(), 'tt-separate-remove-'));
	try {
		const stable = path.join(home, 'Applications', 'Thingtime.app');
		mkdirSync(stable, { recursive: true });
		const pr = makeBuild(path.join(home, 'pr'), localBuild({ branch: 'codex/x', commit: BRANCH, releaseVersion: '0.1.2-pr.1639.codex-x.g0a1b2c3d4e5f' }));
		const branch = makeBuild(path.join(home, 'branch'), localBuild({ branch: 'codex/y', commit: BRANCH }));
		const first = installSeparateApp(separateOptions(home, pr));
		const second = installSeparateApp(separateOptions(home, branch));
		mkdirSync(first.profile, { recursive: true });
		const identifierReader = (app) => readFileSync(path.join(app, 'bundle-id.txt'), 'utf8');
		assert.throws(() => removeSeparateApp('pr-1639', { home, identifierReader, runningPids: () => [99], registerApp: () => {} }), /Quit/u);
		removeSeparateApp('pr-1639', { home, identifierReader, runningPids: () => [], registerApp: () => {} });
		assert.equal(existsSync(first.app), false);
		assert.equal(existsSync(path.dirname(first.profile)), false);
		assert.equal(existsSync(second.app), true);
		assert.equal(existsSync(stable), true);
	} finally {
		rmSync(home, { force: true, recursive: true });
	}
});

test('the Info.plist edit keeps CFBundleName so Electron still finds its helper apps', { skip: process.platform !== 'darwin' }, async () => {
	// Electron looks up Frameworks/<CFBundleName> Helper.app and exits with
	// "Unable to find helper app" when the bundle name changes.
	const { editSeparateInfoPlist } = await import('../scripts/separate-app.mjs');
	const { execFileSync } = require('node:child_process');
	const app = mkdtempSync(path.join(tmpdir(), 'tt-separate-plist-'));
	try {
		mkdirSync(path.join(app, 'Contents'), { recursive: true });
		const plist = path.join(app, 'Contents', 'Info.plist');
		writeFileSync(plist, '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.thingtime.desktop</string><key>CFBundleName</key><string>Thingtime</string><key>CFBundleURLTypes</key><array/></dict></plist>\n');
		const identity = separate.separateAppIdentity('pr-1639', app);
		editSeparateInfoPlist(app, identity);
		const info = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' }));
		assert.equal(info.CFBundleName, 'Thingtime');
		assert.equal(info.CFBundleIdentifier, identity.bundleIdentifier);
		assert.equal(info.CFBundleDisplayName, identity.name);
		assert.equal(info.CFBundleURLTypes, undefined);
	} finally {
		rmSync(app, { force: true, recursive: true });
	}
});

test('install:local --separate runs the separate installer instead of deadlocking on a circular import', () => {
	const { spawnSync } = require('node:child_process');
	const home = mkdtempSync(path.join(tmpdir(), 'tt-separate-cli-'));
	try {
		const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'install-local-app.mjs'), '--separate'], {
			encoding: 'utf8',
			env: { ...process.env, HOME: home, THINGTIME_ELECTRON_APP_PATH: path.join(home, 'missing', 'Thingtime.app') },
			timeout: 30_000
		});
		assert.doesNotMatch(result.stderr, /unsettled top-level await/u);
		assert.equal(result.status, 1);
	} finally {
		rmSync(home, { force: true, recursive: true });
	}
});
