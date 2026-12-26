import assert from 'node:assert/strict';
import { test } from 'node:test';

import { adoptsRefresh, COMPONENT_CONFLICT_MESSAGE, componentWrites, componentWritesWithAdditions, hasPendingEdits, isOpenPageById, loadWebpageClient, mergeSavedWebpage, pageNeedsSave, requireAppPageRuntime, resolveWebpageClient, saveComponentEdit, withComponentFence, type ResolvedWebpage } from './useWebpage';
import { readFileSync } from 'node:fs';
import { APP_LAYOUT_PAGE_KEY } from '~/schemas/thingtimeApp/appLayout';
import { MAX_WEBPAGE_ROUTE_CHARS } from '~/schemas/registry';
import { THINGTIME_CAPABILITY_MANIFEST_PATH } from '~/api/utils/capabilities/capabilityContract';
import { capabilitySatisfies } from '~/api/utils/capabilities/capabilityContract';
import { APP_PAGE_RUNTIME_REQUIREMENTS } from '~/schemas/authoredControls';
import { BUILDER_SAVE_REQUIREMENTS } from './webpageBlocks';

test('Builder save negotiates the corrected empty-value write contracts', () => {
	for (const [feature, required] of Object.entries(BUILDER_SAVE_REQUIREMENTS)) {
		assert.equal(capabilitySatisfies(required, required), true, feature);
		assert.equal(capabilitySatisfies(required.replace(/1$/, '2'), required), true, feature);
		assert.equal(capabilitySatisfies(required.replace(/1$/, '0'), required), false, feature);
		assert.equal(capabilitySatisfies('2.0.0', required), false, feature);
		assert.equal(capabilitySatisfies(undefined, required), false, feature);
	}
});

// SiteBlocksHost resolves the site doc for EVERY route a signed-in viewer
// lands on, so resolveWebpageClient screens the path against the same bounds
// the server gate applies before spending a request. These assertions pin the
// two halves of that contract: paths the gate could never accept never leave
// the client, and paths it can accept still go out unchanged.

const withFetch = async <T,>(
	impl: (url: string) => Promise<Response>,
	run: () => Promise<T>
): Promise<{ result: T; calls: string[] }> => {
	const calls: string[] = [];
	const original = globalThis.fetch;
	const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
	Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'https://test.example' } } });
	globalThis.fetch = ((url: string) => {
		if (String(url) === THINGTIME_CAPABILITY_MANIFEST_PATH) {
			return Promise.resolve(Response.json({ schemaVersion: 1, origin: 'https://test.example', features: { 'api.webpages-resolve': { version: '1.13.0' } } }));
		}
		calls.push(String(url));
		return impl(String(url));
	}) as typeof globalThis.fetch;
	try {
		return { result: await run(), calls };
	} finally {
		globalThis.fetch = original;
		if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
		else Reflect.deleteProperty(globalThis, 'window');
	}
};

const okResponse = () => Promise.resolve(Response.json({ ok: true, page: null, source: null, components: [], refs: {} }));

test('saving an app page, map padding or a map tap needs a runtime that knows them', async () => {
	const map = (props: Record<string, unknown>) => [{ tag: 'div', children: [{ tag: 'tt-mapbox', props }] }];
	// The mocked origin has api.webpages-resolve 1.13.0.
	await withFetch(okResponse, async () => {
		const refused = /api\.webpages-resolve|newer|update/i;
		await assert.rejects(requireAppPageRuntime('app', []), refused);
		await assert.rejects(requireAppPageRuntime(null, map({ fitPadding: 0 })), refused);
		await assert.rejects(requireAppPageRuntime(undefined, [[], [{ componentId: 'c', edit: { render: map({ onMapClick: { op: 'set', key: 'a' } }) } }]]), refused);
		await requireAppPageRuntime(null, map({ zoom: 4 }));
	});
	assert.equal(capabilitySatisfies('1.33.0', APP_PAGE_RUNTIME_REQUIREMENTS['api.webpages-resolve']), false);
	assert.equal(capabilitySatisfies('1.34.0', APP_PAGE_RUNTIME_REQUIREMENTS['api.webpages-resolve']), true);
});

