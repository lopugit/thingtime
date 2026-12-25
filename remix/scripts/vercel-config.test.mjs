import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prodCsp, devCsp } from './csp.mjs';
import { mediaWorkerCsp, draftPreviewCsp, platformRuntimeCsp } from './csp.mjs';
import { execFileSync } from 'node:child_process';
import { claudeRuntimeFunctions, packageClaudeOAuthArtifacts, verifyClaudeOAuthArtifacts } from './claude-oauth-artifacts.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const vercelConfig = JSON.parse(readFileSync(resolve(repositoryRoot, 'vercel.json'), 'utf8'));

test('live form event context stays opaque and cannot navigate or reach the account network', () => {
	const directives = Object.fromEntries(platformRuntimeCsp.split(';').map(part => {
		const [name, ...values] = part.trim().split(/\s+/); return [name, values];
	}));
	assert.deepEqual(directives.sandbox, ['allow-scripts', 'allow-forms']);
	assert.deepEqual(directives['form-action'], ["'none'"]);
	assert.deepEqual(directives['connect-src'], ['data:', 'blob:']);
	assert.deepEqual(directives['base-uri'], ["'none'"]);
});

test('emitted Web Platform routes prevent stale compiler reuse and keep document CSP scoped', async (t) => {
	const root = await fs.mkdtemp(join(tmpdir(), 'thingtime-platform-routes-'));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	const output = join(root, '.vercel/output');
	await fs.mkdir(join(output, 'functions/__server.func'), { recursive: true });
	await fs.writeFile(join(output, 'config.json'), JSON.stringify({ routes: [{ handle: 'filesystem' }, { src: '/(?:.*)', dest: '/__server' }] }));
	await fs.writeFile(join(output, 'functions/__server.func/.vc-config.json'), '{}');
	execFileSync(process.execPath, [join(repositoryRoot, 'remix/scripts/patch-vercel-output.mjs')], { cwd: root, stdio: 'pipe' });
	const { routes } = JSON.parse(await fs.readFile(join(output, 'config.json'), 'utf8'));
	const applicationHeaders = routes.find(route => route.src === '/(?:.*)' && route.continue === true);
	for (const hub of ['https://thingtime.com', 'https://dev.thingtime.com']) {
		assert(cspSources(applicationHeaders.headers['Content-Security-Policy'], 'connect-src').includes(hub), `Emitted application policy must allow the FedCM authority ${hub}`);
	}
	assert.ok(routes.indexOf(applicationHeaders) < routes.findIndex(route => route.handle === 'filesystem'));
	const credentialReview = routes.find(route => route.src && new RegExp(route.src).test('/credentials/import/') &&
		route.headers?.['X-Frame-Options'] === 'DENY');
	assert.equal(credentialReview?.continue, true);
	assert.deepEqual(cspSources(credentialReview.headers['Content-Security-Policy'], 'frame-ancestors'), ["'none'"]);
	assert.ok(routes.indexOf(credentialReview) > routes.indexOf(applicationHeaders));
	assert.ok(routes.indexOf(credentialReview) < routes.findIndex(route => route.handle === 'filesystem'));

	const media = routes.find(route => route.src === '^/assets/mediaWorker-[A-Za-z0-9_-]+\\.js$');
	assert.equal(media.headers['Content-Security-Policy'], mediaWorkerCsp);
	assert.equal(media.headers['Cross-Origin-Resource-Policy'], 'same-origin');
	assert.ok(routes.indexOf(media) < routes.findIndex(route => route.handle === 'filesystem'));
	assert.match(mediaWorkerCsp, /connect-src 'none'/);
	assert.match(mediaWorkerCsp, /worker-src 'none'/);
	assert.ok(!mediaWorkerCsp.includes("'unsafe-eval'"));
	assert.match(mediaWorkerCsp, /script-src 'self' 'wasm-unsafe-eval'/);
	assert.ok(!prodCsp.includes('wasm-unsafe-eval'));
	const draft = routes.find(route => route.src === '^/draft-preview(?:/.*)?$');
	assert.equal(draft.headers['Content-Security-Policy'], draftPreviewCsp);
	assert.equal(draft.headers['Cache-Control'], 'no-store');
	assert.ok(routes.indexOf(draft) < routes.findIndex(route => route.handle === 'filesystem'));
	assert.match(draftPreviewCsp, /sandbox allow-scripts allow-downloads/);
	assert.ok(!draftPreviewCsp.includes('allow-same-origin'));
	assert.match(draftPreviewCsp, /connect-src 'none'/);

	for (const extension of ['html', 'js']) {
		const matches = routes.filter(route => route.src === `^/platform/runtime\\.${extension}$`);
		assert.equal(matches.length, 1);
		assert.equal(matches[0].headers['Cache-Control'], 'no-store');
		assert.equal(matches[0].continue, true);
		assert.ok(routes.indexOf(matches[0]) < routes.findIndex(route => route.handle === 'filesystem'));
		assert.equal(matches[0].headers['Content-Security-Policy'], extension === 'html' ? platformRuntimeCsp : undefined);
	}
});

