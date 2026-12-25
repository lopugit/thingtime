import { json } from '~/api/http';

// Below the hosts' response limit (4.5 MB), with room for one more answer.
const FULL_BYTES = 3_000_000;
const AT_ONCE = 8;

const invalid = (error: string) => json({ ok: false, error }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });

/** Several independent reads of GET /api/v1/things in one request. Each one is
 * the same call with the same credentials, so it is authorized, rate limited and
 * answered exactly as if it was sent alone, and none can fail another. A null
 * result was not read here (the answer is full, or the read broke): ask alone. */
export const thingQueries = async (request: Request, read: (args: { request: Request }) => Promise<Response>): Promise<Response> => {
	const url = new URL(request.url);
	if (Array.from(url.searchParams.keys()).length !== 1) return invalid('queries cannot be combined with other parameters');
	let queries: unknown;
	try { queries = JSON.parse(url.searchParams.get('queries')!); } catch { /* refused below */ }
	if (!Array.isArray(queries) || !queries.length || queries.some(query => !query || typeof query !== 'object' || Array.isArray(query) ||
		'queries' in query || Object.values(query).some(value => typeof value !== 'string')))
		return invalid('queries must be a JSON array of objects with text values, each the parameters of one read');

	const results: ({ status: number; body: unknown } | null)[] = queries.map(() => null);
	const headers = new Headers({ 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' });
	let next = 0, bytes = 0;
	const work = async () => {
		while (next < results.length && bytes < FULL_BYTES) {
			const index = next++;
			try {
				request.signal.throwIfAborted();
				url.search = new URLSearchParams(queries[index]).toString();
				const response = await read({ request: new Request(url, { headers: request.headers, signal: request.signal }) });
				// Asked alone, a server fault is logged and answered as it always was.
				if (response.status >= 500) continue;
				const text = await response.text();
				// The credential is the same for every read, so its CORS grant is too.
				response.headers.forEach((value, name) => { if (name.startsWith('access-control-')) headers.set(name, value); });
				const size = Buffer.byteLength(text);
				if (bytes && bytes + size > FULL_BYTES) { bytes = FULL_BYTES; continue; }
				bytes += size;
				results[index] = { status: response.status, body: JSON.parse(text) };
			} catch { /* stays null */ }
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, results.length) }, work));
	return json({ ok: true, results }, { headers });
};
