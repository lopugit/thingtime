import assert from 'node:assert/strict';
import test from 'node:test';
import { planRouteDays, type RouteDay, type RouteDayPlan, type RouteDayRules, type RouteHours } from './routeDays';
import { findRouteConflict, orderRoute, priorityWeight, type RouteProblem, type RouteStop } from './routeOrder';
import { SERVER_HOLD_MS, WorkGuardError, createWorkGuard } from '../../../utils/workGuard';

const HOUR = 3600;
// Stops the clock, so only the counted work limit applies and a busy machine cannot change results.
const steady = { now: () => 0, budgetMs: 200 };
// MAPS_FUZZ=50 runs fifty times as many random routes.
const FUZZ = Number(process.env.MAPS_FUZZ) || 1;
const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hours = (more: Partial<RouteDayRules> = {}): RouteDayRules => ({ start: 7 * HOUR, end: 17 * HOUR, breakSeconds: 0, returnToStart: true, maxDays: Infinity, ...more });
const problem = (points: [number, number][], options: Partial<RouteProblem> = {}, stops: Partial<RouteStop>[] = []): RouteProblem => {
	const seconds = points.map(a => points.map(b => Math.hypot(a[0] - b[0], a[1] - b[1])));
	return {
		seconds, meters: seconds.map(row => row.map(value => value * 10)), stops: points.map((_, location) => ({ location, ...stops[location] })),
		rules: [], fixedStart: true, fixedEnd: false, roundtrip: true, departAt: 7 * HOUR, priorityMode: 'prefer', ...options
	};
};
/** A start point and `count` half-hour stops in six suburbs. */
const clusters = (seed: number, count = 51, options: Partial<RouteProblem> = {}) => {
	const random = seeded(seed);
	const centres = Array.from({ length: 6 }, () => [random() * 3000, random() * 3000]);
	const points = Array.from({ length: count + 1 }, (_, index): [number, number] => index ? [centres[index % 6][0] + random() * 500, centres[index % 6][1] + random() * 500] : [1500, 1500]);
	return problem(points, options, points.map((_, index) => index ? { serviceSeconds: 1800 } : {}));
};
const ids = (day: RouteDay) => day.visits.map(visit => visit.stop);
const driving = (days: RouteDay[]) => days.reduce((sum, day) => sum + day.visits.reduce((total, visit) => total + visit.travel, day.returnLeg?.travel ?? 0), 0);

/** When something of this length is done, begun as early as one of the windows of the day lets it. */
const doneIn = ({ start, end, windows = [{ start, end }] }: RouteHours, slack = 1e-6) => (from: number, needed: number) =>
	Math.min(...windows.map(window => Math.max(from, window.start) + needed).filter((until, at) => until <= windows[at].end + slack));

/** The days with stops: where each starts, whether it stays where it ends, the free day before it that drives home, and how many were too short for that. */
const chainOf = (input: RouteProblem, rules: RouteDayRules, home: number, days: [number, number[]][]) => {
	const listed = rules.continueFromLastStop;
	const continues = (day: number) => listed === true || !!listed?.includes(day);
	const used = days.filter(([, list]) => list.length);
	let [at, before] = [home, -1];
	return used.map(([day, list], index) => {
		const back = rules.returnToStart ? input.seconds[input.stops[at].location][input.stops[home].location] : 0;
		const free = at === home ? [] : Array.from({ length: day - before - 1 }, (_, gap) => before + 1 + gap).filter(gap => !continues(gap));
		const roomy = free.findIndex(gap => { const own = rules.each?.[gap] ?? rules; return doneIn(own)(own.start, back) < Infinity; });
		const homeward = roomy < 0 ? undefined : { day: free[roomy], from: at };
		const from = homeward ? home : at;
		const stays = index < used.length - 1 && continues(day);
		[at, before] = [stays ? list.at(-1)! : home, day];
		return { day, from, stays, homeward, passed: roomy < 0 ? free.length : roomy };
	});
};

/** Checks every hard constraint from the request and the plan alone, without the planner's own code. */
const checkRoutePlan = (input: RouteProblem, rules: RouteDayRules, plan: RouteDayPlan, label = '') => {
	const order = plan.days.flatMap(ids);
	assert.deepEqual([...order, ...plan.unassigned.map(item => item.stop)].sort((a, b) => a - b), input.stops.map((_, index) => index), `${label}: every stop once`);
	assert.ok(plan.days.filter(day => day.visits.length).length <= rules.maxDays, `${label}: most days`);
	plan.days.forEach(({ day }, index) => assert.ok(rules.each ? day === index && day < rules.each.length : day > (plan.days[index - 1]?.day ?? -1), `${label}: days in order`));
	if (plan.days.length > 1) assert.ok(plan.days.at(-1)!.visits.length, `${label}: no trailing empty day`);
	const dated = (stop: RouteStop) => stop.onDays !== undefined || stop.firstDay !== undefined || stop.lastDay !== undefined;
	const home = plan.days[0]?.from ?? plan.days[0]?.visits[0]?.stop;
	const chain = chainOf(input, rules, home, plan.days.map(day => [day.day, ids(day)]));
	if (plan.days.length && Array.isArray(rules.continueFromLastStop)) assert.deepEqual(plan.days.map(({ day }) => day), plan.days.map((_, index) => index), `${label}: every day is shown`);
	for (const day of plan.days) {
		const { start, end, breakSeconds } = rules.each?.[day.day] ?? rules;
		const done = doneIn(rules.each?.[day.day] ?? rules);
		if (!day.visits.length) {
			const homeward = rules.returnToStart ? chain.find(({ homeward }) => homeward?.day === day.day)?.homeward : undefined;
			const travel = homeward ? input.seconds[input.stops[homeward.from].location][input.stops[home].location] : 0;
			assert.equal(day.finish, travel ? done(start, travel) : start, `${label}: a day without stops`);
			assert.ok(day.finish <= end + 1e-6, `${label}: the drive home is inside the hours`);
			assert.deepEqual([day.returnLeg?.travel ?? 0, homeward ? day.from : home], [travel, homeward?.from ?? home]);
			continue;
		}
		const { from, stays } = chain.find(entry => entry.day === day.day)!;
		assert.equal(day.from, from === home && day.visits[0].stop === home ? undefined : from, `${label}: where day ${day.day} starts`);
		assert.equal(!!day.returnLeg, rules.returnToStart && !stays, `${label}: drive back on day ${day.day}`);
		if (day.returnLeg) assert.equal(day.returnLeg.travel, input.seconds[input.stops[day.visits.at(-1)!.stop].location][input.stops[home].location]);
		let clock = start;
		let at = input.stops[from].location;
		let rested = 0;
		// After the first stop finished in the second half of the day, or after the last one.
		const rest = (last: boolean) => { if (breakSeconds && !rested && (last || clock >= (start + end) / 2)) { rested = breakSeconds; clock = done(clock, rested); assert.ok(Math.abs(day.breakStart! + rested - clock) < 1e-6, `${label}: break`); } };
		for (const visit of day.visits) {
			const stop = input.stops[visit.stop];
			assert.ok(Math.abs(visit.arrive - done(clock, input.seconds[at][stop.location])) < 1e-6, `${label}: times follow the travel table`);
			assert.deepEqual([visit.travel, visit.meters], [input.seconds[at][stop.location], input.meters[at][stop.location]]);
			assert.ok(Math.abs(visit.depart - done(Math.max(visit.arrive, stop.windowStart ?? 0), visit.depart - visit.start)) < 1e-6, `${label}: starts as soon as it fits`);
			assert.ok(visit.wait <= visit.start - visit.arrive + 1e-6 && (rules.windows || rules.each || Math.abs(visit.wait - visit.start + visit.arrive) < 1e-6), `${label}: waits`);
			assert.ok(visit.start <= (stop.windowEnd ?? Infinity) + 1e-6 && visit.start >= (stop.windowStart ?? 0), `${label}: window`);
			assert.ok(day.day >= (stop.firstDay ?? 0) && day.day <= (stop.lastDay ?? Infinity) && (stop.onDays?.includes(day.day) ?? true), `${label}: stop ${visit.stop} on day ${day.day}`);
			clock = visit.start + (stop.serviceSeconds ?? 0) + (stop.bufferSeconds ?? 0);
			assert.equal(visit.depart, clock);
			at = stop.location;
			rest(visit === day.visits.at(-1));
		}
		assert.equal(rested, breakSeconds, `${label}: break`);
		if (day.returnLeg) clock = done(clock, day.returnLeg.travel);
		assert.ok(Math.abs(day.finish - clock) < 1e-6 && clock <= end + 1e-6, `${label}: inside the hours`);
	}
	const placed = new Set(order);
	for (const [first, second] of input.rules) if (placed.has(second)) assert.ok(placed.has(first) && order.indexOf(first) < order.indexOf(second), `${label}: ${first} before ${second}`);
	for (const { stop, reason } of plan.unassigned) if (reason === 'date') assert.ok(dated(input.stops[stop]), `${label}: only a dated stop is left out for its dates`);
	const last = input.stops.length - 1;
	if (input.fixedEnd && placed.has(last)) assert.equal(order.at(-1), last, `${label}: fixed end`);
	if (input.priorityMode === 'strict') {
		const tiers = order.filter(index => index !== order[0] && !(input.fixedEnd && index === last)).map(index => input.stops[index].priority ?? 99);
		assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), `${label}: strict`);
		// A must-do date, or what has to come before it, may keep its place over a more important stop without one.
		const undated = order.filter(index => index !== order[0] && !(input.fixedEnd && index === last) && !dated(input.stops[index]) && !input.rules.some(([before]) => before === index)).map(index => input.stops[index].priority ?? 99);
		for (const { stop, reason } of plan.unassigned) if (reason === 'max-days' && !(input.fixedEnd && stop === last)) assert.ok(Math.max(0, ...undated) <= (input.stops[stop].priority ?? 99), `${label}: nothing less important placed`);
	}
};

test('51 clustered half-hour stops become full days that drive no more than cutting the long route', () => {
	for (const returnToStart of [true, false]) {
		let cutTotal = 0;
		let planTotal = 0;
		for (let seed = 1; seed <= 8; seed++) {
			const input = clusters(seed, 51, { roundtrip: returnToStart });
			const rules = hours({ returnToStart });
			const cut: number[][] = [[]];
			const travel = (list: number[]) => [0, ...list, ...(returnToStart ? [0] : [])].reduce((sum, stop, at, all) => at ? sum + input.seconds[all[at - 1]][stop] : 0, 0);
			for (const index of orderRoute(input, steady).slice(1)) {
				const longer = [...cut.at(-1)!, index];
				if (travel(longer) + longer.length * 1800 <= 10 * HOUR) cut[cut.length - 1] = longer;
				else cut.push([index]);
			}
			const plan = planRouteDays(input, rules, steady);
			checkRoutePlan(input, rules, plan, `seed ${seed}`);
			assert.equal(plan.unassigned.length, 0);
			assert.ok(plan.days.length > 1 && plan.days.length <= cut.length);
			const naive = cut.reduce((sum, list) => sum + travel(list), 0);
			assert.ok(driving(plan.days) <= naive + 1e-6, `seed ${seed}: ${driving(plan.days)} against ${naive}`);
			cutTotal += naive;
			planTotal += driving(plan.days);
		}
		assert.ok(planTotal < cutTotal * 0.97, `${planTotal} against ${cutTotal}`);
	}
});