test('temporary resolve failures are retryable, not missing pages', async () => {
	for (const status of [408, 429, 500, 502, 503]) {
		const { result } = await withFetch(async () => new Response('', { status }), () => loadWebpageClient({ kind: 'id', id: 'shared' }));
		assert.deepEqual(result, { status: 'error' });
	}
	for (const impl of [async () => { throw new Error('offline'); }, async () => new Response('not json'), async () => Response.json({ ok: true }), async () => Response.json({ ok: false })]) {
		const { result } = await withFetch(impl, () => loadWebpageClient({ kind: 'id', id: 'shared' }));
		assert.deepEqual(result, { status: 'error' });
	}
	const { result } = await withFetch(okResponse, () => loadWebpageClient({ kind: 'id', id: 'shared' }));
	assert.equal(result.status, 'ready', 'a subsequent retry can recover');
});

test('missing or refused pages remain indistinguishable and optional site resolves stay nullable', async () => {
	for (const status of [400, 401, 403, 404]) {
		const { result } = await withFetch(async () => new Response('', { status }), () => loadWebpageClient({ kind: 'id', id: 'shared' }));
		assert.deepEqual(result, { status: 'missing' });
	}
	const { result } = await withFetch(async () => { throw new Error('offline'); }, () => resolveWebpageClient({ kind: 'path', path: '/status' }));
	assert.equal(result, null, 'SiteBlocksHost must retain its fallback rather than get an unhandled rejection');
});

test('paths the server route gate refuses never reach the network', async () => {
	// /post/<id> and the `*` thing-tree catch-all routinely carry uppercase,
	// dots and percent-escapes; WEBPAGE_ROUTE_PATTERN accepts none of them
	const refused = [
		'/post/AbC123',
		'/docs/api/Things/Get',
		'/u/SomeUser',
		'/thing/a.b',
		'/search%20me',
		'no-leading-slash',
		`/${'a'.repeat(MAX_WEBPAGE_ROUTE_CHARS + 1)}`
	];
	for (const path of refused) {
		const { result, calls } = await withFetch(okResponse, () => resolveWebpageClient({ kind: 'path', path }));
		assert.equal(result, null, `expected ${path} to resolve to null`);
		assert.deepEqual(calls, [], `expected ${path} to make no request`);
	}
});

test('paths the server route gate accepts still resolve over the network', async () => {
	for (const path of ['/', '/status', '/mongodb-status', '/apps/manage', '/docs/design-system', '/a_b/c-d']) {
		const { result, calls } = await withFetch(okResponse, () => resolveWebpageClient({ kind: 'path', path }));
		assert.ok(result, `expected ${path} to resolve`);
		assert.equal(calls.length, 1, `expected ${path} to make exactly one request`);
		assert.ok(calls[0].includes(`path=${encodeURIComponent(path)}`), `expected ${path} in the query`);
	}
});

test('id and global targets are never path-screened', async () => {
	const byId = await withFetch(okResponse, () => resolveWebpageClient({ kind: 'id', id: 'Mixed-Case-ShareId' }));
	assert.equal(byId.calls.length, 1);
	const global = await withFetch(okResponse, () => resolveWebpageClient({ kind: 'global' }));
	assert.equal(global.calls.length, 1);
	assert.ok(global.calls[0].includes('global=1'));
});

test('a standalone page forwards its hidden-link bearer key', async () => {
	const { calls } = await withFetch(okResponse, () =>
		resolveWebpageClient({ kind: 'id', id: 'hidden-page', key: 'secret key' })
	);
	assert.equal(calls.length, 1);
	assert.ok(calls[0].includes('id=hidden-page'));
	assert.ok(calls[0].includes('key=secret%20key'));
});

test('saved webpages adopt and clear owner-only hidden-link keys with their ACL', () => {
	const initial: ResolvedWebpage = {
		page: {
			id: 'page-1',
			crystal: { name: 'Shared page', siteRoute: '/shared', blocks: [] },
			acl: ['tt:user', 'tt:hidden'],
			linkKey: 'old-key'
		},
		source: 'user' as const,
		componentsByRef: {}
	};
	const refreshed = mergeSavedWebpage(initial, {
		id: 'page-1',
		crystal: initial.page?.crystal as unknown as Record<string, unknown>,
		acl: ['tt:user', 'tt:hidden'],
		linkKey: 'fresh-key'
	});
	assert.equal(refreshed?.page?.linkKey, 'fresh-key');

	const publicPage = mergeSavedWebpage(refreshed, {
		id: 'page-1',
		crystal: initial.page?.crystal as unknown as Record<string, unknown>,
		acl: ['tt:user', 'tt:all']
	});
	assert.equal(publicPage?.page?.linkKey, undefined);
});


