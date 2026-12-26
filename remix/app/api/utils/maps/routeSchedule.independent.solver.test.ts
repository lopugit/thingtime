// Cases for the schedule solver, written from its contract alone. They skip while the module below is absent.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { before, type TestContext } from 'node:test';
import { HOST_RUN_MS, createWorkGuard } from '../../../utils/workGuard';
import { calculateRoute, type RouteWork } from './routeCalculation';
import { collapseGroup, expandInput, expandPlan, expandReferences, expansionBreaks, randomGroupedInput, randomInput, rulesForGroups } from './routeSchedule.independent.fixtures';
import { explainViolations, isDated, solveReferences, verifySchedulePlanIndependently, workingDay, type FreeDay, type ScheduleInput, type SchedulePlan, type ScheduleStop } from './routeSchedule.independent.verifier';

// >>> REPOINT HERE: the module with the optimize operation, called as (ownerId, request) and answering the reply. <<<
const SOLVER: { module: string; name: string } = { module: './mapbox.ts', name: 'mapboxOptimize' };

// Far above the times in docs/maps.md. The server never refuses a plan for its time.
const TIME_BUDGET_MS = 5_000;
// Wall-clock time depends on what else runs: the time is always reported, but only MAPS_TIMING=1 asserts it.
const CHECK_TIMING = process.env.MAPS_TIMING === '1';

let optimize: (ownerId: string, input: object, transport: unknown, reveal?: undefined, signal?: undefined, plan?: unknown) => Promise<SchedulePlan>;
const present = existsSync(new URL(SOLVER.module, import.meta.url));
// Only an absent file skips: a solver that fails to load must fail here.
before(async () => {
	if (!present) return;
	optimize = (await import(SOLVER.module))[SOLVER.name];
	assert.equal(typeof optimize, 'function', `${SOLVER.module} has no ${SOLVER.name}`);
});
const solverTest = (name: string, run: (t: TestContext) => Promise<void>) => test(name, { skip: present ? false : `no solver at ${SOLVER.module} yet` }, run);

const solve = (input: ScheduleInput, plan?: unknown) => optimize('owner-1', { operation: 'optimize', costSource: 'straight', ...input }, async () => assert.fail('no provider call'), undefined, undefined, plan);
// The search also stops at a time limit, which a busy machine can reach, and then two plans of one request can differ.
// The held clock only works in this process, and a route of some size is otherwise planned in a thread.
const holdClock = (t: TestContext) => { t.mock.method(Date, 'now', () => 0); };
const here = async (_owner: string, work: RouteWork) => calculateRoute(work, createWorkGuard({ holdMs: HOST_RUN_MS }));
/** Solves, and holds the answer to every hard constraint and to what the reply promises to add. */
const solved = async (input: ScheduleInput, { tiers = false, label = '', planner = undefined as unknown } = {}) => {
	const plan = await solve(input, planner);
	// The best place of a stop is the one in the plan without `fill`.
	const references = tiers ? await solveReferences({ ...input, ...(input.days ? { days: { ...input.days, fill: undefined } } : {}) }, request => solve(request, planner)) : undefined;
	const found = verifySchedulePlanIndependently(input, plan, { references });
	assert.deepEqual(found, [], explainViolations(found, input, plan, label, references));
	assert.ok(!plan.days?.length || plan.days.at(-1)!.stopIds.length, `${label}: no empty days at the end`);
	plan.days?.forEach((day, index) => {
		const { start, end } = workingDay(input, index)!;
		assert.ok(day.freeMinutes! >= 0 && day.freeMinutes! <= (end - start) / 60, `${label}: day ${index} has ${day.freeMinutes} free minutes`);
	});
	return plan;
};
const refused = (input: ScheduleInput, ...named: RegExp[]) => assert.rejects(solve(input), (error: any) => {
	assert.equal(error.status, 400, error.stack);
	for (const name of named) assert.match(error.message, name);
	return true;
});

