// Decides where and when a route is calculated: a small one at once in this process, any other in
// a thread, one at a time, so that a long plan never keeps other requests waiting.

import { getHeapStatistics } from 'node:v8';
import { HOST_RUN_MS, SERVER_HOLD_MS, WorkGuardError, createWorkGuard } from '~/utils/workGuard';
import { freeHeapBytes, sharedNow } from '../serverWorkGuard';
import { calculateRoute, type RouteAnswer, type RouteWork } from './routeCalculation';

// Up to these sizes a plan takes less time than starting a thread for it.
const SMALL_STOPS = 10;
const SMALL_SIZE = 20_000;
// Up to this size the first plan takes well under a second, and the search has a budget of its own.
const ORDINARY_SIZE = 1_000_000;
const ORDINARY_BYTES = 256 * 1024 * 1024;
/** Longest a calculation goes on when somebody else waits for the same turn. */
const SHARE_MS = HOST_RUN_MS / 3;
// The calculation ends itself. This is for one that does not, and still leaves time before the host ends the request.
const OVERTIME_MS = 5_000;

type Turn = { ownerId: string; ends: Float64Array; since: number; begin: () => void; drop: (error: Error) => void };

/** One turn at a time. People take turns, however many requests each of them has waiting. */
function createLane(now: () => number, crowded: () => boolean) {
	const waiting = new Map<string, Turn[]>();
	let current: Turn | null = null;
	/** Somebody else is waiting, so the calculation that has the turn gets its share and no more. */
	const share = () => {
		if (current && [...waiting.keys()].some(ownerId => ownerId !== current!.ownerId)) current.ends[0] = Math.min(current.ends[0], current.since + SHARE_MS);
	};
	const next = () => {
		current = null;
		const [first] = waiting;
		if (!first) return;
		const [ownerId, turns] = first;
		current = turns.shift()!;
		waiting.delete(ownerId);
		if (turns.length) waiting.set(ownerId, turns);
		current.since = now();
		share();
		current.begin();
	};
	return {
		take: (turn: Turn) => {
			waiting.set(turn.ownerId, [...waiting.get(turn.ownerId) ?? [], turn]);
			if (!current) return next();
			share();
			// Waiting requests hold memory. When it runs short, whoever has the most waiting loses the newest.
			if (crowded()) [...waiting.values()].reduce((most, turns) => turns.length > most.length ? turns : most).at(-1)!.drop(new WorkGuardError('memory'));
		},
		leave: (turn: Turn) => {
			if (current === turn) return next();
			const others = waiting.get(turn.ownerId)?.filter(other => other !== turn) ?? [];
			if (others.length) waiting.set(turn.ownerId, others); else waiting.delete(turn.ownerId);
		}
	};
}

const defaults = {
	load: (): Promise<Pick<typeof import('./routeWorker'), 'startRoute'>> => import('./routeWorker'), now: sharedNow, freeBytes: freeHeapBytes,
	/** Whether what waits, and everything else, fills half of the heap. */
	crowded: () => freeHeapBytes() < getHeapStatistics().heap_size_limit / 2
};
export function createRoutePlanner(options: Partial<typeof defaults> = {}) {
	const { load, now, freeBytes, crowded } = { ...defaults, ...options };
	// Two lanes, so an ordinary route never waits for a very large one, not even from the same person.
	const [ordinary, large] = [createLane(now, crowded), createLane(now, crowded)];
	/**
	 * Throws a WorkGuardError without a complete plan at `ends`, or without enough memory, and the
	 * reason of `signal` when that is aborted.
	 */
	return async (ownerId: string, work: RouteWork, ends: number, signal?: AbortSignal): Promise<RouteAnswer> => {
		const size = work.stops.length * (work.stops.length + (work.days?.each?.length ?? 0));
		if (work.stops.length <= SMALL_STOPS && size <= SMALL_SIZE) return calculateRoute(work, createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes }));
		const lane = size <= ORDINARY_SIZE ? ordinary : large;
		let begin!: () => void;
		let drop!: (error: Error) => void;
		const begun = new Promise<void>(resolve => { begin = resolve; });
		const dropped = new Promise<never>((_, reject) => { drop = reject; });
		const turn: Turn = { ownerId, ends: new Float64Array(new SharedArrayBuffer(8)).fill(ends), since: now(), begin, drop };
		const leave = () => drop(signal!.reason);
		const timer = setTimeout(() => drop(new WorkGuardError('time')), ends + OVERTIME_MS - now()).unref();
		signal?.addEventListener('abort', leave, { once: true });
		let route: ReturnType<Awaited<ReturnType<typeof load>>['startRoute']> | undefined;
		try {
			signal?.throwIfAborted();
			lane.take(turn);
			await Promise.race([begun, dropped]);
			const { startRoute } = await load();
			// Both lanes together stay within the heap that this process has left.
			const free = freeBytes();
			route = startRoute(work, turn.ends, lane === ordinary ? Math.min(free / 2, ORDINARY_BYTES) : free - ORDINARY_BYTES);
			return await Promise.race([route.answer, dropped]);
		} finally {
			clearTimeout(timer);
			signal?.removeEventListener('abort', leave);
			// The next one starts when the memory of this one is free. The answer does not wait for that.
			void Promise.resolve(route?.stop()).finally(() => lane.leave(turn));
		}
	};
}

export const planRoute = createRoutePlanner();
