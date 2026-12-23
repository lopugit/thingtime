import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { refreshThingMetadata } from '../components/Things/thingMetadataClient';
import { createThingStorageClient } from '../components/Things/thingStorageClient';
import { useApi } from './useApi';
import { useAsyncFetcher } from './useAsyncFetcher';

// The desktop app serves the page from a local address and forwards /api to the
// selected server, which refuses a request that names any other server.
const page = 'http://127.0.0.1:53171';
const selected = 'https://thingtime.com';

async function onDesktop(action: () => Promise<void>, info = { contentOrigin: page, apiOrigin: selected as string | null }) {
	const before = { window: Object.getOwnPropertyDescriptor(globalThis, 'window'), fetch: globalThis.fetch };
	const named: (string | null)[] = [];
	const window = Object.assign(new EventTarget(), { location: { origin: page, href: `${page}/things` }, thingtimeDesktop: { getInfo: async () => info } });
	Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
	globalThis.fetch = async (_url, init) => {
		const name = new Headers(init?.headers).get('X-Thingtime-Expected-Api-Origin');
		named.push(name);
		if (name !== selected) return Response.json({ ok: false, code: 'API_ORIGIN_CHANGED', error: 'The selected sync server changed.' }, { status: 409 });
		return Response.json({ ok: true, reached: true }, { headers: { 'x-thingtime-api-fallback': selected } });
	};
	try {
		await action();
	} finally {
		globalThis.fetch = before.fetch;
		if (before.window) Object.defineProperty(globalThis, 'window', before.window);
		else delete (globalThis as { window?: unknown }).window;
	}
	return named;
}

function hook<T>(use: () => T): T {
	let value: T;
	const Probe = () => {
		value = use();
		return null;
	};
	renderToString(createElement(RouterProvider, { router: createMemoryRouter([{ path: '/', Component: Probe }]) }));
	return value!;
}

test('a write that names the desktop page reaches the selected server', async () => {
	const named = await onDesktop(async () => {
		const result = await hook(useAsyncFetcher).submit({}, { action: '/api/v1/things/pins', expectedApiOrigin: page, expectedDataPlane: null });
		assert.equal(result.reached, true);
	});
	assert.deepEqual(named, [selected]);
});

test('a read that names the desktop page reaches the selected server', async () => {
	const named = await onDesktop(async () => {
		const options = { signal: undefined, expectedApiOrigin: page };
		const result = await hook(useApi).v1.settings.lopuPrompt(options);
		assert.equal(result.reached, true);
	});
	assert.deepEqual(named, [selected]);
});

test('storage settings and metadata reach the selected server', async () => {
	const signal = new AbortController().signal;
	const guards = { signal, assertCurrent: () => {}, onIdentityChange: () => {} };
	const requireCapability = async () => {};
	const named = await onDesktop(async () => {
		// The stub's reply is not a policy or a measurement, so each client gets
		// past the server check and refuses the body.
		const storage = createThingStorageClient({ origin: page, ownerId: 'owner', dataPlane: 'home' }, guards, { fetch, requireCapability });
		await assert.rejects(storage.read('thing'), /did not match this Thing/);
		await assert.rejects(
			refreshThingMetadata({ id: 'thing', linkKey: '', origin: page, plane: 'home' }, { ...guards, canPersist: false, onMeasured: () => {} }, { fetch, requireCapability }),
			/did not match the requested Thing/
		);
	});
	assert.deepEqual(named, [selected, selected]);
});

test('a request that names a different server is still refused', async () => {
	const other = 'https://other.example';
	const named = await onDesktop(async () => {
		await assert.rejects(hook(useAsyncFetcher).submit({}, { action: '/api/v1/things/pins', expectedApiOrigin: other, expectedDataPlane: null }));
	});
	assert.deepEqual(named, [other]);
});

test('the page keeps its own name when the desktop app cannot verify a server', async () => {
	const named = await onDesktop(
		async () => {
			await assert.rejects(hook(useAsyncFetcher).submit({}, { action: '/api/v1/things/pins', expectedApiOrigin: page, expectedDataPlane: null }));
		},
		{ contentOrigin: 'http://127.0.0.1:1', apiOrigin: selected }
	);
	assert.deepEqual(named, [page]);
});