const [D1, D2, D3, D4] = ['2027-01-04', '2027-01-05', '2027-01-11', '2027-01-12'];
const home: ScheduleStop = { id: 's0', coordinates: [10, 0] };
/** Stops at the start point: only their hours decide which day takes them. */
const work = (id: string, hours: number, more: Partial<ScheduleStop> = {}): ScheduleStop => ({ id, coordinates: [10, 0], serviceMinutes: hours * 60, ...more });
const tiered = (stops: ScheduleStop[], dates: (string | FreeDay)[], more: Partial<ScheduleInput> = {}): ScheduleInput => ({ stops: [home, ...stops], priorityMode: 'tiered', days: { dayStart: '08:00', dayEnd: '18:00', dates }, ...more });
const jobs = (plan: SchedulePlan) => plan.days!.map(day => day.stopIds.filter(id => id !== 's0').sort());
const left = (plan: SchedulePlan) => plan.unassigned!.map(item => `${item.stopId} ${item.reason}`).sort();

solverTest('contradictory dates and rules name both stops', async () => {
	const pair = (first: Partial<ScheduleStop>, second: Partial<ScheduleStop>) => tiered([work('s1', 1, first), work('s2', 1, second)], [D1, D2, D3], { rules: [{ before: 's1', after: 's2' }] });
	await refused(pair({ dates: [D3] }, { dates: [D1, D2] }), /s1/, /s2/);
	await refused(pair({ earliestDate: D3 }, { latestDate: D2 }), /s1/, /s2/);
	// The same day is enough.
	assert.deepEqual(jobs(await solved(pair({ dates: [D2, D3] }, { dates: [D1, D2] }))), [[], ['s1', 's2']]);
	// No listed day at all is not a contradiction: the stop is left out and takes its follower along.
	assert.deepEqual(left(await solved(pair({ dates: ['2027-02-01'] }, {}))), ['s1 date', 's2 rule']);
	assert.deepEqual(left(await solved(pair({}, { latestDate: '2027-01-01' }))), ['s2 date']);
	assert.deepEqual(left(await solved(pair({}, { dates: [D1], earliestDate: D2 }))), ['s2 date']);
});

solverTest('requests that make no sense are refused with the field or date named', async () => {
	const stops = [work('s1', 1), work('s2', 1)];
	await refused(tiered(stops, [D1, D2, { date: D1 }]), new RegExp(D1));
	await refused(tiered(stops, ['2027-02-30']));
	const mixed = tiered(stops, [D1]);
	await refused({ ...mixed, days: { ...mixed.days, startDate: D1 } });
	await refused({ ...mixed, days: { ...mixed.days, skipWeekdays: [0] } });
	for (const field of [{ dates: [D1] }, { earliestDate: D1 }, { latestDate: D1 }]) {
		const name = new RegExp(Object.keys(field)[0]);
		await refused({ ...tiered([work('s1', 1, field)], []), days: undefined }, name);
		await refused({ ...tiered([work('s1', 1, field)], []), days: { dayEnd: '18:00' } }, name);
		await refused({ ...mixed, stops: [{ ...home, ...field }, ...stops] });
		await refused({ ...mixed, stops: [home, stops[0], { ...stops[1], ...field }], fixedEnd: true });
	}
	for (const priorityMode of ['prefer', 'strict', undefined] as const) await refused({ ...mixed, priorityMode, priorityTolerance: { days: 1 } });
	for (const priorityTolerance of [{ days: -1 }, { days: 0.5 }, { minutes: -1 }]) await refused({ ...mixed, priorityTolerance });
});

solverTest('stops all dated to one day fill it, and the rest say date', async () => {
	const plan = await solved(tiered(Array.from({ length: 6 }, (_, index) => work(`s${index + 1}`, 2, { dates: [D2], priority: 1 + index % 3 })), [D1, D2, D3]), { tiers: true });
	assert.equal(plan.days!.length, 2);
	assert.deepEqual([jobs(plan)[0].length, jobs(plan)[1].length, plan.unassigned!.map(item => item.reason)], [0, 5, ['date']]);
});

solverTest('must-do dates hold in every mode, even when another day is cheaper', async () => {
	for (const priorityMode of ['prefer', 'strict', 'tiered'] as const) {
		const input = tiered([work('s1', 1), work('s2', 1, { dates: [D2] }), work('s3', 1, { earliestDate: D3 })], [D1, D2, D3], { priorityMode });
		assert.deepEqual(jobs(await solved(input)), [['s1'], ['s2'], ['s3']], priorityMode);
	}
});

