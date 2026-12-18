#!/usr/bin/env node
// Real-API acceptance for post view stats and the View reporting privacy
// setting (Settings → Profile → Privacy → Private views).
//
//   node scripts/post-viewers-acceptance.mjs --origin http://127.0.0.1:<api-port> [--fixture <file>]
//
// Every step goes through the public HTTP API exactly like the app does
// (register, post, report views, change the preference, read the author's
// viewer list). Run it against a DISPOSABLE local stack only — it registers
// six throwaway accounts (the register rate limit allows ten per 15 minutes
// per IP). --fixture writes the author's session + post id (mode 0600) so a
// browser check can open the same post as its author.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const argument = (name) => {
	const index = args.indexOf(name);
	return index >= 0 ? args[index + 1] : undefined;
};
const origin = new URL(argument('--origin') || 'http://127.0.0.1:10000').origin;
const fixturePath = argument('--fixture');
const host = new URL(origin).hostname;
if (!['localhost', '127.0.0.1', '[::1]'].includes(host) && !host.endsWith('.localhost') && !host.endsWith('.test')) {
	throw new Error(`Refusing to run against ${origin}: this script registers accounts and must target a disposable local stack`);
}

const UA = 'Mozilla/5.0 (Macintosh) Thingtime post-viewers acceptance';

async function api(path, { body, cookie, method } = {}) {
	const response = await fetch(origin + path, {
		method: method || (body ? 'POST' : 'GET'),
		headers: { 'Content-Type': 'application/json', Origin: origin, 'User-Agent': UA, ...(cookie ? { Cookie: cookie } : {}) },
		...(body ? { body: JSON.stringify(body) } : {}),
		signal: AbortSignal.timeout(30_000)
	});
	const text = await response.text();
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error(`${path} answered ${response.status} with non-JSON: ${text.slice(0, 200)}`);
	}
	return { status: response.status, data, headers: response.headers, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') };
}

const run = randomBytes(3).toString('hex');
async function register(label) {
	const username = `views${label}${run}`;
	const registration = await api('/api/v1/auth/register', {
		body: { username, email: `${username}@example.invalid`, displayName: `Views ${label}`, password: randomBytes(24).toString('hex') }
	});
	assert.equal(registration.status, 200, `register ${label}: ${JSON.stringify(registration.data)}`);
	assert.ok(registration.cookie, `register ${label} returned a session`);
	return { label, username, id: registration.data.user?.id, cookie: registration.cookie };
}

const view = (cookie, postId, dwellMs = 1500) => api('/api/v1/things/views', { body: { events: [{ id: postId, dwellMs, ratio: 1, pos: 0.25 }] }, cookie });
const setReporting = (cookie, viewReporting) => api('/api/v1/users/profile', { body: { viewReporting }, cookie });
const viewers = (cookie, postId, query = '') => api(`/api/v1/things/views?postId=${encodeURIComponent(postId)}${query}`, { cookie });

const results = [];
const step = (name, detail = '') => {
	results.push(name);
	console.log(`✔ ${name}${detail ? ` — ${detail}` : ''}`);
};

const manifest = await api('/api/v1/capabilities');
assert.equal(manifest.data.features?.['api.things-views'], '1.1.0');
assert.equal(manifest.data.features?.['api.users-profile'], '1.3.0');
step('origin advertises api.things-views 1.1.0 and api.users-profile 1.3.0');

const [author, standard, anonymous, silent, switcher, second] = [
	await register('author'),
	await register('standard'),
	await register('anon'),
	await register('none'),
	await register('switch'),
	await register('second')
];
step('registered six disposable accounts through the real API');

const created = await api('/api/v1/things', { body: { type: 'text', text: `Who viewed this? (${run})`, visibility: 'public' }, cookie: author.cookie });
const postId = created.data.post?.id;
assert.ok(postId, `post created: ${JSON.stringify(created.data)}`);
step('author published a public post', postId);

// the default is "private views off"
const me = await api('/api/v1/auth/me', { cookie: standard.cookie });
assert.equal(me.data.user?.viewReporting, 'standard');
step('a new account reports views normally by default (auth/me viewReporting = standard)');

assert.equal((await setReporting(anonymous.cookie, 'anonymous')).data.ok, true);
assert.equal((await setReporting(silent.cookie, 'none')).data.ok, true);
assert.equal((await api('/api/v1/auth/me', { cookie: silent.cookie })).data.user?.viewReporting, 'none');
assert.equal((await setReporting(silent.cookie, 'public')).status, 400);
step('preferences saved; an unknown mode is refused with 400');

