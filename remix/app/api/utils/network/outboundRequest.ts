import { lookup } from 'node:dns/promises';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { WorkGuard } from '../../../utils/workGuard';
import { isPublicUnicastAddress } from './publicAddress';

// One transport for outbound requests: HTTPS to public addresses only. The name
// is resolved once per hop, every answer must be public, and the socket connects
// to the address that was checked. It adds no cookie and no header of its own;
// callers choose their headers, limits and accepted content types.

export class OutboundRequestError extends Error {
	constructor(message: string, readonly code: 'address' | 'redirect' | 'encoding' | 'size' | 'lookup-timeout') {
		super(message);
		this.name = 'OutboundRequestError';
	}
}

export type OutboundHead = { url: string; status: number; headers: IncomingHttpHeaders };
export type OutboundAnswer = OutboundHead & { body: Buffer };
export type OutboundOptions = {
	method?: string;
	headers?: Record<string, string>;
	body?: string;
	signal?: AbortSignal;
	/** For the whole call: every lookup, every hop and the reading of the answer. */
	timeoutMs: number;
	/** Size of the answer after unpacking. */
	maxBytes: number;
	/** Hops a GET or HEAD may follow. Without it every 3xx answer is refused. */
	redirects?: number;
	/** Sees the final answer before its body is read. Throw to refuse it. */
	accept?: (head: OutboundHead) => void;
	/** Counts the answer while it arrives, before anybody parses it. */
	guard?: Pick<WorkGuard, 'allocate'>;
};
export type OutboundDeps = { lookup: typeof lookup; request: typeof request };

const DECODERS = new Map<string, () => NodeJS.ReadWriteStream>([
	['gzip', createGunzip],
	['x-gzip', createGunzip],
	['deflate', createInflate],
	['br', createBrotliDecompress]
]);
// What a hop to another origin still receives. A caller's other headers can
// carry a key under any name.
const CROSS_ORIGIN_HEADERS = ['accept', 'accept-encoding', 'accept-language', 'user-agent'];

const checkedAddress = async (url: URL, signal: AbortSignal, deps: OutboundDeps) => {
	if (url.protocol !== 'https:' || url.username || url.password)
		throw new OutboundRequestError('Only HTTPS addresses without credentials are supported.', 'address');
	signal.throwIfAborted();
	const hostname = url.hostname.replace(/^\[|\]$/g, '');
	const literal = isIP(hostname);
	let onAbort = () => {};
	const addresses = literal
		? [{ address: hostname, family: literal }]
		: await Promise.race([
				deps.lookup(hostname, { all: true, verbatim: true }),
				new Promise<never>((_, reject) => {
					onAbort = () => reject(new OutboundRequestError('DNS lookup timed out.', 'lookup-timeout'));
					signal.addEventListener('abort', onAbort, { once: true });
				})
		  ]).finally(() => signal.removeEventListener('abort', onAbort));
	signal.throwIfAborted();
	if (!addresses.length || addresses.some((item) => !isPublicUnicastAddress(item.address)))
		throw new OutboundRequestError('The URL must resolve only to public addresses.', 'address');
	return addresses[0];
};

const unpacked = (response: IncomingMessage): Readable => {
	const encoding = String(response.headers['content-encoding'] || 'identity')
		.trim()
		.toLowerCase();
	if (encoding === 'identity') return response;
	const decoder = DECODERS.get(encoding);
	if (!decoder) throw new OutboundRequestError('The answer uses an unsupported encoding.', 'encoding');
	// The reader of the unpacked stream sees a failure of either stream.
	return pipeline(response, decoder(), () => {}) as unknown as Readable;
};

const readBody = async (stream: Readable, { maxBytes, guard }: OutboundOptions) => {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of stream) {
		size += chunk.length;
		if (size > maxBytes)
			throw new OutboundRequestError(`Response exceeds ${maxBytes % 1024 ? `${maxBytes} bytes` : `${maxBytes / 1024} KiB`}.`, 'size');
		// The pieces and the joined answer exist at the same time.
		guard?.allocate(size * 2);
		chunks.push(Buffer.from(chunk));
	}
	return Buffer.concat(chunks, size);
};

export const outboundRequest = async (
	start: string | URL,
	options: OutboundOptions,
	deps: OutboundDeps = { lookup, request }
): Promise<OutboundAnswer> => {
	const method = options.method ?? 'GET';
	const timeout = AbortSignal.timeout(options.timeoutMs);
	const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
	let url = new URL(start);
	let headers = { ...options.headers };
	for (let hop = 0; ; hop += 1) {
		const target = url;
		const sentHeaders = headers;
		const address = await checkedAddress(target, signal, deps);
		const receive = async (response: IncomingMessage): Promise<OutboundAnswer | { location: string }> => {
			const status = response.statusCode ?? 0;
			if (status >= 300 && status < 400) {
				if (!options.redirects || (method !== 'GET' && method !== 'HEAD'))
					throw new OutboundRequestError('Redirect refused. Request the final public URL explicitly.', 'redirect');
				if (response.headers.location) {
					if (hop >= options.redirects) throw new OutboundRequestError('The URL redirects too many times.', 'redirect');
					return { location: response.headers.location };
				}
			}
			const head = { url: target.href, status, headers: response.headers };
			options.accept?.(head);
			return { ...head, body: method === 'HEAD' ? Buffer.alloc(0) : await readBody(unpacked(response), options) };
		};
		const answer = await new Promise<Awaited<ReturnType<typeof receive>>>((resolve, reject) => {
			const sent = deps.request(
				target,
				{
					method,
					headers: sentHeaders,
					agent: false,
					signal,
					// The socket takes the checked address, not a second answer for the name.
					lookup: (_host, lookupOptions, callback) =>
						lookupOptions.all ? callback(null, [address]) : callback(null, address.address, address.family)
				},
				(response) => {
					void receive(response)
						.then(resolve, reject)
						.finally(() => response.destroy());
				}
			);
			sent.on('error', reject);
			sent.end(options.body);
		});
		if (!('location' in answer)) return answer;
		url = new URL(answer.location, target);
		if (url.origin !== target.origin)
			headers = Object.fromEntries(Object.entries(sentHeaders).filter(([name]) => CROSS_ORIGIN_HEADERS.includes(name.toLowerCase())));
	}
};