test('windows of a day: drives and stops wait for the next one, and time off is no waiting', () => {
	const working = (...windows: [number, number][]) => ({ start: windows[0][0] * HOUR, end: windows.at(-1)![1] * HOUR, windows: windows.map(([start, end]) => ({ start: start * HOUR, end: end * HOUR })) });
	const line = (...stops: Partial<RouteStop>[]) => problem([[0, 0], ...stops.map((_, index): [number, number] => [(index + 1) * HOUR / 2, 0])], { rules: stops.slice(1).map((_, index): [number, number] => [index + 1, index + 2]) }, [{}, ...stops]);
	const times = (plan: RouteDayPlan) => plan.days.map(day => [...day.visits.flatMap(visit => visit.stop ? [[visit.arrive / HOUR, visit.start / HOUR, visit.depart / HOUR, visit.wait / HOUR]] : []), day.finish / HOUR]);
	// Half an hour to the first job, two and a half hours of work, half an hour to the next, which does not fit before noon.
	const input = line({ serviceSeconds: 2.5 * HOUR }, { serviceSeconds: 2 * HOUR });
	const split = hours(working([8, 12], [14, 18]));
	assert.deepEqual(times(planRouteDays(input, split, steady)), [[[8.5, 8.5, 11, 0], [11.5, 14, 16, 0.5], 17]]);
	// A drive that does not fit waits as well.
	assert.deepEqual(times(planRouteDays(line({ serviceSeconds: 3.25 * HOUR }, { serviceSeconds: 2 * HOUR }), split, steady)), [[[8.5, 8.5, 11.75, 0], [14.5, 14.5, 16.5, 0], 17.5]]);
	// Coming home has to fit into a window too: that would be 18:15, so three jobs need a second day.
	assert.equal(planRouteDays(line({ serviceSeconds: 2.5 * HOUR }, { serviceSeconds: 2 * HOUR }, { serviceSeconds: HOUR / 4 }), split, steady).days.length, 2);
	// Six hours of work are fine in ten hours, but not in two pieces of four and five.
	assert.deepEqual(planRouteDays(line({ serviceSeconds: 6 * HOUR }), hours(working([7, 11], [12, 17])), steady).unassigned, [{ stop: 1, reason: 'too-long' }]);
	// Somebody is only there until 13:00, so after the time off is too late.
	assert.deepEqual(planRouteDays(line({ serviceSeconds: 3 * HOUR, windowStart: 10 * HOUR, windowEnd: 13 * HOUR }), split, steady).unassigned, [{ stop: 1, reason: 'window' }]);
	// Until 14:00 is just in time.
	assert.deepEqual(times(planRouteDays(line({ serviceSeconds: 3 * HOUR, windowStart: 10 * HOUR, windowEnd: 14 * HOUR }), split, steady)), [[[8.5, 14, 17, 3.5], 17.5]]);
	// A break inside a window, for time off that is too short to be one.
	const short = planRouteDays(line({ serviceSeconds: 2.5 * HOUR }, { serviceSeconds: 2 * HOUR }), hours({ ...working([8, 12], [12.25, 18]), breakSeconds: HOUR / 2 }), steady);
	assert.deepEqual([short.days.length, short.days[0].breakStart! / HOUR, short.days[0].finish / HOUR], [1, 14.25, 15.75]);
	// The same windows on two listed days are one kind of day, other windows are another.
	const each = [working([8, 12], [14, 18]), working([8, 12], [14, 18]), working([8, 10], [16, 18])].map(day => ({ ...day, breakSeconds: 0 }));
	assert.deepEqual(planRouteDays(line(...[3, 3, 2.5].map(work => ({ serviceSeconds: work * HOUR }))), hours({ ...each[0], each }), steady).days.map(day => ids(day).filter(Boolean).length), [2, 1]);
});

test('hours, windows, rules, priorities, breaks and ends hold on random routes', () => {
	const reasons = new Set<string>();
	for (let seed = 1; seed <= 80; seed++) {
		const random = seeded(seed);
		const count = 5 + Math.floor(random() * 25);
		const shape = { fixedStart: seed % 7 !== 0, fixedEnd: seed % 3 === 0, roundtrip: seed % 2 === 0, priorityMode: seed % 4 ? 'prefer' as const : 'strict' as const };
		const stops = Array.from({ length: count }, (): Partial<RouteStop> => {
			const opens = (5 + random() * 11) * HOUR;
			return {
				serviceSeconds: random() * (random() < 0.05 ? 20 : 2) * HOUR, ...(random() < 0.2 ? { bufferSeconds: 600 } : {}), ...(random() < 0.3 ? { priority: 1 + Math.floor(random() * 3) } : {}),
				...(random() < 0.3 ? { windowStart: opens, windowEnd: opens + 2 * HOUR } : {})
			};
		});
		const hidden = stops.map((_, index) => index).sort(() => random() - 0.5);
		const rules: [number, number][] = [];
		for (let k = 0; k < count / 2; k++) {
			const a = Math.floor(random() * (count - 1));
			const rule: [number, number] = [hidden[a], hidden[a + 1 + Math.floor(random() * (count - 1 - a))]];
			if (!findRouteConflict({ stops: stops as RouteStop[], rules: [...rules, rule], ...shape })) rules.push(rule);
		}
		const input = problem(stops.map(() => [random() * 4000, random() * 4000]), { ...shape, rules }, stops);
		const days = hours({ returnToStart: shape.roundtrip, breakSeconds: seed % 5 ? 0 : 1800, maxDays: seed % 6 && seed % 8 ? Infinity : 2 });
		const plan = planRouteDays(input, days, { ...steady, budgetMs: 50 });
		checkRoutePlan(input, days, plan, `seed ${seed}`);
		for (const { reason } of plan.unassigned) reasons.add(reason);
		if (days.maxDays === Infinity) assert.ok(plan.unassigned.every(({ reason }) => reason !== 'max-days'));
	}
	assert.deepEqual([...reasons].sort(), ['max-days', 'rule', 'too-long', 'window']);
});

test('unplaceable stops name their reason and the rest still get a day', () => {
	const input = problem([[0, 0], [600, 0], [600, 0], [600, 0], [600, 0]], { rules: [[1, 3]] }, [{}, { serviceSeconds: 10 * HOUR }, { windowEnd: 6 * HOUR }, {}, { serviceSeconds: HOUR }]);
	const plan = planRouteDays(input, hours(), steady);
	assert.deepEqual(plan.unassigned, [{ stop: 1, reason: 'too-long' }, { stop: 2, reason: 'window' }, { stop: 3, reason: 'rule' }]);
	assert.deepEqual(plan.days.map(ids), [[0, 4]]);
	// Nothing fits: the start point still opens its day, unless it does not fit either.
	const none = problem([[0, 0], [600, 0]], {}, [{}, { serviceSeconds: 11 * HOUR }]);
	assert.deepEqual(planRouteDays(none, hours(), steady).days.map(ids), [[0]]);
	none.stops[0].serviceSeconds = 11 * HOUR;
	assert.deepEqual(planRouteDays(none, hours(), steady), { days: [], unassigned: [{ stop: 0, reason: 'too-long' }, { stop: 1, reason: 'too-long' }], delays: [] });
});

test('a limit on days fills them and leaves the rest unassigned', () => {
	const input = problem(Array.from({ length: 8 }, () => [0, 0]), {}, Array.from({ length: 8 }, (_, index) => index ? { serviceSeconds: 5 * HOUR } : {}));
	const plan = planRouteDays(input, hours({ maxDays: 2 }), steady);
	assert.deepEqual(plan.days.map(ids), [[0, 1, 2], [3, 4]]);
	assert.deepEqual(plan.unassigned, [5, 6, 7].map(stop => ({ stop, reason: 'max-days' })));
});

test('strict priorities and rules decide the day, and windows apply on whichever day', () => {
	const work = { serviceSeconds: 5 * HOUR };
	const same = (stops: Partial<RouteStop>[], options: Partial<RouteProblem> = {}) => planRouteDays(problem([[0, 0], ...stops.map((): [number, number] => [0, 0])], options, [{}, ...stops]), hours(), steady).days.map(ids);
	assert.deepEqual(same([work, work, { ...work, priority: 2 }, { ...work, priority: 1 }], { priorityMode: 'strict' }), [[0, 4, 3], [1, 2]]);
	assert.deepEqual(same([work, work, { ...work, priority: 1 }]).at(0)![1], 3);
	assert.deepEqual(same([work, work, work], { rules: [[3, 1]] }).flat().filter(stop => stop === 1 || stop === 3), [3, 1]);
	// Both must be reached by 08:00, so they cannot share a day.
	const mornings = same([{ ...work, windowEnd: 8 * HOUR }, { ...work, windowEnd: 8 * HOUR }]);
	assert.deepEqual(mornings, [[0, 1], [2]]);
});

test('the same request gives the same plan, and planning the answer again keeps it', () => {
	for (let seed = 1; seed <= 4; seed++) {
		const input = clusters(seed);
		if (seed % 2) input.stops.forEach((stop, index) => { if (index % 5 === 1) Object.assign(stop, { windowStart: 9 * HOUR, windowEnd: 12 * HOUR }); });
		const plan = planRouteDays(input, hours(), steady);
		assert.deepEqual(planRouteDays(input, hours(), steady), plan);
		assert.deepEqual(planRouteDays(input, hours(), { ...steady, inputOrder: plan.days.flatMap(ids) }), plan);
	}
});

/** Every [stop, its day, an earlier day in use that has room for it], from the request and the plan alone. Expects no tolerance in minutes. */
const roomLeft = (input: RouteProblem, rules: RouteDayRules, plan: RouteDayPlan) => {
	const lists = new Map(plan.days.map(day => [day.day, ids(day)]));
	const home = plan.days[0].from ?? plan.days[0].visits[0]?.stop;
	if (home === undefined) return [];
	const last = input.stops.length - 1;
	const level = (index: number) => input.fixedEnd && index === last ? 1e9 : input.priorityMode === 'strict' ? input.stops[index].priority ?? 99 : 0;
	const works = (day: number, list: number[], from: number, until?: number) => {
		const { start, end, breakSeconds } = rules.each?.[day] ?? rules;
		// What only just does not fit is no room.
		const done = doneIn(rules.each?.[day] ?? rules, -1e-3);
		let [clock, at, rested] = [start, input.stops[from].location, !breakSeconds || !list.length];
		for (const index of list) {
			const { location, windowStart = 0, windowEnd = Infinity, serviceSeconds = 0, bufferSeconds = 0 } = input.stops[index];
			const work = serviceSeconds + bufferSeconds;
			clock = done(Math.max(done(clock, input.seconds[at][location]), windowStart), work);
			if (clock - work > windowEnd) return false;
			at = location;
			if (!rested && clock >= (start + end) / 2) { rested = true; clock = done(clock, breakSeconds); }
		}
		return done(rested ? clock : done(clock, breakSeconds), rules.returnToStart && until !== undefined ? input.seconds[at][input.stops[until].location] : 0) < Infinity;
	};
	/** Do all days still fit with these two changed? Without days that stay, the others are what they were. */
	const chained = (changes: Map<number, number[]>) => chainOf(input, rules, home, [...lists].map(([day, list]) => [day, changes.get(day) ?? list]));
	const passes = (chain: ReturnType<typeof chainOf>) => chain.reduce((sum, { passed }) => sum + passed, 0);
	const planned = passes(chained(new Map()));
	// Room that is only there because somebody would no longer get home on a day in between does not count.
	const fits = (changes: Map<number, number[]>) => passes(chained(changes)) <= planned && chained(changes)
		.every(({ day, from, stays, homeward }) => (!homeward || works(homeward.day, [], homeward.from, home)) && ((!rules.continueFromLastStop && !changes.has(day)) || works(day, changes.get(day) ?? lists.get(day)!, from, stays ? undefined : home)));
	const found: [number, number, number][] = [];
	for (const [from, list] of lists) for (const stop of list) for (const [to, target] of lists) {
		const { firstDay = 0, lastDay = Infinity, onDays } = input.stops[stop];
		if (to >= from || !target.length || stop === home || to < firstDay || to > lastDay || (onDays && !onDays.includes(to))) continue;
		const rest = list.filter(other => other !== stop);
		for (let spot = target[0] === home ? 1 : 0; spot <= target.length; spot++) {
			const changed = [...target.slice(0, spot), stop, ...target.slice(spot)];
			if (!fits(new Map([[to, changed], [from, rest]]))) continue;
			const order = [...lists].flatMap(([day, old]) => day === to ? changed : day === from ? rest : old);
			const place = new Map(order.map((index, at) => [index, at]));
			if (input.rules.every(([first, second]) => !place.has(second) || !place.has(first) || place.get(first)! < place.get(second)!) && (!input.fixedEnd || !place.has(last) || order.at(-1) === last) && order.filter(index => index !== home).every((index, at, all) => !at || level(all[at - 1]) <= level(index))) { found.push([stop, from, to]); break; }
		}
	}
	return found;
};