test('browser page loads take the static shell while unfurlers keep server-generated metadata', async (t) => {
	const { isBrowserOnlyRoute, isBrowserUserAgent } = await import('./app-shell-routing.mjs');
	const root = await fs.mkdtemp(join(tmpdir(), 'thingtime-shell-routes-'));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	const output = join(root, '.vercel/output');
	await fs.mkdir(join(output, 'functions/__server.func'), { recursive: true });
	await fs.writeFile(join(output, 'config.json'), JSON.stringify({ routes: [{ handle: 'filesystem' }, { src: '/api/(?:.*)', dest: '/api/[...]' }, { src: '/(?:.*)', dest: '/__server' }] }));
	await fs.writeFile(join(output, 'functions/__server.func/.vc-config.json'), '{}');
	execFileSync(process.execPath, [join(repositoryRoot, 'remix/scripts/patch-vercel-output.mjs')], { cwd: root, stdio: 'pipe' });
	const { routes } = JSON.parse(await fs.readFile(join(output, 'config.json'), 'utf8'));
	const at = (predicate) => routes.findIndex(predicate);
	const browserRoot = at(route => route.src === '^/$' && isBrowserOnlyRoute(route));
	const socialRoot = at(route => route.src === '^/$' && route.dest === '/__server');
	const browserShell = at(route => route.src === '^/(?:.*)$' && isBrowserOnlyRoute(route));
	const socialCard = at(route => route.src === '^/social-card$');
	const socialPages = at(route => route.src === '^/(?:.*)$' && route.dest === '/__server');
	const api = at(route => route.src === '/api/(?:.*)');
	assert.ok(browserRoot !== -1 && browserRoot < socialRoot, 'browser homepage loads must be matched before the social controller');
	assert.ok(browserShell > api && browserShell > socialCard && browserShell < socialPages, 'browser pages sit after API and card routes, before social pages');
	const agentDocs = at(route => route.dest === '/__server' && route.src?.includes('llms'));
	const filesystem = at(route => route.handle === 'filesystem');
	assert.ok(agentDocs !== -1 && agentDocs < filesystem && agentDocs < browserShell, 'agent docs reach Nitro before static files and every shell');
	const docs = new RegExp(routes[agentDocs].src);
	for (const path of ['/llms.txt', '/llms-full.txt', '/docs/builder.md', '/docs/builder/fast-lists.md', '/docs/template-schema.json']) assert.ok(docs.test(path), path);
	for (const path of ['/docs/builder', '/docs/builder/fast-lists', '/docs/builder/../x.md', '/llms.txt.bak']) assert.ok(!docs.test(path), path);
	const { STATIC_ASSET_PATH, STATIC_FOLDERS, isStaticAssetPath } = await import('./app-shell-routing.mjs');
	const publicFolders = (await fs.readdir(join(repositoryRoot, 'remix/public'), { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name);
	for (const folder of publicFolders) assert.ok(folder === 'assets' || STATIC_FOLDERS.split('|').includes(folder), `public/${folder} is listed in STATIC_FOLDERS`);
	const assetMiss = at(route => route.src === STATIC_ASSET_PATH);
	assert.ok(assetMiss > filesystem && assetMiss > api && assetMiss < browserShell && assetMiss < socialCard && assetMiss < socialPages, 'missing assets reach Nitro after static files and API, before every shell');
	assert.equal(routes[assetMiss].dest, '/__server');
	assert.equal(routes[assetMiss].headers['Cache-Control'], 'no-store', 'replaces the immutable /assets/ header on a miss');
	for (const path of ['/assets/index-AbC123.js', '/assets/logo-1a2b.svg', '/_vercel/insights/script.js', '/tt-boot.js', '/app.mjs', '/x.css', '/assets/index.js.map', '/vendor/lib.js', '/embed/missing.js', '/pdfjs/worker.mjs']) assert.ok(isStaticAssetPath(path), path);
	for (const path of ['/', '/things', '/settings', '/thing/abc', '/docs/template-schema.json', '/llms.txt', '/robots.txt', '/assetsx', '/notes.js/edit', '/profile/john.js', '/s/my.css', '/components/card.map', '/pages/app.mjs']) assert.ok(!isStaticAssetPath(path), path);
	for (const index of [browserRoot, browserShell]) {
		assert.equal(routes[index].dest, '/index.html');
		assert.equal(routes[index].headers['Cache-Control'], 'private, no-store, max-age=0, must-revalidate');
	}

	const browsers = [
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Thingtime/1.0 Chrome/142.0.0.0 Electron/39.0.0 Safari/537.36'
	];
	const unfurlers = [
		'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
		'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
		'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
		'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
		'WhatsApp/2.23.20.0',
		'TelegramBot (like TwitterBot)',
		'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
		'curl/8.7.1',
		'',
		undefined
	];
	for (const ua of browsers) assert.equal(isBrowserUserAgent(ua), true, `browser: ${ua}`);
	for (const ua of unfurlers) assert.equal(isBrowserUserAgent(ua), false, `unfurler: ${ua}`);
});

test('health checks for unknown targets end at the CDN, and every target the server knows gets through', async (t) => {
	const { KNOWN_STATUS_TARGET, unknownStatusTargetRoute } = await import('./status-target-routing.mjs');
	const root = await fs.mkdtemp(join(tmpdir(), 'thingtime-status-routes-'));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	const output = join(root, '.vercel/output');
	await fs.mkdir(join(output, 'functions/__server.func'), { recursive: true });
	await fs.writeFile(join(output, 'config.json'), JSON.stringify({ routes: [{ handle: 'filesystem' }, { src: '/api/(?:.*)', dest: '/api/[...]' }] }));
	await fs.writeFile(join(output, 'functions/__server.func/.vc-config.json'), '{}');
	execFileSync(process.execPath, [join(repositoryRoot, 'remix/scripts/patch-vercel-output.mjs')], { cwd: root, stdio: 'pipe' });
	const { routes } = JSON.parse(await fs.readFile(join(output, 'config.json'), 'utf8'));
	const refusal = routes.findIndex(route => JSON.stringify(route) === JSON.stringify(unknownStatusTargetRoute));
	assert.ok(refusal !== -1 && refusal < routes.findIndex(route => route.handle === 'filesystem'), 'refusals come before the API');

	const known = new RegExp(KNOWN_STATUS_TARGET);
	for (const target of ['', 'https://thingtime.com', 'https://dev.thingtime.com/', 'thingtime.com', 'https://master.previews.thingtime.com', 'https://thingtime-git-main-team.vercel.app', 'http://localhost:9999', 'http://127.0.0.1:10000', 'localhost:9999']) {
		assert.ok(known.test(target), target);
		assert.ok(known.test(encodeURIComponent(target)), `encoded ${target}`);
	}
	for (const target of ['http://localhost:22', 'http://127.0.0.1:27017', 'https://example.com', 'https://thingtime.com.example.com', 'https://notthingtime.com', 'http://10.0.0.1', 'x']) {
		assert.ok(!known.test(target), target);
	}
	const host = new RegExp(unknownStatusTargetRoute.has[0].value);
	for (const own of ['thingtime.com', 'dev.thingtime.com', 'thingtime-abc.vercel.app']) assert.ok(host.test(own), own);
	assert.ok(!host.test('my-fork.example'), 'a fork on its own domain keeps the server check');
});

test('Vercel cron path and schedule pairs are unique', () => {
	const crons = vercelConfig.crons ?? [];
	const cronKeys = crons.map(({ path, schedule }) => `${path}\u0000${schedule}`);

	assert.equal(new Set(cronKeys).size, cronKeys.length, 'vercel.json must not register the same cron path and schedule twice');
});

test('scheduled processing, cleanup, sync, and notification jobs are registered once', () => {
	assert.deepEqual(vercelConfig.crons, [
		{ path: '/api/v1/auth/invites/expire', schedule: '11 0 * * *' },
		{
			path: '/api/v1/lopu/recordings/run',
			schedule: '5 1 * * *'
		},
		{
			path: '/api/v1/attachments/cleanup',
			schedule: '17 2 * * *'
		},
		{
			path: '/api/v1/moderation/sweep',
			schedule: '29 3 * * *'
		},
		{
			path: '/api/v1/peers/sync',
			schedule: '5 4 * * *'
		},
		{
			path: '/api/v1/notifications/email/weekly-summary',
			schedule: '37 21 * * 0'
		},
		{ path: '/api/v1/ai/models/sync', schedule: '23 3 * * *' },
		{ path: '/api/v1/backups/run', schedule: '5 5 * * *' },
		{ path: '/api/v1/devices/observations/cleanup', schedule: '15 6 * * *' }
	]);
});

const cspSources = (csp, name) =>
	csp
		.split(';')
		.map((s) => s.trim())
		.find((s) => s.startsWith(name + ' '))
		.split(/\s+/)
		.slice(1);
test('FedCM can reach the built-in production and preview authorities without broadening other directives', () => {
	for (const policy of [prodCsp, devCsp]) {
		const connections = cspSources(policy, 'connect-src');
		for (const hub of ['https://thingtime.com', 'https://dev.thingtime.com']) {
			assert(connections.includes(hub), `Missing FedCM authority ${hub}`);
			for (const directive of ['script-src', 'frame-src', 'form-action']) assert(!cspSources(policy, directive).includes(hub));
		}
		for (const forbidden of ['*', 'https:', 'https://*.thingtime.com', 'https://*.vercel.app']) assert(!connections.includes(forbidden));
	}
});
test('native Maps can load under the deployed policy without broad script or eval exceptions', () => {
	const scripts = cspSources(prodCsp, 'script-src');
	assert.deepEqual(scripts, [
		"'self'",
		'https://cdn.jsdelivr.net',
		'https://va.vercel-scripts.com',
		'https://maps.googleapis.com',
		'https://maps.gstatic.com'
	]);
	for (const policy of [prodCsp, devCsp]) {
		assert(!cspSources(policy, 'script-src').includes("'unsafe-eval'"));
		for (const host of [
			'https://maps.googleapis.com',
			'https://mapsresources-pa.googleapis.com',
			'https://maps.gstatic.com',
			'https://csi.gstatic.com',
			'https://api.mapbox.com',
			'https://events.mapbox.com'
		])
			assert(cspSources(policy, 'connect-src').includes(host));
		assert(!cspSources(policy, 'script-src').includes('https://api.mapbox.com'));
		assert(cspSources(policy, 'worker-src').includes('blob:'));
	}
});

// Exercise the emitted function boundary, not just the packaging source text.

const runtimeReference = 'const runtime = "@anthropic-ai/claude-code/package.json";';
async function runtimeFixture(t, { arch = 'x64', includeStep = true } = {}) {
	const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'thingtime-claude-artifacts-test-')));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	const builder = join(root, 'builder');
	const functionsRoot = join(builder, '.vercel/output/functions');
	const source = join(builder, 'node_modules/@anthropic-ai');
	const nativeName = `claude-code-linux-${arch}`;
	const binary = Buffer.from('synthetic pinned native executable, no credentials or developer settings');
	const json = (path, value) => fs.writeFile(path, JSON.stringify(value));
	for (const name of ['claude-code', nativeName]) await fs.mkdir(join(source, name), { recursive: true });
	await json(join(builder, 'package.json'), {});
	await json(join(source, 'claude-code/package.json'), { name: '@anthropic-ai/claude-code', version: '1.2.3' });
	await json(join(source, nativeName, 'package.json'), { name: `@anthropic-ai/${nativeName}`, version: '1.2.3' });
	await fs.writeFile(join(source, nativeName, 'claude'), binary);
	const addFunction = async (name, sourceText = runtimeReference, config = {}) => {
		const path = join(functionsRoot, name);
		await fs.mkdir(path, { recursive: true });
		await json(join(path, '.vc-config.json'), { runtime: 'nodejs22.x', handler: 'index.js', maxDuration: 300, ...config });
		await fs.writeFile(join(path, 'index.js'), sourceText);
		return path;
	};
	const server = await addFunction('__server.func');
	const stepName = '.well-known/workflow/v1/step.func';
	const step = join(functionsRoot, stepName);
	if (includeStep) await addFunction(stepName, runtimeReference, { architecture: 'arm64', maxDuration: 'max', experimentalTriggers: [{ type: 'queue/v2beta', topic: 'fixture-step' }] });
	const flow = await addFunction('.well-known/workflow/v1/flow.func', 'export default () => {};', { architecture: 'arm64' });
	const webhook = await addFunction('.well-known/workflow/v1/webhook/[token].func', 'export default () => {};', { architecture: 'arm64' });
	await fs.symlink('__server.func', join(functionsRoot, 'index.func'));
	const options = { functionsRoot, resolveFrom: join(builder, 'package.json'), platform: 'linux', arch };
	return { root, source, server, step, stepName, flow, webhook, options, nativeName, binary, json, addFunction };
}