test('saved projection carries the server execution hold and releases it only on an explicit false', () => {
 const before = { page: { id: 'restored-page', crystal: { blocks: [] }, executionHeld: true }, source: 'user', componentsByRef: {} } as ResolvedWebpage;
 assert.equal(mergeSavedWebpage(before, { id: 'restored-page', crystal: { blocks: [] } })?.page?.executionHeld, true);
 assert.equal(mergeSavedWebpage(before, { id: 'restored-page', crystal: { blocks: [] }, executionHeld: false })?.page?.executionHeld, false);
});

test('a Component-only save still writes a renamed page, a new audience and a repaired layout', () => {
	const page = { crystal: { name: 'Home', blocks: [] } as any, acl: ['tt:owner'] };
	assert.equal(pageNeedsSave(page), false);
	assert.equal(pageNeedsSave(page, { name: 'Home', acl: ['tt:owner'] }), false);
	assert.equal(pageNeedsSave(page, { name: 'New name' }), true);
	assert.equal(pageNeedsSave(page, { acl: ['tt:public'] }), true);
	assert.equal(pageNeedsSave(page, { viewport: null }), false);
	assert.equal(pageNeedsSave(page, { viewport: 'app' }), true);
	const appPage = { ...page, crystal: { ...page.crystal, viewport: 'app' as const } };
	assert.equal(pageNeedsSave(appPage, { name: 'Home' }), false);
	assert.equal(pageNeedsSave(appPage, { viewport: 'app' }), false);
	assert.equal(pageNeedsSave(appPage, { viewport: null }), true);
	assert.equal(pageNeedsSave({ ...page, crystal: { ...page.crystal, pageKey: APP_LAYOUT_PAGE_KEY } }), true);
});

test('a refused or failed Component write comes back as a result, never a rejection', async () => {
	const bodies: unknown[] = [];
	const saved = await saveComponentEdit(async (body) => { bodies.push(body); return { ok: true, thing: { updatedAt: 'b' } }; }, 'c1', { render: { tag: 'p' } }, 'a');
	assert.deepEqual(saved, { ok: true, thing: { updatedAt: 'b' } });
	assert.deepEqual(bodies[0], { id: 'c1', crystal: { render: { tag: 'p' } }, expectedUpdatedAt: 'a' });
	// an arguments edit writes only the arguments
	await saveComponentEdit(async (body) => { bodies.push(body); return { ok: true }; }, 'c1', { args: [{ name: 'person' }] });
	assert.deepEqual(bodies[1], { id: 'c1', crystal: { args: [{ name: 'person' }] } });
	assert.deepEqual(await saveComponentEdit(async () => ({ ok: false, error: 'Changed elsewhere' }), 'c1', {}), { ok: false, error: 'Component not saved: Changed elsewhere' });
	assert.deepEqual(await saveComponentEdit(async () => { throw new Error('Failed to fetch'); }, 'c1', {}), { ok: false, error: 'Component not saved: Failed to fetch' });
	assert.deepEqual(await saveComponentEdit(async () => Promise.reject({ error: 'Forbidden' }), 'c1', {}), { ok: false, error: 'Component not saved: Forbidden' });
});

test('pending Component edits keep a background refresh from adopting a newer save fence', () => {
	assert.equal(hasPendingEdits(false, {}), false);
	assert.equal(hasPendingEdits(true, {}), true);
	assert.equal(hasPendingEdits(false, { c1: { tag: 'p' } }), true);
});

test('a Component edit is fenced on the version it started from', async () => {
	// first edit: the stored version is the fence
	let fences = withComponentFence({}, 'c1', '2026-12-01T00:00:00.000Z');
	// a newer copy arrives (addComponent after another writer) and the user types again
	fences = withComponentFence(fences, 'c1', '2026-12-02T00:00:00.000Z');
	assert.deepEqual(fences, { c1: '2026-12-01T00:00:00.000Z' });
	// a Component with no stored version keeps "no fence", it does not pick one up later
	assert.deepEqual(withComponentFence(withComponentFence({}, 'c2', undefined), 'c2', '2026-12-02T00:00:00.000Z'), { c2: undefined });

	const writes = componentWrites({ c1: { render: { tag: 'p' } } }, fences);
	assert.deepEqual(writes, [{ componentId: 'c1', edit: { render: { tag: 'p' } }, expectedUpdatedAt: '2026-12-01T00:00:00.000Z' }]);
	// the write carries the old fence, so the server answers 409 instead of overwriting
	const sent: any[] = [];
	const result = await saveComponentEdit(async (body) => { sent.push(body); return { ok: false, error: 'This Thing changed since you opened it.' }; }, writes[0].componentId, writes[0].edit, writes[0].expectedUpdatedAt);
	assert.equal(sent[0].expectedUpdatedAt, '2026-12-01T00:00:00.000Z');
	assert.deepEqual(result, { ok: false, error: 'Component not saved: This Thing changed since you opened it.' });
});

