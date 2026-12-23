import assert from 'node:assert/strict';
import test from 'node:test';
import { findRouteConflict, orderRoute, ROUTE_ORDER_BUDGET_MS, scheduleRoute, type RouteProblem, type RouteStop } from './routeOrder';
import { SERVER_HOLD_MS, WorkGuardError, createWorkGuard } from '../../../utils/workGuard';

const HOUR = 3600;
// Stops the clock, so only the counted work limit applies and a busy machine cannot change results.
const steady = { now: () => 0 };
const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const problem = (points: [number, number][], options: Partial<RouteProblem> = {}, stops: Partial<RouteStop>[] = []): RouteProblem => {
	const seconds = points.map(a => points.map(b => Math.hypot(a[0] - b[0], a[1] - b[1])));
	return {
		seconds, meters: seconds.map(row => row.map(value => value * 10)), stops: points.map((_, location) => ({ location, ...stops[location] })),
		rules: [], fixedStart: true, fixedEnd: false, roundtrip: false, departAt: 8 * HOUR, priorityMode: 'prefer', ...options
	};
};
const scatter = (count: number, random: () => number, size = 3000) => Array.from({ length: count }, (): [number, number] => [random() * size, random() * size]);
const travel = (input: RouteProblem, order: number[]) => {
	const schedule = scheduleRoute(input, order);
	return schedule.visits.reduce((sum, visit) => sum + visit.travel, schedule.returnLeg?.travel ?? 0);
};
const complete = (order: number[], count: number) => assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: count }, (_, index) => index));
const permutations = (items: number[]): number[][] => items.length < 2 ? [items] : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(rest => [item, ...rest]));

test('precedence holds on random instances, in every end/roundtrip shape and both priority modes', () => {
	for (let seed = 1; seed <= 60; seed++) {
		const random = seeded(seed);
		const count = 4 + Math.floor(random() * 22);
		const shape = { fixedStart: seed % 2 === 0, fixedEnd: seed % 3 === 0, roundtrip: seed % 5 < 2, priorityMode: seed % 4 ? 'prefer' as const : 'strict' as const };
		const stops = Array.from({ length: count }, (): Partial<RouteStop> => ({
			...(random() < 0.3 ? { priority: 1 + Math.floor(random() * 3) } : {}),
			...(random() < 0.3 ? { windowEnd: 8 * HOUR + random() * 3 * HOUR } : {}), serviceSeconds: random() * 600
		}));
		// Rules drawn along a hidden order are acyclic; keep those that are satisfiable.
		const hidden = Array.from({ length: count }, (_, index) => index).sort(() => random() - 0.5);
		const rules: [number, number][] = [];
		for (let k = 0; k < count; k++) {
			const a = Math.floor(random() * (count - 1));
			const rule: [number, number] = [hidden[a], hidden[a + 1 + Math.floor(random() * (count - 1 - a))]];
			if (!findRouteConflict({ stops: stops as RouteStop[], rules: [...rules, rule], ...shape })) rules.push(rule);
		}
		const input = problem(scatter(count, random), { ...shape, rules }, stops);
		const order = orderRoute(input, { budgetMs: 100 });
		complete(order, count);
		if (shape.fixedStart) assert.equal(order[0], 0);
		if (shape.fixedEnd) assert.equal(order[count - 1], count - 1);
		for (const [first, second] of rules) assert.ok(order.indexOf(first) < order.indexOf(second), `seed ${seed}: ${first} before ${second}`);
		if (shape.priorityMode === 'strict') {
			const tiers = order.slice(shape.fixedStart ? 1 : 0, shape.fixedEnd ? -1 : undefined).map(index => stops[index].priority ?? 99);
			assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
		}
	}
});

test('strict tiers order every priority level, then unprioritised stops, inside the fixed ends', () => {
	const order = orderRoute(problem([[0, 0], [1, 0], [50, 0], [2, 0], [90, 0], [3, 0]], { priorityMode: 'strict', fixedEnd: true }, [{ priority: 9 }, {}, { priority: 1 }, { priority: 2 }, { priority: 1 }, { priority: 1 }]));
	assert.equal(order[0], 0);
	assert.equal(order[5], 5);
	assert.deepEqual(order.slice(1, 3).sort(), [2, 4]);
	assert.deepEqual(order.slice(3, 5), [3, 1]);
});

