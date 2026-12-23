// Splits one route into working days. Pure: no I/O, no provider, no limit on stops or days.
// Every day leaves from the same start point; times are seconds from that day's midnight.

import type { WorkGuard } from '~/utils/workGuard';
import { EPSILON, ROUTE_ORDER_BUDGET_MS, WAIT_WEIGHT, WORK_PER_MS, orderRoute, priorityWeight, type RouteProblem, type RouteSchedule } from './routeOrder';

export type RouteDayRules = {
	start: number;
	/** Everything, including the drive back, is done by then. */
	end: number;
	breakSeconds: number;
	returnToStart: boolean;
	maxDays: number;
};
/** `from` is the start point, unless the start is itself the first visit of the day. */
export type RouteDay = RouteSchedule & { from?: number; breakStart?: number };
export type UnassignedReason = 'too-long' | 'window' | 'rule' | 'max-days';
export type RouteDayPlan = { days: RouteDay[]; unassigned: { stop: number; reason: UnassignedReason }[] };

const LONGEST_SEGMENT = 3;
const CLOCK_EVERY = 256;
// Reordering every day once takes at most this part of the budget: days are short, and most of
// the gain comes from moving stops between them.
const REORDER_SHARE = 8;
// One step here costs about four of orderRoute()'s units, so the counted limit is met before the clock.
const TRIAL_WORK = 4;
// Trying start points takes at most this part of the budget.
const START_SHARE = 4;

/** Compares scores by their first difference. */
const lower = (score: number[], than: number[]) => {
	const differs = score.findIndex((value, at) => Math.abs(value - than[at]) > EPSILON);
	return differs >= 0 && score[differs] < than[differs];
};

type Options = { budgetMs?: number; now?: () => number; guard?: WorkGuard; inputOrder?: number[] };

/**
 * Assumes findRouteConflict() returned null. Inside a day, arrival windows are hard: a stop that
 * would be late goes to another day. `inputOrder` decides ties, as in orderRoute().
 */
export function planRouteDays(problem: RouteProblem, days: RouteDayRules, options: Options = {}): RouteDayPlan {
	const { budgetMs = ROUTE_ORDER_BUDGET_MS, now = Date.now, guard } = options;
	const { stops, rules, fixedStart, fixedEnd } = problem;
	const n = stops.length;
	// Windows are times of day, so they mean nothing in one long route; the days below apply them.
	const order = orderRoute({ ...problem, departAt: days.start, roundtrip: days.returnToStart, stops: stops.map(stop => ({ ...stop, windowStart: undefined, windowEnd: undefined })) }, { budgetMs, now, guard });
	if (fixedStart || stops.every(stop => stop.windowStart === undefined && stop.windowEnd === undefined)) return planFrom(problem, days, order, options);

	// The start is free, and that order ignored the windows: a start that opens late would hold up
	// the first day. Compare first plans from other starts and search on from the best one.
	const follows = new Set(rules.map(([, second]) => second));
	const level = (index: number) => problem.priorityMode === 'strict' ? stops[index].priority ?? Infinity : 0;
	const starts = order.filter(index => !follows.has(index) && !(fixedEnd && index === n - 1) && level(index) === level(order[0]));
	const closing = (index: number) => stops[index].windowEnd ?? Infinity;
	const soonest = starts.reduce((a, b) => closing(b) < closing(a) ? b : a, starts[0]);
	const open = starts.find(index => (stops[index].windowStart ?? 0) <= days.start && closing(index) === Infinity);
	const tries = Math.max(3, Math.floor(budgetMs / START_SHARE * WORK_PER_MS / (TRIAL_WORK * n * n)));
	const deadline = now() + budgetMs / START_SHARE;
	let best = order;
	let bestScore: number[] | null = null;
	for (const start of [...new Set([order[0], soonest, open ?? order[0], ...starts])].slice(0, tries)) {
		if (bestScore && now() > deadline) break;
		const from = [start, ...order.filter(index => index !== start)];
		const score = planFrom(problem, days, from, options, true);
		if (!bestScore || lower(score, bestScore)) { best = from; bestScore = score; }
	}
	return planFrom(problem, days, best, options);
}

