// A slow planner to hold the route planner against. Development only: nothing in the app imports it.
// It is written from docs/maps.md and shares no code with the solver. Up to nine stops it is exact;
// above that it is ruin and recreate (Christiaens and Vanden Berghe, "Slack Induction by String
// Removals", 2020) for as long as it is given.
import { isDated, levelOf, mayBeOn, toClock, toSeconds, workingDay, type ScheduleInput, type SchedulePlan, type ScheduleStop } from '../../app/api/utils/maps/routeSchedule.independent.verifier';

export type Travel = { seconds: number[][]; meters: number[][] };
/** Smaller is better, first difference first: stops left out by importance, days with work, cost. */
export type Score = [missing: number, days: number, cost: number];
export type Answer = { plan: SchedulePlan; score: Score; exact: boolean };

const WAIT_WEIGHT = 0.2;
const EPSILON = 1e-6;
const EXACT_STOPS = 9;
export const isBetter = (a: Score, b: Score) => a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2] - EPSILON;

/** mulberry32, from 0 up to 1. */
export const generator = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
	return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
};
const cpuSeconds = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1e6; };

/** Must-do dates come before every level. */
const importance = (stop: ScheduleStop) => (isDated(stop) ? 0 : 1e7) + Math.min(1e6, levelOf(stop));

/** The request as numbers. `chosen` are the stops of this plan; `lastDay` is what a higher level was promised. */
function modelOf(input: ScheduleInput, { seconds }: Travel, home: number, chosen: number[], lastDay: Map<number, number>) {
	const { stops, days, rules = [], priorityMode = 'prefer', roundtrip = true } = input;
	if (!days || days.dates?.some(date => typeof date !== 'string')) throw new Error('The reference needs days with the same hours.');
	const { start, end, rest } = workingDay(input, 0)!;
	const n = stops.length;
	const fixedEnd = input.fixedEnd ?? !roundtrip;
	const members = chosen.filter(index => index !== home);
	const isMember = new Set(members);
	const index = new Map(stops.map((stop, at) => [stop.id, at]));
	const service = stops.map(stop => ((stop.serviceMinutes ?? 0) + (stop.bufferMinutes ?? 0)) * 60);
	const opens = stops.map(stop => stop.window?.start ? toSeconds(stop.window.start) : 0);
	const closes = stops.map(stop => stop.window?.end ? toSeconds(stop.window.end) : Infinity);
	const pull = stops.map(stop => priorityMode === 'prefer' && stop.priority ? 1 / stop.priority : 0);
	const tier = stops.map((stop, at) => fixedEnd && at === n - 1 ? 1e9 : priorityMode === 'strict' ? Math.min(1e6, levelOf(stop)) : 0);
	const before: number[][] = stops.map(() => []);
	const after: number[][] = stops.map(() => []);
	for (const rule of rules) {
		const [first, second] = [index.get(rule.before)!, index.get(rule.after)!];
		// The start point is always first, so a rule about it says nothing.
		if (isMember.has(first) && isMember.has(second)) { before[second].push(first); after[first].push(second); }
	}
	const horizon = Math.min(days.maxDays ?? Infinity, days.dates?.length ?? Infinity, 2 * n + 60);
	const limited = stops.map((stop, at) => isDated(stop) || lastDay.has(at));
	const dates = limited.some(Boolean) ? Array.from({ length: horizon }, (_, day) => workingDay(input, day)?.date) : [];
	const mayOn = stops.map((stop, at) => limited[at] ? Uint8Array.from(dates, (date, day) => mayBeOn(stop, date) && day <= (lastDay.get(at) ?? Infinity) ? 1 : 0) : null);
	// One stop of a level counts more than all of the next.
	const ranks = [...new Set(members.map(at => importance(stops[at])))].sort((a, b) => a - b);
	const missing = stops.map((stop, at) => isMember.has(at) ? 1000 ** (ranks.length - 1 - ranks.indexOf(importance(stop))) : 0);
	return {
		n, seconds, home, members, service, opens, closes, pull, tier, before, after, mayOn, missing, horizon, start, end, rest, length: end - start,
		middle: start + (end - start) / 2, returns: days.returnToStart ?? roundtrip, homeBusy: service[home] > 0 || opens[home] > start,
		ruled: before.some(list => list.length > 0), tiers: members.some(at => tier[at] !== tier[members[0]]), timed: stops.map((_, at) => closes[at] < Infinity || opens[at] > start || pull[at] > 0)
	};
}
type Model = ReturnType<typeof modelOf>;
type Visit = { stop: number; arrive: number; start: number; depart: number };

