import { lookup } from 'node:dns/promises';
import type { IncomingHttpHeaders } from 'node:http';
import { request } from 'node:https';
import { outboundRequest } from '../network/outboundRequest';
import { isBlockedLopuProviderHostname } from './userVaultCore';
import { parseLopuNetworkRequest } from './networkCore';

export const LOPU_NETWORK_RESPONSE_BYTES = 256 * 1024;
const contentTypeOf = (headers: IncomingHttpHeaders) => String(headers['content-type'] || 'text/plain').toLowerCase();

// Lopu's own choices on top of the shared transport: its request shape, 15
// seconds, 256 KiB and uncompressed text. Redirects are never followed and
// ambiguous mutations are never retried.
export async function lopuNetworkRequest(raw: unknown, signal?: AbortSignal, deps = { lookup, request }) {
	const input = parseLopuNetworkRequest(raw);
	if (isBlockedLopuProviderHostname(new URL(input.url).hostname)) throw new Error('Private network destinations are not allowed.');
	const answer = await outboundRequest(
		input.url,
		{
			method: input.method,
			headers: { accept: 'text/html, application/json, text/plain, */*', ...input.headers, 'accept-encoding': 'identity' },
			body: input.body,
			signal,
			timeoutMs: 15_000,
			maxBytes: LOPU_NETWORK_RESPONSE_BYTES,
			accept: ({ headers }) => {
				if (
					!/^(text\/|application\/(json|xml|[^;]+\+json))/.test(contentTypeOf(headers)) ||
					(headers['content-encoding'] && headers['content-encoding'] !== 'identity')
				)
					throw new Error('Only uncompressed text, HTML, XML and JSON responses are supported.');
			}
		},
		deps
	);
	return { url: input.url, status: answer.status, contentType: contentTypeOf(answer.headers), body: answer.body.toString('utf8') };
}
