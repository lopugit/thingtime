import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { beforeEach, mock, test } from 'node:test';

// A few rows and the handful of operators this flow uses, so the real claim,
// proof and relink code runs unchanged.
const get = (row: any, path: string) => path.split('.').reduce((value, key) => value?.[key], row);
const put = (row: any, path: string, value: unknown) => {
	const keys = path.split('.'), last = keys.pop()!;
	keys.reduce((target, key) => (target[key] ??= {}), row)[last] = value;
};
const matches = (row: any, query: any): boolean => Object.entries(query).every(([path, want]: [string, any]) => {
	if (path === '$or') return want.some((part: any) => matches(row, part));
	const have = get(row, path);
	if (want && typeof want === 'object' && !(want instanceof Date)) {
		if ('$in' in want) return want.$in.some((value: unknown) => Array.isArray(have) ? have.includes(value) : have === value);
		if ('$gt' in want) return have > want.$gt;
		if ('$exists' in want) return (have !== undefined) === want.$exists;
	}
	return Array.isArray(have) ? have.includes(want) : (have ?? null) === want;
});
const transaction = { fixture: true };
const updateRows = (rows: any[], query: any, update: any, all = false) => {
	const found = rows.filter((row) => matches(row, query)).slice(0, all ? undefined : 1);
	const set = Array.isArray(update) ? { revokedAt: update[0].$set.revokedAt } : update.$set ?? {};
	for (const row of found) for (const [path, value] of Object.entries(set)) put(row, path, value);
	return { modifiedCount: found.length, matchedCount: found.length };
};
let sessions: any[], things: any[];
const collection = (rows: () => any[]) => ({
	findOne: async (query: any) => structuredClone(rows().find((row) => matches(row, query)) ?? null),
	find: (query: any) => { const cursor: any = { toArray: async () => structuredClone(rows().filter((row) => matches(row, query))) }; for (const step of ['sort', 'limit', 'skip', 'project']) cursor[step] = () => cursor; return cursor; },
	insertOne: async (row: any, options: any) => { if (row.purpose !== 'device-pairing') assert.equal(options?.session, transaction); rows().push(row); },
	updateOne: async (query: any, update: any) => updateRows(rows(), query, update),
	updateMany: async (query: any, update: any, options: any) => { assert.equal(options.session, transaction); return updateRows(rows(), query, update, true); },
	deleteMany: async () => ({ deletedCount: 0 }),
	countDocuments: async (query: any) => rows().filter((row) => matches(row, query)).length
});
mock.module(new URL('../mongodb/collections.ts', import.meta.url).href, { namedExports: {
	getHomeThingsCollection: async () => collection(() => things),
	getSessionsCollection: async () => collection(() => sessions),
	withHomeMongoTransaction: async (work: any) => work(transaction)
} });
mock.module(new URL('../storage/accountedThings.ts', import.meta.url).href, { namedExports: {
	insertAccountedThing: async (_things: any, row: any) => { things.push(row); },
	updateAccountedThing: async (_things: any, query: any, update: any, options: any) => { assert.equal(options.session, transaction); assert.equal(options.accountedPlane, 'home'); return updateRows(things, query, update); },
	deleteAccountedThings: async (_things: any, query: any, options: any) => { assert.equal(options.session, transaction); things = things.filter((row) => !matches(row, query)); }
} });
const { createDevicePairingSession } = await import('./deviceAuth');
const { claimDevicePairing } = await import('./devices');

