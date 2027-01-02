import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { mapRoute } from './route';
import { mapboxBrowserConfig, mapboxOptimize, MapsError } from './mapbox';
import { apiEndpointDocs } from '../../../docs/apiDocs';
import { HOST_RUN_MS, SERVER_HOLD_MS, createWorkGuard, type WorkGuard } from '../../../utils/workGuard';
import { calculateRoute, type RouteWork } from './routeCalculation';
import { verifySchedulePlanIndependently, type ScheduleInput } from './routeSchedule.independent.verifier';
import { mapOperation } from '../../../routes/api/v1/maps/_maps';
import { sessionPurposeCanActAsAccount } from '../auth/credentialPurpose';

const request = (body: unknown, contentType = 'application/json') => new Request('https://thingtime.example/api/v1/maps', {
	method: 'POST', headers: { 'Content-Type': contentType }, body: typeof body === 'string' ? body : JSON.stringify(body)
});
const allowed = async () => ({ allowed: true, limit: 60, remaining: 59, resetAt: new Date().toISOString() });
const user = { id: 'owner-1', temporary: false } as any;
/** Calculates in this process, where a test holds the clock. */
const here = (guard: WorkGuard = createWorkGuard({ holdMs: HOST_RUN_MS })) => async (_owner: string, work: RouteWork) => calculateRoute(work, guard);
const dependencies = { getCurrentUser: async () => user, enforceRateLimit: allowed as any };

test('maps requires a full account before any Vault or provider work', async () => {
	let called = false;
	const operation = async () => { called = true; return { ok: true }; };
	const anonymous = await mapRoute(request({ operation: 'browser-config', vaultId: 'vault-1' }), operation, { ...dependencies, getCurrentUser: async () => null });
	assert.equal(anonymous.status, 401);
	const guest = await mapRoute(request({ operation: 'browser-config', vaultId: 'vault-1' }), operation, { ...dependencies, getCurrentUser: async () => ({ ...user, temporary: true }) });
	assert.equal(guest.status, 401);
	assert.equal(called, false);
	// The real getCurrentUser resolver excludes PAT and app-scoped token
	// purposes; route admission depends on that full-account resolver.
	for (const purpose of ['pat', 'app', 'sandbox', 'device']) assert.equal(sessionPurposeCanActAsAccount(purpose), false);
});

test('maps refuses form MIME, malformed JSON and unknown operations', async () => {
	let called = false;
	const operation = async () => { called = true; return { ok: true }; };
	const form = await mapRoute(request('operation=optimize', 'application/x-www-form-urlencoded'), operation, dependencies);
	assert.equal(form.status, 415);
	assert.equal(form.headers.get('Cache-Control'), 'private, no-store');
	assert.equal(called, false);
	const invalid = await mapRoute(request('{bad json'), mapOperation, dependencies);
	assert.equal(invalid.status, 400);
	const unknown = await mapRoute(request({ operation: 'other' }), mapOperation, dependencies);
	assert.equal(unknown.status, 400);
	assert.equal(unknown.headers.get('Cache-Control'), 'private, no-store');
});

test('maps uses owner identity for Vault lookup, rejects another owner ID and redacts errors', async () => {
	const seen: string[] = [];
	const reveal = async (owner: string, id: string) => {
		seen.push(`${owner}:${id}`);
		return id === 'owner-vault' ? 'pk.synthetic' : null;
	};
	const operation = (ownerId: string, input: any) => mapboxBrowserConfig(ownerId, input, reveal);
	const success = await mapRoute(request({ operation: 'browser-config', vaultId: 'owner-vault', ownerId: 'victim' }), operation, dependencies);
	assert.equal(success.status, 200);
	assert.deepEqual(seen, ['owner-1:owner-vault']);
	const refused = await mapRoute(request({ operation: 'browser-config', vaultId: 'victim-vault' }), operation, dependencies);
	assert.equal(refused.status, 409);
	assert.doesNotMatch(JSON.stringify(await refused.json()), /pk\.synthetic|victim-vault/);
	const sanitized = await mapRoute(request({ operation: 'browser-config' }), async () => { throw new Error('SECRET provider URL https://api.mapbox.com/?access_token=sk.secret'); }, dependencies);
	assert.equal(sanitized.status, 502);
	assert.doesNotMatch(JSON.stringify(await sanitized.json()), /SECRET|access_token|sk\.secret/);
});

test('maps operation dispatch rejects unsupported operation without provider call', async () => {
	assert.throws(() => mapOperation('owner-1', { operation: 'forbidden' }, new AbortController().signal), (error: any) => error instanceof MapsError && error.status === 400);
});

