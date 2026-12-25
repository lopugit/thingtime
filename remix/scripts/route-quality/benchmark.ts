// How far are planned routes from good ones? Development only; docs/route-plan-quality.md has the results.
//
//   npm --prefix remix run benchmark:route-quality -- --sizes 20,51 --families plain,windows --seconds 60
//
// --seconds     processor seconds the reference gets for 100 stops (a fifth less for 51, twice as much for 200)
// --jobs        plans made side by side (default 4)
// --references  file that keeps the reference plans: a second run with the same file only runs the solver
// --solver      another mapbox.ts to measure, such as the one of a checkout of main
// --out         file for every single result
// --unlisted    ask for days from a start date, as api.maps 1.5.0 did, instead of listing the free days
// --fill        only compare days.fill driving and front, on --sizes and --seeds routes with priorities
// --check       only check the reference: against exact answers, and with the independent verifier
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { levelOf, referenceInputs, toClock, toSeconds, verifySchedulePlanIndependently, workingDay, type References, type ScheduleInput, type SchedulePlan, type ScheduleStop } from '../../app/api/utils/maps/routeSchedule.independent.verifier';
import { HOST_RUN_MS, createWorkGuard } from '../../app/utils/workGuard';
import { generator, isBetter, referencePlan, scoreOf, type Score, type Travel } from './reference';

type Point = [number, number];
/** `left`: stops left out with priority 1, 2 and 3 and without one. Older files of references do not have it. */
type Measured = { score: Score; seconds: number; meters: number; left?: number[] };
type Result = { id: string; solver: Measured & { ms: number; budgetReached: boolean; problems: number }; reference: Measured & { exact: boolean; problems: number } };

const LAYOUTS = ['suburban', 'regional'] as const;
const KM = 1 / 111.2; // degrees of latitude, and of longitude at the equator

// ---- Made-up work, shaped like that of somebody with a van and a list of jobs.
/** `workHours`: about how much work a good plan gets done in a day, beside the driving. */
type Shape = { random: () => number; whole: (from: number, to: number) => number; stops: ScheduleStop[]; dateOf: (day: number) => string; days: NonNullable<ScheduleInput['days']>; workHours: number };
const levels = ({ random, stops }: Shape) => { for (const stop of stops.slice(1)) { const at = random(); if (at < 0.7) stop.priority = at < 0.2 ? 1 : at < 0.45 ? 2 : 3; } };
const windows = ({ random, whole, stops }: Shape) => { for (const stop of stops.slice(1)) if (random() < 0.25) { const opens = whole(14, 26) / 2; stop.window = { start: toClock(opens * 3600), end: toClock((opens + whole(4, 8) / 2) * 3600) }; } };
const mustDo = ({ random, whole, stops, dateOf }: Shape) => { for (const stop of stops.slice(1)) if (random() < 0.15) stop.dates = [...new Set(Array.from({ length: whole(1, 3) }, () => dateOf(whole(0, Math.max(2, Math.ceil(stops.length / 8))))))]; };
/** One stop in twelve waits for another one. The pairs follow the list, so they never form a loop. */
const rules = ({ random, whole, stops }: Shape) => ({ rules: stops.slice(1, -1).flatMap((stop, at) => random() < 1 / 12 ? [{ before: stop.id, after: stops[whole(at + 2, stops.length - 1)].id }] : []) });
/** Without the rules that the dates make impossible: the operation refuses those. */
const withoutConflicts = ({ stops }: Shape, { rules: pairs }: ReturnType<typeof rules>) => {
	const earliest = new Map(stops.map(stop => [stop.id, [...stop.dates ?? ['']].sort()[0]]));
	return { rules: pairs.filter(({ before, after }) => {
		const { dates } = stops.find(stop => stop.id === after)!;
		const day = dates ? [...dates].sort().find(date => date >= earliest.get(before)!) : [earliest.get(before)!, earliest.get(after)!].sort()[1];
		if (day === undefined) return false;
		if (day > earliest.get(after)!) earliest.set(after, day);
		return true;
	}) };
};
const FAMILIES: Record<string, (shape: Shape) => Partial<ScheduleInput> | void> = {
	plain: () => {},
	'free-start': shape => { shape.stops[0] = { ...shape.stops[1], id: shape.stops[0].id, serviceMinutes: 60 }; return { fixedStart: false }; },
	'fixed-end': () => ({ roundtrip: false, fixedEnd: true }),
	windows,
	dates: mustDo,
	rules,
	prefer: levels,
	// Free days for about nine tenths of the work, so somebody has to stay out.
	'few-days': shape => { levels(shape); const work = shape.stops.reduce((sum, { serviceMinutes = 0 }) => sum + serviceMinutes, 0) / 60; return { days: { ...shape.days, maxDays: Math.max(1, Math.round(work / shape.workHours * 0.9)) } }; },
	strict: shape => { levels(shape); return { priorityMode: 'strict' }; },
	tiered: shape => { levels(shape); return { priorityMode: 'tiered' }; },
	'tiered-a-day-late': shape => { levels(shape); return { priorityMode: 'tiered', priorityTolerance: { days: 1 } }; },
	everything: shape => { levels(shape); windows(shape); mustDo(shape); return { ...withoutConflicts(shape, rules(shape)), priorityMode: 'tiered' }; }
};

