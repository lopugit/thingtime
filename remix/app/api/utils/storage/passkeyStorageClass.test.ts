import assert from 'node:assert/strict';
import test from 'node:test';
import { passkeyAppLinkDocument, passkeyCredentialDocument } from '../auth/passkeys';
import { isBillableStorageThing } from './storageCore';

// 2026-12-06: upsertPasskeyAppLink raw-inserted an unstamped `passkey-app-link`
// on a login, so release readiness found unaccounted billable content and every
// pull request's storage release gate failed. Dedicated passkey writers must mint
// server-owned control rows that neither bill nor need the storage backfill.
test('passkey credentials and app links are control-plane storage', () => {
	const now = new Date('2026-12-06T00:59:28.000Z');
	const credential = passkeyCredentialDocument({
		ownerId: 'u1',
		crystal: { nickname: 'Passkey' },
		secure: 'packed',
		secureCounter: 0,
		uniqueKeys: ['key'],
		now
	});
	const link = passkeyAppLinkDocument({
		passkeyDoc: { shareId: credential.shareId, ownerId: 'u1' },
		linkKey: `${credential.shareId}:origin:https://thingtime.com`,
		appKey: 'origin:https://thingtime.com',
		appName: 'thingtime.com',
		uniqueKeys: ['link'],
		now
	});
	for (const doc of [credential, link]) {
		assert.equal(doc.storageClass, 'control', `${doc.thingtime[0]} must carry the control stamp`);
		assert.equal(isBillableStorageThing(doc), false, `${doc.thingtime[0]} must never be billable content`);
	}
	assert.deepEqual(link.crystal, {
		linkKey: link.crystal.linkKey,
		appKey: 'origin:https://thingtime.com',
		appName: 'thingtime.com',
		firstUsedAt: now.toISOString(),
		lastUsedAt: now.toISOString(),
		usageCount: 1
	});
	assert.equal(link.targetId, credential.shareId);
});
