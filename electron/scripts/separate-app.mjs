// Installs, lists, launches and removes "separate" Thingtime apps: any build
// that is not verified main (a branch, PR prerelease, unsigned release or local
// build) runs beside the stable ~/Applications/Thingtime.app with its own name,
// bundle identifier, data, ports and code signature. See electron/README.md.
//
// Usage:
//   node scripts/separate-app.mjs install [--name <name>] [--json] [<Thingtime.app>]
//   node scripts/separate-app.mjs list [--json]
//   node scripts/separate-app.mjs launch <name>
//   node scripts/separate-app.mjs remove <name> [--json]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { acquireInstallLock, readBundleIdentifier, resolveSourceApp } from './install-local-app.mjs';

const require = createRequire(import.meta.url);
const separate = require('../lib/separate-apps.cjs');
const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

// Nested code that registers system-wide services under the stable app's
// identifiers (Node LaunchAgent, Password AutoFill provider, Share extension).
// A separate app runs without them so it can never replace or compete with them.
export const STRIPPED_PATHS = [
	'Contents/Helpers/Thingtime Node.app',
	'Contents/Helpers/Thingtime Passwords.app',
	'Contents/PlugIns/ThingtimeShare.appex',
	'Contents/Resources/ThingtimeShareBridge',
	'Contents/Resources/thingtime-share.json'
];

function run(command, args, label, options = {}) {
	const result = spawnSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
	if (result.error || result.status !== 0) {
		const detail = result.error ? result.error.message : (result.stderr || result.stdout || `exit ${result.status}`).trim();
		throw new Error(`${label} failed (${detail}).`);
	}
	return result.stdout;
}