test('Claude runtime packages direct and nested Workflow function roots, deduplicates aliases and aligns CPU', async (t) => {
	const f = await runtimeFixture(t);
	const unrelatedConfigs = await Promise.all([f.flow, f.webhook].map(root => fs.readFile(join(root, '.vc-config.json'), 'utf8')));
	const packaged = await packageClaudeOAuthArtifacts(f.options);
	assert.deepEqual(packaged.map(item => item.function), ['__server.func', f.stepName]);
	for (const root of [f.server, f.step]) {
		const require = createRequire(join(root, 'index.js'));
		const wrapperPath = require.resolve('@anthropic-ai/claude-code/package.json');
		assert.equal(wrapperPath, join(root, 'node_modules/@anthropic-ai/claude-code/package.json'));
		const nativePath = createRequire(wrapperPath).resolve(`@anthropic-ai/${f.nativeName}/package.json`);
		const nativeRoot = dirname(nativePath);
		assert.deepEqual(gunzipSync(await fs.readFile(join(nativeRoot, 'claude.gz'))), f.binary);
		assert.deepEqual((await fs.readdir(nativeRoot)).sort(), ['claude.gz', 'package.json', 'runtime.json']);
		const config = JSON.parse(await fs.readFile(join(root, '.vc-config.json'), 'utf8'));
		assert.equal(config.architecture, 'x86_64');
		assert.equal(config.maxDuration, root === f.server ? 300 : 'max');
		if (root === f.step) assert.deepEqual(config.experimentalTriggers, [{ type: 'queue/v2beta', topic: 'fixture-step' }]);
	}
	for (const root of [f.flow, f.webhook]) await assert.rejects(fs.access(join(root, 'node_modules')));
	assert.deepEqual(await Promise.all([f.flow, f.webhook].map(root => fs.readFile(join(root, '.vc-config.json'), 'utf8'))), unrelatedConfigs);
	assert.equal(JSON.parse(await fs.readFile(join(f.flow, '.vc-config.json'), 'utf8')).architecture, 'arm64');
	// A repeated packaging pass replaces only its runtime, including stale raw
	// executables, while preserving other dependencies and generated settings.
	await fs.writeFile(join(f.step, 'node_modules/@anthropic-ai', f.nativeName, 'claude'), 'stale raw executable');
	await fs.mkdir(join(f.step, 'node_modules/unrelated'), { recursive: true });
	await fs.writeFile(join(f.step, 'node_modules/unrelated/keep'), 'keep');
	await packageClaudeOAuthArtifacts(f.options);
	assert.equal(await fs.readFile(join(f.step, 'node_modules/unrelated/keep'), 'utf8'), 'keep');
	await assert.rejects(fs.access(join(f.step, 'node_modules/@anthropic-ai', f.nativeName, 'claude')));
});

