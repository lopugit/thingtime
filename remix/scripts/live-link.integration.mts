// Opt-in loopback acceptance for the live link: a local Thingtime plus
// `wrangler dev` in cloudflare/live. See cloudflare/live/README.md for the
// setup. The mode-0600 fixture names a disposable local administrator; every
// step goes through the real API and a real Durable Object.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';

import { canonicalDevicePairingClaimBytes } from '../app/api/utils/devices/deviceAuth';

const [fixturePath] = process.argv.slice(2);
assert.ok(fixturePath, 'Pass the fixture path.');
assert.equal((await stat(fixturePath)).mode & 0o077, 0, 'The fixture must be private.');
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const base = new URL(fixture.base);
assert.ok(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname), 'Local servers only.');

const cookies = new Map<string, string>();
const call = async (path: string, body?: unknown, options: { token?: string; method?: string; headers?: Record<string, string> } = {}) => {
	const response = await fetch(new URL(path, base), {
		method: options.method ?? (body === undefined ? 'GET' : 'POST'),
		headers: {
			'Content-Type': 'application/json',
			...(options.token ? { Authorization: `Bearer ${options.token}` } : { Origin: base.origin, Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') }),
			...options.headers
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(30_000)
	});
	if (!options.token) for (const value of response.headers.getSetCookie()) cookies.set(value.slice(0, value.indexOf('=')), value.slice(value.indexOf('=') + 1).split(';')[0]);
	return { status: response.status, body: await response.json() };
};
const ok = async (...input: Parameters<typeof call>) => {
	const result = await call(...input);
	assert.equal(result.status, 200, `${input[0]}: ${result.status} ${result.body?.error ?? ''}`);
	return result.body;
};

const connect = async (ticket: { url: string; protocol: string; ticket: string }) => {
	const socket = new WebSocket(ticket.url, [ticket.protocol, ticket.ticket]);
	const seen: any[] = [];
	const waiting: Array<() => void> = [];
	let closed: number | null = null;
	const wake = () => waiting.splice(0).forEach((resolve) => resolve());
	socket.onmessage = (event) => { seen.push(event.data === 'pong' ? 'pong' : JSON.parse(String(event.data))); wake(); };
	socket.onclose = (event) => { closed = event.code; wake(); };
	await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(new Error('The socket was refused.')); });
	const until = async (what: string, test: () => boolean) => {
		const deadline = Date.now() + 15_000;
		while (!test()) {
			assert.ok(Date.now() < deadline, `Timed out: ${what}. Saw ${JSON.stringify(seen)}`);
			await Promise.race([new Promise<void>((resolve) => waiting.push(resolve)), new Promise((resolve) => setTimeout(resolve, 250))]);
		}
	};
	return { socket, seen, until, closed: () => closed };
};

const pair = async (name: string) => {
	const { pairing } = await ok('/api/v1/devices/pairing', {});
	const { privateKey, publicKey: key } = generateKeyPairSync('ed25519');
	const publicKey = key.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
	const nonce = randomBytes(32).toString('base64url');
	const credential = `ttnode_${randomBytes(32).toString('base64url')}`;
	const device = { name, platform: 'macos', model: 'Synthetic', osVersion: '1', appVersion: '1' } as any;
	const capabilities = ['system.volume.write'];
	const { proof } = await ok('/api/v1/devices/pairing/claim', { op: 'prepare', pairingSecret: pairing.pairingSecret, publicKey, nonce }, { token: 'none' });
	const bytes = canonicalDevicePairingClaimBytes({ pairingId: proof.pairingId, pairingSecret: pairing.pairingSecret, credential, publicKey, nonce, serverNonce: proof.serverNonce, device, capabilities });
	const done = await ok('/api/v1/devices/pairing/claim', {
		op: 'complete', pairingSecret: pairing.pairingSecret, credential, device, capabilities,
		proof: { pairingId: proof.pairingId, publicKey, nonce, serverNonce: proof.serverNonce, signature: sign(null, bytes, privateKey).toString('base64url') }
	}, { token: 'none' });
	return { id: done.device.id as string, credential };
};

await ok('/api/v1/login', { username: fixture.username, password: fixture.password });
const { user } = await ok('/api/v1/auth/me');
const setSwitch = (enabled: boolean) => ok('/api/v1/admin/automation-switches', { changes: { 'mac.live': enabled } }, { headers: { 'X-Thingtime-Expected-Actor': user.id } });

await setSwitch(false);
assert.deepEqual(await ok('/api/v1/live/ticket', {}), { ok: true, enabled: false }, 'off means no ticket');
await setSwitch(true);
const mac = await pair('Live Mac');
try {
	assert.equal((await call('/api/v1/live/ticket', {}, { token: 'ttnode_' + 'x'.repeat(43) })).status, 401);
	const page = await connect(await ok('/api/v1/live/ticket', {}));
	await page.until('the first list', () => page.seen.some((message) => message.type === 'devices'));

	const node = await connect(await ok('/api/v1/live/ticket', {}, { token: mac.credential }));
	await node.until('a page is open', () => node.seen.some((message) => message.type === 'watch' && message.on));
	await page.until('the Mac is online', () => page.seen.some((message) => message.type === 'presence' && message.deviceId === mac.id && message.online));
	node.socket.send('ping');
	await node.until('pong', () => node.seen.includes('pong'));

	const sentAt = Date.now();
	const { command } = await ok('/api/v1/devices/commands', { requestId: randomUUID(), deviceId: mac.id, kind: 'system.volume.set', input: { level: 0.5 } });
	await node.until('the command nudge', () => node.seen.some((message) => message.type === 'wake' && message.topic === 'commands'));
	const wokeMs = Date.now() - sentAt;
	assert.ok(!page.seen.some((message) => message.type === 'wake'), 'pages are not told to run commands');
	const { command: leased } = await ok('/api/v1/devices/node/commands', { op: 'claim', waitMs: 0 }, { token: mac.credential });
	assert.equal(leased.id, command.id);
	await ok('/api/v1/devices/node/commands', { op: 'report', commandId: leased.id, leaseId: leased.leaseId, eventId: randomUUID(), status: 'succeeded' }, { token: mac.credential });
	await page.until('the page hears the result', () => page.seen.some((message) => message.type === 'changed' && message.deviceId === mac.id));

	const again = await connect(await ok('/api/v1/live/ticket', {}, { token: mac.credential }));
	await node.until('the older socket is replaced', () => node.closed() === 4000);
	page.socket.close();
	await again.until('nobody is watching', () => again.seen.some((message) => message.type === 'watch' && !message.on));

	await ok('/api/v1/devices/disconnect', { deviceId: mac.id });
	await again.until('unpairing ends the link', () => again.closed() === 4001);
	assert.equal((await call('/api/v1/live/ticket', {}, { token: mac.credential })).status, 401);
	console.log(`PASS live link: command nudge after ${wokeMs} ms, no polling`);
} finally {
	await call('/api/v1/devices/disconnect', { deviceId: mac.id, deleteDevice: true });
	await setSwitch(false);
}