test('front: a start with a lone job fills its day, and without the option nothing changes', () => {
	// The most important job, then four in a line, 88 to 439 minutes away.
	const line = problem([0, 88, 205, 322, 439].map(minutes => [minutes * 60, 0]), { fixedStart: false, roundtrip: false }, [1, 2, 2, 2, 2].map(priority => ({ priority, serviceSeconds: HOUR / 2 })));
	for (const priorityMode of ['strict', 'tiered'] as const) for (const each of [undefined, Array.from({ length: 9 }, () => hours({ breakSeconds: 1800 }))]) {
		const input = { ...line, priorityMode };
		const days = hours({ breakSeconds: 1800, returnToStart: false, each });
		const driving = planRouteDays(input, days, steady);
		assert.deepEqual(driving.days.map(ids), [[0], [1, 2, 3, 4]]);
		assert.deepEqual([driving.days[0].breakStart, driving.days[0].finish], [7.5 * HOUR, 8 * HOUR]);
		const front = planRouteDays(input, { ...days, fill: 'front' }, steady);
		checkRoutePlan(input, days, front, priorityMode);
		assert.equal(front.days.length, 2);
		assert.ok(front.days[0].visits.length > 1 && front.days[0].finish > driving.days[0].finish);
		assert.deepEqual(roomLeft(input, days, driving).length > 0, true);
		assert.deepEqual(roomLeft(input, days, front), []);
	}
});

test('front: no stop waits for a later day while an earlier one has room, and no day is added', () => {
	for (let seed = 1; seed <= 90 * FUZZ; seed++) {
		const random = seeded(seed);
		const count = 5 + Math.floor(random() * 25);
		const shape = { fixedStart: random() < 0.5, fixedEnd: random() < 0.2, roundtrip: random() < 0.5, priorityMode: (['prefer', 'strict', 'tiered'] as const)[seed % 3] };
		const listed = random() < 0.6;
		// A free start with a day of its own may come after less important stops, also in strict mode.
		const limited = shape.fixedStart || shape.priorityMode !== 'strict';
		const stops = Array.from({ length: count }, (_, index): Partial<RouteStop> => {
			const opens = (5 + random() * 9) * HOUR;
			const free = index && !(shape.fixedEnd && index === count - 1);
			return {
				serviceSeconds: (0.2 + random() * 2) * HOUR, ...(random() < 0.6 ? { priority: 1 + Math.floor(random() * 3) } : {}),
				...(index && limited && random() < 0.15 ? { windowStart: opens, windowEnd: opens + 3 * HOUR } : {}), ...(listed && free && limited && random() < 0.1 ? { onDays: [Math.floor(random() * 4), 5] } : {})
			};
		});
		const rules: [number, number][] = [];
		for (let k = 0; k < count / 6; k++) {
			const rule: [number, number] = [Math.floor(random() * count), Math.floor(random() * count)];
			if (rule[0] !== rule[1] && !findRouteConflict({ stops: stops as RouteStop[], rules: [...rules, rule], ...shape })) rules.push(rule);
		}
		const input = problem(stops.map(() => [random() * 5000, random() * 5000]), { ...shape, rules }, stops);
		// Some routes have a morning and an evening. The time off between them is the break, or too short for one.
		const morning = (from: number, until: number, off: number): Partial<RouteDayRules> => ({ start: from * HOUR, end: until * HOUR, breakSeconds: off > 0.5 ? 0 : 1800, windows: [{ start: from * HOUR, end: 12 * HOUR }, { start: (12 + off) * HOUR, end: until * HOUR }] });
		const split = seed % 4 === 0 ? morning(7, 19, seed % 8 ? 0.25 : 3) : {};
		const days = hours({ returnToStart: shape.roundtrip, breakSeconds: 1800, ...split, ...(listed ? { each: Array.from({ length: 60 }, () => random() < 0.6 ? hours({ breakSeconds: 1800, ...split }) : seed % 5 === 0 ? hours(morning(6, 18, 2)) : hours({ start: (7 + Math.floor(random() * 3)) * HOUR, end: (14 + Math.floor(random() * 4)) * HOUR, breakSeconds: 1200 })) } : {}), ...(random() < 0.2 ? { maxDays: 1 + Math.floor(random() * 4) } : {}) });
		const [driving, front] = [undefined, 'front' as const].map(fill => planRouteDays(input, { ...days, fill }, { ...steady, budgetMs: 40 }));
		checkRoutePlan(input, days, front, `seed ${seed}`);
		assert.deepEqual(roomLeft(input, days, front), [], `seed ${seed}: room left`);
		assert.ok(front.delays.every(({ days: later }) => !later), `seed ${seed}: a less important stop moves none to a later day`);
		// Stops left out by priority, then days with work: never worse than without the option.
		const needs = (plan: RouteDayPlan) => [1, 2, 3, undefined].map(priority => plan.unassigned.filter(({ stop }) => stops[stop].priority === priority).length).concat(plan.days.filter(day => day.visits.length).length);
		const [now, before] = [front, driving].map(needs);
		const differs = now.findIndex((value, at) => value !== before[at]);
		assert.ok(differs < 0 || now[differs] < before[differs], `seed ${seed} ${shape.priorityMode}: ${now}, was ${before}`);
	}
});

test('the work guard changes no plan, and stops one that holds the server', () => {
	const input = clusters(3);
	assert.deepEqual(planRouteDays(input, hours(), { ...steady, guard: createWorkGuard({ holdMs: SERVER_HOLD_MS, now: () => 0 }) }), planRouteDays(input, hours(), steady));
	// Quiet until the long route is ordered, so it is the day search that trips.
	let steps = 0;
	const counting = { step: () => { steps++; }, allocate: () => {}, resume: () => {} };
	orderRoute(input, { ...steady, guard: counting });
	const inOrder = steps;
	steps = 0;
	const tripping = { ...counting, step: () => { if (++steps > inOrder + 10) throw new WorkGuardError('time'); } };
	assert.throws(() => planRouteDays(input, hours(), { ...steady, guard: tripping }), WorkGuardError);
	checkRoutePlan(input, hours(), planRouteDays(input, hours(), { ...steady, budgetMs: 0 }), 'spent budget');
});

test('a free start is chosen with the windows in mind', () => {
	const at = (stops: Partial<RouteStop>[], maxDays = Infinity) => planRouteDays(problem(stops.map(() => [0, 0]), { fixedStart: false }, stops.map(stop => ({ serviceSeconds: HOUR, ...stop }))), hours({ maxDays }), steady);
	const late = { windowStart: 15 * HOUR, windowEnd: 16 * HOUR };
	const pair = at([late, { windowStart: 7 * HOUR, windowEnd: 9 * HOUR }]);
	assert.deepEqual(pair.days.map(ids), [[1, 0]]);
	// The end is not visited before a start that has a later day of its own.
	const dated = planRouteDays(problem([[0, 0], [0, 0], [0, 0]], { fixedStart: false, fixedEnd: true }, [{ serviceSeconds: HOUR, onDays: [1] }, { serviceSeconds: HOUR, onDays: [1] }, { serviceSeconds: HOUR }]), hours({ each: [hours(), hours()], maxDays: 2 }), steady);
	assert.deepEqual([dated.days.flatMap(ids).at(-1), dated.unassigned], [2, []]);
	const four = at([late, {}, {}, {}], 1);
	assert.deepEqual([four.days.length, four.unassigned], [1, []]);
});

test('reordering a day runs under the work guard', () => {
	const input = problem(Array.from({ length: 6 }, () => [0, 0]));
	let seen = false;
	const guard = { step: () => { seen ||= /\breorder\b/.test(new Error().stack!); }, allocate: () => {}, resume: () => {} };
	planRouteDays(input, hours(), { ...steady, guard });
	assert.ok(seen);
});

test('a limit on days keeps the fixed end and never skips a strict priority for a lesser one', () => {
	const work = { serviceSeconds: 5 * HOUR };
	const at = (stops: Partial<RouteStop>[], options: Partial<RouteProblem>, maxDays = 1) => planRouteDays(problem([[0, 0], ...stops.map((): [number, number] => [0, 0])], options, [{}, ...stops]), hours({ maxDays }), steady);
	const ended = at([work, work, work], { fixedEnd: true });
	assert.deepEqual([ended.days.map(ids), ended.unassigned], [[[0, 1, 3]], [{ stop: 2, reason: 'max-days' }]]);
	const strict = at([{ serviceSeconds: 6 * HOUR, priority: 1 }, { serviceSeconds: 6 * HOUR, priority: 1 }, { serviceSeconds: HOUR, priority: 2 }], { priorityMode: 'strict' });
	assert.deepEqual([strict.days.map(ids), strict.unassigned.map(({ stop }) => stop)], [[[0, 1]], [2, 3]]);
	// A stop no day could ever take holds nobody back.
	const hopeless = at([{ serviceSeconds: 11 * HOUR, priority: 1 }, { serviceSeconds: HOUR, priority: 2 }], { priorityMode: 'strict' });
	assert.deepEqual([hopeless.days.map(ids), hopeless.unassigned], [[[0, 2]], [{ stop: 1, reason: 'too-long' }]]);
	// A rule that the end depends on is kept while room is made.
	const ruled = at([work, { serviceSeconds: 4 * HOUR }, work], { fixedEnd: true, rules: [[2, 3]] });
	assert.ok(ruled.days[0].visits.some(visit => visit.stop === 3));
});