test('Claude verifier rejects original missing-Workflow packaging even when builder dependencies resolve', async (t) => {
	const f = await runtimeFixture(t, { includeStep: false });
	await packageClaudeOAuthArtifacts(f.options);
	await f.addFunction(f.stepName);
	// Node could resolve from the builder's parent node_modules, but Lambda
	// receives only this function directory. This must fail before deployment.
	const outside = createRequire(join(f.step, 'index.js')).resolve('@anthropic-ai/claude-code/package.json');
	assert.ok(outside.startsWith(f.source));
	await assert.rejects(verifyClaudeOAuthArtifacts(f.options), /escapes function root/);
});

test('Claude runtime retains arm64 and rejects an architecture changed after packaging', async (t) => {
	const f = await runtimeFixture(t, { arch: 'arm64' });
	await packageClaudeOAuthArtifacts(f.options);
	const path = join(f.step, '.vc-config.json');
	const config = JSON.parse(await fs.readFile(path, 'utf8'));
	assert.equal(config.architecture, 'arm64');
	await f.json(path, { ...config, architecture: 'x86_64' });
	await assert.rejects(verifyClaudeOAuthArtifacts(f.options), /architecture mismatch/);
});

test('Claude packaging refuses mismatched pinned native versions before copying', async (t) => {
	const f = await runtimeFixture(t);
	await f.json(join(f.source, f.nativeName, 'package.json'), { name: `@anthropic-ai/${f.nativeName}`, version: '9.9.9' });
	await assert.rejects(packageClaudeOAuthArtifacts(f.options), /version or platform mismatch/);
	await assert.rejects(fs.access(join(f.server, 'node_modules')));
});

