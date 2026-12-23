import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';

import { signPurposeToken } from '../auth/jwt';
import { liveOrigin } from './liveLink';
import { resetKeys, verifyToken } from '../../../../../cloudflare/live/src/index.js';

test('only the production authority, or explicit local development, has a live link', () => {
	assert.equal(liveOrigin({}), null);
	assert.equal(liveOrigin({ THINGTIME_LIVE_ORIGIN: 'http://127.0.0.1:18787/' }), 'http://127.0.0.1:18787');
	assert.equal(liveOrigin({ THINGTIME_LIVE_ORIGIN: 'http://127.0.0.1:18787', NODE_ENV: 'production' }), null);
});

test('the Worker accepts the tokens Thingtime signs, for their own purpose only', async () => {
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
	const { getPublicJwks } = await import('../auth/jwt');
	const original = globalThis.fetch;
	globalThis.fetch = (async () => Response.json(await getPublicJwks())) as typeof fetch;
	try {
		resetKeys();
		const ticket = await signPurposeToken('live-connect', { owner: 'user-1', role: 'device', deviceId: 'mac' }, '60s');
		const claims = await verifyToken(ticket, 'live-connect', 'https://thingtime.example');
		assert.deepEqual([claims.owner, claims.role, claims.deviceId], ['user-1', 'device', 'mac']);
		assert.equal(await verifyToken(ticket, 'live-notify', 'https://thingtime.example'), null);
		assert.ok(publicKey);
	} finally {
		globalThis.fetch = original;
		delete process.env.JWT_PRIVATE_KEY;
	}
});