/** Plans the days from `order`, whose first stop is the start point. `firstOnly` scores the first plan: unassigned, days, cost. */
function planFrom(problem: RouteProblem, days: RouteDayRules, order: number[], options: Options, firstOnly: true): number[];
function planFrom(problem: RouteProblem, days: RouteDayRules, order: number[], options: Options): RouteDayPlan;
function planFrom(problem: RouteProblem, days: RouteDayRules, order: number[], { budgetMs = ROUTE_ORDER_BUDGET_MS, now = Date.now, guard, inputOrder = problem.stops.map((_, index) => index) }: Options, firstOnly = false): RouteDayPlan | number[] {
	const { seconds, meters, stops, rules, fixedEnd } = problem;
	const n = stops.length;
	const strict = problem.priorityMode === 'strict';
	const home = order[0];
	const base = stops[home].location;
	const service = stops.map(stop => (stop.serviceSeconds ?? 0) + (stop.bufferSeconds ?? 0));
	const opens = stops.map(stop => stop.windowStart ?? 0);
	const closes = stops.map(stop => stop.windowEnd ?? Infinity);
	const pull = stops.map(stop => strict || stop.priority === undefined ? 0 : priorityWeight(stop.priority));
	// Never decreases along the days. A fixed end comes after everything else.
	const tier = stops.map((stop, index) => fixedEnd && index === n - 1 ? Infinity : strict ? stop.priority ?? Number.MAX_VALUE : 0);
	const after: number[][] = stops.map(() => []);
	const before: number[][] = stops.map(() => []);
	for (const [first, second] of rules) { after[first].push(second); before[second].push(first); }
	const length = days.end - days.start;
	const middle = days.start + length / 2;
	const homeward = (from: number) => days.returnToStart ? seconds[from][base] : 0;

	let homeVisited = true;
	/** Cost of one day, or Infinity when it breaks the hours or a window. `out` collects its schedule. */
	const run = (day: number, list: number[], out?: RouteDay): number => {
		let clock = days.start;
		let cost = 0;
		let at = base;
		let breakStart: number | undefined;
		const rest = () => { breakStart = clock; clock += days.breakSeconds; };
		const visit = (index: number) => {
			const { location } = stops[index];
			const travel = seconds[at][location];
			const arrive = clock + travel;
			const start = Math.max(arrive, opens[index]);
			clock = start + service[index];
			// Nights are not counted, so a later day costs a priority stop one working day.
			cost += travel + WAIT_WEIGHT * (start - arrive) + pull[index] * (day * length + arrive - days.start);
			if (arrive > closes[index] + EPSILON) cost = Infinity;
			out?.visits.push({ stop: index, arrive, start, depart: clock, wait: start - arrive, late: 0, travel, meters: meters[at][location] });
			at = location;
			// The break follows the first stop finished in the second half of the day.
			if (days.breakSeconds && breakStart === undefined && clock >= middle) rest();
		};
		if (!day && homeVisited) visit(home);
		for (const index of list) visit(index);
		if (days.breakSeconds && breakStart === undefined) rest();
		clock += homeward(at);
		if (out) {
			out.finish = clock;
			if (breakStart !== undefined) out.breakStart = breakStart;
			if (days.returnToStart) out.returnLeg = { travel: seconds[at][base], meters: meters[at][base] };
			if (day || !homeVisited) out.from = home;
		}
		return clock > days.end + EPSILON ? Infinity : cost + homeward(at);
	};

	// Stops no day can take, whatever else happens.
	const reasons = new Map<number, UnassignedReason>();
	const refuse = (index: number, needed: number) => reasons.set(index, needed > length + EPSILON ? 'too-long' : 'window');
	if (run(0, []) === Infinity) { refuse(home, service[home] + days.breakSeconds); homeVisited = false; }
	for (const index of order.slice(1)) {
		const { location } = stops[index];
		if (run(1, [index]) === Infinity) refuse(index, seconds[base][location] + service[index] + days.breakSeconds + homeward(location));
		else if (before[index].some(prior => reasons.has(prior))) reasons.set(index, 'rule');
	}
	const candidates = order.slice(1).filter(index => !reasons.has(index));
	// A start with nothing to do needs no day of its own.
	const homeIdle = !homeVisited || (!service[home] && opens[home] <= days.start);

	// The plan and, per day, its cost, its travel up to each stop and its whole travel.
	let plan: number[][] = [];
	let left: number[] = [];
	const cost: number[] = [];
	const reach: number[][] = [];
	const whole: number[] = [];
	const dayOf = new Int32Array(n);
	const spotOf = new Int32Array(n);
	const mark = (day: number, list: number[]) => { plan[day] = list; list.forEach((index, spot) => { dayOf[index] = day; spotOf[index] = spot; }); };
	const store = (day: number, list: number[]) => {
		mark(day, list);
		cost[day] = run(day, list);
		reach[day] = [0];
		let at = base;
		for (const index of list) { reach[day].push(reach[day].at(-1)! + seconds[at][stops[index].location]); at = stops[index].location; }
		whole[day] = reach[day].at(-1)! + homeward(at);
	};
	const load = (lists: number[][], unplaced: number[]) => {
		plan = [];
		left = unplaced;
		dayOf.fill(-1);
		if (homeVisited) { dayOf[home] = 0; spotOf[home] = -1; }
		lists.forEach((list, day) => store(day, list));
	};
	const earlier = (first: number, second: number) => dayOf[first] < dayOf[second] || (dayOf[first] === dayOf[second] && spotOf[first] < spotOf[second]);
	const ordered = (day: number) => {
		const list = plan[day];
		if (!list.length) return true;
		let previous = day - 1;
		while (previous >= 0 && !plan[previous].length) previous--;
		let next = day + 1;
		while (next < plan.length && !plan[next].length) next++;
		if (previous >= 0 && tier[plan[previous].at(-1)!] > tier[list[0]]) return false;
		if (next < plan.length && tier[list.at(-1)!] > tier[plan[next][0]]) return false;
		return list.every((index, spot) => (!spot || tier[list[spot - 1]] <= tier[index])
			&& before[index].every(prior => dayOf[prior] >= 0 && earlier(prior, index)) && after[index].every(later => dayOf[later] < 0 || earlier(index, later)));
	};
	/** Do rules, priority levels and a fixed end still hold with these days changed? */
	const allowed = (changes: [number, number[]][], added = -1) => {
		const old = changes.map(([day]): [number, number[]] => [day, plan[day]]);
		for (const [day, list] of changes) mark(day, list);
		const holds = changes.every(([day]) => ordered(day));
		if (added >= 0) dayOf[added] = -1;
		for (const [day, list] of old) mark(day, list);
		return holds;
	};

	/** Puts a stop where it costs least in the days there are. */
	const insert = (index: number) => {
		const { location } = stops[index];
		let best: [number, number[]] | null = null;
		let bestCost = Infinity;
		plan.forEach((list, day) => {
			for (let spot = 0; spot <= list.length; spot++) {
				guard?.step();
				const from = spot ? stops[list[spot - 1]].location : base;
				const onward = spot < list.length ? seconds[location][stops[list[spot]].location] - seconds[from][stops[list[spot]].location] : homeward(location) - homeward(from);
				// A day costs at least its travel, which this leg change gives exactly.
				if (whole[day] + seconds[from][location] + onward - cost[day] >= bestCost - EPSILON) continue;
				const changed = [...list.slice(0, spot), index, ...list.slice(spot)];
				const more = run(day, changed) - cost[day];
				if (more < bestCost - EPSILON && allowed([[day, changed]], index)) { best = [day, changed]; bestCost = more; }
			}
		});
		if (best) store(...best as [number, number[]]);
		return !!best;
	};
	const open = (index: number) => {
		if (plan.length >= days.maxDays) return false;
		const day = plan.push([]) - 1;
		if (allowed([[day, [index]]], index)) { store(day, [index]); return true; }
		plan.pop();
		return false;
	};
	/** Strict: with a more important stop left out, this one has to wait too. A fixed end is no priority level. */
	const outranked = (index: number, unplaced: number[]) => unplaced.length > 0 && tier[index] < Infinity && tier[unplaced[0]] < tier[index];
	// `left` keeps the order of `candidates`, so its first stop has the most important level.
	const placeLeft = () => {
		const kept: number[] = [];
		for (const index of left) if (outranked(index, kept) || (!insert(index) && !open(index))) kept.push(index);
		const placed = kept.length < left.length;
		left = kept;
		return placed;
	};
	/** Makes room for a fixed end on the last allowed day by taking out the stops before it. */
	const reserveEnd = () => {
		const end = n - 1;
		if (!fixedEnd || left.at(-1) !== end) return;
		const needed = new Set([end]);
		for (const index of needed) for (const prior of before[index]) needed.add(prior);
		if ([...needed].some(index => index !== end && dayOf[index] < 0)) return;
		const day = plan.length - 1;
		const list = [...plan[day], end];
		for (let spot = list.length - 2; spot >= 0 && run(day, list) === Infinity; spot--) if (!needed.has(list[spot])) list.splice(spot, 1);
		if (run(day, list) === Infinity) return;
		for (const index of plan[day]) dayOf[index] = -1;
		store(day, list);
		left = candidates.filter(index => dayOf[index] < 0);
		placeLeft();
	};
	/** First plan: cut the long route where the day is full, or put every stop in its cheapest place. */
	const build = (cut: boolean) => {
		load([[]], []);
		for (const index of candidates) {
			guard?.step();
			const last = plan.length - 1;
			if (outranked(index, left) || before[index].some(prior => dayOf[prior] < 0)) left.push(index);
			else if (cut && run(last, [...plan[last], index]) < Infinity) store(last, [...plan[last], index]);
			else if ((cut || !insert(index)) && !open(index)) left.push(index);
		}
		placeLeft();
		reserveEnd();
	};

	let work = 0;
	let tried = 0;
	let exhausted = false;
	const deadline = now() + budgetMs;
	const workLimit = budgetMs * WORK_PER_MS;
	const stopNow = () => exhausted ||= work > workLimit || now() > deadline;
	/** Travel of day `a` with `size` stops at `spot` replaced by `count` stops of day `b` from `from`. */
	const swapped = (a: number, spot: number, size: number, b: number, from: number, count: number) => {
		const list = plan[a];
		let at = spot ? stops[list[spot - 1]].location : base;
		let travel = reach[a][spot];
		if (count) {
			travel += seconds[at][stops[plan[b][from]].location] + reach[b][from + count] - reach[b][from + 1];
			at = stops[plan[b][from + count - 1]].location;
		}
		const rest = spot + size;
		return rest < list.length ? travel + seconds[at][stops[list[rest]].location] + whole[a] - reach[a][rest + 1] : travel + homeward(at);
	};
	const usable = (day: number) => plan[day].length > 0 || (!day && !homeIdle);
	const tryExchange = (a: number, i: number, s: number, b: number, j: number, t: number) => {
		if (++tried % CLOCK_EVERY === 0) stopNow();
		work += TRIAL_WORK;
		const old = cost[a] + cost[b] - EPSILON;
		if (swapped(a, i, s, b, j, t) + swapped(b, j, t, a, i, s) >= old) return false;
		const [first, second] = [plan[a], plan[b]];
		work += TRIAL_WORK * (first.length + second.length);
		const changes: [number, number[]][] = [
			[a, [...first.slice(0, i), ...second.slice(j, j + t), ...first.slice(i + s)]],
			[b, [...second.slice(0, j), ...first.slice(i, i + s), ...second.slice(j + t)]]
		];
		if (run(...changes[0]) + run(...changes[1]) >= old || !allowed(changes)) return false;
		for (const change of changes) store(...change);
		return true;
	};
	/** Moves and swaps runs of up to three stops, and whole day ends, between every two days. */
	const exchange = () => {
		let improved = false;
		for (let a = 0; a < plan.length; a++) for (let b = a + 1; b < plan.length; b++) {
			for (let i = 0; i <= plan[a].length; i++) for (let j = 0; j <= plan[b].length; j++) {
				if (exhausted) return improved;
				if (!usable(a) || !usable(b)) continue;
				for (let s = 0; s <= LONGEST_SEGMENT; s++) for (let t = 0; t <= LONGEST_SEGMENT; t++) {
					if ((s || t) && i + s <= plan[a].length && j + t <= plan[b].length && tryExchange(a, i, s, b, j, t)) improved = true;
				}
				if (i <= plan[a].length && j <= plan[b].length && tryExchange(a, i, plan[a].length - i, b, j, plan[b].length - j)) improved = true;
			}
		}
		return improved;
	};
	/** Reorders one day with the single-route solver. Returns whether the day changed. */
	const reorder = (day: number, atMost: number, rank?: Int32Array) => {
		const list = plan[day];
		if (list.length < 2) return false;
		const members = [home, ...list];
		const spots = new Map(members.map((index, spot) => [index, spot]));
		const found = orderRoute({
			...problem, departAt: days.start, roundtrip: days.returnToStart, fixedStart: true, fixedEnd: tier[list.at(-1)!] === Infinity,
			stops: members.map((index, spot) => spot || (!day && homeVisited) ? stops[index] : { location: base }),
			rules: list.flatMap(index => after[index].filter(later => dayOf[later] === day).map((later): [number, number] => [spots.get(index)!, spots.get(later)!]))
		}, { budgetMs: budgetMs / REORDER_SHARE / plan.length, now, guard, worked: units => { work += units; }, ...(rank ? { inputOrder: [0, ...[...list].sort((a, b) => rank[a] - rank[b]).map(index => spots.get(index)!)] } : {}) }).slice(1).map(spot => members[spot]);
		if (found.every((index, spot) => index === list[spot]) || run(day, found) > cost[day] + atMost) return false;
		store(day, found);
		return true;
	};
	const improve = () => {
		const settled = new Set<string>();
		for (let improved = true; improved && !stopNow();) {
			improved = exchange();
			if (plan.length > 1 && plan.some((_, day) => !usable(day))) load(plan.filter((_, day) => usable(day)), left);
			for (let day = 0; day < plan.length && !stopNow(); day++) {
				const key = `${day ? '' : 'first:'}${plan[day].join()}`;
				if (settled.has(key)) continue;
				settled.add(key);
				if (reorder(day, -EPSILON)) improved = true;
			}
		}
	};

	const total = () => cost.slice(0, plan.length).reduce((sum, value) => sum + value, 0);
	// With windows the cut can open needless days, so fewer days win. Without, less driving wins,
	// but never for an extra day.
	const windowed = candidates.some(index => opens[index] > days.start || closes[index] < days.end);
	if (firstOnly) {
		const scores = [true, false].map(cut => { build(cut); return [reasons.size + left.length, plan.length, total()]; });
		return lower(scores[1], scores[0]) ? scores[1] : scores[0];
	}
	let best = { plan, left, total: Infinity };
	for (const cut of [true, false]) {
		if (!cut && stopNow()) break;
		build(cut);
		do improve(); while (left.length && placeLeft());
		const cheaper = total() < best.total - EPSILON;
		const shorter = plan.length - best.plan.length;
		const better = left.length - best.left.length || (windowed ? shorter || (cheaper ? -1 : 0) : shorter <= 0 && cheaper ? -1 : 0);
		if (cut || better < 0) best = { plan: plan.slice(), left, total: total() };
	}

	// Stops that are the same in every way take their places in input order.
	const rank = new Int32Array(n);
	inputOrder.forEach((index, at) => { rank[index] = at; });
	const alike = new Map<string, number[]>();
	for (const index of [...best.plan.flat(), ...best.left]) {
		if (before[index].length || after[index].length || tier[index] === Infinity) continue;
		const { location, serviceSeconds, bufferSeconds, windowStart, windowEnd, priority } = stops[index];
		const key = [location, serviceSeconds, bufferSeconds, windowStart, windowEnd, priority].join();
		alike.set(key, [...alike.get(key) ?? [], index]);
	}
	const instead = new Map<number, number>();
	for (const group of alike.values()) [...group].sort((a, b) => rank[a] - rank[b]).forEach((index, at) => instead.set(group[at], index));
	const swapAlike = (list: number[]) => list.map(index => instead.get(index) ?? index);
	load(best.plan.map(swapAlike), swapAlike(best.left));
	plan.forEach((_, day) => reorder(day, EPSILON, rank));

	for (const index of left) reasons.set(index, before[index].some(prior => dayOf[prior] < 0) ? 'rule' : 'max-days');
	if (plan.length === 1 && !plan[0].length && !homeVisited) plan = [];
	return {
		days: plan.map((list, day) => {
			const out: RouteDay = { visits: [], returnLeg: null, finish: days.start };
			run(day, list, out);
			return out;
		}),
		unassigned: [...reasons].map(([stop, reason]) => ({ stop, reason })).sort((a, b) => rank[a.stop] - rank[b.stop])
	};
}
