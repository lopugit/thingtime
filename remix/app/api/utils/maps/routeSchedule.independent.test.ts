// The independent verifier has to be right before it may judge the solver: a valid plan passes,
// and one broken promise gives exactly that violation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { collapseGroup, expandInput, expandPlan, expandReferences, expansionBreaks, naivePlan, randomGroupedInput, randomInput, rulesForGroups } from './routeSchedule.independent.fixtures';
import { explainViolations, referenceInputs, solveReferences, straightSeconds, toClock, verifySchedulePlanIndependently, workingDay, type FreeDay, type References, type ScheduleInput, type SchedulePlan, type ScheduleStop } from './routeSchedule.independent.verifier';

// One grid step is one minute, so the times below can be checked by hand.
const travel = (from: number[], to: number[]) => (Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1])) * 60;
const second: FreeDay = { date: '2027-01-05', dayStart: '09:00', dayEnd: '14:00', breakMinutes: 30 };
const request = (): ScheduleInput => ({
	stops: [
		{ id: 's0', coordinates: [0, 0] },
		{ id: 's1', coordinates: [10, 0], serviceMinutes: 60, priority: 1 },
		{ id: 's2', coordinates: [20, 0], serviceMinutes: 50, bufferMinutes: 10, priority: 2, window: { start: '09:00', end: '12:00' } },
		{ id: 's3', coordinates: [0, 30], serviceMinutes: 120, earliestDate: '2027-01-05', latestDate: '2027-01-08' },
		{ id: 's4', coordinates: [0, 10], serviceMinutes: 30, dates: ['2027-01-09'] },
		{ id: 's5', coordinates: [0, 10], serviceMinutes: 30, dates: ['2027-02-01'] }
	],
	rules: [{ before: 's1', after: 's2' }], priorityMode: 'tiered',
	// Out of order on purpose: day `i` is the i-th date in time.
	days: { dayStart: '08:00', dayEnd: '12:00', dates: ['2027-01-09', '2027-01-04', second, '2027-01-08'] }
});
const reply = () => ({
	orderedStopIds: ['s0', 's1', 's2', 's3', 's4'],
	schedule: [
		{ id: 's0', day: 0, date: '2027-01-04', arrive: '08:00', start: '08:00', depart: '08:00' },
		{ id: 's1', day: 0, date: '2027-01-04', arrive: '08:10', start: '08:10', depart: '09:10' },
		{ id: 's2', day: 0, date: '2027-01-04', arrive: '09:20', start: '09:20', depart: '10:20' },
		{ id: 's3', day: 1, date: '2027-01-05', arrive: '09:30', start: '09:30', depart: '11:30' },
		{ id: 's4', day: 3, date: '2027-01-09', arrive: '08:10', start: '08:10', depart: '08:40' }
	],
	days: [
		{ index: 0, date: '2027-01-04', stopIds: ['s0', 's1', 's2'], start: '08:00', end: '10:40' },
		{ index: 1, date: '2027-01-05', stopIds: ['s3'], start: '09:00', end: '12:30', break: { start: '11:30', end: '12:00' } },
		{ index: 2, date: '2027-01-08', stopIds: [] as string[], start: '08:00', end: '08:00' },
		{ index: 3, date: '2027-01-09', stopIds: ['s4'], start: '08:00', end: '08:50' }
	] as NonNullable<SchedulePlan['days']>,
	unassigned: [{ stopId: 's5', reason: 'date' }]
});
const broken = (change: (input: ReturnType<typeof request>, plan: ReturnType<typeof reply>) => void) => {
	const [input, plan] = [request(), reply()];
	change(input, plan);
	return verifySchedulePlanIndependently(input, plan, { travel });
};

