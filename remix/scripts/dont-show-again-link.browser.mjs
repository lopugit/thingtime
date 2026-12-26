// Browser check: the "Don't show again" link of a push banner,
// /notifications?dontShowAgain=<notification id>. It runs against a local
// development stack and makes two disposable accounts through the real API.
// Usage: npm run test:dont-show-again-link:browser [-- http://127.0.0.1:<web port>]
// Set THINGTIME_PLAYWRIGHT to a playwright package directory when MCP/ has none,
// and SHOTS to a folder to keep pictures.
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

const MUTES = '/api/v1/notifications/mutes';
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
const until = async (what, check) => {
	for (let attempt = 0; attempt < 60; attempt++) {
		if (await check()) return;
		await new Promise((done) => setTimeout(done, 250));
	}
	assert.fail(`never: ${what}`);
};
const history = async (who, query = '') => (await call(who, `/api/v1/notifications?history=1&limit=20${query}`)).data.notifications;
const mutes = async (who) => (await call(who, MUTES)).data.mutes;

const wren = await register('wren', 'Wren Field'), ada = await register('ada', 'Ada Pine');
const { data: posted } = await call(wren, '/api/v1/things', { type: 'text', text: 'Garden plan.', visibility: 'public' });
await call(ada, '/api/v1/things/comment', { id: (posted.post || posted.thing).id, text: 'Lovely beds this year' });
// A message from the app, the kind a push carries. Its id is longer than a UUID.
const simpleId = (await call(wren, '/api/v1/notifications/test', { preset: 'normal' })).data.id;
await until('both notifications are saved', async () => (await history(wren)).filter((row) => row.type === 'comment' || row.id === simpleId).length === 2);
const personId = (await history(wren)).find((row) => row.type === 'comment').id;

// The server reads an id among the caller's own notifications only.
assert.deepEqual((await history(wren, `&id=${encodeURIComponent(simpleId)}`)).map((row) => row.id), [simpleId]);
assert.deepEqual(await history(ada, `&id=${encodeURIComponent(simpleId)}`), [], "another account's id finds nothing");
assert.deepEqual(await history(wren, '&id=no-such-notification'), []);
console.log('PASS the API reads one notification by id, for its owner only');

const browser = await loadPlaywright().chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
const errors = [];
const open = async (who, width = 1280) => {
	const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 500, isMobile: width < 500, reducedMotion: 'reduce' });
	await context.addCookies(who.cookie.split('; ').map((pair) => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
	const page = await context.newPage();
	page.setDefaultTimeout(45_000);
	page.on('pageerror', (error) => errors.push(error.message));
	return page;
};
const link = (id) => `/notifications?unread=1&dontShowAgain=${encodeURIComponent(id)}`;
const go = (page, path) => gotoPage(page, origin + path, { waitUntil: 'domcontentloaded', timeout: 120_000 });
const card = (page, text) => page.locator('.lopuToast', { hasText: text });
const shot = async (page, name) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const fits = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
// The id leaves the address at once; the page's own filters stay.
const cleaned = (page) => page.waitForFunction(() => !location.search.includes('dontShowAgain') && location.search.includes('unread=1'));

try {
	for (const width of [1280, 360]) {
		// From a person: the dialog with tick boxes. Nothing is ticked, nothing is off.
		const page = await open(wren, width);
		await go(page, link(personId));
		const dialog = page.getByTestId('notice-mute-dialog');
		await dialog.getByText('What should stop showing?').waitFor();
		await cleaned(page);
		assert.equal(await dialog.getByRole('checkbox').count(), 3);
		assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 0, 'nothing is ticked at first');
		assert.ok(await dialog.getByRole('button', { name: 'Turn off' }).isDisabled());
		await fits(page);
		await shot(page, `04-after-deep-link-person-web-${width}`);
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await dialog.waitFor({ state: 'detached' });
		assert.equal((await mutes(wren)).length, 0, 'opening the link and closing the dialog turns nothing off');

		// A message from the app: the link still asks, with nothing to choose.
		await go(page, link(simpleId));
		await dialog.getByText('Stop showing this?').waitFor();
		await dialog.getByText('Normal notification test').waitFor();
		await cleaned(page);
		assert.equal(await dialog.getByRole('checkbox').count(), 0);
		assert.equal((await mutes(wren)).length, 0, 'the link alone turns nothing off');
		await fits(page);
		await shot(page, `03-after-deep-link-simple-web-${width}`);
		// A reload or Back does not ask again.
		await page.reload({ waitUntil: 'domcontentloaded' });
		await page.getByText('Lovely beds this year').first().waitFor();
		await page.waitForTimeout(1500);
		assert.equal(await dialog.count(), 0, 'a reload does not ask again');

		await go(page, link(simpleId));
		await dialog.getByRole('button', { name: 'Turn off' }).click();
		await card(page, 'Turned off').filter({ hasText: 'Undo' }).waitFor();
		await until('saved', async () => (await mutes(wren)).length === 1);
		assert.equal((await mutes(wren))[0].type, 'lopu-reminder');
		await shot(page, `05-after-deep-link-turned-off-web-${width}`);

		// Already off: it says so and asks nothing.
		await go(page, link(simpleId));
		await card(page, 'Already turned off').waitFor();
		assert.equal(await dialog.count(), 0);
		await shot(page, `06-after-deep-link-already-off-web-${width}`);
		await call(wren, MUTES, { all: true }, 'DELETE');
		await page.context().close();
		console.log(`PASS the link asks, then turns off; already off says so (${width})`);
	}

	// An unknown id, and another account's id, do nothing.
	for (const [who, id, why] of [[wren, 'no-such-notification', 'an unknown id'], [ada, simpleId, "another account's id"]]) {
		const page = await open(who, 360);
		await go(page, link(id));
		await card(page, 'Nothing to turn off').waitFor();
		await cleaned(page);
		assert.equal(await page.getByTestId('notice-mute-dialog').count(), 0, why);
		assert.equal((await mutes(who)).length, 0, why);
		if (who === ada) await shot(page, '07-after-deep-link-not-yours-web-360');
		await page.context().close();
	}
	assert.equal((await mutes(wren)).length, 0, 'the owner is not affected by another account opening the link');
	console.log("PASS an unknown id and another account's id turn nothing off");

	// Signed out: nothing happens and the page asks to log in.
	const anonymous = await (await browser.newContext({ viewport: { width: 360, height: 800 } })).newPage();
	await go(anonymous, link(simpleId));
	await anonymous.getByText('Log in').first().waitFor();
	assert.equal(await anonymous.getByTestId('notice-mute-dialog').count(), 0);
	await anonymous.context().close();
	console.log('PASS signed out: nothing is asked or turned off');
	assert.deepEqual(errors, []);
} finally {
	await call(wren, MUTES, { all: true }, 'DELETE').catch(() => {});
	await browser.close();
}