export function madeUpInput(family: string, layout: typeof LAYOUTS[number], count: number, seed: number, unlisted = false): ScheduleInput {
	const random = generator([...`${family} ${layout} ${count} ${seed}`].reduce((hash, letter) => Math.imul(hash, 31) + letter.charCodeAt(0) | 0, 7));
	const whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
	const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
	const suburban = layout === 'suburban';
	const [width, height, spread] = suburban ? [36, 36, 1.6] : [220, 160, 1.2];
	const towns = Array.from({ length: Math.max(3, Math.round(count / (suburban ? 7 : 4))) }, (_, rank) => ({ at: [(random() - 0.5) * width, (random() - 0.5) * height] as Point, size: 1 / (1 + rank) ** 0.7 }));
	const pick = () => { let left = random() * towns.reduce((sum, town) => sum + town.size, 0); return towns.find(town => (left -= town.size) <= 0) ?? towns[0]; };
	const known: { town: object; point: Point }[] = [];
	const stops = Array.from({ length: count + 1 }, (_, index): ScheduleStop => {
		if (!index) return { id: 's0', coordinates: [10 - width * 0.35 * KM, -height * 0.35 * KM] };
		const town = pick();
		// In a country town one job in three is another unit at an address that is already on the list.
		const neighbours = known.filter(other => other.town === town);
		const point: Point = !suburban && neighbours.length && random() < 1 / 3 ? neighbours[whole(0, neighbours.length - 1)].point : [10 + (town.at[0] + normal() * spread) * KM, (town.at[1] + normal() * spread) * KM];
		known.push({ town, point });
		return { id: `s${index}`, coordinates: point, serviceMinutes: [30, 30, 45, 60, 60, 90, 120][whole(0, 6)] };
	});
	// 4 January 2027 is a Monday.
	const dateOf = (day: number) => new Date(Date.UTC(2027, 0, 4 + day + 2 * Math.floor(day / 5))).toISOString().slice(0, 10);
	const days = { dayStart: '07:00', dayEnd: '17:00', breakMinutes: 30, ...(unlisted ? { startDate: dateOf(0), skipWeekdays: [0, 6] } : { dates: Array.from({ length: count }, (_, day) => dateOf(day)) }) };
	return { stops, days, ...FAMILIES[family]({ random, whole, stops, dateOf, days, workHours: suburban ? 7.5 : 4.7 }) };
}

