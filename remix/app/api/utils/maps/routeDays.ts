// Splits one route into working days. Pure: no I/O, no provider, no limit on stops or days.
// Every day leaves from the same start point, unless the day before it stays where it ended; times are
// seconds from that day's midnight.

import { isOutOfTime, type WorkGuard } from '~/utils/workGuard';
import { EPSILON, LATE_WEIGHT, ROUTE_ORDER_BUDGET_MS, WAIT_WEIGHT, WORK_PER_MS, firstFrom, nextAllowedDay, orderRoute, priorityWeight, repeatableRandom, type RouteProblem, type RouteSchedule, type RouteStop } from './routeOrder';

export type RouteHours = {
	start: number;
	/** Everything, including the drive back, is done by then. */
	end: number;
	breakSeconds: number;
	/** Two or more, in order, from `start` to `end`: the only hours of this day in which somebody drives or works. */
	windows?: { start: number; end: number }[];
};
export type RouteDayRules = RouteHours & {
	returnToStart: boolean;
	/** Only the first of these days are used. */
	maxDays: number;
	/** The only days there are, each with its own hours. Absent means every day has the hours above. */
	each?: RouteHours[];
	/** Arriving after a window costs a lot instead of being refused. */
	lateAllowed?: boolean;
	/** `front`: no stop waits for a later day while an earlier one with work has room for it. Absent: as little driving as possible. */
	fill?: 'front';
	/** Days that stay at their last stop when a later day has visits, so the next day starts there. `true`: every day. */
	continueFromLastStop?: true | number[];
};
/** `from` is where the day starts, unless that is itself the first visit of the day. `day` counts free days from 0. */
export type RouteDay = RouteSchedule & { day: number; from?: number; breakStart?: number };
export type UnassignedReason = 'too-long' | 'window' | 'rule' | 'max-days' | 'date';
/** `delays`: how much later than their best place stops are visited because of less important ones. */
export type RouteDayPlan = { days: RouteDay[]; unassigned: { stop: number; reason: UnassignedReason }[]; delays: { stop: number; days: number; seconds: number }[] };

const LONGEST_SEGMENT = 3;
const CLOCK_EVERY = 256;
// Reordering every day once takes at most this part of the budget: days are short, and most of
// the gain comes from moving stops between them.
const REORDER_SHARE = 8;
// One step here costs about four of orderRoute()'s units, so the counted limit is met before the clock.
const TRIAL_WORK = 4;
// Trying start points takes at most this part of the budget.
const START_SHARE = 4;
// Where the long route only suggests which stops belong together, it gets this part of its budget. The days get the rest.
const ORDER_SHARE = 10;
// Tiered: the part of what is left that each level gets.
const LEVEL_SHARE = 3;
// Exchanges soon find nothing more, so they start with this part. explore() gets the rest.
const EXCHANGE_SHARE = 3;
// explore(): about this many stops are taken out at once, in runs of at most LONGEST_RUN.
const RUIN = 6;
const LONGEST_RUN = 10;
// What putting back one stop costs, in units of orderRoute(), besides one for every place it could go.
const PUT_BACK_WORK = 150;
// Rounds for each stop of the plan: to do without a day, in this part of the work, and to drive less.
const FEWER_ROUNDS = 20;
const FEWER_SHARE = 4;
const ROUNDS = 100;
// How much longer a plan may get at first, in parts of the average drive to a stop, and what is left of that at the end.
const HOT = 0.3;
const COLD = 0.01;

/** The working time between two moments of a day. */
export const workingTime = ({ start, end, windows }: RouteHours, from = start, to = end) => windows
	? windows.reduce((sum, window) => sum + Math.max(0, Math.min(to, window.end) - Math.max(from, window.start)), 0) : to - from;
/** The first moment from `from` on with this much time in one piece, or Infinity: no drive, stop or break is split between two windows. */
const soonest = ({ windows }: RouteHours, from: number, needed: number) => {
	if (!windows) return from;
	const window = windows.find(({ start, end }) => Math.max(from, start) + needed <= end + EPSILON);
	return window ? Math.max(from, window.start) : Infinity;
};
const isDated = ({ firstDay, lastDay, onDays }: RouteStop) => firstDay !== undefined || lastDay !== undefined || onDays !== undefined;
/** Does this request use a schedule field: listed days, dates of stops, levels or days that stay? The others were promised the replies of 1.5.0, so they keep its search too. */
const hasSchedule = ({ priorityMode, stops }: RouteProblem, { each, continueFromLastStop }: RouteDayRules) => priorityMode === 'tiered' || !!each || !!continueFromLastStop || stops.some(isDated);
/** Every index that `from` depends on through `before`, itself included, that `take` accepts. */
const spread = (from: number, before: number[][], take: (index: number) => boolean) => {
	const reached = take(from) ? [from] : [];
	for (const index of reached) for (const prior of before[index]) if (take(prior)) reached.push(prior);
	return reached;
};

/**
 * Tiered: `aim` is the level at which each stop is planned for its own sake: its priority, and
 * for a stop with dates one below 0, so those come first, in the same order. `planned` is the
 * more important level of a stop that waits for it, if there is one. The ends of the route belong
 * to the first of these levels; what has to come before a fixed end has the priority of that end.
 */
function planLevels({ stops, rules, fixedStart, fixedEnd, priorityMode }: RouteProblem) {
	const own = stops.map(stop => priorityMode === 'tiered' ? stop.priority ?? Number.MAX_VALUE : 0);
	const ends = [...(fixedStart ? [0] : []), ...(fixedEnd ? [stops.length - 1] : [])];
	const before: number[][] = stops.map(() => []);
	for (const [prior, index] of rules) before[index].push(prior);
	const planned: number[] = new Array(stops.length);
	const aim = own.map((level, index) => level && isDated(stops[index]) ? -1 / level : level);
	for (const index of own.map((_, at) => at).sort((a, b) => aim[a] - aim[b])) spread(index, before, at => planned[at] === undefined && (planned[at] = aim[index], true));
	const first = planned.reduce((least, level, index) => ends.includes(index) ? least : Math.min(least, level), Number.MAX_VALUE);
	for (const index of ends) aim[index] = planned[index] = first;
	return { own, aim, planned };
}

/** Compares scores by their first difference. */
const lower = (score: number[], than: number[]) => {
	const differs = score.findIndex((value, at) => Math.abs(value - than[at]) > EPSILON);
	return differs >= 0 && score[differs] < than[differs];
};

/**
 * One entry for all days with the same hours, with their numbers, ascending. What a stop can do on a
 * day depends on nothing else about it, so that is worked out once for each kind of day.
 */
type DayKinds = Map<RouteHours, number[]>;
/** Days with the same hours get the same object, so `each[day]` tells which kind a day is. */
function sortDays(days: RouteDayRules): { days: RouteDayRules; kinds: DayKinds } {
	if (!days.each) return { days, kinds: new Map([[days, []]]) };
	const kinds: DayKinds = new Map();
	const known = new Map<string, RouteHours>();
	const each = days.each.slice(0, days.maxDays).map((hours, day) => {
		const { start, end, breakSeconds, windows = [] } = hours;
		const key = [start, end, breakSeconds, ...windows.flatMap(window => [window.start, window.end])].join();
		const same = known.get(key) ?? hours;
		if (same === hours) { known.set(key, hours); kinds.set(hours, []); }
		kinds.get(same)!.push(day);
		return same;
	});
	return { days: { ...days, each }, kinds };
}

type Options = { budgetMs?: number; until?: number; now?: () => number; guard?: WorkGuard; inputOrder?: number[]; ranOut?: () => void; worked?: (work: number) => void };

/**
 * Assumes findRouteConflict() returned null. Inside a day, arrival windows are hard: a stop that
 * would be late goes to another day. `inputOrder` decides ties, as in orderRoute().
 *
 * Tiered: the best place of a stop is the one it has in a plan of its own level, the levels above
 * it, every stop with dates, and whatever a rule puts before those. One exception: a stop of a
 * lower level that is only there for a later one is planned at its own level when that one finds
 * no room, because it may push out nothing more important. The plan without less important stops
 * would still have it early: that differed in about 1 of 3,000 random comparisons.
 *
 * Time budget: at most 3.4 s of searching, whatever the number of stops: 0.15 s to order the
 * route, 0.4 s to choose a free start and 2.85 s for the days. It is 1.5, 0.4 and 1.5 s when there
 * can only be one day, with priorities in prefer mode, and without a schedule field, see
 * hasSchedule(). It is counted as work, and the clock only stops a slow server: then `ranOut` is
 * called. Planning a level again to go past an empty day that is too short for the drive home takes
 * its time from the same budget. `fill: 'front'` searches the days a second time. Giving every stop its
 * first place comes on top. `guard` can stop that, and throws; once every stop has been looked at, the
 * best plan so far is returned instead. docs/maps.md has measured times.
 */
