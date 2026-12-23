// Real-browser check for item state that a $ui step with `item` and `persist`
// remembers: it survives a reload in the first draw, belongs to one viewer,
// page and list, stays while an item is on another page, filtered out or not
// loaded, and goes when a fresh load of the whole list no longer has the item.
// Synthetic data only (scripts/builder-item-state.browser.tsx), 360px phone.
// Usage: npm run test:builder-item-state:browser
//   ITEM_STATE_SHOT=<file.png> saves the page after a fold and a reload.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

const root = resolve(import.meta.dirname, '..'), require = createRequire(join(root, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const loadPlaywright = () => {
	const local = createRequire(import.meta.url);
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => local(process.env.THINGTIME_PLAYWRIGHT), () => local('/opt/node-tools/node_modules/playwright-core')]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find((path) => existsSync(path));
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-item-state-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/builder-item-state.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), alias: { 'react-dom/client': 'react-dom/profiling' }, define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.itemStateFixture.api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:new URLSearchParams(location.search).get('viewer')||'u1'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
		response.end(script ? bundle : '<!doctype html><title>Builder item state</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
	const page = await context.newPage(), errors = [], warnings = [];
	page.setDefaultTimeout(15_000);
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => { if (message.type() === 'warning') warnings.push(message.text()); });
	const settled = async (read, expected, message) => {
		const deadline = Date.now() + 10_000;
		let actual;
		while (Date.now() < deadline) {
			actual = await read();
			if (JSON.stringify(actual) === JSON.stringify(expected)) return;
			await page.waitForTimeout(25);
		}
		assert.deepEqual(actual, expected, message);
	};
	const visit = async (query = '', tab = page) => {
		await tab.goto(`${origin}/?${query}`);
		await tab.waitForFunction(() => window.itemStateFixture?.loads > 0);
		await tab.waitForTimeout(150);
	};
	const first = (tab = page) => tab.locator('.list').nth(0), second = page.locator('.list').nth(1);
	const card = (id, tab = page) => first(tab).locator(`[data-user-id="${id}"]`);
	const folded = (list = first()) => list.locator('.stop').evaluateAll((stops) => stops.filter((stop) => stop.querySelector('.fold').textContent === 'Unfold').map((stop) => stop.getAttribute('data-user-id')));
	const stored = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes(':items:')).map(([key, value]) => [key, Object.keys(JSON.parse(value).items).sort()])));
	const RECORD = 'tt-page-state:u1:page:items:block:stops-block';

	// A first visit without anything stored, then the same visit again.
	await visit();
	await visit();
	const plain = await page.evaluate(() => window.itemStateFixture.commits);
	assert.ok(plain > 0, 'the Profiler counts commits');
	assert.deepEqual(await folded(), []);
	assert.deepEqual(await stored(), {}, 'nothing is stored before a step asks for it');

	// Fold one stop: only that row is drawn again. Reload: it is still folded.
	await card('s2').locator('.star').click();
	await card('s3').locator('.star').click();
	await card('s2').locator('.fold').click();
	await settled(folded, ['s2']);
	const rolls = () => page.evaluate(() => Object.fromEntries(Object.entries(window.itemStateFixture.rolls).map(([id, seen]) => [id, seen.length])));
	assert.deepEqual(await rolls(), { s1: 1, s2: 3, s3: 2, s4: 1 }, 'a change to one stop draws only that stop again');
	assert.deepEqual(await folded(second), [], 'another list on the page with the same item keys keeps its own state');
	await visit();
	if (process.env.ITEM_STATE_SHOT) await page.screenshot({ path: process.env.ITEM_STATE_SHOT });
	assert.deepEqual(await folded(), ['s2'], 'the stop is still folded after a reload');
	assert.deepEqual(await folded(second), []);
	assert.equal(await page.locator('.starred').count(), 0, 'a step without persist is not remembered');
	assert.deepEqual(await stored(), { [RECORD]: ['s2'] });
	// Restored state is there in the first draw, so it draws no row twice and
	// adds no commit to the visit.
	assert.deepEqual(await rolls(), { s1: 1, s2: 1, s3: 1, s4: 1 }, 'restoring draws every row once');
	assert.equal(await page.evaluate(() => window.itemStateFixture.commits), plain, 'and adds no React commit');

	// Another account and another page.
	for (const other of ['viewer=u2', 'page=other']) {
		await visit(other);
		assert.deepEqual(await folded(), [], other);
	}

	// Another page of the list and a filter that hides the stop.
	await visit();
	await page.locator('.next').click();
	await settled(() => first().locator('.stop').count(), 2);
	await card('s6').locator('.fold').click();
	await settled(folded, ['s6']);
	await page.locator('.first').click();
	await settled(folded, ['s2']);
	await page.locator('.filter').click();
	await settled(folded, ['s6']);
	await visit('stops=s1,s3');
	assert.deepEqual(await folded(), [], 'a load without the stops');
	await visit('fail=1');
	await visit('stops=');
	assert.deepEqual(await stored(), { [RECORD]: ['s2', 's6'] }, 'a partial, failed or empty load says nothing about the stops it does not have');
	await visit();
	assert.deepEqual(await folded(), ['s2']);

	// A second tab folds another stop; both stay.
	const tab = await context.newPage();
	await visit('', tab);
	await card('s3', tab).locator('.fold').click();
	await card('s4').locator('.fold').click();
	await tab.close();
	await visit();
	assert.deepEqual(await folded(), ['s2', 's3', 's4'], 'two open tabs keep each other\u2019s stops');

	// persist: false forgets a stop.
	await card('s3').locator('.fold').click();
	await card('s3').locator('.forget').click();
	await visit();
	assert.deepEqual(await stored(), { [RECORD]: ['s2', 's4', 's6'] });

	// Loads of the whole list: a stop that left it is dropped, and only that one.
	await visit('whole=1');
	await visit('whole=1&fail=1');
	assert.deepEqual(await stored(), { [RECORD]: ['s2', 's4', 's6'] }, 'a failed load that shows the cached list drops nothing');
	await visit('whole=1&stops=s1,s3,s4,s5,s6');
	await settled(stored, { [RECORD]: ['s4', 's6'] }, 'a whole list without the stop drops it');
	await visit();
	assert.deepEqual(await folded(), ['s4']);

	// Lists expanded into Builder blocks keep their state on the page surface.
	await visit('expanded=1');
	await card('s2').locator('.fold').click();
	await settled(folded, ['s2']);
	await visit('expanded=1');
	assert.deepEqual(await folded(), ['s2'], 'an expanded row is still folded after a reload');

	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, commits: plain }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
