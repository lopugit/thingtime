// Runs route calculations in a thread of their own. Import this file only with `import()`: it is
// then a file of its own in the server bundle, next to the code that starts it, and the thread runs
// that same file. Nothing else has to be packaged.

import { getHeapStatistics } from 'node:v8';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { WorkGuardError, createWorkGuard } from '~/utils/workGuard';
import { freeHeapBytes, sharedNow } from '../serverWorkGuard';
import { calculateRoute, type RouteAnswer, type RouteWork } from './routeCalculation';

type Task = { work: RouteWork; ends: Float64Array; heapBytes: number };
type Message = { answer: RouteAnswer; light: boolean } | { refused: WorkGuardError['reason'] };

const ROUTE_THREAD = 'thingtime-route-thread';
// A thread that still holds more than this when it is done is not used again.
const LIGHT_BYTES = 64 * 1024 * 1024;

/** A thread that waits for the next route. Starting one takes about 25 ms, and its first plan is slower. */
let idle: Worker | null = null;

// This clock stands still until the end, so the guard stops the work when it starts to move.
const guardUntil = (ends: Float64Array, freeBytes: () => number) => createWorkGuard({ holdMs: 0, now: () => Math.max(0, sharedNow() - ends[0]), freeBytes });

// An empty `env`: otherwise a thread gets a copy of the server's variables, secrets included.
const startThread = () => new Worker(new URL(import.meta.url), { workerData: ROUTE_THREAD, env: {} });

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
export function startRoute(work: RouteWork, ends: Float64Array, heapBytes: number) {
	// The development server is one file, and a thread would start all of it again. There, a route holds up other requests.
	if (import.meta.url === (globalThis as { __nitro_main__?: string }).__nitro_main__) return { answer: Promise.resolve().then(() => calculateRoute(work, guardUntil(ends, freeHeapBytes))), stop: async () => {} };
	const worker = idle ?? startThread();
	idle = null;
	worker.removeAllListeners();
	worker.ref();
	let again = false;
	const answer = new Promise<RouteAnswer>((resolve, reject) => {
		worker.once('message', (message: Message) => {
			if ('refused' in message) return reject(new WorkGuardError(message.refused));
			again = message.light;
			resolve(message.answer);
		});
		worker.once('error', (error: NodeJS.ErrnoException) => reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new WorkGuardError('memory') : error));
		worker.once('exit', () => reject(new Error('The route calculation ended without an answer.')));
	});
	worker.postMessage({ work, ends, heapBytes } satisfies Task);
	const stop = async () => { if (again && !idle) rest(worker); else await worker.terminate(); };
	return { answer, stop };
}

if (workerData === ROUTE_THREAD) parentPort!.on('message', ({ work, ends, heapBytes }: Task) => {
	const used = () => getHeapStatistics().used_heap_size;
	let message: Message;
	try { message = { answer: calculateRoute(work, guardUntil(ends, () => Math.max(0, heapBytes - used()))), light: used() < LIGHT_BYTES }; }
	catch (error) {
		if (!(error instanceof WorkGuardError)) throw error;
		message = { refused: error.reason };
	}
	parentPort!.postMessage(message);
});