test('prefer mode pulls a far priority stop earlier than the plain tour does', () => {
	const points: [number, number][] = [[0, 0], [300, 0], [600, 0], [900, 0], [1200, 0], [1500, 0]];
	const plain = orderRoute(problem(points));
	const pulled = orderRoute(problem(points, {}, [{}, {}, {}, {}, {}, { priority: 1 }].map(stop => ({ ...stop, serviceSeconds: 1200 }))));
	assert.deepEqual(plain, [0, 1, 2, 3, 4, 5]);
	assert.ok(pulled.indexOf(5) < plain.indexOf(5), pulled.join());
	complete(pulled, 6);
});

test('windows are met when feasible, reported late when not, and early arrivals wait', () => {
	const points: [number, number][] = [[0, 0], [600, 0], [1200, 0], [1800, 0]];
	const far = problem(points, {}, [{}, {}, {}, { windowEnd: 8 * HOUR + 1800 }]);
	const met = scheduleRoute(far, orderRoute(far));
	assert.ok(met.visits.every(visit => visit.late === 0));
	const both = problem(points, {}, [{}, { windowStart: 9 * HOUR }, {}, { windowEnd: 8 * HOUR + 1800 }]);
	const waited = scheduleRoute(both, orderRoute(both));
	assert.ok(waited.visits.every(visit => visit.late === 0 && visit.start >= (both.stops[visit.stop].windowStart ?? 0)));
	const impossible = problem(points, {}, [{}, {}, {}, { windowEnd: 8 * HOUR + 900 }]);
	const late = scheduleRoute(impossible, orderRoute(impossible)).visits.find(visit => visit.stop === 3)!;
	assert.equal(late.late, 900);
});

test('feasible windows are met on random instances', () => {
	for (let seed = 1; seed <= 25; seed++) {
		const random = seeded(seed + 500);
		const points = scatter(14, random);
		// Build windows around a known tour, so a zero-lateness order exists.
		const tour = scheduleRoute(problem(points, {}, points.map(() => ({ serviceSeconds: 300 }))), points.map((_, index) => index));
		const input = problem(points, {}, tour.visits.map(visit => ({ serviceSeconds: 300, windowStart: visit.arrive - 1200, windowEnd: visit.arrive + 1200 })));
		assert.ok(scheduleRoute(input, orderRoute(input, steady)).visits.every(visit => visit.late === 0), `seed ${seed}`);
	}
});

test('service, buffer and waiting accumulate through the schedule and the return leg', () => {
	const input = problem([[0, 0], [600, 0], [1200, 0]], { roundtrip: true }, [{ serviceSeconds: 60 }, { serviceSeconds: 300, bufferSeconds: 120, windowStart: 9 * HOUR }, { bufferSeconds: 30 }]);
	const { visits, returnLeg, finish } = scheduleRoute(input, [0, 1, 2]);
	assert.deepEqual(visits.map(visit => [visit.arrive - 8 * HOUR, visit.start - 8 * HOUR, visit.depart - 8 * HOUR, visit.wait]), [[0, 0, 60, 0], [660, 3600, 4020, 2940], [4620, 4620, 4650, 0]]);
	assert.deepEqual(returnLeg, { travel: 1200, meters: 12000 });
	assert.equal(finish, 8 * HOUR + 5850);
});

test('conflicts name the exact stops', () => {
	const base = { stops: [0, 1, 2, 3, 4].map(location => ({ location })) as RouteStop[], fixedStart: true, fixedEnd: true, priorityMode: 'prefer' as const };
	const cycle = findRouteConflict({ ...base, rules: [[1, 2], [2, 3], [3, 1], [3, 4]] })!;
	assert.equal(cycle.kind, 'cycle');
	assert.deepEqual([...cycle.stops].sort(), [1, 2, 3]);
	for (let k = 0; k < 3; k++) assert.equal(cycle.stops[(k + 1) % 3], cycle.stops[k] % 3 + 1, 'listed in rule order');
	assert.deepEqual(findRouteConflict({ ...base, rules: [[2, 2]] }), { kind: 'cycle', stops: [2] });
	assert.deepEqual(findRouteConflict({ ...base, rules: [[2, 0]] }), { kind: 'fixed-start', stops: [2, 0] });
	assert.deepEqual(findRouteConflict({ ...base, rules: [[4, 2]] }), { kind: 'fixed-end', stops: [4, 2] });
	const tiered = base.stops.map((stop, index) => index === 3 ? { ...stop, priority: 1 } : stop);
	assert.deepEqual(findRouteConflict({ ...base, stops: tiered, priorityMode: 'strict', rules: [[2, 3]] }), { kind: 'priority', stops: [2, 3] });
	assert.equal(findRouteConflict({ ...base, stops: tiered, rules: [[2, 3], [0, 1], [1, 4]] }), null);
});