solverTest('empty free days in the middle stay in place', async () => {
	const plan = await solved(tiered([work('s1', 1, { dates: [D1] }), work('s2', 1, { dates: [D4] })], [D4, D2, D3, D1]));
	assert.deepEqual(jobs(plan), [['s1'], [], [], ['s2']]);
	assert.deepEqual(plan.days!.map(day => [day.index, day.date]), [[0, D1], [1, D2], [2, D3], [3, D4]]);
	assert.deepEqual(plan.days!.slice(1, 3).map(day => day.stopIds), [[], []]);
});

solverTest('a date can have its own hours and no other day changes', async () => {
	const fit = async (own: Partial<FreeDay>) => jobs(await solved(tiered(Array.from({ length: 9 }, (_, index) => work(`s${index + 1}`, 2)), [{ date: D1, ...own }, D2, D3]))).map(day => day.length);
	assert.deepEqual(await fit({}), [5, 4]);
	assert.deepEqual(await fit({ dayEnd: '12:00' }), [2, 5, 2]);
	assert.deepEqual(await fit({ dayStart: '14:00' }), [2, 5, 2]);
	assert.deepEqual(await fit({ maxMinutesPerDay: 240 }), [2, 5, 2]);
	assert.deepEqual(await fit({ breakMinutes: 60 }), [4, 5]);
	// maxDays keeps the first dates.
	const input = tiered(Array.from({ length: 6 }, (_, index) => work(`s${index + 1}`, 5)), [D3, D1, D2]);
	const plan = await solved({ ...input, days: { ...input.days, maxDays: 2 } });
	assert.deepEqual([jobs(plan).map(day => day.length), plan.unassigned!.map(item => item.reason)], [[2, 2], ['max-days', 'max-days']]);
});

solverTest('tolerance in days: 0 keeps higher stops on their best day, 1 lets them slip once', async () => {
	// s3 only fits on the first day, and only without the other two.
	const input = (days: number) => tiered([work('s1', 2, { priority: 2 }), work('s2', 2, { priority: 2 }), work('s3', 8, { priority: 3 })], [{ date: D1, dayEnd: '17:00' }, { date: D2, dayEnd: '13:00' }], { priorityTolerance: { days } });
	const kept = await solved(input(0), { tiers: true });
	assert.deepEqual([jobs(kept), left(kept)], [[['s1', 's2']], ['s3 max-days']]);
	const bumped = await solved(input(1), { tiers: true });
	assert.deepEqual([jobs(bumped), left(bumped)], [[['s3'], ['s1', 's2']], []]);
	assert.deepEqual(bumped.schedule.filter(visit => ['s1', 's2'].includes(visit.id)).map(visit => visit.priorityDelay?.days), [1, 1]);
});

/** s2 is on the way to s1 and closes before anyone could be back from s1. */
const onTheWay = (service: number, priorityTolerance?: ScheduleInput['priorityTolerance']) =>
	tiered([{ id: 's1', coordinates: [10.3, 0], serviceMinutes: 30, priority: 1 }, { id: 's2', coordinates: [10.1, 0], serviceMinutes: service, window: { end: '08:30' } }], [D1], { priorityTolerance });

solverTest('tolerance in minutes: a short stop may come first, a long one may not', async () => {
	const order = async (service: number, tolerance?: ScheduleInput['priorityTolerance']) => solved(onTheWay(service, tolerance), { tiers: true });
	const near = await order(5, { minutes: 10 });
	assert.deepEqual(near.orderedStopIds, ['s0', 's2', 's1']);
	const delay = near.schedule[2].priorityDelay!;
	assert.ok(delay.days === 0 && Math.abs(delay.minutes - 5) <= 0.2, JSON.stringify(delay));
	assert.equal(near.schedule[1].priorityDelay, undefined);
	assert.deepEqual((await order(25)).orderedStopIds, ['s0', 's2', 's1']);
	for (const minutes of [0, 10]) {
		const plan = await order(25, { minutes });
		assert.deepEqual([plan.orderedStopIds, plan.unassigned!.map(item => item.stopId)], [['s0', 's1'], ['s2']]);
	}
	assert.deepEqual((await order(5, { minutes: 0 })).orderedStopIds, ['s0', 's1']);
});

