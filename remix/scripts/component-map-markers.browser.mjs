/** Authored markers of a tt-mapbox inside a Component, in a real browser. The
 * Mapbox SDK, records and API replies are synthetic: no token is needed.
 * Run: node remix/scripts/component-map-markers.browser.mjs <private screenshot directory>
 * TT_PLAYWRIGHT_MODULE and TT_CHROMIUM_EXECUTABLE choose the browser.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { gotoPage } from './lib/load-page.mjs';

const { ports } = createRequire(import.meta.url)('./worktree-ports.cjs').resolveDevContext();
const root = fileURLToPath(new URL('../', import.meta.url));
const screenshots = resolve(process.argv[2] ?? '/tmp/thingtime-component-map');
const origin = 'http://127.0.0.1:' + ports.web;
const { chromium } = await import(process.env.TT_PLAYWRIGHT_MODULE || 'playwright');
const html = `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body { margin: 0; font: 14px system-ui; } [aria-label="Component map"] { position: relative; background: #ddebe6; } button { min-height: 44px; }</style>
<div id="root"></div><script type="module" src="/scripts/component-map-markers.browser.fixture.tsx"></script></html>`;

const installSdk = () => {
	window.mapboxgl = {
		Map: class {
			constructor({ container }) { this.container = container; }
			addControl() {}
			on(event, callback) { if (event === 'load') queueMicrotask(callback); }
			fitBounds() {}
			jumpTo() {}
			resize() {}
			getSource() {}
			remove() {}
		},
		NavigationControl: class {},
		LngLatBounds: class { extend() {} isEmpty() { return false; } },
		Marker: class {
			constructor({ element }) { this.element = element; }
			setLngLat([longitude, latitude]) { this.longitude = longitude; this.latitude = latitude; return this; }
			addTo(map) {
				Object.assign(this.element.style, { position: 'absolute', left: '8px', top: this.longitude > 144.96 ? '250px' : '8px' });
				if (location.search === '?paged') Object.assign(this.element.style, { left: `${(this.longitude - 144) * 100}%`, top: `${(-37 - this.latitude) * 100}%` });
				// As Mapbox GL 3.30 does.
				if (!this.element.style.pointerEvents) this.element.style.pointerEvents = 'auto';
				map.container.append(this.element);
				return this;
			}
			getElement() { return this.element; }
			remove() { this.element.remove(); }
		}
	};
};
const sdk = `(${installSdk})();`;
const stops = [['quay', 'Copper Quay', 144.95], ['fern', 'Fern Library', 144.97]]
	.map(([id, title, longitude]) => ({ id, coordinates: [longitude, -37.81], crystal: { title, note: `${id} note`, guest: id === 'quay' ? 'Ada' : '', action: 'fixture-stolen' } }));
const many = Array.from({ length: 60 }, (_, index) => ({ id: `s${index}`, coordinates: [144.9 + index / 1000, -37.81], crystal: { title: `Stop ${index}` } }));

// 30 pins in a 6 by 5 grid, ten a page.
const grid = Array.from({ length: 30 }, (_, index) => ({ id: `g${index}`, coordinates: [144.04 + (index % 6) * 0.15, -37.08 - Math.floor(index / 6) * 0.18], crystal: { title: `Stop ${index}` } }));

const server = await createServer({
	root, configFile: false, envDir: false, publicDir: false,
	resolve: { alias: { '~': join(root, 'app') } },
	server: { host: '127.0.0.1', port: ports.web, strictPort: true, hmr: false },
	plugins: [{ name: 'synthetic-component-map', configureServer(vite) {
		vite.middlewares.use(async (request, response, next) => {
			if (!request.url?.startsWith('/p/fixture-map')) return next();
			try {
				response.setHeader('content-type', 'text/html');
				response.end(await vite.transformIndexHtml(request.url, html));
			} catch (error) { next(error); }
		});
	} }]
});

let browser;
try {
	await server.listen();
	await mkdir(screenshots, { recursive: true, mode: 0o700 });
	browser = await chromium.launch({ chromiumSandbox: true, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });
	const markup = {};
	for (const [name, viewport] of Object.entries({ desktop: { width: 1280, height: 840 }, mobile: { width: 360, height: 780 } })) {
		for (const form of ['component', 'expanded', 'pins', 'slot', 'slot&expanded', 'paged', ...(name === 'desktop' ? ['heavy'] : [])]) {
			const context = await browser.newContext({ viewport });
			try { markup[form] = await exercise(await context.newPage(), form, name, viewport); }
			finally { await context.close(); }
		}
		assert.deepEqual(markup.expanded, markup.component, 'the expanded blocks draw the same markers');
	}
	console.log('Component map markers: ok');
} finally {
	await browser?.close();
	await server.close();
}

async function exercise(page, form, name, viewport) {
	page.setDefaultTimeout(20_000);
	const errors = [], runs = [];
	// ?paged: answers page `n` of the stops once `allowed` reaches it.
	let pagedStops = grid, allowed = 0, answered = 0;
	page.on('pageerror', (error) => errors.push(error.message));
	await page.addInitScript(sdk);
	await page.route(origin + '/vendor/mapbox-gl/**/mapbox-gl.js', (route) => route.fulfill({ contentType: 'text/javascript', body: sdk }));
	await page.route(origin + '/vendor/mapbox-gl/**/mapbox-gl.css', (route) => route.fulfill({ contentType: 'text/css', body: '' }));
	await page.route(origin + '/.well-known/thingtime-capabilities.json', (route) => route.fulfill({ json: { schemaVersion: 1, origin, features: {
		'api.maps': { version: '1.2.0' }, 'api.webpages-resolve': { version: '1.16.0' }, 'api.actions-run': { version: '1.46.0' }, 'api.mongodb-endpoint': { version: '1.1.0' }
	} } }));
	await page.route(origin + '/api/v1/maps', (route) => route.fulfill({ json: { ok: true, publicToken: 'pk.fixture' } }));
	await page.route(origin + '/api/v1/actions/run', async (route) => {
		const { action, inputs } = route.request().postDataJSON();
		if (form === 'paged' && action === 'fixture-stops') {
			const at = Number(inputs.cursor || 0);
			while (at >= allowed) await new Promise((resolve) => setTimeout(resolve, 10));
			answered = at + 1;
			return route.fulfill({ json: { ok: true, status: 'ok', durationMs: 1, opsUsed: 1, result: { items: pagedStops.slice(at * 10, at * 10 + 10), nextCursor: at < 2 ? String(at + 1) : null } } });
		}
		if (action !== 'fixture-stops') runs.push({ action, inputs });
		return route.fulfill({ json: { ok: true, status: 'ok', durationMs: 1, opsUsed: 1, result: action === 'fixture-stops' ? { items: form === 'heavy' ? many : stops } : {} } });
	});
	await gotoPage(page, `${origin}/p/fixture-map${form === 'component' ? '' : `?${form}`}`);
	if (form === 'pins') {
		await page.getByRole('button', { name: 'Copper Quay' }).waitFor();
		assert.equal(await page.locator('[data-tt-map-point] strong').count(), 0);
		assert.deepEqual(errors, []);
		return null;
	}
	if (form === 'paged') {
		const pins = (count) => page.waitForFunction((count) => document.querySelectorAll('button[data-tt-map-point]').length === count, count);
		// The first read shows its pages as they come.
		for (allowed = 1; allowed <= 3; allowed++) await pins(allowed * 10);
		await page.evaluate(() => {
			const count = () => document.querySelectorAll('button[data-tt-map-point]').length;
			window.pinCounts = [count()];
			new MutationObserver(() => { if (count() !== window.pinCounts.at(-1)) window.pinCounts.push(count()); }).observe(document.querySelector('[aria-label="Component map"]'), { childList: true, subtree: true });
		});
		// Any Action reads the source again. Its last page is still on its way.
		pagedStops = grid.slice(0, 24);
		allowed = 2;
		answered = 0;
		await page.getByRole('button', { name: 'Save' }).click();
		for (const end = Date.now() + 20_000; answered < 2; await page.waitForTimeout(20)) assert.ok(Date.now() < end, 'the source is read again');
		await page.waitForTimeout(500);
		await page.screenshot({ path: join(screenshots, `${form}-${name}.png`) });
		assert.deepEqual(await page.evaluate(() => window.pinCounts), [30], 'the pins stay while the source reads again');
		allowed = 3;
		await pins(24);
		assert.deepEqual(await page.evaluate(() => window.pinCounts), [30, 24], 'the new result replaces the old one once');
		assert.deepEqual(errors, []);
		return null;
	}
	if (form.startsWith('slot')) {
		for (const title of ['Copper Quay', 'Fern Library']) {
			await page.getByRole('button', { name: `Visit ${title}` }).click();
			await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
		}
		assert.deepEqual(runs.map(({ inputs }) => inputs), [{ stop: 'quay', row: 'quay' }, { stop: 'fern', row: 'fern' }]);
		assert.deepEqual(errors, []);
		return null;
	}
	if (form === 'heavy') {
		const more = page.getByRole('button', { name: 'Keep drawing' });
		await more.waitFor({ timeout: 60_000 });
		assert.equal(await more.count(), 1);
		const drawn = await page.locator('div[data-tt-map-point] b').count();
		assert.ok(drawn > 0 && drawn < many.length, `${drawn} of ${many.length} markers drew before the pause`);
		await page.screenshot({ path: join(screenshots, `${form}-${name}.png`) });
		await more.click({ timeout: 60_000 });
		await page.waitForFunction((count) => document.querySelectorAll('div[data-tt-map-point] b').length === count, many.length, { timeout: 120_000 });
		assert.equal(await more.count(), 0);
		assert.deepEqual(errors, []);
		return null;
	}
	await page.getByText('Fern Library on Monday').waitFor();
	const holder = (text) => page.locator('div[data-tt-map-point]').filter({ hasText: text });
	const first = holder('Copper Quay on Monday'), second = holder('Fern Library on Monday');
	assert.equal(await first.getByText('Note: quay note').count(), 1);
	assert.equal(await second.getByText('Note: fern note').count(), 1);
	const size = await page.locator('[aria-label="Component map"]').boundingBox();
	console.log(`${form}, ${name}: the map is ${size?.width} × ${size?.height} px`);
	assert.ok(size?.height === 480 && size.width > viewport.width / 2, 'the map keeps its authored height and the page width');
	const drawn = await page.locator('div[data-tt-map-point]').evaluateAll((all) => all.map((node) => node.textContent));

	// The saved Action gets this marker's point and this marker's field, not the other's.
	await second.getByLabel('Note for Fern Library').fill('Typed on Fern');
	await first.getByRole('button', { name: 'Visit Copper Quay' }).click();
	const settled = () => page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
	await settled();
	// Its own required field is empty, so nothing runs; the first marker's was fine.
	await second.getByRole('button', { name: 'Visit Fern Library' }).click();
	assert.equal(runs.length, 1);
	await second.getByLabel('Guest for Fern Library').fill('Bo');
	await second.getByRole('button', { name: 'Visit Fern Library' }).click();
	await settled();
	// Enter runs the button of the marker the field is in.
	await second.getByLabel('Note for Fern Library').press('Enter');
	await settled();
	const fern = { action: 'fixture-visit', inputs: { stop: 'fern', note: 'Typed on Fern', guest: 'Bo' } };
	assert.deepEqual(runs, [{ action: 'fixture-visit', inputs: { stop: 'quay', note: 'quay note', guest: 'Ada' } }, fern, fern]);
	// A $ui step with form: true reads this marker's fields, not the last one's.
	await first.getByRole('button', { name: 'Keep Copper Quay' }).click();
	await page.getByText('Kept: quay note').waitFor();

	// A $ui step changes page state; only that marker shows as chosen, and drafts stay.
	await second.getByRole('button', { name: 'Show Fern Library' }).click();
	await page.getByText('Open stop: fern').waitFor();
	await second.getByText('Chosen').waitFor();
	assert.equal(await first.getByText('Chosen').count(), 0);
	assert.equal(await second.getByLabel('Note for Fern Library').inputValue(), 'Typed on Fern');
	await page.screenshot({ path: join(screenshots, `${form}-${name}.png`) });
	assert.deepEqual(errors, []);
	return drawn;
}