test('a valid plan has no violations', () => {
	assert.deepEqual(broken(() => {}), []);
	// The break may also fall between two visits.
	assert.deepEqual(broken((input, plan) => {
		input.days!.breakMinutes = 15;
		Object.assign(plan.schedule[2], { arrive: '09:35', start: '09:35', depart: '10:35' });
		Object.assign(plan.days[0], { end: '10:55', break: { start: '09:10', end: '09:25' } });
		Object.assign(plan.days[3], { end: '09:05', break: { start: '08:40', end: '08:55' } });
	}), []);
	// Early at a window: the visit waits.
	assert.deepEqual(broken((input, plan) => {
		input.stops[2].window = { start: '09:30' };
		Object.assign(plan.schedule[2], { start: '09:30', depart: '10:30' });
		plan.days[0].end = '10:50';
	}), []);
	// Without days it is one long run, where a window may be missed.
	const { days: _, ...input } = request();
	input.stops = input.stops.slice(0, 3);
	input.stops[2].window = { end: '09:00' };
	assert.deepEqual(verifySchedulePlanIndependently(input, { orderedStopIds: ['s0', 's1', 's2'], schedule: reply().schedule.slice(0, 3).map(({ day, date, ...visit }) => visit) }, { travel }), []);
});

test('days that stay: the next day starts at the last stop, and only the last day with visits drives back', () => {
	const input = (): ScheduleInput => ({
		stops: [{ id: 's0', coordinates: [0, 0] }, { id: 's1', coordinates: [60, 0], serviceMinutes: 60 }, { id: 's2', coordinates: [90, 0], serviceMinutes: 60 }],
		days: { windows: [{ start: '08:00', end: '10:00' }, { start: '14:00', end: '17:00' }], breakMinutes: 30, dates: ['2027-01-04', '2027-01-05'], continueFromLastStop: [0, 1] }
	});
	const plan = () => ({
		orderedStopIds: ['s0', 's1', 's2'],
		schedule: [
			{ id: 's0', day: 0, date: '2027-01-04', arrive: '08:00', start: '08:00', depart: '08:00' },
			{ id: 's1', day: 0, date: '2027-01-04', arrive: '09:00', start: '09:00', depart: '10:00' },
			{ id: 's2', day: 1, date: '2027-01-05', arrive: '08:30', start: '08:30', depart: '09:30' }
		],
		legs: [{ from: 's0', to: 's1', day: 0, travelMinutes: 60 }, { from: 's1', to: 's2', day: 1, travelMinutes: 30 }, { from: 's2', to: 's0', day: 1, travelMinutes: 90 }],
		days: [
			{ index: 0, date: '2027-01-04', stopIds: ['s0', 's1'], start: '08:00', end: '10:00' },
			{ index: 1, date: '2027-01-05', from: 's1' as string | undefined, stopIds: ['s2'], start: '08:00', end: '15:30' }
		]
	});
	const check = (change: (request: ScheduleInput, reply: ReturnType<typeof plan>) => void) => {
		const [request, answer] = [input(), plan()];
		change(request, answer);
		return verifySchedulePlanIndependently(request, answer, { travel }).map(({ stopId, constraint }) => `${stopId} ${constraint}`);
	};
	assert.deepEqual(check(() => {}), []);
	assert.deepEqual(check((_, reply) => { delete reply.days[1].from; }), ['s1 start-point']);
	assert.deepEqual(check((_, reply) => { reply.legs.splice(1, 0, { from: 's1', to: 's0', day: 0, travelMinutes: 60 }); }), ['s0 start-point']);
	assert.deepEqual(check((_, reply) => { reply.legs.pop(); }), ['s1 start-point']);
	// Not listed: day 0 has to drive back, and day 1 starts at the start point again.
	assert.ok(check(request => { request.days!.continueFromLastStop = [1]; }).includes('s0 start-point'));
	// A day that may not go on past its first window.
	assert.ok(check(request => { request.days!.windows = [{ start: '08:00', end: '10:00' }]; }).includes('s2 hours'));
});

