// 🔎 Lopu network inspector — the capture contract (pure: no React, no DOM).
//
// A Lopu reply is not one request. The page POSTs the turn, the AI task
// gateway answers 202 with a task, and an observer (the SharedWorker, or the
// page itself when the worker is unavailable) polls the task's saved output
// until it ends. A desktop/device turn streams NDJSON straight back instead.
// This module describes those exchanges the same way wherever they are
// captured — inside the worker, on the page, or in a unit test — so the ⓘ
// beside "Thinking…" can show what actually crossed the wire.
//
// Redaction happens at capture, before an exchange leaves the transport:
// credential-like JSON values (a Confirm card's signed grant `token`, any
// `*secret*`, `*password*`, `*apiKey*` …) are masked with same-length dots,
// credential-like headers are masked, and URLs go through the DevKit log's
// `redactUrl`. The vocabulary is narrower than the DevKit request log's on
// purpose: streamed events legitimately carry `code` (component source, gate
// codes) and `usage.*Tokens` counts, which are exactly what an inspector is
// for. Masking is same-length so a streamed body can be masked chunk by chunk
// and still line up with the bytes it describes.

import { redactUrl } from '~/hooks/apiRequestLog';

export type LopuHttpHeaderList = Array<[name: string, value: string]>;

// start = the turn's POST, poll = an AI task output read, direct = a request
// whose response body is the NDJSON stream itself
export type LopuHttpRole = 'start' | 'poll' | 'direct';

export type LopuHttpExchange = {
	id: string;
	role: LopuHttpRole;
	sentAt: number;
	// null until the response head (or a failure) arrives
	durationMs: number | null;
	method: string;
	url: string;
	requestHeaders: LopuHttpHeaderList;
	requestBody: string | null;
	// 0 while waiting, or when no response arrived (network error / abort)
	status: number;
	statusText: string;
	responseHeaders: LopuHttpHeaderList;
	responseBody: string | null;
	// true while a streamed body is still arriving
	streaming: boolean;
	error: string | null;
};

export type LopuStreamLine = {
	index: number;
	at: number;
	// the event's `type` ('delta', 'tool_use', …), 'invalid' for a line that is not JSON
	type: string;
	// the masked raw line (the full view)
	line: string;
	// what the event says, worked out once when it arrives (the short view)
	text: string;
};

// ——— masking ———————————————————————————————————————————————————————————————

const MASK = '•';

// "<key containing a credential word>": "<string value>" — the value may be
// cut off at a chunk edge (no closing quote yet), and may end in a lone
// backslash for the same reason.
const SECRET_JSON_VALUE = /("[^"\\]*(?:token|secret|password|passwd|authorization|cookie|api[_-]?key|credential|private[_-]?key)[^"\\]*"\s*:\s*")((?:[^"\\]|\\.?)*)/gi;
const SECRET_HEADER = /authorization|cookie|token|secret|password|api[_-]?key|credential/i;

/** Mask every credential-like string value in JSON text, keeping its length. */
export const maskLopuJsonSecrets = (text: string): string =>
	text.replace(SECRET_JSON_VALUE, (_match, prefix: string, value: string) => prefix + MASK.repeat(value.length));

/**
 * A chunk-by-chunk masker for an NDJSON stream. Every event is one line, so a
 * secret can only straddle chunks inside the current, unfinished line: each
 * chunk is masked together with that carried line and only the chunk's own
 * (same-length) slice is returned.
 */
export const createLopuStreamMasker = () => {
	let carry = '';
	return (chunk: string): string => {
		if (!chunk) return chunk;
		const combined = carry + chunk;
		const masked = maskLopuJsonSecrets(combined);
		carry = combined.slice(combined.lastIndexOf('\n') + 1);
		return masked.slice(combined.length - chunk.length);
	};
};

export const lopuHeaderList = (headers: HeadersInit | Headers | undefined | null): LopuHttpHeaderList => {
	if (!headers) return [];
	const list: LopuHttpHeaderList = [];
	try {
		new Headers(headers as HeadersInit).forEach((value, name) => list.push([name, SECRET_HEADER.test(name) ? MASK.repeat(Math.min(value.length, 8)) : value]));
	} catch {
		return [];
	}
	return list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
};

