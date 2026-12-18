import { lookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { Readable } from 'node:stream';
import { isBlockedLopuProviderHostname } from '../lopu/userVaultCore';
import { isPublicUnicastAddress } from '../network/publicAddress';
import {
	buildLinkPreview,
	directMediaPreview,
	extractPageMetadata,
	knownOembedEndpoint,
	parseOembed,
	sniffHtmlCharset,
	type LinkPreview,
	type PageMetadata
} from './linkPreviewCore';

// Server-side link unfurling for the Editor.js link-preview block. This is the
// one place Thingtime fetches a user-supplied URL for previews, so every hop
// is guarded:
//   - http(s) on default ports only, no credentials;
//   - every DNS answer must be public unicast and the socket is pinned to the
//     vetted address (no rebinding between check and connect);
//   - redirects are followed manually and each hop is re-validated;
//   - no cookies, auth headers, referrer or pooled connections;
//   - a short overall deadline and a bounded read of the document head
//     (a processing budget, not a product limit: only <head> metadata is used).

export const LINK_PREVIEW_READ_BYTES = 1024 * 1024;
const OEMBED_READ_BYTES = 256 * 1024;
const MAX_REDIRECTS = 5;
const DEADLINE_MS = 10_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; ThingtimeLinkPreview/1.0; +https://thingtime.com)';

export class LinkPreviewFetchError extends Error {
	constructor(
		message: string,
		readonly code: 'NOT_PUBLIC' | 'UNREACHABLE' | 'UNSUPPORTED' | 'TIMEOUT'
	) {
		super(message);
	}
}

type Lookup = (hostname: string, options: { all: true; verbatim: true }) => Promise<Array<{ address: string; family: number }>>;
type Requester = (url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void) => { on: (event: 'error', listener: (error: Error) => void) => unknown; end: () => void };
export type LinkPreviewDeps = { lookup: Lookup; http: Requester; https: Requester };
const defaults: LinkPreviewDeps = {
	lookup: lookup as unknown as Lookup,
	http: httpRequest as unknown as Requester,
	https: httpsRequest as unknown as Requester
};

type FetchedDocument = { finalUrl: string; status: number; contentType: string; body: Buffer };

const resolvePinned = async (url: URL, deps: LinkPreviewDeps, signal: AbortSignal) => {
	if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) throw new LinkPreviewFetchError('Only public web links can be previewed.', 'NOT_PUBLIC');
	if (url.port && url.port !== '80' && url.port !== '443') throw new LinkPreviewFetchError('Only standard web ports can be previewed.', 'NOT_PUBLIC');
	const hostname = url.hostname.replace(/^\[|\]$/g, '');
	if (isBlockedLopuProviderHostname(hostname)) throw new LinkPreviewFetchError('Private network links cannot be previewed.', 'NOT_PUBLIC');
	const literal = isIP(hostname);
	let addresses: Array<{ address: string; family: number }>;
	try {
		addresses = literal ? [{ address: hostname, family: literal }] : await deps.lookup(hostname, { all: true, verbatim: true });
	} catch {
		throw new LinkPreviewFetchError('That website could not be found.', 'UNREACHABLE');
	}
	signal.throwIfAborted();
	if (!addresses.length || addresses.some((row) => !isPublicUnicastAddress(row.address) || isIP(row.address) !== row.family))
		throw new LinkPreviewFetchError('Private network links cannot be previewed.', 'NOT_PUBLIC');
	return addresses[0];
};

const decoded = (response: IncomingMessage): Readable => {
	const encoding = String(response.headers['content-encoding'] || 'identity').toLowerCase().trim();
	if (encoding === 'gzip' || encoding === 'x-gzip') return response.pipe(createGunzip());
	if (encoding === 'deflate') return response.pipe(createInflate());
	if (encoding === 'br') return response.pipe(createBrotliDecompress());
	if (encoding === 'identity' || encoding === '') return response;
	throw new LinkPreviewFetchError('That link uses an unsupported encoding.', 'UNSUPPORTED');
};

