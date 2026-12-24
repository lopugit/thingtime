// Browser check for Webpages with viewport: "app" and for tt-mapbox fitPadding
// and onMapClick: the real LiveWebpage inside the real page frame and footer,
// with a synthetic account, page and map SDK, at desktop width and 360px.
// Usage: npm run test:app-page:browser [-- <screenshot directory>]
// Set THINGTIME_PLAYWRIGHT to a playwright package directory when MCP/ has none.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { gotoPage } from './lib/load-page.mjs';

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
const html = '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/scripts/app-page-viewport.browser.fixture.tsx"></script></html>';
const vite = await createServer({
	root, configFile: false, envDir: false, publicDir: false,
	resolve: { alias: { '~': join(root, 'app') } },
	server: { host: '127.0.0.1', port: ports.web, strictPort: true, hmr: false },
	plugins: [{ name: 'app-page-fixture', configureServer(server) {
		server.middlewares.use(async (request, response, next) => {
			if (!/^\/(p\/|t\/|builder)/.test(request.url || '')) return next();
			try {
				response.setHeader('content-type', 'text/html');
				response.end(await server.transformIndexHtml(request.url, html));
			} catch (error) { next(error); }
		});
	} }]
});

const installSdk = () => {
	window.fixtureFits = [];
	window.mapboxgl = {
		Map: class {
			handlers = {};
			constructor({ container }) {
				this.container = container;
				container.style.position = 'relative';
				// As the SDK does: one click handler for the canvas and the markers over it.
				container.addEventListener('click', (originalEvent) => this.handlers.click?.({ originalEvent }));
			}
			addControl() {}
			on(event, callback) { this.handlers[event] = callback; if (event === 'load') queueMicrotask(callback); }
			getContainer() { return this.container; }
			fitBounds(_bounds, { padding }) { window.fixtureFits.push(padding); }
			jumpTo() {} resize() {} getSource() {} remove() {}
		},
		NavigationControl: class {},
		LngLatBounds: class { extend() {} isEmpty() { return false; } },
		Marker: class {
			constructor({ element }) { this.element = element; }
			setLngLat() { return this; }
			addTo(map) { this.element.style.cssText += 'position:absolute;left:8px;top:8px'; map.container.append(this.element); return this; }
			getElement() { return this.element; }
			remove() { this.element.remove(); }
		}
	};
};
const version = (feature, value) => ({ [feature]: { version: value } });