// Schedules: a depot and jobs at the same address unless a position says otherwise.
const free = (count: number, more: Partial<RouteHours>[] = []): RouteHours[] => Array.from({ length: count }, (_, day) => ({ start: 7 * HOUR, end: 17 * HOUR, breakSeconds: 0, ...more[day] }));
const schedule = (stops: (Partial<RouteStop> & { at?: number })[], options: Partial<RouteProblem> = {}, rules: Partial<RouteDayRules> = {}) => {
	const input = problem([[0, 0], ...stops.map(({ at = 0 }): [number, number] => [at, 0])], options, [{}, ...stops.map(({ at, ...stop }) => stop)]);
	const days = hours(rules);
	const plan = planRouteDays(input, days, steady);
	checkRoutePlan(input, days, plan);
	return { ...plan, ids: plan.days.map(ids) };
};
const job = (length: number, more: Partial<RouteStop> & { at?: number } = {}) => ({ serviceSeconds: length * HOUR, ...more });

test('free days are filled in order, each with its own hours', () => {
	const jobs = Array.from({ length: 6 }, () => job(5));
	assert.deepEqual(schedule(jobs, {}, { each: free(4), maxDays: 4 }).ids, [[0, 1, 2], [3, 4], [5, 6]]);
	// The second day is a morning: one job fits.
	const short = schedule(jobs, {}, { each: free(4, [{}, { end: 12 * HOUR }]), maxDays: 4 });
	assert.deepEqual(short.ids.map(day => day.filter(Boolean).length), [2, 1, 2, 1]);
	assert.deepEqual(schedule(jobs.slice(0, 2), {}, { each: free(4, [{}, { end: 12 * HOUR }]), maxDays: 4 }).ids.length, 1);
	const full = schedule([...jobs, ...jobs], {}, { each: free(4), maxDays: 4 });
	assert.deepEqual(full.unassigned.map(({ reason }) => reason), Array(4).fill('max-days'));
	// A day too short for a job is passed over, and still listed.
	const passed = schedule([job(5)], {}, { each: free(2, [{ end: 9 * HOUR }]), maxDays: 2 });
	assert.deepEqual([passed.ids, passed.days[0].finish], [[[], [0, 1]], 7 * HOUR]);
});

test('listed days are searched thoroughly: fewer days and less driving than the 1.5.0 search, every time the same', () => {
	const used = (plan: RouteDayPlan) => plan.days.filter(day => day.visits.length).length;
	let [days, drive, daysBefore, driveBefore] = [0, 0, 0, 0];
	for (let seed = 1; seed <= 6; seed++) {
		const random = seeded(seed);
		// Jobs all over the place, and a third of them only in the morning.
		const input = problem(Array.from({ length: 31 }, () => [random() * 5000, random() * 5000]), {}, Array.from({ length: 31 }, (_, index) => index ? { serviceSeconds: (1 + index % 4) * HOUR / 2, ...(index % 3 ? {} : { windowEnd: 12 * HOUR }) } : {}));
		const listed = hours({ each: free(31) });
		const budget = { ...steady, budgetMs: 1500 };
		const [plan, before] = [planRouteDays(input, listed, budget), planRouteDays(input, hours(), budget)];
		checkRoutePlan(input, listed, plan, `seed ${seed}`);
		if (seed === 1) assert.deepEqual(planRouteDays(input, listed, budget), plan);
		assert.ok(used(plan) <= used(before), `seed ${seed}: ${used(plan)} days, ${used(before)} before`);
		days += used(plan); drive += driving(plan.days); daysBefore += used(before); driveBefore += driving(before.days);
	}
	assert.ok(days < daysBefore && drive < driveBefore, `${days} days and ${Math.round(drive)} s, ${daysBefore} and ${Math.round(driveBefore)} before`);
});

test('a server that starts slowly plans the same days: one clock covers the whole search', () => {
	const input = clusters(2);
	const plan = planRouteDays(input, hours({ each: free(51) }), { ...steady, budgetMs: 1500 });
	let looks = 0;
	let ranOut = false;
	// Half a second is gone while the long route is ordered, which has 0.15 s of work.
	const slow = { budgetMs: 1500, now: () => ++looks > 3 ? 500 : 0, ranOut: () => { ranOut = true; } };
	assert.deepEqual([planRouteDays(input, hours({ each: free(51) }), slow), ranOut], [plan, false]);
});

test('a free start with listed days is a stop close to the others', () => {
	// Every day leaves from the start: stop 1 is in the middle, the others are around it and stop 0 is far away.
	const around = Array.from({ length: 12 }, (_, at): [number, number] => [1000 * Math.cos(at * Math.PI / 6), 1000 * Math.sin(at * Math.PI / 6)]);
	const input = problem([[5000, 0], [0, 0], ...around], { fixedStart: false }, Array.from({ length: 14 }, () => ({ serviceSeconds: 4.5 * HOUR })));
	const plan = planRouteDays(input, hours({ each: free(14) }), steady);
	checkRoutePlan(input, hours({ each: free(14) }), plan);
	assert.equal(ids(plan.days[0])[0], 1);
});

test('a dated stop is done on one of its days, or left out for its dates', () => {
	const each = free(4);
	const at = (stops: Parameters<typeof schedule>[0], options: Partial<RouteProblem> = {}, rules: Partial<RouteDayRules> = {}) => schedule(stops, options, { each, maxDays: 4, ...rules });
	assert.deepEqual(at([job(1), job(1, { onDays: [1] })]).ids, [[0, 1], [2]]);
	assert.deepEqual(at([job(1, { onDays: [2] })]).ids, [[], [], [0, 1]]);
	assert.ok([[0, 1], [1, 0]].some(([first, second]) => at([job(6, { onDays: [0, 1] }), job(6, { onDays: [first] })]).ids[second]?.includes(1)));
	assert.deepEqual(at([job(1), job(1, { onDays: [] })]).unassigned, [{ stop: 2, reason: 'date' }]);
	// Two of three fit on their only day. Jobs without a date make room.
	const full = at([job(5), job(5), job(5, { onDays: [0] }), job(5, { onDays: [0] }), job(5, { onDays: [0] })]);
	assert.deepEqual([full.unassigned, full.ids[0].length], [[{ stop: 5, reason: 'date' }], 3]);
	assert.deepEqual(at([job(1, { firstDay: 2 }), job(1, { lastDay: 0 })]).ids, [[0, 2], [], [1]]);
	// A stop that must come first gets there in time as well.
	const ruled = at([job(6), job(6), job(4, { onDays: [0] })], { rules: [[2, 3]] });
	assert.deepEqual(ruled.ids, [[0, 2, 3], [1]]);
	// A limit on days keeps the first ones.
	const single = at([job(1), job(1, { onDays: [3] }), job(1, { onDays: [0, 3] })], {}, { maxDays: 1 });
	assert.deepEqual([single.ids, single.unassigned], [[[0, 1, 3]], [{ stop: 2, reason: 'date' }]]);
	// Days from a start date have no end, and unused ones are not listed.
	const later = schedule([job(1), job(1, { onDays: [40_000] })]);
	assert.deepEqual([later.days.map(({ day }) => day), later.ids], [[0, 40_000], [[0, 1], [2]]]);
	for (const priorityMode of ['prefer', 'strict'] as const) assert.deepEqual(at([job(1, { onDays: [1] }), job(1, { priority: 1 })], { priorityMode }).ids, [[0, 2], [1]]);
});

test('tiered: a lower job shares a day with higher ones, and never bumps them to a later day', () => {
	const tiered = { priorityMode: 'tiered' as const };
	const rules = { each: free(3), maxDays: 3, returnToStart: false };
	const pair = [job(4, { at: 1800, priority: 2 }), job(4, { at: 5400, priority: 2 })];
	const between = schedule([...pair, job(0.5, { at: 3600, priority: 3 })], tiered, rules);
	assert.deepEqual([between.ids, between.delays], [[[0, 1, 3, 2]], [{ stop: 2, days: 0, seconds: 1800 }]]);
	const overflow = schedule([...pair, job(1, { at: 3600, priority: 3 })], tiered, rules);
	assert.deepEqual([overflow.ids, overflow.delays], [[[0, 1, 2], [3]], []]);
	// A day of tolerance: the higher job moves when that drives less.
	const sides = [job(4, { at: 3000, priority: 2 }), job(4, { at: -3000, priority: 2 }), job(4, { at: 3000, priority: 3 })];
	const home = { ...rules, returnToStart: true, each: free(3, Array(3).fill({ end: 18.5 * HOUR })) };
	assert.deepEqual(schedule(sides, tiered, home).ids.map(day => day.length), [3, 1]);
	const bumped = schedule(sides, { ...tiered, tolerance: { days: 1 } }, home);
	assert.ok(bumped.ids.some(day => day.includes(1) && day.includes(3)));
	assert.deepEqual(bumped.delays.map(({ days }) => days), [1]);
});

test('tiered: minutes of tolerance inside a day', () => {
	const lower = (minutes: number, seconds?: number) => schedule([job(1, { at: 1800, priority: 1 }), job(1, { at: 5400, priority: 1 }), job(minutes / 60, { at: 3600 })],
		{ priorityMode: 'tiered', tolerance: { days: 0, ...(seconds === undefined ? {} : { seconds }) } }, { each: free(3), maxDays: 3, returnToStart: false });
	assert.deepEqual(lower(25).ids, [[0, 1, 3, 2]]);
	assert.deepEqual(lower(25, 600).ids, [[0, 1, 2, 3]]);
	const near = lower(5, 600);
	assert.deepEqual([near.ids, near.delays], [[[0, 1, 3, 2]], [{ stop: 2, days: 0, seconds: 300 }]]);
	// The same in one long day, where windows may be missed.
	const long = schedule([job(1, { at: 1800, priority: 1 }), job(1, { at: 5400, priority: 1 }), job(25 / 60, { at: 3600 })], { priorityMode: 'tiered', tolerance: { days: 0, seconds: 600 } }, { end: Infinity, maxDays: 1, lateAllowed: true, returnToStart: false });
	assert.deepEqual(long.ids, [[0, 1, 2, 3]]);
});

test('tiered: every level is protected from the ones below it, and rules still hold', () => {
	const tiered = { priorityMode: 'tiered' as const };
	const rules = { each: free(4), maxDays: 4 };
	const three = schedule([job(5), job(5, { priority: 2 }), job(5, { priority: 1 }), job(5, { priority: 2 }), job(5, { priority: 1 })], tiered, rules);
	assert.deepEqual(three.ids.map(day => day.filter(Boolean).sort()), [[3, 5], [2, 4], [1]]);
	const limited = schedule([job(5), job(5, { priority: 2 }), job(5, { priority: 1 })], tiered, { each: free(1), maxDays: 1 });
	assert.deepEqual([limited.ids[0].filter(Boolean).sort(), limited.unassigned], [[2, 3], [{ stop: 1, reason: 'max-days' }]]);
	// A rule brings a lower job forward with the higher one that waits for it.
	const ruled = schedule([job(5), job(5, { priority: 1 }), job(5, { priority: 2 })], { ...tiered, rules: [[1, 2]] }, rules);
	assert.deepEqual(ruled.ids, [[0, 1, 2], [3]]);
	// The fixed end moves along when lower levels need another day.
	const ended = schedule([job(5, { priority: 1 }), job(5, { priority: 1 }), job(5), job(0)], { ...tiered, fixedEnd: true }, rules);
	assert.deepEqual(ended.ids.map(day => day.length), [3, 2]);
});