test('optimize refuses invalid constraints with a readable 400 before any provider work', async () => {
	const stops = ['a', 'b', 'c', 'd'].map((id, index) => ({ id, coordinates: [index, 0] }));
	const change = (more: object) => stops.map((stop, index) => index === 1 ? { ...stop, ...more } : stop);
	const cases: [object, RegExp][] = [
		[{ stops: stops.slice(1, 2) }, /at least 2 stops/],
		[{ stops: change({ coordinates: [181, 0] }) }, /valid coordinates/],
		[{ stops: change({ id: 'a' }) }, /unique/],
		[{ stops: change({ priority: 0 }) }, /Priority for stop b/],
		[{ stops: change({ priority: 1.5 }) }, /Priority for stop b/],
		[{ stops: change({ serviceMinutes: -1 }) }, /Service minutes for stop b/],
		[{ stops: change({ bufferMinutes: '5' }) }, /Buffer minutes for stop b/],
		[{ stops: change({ window: '09:00' }) }, /window for stop b/],
		[{ stops: change({ window: { start: '9am' } }) }, /window start for stop b/],
		[{ stops: change({ window: { end: '09:60' } }) }, /window end for stop b/],
		[{ stops: change({ window: { start: '10:00', end: '09:00' } }) }, /ends before it starts/],
		[{ stops, departAt: '24:00' }, /before 24:00/],
		[{ stops, priorityMode: 'hard' }, /prefer or strict/],
		[{ stops, costSource: 'guess' }, /road or straight/],
		[{ stops, fixedStart: 'yes' }, /true or false/],
		[{ stops, rules: {} }, /Rules must be a list/],
		[{ stops, rules: [{ before: 'a' }] }, /before and an after/],
		[{ stops, rules: [{ before: 'a', after: 'zz' }] }, /zz, which is not on this route/],
		[{ stops, rules: [{ before: 'b', after: 'c' }, { before: 'c', after: 'b' }] }, /loop: (b → c → b|c → b → c)\./],
		[{ stops, rules: [{ before: 'b', after: 'a' }] }, /a is the fixed start/],
		[{ stops, roundtrip: false, rules: [{ before: 'd', after: 'b' }] }, /d is the fixed end/],
		[{ stops: change({ priority: 1 }), priorityMode: 'strict', rules: [{ before: 'c', after: 'b' }] }, /strict priorities visit b first/],
		[{ stops, days: '07:00' }, /Days must be an object/],
		[{ stops, days: { dayStart: '07:00' } }, /dayEnd time or maxMinutesPerDay/],
		[{ stops, days: { dayEnd: '5pm' } }, /The day end must be a time/],
		[{ stops, days: { dayStart: '24:00', dayEnd: '25:00' } }, /day start must be before 24:00/],
		[{ stops, days: { dayStart: '17:00', dayEnd: '07:00' } }, /after the day start/],
		[{ stops, days: { dayStart: '07:00', dayEnd: '31:01' } }, /longer than 24 hours/],
		[{ stops, days: { maxMinutesPerDay: 0 } }, /Minutes per day/],
		[{ stops, days: { maxMinutesPerDay: 1441 } }, /Minutes per day/],
		[{ stops, days: { maxMinutesPerDay: 60, breakMinutes: -1 } }, /Break minutes/],
		[{ stops, days: { maxMinutesPerDay: 60, breakMinutes: 60 } }, /shorter than the working day/],
		[{ stops, days: { maxMinutesPerDay: 60, returnToStart: 'yes' } }, /returnToStart must be true or false/],
		[{ stops, days: { maxMinutesPerDay: 60, maxDays: 0 } }, /most days/],
		[{ stops, days: { maxMinutesPerDay: 60, startDate: '2027-02-30' } }, /start date/],
		[{ stops, days: { maxMinutesPerDay: 60, skipWeekdays: [7] } }, /Skipped weekdays/],
		[{ stops, days: { maxMinutesPerDay: 60, skipWeekdays: [0, 1, 2, 3, 4, 5, 6] } }, /At least one weekday/],
		[{ stops, days: { maxMinutesPerDay: 60, fill: 'back' } }, /days\.fill must be driving or front/],
		...['yes', 1, [-1], [0.5], ['0'], [null], { 0: true }].map((continueFromLastStop): [object, RegExp] => [{ stops, days: { maxMinutesPerDay: 60, continueFromLastStop } }, /continueFromLastStop must be true, false or a list of day numbers/]),
		[{ stops: change({ earliestDate: '2027-02-01' }), days: { maxMinutesPerDay: 60, startDate: '2027-01-04', continueFromLastStop: [0] } }, /needs the free days in days\.dates/],
		[{ stops, days: { dayStart: '07:00', windows: [{ start: '08:00', end: '12:00' }] } }, /Send windows or dayStart, not both/],
		[{ stops, days: { maxMinutesPerDay: 60, windows: [{ start: '08:00', end: '12:00' }], dates: [{ date: '2027-01-04', dayEnd: '17:00' }] } }, /Send windows or maxMinutesPerDay, not both/],
		[{ stops, days: { dayEnd: '17:00', dates: [{ date: '2027-01-04', dayEnd: '12:00', windows: [{ start: '08:00', end: '12:00' }] }] } }, /Send windows or dayEnd on 2027-01-04, not both/],
		[{ stops, days: { windows: [] } }, /windows must be a list with at least one/],
		[{ stops, days: { windows: { start: '08:00', end: '12:00' } } }, /windows must be a list/],
		[{ stops, days: { windows: ['08:00'] } }, /Every window start must be a time/],
		[{ stops, days: { windows: [{ start: '08:00', end: 'noon' }] } }, /Every window end must be a time/],
		[{ stops, days: { windows: [{ start: '08:00', end: '08:00' }] } }, /Every window must end after it starts/],
		[{ stops, days: { windows: [{ start: '13:00', end: '17:00' }, { start: '08:00', end: '13:01' }] } }, /windows must not overlap/],
		[{ stops, days: { windows: [{ start: '08:00', end: '12:00' }, { start: '20:00', end: '32:01' }] } }, /cannot span more than 24 hours/],
		[{ stops, days: { windows: [{ start: '24:00', end: '26:00' }] } }, /first window must start before 24:00/],
		[{ stops, days: { windows: [{ start: '08:00', end: '09:00' }, { start: '09:30', end: '10:30' }], breakMinutes: 60 } }, /break must be shorter than the longest window/],
		[{ stops, days: { maxMinutesPerDay: 60, dates: '2027-01-04' } }, /days\.dates must be a list/],
		[{ stops, days: { maxMinutesPerDay: 60, dates: ['2027-01-04', '2027-02-30'] } }, /Every date in days\.dates/],
		[{ stops, days: { maxMinutesPerDay: 60, dates: [{ dayEnd: '12:00' }] } }, /Every date in days\.dates/],
		[{ stops, days: { maxMinutesPerDay: 60, dates: ['2027-01-05', '2027-01-04', { date: '2027-01-05' }] } }, /2027-01-05 more than once/],
		[{ stops, days: { maxMinutesPerDay: 60, dates: ['2027-01-04'], startDate: '2027-01-04' } }, /days\.startDate cannot be used together with days\.dates/],
		[{ stops, days: { maxMinutesPerDay: 60, dates: ['2027-01-04'], skipWeekdays: [0] } }, /days\.skipWeekdays cannot be used together with days\.dates/],
		[{ stops, days: { dates: [{ date: '2027-01-04', dayEnd: '12:00' }, '2027-01-05'] } }, /dayEnd time or maxMinutesPerDay on 2027-01-05/],
		[{ stops, days: { dayStart: '07:00', dayEnd: '15:00', dates: [{ date: '2027-01-04', dayEnd: '06:00' }] } }, /day end on 2027-01-04 must be after the day start/],
		[{ stops: change({ dates: ['2027-01-04'] }) }, /dates for stop b needs dated days/],
		[{ stops: change({ earliestDate: '2027-01-04' }), days: { maxMinutesPerDay: 60 } }, /earliestDate for stop b needs dated days/],
		[{ stops: change({ latestDate: '2027-01-04' }), days: { maxMinutesPerDay: 60 } }, /latestDate for stop b needs dated days/],
		[{ stops: change({ dates: '2027-01-04' }), days: { maxMinutesPerDay: 60, startDate: '2027-01-04' } }, /dates for stop b must be a list/],
		[{ stops: change({ dates: ['4 Jan'] }), days: { maxMinutesPerDay: 60, startDate: '2027-01-04' } }, /dates for stop b must be a date/],
		[{ stops: change({ latestDate: '2027-13-01' }), days: { maxMinutesPerDay: 60, startDate: '2027-01-04' } }, /latestDate for stop b must be a date/],
		[{ stops: stops.map(stop => stop.id === 'a' ? { ...stop, dates: ['2027-01-04'] } : stop), days: { maxMinutesPerDay: 60, startDate: '2027-01-04' } }, /Stop a is the fixed start, so it cannot have dates/],
		[{ stops: stops.map(stop => stop.id === 'd' ? { ...stop, latestDate: '2027-01-04' } : stop), fixedEnd: true, days: { maxMinutesPerDay: 60, startDate: '2027-01-04' } }, /Stop d is the fixed end, so it cannot have latestDate/],
		[{ stops: stops.map(stop => ({ ...stop, ...(stop.id === 'b' ? { earliestDate: '2027-01-06' } : stop.id === 'd' ? { dates: ['2027-01-04', '2027-01-05'] } : {}) })), rules: [{ before: 'b', after: 'c' }, { before: 'c', after: 'd' }], days: { maxMinutesPerDay: 60, dates: ['2027-01-04', '2027-01-05', '2027-01-06'] } }, /b before d, but every date of b is after the last date of d/],
		[{ stops, priorityTolerance: { days: 1 } }, /only works with priorityMode tiered/],
		[{ stops, priorityMode: 'tiered', priorityTolerance: 1 }, /priorityTolerance must be an object/],
		[{ stops, priorityMode: 'tiered', priorityTolerance: { days: 0.5 } }, /priorityTolerance\.days/],
		[{ stops, priorityMode: 'tiered', priorityTolerance: { minutes: -1 } }, /priorityTolerance\.minutes/]
	];
	for (const [input, message] of cases) {
		const response = await mapRoute(request({ operation: 'optimize', ...input }), mapOperation, dependencies);
		const body = await response.json();
		assert.equal(response.status, 400, JSON.stringify(input));
		assert.match(body.error, message);
	}
});

