import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

import { installLocalApp } from './install-local-app.mjs';
import { installSeparateApp } from './separate-app.mjs';

const appName = 'Thingtime.app';
const verifyScript = new URL('./verify-signed-app.mjs', import.meta.url).pathname;

function fail(message) {
	throw new Error(message);
}

function parseArguments(values) {
	if (values.length !== 1) fail('Usage: install-cached-release.mjs <update-plan.json>');
	return resolve(values[0]);
}

function readPlan(planPath) {
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(planPath, 'utf8'));
	} catch {
		fail('Thingtime update plan is unreadable.');
	}
	if (!parsed || parsed.format !== 1 || !['install', 'install-separate', 'launch'].includes(parsed.action) || !Number.isSafeInteger(parsed.waitForPid) || parsed.waitForPid <= 1) {
		fail('Thingtime update plan is invalid.');
	}
	if (parsed.action === 'install-separate' && (typeof parsed.separateSlug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/u.test(parsed.separateSlug))) {
		fail('Thingtime update plan is invalid.');
	}
	if (typeof parsed.cacheRoot !== 'string' || typeof parsed.sourceApp !== 'string' || typeof parsed.targetDir !== 'string') fail('Thingtime update plan is invalid.');
	const cacheRoot = resolve(parsed.cacheRoot);
	const sourceApp = resolve(parsed.sourceApp);
	const targetDir = resolve(parsed.targetDir);
	// Development builds may rehearse automatic updates against a scratch
	// folder; the packaged app never writes this variable into a plan.
	const testTargetDir = process.env.THINGTIME_DESKTOP_AUTO_UPDATE_TEST_TARGET ? resolve(process.env.THINGTIME_DESKTOP_AUTO_UPDATE_TEST_TARGET) : null;
	const testTarget = Boolean(testTargetDir) && targetDir === testTargetDir;
	const resultPath = parsed.resultPath === undefined ? null : resolve(String(parsed.resultPath));
	if (
		!sourceApp.startsWith(`${cacheRoot}/bundles/`) ||
		!sourceApp.endsWith(`/${appName}`) ||
		(targetDir !== resolve(homedir(), 'Applications') && !testTarget) ||
		(resultPath && resultPath !== resolve(cacheRoot, 'auto-update-result.json')) ||
		(parsed.relaunch !== undefined && typeof parsed.relaunch !== 'boolean') ||
		(parsed.expectedTeam !== undefined && !/^[A-Z0-9]{10}$/u.test(String(parsed.expectedTeam))) ||
		!existsSync(sourceApp)
	) fail('Thingtime update source is invalid.');
	return {
		action: parsed.action,
		expectedTeam: parsed.expectedTeam || null,
		relaunch: parsed.relaunch !== false,
		resultPath,
		separateSlug: parsed.separateSlug,
		sourceApp,
		targetDir,
		testTarget,
		waitForPid: parsed.waitForPid
	};
}

function readTeam(appPath) {
	const result = spawnSync('/usr/bin/codesign', ['--display', '--verbose=2', appPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	return `${result.stdout || ''}\n${result.stderr || ''}`.match(/^TeamIdentifier=(\S+)$/mu)?.[1] || null;
}

// A rehearsal folder has no LaunchAgent and must never be registered with
// LaunchServices, where it could take over the real app or AutoFill provider.
const inertInstall = {
	registerCompanion: () => {},
	registerMetadata: () => {},
	serviceLifecycle: { snapshot: () => ({ registered: false }), start: () => {}, stop: () => {} }
};

function processExists(pid) {
	const result = spawnSync('/bin/kill', ['-0', String(pid)], { stdio: 'ignore' });
	return result.status === 0;
}

async function waitForExit(pid) {
	const deadline = Date.now() + 60_000;
	while (processExists(pid)) {
		if (Date.now() >= deadline) fail('Thingtime did not quit within one minute; the installed app was left unchanged.');
		await new Promise((resolveWait) => setTimeout(resolveWait, 250));
	}
}

export function verifyCachedReleaseSource(sourceApp, runner = spawnSync) {
	const result = runner(process.execPath, [verifyScript, '--mode', 'production', sourceApp], {
		encoding: 'utf8',
		env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
		stdio: ['ignore', 'pipe', 'pipe']
	});
	if (result.error || result.status !== 0) {
		fail('The cached Thingtime bundle did not pass Developer ID, notarization, and nested-code verification.');
	}
}

export async function executeCachedReleasePlan(plan, options = {}) {
	const waitForExitFn = options.waitForExit || waitForExit;
	const verifyApp = options.verifyApp || verifyCachedReleaseSource;
	const installApp = options.installApp || installLocalApp;
	const installSeparate = options.installSeparate || installSeparateApp;
	const openApp = options.openApp || ((appPath) => spawnSync('/usr/bin/open', ['-n', appPath], { stdio: 'ignore' }));
	const teamOf = options.readTeam || readTeam;

	await waitForExitFn(plan.waitForPid);
	// Verify again after the main process exits, immediately before use. This
	// closes the gap between the UI-side cache check and the detached handoff.
	verifyApp(plan.sourceApp);
	if (plan.expectedTeam && teamOf(plan.sourceApp) !== plan.expectedTeam) fail('The cached Thingtime bundle is signed by a different Developer ID team.');
	// installLocalApp refuses any bundle that is not a notarized main release.
	// A separate app updating itself replaces only its own slot.
	const targetApp = plan.action === 'install'
		? installApp({ sourceApp: plan.sourceApp, targetDir: plan.targetDir, signatureMode: 'production', ...(plan.testTarget ? inertInstall : {}) }).targetApp
		: plan.action === 'install-separate'
			? installSeparate({ sourceApp: plan.sourceApp, slug: plan.separateSlug, sourceLabel: 'release cache' }).app
			: plan.sourceApp;
	if (plan.relaunch === false) return targetApp;
	const opened = openApp(targetApp);
	if (opened.error || opened.status !== 0) fail('Thingtime was installed but could not be reopened automatically.');
	return targetApp;
}

async function main(values) {
	const planPath = parseArguments(values);
	let plan = null;
	try {
		plan = readPlan(planPath);
		await executeCachedReleasePlan(plan);
		if (plan.resultPath) writeResult(plan.resultPath, { ok: true });
	} catch (error) {
		if (plan?.resultPath) writeResult(plan.resultPath, { error: error instanceof Error ? error.message : String(error), ok: false });
		throw error;
	} finally {
		rmSync(planPath, { force: true });
	}
}

function writeResult(resultPath, result) {
	try {
		writeFileSync(resultPath, `${JSON.stringify({ ...result, finishedAt: new Date().toISOString() })}\n`, { encoding: 'utf8', mode: 0o600 });
	} catch {
		// The next launch then sees the installed version directly.
	}
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
	try {
		await main(process.argv.slice(2));
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}