test('a stop with no date left says so, whatever else is wrong with it', () => {
	const last = 6 * HOUR;
	const stops = [job(15, { onDays: [] }), job(1, { onDays: [5], windowEnd: last }), job(1, { firstDay: 2, windowEnd: last }), job(15), job(1, { windowEnd: last })];
	for (const priorityMode of ['tiered', 'prefer', 'strict'] as const) {
		assert.deepEqual(schedule(stops, { priorityMode }, { each: free(2), maxDays: 2 }).unassigned.map(({ reason }) => reason), ['date', 'date', 'date', 'too-long', 'window']);
	}
});

test('a stop that only fits when an earlier one takes the break is kept', () => {
	const day = { start: 8 * HOUR, end: 14.5 * HOUR, breakSeconds: HOUR / 2 };
	const first = job(3, { windowStart: 9 * HOUR });
	const late = job(1, { windowStart: 13.3 * HOUR, windowEnd: 15 * HOUR });
	for (const priorityMode of ['tiered', 'prefer', 'strict'] as const) for (const each of [undefined, [day]]) {
		const at = (stops: Partial<RouteStop>[]) => schedule(stops, { priorityMode }, { ...day, each, maxDays: 1 });
		// Without a schedule field the reply stays what it was in 1.5.0.
		if (priorityMode !== 'tiered' && !each) { assert.deepEqual(at([first, late]).unassigned, [{ stop: 2, reason: 'window' }]); continue; }
		assert.deepEqual(at([first, late]).ids, [[0, 1, 2]], priorityMode);
		assert.deepEqual(at([late, first]).ids, [[0, 2, 1]], priorityMode);
		// Without that stop, or without a wait that is long enough, it is the window that keeps it out, and nobody else.
		assert.deepEqual(at([late]).unassigned, [{ stop: 1, reason: 'window' }]);
		assert.deepEqual(at([{ ...late, priority: 1 }, job(1, { windowStart: 13 * HOUR, windowEnd: 13 * HOUR, priority: 2 })]).unassigned, [{ stop: 1, reason: 'window' }], priorityMode);
	}
});

test('tiered: a must-do date comes before every priority', () => {
	const tiered = { priorityMode: 'tiered' as const };
	const stops = [job(6, { priority: 1 }), job(6, { priority: 3, onDays: [0] })];
	const moved = schedule(stops, tiered, { each: free(2), maxDays: 2 });
	assert.deepEqual([moved.ids, moved.delays], [[[0, 2], [1]], []]);
	const stuck = schedule(stops, tiered, { each: free(1), maxDays: 1 });
	assert.deepEqual([stuck.ids, stuck.unassigned], [[[0, 2]], [{ stop: 1, reason: 'max-days' }]]);
	// Between two dated stops the more important one wins, unless both have room.
	const both = schedule([job(6, { priority: 3, onDays: [0] }), job(6, { priority: 1, onDays: [0] })], tiered, { each: free(2), maxDays: 2 });
	assert.deepEqual([both.ids, both.unassigned], [[[0, 2]], [{ stop: 1, reason: 'date' }]]);
	const apart = schedule([job(6, { priority: 3, onDays: [0] }), job(6, { priority: 1, onDays: [0, 1] })], tiered, { each: free(2), maxDays: 2 });
	assert.deepEqual(apart.ids, [[0, 1], [2]]);
});

test('tiered: the tolerance is used when a lower stop has no other place', () => {
	const place = (days: number, stops: Parameters<typeof schedule>[0], each: RouteHours[]) => schedule(stops, { priorityMode: 'tiered', tolerance: { days } }, { each, maxDays: each.length });
	// Only the first day is long enough for the last job.
	const each = free(3, [{}, { end: 13 * HOUR }, { end: 13 * HOUR }]);
	const chain = [job(6, { priority: 1 }), job(6, { priority: 1 }), job(9)];
	assert.deepEqual([place(0, chain, each).ids, place(0, chain, each).unassigned], [[[0, 1], [2]], [{ stop: 3, reason: 'max-days' }]]);
	const slipped = place(1, chain, each);
	assert.deepEqual([slipped.ids[0], slipped.unassigned, slipped.delays.every(({ days }) => days === 1)], [[0, 3], [], true]);
	const three = [job(2, { priority: 1 }), job(2, { priority: 1 }), job(2, { priority: 1 }), job(2, { priority: 1 }), job(9)];
	assert.deepEqual(place(1, three, free(3, [{}, { end: 12 * HOUR }, { end: 12 * HOUR }])).unassigned.map(({ stop }) => stop), [5]);
	assert.deepEqual(place(2, three, free(3, [{}, { end: 12 * HOUR }, { end: 12 * HOUR }])).unassigned, []);
});

test('tiered: minutes only count on the day a stop was given', () => {
	// The afternoon is too short for the long job, so the important one has to go there, hours later than before.
	const moved = schedule([job(2, { priority: 1 }), job(9)], { priorityMode: 'tiered', tolerance: { days: 1, seconds: 0 } }, { each: free(2, [{}, { start: 12 * HOUR }]), maxDays: 2 });
	assert.deepEqual([moved.ids, moved.unassigned, moved.delays], [[[0, 2], [1]], [], [{ stop: 1, days: 1, seconds: 0 }]]);
});

test('tiered: the best place of a stop is measured with its rules and every dated stop in place', () => {
	const line = [job(2, { at: 1000 }), job(1, { at: 3000, priority: 1 }), job(1, { at: 2000, onDays: [0] })];
	const at = (more: ReturnType<typeof job>[]) => schedule([...line, ...more], { priorityMode: 'tiered', rules: [[1, 2]] }, { each: free(1), maxDays: 1, returnToStart: false });
	assert.deepEqual([at([]).ids, at([]).delays], [[[0, 1, 3, 2]], []]);
	assert.deepEqual([at([job(0.5, { at: 2500 })]).ids, at([job(0.5, { at: 2500 })]).delays], [[[0, 1, 3, 4, 2]], [{ stop: 2, days: 0, seconds: 1800 }]]);
});

test('tiered: one bound is a date too, and a dated stop holds its place against any priority', () => {
	const at = (stops: Parameters<typeof schedule>[0], each: RouteHours[], options: Partial<RouteProblem> = {}) => schedule(stops, { priorityMode: 'tiered', ...options }, { each, maxDays: each.length });
	assert.deepEqual(at([job(6, { priority: 1 }), job(6, { priority: 3, lastDay: 0 })], free(2)).ids, [[0, 2], [1]]);
	const after = at([job(6, { priority: 1 }), job(6, { priority: 1 }), job(6, { priority: 3, firstDay: 1 })], free(2));
	assert.deepEqual([after.ids[1], after.unassigned.map(({ reason }) => reason)], [[3], ['max-days']]);
	// The important job only fits on the day that the dated one needs.
	const long = at([job(9, { priority: 1 }), job(6, { onDays: [0] })], free(2, [{}, { end: 12 * HOUR }]));
	assert.deepEqual([long.ids, long.unassigned], [[[0, 2]], [{ stop: 1, reason: 'max-days' }]]);
	// The more important of two dated jobs is also chosen when the start is free.
	const start = planRouteDays(problem([[0, 0], [0, 0]], { fixedStart: false, priorityMode: 'tiered' }, [job(6, { priority: 3, onDays: [0] }), job(6, { priority: 1, onDays: [0] })]), hours({ each: free(1), maxDays: 1 }), steady);
	assert.deepEqual([start.days.map(ids), start.unassigned], [[[1]], [{ stop: 0, reason: 'date' }]]);
	// Dates that contradict each other leave no day at all.
	assert.deepEqual(at([job(1), job(1, { firstDay: 1, lastDay: 0 })], free(2)).unassigned, [{ stop: 2, reason: 'date' }]);
});

test('tiered: a stop that is only there for another one leaves with it', () => {
	const at = (stops: Parameters<typeof schedule>[0], rules: [number, number][], options: Partial<RouteProblem> = {}) => schedule(stops, { priorityMode: 'tiered', rules, ...options }, { each: free(1), maxDays: 1 });
	// The first two do not fit together, so the first may not keep the third out.
	const pair = at([job(6), job(6, { priority: 1 }), job(6, { priority: 2 })], [[1, 2]]);
	assert.deepEqual([pair.ids, pair.unassigned], [[[0, 3]], [{ stop: 1, reason: 'max-days' }, { stop: 2, reason: 'rule' }]]);
	const dated = at([job(6), job(6, { priority: 1, onDays: [0] }), job(6, { priority: 3, onDays: [0] })], [[1, 2]]);
	assert.deepEqual([dated.ids, dated.unassigned.map(({ stop }) => stop)], [[[0, 3]], [1, 2]]);
	// What a fixed end waits for comes as early as the end is important.
	const ended = at([job(6), job(6, { priority: 2 }), job(0, { priority: 1 })], [[1, 3]], { fixedEnd: true });
	assert.deepEqual([ended.ids, ended.unassigned], [[[0, 1, 3]], [{ stop: 2, reason: 'max-days' }]]);
	// An end without a priority makes no room for them at the cost of others, least of all dated ones.
	for (const more of [{ priority: 1 }, { onDays: [0] }]) assert.deepEqual(at([job(2), job(4, { priority: 1 }), job(5, more), job(2)], [[1, 4]], { fixedEnd: true }).unassigned, [{ stop: 1, reason: 'max-days' }, { stop: 4, reason: 'rule' }]);
	// The end stays when the only stop of its level fits nowhere.
	assert.deepEqual(at([job(11, { priority: 1 }), job(1), job(0)], [], { fixedEnd: true }).ids, [[0, 2, 3]]);
});

test('tiered: a fixed end keeps out the least important stop, not one that happens to share its day', () => {
	const minutes = (count: number, more: Partial<RouteStop> = {}) => job(count / 60, more);
	const at = (stops: Parameters<typeof schedule>[0], each: RouteHours[], options: Partial<RouteProblem> = {}) => schedule(stops, { priorityMode: 'tiered', fixedEnd: true, ...options }, { each, maxDays: each.length });
	const short = free(2, [{ end: 12 * HOUR }, { end: 12 * HOUR }]);
	const high = minutes(200, { priority: 1, onDays: [0, 1] });
	const two = at([high, minutes(200, { priority: 9, onDays: [0] }), minutes(200)], short);
	assert.deepEqual([two.ids, two.unassigned], [[[0, 1], [3]], [{ stop: 2, reason: 'date' }]]);
	assert.deepEqual(at([high, minutes(200)], short).ids, [[0, 1], [2]]);
	// Undated stops go first, even with the more important level.
	assert.deepEqual(at([minutes(200, { priority: 1 }), high, minutes(200)], short).unassigned, [{ stop: 1, reason: 'max-days' }]);
	// What waits for the stop that is left out, or was only there for it, makes no difference.
	const waits = at([minutes(150, { priority: 2, onDays: [0] }), minutes(30, { priority: 3, onDays: [0] }), minutes(180), minutes(200)], free(1, [{ end: 15 * HOUR }]), { rules: [[3, 2]] });
	assert.deepEqual([waits.ids, waits.unassigned], [[[0, 1, 4]], [{ stop: 2, reason: 'rule' }, { stop: 3, reason: 'max-days' }]]);
	// An end that waits for a less important stop is no more important than that one.
	assert.deepEqual(at([minutes(200, { priority: 1, onDays: [0] }), minutes(200, { priority: 5, onDays: [0] }), minutes(60)], free(1, [{ end: 14 * HOUR }]), { rules: [[2, 3]] }).unassigned, [{ stop: 3, reason: 'max-days' }]);
	assert.deepEqual(at([minutes(200, { priority: 5, onDays: [0] }), minutes(200, { priority: 5, onDays: [0] }), minutes(60)], free(1, [{ end: 14 * HOUR }]), { rules: [[2, 3]] }).ids, [[0, 2, 3]]);
});