test('optimize accepts hundreds of stops in one private, uncached reply', async () => {
	const stops = Array.from({ length: 1000 }, (_, index) => ({ id: `stop-${index}-${'x'.repeat(100)}`, coordinates: [144 + (index * 37 % 1000) / 1000, -37], serviceMinutes: 5 }));
	const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', stops }), mapOperation, dependencies);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
	const body = await response.json();
	assert.equal(new Set(body.orderedStopIds).size, 1000);
	assert.equal(body.schedule.length, 1000);
	assert.equal(body.solver, 'thingtime-route-order');
});

test('a long chain of rules with a level for every stop gets a plan, never a refusal', async t => {
	const count = 200;
	const dates = Array.from({ length: 30 }, (_, day) => new Date(Date.UTC(2027, 0, 4 + day)).toISOString().slice(0, 10));
	// The last stop of the chain is the most important, so it needs all the others.
	const stops = Array.from({ length: count }, (_, index) => ({ id: `s${index}`, coordinates: [10 + (index * 37 % 101) / 100, (index * 53 % 97) / 100] as [number, number], serviceMinutes: 20, ...(index ? { priority: count - index } : {}) }));
	const input: ScheduleInput = { stops, rules: stops.slice(2).map(({ id }, index) => ({ before: `s${index + 1}`, after: id })), priorityMode: 'tiered', days: { dayStart: '08:00', dayEnd: '17:00', dates } };
	const check = (plan: any) => {
		assert.deepEqual(verifySchedulePlanIndependently(input, plan), []);
		assert.equal(plan.orderedStopIds.length + (plan.unassigned?.length ?? 0), count);
		// The start of the chain fills the days, whatever its levels: the rest has to wait for it.
		assert.deepEqual(plan.orderedStopIds, stops.slice(0, plan.orderedStopIds.length).map(({ id }) => id));
		assert.ok(plan.orderedStopIds.length > 40);
	};
	check(await mapboxOptimize('owner', { costSource: 'straight', ...input }));
	let clock = 0;
	// Only the search is out of time: the guard has a clock of its own.
	const guard = createWorkGuard({ holdMs: HOST_RUN_MS, now: () => 0 });
	const slow = t.mock.method(Date, 'now', () => clock += 1_000);
	const plan: any = await mapboxOptimize('owner', { costSource: 'straight', ...input }, fetch, undefined, undefined, here(guard));
	slow.mock.restore();
	check(plan);
	assert.equal(plan.budgetReached, true);
});

