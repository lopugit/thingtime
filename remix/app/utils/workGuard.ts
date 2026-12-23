// Runaway guards. These are NOT product limits: they never look at how many
// items, characters or elements somebody has. They notice when one piece of
// synchronous work has held a whole server process or browser tab, or is about
// to ask for more memory than the process has, and stop that piece of work so
// other people's requests keep being answered. Limits on what people can build
// live in api/utils/subscriptions/featureLimits.ts.

/** Longest one calculation may hold a shared server process without a pause. */
export const SERVER_HOLD_MS = 5_000;
/** Longest planning one route may hold it: about 3.4 s of searching, and the first plan of thousands of stops. */
export const ROUTE_HOLD_MS = 15_000;
/** Reading a saved page's references happens on every visit, so it stops sooner. */
export const SERVER_SCAN_MS = 1_000;
/** Longest a visit waits while a page's saved references are looked up. */
export const SHARED_READ_MS = 30_000;
/** A tab that cannot be touched for this long is offered "Keep drawing". */
export const BROWSER_HOLD_MS = 4_000;
/** The host ends a request at 300 s (scripts/patch-vercel-output.mjs). Stopping
 * a run 15 s sooner leaves time to save its outcome. */
export const HOST_RUN_MS = 285_000;
/** How long the host lets one request run. */
export const HOST_REQUEST_MS = 300_000;

export class WorkGuardError extends Error {
	constructor(readonly reason: 'time' | 'memory') {
		super(reason === 'time' ? 'This work held the process for too long without a pause' : 'This work needs more memory than is free');
		this.name = 'WorkGuardError';
	}
}

/** Whether this is a guard that ran out of time. Work that already has an answer can then give that one. */
export const isOutOfTime = (error: unknown) => error instanceof WorkGuardError && error.reason === 'time';

export type WorkGuard = { step: () => void; allocate: (bytes: number) => void; resume: () => void };

const CLOCK_EVERY = 1024;
const SMALL_ALLOCATION = 16 * 1024 * 1024;
// Below this, the process is about to fail for everybody on it.
const MEMORY_RESERVE = 96 * 1024 * 1024;

export const createWorkGuard = (options: { holdMs: number; freeBytes?: () => number; now?: () => number }): WorkGuard => {
	const now = options.now ?? Date.now;
	let since = now();
	let steps = 0;
	return {
		/** Call after anything asynchronous: other work had its turn. */
		resume: () => { since = now(); },
		step: () => {
			if (++steps % CLOCK_EVERY) return;
			if (now() - since > options.holdMs) throw new WorkGuardError('time');
			if (options.freeBytes && options.freeBytes() < MEMORY_RESERVE) throw new WorkGuardError('memory');
		},
		allocate: (bytes) => {
			if (bytes > SMALL_ALLOCATION && options.freeBytes && bytes > options.freeBytes() / 2) throw new WorkGuardError('memory');
		}
	};
};
