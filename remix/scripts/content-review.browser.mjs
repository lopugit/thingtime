// Browser check of the notice for content that waits and of its review: the real
// LiveWebpage with a synthetic account, page and API, at 1280px and 360px, light and
// dark. See content-review.browser.fixture.tsx.
// Usage: npm run test:content-review:browser [-- <screenshot directory>]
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
const html = '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:16px system-ui;background:var(--tt-page-bg)}#root{color:var(--tt-ink)}</style><div id="root"></div><script type="module" src="/scripts/content-review.browser.fixture.tsx"></script></html>';
const vite = await createServer({
	root, configFile: false, envDir: false, publicDir: false,
	resolve: { alias: { '~': join(root, 'app') } },
	server: { host: '127.0.0.1', port: ports.web, strictPort: true, hmr: false },
	plugins: [{ name: 'content-review-fixture', configureServer(server) {
		server.middlewares.use(async (request, response, next) => {
			if (!/^\/p\//.test(request.url || '')) return next();
			try {
				response.setHeader('content-type', 'text/html');
				response.end(await server.transformIndexHtml(request.url, html));
			} catch (error) { next(error); }
		});
	} }]
});
const documents = [
	{ id: 'fixture-page', kind: 'webpage', name: 'Garden visits', own: true, approved: false, hash: 'page-hash', savedBy: { by: 'person', name: 'kim' }, content: { blocks: [{ text: 'Plan the day', props: { 'data-tt-action': 'fixture-plan' } }, { source: { action: 'fixture-visits' } }] } },
	{ id: 'fixture-part', kind: 'component', name: 'Visit card', own: true, approved: false, hash: 'part-hash', savedBy: { by: 'connection', name: 'Notes app', runsActions: false }, content: { render: { tag: 'b', children: ['<i>Text</i>'] } } }
];

/** Where Approve is, what is drawn at its middle, and how the review looks. */
const look = (page) => page.evaluate(() => {
	const host = document.querySelector('[data-testid="content-review"]'), shadow = host.shadowRoot, dialog = shadow.querySelector('dialog');
	const approve = [...shadow.querySelectorAll('button')].find((button) => button.textContent === 'Approve'), { x, y, width, height } = approve.getBoundingClientRect();
	const at = document.elementFromPoint(x + width / 2, y + height / 2), inside = shadow.elementFromPoint(x + width / 2, y + height / 2);
	const text = (node) => { const { color, fontSize, visibility, opacity, backgroundColor } = getComputedStyle(node); return { color, fontSize, visibility, opacity, backgroundColor }; };
	return {
		approve: { x, y, width, height }, onTop: at === host && inside === approve,
		styles: [dialog, ...shadow.querySelectorAll('h2, p, pre, button')].map(text),
		focused: document.activeElement === host ? shadow.activeElement?.tagName : document.activeElement?.tagName,
		open: document.querySelectorAll('dialog:modal, :popover-open').length, scroll: scrollY, parent: host.parentElement.tagName
	};
});

let browser;
try {
	await vite.listen();
	if (screenshots) await mkdir(screenshots, { recursive: true, mode: 0o700 });
	browser = await loadPlaywright().chromium.launch({ chromiumSandbox: true, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });
	for (const width of [1280, 360]) for (const colorScheme of ['light', 'dark']) {
		const context = await browser.newContext({ viewport: { width, height: width === 360 ? 740 : 800 }, colorScheme });
		const errors = [], approved = [];
		const open = async (query, waits = true) => {
			const page = await context.newPage();
			page.setDefaultTimeout(30_000);
			page.on('pageerror', (error) => errors.push(error.message));
			await page.route(`${origin}/.well-known/thingtime-capabilities.json`, (route) => route.fulfill({ json: { schemaVersion: 1, origin, features: { 'api.attachment-content': { version: '1.999.0' }, 'api.mongodb-endpoint': { version: '1.999.0' }, 'api.things': { version: '1.999.0' }, 'api.things-review': { version: '1.99.0' }, 'api.actions-run': { version: '1.999.0' }, 'api.webpages-resolve': { version: '1.999.0' } } } }));
			await page.route(`${origin}/api/v1/**`, (route) => {
				const request = route.request(), { pathname } = new URL(request.url());
				if (pathname === '/api/v1/actions/run') return route.fulfill({ status: 409, json: { ok: false, error: 'It waits.', reason: 'review_needed', review: { path: '/p/fixture-page', documents: documents.map(({ id }) => id) } } });
				if (pathname === '/api/v1/webpages/resolve') return route.fulfill({ json: { ok: true, page: { id: 'fixture-page', crystal: { name: 'Garden visits', blocks: [] } }, source: 'user', components: [], refs: {}, drawn: { root: 'fixture-page', documents: { 'fixture-page': null, 'fixture-part': null } } } });
				if (query.includes('data') && pathname === '/api/v1/things') return route.fulfill({ json: { ok: true, thing: { id: 'fixture-page', thingtime: ['data'], crystal: {} } } });
				if (query.includes('data') && pathname === '/api/v1/things/review') return route.fulfill({ json: { ok: true, documents: [], missing: true } });
				if (pathname !== '/api/v1/things/review') return route.fulfill({ json: { ok: true } });
				if (request.method() === 'GET') return route.fulfill({ json: { ok: true, documents, missing: false } });
				approved.push(request.postDataJSON());
				return route.fulfill({ json: { ok: true, approved: documents.length } });
			});
			await gotoPage(page, `${origin}/p/fixture-page?${waits ? 'review=1' : ''}${query}`);
			const notice = page.getByTestId('review-notice');
			if (waits) await notice.waitFor().catch(async (error) => { throw new Error(`${query || 'plain'}: ${errors.join('; ')} ${(await page.locator('body').innerText()).slice(0, 400)}`, { cause: error }); });
			return { page, notice };
		};
		const shot = async (page, name) => {
			await page.evaluate(() => Promise.all([document, document.querySelector('[data-testid="content-review"]')?.shadowRoot].flatMap((root) => root?.getAnimations() ?? []).filter((animation) => animation instanceof window.CSSTransition).map((animation) => animation.finished.catch(() => {}))));
			if (screenshots) await page.screenshot({ path: join(screenshots, `${name}-${width}-${colorScheme}.png`) });
		};
		/** Where the focus is once a review has closed. */
		const focused = async (page, text) => {
			await page.waitForTimeout(300);
			assert.equal(await page.evaluate(() => document.activeElement?.textContent), text);
		};
		const review = async ({ page, notice }) => {
			await notice.getByRole('button', { name: 'Review' }).press('Enter');
			await page.getByRole('dialog').waitFor();
		};

		const plain = await open('');
		assert.deepEqual(await plain.notice.getByRole('button').allTextContents(), ['Review'], 'the notice opens the review and approves nothing');
		await shot(plain.page, 'notice');
		await review(plain);
		await plain.page.keyboard.press('Enter');
		await plain.page.keyboard.press('Space');
		assert.equal(approved.length, 0, 'a key that is still down approves nothing');
		await plain.page.waitForTimeout(2500);
		const wanted = await look(plain.page);
		assert.deepEqual([wanted.onTop, wanted.focused, wanted.parent], [true, 'H2', 'BODY']);
		await shot(plain.page, 'review');
		const row = (name) => plain.page.getByRole('dialog').getByRole('button', { name }), turned = (name) => row(name).locator('svg').evaluate((arrow) => getComputedStyle(arrow).transform);
		const stopAsking = /Stop being asked about “Notes app”/;
		assert.equal(await row(stopAsking).getAttribute('aria-expanded'), 'false');
		const closed = await turned(/Garden visits/);
		await row(/Garden visits/).click();
		await shot(plain.page, 'review-open');
		assert.notEqual(await turned(/Garden visits/), closed, 'the arrow of an open part is turned');
		await row(/Garden visits/).click();
		await row(stopAsking).click();
		await row(stopAsking).scrollIntoViewIfNeeded();
		await shot(plain.page, 'review-stop-asking');
		const { low, sizes, box } = await plain.page.evaluate(() => {
			const shadow = document.querySelector('[data-testid="content-review"]').shadowRoot, dialog = shadow.querySelector('dialog');
			const rgb = (value) => value.match(/[\d.]+/g).map(Number);
			const light = (color) => { const [r, g, b] = color.map((part) => { const v = part / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
			const behind = (node) => { for (let at = node; at; at = at.parentElement) { const color = rgb(getComputedStyle(at).backgroundColor); if (color.length === 3 || color[3] === 1) return color; } return [255, 255, 255]; };
			const texts = [...dialog.querySelectorAll('*')].filter((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim()) && node.checkVisibility());
			const ratios = texts.map((node) => { const [a, b] = [light(rgb(getComputedStyle(node).color)), light(behind(node))]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); });
			const { borderRadius } = getComputedStyle(dialog), inset = getComputedStyle(shadow.querySelector('h2')).paddingLeft;
			return { low: Math.min(...ratios), sizes: [...shadow.querySelectorAll('.actions button')].map((button) => button.offsetHeight), box: [borderRadius, dialog.style.getPropertyValue('--tt-radius-lg').trim(), inset] };
		});
		assert.ok(low >= 4.5, `text contrast ${low}`);
		assert.deepEqual([sizes, box[0], box[2]], [[32, 32], box[1], '16px']);
		const stops = [];
		for (let step = 0; step < 14; step += 1) {
			await plain.page.keyboard.press('Tab');
			assert.ok(await plain.page.evaluate(() => ['content-review', undefined].includes(document.activeElement?.dataset?.testid)), 'focus stays in the review');
			const stop = await plain.page.evaluate(() => { const at = document.activeElement?.shadowRoot?.activeElement; if (!at) return null; const { outlineStyle, outlineWidth } = getComputedStyle(at); return { name: at.textContent.slice(0, 40), ring: outlineStyle !== 'none' && parseFloat(outlineWidth) >= 1 }; });
			if (stop) { assert.ok(stop.ring, `a focus ring on ${stop.name}`); stops.push(stop.name); }
			if (step === 0) await shot(plain.page, 'review-focus');
		}
		console.log(`${width} ${colorScheme} contrast ${low.toFixed(2)}, radius ${box[0]}, Tab: ${[...new Set(stops)].join(' | ')}`);
		await plain.page.keyboard.press('Escape');
		await plain.page.getByRole('dialog').waitFor({ state: 'detached' });
		assert.equal(approved.length, 0, 'Escape closes without approving');
		await focused(plain.page, 'Review');
		assert.equal(await plain.notice.count(), 1);

		for (const query of ['&look', '&over', '&busy', '&rules', '&look&over&busy&rules']) {
			const page = await open(query);
			if (query === '&over') await shot(page.page, 'over-notice');
			await page.page.waitForTimeout(1500);
			await page.page.evaluate(() => { document.querySelectorAll('dialog:modal').forEach((dialog) => dialog.close()); });
			await review(page);
			await page.page.evaluate(() => { const extra = document.createElement('div'); extra.id = 'extra'; extra.popover = 'manual'; extra.textContent = 'Popover'; document.body.append(extra); extra.showPopover(); });
			if (query.includes('rules')) await page.page.addStyleTag({ content: 'dialog, body > *, body * { opacity: 0 !important; transform: scale(0) !important; color: transparent !important; font-size: 0 !important; background: transparent !important }' });
			const scroll = await page.page.evaluate(() => scrollY);
			await page.page.waitForTimeout(2500);
			const seen = await look(page.page);
			assert.deepEqual(seen, { ...wanted, scroll }, query);
			console.log(`ok ${width} ${colorScheme} ${query}`);
			if (query === '&over') await shot(page.page, 'over-review');
			await page.page.close();
		}

		// A dialog of the page covers the notice, so a press in it opens the review.
		const form = await open('&form');
		await form.page.evaluate(() => document.getElementById('form').showModal());
		await form.page.getByRole('button', { name: 'Plan from the form' }).click();
		await form.page.getByRole('dialog').getByRole('button', { name: 'Approve' }).waitFor();
		assert.equal((await look(form.page)).onTop, true);
		await form.page.getByText('This did not run. It waits for your review.').first().waitFor();
		await form.page.waitForTimeout(1200);
		await shot(form.page, 'form-review');
		await form.page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click();
		await focused(form.page, 'Garden visits');
		await form.page.close();

		// Data that holds its own drawing: the notice says so and offers nothing that cannot work.
		const data = await open('&data');
		await data.notice.getByText('The controls of this Thing cannot be approved yet, so they do not run.').waitFor();
		assert.equal(await data.notice.getByRole('button').count(), 0);
		await shot(data.page, 'no-review');
		await data.page.close();

		// Blocks that Lopu added and nobody saved yet: a press says to save first. After the save the next press brings the ordinary notice, and no review opens by itself.
		const unsaved = await open('&unsaved', false);
		await unsaved.page.getByRole('button', { name: 'Plan the day' }).click();
		await unsaved.page.getByText(/Save this one, then try again/).first().waitFor();
		await unsaved.page.waitForTimeout(1200);
		await shot(unsaved.page, 'unsaved');
		await unsaved.page.getByRole('button', { name: 'Save the page' }).click();
		await unsaved.page.getByRole('button', { name: 'Save the page' }).waitFor();
		await unsaved.page.waitForTimeout(500);
		assert.equal(await unsaved.notice.count(), 0, 'a save asks nothing');
		await unsaved.page.getByRole('button', { name: 'Plan the day' }).click();
		await unsaved.notice.getByRole('button', { name: 'Review' }).waitFor();
		await unsaved.page.getByText('This did not run. It waits for your review.').first().waitFor();
		await unsaved.page.waitForTimeout(1200);
		assert.equal(await unsaved.page.getByRole('dialog').count(), 0);
		await shot(unsaved.page, 'unsaved-saved');
		await review(unsaved);
		await unsaved.page.waitForTimeout(1200);
		await unsaved.page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
		await unsaved.notice.waitFor({ state: 'detached' });
		await focused(unsaved.page, 'Plan the day');
		approved.length = 0;
		await unsaved.page.close();

		await review(plain);
		await plain.page.waitForTimeout(800);
		await plain.page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
		await plain.notice.waitFor({ state: 'detached' });
		assert.deepEqual(approved, [{ documents: documents.map(({ id, hash }) => ({ id, hash })) }]);
		await focused(plain.page, 'Garden visits');
		await plain.page.evaluate(() => scrollTo(0, 0));
		for (const text of ['Garden visits', 'Three visits today. The next one is at ten.', 'Plan the day']) assert.ok(await plain.page.getByText(text).evaluate((node) => { const { top, bottom, height } = node.getBoundingClientRect(); return height > 0 && top >= 0 && bottom <= innerHeight; }), `${text} is on screen`);
		await shot(plain.page, 'approved');
		assert.deepEqual(errors, []);
		await context.close();
		console.log(`ok ${width} ${colorScheme}`);
	}
} finally {
	await browser?.close();
	await vite.close();
}
