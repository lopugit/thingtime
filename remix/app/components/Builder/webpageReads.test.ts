import assert from 'node:assert/strict';
import { test } from 'node:test';

import { THINGTIME_CAPABILITY_MANIFEST_PATH } from '~/api/utils/capabilities/capabilityContract';
import { accountSettingsDocumentAdapter } from '../Settings/settingsDocument.client';
import { settingsPageKey } from '../Settings/settingsDocument';
import { loadWebpageClient } from './useWebpage';
import { askWebpagesAhead, readWebpageTogether, type WebpageReader } from './webpageReads';

const ada: WebpageReader = { viewerId: 'ada', dataPlane: 'home' }, ben: WebpageReader = { viewerId: 'ben', dataPlane: 'home' };
type Call = { query: string; actor: string | null; plane: string | null; signal: AbortSignal };
type Server = { version?: string; session?: () => string; page?: (id: string) => { status: number; body: any }; before?: (call: Call) => Promise<unknown> | void };

const found = (id: string, owner: string) => ({ status: 200, body: { ok: true, page: { id: `page-${id}`, updatedAt: '2026-12-25T00:00:00.000Z', author: { id: owner }, crystal: { name: id, pageKey: id, blocks: [] } }, source: 'user', components: [], refs: {} } });
const missing = { status: 404, body: { ok: false, error: 'Webpage not found' } };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let origins = 0;
/** A server with the two forms of the read. Each has its own origin, because the
 * capability manifest of an origin is remembered. */
const withServer = async (server: Server, run: (calls: Call[], origin: string) => Promise<void>) => {
	const origin = `https://reads-${++origins}.example`, calls: Call[] = [], session = server.session ?? (() => 'ada'), page = server.page ?? ((id: string) => found(id, session()));
	const before = { fetch: globalThis.fetch, window: Object.getOwnPropertyDescriptor(globalThis, 'window') };
	Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { location: { origin } }) });
	globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
		if (String(input).endsWith(THINGTIME_CAPABILITY_MANIFEST_PATH))
			return Response.json({ schemaVersion: 1, origin, features: { 'api.webpages-resolve': { version: server.version ?? '1.46.0' }, 'api.actions-run': { version: '1.99.0' }, 'api.mongodb-endpoint': { version: '1.99.0' } } });
		const url = new URL(String(input), origin), headers = new Headers(init.headers);
		const call = { query: decodeURIComponent(url.search.slice(1)), actor: headers.get('X-Thingtime-Expected-Actor'), plane: headers.get('X-Thingtime-Expected-Data-Plane'), signal: init.signal! };
		calls.push(call);
		const stopped = new Promise<never>((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
		stopped.catch(() => undefined);
		await Promise.race([server.before?.(call), stopped]);
		if (call.actor && call.actor !== session()) return Response.json({ ok: false, error: 'The active account changed. Run the action again.' }, { status: 409 });
		const ids = url.searchParams.get('ids');
		if (ids !== null) return Response.json({ ok: true, pages: ids.split(',').map((id) => ({ id, ...page(id) })) });
		const { status, body } = page(url.searchParams.get('id')!);
		return Response.json(body, { status });
	}) as typeof fetch;
	try {
		await run(calls, origin);
	} finally {
		globalThis.fetch = before.fetch;
		if (before.window) Object.defineProperty(globalThis, 'window', before.window);
		else Reflect.deleteProperty(globalThis, 'window');
	}
};
const load = (id: string, reader: WebpageReader, signal?: AbortSignal, ahead = false) => loadWebpageClient({ kind: 'id', id }, signal, { ...reader, ahead });

test('reads of one moment go out in one request, equal ones once', () => withServer({ page: (id) => id === 'gone' ? missing : id === 'broken' ? { status: 500, body: { ok: false } } : found(id, 'ada') }, async (calls) => {
	const [a, again, gone, broken] = await Promise.all([load('a', ada), load('a', ada), load('gone', ada), load('broken', ada)]);
	assert.deepEqual(calls.map(({ query, actor, plane }) => [query, actor, plane]), [['ids=a,gone,broken', 'ada', 'home']]);
	assert.equal(a.status === 'ready' && a.data.page?.id, 'page-a');
	assert.deepEqual(again, a);
	// One entry that is missing or failed is the answer of its own page only.
	assert.deepEqual([gone, broken], [{ status: 'missing' }, { status: 'error' }]);
}));

test('one page alone keeps the single form', () => withServer({}, async (calls) => {
	assert.equal((await load('a', ada)).status, 'ready');
	assert.deepEqual(calls.map(({ query }) => query), ['id=a']);
}));

test('a page that a person opened neither waits for the shell nor holds it', () => withServer({}, async (calls) => {
	await Promise.all([load('a', ada), load('b', ada), loadWebpageClient({ kind: 'id', id: 'opened' })]);
	assert.deepEqual(calls.map(({ query }) => query).sort(), ['id=opened', 'ids=a,b']);
}));

test('a read never joins a request that has already left', async () => {
	let release = () => {};
	const held = new Promise<void>((resolve) => { release = resolve; });
	await withServer({ before: () => held }, async (calls) => {
		const early = Promise.all([load('a', ada), load('b', ada)]);
		await wait(20);
		// A save happened here: this read must see it.
		const late = load('a', ada);
		await wait(20);
		assert.deepEqual(calls.map(({ query }) => query), ['ids=a,b', 'id=a']);
		release();
		assert.deepEqual([...await early, await late].map(({ status }) => status), ['ready', 'ready', 'ready']);
	});
});

