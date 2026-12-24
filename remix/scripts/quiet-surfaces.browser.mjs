/** Real quiet-surfaces stories and recipes in Chromium; synthetic page, no API. Usage: node scripts/quiet-surfaces.browser.mjs [evidence-dir] */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(join(root, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const evidence = resolve(process.argv[2] || join(tmpdir(), 'thingtime-quiet-surfaces-evidence'));
const build = await mkdtemp(join(tmpdir(), 'thingtime-quiet-surfaces-'));
const origin = `http://127.0.0.1:${Number(process.env.TT_QUIET_SURFACES_FIXTURE_PORT || 23781)}`;
const HTML = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>[LC] Quiet surfaces fixture</title><div id="root"></div><script type="module" src="/fixture.js"></script>';
// mirrors QUIET_BUDGET in app/theme/quiet.ts; the page prints the same numbers beside each audit
const BUDGET = { borderedBoxes: 1, frameDepth: 1, textInset: 16, nativeMarkers: 0 };
const QUIET_LABEL = /^(After|Do ·|Tap)/;
const LOUD_LABEL = /^(Before|Don)/;
let browser, server;
const results = [];

const within = audit => Object.entries(BUDGET).every(([key, budget]) => audit[key] <= budget);
const story = (page, id) => page.locator(`[data-testid="design-system-story-${id}"]`);

/** Every measured screen on the page: its story, its label and the four counted numbers. */
const readAudits = async page => {
 await page.waitForFunction(() => {
  const cells = [...document.querySelectorAll('[data-quiet-audit]')];
  return cells.length > 0 && cells.every(cell => cell.getAttribute('data-quiet-audit-value') !== '');
 });
 return page.evaluate(() => [...document.querySelectorAll('[data-quiet-screen]')].map(screen => {
  const frame = screen.parentElement;
  const audit = Object.fromEntries([...frame.querySelectorAll('[data-quiet-audit]')].map(cell => [cell.getAttribute('data-quiet-audit'), Number(cell.getAttribute('data-quiet-audit-value'))]));
  return { story: screen.closest('[data-testid]').getAttribute('data-testid').replace('design-system-story-', ''), label: frame.firstElementChild.textContent, ...audit };
 }));
};
const find = (audits, id, label) => {
 const audit = audits.find(entry => entry.story === id && label.test(entry.label));
 assert.ok(audit, `${id} ${label}`);
 return audit;
};

try {
 await mkdir(evidence, { recursive: true });
 await esbuild.build({
  entryPoints: [join(root, 'scripts/quiet-surfaces.browser.fixture.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'esnext',
  outfile: join(build, 'fixture.js'), tsconfig: join(root, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.wasm': 'file' }, logLevel: 'error'
 });
 const js = await readFile(join(build, 'fixture.js'));
 server = createServer((request, response) => {
  const script = request.url === '/fixture.js';
  response.writeHead(200, { 'Content-Type': script ? 'text/javascript' : 'text/html' });
  response.end(script ? js : HTML);
 });
 server.listen(Number(new URL(origin).port), '127.0.0.1');
 await once(server, 'listening');
 const { chromium } = process.env.TT_PLAYWRIGHT_MODULE ? await import(process.env.TT_PLAYWRIGHT_MODULE) : createRequire(join(root, '../MCP/package.json'))('playwright');
 browser = await chromium.launch({ headless: true, chromiumSandbox: true, ...(process.env.TT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TT_CHROMIUM_EXECUTABLE } : {}) });

 for (const [name, viewport, theme] of [
  ['desktop', { width: 1280, height: 900 }, ''],
  ['mobile', { width: 390, height: 844 }, ''],
  ['mobile-midnight', { width: 390, height: 844 }, 'Midnight']
 ]) {
  const context = await browser.newContext({ viewport, hasTouch: name !== 'desktop', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  try {
   await page.goto(origin + (theme ? `?theme=${theme}` : ''));
   await page.getByText('End of fixture', { exact: true }).waitFor();
   // Drawn from the saved template, not the built-in rows it falls back to.
   await story(page, 'field-rows-customised').getByText('Called', { exact: true }).waitFor();
   let audits = await readAudits(page);
   assert.equal(audits.length, 16);
   if (process.env.TT_QUIET_SURFACES_PRINT) console.log(name, JSON.stringify(audits));

   // every "after" screen is inside the budget; every "before" screen is over it somewhere
   for (const audit of audits) {
    if (QUIET_LABEL.test(audit.label)) assert.ok(within(audit), `within budget: ${JSON.stringify(audit)}`);
    // Indent on puts nested rows behind a guide line; everything else keeps the budget.
    else if (/^Nested/.test(audit.label)) assert.ok(within({ ...audit, textInset: 0 }), `within budget: ${JSON.stringify(audit)}`);
    else if (LOUD_LABEL.test(audit.label)) assert.ok(!within(audit), `over budget: ${JSON.stringify(audit)}`);
    else assert.fail(`unlabelled screen ${audit.label}`);
   }
   // the numbers the documentation quotes
   const vaultBefore = find(audits, 'vault-settings', /^Before/);
   const vaultAfter = find(audits, 'vault-settings', /^After/);
   // the native marker's width is the browser's, so the before inset is a floor: sheet margin + border + padding + section border + padding
   assert.deepEqual({ ...vaultBefore, story: 0, label: 0, textInset: 0 }, { story: 0, label: 0, borderedBoxes: 7, frameDepth: 2, textInset: 0, nativeMarkers: 3 });
   assert.ok(vaultBefore.textInset >= 42, `before inset ${vaultBefore.textInset}`);
   assert.deepEqual({ ...vaultAfter, story: 0, label: 0 }, { story: 0, label: 0, borderedBoxes: 0, frameDepth: 1, textInset: 16, nativeMarkers: 0 });
   const listBefore = find(audits, 'password-list', /^Before/);
   const listAfter = find(audits, 'password-list', /^After/);
   assert.deepEqual({ ...listBefore, story: 0, label: 0 }, { story: 0, label: 0, borderedBoxes: 11, frameDepth: 1, textInset: 33, nativeMarkers: 0 });
   assert.deepEqual({ ...listAfter, story: 0, label: 0 }, { story: 0, label: 0, borderedBoxes: 0, frameDepth: 0, textInset: 16, nativeMarkers: 0 });
   assert.equal(find(audits, 'empty-state', /^Do/).frameDepth, 0);
   assert.equal(find(audits, 'empty-state', /^Don/).frameDepth, 2);
   assert.equal(find(audits, 'fold-or-show', /^Before/).nativeMarkers, 3);
   assert.equal(find(audits, 'quiet-details', /^Before/).nativeMarkers, 1);

   // every control on an "after" screen keeps at least the 28px segment height with no border to lean on
   const small = await page.evaluate(pattern => [...document.querySelectorAll('[data-quiet-screen]')]
    .filter(screen => new RegExp(pattern).test(screen.parentElement.firstElementChild.textContent))
    .flatMap(screen => [...screen.querySelectorAll('button, summary, input, select')])
    .map(control => ({ text: (control.textContent || control.getAttribute('aria-label') || control.tagName).trim().slice(0, 40), height: Math.round(control.getBoundingClientRect().height), border: getComputedStyle(control).borderTopWidth }))
    .filter(control => control.height < 28 || control.border !== '0px'), QUIET_LABEL.source);
   assert.deepEqual(small, []);

   // destructive action: plain row at rest, filled only on the confirming step, and still inside the budget
   const sheet = story(page, 'vault-settings').locator('[data-quiet-screen]').nth(1);
   const leave = sheet.getByRole('button', { name: 'Leave vault', exact: true });
   assert.equal(await leave.evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
   assert.equal(await sheet.getByRole('button', { name: 'Keep my access', exact: true }).count(), 0);
   await leave.click();
   await sheet.getByRole('button', { name: 'Keep my access', exact: true }).waitFor();
   const confirm = sheet.getByRole('button', { name: 'Leave vault', exact: true });
   assert.notEqual(await confirm.evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
   assert.ok(within(find(await readAudits(page), 'vault-settings', /^After/)));
   await story(page, 'vault-settings').screenshot({ path: join(evidence, `${name}-vault-settings-confirm.png`) });
   await sheet.getByRole('button', { name: 'Keep my access', exact: true }).click();
   await sheet.getByRole('button', { name: 'Leave vault', exact: true }).waitFor();
   assert.equal(await sheet.getByRole('button', { name: 'Keep my access', exact: true }).count(), 0);

   // disclosure row: keyboard toggles it, the state is in aria-expanded, and opening adds no inset
   const people = sheet.getByRole('button', { name: /People & groups/ });
   assert.equal(await people.getAttribute('aria-expanded'), 'false');
   assert.equal(await sheet.getByText('Owns this vault', { exact: true }).isVisible(), false);
   await people.focus();
   await page.keyboard.press('Enter');
   assert.equal(await people.getAttribute('aria-expanded'), 'true');
   await sheet.getByText('Owns this vault', { exact: true }).waitFor();
   assert.deepEqual(await people.evaluate(node => { const style = getComputedStyle(node); return [style.outlineStyle, style.outlineWidth]; }), ['solid', '2px']);
   audits = await readAudits(page);
   assert.equal(find(audits, 'vault-settings', /^After/).textInset, 16);
   await page.keyboard.press('Space');
   assert.equal(await people.getAttribute('aria-expanded'), 'false');

   // a native <details> keeps its form state while closed, with no browser marker
   const details = story(page, 'quiet-details').locator('[data-quiet-screen]').nth(1);
   const summary = details.locator('summary');
   assert.equal(await summary.evaluate(node => getComputedStyle(node).display), 'flex');
   await summary.click();
   await details.getByRole('textbox', { name: 'Note' }).fill('kept while closed');
   await summary.click();
   assert.equal(await details.getByRole('textbox', { name: 'Note' }).isVisible(), false);
   await summary.click();
   assert.equal(await details.getByRole('textbox', { name: 'Note' }).inputValue(), 'kept while closed');
   assert.ok(within(find(await readAudits(page), 'quiet-details', /^After/)));

   // hover is a fill step, never a border
   if (name === 'desktop') {
    const setUp = story(page, 'password-list').getByRole('button', { name: 'Set up', exact: true });
    const rest = await setUp.evaluate(node => getComputedStyle(node).backgroundColor);
    await setUp.hover();
    await page.waitForFunction(([node, before]) => getComputedStyle(node).backgroundColor !== before, [await setUp.elementHandle(), rest]);
    assert.equal(await setUp.evaluate(node => getComputedStyle(node).borderTopWidth), '0px');
    await page.mouse.move(0, 0);
   }

   // the shared Chakra theme: every plain control in the app follows the same rules
   const sample = name => page.locator(`[data-testid="quiet-theme"] [data-sample="${name}"]`);
   const css = (name, ...props) => sample(name).evaluate((node, keys) => { const style = getComputedStyle(node); return Object.fromEntries(keys.map(key => [key, style[key]])); }, props);
   const wash = await sample('outline').evaluate(node => getComputedStyle(node).backgroundColor);
   for (const control of ['solid', 'outline', 'ghost', 'ghost-red', 'solid-red', 'input', 'textarea', 'select']) {
    const style = await css(control, 'borderTopWidth', 'borderTopLeftRadius', 'boxShadow');
    assert.equal(style.borderTopWidth, '0px', `${control} has no border`);
    assert.equal(style.boxShadow, 'none', `${control} has no ring`);
    assert.ok(parseFloat(style.borderTopLeftRadius) <= 9, `${control} radius ${style.borderTopLeftRadius}`);
   }
   assert.notEqual(wash, 'rgba(0, 0, 0, 0)', 'the quiet button is a wash');
   for (const field of ['input', 'textarea', 'select']) assert.equal((await css(field, 'backgroundColor')).backgroundColor, wash, `${field} is a wash`);
   assert.equal((await css('ghost', 'backgroundColor')).backgroundColor, 'rgba(0, 0, 0, 0)');
   assert.equal((await css('ghost-red', 'color')).color, (await css('solid-red', 'backgroundColor')).backgroundColor, 'plain danger and danger fill share the token');
   assert.equal((await css('badge', 'boxShadow')).boxShadow, 'none', 'chips have no ring');
   await sample('input').focus();
   assert.deepEqual(await css('input', 'outlineStyle', 'outlineWidth'), { outlineStyle: 'solid', outlineWidth: '2px' });
   await sample('outline').focus();
   await page.keyboard.press('Tab');
   assert.deepEqual(await css('ghost', 'outlineStyle', 'outlineWidth'), { outlineStyle: 'solid', outlineWidth: '2px' });
   // a native <details> nobody styled: no triangle, one generated chevron that turns when open
   const marker = () => sample('details').locator('summary').evaluate(node => { const self = getComputedStyle(node); const chevron = getComputedStyle(node, '::before'); return { list: self.listStyleType, width: chevron.width, transform: chevron.transform }; });
   const closed = await marker();
   assert.equal(closed.list, 'none');
   assert.equal(closed.width, '16px');
   await sample('details').locator('summary').click();
   assert.notEqual((await marker()).transform, closed.transform, 'the chevron turns when open');
   // SettingsSection: rows, not cards
   const sections = sample('settings').locator('details');
   assert.equal(await sections.count(), 2);
   assert.equal(await sections.first().evaluate(node => getComputedStyle(node).borderTopWidth), '0px');
   assert.equal(await sections.nth(1).evaluate(node => getComputedStyle(node).borderTopWidth), '1px', 'one hairline between sections');
   assert.equal(await sections.first().evaluate(node => getComputedStyle(node).borderLeftWidth), '0px');
   assert.equal(await sections.first().locator('summary svg').count(), 1, 'one chevron icon');
   assert.equal(await sections.first().locator('summary').evaluate(node => getComputedStyle(node, '::before').content), 'none', 'no generated chevron beside the icon');
   await sections.first().locator('summary').click();
   assert.equal(await sections.first().evaluate(node => node.open), true);
   await page.locator('[data-testid="quiet-theme"]').screenshot({ path: join(evidence, `${name}-shared-theme.png`) });

   // field rows: a secret is not in the page until revealed; edit mode adds a typed field from one row
   const reading = story(page, 'field-rows-reading'), editing = story(page, 'field-rows-editing');
   assert.equal((await reading.innerText()).includes('synthetic-sample-only'), false);
   await reading.getByRole('button', { name: 'Show password', exact: true }).click();
   await reading.getByText('synthetic-sample-only', { exact: true }).waitFor();
   await reading.getByRole('button', { name: 'Hide password', exact: true }).click();
   await editing.getByRole('button', { name: /add another field/ }).first().click();
   await page.getByRole('menuitem', { name: 'Email', exact: true }).click();
   await editing.getByLabel('Field label', { exact: true }).fill('recovery email');
   assert.equal(await editing.getByLabel('recovery email', { exact: true }).count(), 1);

   for (const id of ['vault-settings', 'empty-state', 'recipe-sheet', 'disclosure-row', 'fold-or-show', 'quiet-details', 'weights', 'moments', 'states', 'password-list', 'row-anatomy', 'chips', 'field-rows-reading', 'field-rows-editing', 'field-rows-customised']) {
    await story(page, id).scrollIntoViewIfNeeded();
    await story(page, id).screenshot({ path: join(evidence, `${name}-${id}.png`) });
   }
   await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
   assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal overflow');
   assert.deepEqual(errors, []);
   results.push({ viewport: name, theme: theme || 'Thingtime', screens: audits.length, vaultBefore, vaultAfter, listBefore, listAfter, synthetic: true });
  } catch (error) {
   await writeFile(join(evidence, `${name}-failure.txt`), String(error?.stack || error) + '\n' + errors.join('\n'));
   await page.screenshot({ path: join(evidence, `${name}-failure.png`), fullPage: true }).catch(() => {});
   throw error;
  } finally { await context.close(); }
 }
 await writeFile(join(evidence, 'results.json'), JSON.stringify(results, null, 2));
 console.log('QUIET_SURFACES_BROWSER_PASS ' + evidence);
} finally {
 await browser?.close();
 if (server?.listening) await new Promise(done => server.close(done));
 await rm(build, { recursive: true, force: true });
}