// ——— capture ———————————————————————————————————————————————————————————————

const STATUS_TEXT: Record<number, string> = {
	200: 'OK',
	201: 'Created',
	202: 'Accepted',
	204: 'No Content',
	304: 'Not Modified',
	400: 'Bad Request',
	401: 'Unauthorized',
	402: 'Payment Required',
	403: 'Forbidden',
	404: 'Not Found',
	409: 'Conflict',
	410: 'Gone',
	413: 'Content Too Large',
	422: 'Unprocessable Content',
	429: 'Too Many Requests',
	500: 'Internal Server Error',
	502: 'Bad Gateway',
	503: 'Service Unavailable',
	504: 'Gateway Timeout'
};

// HTTP/2 responses carry no reason phrase, so fill in the standard one.
export const lopuStatusText = (status: number, given?: string | null): string => (given && given.trim()) || STATUS_TEXT[status] || '';

export type LopuExchangeHandle = {
	/** The response head arrived; `body` is the (already masked) body text, or null while it streams. */
	respond: (response: Pick<Response, 'status' | 'statusText' | 'headers'>, body: string | null, options?: { streaming?: boolean }) => void;
	/** More of a streamed body arrived (masked by the caller). */
	append: (text: string) => void;
	/** The streamed body ended. */
	finish: () => void;
	fail: (error: unknown) => void;
};

/**
 * Records exchanges for one observer run. Each change re-emits the whole
 * (small, structured-clonable) exchange under a stable id; the receiver
 * upserts by id. The run prefix keeps ids unique when a worker failure makes
 * the page resume the same task with a fresh recorder.
 */
export const createLopuExchangeRecorder = (
	emit: (exchange: LopuHttpExchange) => void,
	clock: { now: () => number; elapsed: () => number } = { now: () => Date.now(), elapsed: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) }
) => {
	const run = Math.random().toString(36).slice(2, 8);
	let sequence = 0;
	return (role: LopuHttpRole, method: string, url: string, init?: { headers?: HeadersInit | null; body?: string | null }): LopuExchangeHandle => {
		const started = clock.elapsed();
		const exchange: LopuHttpExchange = {
			id: `${run}-${++sequence}`,
			role,
			sentAt: clock.now(),
			durationMs: null,
			method: method.toUpperCase(),
			url: redactUrl(url),
			requestHeaders: lopuHeaderList(init?.headers),
			requestBody: typeof init?.body === 'string' ? maskLopuJsonSecrets(init.body) : null,
			status: 0,
			statusText: '',
			responseHeaders: [],
			responseBody: null,
			streaming: false,
			error: null
		};
		const publish = () => {
			try {
				emit({ ...exchange });
			} catch {
				// an inspector must never break the reply it describes
			}
		};
		publish();
		return {
			respond: (response, body, options) => {
				exchange.status = response.status;
				exchange.statusText = lopuStatusText(response.status, response.statusText);
				exchange.responseHeaders = lopuHeaderList(response.headers);
				exchange.responseBody = body;
				exchange.streaming = options?.streaming === true;
				exchange.durationMs = Math.max(0, Math.round(clock.elapsed() - started));
				publish();
			},
			append: (text) => {
				if (!text) return;
				exchange.responseBody = (exchange.responseBody ?? '') + text;
				publish();
			},
			finish: () => {
				if (!exchange.streaming) return;
				exchange.streaming = false;
				publish();
			},
			fail: (error) => {
				const aborted = error instanceof Error && error.name === 'AbortError';
				exchange.error = aborted ? 'Stopped' : error instanceof Error ? error.message || error.name : String(error ?? 'Request failed');
				exchange.streaming = false;
				if (exchange.durationMs === null) exchange.durationMs = Math.max(0, Math.round(clock.elapsed() - started));
				publish();
			}
		};
	};
};

/**
 * The display body for an AI task output read: the response JSON with its
 * `output` slice replaced by the stream-masked slice (same length, so the
 * offsets in the body still describe it).
 */
export const lopuTaskPollBody = (parsed: unknown, maskedOutput: string | null): string => {
	const value = parsed && typeof parsed === 'object' && maskedOutput !== null ? { ...(parsed as Record<string, unknown>), output: maskedOutput } : parsed;
	return maskLopuJsonSecrets(JSON.stringify(value));
};