test('the schedule and costs examples in the API docs are real answers', async () => {
	const { requestExamples, responseExamples } = apiEndpointDocs.find(({ id }) => id === 'maps')!;
	for (const [asked, answered] of [['Plan jobs on free days', 'Plan on free days'], ['Order stops with your own travel times', 'Ordered route from your own travel times']]) {
		const sent = requestExamples!.find(({ name }) => name.startsWith(asked))!;
		const shown = responseExamples!.find(({ description }) => description?.startsWith(answered))!;
		const response = await mapRoute(request(sent.body), mapOperation, dependencies);
		// The examples leave parts out, but change none.
		(assert as any).partialDeepStrictEqual(await response.json(), shown.body);
	}
});

test('days.dates needs a free day, and a stop without dates of its own has none', async () => {
	const stops = [{ id: 'depot', coordinates: [144, -37] }, { id: 'a', coordinates: [144, -37], serviceMinutes: 60, dates: [] }];
	const reply = async (days: object) => {
		const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', stops, days: { dayStart: '08:00', dayEnd: '10:00', ...days } }), mapOperation, dependencies);
		return [response.status, await response.json()] as const;
	};
	for (const more of [{}, { startDate: '2027-01-04' }]) {
		const [status, body] = await reply({ dates: [], ...more });
		assert.equal(status, 400);
		assert.match(body.error, /days\.dates needs at least one free day/);
	}
	for (const days of [{ dates: ['2027-01-04'] }, { dates: null }, {}]) assert.deepEqual((await reply(days))[1].orderedStopIds, ['depot', 'a']);
});

test('dates are read in time that grows with their number, not with stops times dates times days', async () => {
	const dates = Array.from({ length: 3000 }, (_, day) => new Date(Date.UTC(2027, 0, 4 + day)).toISOString().slice(0, 10));
	const stops = Array.from({ length: 50 }, (_, index) => ({ id: `s${index}`, coordinates: [10 + index / 100, 0] as [number, number], serviceMinutes: 20, ...(index ? { dates } : {}) }));
	// Time this process worked, so other work on the machine does not count. It took 13 s once.
	const started = process.cpuUsage();
	const plan = await mapboxOptimize('owner', { costSource: 'straight', stops, days: { dayStart: '08:00', dayEnd: '17:00', dates } });
	const { user, system } = process.cpuUsage(started);
	assert.equal(plan.orderedStopIds.length, 50);
	assert.ok((user + system) / 1000 < 5_000, `${(user + system) / 1000} ms`);
});

test('a clock that runs out ends the search, never the plan', async t => {
	const dates = ['2027-01-04', '2027-01-05', '2027-01-07', '2027-01-08', '2027-01-11', '2027-01-12'];
	const stops = Array.from({ length: 60 }, (_, index) => ({
		id: `s${index}`, coordinates: [10 + (index * 37 % 60) / 300, (index * 23 % 60) / 300] as [number, number],
		...(index ? { serviceMinutes: 20 } : {}), ...(index % 3 ? { priority: index % 3 } : {}), ...(index % 5 === 1 ? { dates: [dates[index % 6]] } : {})
	}));
	const rules = [{ before: 's7', after: 's8' }, { before: 's20', after: 's10' }];
	const days = { dayStart: '08:00', dayEnd: '17:00', dates };
	const requests: ScheduleInput[] = [
		{ stops, rules, priorityMode: 'tiered', days }, { stops, rules, priorityMode: 'prefer', days }, { stops, priorityMode: 'strict', days },
		{ stops, rules, priorityMode: 'prefer', fixedStart: false, days }, { stops: stops.map(({ dates: _, ...stop }) => stop), rules, priorityMode: 'prefer' }
	];
	for (const input of requests) {
		// A clock that stands still: a busy machine must not reach the limit here.
		const still = t.mock.method(Date, 'now', () => 0);
		assert.equal('budgetReached' in await mapboxOptimize('owner', { costSource: 'straight', ...input }, fetch, undefined, undefined, here()), false);
		still.mock.restore();
		let clock = 0;
		// Every look at the clock takes a second, until 10 s: past the time for searching, inside HOST_RUN_MS.
		const slow = t.mock.method(Date, 'now', () => clock = Math.min(clock + 1_000, 10_000));
		const plan: any = await mapboxOptimize('owner', { costSource: 'straight', ...input }, fetch, undefined, undefined, here());
		slow.mock.restore();
		assert.ok(clock > SERVER_HOLD_MS && clock < HOST_RUN_MS);
		assert.equal(plan.budgetReached, true);
		assert.deepEqual(verifySchedulePlanIndependently(input, plan), []);
		assert.equal(plan.orderedStopIds.length + (plan.unassigned?.length ?? 0), stops.length);
	}
});

test('optimize answers 503 when the work guard trips while pricing or first placing stops', async () => {
	const apart = Array.from({ length: 60 }, (_, index) => ({ id: `s${index}`, coordinates: [index, 0] }));
	const together = apart.map(stop => ({ ...stop, coordinates: [144, -37] }));
	for (const stops of [apart, together]) {
		let clock = 0;
		const held = createWorkGuard({ holdMs: SERVER_HOLD_MS, now: () => clock += SERVER_HOLD_MS + 1 });
		const full = createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes: () => 0 });
		for (const [guard, message] of [[held, /in time/], [full, /free memory/]] as const) {
			const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', stops }), (ownerId, input, signal) => mapboxOptimize(ownerId, input, fetch, undefined, signal, here(guard)), dependencies);
			assert.equal(response.status, 503);
			assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
			const body = await response.json();
			assert.deepEqual(Object.keys(body), ['ok', 'error']);
			assert.equal(body.ok, false);
			assert.match(body.error, message);
		}
	}
});

const optimize = async (input: object) => {
	const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', ...input }), mapOperation, dependencies);
	return { status: response.status, text: await response.text() };
};

