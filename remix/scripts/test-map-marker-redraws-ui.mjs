// Real-browser count of how often the markers of a tt-mapbox draw: a marker
// draws again only when what it shows can have changed. Synthetic data and a
// synthetic map SDK (scripts/map-marker-redraws.browser.tsx).
// Usage: npm run test:map-marker-redraws:browser
//   MARKER_REDRAWS_TABLE=1 prints counts and times for 50 and 500 markers,
//   also at 4x CPU slowdown, and checks nothing.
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
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-map-marker-redraws-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/map-marker-redraws.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), alias: { 'react-dom/client': 'react-dom/profiling' }, define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-map', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.markerFixture.api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
			mock(/requireCapability\.client\.ts$/, `export class IncompatibleThingtimeCapabilityError extends Error {} export const requireThingtimeCapability=async()=>{};`);
			mock(/Maps\/mapboxSdk\.ts$/, `export const loadMapbox=async()=>window.markerFixture.gl;`);
			mock(/Builder\/ComponentRichText\.tsx$/, `export const ComponentRichText=({name})=>{window.markerFixture.draw(name); return null;};`);
			// Counts what the resolver really works out; the app source is untouched.
			build.onResolve({ filter: /\/templateExpressions$/ }, (args) => args.importer.endsWith('componentTemplate.ts') ? { path: join(args.resolveDir, args.path), namespace: 'counted' } : undefined);
			build.onLoad({ filter: /.*/, namespace: 'counted' }, ({ path }) => ({ loader: 'ts', resolveDir: root, contents: `export * from ${JSON.stringify(path)}; import { memoisedExpression as real } from ${JSON.stringify(path)};
				export const memoisedExpression = (node, expression, read, evaluate, ...rest) => real(node, expression, read, () => { window.markerFixture.evaluations++; return evaluate(); }, ...rest);` }));
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'application/javascript' : 'text/html' });
		response.end(script ? bundle : '<!doctype html><title>Map marker redraws</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const errors = [];
	const ZOOM_STEPS = 10;
	const steps = {
		typing: async (page) => { await page.locator('.draft').pressSequentially('hello'); },
		'unread page key': async (page) => { await page.locator('button.other').click(); },
		'key one marker reads': async (page) => { await page.locator('button.only').click(); },
		'key every marker compares': async (page) => { await page.locator('button.stop').click(); },
		zoom: async (page) => { await page.evaluate(async (count) => { for (let step = 1; step <= count; step++) { window.markerFixture.zoomTo(11 + step / 10); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); } }, ZOOM_STEPS); }
	};
	const measure = async ({ count, camera = false, expanded = false, slowdown = 1 }) => {
		const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
		try {
			const page = await context.newPage();
			page.setDefaultTimeout(60_000);
			page.on('pageerror', (error) => errors.push(error.message));
			await page.goto(`${origin}/?count=${count}${camera ? '&camera=1' : ''}${expanded ? '&expanded=1' : ''}`);
			await page.waitForFunction((count) => document.querySelectorAll('[data-tt-map-point] strong').length === count, count);
			if (slowdown > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slowdown });
			await page.waitForTimeout(500);
			const quiet = () => page.waitForFunction(() => performance.now() - window.markerFixture.lastAt > 400);
			const result = {};
			for (const [name, act] of Object.entries(steps)) {
				await quiet();
				await page.evaluate(() => window.markerFixture.reset());
				await act(page);
				await page.waitForTimeout(100);
				await quiet();
				result[name] = await page.evaluate(() => {
					const { draws, evaluations, reactMs } = window.markerFixture;
					return { markers: Object.keys(draws).length, draws: Object.values(draws).reduce((sum, value) => sum + value, 0), evaluations, reactMs: Math.round(reactMs * 10) / 10 };
				});
			}
			const shown = await page.evaluate(() => ({ shown: document.querySelector('.shown').textContent, only: document.querySelector('.only:not(button)').textContent, chosen: [...document.querySelectorAll('.chosen')].map((node) => node.closest('[data-tt-map-point]').querySelector('strong').textContent), zoom: [...new Set([...document.querySelectorAll('.zoom')].map((node) => node.textContent))] }));
			return { result, shown };
		} finally { await context.close(); }
	};
	// Random changes to points, page state, item state and zoom. After each, every
	// marker shows what a draw with nothing remembered gives.
	const compare = async (query) => {
		const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
		try {
			const page = await context.newPage();
			page.setDefaultTimeout(60_000);
			page.on('pageerror', (error) => errors.push(error.message));
			await page.addInitScript(() => { window.firstStops = Array.from({ length: 12 }, (_, index) => ({ id: `s${index}`, title: `Stop ${index}`, note: 'a', rank: index, coordinates: [144 + index / 100, -37], visits: [{ minutes: index }], tags: [{ id: 't1', name: 'x' }, { id: `u${index}`, name: 'y' }] })); });
			await page.goto(`${origin}/?mixed=1${query}`);
			const result = await page.evaluate(async (query) => {
				let seed = 20261224;
				const random = (below) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % below; };
				const fixture = window.markerFixture, model = { query: {}, itemStates: {}, map: { zoom: 11 } }, away = [];
				const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
				const markers = () => [...document.querySelectorAll('[data-tt-map-point] .mixed')].map((node) => node.textContent).sort();
				const expected = () => fixture.stops.map((stop) => fixture.fresh(stop.id, model)).sort();
				const settle = async (what) => {
					for (const end = performance.now() + 5_000; performance.now() < end; await wait(4)) if (JSON.stringify(markers()) === JSON.stringify(expected())) return;
					throw new Error(`${query} after ${what}: ${JSON.stringify({ shown: markers(), fresh: expected() })}`);
				};
				const load = () => fixture.runtime.refresh();
				while (!fixture.runtime?.pageId) await wait(10);
				fixture.stops = window.firstStops; load();
				await settle('the first load');
				if (/\|\|/.test(expected().join())) throw new Error(`a part of the marker draws nothing: ${expected()[0]}`);
				const page = (key, value) => { model.query = { ...model.query, [key]: value }; fixture.runtime.setPageQuery({ [key]: value }, true); };
				const actions = {
					'a changed point': () => { const at = random(fixture.stops.length); fixture.stops = fixture.stops.map((stop, index) => index === at ? { ...stop, [['title', 'note'][random(2)]]: `v${random(1000)}`, rank: random(9), visits: [...stop.visits, { minutes: random(60) }].slice(-3) } : stop); load(); },
					'a point that leaves': () => { if (fixture.stops.length > 4) { const at = random(fixture.stops.length); away.push(fixture.stops[at]); fixture.stops = fixture.stops.filter((_, index) => index !== at); load(); } },
					'a point that returns': () => { if (away.length) { const back = away.splice(random(away.length), 1)[0]; fixture.stops = [...fixture.stops, random(2) ? back : { ...back, note: `back ${random(100)}` }]; load(); } },
					'a new order': () => { fixture.stops = [...fixture.stops].reverse(); load(); },
					'a chosen stop': () => page('stop', `s${random(12)}`),
					'a key only the chosen marker reads': () => page('only', String(random(50))),
					'an unread key': () => page(`other${random(3)}`, String(random(50))),
					'an item toggle': () => { const buttons = [...document.querySelectorAll('.mixed button')]; const button = buttons[random(buttons.length)]; const name = button.closest('.mixed').textContent.split('|')[0]; const stop = fixture.stops.find((entry) => entry.title === name); const key = stop.tags[[...button.parentElement.querySelectorAll('button')].indexOf(button)].id; model.itemStates = { ...model.itemStates, [key]: { open: !model.itemStates[key]?.open } }; button.click(); },
					'a zoom': () => { model.map = { zoom: 5 + random(100) / 10 }; fixture.zoomTo(model.map.zoom); }
				};
				const names = Object.keys(actions);
				let compared = 0;
				for (let step = 0; step < 300; step++) {
					// Often two changes at once, so they can land in one draw.
					const now = Array.from({ length: 1 + random(2) }, () => names[random(names.length)]).filter((name, index, all) => index === 0 || (name !== 'an item toggle' && all[0] !== name));
					for (const name of now) actions[name]();
					await settle(`step ${step}, ${now.join(' and ')}`);
					// Nothing that is still on its way may put old content back.
					if (step % 10 === 0) { await wait(30); await settle(`step ${step}, a moment later`); }
					compared += fixture.stops.length;
				}
				return compared;
			}, query);
			console.log(`${result} marker draws equal fresh draws (${query || 'Component'})`);
		} finally { await context.close(); }
	};
	if (process.env.MARKER_REDRAWS_TABLE) {
		for (const expanded of [false, true]) for (const count of [50, 500]) for (const camera of [false, true]) for (const slowdown of [1, 4]) {
			const { result, shown } = await measure({ count, camera, expanded, slowdown });
			console.log(JSON.stringify({ form: expanded ? 'blocks' : 'Component', count, camera, slowdown, ...result, ...(slowdown === 1 ? { shown } : {}) }));
		}
	}
	else {
		const drawn = (result) => Object.fromEntries(Object.entries(result).map(([name, { draws, evaluations }]) => [name, [draws, evaluations]]));
		// [markers drawn, expressions worked out]
		const one = await measure({ count: 50 });
		assert.deepEqual(drawn(one.result), { typing: [0, 0], 'unread page key': [0, 0], 'key one marker reads': [1, 0], 'key every marker compares': [1, 50], zoom: [0, 0] });
		assert.deepEqual(one.shown, { shown: 'hello|s3|1', only: 'Only 1', chosen: ['Stop 3'], zoom: [] });
		const camera = await measure({ count: 50, camera: true });
		assert.deepEqual(camera.shown.zoom, ['12'], 'every marker shows the last zoom');
		const { draws, evaluations } = camera.result.zoom;
		assert.ok(draws >= 50 && draws <= 50 * ZOOM_STEPS, `${draws} draws for ${ZOOM_STEPS} zoom frames`);
		assert.equal(evaluations, 0, 'the zoom works out no expression that does not read it');
		// Marker blocks on a page follow the keys their blocks name, all together.
		const blocks = await measure({ count: 50, expanded: true });
		assert.deepEqual(drawn(blocks.result)['unread page key'], [0, 0]);
		assert.deepEqual(drawn(blocks.result).zoom, [0, 0]);
		assert.deepEqual(blocks.shown, one.shown);
		for (const query of ['', '&camera=1', '&camera=1&whole=1', '&expanded=1', '&expanded=1&camera=1', '&expanded=1&whole=1']) await compare(query);
	}
	assert.deepEqual(errors, []);
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