export function planRouteDays(problem: RouteProblem, rulesOfDays: RouteDayRules, options: Options = {}): RouteDayPlan {
	const { days, kinds } = sortDays(rulesOfDays);
	const { budgetMs = ROUTE_ORDER_BUDGET_MS, now = Date.now, guard, ranOut } = options;
	const { stops, rules, fixedStart, fixedEnd } = problem;
	const n = stops.length;
	const { planned } = planLevels(problem);
	const thorough = hasSchedule(problem, days);
	// With one day the long route is the plan. In prefer mode its order brings the important stops forward,
	// which decides who is left out when the days are too few. Both need all of its budget.
	const oneDay = Math.min(days.maxDays, days.each?.length ?? Infinity) < 2;
	const pulled = problem.priorityMode === 'prefer' && stops.some(stop => stop.priority !== undefined);
	const orderShare = !thorough || oneDay || pulled ? 1 : ORDER_SHARE;
	const orderMs = budgetMs / orderShare;
	// The clock only stops a slow server. It is one clock for the whole search, so a slow start costs no plan its first part.
	const until = thorough ? now() + 2 * budgetMs + (fixedStart ? 0 : budgetMs / START_SHARE) : undefined;
	const orderNow = () => now() / orderShare;
	const forDays = { ...options, budgetMs: 2 * budgetMs - orderMs, until };
	// Windows are times of day, so they mean nothing in one long route; the days below apply them.
	const whole = { ...problem, departAt: days.start, roundtrip: days.returnToStart, stops: stops.map(stop => ({ ...stop, windowStart: undefined, windowEnd: undefined })) };
	let order: number[] = [];
	// Each level is ordered without looking at the next, so a less important stop changes nothing
	// above it. For the same reason a level's share of the budget depends only on the levels before it.
	if (problem.priorityMode === 'tiered') [...new Set(planned)].sort((a, b) => a - b).forEach((level, at) => {
		const start = order.slice(0, 1);
		const members = [...start, ...stops.map((_, index) => index).filter(index => planned[index] === level && !start.includes(index))];
		const spots = new Map(members.map((index, spot) => [index, spot]));
		const part = { ...whole, fixedStart: fixedStart || at > 0, fixedEnd: fixedEnd && !at, stops: members.map(index => whole.stops[index]), rules: rules.filter(rule => rule.every(index => spots.has(index))).map(([first, second]): [number, number] => [spots.get(first)!, spots.get(second)!]) };
		order = [...order, ...orderRoute(part, { budgetMs: orderMs / 2 ** (at + 1), now: orderNow, guard, ranOut }).slice(start.length).map(spot => members[spot])];
	});
	else order = orderRoute(whole, { budgetMs: orderMs, now: orderNow, guard, ranOut });
	const first = stops.filter((_, index) => planned[index] === planned[order[0]]);
	if (fixedStart || (!thorough && first.every(stop => stop.windowStart === undefined && stop.windowEnd === undefined))) return planFrom(problem, days, kinds, order, forDays);

	// The start is free. Every day leaves from it, so one that is far from the others costs a lot, and
	// one that opens late holds up the first day. Compare first plans from several starts, and search
	// on from the best one.
	const follows = new Set(rules.map(([, second]) => second));
	const level = (index: number) => problem.priorityMode === 'strict' ? stops[index].priority ?? Infinity : planned[index];
	const starts = order.filter(index => !follows.has(index) && !(fixedEnd && index === n - 1) && level(index) === level(order[0]));
	const closing = (index: number) => stops[index].windowEnd ?? Infinity;
	const tightest = starts.reduce((a, b) => closing(b) < closing(a) ? b : a, starts[0]);
	const open = starts.find(index => (stops[index].windowStart ?? 0) <= days.start && closing(index) === Infinity);
	// Close to everybody first: there may not be time for all of them.
	if (thorough) {
		const reach = new Map(starts.map(index => {
			guard?.step();
			const { location } = stops[index];
			return [index, first.reduce((sum, stop) => sum + problem.seconds[location][stop.location] + (days.returnToStart ? problem.seconds[stop.location][location] : 0), 0)];
		}));
		starts.sort((a, b) => reach.get(a)! - reach.get(b)!);
	}
	const tries = Math.max(3, Math.floor(budgetMs / START_SHARE * WORK_PER_MS / (TRIAL_WORK * first.length ** 2)));
	const deadline = now() + (thorough ? budgetMs : budgetMs / START_SHARE);
	let spent = 0;
	const forTrial = { ...forDays, budgetMs: thorough ? budgetMs / START_SHARE : budgetMs, ranOut: undefined, worked: (work: number) => { spent += work; } };
	let best = order;
	let bestScore: number[] | null = null;
	for (const start of [...new Set([order[0], tightest, open ?? order[0], ...starts])].slice(0, tries)) {
		if (spent > budgetMs / START_SHARE * WORK_PER_MS) break;
		if (bestScore && now() > deadline) { ranOut?.(); break; }
		const from = [start, ...order.filter(index => index !== start)];
		const score = planFrom(problem, days, kinds, from, forTrial, true);
		if (!bestScore || lower(score, bestScore)) { best = from; bestScore = score; }
	}
	return planFrom(problem, days, kinds, best, forDays);
}