test('stops at one address share a location and stay together', () => {
	const input = problem([[0, 0], [500, 0], [1000, 0]]);
	input.stops = [0, 2, 1, 2, 1, 2].map(location => ({ location }));
	const order = orderRoute(input);
	complete(order, 6);
	assert.deepEqual(order.map(index => input.stops[index].location), [0, 1, 1, 2, 2, 2]);
});

test('small tours stay within 5% of the brute-force optimum, including one-way costs', () => {
	for (let seed = 1; seed <= 60; seed++) {
		const random = seeded(seed + 100);
		const count = 4 + seed % 5;
		const input = problem(scatter(count, random), { roundtrip: seed % 2 === 0, fixedEnd: seed % 3 === 0 });
		if (seed % 4 === 0) input.seconds = input.seconds.map(row => row.map(value => value * (1 + random())));
		const middle = Array.from({ length: count - (input.fixedEnd ? 2 : 1) }, (_, index) => index + 1);
		const optimum = Math.min(...permutations(middle).map(rest => travel(input, [0, ...rest, ...(input.fixedEnd ? [count - 1] : [])])));
		const order = orderRoute(input, steady);
		assert.ok(travel(input, order) <= optimum * 1.05 + 1e-6, `seed ${seed}`);
		assert.deepEqual(orderRoute(input, steady), order);
	}
});

test('60 stops never do worse than nearest neighbour', () => {
	for (let seed = 1; seed <= 6; seed++) {
		const input = problem(scatter(60, seeded(seed + 900)), { roundtrip: seed % 2 === 0 });
		const nearest = [0];
		while (nearest.length < 60) {
			const row = input.seconds[nearest[nearest.length - 1]];
			nearest.push(input.stops.map((_, index) => index).filter(index => !nearest.includes(index)).reduce((a, b) => row[b] < row[a] ? b : a));
		}
		const ours = travel(input, orderRoute(input, { budgetMs: 300 }));
		assert.ok(ours <= travel(input, nearest) + 1e-6);
	}
});

test('300 fully constrained stops are all placed inside the time budget', () => {
	assert.ok(ROUTE_ORDER_BUDGET_MS < SERVER_HOLD_MS);
	const random = seeded(77);
	const stops = Array.from({ length: 300 }, (_, index): Partial<RouteStop> => ({ serviceSeconds: 120, ...(index % 7 ? {} : { windowEnd: (9 + random() * 8) * HOUR }), ...(index % 11 ? {} : { priority: 1 + index % 3 }) }));
	const input = problem(scatter(300, random, 5000), { roundtrip: true, rules: Array.from({ length: 40 }, (_, k): [number, number] => [k * 3 + 1, k * 3 + 2]) }, stops);
	const started = process.cpuUsage();
	const order = orderRoute(input);
	const elapsed = process.cpuUsage(started).user / 1000;
	complete(order, 300);
	for (const [first, second] of input.rules) assert.ok(order.indexOf(first) < order.indexOf(second));
	assert.ok(elapsed < ROUTE_ORDER_BUDGET_MS + 500, `took ${elapsed} ms of CPU`);
});

test('a spent budget still places every stop', () => {
	const order = orderRoute(problem(scatter(300, seeded(5))), { budgetMs: 0 });
	complete(order, 300);
});