test('without days the reply is exactly the 1.4.0 reply', async () => {
	const stops = [{ id: 'depot', coordinates: [144.96, -37.81] }, { id: 'keys', coordinates: [144.97, -37.82], serviceMinutes: 5 }, { id: 'job', coordinates: [144.98, -37.8], serviceMinutes: 40, bufferMinutes: 10, window: { start: '09:00', end: '11:00' } }];
	const { text } = await optimize({ stops, departAt: '08:30' });
	assert.equal(text, '{"ok":true,"orderedStopIds":["depot","keys","job"],"geometry":{"type":"LineString","coordinates":[[144.96,-37.81],[144.97,-37.82],[144.98,-37.8],[144.96,-37.81]]},"distanceMeters":7653.9,"durationSeconds":688.8,"schedule":[{"id":"depot","arrive":"08:30","start":"08:30","depart":"08:30","waitMinutes":0,"lateMinutes":0,"travelMinutesFromPrevious":0,"distanceMetersFromPrevious":0},{"id":"keys","arrive":"08:33","start":"08:33","depart":"08:38","waitMinutes":0,"lateMinutes":0,"travelMinutesFromPrevious":2.8,"distanceMetersFromPrevious":1842.2},{"id":"job","arrive":"08:42","start":"09:00","depart":"09:50","waitMinutes":17.6,"lateMinutes":0,"travelMinutesFromPrevious":4.7,"distanceMetersFromPrevious":3108.5}],"legs":[{"from":"depot","to":"keys","travelMinutes":2.8,"distanceMeters":1842.2},{"from":"keys","to":"job","travelMinutes":4.7,"distanceMeters":3108.5},{"from":"job","to":"depot","travelMinutes":4.1,"distanceMeters":2703.2}],"totals":{"travelMinutes":11.5,"serviceMinutes":45,"bufferMinutes":10,"waitMinutes":17.6,"lateMinutes":0,"finish":"09:54","distanceMeters":7653.9},"violations":[],"costSource":"straight","solver":"thingtime-route-order","cachePolicy":"storable","notice":"Times and distances are straight-line estimates, not road directions."}');
	assert.equal((await optimize({ stops, departAt: '08:30', days: null })).text, text);
});

test('days split 51 jobs into labelled working days that add up', async () => {
	const stops = Array.from({ length: 52 }, (_, index) => ({ id: `s${index}`, coordinates: [145 + (index % 6) * 0.03 + (index * 7 % 11) / 2000, -37.8 - (index % 5) * 0.02], ...(index ? { serviceMinutes: 30 } : {}) }));
	const { status, text } = await optimize({ stops, days: { dayStart: '07:00', dayEnd: '17:00', breakMinutes: 30, startDate: '2027-01-07', skipWeekdays: [0, 6] } });
	assert.equal(status, 200);
	const body = JSON.parse(text);
	assert.deepEqual(body.unassigned, []);
	assert.deepEqual(body.days.map((day: any) => day.stopIds).flat(), body.orderedStopIds);
	assert.equal(new Set(body.orderedStopIds).size, 52);
	// Thursday, Friday, then the weekend is passed over.
	assert.deepEqual(body.days.slice(0, 3).map((day: any) => day.date), ['2027-01-07', '2027-01-08', '2027-01-11']);
	const minutes = (time: string) => Number(time.slice(0, -3)) * 60 + Number(time.slice(-2));
	for (const [index, day] of body.days.entries()) {
		assert.equal(day.index, index);
		assert.equal(day.start, '07:00');
		assert.ok(day.end <= '17:00');
		assert.equal(minutes(day.break.end) - minutes(day.break.start), 30);
		assert.ok(Math.abs(minutes(day.end) - 420 - day.travelMinutes - day.serviceMinutes - day.bufferMinutes - day.waitMinutes - 30) < 1.1);
		assert.deepEqual(body.schedule.filter((visit: any) => visit.day === index).map((visit: any) => visit.id), day.stopIds);
		const legs = body.legs.filter((leg: any) => leg.day === index);
		assert.equal(legs[0].from, 's0');
		assert.equal(legs.at(-1).to, 's0');
		assert.deepEqual([day.geometry.coordinates[0], day.geometry.coordinates.at(-1)], [stops[0].coordinates, stops[0].coordinates]);
	}
	assert.ok(Math.abs(body.days.reduce((sum: number, day: any) => sum + day.distanceMeters, 0) - body.totals.distanceMeters) < 1);
	assert.equal(body.totals.finish, body.days.at(-1).end);
});

test('maxMinutesPerDay alone starts at departAt, and what does not fit is listed', async () => {
	const stops = ['base', 'a', 'b', 'c', 'huge'].map(id => ({ id, coordinates: [145, -37], serviceMinutes: id === 'base' ? 0 : id === 'huge' ? 121 : 60 }));
	const body = JSON.parse((await optimize({ stops, departAt: '09:00', roundtrip: false, fixedEnd: false, days: { maxMinutesPerDay: 120 } })).text);
	assert.deepEqual(body.days.map((day: any) => [day.start, day.end, day.stopIds]), [['09:00', '11:00', ['base', 'a', 'b']], ['09:00', '10:00', ['c']]]);
	assert.ok(!('date' in body.days[0]) && !('break' in body.days[0]));
	assert.deepEqual(body.unassigned, [{ stopId: 'huge', reason: 'too-long' }]);
	assert.equal(body.totals.serviceMinutes, 180);
	const start = JSON.parse((await optimize({ stops: stops.map(stop => ({ ...stop, serviceMinutes: 121 })), days: { maxMinutesPerDay: 120 } })).text);
	assert.deepEqual([start.days, start.orderedStopIds, start.unassigned.length], [[], [], 5]);
});

/** Synthetic jobs with every 1.5.0 constraint. */
const jobs = (count: number) => Array.from({ length: count }, (_, index) => ({
	id: `j${index * 7 % count}`, coordinates: [145 + (index * 37 % 101) / 500, -37.8 - (index * 53 % 89) / 600],
	...(index ? { serviceMinutes: 20 + index % 4 * 10 } : {}), ...(index % 6 === 1 ? { bufferMinutes: 5 } : {}),
	...(index % 5 === 2 ? { priority: 1 + index % 3 } : {}), ...(index % 7 === 3 ? { window: { start: '08:00', end: '12:00' } } : {})
}));

