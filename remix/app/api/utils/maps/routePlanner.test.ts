import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { HOST_RUN_MS, WorkGuardError } from '../../../utils/workGuard';
import { sharedNow } from '../serverWorkGuard';
import { mapboxOptimize, MapsError } from './mapbox';
import type { RouteAnswer, RouteWork } from './routeCalculation';
import { createRoutePlanner, planRoute } from './routePlanner';
import { routeThreadsStart, startRoute } from './routeWorker';

const settle = () => new Promise(resolve => setImmediate(resolve));
const work = (count: number, dates = 0): RouteWork => ({
	costs: { places: Array.from({ length: count }, (_, index) => [10 + (index * 37 % 101) / 100, (index * 53 % 97) / 100]), kmh: 40 },
	stops: Array.from({ length: count }, (_, location) => ({ location, serviceSeconds: 1200 })), rules: [], inputOrder: Array.from({ length: count }, (_, index) => index),
	fixedStart: true, fixedEnd: false, roundtrip: true, departAt: 28_800, priorityMode: 'prefer',
	days: dates ? { start: 28_800, end: 61_200, breakSeconds: 0, returnToStart: true, maxDays: Infinity, each: Array.from({ length: dates }, (_, day) => ({ start: 28_800 + day, end: 61_200, breakSeconds: 0 })) } : null
});
const ORDINARY = work(100);
const LARGE = work(100, 50_000);
const answer: RouteAnswer = { runs: [], unassigned: [], delays: [], budgetReached: false };
const soon = () => sharedNow() + HOST_RUN_MS;

/** A planner whose threads are only written down. `finish` ends the one with that number. */
function pretend(options: Parameters<typeof createRoutePlanner>[0] = {}) {
	const routes: { work: RouteWork; ends: Float64Array; heap: number; stopped: boolean; finish: () => void }[] = [];
	const plan = createRoutePlanner({
		now: () => 0, freeBytes: () => 2048 * 1024 * 1024, crowded: () => false, ...options,
		load: async () => ({ startRoute: (work: RouteWork, ends: Float64Array, heap: number) => {
			let finish!: () => void;
			const promise = new Promise<RouteAnswer>(resolve => { finish = () => resolve(answer); });
			const route = { work, ends, heap, stopped: false, finish };
			routes.push(route);
			return { answer: promise, stop: async () => { route.stopped = true; } };
		} })
	});
	const ask = (ownerId: string, signal?: AbortSignal, size = LARGE) => {
		const own = { ...size };
		const reply = plan(ownerId, own, HOST_RUN_MS, signal);
		reply.catch(() => {});
		return Object.assign(reply, { started: () => routes.some(route => route.work === own) });
	};
	return { routes, ask };
}

test('a large plan leaves the process free: a second request is answered long before it', async () => {
	const done: string[] = [];
	let longest = 0;
	let last = performance.now();
	const watch = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 5);
	const began = performance.now();
	const large = planRoute('one', work(1500, 3000), soon()).then(plan => { done.push('large'); return plan; });
	// The same person, somebody else, and a route small enough to be planned in this process.
	const others = [planRoute('one', work(40), soon()), planRoute('two', work(40), soon()), planRoute('two', work(8), soon())].map(reply => reply.then(() => done.push('other')));
	await Promise.all(others);
	assert.deepEqual(done, ['other', 'other', 'other']);
	const plan = await large;
	const took = performance.now() - began;
	clearInterval(watch);
	assert.equal(plan.runs.flatMap(run => run.visits).length + plan.unassigned.length, 1500);
	// In this process, the calculation would be one gap of nearly the whole time.
	assert.ok(longest < took / 4, `held for ${longest} of ${took} ms`);
});

test('a thread gives the answer that this process gives', async t => {
	const here = createRoutePlanner({ load: async () => ({ startRoute: (work: RouteWork) => ({ answer: calculate(work), stop: async () => {} }) }) });
	const { calculateRoute } = await import('./routeCalculation');
	const { createWorkGuard } = await import('../../../utils/workGuard');
	const calculate = async (work: RouteWork) => calculateRoute(work, createWorkGuard({ holdMs: HOST_RUN_MS }));
	for (const input of [work(30), work(30, 20), { ...work(30, 5), priorityMode: 'tiered' as const }]) {
		const [first, second] = [await planRoute('one', input, soon()), await here('one', input, soon())];
		// A busy machine can end a search early.
		if (first.budgetReached || second.budgetReached) t.diagnostic('not compared: out of time'); else assert.deepEqual(first, second);
	}
});

