import { fail, MapsError, type ProviderCall, type RoadLine } from './types';
import type { MapCoordinate } from '~/schemas/maps';

/** Where a provider is reached. The origin is fixed in code: no caller can name another host. */
export type ProviderHost = {
	origin: string; name: string; timeoutMs: number; needsKey: boolean;
	/** The statuses that mean "these locations cannot be processed", answered as 422. */
	unprocessable: number[];
};

/** One JSON request to a provider. Error texts name the provider and never the request or its answer. */
export async function providerJson(host: ProviderHost, path: string, params: Record<string, string>, { transport, signal }: ProviderCall, headers: Record<string, string> = {}, body?: unknown): Promise<any> {
	const { origin, name } = host;
	const url = new URL(path, origin);
	if (url.origin !== origin) return fail(500, 'Map service configuration is invalid.');
	for (const [param, value] of Object.entries(params)) url.searchParams.set(param, value);
	const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(host.timeoutMs)]) : AbortSignal.timeout(host.timeoutMs);
	try {
		requestSignal.throwIfAborted();
		const response = await transport(url, { method: body === undefined ? 'GET' : 'POST', headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', credentials: 'omit', cache: 'no-store', signal: requestSignal });
		requestSignal.throwIfAborted();
		if (!response.ok) {
			if (response.status === 429) return fail(429, `${name} rate limit reached. Try again shortly.`);
			if (host.needsKey && (response.status === 401 || response.status === 403)) return fail(409, `${name} rejected the selected credential or its API permissions.`);
			if (host.unprocessable.includes(response.status)) return fail(422, `${name} could not process these locations.`);
			return fail(502, `${name} is unavailable. Try again shortly.`);
		}
		const reader = response.body?.getReader();
		if (!reader) return fail(502, `${name} returned an empty response.`);
		const chunks: Uint8Array[] = [];
		try {
			for (;;) {
				const next = await reader.read();
				requestSignal.throwIfAborted();
				if (next.done) break;
				chunks.push(next.value);
			}
		} finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
		return JSON.parse(Buffer.concat(chunks).toString('utf8'));
	} catch (error) {
		if (error instanceof MapsError) throw error;
		if (signal?.aborted) return fail(499, 'Map request was cancelled.');
		return fail(502, `${name} could not be reached. Try again shortly.`);
	}
}

/** Runs every job with a few in flight; the first failure cancels the rest. */
export async function providerJobs<T>(jobs: ((signal: AbortSignal) => Promise<T>)[], concurrency: number, signal?: AbortSignal): Promise<T[]> {
	const stop = new AbortController();
	const shared = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
	const results: T[] = new Array(jobs.length);
	let next = 0;
	const worker = async () => {
		while (next < jobs.length && !shared.aborted) { const index = next++; results[index] = await jobs[index](shared); }
	};
	try { await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker)); }
	catch (error) { stop.abort(); throw error; }
	if (signal?.aborted) return fail(499, 'Map request was cancelled.');
	return results;
}

/** One line along the roads through each path, in order. A path longer than `size` points is asked for in
 * pieces that share an end point, and all paths share one set of provider jobs.
 * With `each`, a path the provider cannot route answers its own error and the other paths keep their lines. */
export async function joinedLines(paths: MapCoordinate[][], size: number, piece: (part: MapCoordinate[], signal: AbortSignal) => Promise<RoadLine>, concurrency: number, signal?: AbortSignal, each = false): Promise<(RoadLine | MapsError)[]> {
	const jobs: ((signal: AbortSignal) => Promise<RoadLine | MapsError>)[] = [];
	const parts = paths.map(path => {
		const points = path.filter((point, index) => !index || point.join() !== path[index - 1].join());
		const first = jobs.length;
		for (let start = 0; start < points.length - 1; start += size - 1) {
			const part = points.slice(start, start + size);
			jobs.push(async (jobSignal: AbortSignal) => {
				try { return await piece(part, jobSignal); }
				catch (error) {
					// A 422 is about the points of this path. A rate limit, a refused credential or an outage is about every path.
					if (each && error instanceof MapsError && error.status === 422) return error;
					throw error;
				}
			});
		}
		return { start: points[0], first, end: jobs.length };
	});
	const answers = await providerJobs(jobs, concurrency, signal);
	return parts.map(({ start, first, end }) => {
		const pieces = answers.slice(first, end);
		const refused = pieces.find((answer): answer is MapsError => answer instanceof MapsError);
		if (refused) return refused;
		const roads = pieces as RoadLine[];
		return {
			coordinates: roads.length ? roads.flatMap(({ coordinates: line }, index) => index && line[0].join() === roads[index - 1].coordinates.at(-1)!.join() ? line.slice(1) : line) : [start, start],
			meters: roads.reduce((total, road) => total + road.meters, 0), seconds: roads.reduce((total, road) => total + road.seconds, 0)
		};
	});
}

/** A pause that a cancelled request ends at once, with a rejection. */
export const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
	const timer = setTimeout(done, ms);
	function done() { clearTimeout(timer); signal?.removeEventListener('abort', done); if (signal?.aborted) reject(signal.reason); else resolve(); }
	signal?.addEventListener('abort', done, { once: true });
	if (signal?.aborted) done();
});

/** A gate for a provider that allows little: jobs run one at a time for this server instance, whoever asks,
 * and start at least `gapMs` apart. `wait` is the pause; a test passes its own. */
export function oneAtATime(gapMs = 0, wait: typeof pause = pause) {
	let last: Promise<unknown> = Promise.resolve();
	let startedAt = -Infinity;
	return <T>(job: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
		const run = last.then(async () => {
			const left = startedAt + gapMs - performance.now();
			if (left > 0) await wait(left, signal).catch(() => fail(499, 'Map request was cancelled.'));
			startedAt = performance.now();
			return job();
		});
		last = run.catch(() => {});
		return run;
	};
}