test('prefer and strict requests without the 1.6.0 fields answer byte for byte as 1.5.0 did', async () => {
	// Few enough to finish well before the search's clock, so a slow machine answers the same.
	const stops = jobs(13);
	const days = { dayStart: '07:00', dayEnd: '12:00', breakMinutes: 30, startDate: '2027-01-07', skipWeekdays: [0, 6] };
	const rules = [{ before: stops[9].id, after: stops[4].id }, { before: stops[12].id, after: stops[7].id }];
	const cases: [object, string][] = [
		[{}, 'db2bcf410e1fdc1b'],
		[{ priorityMode: 'strict', roundtrip: false }, '03d2b724265f488d'],
		[{ rules, fixedStart: false }, '355559151b8bbb41'],
		[{ days }, '6da253b9cf705f6a'],
		[{ days, priorityMode: 'strict', roundtrip: false }, '07acf4857abcc3f4'],
		[{ days: { ...days, maxDays: 2 }, rules }, 'f037be3ccf909c06'],
		[{ days: { maxMinutesPerDay: 200 }, fixedStart: false, departAt: '09:30' }, 'e0860c2f71f54c26']
	];
	for (const [input, expected] of cases) {
		const { status, text } = await optimize({ stops, ...input });
		assert.equal(status, 200);
		// Since 1.12.0 a straight-line answer may be saved. Nothing else differs, so the 1.5.0 hashes stay.
		assert.equal(text.split('"cachePolicy":"storable"').length, 2);
		assert.equal(createHash('sha256').update(text.replace('"cachePolicy":"storable"', '"cachePolicy":"transient"')).digest('hex').slice(0, 16), expected, `${JSON.stringify(input)} now answers ${text}`);
	}
});

test('days.fill front fills the days from the first one on, and driving is the reply without it', async () => {
	// The most important job, then four in a line; a degree is about four and a half hours at 40 km/h.
	const stops = [0, 0.4, 0.95, 1.5, 2.05].map((east, index) => ({ id: `job ${index}`, coordinates: [east, 0], serviceMinutes: 30, priority: index ? 2 : 1 }));
	const hours = { dayStart: '07:00', dayEnd: '17:00', breakMinutes: 30, returnToStart: false };
	for (const days of [hours, { ...hours, startDate: '2027-01-04' }, { ...hours, dates: ['2027-01-04', '2027-01-05', '2027-01-06'] }]) for (const priorityMode of ['strict', 'tiered']) {
		const ask = async (more: object) => (await optimize({ stops, roundtrip: false, fixedStart: false, fixedEnd: false, priorityMode, days: { ...days, ...more } })).text;
		const text = await ask({});
		assert.equal(await ask({ fill: 'driving' }), text);
		const [driving, front] = [text, await ask({ fill: 'front' })].map(reply => JSON.parse(reply));
		assert.deepEqual(driving.days.map((day: any) => [day.start, day.end, day.break.start, day.stopIds.length]).at(0), ['07:00', '08:00', '07:30', 1]);
		assert.ok(front.days.length === driving.days.length && front.days[0].stopIds.length > 1, JSON.stringify(front.days));
		assert.deepEqual([Object.keys(front), Object.keys(front.days[0])], [Object.keys(driving), Object.keys(driving.days[0])]);
	}
});

test('days with several windows: work stays inside them, and one window is the same as dayStart and dayEnd', async () => {
	// A degree is about four and a half hours at 40 km/h, so these jobs are 27 minutes apart.
	const stops = [0, 0.1, 0.2, 0.3].map((east, index) => ({ id: `job ${index}`, coordinates: [east, 0], ...(index ? { serviceMinutes: 90 } : {}) }));
	const plan = async (days: object) => { const { status, text } = await optimize({ stops, days: { returnToStart: false, ...days } }); assert.equal(status, 200, text); return { text, body: JSON.parse(text) }; };
	const morning = { start: '08:00', end: '12:00' };
	const evening = { start: '16:00', end: '20:00' };
	const { body } = await plan({ windows: [evening, morning], breakMinutes: 30, startDate: '2027-01-04' });
	assert.deepEqual(body.schedule.map((visit: any) => [visit.id, visit.arrive, visit.start, visit.depart, visit.waitMinutes]), [
		['job 0', '08:00', '08:00', '08:00', 0], ['job 1', '08:22', '08:22', '09:52', 0], ['job 2', '10:13', '10:13', '11:43', 0], ['job 3', '16:22', '16:22', '17:52', 0]
	]);
	// The time off in between is the break.
	assert.deepEqual(body.days.map((day: any) => [day.date, day.start, day.end, day.break]), [['2027-01-04', '08:00', '17:52', undefined]]);
	const one = { windows: [{ start: '08:00', end: '13:00' }], breakMinutes: 30 };
	assert.equal((await plan(one)).text, (await plan({ dayStart: '08:00', dayEnd: '13:00', breakMinutes: 30 })).text);
	// A date has windows or hours of its own; the others keep those of `days`. Free time leaves out the time off.
	const dates = ['2027-01-04', { date: '2027-01-05', windows: [{ start: '09:00', end: '11:00' }, { start: '13:00', end: '15:00' }] }, { date: '2027-01-06', dayStart: '07:00', dayEnd: '10:00' }];
	const listed = (await plan({ windows: [{ start: '08:00', end: '09:00' }, { start: '10:00', end: '12:00' }], dates })).body;
	assert.deepEqual(listed.days.map((day: any) => [day.date, day.start, day.stopIds.length, day.end, day.freeMinutes]), [['2027-01-04', '08:00', 2, '11:30', 30], ['2027-01-05', '09:00', 1, '10:52', 128.3], ['2027-01-06', '07:00', 1, '09:35', 25]]);
	// Full days first works with windows too.
	const front = (await plan({ windows: [{ start: '08:00', end: '09:00' }, { start: '10:00', end: '12:00' }], dates, fill: 'front' })).body;
	assert.deepEqual([front.days.length <= listed.days.length, front.unassigned], [true, []]);
	const plain = (await plan({ dayStart: '07:00', dayEnd: '10:00', dates: dates.slice(1).reverse() })).body;
	assert.deepEqual(plain.days.map((day: any) => day.start), ['09:00', '07:00']);
});