test('the work guard changes no order, and stops a first placement that holds the server', () => {
	const input = problem(scatter(80, seeded(9)), { roundtrip: true }, Array.from({ length: 80 }, (_, index) => index % 9 ? {} : { windowEnd: 10 * HOUR }));
	assert.deepEqual(orderRoute(input, { ...steady, guard: createWorkGuard({ holdMs: SERVER_HOLD_MS, now: () => 0 }) }), orderRoute(input, steady));
	let clock = 0;
	assert.throws(() => orderRoute(input, { ...steady, guard: createWorkGuard({ holdMs: SERVER_HOLD_MS, now: () => clock += SERVER_HOLD_MS + 1 }) }), WorkGuardError);
});

test('stops at one address keep the input order unless a window, a priority or strict tiers need otherwise', () => {
	const at = (stops: Partial<RouteStop>[], options: Partial<RouteProblem> = {}) => orderRoute(problem([[0, 0], ...stops.map((): [number, number] => [100, 0])], options, [{}, ...stops.map(stop => ({ serviceSeconds: 600, ...stop, location: 1 }))]), steady);
	const plain = [{}, {}, {}, {}];
	assert.deepEqual(at(plain), [0, 1, 2, 3, 4]);
	assert.deepEqual(at(plain, { rules: [[4, 1]] }).filter(index => index === 2 || index === 3), [2, 3]);
	// Only the stop that would be late moves; the others stay as they were.
	assert.deepEqual(at([{}, {}, {}, { windowEnd: 8 * HOUR + 200 }]), [0, 4, 1, 2, 3]);
	assert.deepEqual(at([{}, {}, {}, { priority: 1 }]), [0, 4, 1, 2, 3]);
	assert.deepEqual(at([{}, {}, { priority: 1 }, { priority: 1 }], { priorityMode: 'strict' }), [0, 3, 4, 1, 2]);
	// Waiting for the first stop to open would finish later, so the others go first.
	assert.deepEqual(at([{ windowStart: 9 * HOUR }, {}, {}, {}]), [0, 2, 3, 4, 1]);
});

test('an input order that is already as good is returned unchanged', () => {
	for (let seed = 1; seed <= 20; seed++) {
		const input = problem(scatter(25, seeded(seed)), { fixedStart: false, roundtrip: seed % 2 === 0 });
		const order = orderRoute(input, steady);
		assert.deepEqual(orderRoute(input, { ...steady, inputOrder: order }), order);
		// The same loop driven backwards costs the same, so it is kept too.
		if (input.roundtrip) assert.deepEqual(orderRoute(input, { ...steady, inputOrder: [...order].reverse() }), [...order].reverse());
	}
});

test('out of time after the first complete order, the best order so far is the answer', () => {
	// Thirty stops at five addresses, some with a window, so there are two starting orders and much to put in input order.
	const count = 30;
	const input: RouteProblem = {
		seconds: Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) => Math.abs(a - b) * 100)), meters: Array.from({ length: 5 }, () => new Array(5).fill(1)),
		stops: Array.from({ length: count }, (_, index) => ({ location: index * 7 % 5, serviceSeconds: 60, ...(index % 6 === 5 ? { windowEnd: 8 * 3600 + 900 } : {}) })),
		rules: [], fixedStart: true, fixedEnd: false, roundtrip: true, departAt: 8 * 3600, priorityMode: 'prefer'
	};
	const attempt = (last: number) => {
		let steps = 0;
		let ranOut = false;
		const step = () => { if (++steps > last) throw new WorkGuardError('time'); };
		try { return { order: orderRoute(input, { budgetMs: 5, now: () => 0, inputOrder: input.stops.map((_, index) => index ? count - index : 0), guard: { step, allocate: () => {}, resume: () => {} }, ranOut: () => { ranOut = true; } }), steps, ranOut }; }
		catch (error) { if (error instanceof WorkGuardError) return null; throw error; }
	};
	const whole = attempt(Infinity)!;
	const outcomes = Array.from({ length: whole.steps }, (_, last) => attempt(last));
	const first = outcomes.findIndex(Boolean);
	assert.ok(first > 0 && first < whole.steps / 2 + 1, `first order after ${first} of ${whole.steps} steps`);
	for (const outcome of outcomes.slice(first)) {
		assert.equal(outcome?.ranOut, true);
		assert.deepEqual(outcome.order.slice().sort((a, b) => a - b), input.stops.map((_, index) => index));
	}
});