test('tiered: stops trade days when that is the only way to fit one more', () => {
	const place = (stops: Parameters<typeof schedule>[0], each: RouteHours[], options: Partial<RouteProblem> = {}) => schedule(stops, { priorityMode: 'tiered', ...options }, { each, maxDays: each.length }).unassigned;
	// Three hours are left on each day; the last job needs six on one of them.
	assert.deepEqual(place([job(3), job(4), job(4), job(3), job(6)], free(2)), []);
	// The first job has to wait for one that is on the other day.
	assert.deepEqual(place([job(4, { priority: 1 }), job(6, { priority: 1 }), job(6), job(4)], free(2), { rules: [[1, 2], [4, 3]] }), []);
});

/** Random jobs with dates, levels, windows and rules on days of different lengths. */
const randomSchedule = (seed: number, count: number, dayCount: number, dated: number, options: Partial<RouteProblem> = {}) => {
	const random = seeded(seed);
	const pick = (limit: number) => Math.floor(random() * limit);
	const stops = Array.from({ length: count + 1 }, (_, index): Partial<RouteStop> => {
		if (!index) return {};
		const opens = (7 + random() * 6) * HOUR;
		const first = pick(dayCount);
		const dates = random() >= dated ? {} : random() < 0.6 ? { onDays: [...new Set([first, pick(dayCount)])].sort((a, b) => a - b) } : random() < 0.5 ? { firstDay: first } : { lastDay: first };
		return { serviceSeconds: 600 + random() * 3000, ...(random() < 0.6 ? { priority: 1 + pick(2) } : {}), ...(random() < 0.15 ? { windowStart: opens, windowEnd: opens + 3 * HOUR } : {}), ...dates };
	});
	const each = Array.from({ length: dayCount }, (): RouteHours => ({ start: 7 * HOUR, end: (13 + pick(5)) * HOUR, breakSeconds: random() < 0.3 ? 1800 : 0 }));
	const shape = { fixedStart: true, fixedEnd: false, priorityMode: 'tiered' as const, ...options };
	const rules: [number, number][] = [];
	for (let k = 0; k < count / 8; k++) {
		const rule: [number, number] = [1 + pick(count), 1 + pick(count)];
		if (rule[0] !== rule[1] && !findRouteConflict({ stops: stops as RouteStop[], rules: [...rules, rule], ...shape })) rules.push(rule);
	}
	return { input: problem(stops.map(() => [random() * 3000, random() * 3000]), { ...shape, rules }, stops), rules: hours({ ...each[0], each, maxDays: dayCount }) };
};

test('schedules hold every hard constraint on random routes in every mode', () => {
	const reasons = new Set<string>();
	for (let seed = 1; seed <= 24 * FUZZ; seed++) {
		const options = { priorityMode: (['tiered', 'tiered', 'prefer', 'strict'] as const)[seed % 4], fixedStart: seed % 5 !== 0, fixedEnd: seed % 3 === 0, tolerance: { days: seed % 2, ...(seed % 7 ? {} : { seconds: 900 }) } };
		const { input, rules } = randomSchedule(seed, 8 + seed % 20, 1 + seed % 5, 0.4, options);
		// A fixed end has no dates of its own.
		if (options.fixedEnd) for (const field of ['onDays', 'firstDay', 'lastDay'] as const) delete input.stops.at(-1)![field];
		if (findRouteConflict(input)) continue;
		const days = seed % 6 ? rules : { ...rules, maxDays: Math.ceil(rules.each!.length / 2) };
		const plan = planRouteDays(input, days, { ...steady, budgetMs: 50 });
		checkRoutePlan(input, days, plan, `seed ${seed}`);
		for (const { reason } of plan.unassigned) reasons.add(reason);
		assert.deepEqual(planRouteDays(input, days, { ...steady, budgetMs: 50 }), plan, `seed ${seed}: the same request gives the same plan`);
	}
	assert.ok(reasons.has('date') && reasons.has('max-days'));
});

/** The fewest days, and then the least driving, with which all of these few stops can be done: every order, cut into days in every way. */
const bestOf = (input: RouteProblem, rules: RouteDayRules) => {
	let best = [Infinity, Infinity];
	const works = (day: number, list: number[], from: number, until?: number) => {
		const { start, end } = rules.each?.[day] ?? rules;
		let [clock, at, travel] = [start, input.stops[from].location, 0];
		for (const index of list) {
			const { location, serviceSeconds = 0, windowStart = 0, windowEnd = Infinity } = input.stops[index];
			travel += input.seconds[at][location];
			clock = Math.max(clock + input.seconds[at][location], windowStart);
			if (clock > windowEnd) return Infinity;
			clock += serviceSeconds;
			at = location;
		}
		const back = rules.returnToStart && until !== undefined ? input.seconds[at][input.stops[until].location] : 0;
		return clock + back > end ? Infinity : travel + back;
	};
	const cut = (order: number[], days: [number, number[]][]) => {
		if (!order.length) {
			const chain = chainOf(input, rules, 0, days);
			const travel = chain.reduce((sum, { day, from, stays, homeward }) => sum + (homeward ? works(homeward.day, [], homeward.from, 0) : 0) + works(day, days.find(([number]) => number === day)![1], from, stays ? undefined : 0), 0);
			const found = [days.length, travel];
			if (travel < Infinity && (found[0] < best[0] || (found[0] === best[0] && travel < best[1]))) best = found;
			return;
		}
		if (days.length < Math.min(best[0], rules.maxDays, rules.each?.length ?? Infinity)) for (let size = 1; size <= order.length; size++) cut(order.slice(size), [...days, [days.length, order.slice(0, size)]]);
	};
	const orders = (left: number[], order: number[]) => left.length ? left.forEach((index, at) => orders(left.filter((_, other) => other !== at), [...order, index])) : cut(order, []);
	orders(input.stops.map((_, index) => index).slice(1), []);
	return best;
};

test('days that stay: stops in a line are done on the way out, and the last day drives back', () => {
	// Six one-hour stops, an hour and a half apart, straight away from the start.
	const line = problem([0, 1, 2, 3, 4, 5, 6].map(at => [at * 1.5 * HOUR, 0]), {}, [0, 1, 1, 1, 1, 1, 1].map(length => ({ serviceSeconds: length * HOUR })));
	const open = hours({ returnToStart: false });
	const [each, stay] = [open, { ...open, continueFromLastStop: true as const }].map(rules => planRouteDays(line, rules, steady));
	checkRoutePlan(line, { ...open, continueFromLastStop: true }, stay);
	assert.deepEqual(stay.days.map(ids), [[0, 1, 2, 3, 4], [5, 6]]);
	assert.deepEqual([stay.days[1].from, stay.days[1].visits[0].travel, stay.days[1].visits[0].meters], [4, 1.5 * HOUR, 15 * HOUR]);
	assert.ok(driving(stay.days) === 9 * HOUR && driving(each.days) > 1.5 * driving(stay.days));
	// Three days, there and back: the last two stops are too far for a day of their own.
	const back = hours({ continueFromLastStop: true, end: 16 * HOUR });
	const [alone, trip] = [{ ...back, continueFromLastStop: undefined }, back].map(rules => { const plan = planRouteDays(line, rules, steady); checkRoutePlan(line, rules, plan); return plan; });
	assert.deepEqual(alone.unassigned.map(({ stop, reason }) => [stop, reason]), [[3, 'too-long'], [4, 'too-long'], [5, 'too-long'], [6, 'too-long']]);
	assert.deepEqual([trip.unassigned, trip.days.length, driving(trip.days)], [[], 3, 18 * HOUR]);
	assert.deepEqual(trip.days.map(day => !!day.returnLeg), [false, false, true]);
});

test('days that stay: only the listed ones do, and the last day with stops never does', () => {
	const input = clusters(3, 60);
	const rules = hours({ continueFromLastStop: [0, 1, 40] });
	const plan = planRouteDays(input, rules, steady);
	checkRoutePlan(input, rules, plan);
	assert.ok(plan.days.length >= 4 && !plan.unassigned.length);
	assert.deepEqual(plan.days.map(day => [!day.returnLeg, (day.from ?? 0) > 0]).slice(0, 4), [[true, false], [true, true], [false, true], [false, false]]);
	assert.equal(plan.days[2].from, plan.days[1].visits.at(-1)!.stop);
	// All stops fit in two days that are both listed: the second is the last one, so it drives back.
	const short = { ...input, stops: input.stops.slice(0, 30) };
	const two = planRouteDays(short, rules, steady);
	checkRoutePlan(short, rules, two);
	assert.deepEqual(two.days.map(day => !!day.returnLeg), [false, true]);
	// Days past the ones used, and the only day there can be, change nothing.
	const listed = Array.from({ length: 12 }, () => hours());
	for (const continueFromLastStop of [undefined, [], [11], [40]]) assert.deepEqual(planRouteDays(input, hours({ each: listed, continueFromLastStop }), steady), planRouteDays(input, hours({ each: listed }), steady));
	const one = { ...input, stops: input.stops.slice(0, 8) };
	for (const continueFromLastStop of [true as const, [0]]) assert.deepEqual(planRouteDays(one, hours({ each: [hours()], continueFromLastStop }), steady), planRouteDays(one, hours({ each: [hours()] }), steady));
});

test('days that stay: a day without stops passes its start on when it is listed, and drives home when it is not', () => {
	const input = problem([[0, 0], [3 * HOUR, 0], [3.5 * HOUR, 0]], {}, [{}, { serviceSeconds: HOUR, onDays: [0] }, { serviceSeconds: HOUR, onDays: [2] }]);
	const each = Array.from({ length: 4 }, () => hours());
	const plan = (continueFromLastStop: true | number[]) => { const rules = hours({ each, continueFromLastStop }); const found = planRouteDays(input, rules, steady); checkRoutePlan(input, rules, found); return found; };
	for (const listed of [true as const, [0, 1]]) {
		const { days } = plan(listed);
		assert.deepEqual(days.map(day => [ids(day), day.from, day.returnLeg?.travel]), [[[0, 1], undefined, undefined], [[], 1, undefined], [[2], 1, 3.5 * HOUR]]);
		assert.equal(days[1].finish, 7 * HOUR);
	}
	const { days } = plan([0]);
	assert.deepEqual(days.map(day => [ids(day), day.from, day.returnLeg?.travel]), [[[0, 1], undefined, undefined], [[], 1, 3 * HOUR], [[2], 0, 3.5 * HOUR]]);
	assert.equal(days[1].finish, 10 * HOUR);
});

