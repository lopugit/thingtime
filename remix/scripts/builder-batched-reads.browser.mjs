/** Counts the API requests one Builder page with 40 Components sends when it opens.
 * Real API and real page on a disposable local stack; accounts and Things are made through the API.
 *   BATCH_ORIGIN=http://127.0.0.1:<web port> PLAYWRIGHT_MODULE=<absolute playwright/index.mjs> \
 *   node scripts/builder-batched-reads.browser.mjs [screenshot folder] [label]
 * BATCH_TRACE=1 prints the callers of each /api/v1/things read. BATCH_MEASURE=1 prints counts without asserting them.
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

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.BATCH_CHANNEL || 'chrome', chromiumSandbox: true });
try {
	const open = async (width, height) => {
		const context = await browser.newContext({ viewport: { width, height } });
		for (const pair of cookie.split('; ')) await context.addCookies([{ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin }]);
		const page = await context.newPage();
		const seen = [];
		const cdp = await context.newCDPSession(page);
		await cdp.send('Network.enable');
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
			assert.equal(await page.getByText(/^Record \d+: 1 child, Child of \d+$/).count(), COMPONENTS, 'every Component shows its own record');
			for (let last = -1; last !== seen.length;) { last = seen.length; await page.waitForTimeout(3000); }
		};
		const counts = () => { const rows = {}; for (const { method, path } of seen) rows[`${method} ${path}`] = (rows[`${method} ${path}`] || 0) + 1; return Object.fromEntries(Object.entries(rows).sort((a, b) => b[1] - a[1])); };
		await page.goto(`${origin}/p/${pageId}`);
		await settle();
		const first = { total: seen.length, ...counts() };
		if (process.env.BATCH_TRACE) for (const row of seen.filter(row => row.path === '/api/v1/things').slice(0, 60)) console.log(row.method, decodeURIComponent(row.query).slice(0, 200), row.frames.filter(frame => !/node_modules|\.vite/.test(frame)).slice(0, 9).join(' < '));
		if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${label}-${width}.png`) }); }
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
	if (!process.env.BATCH_MEASURE) for (const visit of Object.values(wide)) assert((visit['GET /api/v1/things'] || 0) <= 12, `${visit['GET /api/v1/things']} single Thing reads for ${COMPONENTS} Components`);
	console.log('ok');
} finally { await browser.close(); }