test('one broken promise gives exactly that violation', () => {
	type Change = Parameters<typeof broken>[0];
	const cases: [string, string, string, RegExp, Change][] = [
		['a lost stop', 's5', 'coverage', /placed 0 times, unassigned 0/, (_, plan) => { plan.unassigned = []; }],
		['a stop both placed and unassigned', 's1', 'coverage', /placed 1 times, unassigned 1/, (_, plan) => { plan.unassigned.push({ stopId: 's1', reason: 'max-days' }); }],
		['an invented stop', 's9', 'coverage', /not in the request/, (_, plan) => { plan.unassigned.push({ stopId: 's9', reason: 'max-days' }); }],
		['a list that disagrees', 's4', 'coverage', /orderedStopIds 0/, (_, plan) => { plan.orderedStopIds.pop(); }],
		['an unknown reason', 's5', 'reason', /soon/, (_, plan) => { plan.unassigned[0].reason = 'soon'; }],
		['a dated stop blamed on the days', 's5', 'reason', /max-days/, (_, plan) => { plan.unassigned[0].reason = 'max-days'; }],
		['an undated stop blamed on dates', 's5', 'reason', /without dates/, input => { delete input.stops[5].dates; }],
		['a day that is not free', 's4', 'free-days', /2027-01-09.*2027-01-10/, (input, plan) => { delete input.stops[4].dates; plan.days[3].date = plan.schedule[4].date = '2027-01-10'; }],
		['more days than allowed', 's4', 'free-days', /day 3, past/, input => { input.days!.maxDays = 3; }],
		['a wrong date', 's4', 'dates', /on 2027-01-09, allowed 2027-01-08/, input => { input.stops[4].dates = ['2027-01-08']; }],
		['too early a date', 's3', 'dates', /from 2027-01-06/, input => { input.stops[3].earliestDate = '2027-01-06'; }],
		['too late a date', 's3', 'dates', /to 2027-01-04/, input => { delete input.stops[3].earliestDate; input.stops[3].latestDate = '2027-01-04'; }],
		['past the default end', 's2', 'hours', /10:40, after 10:30/, input => { input.days!.dayEnd = '10:30'; }],
		['past this date\'s own end', 's3', 'hours', /12:30, after 12:00/, input => { input.days!.dates![2] = { ...second, dayEnd: '12:00' }; }],
		['before this date\'s own start', 's3', 'hours', /09:00, before 09:15/, input => { input.days!.dates![2] = { ...second, dayStart: '09:15' }; }],
		['over this date\'s own minutes', 's2', 'hours', /10:40, after 10:30/, input => { input.days!.dates![1] = { date: '2027-01-04', maxMinutesPerDay: 150 }; }],
		['no break', 's3', 'break', /30 minutes/, (_, plan) => { delete plan.days[1].break; }],
		['a short break', 's3', 'break', /11:30 to 11:45/, (_, plan) => { plan.days[1].break!.end = '11:45'; }],
		['a missed window', 's2', 'window', /09:20, window ends 09:10/, input => { input.stops[2].window!.end = '09:10'; }],
		['an impossible arrival', 's1', 'times', /08:05/, (_, plan) => { plan.schedule[1].arrive = '08:05'; }],
		['a wrong day end', 's4', 'times', /08:40, it ends 08:50/, (_, plan) => { plan.days[3].end = '08:40'; }],
		['the wrong order', 's1', 'rule', /s2 must come first and is visit 2/, input => { input.rules = [{ before: 's2', after: 's1' }]; }],
		['a rule on a stop left out', 's4', 'rule', /unassigned/, input => { input.rules = [{ before: 's5', after: 's4' }]; }],
		['a fixed end in the middle', 's3', 'endpoint', /visit 3, fixed at 4/, input => {
			input.stops.push(input.stops.splice(3, 1)[0]);
			input.fixedEnd = true;
		}],
		['a fixed start that is not first', 's0', 'endpoint', /visit 1, fixed at 0/, (input, plan) => {
			input.stops[1].coordinates = [0, 0];
			input.rules = [];
			plan.orderedStopIds.splice(0, 2, 's1', 's0');
			plan.schedule.splice(0, 2, { ...plan.schedule[1], arrive: '08:00', start: '08:00', depart: '09:00' }, { ...plan.schedule[0], arrive: '09:00', start: '09:00', depart: '09:00' });
			plan.days[0].stopIds.splice(0, 2, 's1', 's0');
		}]
	];
	for (const [name, stopId, constraint, detail, change] of cases) {
		const found = broken(change);
		assert.deepEqual(found.map(item => [item.stopId, item.constraint]), [[stopId, constraint]], `${name}: ${JSON.stringify(found)}`);
		assert.match(found[0].detail, detail, name);
	}
});

