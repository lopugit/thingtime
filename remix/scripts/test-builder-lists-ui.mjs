// Real-browser checks for keyed/memoised ttEach rows, list windows
// (maxArg/pageArg + pager), in-page #id links, $ui scroll and focus,
// data-tt-reveal on template nodes, per-item state, windowed (virtualized)
// lists and select/filter changes that run as React transitions. Synthetic
// data only (scripts/builder-list-benchmark.browser.tsx with ?test=1), on a
// 360px phone. Usage: npm run test:builder-lists:browser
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
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-lists-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/builder-list-benchmark.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.listBenchmark.api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		const photo = request.url.startsWith('/photo/');
		response.writeHead(200, { 'Content-Type': photo ? 'image/svg+xml' : request.url === '/fixture.js' ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
		response.end(photo ? '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="teal"/></svg>' : request.url === '/fixture.js' ? bundle
			: '<!doctype html><title>Builder lists</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
	const page = await context.newPage(), errors = [];
	page.setDefaultTimeout(15_000);
	page.on('pageerror', (error) => errors.push(error.message));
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
	const status = () => page.locator('nav.pager [role="status"]').innerText();
	const titles = () => page.locator('.card h2').allInnerTexts();

	await page.goto(`${origin}/?mode=window&test=1`);
	await page.locator('.card').first().waitFor();
	await settled(status, 'Page 1 of 6 · 1–12 of 69', 'maxArg falls back to max: 12 per page');
	// The last rows of a page land in a short idle step after the first ones.
	await page.waitForFunction(() => document.querySelectorAll('.card').length === 12);

	// A select change runs as a transition: the select shows its value the
	// moment it changes, while the list it filters redraws just after.
	const change = await page.evaluate(() => {
		const marks = [...document.querySelectorAll('.card')].map((card) => { card.__mark = card.getAttribute('data-user-id'); return card.__mark; });
		window.__innerMutations = 0;
		window.__watch = new MutationObserver((records) => { window.__innerMutations += records.length; });
		for (const card of document.querySelectorAll('.card')) if (['listing-0', 'listing-3', 'listing-6', 'listing-9'].includes(card.__mark)) window.__watch.observe(card, { subtree: true, childList: true, attributes: true, characterData: true });
		const select = document.querySelector('select[aria-label="Fuel"]');
		const titles = () => [...document.querySelectorAll('.card h2')].map((title) => title.textContent).join();
		const before = titles();
		const started = performance.now();
		select.value = 'diesel';
		select.dispatchEvent(new Event('change', { bubbles: true }));
		return { handlerMs: performance.now() - started, shown: select.value, unchanged: titles() === before, marks: marks.length };
	});
	assert.equal(change.shown, 'diesel', 'the select shows the new choice at once');
	assert.equal(change.unchanged, true, 'the filtered list has not redrawn inside the change handler (transition)');
	await settled(async () => (await titles())[1], 'Listing 3', 'the list redraws once the transition lands');
	assert.equal(await page.locator('select[aria-label="Fuel"]').inputValue(), 'diesel', 'the select keeps its value after the redraw');
	await settled(status, 'Page 1 of 2 · 1–12 of 23', 'the pager counts the filtered list');
	// Keyed rows: a card that stays keeps its DOM element, and with memoised
	// rows nothing inside it is written again.
	const kept = await page.evaluate(() => {
		window.__watch.disconnect();
		const cards = [...document.querySelectorAll('.card')];
		return { same: ['listing-0', 'listing-3', 'listing-6', 'listing-9'].map((id) => cards.find((card) => card.getAttribute('data-user-id') === id)?.__mark === id), inner: window.__innerMutations };
	});
	assert.deepEqual(kept.same, [true, true, true, true], 'kept cards are the same DOM elements');
	assert.equal(kept.inner, 0, 'kept cards were not rendered again');

	// Re-sorting moves the same elements.
	await page.evaluate(() => { for (const card of document.querySelectorAll('.card')) card.__sorted = card.getAttribute('data-user-id'); });
	await page.getByLabel('Sort').selectOption('km');
	await page.waitForTimeout(400);
	const moved = await page.evaluate(() => [...document.querySelectorAll('.card')].filter((card) => card.__sorted === card.getAttribute('data-user-id')).length);
	assert.ok(moved >= 4, `${moved} cards kept their element across a sort`);
	await page.getByRole('button', { name: 'Clear' }).click();
	await settled(status, 'Page 1 of 6 · 1–12 of 69');

	// Pager: pageArg + maxArg in one template, with derived values.
	await page.getByRole('button', { name: 'Next page' }).click();
	await settled(status, 'Page 2 of 6 · 13–24 of 69');
	assert.equal((await titles())[0], 'Listing 12');
	assert.equal(await page.getByRole('button', { name: 'Previous page' }).isDisabled(), false);

	// Per-item state: a Details toggle opens only its own card.
	await page.locator('.card').nth(1).getByRole('button', { name: 'Details' }).click();
	await settled(() => page.locator('.card .more').allInnerTexts(), ['More about Listing 13']);

	// Show all 69 is one batch: widen the window, then $ui scroll to #listings.
	await page.evaluate(() => scrollTo(0, 0));
	await page.getByRole('button', { name: 'Show all 69' }).click();
	await settled(status, 'Page 1 of 1 · 1–69 of 69');
	await page.waitForFunction(() => document.querySelectorAll('.card').length === 69, null, { timeout: 30_000 });
	await page.waitForFunction(() => Math.abs(document.getElementById('listings').getBoundingClientRect().top) < 4, null, { timeout: 5_000 });
	assert.deepEqual(await page.locator('.card .more').allInnerTexts(), ['More about Listing 13'], 'item state survives the window change');

	// $ui scroll to the top of the page.
	await page.getByRole('button', { name: 'Back to top' }).last().click();
	await page.waitForFunction(() => scrollY === 0, null, { timeout: 5_000 });

	// An in-page #id link scrolls without a router navigation.
	await page.evaluate(() => { window.__noNavigation = true; });
	assert.equal(await page.locator('[data-user-test="jump"]').getAttribute('href'), '#listings', 'the link keeps its in-page href');
	await page.locator('[data-user-test="jump"]').click();
	await page.waitForFunction(() => Math.abs(document.getElementById('listings').getBoundingClientRect().top) < 4, null, { timeout: 5_000 });
	assert.equal(await page.evaluate(() => location.hash), '#listings', 'the address names the section');
	assert.equal(await page.evaluate(() => window.__noNavigation === true && !!document.querySelector('.card')), true, 'nothing navigated or remounted');

	// data-tt-reveal on a template node scrolls its card into view when the
	// bound value selects it.
	await page.evaluate(() => scrollTo(0, 0));
	await page.waitForTimeout(100);
	await page.locator('[data-user-test="reveal"]').click();
	await page.waitForFunction(() => { const box = document.querySelector('[data-user-id="listing-11"]').getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight; }, null, { timeout: 5_000 });

	// $ui focus.
	await page.locator('[data-user-test="focus"]').click();
	await page.waitForFunction(() => document.activeElement?.id === 'search-box', null, { timeout: 5_000 });

	// Typing still keeps every character.
	await page.getByLabel('Search').pressSequentially('listing 68');
	assert.equal(await page.getByLabel('Search').inputValue(), 'listing 68');
	await settled(titles, ['Listing 68']);

	// virtualize: only rows near the screen are mounted, all of them reachable.
	await page.goto(`${origin}/?mode=virtual&test=1`);
	await page.locator('.card').first().waitFor();
	await page.getByRole('button', { name: 'Show all 69' }).click();
	await settled(status, 'Page 1 of 1 · 1–69 of 69');
	await page.waitForTimeout(500);
	const mounted = await page.evaluate(() => ({ cards: document.querySelectorAll('.card').length, slots: document.querySelectorAll('[data-tt-virtual-row]').length }));
	assert.ok(mounted.cards < 69 && mounted.cards >= 4, `only nearby rows are mounted (${mounted.cards})`);
	assert.equal(mounted.cards + mounted.slots, 69, 'every row has a card or a placeholder');
	for (let step = 0; step < 200; step++) {
		const end = await page.evaluate(() => { scrollBy(0, 900); return scrollY + innerHeight >= document.documentElement.scrollHeight - 2; });
		if (end) break;
		await page.waitForTimeout(40);
	}
	await page.waitForTimeout(400);
	assert.equal(await page.locator('[data-user-id="listing-68"]').count(), 1, 'the last row mounts at the bottom');
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');

	// Selecting rows: tick, Shift for a range, set-members for Select all.
	const selected = () => page.locator('.tick[aria-pressed="true"]').evaluateAll((ticks) => ticks.map((tick) => Number(tick.closest('.row').dataset.userId.split('-')[1])));
	const opener = (index) => page.locator(`[data-user-id="listing-${index}"] .open`);
	const openList = async (query = '') => {
		await page.goto(`${origin}/?mode=select&test=1${query}`);
		await page.locator('.row').first().waitFor();
		if (!query.includes('virtualize')) await page.waitForFunction(() => document.querySelectorAll('.row').length === 69);
	};
	await openList();
	await opener(3).click({ modifiers: ['Shift'] });
	await settled(selected, [3], 'with nothing ticked, Shift ticks this row only');
	await opener(3).click({ modifiers: ['Shift'] });
	await settled(selected, [3], 'a range of one row keeps it');
	await page.locator('.row .tick').nth(5).click();
	await settled(selected, [3, 5]);
	await opener(9).click({ modifiers: ['Shift'] });
	await settled(selected, [3, 5, 6, 7, 8, 9], 'a range down adds the rows between');
	await settled(() => page.locator('.count').innerText(), '6 selected');
	assert.equal(await page.locator('.opened').innerText(), 'Opened:', 'a Shift click does not run the row\'s own action');
	assert.equal(await page.evaluate(() => String(getSelection())), '', 'a Shift click leaves no text selected');
	await opener(1).click({ modifiers: ['Shift'] });
	await settled(selected, [1, 2, 3, 4, 5, 6, 7, 8, 9], 'a range up starts from the row ticked last');
	await opener(12).focus();
	await page.keyboard.press('Shift+Space');
	await settled(selected, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'Shift with Space takes the range to the focused row');
	await opener(4).click();
	await settled(() => page.locator('.opened').innerText(), 'Opened: listing-4', 'a plain click still runs the row\'s action');
	await page.getByRole('button', { name: 'Remove all' }).click();
	await settled(selected, []);
	await page.getByRole('button', { name: 'Select all' }).click();
	await settled(() => page.locator('.count').innerText(), '69 selected');
	// A tick draws the rows whose own answer changed and no other.
	await page.getByRole('button', { name: 'Remove all' }).click();
	await settled(selected, []);
	const rolls = () => page.locator('.row').evaluateAll((rows) => Object.fromEntries(rows.map((row) => [row.dataset.userId, row.dataset.userDraw])));
	const drawn = async (act) => { const before = await rolls(); await act(); await page.waitForTimeout(400); const after = await rolls(); return Object.keys(after).filter((id) => after[id] !== before[id]).length; };
	const tickDraws = await drawn(() => page.locator('.row .tick').nth(20).click());
	assert.equal(tickDraws, 1, 'ticking one row draws that row only');
	// After a sort the range follows the order on screen.
	await page.getByRole('button', { name: 'Cheapest first' }).click();
	await page.waitForTimeout(400);
	const order = await page.locator('.row').evaluateAll((rows) => rows.map((row) => Number(row.dataset.userId.split('-')[1])));
	const start = order.indexOf(20), end = start + (start > 40 ? -4 : 4);
	await opener(order[end]).click({ modifiers: ['Shift'] });
	await settled(selected, order.slice(Math.min(start, end), Math.max(start, end) + 1), 'a range after a sort uses the order on screen');
	// Virtualized: a range between drawn rows works; one whose start is no longer
	// drawn ticks this row only and never guesses at the rows between.
	await openList('&virtualize=1');
	await opener(1).click({ modifiers: ['Shift'] });
	await opener(4).click({ modifiers: ['Shift'] });
	await settled(selected, [1, 2, 3, 4]);
	for (let step = 0; step < 100 && !(await page.locator('[data-user-id="listing-60"]').count()); step++) { await page.evaluate(() => scrollBy(0, 300)); await page.waitForTimeout(40); }
	await page.waitForFunction(() => !document.querySelector('[data-user-id="listing-1"]'));
	await opener(60).click({ modifiers: ['Shift'] });
	await settled(() => page.locator('.count').innerText(), '5 selected', 'an undrawn start is no range');

	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, selectHandlerMs: Math.round(change.handlerMs), sortKept: moved, virtual: mounted }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