test('days that stay: a day too short for the drive home passes the start on, and the first one long enough drives home', () => {
	// Four half-hour jobs side by side, 46 minutes and more from the start point. Day 1 has 45 minutes.
	const long = hours({ end: 11 * HOUR, breakSeconds: 1800 });
	const short = { ...long, end: 7.75 * HOUR };
	const far = (onDays?: number[]) => problem([0, 1, 2, 3, 4].map(at => at ? [46.5 * 60, at * 9] : [0, 0]), {}, [0, 1, 2, 3, 4].map(at => at ? { serviceSeconds: 1800, ...(onDays ? { onDays } : {}) } : {}));
	for (const priorityMode of ['tiered', 'prefer', 'strict'] as const) for (const fill of [undefined, 'front'] as const) {
		const plan = (each: RouteHours[], onDays?: number[], more: Partial<RouteDayRules> = {}) => {
			const [input, rules] = [{ ...far(onDays), priorityMode }, { ...long, fill, each, continueFromLastStop: [0], ...more }];
			const found = planRouteDays(input, rules, steady);
			checkRoutePlan(input, rules, found, `${priorityMode} ${fill}`);
			// Without `front`, one job on the first day and three on the last is as good as the other way round.
			const jobs = found.days.map(day => ids(day).filter(Boolean).length);
			return { ...found, work: fill ? jobs : [Math.max(jobs[0], jobs.at(-1)!), ...jobs.slice(1, -1), Math.min(jobs[0], jobs.at(-1)!)], home: found.days.map(day => !!day.returnLeg?.travel) };
		};
		for (const onDays of [undefined, [0, 2]]) {
			const { days, unassigned, work, home } = plan([long, short, long], onDays);
			assert.deepEqual([unassigned, work, home], [[], [3, 0, 1], [false, false, true]]);
			const last = days[0].visits.at(-1)!.stop;
			assert.deepEqual([days[1].from, days[1].finish, days[2].from], [last, 7 * HOUR, last]);
		}
		// Day 2 is empty as well, and long enough: that is where the drive home is, and day 3 starts at the start point.
		const later = plan([long, short, long, long], [0, 3]);
		assert.deepEqual([later.unassigned, later.work, later.home], [[], [3, 0, 0, 1], [false, false, true, true]]);
		assert.deepEqual(later.days.slice(1).map(day => day.from), [later.days[0].visits.at(-1)!.stop, later.days[0].visits.at(-1)!.stop, 0]);
		// No drive home to make: every day that is not listed leaves from the start point, as before.
		const away = plan([long, short, long], [0, 2], { returnToStart: false, end: 9.5 * HOUR });
		assert.deepEqual([away.unassigned, away.home], [[], away.home.map(() => false)]);
	}
});

test('days that stay: a short day between two nights cuts no trip short, and no day ends farther out to save a drive home', () => {
	const long = hours({ end: 11 * HOUR, breakSeconds: 1800 });
	const each = [0, 1, 2, 3, 4, 5].map(day => day === 2 ? { ...long, end: 7.75 * HOUR } : long);
	// Sixteen half-hour jobs within 15 minutes of each other, 60 or 45 minutes from the start point.
	const trip = (seed: number, away: number) => {
		const random = seeded(seed);
		return problem(Array.from({ length: 17 }, (_, index) => { const [turn, reach] = [random() * 7, Math.sqrt(random()) * 15 * 60]; return index ? [Math.cos(turn) * reach, Math.sin(turn) * reach] : [away * 60, 0]; }), { priorityMode: (['tiered', 'prefer', 'strict'] as const)[seed % 3] }, Array.from({ length: 17 }, (_, index) => index ? { serviceSeconds: 1800 } : {}));
	};
	for (let seed = 1; seed <= 6; seed++) for (const fill of [undefined, 'front'] as const) {
		const rules = { ...long, each, fill, continueFromLastStop: [0, 1, 3, 4] };
		const [far, near] = [60, 45].map(away => { const input = trip(seed, away); const plan = planRouteDays(input, rules, steady); checkRoutePlan(input, rules, plan, `seed ${seed}`); return plan; });
		assert.deepEqual([far.unassigned, far.days[2].visits, far.days[2].returnLeg, far.days[3].from], [[], [], null, far.days[1].visits.at(-1)!.stop], `seed ${seed}`);
		// Here some stops are close enough, so day 1 ends at one of those.
		assert.deepEqual([near.unassigned, !!near.days[2].returnLeg, near.days[3].from], [[], true, 0], `seed ${seed}`);
	}
});

test('days that stay: few stops get as few days and about as little driving as trying every plan', () => {
	let [longer, least, chained, plans, more] = [0, 0, 0, 0, 0];
	for (let seed = 1; seed <= 60 * FUZZ; seed++) {
		const random = seeded(seed + 900);
		const input = problem(Array.from({ length: 6 }, (_, index) => index ? [random() * 4 * HOUR, random() * 4 * HOUR] : [0, 0]), {}, Array.from({ length: 6 }, (_, index) => index ? { serviceSeconds: (0.5 + random() * 2) * HOUR } : {}));
		const rules = hours({ returnToStart: seed % 3 > 0, continueFromLastStop: seed % 2 ? true : [0, 1, 3] });
		const plan = planRouteDays(input, rules, steady);
		checkRoutePlan(input, rules, plan, `seed ${seed}`);
		const [days, travel] = bestOf(input, rules);
		if (days === Infinity) { assert.ok(plan.unassigned.length, `seed ${seed}`); continue; }
		assert.ok(!plan.unassigned.length && plan.days.length <= days + 1, `seed ${seed}: ${plan.unassigned.length} left out, ${plan.days.length} days, ${days} will do`);
		plans++;
		// Making room is a search too: about one plan in 300 has a day too many.
		if (plan.days.length > days) { more++; continue; }
		chained += plan.days.filter(day => day.from).length;
		longer += driving(plan.days);
		least += travel;
	}
	assert.ok(chained > 40 && more <= plans / 200 && longer < least * 1.005, `${more} of ${plans} plans have a day too many, ${chained} days go on, ${((longer / least - 1) * 100).toFixed(2)}% longer`);
});

test('days that stay hold every hard constraint on random routes in every mode, with windows and with full days first', () => {
	let [chained, passed] = [0, 0];
	for (let seed = 1; seed <= 96 * FUZZ; seed++) {
		const random = seeded(seed + 9000);
		const priorityMode = (['tiered', 'prefer', 'strict'] as const)[seed % 3];
		// Strict: a free start may have a day of its own after less important stops.
		const options = { priorityMode, roundtrip: seed % 4 > 0, fixedStart: seed % 3 === 2 || seed % 5 !== 0, fixedEnd: seed % 7 === 0, tolerance: { days: seed % 2 } };
		const dayCount = 3 + seed % 4;
		const { input, rules } = randomSchedule(seed, 8 + seed % 20, dayCount, seed % 2 ? 0.3 : 0, options);
		if (options.fixedEnd) for (const field of ['onDays', 'firstDay', 'lastDay'] as const) delete input.stops.at(-1)![field];
		if (findRouteConflict(input)) continue;
		const far = 1 + random() * 3;
		for (const table of [input.seconds, input.meters]) table.forEach(row => row.forEach((value, at) => { row[at] = value * far; }));
		const windowed = (): RouteHours => ({ start: 7 * HOUR, end: 19 * HOUR, breakSeconds: 0, windows: [{ start: 7 * HOUR, end: (11 + random()) * HOUR }, { start: 14 * HOUR, end: 19 * HOUR }] });
		// Every other day of some routes has less than an hour: often too short for a job, and for the drive home.
		const each = rules.each!.map((day, at) => seed % 6 === 3 && at % 2 ? { start: 7 * HOUR, end: (7 + random()) * HOUR, breakSeconds: 0 } : random() < 0.3 ? windowed() : day);
		const listed = seed % 4 === 1 ? true : Array.from({ length: dayCount }, (_, day) => day).filter(() => random() < 0.6);
		const days: RouteDayRules = { ...rules, ...each[0], returnToStart: options.roundtrip, each: seed % 2 || seed % 5 === 0 ? each : undefined, maxDays: seed % 6 ? Infinity : 2, continueFromLastStop: listed, ...(seed % 5 < 2 ? { fill: 'front' as const } : {}) };
		const plan = planRouteDays(input, days, { ...steady, budgetMs: 40 });
		checkRoutePlan(input, days, plan, `seed ${seed}`);
		chained += plan.days.filter((day, index) => index && day.from !== undefined && day.from !== (plan.days[0].from ?? plan.days[0].visits[0]?.stop)).length;
		if (plan.days.length) passed += chainOf(input, days, plan.days[0].from ?? plan.days[0].visits[0]?.stop, plan.days.map(day => [day.day, ids(day)])).reduce((sum, day) => sum + day.passed, 0);
		if (days.fill) assert.deepEqual(roomLeft(input, days, plan), [], `seed ${seed}: room left`);
		assert.deepEqual(planRouteDays(input, days, { ...steady, budgetMs: 40 }), plan, `seed ${seed}: the same request gives the same plan`);
	}
	assert.ok(chained > 60 && passed > 2, `${chained} days go on from the last stop, ${passed} days are too short for the drive home`);
});

test('days with several windows hold every hard constraint on random routes in every mode', () => {
	let later = 0;
	for (let seed = 1; seed <= 48 * FUZZ; seed++) {
		const random = seeded(seed + 5000);
		// Strict: a free start may have a day of its own after less important stops.
		const options = { priorityMode: (['tiered', 'prefer', 'strict'] as const)[seed % 3], fixedStart: seed % 3 === 2 || seed % 5 !== 0, fixedEnd: seed % 4 === 0, tolerance: { days: seed % 2, ...(seed % 7 ? {} : { seconds: 900 }) } };
		const { input, rules } = randomSchedule(seed, 8 + seed % 20, 2 + seed % 4, seed % 2 ? 0.3 : 0, options);
		if (options.fixedEnd) for (const field of ['onDays', 'firstDay', 'lastDay'] as const) delete input.stops.at(-1)![field];
		if (findRouteConflict(input)) continue;
		const day = (): RouteHours => {
			let clock = (6 + random() * 3) * HOUR;
			const windows = Array.from({ length: 2 + Math.floor(random() * 2) }, () => { const start = clock; const end = start + (1.5 + random() * 3.5) * HOUR; clock = end + random() * 3 * HOUR; return { start, end }; });
			return { start: windows[0].start, end: windows.at(-1)!.end, breakSeconds: random() < 0.3 ? 1800 : 0, windows };
		};
		// One day in four has one window, like a day without `windows`. Every other route has no listed days: the older search, unless something is dated or tiered.
		const each = rules.each!.map((plain, at) => at % 4 === 3 ? plain : day());
		const days = seed % 2 ? { ...rules, ...each[0], each } : { ...rules, ...day(), each: undefined, maxDays: seed % 8 ? Infinity : 2 };
		const plan = planRouteDays(input, days, { ...steady, budgetMs: 50 });
		checkRoutePlan(input, days, plan, `seed ${seed}`);
		later += plan.days.filter(({ day: number, visits }) => { const { windows } = days.each?.[number] ?? days; return windows && visits.some(({ start }) => start >= windows[1].start); }).length;
		assert.deepEqual(planRouteDays(input, days, { ...steady, budgetMs: 50 }), plan, `seed ${seed}: the same request gives the same plan`);
	}
	assert.ok(later > 48, `${later} days go on after the first window`);
});

