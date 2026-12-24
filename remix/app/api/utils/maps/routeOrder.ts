// Orders the stops of one route. Pure and dependency-free: no I/O, no provider,
// no stop limit. Times are seconds from midnight; indexes refer to `stops`.

import { isOutOfTime, type WorkGuard } from '~/utils/workGuard';

export type RouteStop = {
	/** Row/column of this stop in the matrices. Stops at one address share it. */
	location: number;
	serviceSeconds?: number;
	bufferSeconds?: number;
	windowStart?: number;
	windowEnd?: number;
	/** 1 is the most important. Absent means no priority. */
	priority?: number;
	/** Only days from `firstDay` to `lastDay`, counted from 0. Used by planRouteDays() alone. */
	firstDay?: number;
	lastDay?: number;
	/** Only these days, in order. An empty list is a stop that no day can take. */
	onDays?: number[];
};
export type RouteProblem = {
	seconds: number[][];
	meters: number[][];
	stops: RouteStop[];
	/** [before, after] pairs of stop indexes. */
	rules: [number, number][];
	fixedStart: boolean;
	fixedEnd: boolean;
	roundtrip: boolean;
	departAt: number;
	/** `tiered` only changes how planRouteDays() fills the days: inside a day the order is the cheapest one. */
	priorityMode: 'prefer' | 'strict' | 'tiered';
	/** Tiered: how much later than its best place a stop may end up for a less important one. */
	tolerance?: { days: number; seconds?: number };
};
export type RouteVisit = { stop: number; arrive: number; start: number; depart: number; wait: number; late: number; travel: number; meters: number };
export type RouteSchedule = { visits: RouteVisit[]; returnLeg: { travel: number; meters: number } | null; finish: number };
export type RouteConflict = { kind: 'cycle' | 'fixed-start' | 'fixed-end' | 'priority' | 'date'; stops: number[] };

/** Bounds improvement only: every stop is placed first, for as long as `guard` allows. */
export const ROUTE_ORDER_BUDGET_MS = 1_500;
// Objective weights, all relative to one second of travel. Lateness dominates,
// so windows are met whenever the search can find a way to meet them.
export const LATE_WEIGHT = 1_000;
export const WAIT_WEIGHT = 0.2;
// A priority-1 stop reached one second sooner is worth one second of travel,
// priority 2 half of that, and so on.
export const priorityWeight = (priority: number) => 1 / priority;
// The work limit counts moves weighed and legs walked, so an unhurried machine gives the same
// answer every time. The clock is only the backstop for a slow one.
export const WORK_PER_MS = 10_000;
const CLOCK_EVERY = 256;
export const EPSILON = 1e-6;

/** Whole numbers from 0 up to `limit`. Always the same ones, so one request always explores the same way. */
export function repeatableRandom(): (limit: number) => number {
	let seed = 0x9e3779b9;
	return limit => {
		// mulberry32
		seed = (seed + 0x6d2b79f5) | 0;
		let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
	};
}

/** How many of these ascending numbers are below `value`: the place of the first one that is not. */
export function firstFrom(numbers: number[], value: number): number {
	let [low, high] = [0, numbers.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (numbers[middle] < value) low = middle + 1; else high = middle;
	}
	return low;
}

/** The first day from `from` on that the stop's dates allow, or Infinity. */
export function nextAllowedDay({ firstDay = 0, lastDay = Infinity, onDays }: RouteStop, from: number): number {
	const earliest = Math.max(from, firstDay);
	const day = onDays ? onDays[firstFrom(onDays, earliest)] ?? Infinity : earliest;
	return day <= lastDay ? day : Infinity;
}

