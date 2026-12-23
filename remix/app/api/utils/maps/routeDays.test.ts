import assert from 'node:assert/strict';
import test from 'node:test';
import { planRouteDays, type RouteDay, type RouteDayPlan, type RouteDayRules } from './routeDays';
import { findRouteConflict, orderRoute, type RouteProblem, type RouteStop } from './routeOrder';
import { SERVER_HOLD_MS, WorkGuardError, createWorkGuard } from '../../../utils/workGuard';

const HOUR = 3600;
// Stops the clock, so only the counted work limit applies and a busy machine cannot change results.
const steady = { now: () => 0, budgetMs: 200 };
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

/** Everything a plan promises, whatever the search did. */
const check = (input: RouteProblem, rules: RouteDayRules, plan: RouteDayPlan, label = '') => {
	const order = plan.days.flatMap(ids);
	assert.deepEqual([...order, ...plan.unassigned.map(item => item.stop)].sort((a, b) => a - b), input.stops.map((_, index) => index), `${label}: every stop once`);
	assert.ok(plan.days.length <= rules.maxDays);
	for (const day of plan.days) {
		let clock = rules.start;
		let at = input.stops[day.from ?? day.visits[0].stop].location;
		let rested = 0;
		const rest = () => { if (day.breakStart !== undefined && !rested && Math.abs(day.breakStart - clock) < 1e-6) { rested = rules.breakSeconds; clock += rested; } };
		for (const visit of day.visits) {
			const stop = input.stops[visit.stop];
			assert.ok(Math.abs(visit.arrive - clock - input.seconds[at][stop.location]) < 1e-6, `${label}: times follow the travel table`);
			assert.ok(visit.arrive <= (stop.windowEnd ?? Infinity) + 1e-6 && visit.start >= (stop.windowStart ?? 0), `${label}: window`);
			clock = visit.depart;
			at = stop.location;
			rest();
		}
		assert.equal(rested, rules.breakSeconds, `${label}: break`);
		if (rules.returnToStart) clock += day.returnLeg!.travel;
		assert.ok(Math.abs(day.finish - clock) < 1e-6 && clock <= rules.end + 1e-6, `${label}: inside the hours`);
	}
	const placed = new Set(order);
	for (const [first, second] of input.rules) if (placed.has(second)) assert.ok(placed.has(first) && order.indexOf(first) < order.indexOf(second), `${label}: ${first} before ${second}`);
	const last = input.stops.length - 1;
	if (input.fixedEnd && placed.has(last)) assert.equal(order.at(-1), last, `${label}: fixed end`);
	if (input.priorityMode === 'strict') {
		const tiers = order.filter(index => index !== order[0] && !(input.fixedEnd && index === last)).map(index => input.stops[index].priority ?? 99);
		assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), `${label}: strict`);
		for (const { stop, reason } of plan.unassigned) if (reason === 'max-days' && !(input.fixedEnd && stop === last)) assert.ok((tiers.at(-1) ?? 0) <= (input.stops[stop].priority ?? 99), `${label}: nothing less important placed`);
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
			check(input, rules, plan, `seed ${seed}`);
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
		check(input, days, plan, `seed ${seed}`);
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
	assert.deepEqual(planRouteDays(none, hours(), steady), { days: [], unassigned: [{ stop: 0, reason: 'too-long' }, { stop: 1, reason: 'too-long' }] });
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
	check(input, hours(), planRouteDays(input, hours(), { ...steady, budgetMs: 0 }), 'spent budget');
});

test('a free start is chosen with the windows in mind', () => {
	const at = (stops: Partial<RouteStop>[], maxDays = Infinity) => planRouteDays(problem(stops.map(() => [0, 0]), { fixedStart: false }, stops.map(stop => ({ serviceSeconds: HOUR, ...stop }))), hours({ maxDays }), steady);
	const late = { windowStart: 15 * HOUR, windowEnd: 16 * HOUR };
	const pair = at([late, { windowStart: 7 * HOUR, windowEnd: 9 * HOUR }]);
	assert.deepEqual(pair.days.map(ids), [[1, 0]]);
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