test('Claude verifier detects corrupted bytes, manifest digest and declared size in the independent step', async (t) => {
	const f = await runtimeFixture(t);
	await packageClaudeOAuthArtifacts(f.options);
	const native = join(f.step, 'node_modules/@anthropic-ai', f.nativeName);
	const manifestPath = join(native, 'runtime.json');
	const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
	await f.json(manifestPath, { ...manifest, sha256: '0'.repeat(64) });
	await assert.rejects(verifyClaudeOAuthArtifacts(f.options), /integrity/);
	await f.json(manifestPath, { ...manifest, bytes: 1 });
	await assert.rejects(verifyClaudeOAuthArtifacts(f.options), /declared size/);
	await f.json(manifestPath, manifest);
	await fs.writeFile(join(native, 'claude.gz'), 'damaged');
	await assert.rejects(verifyClaudeOAuthArtifacts(f.options), /header|gzip|compression/);
});

test('Claude function size limit applies separately to the Workflow step', async (t) => {
	const f = await runtimeFixture(t);
	const packaged = await packageClaudeOAuthArtifacts(f.options);
	const limit = Math.max(...packaged.map(item => item.bytes)) + 100;
	await fs.writeFile(join(f.step, 'extra-asset'), Buffer.alloc(limit));
	await assert.rejects(verifyClaudeOAuthArtifacts({ ...f.options, maxFunctionBytes: limit }), /step\.func exceeds/);
});