test('a calculation that breaks fails alone, and the next one is planned', async () => {
	const broken = planRoute('one', { ...work(30), stops: work(30).stops.map(() => null as any) }, soon());
	const next = planRoute('one', work(30), soon());
	await assert.rejects(broken, TypeError);
	assert.equal((await next).runs[0].visits.length, 30);
	const response = await mapboxOptimize('one', { costSource: 'straight', stops: Array.from({ length: 30 }, (_, index) => ({ id: `s${index}`, coordinates: [index, 0] })) }, fetch, undefined, undefined, async () => { throw new TypeError('PRIVATE detail'); }).catch(error => error);
	assert.ok(response instanceof TypeError && !(response instanceof MapsError), 'mapRoute() answers this with its own words');
});

test('a thread that is out of time or memory says which', async () => {
	await assert.rejects(planRoute('one', work(1500), sharedNow()), (error: any) => error instanceof WorkGuardError && error.reason === 'time');
	const outOfMemory = (error: any) => error instanceof WorkGuardError && error.reason === 'memory';
	for (const megabytes of [400, 1]) await assert.rejects(createRoutePlanner({ freeBytes: () => megabytes * 1024 * 1024 })('one', work(1500), soon()), outOfMemory);
});

test('a client that leaves stops its calculation, or never starts it', async () => {
	const { routes, ask } = pretend();
	const [running, waiting] = [new AbortController(), new AbortController()];
	const first = ask('one', running.signal);
	const second = ask('two', waiting.signal);
	const third = ask('three');
	await settle();
	waiting.abort();
	await assert.rejects(second, { name: 'AbortError' });
	running.abort();
	await assert.rejects(first, { name: 'AbortError' });
	await settle();
	assert.equal(routes[0].stopped, true);
	assert.deepEqual([second.started(), third.started()], [false, true]);
	await assert.rejects(ask('four', AbortSignal.abort()), { name: 'AbortError' });
	routes[1].finish();
	assert.deepEqual(await third, answer);

	// The same with a real thread: the turn is free again at once.
	const leaves = new AbortController();
	const long = planRoute('one', work(1500, 3000), soon(), leaves.signal);
	setTimeout(() => leaves.abort(), 100);
	await assert.rejects(long, { name: 'AbortError' });
	await assert.rejects(mapboxOptimize('one', { costSource: 'straight', stops: Array.from({ length: 30 }, (_, index) => ({ id: `s${index}`, coordinates: [index, 0] })) }, fetch, undefined, AbortSignal.abort()), { status: 499 });
});

test('people take turns, however many requests one of them has', async () => {
	const { routes, ask } = pretend();
	const replies = [ask('one'), ask('one'), ask('one'), ask('two'), ask('two'), ask('three')];
	const order: number[] = [];
	for (let turn = 0; turn < replies.length; turn++) {
		await settle();
		assert.equal(routes.length, turn + 1, 'one at a time');
		order.push(replies.findIndex((reply, index) => reply.started() && !order.includes(index)));
		routes[turn].finish();
	}
	await Promise.all(replies);
	assert.deepEqual(order, [0, 1, 3, 5, 2, 4]);
});

test('an ordinary route does not wait for a very large one', async () => {
	const { routes, ask } = pretend();
	const [large, ordinary] = [ask('one'), ask('one', undefined, ORDINARY)];
	await settle();
	assert.deepEqual([large.started(), ordinary.started()], [true, true]);
	assert.deepEqual(routes.map(route => route.heap / 1024 / 1024), [1792, 256]);
});

test('a calculation gets a third of the time when somebody else waits, and all of it otherwise', async () => {
	const { routes, ask } = pretend();
	ask('one');
	ask('one');
	await settle();
	assert.equal(routes[0].ends[0], HOST_RUN_MS);
	ask('two');
	assert.equal(routes[0].ends[0], HOST_RUN_MS / 3);
	routes[0].finish();
	await settle();
	assert.equal(routes[1].ends[0], HOST_RUN_MS / 3, 'the other person is still waiting');
});

test('without memory for more waiting, the person with the most waiting loses the newest', async () => {
	let full = false;
	const { ask } = pretend({ crowded: () => full });
	const replies = [ask('one'), ask('one'), ask('one')];
	full = true;
	const other = ask('two');
	await assert.rejects(replies[2], (error: any) => error instanceof WorkGuardError && error.reason === 'memory');
	assert.equal(await Promise.race([replies[0], replies[1], other, settle().then(() => 'waiting')]), 'waiting');
});

