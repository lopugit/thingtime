/** Counts the API requests one Builder page with 40 Components sends when it opens.
 * Real API and real page on a disposable local stack; accounts and Things are made through the API.
 *   BATCH_ORIGIN=http://127.0.0.1:<web port> PLAYWRIGHT_MODULE=<absolute playwright/index.mjs> \
 *   node scripts/builder-batched-reads.browser.mjs [screenshot folder] [label]
 * BATCH_TRACE=1 prints the callers of each /api/v1/things read.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const origin = process.env.BATCH_ORIGIN;
assert.equal(new URL(origin).hostname, '127.0.0.1', 'only a local stack');
const [shots, label = 'after'] = process.argv.slice(2);
const COMPONENTS = 40;
let cookie = '';
const api = async (path, body) => {
	const response = await fetch(origin + path, { method: body ? 'POST' : 'GET',
		headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
	const data = await response.json();
	assert(response.ok, `${path}: ${response.status} ${data.error || ''}`);
	return { data, response };
};
assert.equal((await api('/api/v1/health/mongodb')).data.host.split(':')[0], '127.0.0.1', 'only a local database');
const username = `batch_${randomBytes(6).toString('hex')}`;
const registered = await api('/api/v1/auth/register', { username, email: `${username}@example.invalid`, password: randomBytes(24).toString('hex'), displayName: 'Batch Tester' });
cookie = registered.response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
const create = async (kind, crystal) => { const { data } = await api('/api/v1/things', { thingtime: [kind], acl: ['tt:user'], crystal }); return data.thing?.id || data.id; };
const read = (query) => ({ op: 'http.request', method: 'GET', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.49.0', query });
const list = { thingtime: 'data', parentId: '$input.id', excludeArchived: true };
// The shape of a real app page: every Component's source reads its record, then counts and lists the children.
const action = await create('action', { name: 'Batch read', runtime: 'browser', inputs: [{ name: 'id', type: 'string', required: true }],
	capabilities: [{ capability: 'http.request', endpoints: ['GET /api/v1/things'] }],
	steps: [read({ id: '$input.id' }), read({ ...list, count: true }), read({ ...list, limit: 5 }),
		{ op: 'return', value: { title: '$step.1.thing.crystal.title', total: '$step.2.count', first: '$step.3.things' } }] });
const components = [];
for (let n = 1; n <= COMPONENTS; n++) {
	const record = await create('data', { title: `Record ${n}` });
	await create('data', { title: `Child of ${n}`, parentId: record });
	components.push(await create('component', { name: `Part ${n}`, source: { action, inputs: { id: record } },
		render: { tag: 'p', children: [{ ttIf: { arg: 'result.total', then: '{result.title}: {result.total} child, {result.first.0.crystal.title}', else: 'Reading' } }] } }));
}
const pageId = await create('webpage', { name: 'Batched reads', pageKey: username.replace('_', '-'), blocks: components.map((component, n) => ({ id: `b${n}`, type: 'component', component })) });

// One batched read gives each caller exactly what its single reads give: same status, same text, same Things.
const owner = cookie;
const things = {};
for (const [name, acl] of Object.entries({ private: ['tt:user'], public: ['tt:all', 'tt:user'], hidden: ['tt:hidden', 'tt:user'] }))
	things[name] = (await api('/api/v1/things', { thingtime: ['data'], acl, crystal: { title: name } })).data.thing;
const token = async options => (await api('/api/v1/tokens', { name: 'Batch check', scopes: ['things.read'], ...options })).data.token;
const reader = await token({}), counted = await token({ maxUses: 2 }), writer = await token({ scopes: ['things.create'] });
cookie = '';
const other = `batch_${randomBytes(6).toString('hex')}`;
const stranger = (await api('/api/v1/auth/register', { username: other, email: `${other}@example.invalid`, password: randomBytes(24).toString('hex'), displayName: 'Batch Stranger' }))
	.response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
cookie = owner;
const queries = [{ id: things.private.id }, { id: things.public.id }, { id: things.hidden.id }, { id: things.hidden.id, key: things.hidden.linkKey }, { id: things.hidden.id, key: 'wrong' }, { id: 'missing-thing' },
	{ ids: JSON.stringify([things.private.id, things.public.id]) }, { thingtime: 'data', limit: '3' }, { thingtime: 'data', count: 'true' }, { limit: 'x', cursor: 'bad' }];
const get = async (query, headers) => { const response = await fetch(`${origin}/api/v1/things?${new URLSearchParams(query)}`, { headers }); return { status: response.status, body: await response.json() }; };
const batch = async (list, headers) => (await get({ queries: JSON.stringify(list) }, headers)).body.results;
for (const [who, headers] of Object.entries({ owner: { Cookie: owner }, stranger: { Cookie: stranger }, visitor: {}, token: { Authorization: `Bearer ${reader}` }, 'token without read': { Authorization: `Bearer ${writer}` } })) {
	const single = [];
	for (const query of queries) single.push(await get(query, headers));
	const together = await batch(queries, headers);
	assert.deepEqual(together, single, who);
	console.log(`${who}: ${single.map(answer => answer.status).join(' ')}`);
}
const uses = await batch(Array.from({ length: 3 }, () => ({ id: things.public.id })), { Authorization: `Bearer ${counted}` });
assert.deepEqual(uses.map(answer => answer.status).sort(), [200, 200, 401], 'every read in a batch counts against the uses of a token');

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.BATCH_CHANNEL || 'chrome', chromiumSandbox: true });
try {
	const open = async (width, height, { older = false } = {}) => {
		const context = await browser.newContext({ viewport: { width, height } });
		for (const pair of cookie.split('; ')) await context.addCookies([{ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin }]);
		const page = await context.newPage();
		const seen = [];
		const cdp = await context.newCDPSession(page);
		await cdp.send('Network.enable');
		// The same page against a server that does not know the batched read yet.
		if (older) await page.route('**/.well-known/thingtime-capabilities.json', async route => {
			const manifest = await (await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } })).json();
			manifest.features['api.things'].version = '1.92.0';
			await route.fulfill({ json: manifest });
		});
		await cdp.send('Runtime.enable');
		await cdp.send('Runtime.setAsyncCallStackDepth', { maxDepth: 32 }).catch(() => {});
		cdp.on('Network.requestWillBeSent', ({ request, initiator }) => {
			const url = new URL(request.url);
			if (!url.pathname.startsWith('/api/')) return;
			const frames = [];
			for (let stack = initiator?.stack; stack; stack = stack.parent) frames.push(...stack.callFrames.map(frame => `${frame.functionName}@${frame.url.replace(/\?.*/, '').split('/app/').pop()}:${frame.lineNumber + 1}`));
			seen.push({ path: url.pathname, query: url.search, method: request.method, frames });
		});
		const settle = async () => {
			await page.getByText(`Record ${COMPONENTS}: 1 child, Child of ${COMPONENTS}`).first().waitFor({ state: 'attached', timeout: 90_000 });
			for (let last = -1; last !== seen.length;) { last = seen.length; await page.waitForTimeout(3000); }
			assert.equal(await page.getByText(/^Record \d+: 1 child, Child of \d+$/).count(), COMPONENTS, 'every Component shows its own record');
		};
		const counts = () => { const rows = {}; for (const { method, path } of seen) rows[`${method} ${path}`] = (rows[`${method} ${path}`] || 0) + 1; return Object.fromEntries(Object.entries(rows).sort((a, b) => b[1] - a[1])); };
		const began = Date.now();
		await page.goto(`${origin}/p/${pageId}`);
		await page.waitForFunction(all => (document.body.innerText.match(/Record \d+: 1 child, Child of \d+/g) || []).length === all, COMPONENTS, { timeout: 90_000 });
		const allShownMs = Date.now() - began;
		await settle();
		const first = { allShownMs, total: seen.length, ...counts() };
		if (process.env.BATCH_TRACE) for (const row of seen.filter(row => row.path === '/api/v1/things').slice(0, 60)) console.log(row.method, decodeURIComponent(row.query).slice(0, 200), row.frames.filter(frame => !/node_modules|\.vite/.test(frame)).slice(0, 9).join(' < '));
		if (shots && !older) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${label}-${width}.png`) }); }
		seen.length = 0;
		await page.reload();
		await settle();
		const reload = { total: seen.length, ...counts() };
		await context.close();
		return { first, reload };
	};
	const wide = await open(1280, 900);
	console.log(JSON.stringify(wide, null, 1));
	await open(360, 800);
	const reads = visit => visit['GET /api/v1/things'] || 0;
	const older = await open(1280, 900, { older: true });
	console.log('one by one:', JSON.stringify(older, null, 1));
	for (const [name, visit] of Object.entries(wide)) {
		assert(reads(visit) <= 20, `${name}: ${reads(visit)} Thing requests for ${COMPONENTS} Components`);
		assert(reads(older[name]) >= 3 * COMPONENTS, `an older server still gets every read by itself: ${reads(older[name])}`);
	}
	console.log('ok');
} finally { await browser.close(); }