/** One-hour stops at the start point, so a stop's place in the list is its arrival. */
const hourly = (days: string[][], unassigned: SchedulePlan['unassigned'] = []): SchedulePlan => {
	const visits = days.map((ids, day) => ids.map((id, at) => {
		const arrive = `${String(8 + Math.max(0, at - (day ? 0 : 1))).padStart(2, '0')}:00`;
		return { id, day, arrive, start: arrive, depart: id === 's0' ? arrive : `${String(Number(arrive.slice(0, 2)) + 1).padStart(2, '0')}:00` };
	}));
	return { orderedStopIds: days.flat(), schedule: visits.flat(), unassigned, days: days.map((stopIds, index) => ({ index, stopIds, start: '08:00', end: visits[index].at(-1)?.depart ?? '08:00' })) };
};
const levels = (stops: Record<string, Partial<ScheduleStop>>, priorityTolerance?: ScheduleInput['priorityTolerance'], dayEnd = '17:00'): ScheduleInput => ({
	stops: [{ id: 's0', coordinates: [0, 0] }, ...Object.entries(stops).map(([id, stop]): ScheduleStop => ({ id, coordinates: [0, 0], serviceMinutes: 60, ...stop }))],
	priorityMode: 'tiered', priorityTolerance, days: { dayStart: '08:00', dayEnd }
});

test('tier protection compares each level with its own best plan', () => {
	const two = { s1: { priority: 1 }, s2: { priority: 2 }, s3: {} };
	const verdict = (tolerance: ScheduleInput['priorityTolerance'], plan: SchedulePlan, references: References, dayEnd?: string) =>
		verifySchedulePlanIndependently(levels(two, tolerance, dayEnd), plan, { references }).map(item => `${item.stopId} ${item.constraint} ${item.detail}`);
	const best: References = new Map([[1, { around: hourly([['s0', 's1']]) }], [2, { around: hourly([['s0', 's1', 's2']]) }]]);
	assert.deepEqual(verdict(undefined, hourly([['s0', 's1', 's2', 's3']]), best), []);
	// Later the same day is fine until minutes are limited.
	const pushed = hourly([['s0', 's3', 's1', 's2']]);
	assert.deepEqual(verdict(undefined, pushed, best), []);
	assert.deepEqual(verdict({ minutes: 60 }, pushed, best), []);
	assert.match(verdict({ minutes: 59 }, pushed, best).join(), /^s1 tier-minutes 60 minutes.*tolerance 59,s2 tier-minutes 60 /);
	// A day later counts days, not minutes.
	const bumped = hourly([['s0', 's3'], ['s1', 's2']]);
	assert.match(verdict(undefined, bumped, best).join(), /^s1 tier-days 1 days.*tolerance 0,s2 tier-days 1 days/);
	assert.deepEqual(verdict({ days: 1, minutes: 0 }, bumped, best), []);
	assert.match(verdict({ days: 1 }, hourly([['s0', 's3'], [], ['s1', 's2']]), best).join(), /s1 tier-days 2 days/);
	// Only the middle level is pushed, by the last one.
	assert.match(verdict({ days: 0 }, hourly([['s0', 's1', 's3'], ['s2']]), best).join(), /^s2 tier-days 1 days[^,]*, tolerance 0$/);
	assert.match(verdict({ days: 9 }, hourly([['s0', 's3', 's2']], [{ stopId: 's1', reason: 'max-days' }]), best).join(), /^s1 tier-dropped unassigned, but on day 0/);
	// Without references the reply's own numbers still count.
	const admitted = hourly([['s0', 's3', 's1', 's2']]);
	admitted.schedule[2].priorityDelay = { days: 0, minutes: 60 };
	assert.deepEqual(verifySchedulePlanIndependently(levels(two, { minutes: 10 }), admitted).map(item => [item.stopId, item.constraint]), [['s1', 'tier-minutes']]);
	// Other modes promise none of this.
	assert.deepEqual(verifySchedulePlanIndependently({ ...levels(two), priorityMode: 'prefer' }, bumped, { references: best }), []);
});