test('tiered: lower levels push no stop out, or past its place without them and the tolerance', () => {
	const isDated = (stop: RouteStop) => stop.onDays !== undefined || stop.firstDay !== undefined || stop.lastDay !== undefined;
	for (let seed = 1; seed <= 24 * FUZZ; seed++) {
		const tolerance = { days: seed % 3, ...(seed % 4 ? {} : { seconds: 600 }) };
		const fixedEnd = seed % 3 === 0;
		// Half of the routes have more work than days, and so do most of the dates before a fixed end.
		const { input, rules } = randomSchedule(seed, 10 + seed % 12, seed % 4 < 2 ? 5 : fixedEnd ? 2 : 1, fixedEnd ? 0.7 : seed % 2 ? 0.25 : 0, { tolerance, fixedEnd });
		const end = fixedEnd ? input.stops.length - 1 : 0;
		// A fixed end has no dates of its own.
		if (fixedEnd) for (const field of ['onDays', 'firstDay', 'lastDay'] as const) delete input.stops[end][field];
		// Long jobs, a few to a day, so making room for the end is a choice between them.
		if (fixedEnd) for (const stop of input.stops) if (stop.serviceSeconds) stop.serviceSeconds *= 4;
		if (findRouteConflict(input)) continue;
		// Little time, so the search stops halfway: the answer still has to be the same on top.
		const options = { ...steady, budgetMs: seed % 5 ? 200 : 5 };
		const places = (plan: RouteDayPlan, members: number[]) => new Map(plan.days.flatMap(day => day.visits.map((visit): [number, { day: number; arrive: number }] => [members[visit.stop], { day: day.day, arrive: visit.arrive }])));
		const everyone = input.stops.map((_, index) => index);
		const plan = planRouteDays(input, rules, options);
		const final = places(plan, everyone);
		// Level 0: the dated stops alone, which no other stop may push out. Below that: those of the first level alone.
		for (const level of [-1, 0, 1, 2]) {
			const wanted = new Set(everyone.filter(index => !index || index === end || (isDated(input.stops[index]) ? level >= 0 || input.stops[index].priority === 1 : (input.stops[index].priority ?? 9) <= level)));
			for (const index of wanted) for (const [before, after] of input.rules) if (after === index) wanted.add(before);
			const members = everyone.filter(index => wanted.has(index));
			const rest = input.rules.filter(rule => rule.every(index => wanted.has(index))).map(([before, after]): [number, number] => [members.indexOf(before), members.indexOf(after)]);
			const best = places(planRouteDays({ ...input, rules: rest, stops: members.map(index => input.stops[index]) }, rules, options), members);
			for (const index of members) {
				const reference = best.get(index);
				if (level < 1 && reference && isDated(input.stops[index]) && (!level || input.stops[index].priority === 1)) assert.ok(final.has(index), `seed ${seed}: dated stop ${index} keeps a place`);
				if (!index || index === end || !reference || input.stops[index].priority !== level) continue;
				const place = final.get(index);
				assert.ok(place && place.day <= reference.day + tolerance.days, `seed ${seed}: day of stop ${index} of level ${level}`);
				if (place.day === reference.day) assert.ok(place.arrive <= reference.arrive + (tolerance.seconds ?? Infinity) + 1e-6, `seed ${seed}: arrival at stop ${index} of level ${level}`);
				const delay = plan.delays.find(({ stop }) => stop === index);
				assert.equal(delay?.days ?? 0, Math.max(0, place.day - reference.day));
			}
		}
	}
});

// The clock stands still, so the counted work alone ends the search. The whole budget: with less, nothing here is well ordered.
const fullBudget = { now: () => 0 };

/** Work in small towns with three priorities, and free days for this part of it. */
const townWork = (seed: number, count: number, part: number): [RouteProblem, RouteDayRules] => {
	const random = seeded(seed * 77 + count);
	const towns = Array.from({ length: Math.ceil(count / 7) }, () => [random() * 6500, random() * 6500]);
	const points = Array.from({ length: count + 1 }, (): [number, number] => { const town = towns[Math.floor(random() * towns.length)]; return [town[0] + random() * 390, town[1] + random() * 390]; });
	const input = problem(points, {}, points.map((_, index) => index ? { serviceSeconds: 1800 * (1 + Math.floor(random() * 3)), priority: 1 + Math.floor(random() * 3) } : {}));
	const work = input.stops.reduce((sum, { serviceSeconds = 0 }) => sum + serviceSeconds, 0);
	return [input, { ...hours({ breakSeconds: 1800 }), each: Array.from({ length: Math.round(work / (8 * HOUR) * part) }, () => ({ start: 7 * HOUR, end: 17 * HOUR, breakSeconds: 1800 })) }];
};

test('prefer: with free days for most of the work, no priority 1 stop is left out for less important ones', () => {
	for (const seed of [2, 4, 6]) {
		const [input, rules] = townWork(seed, 150, 0.9);
		const plan = planRouteDays(input, rules, fullBudget);
		checkRoutePlan(input, rules, plan, `seed ${seed}`);
		const left = [1, 2, 3].map(level => plan.unassigned.filter(({ stop }) => input.stops[stop].priority === level).length);
		assert.ok(left[1] + left[2] > 10, `seed ${seed}: the free days are too few`);
		assert.equal(left[0], 0, `seed ${seed}: left out by level ${left}`);
	}
});

test('prefer: with free days for everybody, days with more important stops come first', () => {
	for (const seed of [1, 2, 3, 4]) {
		const [input, rules] = townWork(seed, 200, 1.5);
		const { days, unassigned } = planRouteDays(input, rules, fullBudget);
		assert.equal(unassigned.length, 0);
		const pull = days.map(({ visits }) => visits.reduce((sum, { stop }) => sum + (stop ? priorityWeight(input.stops[stop].priority!) : 0), 0));
		assert.deepEqual(pull.flatMap((value, day) => day && value > pull[day - 1] * 1.001 ? [day] : []), [], `seed ${seed}: these days come after a less important one`);
	}
});

test('a schedule that fits in one day drives about as far as the same route without days', () => {
	const count = 100;
	const day = { start: 7 * HOUR, end: Infinity, breakSeconds: 0 };
	for (const seed of [3, 5]) {
		const random = seeded(seed * 1000 + count);
		const points = Array.from({ length: count + 1 }, (): [number, number] => [random() * 6500, random() * 6500]);
		const input = problem(points, {}, points.map(() => ({ serviceSeconds: 1800 })));
		const route = orderRoute(input, fullBudget);
		const alone = route.reduce((sum, stop, at) => sum + input.seconds[stop][route[(at + 1) % route.length]], 0);
		// Tiered without `days`, one listed day, and more listed days than the work needs.
		for (const [priorityMode, listed] of [['tiered', 0], ['tiered', 1], ['tiered', 4], ['prefer', 4]] as const) {
			const rules: RouteDayRules = { ...hours(), ...day, ...(listed ? { each: Array.from({ length: listed }, () => day) } : { maxDays: 1, lateAllowed: true }) };
			const { days, unassigned } = planRouteDays({ ...input, priorityMode }, rules, fullBudget);
			assert.deepEqual([days.length, unassigned.length], [1, 0]);
			const longer = driving(days) / alone - 1;
			assert.ok(longer < 0.01, `seed ${seed}, ${priorityMode}, ${listed} listed days: ${(longer * 100).toFixed(1)}% longer`);
		}
	}
});

// The clock of these two tests is the work itself: it moves by one for every look at the hours of a day.
const countedDays = (count: number, hoursOf: (day: number) => { start: number; end: number }) => {
	let looks = 0;
	const each = Array.from({ length: count }, (_, day) => ({ get start() { looks++; return hoursOf(day).start; }, end: hoursOf(day).end, breakSeconds: 0 }));
	return { rules: { ...hours(), each }, looks: () => looks };
};

test('thousands of free days with the same hours are looked at once, not once for every stop', () => {
	const { input } = randomSchedule(3, 120, 4, 0);
	const spent = (count: number) => {
		// Every tenth day is shorter, so there are two kinds of day.
		const { rules, looks } = countedDays(count, day => ({ start: 8 * 3600, end: (day % 10 ? 17 : 13) * 3600 }));
		checkRoutePlan(input, rules, planRouteDays(input, rules, { budgetMs: 0, now: () => 0 }), `${count} days`);
		return looks();
	};
	// 100 days are more than this plan uses, so all that can differ is reading the list.
	assert.ok(spent(20_000) - spent(100) < 3 * 20_000);
});

test('the guard stops a plan with thousands of different days in time', () => {
	const { input } = randomSchedule(3, 200, 4, 0);
	const { rules, looks } = countedDays(5_000, day => ({ start: 6 * 3600 + day, end: 17 * 3600 }));
	const reading = 2 * 5_000;
	assert.throws(() => planRouteDays(input, rules, { budgetMs: 0, now: () => 0, guard: createWorkGuard({ holdMs: 50_000, now: looks }) }), (error: any) => error instanceof WorkGuardError && error.reason === 'time');
	// All stops on all days are a million looks. The guard reads the clock every 1,024 steps.
	assert.ok(looks() < 50_000 + reading + 5 * 1_024, `${looks()} looks`);
});

test('out of time after the first complete plan, the best plan so far is the answer', () => {
	for (const priorityMode of ['tiered', 'prefer', 'strict'] as const) for (const [fixedEnd, seed, fill] of [[false, 5], [true, 6], [false, 5, 'front']] as const) {
		const { input, rules: listed } = randomSchedule(seed, 24, 5, 1 / 3, { priorityMode, fixedEnd });
		const rules = { ...listed, fill };
		const attempt = (last: number) => {
			let steps = 0;
			let ranOut = false;
			const step = () => { if (++steps > last) throw new WorkGuardError('time'); };
			try {
				const plan = planRouteDays(input, rules, { ...steady, budgetMs: 20, guard: { step, allocate: () => {}, resume: () => {} }, ranOut: () => { ranOut = true; } });
				checkRoutePlan(input, rules, plan, `${priorityMode} stopped after ${last} steps`);
				return { steps, ranOut, plan };
			} catch (error) {
				if (!(error instanceof WorkGuardError)) throw error;
				return null;
			}
		};
		const whole = attempt(Infinity)!;
		assert.equal(whole.ranOut, false);
		let [without, first] = [0, whole.steps];
		while (first - without > 1) { const middle = (without + first) >> 1; if (attempt(middle)) first = middle; else without = middle; }
		// Too early there is no plan. From the first one on there always is, and it says that time ran out.
		assert.ok(first > 1 && first < whole.steps - 1, `first plan after ${first} of ${whole.steps} steps`);
		for (let at = 0; at < 12; at++) assert.equal(attempt(first + Math.floor((whole.steps - first) * at / 12))?.ranOut, true);
	}
});

test('200, 350 and 500 stops with three levels and a third of them dated stay inside the time budget', () => {
	// Time this process worked, so other work on the machine does not count.
	const worked = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; };
	for (const count of [200, 350, 500]) {
		const { input, rules } = randomSchedule(7, count, count / 20, 1 / 3);
		const started = worked();
		const plan = planRouteDays(input, rules, { guard: createWorkGuard({ holdMs: SERVER_HOLD_MS, now: worked }) });
		const spent = worked() - started;
		assert.ok(spent < SERVER_HOLD_MS, `${count} stops took ${Math.round(spent)} ms`);
		checkRoutePlan(input, rules, plan, `${count} stops`);
	}
});