/** Drives one day, with `extra` put in at `spot`. Infinity when the day breaks its hours or a window. */
function drive(model: Model, list: number[], first: boolean, extra = -1, spot = -1, returns = model.returns, out?: { visits: Visit[]; restAt: number; finish: number }): number {
	const { seconds, service, opens, closes, pull, start, end, rest, middle, home } = model;
	let clock = start;
	let cost = 0;
	let at = home;
	let rested = rest === 0;
	const size = list.length + (extra >= 0 ? 1 : 0);
	for (let k = first ? -1 : 0; k < size; k++) {
		const stop = k < 0 ? home : extra < 0 || k < spot ? list[k] : k === spot ? extra : list[k - 1];
		const travel = seconds[at][stop];
		const arrive = clock + travel;
		if (arrive > closes[stop] + EPSILON) return Infinity;
		const begin = Math.max(arrive, opens[stop]);
		clock = begin + service[stop];
		cost += travel + WAIT_WEIGHT * (begin - arrive) + pull[stop] * (arrive - start);
		out?.visits.push({ stop, arrive, start: begin, depart: clock });
		at = stop;
		// The break follows the first stop finished in the second half of the day.
		if (!rested && clock >= middle) { if (out) out.restAt = clock; clock += rest; rested = true; }
		if (clock > end + EPSILON) return Infinity;
	}
	if (!rested) { if (out) out.restAt = clock; clock += rest; }
	if (returns) { clock += seconds[at][home]; cost += seconds[at][home]; }
	if (out) out.finish = clock;
	return clock > end + EPSILON ? Infinity : cost;
}

/** The first days in order that suit these routes, or null. The start point is visited on day 0 when it has work. */
function numberDays({ mayOn, horizon, homeBusy }: Model, routes: number[][]): number[] | null {
	const days: number[] = [];
	let day = -1;
	for (let at = 0; at < routes.length; at++) {
		do day++; while (day < horizon && routes[at].some(stop => mayOn[stop] && !mayOn[stop]![day]));
		if (day >= horizon || (!at && homeBusy && day)) return null;
		days.push(day);
	}
	return days;
}

/**
 * The first unused day this stop could have to itself. Days are used from the first one on, so it may
 * not be on a later one. Only must-do dates leave days unused.
 */
function firstUnused({ mayOn, horizon, before, after, tiers, tier, members }: Model, stop: number, days: number[], dayOf: (stop: number) => number): number {
	const [earlier, later] = [[...before[stop]], [...after[stop]]];
	if (tiers) for (const other of members) if (tier[other] !== tier[stop]) (tier[other] < tier[stop] ? earlier : later).push(other);
	const from = earlier.reduce((last, other) => Math.max(last, dayOf(other) + 1), 0);
	const until = later.reduce((first, other) => dayOf(other) < 0 ? first : Math.min(first, dayOf(other) - 1), horizon - 1);
	for (let day = from; day <= until; day++) if (!days.includes(day) && (!mayOn[stop] || mayOn[stop]![day])) return day;
	return Infinity;
}

type Found = { routes: number[][]; score: Score };

