import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { EXPECTED_DATA_PLANE_HEADER } from '~/utils/dataPlane';

// The app shell reads several saved pages by key on every load and every focus:
// the app layout, the navbar, the drawer and its menu. Reads that are asked for
// before a request leaves go out in it together, equal ones once.
//
// A read never joins a request that has already left, because a save may have
// happened since. The one exception is askWebpagesAhead: the navbar and the
// drawer arrive as modules of their own a moment after the layout, so the layout
// asks for their pages as well, and their first read takes that answer.

/** Who is asking, and in which database. The request carries both, so the server
 * refuses it (409) when another tab changed the session cookie meanwhile. */
export type WebpageReader = { viewerId: string; dataPlane: string | null };
export type WebpageAnswer = { status: number; body: any };

type Read = { answer: Promise<WebpageAnswer>; resolve: (answer: WebpageAnswer) => void; reject: (reason: unknown) => void; waiting: number };
type Group = { reads: Map<string, Read>; stop?: AbortController };

const PATH = '/api/v1/webpages/resolve';
// Ids in one request, for the length of its address; more go in another request.
const IDS_PER_REQUEST = 50;
// The age at which a shell page is read again on focus (useShellDocument).
const AHEAD_MS = 15_000;

const gathering = new Map<string, Group>();
const ahead = new Map<string, Promise<WebpageAnswer>>();
const readerKey = ({ viewerId, dataPlane }: WebpageReader) => JSON.stringify([viewerId, dataPlane]);

export const readWebpageAnswer = async (response: Response): Promise<WebpageAnswer> => ({ status: response.status, body: await response.json().catch(() => null) });

/** The answer for one caller, who may leave without ending the read for others. */
const until = (answer: Promise<WebpageAnswer>, signal?: AbortSignal, left?: () => void) =>
	new Promise<WebpageAnswer>((resolve, reject) => {
		const leave = () => {
			reject(signal!.reason);
			left?.();
		};
		if (signal?.aborted) return leave();
		signal?.addEventListener('abort', leave, { once: true });
		void answer.then(resolve, reject).finally(() => signal?.removeEventListener('abort', leave));
	});

const send = async (key: string, group: Group, reader: WebpageReader) => {
	// A task, not a microtask: listeners of one focus event each end with a microtask checkpoint.
	await new Promise((resolve) => setTimeout(resolve));
	// ids= is new in 1.46.0.
	const together = await requireThingtimeCapability('api.webpages-resolve', '1.46.0').then(() => true, () => false);
	gathering.delete(key);
	const reads = [...group.reads];
	if (!reads.length) return;
	const { signal } = (group.stop = new AbortController());
	const headers = { Accept: 'application/json', 'X-Thingtime-Expected-Actor': reader.viewerId, ...(reader.dataPlane ? { [EXPECTED_DATA_PLANE_HEADER]: reader.dataPlane } : {}) };
	const get = (query: string) => fetch(`${PATH}?${query}`, { credentials: 'include', cache: 'no-store', headers, signal }).then(readWebpageAnswer);
	// One page, or a server from before 1.46.0: the single form.
	if (!together || reads.length === 1) {
		for (const [id, read] of reads) get(`id=${encodeURIComponent(id)}`).then(read.resolve, read.reject);
		return;
	}
	for (let start = 0; start < reads.length; start += IDS_PER_REQUEST) {
		const asked = reads.slice(start, start + IDS_PER_REQUEST);
		get(`ids=${asked.map(([id]) => encodeURIComponent(id)).join(',')}`).then(
			({ status, body }) => {
				const pages: { id: string; status: number; body: unknown }[] | null = status === 200 && Array.isArray(body?.pages) ? body.pages : null;
				// A refusal of the request (429, 409) is the answer for each page of it.
				for (const [id, read] of asked) read.resolve(pages ? (pages.find((page) => page?.id === id) ?? { status: 0, body: null }) : { status: status === 200 ? 0 : status, body });
			},
			(reason) => asked.forEach(([, read]) => read.reject(reason))
		);
	}
};

/** One page by its key or id (without a comma or a link key), in one request with
 * what else is asked for at the same moment. `ahead` accepts the answer of
 * askWebpagesAhead: for a first read only, never for a read after a change. */
export const readWebpageTogether = (id: string, reader: WebpageReader, options: { signal?: AbortSignal; ahead?: boolean } = {}): Promise<WebpageAnswer> => {
	const { signal } = options;
	const key = readerKey(reader);
	const early = options.ahead ? ahead.get(`${key} ${id}`) : undefined;
	if (early) return until(early, signal);
	if (signal?.aborted) return Promise.reject(signal.reason);
	let group = gathering.get(key);
	if (!group) {
		gathering.set(key, (group = { reads: new Map() }));
		void send(key, group, reader);
	}
	const { reads } = group, from = group;
	let read = reads.get(id);
	if (!read) {
		const made = { waiting: 0 } as Read;
		made.answer = new Promise((resolve, reject) => Object.assign(made, { resolve, reject }));
		reads.set(id, (read = made));
	}
	const mine = read;
	mine.waiting += 1;
	return until(mine.answer, signal, () => {
		if (--mine.waiting) return;
		reads.delete(id);
		if (!reads.size) from.stop?.abort();
	});
};

const forget = () => ahead.clear();

/** Asks now for pages whose own hosts arrive shortly. A save forgets the answers. */
export const askWebpagesAhead = (ids: readonly string[], reader: WebpageReader): void => {
	window.addEventListener('thingtime:webpage-saved', forget);
	window.addEventListener('thingtime:settings-document-saved', forget);
	for (const id of ids) {
		const key = `${readerKey(reader)} ${id}`;
		if (ahead.has(key)) continue;
		const answer = readWebpageTogether(id, reader);
		answer.catch(() => undefined);
		ahead.set(key, answer);
		setTimeout(() => ahead.get(key) === answer && ahead.delete(key), AHEAD_MS);
	}
};