// Windows are soft on one route: a stop that cannot make its window stays and is reported late. That is
// 1.5.0 behaviour, pinned by 'windows are met when feasible, reported late when not, and early arrivals wait'
// in routeOrder.test.ts, and for the reply by 'the schedule, legs, totals and violations follow the constraints'
// in mapbox.test.ts. The byte-for-byte replies in route.test.ts have no late stop, so they do not show it.
// The minutes count from the higher stop's arrival in the reference order.
solverTest('one long route keeps the minutes tolerance too', async () => {
	const route = async (service: number, tolerance: ScheduleInput['priorityTolerance']) => {
		const plan = await solved({ ...onTheWay(service, tolerance), days: undefined, departAt: '08:00' }, { tiers: true });
		return { order: plan.orderedStopIds, late: plan.schedule.filter(visit => visit.lateMinutes! > 0).map(visit => visit.id) };
	};
	// Tolerance in days means nothing on one route.
	for (const days of [undefined, 0, 5]) {
		assert.deepEqual(await route(25, { days, minutes: 10 }), { order: ['s0', 's1', 's2'], late: ['s2'] });
		assert.deepEqual(await route(5, { days, minutes: 10 }), { order: ['s0', 's2', 's1'], late: [] });
	}
	let late = 0;
	for (let seed = 201; seed <= 220; seed++) {
		const input = randomInput(seed, 6 + seed % 10, 8, 45);
		// Dates need days.
		const stops = input.stops.map(stop => ({ ...stop, dates: undefined, earliestDate: undefined, latestDate: undefined }));
		const plan = await solved({ ...input, stops, days: undefined, departAt: '08:00' }, { tiers: true, label: `seed ${seed}: randomInput(${seed}, ${6 + seed % 10}, 8, 45) without days and dates` });
		assert.ok(plan.schedule.every(visit => visit.lateMinutes !== undefined), `seed ${seed}: lateness is reported`);
		late += plan.schedule.filter(visit => visit.lateMinutes! > 0).length;
	}
	assert.ok(late > 0, 'some random route has a late stop');
});

solverTest('a lower stop goes between two higher ones only while they keep their day', async () => {
	const stops: ScheduleStop[] = [{ id: 's1', coordinates: [9.8, 0.1], serviceMinutes: 60, priority: 2 }, { id: 's2', coordinates: [10.2, 0.1], serviceMinutes: 60, priority: 2 }, { id: 's3', coordinates: [10, 0.2], serviceMinutes: 60, priority: 3 }];
	const roomy = await solved(tiered(stops, [D1, D2]), { tiers: true });
	assert.equal(roomy.days!.length, 1);
	assert.equal(roomy.orderedStopIds[2], 's3');
	// The two higher stops need 304 minutes, all three 374.
	const tight = await solved(tiered(stops, [{ date: D1, maxMinutesPerDay: 340 }, D2]), { tiers: true });
	assert.deepEqual(jobs(tight), [['s1', 's2'], ['s3']]);
});

solverTest('three and more levels fill the days one after the other', async () => {
	const three = [work('s1', 5), work('s2', 5, { priority: 3 }), work('s3', 5, { priority: 1 }), work('s4', 5), work('s5', 5, { priority: 1 }), work('s6', 5, { priority: 3 })];
	assert.deepEqual(jobs(await solved(tiered(three, [D1, D2, D3]), { tiers: true })), [['s3', 's5'], ['s2', 's6'], ['s1', 's4']]);
	const six = [4, 2, 6, 1, 5, 3].map(priority => work(`s${priority}`, 10, { priority }));
	const plan = await solved(tiered(six, [D1, D2, D3, D4, '2027-01-20']), { tiers: true });
	assert.deepEqual([jobs(plan).flat(), left(plan)], [['s1', 's2', 's3', 's4', 's5'], ['s6 max-days']]);
});

solverTest('a dated low-level stop keeps its date against an undated level 1 stop', async () => {
	const stops = [work('s1', 6, { priority: 9, dates: [D1] }), work('s2', 6, { priority: 1 })];
	assert.deepEqual(jobs(await solved(tiered(stops, [D1, D2]), { tiers: true })), [['s1'], ['s2']]);
	// Even when level 1 then has no day at all.
	const plan = await solved(tiered(stops, [D1]), { tiers: true });
	assert.deepEqual([jobs(plan), plan.unassigned!.map(item => item.stopId)], [[['s1']], ['s2']]);
	assert.match(plan.unassigned![0].reason, /^(too-long|max-days)$/);
});

