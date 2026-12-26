// Browser check: a notifications page saved before the row had "Don't show
// again" (25 December 2026) shows the link without its saved Component being
// rewritten, the Builder opens it with the link as its own element, and Save
// keeps it. It runs against a local development stack and makes two
// disposable accounts through the real API.
// Usage: npm run test:notifications-saved-page:browser [-- http://127.0.0.1:<web port>]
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

const ROWS = 'shell.notificationsPage.rows', MUTES = '/api/v1/notifications/mutes';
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
	for (let attempt = 0; attempt < 80; attempt++) {
		if (await check()) return;
		await new Promise((done) => setTimeout(done, 250));
	}
	assert.fail(`never: ${what}`);
};
const walk = (node, visit) => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node);
	Object.values(node).forEach((value) => walk(value, visit));
};

const wren = await register('wren', 'Wren Field'), ada = await register('ada', 'Ada Pine');
const { data: posted } = await call(wren, '/api/v1/things', { type: 'text', text: 'Garden plan.', visibility: 'public' });
await call(ada, '/api/v1/things/comment', { id: (posted.post || posted.thing).id, text: 'Lovely beds this year' });
await call(wren, '/api/v1/notifications/test', { preset: 'normal' });
await until('the notifications are saved', async () => (await call(wren, '/api/v1/notifications?history=1&limit=20')).data.notifications.length >= 3);

// Wren's own copy of the Thingtime app's pages, then its notifications Component as
// the template was before the link: each row is the open button alone.
await call(wren, '/api/v1/webpages/suites/install', { key: 'thingtime' });
const resolved = (await call(wren, '/api/v1/webpages/resolve?id=thingtime-notifications')).data;
assert.equal(resolved.source, 'user');
const component = resolved.components.find((entry) => JSON.stringify(entry.crystal.render).includes(ROWS));
// What is saved, as the server gives it: the resolve read adds nothing.
const savedRender = async () => JSON.stringify((await call(wren, '/api/v1/webpages/resolve?id=thingtime-notifications')).data.components.find((entry) => entry.id === component.id).crystal.render);
const save = async (render) => assert.ok((await call(wren, '/api/v1/things/update', { id: component.id, crystal: { render } })).data.ok);
const before = structuredClone(component.crystal.render);
walk(before, (node) => {
	if (node.ttEach?.arg === ROWS) node.ttEach.node = node.ttEach.node.children[0];
});
before.props.rules = before.props.rules.filter((rule) => !/ttnt-(entry|turn-off|turned-off)/.test(rule.selector));
await save(before);
assert.ok(!(await savedRender()).includes('notifications.turn-off'), 'the saved copy has no link');

const browser = await loadPlaywright().chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
const errors = [];
const open = async (width, height = 800) => {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500, reducedMotion: 'reduce' });
	await context.addCookies(wren.cookie.split('; ').map((pair) => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
	const page = await context.newPage();
	page.setDefaultTimeout(60_000);
	page.on('pageerror', (error) => errors.push(error.message));
	return page;
};
const go = (page, path) => gotoPage(page, origin + path, { waitUntil: 'domcontentloaded', timeout: 120_000 });
const shot = async (page, name) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const history = async (page) => {
	await go(page, '/notifications');
	await page.getByText('Lovely beds this year').first().waitFor();
	// The viewer's own page replaces the built-in one once it is read.
	await page.waitForTimeout(3000);
	return page.locator('.ttnt-turn-off');
};

try {
	for (const width of [360, 1280]) {
		const page = await open(width);
		const links = await history(page);
		assert.equal(await links.count(), await page.locator('.ttnt-item').count(), 'every row has the link');
		assert.ok((await links.count()) >= 3);
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
		// It sits under its row's text, inside the row.
		const [row, link] = await Promise.all([page.locator('.ttnt-entry').first().boundingBox(), links.first().boundingBox()]);
		assert.ok(link.y > row.y && link.y + link.height <= row.y + row.height + 1 && link.height >= 32);
		await shot(page, `10-after-old-saved-page-web-${width}`);
		await page.context().close();
	}
	assert.ok(!(await savedRender()).includes('notifications.turn-off'), 'opening the page writes nothing');
	console.log('PASS an old saved page shows the link at 360 and 1280, and its saved Component is not written');

	// The added link works like the built-in one.
	const page = await open(1280);
	await history(page);
	await page.locator('.ttnt-entry', { hasText: 'Normal notification test' }).locator('.ttnt-turn-off').click();
	await page.locator('.lopuToast', { hasText: 'Turned off' }).filter({ hasText: 'Undo' }).waitFor();
	await until('the mute is saved', async () => (await call(wren, MUTES)).data.mutes.length === 1);
	await page.locator('.ttnt-entry', { hasText: 'Normal notification test' }).getByText('Turned off', { exact: true }).waitFor();
	await page.locator('.ttnt-entry', { hasText: 'Lovely beds this year' }).locator('.ttnt-turn-off').click();
	const dialog = page.getByTestId('notice-mute-dialog');
	assert.equal(await dialog.getByRole('checkbox').count(), 3);
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await call(wren, MUTES, { all: true }, 'DELETE');
	console.log('PASS the added link turns a message off and asks for one from a person');

	// The Builder opens the copy with the link, says so, and the link is its own element.
	const builder = await open(1280, 900);
	await go(builder, `/builder?page=${resolved.page.id}`);
	const note = builder.getByTestId('builder-suite-page-repaired');
	await note.waitFor();
	assert.match(await note.innerText(), /Don’t show again/);
	assert.equal(await builder.getByTestId('builder-save').isDisabled(), false, 'Save is on while something was added');
	await shot(builder, '11-after-old-saved-page-builder-1280');
	await builder.getByTestId('builder-selection-level').getByRole('button', { name: 'Elements', exact: true }).click();
	const added = builder.locator('.ttnt-turn-off').first();
	await added.scrollIntoViewIfNeeded();
	await added.click();
	await builder.getByText('button.ttnt-turn-off', { exact: true }).first().waitFor();
	await shot(builder, '12-after-old-saved-page-builder-link-selected-1280');
	await builder.getByTestId('builder-save').click();
	await until('Save writes the link to the Component', async () => (await savedRender()).includes('notifications.turn-off'));
	await until('the note goes', async () => (await note.count()) === 0);
	await builder.context().close();
	const kept = JSON.parse(await savedRender());
	let presses = 0;
	walk(kept, (node) => { if (node.ttActionInputs?.name === 'notifications.turn-off') presses += 1; });
	assert.equal(presses, 1, 'saved once');
	// The saved copy draws the link itself now (the "Turned off" notices have none).
	assert.ok((await (await history(page)).count()) >= 3);
	console.log('PASS the Builder names the addition, selects the link by itself, and Save keeps it');

	// An owner who deletes the link keeps it deleted: what is left of the row says it was there.
	walk(kept, (node) => {
		if (node.ttEach?.arg === ROWS) node.ttEach.node.children = [node.ttEach.node.children[0]];
	});
	await save(kept);
	assert.equal(await (await history(page)).count(), 0, 'a deleted link is not added again');
	await shot(page, '13-after-link-deleted-by-owner-web-1280');
	console.log('PASS a link the owner deleted stays deleted');
	assert.deepEqual(errors, []);
} finally {
	await call(wren, MUTES, { all: true }, 'DELETE').catch(() => {});
	await browser.close();
}
