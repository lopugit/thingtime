// thingtime.com live link. See README.md.
//
// Devices and open pages keep one socket here instead of polling Vercel. The
// socket carries nudges only ("commands are waiting", "this device changed"),
// never content: whoever is nudged makes one ordinary, authorized API call.
// Sockets hibernate, so an idle connection costs nothing.
//
// Both callers prove themselves with a short-lived ES256 token that Thingtime
// signs and this Worker verifies with the public JWKS:
//   live-connect  { owner, role: 'device' | 'viewer', deviceId? }  opens a socket
//   live-notify   { owner, topic, deviceId? }                      sends a nudge

export const PROTOCOL = 'thingtime-live.v1';
export const CONNECT_PATH = '/__live/connect';
export const NOTIFY_PATH = '/__live/notify';
export const HEALTH_PATH = '/__live/health';
export const JWKS_PATH = '/api/v1/auth/jwks';
export const MAX_TOKEN_SECONDS = 120;
/** A socket is replaced daily, so a revoked session cannot hold one for good. */
export const MAX_SOCKET_MS = 24 * 60 * 60_000;
export const MAX_SOCKETS = 256;
/** An unknown key id may refetch the JWKS at most this often. */
const JWKS_RETRY_MS = 60_000;
const INTERNAL = 'https://live.internal';
/** Custom close code: this credential is no longer valid, so do not reconnect. */
export const CLOSE_REVOKED = 4001;
const CLOSE_REPLACED = 4000;

