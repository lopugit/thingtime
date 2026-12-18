// 🔎 Lopu network inspector — the page's per-reply trace store.
//
// One trace per Lopu turn (keyed by its requestId), held in memory in THIS
// tab for exactly as long as the chat store keeps that turn: begun before the
// turn's request is sent, fed by the AI task transport (worker frames or the
// in-page fallback), by `traceLopuDirectFetch` for streamed requests and by
// the NDJSON reader's raw lines, and dropped when the store forgets or evicts
// the turn or the account changes. Nothing here is persisted or sent anywhere.
//
// Arrays are appended in place and a per-trace version is bumped, so a long
// stream of deltas never copies the whole history per event; listeners are
// notified once per microtask.

import {
	createLopuExchangeRecorder,
	createLopuStreamMasker,
	foldLopuStreamLine,
	lopuStreamLine,
	type LopuHttpExchange,
	type LopuStreamLine,
	type LopuStreamSummaryRow
} from './lopuHttpTraceCore';

export type LopuHttpTrace = {
	requestId: string;
	startedAt: number;
	endedAt: number | null;
	exchanges: LopuHttpExchange[];
	lines: LopuStreamLine[];
	// the short view's folded stream, kept up to date as lines arrive
	stream: LopuStreamSummaryRow[];
	version: number;
};

const traces = new Map<string, LopuHttpTrace & { index: Map<string, number> }>();
const listeners = new Set<() => void>();
let notifyScheduled = false;

const notify = () => {
	if (notifyScheduled) return;
	notifyScheduled = true;
	queueMicrotask(() => {
		notifyScheduled = false;
		listeners.forEach((listener) => {
			try {
				listener();
			} catch {
				// one broken subscriber must not starve the others
			}
		});
	});
};

const touch = (trace: LopuHttpTrace) => {
	trace.version += 1;
	notify();
};

export const subscribeLopuHttpTrace = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const getLopuHttpTrace = (requestId: string | null | undefined): LopuHttpTrace | null => (requestId ? (traces.get(requestId) ?? null) : null);

/** A number that changes whenever the trace does (0 = no trace) — a useSyncExternalStore snapshot. */
export const getLopuHttpTraceVersion = (requestId: string | null | undefined): number => getLopuHttpTrace(requestId)?.version ?? 0;

export const hasLopuHttpTrace = (requestId: string | null | undefined): boolean => !!getLopuHttpTrace(requestId);

/** True while a begun trace is still collecting — the transport opts in on this. */
export const isLopuHttpTraceActive = (requestId: string | null | undefined): boolean => {
	const trace = getLopuHttpTrace(requestId);
	return !!trace && trace.endedAt === null;
};

export const beginLopuHttpTrace = (requestId: string): void => {
	const existing = traces.get(requestId);
	if (existing) {
		// a retried send under the same operation id keeps its history
		existing.endedAt = null;
		touch(existing);
		return;
	}
	const trace = { requestId, startedAt: Date.now(), endedAt: null, exchanges: [], lines: [], stream: [], version: 1, index: new Map<string, number>() };
	traces.set(requestId, trace);
	notify();
};

export const endLopuHttpTrace = (requestId: string): void => {
	const trace = traces.get(requestId);
	if (!trace || trace.endedAt !== null) return;
	trace.endedAt = Date.now();
	touch(trace);
};

export const recordLopuHttpExchange = (requestId: string, exchange: LopuHttpExchange): void => {
	const trace = traces.get(requestId);
	if (!trace || !exchange || typeof exchange.id !== 'string') return;
	const at = trace.index.get(exchange.id);
	if (at === undefined) {
		trace.index.set(exchange.id, trace.exchanges.length);
		trace.exchanges.push(exchange);
	} else trace.exchanges[at] = exchange;
	touch(trace);
};

export const recordLopuStreamLine = (requestId: string, raw: string): void => {
	const trace = traces.get(requestId);
	if (!trace || !raw.trim()) return;
	const line = lopuStreamLine(trace.lines.length, Date.now(), raw);
	trace.lines.push(line);
	foldLopuStreamLine(trace.stream, line);
	touch(trace);
};

export const dropLopuHttpTrace = (requestId: string): void => {
	if (traces.delete(requestId)) notify();
};

/** Keep only the traces of turns the chat store still holds. */
export const retainLopuHttpTraces = (requestIds: Iterable<string>): void => {
	const keep = new Set(requestIds);
	let changed = false;
	for (const id of [...traces.keys()]) {
		if (keep.has(id)) continue;
		traces.delete(id);
		changed = true;
	}
	if (changed) notify();
};

export const clearLopuHttpTraces = (): void => {
	if (!traces.size) return;
	traces.clear();
	notify();
};

const requestIdOfBody = (body: BodyInit | null | undefined): string | null => {
	if (typeof body !== 'string') return null;
	try {
		const parsed = JSON.parse(body);
		return typeof parsed?.requestId === 'string' ? parsed.requestId : null;
	} catch {
		return null;
	}
};

/**
 * `fetch` for a request whose response body IS the stream (a device turn, or
 * a reply the AI task transport does not take). Without an active trace it is
 * plain `fetch`. With one, the exchange is recorded and the body is teed: the
 * caller reads one branch as before while the other fills in the inspector.
 */
export const traceLopuDirectFetch = async (url: string, init: RequestInit = {}, fetcher: typeof fetch = fetch): Promise<Response> => {
	const requestId = requestIdOfBody(init.body);
	if (!requestId || !isLopuHttpTraceActive(requestId)) return fetcher(url, init);
	const record = createLopuExchangeRecorder((exchange) => recordLopuHttpExchange(requestId, exchange));
	const handle = record('direct', init.method || 'GET', url, { headers: init.headers ?? null, body: typeof init.body === 'string' ? init.body : null });
	let response: Response;
	try {
		response = await fetcher(url, init);
	} catch (error) {
		handle.fail(error);
		throw error;
	}
	if (!response.body) {
		handle.respond(response, null);
		return response;
	}
	const [mine, theirs] = response.body.tee();
	handle.respond(response, '', { streaming: true });
	void (async () => {
		const reader = mine.getReader();
		const decoder = new TextDecoder();
		const mask = createLopuStreamMasker();
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				handle.append(mask(decoder.decode(value, { stream: true })));
			}
			handle.append(mask(decoder.decode()));
			handle.finish();
		} catch (error) {
			handle.fail(error);
		}
	})();
	return new Response(theirs, { status: response.status, statusText: response.statusText, headers: response.headers });
};