test('dates outrank priority, and between dated stops the level decides', () => {
	// One hour a day, so each day takes one stop.
	const verdict = (high: Partial<ScheduleStop>, dates: string[], full: [string[][], SchedulePlan['unassigned']?], kept: string[][]) => {
		const input = levels({ s1: { priority: 1, ...high }, s2: { dates: ['2027-01-04'] } }, undefined, '09:00');
		input.days!.dates = dates;
		const dated = (days: string[][], unassigned?: SchedulePlan['unassigned']) => {
			const plan = hourly(days, unassigned);
			plan.days!.forEach((day, index) => { day.date = dates[index]; });
			plan.schedule.forEach(visit => { visit.date = dates[visit.day!]; });
			return plan;
		};
		const plan = dated(...full);
		// `around` is the whole request here: both stops are dated or level 1.
		const references: References = new Map([[1, { around: plan, ...(high.dates ? { dated: dated(kept) } : {}) }], [Infinity, { dated: high.dates ? dated(kept, [{ stopId: 's2', reason: 'date' }]) : dated(kept) }]]);
		return verifySchedulePlanIndependently(input, plan, { references }).map(item => `${item.stopId} ${item.constraint}`);
	};
	const [one, two] = [['2027-01-04'], ['2027-01-04', '2027-01-05']];
	// Dated low against undated level 1: level 1 moves or is left out, never the dated stop.
	assert.deepEqual(verdict({}, two, [[['s0', 's2'], ['s1']]], [['s0', 's2']]), []);
	for (const reason of ['max-days', 'too-long']) assert.deepEqual(verdict({}, one, [[['s0', 's2']], [{ stopId: 's1', reason }]], [['s0', 's2']]), []);
	assert.deepEqual(verdict({}, one, [[['s0', 's1']], [{ stopId: 's2', reason: 'date' }]], [['s0', 's2']]), ['s2 date-dropped']);
	// Dated low against dated level 1: level 1 stays.
	assert.deepEqual(verdict({ dates: one }, two, [[['s0', 's1']], [{ stopId: 's2', reason: 'date' }]], [['s0', 's1']]), []);
	assert.deepEqual(verdict({ dates: one }, two, [[['s0', 's2']], [{ stopId: 's1', reason: 'date' }]], [['s0', 's1']]), ['s1 date-dropped']);
});

test('a reference has every dated stop, and a failure shows both plans', () => {
	const input = levels({ s1: { priority: 1 }, s2: { priority: 2, dates: ['2027-01-04'] }, s3: { priority: 2 }, s4: { dates: ['2027-01-04'] }, s5: { priority: 1, latestDate: '2027-01-04' }, s6: {} });
	const listed = referenceInputs({ ...input, rules: [{ before: 's6', after: 's5' }] }).map(({ level, around, dated }) => [level, ...[around, dated].map(some => some?.stops.map(stop => stop.id).join(' '))]);
	assert.deepEqual(listed, [[1, 's0 s1 s2 s4 s5 s6', 's0 s5 s6'], [2, 's0 s1 s2 s3 s4 s5 s6', 's0 s2 s5 s6'], [Infinity, undefined, 's0 s2 s4 s5 s6']]);
	const two = levels({ s1: { priority: 1 }, s2: {} });
	const plan = hourly([['s0', 's2'], ['s1']]);
	const references: References = new Map([[1, { around: hourly([['s0', 's1']], [{ stopId: 's9', reason: 'rule' }]) }]]);
	assert.equal(explainViolations(verifySchedulePlanIndependently(two, plan, { references }), two, plan, 'seed 7', references), [
		'seed 7', 's1 tier-days: 1 days later than day 0 at 08:00, tolerance 0', 'tolerance {}',
		'plan: d0 [s0 08:00-08:00, s2 08:00-09:00] | d1 [s1 08:00-09:00] | out []',
		'reference around, level 1: d0 [s0 08:00-08:00, s1 08:00-09:00] | out [s9 rule]'
	].join('\n'));
});