test('days.continueFromLastStop: the next day starts at the last stop, and without it nothing changes', async () => {
	// A degree is about four and a half hours at 40 km/h.
	const stops = [0, 0.5, 1, 1.5].map((east, index) => ({ id: `job ${index}`, coordinates: [east, 0], ...(index ? { serviceMinutes: 120 } : {}) }));
	const ask = async (more: object, days: object = { startDate: '2027-01-08', skipWeekdays: [0, 6] }) => { const { status, text } = await optimize({ stops, days: { dayStart: '08:00', dayEnd: '18:00', ...days, ...more } }); assert.equal(status, 200, text); return text; };
	for (const days of [undefined, { startDate: '2027-01-08' }, { dates: ['2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11'] }]) {
		const text = await ask({}, days);
		for (const continueFromLastStop of [false, null, []]) assert.equal(await ask({ continueFromLastStop }, days), text);
	}
	for (const continueFromLastStop of [true, [0, 1, 2, 9]]) {
		const { days, legs, schedule, unassigned, geometry } = JSON.parse(await ask({ continueFromLastStop }));
		assert.deepEqual([unassigned, days.length], [[], 2]);
		// Over the weekend, which is skipped, somebody stays at the last stop of Friday.
		assert.deepEqual(days.map((day: any) => [day.date, 'from' in day, day.from]), [['2027-01-08', false, undefined], ['2027-01-11', true, days[0].stopIds.at(-1)]]);
		const [first, second] = [0, 1].map(day => legs.filter((leg: any) => leg.day === day));
		assert.ok(first.every((leg: any) => leg.to !== 'job 0'));
		assert.deepEqual([second[0].from, second[0].to, second.at(-1).to], [days[1].from, days[1].stopIds[0], 'job 0']);
		const next = schedule.find((visit: any) => visit.id === days[1].stopIds[0]);
		assert.deepEqual([next.travelMinutesFromPrevious, next.distanceMetersFromPrevious], [second[0].travelMinutes, second[0].distanceMeters]);
		const at = (id: string) => stops.find(stop => stop.id === id)!.coordinates;
		assert.deepEqual(days.map((day: any) => day.geometry.coordinates), [days[0].stopIds.map(at), [at(days[1].from), ...days[1].stopIds.map(at), at('job 0')]]);
		// Nobody jumps from one day to the next any more.
		assert.deepEqual(geometry.coordinates, days.flatMap((day: any) => day.geometry.coordinates));
	}
});

test('optimize plans listed free days with must-do dates and priority levels', async () => {
	const optimize = async (input: object) => {
		const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', ...input }), mapOperation, dependencies);
		const body = await response.json();
		assert.equal(response.status, 200, body.error);
		return body;
	};
	const stop = (id: string, more: object = {}) => ({ id, coordinates: [144, -37], ...more });
	const listed = await optimize({
		stops: [stop('depot'), stop('a', { serviceMinutes: 150, dates: ['2027-01-07'] }), stop('b', { serviceMinutes: 150 }), stop('c', { serviceMinutes: 150, latestDate: '2026-12-31' }), stop('d', { serviceMinutes: 150, dates: [] })],
		days: { dayStart: '07:00', dayEnd: '15:00', breakMinutes: 30, dates: ['2027-01-08', '2027-01-07', { date: '2027-01-01', dayEnd: '10:00' }, { date: '2027-01-02', dayEnd: '08:00', breakMinutes: 0 }] }
	});
	assert.deepEqual(listed.days.map(({ index, date, stopIds, start, end, freeMinutes }: any) => [index, date, stopIds, start, end, freeMinutes]), [
		[0, '2027-01-01', ['depot', 'b'], '07:00', '10:00', 0], [1, '2027-01-02', [], '07:00', '07:00', 60], [2, '2027-01-07', ['a', 'd'], '07:00', '12:30', 150]
	]);
	assert.deepEqual(listed.schedule.map(({ id, day, date }: any) => [id, day, date]), [['depot', 0, '2027-01-01'], ['b', 0, '2027-01-01'], ['a', 2, '2027-01-07'], ['d', 2, '2027-01-07']]);
	assert.deepEqual(listed.unassigned, [{ stopId: 'c', reason: 'date' }]);
	assert.ok(listed.schedule.every((visit: object) => !('priorityDelay' in visit)));

	// The same words with a start date: skipped weekdays are no working days, and unused days are not listed.
	const from = await optimize({
		stops: [stop('depot'), stop('sat', { dates: ['2027-01-09'] }), stop('mon', { dates: ['2027-01-09', '2027-01-11'] }), stop('later', { earliestDate: '2030-01-05' }), stop('any')],
		days: { maxMinutesPerDay: 480, startDate: '2027-01-08', skipWeekdays: [0, 6] }
	});
	assert.deepEqual(from.days.map(({ date, stopIds }: any) => [date, stopIds]), [['2027-01-08', ['depot', 'any']], ['2027-01-11', ['mon']], ['2030-01-07', ['later']]]);
	assert.deepEqual(from.unassigned, [{ stopId: 'sat', reason: 'date' }]);

	const line = [stop('depot'), stop('low', { coordinates: [144.1, -37], serviceMinutes: 20 }), stop('near', { coordinates: [144.05, -37], priority: 1 }), stop('far', { coordinates: [144.15, -37], priority: 1 })];
	const tiered = { stops: line, priorityMode: 'tiered', roundtrip: false, fixedEnd: false };
	const oneDay = await optimize(tiered);
	assert.deepEqual([oneDay.orderedStopIds, 'days' in oneDay], [['depot', 'near', 'low', 'far'], false]);
	assert.deepEqual(oneDay.schedule.map(({ priorityDelay }: any) => priorityDelay), [undefined, undefined, undefined, { days: 0, minutes: 20 }]);
	assert.deepEqual((await optimize({ ...tiered, priorityTolerance: { minutes: 10 } })).orderedStopIds, ['depot', 'near', 'far', 'low']);
	const days = await optimize({ ...tiered, days: { dayStart: '07:00', dayEnd: '08:00', dates: ['2027-01-07', '2027-01-08'] } });
	assert.deepEqual(days.days.map(({ stopIds }: any) => stopIds), [['depot', 'near', 'low', 'far']]);
	// Without days a window can be missed, as in the other modes: the stop is late, not left out.
	const late = line.map(entry => entry.id === 'far' ? { ...entry, window: { end: '08:01' } } : entry);
	for (const priorityMode of ['tiered', 'prefer']) {
		const missed = await optimize({ ...tiered, stops: late, priorityMode });
		assert.deepEqual([missed.orderedStopIds.length, missed.schedule.filter(({ lateMinutes }: any) => lateMinutes > 0).map(({ id }: any) => id)], [4, ['far']]);
	}
});

