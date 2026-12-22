// Browser regression for the guide's "Common pitfalls & best practices for
// agents" (/docs/builder/pitfalls, builderGuide.ts). The page draws the
// documented examples exactly as published, beside the trap markup that caused
// the original bugs, on a 360px phone: selects bound to missing page state show
// their default option, row and form buttons send their own inputs, an Action
// refreshes sibling components, remembered filters leave the pager alone and
// let the address win, and the two pagers page and scroll as documented.
// Synthetic data only (scripts/builder-pitfalls.browser.tsx).
// Usage: npm run test:builder-pitfalls:browser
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
const scratch = await mkdtemp(join(tmpdir(), 'thingtime-builder-pitfalls-'));
let browser, server;
try {
	await esbuild.build({
		entryPoints: [join(root, 'scripts/builder-pitfalls.browser.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext', outfile: join(scratch, 'fixture.js'),
		tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.wasm': 'file' }, logLevel: 'error',
		plugins: [{ name: 'synthetic-account', setup(build) {
			const mock = (filter, contents) => build.onLoad({ filter }, () => ({ contents, loader: 'tsx', resolveDir: root }));
			mock(/hooks\/useApi\.tsx?$/, `export const useApi=()=>window.pitfallsFixture.api; export const listUserBadges=async()=>({});`);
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
		response.end(script ? bundle : '<!doctype html><title>Builder pitfalls</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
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
	const shown = (locator) => () => locator.evaluate((select) => ({ value: select.value, label: select.selectedOptions[0]?.textContent ?? '' }));
	const lastCall = () => page.evaluate(() => {
		const call = window.pitfallsFixture.store.calls.filter((entry) => !entry.action.startsWith('list-')).at(-1);
		return call && { action: call.action, ...call.inputs };
	});
	const remembered = () => page.evaluate(() => {
		const entry = Object.entries(localStorage).find(([key]) => key.startsWith('tt-page-state:') && key.includes('pitfalls-page'));
		return entry ? JSON.parse(entry[1]).values ?? JSON.parse(entry[1]) : {};
	});
	const drive = page.getByLabel('Drive', { exact: true }), sort = page.getByLabel('Sort', { exact: true });
	const presets = () => page.locator('.van-presets .preset legend').allInnerTexts();
	const preset = (name) => page.locator('.van-presets .preset').filter({ has: page.locator('legend', { hasText: name }) });
	const trapRows = () => page.locator('.trap-manager .row span').allInnerTexts();
	const trapRow = (name) => page.locator(`.trap-manager .row[data-user-row="${name}"]`);
	const status = text('.pager-top [role="status"]');
	const loaded = () => page.locator('.van-list .card').first().waitFor();

	await page.goto(`${origin}/`);
	await loaded();

	// 1. Selects whose page-state key is missing or "".
	await settled(shown(drive), { value: '', label: 'Any drive' }, 'an All/Any option with value "" shows for a missing key');
	await settled(shown(sort), { value: 'best', label: 'Best match' }, 'coalesce gives a non-empty default');
	await settled(shown(page.locator('.pass')), { value: 'All', label: 'All' }, 'a select whose value matches no option shows its first option, not a blank');
	await settled(shown(page.locator('.grade')), { value: 'All', label: 'All' }, 'a plain bound select shows its first option too');
	await settled(status, 'Showing 1–24 of 60 (60 in all)');
	await drive.selectOption('awd');
	await sort.selectOption('cheap');
	await settled(status, 'Showing 1–20 of 20 (60 in all)', 'the drive filter applies');
	await page.locator('.pass').selectOption('yes');
	await settled(shown(page.locator('.grade')), { value: 'yes', label: 'Passed' }, 'a plain bound select follows its key after showing a fallback');
	await page.locator('.trap-reset').click();
	await settled(text('.trap-state'), 'pass=');
	await settled(shown(page.locator('.pass')), { value: 'All', label: 'All' }, 'after Reset the select shows its first option again');
	await settled(shown(page.locator('.grade')), { value: 'All', label: 'All' });

	// 4. persist sits on filter steps only, so paging is never remembered.
	await settled(remembered, { drive: 'awd', sort: 'cheap' }, 'the filters are remembered');
	await page.locator('.van-filters button', { hasText: 'Reset' }).click();
	await settled(status, 'Showing 1–24 of 60 (60 in all)', 'Reset clears every filter');
	await settled(shown(drive), { value: '', label: 'Any drive' });
	await settled(shown(sort), { value: 'best', label: 'Best match' });
	await settled(remembered, {}, 'a key reset to "" is forgotten');

	// 5. The top pager pages without scrolling; the bottom pager scrolls back to the heading.
	await page.locator('.pager-top button', { hasText: 'Next' }).click();
	await settled(status, 'Showing 25–48 of 60 (60 in all)', 'the top pager changes page');
	await page.locator('.pager-bottom').scrollIntoViewIfNeeded();
	await page.locator('.pager-bottom button', { hasText: 'Next' }).click();
	await settled(status, 'Showing 49–60 of 60 (60 in all)', 'the bottom pager changes page');
	await settled(() => page.locator('#van-list').evaluate((heading) => Math.abs(heading.getBoundingClientRect().top) < 80), true, 'the bottom pager scrolls back to the list heading');
	assert.equal(await page.locator('.van-list .card').count(), 12, 'one keyed ttEach draws only the current page');
	await settled(remembered, {}, 'the page number is not remembered');

	// 2. Fieldsets: the Save form and each row send only their own inputs.
	await settled(presets, ['Alpha', 'Beta', 'Old preset']);
	await page.getByLabel('Preset name', { exact: true }).fill('Mine');
	await preset('Beta').locator('button', { hasText: 'Delete' }).click();
	await settled(presets, ['Alpha', 'Old preset'], 'Delete on Beta deletes Beta');
	assert.deepEqual(await lastCall(), { action: 'delete-preset', id: 'p2' }, 'a row in its own fieldset sends only its id');
	await settled(text('.van-presets [role="status"]'), 'Deleted Beta', '{last.result.message} reports the run beside the controls');
	await page.locator('.van-presets fieldset', { hasText: 'Save these filters' }).locator('button').click();
	await settled(presets, ['Alpha', 'Old preset', 'Mine']);
	assert.deepEqual(await lastCall(), { action: 'save-preset', pname: 'Mine', drive: '', sort: '' }, 'the Save fieldset sends its typed name');

	// 4. Apply writes every filter key; an older preset without a key falls back to the default.
	await settled(status, 'Showing 49–60 of 60 (60 in all)', 'still on the last page');
	await preset('Alpha').locator('button', { hasText: 'Apply' }).click();
	await settled(status, 'Showing 1–20 of 20 (60 in all)', 'Apply filters and returns to the first page');
	await settled(shown(drive), { value: 'awd', label: 'AWD' });
	await settled(shown(sort), { value: 'cheap', label: 'Cheapest' });
	await settled(remembered, { drive: 'awd', sort: 'cheap' }, 'Apply remembers the filters but not the page');
	await preset('Old preset').locator('button', { hasText: 'Apply' }).click();
	await settled(status, 'Showing 1–24 of 60 (60 in all)', 'a preset saved before the filters existed shows everything');
	await settled(shown(drive), { value: '', label: 'Any drive' });
	await settled(shown(sort), { value: 'best', label: 'Best match' });
	await preset('Alpha').locator('button', { hasText: 'Apply' }).click();
	await settled(remembered, { drive: 'awd', sort: 'cheap' });

	// The address wins key by key; unmentioned remembered keys still apply.
	await page.goto(`${origin}/?drive=fwd`);
	await loaded();
	await settled(shown(drive), { value: 'fwd', label: 'FWD' }, 'a URL key wins');
	await settled(shown(sort), { value: 'cheap', label: 'Cheapest' }, 'an unmentioned remembered key still applies');
	await settled(status, 'Showing 1–24 of 40 (60 in all)');

	// 2. The trap: rows in plain divs beside a same-named Save field.
	// (The reload above starts a fresh synthetic store.)
	await settled(trapRows, ['Alpha:first:inbox', 'Beta:second:inbox', 'Old preset:third:inbox']);
	await settled(presets, ['Alpha', 'Beta', 'Old preset']);
	await page.locator('.trap-manager .save-name').fill('Typed in the save box');
	await trapRow('Beta').locator('.delete').click();
	await settled(trapRows, ['Alpha:first:inbox', 'Old preset:third:inbox'], 'Delete on a keyed row deletes that row, not the typed save-box name');
	assert.equal((await lastCall()).pname, 'Beta', 'the row\'s own pname is sent');
	// 3. The preset manager is a sibling Component with the same source: it refreshes too.
	await settled(presets, ['Alpha', 'Old preset'], 'an Action refreshes every automatic source on the page');
	await trapRow('Alpha').locator('.note').fill('edited');
	await trapRow('Alpha').locator('.rename').click();
	await settled(lastCall, { action: 'update-preset', pname: 'Alpha', note: 'edited', folder: 'archive' }, 'row fields beat static inputs; fields outside the row fill keys the row leaves unset');
	await settled(trapRows, ['Alpha:edited:archive', 'Old preset:third:inbox']);

	// 1. defaultValue (1.26.0): the default option when no option matches, an
	// option that matches value winning over it, and text fields.
	const cond = page.locator('.cond'), condPlain = page.locator('.cond-plain');
	await settled(shown(cond), { value: 'used', label: 'Used' }, 'a $ui select shows its defaultValue option, not its first option');
	await settled(shown(condPlain), { value: 'used', label: 'Used' }, 'a plain bound select shows its defaultValue option');
	await settled(shown(page.locator('.body')), { value: '', label: 'Any body' }, 'an option matching value ("") wins over defaultValue');
	assert.equal(await page.locator('.label').inputValue(), 'My van', 'a text field with no value starts with defaultValue');
	assert.equal(await page.locator('.search').inputValue(), '', 'a text field keeps an empty value');
	// defaultChecked (1.27.0): ticks while the key is unset; an unticked $ui
	// checkbox stores false, so it stays unticked through redraws.
	const awd = page.locator('.awd'), awdPlain = page.locator('.awd-plain');
	await settled(() => Promise.all([awd.isChecked(), awdPlain.isChecked()]), [true, true], 'defaultChecked ticks a checkbox whose key is unset');
	const manual = page.locator('.manual');
	assert.equal(await manual.isChecked(), false, 'a checkbox bound to an unset key starts unticked');
	await manual.check();
	await settled(() => manual.isChecked(), true, 'ticking stores true');
	await awd.uncheck();
	await settled(() => Promise.all([awd.isChecked(), awdPlain.isChecked()]), [false, false], 'unticking stores false, which wins over defaultChecked');
	await cond.selectOption('new');
	await settled(shown(condPlain), { value: 'new', label: 'New' }, 'a chosen option replaces the default');
	await page.locator('.body').selectOption('ute');
	await page.locator('.cond-reset').click();
	await settled(shown(cond), { value: 'used', label: 'Used' }, 'after Reset the defaultValue option shows again');
	await settled(shown(condPlain), { value: 'used', label: 'Used' });
	await settled(shown(page.locator('.body')), { value: '', label: 'Any body' });
	await settled(() => Promise.all([awd.isChecked(), awdPlain.isChecked(), manual.isChecked()]), [true, true, false], 'after Reset defaultChecked ticks again and an unbound checkbox is unticked');

	// 2. The row trap in a Chakra-style template (1.26.0). Fresh synthetic store.
	await page.goto(`${origin}/`);
	await loaded();
	const chakraRows = () => page.locator('.chakra-manager .chakra-row p').allInnerTexts();
	const chakraRow = (name) => page.locator(`.chakra-manager .chakra-row[data-user-row="${name}"]`);
	await settled(chakraRows, ['Alpha:first', 'Beta:second', 'Old preset:third']);
	const overwrite = page.locator('.chakra-manager select[name="pname"]');
	assert.equal(await overwrite.isEnabled(), true, 'the same-named Overwrite select is a live form field');
	assert.equal(await overwrite.inputValue(), '', 'and it sends "" until something is chosen');
	await chakraRow('Beta').locator('.chakra-delete').click();
	await settled(chakraRows, ['Alpha:first', 'Old preset:third'], 'Delete on a keyed Chakra row deletes that row, not the empty Overwrite choice');
	assert.deepEqual(await lastCall(), { action: 'delete-preset', pname: 'Beta' }, 'the Chakra row\'s own pname is sent');
	await overwrite.selectOption('Alpha');
	await page.locator('.chakra-manager .overwrite').click();
	await settled(lastCall, { action: 'update-preset', note: 'overwritten', pname: 'Alpha' }, 'a button outside the rows still sends the chosen field');
	await settled(chakraRows, ['Alpha:overwritten', 'Old preset:third']);
	assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');

	// 3. Builder edit mode (1.28.0): autoFocus, autoPlay, disabled, inert and draggable
	// apply on the live page; while editing they stay saved and shown in the
	// block's settings but are not applied.
	const focused = () => page.evaluate(() => [...new Set(window.pitfallsFixture.focused)].filter(Boolean).sort());
	const attributes = (selector) => page.locator(selector).evaluate((element) => ({ inert: element.hasAttribute('inert'), draggable: element.getAttribute('draggable') }));
	await page.goto(`${origin}/?builder=live`);
	await page.locator('.edit-mode').waitFor();
	await settled(focused, ['block-focus', 'component-focus'], 'live page: each autoFocus field takes focus as it mounts');
	assert.deepEqual(await attributes('.inert-block'), { inert: true, draggable: 'true' });
	assert.deepEqual(await attributes('.inert-inner'), { inert: true, draggable: 'true' });
	assert.equal(await page.locator('.off-button').isDisabled(), true);
	await page.goto(`${origin}/?builder=edit`);
	await page.locator('.edit-mode').waitFor();
	await page.waitForTimeout(300);
	assert.deepEqual(await focused(), [], 'editing: nothing takes focus on its own');
	assert.deepEqual(await attributes('.inert-block'), { inert: false, draggable: null });
	assert.deepEqual(await attributes('.inert-inner'), { inert: false, draggable: null });
	// An inert block still selects; its settings keep the saved props and say when they apply.
	await page.locator('.inert-block').click();
	await settled(text('.selected'), 'inert-block', 'an inert block can be selected while editing');
	for (const name of ['inert', 'draggable']) await settled(text(`[data-testid="html-note-${name}"]`), 'Off while you edit here. It applies in View and on the live page.');
	// Real clicks: a disabled control swallows them, and the drawer covers the canvas on a phone.
	await page.getByLabel('Close builder').click();
	assert.equal(await page.locator('.off-button').isDisabled(), false);
	await page.locator('.off-button').click();
	await settled(text('.selected'), 'off-button', 'a disabled button can be selected while editing');
	await settled(text('[data-testid="html-note-disabled"]'), 'Off while you edit here. It applies in View and on the live page.');
	// The settings drawer covers the canvas on a phone.
	await page.locator('.block-focus').dispatchEvent('click');
	await settled(text('.selected'), 'block-focus');
	await settled(text('[data-testid="html-note-autofocus"]'), 'Off while you edit here. It applies in View and on the live page.');
	assert.equal(await page.getByLabel('Element autofocus').inputValue(), 'true', 'autoFocus stays saved and editable');

	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ ok: true }));
} finally {
	await browser?.close();
	server?.close();
	await rm(scratch, { recursive: true, force: true });
}