/** The first reason no order can satisfy the hard constraints, or null. */
export function findRouteConflict({ stops, rules, fixedStart, fixedEnd, priorityMode }: Pick<RouteProblem, 'stops' | 'rules' | 'fixedStart' | 'fixedEnd' | 'priorityMode'>): RouteConflict | null {
	const waitingFor = stops.map(() => 0);
	const after: number[][] = stops.map(() => []);
	const before: number[][] = stops.map(() => []);
	for (const [first, second] of rules) { after[first].push(second); before[second].push(first); waitingFor[second]++; }
	const ready = stops.map((_, index) => index).filter(index => !waitingFor[index]);
	for (const index of ready) for (const next of after[index]) if (!--waitingFor[next]) ready.push(next);
	if (ready.length < stops.length) {
		// Every leftover stop has a leftover predecessor, so walking back must repeat.
		const path: number[] = [];
		const seen = new Map<number, number>();
		let current = waitingFor.findIndex(count => count > 0);
		while (!seen.has(current)) {
			seen.set(current, path.length);
			path.push(current);
			current = before[current].find(index => waitingFor[index] > 0)!;
		}
		return { kind: 'cycle', stops: path.slice(seen.get(current)).reverse() };
	}
	const last = stops.length - 1;
	for (const [first, second] of rules) {
		if (fixedStart && second === 0) return { kind: 'fixed-start', stops: [first, second] };
		if (fixedEnd && first === last) return { kind: 'fixed-end', stops: [first, second] };
		if (priorityMode === 'strict' && !(fixedStart && first === 0) && !(fixedEnd && second === last)
			&& (stops[first].priority ?? Infinity) > (stops[second].priority ?? Infinity)) return { kind: 'priority', stops: [first, second] };
	}
	// `ready` lists every stop after the stops that must come before it. A stop no day can take is
	// left out of the plan later; it contradicts nothing.
	const soonest = stops.map(stop => nextAllowedDay(stop, 0));
	const cause = stops.map((_, index) => index);
	for (const index of ready) {
		if (soonest[index] === Infinity) continue;
		for (const prior of before[index]) if (soonest[prior] < Infinity && soonest[prior] > soonest[index]) { soonest[index] = soonest[prior]; cause[index] = cause[prior]; }
		if (cause[index] === index) continue;
		soonest[index] = nextAllowedDay(stops[index], soonest[index]);
		if (soonest[index] === Infinity) return { kind: 'date', stops: [cause[index], index] };
	}
	return null;
}

export function scheduleRoute(problem: RouteProblem, order: number[]): RouteSchedule {
	const { seconds, meters, stops } = problem;
	let clock = problem.departAt;
	const visits = order.map((index, position) => {
		const stop = stops[index];
		const from = position ? stops[order[position - 1]].location : stop.location;
		const travel = position ? seconds[from][stop.location] : 0;
		const arrive = clock + travel;
		const start = Math.max(arrive, stop.windowStart ?? 0);
		clock = start + (stop.serviceSeconds ?? 0) + (stop.bufferSeconds ?? 0);
		return { stop: index, arrive, start, depart: clock, wait: start - arrive, late: Math.max(0, arrive - (stop.windowEnd ?? Infinity)), travel, meters: position ? meters[from][stop.location] : 0 };
	});
	if (!problem.roundtrip) return { visits, returnLeg: null, finish: clock };
	const last = stops[order[order.length - 1]].location;
	const home = stops[order[0]].location;
	const returnLeg = { travel: seconds[last][home], meters: meters[last][home] };
	return { visits, returnLeg, finish: clock + returnLeg.travel };
}

/**
 * Assumes findRouteConflict() returned null. Returns stop indexes in visiting order.
 * `inputOrder` is the order the caller already has: it wins every tie. It defaults to 0..n-1.
 * `worked` receives the units of search work spent. `ranOut` is called when the clock ended the search
 * before that work was done, so an unhurried machine may find a better answer.
 */
