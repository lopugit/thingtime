// Real-browser checks of tt-mapbox markerOverlap: "group". Markers that would
// cover each other become one fixed marker and a grid of the same elements,
// which a press opens over the map when a closer zoom cannot part them.
// Synthetic data and a flat stand-in for the map SDK
// (scripts/map-marker-overlap.browser.tsx); no token or network.
// Usage: npm run test:map-marker-overlap:browser -- [screenshot directory]
//   MARKER_OVERLAP_TABLE=1 also prints frame times for 110 and 500 markers.
//   MARKER_OVERLAP_ONLY=place runs the placed names alone; with a screenshot
//   directory it also saves their pictures there as before-<width>.jpg ("hide")
//   and after-<width>.jpg ("place"), and for boxes with a compact form as
//   after-<width>-boxes.jpg (one form) and compact-<width>.jpg (two forms).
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
	.draft { width: 70px; } .plain { box-sizing: border-box; } .plain:hover { outline: 2px solid; }
	.pin { position: relative; } .name { position: absolute; top: calc(100% + 3px); left: 50%; translate: -50% 0; padding: 0 6px; border-radius: 7px; background: var(--tt-card, #fff); color: var(--tt-ink, #16161a); box-shadow: 0 0 0 1px var(--tt-border, #dcdce2); font: 600 11px/17px system-ui; white-space: nowrap; }
	.name.box { box-sizing: border-box; width: 180px; height: 56px; padding: 2px 8px; text-align: left; overflow: hidden; } .name.box > * { display: block; overflow: hidden; text-overflow: ellipsis; }
	.set { position: relative; display: block; } .name.tall { width: 120px; max-height: 38px; overflow: auto; white-space: normal; text-align: left; }
	.mapboxgl-control-container > div { position: absolute; z-index: 2; pointer-events: none; } .mapboxgl-ctrl { pointer-events: auto; background: var(--tt-card, #fff); font: 11px/18px system-ui; padding: 0 5px; }
	.mapboxgl-ctrl-top-right { top: 10px; right: 10px; } .mapboxgl-ctrl-bottom-right { right: 0; bottom: 0; } .mapboxgl-ctrl:has(button) { padding: 0; border-radius: 4px; box-shadow: 0 0 0 2px #0002; } .mapboxgl-ctrl button { display: block; width: 29px; height: 29px; border: 0; background: none; color: inherit; font-size: 18px; }
	[aria-label="Places"] { overflow: hidden; } .pin[aria-label^="Address"] { min-width: 14px; height: 14px; padding: 0; }
</style><div id="root"></div><script type="module" src="/fixture.js"></script>`;
let browser, server;
const done = async () => {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
};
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
	const sizes = { desktop: { width: 1280, height: 720 }, phone: { width: 360, height: 780 }, tablet: { width: 768, height: 1024 }, wide: { width: 1440, height: 900 } };
	const open = async (query, size = 'desktop', options = {}) => {
		const context = await browser.newContext({ viewport: sizes[size], serviceWorkers: 'block', ...options });
		const page = await context.newPage();
		page.setDefaultTimeout(30_000);
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(`${origin}/p/overlap?${query}`);
		await page.waitForFunction(() => (window.overlapFixture.markers ?? window.overlapFixture.points.length) === document.querySelectorAll('div[data-tt-map-point] :is(button, .plain)').length);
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
				shown: getComputedStyle(node.querySelector('.tt-map-overlap-grid')).visibility === 'visible',
				members: [...node.querySelectorAll('.tt-map-overlap-grid > [data-tt-map-point] > [data-tt-map-marker-visual]')].map((member) => ({ ...box(member), label: member.querySelector('button').getAttribute('aria-label') }))
			})),
			view: box(document.querySelector('[aria-label="Places"]'))
		};
	});
	const meets = (a, b) => a.left < b.right - 0.6 && b.left < a.right - 0.6 && a.top < b.bottom - 0.6 && b.top < a.bottom - 0.6;
	const assertApart = ({ loose, sets: every, view }, message) => {
		const sets = every.filter(({ shown }) => shown);
		const outer = [...loose, ...every.map(({ fixed }) => fixed), ...sets.map(({ grid }) => grid)];
		for (const { side, shown } of every) assert.equal(shown, side !== 'none', message);
		for (const { grid } of sets) assert.ok(grid.left >= view.left - 1 && grid.right <= view.right + 1 && grid.top >= view.top - 1 && grid.bottom <= view.bottom + 1, `${message}: a grid leaves the map`);
		for (const boxes of [outer, ...sets.map(({ members }) => members)])
			boxes.forEach((a, index) => boxes.slice(index + 1).forEach((b) => assert.ok(!meets(a, b), `${message}: two boxes overlap ${JSON.stringify([a, b])}`)));
		for (const { grid, members } of sets) for (const member of members)
			assert.ok(member.left >= grid.left - 1 && member.right <= grid.right + 1 && member.top >= grid.top - 1 && member.bottom <= grid.bottom + 1, `${message}: a member leaves its grid`);
	};

	// markerOverlapLabels: "place". Every name shows, moved clear of the markers,
	// the grids, the map's buttons and the other names, and tied to its marker.
	const labelled = (page) => page.evaluate(() => {
		const box = (node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
		return {
			names: [...document.querySelectorAll('[data-tt-map-overlap-label]')].map((node) => {
				const owner = node.closest('div[data-tt-map-point], [data-tt-map-overlap]'), set = owner.matches('[data-tt-map-overlap]'), style = getComputedStyle(node);
				return { name: node.textContent, set, state: owner.dataset.label, form: owner.dataset.labelForm ?? 'full', selected: owner.hasAttribute('data-selected-label'), inGrid: !!node.closest('.tt-map-overlap-grid'), drawn: style.clipPath === 'none' && style.visibility === 'visible', moved: !!node.style.translate, at: node.style.translate, tie: parseFloat(owner.querySelector(':scope > .tt-map-overlap-label-tie')?.style.width ?? '') || 0, box: box(node), own: box(owner.querySelector(set ? '.tt-map-overlap-marker' : '[data-tt-map-marker-visual]')) };
			}),
			ties: document.querySelectorAll('.tt-map-overlap-label-tie').length,
			controls: [...document.querySelectorAll('.mapboxgl-ctrl')].map(box)
		};
	});
	/** What holds for placed names in any view; returns the counts. */
	const assertPlaced = async (page, message, { room = false, forms = false } = {}) => {
		const drawn = await layout(page), { names, ties, controls } = await labelled(page), { view } = drawn;
		const free = names.filter(({ inGrid }) => !inGrid), same = (a, b) => Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.right - b.right) < 1 && Math.abs(a.bottom - b.bottom) < 1;
		const solid = [...drawn.loose, ...drawn.sets.flatMap(({ fixed, grid, shown }) => (shown ? [fixed, grid] : [fixed])), ...controls];
		// A marker outside the map keeps its name as drawn; the placer answers for the others.
		const away = ({ own }) => !meets(own, view), inside = ({ box }) => box.left >= view.left - 1 && box.right <= view.right + 1 && box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
		const reach = Math.min(view.right - view.left, view.bottom - view.top) / 4;
		let crowded = 0, onMarker = 0, still = 0, longest = 0, tight = 0;
		assert.ok(free.length > 0, message);
		for (const label of free) {
			// The form is the page's: a box of 180 by 56 in full and of 96 by 24 compact. Without a free place a name is compact.
			if (forms && !label.set) assert.deepEqual([Math.round(label.box.right - label.box.left), Math.round(label.box.bottom - label.box.top)], label.form === 'compact' ? [96, 24] : [180, 56], `${message}: ${label.name} has the size of its form (${label.form})`);
			else if (!forms) assert.equal(label.form, 'full', `${message}: ${label.name} has one form`);
			if (forms && !label.set && !label.selected && label.state === 'crowded') assert.equal(label.form, 'compact', `${message}: ${label.name} has no free place and is compact`);
			tight += label.form === 'compact' && label.state === 'placed' && !away(label) ? 1 : 0;
			assert.ok(['placed', 'crowded'].includes(label.state) && label.drawn, `${message}: ${label.name} shows (${label.state})`);
			assert.equal(label.tie > 0, label.moved, `${message}: ${label.name} has a tie when it moved, and only then`);
			if (away(label)) { assert.deepEqual([label.state, label.moved], ['placed', false], `${message}: ${label.name}, outside the map, stays as drawn`); continue; }
			if (label.moved) assert.ok(inside(label), `${message}: ${label.name} was moved out of the map`);
			// Its tie is the move and the way from the marker to where the page drew the name.
			assert.ok(label.tie <= reach + Math.hypot(label.box.right - label.box.left + label.own.right - label.own.left, label.box.bottom - label.box.top + label.own.bottom - label.own.top), `${message}: ${label.name} moved ${label.tie} pixels`);
			longest = Math.max(longest, label.tie);
			const covered = solid.filter((other) => !same(other, label.own) && meets(other, label.box));
			// Without a free place it still lies inside the map.
			assert.ok(inside(label), `${message}: ${label.name} leaves the map`);
			if (label.state === 'crowded') { crowded++; onMarker += covered.length ? 1 : 0; continue; }
			still += label.moved ? 0 : 1;
			assert.deepEqual(covered, [], `${message}: ${label.name} covers a marker, a grid or a button`);
			assert.ok(inside(label), `${message}: ${label.name} leaves the map`);
		}
		free.forEach((a, index) => free.slice(index + 1).forEach((b) => assert.ok(!meets(a.box, b.box) || a.state === 'crowded' || b.state === 'crowded' || (away(a) && away(b)), `${message}: ${a.name} and ${b.name} had room and still meet`)));
		// A name in a grid shows on demand; nothing else is hidden and no tie is left behind.
		for (const label of names) if (label.inGrid) assert.ok(['hidden', 'selected'].includes(label.state), `${message}: ${label.name} in a grid`);
		const shown = free.filter((label) => !away(label)).length;
		assert.equal(ties, free.filter(({ moved }) => moved).length, `${message}: one tie for each moved name`);
		for (const set of names.filter(({ set }) => set)) assert.ok(set.drawn, `${message}: the name of a fixed marker shows`);
		if (room) assert.deepEqual([crowded, onMarker], [0, 0], `${message}: there is room for every name`);
		return { names: shown, sets: drawn.sets.length, still, moved: shown - still - crowded, crowded, onMarker, longest: Math.round(longest), full: shown - crowded - tight, compact: tight };
	};
	const picture = async (page, name) => { if (shots) await page.locator('[aria-label="Places"]').screenshot({ path: join(shots, `${name}.jpg`), type: 'jpeg', quality: 72 }); };
	const stops = (labels, count = 60) => `named=${count}&overlap=group&labels=${labels}&order=point.markerLabel&controls&setname`;
	const counts = ({ names, sets, still, moved, crowded, onMarker, longest }) => `${names} names in the map, ${sets} sets: ${still} where the page drew them, ${moved} moved to a free place, ${crowded} without a free place (${onMarker} of those touch a marker), longest tie ${longest} px`;
	for (const [size, room] of [['phone', false], ['tablet', false], ['desktop', true], ['wide', true]]) {
		const { width } = sizes[size], name = `placed names at ${width}`;
		const before = await open(stops('hide'), size), hidden = await labelled(before);
		await picture(before, `before-${width}`);
		assert.ok((room || hidden.names.some(({ state, inGrid }) => state === 'hidden' && !inGrid)) && hidden.ties === 0, `${name}: "hide" still hides, and ties nothing`);
		for (const label of hidden.names) if (label.state === 'hidden') assert.equal(label.drawn, false, `${name}: ${label.name} is hidden`);
		await before.context().close();

		const page = await open(stops('place'), size);
		await picture(page, `after-${width}`);
		assertApart(await layout(page), name);
		const first = await assertPlaced(page, name, { room });
		assert.ok(first.names >= 12 && first.sets >= 3 && first.moved > 0, `${name}: ${JSON.stringify(first)}`);
		console.log(`${name}: ${counts(first)}`);
		// A small pan moves no name that still has its place.
		const offsets = async () => new Map((await labelled(page)).names.filter(({ inGrid }) => !inGrid).map(({ name, box, own }) => [name, [Math.round(box.left - own.left), Math.round(box.top - own.top)].join()]));
		const still = await offsets();
		await page.evaluate(() => { const { map } = window.overlapFixture; map.jumpTo({ center: [map.center[0] + 3 / map.scale, map.center[1]] }); });
		await settle(page);
		await assertPlaced(page, `${name} after a pan`);
		const jumped = [...await offsets()].filter(([label, at]) => still.get(label) !== at).length;
		assert.ok(jumped <= first.names / 4, `${name}: ${jumped} of ${first.names} names jumped on a pan of 3 pixels`);
		// Zooming in and out leaves no name and no tie behind.
		for (const to of [9.5, 11, 12.5, 10]) { await zoom(page, to); assertApart(await layout(page), `${name} at zoom ${to}`); await assertPlaced(page, `${name} at zoom ${to}`); }
		// While a gesture zooms no name is placed; they are when it ends.
		await page.evaluate(async () => {
			const { map } = window.overlapFixture;
			map.startZoom();
			for (let step = 1; step <= 10; step++) { map.step({ zoom: 10 + step / 50 }, step === 10); await new Promise(requestAnimationFrame); }
		});
		await settle(page);
		await assertPlaced(page, `${name} after a gesture`);
		// Selecting another stop: its name is raised and still chooses first.
		await page.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints(points.map((point, index) => ({ ...point, selected: index === 30 }))); });
		await settle(page);
		await assertPlaced(page, `${name} with another stop selected`);
		const chosen = await page.evaluate(() => { const { label } = window.overlapFixture.points[30]; return { label, loose: !document.querySelector(`.pin[aria-label="${label}"]`).closest('.tt-map-overlap-grid') }; });
		assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.mapboxgl-canvas-container > [data-tt-map-point][data-selected-label]')].map((node) => [node.querySelector('.pin').getAttribute('aria-label'), getComputedStyle(node).zIndex])), chosen.loose ? [[chosen.label, '9998']] : [], name);
		// Names that grow are measured and placed again.
		await page.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints(points.map((point) => ({ ...point, label: `${point.label} and more` }))); });
		await settle(page);
		await assertPlaced(page, `${name} with longer names`);
		await page.context().close();
	}
	// Names as large as a box of three lines: fewer of them fit.
	for (const size of ['phone', 'tablet', 'desktop', 'wide']) for (const labels of ['hide', 'place']) {
		const boxes = await open(`${stops(labels)}&box`, size), { width } = sizes[size];
		await picture(boxes, `${labels === 'hide' ? 'before' : 'after'}-${width}-boxes`);
		if (labels === 'place') console.log(`placed boxes of 180 by 56 at ${width}: ${counts(await assertPlaced(boxes, `placed boxes at ${width}`))}`);
		await boxes.context().close();
	}
	// Names with a compact form, which the page's own rules draw: a name without a free place in full shows in it.
	const formsOf = async (page) => new Map((await labelled(page)).names.filter(({ inGrid, set }) => !inGrid && !set).map(({ name, form, at }) => [name, { form, at }]));
	const passes = (page) => page.evaluate(() => window.overlapFixture.frames.length);
	/** How many passes something starts; the wait uses no animation frame of the page. */
	const passesOf = async (page, act) => { const from = await passes(page); await page.evaluate(act); await page.waitForTimeout(700); return await passes(page) - from; };
	const zoomed = () => { const { map } = window.overlapFixture; map.jumpTo({ zoom: map.zoom + 0.5 }); }, panned = () => { const { map } = window.overlapFixture; map.jumpTo({ center: [map.center[0] + 3 / map.scale, map.center[1]] }); };
	const renamed = () => { const { points, setPoints } = window.overlapFixture; setPoints(points.map((point) => ({ ...point, label: `${point.label} now` }))); };
	for (const size of ['phone', 'tablet', 'desktop', 'wide']) {
		const { width } = sizes[size], name = `compact names at ${width}`;
		const page = await open(`${stops('place')}&box&compact`, size), plain = await open(`${stops('place')}&box`, size);
		await picture(page, `compact-${width}`);
		const first = await assertPlaced(page, name, { forms: true }), before = await assertPlaced(plain, `${name}, without rules for it`);
		console.log(`${name}: ${first.names} names in the map: ${first.full} placed in full, ${first.compact} placed compact, ${first.crowded} without a free place (${first.onMarker} of those touch a marker); with one form: ${before.names - before.crowded} placed, ${before.crowded} without a free place`);
		assert.ok(first.compact > 0 && first.crowded < before.crowded, `${name}: the compact form finds places: ${JSON.stringify(first)}`);
		// A map at rest places nothing again: the switch between the forms starts no pass.
		assert.equal(await passesOf(page, () => {}), 0, `${name}: at rest no pass`);
		// A pan keeps every form, and starts as many passes as without a compact form.
		const forms = await formsOf(page);
		assert.equal(await passesOf(page, panned), await passesOf(plain, panned), `${name}: a pan starts no further pass`);
		let switched = 0;
		for (const [label, { form, at }] of await formsOf(page)) {
			const was = forms.get(label);
			if (!was || was.form === form) continue;
			switched++;
			// The form is held with the place.
			assert.notEqual(at, was.at, `${name}: ${label} kept its place and went from ${was.form} to ${form}`);
		}
		console.log(`${name}: ${switched} names switched form on a pan of 3 pixels`);
		assert.equal(switched, 0, `${name}: no form switches on a pan of 3 pixels`);
		await assertPlaced(page, `${name} after a pan`, { forms: true });
		// A screen reader gets every line in both forms.
		for (const form of ['compact', 'full']) {
			const marker = page.locator(`div[data-tt-map-point]:is([data-label="placed"], [data-label="crowded"])${form === 'compact' ? '[data-label-form="compact"]' : ':not([data-label-form])'} button`).first();
			if (await marker.count()) assert.match(await marker.ariaSnapshot(), /button "\d+ .+ Stop \d+, 25 minutes Ring the bell twice"/, `${name}: the ${form} form keeps the whole name`);
		}
		// What the names say changes: both forms are measured again, in one pass as without a compact form.
		assert.equal(await passesOf(page, renamed), await passesOf(plain, renamed), `${name}: new text starts no further pass`);
		const renewed = await assertPlaced(page, `${name} with new text`, { forms: true });
		assert.ok(renewed.compact > 0, `${name} with new text: ${JSON.stringify(renewed)}`);
		assert.equal(await passesOf(page, () => {}), 0, `${name}: at rest after new text`);
		// After a zoom the forms are chosen again, with as many passes as without a compact form.
		assert.equal(await passesOf(page, zoomed), await passesOf(plain, zoomed), `${name}: a zoom starts no further pass`);
		await assertPlaced(page, `${name} after a zoom`, { forms: true });
		await page.context().close(); await plain.context().close();
	}
	// A page that draws a compact name in full under the pointer, with the focus and when its marker is selected.
	{
	const lively = await open(`${stops('place')}&box&compact=hover`, 'desktop');
	assert.ok((await assertPlaced(lively, 'full under the pointer', { forms: true })).compact > 0);
	// A compact name that nothing lies on.
	const calm = await formsOf(lively), [hovered, title, key] = await lively.evaluate(() => [...document.querySelectorAll('div[data-tt-map-point][data-label="placed"][data-label-form="compact"] [data-tt-map-overlap-label]')].flatMap((node) => {
		const { left, top, width, height } = node.getBoundingClientRect();
		return node.contains(document.elementFromPoint(left + width / 2, top + height / 2)) ? [[node.textContent, node.querySelector('b').textContent, node.closest('div[data-tt-map-point]').getAttribute('data-tt-map-point')]] : [];
	})[0]);
	const one = lively.locator(`div[data-tt-map-point='${key}']`), name = one.locator('[data-tt-map-overlap-label]'), size = async () => { const { width, height } = await name.boundingBox(); return [Math.round(width), Math.round(height)]; };
	const away = async () => { await lively.mouse.move(700, 715); await lively.waitForTimeout(700); };
	assert.deepEqual(await size(), [96, 24]);
	let from = await passes(lively);
	await name.hover();
	await lively.waitForTimeout(700);
	// It grows, and that is all: no pass, the same form and name, and no other name changes form or place.
	assert.deepEqual([await size(), await one.getAttribute('data-label-form'), await passes(lively) - from], [[180, 56], 'compact', 0], 'under the pointer the name is whole, still compact for the map, and nothing is placed');
	assert.match(await one.locator('button').ariaSnapshot(), /button "\d+ .+ Stop \d+, 25 minutes Ring the bell twice"/);
	assert.deepEqual(await formsOf(lively), calm, 'under the pointer: no name changes form or place');
	// The map measures every name again while the pointer rests on this one: its compact size is still the compact one.
	await lively.evaluate(renamed);
	await lively.waitForTimeout(700);
	assert.deepEqual([await size(), await one.getAttribute('data-label-form')], [[180, 56], 'compact'], 'measured under the pointer: still compact for the map');
	from = await passes(lively);
	await away();
	assert.deepEqual([await size(), await passes(lively) - from], [[96, 24], 0], 'the pointer left: compact again, and nothing is placed');
	assert.ok((await assertPlaced(lively, 'after the pointer left', { forms: true })).compact > 0);
	// Selected, the page draws it in full: both sizes are the same, and it is placed first with one form.
	const renamedPoints = await lively.evaluate(() => window.overlapFixture.points.map((point) => ({ ...point, label: `${point.label} now` })));
	await lively.evaluate(({ points, title }) => window.overlapFixture.setPoints(points.map((point) => ({ ...point, selected: point.label === `${title} now` }))), { points: renamedPoints, title });
	await lively.waitForTimeout(700);
	assert.deepEqual([await one.locator('button').getAttribute('aria-pressed'), await one.getAttribute('data-label-form'), await one.getAttribute('data-selected-label'), await size()], ['true', null, '', [180, 56]], 'selected: whole, with one form');
	await assertPlaced(lively, 'a selected name in full', { forms: true });
	assert.equal(await passesOf(lively, () => {}), 0, 'a selected name in full: at rest no pass');
	// No longer selected, it is measured again and has its two forms: full only where that is free.
	await lively.evaluate((points) => window.overlapFixture.setPoints(points), renamedPoints);
	await lively.waitForTimeout(700);
	assert.deepEqual([await one.locator('button').getAttribute('aria-pressed'), await one.getAttribute('data-selected-label')], ['false', null]);
	assert.deepEqual(await size(), await one.getAttribute('data-label-form') === 'compact' ? [96, 24] : [180, 56], 'no longer selected: the size of its form');
	await assertPlaced(lively, 'no longer selected', { forms: true });
	await lively.context().close();
	}
	// A page that animates between the forms: the sizes in between place nothing again.
	const slow = await open(`${stops('place')}&box&compact=slow`, 'desktop');
	await slow.waitForTimeout(600);
	assert.equal(await passesOf(slow, () => {}), 0, 'a transition between the forms: at rest no pass');
	assert.ok((await assertPlaced(slow, 'a transition between the forms', { forms: true })).compact > 0);
	await slow.evaluate(zoomed);
	await slow.waitForTimeout(900);
	assert.equal(await passesOf(slow, () => {}), 0, 'a transition between the forms: at rest after a zoom');
	await assertPlaced(slow, 'a transition between the forms, after a zoom', { forms: true });
	await slow.context().close();
	// Fewer stops on a phone: room for most names.
	for (const labels of ['hide', 'place']) {
		const fewer = await open(stops(labels, 24), 'phone');
		await picture(fewer, `${labels === 'hide' ? 'before' : 'after'}-360-fewer`);
		if (labels === 'place') console.log(`placed names, 24 stops at 360: ${counts(await assertPlaced(fewer, 'placed names, 24 stops at 360'))}`);
		await fewer.context().close();
	}
	// The name of a fixed marker scrolls by itself: the map neither zooms nor counts a press.
	const scroll = await open('named=24&overlap=group&labels=place&order=point.markerLabel&setname=tall', 'desktop');
	await assertPlaced(scroll, 'a name that scrolls');
	const list = await scroll.evaluate(() => { const node = document.querySelector('.tt-map-overlap .tall'), { left, top, right, bottom } = node.getBoundingClientRect(); return { x: (left + right) / 2, y: (top + bottom) / 2, scrolls: node.scrollHeight > node.clientHeight, hit: document.elementFromPoint((left + right) / 2, (top + bottom) / 2) === node }; });
	assert.deepEqual([list.scrolls, list.hit], [true, true]);
	const mapZoom = () => scroll.evaluate(() => window.overlapFixture.map.zoom);
	await scroll.mouse.move(list.x, list.y);
	await scroll.mouse.wheel(0, 40);
	await scroll.waitForFunction(() => document.querySelector('.tt-map-overlap .tall').scrollTop > 0);
	assert.equal(await mapZoom(), 10, 'the wheel scrolls the name and the map stays');
	await scroll.mouse.click(list.x, list.y);
	await settle(scroll);
	assert.equal(await mapZoom(), 10, 'a press on the name is not a press on the fixed marker');
	// The same press and the same wheel beside the name do reach the map.
	await scroll.locator('.tt-map-overlap-face').first().click({ position: { x: 5, y: 5 } });
	await settle(scroll);
	const closer = await mapZoom();
	assert.ok(closer > 10, 'a press on the fixed marker itself zooms in');
	await scroll.mouse.move(4, 4);
	await scroll.mouse.wheel(0, 40);
	await scroll.waitForFunction((from) => window.overlapFixture.map.zoom < from, closer);
	await scroll.context().close();
	// Stops that markerGroupPath joined are one marker with one name, placed like any other.
	const joined = await open(`${stops('place', 24)}&joined`, 'desktop');
	const sites = await assertPlaced(joined, 'joined stops');
	assert.equal(await joined.evaluate(() => document.querySelectorAll('[data-tt-map-point] [data-tt-map-overlap-label]').length), 22);
	assert.ok(sites.names > 0);
	await joined.context().close();
	// One layout pass with every name placed, on a phone four times slower.
	for (const [labels, more] of [['hide', ''], ['place', ''], ['place', '&box&compact']]) {
		const slow = await open(stops(labels) + more, 'phone');
		const session = await slow.context().newCDPSession(slow);
		await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
		const times = await slow.evaluate(async () => {
			const { map, frames } = window.overlapFixture, work = [];
			for (let step = 1; step <= 21; step++) {
				frames.length = 0;
				map.jumpTo({ center: [map.center[0] + 2 / map.scale, map.center[1]] });
				await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
				work.push(frames.reduce((total, time) => total + time, 0));
			}
			return work.sort((a, b) => a - b);
		});
		console.log(`60 names at 360, 4x slower, "${labels}"${more ? ', boxes with a compact form' : ''}: median ${times[10].toFixed(1)} ms, longest ${times[20].toFixed(1)} ms of script for the layout after a move`);
		// The pass that measures both forms of every name again and places them all.
		if (more) console.log(`60 names at 360, 4x slower: ${(await slow.evaluate(async () => {
			const { points, setPoints, frames } = window.overlapFixture;
			frames.length = 0;
			setPoints(points.map((point) => ({ ...point, label: `${point.label} now` })));
			await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
			return frames.reduce((total, time) => total + time, 0);
		})).toFixed(1)} ms of script for the pass that measures both forms of every name again`);
		await slow.context().close();
	}
	if (process.env.MARKER_OVERLAP_ONLY === 'place') {
		assert.deepEqual(errors, []);
		console.log('Map marker overlap, placed names: ok');
		await done();
		process.exit(0);
	}

	// A marker drawn small keeps its full-size box. That box lies over the next
	// marker, on the map and in a grid, and must not take its pointer. What it
	// draws does, also without a button.
	for (const query of ['', '&overlap=group&spot', '&plain', '&plain&overlap=group&spot']) for (const size of ['desktop', 'phone']) {
		const page = await open(`scale=0.25${query}`, size), name = `marker boxes let the pointer through ${size}${query}`;
		const pins = await page.evaluate(() => [...document.querySelectorAll('div[data-tt-map-point]')].map((anchor) => {
			const pin = anchor.querySelector('.pin'), at = pin.getBoundingClientRect(), x = (at.left + at.right) / 2, y = (at.top + at.bottom) / 2;
			const boxes = [...document.querySelectorAll('div[data-tt-map-point]')].filter((other) => {
				const box = other.getBoundingClientRect();
				return other !== anchor && box.left < x && x < box.right && box.top < y && y < box.bottom;
			});
			return { label: pin.getAttribute('aria-label') ?? pin.title, x, y, inGrid: !!anchor.closest('.tt-map-overlap-grid'), covered: boxes.length > 0, own: document.elementFromPoint(x, y)?.closest('.pin') === pin };
		}));
		// Without the option the tight group is drawn on top of itself.
		const apart = pins.filter(({ label, inGrid }) => inGrid || ['Place 1', 'Place 4'].includes(label));
		assert.equal(apart.length, query.includes('group') ? 6 : 2, name);
		assert.ok(apart.every(({ covered }) => covered), `${name}: each centre lies in another marker's box`);
		assert.deepEqual(apart.filter(({ own }) => !own).map(({ label }) => label), [], name);
		// Left of Place 1's drawing, still in its box, is the map.
		const first = apart.find(({ label }) => label === 'Place 1');
		assert.deepEqual(await page.evaluate(({ x, y }) => {
			const box = document.querySelector('div[data-tt-map-point*="\\"p1\\""]').getBoundingClientRect();
			return [box.left < x && x < box.right && box.top < y && y < box.bottom, document.elementFromPoint(x, y).className];
		}, { x: first.x - 10, y: first.y }), [true, 'mapboxgl-canvas-container'], name);
		for (const { label, x, y } of apart) {
			if (query.includes('plain')) {
				await page.mouse.move(x, y);
				assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.plain')].filter((node) => getComputedStyle(node).outlineStyle === 'solid').map(({ title }) => title)), [label], `${name}: hover`);
				continue;
			}
			await page.mouse.click(x, y);
			await page.waitForURL(new RegExp(`place=p${label.slice(6)}(&|$)`));
		}
		await page.context().close();
	}

	// A chosen point stands in the middle of what fitPadding leaves free.
	for (const [query, x, y] of [['', 0.5, 0.5], ['&percent', 0.5, 0.32]]) for (const size of ['desktop', 'phone']) {
		const page = await open(`focus${query}`, size), name = `a chosen point ${size}${query}`;
		const [at, view, camera] = await page.evaluate(() => {
			const middle = (box) => [(box.left + box.right) / 2, (box.top + box.bottom) / 2], host = document.querySelector('[aria-label="Places"]');
			return [middle(document.querySelector('[aria-label="Place 1"]').getBoundingClientRect()), [host.clientWidth, host.clientHeight], window.overlapFixture.map.zoom];
		});
		assert.ok(Math.abs(at[0] - view[0] * x) < 2 && Math.abs(at[1] - view[1] * y) < 2, `${name}: ${at} in ${view}`);
		assert.equal(camera, 11, name);
		await shot(page, `focus${query ? '-padded' : ''}-${size}`);
		await page.context().close();
	}

	// Under a sheet that is dragged away, overlayPadding frees the lower part of the
	// map for grids. The map stays where the visitor left it.
	for (const size of ['desktop', 'phone']) {
		const page = await open('overlap=group&spot&sheet', size), name = `overlayPadding ${size}`;
		await page.evaluate(() => { const { map } = window.overlapFixture; map.jumpTo({ center: [map.center[0] + 10 / map.scale, map.center[1]] }); });
		await settle(page);
		const camera = () => page.evaluate(() => { const { center, zoom, fits } = window.overlapFixture.map; return { center, zoom, fits: fits.length }; });
		const before = await camera();
		assert.ok(before.fits > 0, `${name}: the map fits its points once`);
		const steps = [[undefined, 0], [{ top: 0, right: 0, bottom: 64, left: 0 }, 64], ['full', null], [{ top: 0, right: 0, bottom: '10%', left: 0 }, 0.1], [null, 0]];
		for (const [overlay, cover] of steps) {
			await page.evaluate((overlay) => window.overlapFixture.setOverlay(overlay === 'full' ? { top: 0, right: 0, bottom: document.querySelector('[aria-label="Places"]').clientHeight, left: 0 } : overlay), overlay);
			await settle(page);
			const at = `${name} ${JSON.stringify(overlay)}`, { sets: [set, ...more], view } = await layout(page), height = view.bottom - view.top;
			assert.equal(more.length, 0, at);
			assert.ok(set.fixed.top > view.top + height * 0.35, `${at}: the group lies under the sheet`);
			assert.equal(set.shown, !!cover, at);
			if (cover) assert.ok(set.grid.bottom <= view.bottom - (cover < 1 ? cover * height : cover) + 1, `${at}: the grid stays clear`);
			assert.deepEqual(await camera(), before, `${at}: the map stays`);
			await shot(page, `overlay-${overlay === undefined ? 'before' : overlay === null ? 'null' : cover === null ? 'full' : cover < 1 ? 'percent' : 'pixels'}-${size}`);
		}
		await page.context().close();
	}

	// Without the option, and with "allow", a map draws what it drew before the
	// option existed: this markup is from the commit before it (8de2bfdc9c), with
	// the pointer-events that the stand-in now writes as the SDK does. A
	// child with some other part still draws in each marker.
	const before = '<div class="mapboxgl-canvas-container"><div data-tt-map-point="[&quot;&quot;,&quot;p1&quot;]" class="mapboxgl-marker" style="--tt-map-marker-scale: 1; transform: translate(89.2225px, 467.564px) translate(-50%, -50%); pointer-events: auto;">' +
		'<div data-tt-map-marker-visual="" style="--tt-map-marker-min-target: 44px; transform: scale(1); transform-origin: center center;">' +
		'<button type="button" data-tt-action="$ui" data-tt-action-inputs="{&quot;op&quot;:&quot;query&quot;,&quot;params&quot;:{&quot;place&quot;:&quot;p1&quot;}}" aria-label="Place 1" class="pin" style="background: rgb(180, 85, 45);"><span>1</span></button>' +
		'<i>note 1</i></div></div></div>';
	for (const query of ['', '&overlap=allow']) {
		const page = await open(`count=1&other${query}`);
		assert.equal(await page.evaluate(() => document.querySelector('[aria-label="Places"]').innerHTML.replace(/ (id|data-block-id)="[^"]*"/g, '')), before);
		await page.context().close();
		const seven = await open(query);
		assert.equal((await layout(seven)).loose.length, 7);
		assert.equal(await seven.locator('[data-tt-map-overlap]').count(), 0);
		if (query) await shot(seven, 'before-4');
		await seven.context().close();
	}
	const noted = await open('overlap=group&other&slot');
	assert.equal(await noted.locator('[data-tt-map-marker-visual] i').count(), 7, 'with the option too');
	await noted.context().close();

	// The sets follow from the view alone, not from the views before it: a label
	// is measured with the content it has, also when its width follows the count.
	const seen = async (page) => (await layout(page)).sets.map(({ side, text, members, fixed }) => [side, text, Math.round(fixed.right - fixed.left), members.map(({ label }) => label)]);
	const pair = await open('overlap=group&wide&four');
	assert.deepEqual((await seen(pair)).map(([, , width, members]) => [width, members]), [[44, ['Place 1', 'Place 2']]]);
	await zoom(pair, 1);
	assert.deepEqual((await seen(pair)).map(([, , width, members]) => [width > 200, members.length]), [[true, 4]]);
	await zoom(pair, 10);
	assert.deepEqual((await seen(pair)).map(([, , width, members]) => [width, members]), [[44, ['Place 1', 'Place 2']]], 'zoomed in again');
	await pair.context().close();
	const walked = await open('overlap=group&wide&count=60');
	for (const at of [9, 14, 10, 9.7, 10.5, 10.2, 12, 9.9, 10.3, 9.8, 11, 10.1]) {
		await zoom(walked, at);
		const fresh = await open(`overlap=group&wide&count=60&zoom=${at}`);
		// A grid may keep the side it had, so only the side can differ.
		const sets = async (page) => (await seen(page)).map(([, ...rest]) => rest);
		assert.deepEqual(await sets(walked), await sets(fresh), `zoomed to ${at} and opened there`);
		assertApart(await layout(walked), `wide labels at zoom ${at}`);
		await fresh.context().close();
	}
	await walked.context().close();
	// Changed data keeps the measured size of a set that stays on screen: at 44 px
	// this one would have room on its right.
	const near = await open('overlap=group&wide&at=near');
	const measured = await seen(near);
	assert.equal(measured[0][0], 'left');
	await near.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints([...points, { ...points[0], id: 'far', label: 'Far', coordinates: [100, 0] }]); });
	await settle(near);
	assert.deepEqual(await seen(near), measured, 'the same sets after a far point was added');
	assertApart(await layout(near), 'after a far point was added');
	await near.context().close();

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
	// 51 in one spot on a phone: other markers are in the way of so large a grid.
	const above = await open('overlap=group&tight=51', 'phone');
	const tall = await layout(above);
	assert.deepEqual(tall.sets.map(({ side, text }) => [side, text]), [['none', '51']]);
	assertApart(tall, 'no room');
	await shot(above, 'no-room-51-360');
	await above.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints(points.slice(0, 51)); });
	await settle(above);
	assert.equal((await layout(above)).sets[0].side, 'above');
	assertApart(await layout(above), 'above');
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

	// Where a closer zoom cannot part the markers, a press opens their grid over the map.
	const opened = (page) => page.evaluate(() => {
		const node = document.querySelector('[data-side="open"]'), box = (node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
		const { map } = window.overlapFixture, expanded = [...document.querySelectorAll('.tt-map-overlap-marker[aria-expanded="true"]')].length;
		if (!node) return { open: false, expanded, zoom: map.zoom, fits: map.fits.length, focus: document.activeElement.className };
		const grid = node.querySelector('.tt-map-overlap-grid');
		return { open: true, expanded, zoom: map.zoom, fits: map.fits.length, focus: document.activeElement.className, box: box(grid), marker: box(node.querySelector('.tt-map-overlap-marker')), view: box(document.querySelector('[aria-label="Places"]')), controls: [...document.querySelectorAll('.mapboxgl-ctrl')].map(box),
			scrolls: grid.scrollHeight > grid.clientHeight + 1, wide: grid.scrollWidth > grid.clientWidth + 1, members: [...grid.querySelectorAll('[data-tt-map-marker-visual]')].map(box) };
	});
	const assertOpened = (state, message) => {
		assert.ok(state.open, `${message}: it is open`);
		const { box, marker, view, controls } = state;
		assert.ok(box.left >= view.left && box.top >= view.top && box.right <= view.right + 0.6 && box.bottom <= view.bottom + 0.6, `${message}: inside the map`);
		for (const other of [marker, ...controls]) assert.ok(!meets(box, other), `${message}: clear of its marker and the controls`);
		assert.equal(state.wide, false, `${message}: only scrolls down`);
	};
	for (const size of ['desktop', 'phone']) {
		// Singles all round the marker, so no side has room for the grid itself.
		const wall = (page) => page.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints([...points.slice(0, 4), ...Array.from({ length: 24 }, (_, index) => ({ ...points[0], id: `w${index}`, label: `Wall ${index}`, coordinates: [145 + Math.cos(index / 12 * Math.PI) * (index % 2 ? 120 : 75) / window.overlapFixture.map.scale, -37 + Math.sin(index / 12 * Math.PI) * (index % 2 ? 120 : 75) / window.overlapFixture.map.scale] }))]); });
		const spot = await open('overlap=group&slot&spot&max=16&zoom=16&controls', size), name = `opened ${size}`;
		await wall(spot);
		await settle(spot);
		assert.equal((await opened(spot)).open, false);
		const fixed = spot.getByRole('button', { name: '11-14 4 markers here' });
		assert.equal(await fixed.getAttribute('aria-expanded'), 'false');
		const commits = await spot.evaluate(() => window.overlapFixture.commits);
		await spot.evaluate(() => { window.kept = [...document.querySelectorAll('[data-side="none"] .pin')]; });
		await fixed.focus();
		await spot.keyboard.press('Enter');
		await settle(spot);
		const state = await opened(spot);
		assertOpened(state, name);
		assert.deepEqual([state.zoom, state.fits, state.focus, state.members.length, state.scrolls], [16, 0, 'tt-map-overlap-grid', 4, false], name);
		assert.equal(await fixed.getAttribute('aria-expanded'), 'true');
		await spot.keyboard.press('Tab');
		assert.equal(await spot.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Place 11');
		await spot.keyboard.press('Escape');
		await settle(spot);
		assert.deepEqual([(await opened(spot)).open, (await opened(spot)).focus], [false, 'tt-map-overlap-marker'], `${name}: Escape closes and focus returns`);
		await fixed.click();
		await settle(spot);
		assertOpened(await opened(spot), `${name} by pointer`);
		await fixed.click();
		await settle(spot);
		assert.deepEqual([(await opened(spot)).open, (await opened(spot)).focus], [false, 'tt-map-overlap-marker'], `${name}: a second press closes`);
		await fixed.click();
		await settle(spot);
		await spot.mouse.click(8, 8);
		await settle(spot);
		assert.equal((await opened(spot)).open, false, `${name}: a press outside closes`);
		await fixed.click();
		await settle(spot);
		await spot.evaluate(() => window.overlapFixture.map.jumpTo({ center: [145.00001, -37] }));
		await settle(spot);
		assert.deepEqual([(await opened(spot)).open, (await opened(spot)).focus], [false, 'tt-map-overlap-marker'], `${name}: a map move closes`);
		assert.equal(await spot.evaluate(() => window.kept.every((node) => node.isConnected)), true, 'the same markers throughout');
		assert.ok(await spot.evaluate(() => window.overlapFixture.commits) - commits <= 1, 'opening and closing draw no list again; only the press on the map did');
		// Its markers are the real ones: a press selects and keeps the grid open.
		await fixed.click();
		await settle(spot);
		await spot.getByRole('button', { name: 'Place 13' }).click();
		await spot.waitForFunction(() => new URLSearchParams(location.search).get('place') === 'p13');
		assert.equal((await opened(spot)).open, true);
		await spot.context().close();

		// More than fits scrolls inside the grid; the map under it stays.
		const many = await open('overlap=group&slot&spot&tight=400&max=10&controls', size);
		await many.locator('[data-side="none"] .tt-map-overlap-marker').first().click();
		await settle(many);
		const crowd = await opened(many);
		assertOpened(crowd, `${name} 400`);
		assert.equal(crowd.scrolls, true);
		await many.mouse.move((crowd.box.left + crowd.box.right) / 2, (crowd.box.top + crowd.box.bottom) / 2);
		await many.mouse.wheel(0, 300);
		await many.waitForFunction(() => document.querySelector('[data-side="open"] .tt-map-overlap-grid').scrollTop > 100);
		const last = many.getByRole('button', { name: 'Place 410', exact: true });
		await last.click();
		await many.waitForFunction(() => new URLSearchParams(location.search).get('place') === 'p410');
		assert.equal((await opened(many)).open, true);
		await many.context().close();

		// The full map at its closest zoom, for the pictures.
		const full = await open('overlap=group&slot&plan&max=10&controls', size);
		assertApart(await layout(full), `${name}: the full map`);
		const shown = await layout(full), { controls } = await full.evaluate(() => ({ controls: [...document.querySelectorAll('.mapboxgl-ctrl')].map((node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; }) }));
		for (const { shown: drawn, grid } of shown.sets) if (drawn) for (const control of controls) assert.ok(!meets(grid, control), `${name}: a grid keeps clear of the controls`);
		const largest = shown.sets.filter(({ shown }) => !shown).sort((a, b) => b.members.length - a.members.length)[0];
		await full.mouse.click((largest.fixed.left + largest.fixed.right) / 2, (largest.fixed.top + largest.fixed.bottom) / 2);
		await settle(full);
		assertOpened(await opened(full), `${name}: the full map`);
		await shot(full, `plan-open${size === 'phone' ? '-360' : ''}`);
		await full.context().close();
	}
	// A grid that has room by itself avoids the zoom buttons, also when they arrive late.
	const byButtons = await open('overlap=group&controls');
	await byButtons.evaluate(() => { window.controls = document.querySelector('.mapboxgl-control-container'); window.controls.remove(); window.overlapFixture.map.jumpTo({ center: [145 - 510 / 1024, -37 - 270 / 1024] }); });
	await settle(byButtons);
	assert.equal((await layout(byButtons)).sets[0].side, 'right');
	await byButtons.evaluate(() => { document.querySelector('[aria-label="Places"]').append(window.controls); });
	await settle(byButtons);
	assert.equal((await layout(byButtons)).sets[0].side, 'left', 'the zoom buttons came over the grid');
	await byButtons.context().close();

	// Pressing never moves the camera away: a set wider than the view opens or keeps its grid.
	const spread = await open('overlap=group&count=500');
	await spread.locator('.tt-map-overlap-marker').first().focus();
	await spread.keyboard.press('Enter');
	await settle(spread);
	assert.deepEqual(await spread.evaluate(() => [window.overlapFixture.map.zoom, window.overlapFixture.map.fits.length, document.activeElement.className]), [10, 0, 'tt-map-overlap-grid']);
	await spread.context().close();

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

	/** Sets whose members are not linked by pins that meet each other or the fixed marker. */
	const loosened = (page) => page.evaluate(() => {
		const { map, points } = window.overlapFixture, view = document.querySelector('[aria-label="Places"]').getBoundingClientRect();
		const meet = (a, b) => a.left < b.right + 0.6 && b.left < a.right + 0.6 && a.top < b.bottom + 0.6 && b.top < a.bottom + 0.6;
		return [...document.querySelectorAll('[data-tt-map-overlap]')].filter((node) => {
			const pins = [...node.querySelectorAll('.tt-map-overlap-grid [data-tt-map-marker-visual]')].map((visual) => {
				const label = visual.querySelector('button').getAttribute('aria-label'), at = map.project(points.find((point) => point.label === label).coordinates);
				const { width, height } = visual.getBoundingClientRect(), x = at.x + view.left, y = at.y + view.top;
				return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 };
			});
			const boxes = [node.querySelector('.tt-map-overlap-marker').getBoundingClientRect(), ...pins], reached = new Set([0]);
			for (const index of reached) boxes.forEach((box, other) => { if (meet(boxes[index], box)) reached.add(other); });
			return reached.size < boxes.length;
		}).length;
	});
	// A full map: 51 stops and 100 addresses. Grids take no part in joining.
	for (const size of ['desktop', 'phone']) for (const pad of ['', '&pad']) {
		const full = await open(`overlap=group&slot&plan${pad}`, size), name = `full map ${size}${pad}`;
		if (!pad) { const before = await open('plan', size); await shot(before, `plan-allow${size === 'phone' ? '-360' : ''}`); await before.context().close(); }
		await shot(full, `plan${pad ? '-padding' : ''}${size === 'phone' ? '-360' : ''}`);
		const drawn = await layout(full), largest = Math.max(...drawn.sets.map(({ members }) => members.length));
		if (process.env.MARKER_OVERLAP_TABLE) console.log(name, `${drawn.loose.length} single, ${drawn.sets.length} sets, largest ${largest}, ${drawn.sets.filter(({ shown }) => shown).length} grids`);
		assertApart(drawn, name);
		// On a phone two fixed markers also meet, which joins their sets.
		if (size === 'desktop') assert.equal(await loosened(full), 0, `${name}: a set holds a marker that nothing covers`);
		assert.ok(drawn.sets.length > 5 && largest <= 20, `${name}: not one set for all`);
		if (pad) for (const { shown, grid } of drawn.sets) if (shown) assert.ok(grid.left >= drawn.view.left + 19 && grid.top >= drawn.view.top + 89 && grid.right <= drawn.view.right - 19 && grid.bottom <= drawn.view.bottom - 119, `${name}: a grid lies in the padding`);
		// Small pans leave every grid that still fits where it was.
		if (!pad) {
			const sides = async () => new Map((await layout(full)).sets.map(({ side, members }) => [members.map(({ label }) => label).join(), side]));
			const before = await sides();
			for (const step of [1, 2, 1, 0]) await full.evaluate((step) => window.overlapFixture.map.jumpTo({ center: [145 + step / 1024, -37] }), step).then(() => settle(full));
			assert.deepEqual(await sides(), before, `${name}: panned there and back`);
			await full.locator('[data-side="none"] .tt-map-overlap-marker').first().focus();
			const from = await full.evaluate(() => window.overlapFixture.map.zoom);
			await full.keyboard.press('Enter');
			await settle(full);
			assert.ok(await full.evaluate(() => window.overlapFixture.map.zoom) > from, 'pressing a marker without a grid zooms in');
			assertApart(await layout(full), `${name} after a press`);
			await shot(full, `plan-pressed${size === 'phone' ? '-360' : ''}`);
			for (const at of [9, 10.6, 11.5, 12.5]) { await zoom(full, at); assertApart(await layout(full), `${name} at zoom ${at}`); if (process.env.MARKER_OVERLAP_TABLE) console.log(name, at, (await layout(full)).sets.map(({ members }) => members.length).join()); }
		}
		await full.context().close();
	}
	// Names under the pins, and the order of a grid.
	const names = (page) => page.evaluate(() => {
		const box = (node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
		return [...document.querySelectorAll('[data-tt-map-overlap-label]')].map((node) => {
			const at = box(node), button = node.closest('button'), hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
			return { name: node.textContent, state: node.closest('div[data-tt-map-point]').dataset.label, drawn: getComputedStyle(node).clipPath === 'none' && getComputedStyle(node).visibility === 'visible', hit: !!hit && (hit === node || node.contains(hit)), inGrid: !!node.closest('.tt-map-overlap-grid'), box: at, own: box(button), z: getComputedStyle(node.closest('.mapboxgl-canvas-container > *')).zIndex };
		});
	});
	const covers = (names, { loose, sets }) => names.filter(({ drawn, state }) => drawn && state !== 'selected').flatMap((label) => [
		...names.filter((other) => other !== label && other.drawn && meets(other.box, label.box)).map(({ name }) => `${label.name} and the name ${name}`),
		...[...loose, ...sets.flatMap(({ fixed, grid, shown }) => (shown ? [fixed, grid] : [fixed]))].filter((other) => meets(other, label.box) && !meets(other, { left: label.own.left + 2, top: label.own.top + 2, right: label.own.right - 2, bottom: label.own.bottom - 2 })).map((other) => `${label.name} and ${JSON.stringify(other)}`)
	]);
	for (const size of ['desktop', 'phone']) for (const dark of ['', '&dark']) {
		const name = `names ${size}${dark}`, end = `${dark ? '-dark' : ''}-${size === 'phone' ? 360 : 1280}`;
		const before = await open(`named&overlap=group${dark}`, size), today = await layout(before);
		await shot(before, `order-labels-before${end}`);
		assert.ok(covers(await names(before), today).length > 0, `${name}: today names cover things`);
		const markup = (page) => page.evaluate(() => document.querySelector('[aria-label="Places"]').innerHTML.replace(/ (id|data-block-id)="[^"]*"/g, ''));
		const plain = await markup(before);
		assert.doesNotMatch(plain, /data-label|data-selected-label/);
		await before.context().close();
		const shown = await open(`named&overlap=group&labels=show${dark}`, size);
		assert.equal(await markup(shown), plain, `${name}: "show" is what is drawn without the option`);
		await shown.context().close();

		const page = await open(`named&overlap=group&labels=hide&order=point.markerLabel${dark}`, size);
		await shot(page, `order-labels-after${end}`);
		const drawn = await layout(page), at = await names(page);
		assertApart(drawn, name);
		assert.deepEqual(covers(at, drawn), [], `${name}: no name covers anything`);
		const bare = (all) => all.map(({ side, fixed, members }) => [side, fixed, members.map(({ label }) => label).sort()]);
		assert.deepEqual(bare(drawn.sets), bare(today.sets), `${name}: the same sets in the same places`);
		const corner = drawn.sets.find(({ members }) => members.some(({ label }) => label === 'Old Mill' || label === 'Bakery Lane'));
		const numbers = await page.evaluate(() => [...document.querySelectorAll('[data-tt-map-overlap]')].map((node) => [...node.querySelectorAll('.tt-map-overlap-grid .pin > span:first-child')].map((node) => Number(node.textContent))));
		assert.ok(corner.members.length >= 6 && numbers.length, name);
		for (const row of numbers) assert.deepEqual(row, [...row].sort((a, b) => a - b), `${name}: a grid counts up`);
		assert.ok(at.some(({ state }) => state === 'shown') && at.some(({ state, inGrid }) => state === 'hidden' && !inGrid), name);
		for (const label of at) if (label.state === 'hidden') assert.deepEqual([label.drawn, label.hit], [false, false], `${name}: ${label.name} is neither drawn nor pressed`);
		// Pointing at a marker, or focusing it, shows its name over everything and moves nothing.
		const hidden = at.find(({ state, inGrid }) => state === 'hidden' && !inGrid);
		const pin = page.getByRole('button', { name: hidden.name, exact: true }), own = async () => (await names(page)).find(({ name }) => name === hidden.name);
		await page.evaluate(() => { window.moves = 0; new MutationObserver((changes) => { window.moves += changes.length; }).observe(document.querySelector('.mapboxgl-canvas-container'), { childList: true, subtree: true, attributes: true }); });
		for (const [enter, leave] of [[() => pin.hover(), () => page.mouse.move(2, 2)], [() => pin.focus(), () => pin.blur()]]) {
			await enter();
			await settle(page);
			assert.deepEqual([(await own()).drawn, (await own()).z], [true, '9999'], `${name}: its name shows`);
			assert.deepEqual(await layout(page), drawn, `${name}: nothing regroups`);
			await leave();
			await settle(page);
			assert.equal((await own()).drawn, false);
		}
		assert.equal(await page.evaluate(() => window.moves), 0, `${name}: no layout ran`);
		// A selected marker keeps its name; what it would cover gives way.
		assert.equal(at.find(({ name }) => name === 'Clock Tower').state, 'selected');
		await page.evaluate((label) => { const { points, setPoints } = window.overlapFixture; setPoints(points.map((point) => ({ ...point, selected: point.label === label }))); }, hidden.name);
		await settle(page);
		assert.deepEqual([(await own()).state, (await own()).drawn, (await own()).z], ['selected', true, '9998']);
		const now = await names(page), selected = now.find(({ name }) => name === hidden.name);
		assert.deepEqual(now.filter(({ name, drawn, box }) => name !== hidden.name && drawn && meets(box, selected.box)), [], `${name}: other names give way`);
		assert.deepEqual(covers(now, await layout(page)), []);
		assert.deepEqual((await layout(page)).sets.map(({ members }) => members.length), drawn.sets.map(({ members }) => members.length), `${name}: selecting regroups nothing`);
		// A name that grows is measured again; other views stay clear too.
		await page.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints(points.map((point) => ({ ...point, label: `${point.label} and more` }))); });
		await settle(page);
		assert.deepEqual(covers(await names(page), await layout(page)), [], `${name}: longer names`);
		for (const to of [9.5, 11, 12.5, 10]) { await zoom(page, to); assert.deepEqual(covers(await names(page), await layout(page)), [], `${name} at zoom ${to}`); assertApart(await layout(page), `${name} at zoom ${to}`); }
		await page.context().close();
	}
	// While a gesture zooms only fixed markers move; the grids are placed when it ends.
	const gesture = await open('overlap=group&slot&plan&draft');
	const placed = (await layout(gesture)).sets.filter(({ shown }) => shown).length;
	assert.ok(placed > 0);
	const during = await gesture.evaluate(async () => {
		const { map } = window.overlapFixture, seen = new Set();
		map.startZoom();
		for (let step = 1; step <= 20; step++) { map.step({ zoom: 10 - step / 100 }, step === 20); if (step < 20) { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); for (const node of document.querySelectorAll('[data-tt-map-overlap]')) seen.add(node.dataset.side); } }
		return [...seen];
	});
	assert.deepEqual(during, ['none']);
	await settle(gesture);
	assert.ok((await layout(gesture)).sets.some(({ shown }) => shown), 'the grids are back');
	assertApart(await layout(gesture), 'after the gesture');
	await gesture.context().close();
	const typing = await open('overlap=group&draft');
	await typing.getByLabel('Draft for Place 12').focus();
	await typing.evaluate(() => { const { map } = window.overlapFixture; map.startZoom(); map.step({ zoom: 9.9 }); });
	await settle(typing);
	assert.equal(await typing.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Draft for Place 12', 'a draft being typed stays');
	assert.equal((await layout(typing)).sets[0].shown, true);
	await typing.context().close();

	// Focus inside a grid that loses its place goes to the fixed marker.
	const shut = await open('overlap=group&draft&tight=4', 'phone');
	await shut.getByLabel('Draft for Place 12').focus();
	await shut.evaluate(() => { const { points, setPoints } = window.overlapFixture; setPoints([...points, ...Array.from({ length: 80 }, (_, index) => ({ ...points[0], id: `w${index}`, label: `Wall ${index}`, coordinates: [145 + ((index % 9) * 60 - 240) / 1024, -37 - (Math.floor(index / 9) * 66 - 297) / 1024] })).filter(({ coordinates: [lng, lat] }) => Math.abs(lng - 145) * 1024 > 50 || Math.abs(lat + 37) * 1024 > 50)]); });
	await settle(shut);
	const [closed] = (await layout(shut)).sets.filter(({ members }) => members.some(({ label }) => label === 'Place 12'));
	assert.equal(closed.shown, false);
	assert.equal(await shut.evaluate(() => document.activeElement.className), 'tt-map-overlap-marker');
	assert.equal(await shut.evaluate(() => document.querySelector('[aria-label="Draft for Place 12"]').isConnected), true);
	await shut.context().close();

	for (const count of [110, 500]) {
		const crowd = await open(`overlap=group&count=${count}`);
		for (const at of [10, 12, 14, 10.5]) { await zoom(crowd, at); assertApart(await layout(crowd), `${count} markers at zoom ${at}`); }
		await crowd.context().close();
	}
	if (process.env.MARKER_OVERLAP_TABLE) for (const count of [110, 500]) for (const rate of [1, 6]) for (const query of ['', 'overlap=group&', 'overlap=group&slot&']) {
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
		console.log(`${count} markers, ${rate}x slower, ${!query ? 'allow' : query.includes('slot') ? 'group with a template' : 'group'}: median ${times[20].toFixed(1)} ms, longest ${times[39].toFixed(1)} ms of script per zoom frame`);
		await crowd.context().close();
	}
	assert.deepEqual(errors, []);
	console.log('Map marker overlap: ok');
} finally {
	await done();
}
