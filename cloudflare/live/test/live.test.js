import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';

import worker, { CLOSE_REVOKED, CONNECT_PATH, JWKS_MAX_AGE_MS, LiveHub, MAX_SOCKET_MS, NOTIFY_PATH, PROTOCOL, resetKeys, STALE_MS, verifyToken } from '../src/index.js';

const ORIGIN = 'https://thingtime.example';
const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = 'synthetic-key';
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
// An independent signer: what Thingtime's ES256 tokens look like on the wire.
const token = (claims, { kid = KID, key = pair.privateKey, alg = 'ES256' } = {}) => {
	const body = `${part({ alg, kid })}.${part({ iat: now(), exp: now() + 60, ...claims })}`;
	return `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};

const withJwks = async (run) => {
	const original = globalThis.fetch;
	const calls = [];
	globalThis.fetch = async (url) => { calls.push(String(url)); return Response.json({ keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid: KID }] }); };
	resetKeys();
	try { return await run(calls); } finally { globalThis.fetch = original; }
};

const socket = (role, deviceId, at = 0) => ({
	sent: [], closed: null, readyState: 1, attachment: { role, deviceId, at }, tags: deviceId ? [role, `device:${deviceId}`] : [role],
	send(text) { this.sent.push(JSON.parse(text)); },
	close(code) { this.closed ??= code; this.readyState = 3; },
	deserializeAttachment() { return this.attachment; },
	serializeAttachment(value) { this.attachment = value; }
});
const hub = (...sockets) => {
	const values = new Map();
	let alarm = null;
	const instance = new LiveHub({
		getWebSockets: (tag) => sockets.filter((entry) => !tag || entry.tags.includes(tag)),
		storage: {
			get: async (key) => values.get(key), put: async (key, value) => void values.set(key, value), delete: async (key) => values.delete(key),
			getAlarm: async () => alarm, setAlarm: async (at) => { alarm = at; }
		}
	});
	return { instance, values, alarm: () => alarm };
};

test('accepts only fresh Thingtime tokens made for this purpose', () => withJwks(async (calls) => {
	const claims = { purpose: 'live-connect', owner: 'user-1', role: 'viewer' };
	assert.equal((await verifyToken(token(claims), 'live-connect', ORIGIN)).owner, 'user-1');
	assert.equal(await verifyToken(token(claims), 'live-notify', ORIGIN), null, 'another purpose');
	assert.equal(await verifyToken(token({ ...claims, exp: now() - 1 }), 'live-connect', ORIGIN), null, 'expired');
	assert.equal(await verifyToken(token({ ...claims, exp: now() + 3600 }), 'live-connect', ORIGIN), null, 'too long-lived');
	assert.equal(await verifyToken(token(claims, { alg: 'HS256' }), 'live-connect', ORIGIN), null, 'another algorithm');
	const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
	assert.equal(await verifyToken(token(claims, { key: other }), 'live-connect', ORIGIN), null, 'another signer');
	assert.equal(await verifyToken(token(claims, { kid: 'unknown' }), 'live-connect', ORIGIN), null, 'unknown key');
	const [head, , signature] = token(claims).split('.');
	assert.equal(await verifyToken(`${head}.${part({ ...claims, owner: 'user-2', iat: now(), exp: now() + 60 })}.${signature}`, 'live-connect', ORIGIN), null, 'changed claims');
	assert.equal(await verifyToken('', 'live-connect', ORIGIN), null);
	assert.deepEqual(calls, [`${ORIGIN}/api/v1/auth/jwks`], 'keys are read once');
}));

test('a failed key read blocks nobody, and a known key is confirmed hourly', () => withJwks(async (calls) => {
	const claims = { purpose: 'live-connect', owner: 'user-1', role: 'viewer' };
	const working = globalThis.fetch;
	for (const broken of [async () => { throw new Error('timeout'); }, async () => new Response('', { status: 503 })]) {
		globalThis.fetch = broken;
		await assert.rejects(verifyToken(token(claims), 'live-connect', ORIGIN));
		globalThis.fetch = working;
		assert.ok(await verifyToken(token(claims), 'live-connect', ORIGIN), 'the next request succeeds at once');
		resetKeys();
	}
	resetKeys();
	calls.length = 0;
	assert.equal((await Promise.all([1, 2, 3].map(() => verifyToken(token(claims), 'live-connect', ORIGIN)))).filter(Boolean).length, 3, 'a cold burst');
	const later = Date.now() + JWKS_MAX_AGE_MS;
	const lateToken = token({ ...claims, iat: Math.floor(later / 1000), exp: Math.floor(later / 1000) + 60 });
	calls.length = 0;
	globalThis.fetch = async () => Response.json({ keys: [] });
	assert.equal(await verifyToken(lateToken, 'live-connect', ORIGIN, later), null, 'a retired key stops working');
}));

test('routes by the signed owner and never by caller-supplied claims', () => withJwks(async () => {
	const seen = [];
	const env = { ORIGIN, LIVE: { idFromName: (name) => name, get: (name) => ({ fetch: async (request) => { seen.push({ name, path: new URL(request.url).pathname, claims: JSON.parse(request.headers.get('x-live-claims')), authorization: request.headers.get('authorization') }); return Response.json({ ok: true }); } }) } };
	const call = (path, init) => worker.fetch(new Request(ORIGIN + path, init), env);
	const connect = (ticket, extra = {}) => call(CONNECT_PATH, { headers: { upgrade: 'websocket', 'sec-websocket-protocol': `${PROTOCOL}, ${ticket}`, ...extra } });
	const notify = (claims) => call(NOTIFY_PATH, { method: 'POST', headers: { authorization: `Bearer ${token({ purpose: 'live-notify', ...claims })}` } });

	assert.equal((await connect(token({ purpose: 'live-connect', owner: 'user-1', role: 'device', deviceId: 'mac' }), { 'x-live-claims': '{"owner":"user-2","role":"viewer"}' })).status, 200);
	assert.equal((await notify({ owner: 'user-1', topic: 'commands', deviceId: 'mac' })).status, 200);
	assert.deepEqual(seen, [
		{ name: 'user-1', path: '/open', claims: { owner: 'user-1', role: 'device', deviceId: 'mac' }, authorization: null },
		{ name: 'user-1', path: '/notify', claims: { owner: 'user-1', topic: 'commands', deviceId: 'mac' }, authorization: null }
	]);
	assert.equal((await connect(token({ purpose: 'live-connect', owner: 'user-1', role: 'device' }))).status, 401, 'a device ticket names its device');
	assert.equal((await connect(token({ purpose: 'live-connect', owner: 'user-1', role: 'admin' }))).status, 401);
	assert.equal((await connect(token({ purpose: 'live-notify', owner: 'user-1', role: 'viewer' }))).status, 401);
	assert.equal((await call(CONNECT_PATH)).status, 426);
	assert.equal((await notify({ owner: 'user-1', topic: 'commands' })).status, 400);
	assert.equal((await call(NOTIFY_PATH, { method: 'POST' })).status, 401);
	assert.equal((await call('/__live/other')).status, 404);
	assert.equal(seen.length, 2);
}));

test('a nudge reaches only the sockets it is for', async () => {
	const mac = socket('device', 'mac'), phone = socket('device', 'phone'), page = socket('viewer');
	const { instance } = hub(mac, phone, page);
	assert.equal(await instance.notify({ topic: 'commands', deviceId: 'mac' }), 1);
	assert.equal(await instance.notify({ topic: 'device', deviceId: 'mac' }), 1);
	assert.deepEqual([mac.sent, phone.sent, page.sent], [[{ type: 'wake', topic: 'commands' }], [], [{ type: 'changed', topic: 'device', deviceId: 'mac' }]]);
});

test('unpairing closes the device for good and forgets it', async () => {
	const mac = socket('device', 'mac'), page = socket('viewer');
	const { instance, values } = hub(mac, page);
	values.set('seen:mac', 5);
	await instance.notify({ topic: 'revoked', deviceId: 'mac' });
	await instance.webSocketClose(mac, CLOSE_REVOKED);
	assert.equal(mac.closed, CLOSE_REVOKED);
	assert.equal(values.size, 0);
	assert.deepEqual(page.sent, [{ type: 'changed', topic: 'revoked', deviceId: 'mac' }]);
});

test('closing sockets tells pages who left and lets devices slow down', async () => {
	const mac = socket('device', 'mac'), page = socket('viewer'), second = socket('viewer');
	const { instance, values } = hub(mac, page, second);
	instance.now = () => 99;
	values.set('seen:mac', 5);
	second.readyState = 3;
	await instance.webSocketClose(second, 1001);
	assert.deepEqual(mac.sent, [], 'another page is still open');
	mac.readyState = 3;
	await instance.webSocketClose(mac, 1006);
	assert.deepEqual(page.sent, [{ type: 'presence', deviceId: 'mac', online: false, at: 99 }]);
	const again = socket('device', 'phone');
	const last = hub(again, page);
	page.readyState = 3;
	await last.instance.webSocketClose(page, 1000);
	assert.deepEqual(again.sent, [{ type: 'watch', on: false }]);
});

test('a socket that stopped answering is dropped once, at the time it was last heard', async () => {
	const asleep = socket('device', 'mac', 0), awake = socket('device', 'phone', 0), page = socket('viewer', undefined, 0);
	const { instance, values, alarm } = hub(asleep, awake, page);
	instance.now = () => STALE_MS + 10;
	const pings = new Map([[asleep, 5], [awake, STALE_MS], [page, STALE_MS]]);
	instance.state.getWebSocketAutoResponseTimestamp = (entry) => new Date(pings.get(entry));
	values.set('seen:mac', 1);
	await instance.alarm();
	assert.deepEqual([asleep.closed, awake.closed, page.closed], [1001, null, null]);
	await instance.webSocketClose(asleep, 1006);
	assert.deepEqual(page.sent, [{ type: 'presence', deviceId: 'mac', online: false, at: 5 }]);
	assert.equal(alarm(), STALE_MS * 2 + 10, 'checks again while a page is open');
	pings.set(page, 0);
	await instance.alarm();
	assert.deepEqual(awake.sent, [{ type: 'watch', on: false }], 'a sleeping page stops the reports');
});

test('revoking an account closes every socket', async () => {
	const mac = socket('device', 'mac'), page = socket('viewer');
	const { instance } = hub(mac, page);
	await instance.notify({ topic: 'revoked' });
	assert.deepEqual([mac.closed, page.closed, page.sent], [CLOSE_REVOKED, CLOSE_REVOKED, []]);
});

test('sockets are replaced daily and may not send messages', async () => {
	const old = socket('device', 'mac', 0), fresh = socket('viewer', undefined, 1000);
	const { instance, alarm } = hub(old, fresh);
	instance.now = () => MAX_SOCKET_MS;
	instance.state.getWebSocketAutoResponseTimestamp = () => new Date(MAX_SOCKET_MS);
	await instance.alarm();
	assert.deepEqual([old.closed, fresh.closed, alarm()], [1000, null, MAX_SOCKET_MS + 1000]);
	instance.webSocketMessage(fresh);
	assert.equal(fresh.closed, 1008);
});
