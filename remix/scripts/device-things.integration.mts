/** Saving device-stored Things through the real handlers on the disposable replica fixture. */
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { canonicalDevicePairingClaimBytes, generateDeviceCredential, generateDevicePairingNonce } from '../app/api/utils/devices/deviceAuth';
import * as pairing from '../app/routes/api/v1/devices/pairing/_pairing';
import * as claimDevice from '../app/routes/api/v1/devices/pairing/claim/_claim';
import * as disconnect from '../app/routes/api/v1/devices/disconnect/_disconnect';
import * as deviceThings from '../app/routes/api/v1/devices/node/things/_things';
import * as things from '../app/routes/api/v1/things/_things';
import * as timeline from '../app/routes/api/v1/timeline/_timeline';
import { action as storagePolicy, loader as storagePolicyRead } from '../app/routes/api/v1/things/storage-policy/_storage-policy';
import { THING_STORAGE_POLICY_PATH } from '../app/utils/thingStoragePolicy';
import { mintPatToken, PAT_SCOPE_IDS } from '../app/api/utils/auth/patTokens';
import { issueAppToken } from '../app/api/utils/apps/appTokens';
import { APP_SCOPE_IDS } from '../app/api/utils/apps/scopes';

type Handler = (input: { request: Request }) => Response | Promise<Response>;

