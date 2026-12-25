// Real-browser checks for the React-parity Builder primitives: child
// templates (props isolation, slots, render in keyed rows), ttExpr/ttLet,
// tt-effect (key chords, visibility, interval, change, focus, blur, scroll and
// the loop guards),
// $ui dialog/blur/download, remembered page state (persist, URL wins) and
// tt-style container/colour-scheme conditions and scoped keyframes. Synthetic
// data only (scripts/builder-parity.browser.tsx), on a 360px phone.
// Usage: npm run test:builder-parity:browser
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
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-parity-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/builder-parity.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.parityFixture.api; export const listUserBadges=async()=>({});`);
			mock(/hooks\/useCurrentUser\.tsx?$/, `const user={id:'synthetic-viewer'}; export const useCurrentUser=()=>user;`);
			mock(/hooks\/useDataPlane\.tsx?$/, `export const useDataPlane=()=>'synthetic';`);
			mock(/Characters\/CharacterScope\.tsx?$/, `export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
			mock(/Lopu\/useLopu\.tsx?$/, `const lopu=()=>{}; export const useLopu=()=>lopu;`);
		} }]
	});
	const bundle = await readFile(join(scratch, 'fixture.js'));
	server = createServer((request, response) => {
		const script = request.url === '/fixture.js';
		response.writeHead(200, { 'Content-Type': script ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
		response.end(script ? bundle : '<!doctype html><title>Builder parity</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await loadPlaywright().chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: process.env.CI_NO_SANDBOX || process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
	const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
	const page = await context.newPage(), errors = [], warnings = [];
	page.setDefaultTimeout(15_000);
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => { if (message.type() === 'warning') warnings.push(message.text()); });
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
	const text = (selector) => () => page.locator(selector).innerText();
	const ids = () => page.locator('.card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-user-id')));

	await page.goto(`${origin}/`);
	await page.locator('.card').first().waitFor();
	const fixture = await page.evaluate(() => ({ total: window.parityFixture.total }));

	// Child templates: props in, caller names out, slots in the caller's scope.
	await settled(ids, ['van-0', 'van-1', 'van-2', 'van-3', 'van-4', 'van-5'], 'ttEach draws six ttUse cards');
	assert.equal(await page.locator('.card h3').first().innerText(), 'Acme van-0', 'props reach the template');
	assert.deepEqual(await page.locator('.card .leak').allInnerTexts(), Array(6).fill('[]'), 'a template cannot read the caller\'s item');
	assert.deepEqual(await page.locator('.card .caller').allInnerTexts(), await ids(), 'default slot content uses the caller\'s item');
	assert.equal(await page.locator('.card .pick').count(), 6, 'the named slot draws the caller\'s control');
	await page.locator('.card .pick').nth(2).click();
	await settled(text('.picked'), 'picked:van-2', 'a slot control runs with the caller\'s item');

	// ttLet / ttExpr / ttIf.expr, and random values.
	await settled(text('.total'), `30 vans, ${fixture.total}`, 'ttLet binds memoised ttExpr totals');
	assert.equal(await page.locator('.many').count(), 1, 'ttIf.expr');
	const firstRoll = /^roll\d*:(\d+)$/.exec(await page.locator('.random').innerText());
	assert.ok(firstRoll && Number(firstRoll[1]) >= 1 && Number(firstRoll[1]) <= 1e9, 'randomInt draws a value in range');
	const rowRolls = await page.locator('.card .roll').allInnerTexts();
	assert.equal(rowRolls.length, 6, 'every card draws a roll');
	assert.equal(new Set(rowRolls).size, 6, 'each list row rolls its own number');
	await page.locator('[data-user-test="reroll"]').click();
	await settled(async () => (await text('.random')()).startsWith('roll1:'), true, 'a $ui increment the Component reads redraws it');
	assert.notEqual((await page.locator('.random').innerText()).split(':')[1], firstRoll[1], 'a redraw rolls again');
	assert.deepEqual(await page.locator('.card .roll').allInnerTexts(), rowRolls, 'keyed rows keep their roll until the row redraws');

	// A page-state key read only inside the template redraws memoised rows in place.
	await page.evaluate(() => document.querySelectorAll('.card').forEach((card) => { card.__mark = card.getAttribute('data-user-id'); }));
	await page.locator('[data-user-test="currency"]').click();
	await settled(() => page.locator('.card .price').evaluateAll((prices) => prices.every((price) => price.textContent.endsWith(' NZD'))), true, 'template rows follow {query.currency}');
	assert.equal(await page.evaluate(() => [...document.querySelectorAll('.card')].every((card) => card.__mark === card.getAttribute('data-user-id'))), true, 'rows update in place');

	// tt-effect interval (3 times) and the change-loop guard (stops at 50).
	await settled(text('.ticks'), 'ticks:3', 'interval effect runs `times` times');
	await settled(text('.loop'), 'loop:50', 'a change effect that rewrites its deps stops at 50 runs');
	await page.waitForTimeout(300);
	assert.equal(await page.locator('.loop').innerText(), 'loop:50', 'and stays stopped');
	assert.equal(warnings.filter((warning) => warning.includes('tt-effect stopped')).length, 1, 'one console warning for the loop');

	// Key chords: mod+k focuses search, a field keeps its own keys, Escape blurs.
	const apple = await page.evaluate(() => /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent));
	await page.locator('body').click({ position: { x: 5, y: 5 } });
	await page.keyboard.press(`${apple ? 'Meta' : 'Control'}+k`);
	await settled(() => page.evaluate(() => document.activeElement?.id), 'search', 'mod+k focuses search');
	await page.keyboard.type('/');
	assert.equal(await page.locator('#search').inputValue(), '/', 'a key typed in a field stays in the field');
	await page.keyboard.press('Escape');
	await settled(() => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName), 'BODY', 'Escape runs $ui blur');
	await page.locator('#search').fill('');
	await page.locator('body').click({ position: { x: 5, y: 5 } });
	await page.keyboard.press('/');
	await settled(() => page.evaluate(() => document.activeElement?.id), 'search', 'a single-key shortcut fires outside fields');
	await page.keyboard.press('Escape');

	// $ui dialog open/close by id, with no built-in trigger.
	assert.equal(await page.locator('dialog#filters').count(), 1);
	assert.equal(await page.getByRole('button', { name: 'Filters', exact: true }).count(), 1, 'trigger: false drops the built-in button');
	await page.locator('[data-user-test="open"]').click();
	await settled(() => page.locator('dialog#filters').evaluate((dialog) => dialog.open), true, '$ui dialog open');
	await page.locator('[data-user-test="close"]').click();
	await settled(() => page.locator('dialog#filters').evaluate((dialog) => dialog.open), false, '$ui dialog close');

	// $ui download saves text the page has, with a safe name and type.
	const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-user-test="download"]').click()]);
	assert.equal(download.suggestedFilename(), 'vans.csv');
	const csv = await readFile(await download.path(), 'utf8');
	assert.equal(csv.split('\n').length, 30, 'one line per van');
	assert.equal(csv.split('\n')[0], 'van-0,40000');

	// tt-style: container queries, colour scheme, an invalid condition, keyframes.
	const heading = () => page.locator('.card h3').first().evaluate((node) => { const style = getComputedStyle(node); return { color: style.color, decoration: style.textDecorationLine, italic: style.fontStyle }; });
	await settled(heading, { color: 'rgb(255, 0, 0)', decoration: 'none', italic: 'normal' }, 'narrow container rule; sepia is dropped');
	await page.emulateMedia({ colorScheme: 'dark' });
	await settled(async () => (await heading()).decoration, 'underline', 'colorScheme: dark');
	await page.emulateMedia({ colorScheme: 'light' });
	assert.match(await page.locator('.card').first().evaluate((node) => getComputedStyle(node).animationName), /^tt-.+-pop$/, 'keyframes are scoped to the instance');
	await page.setViewportSize({ width: 900, height: 780 });
	await settled(async () => (await heading()).color, 'rgb(0, 0, 255)', 'wide container rule');
	await page.setViewportSize({ width: 360, height: 780 });

	// Visibility: scrolling the sentinel into view sets page state once.
	assert.equal(await page.locator('.seen').innerText(), 'seen:');
	await page.locator('.sentinel').scrollIntoViewIfNeeded();
	await settled(text('.seen'), 'seen:yes', 'visible effect');

	// Remembered page state: a change effect counts, persist survives a reload, the URL wins.
	await page.evaluate(() => scrollTo(0, 0));
	await page.locator('select[aria-label="Sort"]').selectOption('cheap');
	await settled(ids, ['van-17', 'van-4', 'van-21', 'van-8', 'van-25', 'van-12'], 'cheapest first');
	await settled(text('.sort-changes'), 'changes:1', 'change effect ran once');
	await settled(() => page.evaluate(() => Object.entries(localStorage).some(([key, value]) => key.includes('parity-page') && value.includes('cheap'))), true, 'persist: local stores the sort');
	assert.equal(await page.evaluate(() => Object.entries(localStorage).some(([, value]) => value.includes('NZD'))), false, 'keys without persist are not stored');
	await page.reload();
	await page.locator('.card').first().waitFor();
	await settled(() => page.locator('select[aria-label="Sort"]').inputValue(), 'cheap', 'the sort is remembered after a reload');
	await settled(ids, ['van-17', 'van-4', 'van-21', 'van-8', 'van-25', 'van-12']);
	await page.goto(`${origin}/?sort=make`);
	await page.locator('.card').first().waitFor();
	await settled(() => page.locator('select[aria-label="Sort"]').inputValue(), 'make', 'the address wins over the remembered value');
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');

	// Focus and blur fire when focus enters or leaves the group, not between its fields.
	const count = (key) => async () => Number(await page.locator(`.count-${key}`).innerText());
	await page.evaluate(() => scrollTo(0, 0));
	await page.locator('#first').focus();
	await settled(count('entered'), 1, 'focus enters the group');
	await page.locator('#second').focus();
	await page.locator('#first').focus();
	await page.waitForTimeout(100);
	assert.deepEqual([await count('entered')(), await count('left')()], [1, 0], 'moving between fields is neither a focus nor a blur');
	await page.locator('#search').focus();
	await settled(count('left'), 1, 'blur when focus leaves the group');
	await page.locator('#second').focus();
	await settled(count('entered'), 2, 'focus enters again');

	// Scroll: one jump crosses a threshold, once per crossing.
	await page.goto(`${origin}/`);
	await page.locator('.card').first().waitFor();
	assert.equal(await count('half')(), 0);
	await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
	await settled(count('half'), 1, 'the first scroll may jump past the threshold');
	assert.equal(await count('inner')(), 0, 'target self ignores the page');
	const pageRuns = await count('anywhere')();
	await page.evaluate(() => { document.querySelector('#box').scrollTop = 1000; });
	await settled(count('inner'), 1, 'target self hears a scroller inside it');
	assert.equal(await count('anywhere')(), pageRuns, 'a page effect ignores inner scrollers');

	// Two seconds of ordinary scrolling never trips the loop guard.
	const scrolled = await page.evaluate(async () => {
		const end = performance.now() + 2_000;
		let frames = 0;
		while (performance.now() < end) {
			scrollTo(0, 200 + (frames++ % 2) * 40);
			await new Promise(requestAnimationFrame);
		}
		return frames;
	});
	assert.ok(scrolled > 60, `the page scrolled for ${scrolled} frames`);
	await page.waitForTimeout(200);
	const afterScrolling = await count('anywhere')();
	assert.ok(afterScrolling > pageRuns + 50 && afterScrolling <= pageRuns + scrolled + 1, `at most one run a frame: ${afterScrolling - pageRuns} in ${scrolled}`);
	await page.evaluate(() => scrollTo(0, 900));
	await settled(count('anywhere'), afterScrolling + 1, 'and the effect still runs');

	// An effect whose own step keeps scrolling stops at 50 runs.
	assert.equal(warnings.filter((warning) => warning.includes('scrolling kept firing')).length, 0);
	await page.evaluate(() => { document.querySelector('#runaway').scrollTop = 10; });
	await settled(count('runaway'), 50, 'a scroll effect that scrolls itself stops at 50 runs');
	await page.waitForTimeout(300);
	assert.equal(await count('runaway')(), 50, 'and stays stopped');
	assert.equal(warnings.filter((warning) => warning.includes('scrolling kept firing')).length, 1, 'one console warning');

	// The kind registry runs a control only where its caller asks for it, by mouse or keyboard.
	const runs = () => page.evaluate(() => window.parityFixture.runs);
	const before = await runs();
	for (const place of ['#kind-preview', '#kind-data']) {
		const control = page.locator(`${place} [data-tt-action="save-card"]`);
		await control.click();
		await control.press('Enter');
	}
	await page.waitForTimeout(300);
	assert.equal(await runs(), before, 'a preview draws the control and runs nothing');
	await page.locator('#kind-controls [data-tt-action="save-card"]').click();
	await settled(runs, before + 1, 'the quick look of an own Component runs it once');

	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true, apple, csvLines: csv.split('\n').length }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