test('a calculation that does not end by itself is ended before the host ends the request', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const { routes, ask } = pretend();
	const reply = ask('one');
	await settle();
	t.mock.timers.tick(HOST_RUN_MS);
	assert.equal(routes[0].stopped, false);
	t.mock.timers.tick(10_000);
	await assert.rejects(reply, (error: any) => error instanceof WorkGuardError && error.reason === 'time');
	assert.equal(routes[0].stopped, true);
});

test('the calculation only gets numbers and rules', async () => {
	let seen: RouteWork | undefined;
	const roads = (async (url: URL) => {
		const size = url.pathname.split(';').length;
		const table = Array.from({ length: size }, (_, from) => Array.from({ length: size }, (_, to) => from === to ? 0 : 60));
		return Response.json({ code: 'Ok', durations: table, distances: table });
	}) as unknown as typeof fetch;
	const stops = Array.from({ length: 13 }, (_, index) => ({ id: `private-${index}`, coordinates: [10 + index / 100, 0], dates: index ? ['2027-01-04'] : [] }));
	await assert.rejects(mapboxOptimize('owner-1', { vaultId: 'vault-1', stops, days: { dayStart: '08:00', dayEnd: '17:00', dates: ['2027-01-04'] } }, roads, async () => 'sk.synthetic', undefined, async (_owner, work) => { seen = work; throw new Error('enough'); }), /enough/);
	assert.doesNotMatch(JSON.stringify(seen), /private|owner|vault|synthetic|2027/);
	assert.deepEqual(structuredClone(seen), seen);
});
test('without working threads, the process plans the route itself', async t => {
	t.mock.method(console, 'error', () => {});
	const input = work(30, 20);
	// Not compared with another plan: on a busy machine, either search can end early.
	const planned = ({ runs, unassigned }: RouteAnswer) => runs.flatMap(run => run.visits).length + unassigned.length;
	const ends = () => Float64Array.of(soon());
	const script = (code: string) => () => new Worker(code, { eval: true });
	for (const [name, thread] of Object.entries({
		'cannot be made': () => { throw new Error('No threads here.'); },
		'has no file': () => new Worker('/missing/route-worker.mjs'),
		'breaks while it loads': script('throw new Error("broken")'),
		'ends at once': script('')
	})) {
		const route = startRoute(input, ends(), 1024 ** 3, thread);
		assert.equal(planned(await route.answer), 30, name);
		await route.stop();
	}
	assert.equal((console.error as any).mock.callCount(), 4);
	// It then holds the process no longer than before there were threads.
	await assert.rejects(startRoute(input, Float64Array.of(sharedNow()), 1024 ** 3, () => { throw new Error('No threads here.'); }).answer, WorkGuardError);

	// A thread that stays silent.
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const silent = startRoute(input, ends(), 1024 ** 3, script('setInterval(() => {}, 1000)'));
	t.mock.timers.tick(10_000);
	assert.equal(planned(await silent.answer), 30);
	await silent.stop();
	t.mock.timers.reset();
	assert.equal((console.error as any).mock.callCount(), 6);

	// Once a thread works, an error in it fails the route, and a stopped route is not planned again here.
	const later = startRoute(input, ends(), 1024 ** 3, script('require("node:worker_threads").parentPort.postMessage("ready"); setTimeout(() => { throw new Error("broke later"); }, 20)'));
	await assert.rejects(later.answer, /broke later/);
	const left = startRoute(input, ends(), 1024 ** 3, script('setInterval(() => {}, 1000)'));
	const gone = assert.rejects(left.answer, /ended without an answer/);
	await left.stop();
	await gone;
	assert.equal((console.error as any).mock.callCount(), 6);
});

test('the health answer says whether a thread starts, and keeps a no for a minute', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	let made = 0;
	const broken = () => { made++; return new Worker('throw new Error("broken")', { eval: true }); };
	assert.deepEqual(await Promise.all([routeThreadsStart(broken), routeThreadsStart(broken)]), [false, false]);
	assert.equal(made, 1);
	t.mock.timers.tick(59_000);
	assert.equal(await routeThreadsStart(), false);
	t.mock.timers.tick(1000);
	assert.equal(await routeThreadsStart(() => { throw new Error('No threads here.'); }), false);
	t.mock.timers.tick(60_000);
	assert.equal(await routeThreadsStart(), true);
	assert.equal(await routeThreadsStart(broken), true);
	assert.equal(made, 1);
});