/** Roads: a detour of a fifth to a half that differs a little by direction, and faster on longer drives. */
export function roadBetween(from: Point, to: Point): { seconds: number; meters: number } {
	const [across, up] = [to[0] - from[0], to[1] - from[1]].map(degrees => degrees / KM);
	const straight = Math.hypot(across, up);
	if (!straight) return { seconds: 0, meters: 0 };
	const noise = (value: number) => { const wave = Math.sin(value) * 43758.5453; return wave - Math.floor(wave); };
	const both = noise((from[0] + to[0]) * 1299.7 + (from[1] + to[1]) * 7823.3);
	const km = straight * (1.2 + 0.3 * both + 0.03 * noise(from[0] * 911.3 + to[1] * 3571.9));
	return { meters: Math.round(km * 10_000) / 10, seconds: Math.round(km / (25 + 60 * (1 - Math.exp(-km / 20))) * 36_000) / 10 };
}
export const travelOf = (input: ScheduleInput): Travel => {
	const table = input.stops.map(from => input.stops.map(to => roadBetween(from.coordinates, to.coordinates)));
	return { seconds: table.map(row => row.map(leg => leg.seconds)), meters: table.map(row => row.map(leg => leg.meters)) };
};
/** Stands in for Mapbox: the solver is asked the way the app asks it. */
const provider = (async (url: URL) => {
	const [, kind, listed] = /^\/(directions-matrix\/v1|directions\/v5)\/mapbox\/[a-z-]+\/(.+)$/.exec(decodeURIComponent(url.pathname))!;
	const points = listed.split(';').map(point => point.split(',').map(Number) as Point);
	if (kind === 'directions/v5') return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: points } }] });
	const chosen = (name: string) => url.searchParams.get(name)?.split(';').map(at => points[Number(at)]) ?? points;
	const table = chosen('sources').map(from => chosen('destinations').map(to => roadBetween(from, to)));
	return Response.json({ code: 'Ok', durations: table.map(row => row.map(leg => leg.seconds)), distances: table.map(row => row.map(leg => leg.meters)) });
}) as unknown as typeof fetch;

type Solver = (input: ScheduleInput) => Promise<SchedulePlan & { budgetReached?: boolean }>;
/** The solver counts its work, and the clock only stops a slow machine. A clock that stands still makes the answer repeatable. */
export async function loadSolver(path = fileURLToPath(new URL('../../app/api/utils/maps/mapbox.ts', import.meta.url))): Promise<Solver> {
	const { mapboxOptimize } = await import(pathToFileURL(resolve(path)).href);
	// The app calculates in a thread, which has a clock of its own. A solver from before api.maps 1.7.0 has no such file.
	const calculation = resolve(path, '../routeCalculation.ts');
	const { calculateRoute } = existsSync(calculation) ? await import(pathToFileURL(calculation).href) : { calculateRoute: undefined };
	const here = calculateRoute && (async (_owner: string, work: unknown) => calculateRoute(work, createWorkGuard({ holdMs: HOST_RUN_MS })));
	return async input => {
		const { now } = Date;
		Date.now = () => 0;
		try {
			const plan = await mapboxOptimize('owner', { operation: 'optimize', vaultId: 'vault', costSource: 'road', ...input }, provider, async () => 'pk.made-up', undefined, here);
			// A reply with `startDate` leaves out working days without stops, and has no dates in `schedule`
			// without a schedule field. The verifier counts every working day and wants every date.
			const days: any[] = [];
			const moved = plan.days.map((day: any) => {
				for (let free = workingDay(input, days.length)!; free.date !== day.date; free = workingDay(input, days.length)!) days.push({ index: days.length, date: free.date, stopIds: [], start: toClock(free.start), end: toClock(free.start) });
				return days.push({ ...day, index: days.length }) - 1;
			});
			return { ...plan, days, schedule: plan.schedule.map((visit: any) => ({ ...visit, date: plan.days[visit.day].date, day: moved[visit.day] })) };
		} finally { Date.now = now; }
	};
}

/** What a solver promises the more important levels: their days without the less important stops. */
export async function promisesOf(input: ScheduleInput, solve: Solver) {
	const references: References = new Map();
	const promised = new Map<string, number>();
	const own = new Map(input.stops.map(stop => [stop.id, levelOf(stop)]));
	for (const { level, around } of referenceInputs(input)) {
		if (!around) continue;
		const plan = await solve(around);
		references.set(level, { around: plan });
		for (const { id, day } of plan.schedule) if (id !== 's0' && own.get(id) === level) promised.set(id, day! + (input.priorityTolerance?.days ?? 0));
	}
	return { references, promised };
}
export const verified = (input: ScheduleInput, plan: SchedulePlan, references?: References) => verifySchedulePlanIndependently(input, plan, { references, travel: (from, to) => roadBetween(from, to).seconds });

