// Browser check: a click on a notification opens what it is about. A message
// opens its chat (and its thread), also from the requests list and for a chat
// that is newer than the list on screen. A comment is on screen, also when it is
// older than the comments the post shows, and when the post is open already.
// Usage: start this checkout's stack on a LOCAL database, then run
//   npm run test:notification-destinations:browser [-- <screenshot directory>]
// Set THINGTIME_PLAYWRIGHT to a playwright package directory when MCP/ has none.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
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

const api = async (who, path, body) => {
	const response = await fetch(origin + path, {
		method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', origin, ...(who ? { cookie: who.cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {})
	});
	const data = await response.json().catch(() => ({}));
	assert.ok(response.ok, `${path} answered ${response.status}: ${data.error || ''}`);
	return { data, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
};
// This writes accounts, posts and messages: never into a database that is not on this computer.
const database = (await api(null, '/api/v1/health/mongodb')).data;
assert.match(String(database.host), /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/, 'The stack must use a database on this computer');

const register = async (name) => {
	const username = `${name}_${randomBytes(3).toString('hex')}`;
	const { data, cookie } = await api(null, '/api/v1/auth/register', { username, password: randomBytes(18).toString('base64url'), email: `${username}@example.invalid` });
	return { id: data.user.id, username, cookie };
};
const comment = async (who, id, text) => (await api(who, '/api/v1/things/comment', { id, text })).data.comment;
const chatWith = async (who, input) => (await api(who, '/api/v1/chats', input)).data.chat;
const say = async (who, chatId, text, threadRootId) => (await api(who, '/api/v1/chats/messages', { chatId, text, requestId: randomUUID(), ...(threadRootId ? { threadRootId } : {}) })).data.message;

const olive = await register('olive'), rick = await register('rick'), sam = await register('sam');
// Following Rick first puts Rick's messages in the chat list; Sam's is a request.
await api(olive, '/api/v1/users/follow', { userId: rick.id, follow: true });
const post = (await api(olive, '/api/v1/things', { type: 'text', text: 'A post with a long conversation', visibility: 'public' })).data.post;
await comment(rick, post.id, 'The oldest comment');
for (let index = 1; index <= 24; index += 1) await (index === 12 ? comment(rick, post.id, 'A comment in the middle') : comment(index % 2 ? olive : sam, post.id, `Comment number ${index}`));
await comment(olive, post.id, 'The last comment');
const other = await chatWith(olive, { chatType: 'group', name: 'Weekend plans', memberIds: [rick.id] });
const direct = await chatWith(rick, { chatType: 'dm', memberIds: [olive.id] });
await say(rick, direct.id, 'Hello from Rick');
const question = await say(olive, direct.id, 'What time?');
const request = await chatWith(sam, { chatType: 'dm', memberIds: [olive.id] });
await say(sam, request.id, 'Hello from Sam');

if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await loadPlaywright().chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
const failures = [];
try {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await context.addCookies(olive.cookie.split('; ').map((pair) => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
	const page = await context.newPage();
	page.setDefaultTimeout(30_000);
	const bell = page.locator('button[aria-label^="Notifications"]').first(), list = page.getByRole('dialog', { name: 'Notifications' });
	const visit = async (path) => { await gotoPage(page, origin + path); await bell.waitFor(); };
	const click = async (text) => {
		await bell.click();
		await list.locator('button').filter({ hasText: text }).first().click();
	};
	// On screen, not only in the page: the point of a link to one comment.
	const inView = async (text) => {
		await page.waitForURL(`**/post/${post.id}*`);
		await page.getByText('A post with a long conversation').first().waitFor();
		const target = page.getByText(text, { exact: true }).last();
		await target.waitFor({ timeout: 15_000 });
		await page.waitForFunction((element) => { const box = element.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }, await target.elementHandle(), { timeout: 10_000 });
	};
	const step = async (name, run) => {
		try { await run(); console.log(`ok   ${name}`); }
		catch (error) { failures.push(name); console.log(`FAIL ${name}: ${String(error.message).split('\n')[0]}`); }
		if (screenshots) await page.screenshot({ path: join(screenshots, `${name.replace(/\W+/g, '-')}.png`) });
	};

	await step('a comment older than the shown ones is on screen', async () => {
		await visit('/notifications');
		await page.getByRole('button').filter({ hasText: 'The oldest comment' }).first().click();
		await inView('The oldest comment');
	});
	await step('a comment is on screen when its post is open already', async () => {
		await visit(`/post/${post.id}`);
		await page.getByText('The last comment').waitFor();
		await click('A comment in the middle');
		await inView('A comment in the middle');
	});
	await step('a comment written after the post was opened is on screen', async () => {
		await visit(`/post/${post.id}`);
		await page.getByText('The last comment').waitFor();
		await comment(rick, post.id, 'A brand new comment');
		await click('A brand new comment');
		await inView('A brand new comment');
		await page.getByText('The last comment').waitFor();
	});
	await step('a message opens its chat from another chat', async () => {
		await visit(`/messages?chat=${other.id}`);
		await click(`${rick.username} sent you a message`);
		await page.getByPlaceholder(`Message ${rick.username}`).waitFor();
		assert.equal(new URL(page.url()).searchParams.get('chat'), direct.id);
	});
	await step('a message opens its chat from the requests list', async () => {
		await visit('/messages?view=requests');
		await page.getByText('Hello from Sam').first().waitFor();
		await click(`${rick.username} sent you a message`);
		await page.getByPlaceholder(`Message ${rick.username}`).waitFor({ timeout: 10_000 });
	});
	await step('a thread reply opens its thread', async () => {
		await say(rick, direct.id, 'At eight, in the thread', question.id);
		await visit(`/messages?chat=${other.id}`);
		await click(`${rick.username} sent you a message`);
		await page.getByText('At eight, in the thread').waitFor({ timeout: 10_000 });
	});
	await step('a chat that is newer than the list opens at once', async () => {
		await visit(`/messages?chat=${other.id}`);
		await page.getByPlaceholder('Message Weekend plans').waitFor();
		const fresh = await chatWith(rick, { chatType: 'group', name: 'New group', memberIds: [olive.id] });
		await say(rick, fresh.id, 'First words here');
		await click(`${rick.username} sent you a message`);
		await page.getByPlaceholder('Message New group').waitFor({ timeout: 2500 });
	});
	await step('a message request opens the requests, and the chat once accepted', async () => {
		await visit('/settings');
		await click(`${sam.username} sent you a message request`);
		await page.getByText('Hello from Sam').first().waitFor();
		await api(olive, '/api/v1/chats/requests', { chatId: request.id, accept: true });
		await visit('/settings');
		await click(`${sam.username} sent you a message request`);
		await page.getByPlaceholder(`Message ${sam.username}`).waitFor({ timeout: 10_000 });
	});
} finally {
	await browser.close();
}
assert.deepEqual(failures, [], 'Every notification must open its target');