// ——— presentation (short + full views, copy) ————————————————————————————————

const pathOf = (url: string): string => {
	try {
		const parsed = new URL(url, 'https://thingtime.invalid');
		return parsed.origin === 'https://thingtime.invalid' ? `${parsed.pathname}${parsed.search}` : url;
	} catch {
		return url;
	}
};

const parseJson = (text: string | null): unknown => {
	if (!text) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

const count = (value: number) => value.toLocaleString('en-US');

/** "202 Accepted", "pending", "failed" — the status column of the short view. */
export const describeLopuExchangeStatus = (exchange: LopuHttpExchange): string => {
	if (exchange.status) return `${exchange.status}${exchange.statusText ? ` ${exchange.statusText}` : ''}`;
	if (exchange.error) return exchange.error === 'Stopped' ? 'stopped' : 'failed';
	return 'pending';
};

/** One-line meaning of a response, e.g. "task 1a2b running · +1,284 chars". */
export const describeLopuExchangeResult = (exchange: LopuHttpExchange): string => {
	if (exchange.error) return exchange.error;
	if (!exchange.status) return 'waiting for a response…';
	if (exchange.role === 'direct') {
		const length = exchange.responseBody?.length ?? 0;
		return `${exchange.streaming ? 'streaming NDJSON' : 'NDJSON stream'} · ${count(length)} chars`;
	}
	const body = parseJson(exchange.responseBody) as Record<string, unknown> | undefined;
	if (!body || typeof body !== 'object') return exchange.responseBody ? `${count(exchange.responseBody.length)} chars` : 'empty body';
	if (typeof body.error === 'string' && body.error) return `${typeof body.code === 'string' ? `${body.code} · ` : ''}${body.error}`;
	const task = body.task && typeof body.task === 'object' ? (body.task as Record<string, unknown>) : null;
	const parts: string[] = [];
	if (task) parts.push(`task ${String(task.id ?? '?')} ${String(task.status ?? '')}`.trim());
	if (typeof body.output === 'string') parts.push(body.output.length ? `+${count(body.output.length)} chars` : 'no new output');
	if (typeof body.offset === 'number' && typeof body.length === 'number') parts.push(`read ${count(body.offset)} of ${count(body.length)}`);
	return parts.join(' · ') || `${count(exchange.responseBody?.length ?? 0)} chars`;
};

export const describeLopuExchangeRequest = (exchange: LopuHttpExchange): string => `${exchange.method} ${pathOf(exchange.url)}`;

const COALESCED = new Set(['delta', 'thinking', 'tool_input_delta']);

export type LopuStreamSummaryRow = {
	type: string;
	// consecutive same-type lines folded into this row
	count: number;
	at: number;
	text: string;
};

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const describeEvent = (type: string, event: Record<string, unknown>): string => {
	switch (type) {
		case 'accepted':
			return [event.chatId ? `chat ${str(event.chatId).slice(0, 8)}` : '', event.continuation ? 'continuation' : 'saved'].filter(Boolean).join(' · ');
		case 'meta':
			return [str(event.label) || str(event.model), str(event.provider), event.chatId ? `chat ${str(event.chatId).slice(0, 8)}` : ''].filter(Boolean).join(' · ');
		case 'delta':
		case 'thinking':
			return str(event.text);
		case 'tool_input_delta':
			return `${str(event.name)} ${str(event.partial)}`;
		case 'tool_use_start':
		case 'tool_use':
			return str(event.name);
		case 'tool_result':
			return `${str(event.name)} ${event.ok === false ? '✗' : '✓'} ${str(event.summary)}`.trim();
		case 'patch':
			return `${Array.isArray(event.ops) ? event.ops.length : 0} ops → ${str(event.target) || 'active'}${event.persisted ? ' (saved)' : ''}`;
		case 'thing':
			return `${str(event.kind)} ${str(event.id)}`.trim();
		case 'navigate':
			return str(event.path);
		case 'confirm':
			return `${str(event.name)} waits for your Confirm`;
		case 'error':
			return `${str(event.message)}${event.retryable ? ' (retryable)' : ''}`;
		case 'done': {
			const usage = asRecord(event.usage);
			const tokens = typeof usage.inputTokens === 'number' || typeof usage.outputTokens === 'number' ? `${count(Number(usage.inputTokens ?? 0))} in / ${count(Number(usage.outputTokens ?? 0))} out tokens` : '';
			return [str(event.stopReason), tokens].filter(Boolean).join(' · ');
		}
		default:
			return '';
	}
};

/** Parse a raw NDJSON line into the inspector's record (masked, described once). */
export const lopuStreamLine = (index: number, at: number, raw: string): LopuStreamLine => {
	const line = maskLopuJsonSecrets(raw);
	let type = 'invalid';
	let event: Record<string, unknown> = {};
	try {
		const parsed = JSON.parse(line);
		if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
			type = parsed.type;
			event = parsed;
		}
	} catch {
		// keep 'invalid' — the reader skips it too
	}
	return { index, at, type, line, text: type === 'invalid' ? line : describeEvent(type, event) };
};

