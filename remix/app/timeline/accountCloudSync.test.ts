import assert from 'node:assert/strict';
import test from 'node:test';
import { setAccountCloudSync } from './accountCloudSync';

const local = 'http://127.0.0.1:53171';
const id = 'device:commander:abc';

/** Refuses a request that names any other server, as the desktop proxy does. */
function server(apiOrigin: string, forwarded: boolean) {
	let cloudSync = true;
	const calls: string[] = [];
	const headers: Record<string, string> = forwarded ? { 'x-thingtime-api-fallback': apiOrigin } : {};
	const fetch = async (_path: RequestInfo | URL, init?: RequestInit) => {
		calls.push(init?.method ?? 'GET');
		if (new Headers(init?.headers).get('X-Thingtime-Expected-Api-Origin') !== apiOrigin)
			return Response.json({ ok: false, code: 'API_ORIGIN_CHANGED', error: 'The selected sync server changed.' }, { status: 409 });
		if (init?.method === 'POST') cloudSync = JSON.parse(String(init.body)).policy.cloudSync;
		return Response.json(
			{
				ok: true,
				canEdit: true,
				source: { id, revision: 'r1', sourceHash: 'a'.repeat(64) },
				policy: { revision: 'p1', cloudSync, defaultLocalAvailability: 'inherit', automaticDownloadDeviceId: null },
				device: null
			},
			{ headers }
		);
	};
	return { calls, cloudSync: () => cloudSync, transport: { fetch: fetch as typeof globalThis.fetch, requireCapability: async () => {} } };
}

async function withWindow(value: object, action: () => Promise<void>) {
	const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
	Object.defineProperty(globalThis, 'window', { configurable: true, value });
	try {
		await action();
	} finally {
		if (before) Object.defineProperty(globalThis, 'window', before);
		else delete (globalThis as { window?: unknown }).window;
	}
}

test('Keep on this device reaches the selected server from the desktop app', async () => {
	const api = server('https://thingtime.com', true);
	const thingtimeDesktop = { getInfo: async () => ({ contentOrigin: local, apiOrigin: 'https://thingtime.com' }) };
	await withWindow({ location: { origin: local }, thingtimeDesktop }, () => setAccountCloudSync('owner', id, false, api.transport));
	assert.equal(api.cloudSync(), false);
	assert.deepEqual(api.calls, ['GET', 'POST']);
});

test('Keep on this device refuses a desktop server it cannot verify', async () => {
	const api = server('https://thingtime.com', true);
	const thingtimeDesktop = { getInfo: async () => ({ contentOrigin: 'http://127.0.0.1:1', apiOrigin: 'https://thingtime.com' }) };
	await withWindow({ location: { origin: local }, thingtimeDesktop }, () =>
		assert.rejects(setAccountCloudSync('owner', id, false, api.transport), /could not be verified/)
	);
	assert.deepEqual(api.calls, []);
});

test('Keep on this device on the web uses the page origin', async () => {
	const api = server('https://thingtime.com', false);
	await withWindow({ location: { origin: 'https://thingtime.com' } }, () => setAccountCloudSync('owner', id, false, api.transport));
	assert.equal(api.cloudSync(), false);
});