test('a conflict on a Component save says what happened and how to get out', async () => {
	const expected = { ok: false, error: COMPONENT_CONFLICT_MESSAGE };
	assert.match(COMPONENT_CONFLICT_MESSAGE, /changed somewhere else/);
	assert.match(COMPONENT_CONFLICT_MESSAGE, /Discard/);
	assert.deepEqual(await saveComponentEdit(async () => ({ ok: false, status: 409, error: 'Thing changed after the preview' }), 'c1', {}, 'x'), expected);
	assert.deepEqual(await saveComponentEdit(async () => { throw Object.assign(new Error('Thing changed after the preview'), { status: 409 }); }, 'c1', {}, 'x'), expected);
});

test('a refresh replaces the draft only when no page or Component edit is pending', () => {
	const idle = { hasPage: true, targetChanged: false, dirty: false, componentEdits: {} };
	assert.equal(adoptsRefresh(idle), true);
	assert.equal(adoptsRefresh({ ...idle, dirty: true }), false);
	assert.equal(adoptsRefresh({ ...idle, componentEdits: { c1: {} } }), false);
	// another page, or no page at all, always replaces
	assert.equal(adoptsRefresh({ ...idle, componentEdits: { c1: {} }, targetChanged: true }), true);
	assert.equal(adoptsRefresh({ ...idle, dirty: true, hasPage: false }), true);
});