export async function runDeviceThingsProof(input: { base: string; cookie: string; ownerId: string; otherCookie: string }) {
	const { base, cookie, ownerId, otherCookie } = input;
	const call = async (handler: Handler, path: string, options: { auth?: string; bearer?: string; body?: unknown; method?: string } = {}) => {
		const { auth = cookie, bearer, body, method = body === undefined ? 'GET' : 'POST' } = options;
		const response = await handler({ request: new Request(base + path, { method, headers: { Origin: base, Cookie: auth, ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
			...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) });
		return { response, data: await response.json() };
	};
	const ok = async (...args: Parameters<typeof call>) => {
		const result = await call(...args);
		assert.equal(result.response.status, 200, `${args[1].split('?')[0]}: ${result.data.error || 'status'}`);
		return result;
	};
	const pair = async (auth: string, name: string) => {
		const pairingSecret = (await ok(pairing.action, '/api/v1/devices/pairing', { auth, method: 'POST' })).data.pairing.pairingSecret;
		const { privateKey, publicKey } = generateKeyPairSync('ed25519');
		const key = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
		const nonce = generateDevicePairingNonce();
		const proof = (await ok(claimDevice.action, '/api/v1/devices/pairing/claim', { auth: '', body: { op: 'prepare', pairingSecret, publicKey: key, nonce } })).data.proof;
		const device = { name, platform: 'macos' as const, model: null, osVersion: null, appVersion: null };
		const credential = generateDeviceCredential(), capabilities: string[] = [];
		const claim = { pairingId: proof.pairingId, pairingSecret, credential, publicKey: key, nonce, serverNonce: proof.serverNonce, device, capabilities };
		const signature = sign(null, canonicalDevicePairingClaimBytes(claim), privateKey).toString('base64url');
		const id = (await ok(claimDevice.action, '/api/v1/devices/pairing/claim', { auth: '', body: {
			op: 'complete', pairingSecret, credential, device, capabilities, proof: { pairingId: proof.pairingId, publicKey: key, nonce, serverNonce: proof.serverNonce, signature }
		} })).data.device.id as string;
		return { id, credential };
	};

	const store = 'device:5b2175ac1ae1c8b644f0556a';
	const folderId = `${store}:${'a'.repeat(32)}`, fileId = `${store}:${'b'.repeat(32)}`;
	const at = '2026-12-20T10:00:00.000Z';
	const value = (size: number) => ({ adapter: 'device-file', version: 1, value: { path: '/Users/me/a.txt', kind: 'file', size, modifiedAt: at, indexedAt: at } });
	const event = (n: number, parent: number | null) => ({
		formatVersion: 1, id: `${store}:history:${n}`, ownerId, thingId: fileId, branchId: 'main',
		parentIds: parent === null ? [] : [`${store}:history:${parent}`], operationId: `${store}:history:${n}`, actorId: ownerId,
		source: 'client', clientId: null, occurredAt: at, mode: 'revision', operation: parent === null ? 'create' : 'update',
		label: parent === null ? 'Added on this Mac' : 'Changed on this Mac', before: parent === null ? null : value(4), after: value(parent === null ? 4 : 8), dependencies: []
	});
	const body = {
		version: 1, store,
		things: [
			{ id: folderId, type: 'folder', parentId: null, name: 'me', path: '/Users/me', size: null, modifiedAt: at, indexedAt: at },
			{ id: fileId, type: 'file', parentId: folderId, name: 'a.txt', path: '/Users/me/a.txt', size: 8, modifiedAt: at, indexedAt: at }
		],
		events: [event(1, null), event(2, 1)],
		notes: { [`${store}:history:2`]: [{ id: '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b', text: 'Checked on the Mac' }] },
		names: { [`${store}:history:2`]: 'Second draft' }
	};
	const save = (bearer: string, payload: unknown = body) => call(deviceThings.action, '/api/v1/devices/node/things', { auth: '', bearer, body: payload });

	// No credential, or one that was never paired, is refused before anything is read.
	assert.equal((await save('')).response.status, 401);
	assert.equal((await save(generateDeviceCredential())).response.status, 401);
	// Only a paired device's own credential works, so no token screen can grant this:
	// a personal access token or an OAuth app token holding every scope, and the
	// owner's own session cookie, are all refused.
	const pat = await mintPatToken(ownerId, { name: 'Every scope', scopes: [...PAT_SCOPE_IDS] });
	assert.ok(pat.ok, pat.ok ? '' : pat.error);
	assert.equal((await save(pat.token)).response.status, 401);
	const app = await issueAppToken(ownerId, 'device-things-proof', base, [...APP_SCOPE_IDS]);
	assert.equal((await save(app.token)).response.status, 401);
	assert.equal((await call(deviceThings.action, '/api/v1/devices/node/things', { body })).response.status, 401);
	// The generic Things API cannot create device ids.
	assert.ok((await call(things.action, '/api/v1/things', { body: { thingtime: ['data'], crystal: { name: 'squat' }, shareId: fileId } })).response.status >= 400);

	const mac = await pair(cookie, 'Disposable Mac');
	const saved = await save(mac.credential);
	assert.equal(saved.response.status, 200, saved.data.error);
	assert.deepEqual(saved.data, { ok: true, saved: [folderId, fileId], paused: [], events: 2 });
	const folder = (await ok(things.loader, `/api/v1/things?id=${encodeURIComponent(folderId)}`)).data.thing;
	const file = (await ok(things.loader, `/api/v1/things?id=${encodeURIComponent(fileId)}`)).data.thing;
	assert.deepEqual(folder.thingtime, ['folder']);
	assert.deepEqual(file.thingtime, ['data']);
	assert.equal(file.crystal.type, 'file');
	assert.equal(file.crystal.metadata.contents, 'on-device');
	assert.equal(file.folderId, folderId);
	// Private: another account cannot read it.
	assert.equal((await call(things.loader, `/api/v1/things?id=${encodeURIComponent(fileId)}`, { auth: otherCookie })).response.status, 404);

	const { dataPlane } = (await ok(timeline.loader, `/api/v1/timeline?ownerId=${ownerId}`)).data;
	const history = (await ok(timeline.loader, `/api/v1/timeline?ownerId=${ownerId}&dataPlane=${encodeURIComponent(dataPlane)}&thingId=${encodeURIComponent(fileId)}`)).data;
	// The Mac's events are the Thing's history: the save adds no revision of its own
	// (naming a version still records its effect event).
	const revisions = (page: any) => page.entries.filter((entry: any) => entry.event.id.startsWith(`${store}:history:`));
	assert.deepEqual(history.entries.filter((entry: any) => entry.event.mode === 'revision').length, 2, 'each change is recorded once');
	const ids = revisions(history).map((entry: any) => entry.event.id);
	assert.deepEqual([...ids].sort(), [`${store}:history:1`, `${store}:history:2`]);
	assert.ok(history.entries.every((entry: any) => entry.event.store === undefined));
	assert.equal(history.notes.find((note: any) => note.eventId === `${store}:history:2`)?.text, 'Checked on the Mac');
	assert.equal(history.names.find((name: any) => name.eventId === `${store}:history:2`)?.name, 'Second draft');

	// A retry stores nothing twice.
	const again = await save(mac.credential);
	assert.equal(again.response.status, 200, again.data.error);
	const retried = (await ok(timeline.loader, `/api/v1/timeline?ownerId=${ownerId}&dataPlane=${encodeURIComponent(dataPlane)}&thingId=${encodeURIComponent(fileId)}`)).data;
	assert.equal(revisions(retried).length, 2);
	assert.equal(retried.entries.length, history.entries.length);
	assert.equal(retried.notes.length, 1);

	// A later change updates the details only, still recorded once, and keeps a name set in the account.
	await ok(things.action, '/api/v1/things', { method: 'PATCH', body: { id: fileId, crystal: { name: 'Renamed in the account' } } });
	const changed = await save(mac.credential, {
		...body,
		things: [{ ...body.things[1], size: 16 }],
		events: [{ ...event(3, 2), before: value(8), after: value(16) }],
		notes: {},
		names: {}
	});
	assert.equal(changed.response.status, 200, changed.data.error);
	const later = (await ok(things.loader, `/api/v1/things?id=${encodeURIComponent(fileId)}`)).data.thing;
	assert.equal(later.crystal.metadata.size, 16);
	assert.equal(later.crystal.name, 'Renamed in the account');
	const after = (await ok(timeline.loader, `/api/v1/timeline?ownerId=${ownerId}&dataPlane=${encodeURIComponent(dataPlane)}&thingId=${encodeURIComponent(fileId)}`)).data;
	assert.deepEqual(after.entries.filter((entry: any) => entry.event.mode === 'revision' && !entry.event.id.startsWith(store)).map((entry: any) => entry.event.label), ['Edited Thing'], 'only the account rename adds a revision');
	assert.equal(revisions(after).length, 3);

	// Another live paired Mac cannot save into this Mac's store.
	const second = await pair(cookie, 'Second disposable Mac');
	const refused = await save(second.credential);
	assert.equal(refused.response.status, 403);
	assert.doesNotMatch(JSON.stringify(refused.data), /\/Users\//);
	// Another account's device cannot touch these Things.
	const stranger = await pair(otherCookie, 'Another account Mac');
	assert.equal((await save(stranger.credential)).response.status, 400, 'changes that name another owner are refused');
	const foreign = await save(stranger.credential, { ...body, events: [], notes: {}, names: {} });
	assert.equal(foreign.response.status, 404);
	assert.doesNotMatch(JSON.stringify(foreign.data), /\/Users\//);

	// Keep on this device: pausing cloud sync on the folder stops uploads under it.
	const policy = (await ok(storagePolicyRead, `${THING_STORAGE_POLICY_PATH}?id=${encodeURIComponent(folderId)}`)).data;
	await ok(storagePolicy, THING_STORAGE_POLICY_PATH, { body: { id: folderId, expectedSourceRevision: policy.source.revision, expectedPolicyRevision: policy.policy.revision, policy: { cloudSync: false } } });
	const paused = await save(mac.credential, { ...body, events: [...body.events, { ...event(3, 2), before: value(8), after: value(12) }] });
	assert.equal(paused.response.status, 200, paused.data.error);
	assert.deepEqual([...paused.data.paused].sort(), [fileId, folderId].sort());
	assert.equal(paused.data.events, 0);
	const kept = (await ok(timeline.loader, `/api/v1/timeline?ownerId=${ownerId}&dataPlane=${encodeURIComponent(dataPlane)}&thingId=${encodeURIComponent(fileId)}`)).data;
	assert.equal(revisions(kept).length, 3, 'the account copy and its history stay');

	// A disconnected Mac hands the store to the next pairing.
	await ok(disconnect.action, '/api/v1/devices/disconnect', { body: { deviceId: mac.id } });
	const handedOver = await save(second.credential, { ...body, things: [], events: [], notes: {}, names: {} });
	assert.equal(handedOver.response.status, 200, handedOver.data.error);
	console.log('Thing storage policy real handlers also saved device-stored Things with pairing, history, notes, names, retries, pausing and refusals, and refused tokens and sessions.');
}
