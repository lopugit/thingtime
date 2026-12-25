// Real-browser checks for ttSnap, with real touches (Input.dispatchTouchEvent)
// on a 360px phone: drag, end stops, flick, catch mid-settle, cancel, a tap in
// the handle, a list that scrolls, reduced motion and what changes during a
// drag. Made-up data only (scripts/builder-snap.browser.tsx).
// Usage: npm run test:builder-snap:browser [-- <directory for screenshots>]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

const root = resolve(import.meta.dirname, '..'), require = createRequire(join(root, 'package.json'));
const shots = process.argv[2] && resolve(process.argv[2]);
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const loadPlaywright = () => {
	const local = createRequire(import.meta.url);
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => local(process.env.THINGTIME_PLAYWRIGHT), () => local('/opt/node-tools/node_modules/playwright-core')]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find((path) => existsSync(path));
const html = `<!doctype html><title>ttSnap</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:light dark;--tt-card:#fff;--page:#e8ebe6;--ink:#1c221d}
@media (prefers-color-scheme:dark){:root{--tt-card:#262b27;--page:#121512;--ink:#eef1ec}}
html,body,body *{color:var(--ink)}html,body,body.chakra-ui-light{background:var(--page);margin:0;font-family:system-ui}
[data-tt-snap]{box-shadow:0 0 24px #0003}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`;
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-snap-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/builder-snap.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.snapFixture.api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		// A page asks which features its server has before it runs a source.
		if (request.url === '/.well-known/thingtime-capabilities.json') {
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end(JSON.stringify({ schemaVersion: 1, origin: `http://${request.headers.host}`, features: { 'api.actions-run': { version: '1.99.0' }, 'api.webpages-resolve': { version: '1.99.0' } } }));
			return;
		}
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
		response.end(script ? bundle : html);
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const errors = [];
	const open = async (path, options = {}) => {
		const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ...options });
		const page = await context.newPage();
		page.setDefaultTimeout(30_000);
		page.on('pageerror', (error) => errors.push(error.message));
		await page.addInitScript(() => {
			// Counts the settle animations; with holdNext, stops the next one half way so a slow machine can catch it.
			window.animated = 0;
			const animate = Element.prototype.animate;
			Element.prototype.animate = function (...args) {
				const animation = animate.apply(this, args);
				window.animated++;
				if (window.holdNext) { window.holdNext = false; animation.pause(); animation.currentTime = 110; }
				return animation;
			};
		});
		await page.goto(`${origin}${path}`);
		await page.locator('[data-tt-snap] li').nth(29).waitFor({ state: 'attached' });
		const cdp = await context.newCDPSession(page);
		const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
		const settled = async (read, expected, message) => {
			const deadline = Date.now() + 30_000;
			let actual;
			while (Date.now() < deadline) {
				actual = await read();
				if (JSON.stringify(actual) === JSON.stringify(expected)) return;
				await page.waitForTimeout(25);
			}
			assert.deepEqual(actual, expected, message);
		};
		return {
			context, page, touch, settled,
			// What is out of the edge, as drawn: the element is larger while it moves.
			box: () => page.locator('[data-tt-snap]').evaluate((node) => { const box = node.getBoundingClientRect(); return { top: Math.round(box.top), right: Math.round(box.right), moving: node.hasAttribute('data-tt-snap-moving') }; }),
			move: async (from, to, steps = 6, wait = 16) => {
				for (let step = 1; step <= steps; step++) {
					await touch('touchMove', from[0] + ((to[0] - from[0]) * step) / steps, from[1] + ((to[1] - from[1]) * step) / steps);
					await page.waitForTimeout(wait);
				}
			},
			// The browser hands over a move with its next frame. Not before a flick: the wait would end it.
			frame: () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))),
			text: (selector) => page.locator(selector).innerText(),
			shot: async (name) => {
				if (!shots) return;
				await mkdir(shots, { recursive: true });
				await page.screenshot({ path: join(shots, name) });
			}
		};
	};
	// While it moves, within 1 px of the pointer; at rest `settled` wants the exact place.
	const near = (actual, expected, message) => {
		assert.equal(actual.moving, expected.moving, message);
		assert.ok(Math.abs(actual.top - expected.top) <= 1 && Math.abs(actual.right - expected.right) <= 1, `${message}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
	};
	const PAUSE = 160; // longer than the flick window

	// 780 high: peek 56 (top 724), half 45% = 351 (top 429), full 90% = 702 (top 78).
	const sheet = await open('/');
	const { page, touch, move, box, settled, text } = sheet;
	// Sent in one go: a busy machine would otherwise make the finger too slow for a flick.
	const flick = (x, from, to) => Promise.all([touch('touchStart', x, from), ...[1, 2, 3].map((step) => touch('touchMove', x, from + ((to - from) * step) / 3)), touch('touchEnd')]);
	const at = (top) => ({ top, right: 360, moving: false });
	await settled(box, at(429), 'the page starts at half');
	assert.equal(await page.locator('.sheet-grab').evaluate((node) => getComputedStyle(node).touchAction), 'pan-x', 'ttSnap sets touch-action on the handle');

	// Under 8 px nothing happens; then 1:1, with only the sheet changing.
	const roll = await text('.roll');
	await page.locator('[data-tt-snap] ul').evaluate((node) => { node.scrollTop = 200; });
	await page.evaluate(() => {
		window.changed = [];
		window.watch = new MutationObserver((records) => { for (const { target, type, attributeName } of records) window.changed.push(`${target.hasAttribute?.('data-tt-snap') ? 'sheet' : target.nodeName} ${type} ${attributeName}`); });
		window.watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
	});
	await touch('touchStart', 250, 450);
	await touch('touchMove', 250, 443);
	assert.deepEqual([await box(), await page.evaluate(() => window.changed)], [at(429), []], '7 px is not a drag');
	await move([250, 443], [250, 350]);
	await sheet.frame();
	near(await box(), { top: 329, right: 360, moving: true }, 'the sheet follows the finger 1:1');
	const during = [...new Set(await page.evaluate(() => window.changed))].sort();
	// The empty copies used to measure the stops come and go once, beside the sheet.
	assert.deepEqual(during, ['DIV childList null', 'sheet attributes data-tt-snap-moving', 'sheet attributes style']);
	assert.equal(await page.evaluate(() => window.changed.filter((entry) => entry.includes('childList')).length) <= 4, true, 'measured once');
	assert.deepEqual([await text('.roll'), await text('.stop')], [roll, 'Size:'], 'no other Component draws, no state is written');
	await page.waitForTimeout(PAUSE);
	await touch('touchEnd');
	await settled(box, at(429), 'a slow release goes to the nearest stop, here where it was');
	assert.deepEqual([await text('.roll'), await text('.stop')], [roll, 'Size:'], 'the stop did not change, so nothing ran');
	assert.equal(await page.locator('[data-tt-snap] ul').evaluate((node) => node.scrollTop), 200, 'the list keeps its place');

	// Past the last stop: a third. 429 - 451 = -22, which is 100 past 78.
	await touch('touchStart', 250, 455);
	await move([250, 455], [250, 4], 10);
	await sheet.frame();
	near(await box(), { top: 78 - 33, right: 360, moving: true }, 'a third of the way past the end');
	await page.waitForTimeout(PAUSE);
	await touch('touchEnd');
	await settled(() => text('.stop'), 'Size: full');
	await settled(box, at(78), 'it rests at the last stop');
	const rolled = await text('.roll');
	assert.notEqual(rolled, roll, 'the other Component reads the new stop');
	await page.waitForTimeout(400);
	assert.equal(await text('.roll'), rolled, 'and is drawn once');
	assert.equal(await page.locator('[data-tt-snap]').evaluate((node) => `${node.style.transform}|${node.style.transition}|${node.style.willChange}|${node.style.height}`), '|||90%', 'the page has its own styles back');

	// A flick goes one stop, not to the nearest.
	await flick(250, 100, 190);
	await settled(() => text('.stop'), 'Size: half', 'a flick of 90 px goes one stop');
	await settled(box, at(429));

	// Caught while it settles: it stays under the finger, and the drag goes on.
	await page.evaluate(() => { window.holdNext = true; });
	await flick(250, 450, 540);
	await settled(() => page.evaluate(() => window.holdNext), false, 'it settles');
	const now = (await box()).top;
	assert.ok(now > 530 && now < 720, `it is on its way to peek, now ${now}`);
	await touch('touchStart', 250, Math.min(770, now + 20));
	const held = (await box()).top;
	assert.ok(Math.abs(held - now) <= 1, `it is caught where it was: ${now}, then ${held}`);
	await page.waitForTimeout(100);
	assert.equal((await box()).top, held, 'a press holds it still');
	const finger = Math.min(770, now + 20);
	await move([250, finger], [250, finger - 60]);
	await page.waitForTimeout(PAUSE);
	await sheet.frame();
	near(await box(), { top: held - 60, right: 360, moving: true }, 'the drag goes on from there');
	assert.equal(await text('.stop'), 'Size: half', 'nothing ran on the way');
	await move([250, finger - 60], [250, finger - 300], 8);
	await page.waitForTimeout(PAUSE);
	await touch('touchEnd');
	await settled(box, at(429));
	assert.equal(await text('.stop'), 'Size: half');

	// A cancelled touch goes back and runs nothing.
	const before = await text('.roll');
	await touch('touchStart', 250, 450);
	await move([250, 450], [250, 130]);
	await touch('touchCancel');
	await settled(box, at(429), 'a cancelled touch goes back');
	assert.equal(await text('.roll'), before, 'and runs nothing');

	// A tap on the button in the handle is the button's, and the sheet slides.
	const button = await page.locator('.sheet-grab button').boundingBox();
	const tap = async (y) => { await touch('touchStart', button.x + 20, y); await touch('touchEnd'); };
	const slides = await page.evaluate(() => window.animated);
	await tap(button.y + button.height / 2);
	await settled(() => text('.stop'), 'Size: full', 'the button keeps its tap');
	await settled(box, at(78));
	assert.equal(await page.evaluate(() => window.animated), slides + 1, 'the sheet slides to the stop the page names');
	// A drag that starts on the button is a drag, not a tap.
	await touch('touchStart', button.x + 20, 106);
	await move([button.x + 20, 106], [button.x + 20, 136]);
	await page.waitForTimeout(PAUSE);
	await touch('touchEnd');
	await settled(box, at(78));
	await page.waitForTimeout(200);
	assert.equal(await text('.stop'), 'Size: full', 'the click after a drag is swallowed');

	// The list inside scrolls and does not move the sheet.
	await page.locator('[data-tt-snap] ul').evaluate((node) => { node.scrollTop = 0; });
	await touch('touchStart', 180, 500);
	await move([180, 500], [180, 300], 10);
	assert.deepEqual(await box(), at(78), 'the sheet stays');
	await touch('touchEnd');
	assert.ok((await page.locator('[data-tt-snap] ul').evaluate((node) => node.scrollTop)) > 100, 'the list scrolls');
	await sheet.context.close();

	// Reduced motion: no animation, for a release and for the page's own change.
	const still = await open('/', { reducedMotion: 'reduce' });
	await still.touch('touchStart', 250, 450);
	await still.move([250, 450], [250, 130]);
	await still.page.waitForTimeout(PAUSE);
	await still.touch('touchEnd');
	await still.settled(still.box, at(78), 'it jumps to the stop');
	await still.page.waitForTimeout(PAUSE); // the click after a drag is swallowed for 120 ms
	await still.page.locator('.sheet-grab button').tap();
	await still.settled(still.box, at(724));
	assert.equal(await still.page.evaluate(() => window.animated), 0, 'nothing animates');
	await still.context.close();

	// The drawer: the other axis, a mouse, and disabled. 64 or 280 wide.
	const drawer = await open('/?drawer', { isMobile: false, hasTouch: true });
	const wide = (right) => ({ top: 0, right, moving: false });
	await drawer.settled(drawer.box, wide(64));
	assert.equal(await drawer.page.locator('.drawer-grab').evaluate((node) => getComputedStyle(node).touchAction), 'pan-y');
	await drawer.page.mouse.move(40, 600);
	await drawer.page.mouse.down();
	await drawer.page.mouse.move(140, 600, { steps: 6 });
	await drawer.frame();
	near(await drawer.box(), { top: 0, right: 164, moving: true }, 'the drawer follows the mouse');
	await drawer.page.mouse.move(210, 600, { steps: 6 });
	await drawer.page.waitForTimeout(PAUSE);
	await drawer.page.mouse.up();
	await drawer.settled(() => drawer.text('.stop'), 'Size: open');
	// 280px is also the size held during the drag: the page's own write must still count.
	await drawer.settled(drawer.box, wide(280), 'the page keeps its new size when it equals the largest stop');
	await drawer.page.locator('.off').dispatchEvent('click');
	await drawer.settled(() => drawer.page.locator('.drawer-grab').evaluate((node) => getComputedStyle(node).touchAction), 'auto', 'disabled gives touch-action back');
	await drawer.page.mouse.move(250, 600);
	await drawer.page.mouse.down();
	await drawer.page.mouse.move(100, 600, { steps: 6 });
	assert.deepEqual(await drawer.box(), wide(280), 'disabled does not drag');
	await drawer.page.mouse.up();
	await drawer.context.close();

	// Pictures: a phone in light and dark, and a 1280px window in light.
	const phone = { suffix: '', width: 360, rest: { half: 429, full: 78, peek: 724 }, options: { deviceScaleFactor: 2 } };
	const desktop = { suffix: '-1280', width: 1280, rest: { half: 440, full: 80, peek: 744 }, options: { viewport: { width: 1280, height: 800 }, isMobile: false } };
	if (shots) for (const [{ suffix, width, rest, options }, colorScheme] of [[phone, 'light'], [phone, 'dark'], [desktop, 'light']]) {
		const name = (what) => `${what}-${colorScheme}${suffix}.png`;
		const sheetAt = (top) => ({ top, right: width, moving: false });
		const view = await open('/', { ...options, colorScheme });
		await view.settled(view.box, sheetAt(rest.half));
		await view.shot(name('sheet-half'));
		if (width === 360) {
			await view.touch('touchStart', 250, 450);
			await view.move([250, 450], [250, 300]);
			await view.frame();
			near(await view.box(), { top: 279, right: 360, moving: true }, 'mid-drag picture');
			await view.shot(name('sheet-mid-drag'));
			await view.touch('touchCancel');
			await view.settled(view.box, sheetAt(rest.half));
		}
		await view.page.locator('.sheet-grab button').tap();
		await view.settled(view.box, sheetAt(rest.full));
		await view.shot(name('sheet-full'));
		await view.page.locator('.sheet-grab button').tap();
		await view.settled(view.box, sheetAt(rest.peek));
		await view.shot(name('sheet-peek'));
		await view.context.close();
		const side = await open('/?drawer', { ...options, colorScheme });
		await side.settled(side.box, wide(64));
		await side.shot(name('drawer-narrow'));
		await side.page.locator('.drawer-grab button').tap();
		await side.settled(side.box, wide(280));
		await side.shot(name('drawer-open'));
		await side.context.close();
	}
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, shots: shots || null }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