/** Every split of at most nine stops over the days. */
function exactly(model: Model): Found {
	const { members, before, after, tier, mayOn, missing, pull, length, homeBusy } = model;
	const size = members.length;
	const bit = new Map(members.map((stop, at) => [stop, 1 << at]));
	const all = (1 << size) - 1;
	const best = [false, true].map(first => {
		const cost = new Float64Array(all + 1).fill(Infinity);
		const order: number[][] = [];
		const visit = (list: number[], mask: number) => {
			const price = drive(model, list, first);
			if (price < cost[mask]) { cost[mask] = price; order[mask] = list; }
			for (const stop of members) {
				if (mask & bit.get(stop)! || after[stop].some(later => mask & bit.get(later)!) || (list.length && tier[list.at(-1)!] > tier[stop])) continue;
				// Another stop only makes the day longer, so one that is too long without the drive back stays too long.
				if (drive(model, list, first, stop, list.length, false) < Infinity) visit([...list, stop], mask | bit.get(stop)!);
			}
		};
		if (!first || homeBusy) visit([], 0);
		return { cost, order };
	});
	const priors = members.map(stop => before[stop].reduce((mask, prior) => mask | bit.get(prior)!, 0));
	const sum = (mask: number, value: (stop: number) => number) => members.reduce((total, stop, at) => mask >> at & 1 ? total + value(stop) : total, 0);
	const levels = (pick: (a: number, b: number) => number, none: number) => Array.from({ length: all + 1 }, (_, mask) => members.reduce((level, stop, at) => mask >> at & 1 ? pick(level, tier[stop]) : level, none));
	const [lowest, highest] = [levels(Math.min, Infinity), levels(Math.max, -Infinity)];
	let now = new Map<number, Found>([[0, { routes: [], score: [0, 0, 0] }]]);
	for (let day = 0; day < Math.min(model.horizon, 4 * size + 10); day++) {
		const busy = !day && homeBusy;
		const { cost, order } = best[busy ? 1 : 0];
		const allowed = members.reduce((mask, stop, at) => !mayOn[stop] || mayOn[stop]![day] ? mask | 1 << at : mask, 0);
		// A day only stays empty when nobody who is still waiting could have it alone, and never when the start point has work on it.
		const free = (done: number) => priors.some((prior, at) => (all & ~done & allowed) >> at & 1 && !(prior & ~done) && tier[members[at]] === lowest[all & ~done] && cost[1 << at] < Infinity);
		const next: typeof now = busy ? new Map([[0, { routes: [[]], score: [0, 1, cost[0]] }]]) : new Map([...now].filter(([done]) => !free(done)));
		for (const [done, { routes, score }] of now) {
			const open = all & ~done & allowed;
			for (let some = open; some; some = (some - 1) & open) {
				if (cost[some] === Infinity || highest[done] > lowest[some] || priors.some((prior, at) => some >> at & 1 && prior & ~(done | some))) continue;
				const found: Score = [0, score[1] + 1, score[2] + cost[some] + day * length * sum(some, stop => pull[stop])];
				const old = next.get(done | some);
				if (!old || isBetter(found, old.score)) next.set(done | some, { routes: [...routes, order[some]], score: found });
			}
		}
		now = next;
	}
	return [...now].map(([done, { routes, score }]): Found => ({ routes, score: [sum(all & ~done, stop => missing[stop]), score[1], score[2]] })).reduce((a, b) => isBetter(b.score, a.score) ? b : a);
}

