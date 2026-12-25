// Browser check: "Don't show again" on a toast, a bell row and a history row.
// It runs against a local development stack and makes three disposable accounts
// through the real API; nothing is mocked except one failing save.
// Usage: npm run test:notification-mutes:browser [-- http://127.0.0.1:<web port>]
// Set THINGTIME_PLAYWRIGHT to a playwright package directory when MCP/ has none.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { gotoPage } from './lib/load-page.mjs';

const root = resolve(import.meta.dirname, '..'), require = createRequire(import.meta.url);
const { ports } = require('./worktree-ports.cjs').resolveDevContext();
const origin = new URL(process.argv.slice(2).find((value) => value !== '--') || `http://127.0.0.1:${ports.web}`).origin;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) throw new Error('This check makes accounts: it only runs against a stack on this computer.');
const loadPlaywright = () => {
	for (const attempt of [() => createRequire(join(root, '../MCP/package.json'))('playwright'), () => require(process.env.THINGTIME_PLAYWRIGHT)]) {
		try { return attempt(); } catch {}
	}
	throw new Error('Install Playwright (npm --prefix MCP install) or set THINGTIME_PLAYWRIGHT to a playwright package directory');
};

const MUTES = '/api/v1/notifications/mutes', SETTINGS = '/api/v1/notifications/settings';
const call = async (who, path, body, method = body ? 'POST' : 'GET') => {
	const response = await fetch(origin + path, { method, headers: { 'Content-Type': 'application/json', Origin: origin, ...(who ? { Cookie: who.cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
	const data = await response.json();
	assert.ok(response.ok, `${method} ${path}: ${response.status} ${JSON.stringify(data).slice(0, 200)}`);
	return { data, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
};
const register = async (name, displayName) => {
	const username = name + randomBytes(3).toString('hex');
	const { data, cookie } = await call(null, '/api/v1/auth/register', { username, displayName, email: `${username}@example.invalid`, password: randomBytes(24).toString('base64url') });
	return { id: data.user.id, username, cookie };
};
const post = async (who, text) => {
	const { data } = await call(who, '/api/v1/things', { type: 'text', text, visibility: 'public' });
	return (data.post || data.thing).id;
};
const comment = (who, id, text) => call(who, '/api/v1/things/comment', { id, text });
const bell = async (who) => (await call(who, '/api/v1/notifications')).data;
const previews = async (who) => (await bell(who)).notifications.filter((row) => row.type === 'comment').map((row) => row.preview).sort();
const until = async (what, check) => {
	for (let attempt = 0; attempt < 60; attempt++) {
		if (await check()) return;
		await new Promise((done) => setTimeout(done, 250));
	}
	assert.fail(`never: ${what}`);
};

const wren = await register('wren', 'Wren Field'), ada = await register('ada', 'Ada Pine'), bo = await register('bo', 'Bo Marsh');
const garden = await post(wren, 'Garden plan.'), bench = await post(wren, 'New bench.');
await comment(ada, garden, 'Ada on garden');
await comment(bo, garden, 'Bo on garden');
await comment(ada, bench, 'Ada on bench');
const ALL = ['Ada on bench', 'Ada on garden', 'Bo on garden'];
await until('three comments in the bell', async () => (await previews(wren)).length === 3);

const browser = await loadPlaywright().chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
const errors = [];
let reason = 'Please try again in a moment.';
const open = async (who, width = 1280) => {
	const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 500, isMobile: width < 500, reducedMotion: 'reduce' });
	await context.addCookies(who.cookie.split('; ').map((pair) => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
	const page = await context.newPage();
	page.setDefaultTimeout(45_000);
	page.on('pageerror', (error) => errors.push(error.message));
	// The toast under test: Settings cannot save a switch.
	await page.route(`**${SETTINGS}`, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 503, json: { ok: false, error: reason } }) : route.continue()));
	return page;
};
const go = (page, path) => gotoPage(page, origin + path, { waitUntil: 'domcontentloaded', timeout: 120_000 });
const TITLE = 'Could not update notifications';
const card = (page, text) => page.locator('.lopuToast', { hasText: text });
const press = /^Don't show again/;
// The small grey look, the same on every surface: [size, weight, underline at rest].
const LOOK = ['12px', '400', 'none'];
const look = (control) => control.evaluate((node) => { const style = getComputedStyle(node); return [style.fontSize, style.fontWeight, style.textDecorationLine]; });
/** Contrast of the control's text with the nearest filled surface behind it. */
const contrast = (control) => control.evaluate((node) => {
	const parse = (value) => value.match(/[\d.]+/g).map(Number);
	const light = (value) => parse(value).slice(0, 3).map((part) => part / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index], 0);
	let behind = node;
	while (behind.parentElement && (parse(getComputedStyle(behind).backgroundColor)[3] ?? 1) === 0) behind = behind.parentElement;
	const [low, high] = [light(getComputedStyle(node).color), light(getComputedStyle(behind).backgroundColor)].sort((a, b) => a - b);
	return (high + 0.05) / (low + 0.05);
});
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const failSwitch = async (page) => {
	const section = page.locator('details[data-settings-section]', { hasText: 'All notifications' }).first();
	if (!(await section.evaluate((node) => node.open))) await section.locator('summary').first().click();
	const saved = page.waitForResponse((response) => response.url().endsWith(SETTINGS) && response.request().method() === 'POST');
	await section.locator('label.chakra-switch').first().click();
	await saved;
};
const historyCount = async (who) => (await call(who, '/api/v1/notifications?history=1&limit=50')).data.notifications.filter((row) => (row.title || row.preview || '').includes(TITLE)).length;

try {
	for (const width of [1280, 360]) {
		const page = await open(wren, width);
		await go(page, '/settings/notifications');
		await failSwitch(page);
		const control = card(page, TITLE).getByRole('button', { name: press });
		const box = await control.boundingBox();
		assert.ok(box.height >= 32, `the control is ${box.height}px tall`);
		const close = await card(page, TITLE).getByRole('button', { name: /close|dismiss/i }).first().boundingBox();
		assert.ok(apart(box, close), 'the control is clear of Close');
		const ring = await card(page, TITLE).locator('svg circle').last().evaluate((node) => { const { x, y, width, height } = node.ownerSVGElement.getBoundingClientRect(); return { x, y, width, height }; });
		assert.ok(apart(box, ring), 'the control is clear of the countdown ring');
		assert.deepEqual(await look(control), LOOK);
		assert.ok((await contrast(control)) >= 4.5, 'the grey is readable on the toast');
		await control.focus();
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		assert.notEqual(await control.evaluate((node) => getComputedStyle(node).outlineStyle), 'none', 'keyboard focus is visible');
		assert.equal((await look(control))[2], 'underline', 'focus underlines it');
		await control.click();
		await card(page, TITLE).filter({ hasText: 'Undo' }).waitFor();
		assert.equal(await card(page, 'Turned off').getByRole('button', { name: press }).count(), 0, 'the confirmation cannot be turned off');
		await until('saved', async () => (await call(wren, MUTES)).data.mutes.length === 1);

		// Fired again: kept in history, not shown.
		const before = await historyCount(wren);
		await failSwitch(page);
		await until('the hidden toast is in history', async () => (await historyCount(wren)) === before + 1);
		assert.equal(await page.locator('.lopuToast', { hasText: reason }).filter({ hasNotText: 'Turned off' }).count(), 0, 'a turned-off toast does not show');

		// Another failure with the same title is another message.
		reason = 'The address was not found.';
		await failSwitch(page);
		await card(page, reason).waitFor();
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/other-error-still-shows-${width}.png` });
		await card(page, reason).getByRole('button', { name: /close|dismiss/i }).first().click();
		reason = 'Please try again in a moment.';

		await page.getByRole('button', { name: 'Undo' }).click();
		await until('undone', async () => (await call(wren, MUTES)).data.mutes.length === 0);
		await failSwitch(page);
		await page.locator('.lopuToast', { hasText: 'Please try again in a moment.' }).waitFor();
		await page.context().close();
	}
	console.log('PASS toast: press, hidden, history, Undo (1280, 360)');

	const choose = async (page, preview, labels) => {
		await page.getByRole('button', { name: /^Notifications/ }).first().click();
		await page.getByRole('dialog').getByText(preview).waitFor();
		const first = page.getByRole('dialog').getByRole('button', { name: press }).first();
		assert.deepEqual(await look(first), LOOK);
		assert.ok((await contrast(first)) >= 4.5, 'the grey is readable in the bell');
		// The row's own control is the next "Don't show again" after its text.
		await page.getByRole('dialog').locator(`xpath=.//*[normalize-space(text())="${preview}"]/following::button[starts-with(@aria-label,"Don't show again")][1]`).click();
		const dialog = page.getByTestId('notice-mute-dialog');
		await dialog.waitFor();
		assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 0, 'nothing is ticked at first');
		assert.equal(await dialog.getByRole('radio').count(), 0);
		assert.ok(await dialog.getByRole('button', { name: 'Turn off' }).isDisabled());
		for (const label of labels) await dialog.locator('label', { hasText: label }).click();
		return dialog;
	};
	const CASES = [
		[['From Ada Pine only'], ['Bo on garden']],
		[['This post only'], ['Ada on bench']],
		[['From Ada Pine only', 'This post only'], []],
		[['All comments'], []],
		[['From Ada Pine only', 'All comments'], []]
	];
	for (const [labels, left] of CASES) {
		const page = await open(wren, 360);
		await go(page, '/');
		const dialog = await choose(page, 'Ada on garden', labels);
		if (labels.length > 1) await dialog.getByText(labels.includes('All comments') ? /already covers/ : /Both are turned off/).waitFor();
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
		await dialog.getByRole('button', { name: 'Turn off' }).click();
		await until(`${labels} leaves ${left}`, async () => JSON.stringify(await previews(wren)) === JSON.stringify(left));
		// Undo shows once the save has finished, so the switch is settled by then.
		const undo = page.getByRole('button', { name: 'Undo' });
		await undo.waitFor();
		const push = (await call(wren, SETTINGS)).data.prefs.push.comment;
		assert.equal(push === false, labels.includes('All comments'), 'the push switch follows the whole type only');
		await undo.click();
		await until('undone', async () => JSON.stringify(await previews(wren)) === JSON.stringify(ALL));
		assert.notEqual((await call(wren, SETTINGS)).data.prefs.push.comment, false, 'Undo puts the push switch back');
		await page.context().close();
		console.log(`PASS dialog: ${labels.join(' + ')}`);
	}

	// A save that fails puts everything back and says so.
	const page = await open(wren);
	await page.route(`**${MUTES}`, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { ok: false, error: 'Please try again in a moment.' } }) : route.continue()));
	await go(page, '/');
	await (await choose(page, 'Ada on garden', ['All comments'])).getByRole('button', { name: 'Turn off' }).click();
	await card(page, 'Could not turn it off').waitFor();
	await page.getByRole('button', { name: /^Notifications/ }).first().click();
	await page.getByRole('dialog').getByText('Ada on garden').waitFor();
	await page.unroute(`**${MUTES}`);
	console.log('PASS a failed save is undone');

	// The server applies it to what arrives later, and still keeps it.
	await call(wren, MUTES, { mutes: [{ type: 'comment', actorId: ada.id, label: 'Ada Pine commented on your post' }, { type: 'new-follower' }] });
	await comment(ada, garden, 'Ada later');
	await comment(bo, garden, 'Bo later');
	await until('Bo still arrives', async () => (await previews(wren)).includes('Bo later'));
	assert.ok(!(await previews(wren)).includes('Ada later'));
	assert.ok((await call(wren, '/api/v1/notifications?history=1&limit=50')).data.notifications.some((row) => row.preview === 'Ada later'), 'kept in history');

	// The history page says what is off, and Settings turns it back on.
	await go(page, '/notifications');
	await page.getByText('Ada later').waitFor();
	await page.getByText('Turned off', { exact: true }).first().waitFor();
	const rowControl = page.locator('.ttnt-turn-off').first();
	assert.deepEqual(await look(rowControl), LOOK);
	assert.ok((await contrast(rowControl)) >= 4.5, 'readable at rest');
	await rowControl.hover();
	assert.equal((await look(rowControl))[2], 'underline', 'hover underlines it');
	assert.ok((await contrast(rowControl)) >= 4.5, 'readable on the hovered row');
	await go(page, '/settings/notifications');
	await page.locator('summary', { hasText: 'Turned off' }).click();
	const list = page.getByTestId('turned-off-notifications');
	await list.getByText('From Ada Pine only').waitFor();
	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.locator('summary', { hasText: 'Turned off' }).click();
	await list.getByText('From Ada Pine only').waitFor();
	await list.locator('label.chakra-switch').nth(await list.getByRole('checkbox').evaluateAll((nodes) => nodes.findIndex((node) => /Ada Pine/.test(node.getAttribute('aria-label'))))).click();
	await until('Ada is back', async () => (await previews(wren)).includes('Ada later'));
	await call(wren, MUTES, { mutes: [{ type: 'reaction' }] });
	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.locator('summary', { hasText: 'Turned off' }).click();
	await page.getByRole('button', { name: 'Turn all back on' }).click();
	await list.getByText('Nothing is turned off.').waitFor();
	await until('all back on', async () => (await call(wren, MUTES)).data.mutes.length === 0);
	await page.context().close();
	console.log('PASS history page, reload, Settings list, Turn all back on');

	// Another account in the same browser is not affected.
	const shared = await open(wren);
	await go(shared, '/settings/notifications');
	await failSwitch(shared);
	await card(shared, TITLE).getByRole('button', { name: press }).click();
	await until('saved', async () => (await call(wren, MUTES)).data.mutes.length === 1);
	await go(shared, '/settings/notifications');
	await failSwitch(shared);
	assert.equal(await shared.locator('.lopuToast', { hasText: 'Please try again in a moment.' }).count(), 0);
	await shared.context().clearCookies();
	await shared.context().addCookies(bo.cookie.split('; ').map((pair) => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
	await go(shared, '/settings/notifications');
	await shared.getByText('Bo Marsh').first().waitFor();
	await failSwitch(shared);
	await card(shared, TITLE).waitFor();
	assert.equal((await call(bo, MUTES)).data.mutes.length, 0);
	await shared.context().close();
	console.log('PASS a second account is not affected');
	assert.deepEqual(errors, []);
} finally {
	await call(wren, MUTES, { all: true }, 'DELETE').catch(() => {});
	await browser.close();
}