async function exercise(context, profile) {
	const page = await context.newPage(), errors = [];
	page.setDefaultTimeout(60_000);
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => { if (message.type() === 'error' && message.text().includes('Error handled by React Router')) errors.push(message.text()); });
	await page.addInitScript(installSdk);
	await page.route(origin + '/api/**', (route) => route.fulfill({ json: { ok: true, publicToken: 'pk.fixture' } }));
	await page.route('**/vendor/mapbox-gl/**', (route) => route.fulfill({ contentType: route.request().url().endsWith('.css') ? 'text/css' : 'text/javascript', body: '' }));
	await page.route('**/.well-known/thingtime-capabilities.json', (route) => route.fulfill({ json: { schemaVersion: 1, origin, features: { ...version('api.maps', '1.5.0'), ...version('api.webpages-resolve', '1.34.0'), ...version('api.actions-run', '1.46.0') } } }));
	const open = async (path) => {
		await gotoPage(page, origin + path);
		try { await page.getByText('Row 1', { exact: true }).waitFor(); }
		catch (error) { throw new Error(JSON.stringify({ path, errors, content: (await page.locator('body').innerText()).slice(0, 600) }), { cause: error }); }
	};
	const measure = () => page.evaluate(() => {
		const rect = (selector) => { const box = document.querySelector(selector)?.getBoundingClientRect(); return box && { top: box.top, bottom: box.bottom, height: box.height }; };
		const list = document.querySelector('#fixture-list');
		window.scrollTo(0, 500);
		return {
			view: innerHeight, document: document.documentElement.scrollHeight, body: document.body.scrollHeight, scrolled: scrollY, wide: document.documentElement.scrollWidth > innerWidth,
			footer: rect('.thingtimeFooter')?.height ?? 0, surface: rect('[data-testid="seamless-page"]'), app: rect('[data-testid="seamless-page"] section'), list: rect('#fixture-list'),
			listScrolls: list.scrollHeight > list.clientHeight + 1
		};
	});
	const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) <= 1, `${message}: ${actual} is not ${expected}`);
	const locked = (at, top, bottom, name) => {
		assert.equal(at.document, at.view, `${name}: the document is exactly the window`);
		assert.equal(at.body, at.view, `${name}: the body is exactly the window`);
		assert.equal(at.scrolled, 0, `${name}: the document cannot scroll`);
		assert.equal(at.wide, false, `${name}: no sideways scrolling`);
		assert.equal(at.footer, 0, `${name}: no footer`);
		for (const part of ['surface', 'app']) {
			near(at[part].top, top, `${name}: ${part} top`);
			near(at[part].bottom, bottom, `${name}: ${part} bottom`);
		}
		near(at.list.bottom, bottom, `${name}: list bottom`);
		assert.equal(at.listScrolls, true, `${name}: the list scrolls inside itself`);
	};

	await open('/p/fixture-app');
	const app = await measure();
	locked(app, 54, app.view, `${profile} /p`);
	await page.getByText('Row 60', { exact: true }).scrollIntoViewIfNeeded();
	assert.ok(await page.locator('#fixture-list').evaluate((list) => list.scrollTop > 0), 'the inner block scrolls');
	assert.equal(await page.evaluate(() => scrollY), 0);
	if (screenshots) await page.screenshot({ path: join(screenshots, `${profile}-app-page.png`) });

	// Shell variables: a taller bar and a bottom dock both resize it.
	await page.evaluate(() => { const style = document.documentElement.style; style.setProperty('--tt-nav-clearance', '80px'); style.setProperty('--tt-shell-inset-bottom', '60px'); });
	await page.waitForFunction(() => getComputedStyle(document.querySelector('.mainFlexRoot')).paddingBottom === '60px'); // the frame eases its padding
	locked(await measure(), 80, app.view - 60, `${profile} docked`);
	await page.evaluate(() => document.documentElement.removeAttribute('style'));

	// fitPadding reads page state; a background tap runs $ui steps, a marker tap does not.
	await page.waitForFunction(() => window.fixtureFits.length > 0);
	assert.deepEqual(await page.evaluate(() => window.fixtureFits.at(-1)), { top: 12, right: 42, bottom: 42, left: 42 });
	await page.getByRole('button', { name: 'Raise sheet' }).click();
	await page.waitForFunction(() => window.fixtureFits.at(-1).bottom > 100);
	const raised = await page.evaluate(() => window.fixtureFits.at(-1));
	assert.ok(raised.top + raised.bottom <= 198 * 0.9 + 0.01, 'padding is held inside the 200px map');
	await page.getByRole('button', { name: 'First point' }).click();
	await page.getByText('Sheet: 180', { exact: false }).waitFor();
	assert.equal(await page.getByText('Tapped: yes', { exact: false }).count(), 0, 'a marker tap is not a map tap');
	await page.getByRole('region', { name: 'Fixture map' }).click({ position: { x: 200, y: 160 } });
	await page.getByText('Tapped: yes', { exact: false }).waitFor();
	await page.waitForFunction(() => window.fixtureFits.at(-1).bottom === 42);

	// A label that reads the selection redraws the marker during the press itself.
	await open('/p/fixture-app?map');
	await page.getByRole('button', { name: 'Stop none' }).locator('[data-tt-map-marker-face]').click();
	await page.getByRole('button', { name: 'Stop one' }).waitFor();
	assert.equal(await page.getByText('Chosen one, background no').count(), 1, 'a redrawn marker is still a marker tap');
	await page.getByRole('region', { name: 'Component map' }).click({ position: { x: 200, y: 160 } });
	await page.getByText('Chosen one, background yes').waitFor();
	await open('/p/fixture-app');

	// Leaving the page gives the document and footer back.
	await page.evaluate(() => window.fixtureNavigate('/elsewhere'));
	await page.getByRole('heading', { name: 'Another page' }).waitFor();
	assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight && document.querySelector('.thingtimeFooter').getBoundingClientRect().height > 0 && getComputedStyle(document.body).overflow !== 'hidden'));

	await open('/t/fixture-app');
	const standalone = await measure();
	assert.ok(standalone.surface.height > 0, 'a /t/ page is not blank');
	locked(standalone, 0, standalone.view - 22, `${profile} /t`);

	// A layout block after the frame is outside the page: it stays reachable.
	await open('/p/fixture-app?layoutblock');
	// A real wheel over the frame: a script can scroll a page that a visitor cannot.
	await page.mouse.move(100, 80);
	await page.mouse.wheel(0, 2000);
	await page.waitForFunction(() => document.querySelector('#layout-block').getBoundingClientRect().bottom <= innerHeight + 1, null, { timeout: 5000 })
		.catch(() => assert.fail('a block beside the page frame can be reached'));
	assert.equal((await measure()).listScrolls, true);

	await open('/p/fixture-app?component');
	const component = await measure();
	locked(component, 54, component.view, `${profile} component`);

	await open('/p/fixture-app?ordinary');
	const ordinary = await measure();
	assert.ok(ordinary.document > ordinary.view && ordinary.scrolled > 0 && ordinary.footer > 0, 'a page without viewport still scrolls and keeps its footer');
	assert.equal(ordinary.listScrolls, false);

	// The execution wrapper is no box in the author's layout: a Component that is
	// the flexible part of a fixed-height column scrolls inside itself.
	for (const [display, kind] of [['flex', 'ordinary'], ['grid', 'ordinary'], ['flex', 'app']]) {
		await open(`/p/fixture-app?boxed=${display}&${kind}`);
		const name = `${profile} ${display} Component on an ${kind} page`;
		const box = await page.evaluate(() => {
			const list = document.querySelector('#fixture-list'), column = document.querySelector('#fixture-column').getBoundingClientRect();
			return { column: column.height, bottom: column.bottom, listBottom: list.getBoundingClientRect().bottom, scrollHeight: list.scrollHeight, clientHeight: list.clientHeight, wide: document.documentElement.scrollWidth > innerWidth };
		});
		console.log(name, JSON.stringify(box));
		if (screenshots) await page.screenshot({ path: join(screenshots, `${profile}-boxed-${display}-${kind}.png`) });
		assert.ok(box.scrollHeight > box.clientHeight + 1, `${name}: the list scrolls inside itself`);
		near(box.column, 400, `${name}: the column keeps its height`);
		near(box.listBottom, box.bottom, `${name}: the list ends with the column`);
		assert.equal(box.wide, false, `${name}: no sideways scrolling`);
		await page.locator('#fixture-list').evaluate((list) => list.scrollTo(0, list.scrollHeight));
		assert.ok(await page.getByText('Row 60', { exact: true }).evaluate((row) => row.getBoundingClientRect().bottom <= document.querySelector('#fixture-column').getBoundingClientRect().bottom + 1), `${name}: the last row can be reached`);
	}

	await open('/builder?mode=view');
	const preview = await measure();
	assert.equal(preview.document, preview.view, 'Builder View previews the locked page');
	assert.ok(preview.surface.bottom < preview.view, 'above the Builder toolbar');
	await open('/builder?mode=edit');
	const editing = await measure();
	assert.equal(editing.document, editing.view, 'Edit is the locked page too');
	assert.equal(editing.scrolled, 0);
	assert.equal(editing.footer, 0);
	assert.equal(editing.listScrolls, true);
	assert.ok(editing.surface.bottom < editing.view, 'above the Builder toolbar');
	// Layout and Builder draw every part of the page, so their canvas scrolls.
	for (const mode of ['layout', 'builder']) {
		await open(`/builder?mode=${mode}`);
		const canvas = await measure();
		assert.ok(canvas.document > canvas.view && canvas.footer > 0, `the ${mode} canvas keeps scrolling`);
	}

	await open('/builder?mode=edit&ordinary');
	const tick = page.getByRole('checkbox', { name: 'Fill the screen (app page)' });
	const inspector = page.getByRole('button', { name: 'Inspector', exact: true });
	await inspector.waitFor();
	if (await inspector.getAttribute('aria-expanded') === 'false') await inspector.click();
	assert.equal(await tick.isChecked(), false);
	await page.locator('[data-testid="builder-fill-screen"]').scrollIntoViewIfNeeded();
	await page.locator('[data-testid="builder-fill-screen"]').click();
	assert.equal(await tick.isChecked(), true);
	if (screenshots) await page.screenshot({ path: join(screenshots, `${profile}-tick-box.png`) });
	// Closing the Inspector keeps the change, still saveable; Discard drops it.
	const save = page.getByTestId('builder-save');
	const reopen = async () => { await page.getByRole('button', { name: 'Close builder' }).click(); await inspector.click(); };
	await reopen();
	assert.equal(await tick.isChecked(), true);
	assert.equal(await save.isEnabled(), true, 'a reopened Inspector can still save the tick');
	await page.getByTestId('builder-discard').click();
	assert.equal(await tick.isChecked(), false);
	assert.equal(await save.isEnabled(), false);
	await page.locator('[data-testid="builder-fill-screen"]').click();
	await save.click();
	await page.waitForFunction(() => window.fixtureSaved);
	assert.equal(await page.evaluate(() => window.fixtureSaved.viewport), 'app');
	assert.deepEqual(errors, []);
}

let browser;
try {
	await vite.listen();
	if (screenshots) await mkdir(screenshots, { recursive: true, mode: 0o700 });
	const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
	browser = await loadPlaywright().chromium.launch({ ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	for (const [profile, options] of Object.entries({ desktop: { viewport: { width: 1280, height: 840 } }, mobile: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } })) {
		const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
		try { await exercise(context, profile); } finally { await context.close(); }
	}
	console.log('App page viewport, fitPadding and onMapClick pass at 1280px and 360px');
} finally {
	await browser?.close();
	await vite.close();
}