test('a date changes only the hours it names, and a day of tolerance is the next free day', async () => {
	const optimize = async (input: object) => {
		const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', ...input }), mapOperation, dependencies);
		const body = await response.json();
		assert.equal(response.status, 200, body.error);
		return body;
	};
	const stop = (id: string, more: object = {}) => ({ id, coordinates: [144, -37], ...more });
	// One job of an hour on each day; the rest of the day is free.
	const dates = ['2027-01-04', { date: '2027-01-05', dayEnd: '10:00' }, { date: '2027-01-06', maxMinutesPerDay: 90 }, { date: '2027-01-07', dayStart: '12:00' }, { date: '2027-01-08', breakMinutes: 0 }, { date: '2027-01-11', dayEnd: '15:00', maxMinutesPerDay: 600 }];
	const hours = await optimize({
		stops: [stop('depot'), ...dates.map((entry: any) => stop(`job ${entry.date ?? entry}`, { serviceMinutes: 60, dates: [entry.date ?? entry] }))],
		days: { dayStart: '08:00', dayEnd: '18:00', maxMinutesPerDay: 480, breakMinutes: 30, dates }
	});
	assert.deepEqual(hours.days.map(({ start, freeMinutes, break: rest }: any) => [start, freeMinutes, !!rest]), [
		['08:00', 390, true], ['08:00', 30, true], ['08:00', 0, true], ['12:00', 270, true], ['08:00', 420, false], ['08:00', 330, true]
	]);

	// The long job only fits on the first date, so the important one moves to the next free day, months later.
	const slip = (priorityTolerance?: object, count = 1) => optimize({
		stops: [stop('depot'), stop('long', { serviceMinutes: 420 }), ...Array.from({ length: count }, (_, index) => stop(`first ${index}`, { serviceMinutes: 120, priority: 1 }))], priorityMode: 'tiered', priorityTolerance,
		days: { dayStart: '08:00', dayEnd: '10:00', dates: [{ date: '2027-01-04', dayEnd: '16:00' }, '2027-03-01', '2027-06-01'] }
	});
	assert.deepEqual((await slip()).unassigned, [{ stopId: 'long', reason: 'max-days' }]);
	const moved = await slip({ days: 1 });
	assert.deepEqual(moved.schedule.map(({ id, date, priorityDelay }: any) => [id, date, priorityDelay]), [['depot', '2027-01-04', undefined], ['long', '2027-01-04', undefined], ['first 0', '2027-03-01', { days: 1, minutes: 0 }]]);
	// Two of them need two days of tolerance.
	assert.deepEqual([(await slip({ days: 1 }, 2)).unassigned.length, (await slip({ days: 2 }, 2)).unassigned.length], [1, 0]);

	// Dates that leave no day are no mistake in the request.
	const none = await optimize({ stops: [stop('depot'), stop('a', { earliestDate: '2027-01-05', latestDate: '2027-01-04' }), stop('b', { dates: ['2027-02-01'] })], days: { maxMinutesPerDay: 60, dates: ['2027-01-04', '2027-01-05'] } });
	assert.deepEqual(none.unassigned, [{ stopId: 'a', reason: 'date' }, { stopId: 'b', reason: 'date' }]);
});

test('must-do dates count working days the same way the plan does', async () => {
	// Every date for six weeks, against every set of skipped weekdays that leaves one.
	const day = (offset: number) => new Date(Date.UTC(2027, 1, 20 + offset)).toISOString().split('T')[0];
	const dates = Array.from({ length: 42 }, (_, offset) => day(offset));
	for (const skipWeekdays of [[], [0], [0, 6], [1, 2, 3, 4, 5], [0, 1, 2, 3, 5, 6], [3, 3]]) {
		const stops = [{ id: 'depot', coordinates: [144, -37] }, ...dates.map((date, index) => ({ id: date, coordinates: [144, -37], ...(index % 3 ? { dates: [date] } : { earliestDate: date, latestDate: date }) }))];
		const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', stops, days: { maxMinutesPerDay: 60, startDate: day(2), skipWeekdays } }), mapOperation, dependencies);
		const body = await response.json();
		const works = dates.filter((date, index) => index >= 2 && !skipWeekdays.includes(new Date(date).getUTCDay()));
		assert.deepEqual(body.days.map(({ date, stopIds }: any) => [date, stopIds.filter((id: string) => id !== 'depot')]), works.map(date => [date, [date]]));
		assert.deepEqual(body.unassigned.map(({ stopId, reason }: any) => [stopId, reason]), dates.filter(date => !works.includes(date)).map(date => [date, 'date']));
	}
});