export function orderRoute(problem: RouteProblem, { budgetMs = ROUTE_ORDER_BUDGET_MS, now = Date.now, guard, inputOrder = problem.stops.map((_, index) => index), worked, ranOut }: { budgetMs?: number; now?: () => number; guard?: WorkGuard; inputOrder?: number[]; worked?: (units: number) => void; ranOut?: () => void } = {}): number[] {
	const { seconds, stops, rules, fixedStart, fixedEnd, roundtrip, departAt } = problem;
	const n = stops.length;
	const strict = problem.priorityMode === 'strict';
	const location = stops.map(stop => stop.location);
	const service = stops.map(stop => (stop.serviceSeconds ?? 0) + (stop.bufferSeconds ?? 0));
	const opens = stops.map(stop => stop.windowStart ?? 0);
	const closes = stops.map(stop => stop.windowEnd ?? Infinity);
	const pull = stops.map(stop => problem.priorityMode !== 'prefer' || stop.priority === undefined ? 0 : priorityWeight(stop.priority));
	const tier = stops.map(stop => strict ? stop.priority ?? Infinity : 0);
	const after: number[][] = stops.map(() => []);
	const before: number[][] = stops.map(() => []);
	for (const [first, second] of rules) { after[first].push(second); before[second].push(first); }
	const hasDeadlines = closes.some(value => value < Infinity);
	const timeless = !hasDeadlines && pull.every(value => !value) && opens.every(value => !value);
	const low = fixedStart ? 1 : 0;
	const high = fixedEnd ? n - 2 : n - 1;

	/** Nearest allowed stop next; with `urgent`, earliest closing window first. */
	const greedy = (urgent: boolean): number[] => {
		const waitingFor = before.map(list => list.length);
		const remaining = new Set(stops.map((_, index) => index));
		const byTier = new Map<number, number>();
		for (let index = low; index <= high; index++) byTier.set(tier[index], (byTier.get(tier[index]) ?? 0) + 1);
		const tiers = [...byTier.keys()].sort((a, b) => a - b);
		const result: number[] = [];
		const visit = (index: number) => {
			result.push(index);
			remaining.delete(index);
			for (const next of after[index]) waitingFor[next]--;
		};
		if (fixedStart) visit(0);
		let level = 0;
		while (result.length <= high) {
			while (!byTier.get(tiers[level])) level++;
			const from = result.length ? seconds[location[result[result.length - 1]]] : null;
			let best = -1;
			let bestCost = Infinity;
			let bestClose = Infinity;
			for (const index of remaining) {
				guard?.step();
				if ((fixedEnd && index === n - 1) || waitingFor[index] || tier[index] !== tiers[level]) continue;
				const cost = from ? from[location[index]] : 0;
				const close = urgent ? closes[index] : 0;
				if (best < 0 || close < bestClose || (close === bestClose && cost < bestCost)) { best = index; bestCost = cost; bestClose = close; }
			}
			byTier.set(tiers[level], byTier.get(tiers[level])! - 1);
			visit(best);
		}
		if (fixedEnd) visit(n - 1);
		return result;
	};

	// `route` is always feasible. These describe it, per position.
	let route: number[] = [];
	const leave = new Float64Array(n);
	const forward = new Float64Array(n); // travel from the first stop, in route order
	const backward = new Float64Array(n); // the same legs driven the other way
	const extra = new Float64Array(n); // lateness, waiting and priority cost so far
	const waited = new Float64Array(n);
	const position = new Int32Array(n);
	const trial = new Int32Array(n);
	let total = 0;
	let closing = 0;
	let work = 0;
	let checkAt = CLOCK_EVERY;
	let exhausted = false;
	const deadline = now() + budgetMs;
	const workLimit = budgetMs * WORK_PER_MS;
	const leg = (from: number, to: number) => seconds[location[from]][location[to]];

	/** Cost beyond travel of reaching a stop at `clock`. */
	const extraAt = (index: number, clock: number) => pull[index] * (clock - departAt)
		+ (clock > closes[index] ? LATE_WEIGHT * (clock - closes[index]) : 0)
		+ (clock < opens[index] ? WAIT_WEIGHT * (opens[index] - clock) : 0);

	const measure = () => {
		let clock = departAt;
		for (let k = 0; k < n; k++) {
			const index = route[k];
			position[index] = k;
			const travel = k ? leg(route[k - 1], index) : 0;
			clock += travel;
			forward[k] = k ? forward[k - 1] + travel : 0;
			backward[k] = k ? backward[k - 1] + leg(index, route[k - 1]) : 0;
			extra[k] = (k ? extra[k - 1] : 0) + extraAt(index, clock);
			waited[k] = (k ? waited[k - 1] : 0) + Math.max(0, opens[index] - clock);
			clock = Math.max(clock, opens[index]) + service[index];
			leave[k] = clock;
		}
		closing = roundtrip ? leg(route[n - 1], route[0]) : 0;
		total = forward[n - 1] + extra[n - 1] + closing;
		work += n;
	};
	const load = (order: number[]) => { route = order.slice(); measure(); };

	/** Exact travel change when positions i..j become a run from `first` to `last` with `inner` seconds inside. */
	const travelChange = (i: number, j: number, first: number, last: number, inner: number) => {
		let change = inner - (forward[j] - forward[i]);
		if (i) change += leg(route[i - 1], first) - leg(route[i - 1], route[i]);
		else if (roundtrip && j < n - 1) change += leg(route[n - 1], first) - closing;
		if (j < n - 1) change += leg(last, route[j + 1]) - leg(route[j], route[j + 1]);
		else if (roundtrip) change += leg(last, i ? route[0] : first) - closing;
		return change;
	};
	/** Can the move win at all? Exact without windows or priorities, a safe bound with them. */
	const promising = (i: number, j: number, change: number) => {
		if (++work >= checkAt) { checkAt = work + CLOCK_EVERY; if (now() > deadline) exhausted = true; }
		if (timeless) return change < -EPSILON;
		if (change < 0) return true;
		// More travel only pays by saving lateness, waiting or priority cost inside
		// the span. The tail can gain too, but only when it is reached sooner: the
		// span wastes less waiting, or part of `change` is a new leg home.
		const start = i ? extra[i - 1] : 0;
		const sooner = waited[j] - (i ? waited[i - 1] : 0) > 0 || (roundtrip && i === 0);
		return change * (1 - WAIT_WEIGHT) < extra[sooner ? n - 1 : j] - start;
	};

	/** Cost of `route` with positions i..j replaced by `trial`, or Infinity once it cannot win. */
	const evaluate = (i: number, j: number, change: number): number => {
		const travel = forward[n - 1] + closing + change;
		let clock = i ? leave[i - 1] : departAt;
		let sum = i ? extra[i - 1] : 0;
		let previous = i ? route[i - 1] : -1;
		for (let k = i; k < n; k++) {
			const index = k <= j ? trial[k - i] : route[k];
			work++;
			if (previous >= 0) clock += leg(previous, index);
			sum += extraAt(index, clock);
			clock = Math.max(clock, opens[index]) + service[index];
			previous = index;
			if (travel + sum >= total) return Infinity;
			if (k > j) {
				// Back on the unchanged tail: later from here on means no less
				// lateness and at most `shift` less waiting.
				const shift = clock - leave[k];
				const tail = extra[n - 1] - extra[k];
				if (shift === 0) return travel + sum + tail;
				if (shift > 0 && travel + sum + tail - WAIT_WEIGHT * shift >= total) return Infinity;
			}
		}
		return travel + sum;
	};
	const apply = (i: number, j: number) => {
		for (let k = i; k <= j; k++) route[k] = trial[k - i];
		measure();
	};
	const stopNow = () => exhausted || work > workLimit;

	const loadReversal = (i: number, j: number) => { for (let k = i; k <= j; k++) trial[k - i] = route[i + j - k]; };
	const loadSwap = (first: number, middle: number, last: number) => {
		let at = 0;
		for (let k = middle; k <= last; k++) trial[at++] = route[k];
		for (let k = first; k < middle; k++) trial[at++] = route[k];
	};
	const tryReversal = (i: number, j: number) => {
		const change = travelChange(i, j, route[j], route[i], backward[j] - backward[i]);
		if (!promising(i, j, change)) return false;
		loadReversal(i, j);
		if (!timeless && evaluate(i, j, change) >= total - EPSILON) return false;
		apply(i, j);
		return true;
	};
	const trySwap = (first: number, middle: number, last: number) => {
		const inner = forward[last] - forward[middle] + leg(route[last], route[first]) + forward[middle - 1] - forward[first];
		const change = travelChange(first, last, route[middle], route[middle - 1], inner);
		if (!promising(first, last, change) || !canSwap(first, middle, last)) return false;
		loadSwap(first, middle, last);
		if (!timeless && evaluate(first, last, change) >= total - EPSILON) return false;
		apply(first, last);
		return true;
	};

	/** May positions first..middle-1 and middle..last trade places? */
	const canSwap = (first: number, middle: number, last: number) => {
		if (tier[route[first]] !== tier[route[last]]) return false;
		if (!rules.length) return true;
		if (middle - first <= last - middle + 1) {
			for (let k = first; k < middle; k++) for (const next of after[route[k]]) if (position[next] >= middle && position[next] <= last) return false;
		} else {
			for (let k = middle; k <= last; k++) for (const prior of before[route[k]]) if (position[prior] >= first && position[prior] < middle) return false;
		}
		return true;
	};

	/** 2-opt reversals and Or-opt relocations of 1-3 stops until neither helps. */
	const improve = () => {
		let improved = true;
		while (improved && !stopNow()) {
			improved = false;
			for (let i = low; i < high && !stopNow(); i++) {
				for (let j = i + 1; j <= high && !stopNow(); j++) {
					if (tier[route[i]] !== tier[route[j]] || before[route[j]].some(prior => position[prior] >= i)) break;
					if (tryReversal(i, j)) improved = true;
				}
				for (let size = 1; size <= 3; size++) {
					for (let last = i + size; last <= high && !stopNow(); last++) {
						if (trySwap(i, i + size, last)) improved = true;
						// The mirror move: the short run at the end of the span moves to its front.
						if (last - size + 1 > i + size && trySwap(i, last - size + 1, last)) improved = true;
					}
				}
			}
		}
	};

	let best: number[] = [];
	let bestTotal = Infinity;
	const keepBest = () => { if (total < bestTotal - EPSILON) { best = route.slice(); bestTotal = total; return true; } return false; };
	for (const urgent of hasDeadlines ? [false, true] : [false]) {
		try { load(greedy(urgent)); } catch (error) {
			if (!best.length || !isOutOfTime(error)) throw error;
			exhausted = true;
			break;
		}
		improve();
		keepBest();
	}

	// Local optima: swap two random neighbouring runs of the best route and repair.
	const random = repeatableRandom();
	const free = high - low + 1;
	for (let stale = 0; free > 2 && stale < 20 * free && !stopNow(); stale++) {
		load(best);
		const span = Math.min(free, 50);
		const first = low + random(free - 2);
		const last = Math.min(high, first + 2 + random(span));
		const middle = first + 1 + random(last - first);
		if (!canSwap(first, middle, last)) continue;
		loadSwap(first, middle, last);
		apply(first, last);
		improve();
		if (keepBest()) stale = 0;
	}
	worked?.(work);
	if (exhausted) ranOut?.();

	const noWorse = (cost: number, than: number) => cost <= than + Math.max(EPSILON, than * 1e-9);
	const rank = new Int32Array(n);
	inputOrder.forEach((index, at) => { rank[index] = at; });
	if (rules.every(([first, second]) => rank[first] < rank[second]) && inputOrder.every((index, at) => at <= low || at > high || tier[inputOrder[at - 1]] <= tier[index])) {
		load(inputOrder);
		if (noWorse(total, bestTotal)) return inputOrder.slice();
	}

	/** Visits k-1 and k share an address: can they trade places at no cost and without lateness? */
	const canSettle = (k: number) => {
		const first = route[k - 1];
		const second = route[k];
		if (location[first] !== location[second] || rank[first] < rank[second] || tier[first] !== tier[second] || after[first].includes(second)) return false;
		const clock = k > 1 ? leave[k - 2] + leg(route[k - 2], first) : departAt;
		const firstDone = Math.max(clock, opens[first]) + service[first];
		const secondDone = Math.max(clock, opens[second]) + service[second];
		// Leaving no later also means nothing after this pair gets worse.
		return noWorse(Math.max(secondDone, opens[first]) + service[first], Math.max(firstDone, opens[second]) + service[second])
			&& noWorse(Math.max(0, secondDone - closes[first]), Math.max(0, clock - closes[first]))
			&& noWorse(extraAt(second, clock) + extraAt(first, secondDone), extraAt(first, clock) + extraAt(second, firstDone));
	};
	load(best);
	// Every swap removes one inversion of the input order, so this ends.
	try {
		for (let moved = true; moved;) {
			moved = false;
			for (let k = low + 1; k <= high; k++) {
				let at = k;
				for (; at > low && canSettle(at); at--) { guard?.step(); [route[at - 1], route[at]] = [route[at], route[at - 1]]; }
				if (at < k) { moved = true; measure(); }
			}
		}
	} catch (error) {
		// Every swap leaves a complete route behind.
		if (!isOutOfTime(error)) throw error;
		ranOut?.();
	}
	return route;
}