/** Ruin and recreate from `from` for `budget` seconds of processor time. */
function search(model: Model, budget: number, seed: number, from: number[][] = []): Found {
	const { n, seconds, home, members, service, tier, before, after, mayOn, missing, horizon, returns, length, pull, homeBusy, ruled, tiers, timed, rest } = model;
	const random = generator(seed);
	const limited = members.some(stop => mayOn[stop]);
	const pulled = members.some(stop => pull[stop] > 0);
	// Days are interchangeable unless something looks at their order.
	const ordered = ruled || tiers || limited || pulled;
	const floor = homeBusy ? 1 : 0;
	const isFirst = (route: number) => homeBusy && !route;
	const near = new Map(members.map(stop => [stop, [...members].sort((a, b) => seconds[stop][a] + seconds[a][stop] - seconds[stop][b] - seconds[b][stop])]));
	const back = (stop: number) => returns ? seconds[stop][home] : 0;

	let routes: number[][] = [];
	let cost: number[] = [];
	let time: number[] = []; // travel, service and break
	let clocked: boolean[] = [];
	let days: number[] = [];
	let absent: number[] = [];
	const routeOf = new Int32Array(n).fill(-1);
	const placeOf = new Int32Array(n);
	const note = (route: number) => { for (let place = 0; place < routes[route].length; place++) { const stop = routes[route][place]; routeOf[stop] = route; placeOf[stop] = place; } };
	const store = (route: number, list: number[]) => {
		routes[route] = list;
		cost[route] = drive(model, list, isFirst(route));
		clocked[route] = list.some(stop => timed[stop]) || (isFirst(route) && timed[home]);
		let travel = 0;
		let at = home;
		let work = rest + (isFirst(route) ? service[home] : 0);
		for (const stop of list) { travel += seconds[at][stop]; work += service[stop]; at = stop; }
		time[route] = travel + work + back(at);
		note(route);
	};
	const dropRoute = (route: number) => { for (const some of [routes, cost, time, clocked] as unknown[][]) some.splice(route, 1); };
	const dropEmpty = () => {
		const count = routes.length;
		for (let route = count - 1; route >= floor; route--) if (!routes[route].length) dropRoute(route);
		if (routes.length < count) routes.forEach((_, route) => note(route));
	};
	const total = () => {
		let sum = 0;
		for (let route = 0; route < routes.length; route++) {
			sum += cost[route];
			if (pulled) for (const stop of routes[route]) sum += pull[stop] * days[route] * length;
		}
		return sum;
	};
	/** Is somebody on a later day than an unused one? */
	const skips = () => {
		if (!limited || !days.length || days.at(-1) === days.length - 1) return false;
		const dayOf = (stop: number) => routeOf[stop] < 0 ? -1 : days[routeOf[stop]];
		return routes.some((list, route) => list.some(stop => firstUnused(model, stop, days, dayOf) < days[route]));
	};
	const scoreNow = (): Score => [absent.reduce((sum, stop) => sum + missing[stop], 0) + (skips() ? 1e18 : 0), routes.length, total()];
	const snapshot = () => ({ routes: routes.slice(), cost: cost.slice(), time: time.slice(), clocked: clocked.slice(), days: days.slice(), absent: absent.slice() });
	const restore = (old: ReturnType<typeof snapshot>) => {
		routes = old.routes.slice(); cost = old.cost.slice(); time = old.time.slice(); clocked = old.clocked.slice(); days = old.days.slice(); absent = old.absent.slice();
		routeOf.fill(-1);
		routes.forEach((_, route) => note(route));
	};

	/** Do rules and levels hold with `stop` at this place, or as a new route in front of `route`? */
	const inOrder = (stop: number, route: number, place: number, fresh: boolean) => {
		for (const prior of before[stop]) if (routeOf[prior] > route || (routeOf[prior] === route && (fresh || placeOf[prior] >= place))) return false;
		for (const later of after[stop]) if (routeOf[later] >= 0 && (routeOf[later] < route || (!fresh && routeOf[later] === route && placeOf[later] < place))) return false;
		if (!tiers) return true;
		let prior = -Infinity;
		let next = Infinity;
		if (!fresh && place) prior = tier[routes[route][place - 1]];
		else for (let at = route - 1; at >= 0; at--) if (routes[at].length) { prior = tier[routes[at].at(-1)!]; break; }
		if (!fresh && place < routes[route].length) next = tier[routes[route][place]];
		else for (let at = fresh ? route : route + 1; at < routes.length; at++) if (routes[at].length) { next = tier[routes[at][0]]; break; }
		return prior <= tier[stop] && tier[stop] <= next;
	};
	/** Puts a stop in its cheapest place, now and then the next one. A new day only when nothing else is left. */
	const insert = (stop: number, most: number, blink: number) => {
		let best = Infinity;
		let bestRoute = -1;
		let bestPlace = -1;
		let bestDays: number[] | null = null;
		const unused = limited ? firstUnused(model, stop, days, other => routeOf[other] < 0 ? -1 : days[routeOf[other]]) : Infinity;
		for (let route = 0; route < routes.length && days[route] < unused; route++) {
			const list = routes[route];
			const exact = !clocked[route] && !timed[stop];
			let shifted: number[] | null = null;
			if (mayOn[stop] && !mayOn[stop]![days[route]]) {
				shifted = numberDays(model, routes.map((other, at) => at === route ? [...other, stop] : other));
				if (!shifted) continue;
			}
			const far = pulled ? pull[stop] * days[route] * length : 0;
			for (let place = 0; place <= list.length; place++) {
				const from = place ? list[place - 1] : home;
				const more = seconds[from][stop] + (place < list.length ? seconds[stop][list[place]] - seconds[from][list[place]] : back(stop) - back(from));
				if (time[route] + more + service[stop] > length + EPSILON) continue;
				// Waiting can shrink by what is put in, which is worth a fifth of it.
				if ((exact ? more : more - WAIT_WEIGHT * (more + service[stop])) + far >= best) continue;
				if (ordered && !inOrder(stop, route, place, false)) continue;
				if (blink && random() < blink) continue;
				const extra = (exact ? more : drive(model, list, isFirst(route), stop, place) - cost[route]) + far;
				if (extra < best) { best = extra; bestRoute = route; bestPlace = place; bestDays = shifted; }
			}
		}
		if (bestRoute >= 0) {
			store(bestRoute, [...routes[bestRoute].slice(0, bestPlace), stop, ...routes[bestRoute].slice(bestPlace)]);
			if (bestDays) days = bestDays;
			return true;
		}
		if (routes.length >= Math.min(most, horizon)) return false;
		const alone = drive(model, [stop], false);
		if (alone === Infinity) return false;
		let choice = -1;
		if (!ordered) { choice = routes.length; bestDays = [...days, choice]; }
		else for (let at = floor; at <= routes.length; at++) {
			if (!inOrder(stop, at, 0, true)) continue;
			const numbers = numberDays(model, [...routes.slice(0, at), [stop], ...routes.slice(at)]);
			if (!numbers) continue;
			let extra = alone + pull[stop] * numbers[at] * length;
			if (pulled) routes.forEach((list, route) => { const later = numbers[route < at ? route : route + 1] - days[route]; if (later) for (const other of list) extra += pull[other] * later * length; });
			if (extra < best) { best = extra; choice = at; bestDays = numbers; }
		}
		if (choice < 0) return false;
		for (const some of [routes, cost, time, clocked] as unknown[][]) some.splice(choice, 0, []);
		store(choice, [stop]);
		for (let route = choice + 1; route < routes.length; route++) note(route);
		days = bestDays!;
		return true;
	};
	/** Takes stops out of their days. */
	const take = (stops: number[]) => {
		const touched = new Set(stops.map(stop => routeOf[stop]));
		const out = new Set(stops);
		for (const stop of out) { routeOf[stop] = -1; absent.push(stop); }
		for (const route of touched) store(route, routes[route].filter(stop => !out.has(stop)));
	};
	/** Fewer stops never need later days, so the days that are left always have a number. */
	const renumber = () => { dropEmpty(); days = ordered ? numberDays(model, routes)! : routes.map((_, at) => at); };
	const { closes, opens, start } = model;
	const orders: ((stop: number) => number)[] = [
		() => random(), () => random(), () => random(), stop => -service[stop], stop => -service[stop], stop => -seconds[home][stop], stop => seconds[home][stop],
		...(members.some(stop => closes[stop] < Infinity) ? [(stop: number) => closes[stop] - Math.max(opens[stop], start), (stop: number) => closes[stop], (stop: number) => -opens[stop]] : []),
		...(limited ? [(stop: number) => mayOn[stop] ? mayOn[stop]!.reduce((sum, may) => sum + may, 0) : horizon + 1] : []),
		...(pulled ? [(stop: number) => -pull[stop]] : []),
		...(new Set(members.map(stop => missing[stop])).size > 1 ? [(stop: number) => -missing[stop]] : [])
	];
	const recreate = (most: number, blink = 0.01) => {
		const by = orders[Math.floor(random() * orders.length)];
		const waiting = absent.map(stop => ({ stop, key: by(stop) })).sort((a, b) => a.key - b.key).map(({ stop }) => stop);
		absent = waiting.filter(stop => !insert(stop, most, blink));
		// Nobody is visited without the stops a rule puts first.
		if (ruled) for (let again = absent.length > 0; again;) {
			again = false;
			for (const stop of members) if (routeOf[stop] >= 0 && before[stop].some(prior => routeOf[prior] < 0)) { take([stop]); again = true; }
		}
		renumber();
	};
	/** Takes neighbouring runs of stops out of days that are close to each other. */
	const ruin = (average = 10) => {
		const placed = members.length - absent.length;
		if (!placed) return;
		const longest = Math.min(10, Math.max(1, placed / Math.max(1, routes.length)));
		const strings = Math.floor(1 + random() * (4 * average / (1 + longest)));
		const used = new Set<number>();
		const gone: number[] = [];
		for (const stop of near.get(members[Math.floor(random() * members.length)])!) {
			if (used.size >= strings) break;
			const route = routeOf[stop];
			if (route < 0 || used.has(route)) continue;
			used.add(route);
			const list = routes[route];
			const count = Math.floor(1 + random() * Math.min(list.length, longest));
			// Half of the time a few stops inside the run stay.
			let kept = 0;
			if (random() < 0.5) while (count + kept < list.length && random() > 0.5) kept++;
			const span = Math.min(list.length, count + kept);
			const lowest = Math.max(0, placeOf[stop] - span + 1);
			const from = lowest + Math.floor(random() * (Math.min(placeOf[stop], list.length - span) - lowest + 1));
			const hole = kept ? from + Math.floor(random() * (span - kept + 1)) : -1;
			for (let at = from; at < from + span; at++) if (at < hole || at >= hole + kept) gone.push(list[at]);
		}
		// Now and then a whole day.
		if (random() < 0.05 && routes.length > floor) gone.push(...routes[floor + Math.floor(random() * (routes.length - floor))]);
		take([...new Set(gone)]);
		renumber();
	};
	/** Two days change places when that is cheaper. Only priorities see the difference. */
	const trade = () => {
		if (!pulled) return;
		const weigh = (some: number[][], by: number[]) => some.reduce((sum, list, route) => sum + by[route] * list.reduce((all, stop) => all + pull[stop], 0), 0);
		for (let at = floor; at + 1 < routes.length; at++) {
			const [a, b] = [routes[at], routes[at + 1]];
			if (a.some(stop => after[stop].some(later => routeOf[later] === at + 1)) || tier[a.at(-1)!] !== tier[b[0]] || tier[b.at(-1)!] === 1e9) continue;
			const swapped = [...routes.slice(0, at), b, a, ...routes.slice(at + 2)];
			const numbers = numberDays(model, swapped);
			if (!numbers || weigh(swapped, numbers) >= weigh(routes, days) - EPSILON) continue;
			days = numbers;
			store(at, b);
			store(at + 1, a);
			at = Math.max(floor - 1, at - 2);
		}
	};

	if (homeBusy && !from.length) from = [[]];
	from.forEach((list, at) => { store(at, list); });
	days = numberDays(model, routes)!;
	absent = members.filter(stop => routeOf[stop] < 0);
	recreate(Infinity, 0);
	trade();
	let best = snapshot();
	let bestScore = scoreNow();
	const keep = () => { const score = scoreNow(); if (!isBetter(score, bestScore)) return false; best = snapshot(); bestScore = score; return true; };

	const began = cpuSeconds();
	const spent = () => (cpuSeconds() - began) / budget;
	const counts = new Float64Array(n);
	/** Room for whoever is left out. A stop that is hard to place counts more every time. */
	const makeRoom = (until: number, most: () => number, reached: () => boolean, clear: () => void) => {
		const weight = () => absent.reduce((sum, stop) => sum + missing[stop] * (1 + counts[stop]), 0);
		restore(best);
		clear();
		let old = snapshot();
		let oldWeight = weight();
		for (let step = 0; !reached(); step++) {
			if (step % 64 === 0 && spent() > until) return;
			ruin();
			recreate(most());
			for (const stop of absent) counts[stop]++;
			if (keep()) { if (reached()) return; clear(); old = snapshot(); oldWeight = weight(); continue; }
			const now = weight();
			if (now <= oldWeight) { old = snapshot(); oldWeight = now; } else restore(old);
		}
	};
	const fewest = Math.max(floor, Math.ceil((members.reduce((sum, stop) => sum + service[stop], 0) + (homeBusy ? service[home] : 0)) / (length - rest) - EPSILON));
	makeRoom(0.2, () => Infinity, () => bestScore[0] === 0, () => {});
	// Fewer days: give up the one with the least work, then find places for its stops.
	makeRoom(spent() + 0.3, () => bestScore[1] - 1, () => bestScore[1] <= fewest, () => {
		const work = routes.map((list, at) => at < floor ? Infinity : list.reduce((sum, stop) => sum + service[stop] * (1 + counts[stop]), 0));
		take(routes[work.indexOf(Math.min(...work))]);
		renumber();
	});
	// Then less driving, by simulated annealing.
	restore(best);
	const offset = spent();
	const hot = members.reduce((sum, stop) => sum + seconds[stop][near.get(stop)![Math.min(3, members.length - 1)]], 0) / members.length + 1;
	let temperature = hot;
	let old = snapshot();
	let oldScore = scoreNow();
	for (let step = 0; ; step++) {
		if (step % 64 === 0) {
			const part = (spent() - offset) / (1 - offset);
			if (!(part < 1)) break;
			temperature = hot * 0.005 ** part;
		}
		ruin();
		recreate(bestScore[1]);
		if (step % 8 === 0) trade();
		const score = scoreNow();
		keep();
		if (score[0] < oldScore[0] || (score[0] === oldScore[0] && score[2] < oldScore[2] - temperature * Math.log(random()))) { old = snapshot(); oldScore = score; } else restore(old);
	}
	return { routes: best.routes, score: bestScore };
}

