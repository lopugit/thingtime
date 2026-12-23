// Runs route calculations in a thread of their own. Import this file only with `import()`: it is
// then a file of its own in the server bundle, next to the code that starts it, and the thread runs
// that same file. Nothing else has to be packaged.

import { getHeapStatistics } from 'node:v8';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { WorkGuardError, createWorkGuard } from '~/utils/workGuard';
import { freeHeapBytes, sharedNow } from '../serverWorkGuard';
import { calculateRoute, type RouteAnswer, type RouteWork } from './routeCalculation';

type Task = { work: RouteWork; ends: Float64Array; heapBytes: number };
type Message = 'ready' | { answer: RouteAnswer; light: boolean } | { refused: WorkGuardError['reason'] };

const ROUTE_THREAD = 'thingtime-route-thread';
// A thread that still holds more than this when it is done is not used again.
const LIGHT_BYTES = 64 * 1024 * 1024;
// A thread that has not reported by then does not work on this host.
const START_MS = 10_000;
/** Longest a route may hold this process when no thread can be started. */
const HERE_MS = 15_000;

/** A thread that waits for the next route. Starting one takes about 25 ms, and its first plan is slower. */
let idle: Worker | null = null;

// This clock stands still until the end, so the guard stops the work when it starts to move.
const guardUntil = (ends: Float64Array, freeBytes: () => number) => createWorkGuard({ holdMs: 0, now: () => Math.max(0, sharedNow() - ends[0]), freeBytes });

// An empty `env`: otherwise a thread gets a copy of the server's variables, secrets included.
const startThread = () => new Worker(new URL(import.meta.url), { workerData: ROUTE_THREAD, env: {} });

const planHere = async (work: RouteWork, ends: Float64Array) => calculateRoute(work, guardUntil(ends, freeHeapBytes));

function rest(worker: Worker) {
	worker.removeAllListeners();
	// Without a listener, an error in the idle thread would end the whole process.
	worker.on('error', () => {});
	worker.once('exit', () => { if (idle === worker) idle = null; });
	worker.unref();
	idle = worker;
}

/**
 * `ends[0]` is shared memory: the time at which the calculation stops can be moved while it runs.
 * The work guard keeps the thread within `heapBytes`. The `resourceLimits` of a thread are no help
 * here: when some built-in functions reach them, V8 ends the whole process.
 */
export function startRoute(work: RouteWork, ends: Float64Array, heapBytes: number, thread = startThread) {
	// The development server is one file, and a thread would start all of it again. There, a route holds up other requests.
	if (import.meta.url === (globalThis as { __nitro_main__?: string }).__nitro_main__) return { answer: planHere(work, ends), stop: async () => {} };
	// A route is never refused because this host has no threads: then it holds up other requests, as it did before.
	const withoutThread = (error: unknown) => {
		console.error('[maps] A route thread did not start, so the server process plans the route itself.', error);
		return planHere(work, Float64Array.of(Math.min(ends[0], sharedNow() + HERE_MS)));
	};
	const kept = thread === startThread ? idle : null;
	let worker: Worker;
	try { worker = kept ?? thread(); } catch (error) { return { answer: withoutThread(error), stop: async () => {} }; }
	if (kept) idle = null;
	worker.removeAllListeners();
	worker.ref();
	let again = false;
	// From here on, an error belongs to the calculation and fails it.
	let started = !!kept;
	let slow: ReturnType<typeof setTimeout> | undefined;
	const answer = new Promise<RouteAnswer>((resolve, reject) => {
		const failed = (error: NodeJS.ErrnoException) => {
			if (started) return reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new WorkGuardError('memory') : error);
			started = true;
			clearTimeout(slow);
			void worker.terminate();
			resolve(withoutThread(error));
		};
		if (!started) slow = setTimeout(failed, START_MS, new Error('The route thread did not report in time.'));
		worker.on('message', (message: Message) => {
			if (message === 'ready') { started = true; return clearTimeout(slow); }
			if ('refused' in message) return reject(new WorkGuardError(message.refused));
			again = message.light;
			resolve(message.answer);
		});
		worker.on('error', failed);
		worker.once('exit', () => failed(new Error('The route calculation ended without an answer.')));
	});
	worker.postMessage({ work, ends, heapBytes } satisfies Task);
	const stop = async () => {
		started = true;
		clearTimeout(slow);
		if (again && !idle) rest(worker); else await worker.terminate();
	};
	return { answer, stop };
}

let starts: Promise<boolean> | null = null;

/** Whether this server can start a route thread. A "no" is asked again after a minute. */
export function routeThreadsStart(thread = startThread) {
	if (import.meta.url === (globalThis as { __nitro_main__?: string }).__nitro_main__) return Promise.resolve(false);
	return starts ??= new Promise<boolean>(resolve => {
		const worker = thread();
		const slow = setTimeout(done, 3000, false);
		function done(yes: boolean) {
			clearTimeout(slow);
			worker.removeAllListeners();
			worker.on('error', () => {});
			resolve(yes);
			void worker.terminate();
		}
		worker.once('message', () => done(true));
		worker.on('error', () => done(false));
		worker.once('exit', () => done(false));
	}).catch(() => false).then(yes => {
		if (!yes) setTimeout(() => { starts = null; }, 60_000).unref();
		return yes;
	});
}

if (workerData === ROUTE_THREAD) {
	parentPort!.on('message', ({ work, ends, heapBytes }: Task) => {
		const used = () => getHeapStatistics().used_heap_size;
		let message: Message;
		try { message = { answer: calculateRoute(work, guardUntil(ends, () => Math.max(0, heapBytes - used()))), light: used() < LIGHT_BYTES }; }
		catch (error) {
			if (!(error instanceof WorkGuardError)) throw error;
			message = { refused: error.reason };
		}
		parentPort!.postMessage(message);
	});
	parentPort!.postMessage('ready' satisfies Message);
}
