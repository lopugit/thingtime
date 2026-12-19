'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const helperPromise = import('../scripts/install-cached-release.mjs');

test('detached cached launch waits, verifies again, then reopens the cached app', async () => {
	const { executeCachedReleasePlan } = await helperPromise;
	const events = [];
	const sourceApp = '/private/tmp/Thingtime.app';
	const targetApp = await executeCachedReleasePlan(
		{ action: 'launch', sourceApp, targetDir: '/Users/test/Applications', waitForPid: 4321 },
		{
			waitForExit: async (pid) => events.push(['wait', pid]),
			verifyApp: (appPath) => events.push(['verify', appPath]),
			openApp: (appPath) => {
				events.push(['open', appPath]);
				return { status: 0 };
			}
		}
	);

	assert.equal(targetApp, sourceApp);
	assert.deepEqual(events, [
		['wait', 4321],
		['verify', sourceApp],
		['open', sourceApp]
	]);
});

test('a failed detached verification blocks the launch', async () => {
	const { executeCachedReleasePlan } = await helperPromise;
	let opened = false;
	await assert.rejects(
		() => executeCachedReleasePlan(
			{ action: 'launch', sourceApp: '/private/tmp/Thingtime.app', targetDir: '/Users/test/Applications', waitForPid: 4321 },
			{
				waitForExit: async () => {},
				verifyApp: () => { throw new Error('tampered cache'); },
				openApp: () => {
					opened = true;
					return { status: 0 };
				}
			}
		),
		/tampered cache/u
	);
	assert.equal(opened, false);
});

test('detached cache verification always invokes the production verifier', async () => {
	const { verifyCachedReleaseSource } = await helperPromise;
	let invocation;
	verifyCachedReleaseSource('/private/tmp/Thingtime.app', (command, args, options) => {
		invocation = { command, args, options };
		return { status: 0 };
	});

	assert.equal(invocation.command, process.execPath);
	assert.match(invocation.args[0], new RegExp(`verify-signed-app\\.mjs$`, 'u'));
	assert.deepEqual(invocation.args.slice(1), ['--mode', 'production', '/private/tmp/Thingtime.app']);
	assert.equal(invocation.options.env.ELECTRON_RUN_AS_NODE, '1');
});

test('a cached non-main release installs only into its own separate app slot', async () => {
	const { executeCachedReleasePlan } = await helperPromise;
	const events = [];
	const sourceApp = '/private/tmp/Thingtime.app';
	const targetApp = await executeCachedReleasePlan(
		{ action: 'install-separate', separateSlug: 'pr-1639', sourceApp, targetDir: '/Users/test/Applications', waitForPid: 4321 },
		{
			waitForExit: async () => {},
			verifyApp: () => {},
			installApp: () => { throw new Error('the stable app must not be replaced'); },
			installSeparate: (options) => {
				events.push(options);
				return { app: '/Users/test/Applications/Thingtime (pr-1639).app' };
			},
			openApp: (appPath) => {
				events.push(['open', appPath]);
				return { status: 0 };
			}
		}
	);
	assert.equal(targetApp, '/Users/test/Applications/Thingtime (pr-1639).app');
	assert.deepEqual(events, [
		{ sourceApp, slug: 'pr-1639', sourceLabel: 'release cache' },
		['open', '/Users/test/Applications/Thingtime (pr-1639).app']
	]);
});

test('an automatic update installs without reopening and refuses a bundle from another team', async () => {
	const { executeCachedReleasePlan } = await helperPromise;
	const plan = { action: 'install', expectedTeam: 'TEAM123456', relaunch: false, sourceApp: '/private/tmp/Thingtime.app', targetDir: '/Users/test/Applications', testTarget: false, waitForPid: 4321 };
	let installOptions;
	let opened = false;
	const options = {
		waitForExit: async () => {},
		verifyApp: () => {},
		installApp: (request) => {
			installOptions = request;
			return { targetApp: '/Users/test/Applications/Thingtime.app' };
		},
		openApp: () => {
			opened = true;
			return { status: 0 };
		}
	};
	assert.equal(await executeCachedReleasePlan(plan, { ...options, readTeam: () => 'TEAM123456' }), '/Users/test/Applications/Thingtime.app');
	assert.equal(opened, false);
	assert.equal(installOptions.signatureMode, 'production');
	assert.equal(installOptions.serviceLifecycle, undefined, 'the real install manages Thingtime Node normally');

	installOptions = null;
	await assert.rejects(() => executeCachedReleasePlan(plan, { ...options, readTeam: () => 'OTHERTEAM1' }), /different Developer ID team/u);
	assert.equal(installOptions, null);
});

test('a rehearsal install never touches the LaunchAgent or LaunchServices', async () => {
	const { executeCachedReleasePlan } = await helperPromise;
	let installOptions;
	await executeCachedReleasePlan(
		{ action: 'install', relaunch: false, sourceApp: '/private/tmp/Thingtime.app', targetDir: '/private/tmp/rehearsal', testTarget: true, waitForPid: 4321 },
		{
			waitForExit: async () => {},
			verifyApp: () => {},
			installApp: (request) => {
				installOptions = request;
				return { targetApp: '/private/tmp/rehearsal/Thingtime.app' };
			}
		}
	);
	assert.deepEqual(installOptions.serviceLifecycle.snapshot(), { registered: false });
	assert.equal(typeof installOptions.registerMetadata, 'function');
	assert.equal(typeof installOptions.registerCompanion, 'function');
});
