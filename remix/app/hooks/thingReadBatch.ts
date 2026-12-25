import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';

export const THING_QUERIES_REQUIREMENTS = { 'api.things': '1.93.0' } as const;
/** Reads that start within this time share one request. */
const GATHER_MS = 20;
// Hosts and proxies refuse very long addresses, so a large set becomes several requests.
const MAX_URL_CHARS = 6000;

type Read = { query: Record<string, string>; alone: () => Promise<Response>; signal: AbortSignal; resolve: (answer: Response | Promise<Response>) => void; reject: (reason: unknown) => void };
type Group = { key: string; transport: typeof fetch; reads: Read[] };
export type ThingRead = {
	/** The parameters of one GET /api/v1/things. */
	query: Record<string, string>;
	/** Everything that decides whose answer this is: account, database, origin. Only equal headers share a request. */
	headers: Record<string, string>;
	signal: AbortSignal;
	transport?: typeof fetch;
	requireCapability?: typeof requireThingtimeCapability;
};

const groups: Group[] = [];
const address = (reads: Read[]) => `/api/v1/things?${new URLSearchParams({ queries: JSON.stringify(reads.map(read => read.query)) })}`;

const send = async (reads: Read[], headers: Record<string, string>, transport: typeof fetch) => {
	const open = reads.filter(read => !read.signal.aborted);
	if (open.length < 2) return open.forEach(read => read.resolve(read.alone()));
	// Two Components often ask for the same Thing at the same moment: read it once.
	const same = new Map<string, Read[]>();
	for (const read of open) { const key = JSON.stringify(read.query); same.set(key, [...(same.get(key) ?? []), read]); }
	const asked = Array.from(same.values());
	const controller = new AbortController();
	const cancel = () => { if (open.every(read => read.signal.aborted)) controller.abort(); };
	open.forEach(read => read.signal.addEventListener('abort', cancel));
	let results: unknown;
	try {
		const response = await transport(address(asked.map(([read]) => read)), { method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', headers, signal: controller.signal });
		if (response.ok) results = (await response.json())?.results;
	} catch { /* each read asks alone and gets its own answer or error */ }
	open.forEach(read => read.signal.removeEventListener('abort', cancel));
	asked.forEach((readers, index) => {
		const result = Array.isArray(results) ? results[index] : null;
		for (const read of readers) {
			if (read.signal.aborted) continue;
			read.resolve(typeof result?.status === 'number' ? new Response(JSON.stringify(result.body), { status: result.status }) : read.alone());
		}
	});
};

const flush = async (group: Group, headers: Record<string, string>, requireCapability: typeof requireThingtimeCapability) => {
	groups.splice(groups.indexOf(group), 1);
	const supported = group.reads.length > 1 && await requireCapability('api.things', THING_QUERIES_REQUIREMENTS['api.things']).then(() => true, () => false);
	const chunks: Read[][] = [[]];
	for (const read of group.reads) {
		const chunk = chunks[chunks.length - 1];
		if (chunk.length && (!supported || address([...chunk, read]).length > MAX_URL_CHARS)) chunks.push([read]);
		else chunk.push(read);
	}
	for (const chunk of chunks) void send(chunk, headers, group.transport);
};

/** Answers one read of GET /api/v1/things, sent together with the others that
 * start at the same moment for the same account. Nothing is kept: a read that
 * starts later is a new request, so a readback after a save is always fresh. */
export const readThingsTogether = ({ query, headers, signal, transport = fetch, requireCapability = requireThingtimeCapability }: ThingRead): Promise<Response> =>
	new Promise((resolve, reject) => {
		if (signal.aborted) return reject(signal.reason);
		signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		const alone = async () => transport(`/api/v1/things?${new URLSearchParams(query)}`, { method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', headers, signal });
		const key = JSON.stringify(headers);
		let group = groups.find(entry => entry.key === key && entry.transport === transport);
		if (!group) {
			const opened: Group = group = { key, transport, reads: [] };
			groups.push(opened);
			setTimeout(() => void flush(opened, headers, requireCapability), GATHER_MS);
		}
		group.reads.push({ query, alone, signal, resolve, reject });
	});