const measured = (input: ScheduleInput, travel: Travel, plan: SchedulePlan): Measured => {
	const levels = plan.unassigned!.map(({ stopId }) => levelOf(input.stops.find(stop => stop.id === stopId)!));
	return { ...scoreOf(input, travel, plan), left: [1, 2, 3, Infinity].map(level => levels.filter(other => other === level).length) };
};

const parts = (id: string) => { const [family, layout, count, seed] = id.split('/'); return { family, layout: layout as typeof LAYOUTS[number], count: Number(count), seed: Number(seed) }; };
const inputOf = (id: string) => { const { family, layout, count, seed } = parts(id); return madeUpInput(family, layout, count, seed, process.argv.includes('--unlisted')); };

async function runSolver(id: string, solve: Solver): Promise<Result['solver']> {
	const input = inputOf(id);
	const travel = travelOf(input);
	const began = performance.now();
	const plan = await solve(input);
	const ms = Math.round(performance.now() - began);
	const references = input.priorityMode === 'tiered' ? (await promisesOf(input, solve)).references : undefined;
	return { ...measured(input, travel, plan), ms, budgetReached: !!plan.budgetReached, problems: verified(input, plan, references).length };
}
/** Tiered plans are made twice: with levels of its own, and with the days the solver promised. The better one counts. */
async function runReference(id: string, solve: Solver, seconds: number): Promise<Result['reference']> {
	const input = inputOf(id);
	const travel = travelOf(input);
	const { count } = parts(id);
	const budget = seconds * (count > 100 ? 2 : count > 51 ? 1 : count > 20 ? 0.8 : 0.3);
	const tiered = input.priorityMode === 'tiered';
	const stages = new Map<number, SchedulePlan>();
	const own = referencePlan(input, travel, tiered ? budget / 2 : budget, { stages });
	const measure = (answer: typeof own, references?: References) => ({ ...measured(input, travel, answer.plan), exact: answer.exact, problems: verified(input, answer.plan, references).length });
	const first = measure(own, tiered ? new Map([...stages].slice(0, -1).map(([level, around]) => [level, { around }])) : undefined);
	if (!tiered) return first;
	const { references, promised } = await promisesOf(input, solve);
	const second = measure(referencePlan(input, travel, budget / 2, { promised }), references);
	return isBetter(second.score, first.score) ? second : first;
}