// The helpers above only matter where the hook and the editors call them.
// These pin the call sites, so removing one fails here.
test('save, refresh and both editors go through the tested helpers', () => {
	const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
	const hook = read('./useWebpage.ts');
	const save = hook.slice(hook.indexOf('const save = React.useCallback'), hook.indexOf('const resetToDefault'));
	assert.match(save, /componentWritesWithAdditions\(componentEditsRef\.current, componentFencesRef\.current, additionsRef\.current\.renders, componentsRef\.current, viewerIdRef\.current\)/);
	assert.match(hook, /\.\.\.componentWrites\(edits, fences\),/);
	assert.match(save, /saveComponentEdit\([^;]*expectedUpdatedAt\)/);
	assert.match(save, /if \(!resp\.ok\) return resp;/);
	assert.match(save, /if \(!dirtyRef\.current && current\?\.source === 'user' && page && !pageNeedsSave\(page, options\)/);
	assert.doesNotMatch(save, /stored\?\.updatedAt\);/);
	assert.match(hook, /if \(adoptsRefresh\(\{ hasPage: !!data\?\.page, targetChanged, dirty: dirtyRef\.current, componentEdits: componentEditsRef\.current \}\)\) \{\s*setResolved\(data\);/);
	assert.match(hook, /componentFencesRef\.current = withComponentFence\(componentFencesRef\.current, componentId, stored\?\.updatedAt\);/);
	assert.match(hook, /dirty: hasPendingEdits\(dirty, componentEdits\)/);
	assert.match(hook.slice(hook.indexOf('const resetToDefault'), hook.indexOf('const discardDraft')), /clearComponentEdits\(\);/);
	assert.match(hook, /addEventListener\('beforeunload', warn\)/);
	assert.match(read('./BuilderDrawer.tsx'), /editable = !!draft\.editComponentRender && canEditComponent\(component, user\?\.id\)/);
	assert.match(read('./SeamlessPageEditor.tsx'), /latest\.editComponentRender && canEditComponent\(component, userRef\.current\?\.id\)/);
	assert.doesNotMatch(read('./BuilderDrawer.tsx') + read('./SeamlessPageEditor.tsx'), /!ownerId \|\|/);
});

test('a page that is open stays when its name goes away and it is read by its id', () => {
	const scope = (target: object | null, user: string | null = 'ada') => JSON.stringify([target ? JSON.stringify(target) : null, user, 'home']);
	const named = scope({ kind: 'id', id: 'ada/planner' });
	assert.equal(isOpenPageById(named, scope({ kind: 'id', id: 'page-1' }), 'page-1'), true);
	assert.equal(isOpenPageById(named, scope({ kind: 'id', id: 'page-2' }), 'page-1'), false, 'another page');
	assert.equal(isOpenPageById(named, scope({ kind: 'id', id: 'page-1' }, 'eve'), 'page-1'), false, 'another viewer');
	assert.equal(isOpenPageById(named, scope({ kind: 'id', id: 'page-1', key: 'secret' }), 'page-1'), false, 'another link key');
	const keyed = scope({ kind: 'id', id: 'shared', key: 'secret' });
	assert.equal(isOpenPageById(keyed, scope({ kind: 'id', id: 'page-1' }), 'page-1'), false);
	assert.equal(isOpenPageById(keyed, scope({ kind: 'id', id: 'page-1' }), 'page-1', true), true, 'the copy made here needs no key');
	assert.equal(isOpenPageById(keyed, scope({ kind: 'id', id: 'page-1', key: 'other' }), 'page-1', true), false);
	assert.equal(isOpenPageById(named, scope(null), 'page-1'), false);
	assert.equal(isOpenPageById(named, scope({ kind: 'id', id: 'page-1' }), undefined), false, 'nothing is open yet');
});

test('the address of a named Thing changes without a router navigation', () => {
	const hook = readFileSync(new URL('../Sharing/useThingAddress.ts', import.meta.url), 'utf8');
	assert.doesNotMatch(hook, /useNavigate/, 'a navigation starts new page state and drops the setup result (test:url-name-address:browser)');
	assert.match(hook, /window\.history\.replaceState\(window\.history\.state,/);
});

test('Save writes what a newer build added to a Component the owner did not edit, fenced on the stored copy', () => {
	const stored = { 'ref-a': { id: 'c1', updatedAt: '2026-12-20T00:00:00.000Z', author: { id: 'ada' } }, 'ref-b': { id: 'c2', updatedAt: '2026-12-21T00:00:00.000Z', author: { id: 'ada' } }, gone: null };
	const added = { tag: 'div', children: ['with the addition'] };
	// Nothing added, nothing more to write.
	assert.deepEqual(componentWritesWithAdditions({ c2: { render: { tag: 'p' } } }, { c2: 'fence' }, {}, stored, 'ada'), componentWrites({ c2: { render: { tag: 'p' } } }, { c2: 'fence' }));
	// An addition alone is one write, and a copy that changed elsewhere is refused by its fence.
	assert.deepEqual(componentWritesWithAdditions({}, {}, { c1: added }, stored, 'ada'), [{ componentId: 'c1', edit: { render: added }, expectedUpdatedAt: '2026-12-20T00:00:00.000Z' }]);
	// The owner's edit was made on the Component as shown, so it is the one write for that Component.
	const edit = { render: { tag: 'div', children: ['edited'] } };
	assert.deepEqual(componentWritesWithAdditions({ c1: edit }, { c1: 'fence' }, { c1: added }, stored, 'ada'), [{ componentId: 'c1', edit, expectedUpdatedAt: 'fence' }]);
	// An edit to one Component and an addition to another are two writes.
	assert.deepEqual(
		componentWritesWithAdditions({ c2: edit }, { c2: 'fence' }, { c1: added }, stored, 'ada').map((write) => write.componentId),
		['c2', 'c1']
	);
	// Another author's Component is drawn with the addition but not written: the
	// server would refuse it and stop the whole Save. Signed out writes nothing either.
	const foreign = { ...stored, 'ref-a': { id: 'c1', updatedAt: '2026-12-20T00:00:00.000Z', author: { id: 'eve' } } };
	assert.deepEqual(componentWritesWithAdditions({}, {}, { c1: added }, foreign, 'ada'), []);
	assert.deepEqual(componentWritesWithAdditions({}, {}, { c1: added }, stored, null), []);
	// The viewer's own edit of another Component still saves beside a foreign addition.
	assert.deepEqual(componentWritesWithAdditions({ c2: edit }, { c2: 'fence' }, { c1: added }, foreign, 'ada'), [{ componentId: 'c2', edit, expectedUpdatedAt: 'fence' }]);
});