test('days and travel follow the request', () => {
	const from = (days: ScheduleInput['days']) => [0, 1, 2].map(index => workingDay({ stops: [], days }, index)?.date);
	assert.deepEqual(from({ dayEnd: '17:00', startDate: '2027-01-08', skipWeekdays: [0, 6] }), ['2027-01-08', '2027-01-11', '2027-01-12']);
	assert.deepEqual(from({ dayEnd: '17:00', dates: ['2027-01-07', '2027-01-01'] }), ['2027-01-01', '2027-01-07', undefined]);
	assert.deepEqual(workingDay({ stops: [], departAt: '07:30', days: { maxMinutesPerDay: 60, dayEnd: '08:00' } }, 0), { date: undefined, start: 27_000, end: 28_800, rest: 0 });
	// The documented example: 1,842.2 m at 40 km/h.
	assert.ok(Math.abs(straightSeconds([144.96, -37.81], [144.97, -37.82]) - 1842.2 * 3.6 / 40) < 0.05);
	assert.equal(toClock(25 * 3600 + 600), '25:10');
});

test('a planner that only appends keeps every promise on random requests', async () => {
	const seen = new Set<string>();
	for (let seed = 1; seed <= 200; seed++) {
		const input = randomInput(seed, 5 + seed % 30, 2 + seed % 7);
		const plan = naivePlan(input);
		const references = await solveReferences(input, naivePlan);
		const found = verifySchedulePlanIndependently(input, plan, { references });
		assert.deepEqual(found, [], explainViolations(found, input, plan, `seed ${seed}`, references));
		for (const { reason } of plan.unassigned!) seen.add(reason);
		if (plan.days!.some(day => !day.stopIds.length)) seen.add('empty day');
		if (plan.days!.some(day => day.break)) seen.add('break');
	}
	assert.deepEqual([...seen].sort(), ['break', 'date', 'empty day', 'max-days', 'rule']);
});

const member = (id: string, more: Partial<ScheduleStop> = {}): ScheduleStop => ({ id, coordinates: [10, 0], serviceMinutes: 30, ...more });

test('a group becomes one stop that asks what every member asks', () => {
	const members = [
		member('s1', { priority: 3, dates: ['2027-01-04', '2027-01-05', '2027-01-06'], window: { start: '08:00', end: '12:00' } }),
		member('s2', { coordinates: [10.1, 0], bufferMinutes: 5, earliestDate: '2027-01-05', window: { start: '09:00' } }),
		member('s3', { priority: 2, latestDate: '2027-01-07', dates: ['2027-01-06', '2027-01-05', '2027-01-07'], window: { end: '12:30' } })
	];
	// 30 minutes before s2 opens at 09:00, and 65 before s3 closes at 12:30.
	assert.deepEqual(collapseGroup(members), { ok: true, members, stop: {
		id: 'group-s1', coordinates: [10, 0], serviceMinutes: 90, bufferMinutes: 5, priority: 2,
		dates: ['2027-01-05', '2027-01-06'], earliestDate: '2027-01-05', latestDate: '2027-01-07', window: { start: '08:30', end: '11:25' }
	} });
});

test('members that can never share a visit are named instead of planned', () => {
	const clash = (field: string, members: Partial<ScheduleStop>[], rules: ScheduleInput['rules'] = []) => {
		const result = collapseGroup(members.map((stop, index) => member(`s${index + 1}`, stop)), rules);
		if (result.ok !== false) assert.fail('expected a clash');
		assert.equal(result.field, field);
		return result.members;
	};
	assert.deepEqual(clash('dates', [{ dates: ['2027-01-04'] }, {}, { dates: ['2027-01-05'] }]), ['s1', 's3']);
	assert.deepEqual(clash('dates', [{}, { latestDate: '2027-01-04' }, { earliestDate: '2027-01-05' }]), ['s2', 's3']);
	assert.deepEqual(clash('dates', [{ dates: ['2027-01-04'] }, { earliestDate: '2027-01-05' }]), ['s1', 's2']);
	// Each two share a date, all three do not.
	assert.deepEqual(clash('dates', [{ dates: ['2027-01-04', '2027-01-05'] }, { dates: ['2027-01-05', '2027-01-06'] }, { dates: ['2027-01-04', '2027-01-06'] }]), ['s2', 's3']);
	assert.deepEqual(clash('window', [{ window: { end: '10:00' } }, { window: { start: '11:00' } }]), ['s2', 's1']);
	// The windows overlap until 09:15, but s3 has an hour of work before it.
	assert.deepEqual(clash('window', [{ window: { start: '09:00' } }, {}, { window: { end: '09:15' } }]), ['s1', 's3']);
	// 15 minutes of work from 10:30 at the latest end before s2 opens.
	assert.deepEqual(clash('window', [{ serviceMinutes: 15, window: { end: '10:30' } }, { window: { start: '11:00' } }]), ['s2', 's1']);
	// One cause: the work before s3 would have to start before midnight.
	assert.deepEqual(clash('window', [{ window: { start: '00:00' } }, { serviceMinutes: 600 }, { window: { end: '09:00' } }]), ['s2', 's3']);
	assert.deepEqual(clash('rule', [{}, {}], [{ before: 's1', after: 's2' }, { before: 's2', after: 's1' }]).sort(), ['s1', 's2']);
	// s1 only waits for the loop, it is not part of it.
	assert.deepEqual(clash('rule', [{}, {}, {}], [{ before: 's2', after: 's1' }, { before: 's2', after: 's3' }, { before: 's3', after: 's2' }]).sort(), ['s2', 's3']);
});

