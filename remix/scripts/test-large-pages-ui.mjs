// Real-browser check for unlimited lists, live filters and image preloading on a
// 360px phone. Synthetic data only. Usage: npm run test:large-pages:browser
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

const root = resolve(import.meta.dirname, '..'), require = createRequire(join(root, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-large-pages-'));
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (process.platform === 'linux' ? '/usr/bin/chromium' : undefined);
const loadPlaywright = () => {
	const local = createRequire(import.meta.url);
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => local(process.env.THINGTIME_PLAYWRIGHT), () => local('/opt/node-tools/node_modules/playwright-core')]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/large-pages.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.largePageFixture.api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	const photos = [];
	server = createServer((request, response) => {
		const photo = request.url.startsWith('/photo/');
		if (photo) photos.push(request.url);
		response.writeHead(200, { 'Content-Type': photo ? 'image/svg+xml' : request.url === '/fixture.js' ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
		response.end(photo ? '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="teal"/></svg>' : request.url === '/fixture.js' ? bundle
			: '<!doctype html><title>Large pages</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX ? ['--no-sandbox'] : [] });
	const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
	const page = await context.newPage(), errors = [];
	page.setDefaultTimeout(10_000);
	page.on('pageerror', (error) => errors.push(error.message));
	const titles = () => page.locator('.card h2').allInnerTexts();
	const count = () => page.getByRole('status').first().innerText();

	await page.goto(origin);
	await page.locator('.card').first().waitFor();
	const firstCards = await page.locator('.card').count();
	assert.equal(await count(), '60 boats');
	// Every card mounts by itself, without scrolling, so find-in-page sees all of
	// them; mounting a card does not download its photos until it is on screen.
	await page.waitForFunction(() => document.querySelectorAll('.card').length === 60);
	assert.equal(await page.evaluate(() => scrollY), 0, 'nothing scrolled');
	await page.waitForTimeout(300);
	const atLoad = { firstCards, dom: await page.evaluate(() => document.querySelectorAll('*').length), photos: photos.filter((url) => !url.includes('thumb')).length };
	assert.ok(atLoad.photos < 20, `${atLoad.photos} photos at load`);

	// Preloading: the first card's next and previous photo are in, the rest wait.
	assert.ok(photos.includes('/photo/0/0.svg') && photos.includes('/photo/0/1.svg') && photos.includes('/photo/0/23.svg'));
	assert.ok(!photos.includes('/photo/0/2.svg') && !photos.includes('/photo/0/12.svg'), 'photos further along stay lazy');
	const first = page.locator('.card').first();
	await first.getByRole('button', { name: 'Next' }).click();
	await first.locator('[data-tt-slide="1"]:not([hidden])').waitFor();
	await page.waitForTimeout(100);
	assert.ok(photos.includes('/photo/0/2.svg'), 'moving on preloads the following photo');
	await first.getByRole('button', { name: 'Photo 12' }).click();
	await first.locator('[data-tt-slide="11"]:not([hidden])').waitFor();

	// Live filters: one change, no Apply button, no request, another component.
	// A typed or picked value shows at once; the lists it filters redraw in the
	// background, so read them once they settle.
	const settled = async (read, expected, message) => {
		const deadline = Date.now() + 5_000;
		let actual;
		while (Date.now() < deadline) {
			actual = await read();
			if (JSON.stringify(actual) === JSON.stringify(expected)) return;
			await page.waitForTimeout(25);
		}
		assert.deepEqual(actual, expected, message);
	};
	const runs = await page.evaluate(() => window.largePageFixture.runs);
	await page.getByLabel('Kind').selectOption('paddle');
	await settled(count, '20 boats');
	assert.ok((await titles()).every((title) => Number(title.split(' ')[1]) % 3 === 2));
	await page.getByLabel('Sort').selectOption('cheap');
	const sorted = async () => { const prices = (await page.locator('.card .price').allInnerTexts()).map(Number); return prices.every((price, index) => !index || prices[index - 1] <= price); };
	await settled(sorted, true, 'cheapest first');
	await page.getByLabel('Saved only').check();
	await settled(count, '4 boats');
	await page.getByLabel('Saved only').uncheck();
	await page.getByLabel('Search').pressSequentially('boat 14');
	assert.equal(await page.getByLabel('Search').inputValue(), 'boat 14', 'every typed character stays');
	await settled(titles, ['Boat 14']);
	assert.equal(await page.getByLabel('Search').evaluate((field) => field === document.activeElement), true, 'typing keeps focus');
	await page.getByRole('button', { name: 'Clear' }).click();
	await settled(count, '60 boats');
	assert.equal(await page.getByLabel('Search').inputValue(), '', 'Clear empties a typed field');
	assert.equal(await page.getByLabel('Kind').inputValue(), '', 'Clear resets a picked filter');
	assert.equal(await page.evaluate(() => window.largePageFixture.runs), runs, 'filters send no request');
	// Typed text shows before the lists redraw. Clear pressed while that redraw
	// is still on its way wins, and typing afterwards keeps every character.
	await page.evaluate(() => {
		const field = document.querySelector('input[aria-label="Search"]');
		const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
		for (const value of ['b', 'bo', 'boa', 'boat']) { setValue.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); }
		[...document.querySelectorAll('button')].find((button) => button.textContent === 'Clear').click();
	});
	await settled(count, '60 boats');
	assert.equal(await page.getByLabel('Search').inputValue(), '', 'Clear wins over a redraw still on its way');
	await page.getByLabel('Search').pressSequentially('boat 2');
	await settled(count, '15 boats');
	assert.equal(await page.getByLabel('Search').inputValue(), 'boat 2');
	await page.getByRole('button', { name: 'Clear' }).click();
	await settled(count, '60 boats');

	// Every card stays on the page while scrolling, and nothing moves sideways.
	await page.waitForFunction(() => document.querySelectorAll('.card').length === 60);
	const seen = new Set();
	let peak = 0, still = 0;
	while (still < 8) {
		for (const title of await titles()) seen.add(title);
		const state = await page.evaluate(() => { scrollBy(0, 500); return { cards: document.querySelectorAll('.card').length, dom: document.querySelectorAll('*').length, end: scrollY + innerHeight >= document.documentElement.scrollHeight - 2, wide: document.documentElement.scrollWidth > innerWidth }; });
		assert.equal(state.wide, false, 'no horizontal overflow');
		assert.equal(state.cards, 60, 'rows are never taken off the page');
		peak = Math.max(peak, state.dom);
		still = state.end ? still + 1 : 0;
		await page.waitForTimeout(30);
	}
	assert.equal(seen.size, 60);
	await page.evaluate(() => scrollTo(0, 0));
	await first.locator('[data-tt-slide="11"]:not([hidden])').waitFor();
	// The browser's own find-in-page reaches the last card from the top.
	assert.equal(await page.evaluate(() => window.find('Boat 59', false, false, true)), true, 'find-in-page reaches the last card');

	// A long list fills in by itself while the page stays usable.
	const longTasks = [];
	await page.goto(`${origin}/?cards=600`);
	await page.locator('.card').first().waitFor();
	await page.evaluate(() => { window.longest = 0; new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.longest = Math.max(window.longest, entry.duration); }).observe({ type: 'longtask' }); });
	const started = Date.now();
	await page.getByLabel('Search').pressSequentially('boat 59');
	const typed = Date.now() - started;
	await page.getByRole('button', { name: 'Clear' }).click();
	await page.waitForFunction(() => document.querySelectorAll('.card').length === 600, null, { timeout: 120_000 });
	const filled = Date.now() - started;
	assert.equal(await page.evaluate(() => window.find('Boat 599', false, false, true)), true, 'find-in-page reaches row 600');
	const long = { cards: 600, dom: await page.evaluate(() => document.querySelectorAll('*').length), typedMs: typed, filledMs: filled, longestTaskMs: Math.round(await page.evaluate(() => window.longest)) };
	longTasks.push(long);

	await page.goto(`${origin}/?finite=7`);
	await page.locator('.card').first().waitFor();
	assert.equal(await page.locator('.card').count(), 7, 'a finite tier value still cuts the list');
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, atLoad, peakDom: peak, cards: seen.size, long: longTasks[0] }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
