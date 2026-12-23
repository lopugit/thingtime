/**
 * The page's end of the live link (cloudflare/live): one idle socket that says
 * when there is something new, so nothing here has to ask on a timer. It is
 * open only while the page is visible, and every message is a cue to make an
 * ordinary API read, never the data itself.
 */
export type LiveMessage =
	| { type: 'devices'; devices: Array<{ deviceId: string; online: boolean; at: number }> }
	| { type: 'presence'; deviceId: string; online: boolean; at: number }
	| { type: 'changed'; topic: string; deviceId?: string };
export type LiveTicket = { enabled: false } | { enabled: true; url: string; protocol: string; ticket: string };

export type LiveSocket = Pick<WebSocket, 'send' | 'close'> & {
	onopen: (() => void) | null;
	onmessage: ((event: { data: unknown }) => void) | null;
	onclose: ((event: { code: number }) => void) | null;
};
export type LiveLinkEnvironment = {
	ticket: () => Promise<LiveTicket>;
	connect: (url: string, protocols: string[]) => LiveSocket;
	visible: () => boolean;
	onVisibility: (listener: () => void) => () => void;
	setTimer: (run: () => void, ms: number) => unknown;
	clearTimer: (timer: any) => void;
	random?: () => number;
};

const PING_MS = 50_000;
/** A quick tab switch keeps the socket. */
const HIDDEN_GRACE_MS = 30_000;
const CLOSE_REPLACED = 4000;

/** 5 s, 10 s, 20 s … up to an hour, spread out so clients do not return together. */
export const liveRetryMs = (failures: number, random = Math.random) => Math.min(3_600_000, 5_000 * 2 ** Math.min(failures, 20)) * (0.75 + random() / 2);

const parse = (data: unknown): LiveMessage | null => {
	if (typeof data !== 'string' || data === 'pong') return null;
	try {
		const message = JSON.parse(data);
		return message && ['devices', 'presence', 'changed'].includes(message.type) ? message : null;
	} catch {
		return null;
	}
};

/** Opens the link and keeps it open while the page is visible. Returns the stop function. */
export const openLiveLink = (env: LiveLinkEnvironment, on: { message: (message: LiveMessage) => void; connected: (connected: boolean) => void }): (() => void) => {
	let socket: LiveSocket | null = null;
	let opening = false;
	let stopped = false;
	let failures = 0;
	let answered = true;
	let retry: unknown = null;
	let ping: unknown = null;
	let hide: unknown = null;
	const cancel = (timer: unknown) => { if (timer !== null) env.clearTimer(timer); };

	const drop = () => {
		cancel(ping);
		ping = null;
		if (!socket) return;
		const old = socket;
		socket = null;
		old.onopen = old.onmessage = old.onclose = null;
		old.close();
		on.connected(false);
	};
	const retryLater = () => {
		cancel(retry);
		retry = env.setTimer(() => { retry = null; void open(); }, liveRetryMs(failures++, env.random));
	};
	const keepAlive = () => {
		ping = env.setTimer(() => {
			// No answer since the last ping: the connection is gone without a close.
			if (!answered) { drop(); return retryLater(); }
			answered = false;
			socket?.send('ping');
			keepAlive();
		}, PING_MS);
	};
	const open = async () => {
		if (stopped || socket || opening || !env.visible()) return;
		cancel(retry);
		retry = null;
		opening = true;
		let ticket: LiveTicket;
		try {
			ticket = await env.ticket();
		} catch {
			if (!stopped) retryLater();
			return;
		} finally {
			opening = false;
		}
		// Off is an answer, not a failure: the next return to the page asks again.
		if (stopped || !ticket.enabled || !env.visible()) return;
		const current = env.connect(ticket.url, [ticket.protocol, ticket.ticket]);
		socket = current;
		answered = true;
		current.onopen = () => { failures = 0; on.connected(true); keepAlive(); };
		current.onmessage = (event) => {
			answered = true;
			const message = parse(event.data);
			if (message) on.message(message);
		};
		current.onclose = (event) => { drop(); if (!stopped && event.code !== CLOSE_REPLACED) retryLater(); };
	};
	const visibility = () => {
		cancel(hide);
		hide = null;
		if (env.visible()) {
			failures = 0;
			void open();
		} else hide = env.setTimer(() => { hide = null; cancel(retry); retry = null; drop(); }, HIDDEN_GRACE_MS);
	};
	const unsubscribe = env.onVisibility(visibility);
	void open();
	return () => {
		stopped = true;
		unsubscribe();
		cancel(retry);
		cancel(hide);
		drop();
	};
};