const json = (body, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const bytes = (value) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const decode = (value) => JSON.parse(new TextDecoder().decode(bytes(value)));

let keys = new Map();
let keysAt = 0;
let keysOrigin = '';
export const resetKeys = () => { keys = new Map(); keysAt = 0; };

const signingKey = async (origin, kid, now) => {
	if (origin !== keysOrigin) { resetKeys(); keysOrigin = origin; }
	if (!keys.has(kid) && now - keysAt >= JWKS_RETRY_MS) {
		keysAt = now;
		const response = await fetch(origin + JWKS_PATH, { redirect: 'manual', signal: AbortSignal.timeout(5_000) });
		if (!response.ok) { keysAt = 0; throw new Error(`JWKS returned HTTP ${response.status}`); }
		const next = new Map();
		for (const jwk of (await response.json()).keys ?? []) {
			if (jwk?.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.kid !== 'string') continue;
			next.set(jwk.kid, await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
		}
		keys = next;
	}
	return keys.get(kid) ?? null;
};

/** The token's claims, or null when it is not a fresh Thingtime token for this purpose. */
export const verifyToken = async (token, purpose, origin, now = Date.now()) => {
	const parts = typeof token === 'string' && token.length <= 4096 ? token.split('.') : [];
	if (parts.length !== 3) return null;
	let header, claims, signature;
	try {
		header = decode(parts[0]);
		claims = decode(parts[1]);
		signature = bytes(parts[2]);
	} catch {
		return null;
	}
	if (header?.alg !== 'ES256' || typeof header.kid !== 'string' || claims?.purpose !== purpose) return null;
	const { iat, exp, owner } = claims;
	const seconds = now / 1000;
	// A long-lived token is refused even when its signature is right.
	if (!Number.isFinite(iat) || !Number.isFinite(exp) || exp - iat > MAX_TOKEN_SECONDS || exp <= seconds || iat > seconds + 60) return null;
	if (typeof owner !== 'string' || !owner || owner.length > 128) return null;
	const key = await signingKey(origin, header.kid, now);
	if (!key) return null;
	const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
	return (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, signed)) ? claims : null;
};

/** One account's sockets. Holds who is connected and when each device was last here. */
export class LiveHub {
	constructor(state) {
		this.state = state;
		this.now = () => Date.now();
		// Answered by Cloudflare without waking this object.
		state.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	sockets(role) {
		return this.state.getWebSockets(role).filter((socket) => socket.readyState === undefined || socket.readyState === 1);
	}

	send(sockets, message) {
		const text = JSON.stringify(message);
		for (const socket of sockets) {
			try {
				socket.send(text);
			} catch {
				/* already closing: its close event tidies up */
			}
		}
	}

	async presence(deviceId, online) {
		const at = this.now();
		await this.state.storage.put(`seen:${deviceId}`, at);
		this.send(this.sockets('viewer'), { type: 'presence', deviceId, online, at });
	}

	async open(claims) {
		if (this.state.getWebSockets().length >= MAX_SOCKETS) return json({ ok: false, error: 'Too many live connections.' }, 429);
		const { 0: client, 1: server } = new WebSocketPair();
		const { role, deviceId } = claims;
		const earlier = role === 'device' ? this.state.getWebSockets(`device:${deviceId}`) : [];
		const firstViewer = role === 'viewer' && this.sockets('viewer').length === 0;
		this.state.acceptWebSocket(server, role === 'device' ? [role, `device:${deviceId}`] : [role]);
		server.serializeAttachment({ role, deviceId, at: this.now() });
		for (const socket of earlier) socket.close(CLOSE_REPLACED, 'Replaced by a newer connection');
		if (role === 'device') {
			await this.presence(deviceId, true);
			if (this.sockets('viewer').length) this.send([server], { type: 'watch', on: true });
		} else {
			const online = new Set(this.sockets('device').map((socket) => socket.deserializeAttachment()?.deviceId));
			const seen = await this.state.storage.list({ prefix: 'seen:' });
			this.send([server], { type: 'devices', devices: [...seen].map(([key, at]) => ({ deviceId: key.slice(5), online: online.has(key.slice(5)), at })) });
			if (firstViewer) this.send(this.sockets('device'), { type: 'watch', on: true });
		}
		if ((await this.state.storage.getAlarm()) == null) await this.state.storage.setAlarm(this.now() + MAX_SOCKET_MS);
		return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
	}

	async notify({ topic, deviceId }) {
		if (topic === 'revoked') {
			for (const socket of this.state.getWebSockets(`device:${deviceId}`)) socket.close(CLOSE_REVOKED, 'Device unpaired');
			await this.state.storage.delete(`seen:${deviceId}`);
			this.send(this.sockets('viewer'), { type: 'changed', topic, deviceId });
			return 0;
		}
		const targets = topic === 'commands' ? this.sockets(`device:${deviceId}`) : this.sockets('viewer');
		this.send(targets, topic === 'commands' ? { type: 'wake', topic } : { type: 'changed', topic, ...(deviceId ? { deviceId } : {}) });
		return targets.length;
	}

	async fetch(request) {
		const claims = JSON.parse(request.headers.get('x-live-claims'));
		if (new URL(request.url).pathname === '/open') return this.open(claims);
		return json({ ok: true, delivered: await this.notify(claims) });
	}

	// Clients have nothing to say here: everything they do goes through the API.
	webSocketMessage(socket) {
		socket.close(1008, 'Unexpected message');
	}

	async webSocketClose(socket, code) {
		try {
			// 1005 and 1006 are reported, never sent.
			socket.close(code >= 3000 ? code : 1000);
		} catch {
			/* already closed */
		}
		const { role, deviceId } = socket.deserializeAttachment() ?? {};
		const others = (tag) => this.sockets(tag).filter((other) => other !== socket);
		if (role === 'device' && !others(`device:${deviceId}`).length) {
			// An unpaired device was already forgotten.
			if ((await this.state.storage.get(`seen:${deviceId}`)) !== undefined) await this.presence(deviceId, false);
		}
		if (role === 'viewer' && !others('viewer').length) this.send(this.sockets('device'), { type: 'watch', on: false });
	}

	async webSocketError(socket) {
		await this.webSocketClose(socket, 1000);
	}

	async alarm() {
		const now = this.now();
		let next = null;
		for (const socket of this.state.getWebSockets()) {
			const until = (socket.deserializeAttachment()?.at ?? 0) + MAX_SOCKET_MS;
			if (until <= now) socket.close(1000, 'Reconnect');
			else next = Math.min(next ?? until, until);
		}
		if (next !== null) await this.state.storage.setAlarm(next);
	}
}

const DEVICE_ID = /^[A-Za-z0-9_-]{1,160}$/;
const TOPIC = /^[a-z][a-z-]{0,40}$/;
const validDevice = (value) => typeof value === 'string' && DEVICE_ID.test(value);

const forward = (env, path, request, claims) => {
	const headers = new Headers(request.headers);
	// Set, never appended: a caller cannot supply its own claims, and the
	// token goes no further than this Worker.
	headers.set('x-live-claims', JSON.stringify(claims));
	headers.delete('authorization');
	headers.set('sec-websocket-protocol', PROTOCOL);
	return env.LIVE.get(env.LIVE.idFromName(claims.owner)).fetch(new Request(INTERNAL + path, { headers }));
};

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === HEALTH_PATH) return json({ ok: true, service: 'thingtime-live', version: env.LIVE_VERSION ?? null, configured: Boolean(env.ORIGIN) });
		if (!env.ORIGIN) return json({ ok: false, error: 'Live link is not configured.' }, 503);
		try {
			if (url.pathname === CONNECT_PATH) {
				if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ ok: false, error: 'Expected a WebSocket.' }, 426);
				// The ticket travels as a subprotocol so it never appears in a URL or access log.
				const [protocol, ticket] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((part) => part.trim());
				const claims = protocol === PROTOCOL ? await verifyToken(ticket, 'live-connect', env.ORIGIN) : null;
				if (!claims || !(claims.role === 'viewer' || (claims.role === 'device' && validDevice(claims.deviceId)))) return json({ ok: false, error: 'Unauthorized.' }, 401);
				return await forward(env, '/open', request, { owner: claims.owner, role: claims.role, ...(claims.role === 'device' ? { deviceId: claims.deviceId } : {}) });
			}
			if (url.pathname === NOTIFY_PATH) {
				if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405);
				const claims = await verifyToken((request.headers.get('authorization') ?? '').replace(/^Bearer /, ''), 'live-notify', env.ORIGIN);
				if (!claims) return json({ ok: false, error: 'Unauthorized.' }, 401);
				const needsDevice = claims.topic === 'commands' || claims.topic === 'revoked';
				if (typeof claims.topic !== 'string' || !TOPIC.test(claims.topic) || (needsDevice || claims.deviceId !== undefined) && !validDevice(claims.deviceId)) return json({ ok: false, error: 'Invalid nudge.' }, 400);
				return await forward(env, '/notify', request, { owner: claims.owner, topic: claims.topic, deviceId: claims.deviceId });
			}
		} catch (error) {
			console.error('live link failed', error?.message);
			return json({ ok: false, error: 'Live link is unavailable.' }, 503);
		}
		return json({ ok: false, error: 'Not found.' }, 404);
	}
};
