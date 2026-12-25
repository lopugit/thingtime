/** Isolated real Builder runtime with synthetic account and API replies.
 * Run from remix/: node scripts/webpage-activation.browser.mjs <private screenshot directory>
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { ports } = require('./worktree-ports.cjs').resolveDevContext();
const root = fileURLToPath(new URL('../', import.meta.url));
const screenshots = resolve(process.argv[2] ?? '/tmp/thingtime-webpage-activation');
const origin = 'http://127.0.0.1:' + ports.web;
const { chromium } = await import(process.env.TT_PLAYWRIGHT_MODULE || 'playwright');
const html = `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body { margin:0; font:16px system-ui; } #root button { padding: 8px 12px; min-height:44px; }</style>
<div id="root"></div><script type="module" src="/scripts/webpage-activation.browser.fixture.tsx"></script></html>`;
const vite = await createServer({
	root, configFile: false, envDir: false, publicDir: false,
	resolve: { alias: { '~': join(root, 'app') } },
	server: { host: '127.0.0.1', port: ports.web, strictPort: true, hmr: false },
	plugins: [{ name: 'webpage-activation-fixture', configureServer(server) {
		server.middlewares.use(async (request, response, next) => {
			if (!request.url?.startsWith('/p/fixture-activation') && !request.url?.startsWith('/builder')) return next();
			try {
				const markup = await server.transformIndexHtml(request.url, html);
				response.setHeader('content-type', 'text/html');
				response.end(markup);
			} catch (error) { next(error); }
		});
	} }]
});

let browser;
try {
	await vite.listen();
	await mkdir(screenshots, { recursive: true, mode: 0o700 });
	browser = await chromium.launch({ chromiumSandbox: true, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });
	for (const [mode, viewport] of Object.entries({ desktop: { width: 1280, height: 840 }, mobile: { width: 390, height: 844 } })) {
		const context = await browser.newContext({ viewport, isMobile: mode === 'mobile', hasTouch: mode === 'mobile' });
		try { await exercise(context, mode); } finally { await context.close(); }
	}
	await exerciseReads();
} finally {
	await browser?.close();
	await vite.close();
}

async function exercise(context, mode) {
	const page = await context.newPage();
	page.setDefaultTimeout(15000);
	const errors = [];
	page.on('pageerror', error => errors.push(error.message));
	page.on('console', message => { if (message.type() === 'error' && message.text().includes('Error handled by React Router')) errors.push(message.text()); });
	const records = new Set();
	const requests = [];
	let preference = true, failNext = false, blockNext;
	const pagePath = origin + '/p/fixture-activation';
	await page.route(origin + '/.well-known/thingtime-capabilities.json', route => route.fulfill({ json: {
		schemaVersion: 1, origin, features: { 'api.webpages-resolve': { version: '1.99.0' }, 'api.actions-run': { version: '1.99.0' }, 'api.mongodb-endpoint': { version: '1.1.0' } }
	} }));
	await page.route(origin + '/api/v1/actions/run', async route => {
		const body = route.request().postDataJSON();
		assert.equal(body.source, 'activation');
		assert.equal(body.action, 'fixture-ensure');
		assert.equal(body.activationPageId, 'fixture-activation');
		assert.equal(body.activationPageRevision, '2026-11-08T11:55:00.000Z');
		assert.equal(body.inputs, undefined);
		assert.equal(route.request().headers()['x-thingtime-expected-actor'], 'fixture-owner');
		assert.equal(route.request().headers()['x-thingtime-expected-data-plane'], 'home');
		requests.push(body.activationOnceKey);
		const key = body.activationOnceKey;
		if (blockNext) {
			const blocked = blockNext;
			blockNext = null;
			await blocked;
		}
		if (failNext) {
			failNext = false;
			return route.fulfill({ status: 503, json: { ok: false, error: 'Synthetic temporarily unavailable' } });
		}
		if (!preference) return route.fulfill({ json: { ok: true, status: 'ok', result: {} } });
		records.add(key);
		return route.fulfill({ json: { ok: true, status: 'ok', result: { record: { id: 'daily-' + key } } } });
	});
	await page.clock.install({ time: new Date('2026-11-08T12:58:30Z') });
	await page.goto(pagePath);
	try { await page.getByText('Selection: daily-2026-11-08', { exact: true }).waitFor(); }
	catch (error) {
		throw new Error(JSON.stringify({ requests, errors, content: (await page.locator('body').innerText()).slice(0, 600) }), { cause: error });
	}
	assert.deepEqual(requests, ['2026-11-08']);
	await page.getByRole('button', { name: 'Refresh displayed data' }).click();
	await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
	assert.equal(requests.length, 1);
	await page.clock.fastForward(120000);
	await page.getByText('Selection: daily-2026-11-09', { exact: true }).waitFor();
	assert.deepEqual(requests, ['2026-11-08', '2026-11-09']);
	await page.getByText('End of the workspace', { exact: true }).scrollIntoViewIfNeeded();
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
	await page.screenshot({ path: join(screenshots, mode + '-daily-open.png'), fullPage: true });
	await page.reload();
	await page.getByText('Selection: daily-2026-11-09', { exact: true }).waitFor();
	assert.equal(records.size, 2, 'a repeat opening uses the same civil key');

	let release;
	blockNext = new Promise(resolveBlock => { release = resolveBlock; });
	await page.reload();
	await page.getByRole('status', { name: 'Preparing this page' }).waitFor();
	await page.getByRole('button', { name: 'Choose different record' }).click();
	await page.getByText('Selection: manual', { exact: true }).waitFor();
	release();
	await page.getByRole('status', { name: 'Preparing this page' }).waitFor({ state: 'hidden' });
	await page.getByText('Selection: manual', { exact: true }).waitFor();

	await page.goto(pagePath + '?selectedId=linked');
	await page.getByRole('status', { name: 'Preparing this page' }).waitFor({ state: 'hidden' });
	await page.getByText('Selection: linked', { exact: true }).waitFor();
	const beforeInert = requests.length;
	for (const url of [pagePath + '?unconfigured=1', pagePath + '?shared=1', pagePath + '?branch=1', origin + '/builder?mode=builder']) {
		await page.goto(url);
		await page.getByRole('heading', { name: 'Daily workspace' }).waitFor();
		await page.clock.runFor(150);
	}
	assert.equal(requests.length, beforeInert, 'preview, shared, branch and unconfigured pages are inert');

	preference = false;
	await page.goto(pagePath);
	await page.getByRole('heading', { name: 'Daily workspace' }).waitFor();
	await page.getByRole('status', { name: 'Preparing this page' }).waitFor({ state: 'hidden' });
	assert.equal(await page.getByText('Selection: daily-2026-11-09', { exact: true }).count(), 0, 'opt-out Action returns no selection');

	preference = true;
	failNext = true;
	await page.reload();
	await page.getByText('Couldn’t run the page setup.', { exact: true }).waitFor();
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
	await page.screenshot({ path: join(screenshots, mode + '-activation-retry.png') });
	const attempts = requests.length;
	await page.getByRole('button', { name: 'Retry' }).click();
	await page.getByText('Selection: daily-2026-11-09', { exact: true }).waitFor();
	assert.equal(requests.length, attempts + 1);
	assert.equal(requests.at(-1), requests.at(-2), 'explicit retry uses the same civil key');
	assert.deepEqual(errors, []);
	console.log(mode + ': live startup, civil rollover, refresh, manual/deep-link selection, inert modes, opt-out and retry');
}

/** What a first load reads. Counts are requests, so a shared load counts once. */
async function exerciseReads() {
	const readOnly = [{ step: '1', op: 'things.search', ms: 1 }, { step: '2', op: 'return', ms: 0 }];
	const wrote = [{ step: '1', op: 'things.ensure', ms: 1, target: 'daily' }, { step: '2', op: 'return', ms: 0 }];
	const answer = { ok: true, status: 'ok', result: { record: { id: 'daily' } }, trace: readOnly };
	const pagePath = origin + '/p/fixture-activation?reads=three';
	const results = [];
	const check = async (name, run) => {
		try { await run(); results.push(name); console.log('reads: ' + name); }
		catch (error) { process.exitCode = 1; console.error('FAILED ' + name + ': ' + error.message); }
	};
	const open = async (url, { reply = answer, status = 200, viewport = { width: 1280, height: 840 }, timeoutMs, hold = true, context } = {}) => {
		const own = context ?? await browser.newContext({ viewport });
		const page = await own.newPage();
		page.setDefaultTimeout(15000);
		if (timeoutMs) await page.addInitScript(ms => {
			const real = AbortSignal.timeout.bind(AbortSignal);
			AbortSignal.timeout = asked => real(asked > 60_000 ? ms : asked);
		}, timeoutMs);
		const log = [], bodies = [];
		let release = () => {};
		const held = hold ? new Promise(done => { release = done; }) : Promise.resolve();
		const state = { reply, status };
		await page.route(origin + '/.well-known/thingtime-capabilities.json', route => route.fulfill({ json: {
			schemaVersion: 1, origin, features: { 'api.webpages-resolve': { version: '1.99.0' }, 'api.actions-run': { version: '1.99.0' }, 'api.mongodb-endpoint': { version: '1.1.0' } }
		} }));
		await page.route(origin + '/api/v1/actions/run', async route => {
			const body = route.request().postDataJSON();
			if (body.source === 'activation') {
				log.push('activation');
				await held;
				log.push('activated');
				const next = typeof state.reply === 'function' ? state.reply(body) : state;
				return route.fulfill({ status: next.status ?? 200, json: next.reply }).catch(() => {});
			}
			bodies.push(route.request().postData());
			log.push(body.action + (body.inputs?.id !== undefined || body.inputs?.parent !== undefined ? ':' + (body.inputs.id ?? body.inputs.parent) : ''));
			const name = body.action === 'read-selected' ? body.inputs.id || 'nothing' : body.action;
			await route.fulfill({ json: { ok: true, status: 'ok', result: { name, items: body.inputs?.parent ? [{ id: 'one', name: body.inputs.parent }] : [] } } });
		});
		await page.goto(url);
		await page.getByRole('heading', { name: 'Daily workspace' }).waitFor();
		const settle = () => page.waitForTimeout(400);
		return { page, log, bodies, state, release, settle, context: own, reads: () => log.filter(entry => !entry.startsWith('activat')), close: () => own.close() };
	};
	const status = page => page.getByRole('status', { name: 'Preparing this page' });

	await check('an activation that only reads: three sources read once', async () => {
		const run = await open(pagePath);
		await status(run.page).waitFor();
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today']);
		await run.page.screenshot({ path: join(screenshots, 'reads-waiting-1280.png') });
		run.release();
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today', 'read-selected:daily']);
		assert.ok(run.log.indexOf('read-selected:daily') > run.log.indexOf('activated'));
		await run.close();
	});
	await check('a browser activation whose requests only read: three sources read once', async () => {
		const run = await open(pagePath, { reply: { ...answer, trace: [{ step: 'pick:1', op: 'http.request', ms: 1, status: 'ok', reads: true }, { step: 'pick:2', op: 'return', ms: 0, status: 'ok' }] }, hold: false });
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today', 'read-selected:daily']);
		await run.close();
	});
	await check('a list and a bound Component wait, without an empty list; the last content stays on the next visit', async () => {
		const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
		const url = origin + '/p/fixture-activation?reads=list';
		const first = await open(url, { context });
		await status(first.page).waitFor();
		await first.settle();
		assert.equal(await first.page.getByText('No entries', { exact: true }).count(), 0);
		assert.equal(await first.page.getByRole('status').filter({ visible: true }).count(), 1);
		await first.page.screenshot({ path: join(screenshots, 'reads-waiting-first-360.png') });
		first.release();
		await first.page.getByText('Entry daily', { exact: true }).waitFor();
		await first.page.getByText('Bound: daily', { exact: true }).waitFor();
		await first.settle();
		assert.deepEqual(first.reads().sort(), ['list-entries:daily', 'list-other', 'list-today', 'read-selected:daily']);
		const again = await open(url, { context });
		await status(again.page).waitFor();
		await again.settle();
		assert.equal(await again.page.getByText('Entry daily', { exact: true }).count(), 1);
		assert.equal(await again.page.getByText('Bound: daily', { exact: true }).count(), 1);
		assert.equal(await again.page.getByRole('status').filter({ visible: true }).count(), 1);
		assert.equal(await again.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
		await again.page.screenshot({ path: join(screenshots, 'reads-waiting-again-360.png') });
		again.state.reply = { ...answer, result: {} };
		again.release();
		await again.page.getByText('No entries', { exact: true }).waitFor();
		await again.settle();
		assert.equal(await again.page.getByText('Entry daily', { exact: true }).count(), 0, 'content of a key that was not set leaves');
		assert.equal(await again.page.getByText('Bound: daily', { exact: true }).count(), 0);
		await context.close();
	});
	await check('an activation that wrote, or cannot be shown not to have: every source is read again', async () => {
		for (const trace of [wrote, undefined, [{ step: '1', op: 'http.request', ms: 1 }], Array.from({ length: 60 }, () => readOnly[0])]) {
			const run = await open(pagePath, { reply: { ...answer, trace } });
			await run.settle();
			run.release();
			await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
			await run.settle();
			assert.deepEqual(run.reads().sort(), ['list-other', 'list-other', 'list-today', 'list-today', 'read-selected:daily']);
			await run.close();
		}
	});
	await check('an activation that ensures: read again when the Thing is new to this browser, once when it was known before the page opened', async () => {
		const context = await browser.newContext(), other = await browser.newContext();
		const ensured = target => ({ ...answer, trace: [{ ...wrote[0], target }, wrote[1]] });
		const open3 = async (target, own = context) => {
			const run = await open(pagePath, { context: own, reply: ensured(target) });
			await run.settle();
			return { ...run, end: async () => {
				run.release();
				await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
				await run.settle();
				return run.reads().length;
			} };
		};
		const once = 3, again = 5;
		assert.equal(await (await open3('today')).end(), again, 'first opening');
		// Two tabs opened before either knows the new Thing: the second must not trust the first.
		const [one, two] = [await open3('tomorrow'), await open3('tomorrow')];
		assert.deepEqual([await one.end(), await two.end()], [again, again], 'made while the tabs were open');
		assert.equal(await (await open3('tomorrow')).end(), once, 'known before the page opened');
		assert.equal(await (await open3('made-again')).end(), again, 'deleted and made again');
		assert.equal(await (await open3('made-again', other)).end(), again, 'another browser');
		assert.equal(await (await open3('made-again')).end(), once);
		await context.close(); await other.close();
	});
	await check('readAfter names the sources that follow a writing activation', async () => {
		const run = await open(pagePath + '&readAfter=list-today', { reply: { ...answer, trace: wrote } });
		await run.settle();
		assert.deepEqual(run.reads(), ['list-other']);
		run.release();
		await run.page.getByText('Today: list-today', { exact: true }).waitFor();
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today', 'read-selected:daily']);
		await run.close();
	});
	await check('a failed activation: the page draws, and Retry reads every source again', async () => {
		const run = await open(pagePath, { status: 503, reply: { ok: false, error: 'Synthetic failure' } });
		run.release();
		await run.page.getByText('Couldn’t run the page setup.', { exact: true }).waitFor();
		await run.page.getByText('Selected: nothing (ok)', { exact: true }).waitFor();
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today', 'read-selected:']);
		Object.assign(run.state, { status: 200, reply: answer });
		await run.page.getByRole('button', { name: 'Retry' }).click();
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		await run.settle();
		assert.equal(run.reads().length, 6);
		assert.equal(run.log.filter(entry => entry === 'activation').length, 2);
		await run.close();
	});
	await check('a timeout ends the wait', async () => {
		const run = await open(pagePath, { timeoutMs: 1500 });
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today']);
		await run.page.getByText('Selected: nothing (ok)', { exact: true }).waitFor();
		await run.page.getByText('Couldn’t run the page setup.', { exact: true }).waitFor();
		run.release();
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today', 'read-selected:']);
		await run.close();
	});
	await check('a key that the person chose: no wait and no second read', async () => {
		const run = await open(pagePath + '&selectedId=chosen');
		await run.page.getByText('Selected: chosen (ok)', { exact: true }).waitFor();
		assert.equal(run.log.includes('activated'), false);
		run.release();
		await status(run.page).waitFor({ state: 'hidden' });
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today', 'read-selected:chosen']);
		await run.close();
	});
	await check('a key that the person picks while a source waits ends that wait', async () => {
		const run = await open(pagePath);
		await run.settle();
		assert.deepEqual(run.reads().sort(), ['list-other', 'list-today']);
		await run.page.getByRole('button', { name: 'Choose different record' }).click();
		await run.page.getByText('Selected: manual (ok)', { exact: true }).waitFor();
		assert.equal(run.log.includes('activated'), false);
		run.release();
		await status(run.page).waitFor({ state: 'hidden' });
		await run.settle();
		assert.deepEqual(run.reads().filter(entry => entry.startsWith('read-selected')), ['read-selected:manual']);
		await run.close();
	});
	await check('an activation that sets no key', async () => {
		for (const [url, reply, count] of [
			[pagePath + '&keyless=1', { ...answer, trace: readOnly }, 3],
			[pagePath + '&keyless=1', { ...answer, trace: wrote }, 6],
			[pagePath, { ...answer, result: {} }, 3]
		]) {
			const run = await open(url, { reply });
			run.release();
			await run.page.getByText('Selected: nothing (ok)', { exact: true }).waitFor();
			await status(run.page).waitFor({ state: 'hidden' });
			await run.settle();
			assert.equal(run.reads().length, count, JSON.stringify(run.log));
			await run.close();
		}
	});
	await check('a page opened in a hidden tab reads at once, and everything again when it is shown', async () => {
		const context = await browser.newContext();
		await context.addInitScript(() => {
			window.hiddenTab = true;
			Object.defineProperty(document, 'visibilityState', { get: () => window.hiddenTab ? 'hidden' : 'visible' });
		});
		const run = await open(pagePath, { context, hold: false });
		await run.page.getByText('Selected: nothing (ok)', { exact: true }).waitFor();
		assert.equal(run.log.includes('activation'), false);
		await run.page.evaluate(() => { window.hiddenTab = false; document.dispatchEvent(new Event('visibilitychange')); });
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		await run.settle();
		assert.equal(run.reads().length, 6);
		await run.close();
	});
	await check('a changed schedule: refused once, then armed again with the new revision', async () => {
		const revisions = [];
		const run = await open(pagePath + '&schedule=1', { hold: false, reply: body => {
			revisions.push(body.activationScheduleRevision);
			return body.activationScheduleRevision === 'schedule-0'
				? { status: 409, reply: { ok: false, error: 'Changed', reason: 'activation-schedule-changed' } } : { reply: answer };
		} });
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		await run.settle();
		assert.deepEqual(revisions, ['schedule-0', 'schedule-1']);
		assert.equal(run.reads().filter(entry => entry === 'read-selected:daily').length, 1);
		await run.close();
	});
	// The page itself was saved somewhere else after this tab read it.
	const savedAt = count => `2026-11-08T11:5${count}:00.000Z`;
	const savedPage = async ({ answers, reads = () => ({}), viewport = { width: 1280, height: 840 }, shot, edit = false, hold = false, path = '/p/fixture-activation?saved=1' }) => {
		const context = await browser.newContext({ viewport });
		await context.addInitScript(() => {
			window.errorSeen = false;
			new MutationObserver(() => { if (document.body?.innerText.includes('Couldn’t run the page setup.')) window.errorSeen = true; })
				.observe(document, { childList: true, subtree: true, characterData: true });
		});
		const page = await context.newPage(), revisions = [];
		page.setDefaultTimeout(15000);
		let count = 0, release = () => {};
		const held = hold ? new Promise(done => { release = done; }) : Promise.resolve();
		await page.route(origin + '/.well-known/thingtime-capabilities.json', route => route.fulfill({ json: {
			schemaVersion: 1, origin, features: { 'api.webpages-resolve': { version: '1.99.0' }, 'api.actions-run': { version: '1.99.0' }, 'api.mongodb-endpoint': { version: '1.1.0' } }
		} }));
		await page.route(origin + '/api/v1/webpages/resolve?*', async route => {
			// React's strict mode opens the page twice; reads count from the first run.
			const at = revisions.length ? ++count : 0, { status = 200, updatedAt = savedAt(at) } = reads(at);
			if (at) await held;
			return route.fulfill({ status, json: status !== 200 ? { ok: false, error: 'Synthetic failure' } : { ok: true, source: 'user', components: [], page: {
				id: 'fixture-activation', thingtime: ['webpage'], author: { id: 'fixture-owner' }, updatedAt, ...(path.includes('named') ? { urlName: 'daily' } : {}), acl: ['tt:user'],
				crystal: { name: 'Daily workspace',
					activationAction: { action: 'fixture-ensure', cadence: 'day', timeZone: 'Australia/Melbourne', dayInput: 'day', queryResult: { selectedId: 'record.id' } },
					blocks: [
						{ id: 'title', type: 'element', tag: 'h1', text: 'Daily workspace' },
						{ id: 'selected', type: 'element', tag: 'p', text: 'Selected: {result.name} ({state})', source: { action: 'read-selected', inputs: { id: '{query.selectedId}' } } }
					] }
			} } }).catch(() => {});
		});
		await page.route(origin + '/api/v1/actions/run', async route => {
			const body = route.request().postDataJSON();
			if (body.source !== 'activation') return route.fulfill({ json: { ok: true, status: 'ok', result: { name: body.inputs?.id || 'nothing' } } });
			if (edit && !revisions.length) await page.evaluate(() => window.editDraft());
			revisions.push(body.activationPageRevision);
			const next = answers[Math.min(revisions.length, answers.length) - 1];
			return route.fulfill({ status: next.status ?? 200, json: next.reply }).catch(() => {});
		});
		await page.goto(origin + path);
		await page.getByRole('heading', { name: 'Daily workspace' }).waitFor();
		const settled = async () => {
			await page.getByText(/^Selected: (daily|nothing) \(ok\)$/).waitFor();
			await status(page).waitFor({ state: 'hidden' });
			await page.waitForTimeout(400);
			if (shot) await page.screenshot({ path: join(screenshots, shot) });
		};
		if (!hold) await settled();
		return { page, revisions, release, settled, pageReads: () => count, errorSeen: () => page.evaluate(() => window.errorSeen),
			error: page.getByText('Couldn’t run the page setup.', { exact: true }), close: () => context.close() };
	};
	const changed = { status: 409, reply: { ok: false, error: 'The saved page changed.', reason: 'activation-page-changed' } }, done = { reply: answer };
	for (const [width, height] of [[1280, 840], [360, 780]]) await check(`a page saved elsewhere, ${width}: one quiet page read, then one run`, async () => {
		const run = await savedPage({ answers: [changed, done], viewport: { width, height }, shot: `page-changed-${width}.png` });
		assert.deepEqual([run.revisions, run.pageReads(), await run.errorSeen()], [[savedAt(0), savedAt(1)], 1, false]);
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		assert.equal(await run.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
		await run.close();
	});
	await check('a page saved elsewhere: the one quiet status stays while the page is read', async () => {
		const run = await savedPage({ answers: [changed, done], hold: true });
		await run.page.waitForTimeout(800);
		assert.equal(run.pageReads(), 1);
		assert.equal(await run.page.getByRole('status').filter({ visible: true }).count(), 1);
		await status(run.page).waitFor();
		run.release();
		await run.settled();
		assert.equal(await run.errorSeen(), false);
		await run.close();
	});
	await check('a page saved elsewhere twice: two runs, then the error, and Retry reads the page', async () => {
		const run = await savedPage({ answers: [changed, changed, changed, done] });
		await run.error.waitFor();
		assert.deepEqual([run.revisions, run.pageReads()], [[savedAt(0), savedAt(1)], 1]);
		await run.page.getByRole('button', { name: 'Retry' }).click();
		await run.page.getByText('Selected: daily (ok)', { exact: true }).waitFor();
		await run.settled();
		assert.deepEqual([run.revisions, run.pageReads(), await run.error.count()], [[savedAt(0), savedAt(1), savedAt(1), savedAt(2)], 2, 0]);
		await run.close();
	});
	for (const [name, options, reads] of [
		['the page read fails', { answers: [changed], reads: at => (at ? { status: 503 } : {}) }, 1],
		['the page read has the same revision', { answers: [changed], reads: () => ({ updatedAt: savedAt(0) }) }, 1],
		['unsaved edits', { answers: [changed], edit: true }, 1],
		['a 409 without the reason', { answers: [{ status: 409, reply: { ok: false, error: 'The activation date changed. Reopen the page.' } }] }, 0],
		['a run that stopped half way', { answers: [{ reply: { ok: true, status: 'error', error: 'The saved page activation changed before the Action finished' } }] }, 0]
	]) await check(`${name}: one run, and the error stays`, async () => {
		const run = await savedPage(options);
		await run.error.waitFor();
		assert.deepEqual([run.revisions, run.pageReads()], [[savedAt(0)], reads]);
		assert.equal(await run.page.getByText('Not saved yet', { exact: true }).count(), options.edit ? 1 : 0);
		await run.close();
	});
	// The Builder keeps one opening over a new revision, so the page read itself starts the new run.
	for (const mode of ['edit', 'view']) for (const [name, options, revisions, fails] of [
		['one quiet page read, then one run', { answers: [changed, done] }, [savedAt(0), savedAt(1)], false],
		['changed twice: two runs, then the error', { answers: [changed] }, [savedAt(0), savedAt(1)], true],
		['the page read has the same revision: one run, and the error', { answers: [changed], reads: () => ({ updatedAt: savedAt(0) }) }, [savedAt(0)], true],
		['unsaved edits: one run, and the error', { answers: [changed], edit: true }, [savedAt(0)], true]
	]) await check(`Builder ${mode}: ${name}`, async () => {
		const run = await savedPage({ ...options, path: `/builder?saved=1&mode=${mode}` });
		if (fails) await run.error.waitFor();
		assert.deepEqual([run.revisions, run.pageReads(), await run.errorSeen()], [revisions, 1, fails]);
		assert.equal(await run.page.getByText('Not saved yet', { exact: true }).count(), options.edit ? 1 : 0);
		await run.close();
	});
	// The address changes from the id to the name while the setup runs.
	for (const [name, answers, revisions] of [
		['one run', [done], [savedAt(0)]],
		['saved elsewhere: one quiet page read, then one run', [changed, done], [savedAt(0), savedAt(1)]]
	]) await check(`a page with a URL name, opened by its id: ${name}, and the result stays`, async () => {
		const run = await savedPage({ answers, path: '/p/fixture-activation?named=1' });
		await run.page.waitForURL('**/p/fixture/daily?named=1');
		await run.page.waitForTimeout(400);
		assert.deepEqual([run.revisions, run.pageReads(), await run.errorSeen()], [revisions, revisions.length - 1, false]);
		assert.equal(await run.page.getByText('Selected: daily (ok)', { exact: true }).count(), 1, 'the result is on the page');
		await run.close();
	});
	const plain = await open(pagePath + '&unconfigured=1');
	await plain.page.getByText('Selected: nothing (ok)', { exact: true }).waitFor();
	await plain.page.getByText('Other: list-other', { exact: true }).waitFor();
	await plain.settle();
	await check('a page without an activation sends exactly these requests', async () => assert.deepEqual(plain.bodies, [
		'{"action":"read-selected","inputs":{"id":""},"source":"component","page":"fixture-activation","drawn":{"root":"fixture-activation","documents":{}},"execution":"browser","executionVersion":"1.55.0"}',
		'{"action":"list-today","inputs":{},"source":"component","page":"fixture-activation","drawn":{"root":"fixture-activation","documents":{}},"execution":"browser","executionVersion":"1.55.0"}',
		'{"action":"list-other","inputs":{"size":5},"source":"component","page":"fixture-activation","drawn":{"root":"fixture-activation","documents":{}},"execution":"browser","executionVersion":"1.55.0"}'
	]));
	await plain.close();
	console.log(results.length + ' read checks passed');
}