solverTest('between two dated stops the higher level gets the room', async () => {
	const plan = await solved(tiered([work('s1', 6, { priority: 9, dates: [D1] }), work('s2', 6, { priority: 1, dates: [D1] })], [D1, D2]), { tiers: true });
	assert.deepEqual([jobs(plan), left(plan)], [[['s2']], ['s1 date']]);
});

solverTest('the same request gives the same plan', async t => {
	holdClock(t);
	for (let seed = 1; seed <= 5; seed++) {
		const input = randomInput(seed, 30, 6);
		assert.deepEqual(await solve(structuredClone(input), here), await solve(input, here), `seed ${seed}`);
	}
});

solverTest('random requests keep every hard constraint', async () => {
	for (let seed = 1; seed <= 40; seed++) await solved(randomInput(seed, 4 + seed % 22, 2 + seed % 6), { label: `seed ${seed}: randomInput(${seed}, ${4 + seed % 22}, ${2 + seed % 6})` });
});

solverTest('days that stay: a line away from the start, the last day back, and the start point again after that', async () => {
	// About 39 minutes between two stops; two hours of work at each.
	const line = (count: number) => Array.from({ length: count }, (_, at): ScheduleStop => ({ id: `s${at + 1}`, coordinates: [10 + (at + 1) * 0.18, 0], serviceMinutes: 120 }));
	const minutes = (plan: SchedulePlan) => plan.legs!.reduce((sum, leg) => sum + leg.travelMinutes, 0);
	const two = [{ start: '07:00', end: '12:00' }, { start: '14:00', end: '19:00' }];
	for (const hours of [{ dayStart: '08:00', dayEnd: '18:00' }, { windows: two, breakMinutes: 60 }]) for (const fill of ['driving', 'front'] as const) for (const [count, used] of [[6, 2], [9, 3]]) {
		const ask = (more: object): ScheduleInput => ({ stops: [home, ...line(count)], days: { ...hours, fill, returnToStart: false, dates: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-11'], ...more } });
		const label = `${count} stops, ${fill}, ${JSON.stringify(hours)}`;
		const [plain, on] = [await solved(ask({}), { label }), await solved(ask({ continueFromLastStop: true }), { label })];
		assert.deepEqual([on.days!.length, on.unassigned], [used, []], label);
		assert.ok(minutes(on) * 1.5 < minutes(plain), `${label}: ${minutes(on)} minutes, ${minutes(plain)} from the start point`);
		// The first day ends far out, and the next one goes on from there.
		assert.deepEqual([on.days![1].from, on.days![0].stopIds.at(-1)], ['s3', 's3'], label);
	}
	// A trip of three days and then one of its own: day 2 is not listed, so it drives back.
	const around = Array.from({ length: 14 }, (_, at): ScheduleStop => ({ id: `s${at + 1}`, coordinates: [10 + Math.cos(at) * 0.5, Math.sin(at) * 0.5], serviceMinutes: 120 }));
	const trip = await solved({ stops: [home, ...around], days: { dayStart: '08:00', dayEnd: '18:00', dates: [D1, D2, '2027-01-06', D3, D4, '2027-01-13'], continueFromLastStop: [0, 1] } });
	assert.deepEqual(trip.unassigned, []);
	assert.ok(trip.days!.length >= 4);
	assert.deepEqual(trip.days!.slice(0, 4).map((day, at) => [day.from, trip.legs!.some(leg => leg.day === at && leg.to === 's0')]), [[undefined, false], [trip.days![0].stopIds.at(-1), false], [trip.days![1].stopIds.at(-1), true], [undefined, true]]);
	// The second day has no stops. Listed, the trip goes on from s1; otherwise somebody drives home on it.
	for (const [continueFromLastStop, from, until] of [[[0, 1], 's1', '08:00'], [[0], undefined, '10:10']] as const) {
		const plan = await solved({ stops: [home, { id: 's1', coordinates: [10.6, 0], serviceMinutes: 60, dates: [D1] }, { id: 's2', coordinates: [10.7, 0], serviceMinutes: 60, dates: [D3] }], days: { dayStart: '08:00', dayEnd: '18:00', dates: [D1, D2, D3], continueFromLastStop: [...continueFromLastStop] } });
		assert.deepEqual(plan.days!.map(day => [day.from, day.stopIds.length]), [[undefined, 2], ['s1', 0], [from, 1]]);
		assert.equal(plan.days![1].end, until);
	}
});

solverTest('days that stay keep every hard constraint on random requests', async t => {
	holdClock(t);
	let passed = 0;
	for (let seed = 1; seed <= 30; seed++) {
		const input = randomInput(seed, 4 + seed % 22, 2 + seed % 6);
		// Some have half an hour on every other day: often too short for the drive home, and day 1 is not listed.
		if (seed % 6 === 3) input.days!.dates = input.days!.dates!.map((entry, at) => at % 2 ? { date: typeof entry === 'string' ? entry : entry.date, dayEnd: '08:30', breakMinutes: 0 } : entry);
		const days = { ...input.days!, continueFromLastStop: seed % 3 ? true : [0, 2, 3, 40], ...(seed % 2 ? { fill: 'front' as const } : {}), ...(seed % 5 ? {} : { returnToStart: false }), ...(seed % 4 ? {} : { dayStart: undefined, dayEnd: undefined, windows: [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '18:00' }], dates: input.days!.dates!.map(entry => typeof entry === 'string' ? entry : entry.date) }) };
		// Further apart than in the other tests, so it matters where a day starts.
		const stops = input.stops.map(stop => ({ ...stop, coordinates: [10 + (stop.coordinates[0] - 10) * 3, stop.coordinates[1] * 3] as [number, number] }));
		const priorityMode = (['tiered', 'prefer', 'tiered'] as const)[seed % 3];
		const plan = await solved({ ...input, stops, priorityMode, priorityTolerance: priorityMode === 'tiered' ? input.priorityTolerance : undefined, days }, { tiers: priorityMode === 'tiered', label: `seed ${seed}`, planner: here });
		if (seed % 6 === 3) passed += plan.days!.filter((day, at) => at === 1 && !day.stopIds.length && day.from && plan.days![at + 1]?.from === day.from).length;
	}
	assert.ok(passed > 0, `${passed} days are too short for the drive home`);
});

solverTest('random requests protect each level from the ones below', async () => {
	for (let seed = 101; seed <= 115; seed++) await solved(randomInput(seed, 6 + seed % 10, 8, 45), { tiers: true, label: `seed ${seed}: randomInput(${seed}, ${6 + seed % 10}, 8, 45)` });
});

solverTest('groups expand into plans that keep every member\'s own constraints', async () => {
	for (let seed = 1; seed <= 20; seed++) {
		const { input, groups, rules } = randomGroupedInput(seed, 8 + seed % 12, 8);
		const label = `seed ${seed}: randomGroupedInput(${seed}, ${8 + seed % 12}, 8)`;
		const plan = await solved(input, { label });
		const references = expandReferences(await solveReferences(input, solve), groups);
		const [whole, opened] = [expandInput(input, groups, rules), expandPlan(plan, groups)];
		const found = verifySchedulePlanIndependently(whole, opened, { references });
		assert.deepEqual(found.map(item => `${item.stopId} ${item.constraint}`).sort(), groups.flatMap(group => expansionBreaks(plan, group)).sort(), explainViolations(found, whole, opened, label, references));
	}
});

solverTest('an outside stop that belongs between two members of one group is refused', async () => {
	const rules = [{ before: 's1', after: 's3' }, { before: 's3', after: 's2' }];
	const collapsed = collapseGroup([work('s1', 1), work('s2', 1)], rules);
	assert.ok(collapsed.ok);
	await refused(tiered([collapsed.stop, work('s3', 1)], [D1], { rules: rulesForGroups(rules, [{ id: collapsed.stop.id, members: collapsed.members }]) }), /group-s1/);
});

solverTest('hundreds of stops finish in time', async t => {
	for (const count of [200, 350, 500]) {
		const input = randomInput(count, count, 10, 20);
		assert.ok(input.stops.filter(isDated).length > count / 5);
		const began = performance.now();
		const plan = await solve(input);
		const took = performance.now() - began;
		t.diagnostic(`${count} stops took ${Math.round(took)} ms`);
		const found = verifySchedulePlanIndependently(input, plan);
		assert.deepEqual(found, [], explainViolations(found, input, plan, `${count} stops`));
		if (CHECK_TIMING) assert.ok(took < TIME_BUDGET_MS, `${count} stops took ${Math.round(took)} ms (depends on what else runs)`);
	}
});
