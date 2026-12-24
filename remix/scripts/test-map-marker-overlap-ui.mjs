// Real-browser checks of tt-mapbox markerOverlap: "group". Markers that would
// cover each other become one fixed marker and a grid of the same elements.
// Synthetic data and a flat stand-in for the map SDK
// (scripts/map-marker-overlap.browser.tsx); no token or network.
// Usage: npm run test:map-marker-overlap:browser -- [screenshot directory]
//   MARKER_OVERLAP_TABLE=1 also prints frame times for 110 and 500 markers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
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
const shots = process.argv[2] && resolve(process.argv[2]);
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-map-marker-overlap-'));
const page0 = `<!doctype html><title>Map marker overlap</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
	body { margin: 0; font: 14px/1.4 system-ui; background: #fff; color: #16161a; }
	.dark { --tt-ink: #f4f4f6; --tt-card: #1c1c21; --tt-border: #3a3a42; } .dark body { background: #131316; color: #f4f4f6; }
	[aria-label="Places"] { position: relative; background: #eef1ea; background-image: linear-gradient(35deg, transparent 49.6%, #fff 49.6% 50.4%, transparent 50.4%), linear-gradient(-55deg, transparent 49.7%, #fff 49.7% 50.3%, transparent 50.3%); background-size: 210px 170px, 260px 230px; }
	.dark [aria-label="Places"] { background-color: #24272b; background-image: linear-gradient(35deg, transparent 49.6%, #363a40 49.6% 50.4%, transparent 50.4%), linear-gradient(-55deg, transparent 49.7%, #363a40 49.7% 50.3%, transparent 50.3%); }
	.mapboxgl-canvas-container { position: absolute; inset: 0; } .mapboxgl-marker { position: absolute; top: 0; left: 0; }
	.pin { display: grid; place-items: center; min-width: 32px; height: 32px; padding: 0 6px; border: 2px solid #fff; border-radius: 16px; color: #fff; font: 600 13px system-ui; cursor: pointer; }
	.draft { width: 70px; }
</style><div id="root"></div><script type="module" src="/fixture.js"></script>`;
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/map-marker-overlap.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), alias: { 'react-dom/client': 'react-dom/profiling' }, define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-map', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `const api={}; export const useApi=()=>api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
			mock(/requireCapability\.client\.ts$/, `export class IncompatibleThingtimeCapabilityError extends Error {} export const requireThingtimeCapability=async()=>{};`);
			mock(/Maps\/mapboxSdk\.ts$/, `export const loadMapbox=async()=>window.overlapFixture.gl;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		if (request.url === '/api/v1/maps') return void response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true,"publicToken":"pk.fixture"}');
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'application/javascript' : 'text/html; charset=utf-8' });
		response.end(script ? bundle : page0);
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	if (shots) await mkdir(shots, { recursive: true });
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const errors = [];
	const sizes = { desktop: { width: 1280, height: 720 }, phone: { width: 360, height: 780 } };
	const open = async (query, size = 'desktop', options = {}) => {
		const context = await browser.newContext({ viewport: sizes[size], serviceWorkers: 'block', ...options });
		const page = await context.newPage();
		page.setDefaultTimeout(30_000);
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(`${origin}/p/overlap?${query}`);
		await page.waitForFunction(() => window.overlapFixture.points.length === document.querySelectorAll('div[data-tt-map-point] button').length);
		await settle(page);
		return page;
	};
	const settle = (page) => page.evaluate(async () => { for (let frame = 0; frame < 8; frame++) await new Promise(requestAnimationFrame); });
	const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `overlap-${name}.png`) }); };
	const zoom = async (page, to) => { await page.evaluate((zoom) => window.overlapFixture.map.jumpTo({ zoom }), to); await settle(page); };
	/** Drawn boxes on screen: each marker on the map, each fixed marker, each grid and the markers in it. */
	const layout = (page) => page.evaluate(() => {
		const box = (node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
		return {
			loose: [...document.querySelectorAll('.mapboxgl-canvas-container > [data-tt-map-point] > [data-tt-map-marker-visual]')].map(box),
			sets: [...document.querySelectorAll('[data-tt-map-overlap]')].map((node) => ({
				side: node.dataset.side, text: node.querySelector('.tt-map-overlap-face').innerText.trim(), name: node.querySelector('.tt-map-overlap-name').textContent.trim(),
				fixed: box(node.querySelector('.tt-map-overlap-marker')), face: box(node.querySelector('.tt-map-overlap-face')), grid: box(node.querySelector('.tt-map-overlap-grid')), tie: box(node.querySelector('.tt-map-overlap-tie')),
				members: [...node.querySelectorAll('.tt-map-overlap-grid > [data-tt-map-point] > [data-tt-map-marker-visual]')].map((member) => ({ ...box(member), label: member.querySelector('button').getAttribute('aria-label') }))
			}))
		};
	});
	const meets = (a, b) => a.left < b.right - 0.6 && b.left < a.right - 0.6 && a.top < b.bottom - 0.6 && b.top < a.bottom - 0.6;
	const assertApart = ({ loose, sets }, message) => {
		const outer = [...loose, ...sets.flatMap(({ fixed, grid }) => [fixed, grid])];
		for (const boxes of [outer, ...sets.map(({ members }) => members)])
			boxes.forEach((a, index) => boxes.slice(index + 1).forEach((b) => assert.ok(!meets(a, b), `${message}: two boxes overlap ${JSON.stringify([a, b])}`)));
		for (const { grid, members } of sets) for (const member of members)
			assert.ok(member.left >= grid.left - 1 && member.right <= grid.right + 1 && member.top >= grid.top - 1 && member.bottom <= grid.bottom + 1, `${message}: a member leaves its grid`);
	};

	// Without the option, and with "allow", nothing changes.
	const plain = [];
	for (const query of ['', 'overlap=allow']) {
		const page = await open(query);
		plain.push(await page.evaluate(() => document.querySelector('[aria-label="Places"]').innerHTML.replace(/ (id|data-block-id)="[^"]*"/g, '')));
		assert.equal((await layout(page)).loose.length, 7);
		if (query) await shot(page, 'before-4');
		await page.context().close();
	}
	assert.equal(plain[1], plain[0]);
	assert.doesNotMatch(plain[0], /overlap/);

	for (const size of ['desktop', 'phone']) {
		for (const [tight, columns, rows] of [[4, 2, 2], [6, 3, 2], [9, 3, 3]]) {
			if (size === 'phone' && tight === 4) { const before = await open(`tight=${tight}`, size); await shot(before, `before-${tight}-360`); await before.context().close(); }
			const page = await open(`overlap=group&tight=${tight}`, size);
			const drawn = await layout(page);
			assertApart(drawn, `${size} ${tight}`);
			assert.equal(drawn.sets.length, 1);
			const [set] = drawn.sets;
			assert.equal(set.side, 'right');
			assert.equal(set.text, String(tight));
			assert.equal(set.name, `${tight} markers here`);
			assert.equal(new Set(set.members.map(({ left, right }) => Math.round(left + right))).size, columns);
			assert.equal(new Set(set.members.map(({ top, bottom }) => Math.round(top + bottom))).size, rows);
			assert.deepEqual(set.members.map(({ label }) => label), Array.from({ length: tight }, (_, index) => `Place ${11 + index}`), 'page order');
			assert.ok(set.tie.left < set.fixed.right && set.tie.right >= set.grid.left - 1, 'the tie joins the marker and its grid');
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
			await shot(page, `after-${tight}${size === 'phone' ? '-360' : ''}`);
			await page.context().close();
		}
		const left = await open('overlap=group&at=left', size);
		assert.equal((await layout(left)).sets[0].side, 'left');
		assertApart(await layout(left), 'left');
		await shot(left, `left${size === 'phone' ? '-360' : ''}`);
		await left.context().close();
	}
	const above = await open('overlap=group&tight=51', 'phone');
	const tall = await layout(above);
	assert.equal(tall.sets[0].side, 'above');
	assertApart(tall, 'above');
	await above.evaluate(() => window.overlapFixture.map.jumpTo({ center: [145, -37 + 0.17] }));
	await settle(above);
	await shot(above, 'above-51-360');
	await above.context().close();
	const nine = await open('overlap=group&tight=16', 'phone');
	assert.equal((await layout(nine)).sets[0].side, 'above');
	await shot(nine, 'above-16-360');
	await nine.context().close();

	// Numbers in the fixed marker, light and dark, and a long label.
	for (const [query, name] of [['overlap=group&slot', 'ranges'], ['overlap=group&slot&dark', 'ranges-dark'], ['overlap=group&dark&tight=9', 'dark-9']]) {
		const page = await open(query);
		const drawn = await layout(page);
		if (query.includes('slot')) {
			assert.equal(drawn.sets[0].text, '11-14');
			await page.getByRole('button', { name: '11-14 4 markers here', exact: true }).waitFor();
		}
		assertApart(drawn, name);
		await shot(page, name);
		await page.context().close();
	}
	for (const size of ['desktop', 'phone']) {
		const page = await open('overlap=group&long', size);
		const drawn = await layout(page);
		assertApart(drawn, `long label ${size}`);
		const [set] = drawn.sets;
		assert.match(set.text, /^Places 11 to 14\s+are\s+all\s+here$/);
		assert.ok(set.fixed.right - set.fixed.left > 100, 'the fixed marker grows with its text');
		assert.ok(set.grid.left >= set.fixed.right + 11 || set.grid.bottom <= set.fixed.top - 11, 'the grid starts after its measured edge');
		await shot(page, `long-label${size === 'phone' ? '-360' : ''}`);
		await page.context().close();
	}

	// The markers themselves move: drafts, focus and elements stay.
	const page = await open('overlap=group&draft');
	const field = page.getByLabel('Draft for Place 12');
	await field.fill('kept');
	await field.evaluate((node) => { window.kept = node; node.setSelectionRange(1, 3); });
	const commits = await page.evaluate(() => window.overlapFixture.commits);
	const state = () => page.evaluate(() => ({ same: window.kept.isConnected && window.kept === document.querySelector('[aria-label="Draft for Place 12"]'), value: window.kept.value, focused: document.activeElement === window.kept, selection: [window.kept.selectionStart, window.kept.selectionEnd], grouped: !!window.kept.closest('.tt-map-overlap-grid') }));
	const kept = { same: true, value: 'kept', focused: true, selection: [1, 3] };
	assert.deepEqual(await state(), { ...kept, grouped: true });
	await zoom(page, 15);
	assert.deepEqual(await state(), { ...kept, grouped: false }, 'on the map again');
	assert.equal((await layout(page)).sets.length, 0);
	await shot(page, 'zoomed-in');
	await zoom(page, 10);
	assert.deepEqual(await state(), { ...kept, grouped: true });
	assert.equal(await page.evaluate(() => window.overlapFixture.commits), commits, 'regrouping draws nothing in React again');
	const order = await page.evaluate(() => [...document.querySelectorAll('.mapboxgl-canvas-container button')].map((node) => node.getAttribute('aria-label') ?? node.querySelector('.tt-map-overlap-name').textContent.trim()));
	assert.deepEqual(order, ['4 markers here', 'Place 11', 'Place 12', 'Place 13', 'Place 14', 'Place 1', 'Place 2', 'Place 3']);
	await page.getByRole('button', { name: '4 markers here' }).focus();
	await page.keyboard.press('Tab');
	assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Place 11', 'Tab goes on to the first member');
	// A member works in its grid; pressing the grid or a member is not a press on the map.
	await page.getByRole('button', { name: 'Place 13' }).click();
	await page.waitForFunction(() => new URLSearchParams(location.search).get('place') === 'p13');
	const { grid } = (await layout(page)).sets[0];
	await page.mouse.click(grid.left + 2, grid.top + 2);
	await settle(page);
	assert.match(page.url(), /place=p13/);
	await page.mouse.click(20, 500);
	await page.waitForFunction(() => new URLSearchParams(location.search).get('place') === 'none');
	// Panning moves a set as it is; changed data regroups.
	await page.evaluate(async () => { window.setNode = document.querySelector('[data-tt-map-overlap]'); for (let step = 1; step <= 10; step++) { window.overlapFixture.map.step({ center: [145 + step / 200, -37] }, step === 10); await new Promise(requestAnimationFrame); } });
	await settle(page);
	assert.equal(await page.evaluate(() => window.setNode === document.querySelector('[data-tt-map-overlap]')), true);
	assertApart(await layout(page), 'panned');
	await page.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints(points.filter(({ id }) => id !== 'p12')); });
	await settle(page);
	assert.equal((await layout(page)).sets[0].text, '3');
	await page.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints(points); });
	await settle(page);
	assert.deepEqual((await layout(page)).sets[0].members.map(({ label }) => label), ['Place 11', 'Place 12', 'Place 13', 'Place 14'], 'a returning marker takes its place in page order');
	// Pressing the fixed marker shows its markers; focus goes to the first when it leaves.
	for (let press = 0; press < 4 && (await page.locator('.tt-map-overlap-marker').count()); press++) { await page.locator('.tt-map-overlap-marker').focus(); await page.keyboard.press('Enter'); await settle(page); }
	assert.equal((await layout(page)).sets.length, 0);
	assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Place 11');
	assert.equal(await page.evaluate(() => window.overlapFixture.map.fits.at(-1).duration), 300);
	await page.context().close();

	const still = await open('overlap=group', 'desktop', { reducedMotion: 'reduce' });
	await still.getByRole('button', { name: '4 markers here' }).click();
	assert.equal(await still.evaluate(() => window.overlapFixture.map.fits.at(-1).duration), 0, 'no camera animation with reduced motion');
	await still.context().close();

	// A page's own rules win, and a smaller marker in the grid does not flicker back.
	const styled = await open('overlap=group&slot&styled');
	const looks = await layout(styled);
	assert.equal(await styled.locator('.tt-map-overlap-face').evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(47, 111, 94)');
	assert.ok(looks.sets[0].face.bottom - looks.sets[0].face.top >= 40);
	assert.ok(looks.sets[0].members.every(({ top, bottom }) => Math.round(bottom - top) === 24));
	await settle(styled);
	assert.deepEqual(await layout(styled), looks, 'the layout rests');
	await styled.context().close();

	const pins = await open('overlap=group&pins&slot');
	assertApart(await layout(pins), 'default pins');
	assert.equal((await layout(pins)).sets[0].text, '11-14');
	await shot(pins, 'default-pins');
	await zoom(pins, 15);
	assert.equal((await layout(pins)).sets.length, 0);
	await pins.context().close();

	for (const count of [110, 500]) {
		const crowd = await open(`overlap=group&count=${count}`);
		for (const at of [10, 12, 14, 10.5]) { await zoom(crowd, at); assertApart(await layout(crowd), `${count} markers at zoom ${at}`); }
		await crowd.context().close();
	}
	if (process.env.MARKER_OVERLAP_TABLE) for (const count of [110, 500]) for (const rate of [1, 6]) for (const query of ['', 'overlap=group&']) {
		const crowd = await open(`${query}count=${count}`);
		const session = await crowd.context().newCDPSession(crowd);
		await session.send('Emulation.setCPUThrottlingRate', { rate });
		const times = await crowd.evaluate(async () => {
			const { map, frames } = window.overlapFixture, work = [];
			for (let step = 1; step <= 40; step++) {
				frames.length = 0;
				map.step({ zoom: 10 + step / 10 });
				await new Promise(requestAnimationFrame);
				work.push(frames.reduce((total, time) => total + time, 0));
			}
			return work.sort((a, b) => a - b);
		});
		console.log(`${count} markers, ${rate}x slower, ${query ? 'group' : 'allow'}: median ${times[20].toFixed(1)} ms, longest ${times[39].toFixed(1)} ms of script per zoom frame`);
		await crowd.context().close();
	}
	assert.deepEqual(errors, []);
	console.log('Map marker overlap: ok');
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