const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); const middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
const percent = (value: number) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;
/** One line for each group: how much more the solver uses than the reference. */
function table(results: Result[], label: string, groupOf: (result: Result) => string) {
	const groups = new Map<string, Result[]>();
	for (const result of results) groups.set(groupOf(result), [...groups.get(groupOf(result)) ?? [], result]);
	const lines = [...groups, ['all', results] as const].map(([name, some]) => {
		const sum = (value: (result: Result) => number) => some.reduce((total, result) => total + value(result), 0);
		const gaps = (value: (some: Measured) => number) => some.map(({ solver, reference }) => value(solver) / value(reference) - 1);
		const [far, long, cost] = [(some: Measured) => some.meters, (some: Measured) => some.seconds, (some: Measured) => some.score[2]].map(gaps);
		return `| ${name} | ${some.length} | ${sum(({ solver }) => solver.score[1])} / ${sum(({ reference }) => reference.score[1])} | ${some.filter(({ solver, reference }) => solver.score[1] > reference.score[1]).length} | ${percent(median(far))} | ${percent(Math.max(...far))} | ${percent(median(long))} | ${percent(median(cost))} | ${some.filter(({ solver, reference }) => solver.score[0] > reference.score[0]).length} |`;
	});
	console.log([`\n| ${label} | Routes | Days, solver / reference | Routes with more days | Distance, median | Distance, worst | Driving time, median | Cost, median | Routes with more left out |`, '| --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...lines].join('\n'));
}

/** One line for each family in which somebody is left out, by priority. */
function leftTable(results: Result[]) {
	const sums = (some: Result[], who: 'solver' | 'reference') => [0, 1, 2, 3].map(at => some.reduce((sum, result) => sum + (result[who].left?.[at] ?? 0), 0));
	const lines = [...new Set(results.map(({ id }) => parts(id).family))].flatMap(family => {
		const some = results.filter(({ id, reference }) => parts(id).family === family && reference.left);
		const [solver, reference] = [sums(some, 'solver'), sums(some, 'reference')];
		return [...solver, ...reference].some(Boolean) ? [`| ${family} | ${some.length} | ${solver.map((count, at) => `${count} / ${reference[at]}`).join(' | ')} |`] : [];
	});
	if (lines.length) console.log(['\n| Stops left out, solver / reference | Routes | Priority 1 | Priority 2 | Priority 3 | No priority |', '| --- | --- | --- | --- | --- | --- |', ...lines].join('\n'));
}

/** The search against exact answers, and both against the independent verifier. */
function check() {
	let wrong = 0;
	for (const family of Object.keys(FAMILIES)) for (const layout of LAYOUTS) for (let seed = 1; seed <= 3; seed++) {
		const input = madeUpInput(family, layout, 8, seed);
		const travel = travelOf(input);
		const [exact, found] = [true, false].map(proven => {
			const stages = new Map<number, SchedulePlan>();
			const answer = referencePlan(input, travel, 3, { exact: proven, stages });
			const problems = verified(input, answer.plan, new Map([...stages].slice(0, -1).map(([level, around]) => [level, { around }])));
			const { score } = scoreOf(input, travel, answer.plan);
			if (problems.length || Math.abs(score[2] - answer.score[2]) > 0.01 || score[1] !== answer.score[1] || score[0] !== answer.score[0]) { wrong++; console.log(`${family}/${layout}/8/${seed} ${proven ? 'exact' : 'search'}`, answer.score, score, problems); }
			return answer.score;
		});
		// Level by level, two equally good first levels can leave different room for the next one.
		const same = found[0] === exact[0] && found[1] === exact[1] && found[2] <= exact[2] + 0.01;
		if (!same || isBetter(found, exact)) { if (input.priorityMode !== 'tiered') wrong++; console.log(`${family}/${layout}/8/${seed}: exact ${exact}, search ${found}`); }
	}
	console.log(wrong ? `${wrong} problems` : 'The search finds every exact answer, and the verifier accepts all plans.');
	process.exitCode = wrong ? 1 : 0;
}

/** `days.fill` front against driving: days, driving and the time left on every day but the last. The verifier checks both. */
async function compareFill(sizes: number[], seeds: number, unlisted: boolean) {
	const solve = await loadSolver();
	console.log('| Routes | Days | Driving, hours | Free time before the last day, hours | First days that end before 11:00 | Time, median | Broken rules |\n| --- | --- | --- | --- | --- | --- | --- |');
	for (const count of sizes) for (const family of ['prefer', 'strict', 'tiered']) for (const free of [false, true]) {
		const sums = [];
		for (const fill of ['driving', 'front'] as const) {
			const sum = { days: 0, hours: 0, idle: 0, early: 0, problems: 0, ms: [] as number[] };
			for (const layout of LAYOUTS) for (let seed = 1; seed <= seeds; seed++) {
				const made = madeUpInput(family, layout, count, seed, unlisted);
				const [start, ...others] = made.stops;
				// Without a start point the plan begins at an important job.
				const input: ScheduleInput = { ...made, days: { ...made.days, fill }, ...(free ? { fixedStart: false, stops: [{ ...others[0], id: start.id, priority: 1 }, ...others.slice(1)] } : {}) };
				const began = performance.now();
				const plan = await solve(input);
				sum.ms.push(performance.now() - began);
				const used = plan.days!.filter(day => day.stopIds.length);
				const end = toSeconds(made.days!.dayEnd!);
				sum.days += used.length;
				sum.hours += scoreOf(input, travelOf(input), plan).seconds / 3600;
				sum.idle += used.slice(0, -1).reduce((left, day) => left + end - toSeconds(day.end), 0) / 3600;
				sum.early += used.length > 1 && used[0].end < '11:00' ? 1 : 0;
				// Both keep the best places of the `driving` plan.
				const references = family === 'tiered' ? (await promisesOf({ ...input, days: made.days }, solve)).references : undefined;
				sum.problems += verified(input, plan, references).length;
			}
			sums.push(sum);
		}
		const [driving, front] = sums;
		const both = (show: (sum: typeof front) => string | number) => `${show(driving)} / ${show(front)}`;
		console.log(`| ${count} stops, ${family}, ${free ? 'no start point' : 'start point'} | ${both(sum => sum.days)} | ${both(sum => sum.hours.toFixed(1))} | ${both(sum => sum.idle.toFixed(1))} | ${both(sum => sum.early)} | ${both(sum => `${(median(sum.ms) / 1000).toFixed(1)} s`)} | ${both(sum => sum.problems)} |`);
	}
}

async function main() {
	const args = process.argv.slice(2);
	const option = (name: string, fallback = '') => args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback;
	if (args.includes('--check')) return check();
	if (args.includes('--fill')) return compareFill(option('sizes', '51').split(',').map(Number), Number(option('seeds', '8')), args.includes('--unlisted'));
	const [solver, seconds] = [option('solver') || undefined, Number(option('seconds', '60'))];
	const one = option('one');
	if (one) {
		const solve = await loadSolver(solver);
		return console.log(JSON.stringify(option('part') === 'solver' ? await runSolver(one, solve) : await runReference(one, solve, seconds)));
	}
	const families = option('families', Object.keys(FAMILIES).join()).split(',');
	const ids = families.flatMap(family => LAYOUTS.flatMap(layout => option('sizes', '20,51,100,200').split(',').flatMap(count => Array.from({ length: Number(option('seeds', '1')) }, (_, seed) => `${family}/${layout}/${count}/${seed + 1}`))));
	const file = option('references');
	const references: Record<string, Result['reference']> = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
	const child = async (id: string, part: string) => {
		const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--one', id, '--part', part, '--seconds', String(seconds), ...(solver ? ['--solver', solver] : []), ...(args.includes('--unlisted') ? ['--unlisted'] : [])], { cwd: fileURLToPath(new URL('../..', import.meta.url)), maxBuffer: 1 << 26 });
		return JSON.parse(stdout);
	};
	const results: Result[] = [];
	const waiting = [...ids];
	await Promise.all(Array.from({ length: Number(option('jobs', '4')) }, async () => {
		for (let id = waiting.shift(); id; id = waiting.shift()) {
			const mine = await child(id, 'solver');
			if (!references[id]) { references[id] = await child(id, 'reference'); if (file) writeFileSync(file, JSON.stringify(references)); }
			const reference = references[id];
			results.push({ id, solver: mine, reference });
			console.error(`${results.length}/${ids.length} ${id}: days ${mine.score[1]} / ${reference.score[1]}, km ${Math.round(mine.meters / 1000)} / ${Math.round(reference.meters / 1000)}, ${mine.ms} ms${mine.problems || reference.problems ? `, PROBLEMS ${mine.problems} / ${reference.problems}` : ''}`);
		}
	}));
	results.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
	if (option('out')) writeFileSync(option('out'), JSON.stringify(results, null, '\t'));
	table(results, 'Family', ({ id }) => parts(id).family);
	table(results, 'Stops', ({ id }) => String(parts(id).count));
	table(results, 'Layout', ({ id }) => parts(id).layout);
	leftTable(results);
	const time = results.map(({ solver: { ms } }) => ms);
	console.log(`\nThe solver took ${median(time)} ms (median), at most ${Math.max(...time)} ms. Broken rules: solver ${results.reduce((sum, { solver: { problems } }) => sum + problems, 0)}, reference ${results.reduce((sum, { reference: { problems } }) => sum + problems, 0)}.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