test('one caller that leaves does not end the read of the others', async () => {
	let release = () => {};
	const held = new Promise<void>((resolve) => { release = resolve; });
	await withServer({ before: () => held }, async (calls) => {
		const early = new AbortController(), late = new AbortController();
		const left = readWebpageTogether('dropped', ada, { signal: early.signal }), leaves = readWebpageTogether('a', ada, { signal: late.signal });
		const stays = readWebpageTogether('a', ada), other = readWebpageTogether('b', ada);
		early.abort();
		await assert.rejects(left, { name: 'AbortError' });
		await wait(20);
		late.abort();
		await assert.rejects(leaves, { name: 'AbortError' });
		// What nobody waited for any more did not go out.
		assert.deepEqual(calls.map(({ query, signal }) => [query, signal.aborted]), [['ids=a,b', false]]);
		release();
		assert.deepEqual([(await stays).status, (await other).status], [200, 200]);
	});
});

test('the request ends when every caller left, and a new read starts again', () => withServer({ before: (call) => call.query === 'ids=a,b' ? new Promise(() => {}) : undefined }, async (calls) => {
	const leaving = new AbortController();
	const all = Promise.allSettled([readWebpageTogether('a', ada, { signal: leaving.signal }), readWebpageTogether('b', ada, { signal: leaving.signal })]);
	await wait(20);
	leaving.abort();
	assert.deepEqual((await all).map(({ status }) => status), ['rejected', 'rejected']);
	assert.equal(calls[0].signal.aborted, true);
	// A mount, an unmount and a mount in one moment (React StrictMode).
	const first = new AbortController(), cancelled = readWebpageTogether('a', ada, { signal: first.signal });
	first.abort();
	const second = readWebpageTogether('a', ada);
	await assert.rejects(cancelled);
	assert.equal((await second).status, 200);
	await assert.rejects(readWebpageTogether('a', ada, { signal: AbortSignal.abort() }));
}));

test('a request that fails or is refused is the answer of each page in it', async () => {
	await withServer({ before: () => Promise.reject(new Error('offline')) }, async () => {
		assert.deepEqual(await Promise.all([load('a', ada), load('b', ada)]), [{ status: 'error' }, { status: 'error' }]);
	});
	await withServer({ page: () => ({ status: 200, body: null }) }, async () => {
		assert.deepEqual(await Promise.all([load('a', ada), load('b', ada)]), [{ status: 'error' }, { status: 'error' }]);
	});
});

test('a server from before 1.46.0 gets single reads', () => withServer({ version: '1.45.0', page: (id) => id === 'gone' ? missing : found(id, 'ada') }, async (calls) => {
	const answers = await Promise.all([load('a', ada), load('a', ada), load('gone', ada)]);
	assert.deepEqual(answers.map(({ status }) => status), ['ready', 'ready', 'missing']);
	assert.deepEqual(calls.map(({ query }) => query), ['id=a', 'id=gone']);
}));

test('two viewers or two databases never share a request or an answer', async () => {
	let session = 'ada';
	await withServer({ session: () => session }, async (calls) => {
		// Another tab changes the account after Ada's page asked and before the server answers.
		const asked = Promise.all([load('a', ada), load('b', ada)]);
		session = 'ben';
		const next = Promise.all([load('a', ben), load('b', ben), load('a', { ...ben, dataPlane: 'custom-1' })]);
		assert.deepEqual(await asked, [{ status: 'error' }, { status: 'error' }]);
		for (const answer of await next) assert.equal(answer.status === 'ready' && answer.data.page?.author?.id, 'ben');
		assert.deepEqual(calls.map(({ query, actor, plane }) => [query, actor, plane]), [['ids=a,b', 'ada', 'home'], ['ids=a,b', 'ben', 'home'], ['id=a', 'ben', 'custom-1']]);
	});
});

test('more pages than one address carries go in several requests', () => withServer({}, async (calls) => {
	const answers = await Promise.all(Array.from({ length: 120 }, (_, index) => readWebpageTogether(`p${index}`, ada)));
	assert.deepEqual(calls.map(({ query }) => query.split(',').length), [50, 50, 20]);
	assert.deepEqual(answers.map(({ body }) => body.page.id), Array.from({ length: 120 }, (_, index) => `page-p${index}`));
}));

test('the shell of a page load is one request, also for hosts that arrive later', () => withServer({ page: (id) => id === 'thingtime-app' ? found(id, 'ada') : missing }, async (calls, origin) => {
	const menu = 'custom-drawer-menu', scope = { origin, ownerId: 'ada', dataPlane: 'home', documentKey: menu };
	const pages = ['thingtime-app', 'thingtime-nav-halo', 'thingtime-drawer', settingsPageKey(menu)];
	const menus = () => Promise.all([1, 2, 3].map(() => accountSettingsDocumentAdapter(scope).load(new AbortController().signal, true)));
	askWebpagesAhead(pages, ada);
	askWebpagesAhead(pages, ada);
	assert.equal((await load(pages[0], ada, undefined, true)).status, 'ready');
	await wait(20);
	assert.deepEqual(await Promise.all([load(pages[1], ada, undefined, true), load(pages[2], ada, undefined, true)]), [{ status: 'missing' }, { status: 'missing' }]);
	assert.deepEqual(await menus(), [null, null, null]);
	assert.deepEqual(calls.map(({ query }) => query), [`ids=${pages.join(',')}`]);
	// Focus: every host reads again, in one request.
	await Promise.all(pages.slice(0, 3).map((id) => load(id, ada)));
	// After a save nothing answers from before it.
	window.dispatchEvent(new Event('thingtime:settings-document-saved'));
	await menus();
	assert.deepEqual(calls.slice(1).map(({ query }) => query), [`ids=${pages.slice(0, 3).join(',')}`, `id=${pages[3]}`]);
	// Another viewer never takes what was asked ahead.
	assert.equal((await load(pages[0], ben, undefined, true)).status, 'error');
}));