/** Plans the days from `order`, whose first stop is the start point. `firstOnly` scores the first plan of the first level: unassigned stops by importance, days, cost. */
function planFrom(problem: RouteProblem, days: RouteDayRules, kinds: DayKinds, order: number[], options: Options, firstOnly: true): number[];
function planFrom(problem: RouteProblem, days: RouteDayRules, kinds: DayKinds, order: number[], options: Options): RouteDayPlan;
function planFrom(problem: RouteProblem, days: RouteDayRules, kinds: DayKinds, order: number[], { budgetMs = ROUTE_ORDER_BUDGET_MS, now = Date.now, until, guard, inputOrder = problem.stops.map((_, index) => index), ranOut, worked }: Options, firstOnly = false): RouteDayPlan | number[] {
	const { seconds, meters, stops, rules, fixedEnd, tolerance = { days: 0 } } = problem;
	const n = stops.length;
	const strict = problem.priorityMode === 'strict';
	const tiered = problem.priorityMode === 'tiered';
	const home = order[0];
	const base = stops[home].location;
	const service = stops.map(stop => (stop.serviceSeconds ?? 0) + (stop.bufferSeconds ?? 0));
	const opens = stops.map(stop => stop.windowStart ?? 0);
	const closes = stops.map(stop => stop.windowEnd ?? Infinity);
	const pull = stops.map(stop => strict || tiered || stop.priority === undefined ? 0 : priorityWeight(stop.priority));
	// Never decreases along the days. A fixed end comes after everything else.
	const tier = stops.map((stop, index) => fixedEnd && index === n - 1 ? Infinity : strict ? stop.priority ?? Number.MAX_VALUE : 0);
	const after: number[][] = stops.map(() => []);
	const before: number[][] = stops.map(() => []);
	for (const [first, second] of rules) { after[first].push(second); before[second].push(first); }
	const length = workingTime(days);
	const homeward = (from: number) => days.returnToStart ? seconds[from][base] : 0;
	const dayCount = Math.min(days.maxDays, days.each?.length ?? Infinity);
	// The last day there can be never stays, and without listed days no plan gets to day 2n.
	const { continueFromLastStop = [] } = days;
	const staying = new Set(continueFromLastStop === true ? [] : continueFromLastStop.filter(day => day < Math.min(dayCount - 1, 2 * n)));
	const listed = (day: number) => continueFromLastStop === true || staying.has(day);
	const lastListed = [...staying].reduce((most, day) => Math.max(most, day), -1);
	/** Can a day start where the one before it ended? Then the cost of a day depends on the days before it. */
	const chained = dayCount > 1 && (continueFromLastStop === true || staying.size > 0);

	// Days are all alike and always used from the first one on, unless hours, dates or levels tell them apart.
	const varied = chained || !!days.each && [...kinds.keys()].some(hours => hours.start !== days.start || hours.end !== days.end || hours.breakSeconds !== days.breakSeconds || hours.windows !== days.windows);
	const scheduled = tiered || varied || stops.some(isDated);
	const thorough = hasSchedule(problem, days);
	const allHours = [...kinds.keys()];
	// A free start may have a later day of its own. A fixed end is not visited before it.
	let endFrom = 0;
	const next = (index: number, from: number) => {
		const day = nextAllowedDay(stops[index], fixedEnd && index === n - 1 ? Math.max(from, endFrom) : from);
		return day < dayCount ? day : Infinity;
	};
	// Tiered: the last day of each stop that a less important one may not push it past, and how
	// late it may be reached on the day it was given.
	const lastDay: number[] = new Array(n).fill(Infinity);
	const givenDay: number[] = new Array(n).fill(-1);
	const latest: number[] = new Array(n).fill(Infinity);
	const limits = [lastDay, givenDay, latest];
	/** Cost of one day, or Infinity when it breaks the hours or a window. `out` collects its schedule. It leaves from the stop `start`, and `stays` where it ends. */
	const run = (day: number, list: number[], withHome: boolean, out?: RouteDay, start = home, stays = false): number => {
		const hours = days.each?.[day] ?? days;
		const middle = hours.start + (hours.end - hours.start) / 2;
		let clock = hours.start;
		let cost = 0;
		let at = stops[start].location;
		let breakStart: number | undefined;
		const rest = () => { breakStart = soonest(hours, clock, hours.breakSeconds); clock = breakStart + hours.breakSeconds; };
		const visit = (index: number) => {
			const { location } = stops[index];
			const travel = seconds[at][location];
			const arrive = soonest(hours, clock, travel) + travel;
			const start = soonest(hours, Math.max(arrive, opens[index]), service[index]);
			const wait = workingTime(hours, arrive, start);
			clock = start + service[index];
			// Nights are not counted, so a later day costs a priority stop one working day.
			cost += travel + WAIT_WEIGHT * wait + (pull[index] && pull[index] * (day * length + workingTime(hours, hours.start, arrive)));
			// Somebody who is there in time can still have to wait for the next working hours.
			if (start > closes[index] + EPSILON) cost = days.lateAllowed ? cost + LATE_WEIGHT * (start - closes[index]) : Infinity;
			if (day === givenDay[index] && arrive > latest[index] + EPSILON) cost = Infinity;
			out?.visits.push({ stop: index, arrive, start, depart: clock, wait, late: 0, travel, meters: meters[at][location] });
			at = location;
			// The break follows the first stop finished in the second half of the day.
			if (hours.breakSeconds && breakStart === undefined && clock >= middle) rest();
		};
		if (withHome) visit(home);
		for (const index of list) visit(index);
		// A day that only drives home needs no break.
		if (hours.breakSeconds && breakStart === undefined && (!chained || withHome || list.length)) rest();
		const back = stays ? 0 : homeward(at);
		clock = soonest(hours, clock, back) + back;
		if (out) {
			out.finish = clock;
			if (breakStart !== undefined) out.breakStart = breakStart;
			if (days.returnToStart && !stays) out.returnLeg = { travel: seconds[at][base], meters: meters[at][base] };
			if (!withHome || start !== home) out.from = start;
		}
		return clock > hours.end + EPSILON ? Infinity : cost + back;
	};

	/** The hours in which each stop fits on a day of its own; `allHours` itself when that is all of them. */
	const roomy: RouteHours[][] = [];
	/** The first day from `from` on that has these hours and that this stop may be on. */
	const nextWith = (hours: RouteHours, index: number, from: number) => {
		const numbers = kinds.get(hours)!;
		for (let day = next(index, from); day < Infinity;) {
			guard?.step();
			const same = days.each ? numbers[firstFrom(numbers, day)] ?? Infinity : day;
			if (same === day) return day;
			day = next(index, same);
		}
		return Infinity;
	};
	/** The first day from `from` on that this stop may be on and fits on by itself. */
	const fitting = (index: number, from: number) => chained || roomy[index] === allHours ? next(index, from)
		: roomy[index].reduce((first, hours) => Math.min(first, nextWith(hours, index, from)), Infinity);
	/** The first day this stop can have to itself, or why there is none. */
	const alone = (index: number): number | UnassignedReason => {
		roomy[index] = [];
		if (next(index, 0) === Infinity) return 'date';
		if (chained) {
			const known = new Set<string>();
			for (let day = next(index, 0); day < Infinity; day = next(index, day + 1)) {
				guard?.step();
				const hours = days.each?.[day] ?? days;
				const key = [allHours.indexOf(hours), listed(day)].join();
				if (!known.has(key) && run(day, index === home ? [] : [index], index === home, undefined, home, listed(day)) < Infinity) return day;
				known.add(key);
				if (!days.each && day > lastListed) break;
			}
		}
		const fits = chained ? [] : allHours.filter(hours => {
			guard?.step();
			return run(kinds.get(hours)![0] ?? 0, index === home ? [] : [index], index === home) < Infinity;
		});
		if (!fits.length) {
			const { location } = stops[index];
			return allHours.every(hours => [seconds[base][location], service[index], hours.breakSeconds, homeward(location)].reduce((clock, part) => soonest(hours, clock, part) + part, hours.start) > hours.end + EPSILON) ? 'too-long' : 'window';
		}
		roomy[index] = fits.length === allHours.length ? allHours : fits;
		const day = fitting(index, 0);
		return day < Infinity ? day : 'date';
	};
	/** Could another stop take the break of a day before this one begins? The replies of 1.5.0 do not ask. */
	const restedBefore = (index: number) => thorough && allHours.some(hours => {
		guard?.step();
		const { start, end, breakSeconds } = hours;
		const { location } = stops[index];
		const begin = soonest(hours, Math.max(opens[index], start + seconds[base][location], start + (end - start) / 2 + breakSeconds), service[index]);
		return breakSeconds > 0 && begin <= closes[index] + EPSILON && soonest(hours, begin + service[index], homeward(location)) + homeward(location) <= end + EPSILON && nextWith(hours, index, 0) < Infinity;
	});
	/** Does this stop fit on a day that starts at another stop and stays? Then its own day from the start point says nothing. */
	const closer = (index: number) => chained && allHours.some(hours => stops.some((_, other) => {
		guard?.step();
		return other !== index && run(kinds.get(hours)![0] ?? 0, [index], false, undefined, other, true) < Infinity;
	}));
	// Stops no day can take, whatever else happens, and those that need another stop to take the break or to start from.
	const reasons = new Map<number, UnassignedReason>();
	const needsBreak = new Map<number, UnassignedReason>();
	const homeDay = alone(home);
	const homeVisited = typeof homeDay === 'number';
	if (!homeVisited) reasons.set(home, homeDay);
	for (const index of order.slice(1)) {
		const day = alone(index);
		if (typeof day === 'string' && !restedBefore(index) && !(day !== 'date' && closer(index))) reasons.set(index, day);
		else if (before[index].some(prior => reasons.has(prior))) reasons.set(index, 'rule');
		else if (typeof day === 'string') needsBreak.set(index, day);
	}
	const candidates = order.slice(1).filter(index => !reasons.has(index));
	const { own, aim, planned } = planLevels({ ...problem, rules: rules.filter(([, second]) => !reasons.has(second)) });
	// For stops with dates and everything that has to come before them: the last day that will do.
	const dueBy: number[] = new Array(n).fill(Infinity);
	const setDue = (members: number[]) => {
		for (const index of members.filter(member => isDated(stops[member]))) {
			const due = Math.min(stops[index].onDays?.at(-1) ?? Infinity, stops[index].lastDay ?? Infinity, dayCount - 1, Number.MAX_SAFE_INTEGER);
			spread(index, before, prior => prior !== home && dueBy[prior] > due && ((dueBy[prior] = due), true));
		}
	};
	const turn = new Int32Array(n);
	order.forEach((index, at) => { turn[index] = fixedEnd && index === n - 1 ? n : at; });
	/** Stops with dates by importance, then the others; the tightest dates first. Strict levels come before all of that. */
	const byImportance = (a: number, b: number) => {
		const keys = (index: number) => [tier[index], isDated(stops[index]) ? own[index] : Infinity, dueBy[index], turn[index]];
		const [first, second] = [keys(a), keys(b)];
		const at = first.findIndex((key, which) => key !== second[which]);
		return at < 0 ? 0 : first[at] - second[at];
	};
	// A start with nothing to do needs no day of its own: it opens the first day there is.
	const homeIdle = !homeVisited || (!service[home] && allHours.every(hours => opens[home] <= hours.start && closes[home] >= hours.start) && !isDated(stops[home]));
	if (!homeIdle) endFrom = homeDay as number;

	// The plan and, per day, its number, its cost, its travel up to each stop, its whole travel and the time left besides.
	let plan: number[][] = [];
	let nth: number[] = [];
	let left: number[] = [];
	const cost: number[] = [];
	const reach: number[][] = [];
	const whole: number[] = [];
	const spare: number[] = [];
	const dayOf = new Int32Array(n);
	const spotOf = new Int32Array(n);
	/** Stops taken out for a moment, on the way to another place. The ones after them may stay. */
	const lifted = new Set<number>();
	const withHome = (day: number) => homeVisited && (homeIdle ? !day : nth[day] === homeDay);
	const usable = (day: number) => plan[day].length > 0 || (!homeIdle && nth[day] === homeDay);
	const may = (index: number, day: number) => day <= lastDay[index] && next(index, day) === day;
	const price = (day: number, list: number[], out?: RouteDay) => scheduled && !list.every(index => may(index, nth[day])) ? Infinity : run(nth[day], list, withHome(day), out);
	// Chained days: the stop where each day starts, the drive home on a day without work just before it, and whether it stays where it ends.
	const startOf: number[] = [];
	const lead: number[] = [];
	const stay: boolean[] = [];
	const mark = (day: number, list: number[]) => { plan[day] = list; list.forEach((index, spot) => { dayOf[index] = day; spotOf[index] = spot; }); };
	/** Chained: what a day costs that breaks something. Finite, so that two broken plans can be compared. */
	const BROKEN = 1e9;
	const priced = (value: number) => value === Infinity ? BROKEN : value;
	const broken = () => chained && cost.slice(0, plan.length).includes(Infinity);
	/** The stop to go on from after this day, if there is a later one. */
	const endOf = (day: number, list: number[], start: number) => listed(nth[day]) ? list.at(-1) ?? (withHome(day) ? home : start) : home;
	// Can somebody go on from a stop past an empty day that is too short for the drive home? First the search keeps every day
	// from which that drive is possible, so that no day ends farther out only to save it.
	let passes = false;
	let refused = false;
	/** How day `number` starts when the last day before it, `prior`, ended at the stop `at`. The first free day in between that is not listed and long enough drives home. */
	const startAfter = (prior: number, at: number, number: number): [start: number, lead: number] => {
		if (at === home) return [home, 0];
		const back = homeward(stops[at].location);
		for (let gap = prior + 1; gap < number && continueFromLastStop !== true; gap++) {
			if (listed(gap)) continue;
			const hours = days.each?.[gap] ?? days;
			if (soonest(hours, hours.start, back) + back <= hours.end + EPSILON) return [home, back];
			refused = true;
			if (!passes) return [home, Infinity];
		}
		return [at, 0];
	};
	const lastUsed = (lists?: Map<number, number[]>) => {
		let day = plan.length - 1;
		while (day > 0 && !(lists?.get(day) ?? plan[day]).length && !withHome(day)) day--;
		return day;
	};
	const priceFrom = (day: number, list: number[], start: number, stays: boolean) => list.every(index => may(index, nth[day])) ? run(nth[day], list, withHome(day), undefined, start, stays) : Infinity;
	/** The location from which a day that starts at `start` drives to the first stop of its list. */
	const originOf = (day: number, start: number) => withHome(day) ? base : stops[start].location;
	/** Works out the days from `first` on again as far as they differ; every day up to `through` does. */
	const chain = (first: number, through = first) => {
		const last = lastUsed();
		let at = first ? endOf(first - 1, plan[first - 1], startOf[first - 1]) : home;
		for (let day = first; day < plan.length; day++) {
			const list = plan[day];
			const [start, before] = day ? startAfter(nth[day - 1], at, nth[day]) : [home, 0];
			const stays = day < last && listed(nth[day]);
			if (day <= through || start !== startOf[day] || before !== lead[day] || stays !== stay[day]) {
				[startOf[day], lead[day], stay[day]] = [start, before, stays];
				cost[day] = before + priceFrom(day, list, start, stays);
				let from = originOf(day, start);
				const toFirst = withHome(day) ? seconds[stops[start].location][base] : 0;
				reach[day] = [before + toFirst];
				for (const index of list) { reach[day].push(reach[day].at(-1)! + seconds[from][stops[index].location]); from = stops[index].location; }
				whole[day] = reach[day].at(-1)! + (stays ? 0 : homeward(from));
				const hours = days.each?.[nth[day]] ?? days;
				spare[day] = list.reduce((time, index) => time - service[index], workingTime(hours) - hours.breakSeconds - (withHome(day) ? service[home] : 0)) - (whole[day] - before);
			}
			at = endOf(day, list, start);
		}
	};
	/** Chained: what the whole plan costs more with these days changed. BROKEN or more when that breaks a day that was fine. */
	const changeOf = (changes: [number, number[]][]) => {
		const lists = new Map(changes);
		const [old, last] = [lastUsed(), lastUsed(lists)];
		const first = Math.min(old, last, ...lists.keys());
		const through = Math.max(old, last, ...lists.keys());
		let more = 0;
		let at = first ? endOf(first - 1, plan[first - 1], startOf[first - 1]) : home;
		for (let day = first; day < plan.length; day++) {
			const list = lists.get(day) ?? plan[day];
			const [start, before] = day ? startAfter(nth[day - 1], at, nth[day]) : [home, 0];
			const stays = day < last && listed(nth[day]);
			if (list !== plan[day] || start !== startOf[day] || before !== lead[day] || stays !== stay[day]) more += priced(before + priceFrom(day, list, start, stays)) - priced(cost[day]);
			else if (day >= through) break;
			at = endOf(day, list, start);
		}
		return more;
	};
	/** Chained: at least this much more is what the days from `day` on cost when the one before them ends at the stop `at`. */
	const knockOn = (day: number, at: number) => {
		if (day >= plan.length) return 0;
		const [start, before] = startAfter(nth[day - 1], at, nth[day]);
		if (start === startOf[day] && before === lead[day]) return 0;
		if (!plan[day].length) return -Infinity;
		const toFirst = withHome(day) ? seconds[stops[start].location][base] : 0;
		return before + toFirst + seconds[originOf(day, start)][stops[plan[day][0]].location] + whole[day] - reach[day][1] - priced(cost[day]);
	};
	const store = (day: number, list: number[]) => {
		if (chained) {
			const last = lastUsed();
			mark(day, list);
			chain(Math.min(day, last, lastUsed()), day);
			return;
		}
		mark(day, list);
		cost[day] = price(day, list);
		reach[day] = [0];
		let from = base;
		for (const index of list) { reach[day].push(reach[day].at(-1)! + seconds[from][stops[index].location]); from = stops[index].location; }
		whole[day] = reach[day].at(-1)! + homeward(from);
		const hours = days.each?.[nth[day]] ?? days;
		spare[day] = list.reduce((time, index) => time - service[index], workingTime(hours) - hours.breakSeconds - (withHome(day) ? service[home] : 0)) - whole[day];
	};
	const load = (lists: number[][], unplaced: number[], numbers = lists.map((_, day) => day)) => {
		plan = [];
		nth = numbers;
		left = unplaced;
		dayOf.fill(-1);
		if (homeVisited) { dayOf[home] = homeIdle ? 0 : nth.indexOf(homeDay); spotOf[home] = -1; }
		if (chained) { lists.forEach((list, day) => mark(day, list)); chain(0, plan.length); } else lists.forEach((list, day) => store(day, list));
	};
	const save = () => {
		const [lists, unplaced, numbers, old, passed] = [plan.slice(), left.slice(), nth.slice(), limits.map(values => values.slice()), passes];
		return () => {
			passes = passed;
			limits.forEach((values, which) => old[which].forEach((value, index) => { values[index] = value; }));
			load(lists.slice(), unplaced.slice(), numbers.slice());
		};
	};
	const earlier = (first: number, second: number) => dayOf[first] < dayOf[second] || (dayOf[first] === dayOf[second] && spotOf[first] < spotOf[second]);
	const tierBefore = (day: number) => { while (--day >= 0 && !plan[day].length); return day < 0 ? -Infinity : tier[plan[day].at(-1)!]; };
	const tierFrom = (day: number) => { while (day < plan.length && !plan[day].length) day++; return day < plan.length ? tier[plan[day][0]] : Infinity; };
	const ordered = (day: number) => {
		const list = plan[day];
		if (!list.length) return true;
		if (tierBefore(day) > tier[list[0]] || tier[list.at(-1)!] > tierFrom(day + 1)) return false;
		return list.every((index, spot) => (!spot || tier[list[spot - 1]] <= tier[index])
			&& before[index].every(prior => dayOf[prior] < 0 ? lifted.has(prior) : earlier(prior, index)) && after[index].every(later => dayOf[later] < 0 || earlier(index, later)));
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

	/** The cheapest place on one day for a stop, when that costs less than `below`: the days that change and what they cost more. A stop that is in the plan leaves the day it is on. */
	const spotOn = (index: number, day: number, below: number) => {
		const { location } = stops[index];
		const list = plan[day];
		const source = dayOf[index];
		let rest: [number, number[]][] = [];
		let less = 0;
		let best: [number, number[]][] | null = null;
		let bestCost = chained ? Math.min(below, BROKEN / 2) : below;
		// Taking the stop out of an earlier day can change where this one starts, and a day without stops can become one that stays.
		const bounded = !chained || (source < 0 && list.length > 0);
		for (let spot = 0; spot <= list.length; spot++) {
			guard?.step();
			const from = spot ? stops[list[spot - 1]].location : chained ? originOf(day, startOf[day]) : base;
			const onward = spot < list.length ? seconds[location][stops[list[spot]].location] - seconds[from][stops[list[spot]].location] : chained && stay[day] ? 0 : homeward(location) - homeward(from);
			// Waiting only takes more time than this. Twice the margin, for sums added up in another order.
			if ((bounded || source > day) && seconds[from][location] + onward + service[index] > spare[day] + 2 * EPSILON) continue;
			if (chained) {
				const least = whole[day] + seconds[from][location] + onward - priced(cost[day]) + (spot === list.length && stay[day] ? knockOn(day + 1, endOf(day, [index], startOf[day])) : 0);
				if (bounded && least >= bestCost - EPSILON) continue;
				const changes: [number, number[]][] = [[day, [...list.slice(0, spot), index, ...list.slice(spot)]], ...(source < 0 ? [] : [[source, plan[source].filter(other => other !== index)] as [number, number[]]])];
				const more = changeOf(changes);
				if (more < bestCost - EPSILON && allowed(changes, source < 0 ? index : -1)) { best = changes; bestCost = more; }
				continue;
			}
			if (source >= 0 && !rest.length) {
				rest = [[source, plan[source].filter(other => other !== index)]];
				less = price(...rest[0]) - cost[source];
				if (less === Infinity) return null;
			}
			// A day costs at least its travel, which this leg change gives exactly.
			if (whole[day] + seconds[from][location] + onward - cost[day] + less >= bestCost - EPSILON) continue;
			const changed = [...list.slice(0, spot), index, ...list.slice(spot)];
			const more = price(day, changed) - cost[day] + less;
			const changes: [number, number[]][] = [[day, changed], ...rest];
			if (more < bestCost - EPSILON && allowed(changes, source < 0 ? index : -1)) { best = changes; bestCost = more; }
		}
		return best && { changes: best, more: bestCost };
	};
	/** Puts a stop where it costs least in the days there are, or in those numbered `first` up to, not including, `until`. */
	const insert = (index: number, first = 0, until = Infinity) => {
		let best: ReturnType<typeof spotOn> = null;
		plan.forEach((list, day) => {
			if (scheduled) {
				if (nth[day] < first || nth[day] >= until || !may(index, nth[day])) return;
				work += TRIAL_WORK * (list.length + 1);
			}
			best = spotOn(index, day, best?.more ?? Infinity) ?? best;
		});
		if (best) store(...(best as NonNullable<ReturnType<typeof spotOn>>).changes[0]);
		return !!best;
	};
	/** Chained: does this stop fit on unused day `number`, at `position` in the plan, and does the day after it still fit then? */
	const opensAt = (index: number, number: number, position: number) => {
		const [start, before] = position ? startAfter(nth[position - 1], endOf(position - 1, plan[position - 1], startOf[position - 1]), number) : [home, 0];
		const followed = position <= lastUsed();
		if (before + run(number, [index], false, undefined, start, followed && listed(number)) === Infinity) return false;
		if (!followed) return true;
		const [then, more] = startAfter(number, listed(number) ? index : home, nth[position]);
		return cost[position] === Infinity || more + run(nth[position], plan[position], !homeIdle && withHome(position), undefined, then, stay[position]) < Infinity;
	};
	/** The first unused day, up to `until`, that this stop can open. */
	const unused = (index: number, until = Infinity) => {
		for (let day = fitting(index, 0); day <= until && day <= lastDay[index] && day < Infinity; day = fitting(index, day + 1)) {
			guard?.step();
			let position = firstFrom(nth, day);
			if (nth[position] === day) {
				while (nth[position + 1] === day + 1) { position++; day++; }
				continue;
			}
			if (chained && !days.each && position === nth.length && day > Math.max(nth.at(-1) ?? -1, lastListed) + 1) break;
			const free = before[index].every(prior => (prior === home && homeIdle) || (dayOf[prior] < 0 ? lifted.has(prior) : dayOf[prior] < position))
				&& after[index].every(later => dayOf[later] < 0 || dayOf[later] >= position)
				&& tierBefore(position) <= tier[index] && tier[index] <= tierFrom(position);
			// It fits by itself, so only the time it may not be later than can still keep it out, on one day.
			if (free && (chained ? opensAt(index, day, position) : run(day, [index], false) < Infinity)) return day;
			// What keeps it out here does so on every day up to the next one in use.
			if (free) continue;
			if (position === nth.length) break;
			day = nth[position];
		}
		return Infinity;
	};
	const open = (index: number, number = scheduled ? unused(index) : plan.length) => {
		if (scheduled) {
			if (number === Infinity) return false;
			const position = firstFrom(nth, number);
			load([...plan.slice(0, position), [index], ...plan.slice(position)], left, [...nth.slice(0, position), number, ...nth.slice(position)]);
			return true;
		}
		if (plan.length >= dayCount) return false;
		const day = plan.push([]) - 1;
		nth[day] = day;
		if (price(day, [index]) < Infinity && allowed([[day, [index]]], index)) { store(day, [index]); return true; }
		plan.pop();
		nth.pop();
		return false;
	};
	/** Places a stop. Days are taken into use in order: none is opened, or joined, past an unused one. */
	const settle = (index: number): boolean => {
		if (!scheduled) return insert(index) || open(index);
		for (const until of new Set([dueBy[index], Infinity])) {
			const day = unused(index, until);
			if (insert(index, 0, Math.min(day, until + 1)) || open(index, day)) return true;
		}
		const end = n - 1;
		if (!fixedEnd || index === end || dayOf[end] < 0) return false;
		// A fixed end goes to a later place when that lets this stop in.
		const restore = save();
		store(dayOf[end], plan[dayOf[end]].slice(0, -1));
		dayOf[end] = -1;
		if (settle(index) && settle(end)) return true;
		restore();
		return false;
	};
	const listsOf = (some: number[]) => [...new Set(some)].map((day): [number, number[]] => [day, plan[day]]);
	const lift = (outs: number[]) => {
		for (const day of new Set(outs.map(out => dayOf[out]))) store(day, plan[day].filter(index => !outs.includes(index)));
		for (const out of outs) { dayOf[out] = -1; lifted.add(out); }
	};
	/** Placed stops that must be visited before `index` but are on a later day than `day`, or the other way round. */
	const inTheWay = (index: number, day: number) => [
		...spread(index, before, prior => prior === index || dayOf[prior] > day).slice(1),
		...spread(index, after, later => later === index || (dayOf[later] >= 0 && dayOf[later] < day)).slice(1)
	];
	/**
	 * Makes room on a full day by finding other places for some of its stops: one, two, or the
	 * longest or shortest few. Those may make room in turn, `depth` times.
	 */
	const squeeze = (index: number, depth: number, limit: number): boolean => {
		for (let day = 0; day < plan.length; day++) {
			const number = nth[day];
			if (!may(index, number)) continue;
			const away = [...new Set(inTheWay(index, day))];
			if (away.includes(home)) continue;
			const movable = [...plan[day]].sort((a, b) => service[b] - service[a]);
			const groups = [...(away.length ? [[]] : []), ...movable.map(out => [out]), ...movable.flatMap((out, spot) => movable.slice(spot + 1).map(other => [out, other])), ...movable.slice(2).flatMap((_, more) => [movable.slice(0, more + 3), movable.slice(-more - 3)])];
			for (const group of groups) {
				if (work > limit || stopNow()) return false;
				const outs = [...away, ...group];
				const old = listsOf([day, ...outs.map(out => dayOf[out])]);
				work += TRIAL_WORK * old.reduce((sum, [, { length }]) => sum + length, 0);
				lift(outs);
				const fits = insert(index, number, number + 1);
				const changed = plan[day];
				dayOf[index] = -1;
				for (const [at, list] of old) store(at, list);
				if (fits) {
					work += plan.reduce((sum, { length }) => sum + length, 0);
					const restore = save();
					lift(outs);
					store(day, changed);
					const settled = outs.every(out => {
						const placed = settle(out) || (depth > 0 && squeeze(out, depth - 1, limit));
						lifted.delete(out);
						return placed;
					});
					if (settled && !broken()) return true;
					restore();
				}
				for (const out of outs) lifted.delete(out);
			}
		}
		return false;
	};
	/**
	 * Chained: cuts a day in two and puts a stop between the parts, on a day of its own or with one of them,
	 * and moves the later days on. A stop too far away for a day there and back can have a place in between.
	 */
	const wedge = (index: number) => {
		const [restore, lists, numbers] = [save(), plan, nth];
		let best: (() => void) | null = null;
		let bestScore: number[] = [];
		lists.forEach((list, day) => {
			for (let cut = 0; cut <= list.length && work < roomLimit; cut++) {
				const [head, tail] = [list.slice(0, cut), list.slice(cut)];
				for (const parts of [[head, [index], tail], [[...head, index], tail], [head, [index, ...tail]]]) {
					guard?.step();
					const rest = [...parts.filter((part, at) => part.length || (!at && !homeIdle && numbers[day] === homeDay)), ...lists.slice(day + 1)];
					const later = rest.length - (lists.length - day - 1);
					const dates = numbers.slice(0, day);
					rest.forEach((_, at) => dates.push(Math.max((dates.at(-1) ?? -1) + 1, at < later ? numbers[day] : numbers[day + 1 + at - later])));
					if (dates.at(-1)! >= dayCount || (!homeIdle && !dates.includes(homeDay as number))) continue;
					load([...lists.slice(0, day), ...rest], left, dates);
					work += TRIAL_WORK * plan.reduce((sum, { length }) => sum + length, 0);
					if (broken() || !plan.every((_, at) => ordered(at))) continue;
					const found = [plan.length, total()];
					if (!best || lower(found, bestScore)) { best = save(); bestScore = found; }
				}
			}
		});
		((best as (() => void) | null) ?? restore)();
		return !!best;
	};
	const place = (index: number) => {
		if (settle(index) || (chained && wedge(index))) return true;
		// Each stop may use half of what is left for making room, so one hopeless stop cannot use it all.
		const limit = work + (roomLimit - work) / 2;
		for (let depth = 0; scheduled && depth < plan.length && work < limit; depth++) if (squeeze(index, depth, limit)) return true;
		return false;
	};
	// The stop that kept out the last group. Until something is placed, whatever waits for it stays out too.
	let blocked = -1;
	/** Places a stop together with everything that has to come before it, or nothing at all. */
	const placeWithPrior = (index: number) => {
		// A fixed end is placed ahead of its own level, but does not take others along before that.
		if (!scheduled || (tier[index] === Infinity && own[index] > stage)) return place(index);
		const needed = new Set([index]);
		for (const later of needed) for (const prior of before[later]) if (dayOf[prior] < 0) needed.add(prior);
		if (needed.has(blocked)) return false;
		const restore = needed.size > 1 && save();
		const failed = [...needed].sort((a, b) => turn[a] - turn[b]).find(stop => !place(stop));
		blocked = failed ?? -1;
		if (failed !== undefined && restore) restore();
		return failed === undefined;
	};
	/** Strict: with a more important stop left out, this one has to wait too. A fixed end is no priority level, and neither a full date nor a day without the right break holds anybody back. */
	const outranked = (index: number, unplaced: number[]) => {
		const first = unplaced.find(other => !isDated(stops[other]) && !needsBreak.has(other));
		return first !== undefined && tier[index] < Infinity && tier[first] < tier[index];
	};
	// `left` keeps the order of `candidates`, so its first stop has the most important level.
	const placeLeft = () => {
		blocked = -1;
		const kept: number[] = [];
		for (const index of left) if (dayOf[index] < 0 && (outranked(index, kept) || !placeWithPrior(index))) kept.push(index);
		const placed = kept.length < left.length;
		left = kept.filter(index => dayOf[index] < 0);
		return placed;
	};
	/** Makes room for a fixed end on the last allowed day by taking out the stops before it. */
	const reserveEnd = () => {
		const end = n - 1;
		if (scheduled || !fixedEnd || left.at(-1) !== end) return;
		const needed = spread(end, before, () => true);
		if (needed.some(index => index !== end && dayOf[index] < 0)) return;
		const day = plan.length - 1;
		const list = [...plan[day], end];
		for (let spot = list.length - 2; spot >= 0 && price(day, list) === Infinity; spot--) if (!needed.includes(list[spot])) list.splice(spot, 1);
		if (price(day, list) === Infinity) return;
		for (const index of plan[day]) dayOf[index] = -1;
		store(day, list);
		left = candidates.filter(index => dayOf[index] < 0);
		placeLeft();
	};
	/** First plan: cut the long route where the day is full, or put every stop in its cheapest place. */
	const build = (cut: boolean, members: number[]) => {
		blocked = -1;
		for (const index of members) {
			guard?.step();
			const last = plan.length - 1;
			if (dayOf[index] >= 0) continue;
			if (outranked(index, left) || ((cut || !scheduled) && before[index].some(prior => dayOf[prior] < 0))) left.push(index);
			else if (cut && last >= 0 && price(last, [...plan[last], index]) < Infinity) store(last, [...plan[last], index]);
			else if (!(cut ? open(index) : placeWithPrior(index))) left.push(index);
		}
		left = left.filter(index => dayOf[index] < 0);
		placeLeft();
		reserveEnd();
	};
	/**
	 * Puts every stop in its cheapest place, a fixed end first: it moves along, so a stop that leaves
	 * no room for it is the one that stays out, and never a more important one. An end that waits
	 * for stops of less important levels does not take them along before its own level.
	 */
	const buildScheduled = (members: number[]) => {
		const end = n - 1;
		const start = save();
		const needed = members.at(-1) === end && tier[end] === Infinity ? spread(end, before, prior => dayOf[prior] < 0).slice(1).sort((a, b) => turn[a] - turn[b]) : [];
		if (!needed.length || own[end] <= stage) return build(false, tier[members.at(-1)!] === Infinity ? [end, ...members] : members);
		build(false, members);
		if (dayOf[end] >= 0 || needed.some(index => dayOf[index] < 0)) return;
		const without = save();
		start();
		build(false, [...needed, end, ...members]);
		if (dayOf[end] < 0) without();
	};
	// The level that is being planned.
	let stage = 0;
	// Front: the days are being filled from the first one on.
	let filling = false;
	/** Front: the days of the plan that only counts days and driving. */
	let most = 0;
	let work = 0;
	let tried = 0;
	let exhausted = false;
	let lastMoment = until ?? now() + budgetMs;
	const allWork = budgetMs * WORK_PER_MS;
	let shareMs = budgetMs;
	let deadline = lastMoment;
	let workLimit = allWork;
	let roomLimit = allWork / 2;
	const late = () => {
		if (now() <= deadline) return false;
		ranOut?.();
		return true;
	};
	const stopNow = () => exhausted ||= work > workLimit || late();
	/** Travel of day `a` with `size` stops at `spot` replaced by `count` stops of day `b` from `from`. */
	const swapped = (a: number, spot: number, size: number, b: number, from: number, count: number) => {
		const list = plan[a];
		let at = spot ? stops[list[spot - 1]].location : chained ? originOf(a, startOf[a]) : base;
		let travel = reach[a][spot];
		if (count) {
			travel += seconds[at][stops[plan[b][from]].location] + reach[b][from + count] - reach[b][from + 1];
			at = stops[plan[b][from + count - 1]].location;
		}
		const rest = spot + size;
		return rest < list.length ? travel + seconds[at][stops[list[rest]].location] + whole[a] - reach[a][rest + 1] : chained && stay[a] ? travel : travel + homeward(at);
	};
	/** Chained: at least this much more is what the plan costs after an exchange. */
	const leastMore = (a: number, i: number, s: number, b: number, j: number, t: number) => {
		const [first, second] = [plan[a], plan[b]];
		if (first.length === s - t || second.length === t - s) return -Infinity;
		const endA = i + s < first.length ? first.at(-1)! : t ? second[j + t - 1] : first[i - 1];
		const endB = j + t < second.length ? second.at(-1)! : s ? first[i + s - 1] : second[j - 1];
		let more = swapped(a, i, s, b, j, t) + swapped(b, j, t, a, i, s) - cost[a] - cost[b];
		if (stay[b] && endB !== second.at(-1)) more += knockOn(b + 1, endB);
		if (!stay[a] || endA === first.at(-1)) return more;
		if (a + 1 < b) return more + knockOn(a + 1, endA);
		// Day `b` itself starts somewhere else.
		const [start, before] = startAfter(nth[a], endA, nth[b]);
		if (withHome(b)) return -Infinity;
		const to = stops[j ? second[0] : s ? first[i] : second[t]].location;
		return more + before - lead[b] + seconds[stops[start].location][to] - seconds[stops[startOf[b]].location][to];
	};
	const tryExchange = (a: number, i: number, s: number, b: number, j: number, t: number) => {
		if (++tried % CLOCK_EVERY === 0) stopNow();
		work += TRIAL_WORK;
		const old = cost[a] + cost[b] - EPSILON;
		if (chained ? leastMore(a, i, s, b, j, t) >= -EPSILON : swapped(a, i, s, b, j, t) + swapped(b, j, t, a, i, s) >= old) return false;
		const [first, second] = [plan[a], plan[b]];
		work += TRIAL_WORK * (first.length + second.length);
		const changes: [number, number[]][] = [
			[a, [...first.slice(0, i), ...second.slice(j, j + t), ...first.slice(i + s)]],
			[b, [...second.slice(0, j), ...first.slice(i, i + s), ...second.slice(j + t)]]
		];
		if ((chained ? changeOf(changes) >= -EPSILON : price(...changes[0]) + price(...changes[1]) >= old) || !allowed(changes)) return false;
		// Nothing moves to a later day that leaves an earlier one it could have unused.
		if (scheduled && s && ((!changes[0][1].length && (homeIdle || nth[a] !== homeDay)) || first.slice(i, i + s).some(index => unused(index, nth[b] - 1) < Infinity))) return false;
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
	/** Chained: the place a day drives to after its last stop, when that is not where it started. */
	const goal = (day: number, origin: number): RouteStop[] => {
		if (!stay[day]) return days.returnToStart && origin !== base ? [{ location: base }] : [];
		// Between this day and the next one there can be a free day that drives home.
		if (lead[day + 1] || withHome(day + 1)) return [{ location: base }];
		return plan[day + 1].length && startOf[day + 1] !== home ? [{ location: stops[plan[day + 1][0]].location }] : [];
	};
	/**
	 * Reorders one day with the single-route solver. Returns whether the day changed. `forMs`, its share of
	 * the budget, is counted work: a share of the clock would be a few milliseconds, which any pause uses up.
	 * shortcut: that solver does not know the windows of a day, so price() can refuse its order. Teach it when days with windows drive too much.
	 */
	const reorder = (day: number, atMost: number, rank?: Int32Array, forMs = shareMs / REORDER_SHARE / plan.length) => {
		const list = plan[day];
		if (list.length < 2) return false;
		const members = [home, ...list];
		const spots = new Map(members.map((index, spot) => [index, spot]));
		const ended = tier[list.at(-1)!] === Infinity;
		const origin = chained ? originOf(day, startOf[day]) : base;
		// A day that does not end where it starts gets a last stop without work: where it goes on, or the start point.
		const onward = chained && !ended ? goal(day, origin) : [];
		const found = orderRoute({
			...problem, departAt: (days.each?.[nth[day]] ?? days).start, roundtrip: days.returnToStart && origin === base && !(chained && stay[day]), fixedStart: true, fixedEnd: ended || onward.length > 0,
			stops: [...members.map((index, spot) => !spot && !withHome(day) ? { location: origin } : givenDay[index] === nth[day] ? { ...stops[index], windowEnd: Math.min(closes[index], latest[index]) } : stops[index]), ...onward],
			rules: list.flatMap(index => after[index].filter(later => dayOf[later] === day).map((later): [number, number] => [spots.get(index)!, spots.get(later)!]))
		}, { budgetMs: late() ? 0 : forMs, now: () => late() ? Infinity : 0, guard, ranOut, worked: units => { work += units; }, ...(rank ? { inputOrder: [0, ...[...list].sort((a, b) => rank[a] - rank[b]).map(index => spots.get(index)!), ...onward.map(() => members.length)] } : {}) }).slice(1, members.length).map(spot => members[spot]);
		if (found.every((index, spot) => index === list[spot]) || (chained ? changeOf([[day, found]]) > atMost : price(day, found) > cost[day] + atMost)) return false;
		store(day, found);
		return true;
	};
	/** Drops the days without work and moves the others as early as they can go. */
	const tidy = () => {
		const used = plan.map((_, day) => day).filter(usable);
		if (!scheduled) {
			if (plan.length > 1 && used.length < plan.length) load(used.map(day => plan[day]), left);
			return;
		}
		load(used.map(day => plan[day]), left, used.map(day => nth[day]));
		plan.forEach((list, day) => {
			if (!homeIdle && nth[day] === homeDay) return;
			const full = new Set<RouteHours>();
			for (let number = day ? nth[day - 1] + 1 : 0; number < nth[day]; number++) {
				guard?.step();
				if (days.each && full.has(days.each[number])) continue;
				const open = list.reduce((from, index) => next(index, from), number);
				if (open > number) number = open - 1;
				else if (chained) {
					const old = nth[day];
					const fine = !broken();
					nth[day] = number;
					chain(day);
					if (fine && !broken()) continue;
					nth[day] = old;
					chain(day);
					if (continueFromLastStop === true && !days.each) break;
				}
				else if (run(number, list, withHome(day)) < Infinity) { nth[day] = number; store(day, list); } else if (!days.each) return;
				// On other days with these hours it is the same, unless a stop may only not be later than it was given this very day.
				else if (!list.some(index => givenDay[index] === number)) full.add(days.each[number]);
			}
		});
	};
	/**
	 * From the first day on: while a stop of a later day fits into this one, moves the one that adds the
	 * least cost. Every move is to an earlier day and no day is added, so this ends. Between two days
	 * that are both in `known` there is nothing to look for.
	 */
	const bringForward = (known = new Set<number[]>()) => {
		if (chained) known = new Set();
		for (let again = true; again; known = new Set()) {
			again = false;
			for (let day = 0; day < plan.length; day++) while (usable(day)) {
				let best: ReturnType<typeof spotOn> = null;
				for (let later = day + 1; later < plan.length; later++) {
					if (known.has(plan[day]) && known.has(plan[later])) continue;
					work += plan[later].length * (plan[day].length + 1);
					for (const index of plan[later]) if (!scheduled || may(index, nth[day])) best = spotOn(index, day, best?.more ?? Infinity) ?? best;
				}
				if (!best) break;
				for (const change of best.changes) store(...change);
				again = true;
			}
			// On its new date a day can have other hours.
			const old = nth;
			tidy();
			again ||= nth.some((number, day) => number !== old[day]);
		}
	};
	/** Fills the days from the first one on, and puts each in its cheapest order. A day without work is only taken into use when there are no more days than before. */
	const fillDays = () => {
		for (let again = true; again;) {
			again = false;
			bringForward();
			for (let day = 0; scheduled && plan.length < most && day < plan.length && !again; day++) for (const index of plan[day]) {
				const number = unused(index, nth[day] - 1);
				const rest = plan[day].filter(other => other !== index);
				if (number === Infinity || (!chained && price(day, rest) === Infinity)) continue;
				const undo = chained && save();
				store(day, rest);
				dayOf[index] = -1;
				open(index, number);
				if (undo && broken()) { undo(); continue; }
				again = true;
				break;
			}
			plan.forEach((_, day) => { if (reorder(day, -EPSILON)) again = true; });
		}
	};
	const improve = () => {
		const settled = new Set<string>();
		for (let improved = true; improved && !stopNow();) {
			improved = exchange();
			tidy();
			for (let day = 0; day < plan.length && !stopNow(); day++) {
				const key = `${scheduled ? `${nth[day]}:` : day ? '' : 'first:'}${plan[day].join()}`;
				if (settled.has(key)) continue;
				settled.add(key);
				if (reorder(day, -EPSILON)) improved = true;
			}
		}
	};

	/**
	 * Exchanges end where no small move helps. This goes on from there by ruin and recreate: it takes
	 * runs of stops out of days that are close to each other, and puts each stop back where it costs least.
	 */
	const explore = () => {
		const placed = plan.flat().sort((a, b) => a - b);
		if (placed.length < 3) return;
		// One day is one route, and there is nothing to move between days: all of the work goes to its order.
		if (plan.length < 2) { reorder(0, -EPSILON, undefined, Math.max(0, workLimit - work) / WORK_PER_MS); return; }
		const random = repeatableRandom();
		const around = new Map<number, number[]>();
		/** The stops of the plan, nearest first. */
		const near = (index: number) => {
			if (!around.has(index)) {
				const travel = seconds[stops[index].location];
				work += TRIAL_WORK * placed.length;
				around.set(index, [...placed].sort((a, b) => travel[stops[a].location] - travel[stops[b].location] || a - b));
			}
			return around.get(index)!;
		};
		const ruin = () => {
			const longest = Math.ceil(Math.min(LONGEST_RUN, placed.length / plan.length));
			const runs = 1 + random(Math.ceil(4 * RUIN / (1 + longest)));
			const outs: number[] = [];
			const hit = new Set<number>();
			for (const index of near(placed[random(placed.length)])) {
				const day = dayOf[index];
				if (day < 0 || hit.has(day)) continue;
				hit.add(day);
				const { length } = plan[day];
				const size = 1 + random(Math.min(length, longest));
				const first = Math.max(0, spotOf[index] - size + 1);
				const from = first + random(Math.min(spotOf[index], length - size) - first + 1);
				outs.push(...plan[day].slice(from, from + size));
				if (hit.size === runs) break;
			}
			lift(outs);
			return outs;
		};
		/** Puts these stops back in any order and returns the ones that fit nowhere. */
		const recreate = (outs: number[]) => {
			const spent = work + outs.length * (PUT_BACK_WORK + placed.length + plan.length);
			for (const out of outs) lifted.add(out);
			const turns = new Map(outs.map(out => [out, random(1 << 30)]));
			const failed = outs.sort((a, b) => turns.get(a)! - turns.get(b)!).filter(out => !insert(out, 0, scheduled ? unused(out) : Infinity));
			lifted.clear();
			work = spent;
			return failed;
		};
		/** Drops empty days. Returns whether somebody is now on a later day than an unused one. `moved`: also look when no day is empty. */
		const skipsDay = (moved = false) => {
			if (!moved && plan.every((_, day) => usable(day))) return false;
			tidy();
			work += TRIAL_WORK * placed.length;
			return scheduled && plan.some((list, day) => list.some(index => unused(index, nth[day] - 1) < Infinity));
		};
		/** Like save(), but going back is cheap when few days have changed. `out` are the stops that are not in the plan. */
		const remember = (out: number[]) => {
			const [lists, numbers] = [plan.slice(), nth.slice()];
			return () => {
				if (nth.length !== numbers.length || nth.some((number, day) => number !== numbers[day])) load(lists, left, numbers.slice());
				else lists.forEach((list, day) => { if (plan[day] !== list) store(day, list); });
				for (const index of out) dayOf[index] = -1;
			};
		};
		let best = save();
		const keep = () => { best = save(); if (complete) complete = best; };
		const share = work + (workLimit - work) / FEWER_SHARE;
		const weight = (day: number) => plan[day].reduce((sum, index) => sum + pull[index], 0);
		/** In prefer mode: whole days change places when that brings important stops forward. Moving a few stops at a time does not get there. */
		const tradeDays = () => {
			const old = total();
			for (let day = 1; day < plan.length && !late(); day++) for (let at = day; at && weight(at) > weight(at - 1) + EPSILON; at--) {
				guard?.step();
				work += TRIAL_WORK * (plan[at].length + plan[at - 1].length);
				const changes: [number, number[]][] = [[at - 1, plan[at]], [at, plan[at - 1]]];
				if ((chained ? changeOf(changes) >= -EPSILON : price(...changes[0]) + price(...changes[1]) >= cost[at - 1] + cost[at] - EPSILON) || !allowed(changes)) break;
				for (const change of changes) store(...change);
			}
			if (filling) bringForward();
			if (total() >= old - EPSILON) { if (filling) best(); return; }
			if (skipsDay(true)) best(); else keep();
		};
		const served = (list: number[]) => list.reduce((sum, index) => sum + service[index], 0);
		const fewest = served(placed) / Math.max(...allHours.map(hours => workingTime(hours) - hours.breakSeconds));

		// First do without a day: the stops of the one with the least work have to fit in the others.
		for (let fewer = true; fewer && plan.length - 1 >= fewest;) {
			fewer = false;
			const loads = plan.map((list, day) => !homeIdle && nth[day] === homeDay ? Infinity : served(list));
			const gone = loads.indexOf(Math.min(...loads));
			let out = plan[gone];
			load(plan.filter((_, day) => day !== gone), left, scheduled ? nth.filter((_, day) => day !== gone) : undefined);
			// A stop counts more every time it fits nowhere, so the hard ones get their place first.
			const misses = new Map(placed.map(index => [index, 1]));
			const weigh = () => out.reduce((sum, index) => sum + misses.get(index)!, 0);
			let undo = remember(out);
			let old = weigh();
			for (let round = 0; round < FEWER_ROUNDS * placed.length && work < share && !fewer && !stopNow(); round++) {
				guard?.step();
				const kept = out;
				out = recreate([...ruin(), ...out]);
				for (const index of out) misses.set(index, misses.get(index)! + 1);
				if (!out.length && !broken() && !skipsDay(true)) { fewer = true; keep(); }
				else if (out.length && weigh() <= old) { undo = remember(out); old = weigh(); }
				else { undo(); out = kept; }
			}
			best();
		}
		if (filling) { fillDays(); keep(); }
		tradeDays();

		// Then drive less. A longer plan is accepted now and then, less and less often (simulated annealing).
		const [from, rest] = [work, workLimit - work];
		const rounds = ROUNDS * placed.length;
		const hot = HOT * whole.slice(0, plan.length).reduce((sum, value) => sum + value, 0) / placed.length;
		let current = total();
		let lowest = current;
		let undo = remember([]);
		let known = new Set(plan);
		for (let round = 0; round < rounds && !stopNow(); round++) {
			guard?.step();
			const { length } = plan;
			const heat = hot * COLD ** Math.max(round / rounds, (work - from) / rest);
			const accepted = current - heat * Math.log((random(1 << 30) + 1) / (1 << 30));
			const failed = recreate(ruin()).length > 0 || broken();
			if (filling && !failed) bringForward(known);
			if (failed || skipsDay(filling) || (plan.length === length && total() >= accepted)) { undo(); continue; }
			undo = remember([]);
			known = new Set(plan);
			current = total();
			if (plan.length < length || current < lowest - EPSILON) { lowest = current; keep(); }
		}
		best();
		tradeDays();
	};

	// Tiered: every level is planned on top of the ones above it. The other modes have one level.
	const levels = tiered ? [...new Set([0, ...candidates.flatMap(index => [aim[index], own[index]])])].sort((a, b) => a - b) : [0];
	const bestPlace: ({ day: number; arrive: number } | undefined)[] = new Array(n).fill(undefined);
	const scheduleOf = (day: number) => {
		const out: RouteDay = { day: nth[day], visits: [], returnLeg: null, finish: days.start };
		run(nth[day], plan[day], withHome(day), out, startOf[day], stay[day]);
		return out;
	};
	const lastDated = Math.max(...levels.filter(level => level < 0));
	/** Less important stops may move the stops of this level only as far as the tolerance. */
	const protect = (level: number) => plan.forEach((_, day) => {
		for (const { stop, arrive } of scheduleOf(day).visits) {
			if (own[stop] !== level || stop === home || tier[stop] === Infinity) continue;
			// Front keeps the best places of the other plan. A day that fills up earlier than that counts as well.
			if (filling) { lastDay[stop] = Math.min(lastDay[stop], nth[day] + tolerance.days); continue; }
			bestPlace[stop] = { day: nth[day], arrive };
			lastDay[stop] = nth[day] + tolerance.days;
			givenDay[stop] = nth[day];
			latest[stop] = arrive + (tolerance.seconds ?? Infinity);
		}
	});
	/** What makes two stops alike. Made once: it has all dates of a stop. */
	const looks: string[] = [];
	const look = (index: number) => {
		const { location, serviceSeconds, bufferSeconds, windowStart, windowEnd, priority, firstDay, lastDay: finalDay, onDays } = stops[index];
		return looks[index] ??= [location, serviceSeconds, bufferSeconds, windowStart, windowEnd, priority, firstDay, finalDay, onDays?.join('+')].join();
	};
	const rank = new Int32Array(n);
	inputOrder.forEach((index, at) => { rank[index] = at; });
	/** Stops that are the same in every way take their places in input order. */
	const sortAlike = (level: number) => {
		const free = (others: number[]) => others.every(other => planned[other] > level);
		const alike = new Map<string, number[]>();
		for (const index of [...plan.flat(), ...left]) {
			if (!free(before[index]) || !free(after[index]) || tier[index] === Infinity) continue;
			const key = look(index);
			alike.set(key, [...alike.get(key) ?? [], index]);
		}
		const instead = new Map<number, number>();
		for (const group of alike.values()) [...group].sort((a, b) => rank[a] - rank[b]).forEach((index, at) => instead.set(group[at], index));
		const swapAlike = (list: number[]) => list.map(index => instead.get(index) ?? index);
		const old = save();
		load(plan.map(swapAlike), swapAlike(left), nth);
		// Each stop keeps its own best place, so one that waited for a less important stop may have to stay.
		if (plan.some((_, day) => cost[day] === Infinity)) old();
		plan.forEach((_, day) => reorder(day, EPSILON, rank));
	};

	const total = () => cost.slice(0, plan.length).reduce((sum, value) => sum + value, 0);
	const score = (level: number) => {
		const missing = [...[...reasons.keys()].filter(index => planned[index] <= level), ...left];
		return [...[...new Set(own)].sort((a, b) => a - b).map(importance => missing.filter(index => own[index] === importance).length), plan.length, total()];
	};
	// Goes back to the best plan so far that has looked at every stop.
	let complete = null as (() => void) | null;
	const planLevel = (members: number[]) => {
		setDue(members);
		if (scheduled) members.sort(byImportance);
		// With windows, of stops or of the day, the cut can open needless days, so fewer days win. Without, less driving wins,
		// but never for an extra day.
		const windowed = !!days.windows || members.some(index => opens[index] > days.start || closes[index] < days.end);
		const start = save();
		const share = workLimit;
		if (thorough || filling) workLimit = roomLimit = work + (share - work) / EXCHANGE_SHARE;
		let best: { restore: () => void; unplaced: number; days: number; total: number } | null = null;
		// Cutting the long route needs days that are all alike and still empty, and stops that wait for no lower level.
		for (const cut of plan.flat().length || varied || members.some(index => dueBy[index] < Infinity || before[index].some(prior => aim[prior] > aim[index])) ? [false] : [true, false]) {
			if (best && !firstOnly && stopNow()) break;
			if (best) start();
			if (scheduled && !cut) buildScheduled(members); else build(cut, members);
			if (stage === levels.at(-1)) complete ??= save();
			// More stops with dates follow: only improve now when that may let one more in.
			if (!firstOnly && (stage >= 0 || stage === lastDated || left.length)) do improve(); while (left.length && placeLeft());
			const unplaced = left.length + (left.at(-1) === n - 1 && fixedEnd ? n : 0);
			const cheaper = !best || total() < best.total - EPSILON;
			const shorter = best ? plan.length - best.days : 0;
			const better = !best ? -1 : unplaced - best.unplaced || (windowed || firstOnly ? shorter || (cheaper ? -1 : 0) : shorter <= 0 && cheaper ? -1 : 0);
			if (better < 0) best = { restore: save(), unplaced, days: plan.length, total: total() };
			if (complete) complete = best!.restore;
		}
		best!.restore();
		if (firstOnly || !(thorough || filling)) return;
		workLimit = share;
		// Making room costs the most time for its work, and it has had its turn above.
		roomLimit = work + (share - work) / EXCHANGE_SHARE;
		exhausted = false;
		do {
			if (filling) fillDays();
			explore();
			if (!filling) improve();
		} while (left.length && !late() && placeLeft());
		if (complete) complete = save();
	};
	const clear = () => { passes = false; if (scheduled) load(homeIdle ? [] : [[]], [], homeIdle ? [] : [homeDay as number]); else load([[]], []); };
	const planAll = () => {
		for (const level of levels) {
			stage = level;
			// A fixed end that has to wait for others is tried again with every level.
			const members = candidates.filter(index => (aim[index] === level || tier[index] === Infinity) && dayOf[index] < 0);
			if (filling || members.some(index => aim[index] === level || own[index] === level)) {
				left = left.filter(index => !members.includes(index));
				const search = () => {
					if (tiered) {
						// The same part of what is left, whatever levels follow: they change nothing above them.
						shareMs = Math.max(0, allWork - work) / LEVEL_SHARE / WORK_PER_MS;
						workLimit = work + shareMs * WORK_PER_MS;
						deadline = now() + (lastMoment - now()) / LEVEL_SHARE;
						exhausted = false;
					}
					planLevel(members);
				};
				const start = save();
				refused = false;
				search();
				if (refused && !passes && !firstOnly && members.some(index => dayOf[index] < 0)) {
					// An empty day that is too short may have cut the plan short. The rest of the time goes to a plan that passes it.
					const [found, missing, answer] = [save(), left.length, complete];
					start();
					passes = true;
					try { search(); } catch (error) { complete = answer; throw error; }
					if (left.length >= missing) { found(); complete = answer; }
				}
				// Checking every stop on every day, before any is placed, is work too.
				if (firstOnly) { worked?.(work + TRIAL_WORK * n * allHours.length); return score(level); }
				if (scheduled) tidy();
				sortAlike(level);
				if (filling) do fillDays(); while (left.length && placeLeft());
			}
			if (level !== levels.at(-1)) protect(level);
		}
	};
	// Front: the plan that only counts days and driving.
	let driving = null as (() => void) | null;
	clear();
	try {
		const scored = planAll();
		if (scored) return scored;
		if (days.fill === 'front') {
			driving = save();
			const needs = score(levels.at(-1)!).slice(0, -1);
			filling = true;
			most = plan.length;
			[work, exhausted, lastMoment, workLimit, roomLimit] = [0, false, now() + budgetMs, allWork, allWork / 2];
			deadline = lastMoment;
			// Each level gets full days of its own. The other modes go on from the plan there is.
			if (tiered) { complete = null; clear(); }
			planAll();
			// Full days for one level can leave no room for the next. Then the days of the other plan are filled.
			if (lower(needs, score(levels.at(-1)!))) {
				driving();
				do fillDays(); while (left.length && placeLeft());
			}
		}
	} catch (error) {
		// Held too long: with a complete plan there is an answer, so only the search ends.
		const found = complete ?? driving;
		if (!found || !isOutOfTime(error)) throw error;
		guard = undefined;
		found();
		tidy();
		ranOut?.();
	}
	if (firstOnly) return score(0);
	if (!plan.length) load([[]], left, [homeVisited ? homeDay : 0]);

	for (const index of left) reasons.set(index, before[index].some(prior => dayOf[prior] < 0) ? 'rule' : needsBreak.get(index) ?? (isDated(stops[index]) ? 'date' : 'max-days'));
	if (plan.length === 1 && !plan[0].length && !homeVisited) plan = [];
	// Listed days without work are only shown before a day that has some.
	const used = new Map(nth.map((number, day) => [number, day]));
	const shown = (days.each || staying.size) && plan.length ? Array.from({ length: nth.at(-1)! + 1 }, (_, number) => used.get(number) ?? -1) : plan.map((_, day) => day);
	let at = home;
	const result = shown.map((day, number): RouteDay => {
		if (day >= 0) { at = chained ? endOf(day, plan[day], startOf[day]) : home; return scheduleOf(day); }
		const empty: RouteDay = { day: number, visits: [], returnLeg: null, finish: (days.each?.[number] ?? days).start, from: at };
		const back = { ...empty, visits: [] };
		// A day too short for the drive home passes the start on, like a listed one.
		if (at === home || listed(number) || run(number, [], false, back, at) === Infinity) return empty;
		at = home;
		return back;
	});
	const delays = result.flatMap(({ day, visits }) => visits.flatMap(({ stop, arrive }) => {
		const best = bestPlace[stop];
		if (!best || day < best.day || (day === best.day && arrive <= best.arrive + EPSILON)) return [];
		return [{ stop, days: day - best.day, seconds: day === best.day ? arrive - best.arrive : 0 }];
	}));
	return { days: result, unassigned: [...reasons].map(([stop, reason]) => ({ stop, reason })).sort((a, b) => rank[a.stop] - rank[b.stop]), delays };
}
