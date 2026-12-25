// Browser check for the Builder's Edit mode on a page with live data: the real
// LiveWebpage and editor with a synthetic account, page, API and map SDK, at
// desktop width and 360px. See builder-edit-live.browser.fixture.tsx.
// Usage: npm run test:builder-edit-live:browser [-- <screenshot directory>]
// Set THINGTIME_PLAYWRIGHT to a playwright package directory when MCP/ has none.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { gotoPage, reloadPage } from './lib/load-page.mjs';

const root = resolve(import.meta.dirname, '..'), require = createRequire(import.meta.url);
const { ports } = require('./worktree-ports.cjs').resolveDevContext();
const directory = process.argv.slice(2).find((value) => value !== '--'), screenshots = directory && resolve(directory);
const loadPlaywright = () => {
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => require(process.env.THINGTIME_PLAYWRIGHT)]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};
const origin = `http://127.0.0.1:${ports.web}`;
const html = '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:16px system-ui;background:var(--tt-bg)}#root{color:var(--tt-ink)}</style><div id="root"></div><script type="module" src="/scripts/builder-edit-live.browser.fixture.tsx"></script></html>';
const vite = await createServer({
	root, configFile: false, envDir: false, publicDir: false,
	resolve: { alias: { '~': join(root, 'app') } },
	server: { host: '127.0.0.1', port: ports.web, strictPort: true, hmr: false },
	plugins: [{ name: 'edit-live-fixture', enforce: 'pre',
		// Count every time a block of the page is drawn.
		transform(code, id) {
			if (!id.includes('/Builder/WebpageBlocksRenderer.tsx')) return;
			const start = /const AuthoredBlock = \(props: [^\n]*=> \{\n/;
			assert.match(code, start);
			return code.replace(start, (line) => `${line} (window as any).fixtureDraws = ((window as any).fixtureDraws || 0) + 1;\n`);
		},
		configureServer(server) {
			server.middlewares.use(async (request, response, next) => {
				if (!/^\/(p\/|builder)/.test(request.url || '')) return next();
				try {
					response.setHeader('content-type', 'text/html');
					response.end(await server.transformIndexHtml(request.url, html));
				} catch (error) { next(error); }
			});
		} }]
});
const installSdk = () => {
	window.mapboxgl = {
		Map: class {
			// Longitude 145, latitude -37 at 40, 40 until a press zooms to its markers.
			view = { zoom: 10, lng: 145, lat: -37, x: 40, y: 40 }; markers = new Set(); moved = new Set();
			constructor({ container }) { this.container = container; container.style.cssText += 'position:relative;background:#cfe3d4'; }
			addControl() {} on(event, callback) { if (event === 'load') queueMicrotask(callback); if (event === 'move' || event === 'moveend') this.moved.add(callback); } off(event, callback) { this.moved.delete(callback); }
			getContainer() { return this.container; } getCanvasContainer() { return this.container; } jumpTo() {} resize() {} getSource() {} remove() {}
			getZoom() { return this.view.zoom; } getScale() { return 1000 * 2 ** (this.view.zoom - 10); }
			project([lng, lat]) { return { x: this.view.x + (lng - this.view.lng) * this.getScale(), y: this.view.y - (lat - this.view.lat) * this.getScale() }; }
			unproject([x, y]) { return [this.view.lng + (x - this.view.x) / this.getScale(), this.view.lat - (y - this.view.y) / this.getScale()]; }
			// As close as shows the markers 100px apart, and no closer than asked.
			cameraForBounds({ points }, { maxZoom }) { const lngs = points.map(([lng]) => lng); return { zoom: Math.min(maxZoom, 10 + Math.log2(100 / (Math.max(...lngs) - Math.min(...lngs)) / 1000)) }; }
			fitBounds(bounds, { linear, ...options } = {}) {
				if (!linear) return; // the first fit of a map
				const { points } = bounds, middle = (at) => points.reduce((sum, point) => sum + point[at], 0) / points.length;
				this.view = { zoom: this.cameraForBounds(bounds, options).zoom, lng: middle(0), lat: middle(1), x: 100, y: 120 };
				window.fixtureZoom = this.view.zoom;
				for (const marker of this.markers) marker.place();
				for (const callback of this.moved) callback();
			}
		},
		NavigationControl: class {},
		LngLatBounds: class { points = []; extend(point) { this.points.push(point); } isEmpty() { return false; } },
		Marker: class {
			constructor({ element }) { this.element = element; }
			place() { if (this.map) { const { x, y } = this.map.project(this.at); this.element.style.cssText += `position:absolute;left:${x}px;top:${y}px`; } return this; }
			setLngLat(at) { this.at = at; return this.place(); }
			getLngLat() { return this.at; }
			addTo(map) { this.map = map; map.markers.add(this); map.container.append(this.element); return this.place(); }
			getElement() { return this.element; }
			remove() { this.map?.markers.delete(this); this.element.remove(); }
		}
	};
};
const visits = Array.from({ length: 51 }, (_, index) => ({ id: String(index + 1), name: `Visit ${index + 1}`, street: `${index + 1} Fern Street` }));

async function exercise(context, profile) {
	const page = await context.newPage(), errors = [], runs = [];
	page.setDefaultTimeout(20_000);
	page.on('pageerror', (error) => errors.push(error.message));
	// React names siblings that share a key only in the console.
	page.on('console', (message) => { if (message.text().includes('same key')) errors.push(message.text()); });
	await page.addInitScript(installSdk);
	await page.route(origin + '/api/**', (route) => route.fulfill({ json: { ok: true, publicToken: 'pk.fixture' } }));
	await page.route(origin + '/api/v1/actions/run', (route) => {
		const body = route.request().postDataJSON();
		runs.push(body.source === 'activation' ? 'activation' : body.action);
		const results = { 'fixture-today': { day: { id: 'day-1' } }, 'fixture-tomorrow': { day: { id: 'day-2' } }, 'fixture-visits': { items: visits }, 'fixture-none': { items: [] } };
		return route.fulfill({ json: { ok: true, status: 'ok', result: results[body.action] || {} } });
	});
	await page.route('**/vendor/mapbox-gl/**', (route) => route.fulfill({ contentType: route.request().url().endsWith('.css') ? 'text/css' : 'text/javascript', body: '' }));
	await page.route('**/.well-known/thingtime-capabilities.json', (route) => route.fulfill({ json: { schemaVersion: 1, origin, features: Object.fromEntries(['api.maps', 'api.webpages-resolve', 'api.actions-run', 'api.mongodb-endpoint'].map((feature) => [feature, { version: '1.99.0' }])) } }));
	const count = (name) => runs.filter((run) => run === name).length;
	// An aborted load ran actions too; they are not counted.
	const load = (path) => {
		const before = runs.length, options = { again: () => { runs.length = before; } };
		return path ? gotoPage(page, origin + path, options) : reloadPage(page, options);
	};
	const at = (id) => page.locator(`[data-block-id="${id}"]`);
	const text = (value) => page.getByText(value, { exact: true });
	const shot = async (name) => { if (screenshots) await page.screenshot({ path: join(screenshots, `editlive-${profile}-${name}.png`) }); };
	const outlined = (id) => at(id).evaluateAll((nodes) => nodes.filter((node) => getComputedStyle(node).outlineStyle === 'solid').length);
	const persisted = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([, value]) => /"view"|"size"/.test(value)).sort()));
	const selected = (id) => page.waitForFunction((id) => getComputedStyle(document.querySelector(`[data-block-id="${id}"]`)).outlineStyle === 'solid', id);
	const mode = async (name) => {
		const menu = page.getByRole('button', { name: /^Page mode:/ });
		if (await menu.isVisible()) {
			await menu.click();
			await page.getByRole('menuitemradio', { name, exact: true }).click();
		} else await page.getByTestId('builder-mode-toolbar').getByRole('button', { name, exact: true }).click();
		// The blocks of the mode before look the same, so wait for the page itself.
		await page.locator(`[data-testid="seamless-page"][data-builder-mode="${name.toLowerCase()}"]`).waitFor();
	};
	const interaction = (name) => page.getByTestId('builder-interaction').getByRole('button', { name, exact: true }).click();
	const ready = () => text('Day day-1, ready yes, size').waitFor();
	// Selecting opens the Inspector, which can cover the page.
	const close = async () => { if (await page.getByTestId('builder-close').isVisible()) await page.getByTestId('builder-close').click(); };
	const press = async (target, options) => { await close(); await target.click(options); };
	const inspector = page.getByRole('button', { name: 'Inspector', exact: true });
	const open = async () => { if (await inspector.getAttribute('aria-expanded') !== 'true') await inspector.click(); };
	const choose = async (id) => {
		await open();
		await page.getByLabel('Select block', { exact: true }).selectOption(id);
		await close();
	};
	const unchanged = () => page.evaluate(() => JSON.stringify(window.fixtureBlocks));

	// The page mounts once, though its editor loads after it: each read and each
	// mount effect runs once. No activation here, which would read again.
	await page.addInitScript(() => {
		window.fixtureRemoved = [];
		new MutationObserver((records) => {
			for (const { target, removedNodes } of records) for (const node of removedNodes) if (node.nodeType === 1 && target.closest?.('[data-testid="seamless-page"]')) window.fixtureRemoved.push(node.outerHTML.slice(0, 200));
		}).observe(document, { subtree: true, childList: true });
	});
	for (const name of ['view', 'edit']) {
		runs.length = 0;
		await load(`/builder?mode=${name}&still`);
		await text('Visit 51').waitFor();
		await inspector.waitFor();
		await page.waitForTimeout(500);
		assert.deepEqual([...runs].sort(), ['fixture-none', 'fixture-visits'], `${name} reads once`);
		assert.equal(await at('mounts').innerText(), 'Mounted 1', `${name} runs a mount effect once`);
		assert.deepEqual(await page.evaluate(() => window.fixtureRemoved), [], `${name} replaces no part of the page`);
	}

	// No press moves the bar, so a second press at the same point lands on the
	// same control and never on Deploy, which saves.
	const controls = () => page.getByTestId('builder-mode-toolbar').evaluate((bar) => Object.fromEntries([...bar.querySelectorAll('button, a')]
		.filter((node) => node.checkVisibility() && node.dataset.testid !== 'builder-back-to-live')
		.map((node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return [node.textContent.trim(), [left, top, right, bottom].map(Math.round)]; })));
	const under = ([x, y]) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button, a')?.textContent.trim() || '', [x, y]);
	const settled = () => page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {}))));
	await close();
	const bar = await controls();
	const twice = await page.getByTestId('builder-interaction').getByRole('button', { name: 'Interact', exact: true }).evaluate((node) => { const box = node.getBoundingClientRect(); return [box.left + 3, box.top + box.height / 2]; });
	await page.mouse.click(...twice);
	await page.locator('[data-testid="builder-interaction"] [aria-pressed="true"]', { hasText: 'Interact' }).waitFor();
	if (screenshots) {
		await settled();
		await page.evaluate(([x, y]) => { const ring = document.createElement('i'); ring.id = 'press'; ring.style.cssText = `position:fixed;left:${x - 9}px;top:${y - 9}px;width:18px;height:18px;box-sizing:border-box;border:3px solid #e0218a;border-radius:50%;z-index:99999;pointer-events:none`; document.body.append(ring); }, twice);
		await shot('switch-stays');
		await page.evaluate(() => document.getElementById('press').remove());
	}
	assert.deepEqual(await controls(), bar, 'Interact moves nothing');
	await page.mouse.click(...twice);
	assert.equal(await under(twice), 'Interact');
	await settled();
	const off = await page.getByTestId('builder-selection-level').getByRole('button').evaluateAll((nodes) => nodes.map((node) => {
		const light = (color) => { const [r, g, b] = color.match(/[\d.]+/g).map((part) => { const value = part / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
		const [low, high] = [light(getComputedStyle(node).color), light(getComputedStyle(node.closest('[role="toolbar"]')).backgroundColor)].sort((a, b) => a - b);
		return [node.textContent, node.disabled, node.getAttribute('aria-disabled'), document.getElementById(node.getAttribute('aria-describedby'))?.textContent, getComputedStyle(node).opacity, (high + 0.05) / (low + 0.05) >= 4.5];
	}));
	assert.deepEqual(off, ['Components', 'Elements'].map((name) => [name, true, 'true', 'Works with Select.', '1', true]), 'what is off is readable and says why');
	await interaction('Select');
	assert.deepEqual(await controls(), bar, 'Select moves nothing');
	for (const name of ['View', 'Layout', 'Builder', 'Edit']) {
		const menu = page.getByRole('button', { name: /^Page mode:/ }), compact = await menu.isVisible();
		if (compact) { await menu.click(); await settled(); }
		const item = compact ? page.getByRole('menuitemradio', { name, exact: true }) : page.getByTestId('builder-mode-toolbar').getByRole('button', { name, exact: true });
		const point = await item.evaluate((node) => { const box = node.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; });
		await page.mouse.click(...point);
		await page.locator(`[data-testid="seamless-page"][data-builder-mode="${name.toLowerCase()}"]`).waitFor();
		await inspector.waitFor();
		await settled();
		if (!compact) assert.deepEqual(await controls(), bar, `${name} moves nothing`);
		assert.doesNotMatch(await under(point), /Deploy|Visit|Save/, `the point pressed for ${name}`);
	}
	assert.deepEqual(await controls(), bar, 'the bar of Edit is back');
	// What comes and goes in Edit stands outside the row.
	await choose('late-row');
	await page.getByTestId('builder-back-to-live').waitFor();
	assert.deepEqual(await controls(), bar, 'Back to live moves nothing');
	await page.evaluate(() => window.fixtureSaving(true));
	await text('Saving draft…').waitFor();
	assert.deepEqual(await controls(), bar, 'Saving draft moves nothing');
	await shot('switch-back-to-live');
	await page.getByTestId('builder-back-to-live').click();
	await page.evaluate(() => window.fixtureSaving(false));
	assert.deepEqual(await controls(), bar);
	assert.equal(await page.evaluate(() => window.fixtureSaved), undefined, 'nothing was saved');
	runs.length = 0;

	// Edit is the live page.
	await load('/builder?mode=edit');
	await ready().catch(async (error) => { throw new Error(JSON.stringify({ errors, runs, content: (await page.locator('body').innerText()).slice(0, 800) }), { cause: error }); });
	await text('Visit 51').waitFor();
	// The page is there before its editor, which does the selecting.
	await inspector.waitFor();
	const saved = await unchanged();
	assert.equal(await at('row').count(), 51, 'every row is drawn');
	await text('Stop 30').waitFor();
	await text('30 Fern Street').waitFor();
	await text('Nothing is late').waitFor();
	assert.equal(await at('map-title').count(), 0, 'a false branch is not drawn');
	assert.equal(await at('secret').isVisible(), false, 'a hidden block stays hidden');
	assert.equal(await page.getByTestId('seamless-page').getByText(/^(When|Otherwise|List template|Let) /).count(), 0, 'no structure labels');
	assert.equal(count('activation'), 1, 'the activation ran once');
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scrolling');
	await shot('live');

	// Pointing at rows redraws nothing.
	if (profile === 'desktop') {
		await page.evaluate(() => { window.fixtureDraws = 0; });
		for (let index = 0; index < 51; index += 1) {
			await at('row-name').nth(index).scrollIntoViewIfNeeded();
			await at('row-name').nth(index).hover({ force: true });
		}
		await page.waitForFunction(() => getComputedStyle(document.querySelectorAll('[data-block-id="row-name"]')[50]).outlineStyle === 'dashed');
		const draws = await page.evaluate(() => window.fixtureDraws);
		console.log(`${profile}: ${draws} blocks redrawn while the pointer crossed 51 rows`);
		assert.equal(draws, 0);
	}

	// A click in row 30 selects the block that draws every row.
	await press(at('row-name').nth(29));
	await selected('row-name');
	assert.equal(await outlined('row-name'), 51);
	await shot('selected-row');
	// Typing changes the template, seen in every row.
	await press(at('row-name').nth(29));
	await page.waitForFunction(() => document.querySelectorAll('[data-block-id="row-name"]')[29].textContent === '{item.name}');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.type(' today');
	await page.keyboard.press('Enter');
	await text('Visit 51 today').waitFor();
	await text('Visit 30 today').waitFor();
	assert.match(await unchanged(), /"text":"\{item\.name\} today"/);
	await open();
	await page.getByTestId('builder-discard').click();
	await text('Visit 51').waitFor();
	assert.equal(await unchanged(), saved);

	// Text inside a link: placing the caret must not follow the link.
	await press(at('linked-name'));
	await selected('linked-name');
	await press(at('linked-name'));
	await page.waitForFunction(() => document.activeElement?.isContentEditable);
	await page.keyboard.press('ArrowRight');
	await page.keyboard.type(' now');
	await at('linked-name').click();
	await at('linked-name').dblclick();
	await page.waitForTimeout(300);
	assert.match(page.url(), /\/builder/, 'a click in the text being typed stays in the Builder');
	assert.match(await at('linked-name').innerText(), /now/);
	await page.keyboard.press('Escape');
	assert.equal(await unchanged(), saved);

	// Selecting does not use the page.
	await press(at('show-map'));
	await selected('show-map');
	assert.equal(await at('map-title').count(), 0);
	await press(at('note'));
	await page.keyboard.type('x');
	assert.equal(await at('note').inputValue(), '');
	await press(at('row-done').first());
	await press(at('away'));
	assert.equal(count('fixture-write'), 0);
	assert.match(page.url(), /\/builder/);

	// Alt hands over one click.
	await press(at('show-map'), { modifiers: ['Alt'] });
	await at('map-title').waitFor();
	assert.equal(await at('row').count(), 0);
	await page.getByRole('button', { name: /First visit/ }).first().waitFor();
	await shot('map-view');
	await press(at('map-title'));
	await selected('map-title');

	// Interact hands over all of them, but nothing is written. The toolbar of the
	// selected block goes, so it covers no control of the page.
	await press(at('show-list'));
	await selected('show-list');
	await close();
	const toolbar = page.getByRole('toolbar', { name: 'Block path and insertion' });
	// The chosen side of the switch, and only it, is pressed and dark, once
	// the pointer has left and the colours have changed.
	const chosen = async (name) => {
		await page.mouse.move(1, 1);
		await page.waitForTimeout(500);
		const sides = await page.getByTestId('builder-interaction').getByRole('button').evaluateAll((nodes) => {
			const look = (node) => getComputedStyle(node).backgroundColor;
			const solid = look([...document.querySelectorAll('[data-testid="builder-mode-toolbar"] button')].find((node) => /^Edit/.test(node.textContent)));
			return nodes.map((node) => [node.textContent, node.getAttribute('aria-pressed'), look(node) === solid]);
		});
		assert.deepEqual(sides, ['Select', 'Interact'].map((side) => [side, String(side === name), side === name]));
	};
	await toolbar.waitFor();
	await shot('interact-before');
	await interaction('Interact');
	await toolbar.waitFor({ state: 'detached' });
	await chosen('Interact');
	await shot('interact');
	await selected('show-list');
	await interaction('Select');
	await toolbar.waitFor();
	await chosen('Select');
	await interaction('Interact');
	await press(at('show-list'));
	await text('Visit 51').waitFor();
	await at('size').selectOption('large');
	await text('Day day-1, ready yes, size large').waitFor();
	await at('note').fill('typed');
	assert.equal(await at('note').inputValue(), 'typed');
	await press(at('write'));
	await page.getByText('Not run in Edit. Use View to run it.').first().waitFor();
	await press(at('away'));
	await page.getByText('Links that leave this page open in View.').first().waitFor();
	assert.match(page.url(), /\/builder/);
	assert.equal(count('fixture-write'), 0, 'no Action ran from Edit');
	assert.equal(await persisted(), '[]', 'nothing was written to the stored page state');
	assert.equal(await unchanged(), saved, 'using the page changes no block');
	await interaction('Select');

	// A block that the live page hides can still be reached, for now.
	await choose('map-title');
	await selected('map-title');
	assert.equal(await at('row').count(), 51);
	await shot('shown-branch');
	await page.getByTestId('builder-back-to-live').click();
	await at('map-title').waitFor({ state: 'detached' });
	await choose('secret');
	await selected('secret');
	assert.equal(await at('secret').isVisible(), true);
	await page.keyboard.press('Escape');
	await at('secret').waitFor({ state: 'hidden' });
	await choose('late-row');
	await selected('late-row');
	await page.getByTestId('builder-back-to-live').click();
	await at('late-row').waitFor({ state: 'detached' });
	await choose('list-view');
	await page.locator('[data-testid="component-element-chrome"] [data-tone="selected"]').first().waitFor();
	assert.equal(await page.getByTestId('builder-back-to-live').count(), 0, 'a drawn branch needs no override');
	await page.keyboard.press('Escape');
	assert.equal(await unchanged(), saved, 'the override is never saved');

	// View starts from the stored state, keeps the activation's result and may write.
	await mode('View');
	await ready();
	assert.equal(count('activation'), 1, 'going to View does not run the activation again');
	assert.equal(await persisted(), '[]', 'leaving Edit writes nothing');
	await press(at('show-map'));
	await at('map-title').waitFor();
	const stored = await persisted();
	assert.match(stored, /map/);
	await press(at('write'));
	for (let tries = 0; count('fixture-write') < 1; tries += 1) {
		assert.ok(tries < 50, 'View runs the Action');
		await page.waitForTimeout(100);
	}
	await mode('Edit');
	await at('map-title').waitFor();
	await press(at('show-list'), { modifiers: ['Alt'] });
	await text('Visit 51').waitFor();
	assert.equal(await persisted(), stored, 'Edit starts from the stored state and leaves it alone');

	// Links and steps that change the page's query stay in memory too.
	const address = page.url();
	for (const id of ['step-list', 'link-list']) {
		await mode('View');
		await at('map-title').waitFor();
		assert.equal(await persisted(), stored, `View does not store what Edit chose (${id})`);
		await mode('Edit');
		await at('map-title').waitFor();
		await interaction('Interact');
		await press(at(id));
		await text('Visit 51').waitFor();
		assert.equal(page.url(), address, `${id} leaves the address alone`);
		await press(at('step-back'));
		await at('map-title').waitFor();
		await press(at(id));
		await text('Visit 51').waitFor();
	}
	await mode('View');
	await at('map-title').waitFor();
	assert.equal(await persisted(), stored, 'View starts from the stored state');

	// Saving and going through Layout do not run the activation again; another
	// activation setting does.
	assert.equal(count('activation'), 1);
	await mode('Edit');
	await choose('end');
	await open();
	await page.getByLabel('Block text', { exact: true }).fill('The end');
	await page.getByTestId('builder-save').click();
	await page.waitForFunction(() => window.fixtureSaved);
	await close();
	await mode('Layout');
	await at('secret').waitFor();
	await mode('Edit');
	await page.getByText(/^Day day-1/).waitFor();
	await page.waitForTimeout(500);
	assert.equal(count('activation'), 1, 'once for each time the Builder opens the page');
	await page.evaluate(() => window.fixtureSetup('fixture-tomorrow'));
	await page.getByText(/^Day day-2/).waitFor();
	assert.equal(count('activation'), 2);

	// Dialogs open over the page, never over the Builder's own controls.
	await load('/builder?mode=edit&extras');
	const modal = (id) => page.evaluate((id) => document.getElementById(id).matches(':modal'), id);
	await text('Read this first').waitFor();
	await inspector.waitFor();
	assert.equal(await modal('welcome'), false);
	await shot('dialog');
	await open();
	await close();
	await press(at('welcome-text'));
	await selected('welcome-text');
	await close();
	// Escape clears the selection, then closes the last dialog, but not one that may not be closed.
	const dialogOpen = (id) => page.evaluate((id) => document.getElementById(id).open, id);
	await page.keyboard.press('Escape');
	assert.equal(await outlined('welcome-text'), 0);
	await page.keyboard.press('Escape');
	assert.equal(await dialogOpen('welcome'), true, 'closeDisabled holds');
	await page.evaluate(() => document.getElementById('welcome').close());
	await press(at('open-help'), { modifiers: ['Alt'] });
	await text('How this works').waitFor();
	assert.equal(await modal('help'), false);
	await open();
	await close();
	await page.getByRole('button', { name: 'Close dialog' }).last().click({ modifiers: ['Alt'] });
	await text('How this works').waitFor({ state: 'hidden' });
	await press(at('open-help'), { modifiers: ['Alt'] });
	await text('How this works').waitFor();
	await page.keyboard.press('Escape');
	await text('How this works').waitFor({ state: 'hidden' });

	// An empty container has a box while it is selected.
	const height = (id) => at(id).evaluate((node) => node.getBoundingClientRect().height);
	const empty = () => height('empty');
	assert.deepEqual([await empty(), await height('spacer')], [0, 0], 'nothing is added to the live layout');
	await choose('empty');
	await page.waitForFunction(() => document.querySelector('[data-block-id="empty"]').getBoundingClientRect().height === 44);
	assert.equal(await height('spacer'), 0);
	await shot('empty-selected');
	await page.keyboard.press('Escape');
	await page.waitForFunction(() => document.querySelector('[data-block-id="empty"]').getBoundingClientRect().height === 0);

	// Markers that would overlap are one marker with the page's own label, in Edit as in View.
	const mapped = async (name) => {
		await load(`/builder?mode=${name}&overlap`);
		await text('2 stops').waitFor();
		await at('stop').nth(2).waitFor();
		await inspector.waitFor();
		await close();
		await page.waitForTimeout(500);
		return page.evaluate(() => [...document.querySelectorAll('[data-block-id="stops"] :is([data-tt-map-overlap], [data-block-id])')].map((node) => {
			const { left, top, width, height } = node.getBoundingClientRect();
			return [node.dataset.blockId || 'overlap', node.closest('.tt-map-overlap-grid') ? 'grid' : 'map', node.textContent, left, top, width, height].join();
		}));
	};
	const viewedMap = await mapped('view');
	await shot('overlap-view');
	const editedMap = await mapped('edit');
	await shot('overlap-edit');
	assert.deepEqual(editedMap, viewedMap, 'Edit draws the map as View does');
	assert.equal(editedMap.filter((line) => line.startsWith('stop,grid')).length, 2);
	assert.equal(await at('stops-label').count(), 1, 'the overlap part is not drawn in each marker');
	await press(at('stops-label'));
	await selected('stops-label');
	assert.equal(await page.evaluate(() => window.fixtureZoom), undefined, 'selecting does not zoom');
	await shot('overlap-selected');
	await press(at('stop').first());
	await selected('stop');
	assert.equal(await outlined('stop'), 3);
	await choose('stops-label');
	await selected('stops-label');
	assert.equal(await page.getByTestId('builder-back-to-live').count(), 0, 'it is on the page already');
	await press(at('stops-label'), { modifiers: ['Alt'] });
	await at('stops-label').waitFor({ state: 'detached' });
	assert.ok(await page.evaluate(() => window.fixtureZoom) > 13, 'Alt zooms the map in');
	assert.equal(await at('stop').count(), 3, 'the markers come apart');
	await shot('overlap-zoomed');

	// Markers in one place never come apart, so a press shows them over the map.
	await load('/builder?mode=edit&overlap=same');
	await text('2 stops').waitFor();
	await inspector.waitFor();
	const opened = page.locator('[data-tt-map-overlap][data-side="open"]');
	await press(at('stops-label'));
	await selected('stops-label');
	assert.equal(await opened.count(), 0, 'selecting opens no grid');
	await press(at('stops-label'), { modifiers: ['Alt'] });
	await opened.waitFor();
	assert.equal(await opened.locator('[data-block-id="stop"]').count(), 2);
	assert.equal(await page.evaluate(() => window.fixtureZoom), undefined, 'the map does not zoom');
	await shot('overlap-grid');
	await load('/builder?mode=edit&extras');
	await text('Read this first').waitFor();
	await inspector.waitFor();
	await page.evaluate(() => document.getElementById('welcome').close());

	// What was marked in Edit is not marked in View.
	await press(at('sourced-open'), { modifiers: ['Alt'] });
	await text('Marked: yes').waitFor();
	await mode('View');
	await text('Marked:').waitFor();
	assert.equal(await empty(), 0, 'the box is only drawn in Edit');
	await load();
	await text('Read this first').waitFor();
	assert.equal(await modal('welcome'), true, 'View keeps modal dialogs');

	// Save sends the template, and the same blocks from Edit as from Builder.
	// Builder runs nothing, so no late result of a live page stores its state
	// again after this.
	await load('/builder?mode=builder');
	await inspector.waitFor();
	await page.evaluate(() => localStorage.clear());
	const saves = [];
	for (const name of ['edit', 'builder']) {
		await load(`/builder?mode=${name}`);
		await at('secret').waitFor({ state: name === 'edit' ? 'hidden' : 'visible' });
		await at('row-name').first().waitFor();
		await inspector.waitFor();
		if (name === 'edit') {
			// Typed on the page, over the drawn "Visit 1".
			await press(at('row-name').first());
			await selected('row-name');
			await press(at('row-name').first());
			await page.waitForFunction(() => document.activeElement?.isContentEditable);
			await page.keyboard.press('ArrowRight');
			await page.keyboard.type(' today');
			await page.keyboard.press('Enter');
		} else {
			await choose('row-name');
			await open();
			await page.getByLabel('Block text', { exact: true }).fill('{item.name} today');
		}
		await page.waitForFunction(() => JSON.stringify(window.fixtureBlocks).includes('today'));
		await open();
		await page.getByTestId('builder-save').click();
		await page.waitForFunction(() => window.fixtureSaved);
		saves.push(await page.evaluate(() => window.fixtureSaved));
	}
	assert.match(saves[0], /"text":"\{item\.name\} today"/);
	assert.doesNotMatch(saves[0], /Visit 1/, 'no drawn value is saved');
	assert.equal(saves[0], saves[1], 'Edit and Builder save the same page');

	// A page that fills the screen keeps its frame in Edit, between the bars and
	// beside the Inspector. Only its own list scrolls.
	const frame = async () => (await page.waitForTimeout(500), /* the page's padding eases */ await page.getByRole('button', { name: /First visit/ }).first().waitFor(), page.evaluate(() => {
		const box = (selector) => { const { top, bottom, left, right, height } = document.querySelector(selector).getBoundingClientRect(); return { top, bottom, left, right, height }; };
		const drawer = document.querySelector('[data-testid="builder-drawer"]'), region = document.querySelector('[data-block-id="app-list"]');
		window.scrollTo(0, 500);
		return { view: innerHeight, width: innerWidth, document: document.documentElement.scrollHeight, scrolled: scrollY, wide: document.documentElement.scrollWidth > innerWidth,
			bar: box('[data-testid="builder-mode-toolbar"]'), page: box('[data-testid="seamless-page"]'), map: box('[data-testid="seamless-page"] [role="region"]'), list: box('[data-block-id="app-list"]'),
			drawer: drawer && box('[data-testid="builder-drawer"]'), listScrolls: region.scrollHeight > region.clientHeight + 1 };
	}));
	const fills = (at, name) => {
		assert.equal(at.document, at.view, `${name}: the page does not scroll`);
		assert.equal(at.scrolled, 0, name);
		assert.equal(at.wide, false, `${name}: no sideways scrolling`);
		assert.equal(at.page.top, 54, `${name}: under the top bar`);
		assert.ok(at.page.bottom <= at.bar.top && at.page.height > 300, `${name}: above the Builder's bar ${JSON.stringify(at)}`);
		assert.ok(Math.abs(at.map.height - at.page.height) <= 1, `${name}: the map has the canvas height ${JSON.stringify(at)}`);
		assert.ok(Math.abs(at.list.bottom - at.page.bottom) <= 1, `${name}: the list ends with the canvas`);
		assert.equal(at.listScrolls, true, `${name}: the list scrolls in its own region`);
	};
	await load('/builder?mode=view&app');
	await text('Visit 51').waitFor();
	await inspector.waitFor();
	await close();
	const viewed = await frame();
	fills(viewed, 'View');
	await shot('app-view');
	await load('/builder?mode=edit&app');
	await text('Day day-1').waitFor();
	await text('Visit 51').waitFor();
	await inspector.waitFor();
	await close();
	const editing = await frame();
	await shot('app-edit');
	fills(editing, 'Edit');
	// On a phone the bar of Edit has one row more than the bar of View.
	const place = (at) => [at.page, at.map, at.list].map(({ top, left, right }) => ({ top, left, right }));
	assert.deepEqual(place(editing), place(viewed), 'Edit lays the page out as View does');
	await open();
	const beside = await frame();
	fills(beside, 'Edit with the Inspector');
	if (beside.width >= 700) assert.ok(beside.page.right <= beside.drawer.left, 'the canvas ends at the Inspector');
	else assert.equal(beside.page.right, beside.width, 'a phone has no width to give up');
	await shot('app-edit-inspector');
	await close();
	const region = at('app-list');
	await region.evaluate((node) => node.scrollTo(0, 900));
	const row = at('app-name').nth(24);
	await press(row);
	await selected('app-name');
	assert.equal(await outlined('app-name'), 51, 'a row in the scrolled region selects its template');
	assert.ok(await region.evaluate((node) => node.scrollTop) > 300, 'selecting keeps the scroll position');
	await close();
	await shot('app-edit-selected');
	// The outline of a block without an element of its own follows the scroll.
	await choose('app-if');
	const gap = () => page.evaluate(() => {
		const box = document.querySelector('[data-testid="component-element-chrome"] [data-tone="selected"]'), next = document.querySelector('[data-block-id="app-next"]');
		return box && Math.abs(box.getBoundingClientRect().top - next.getBoundingClientRect().top);
	});
	await at('app-next').scrollIntoViewIfNeeded();
	await page.locator('[data-testid="component-element-chrome"] [data-tone="selected"]').first().waitFor();
	const from = await at('app-next').evaluate((node) => node.getBoundingClientRect().top);
	await region.evaluate((node) => node.scrollBy(0, 60));
	await page.waitForTimeout(200);
	assert.equal(Math.round(from - await at('app-next').evaluate((node) => node.getBoundingClientRect().top)), 60);
	assert.ok(await gap() <= 4, `the outline follows: ${await gap()}`);
	assert.equal(await page.evaluate(() => scrollY), 0);
	for (const name of ['layout', 'builder']) {
		await load(`/builder?mode=${name}&app`);
		await text('When item.id').waitFor();
		assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight), `${name} keeps the scrolling canvas`);
	}

	// Layout and Builder still draw the page's parts and run nothing.
	const before = runs.length;
	for (const name of ['layout', 'builder']) {
		await load(`/builder?mode=${name}`);
		await at('secret').waitFor();
		assert.equal(await at('map-title').count(), 1);
		assert.equal(await at('row').count(), 1);
		assert.equal(await at('secret').isVisible(), true);
		const labels = (await page.locator('[data-testid="seamless-page"] small').allInnerTexts()).filter((label) => /^(When|Otherwise|List template|Let) /.test(label));
		assert.deepEqual(labels, ['When query.view', 'Otherwise query.view', 'List template · Records', 'Let label', 'List template · Records']);
		await shot(name);
	}
	assert.equal(runs.slice(before).includes('activation'), false);
	assert.deepEqual(errors, []);
}

let browser;
try {
	await vite.listen();
	if (screenshots) await mkdir(screenshots, { recursive: true, mode: 0o700 });
	const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
	browser = await loadPlaywright().chromium.launch({ ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	for (const [profile, options] of Object.entries({
		desktop: { viewport: { width: 1280, height: 840 } },
		mobile: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true },
		...(screenshots ? { 'desktop-dark': { viewport: { width: 1280, height: 840 }, colorScheme: 'dark' }, 'mobile-dark': { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, colorScheme: 'dark' } } : {})
	})) {
		const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
		try { await exercise(context, profile); console.log(`${profile}: passed`); } finally { await context.close(); }
	}
	console.log('Builder Edit draws and edits the live page at 1280px and 360px');
} finally {
	await browser?.close();
	await vite.close();
}