// a folded tool-input row reads "<name> <all partial JSON so far>"
const continuation = (line: LopuStreamLine): string => (line.type === 'tool_input_delta' ? line.text.slice(line.text.indexOf(' ') + 1) : line.text);

/**
 * Add one line to the short view's stream (in place): consecutive text-like
 * events (delta, thinking, tool input) fold into one row with their joined
 * text; every other event is its own row.
 */
export const foldLopuStreamLine = (rows: LopuStreamSummaryRow[], line: LopuStreamLine): void => {
	const previous = rows[rows.length - 1];
	if (previous && previous.type === line.type && COALESCED.has(line.type)) {
		previous.count += 1;
		previous.text += continuation(line);
		return;
	}
	rows.push({ type: line.type, count: 1, at: line.at, text: line.text });
};

export const summarizeLopuStream = (lines: readonly LopuStreamLine[]): LopuStreamSummaryRow[] => {
	const rows: LopuStreamSummaryRow[] = [];
	for (const line of lines) foldLopuStreamLine(rows, line);
	return rows;
};

const prettyBody = (body: string | null): string => {
	if (body === null) return '';
	const parsed = parseJson(body);
	return parsed === undefined ? body : JSON.stringify(parsed, null, 2);
};

const headerText = (headers: LopuHttpHeaderList) => headers.map(([name, value]) => `${name}: ${value}`).join('\n');

/** One exchange as raw HTTP text — the full view and the copied trace. */
export const formatLopuExchangeText = (exchange: LopuHttpExchange): string => {
	const request = [`→ ${exchange.method} ${exchange.url}`, headerText(exchange.requestHeaders)].filter(Boolean).join('\n');
	const requestBody = exchange.requestBody !== null ? `\n\n${prettyBody(exchange.requestBody)}` : '';
	const timing = exchange.durationMs !== null ? ` · ${count(exchange.durationMs)} ms` : '';
	const responseLine = exchange.status
		? `← HTTP ${exchange.status}${exchange.statusText ? ` ${exchange.statusText}` : ''}${timing}${exchange.streaming ? ' · streaming' : ''}`
		: exchange.error
			? `← no response${timing} · ${exchange.error}`
			: '← waiting for a response…';
	const response = [responseLine, headerText(exchange.responseHeaders)].filter(Boolean).join('\n');
	const responseBody = exchange.responseBody !== null ? `\n\n${exchange.role === 'direct' ? exchange.responseBody : prettyBody(exchange.responseBody)}` : '';
	const error = exchange.status && exchange.error ? `\n\n✗ ${exchange.error}` : '';
	return `${request}${requestBody}\n\n${response}${responseBody}${error}`;
};

/** The whole reply's trace as text (Copy). */
export const formatLopuTraceText = (trace: { requestId: string; exchanges: readonly LopuHttpExchange[]; lines: readonly LopuStreamLine[] }): string => {
	const exchanges = trace.exchanges.map(formatLopuExchangeText).join('\n\n────────\n\n');
	const stream = trace.lines.map((line) => line.line).join('\n');
	return `Lopu reply ${trace.requestId}\n\n${exchanges || '(no HTTP exchanges captured)'}\n\n════════ stream (${count(trace.lines.length)} NDJSON lines) ════════\n\n${stream}`;
};