const phone = { name: 'My iPhone', platform: 'ios', model: '', osVersion: '27.0', appVersion: '2.0.0' };
const claim = async (secret: string, device: Record<string, string>) => {
	const { privateKey, publicKey: key } = generateKeyPairSync('ed25519');
	const publicKey = key.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
	const nonce = randomBytes(32).toString('base64url'), credential = 'ttnode_' + randomBytes(32).toString('base64url');
	const prepared: any = await claimDevicePairing({ op: 'prepare', pairingSecret: secret, publicKey, nonce } as any);
	assert.equal(prepared.ok, true);
	const { pairingId, serverNonce } = prepared.proof;
	const fields = ['thingtime-device-pairing-claim-v1', pairingId, secret, credential, publicKey, nonce, serverNonce, device.name, device.platform, device.model, device.osVersion, device.appVersion, '1', 'media.play'];
	const bytes = Buffer.from(fields.map((value) => `${Buffer.byteLength(value)}:${value}`).join(''));
	const body = { op: 'complete', pairingSecret: secret, credential, device, capabilities: ['media.play'], proof: { pairingId, publicKey, nonce, serverNonce, signature: sign(null, bytes, privateKey).toString('base64url') } };
	return { body, result: (await claimDevicePairing(body as any)) as any };
};
const live = (deviceId: string) => sessions.filter((row) => row.purpose === 'device' && row.meta.deviceId === deviceId && !row.revokedAt);
beforeEach(() => {
	sessions = ['mac', 'other'].map((deviceId) => ({ jti: deviceId, userId: 'owner', purpose: 'device', revokedAt: null, meta: { deviceId } }));
	const row = (thingtime: string, shareId: string, crystal: any = {}) => ({ _id: shareId, thingtime: [thingtime], ownerId: 'owner', shareId, targetId: 'mac', crystal });
	things = [
		{ ...row('device', 'mac', { deviceKey: 'kept-key', name: 'Studio Mac', platform: 'macos', model: 'Mac16,1', osVersion: '15', appVersion: '1', capabilities: ['app.focus'], permissionMode: 'ask-every-time' }), targetId: undefined },
		row('device-state', 'state'), row('device-connector', 'connector'), row('device-observation', 'location'), row('folder', 'sync-folder'),
		row('device-command', 'waiting', { status: 'queued', kind: 'session.send', input: { text: 'private' }, leaseHash: null }),
		row('device-command', 'finished', { status: 'succeeded' })
	];
});

test('take over keeps the device, its history and its permission mode but recomputes what it is', async () => {
	const { pairingSecret } = await createDevicePairingSession('owner', 'mac');
	const { body, result } = await claim(pairingSecret, phone);
	assert.equal(result.ok, true, JSON.stringify(result));
	assert.deepEqual([result.device.id, result.device.platform, result.device.name], ['mac', 'ios', 'My iPhone']);
	const device = things.find((row) => row.shareId === 'mac');
	assert.deepEqual(
		{ ...device.crystal, pairedAt: null },
		{ deviceKey: 'kept-key', permissionMode: 'ask-every-time', name: 'My iPhone', platform: 'ios', model: null, osVersion: '27.0', appVersion: '2.0.0', capabilities: ['media.play'], pairedAt: null }
	);
	assert.equal(things.filter((row) => row.thingtime.includes('device')).length, 1);
	// Only the new hardware can act as the device; other devices are untouched.
	assert.equal(live('mac').length, 1);
	assert.notEqual(live('mac')[0].jti, 'mac');
	assert.equal(live('other').length, 1);
	assert.deepEqual(['state', 'connector', 'location', 'sync-folder'].map((id) => things.some((row) => row.shareId === id)), [false, false, true, true]);
	const command = things.find((row) => row.shareId === 'waiting').crystal;
	assert.deepEqual([command.status, command.input.text], ['cancelled', '']);
	assert.equal(things.find((row) => row.shareId === 'finished').crystal.status, 'succeeded');
	const events = things.filter((row) => row.thingtime.includes('device-command-event')).map((row) => row.crystal);
	assert.deepEqual(events.map((event) => event.eventType), ['device.relinked']);
	assert.equal(events[0].payload.previousName, 'Studio Mac');
	// A lost answer is retried with the same bytes and changes nothing.
	const again: any = await claimDevicePairing(body as any);
	assert.equal(again.device.id, 'mac');
	assert.equal(live('mac').length, 1);
});

test('a challenge for a deleted or foreign device fails and an ordinary one still adds a device', async () => {
	for (const target of ['deleted', 'foreign']) {
		things.push({ _id: 'foreign', thingtime: ['device'], ownerId: 'someone', shareId: 'foreign', crystal: { name: 'Theirs' } });
		const { result } = await claim((await createDevicePairingSession('owner', target)).pairingSecret, phone);
		assert.deepEqual([result.ok, result.status], [false, 404]);
	}
	assert.equal(things.find((row) => row.shareId === 'foreign').crystal.name, 'Theirs');
	const { result } = await claim((await createDevicePairingSession('owner')).pairingSecret, phone);
	assert.equal(result.ok, true);
	assert.notEqual(result.device.id, 'mac');
	assert.equal(live('mac').length, 1);
});