/** The plan as the operation would reply it, so that the independent verifier can read it. */
function replyOf(input: ScheduleInput, model: Model, { routes }: Found): SchedulePlan {
	const { stops } = input;
	const numbers = numberDays(model, routes)!;
	const days: SchedulePlan['days'] = [];
	const schedule: SchedulePlan['schedule'] = [];
	for (let day = 0; day <= (numbers.at(-1) ?? 0); day++) {
		const { date } = workingDay(input, day)!;
		const list = routes[numbers.indexOf(day)];
		const out = { visits: [] as Visit[], restAt: model.start, finish: model.start };
		if (list) drive(model, list, !day, -1, -1, model.returns, out);
		// A start point without work is still the first visit of the first day.
		else if (!day) out.visits.push({ stop: model.home, arrive: model.start, start: model.start, depart: model.start });
		schedule.push(...out.visits.map(({ stop, arrive, start, depart }) => ({ id: stops[stop].id, day, date, arrive: toClock(arrive), start: toClock(start), depart: toClock(depart) })));
		if (!list && !day) out.finish += model.rest;
		days.push({ index: day, date, stopIds: out.visits.map(visit => stops[visit.stop].id), start: toClock(model.start), end: toClock(out.finish), ...(model.rest && out.visits.length ? { break: { start: toClock(out.restAt), end: toClock(out.restAt + model.rest) } } : {}) });
	}
	const placed = new Set(routes.flat());
	return { orderedStopIds: schedule.map(visit => visit.id), schedule, days, unassigned: model.members.filter(stop => !placed.has(stop)).map(stop => ({ stopId: stops[stop].id, reason: isDated(stops[stop]) ? 'date' : 'max-days' })) };
}

