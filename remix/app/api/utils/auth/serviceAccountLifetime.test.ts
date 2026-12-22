import assert from 'node:assert/strict';
import test from 'node:test';

import { SERVICE_ACCOUNT_TOKEN_TTL_MS, serviceAccountExpiresAt, serviceAccountExpiresIn } from './serviceAccountLifetime.ts';

test('service-account credentials expire ninety days out and say so to the signer', () => {
	const now = new Date('2026-12-21T00:00:00.000Z');
	const expiresAt = serviceAccountExpiresAt(now);

	assert.equal(expiresAt.getTime() - now.getTime(), SERVICE_ACCOUNT_TOKEN_TTL_MS);
	assert.equal(SERVICE_ACCOUNT_TOKEN_TTL_MS, 1000 * 60 * 60 * 24 * 90);
	assert.equal(serviceAccountExpiresIn(expiresAt, now), `${SERVICE_ACCOUNT_TOKEN_TTL_MS / 1000}s`);
});

test('a clock that has already passed the expiry still asks for a one-second token', () => {
	const expiresAt = new Date('2026-12-21T00:00:00.000Z');
	const now = new Date(expiresAt.getTime() + 5_000);
	assert.equal(serviceAccountExpiresIn(expiresAt, now), '1s');
});
