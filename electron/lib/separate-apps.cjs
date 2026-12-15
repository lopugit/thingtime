'use strict';

// One policy for which Thingtime builds may replace the stable
// ~/Applications/Thingtime.app, and the identity of every "separate app" that
// runs any other build beside it. Used by install:local, the in-app updater,
// main.cjs (runtime isolation) and the parallel development lane.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const STABLE_BUNDLE_IDENTIFIER = 'com.thingtime.desktop';
const SEPARATE_IDENTIFIER_PREFIX = 'com.thingtime.desktop.separate.';
const SEPARATE_MARKER = 'separate-app.json';
// metadata.json `separateApps` value written by builds whose main.cjs honours
// the marker. Older builds would share the stable app's data, so they are
// never installed as separate apps.
const SEPARATE_APPS_SUPPORT = 1;
const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/u;
// Ports the stable app (28630-28632) and the default dev lane (28640-28642) use.
const RESERVED_PORTS = new Set([28630, 28631, 28632, 28640, 28641, 28642]);
const PORT_FLOOR = 21000;
const PORT_SLOTS = 11000;

// CI publishes main releases as <base>+build.<run>.g<sha> and marks them
// --latest; PR builds are -pr.<n>.<branch>.g<sha> prereleases and unsigned
// builds end in .unsigned (electron-pr-release.yml on github-actions).
const MAIN_RELEASE_VERSION = /^\d+\.\d+\.\d+\+build\.\d+\.g([0-9a-f]{7,40})$/u;

function isMainReleaseVersion(value) {
	return typeof value === 'string' && MAIN_RELEASE_VERSION.test(value);
}

function boundedText(value, maximum = 200) {
	return typeof value === 'string' && value && value.length <= maximum && !/[\0\r\n]/u.test(value) ? value : null;
}

/** Reads the source record build-web.mjs writes into every bundle. */
function readBundleSource(appPath) {
	let metadata = {};
	try {
		metadata = JSON.parse(fs.readFileSync(path.join(appPath, 'Contents', 'Resources', 'web', 'metadata.json'), 'utf8')) || {};
	} catch {
		// A missing or unreadable record is treated as an unknown source.
	}
	return {
		branch: boundedText(metadata.gitBranch),
		// Older CI releases recorded a 7-character commit; local builds record all 40.
		commit: /^[0-9a-f]{7,40}$/u.test(metadata.gitCommit || '') ? metadata.gitCommit : null,
		dirty: typeof metadata.gitDirty === 'boolean' ? metadata.gitDirty : null,
		releaseVersion: boundedText(metadata.desktopRelease?.version),
		separateApps: Number.isSafeInteger(metadata.separateApps) ? metadata.separateApps : 0
	};
}

/**
 * Decides whether a build may replace the stable app.
 * - A CI release must be a notarized main release whose commit matches its version.
 * - A local build must record a clean tree at exactly the freshly fetched origin/main.
 */
function stableSourceVerdict(source, { originMain = null, notarized = false } = {}) {
	if (source?.releaseVersion) {
		const releaseCommit = source.releaseVersion.match(MAIN_RELEASE_VERSION)?.[1];
		if (!releaseCommit) return { allowed: false, reason: `release ${source.releaseVersion} is not a main release` };
		if (!notarized) return { allowed: false, reason: 'a main release must pass Developer ID and notarization verification' };
		if (!source.commit || !(source.commit.startsWith(releaseCommit) || releaseCommit.startsWith(source.commit))) {
			return { allowed: false, reason: 'its recorded commit does not match its release version' };
		}
		return { allowed: true, kind: 'main-release' };
	}
	if (!source?.commit) return { allowed: false, reason: 'it records no source commit' };
	if (source.dirty !== false) {
		return { allowed: false, reason: source.dirty ? 'it was built with uncommitted changes' : 'it does not record whether its source tree was clean' };
	}
	if (!originMain) return { allowed: false, reason: 'origin/main could not be fetched to confirm it' };
	if (source.commit !== originMain) return { allowed: false, reason: `freshly fetched origin/main is ${originMain.slice(0, 12)}` };
	return { allowed: true, kind: 'main-build' };
}

function describeSource(source) {
	const commit = source?.commit ? source.commit.slice(0, 12) : 'an unknown commit';
	const release = source?.releaseVersion ? ` (release ${source.releaseVersion})` : '';
	return `${source?.branch || 'an unknown branch'} at ${commit}${release}`;
}

function stableRefusal(source, verdict, alternative) {
	return `Refusing to replace the stable Thingtime.app: this build is from ${describeSource(source)}, and ${verdict.reason}. ` +
		`The stable app is only replaced by a clean build of freshly fetched origin/main or a signed main release. ${alternative}`;
}

function separateAppsRoot(home = os.homedir()) {
	return path.join(home, 'Library', 'Application Support', 'Thingtime Separate Apps');
}

