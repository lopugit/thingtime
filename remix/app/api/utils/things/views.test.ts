import assert from 'node:assert/strict';
import test from 'node:test';

import { runWithMongoEndpoint } from '../mongodb/endpoint';
import { emitCreationNotifications } from './things';
import { anonymousViewerKeyFor, listPostViewers, recordPostViews, resolveViewStats } from './views';

test('custom Mongo content cannot read or mutate home notifications and view telemetry', async () => {
	const previousMongoUri = process.env.MONGODB_CONNECTION_STRING;
	process.env.MONGODB_CONNECTION_STRING = 'mongodb://home.example.test/thingtime';
	try {
		await runWithMongoEndpoint(
			{ url: 'mongodb://custom.example.test/thingtime', savedId: null },
			async () => {
				const request = new Request('https://thingtime.test/api/v1/things/views', {
					headers: { 'user-agent': 'Thingtime boundary regression test' }
				});
				assert.deepEqual(
					await recordPostViews(request, { id: 'viewer-id' }, [{ id: 'home-collision', dwellMs: 5000 }]),
					{ ok: true, counted: 0 }
				);
				assert.equal((await resolveViewStats(['home-collision'])).size, 0);

				// Without the custom-plane guard, this public post would query the home
				// follow/friend graph and emit home bell/email fan-out.
				await emitCreationNotifications(
					{
						shareId: 'home-collision',
						ownerId: 'actor-id',
						thingtime: ['post'],
						crystal: { type: 'text', text: 'untrusted custom-plane post' },
						acl: ['tt:all'],
						tags: [],
						createdAt: new Date(),
						updatedAt: new Date()
					} as any,
					null,
					{ id: 'actor-id', username: 'actor' }
				);
			}
		);
	} finally {
		if (previousMongoUri === undefined) delete process.env.MONGODB_CONNECTION_STRING;
		else process.env.MONGODB_CONNECTION_STRING = previousMongoUri;
	}
});

test('anonymous viewer keys hide the account, stay stable per post and never link posts', () => {
	const userId = '64f000000000000000000002';
	const key = anonymousViewerKeyFor(userId, 'post-a');
	assert.match(key, /^anon:[0-9a-f]{64}$/);
	assert.equal(key.includes(userId), false);
	assert.equal(anonymousViewerKeyFor(userId, 'post-a'), key, 'repeat views dedup on the same post');
	assert.notEqual(anonymousViewerKeyFor(userId, 'post-b'), key, 'keys cannot be joined across posts');
	assert.notEqual(anonymousViewerKeyFor('64f000000000000000000003', 'post-a'), key);
});

test('"don\'t report my views" stores nothing, before any database work', async () => {
	// no Mongo is configured for this unit run: reaching storage would throw
	const request = new Request('https://thingtime.test/api/v1/things/views', { headers: { 'user-agent': 'Thingtime unit test agent' } });
	assert.deepEqual(
		await recordPostViews(request, { id: 'viewer-id', viewReporting: 'none' }, [{ id: 'post-a', dwellMs: 4000 }]),
		{ ok: true, counted: 0 }
	);
});

test('viewer list validates the caller and its inputs before reading anything', async () => {
	assert.deepEqual(await listPostViewers(null, { postId: 'post-a' }), { ok: false, status: 401, error: 'Log in to see who viewed your post' });
	assert.deepEqual(await listPostViewers({ id: 'owner' }, {}), { ok: false, status: 400, error: 'postId is required' });
	assert.deepEqual(await listPostViewers({ id: 'owner' }, { postId: 'x'.repeat(129) }), { ok: false, status: 400, error: 'postId is required' });
	for (const cursor of ['not-base64-json', Buffer.from(JSON.stringify({ s: 'views', l: 1, i: 1, id: '64f000000000000000000002' })).toString('base64url'), 'x'.repeat(600)]) {
		// a cursor minted for another sort order (or garbage) is refused, never reinterpreted
		assert.deepEqual(await listPostViewers({ id: 'owner' }, { postId: 'post-a', sort: 'recent', cursor }), { ok: false, status: 400, error: 'Invalid cursor' });
	}
});