// views: standard twice (two pageviews), anonymous, none, switcher (still
// standard), second once, one logged-out visitor, and the author's self-view
for (const [who, times] of [[standard, 2], [anonymous, 1], [silent, 1], [switcher, 1], [second, 1]]) {
	for (let index = 0; index < times; index += 1) {
		const response = await view(who.cookie, postId);
		assert.equal(response.status, 200, `${who.label} view: ${JSON.stringify(response.data)}`);
		assert.equal(response.data.counted, who === silent ? 0 : 1, `${who.label} counted`);
	}
}
assert.equal((await view(undefined, postId)).data.counted, 1);
assert.equal((await view(author.cookie, postId)).data.counted, 0);
step("views reported; \"don't report\" and the author's self-view count 0");

let page = await viewers(author.cookie, postId);
assert.equal(page.status, 200, JSON.stringify(page.data));
assert.equal(page.headers.get('cache-control'), 'private, no-store');
let summary = page.data.summary;
assert.deepEqual(
	{ viewCount: summary.viewCount, impressions: summary.impressions, identified: summary.identified, anonymous: summary.anonymous },
	{ viewCount: 5, impressions: 6, identified: { viewers: 3, impressions: 4 }, anonymous: { viewers: 2, impressions: 2 } }
);
const named = page.data.viewers.map((row) => row.user.username).sort();
assert.deepEqual(named, [second.username, standard.username, switcher.username].sort());
assert.equal(page.data.viewers.find((row) => row.user.username === standard.username).impressions, 2);
assert.equal(JSON.stringify(page.data).includes(anonymous.username), false, 'anonymous viewer never named');
assert.equal(JSON.stringify(page.data).includes(silent.username), false, 'opted-out viewer never named');
step('author sees who viewed and how many times', `${named.length} named, ${summary.anonymous.viewers} anonymous`);

const projected = await api(`/api/v1/things?id=${encodeURIComponent(postId)}`, { cookie: author.cookie });
assert.equal(projected.data.post?.viewCount, summary.viewCount);
step('the public eye count matches the author summary', String(summary.viewCount));

// ordering + paging: most views first, one per page, cursor continues
const byViews = await viewers(author.cookie, postId, '&sort=views&limit=1');
assert.equal(byViews.data.viewers.length, 1);
assert.equal(byViews.data.viewers[0].user.username, standard.username);
assert.ok(byViews.data.nextCursor);
const nextPage = await viewers(author.cookie, postId, `&sort=views&limit=1&cursor=${encodeURIComponent(byViews.data.nextCursor)}`);
assert.equal(nextPage.data.summary, null);
assert.equal(nextPage.data.viewers.length, 1);
assert.notEqual(nextPage.data.viewers[0].user.username, standard.username);
assert.equal((await viewers(author.cookie, postId, `&sort=recent&cursor=${encodeURIComponent(byViews.data.nextCursor)}`)).status, 400);
step('sort by most views and keyset paging work; a cursor from another sort is refused');

// switching to anonymous rewrites the viewer's past views, keeping counts
const switched = await setReporting(switcher.cookie, 'anonymous');
assert.deepEqual(switched.data.viewHistory, { status: 'anonymised', rows: 1 });
page = await viewers(author.cookie, postId);
summary = page.data.summary;
assert.equal(summary.viewCount, 5, 'unique viewers unchanged by the rewrite');
assert.deepEqual(summary.anonymous, { viewers: 3, impressions: 3 });
assert.equal(page.data.viewers.some((row) => row.user.username === switcher.username), false);
assert.equal((await view(switcher.cookie, postId)).data.counted, 1);
page = await viewers(author.cookie, postId);
assert.equal(page.data.summary.viewCount, 5, 'a repeat anonymous view dedups onto the rewritten row');
assert.deepEqual(page.data.summary.anonymous, { viewers: 3, impressions: 4 });
step('switching to anonymous hides past views too and keeps unique counts honest');

// switching back shows the name again only for new views
assert.equal((await setReporting(switcher.cookie, 'standard')).data.viewHistory, undefined);
page = await viewers(author.cookie, postId);
assert.equal(page.data.viewers.some((row) => row.user.username === switcher.username), false, 'anonymous-era views stay anonymous');
step('switching back never de-anonymises views made anonymously');

// only the author may read the list
assert.equal((await viewers(standard.cookie, postId)).status, 404);
assert.equal((await viewers(undefined, postId)).status, 401);
assert.equal((await viewers(author.cookie, 'missing-post-id')).status, 404);
step('non-authors get 404, logged-out callers 401');

if (fixturePath) {
	await writeFile(fixturePath, JSON.stringify({ origin, cookie: author.cookie, postId, author: author.username, standard: standard.username }), { mode: 0o600 });
	step('wrote browser fixture', fixturePath);
}
console.log(`\n${results.length} checks passed against ${origin}`);
