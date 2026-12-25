import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { DrawnContent, useDrawn, type DrawnRun } from '~/components/Actions/drawn';
import { listWebpageDrafts } from '~/components/Lopu/lopuBuildBridge';
import { THINGTIME_CAPABILITY_MANIFEST_PATH } from '~/api/utils/capabilities/capabilityContract';
import { useWebpageDraft, type UseWebpageDraft } from './useWebpage';
import type { WebpageBlock } from './webpageBlocks';

// The real draft hook and DrawnContent, drawn into no document: these parts render nothing.
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`;
const block = (id: string): WebpageBlock => ({ id, type: 'element', tag: 'p', text: id }) as WebpageBlock;
const needed = ['api.webpages-resolve', 'api.things', 'api.things-update', 'api.actions-run'];

const open = async (work: (page: {
	draft: () => UseWebpageDraft; run: (press?: boolean) => Promise<any>; bridge: () => any; until: (check: () => boolean) => Promise<void>;
	runs: any[]; saves: any[]; urls: string[]; loads: () => number; stored: { day: number; blocks: WebpageBlock[]; waits: boolean };
}) => Promise<void>, source = 'user', shown?: Record<string, unknown>) => {
	const stored = { day: 1, blocks: [block('saved')], waits: false }, runs: any[] = [], saves: any[] = [], urls: string[] = [];
	const page = () => ({ id: 'page', updatedAt: at(stored.day), author: { id: 'owner' }, acl: ['tt:user'], crystal: { name: 'Page', blocks: stored.blocks } });
	const statement = () => ({ page: stored.waits ? null : `statement ${stored.day}` });
	const answer = (url: string, init?: RequestInit) => {
		const { pathname } = new URL(url, 'https://test.example'), body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
		if (pathname === THINGTIME_CAPABILITY_MANIFEST_PATH) return { schemaVersion: 1, origin: 'https://test.example', features: Object.fromEntries(needed.map((name) => [name, { version: '1.999.0' }])) };
		if (pathname === '/api/v1/webpages/resolve') return { ok: true, page: page(), source, components: [], refs: {}, drawn: { root: 'page', documents: statement() } };
		if (pathname === '/api/v1/actions/run') {
			runs.push(body);
			if (stored.waits) return { ok: false, error: 'It waits.', reason: 'review_needed', review: { path: '/thing/page', documents: ['page'] } };
			return { ok: true, status: 'success', result: 'ran' };
		}
		if (pathname === '/api/v1/things' && init?.method) saves.push(body);
		if (pathname === '/api/v1/things' && init?.method === 'PATCH') { stored.day += 1; stored.waits ||= !!body.needsReview; stored.blocks = body.crystal.blocks; return { ok: true, thing: page(), drawn: { documents: statement() } }; }
		if (pathname === '/api/v1/things' && init?.method === 'POST') return { ok: true, thing: { ...page(), id: 'copy', crystal: body.crystal } };
		return { ok: true };
	};
	const element = (): any => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', addEventListener() {}, removeEventListener() {}, textContent: '' });
	const document: any = Object.assign(new EventTarget(), { nodeType: 9, visibilityState: 'visible', documentElement: { style: {} }, cookie: '' });
	const root = Object.assign(element(), { ownerDocument: document });
	const window: any = Object.assign(new EventTarget(), { document, location: new URL('https://test.example/p'), navigator: globalThis.navigator, event: undefined, HTMLIFrameElement: class {} });
	const names = ['window', 'document', 'fetch'] as const, before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
	const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
	set('window', window); set('document', document);
	set('fetch', async (url: string, init?: RequestInit) => { urls.push(String(url)); const body: any = answer(String(url), init); return Response.json(body, { status: body.reason ? 409 : 200 }); });
	const { createRoot } = await import('react-dom/client');
	let draft!: UseWebpageDraft, run!: DrawnRun, loads = 0;
	const target = { kind: 'id', id: 'page' } as const;
	const Inside = () => { run = useDrawn().run; return null; };
	const Page = () => {
		draft = useWebpageDraft(target, { editable: true });
		return React.createElement(DrawnContent, { root: 'page', ...(shown ?? { documents: draft.drawn, needsSave: draft.needsSave, refresh: draft.refresh }), reload: () => { loads += 1; }, notice: 'slot', children: React.createElement(Inside) } as any);
	};
	const router = createMemoryRouter([{ id: 'root', path: '/', loader: () => ({ user: null }), HydrateFallback: () => null, element: React.createElement(Page) }]);
	const mounted = createRoot(root);
	const until = async (check: () => boolean) => {
		for (let tries = 0; tries < 200; tries += 1) { if (check()) return; await new Promise((done) => setTimeout(done, 5)); }
		assert.fail(`did not happen: ${check}`);
	};
	try {
		mounted.render(React.createElement(RouterProvider, { router }));
		await until(() => !!draft?.resolved && !!run && !draft.loading);
		await work({ draft: () => draft, run: (press = true) => run({ action: 'go', inputs: {}, page: 'page', press }), bridge: () => listWebpageDrafts()[0], until, runs, saves, urls, loads: () => loads, stored });
	} finally {
		mounted.unmount();
		await new Promise((done) => setTimeout(done, 20));
		names.forEach((name, index) => before[index] ? Object.defineProperty(globalThis, name, before[index]!) : Reflect.deleteProperty(globalThis, name));
	}
};
const NOT_SAVED = /Save this one, then try again/, WAITS = /^Error: This did not run\. It waits for your review\.$/;

test('content that Lopu put into the open page runs after it is saved and approved', () => open(async ({ draft, run, bridge, until, runs, saves, loads, stored }) => {
	await run();
	assert.deepEqual(runs.pop().drawn, { root: 'page', documents: { page: 'statement 1' } });
	bridge().setBlocks([block('added')]);
	await until(() => draft().blocks[0].id === 'added');
	for (const press of [true, false]) await assert.rejects(run(press), NOT_SAVED);
	assert.equal(runs.length, 0, 'no request for a press or for a source');
	// What the person writes over it does not end that.
	draft().setBlocks([...draft().blocks, block('mine')]);
	await until(() => draft().blocks.length === 2);
	await assert.rejects(run(), NOT_SAVED);
	const loaded = loads();
	assert.equal((await draft().save()).ok, true);
	await until(() => loads() > loaded);
	assert.equal(saves.at(-1).needsReview, true);
	await assert.rejects(run(), WAITS);
	assert.deepEqual(runs.pop().drawn.documents, { page: null });
	// The person's next save says nothing more: the server keeps it waiting.
	draft().setBlocks([...draft().blocks, block('more')]);
	await until(() => draft().dirty);
	assert.equal((await draft().save()).ok, true);
	assert.equal('needsReview' in saves.at(-1), false);
	await assert.rejects(run(), WAITS);
	runs.length = 0;
	stored.waits = false;
	draft().refresh();
	await until(() => draft().drawn?.page === 'statement 3');
	await run();
	assert.deepEqual(runs.pop().drawn.documents, { page: 'statement 3' });
}));

test("the person's own edit runs as before", () => open(async ({ draft, run, until, runs, saves }) => {
	draft().setBlocks([block('mine')]);
	await until(() => draft().dirty);
	await run();
	assert.equal((await draft().save()).ok, true);
	assert.equal('needsReview' in saves[0], false);
	await until(() => draft().drawn?.page === 'statement 2');
	await run();
	assert.equal(runs.length, 2);
}));

test('a new read ends it only when the draft takes what was read', () => open(async ({ draft, run, bridge, until, runs, stored }) => {
	bridge().setBlocks([block('added')]);
	await until(() => draft().dirty);
	const reads = draft().landedReads!;
	draft().refresh();
	await until(() => draft().landedReads! > reads);
	assert.equal(draft().blocks[0].id, 'added');
	await assert.rejects(run(), NOT_SAVED);
	stored.day = 5;
	draft().discardDraft();
	await until(() => draft().resolved?.page?.updatedAt === at(5));
	await run();
	assert.deepEqual(runs.map(({ drawn }) => drawn.documents), [{ page: 'statement 5' }]);
}));

test('a recovered draft runs after it is saved and approved', () => open(async ({ draft, run, until, runs, saves, stored }) => {
	// No account here, so the history refuses after the draft is on screen.
	await draft().history!.recover({ id: 'event', after: { adapter: 'webpage-draft', value: { baseUpdatedAt: at(1), crystal: { blocks: [block('recovered')] } } } } as any).catch(() => {});
	await until(() => draft().blocks[0].id === 'recovered');
	await assert.rejects(run(), NOT_SAVED);
	assert.equal(runs.length, 0);
	assert.equal((await draft().save()).ok, true);
	await until(() => draft().resolved?.page?.updatedAt === at(2));
	assert.equal(saves[0].needsReview, true);
	await assert.rejects(run(), WAITS);
	stored.waits = false;
	draft().refresh();
	await until(() => draft().drawn?.page === 'statement 2');
	await run();
	assert.deepEqual(runs.map(({ drawn }) => drawn.documents), [{ page: null }, { page: 'statement 2' }]);
}));

test('what Lopu saved itself is asked about by the server', () => open(async ({ draft, run, bridge, until, runs }) => {
	bridge().setBlocks([block('added')]);
	await until(() => draft().dirty);
	bridge().markSaved({ id: 'page', updatedAt: at(3), crystal: { name: 'Page', blocks: [block('added')] } });
	await until(() => !draft().dirty);
	await run();
	assert.deepEqual(runs.pop().drawn.documents, { page: null });
}));

test('a copy that the first save makes runs once the copy itself is open', () => open(async ({ draft, run, bridge, until, runs, saves }) => {
	bridge().setBlocks([block('added')]);
	await until(() => draft().dirty);
	assert.equal((await draft().save()).id, 'copy');
	assert.equal(saves[0].needsReview, true);
	await until(() => !draft().dirty);
	await assert.rejects(run(), NOT_SAVED);
	assert.equal(runs.length, 0);
}, 'system'));

test("a page that Thingtime's own code draws says so to no server", () => open(async ({ run, runs, urls }) => {
	await run();
	assert.equal(runs.length, 1);
	assert.deepEqual(Object.keys(runs[0]).sort(), ['action', 'drawn', 'execution', 'executionVersion', 'inputs', 'page', 'source']);
	assert.deepEqual(runs[0].drawn, { root: 'page', documents: { page: 'statement 1' } });
	assert.equal(urls.some((url) => /[?&]code=/.test(url)), false);
}, 'system', { code: true }));

test('a press that waits says the same on the page and in a dialog of the page', () => open(async ({ run, runs, stored }) => {
	stored.waits = true;
	await assert.rejects(run(), WAITS);
	(globalThis as any).document.querySelectorAll = (selector: string) => selector === 'dialog:modal' ? [{}] : [];
	await assert.rejects(run(), WAITS);
	assert.equal(runs.length, 2);
}));
