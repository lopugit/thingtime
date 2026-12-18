import assert from 'node:assert/strict';
import test from 'node:test';

import { createViewsLoader } from './_views';

const allow = async () => ({ allowed: true }) as any;
const get = (query: string) => new Request(`https://thingtime.example/api/v1/things/views${query}`);

test('viewer list needs a signed-in caller and never caches', async () => {
	let listed = 0;
	const loader = createViewsLoader({
		resolveActor: (async () => ({ ok: true, actor: { user: null, pat: null } })) as any,
		rateLimit: allow,
		listViewers: (async () => {
			listed += 1;
			return { ok: true } as any;
		}) as any
	});
	const response = await loader({ request: get('?postId=post-a') });
	assert.equal(response.status, 401);
	assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
	assert.equal(listed, 0);

	const refused = createViewsLoader({
		resolveActor: (async () => ({ ok: false, status: 403, error: 'Token lacks things.read' })) as any,
		rateLimit: allow,
		listViewers: (async () => ({ ok: true }) as any) as any
	});
	assert.equal((await refused({ request: get('?postId=post-a') })).status, 403);
});

test('viewer list forwards the query to the owner-only util and rate limits fail closed', async () => {
	let received: any;
	let rateCall: any;
	const loader = createViewsLoader({
		resolveActor: (async () => ({ ok: true, actor: { user: { id: 'owner-1' }, pat: null } })) as any,
		rateLimit: (async (_request: Request, name: string, identity: string, options: any) => {
			rateCall = { name, identity, options };
			return { allowed: true };
		}) as any,
		listViewers: (async (viewer: any, input: any) => {
			received = { viewer, input };
			return { ok: true, postId: 'post-a', sort: 'views', summary: null, viewers: [], nextCursor: null };
		}) as any
	});
	const response = await loader({ request: get('?postId=post-a&sort=views&cursor=abc&limit=10') });
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
	assert.deepEqual(received, { viewer: { id: 'owner-1' }, input: { postId: 'post-a', sort: 'views', cursor: 'abc', limit: '10' } });
	assert.deepEqual(rateCall, { name: 'things.views.read', identity: 'user:owner-1', options: { failClosed: true } });

	const notOwner = createViewsLoader({
		resolveActor: (async () => ({ ok: true, actor: { user: { id: 'someone-else' }, pat: null } })) as any,
		rateLimit: allow,
		listViewers: (async () => ({ ok: false, status: 404, error: 'Post not found' })) as any
	});
	const missing = await notOwner({ request: get('?postId=post-a') });
	assert.equal(missing.status, 404);
	assert.deepEqual(await missing.json(), { ok: false, error: 'Post not found' });

	const limited = createViewsLoader({
		resolveActor: (async () => ({ ok: true, actor: { user: { id: 'owner-1' }, pat: null } })) as any,
		rateLimit: (async () => ({ allowed: false, retryAfterSeconds: 30, limit: 120, remaining: 0, resetAt: Date.now() + 30_000 })) as any,
		listViewers: (async () => assert.fail('rate-limited requests must not read')) as any
	});
	const tooMany = await limited({ request: get('?postId=post-a') });
	assert.equal(tooMany.status, 429);
	assert.equal(tooMany.headers.get('Cache-Control'), 'private, no-store');
});