test('Claude packaging rejects escaped function aliases and ignores non-function symlink cycles', async (t) => {
	const f = await runtimeFixture(t);
	await fs.symlink(f.options.functionsRoot, join(f.options.functionsRoot, 'cycle'));
	assert.equal((await claudeRuntimeFunctions(f.options.functionsRoot)).length, 2);
	const outside = join(f.root, 'outside.func');
	await fs.mkdir(outside);
	await fs.symlink(outside, join(f.options.functionsRoot, 'escaped.func'));
	await assert.rejects(packageClaudeOAuthArtifacts(f.options), /escapes function root/);
});

test('Claude packaging never writes through a function node_modules escape', async (t) => {
	const f = await runtimeFixture(t);
	const outside = join(f.root, 'external-dependencies');
	await fs.mkdir(outside);
	await fs.writeFile(join(outside, 'sentinel'), 'untouched');
	await fs.symlink(outside, join(f.step, 'node_modules'));
	await assert.rejects(packageClaudeOAuthArtifacts(f.options), /escapes function root/);
	assert.deepEqual(await fs.readdir(outside), ['sentinel']);
});

test('Claude discovery finds a runtime reference in an emitted chunk and rejects escaped handlers', async (t) => {
	const f = await runtimeFixture(t);
	await fs.writeFile(join(f.step, 'index.js'), 'require("./chunks/provider.js")');
	await fs.mkdir(join(f.step, 'chunks'));
	await fs.writeFile(join(f.step, 'chunks/provider.js'), runtimeReference);
	assert.equal((await packageClaudeOAuthArtifacts(f.options)).length, 2);
	await f.json(join(f.step, '.vc-config.json'), { runtime: 'nodejs22.x', handler: '../../../../../__server.func/index.js' });
	await assert.rejects(claudeRuntimeFunctions(f.options.functionsRoot));
});

test('mail connector is the only HTTP loopback destination in the application CSP', async () => {
  const { prodCsp, devCsp } = await import('./csp.mjs');
  for (const policy of [prodCsp, devCsp]) {
    assert.deepEqual(cspSources(policy, 'connect-src').filter((source) => source.startsWith('http:')), ['http://127.0.0.1:17879']);
    assert(!cspSources(policy, 'script-src').includes('http://127.0.0.1:17879'));
  }
});