/** Collapses the members, plans, expands, and holds both answers to their own request. */
const expanded = (members: ScheduleStop[], others: ScheduleStop[], rules: NonNullable<ScheduleInput['rules']>, dates = ['2027-01-04']) => {
	const collapsed = collapseGroup(members, rules);
	assert.ok(collapsed.ok);
	const groups = [{ id: collapsed.stop.id, members: collapsed.members }];
	const input: ScheduleInput = { stops: [{ id: 's0', coordinates: [10, 0] }, collapsed.stop, ...others], rules: rulesForGroups(rules, groups), priorityMode: 'tiered', days: { dayStart: '08:00', dayEnd: '10:00', dates } };
	const plan = naivePlan(input);
	assert.deepEqual(verifySchedulePlanIndependently(input, plan), []);
	const whole = expandPlan(plan, groups);
	return { input, whole, foreseen: expansionBreaks(plan, groups[0]), found: verifySchedulePlanIndependently(expandInput(input, groups, rules), whole).map(item => `${item.stopId} ${item.constraint}`) };
};

test('a member with work before it is still on time, or the group is left out', () => {
	const at = (end: string, far = false) => expanded([member('s1', { priority: 1 }), member('s2'), member('s3', { window: { end } })].map(stop => far ? { ...stop, coordinates: [10.1, 0] } : stop), [member('s4')], []);
	const tight = at('09:00');
	assert.deepEqual([tight.found, tight.whole.days![0].stopIds], [[], ['s0', 's1', 's2', 's3', 's4']]);
	assert.deepEqual(tight.whole.schedule.map(visit => visit.arrive), ['08:00', '08:00', '08:30', '09:00', '09:30']);
	// 22 minutes of driving put the group past 08:00, the last moment that suits s3.
	const missed = at('09:00', true);
	assert.deepEqual([missed.found, missed.whole.orderedStopIds], [[], ['s0', 's4']]);
	assert.deepEqual(at('09:30', true).found, []);
});

test('the work before a member can bridge windows that do not overlap', () => {
	const collapsed = collapseGroup([member('s1', { serviceMinutes: 60, window: { end: '10:30' } }), member('s2', { window: { start: '11:00' } })]);
	assert.ok(collapsed.ok);
	assert.deepEqual(collapsed.stop.window, { start: '10:00', end: '10:30' });
	// The same shape inside the short test day: nobody waits at s2.
	const bridged = expanded([member('s1', { serviceMinutes: 60, window: { end: '08:30' } }), member('s2', { window: { start: '09:00' } })], [], []);
	assert.deepEqual([bridged.found, bridged.whole.schedule.map(visit => `${visit.arrive} ${visit.start}`)], [[], ['08:00 08:00', '08:00 08:00', '09:00 09:00']]);
	// Too early for s2: the whole group waits at s1.
	const waiting = expanded([member('s1'), member('s2', { window: { start: '09:00', end: '09:15' } })], [], []);
	assert.deepEqual([waiting.found, waiting.whole.schedule.map(visit => `${visit.arrive} ${visit.start}`)], [[], ['08:00 08:00', '08:00 08:30', '09:00 09:00']]);
});