/** Start and end of the route, which no level or date moves. */
const isPinned = (input: ScheduleInput, at: number) => (!at && input.fixedStart !== false) || (at === input.stops.length - 1 && (input.fixedEnd ?? input.roundtrip === false));

/**
 * The best plan found in `budget` seconds of processor time. `promised` holds the last day a stop may
 * be on because it is more important than others. Without it a tiered request is planned level by
 * level, as docs/maps.md describes, and `stages` receives the plan of every level.
 */
export function referencePlan(input: ScheduleInput, travel: Travel, budget: number, { promised, stages, seed = 1, exact = true }: { promised?: Map<string, number>; stages?: Map<number, SchedulePlan>; seed?: number; exact?: boolean } = {}): Answer {
	const { stops } = input;
	const everyone = stops.map((_, at) => at);
	const known = new Map(stops.map((stop, at) => [stop.id, at]));
	const solve = (home: number, chosen: number[], lastDay: Map<number, number>, seconds: number, from?: number[][]) => {
		const model = modelOf(input, travel, home, chosen, lastDay);
		const proven = exact && model.members.length <= EXACT_STOPS;
		return { model, proven, found: proven ? exactly(model) : search(model, seconds, seed, from) };
	};
	const answer = ({ model, proven, found }: ReturnType<typeof solve>): Answer => ({ plan: replyOf(input, model, found), score: found.score, exact: proven });
	if (input.priorityMode === 'tiered' && !promised) {
		const levels = [...new Set(everyone.filter(at => !isPinned(input, at)).map(at => levelOf(stops[at])))].sort((a, b) => a - b);
		const lastDay = new Map<number, number>();
		let last: ReturnType<typeof solve> | undefined;
		levels.forEach((level, which) => {
			const chosen = new Set(everyone.filter(at => isPinned(input, at) || isDated(stops[at]) || levelOf(stops[at]) <= level));
			for (const at of chosen) for (const rule of input.rules ?? []) if (rule.after === stops[at].id) chosen.add(known.get(rule.before)!);
			last = solve(0, [...chosen], lastDay, budget * (which === levels.length - 1 ? 0.5 : 0.5 / (levels.length - 1)), last?.found.routes);
			const { plan } = answer(last);
			stages?.set(level, plan);
			for (const { id, day } of plan.schedule) {
				const at = known.get(id)!;
				if (levelOf(stops[at]) === level && !isPinned(input, at)) lastDay.set(at, day! + (input.priorityTolerance?.days ?? 0));
			}
		});
		return answer(last!);
	}
	const lastDay = new Map([...promised ?? []].map(([id, day]) => [known.get(id)!, day]));
	if (input.fixedStart !== false) return answer(solve(0, everyone, lastDay, budget));
	// A free start is any stop that no rule puts after another. One close to everybody is likely best.
	const reach = (at: number) => everyone.reduce((sum, to) => sum + travel.seconds[at][to] + travel.seconds[to][at], 0);
	const starts = everyone.filter(at => !isPinned(input, at) && !isDated(stops[at]) && !input.rules?.some(rule => rule.after === stops[at].id)).sort((a, b) => reach(a) - reach(b)).slice(0, exact && stops.length <= EXACT_STOPS + 1 ? Infinity : 12);
	const best = (some: ReturnType<typeof solve>[]) => some.sort((a, b) => isBetter(a.found.score, b.found.score) ? -1 : 1);
	const first = best(starts.map(home => solve(home, everyone, lastDay, budget * 0.4 / starts.length)));
	return answer(first[0].proven ? first[0] : best([first[0], ...first.slice(0, 2).map(({ model, found }) => solve(model.home, everyone, lastDay, budget * 0.3, found.routes))])[0]);
}

/** What a plan costs by the same measure, whoever made it, and how much of it is driving. */
export function scoreOf(input: ScheduleInput, travel: Travel, plan: SchedulePlan): { score: Score; seconds: number; meters: number } {
	const index = new Map(input.stops.map((stop, at) => [stop.id, at]));
	const home = index.get(plan.orderedStopIds[0])!;
	const model = modelOf(input, travel, home, input.stops.map((_, at) => at), new Map());
	let [cost, seconds, meters, days] = [0, 0, 0, 0];
	plan.days!.forEach(({ stopIds }, day) => {
		const list = stopIds.map(id => index.get(id)!).filter(at => at !== home);
		if (!list.length && (day || !model.homeBusy)) return;
		days++;
		cost += drive(model, list, !day) + list.reduce((sum, stop) => sum + model.pull[stop] * day * model.length, 0);
		const path = [home, ...list, ...(model.returns ? [home] : [])];
		for (let at = 1; at < path.length; at++) { seconds += travel.seconds[path[at - 1]][path[at]]; meters += travel.meters[path[at - 1]][path[at]]; }
	});
	return { score: [plan.unassigned!.reduce((sum, { stopId }) => sum + model.missing[index.get(stopId)!], 0), days, cost], seconds, meters };
}