/** Executable paths of running processes, compared exactly like install:local. */
export function runningAppPids(appPath) {
	const executable = join(appPath, 'Contents', 'MacOS', 'Thingtime');
	const listing = spawnSync('/bin/ps', ['-axo', 'pid=,command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	if (listing.error || listing.status !== 0) throw new Error('Could not check which Thingtime apps are running.');
	return listing.stdout.split('\n').map((line) => /^\s*(\d+)\s+(.+)$/u.exec(line))
		.filter((match) => match && (match[2] === executable || match[2].startsWith(`${executable} `)))
		.map((match) => Number(match[1]));
}

/**
 * The stable local identity first (what signs ~/Applications/Thingtime.app),
 * then any Apple Development identity, then ad hoc. Every choice gives the copy
 * its own designated requirement, because its bundle identifier differs, so
 * macOS privacy grants never carry over from the stable app.
 */
export function resolveSeparateSigningIdentity(home = homedir()) {
	const requested = process.env.THINGTIME_SEPARATE_SIGNING_IDENTITY || process.env.THINGTIME_ELECTRON_SIGNING_IDENTITY || '';
	if (requested === '-') return '-';
	const listing = spawnSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	const identities = listing.status === 0 ? [...listing.stdout.matchAll(/"([^"]+)"/gu)].map((match) => match[1]) : [];
	if (requested) {
		if (!identities.includes(requested)) throw new Error('The requested signing identity is not installed.');
		return requested;
	}
	const stable = spawnSync('/usr/bin/codesign', ['--display', '--verbose=4', join(home, 'Applications', 'Thingtime.app')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	const stableIdentity = stable.status === 0
		? /^Authority=((?:Apple Development|Developer ID Application):[^\n]+)$/mu.exec(`${stable.stdout}\n${stable.stderr}`)?.[1]
		: null;
	if (stableIdentity && identities.includes(stableIdentity)) return stableIdentity;
	return identities.find((identity) => identity.startsWith('Apple Development:')) || '-';
}

function defaultCopyApp(source, destination) {
	// No quarantine, resource forks or extended attributes: the copy is re-signed
	// after the caller verified the original's own signature.
	run('/usr/bin/ditto', ['--norsrc', '--noextattr', '--noqtn', '--noacl', source, destination], 'Separate app copy');
}

export function editSeparateInfoPlist(appPath, identity) {
	const plist = join(appPath, 'Contents', 'Info.plist');
	// CFBundleName stays "Thingtime": Electron finds Frameworks/<CFBundleName> Helper.app
	// and exits with "Unable to find helper app" when it changes. main.cjs sets the
	// running app's name from the marker instead.
	for (const [key, value] of [['CFBundleIdentifier', identity.bundleIdentifier], ['CFBundleDisplayName', identity.name], ['ThingtimeSeparateApp', identity.slug]]) {
		run('/usr/bin/plutil', ['-replace', key, '-string', value, plist], 'Separate app Info.plist update');
	}
	// The stable app owns thingtime-desktop:// and thingtime-share://.
	spawnSync('/usr/bin/plutil', ['-remove', 'CFBundleURLTypes', plist], { stdio: 'ignore' });
}

function defaultSignApp(appPath, signingIdentity) {
	const args = signingIdentity === '-'
		? ['--force', '--deep', '--sign', '-', '--preserve-metadata=entitlements', appPath]
		: ['--force', '--deep', '--sign', signingIdentity, '--preserve-metadata=entitlements,flags,runtime', '--timestamp=none', appPath];
	run('/usr/bin/codesign', args, 'Separate app signing');
}

function defaultVerifyApp(appPath) {
	run('/usr/bin/codesign', ['--verify', '--deep', '--strict', appPath], `Signature verification for ${appPath}`);
}

function defaultRegisterApp(appPath, unregister = false) {
	if (existsSync(lsregister)) spawnSync(lsregister, [unregister ? '-u' : '-f', appPath], { stdio: 'ignore' });
}

function assertBundleDirectory(appPath, label) {
	const stat = lstatSync(appPath, { throwIfNoEntry: false });
	if (!stat) throw new Error(`${label} is missing: ${appPath}`);
	if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`${label} must be an application bundle directory: ${appPath}`);
}

/** Port triples other separate apps and retained dev workspaces own. */
function takenPorts(home, exceptSlug) {
	const ports = new Set();
	for (const record of separate.listSeparateAppRecords(home)) {
		if (record.slug === exceptSlug) continue;
		for (const port of [record.ports?.rendererPort, record.ports?.apiPort, record.ports?.databasePort]) if (Number.isSafeInteger(port)) ports.add(port);
	}
	const devRoot = join(home, 'Library', 'Application Support', 'Thingtime Dev');
	for (const name of existsSync(devRoot) ? readdirSync(devRoot) : []) {
		try {
			const workspace = JSON.parse(readFileSync(join(devRoot, name, 'development.json'), 'utf8'));
			for (const port of [workspace.apiPort, workspace.databasePort, workspace.inspectorPort]) if (Number.isSafeInteger(port)) ports.add(port);
		} catch {
			// Workspaces without a record have not claimed ports yet.
		}
	}
	return ports;
}

function readRecord(identity) {
	try {
		const record = JSON.parse(readFileSync(identity.recordPath, 'utf8'));
		return record?.bundleIdentifier === identity.bundleIdentifier ? record : null;
	} catch {
		return null;
	}
}

/**
 * Copies a Thingtime build into its own separate app. Installing again with
 * the same name updates that app in place and keeps its data and ports.
 */
export function installSeparateApp(options = {}) {
	const home = options.home || homedir();
	const sourceApp = resolve(options.sourceApp || resolveSourceApp());
	const identifierReader = options.identifierReader || readBundleIdentifier;
	const verifyApp = options.verifyApp || defaultVerifyApp;
	const copyApp = options.copyApp || defaultCopyApp;
	const editInfoPlist = options.editInfoPlist || editSeparateInfoPlist;
	const signApp = options.signApp || defaultSignApp;
	const registerApp = options.registerApp || defaultRegisterApp;
	const runningPids = options.runningPids || runningAppPids;
	const readSource = options.readSource || separate.readBundleSource;

	assertBundleDirectory(sourceApp, 'Source Thingtime app');
	if (identifierReader(sourceApp) !== separate.STABLE_BUNDLE_IDENTIFIER) {
		throw new Error(`Only a Thingtime build (${separate.STABLE_BUNDLE_IDENTIFIER}) can be installed as a separate app.`);
	}
	verifyApp(sourceApp);
	const source = readSource(sourceApp);
	if (source.separateApps < separate.SEPARATE_APPS_SUPPORT) {
		throw new Error(`This build (${separate.describeSource(source)}) predates separate apps: it would share the stable app's data. Rebuild it from a branch that includes separate-app support.`);
	}
	const slug = options.slug === undefined || options.slug === null || options.slug === ''
		? separate.defaultSeparateSlug(source)
		: separate.slugify(options.slug);
	if (!slug) throw new Error('Use a separate app name of letters, numbers and hyphens.');
	const identity = separate.separateAppIdentity(slug, home);
	const applications = join(home, 'Applications');
	if (identity.appPath === join(applications, 'Thingtime.app')) throw new Error('A separate app can never use the stable app path.');

	mkdirSync(identity.root, { recursive: true, mode: 0o700 });
	const releaseLock = acquireInstallLock(identity.root);
	let stage = null;
	try {
		const previous = readRecord(identity);
		const ports = previous?.ports && [previous.ports.rendererPort, previous.ports.apiPort, previous.ports.databasePort].every(Number.isSafeInteger)
			? previous.ports
			: separate.separateAppPorts(slug, takenPorts(home, slug));
		const targetExists = lstatSync(identity.appPath, { throwIfNoEntry: false }) !== undefined;
		if (targetExists) {
			assertBundleDirectory(identity.appPath, `Installed ${identity.name}`);
			if (identifierReader(identity.appPath) !== identity.bundleIdentifier) {
				throw new Error(`${identity.appPath} belongs to another app; nothing was replaced.`);
			}
			const pids = runningPids(identity.appPath);
			if (pids.length) throw new Error(`Quit ${identity.name} before updating it (running PID${pids.length === 1 ? '' : 's'}: ${pids.join(', ')}).`);
		}

		mkdirSync(applications, { recursive: true });
		stage = mkdtempSync(join(applications, '.Thingtime-separate-'));
		const staged = join(stage, basename(identity.appPath));
		copyApp(sourceApp, staged);
		for (const relative of STRIPPED_PATHS) rmSync(join(staged, relative), { force: true, recursive: true });
		editInfoPlist(staged, identity);
		writeFileSync(join(staged, 'Contents', 'Resources', separate.SEPARATE_MARKER), `${JSON.stringify({
			format: 1, slug, bundleIdentifier: identity.bundleIdentifier, ...ports
		}, null, 2)}\n`);
		const signingIdentity = options.signingIdentity || resolveSeparateSigningIdentity(home);
		signApp(staged, signingIdentity);
		verifyApp(staged);
		if (identifierReader(staged) !== identity.bundleIdentifier) throw new Error('The separate app did not receive its own bundle identifier.');

		const backup = join(stage, 'previous.app');
		if (targetExists) renameSync(identity.appPath, backup);
		try {
			renameSync(staged, identity.appPath);
			verifyApp(identity.appPath);
		} catch (error) {
			rmSync(identity.appPath, { force: true, recursive: true });
			if (targetExists) renameSync(backup, identity.appPath);
			throw error;
		}
		const record = {
			format: 1,
			slug,
			name: identity.name,
			bundleIdentifier: identity.bundleIdentifier,
			app: identity.appPath,
			profile: identity.profile,
			ports,
			signing: signingIdentity === '-' ? 'ad-hoc' : signingIdentity,
			source: { branch: source.branch, commit: source.commit, releaseVersion: source.releaseVersion, label: options.sourceLabel || null },
			installedAt: new Date().toISOString(),
			firstInstalledAt: previous?.firstInstalledAt || previous?.installedAt || new Date().toISOString()
		};
		writeFileSync(identity.recordPath, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
		registerApp(identity.appPath);
		return { ...record, updated: targetExists };
	} finally {
		if (stage) rmSync(stage, { force: true, recursive: true });
		releaseLock();
	}
}

export function listSeparateApps({ home = homedir(), runningPids = runningAppPids } = {}) {
	return separate.listSeparateAppRecords(home).map((record) => ({
		...record,
		running: record.appExists && runningPids(record.appPath).length > 0
	}));
}

function installedSeparateApp(slug, home, identifierReader) {
	const identity = separate.separateAppIdentity(slug, home);
	if (!existsSync(identity.appPath)) return { identity, exists: false };
	assertBundleDirectory(identity.appPath, identity.name);
	if (identifierReader(identity.appPath) !== identity.bundleIdentifier) {
		throw new Error(`${identity.appPath} is not the separate app ${slug}; nothing was changed.`);
	}
	return { identity, exists: true };
}

export function launchSeparateApp(slug, { home = homedir(), identifierReader = readBundleIdentifier, open = (appPath) => run('/usr/bin/open', [appPath], `Opening ${appPath}`) } = {}) {
	const { identity, exists } = installedSeparateApp(slug, home, identifierReader);
	if (!exists) throw new Error(`No separate Thingtime app named ${slug} is installed.`);
	open(identity.appPath);
	return identity;
}

/**
 * Removes a separate app and everything it owns: its bundle, profile, local
 * database, agent-browser bundles and control socket. Separate apps never
 * register LaunchAgents, AutoFill or Share extensions, so none remain.
 */
export function removeSeparateApp(slug, { home = homedir(), identifierReader = readBundleIdentifier, runningPids = runningAppPids, registerApp = defaultRegisterApp } = {}) {
	const { identity, exists } = installedSeparateApp(slug, home, identifierReader);
	if (!exists && !existsSync(identity.root)) throw new Error(`No separate Thingtime app named ${slug} is installed.`);
	if (exists) {
		const pids = runningPids(identity.appPath);
		if (pids.length) throw new Error(`Quit ${identity.name} before removing it (running PID${pids.length === 1 ? '' : 's'}: ${pids.join(', ')}).`);
		registerApp(identity.appPath, true);
		rmSync(identity.appPath, { force: true, recursive: true });
	}
	// Same derivation as electron/lib/agent-browsers/desktop.cjs.
	const agentSocket = join(home, '.thingtime', 'agents', createHash('sha256').update(identity.profile).digest('hex').slice(0, 16));
	rmSync(agentSocket, { force: true, recursive: true });
	rmSync(identity.root, { force: true, recursive: true });
	return { slug, removed: [identity.appPath, identity.root, agentSocket] };
}

function parseArguments(values) {
	const options = { json: values.includes('--json') };
	const rest = values.filter((value) => value !== '--json');
	const nameIndex = rest.indexOf('--name');
	if (nameIndex !== -1) {
		options.slug = rest[nameIndex + 1];
		if (!options.slug) throw new Error('--name needs a value.');
		rest.splice(nameIndex, 2);
	}
	return { command: rest[0], argument: rest[1], options };
}

function describeRecord(record) {
	const source = record.source || {};
	return `${record.name}${record.running ? ' (running)' : ''}${record.appExists === false ? ' (app missing)' : ''}\n` +
		`  app:     ${record.app}\n  data:    ${separate.separateAppIdentity(record.slug).root}\n` +
		`  source:  ${separate.describeSource(source)}\n  ports:   ${record.ports.rendererPort}-${record.ports.databasePort}\n  signing: ${record.signing}`;
}

export function main(values) {
	const { command, argument, options } = parseArguments(values);
	const print = (value, text) => console.log(options.json ? JSON.stringify(value) : text);
	if (command === 'install') {
		const record = installSeparateApp({ sourceApp: argument, slug: options.slug });
		print(record, `${record.updated ? 'Updated' : 'Installed'} ${describeRecord(record)}\nThe stable ~/Applications/Thingtime.app and its data were not touched.`);
	} else if (command === 'list') {
		const records = listSeparateApps();
		print(records, records.length ? records.map(describeRecord).join('\n') : 'No separate Thingtime apps are installed.');
	} else if (command === 'launch' && argument) {
		const identity = launchSeparateApp(argument);
		print({ slug: identity.slug, app: identity.appPath }, `Opened ${identity.appPath}`);
	} else if (command === 'remove' && argument) {
		const result = removeSeparateApp(argument);
		print(result, `Removed ${result.removed.join(', ')}`);
	} else {
		throw new Error('Usage: separate-app.mjs install [--name <name>] [<Thingtime.app>] | list | launch <name> | remove <name> [--json]');
	}
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
	try {
		main(process.argv.slice(2));
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}