test('an outside stop between two members shows as a loop before anybody calls the solver', () => {
	const rules = [{ before: 's1', after: 's3' }, { before: 's3', after: 's2' }];
	const collapsed = collapseGroup([member('s1'), member('s2')], rules);
	assert.ok(collapsed.ok);
	assert.deepEqual(rulesForGroups(rules, [{ id: 'group-s1', members: collapsed.members }]), [{ before: 'group-s1', after: 's3' }, { before: 's3', after: 'group-s1' }]);
});

test('rules on group members hold in the expanded plan', () => {
	const members = [member('s1'), member('s2'), member('s3')];
	const ids = (rules: NonNullable<ScheduleInput['rules']>, others = [member('s4')]) => {
		const { input, whole, found } = expanded(members, others, rules);
		assert.deepEqual(found, []);
		return [input.rules!.map(rule => `${rule.before}>${rule.after}`).join(), whole.orderedStopIds.join(' ')];
	};
	// To and from an outside stop, the group stands in for the member and the direction stays.
	assert.deepEqual(ids([{ before: 's4', after: 's2' }]), ['s4>group-s1', 's0 s4 s1 s2 s3']);
	assert.deepEqual(ids([{ before: 's2', after: 's4' }, { before: 's3', after: 's4' }], [member('s4', { priority: 1 })]), ['group-s1>s4', 's0 s1 s2 s3 s4']);
	// Inside the group a rule beats the saved order and never reaches the solver.
	assert.deepEqual(ids([{ before: 's3', after: 's1' }]), ['', 's0 s2 s3 s1 s4']);
	assert.deepEqual(ids([{ before: 's3', after: 's1' }, { before: 's1', after: 's2' }]), ['', 's0 s3 s1 s2 s4']);
	// The window counts the work in that order: s1 now comes last.
	const late = collapseGroup([member('s1', { window: { end: '10:00' } }), member('s2'), member('s3')], [{ before: 's3', after: 's1' }]);
	assert.ok(late.ok);
	assert.deepEqual([late.stop.id, late.stop.window], ['group-s1', { end: '09:00' }]);
	// A rule that the expanded order breaks is seen.
	const { input, whole } = expanded(members, [], []);
	const groups = [{ id: 'group-s1', members }];
	assert.deepEqual(verifySchedulePlanIndependently(expandInput(input, groups, [{ before: 's3', after: 's1' }]), whole).map(item => `${item.stopId} ${item.constraint}`), ['s1 rule']);
});

test('a group left out for its dates is the one thing expansion cannot explain for each member', () => {
	const { found, foreseen } = expanded([member('s1'), member('s2', { dates: ['2027-02-01'] })], [member('s3')], []);
	assert.deepEqual([found, foreseen], [['s1 reason'], ['s1 reason']]);
});

test('groups in random requests break nothing but what expansion foresees', async () => {
	const seen = { groups: 0, reordered: 0, across: 0, inside: 0, foreseen: 0 };
	for (let seed = 1; seed <= 200; seed++) {
		const { input, groups, rules } = randomGroupedInput(seed, 8 + seed % 25, 2 + seed % 6);
		const plan = naivePlan(input);
		const references = await solveReferences(input, naivePlan);
		const alone = verifySchedulePlanIndependently(input, plan, { references });
		assert.deepEqual(alone, [], explainViolations(alone, input, plan, `seed ${seed}: collapsed`, references));
		const [whole, opened, held] = [expandInput(input, groups, rules), expandPlan(plan, groups), expandReferences(references, groups)];
		const found = verifySchedulePlanIndependently(whole, opened, { references: held });
		const foreseen = groups.flatMap(group => expansionBreaks(plan, group));
		assert.deepEqual(found.map(item => `${item.stopId} ${item.constraint}`).sort(), foreseen.sort(), explainViolations(found, whole, opened, `seed ${seed}: expanded`, held));
		seen.groups += groups.length;
		seen.reordered += groups.filter(group => group.id !== `group-${group.members[0].id}`).length;
		seen.across += input.rules!.filter(rule => groups.some(group => group.id === rule.before || group.id === rule.after)).length;
		seen.inside += rules.length - input.rules!.length;
		seen.foreseen += foreseen.length;
	}
	assert.ok(Object.values(seen).every(count => count > 10), JSON.stringify(seen));
});