function slugify(value) {
	const slug = String(value || '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+/u, '').slice(0, 48).replace(/-+$/u, '');
	return SLUG.test(slug) ? slug : null;
}

/** A readable default slot name: pr-<n> for PR releases, else branch, else commit. */
function defaultSeparateSlug(source) {
	const pullRequest = source?.releaseVersion?.match(/-pr\.(\d+)\./u)?.[1];
	if (pullRequest) return `pr-${pullRequest}`;
	if (isMainReleaseVersion(source?.releaseVersion)) return 'main';
	return slugify(source?.branch && source.branch !== 'HEAD' ? source.branch : '') || slugify(source?.commit?.slice(0, 12)) || 'build';
}

/** Every name, path and identifier a separate app owns, derived from its slug only. */
function separateAppIdentity(slug, home = os.homedir()) {
	if (typeof slug !== 'string' || !SLUG.test(slug)) {
		throw new Error('Use a separate app name of lowercase letters, numbers and hyphens (at most 48 characters).');
	}
	const digest = crypto.createHash('sha256').update(`separate:${slug}`).digest('hex');
	const root = path.join(separateAppsRoot(home), slug);
	return {
		slug,
		name: `Thingtime (${slug})`,
		bundleIdentifier: `${SEPARATE_IDENTIFIER_PREFIX}${digest.slice(0, 12)}`,
		appPath: path.join(home, 'Applications', `Thingtime (${slug}).app`),
		root,
		profile: path.join(root, 'profile'),
		recordPath: path.join(root, 'install.json')
	};
}

/** Shared with the parallel development lane: three consecutive ports per seed. */
function isolatedPortBase(seed) {
	return PORT_FLOOR + (parseInt(crypto.createHash('sha256').update(seed).digest('hex').slice(0, 8), 16) % PORT_SLOTS) * 3;
}

/** The first free port triple for a slot, skipping triples other isolated apps own. */
function separateAppPorts(slug, takenPorts = new Set()) {
	let base = isolatedPortBase(`separate:${slug}`);
	for (let attempt = 0; attempt < PORT_SLOTS; attempt++) {
		const ports = [base, base + 1, base + 2];
		if (!ports.some((port) => takenPorts.has(port) || RESERVED_PORTS.has(port))) {
			return { rendererPort: base, apiPort: base + 1, databasePort: base + 2 };
		}
		base = PORT_FLOOR + ((base - PORT_FLOOR + 3) % (PORT_SLOTS * 3));
	}
	throw new Error('No free port range remains for another separate Thingtime app.');
}

function validPort(value) {
	return Number.isSafeInteger(value) && value >= 1024 && value <= 65535 && !RESERVED_PORTS.has(value);
}

/**
 * Runtime check in main.cjs. A packaged bundle with no marker is the stable
 * app. A damaged or mismatched marker stops startup instead of falling back to
 * the stable app's data.
 */
function readSeparateAppMarker(resourcesPath, home = os.homedir()) {
	let marker;
	try {
		marker = JSON.parse(fs.readFileSync(path.join(resourcesPath, SEPARATE_MARKER), 'utf8'));
	} catch (error) {
		if (error?.code === 'ENOENT') return null;
		throw new Error('This separate Thingtime app is damaged: its isolation record is unreadable. Reinstall it as a separate app.');
	}
	const identity = separateAppIdentity(marker?.slug, home);
	const ports = [marker.rendererPort, marker.apiPort, marker.databasePort];
	if (marker.format !== 1 || marker.bundleIdentifier !== identity.bundleIdentifier || !ports.every(validPort) || new Set(ports).size !== 3) {
		throw new Error('This separate Thingtime app is damaged: its isolation record does not match its identity. Reinstall it as a separate app.');
	}
	return { ...identity, rendererPort: marker.rendererPort, apiPort: marker.apiPort, databasePort: marker.databasePort };
}

/** Every installed separate app's record, newest first. Unreadable records are skipped. */
function listSeparateAppRecords(home = os.homedir()) {
	let entries;
	try {
		entries = fs.readdirSync(separateAppsRoot(home), { withFileTypes: true });
	} catch (error) {
		if (error?.code === 'ENOENT') return [];
		throw error;
	}
	const records = [];
	for (const entry of entries) {
		if (!entry.isDirectory() || !SLUG.test(entry.name)) continue;
		const identity = separateAppIdentity(entry.name, home);
		try {
			const record = JSON.parse(fs.readFileSync(identity.recordPath, 'utf8'));
			if (record?.slug !== identity.slug || record.bundleIdentifier !== identity.bundleIdentifier) continue;
			records.push({ ...record, ...identity, appExists: fs.existsSync(identity.appPath) });
		} catch {
			// A half-written slot is left for inspection rather than reported.
		}
	}
	return records.sort((left, right) => String(right.installedAt || '').localeCompare(String(left.installedAt || '')));
}

module.exports = {
	MAIN_RELEASE_VERSION,
	SEPARATE_APPS_SUPPORT,
	SEPARATE_IDENTIFIER_PREFIX,
	SEPARATE_MARKER,
	STABLE_BUNDLE_IDENTIFIER,
	defaultSeparateSlug,
	describeSource,
	isMainReleaseVersion,
	isolatedPortBase,
	listSeparateAppRecords,
	readBundleSource,
	readSeparateAppMarker,
	separateAppIdentity,
	separateAppPorts,
	separateAppsRoot,
	slugify,
	stableRefusal,
	stableSourceVerdict
};
