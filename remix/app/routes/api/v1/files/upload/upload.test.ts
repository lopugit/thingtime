import assert from 'node:assert/strict';
import test from 'node:test';
import { getLayerUrl } from '~/api/utils/http/getLayer';
import { serveGetLayer } from '~/api/utils/http/getLayerServe';
import * as route from './_upload';

const user = { id: 'owner', username: 'ada', accountKind: 'user', privateUploadsEnabled: true };
const pat = { jti: 'token-1', visibility: 'all' };
const fileId = '3bda8208-625c-4f5d-941f-348020021848';

const open = async (actor: any, args: Record<string, unknown> = { requestId: 'r1', filename: 'a.txt', text: 'hi + bye 😮' }, limit: any = { allowed: true }) => {
	const calls: any[] = [];
	const scopes: any[] = [];
	const action = route.createFileUploadAction({
		resolve: (async (_request: Request, options: any) => { scopes.push(options); return actor; }) as any,
		limit: (async () => limit) as any,
		upload: async (who, value) => { calls.push([who, value]); return { ok: true, done: true, file: { id: fileId, name: 'a.txt', size: 5 } }; }
	});
	const response = await serveGetLayer({
		request: new Request(getLayerUrl('https://example.test', '/api/v1/files/upload', { token: 'secret-token', ...args })),
		path: 'v1/files/upload-get',
		routeExists: (path) => path === 'v1/files/upload',
		routeHasLoader: async () => 'loader' in route,
		dispatch: async (request) => { assert.equal(request.method, 'POST'); return action({ request }); },
		checkToken: async () => ({ ok: true })
	});
	return { status: response.status, body: await response.json(), calls, scopes };
};

test('a plain link uploads a file, with no method or body field needed', async () => {
	const { status, body, calls, scopes } = await open({ kind: 'pat', user, pat });
	assert.equal(status, 200);
	assert.equal(body.url, `https://example.test/thing/${fileId}`);
	assert.deepEqual(scopes, [{ thingsScope: 'things.create' }]);
	assert.deepEqual(calls[0][0], { ownerId: 'owner', tokenId: 'token-1' });
	assert.deepEqual(calls[0][1], { requestId: 'r1', filename: 'a.txt', text: 'hi + bye 😮' });
});

test('the link refuses every caller that may not store private files', async () => {
	for (const [actor, status] of [
		[{ kind: 'anonymous', user: null }, 401],
		[{ kind: 'app' }, 403],
		[{ kind: 'pat', user, pat, cors: {} }, 403],
		[{ kind: 'pat', user: { ...user, accountKind: 'service' }, pat }, 403],
		[{ kind: 'pat', user, pat: { ...pat, visibility: 'public' } }, 403],
		[{ kind: 'pat', user, pat: { ...pat, visibility: 'hidden' } }, 403],
		[{ kind: 'pat', user: { ...user, privateUploadsEnabled: false }, pat }, 403]
	] as const) {
		const result = await open(actor);
		assert.deepEqual([result.status, result.calls.length], [status, 0], JSON.stringify(actor));
	}
	assert.equal((await open({ kind: 'pat', user, pat: { ...pat, visibility: 'private' } })).status, 200);
	assert.equal((await open({ kind: 'user', user })).status, 200);
	assert.equal((await open({ kind: 'pat', user, pat }, undefined, { allowed: false, unavailable: true })).status, 503);
});

test('direct calls must be same-origin JSON POSTs', async () => {
	const action = route.createFileUploadAction({ resolve: async () => assert.fail('must stop first') });
	const call = (method: string, headers: Record<string, string>) => action({ request: new Request('https://example.test/api/v1/files/upload', { method, headers }) });
	assert.equal((await call('GET', {})).status, 405);
	assert.equal((await call('POST', { Origin: 'https://foreign.test', 'Content-Type': 'application/json' })).status, 403);
	assert.equal((await call('POST', { 'Content-Type': 'text/plain' })).status, 415);
});