/** One guarded GET following up to MAX_REDIRECTS re-validated redirects. */
export const fetchPublicDocument = async (
	start: string,
	options: { accept: string; maxBytes: number; signal: AbortSignal; stopAtHeadEnd?: boolean },
	deps: LinkPreviewDeps = defaults
): Promise<FetchedDocument> => {
	let next = new URL(start);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
		const url = next;
		const pinned = await resolvePinned(url, deps, options.signal);
		const requester = url.protocol === 'https:' ? deps.https : deps.http;
		const result = await new Promise<FetchedDocument | { redirect: string }>((resolve, reject) => {
			const request = requester(
				url,
				{
					method: 'GET',
					agent: false,
					signal: options.signal,
					maxHeaderSize: 32 * 1024,
					headers: { 'User-Agent': USER_AGENT, Accept: options.accept, 'Accept-Language': 'en;q=0.9, *;q=0.5', 'Accept-Encoding': 'gzip, deflate, br' },
					lookup: ((_host: string, lookupOptions: { all?: boolean }, callback: (...args: unknown[]) => void) =>
						lookupOptions?.all ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family)) as RequestOptions['lookup']
				},
				(response) => {
					void (async () => {
						try {
							const status = response.statusCode ?? 0;
							const location = response.headers.location;
							if (status >= 300 && status < 400 && location) {
								response.resume();
								resolve({ redirect: new URL(location, url).href });
								return;
							}
							const contentType = String(response.headers['content-type'] || '').toLowerCase();
							// Direct media links need only the response type, never the bytes.
							if (/^(image|video|audio)\//.test(contentType)) {
								response.destroy();
								resolve({ finalUrl: url.href, status, contentType, body: Buffer.alloc(0) });
								return;
							}
							const stream = decoded(response);
							const chunks: Buffer[] = [];
							let size = 0;
							for await (const chunk of stream) {
								const buffer = Buffer.from(chunk as Uint8Array);
								const room = options.maxBytes - size;
								chunks.push(room < buffer.length ? buffer.subarray(0, room) : buffer);
								size += Math.min(room, buffer.length);
								if (size >= options.maxBytes) break;
								if (options.stopAtHeadEnd && /<\/head\s*>|<body[\s>]/i.test(buffer.toString('latin1'))) break;
							}
							response.destroy();
							resolve({ finalUrl: url.href, status, contentType, body: Buffer.concat(chunks, size) });
						} catch (error) {
							response.destroy();
							reject(error);
						}
					})();
				}
			);
			request.on('error', reject);
			request.end();
		}).catch((error: unknown) => {
			if (error instanceof LinkPreviewFetchError) throw error;
			if (options.signal.aborted) throw new LinkPreviewFetchError('The website took too long to answer.', 'TIMEOUT');
			throw new LinkPreviewFetchError('That website could not be reached.', 'UNREACHABLE');
		});
		if ('redirect' in result) {
			next = new URL(result.redirect);
			continue;
		}
		return result;
	}
	throw new LinkPreviewFetchError('That link redirects too many times.', 'UNREACHABLE');
};

const decodeBody = (body: Buffer, contentType: string): string => {
	const declared = /charset\s*=\s*["']?([a-z0-9_.:-]+)/i.exec(contentType)?.[1] ?? sniffHtmlCharset(body.subarray(0, 4096).toString('latin1'));
	try {
		return new TextDecoder(declared || 'utf-8').decode(body);
	} catch {
		return new TextDecoder('utf-8').decode(body);
	}
};

const fetchOembed = async (endpoint: string, signal: AbortSignal, deps: LinkPreviewDeps, pageUrl: string): Promise<PageMetadata | null> => {
	try {
		const response = await fetchPublicDocument(endpoint, { accept: 'application/json', maxBytes: OEMBED_READ_BYTES, signal }, deps);
		if (response.status !== 200) return null;
		return parseOembed(JSON.parse(decodeBody(response.body, response.contentType)), pageUrl);
	} catch (error) {
		if (signal.aborted) throw error;
		return null;
	}
};

// Previews depend only on the public URL (never on the viewer), so a short
// per-process memo stops repeated pastes of one link refetching it.
const MEMO_MS = 15 * 60_000;
const MEMO_ENTRIES = 500;
const memo = new Map<string, { at: number; preview: LinkPreview }>();
const remember = (url: string, preview: LinkPreview) => {
	memo.delete(url);
	memo.set(url, { at: Date.now(), preview });
	while (memo.size > MEMO_ENTRIES) memo.delete(memo.keys().next().value as string);
};

export const clearLinkPreviewMemo = () => memo.clear();

/** Unfurl one already-validated http(s) URL (see parseLinkPreviewRequest). */
export const fetchLinkPreview = async (url: string, parent?: AbortSignal, deps: LinkPreviewDeps = defaults): Promise<LinkPreview> => {
	const cached = memo.get(url);
	if (cached && Date.now() - cached.at < MEMO_MS) return cached.preview;
	const timeout = AbortSignal.timeout(DEADLINE_MS);
	const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;

	// Known media providers answer through their public oEmbed endpoint first.
	const known = knownOembedEndpoint(url);
	if (known) {
		const oembed = await fetchOembed(known, signal, deps, url);
		if (oembed?.title) {
			const preview = buildLinkPreview(url, url, oembed);
			remember(url, preview);
			return preview;
		}
	}

	const page = await fetchPublicDocument(
		url,
		{ accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', maxBytes: LINK_PREVIEW_READ_BYTES, signal, stopAtHeadEnd: true },
		deps
	);
	if (page.status >= 400 && page.status !== 401 && page.status !== 403)
		throw new LinkPreviewFetchError(`That page answered with HTTP ${page.status}.`, 'UNREACHABLE');
	const media = directMediaPreview(page.finalUrl, page.contentType);
	if (media) {
		const preview = { ...media, url, ...(page.finalUrl !== url ? { canonicalUrl: page.finalUrl } : {}) };
		remember(url, preview);
		return preview;
	}
	if (!/^(text\/html|application\/xhtml\+xml)/.test(page.contentType) && page.contentType)
		throw new LinkPreviewFetchError('That link is not a web page.', 'UNSUPPORTED');
	const metadata = extractPageMetadata(decodeBody(page.body, page.contentType), page.finalUrl);
	const discovered = metadata.oembedUrl && (!metadata.image || !metadata.title) ? await fetchOembed(metadata.oembedUrl, signal, deps, page.finalUrl) : null;
	const preview = buildLinkPreview(url, page.finalUrl, metadata, ...(discovered ? [discovered] : []));
	remember(url, preview);
	return preview;
};
