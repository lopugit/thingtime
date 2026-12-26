// Checks a schedule reply against its request, from the written contract alone. It must never
// import the solver: a shared mistake would hide itself. Used by tests only.

export type FreeDay = { date: string; windows?: { start: string; end: string }[]; dayStart?: string; dayEnd?: string; maxMinutesPerDay?: number; breakMinutes?: number };
export type ScheduleStop = {
	id: string;
	coordinates: [number, number];
	priority?: number;
	serviceMinutes?: number;
	bufferMinutes?: number;
	window?: { start?: string; end?: string };
	dates?: string[];
	earliestDate?: string;
	latestDate?: string;
};
export type ScheduleInput = {
	stops: ScheduleStop[];
	rules?: { before: string; after: string }[];
	departAt?: string;
	roundtrip?: boolean;
	fixedStart?: boolean;
	fixedEnd?: boolean;
	priorityMode?: 'prefer' | 'strict' | 'tiered';
	priorityTolerance?: { days?: number; minutes?: number };
	days?: Omit<FreeDay, 'date'> & { dates?: (string | FreeDay)[]; startDate?: string; skipWeekdays?: number[]; maxDays?: number; returnToStart?: boolean; fill?: 'driving' | 'front'; continueFromLastStop?: boolean | number[] };
};
export type SchedulePlan = {
	orderedStopIds: string[];
	schedule: { id: string; day?: number; date?: string; arrive: string; start: string; depart: string; lateMinutes?: number; priorityDelay?: { days: number; minutes: number } }[];
	legs?: { from: string; to: string; day?: number; travelMinutes: number }[];
	days?: { index: number; date?: string; from?: string; stopIds: string[]; start: string; end: string; break?: { start: string; end: string }; freeMinutes?: number }[];
	unassigned?: { stopId: string; reason: string }[];
};
export type Constraint = 'coverage' | 'reason' | 'start-point' | 'free-days' | 'dates' | 'hours' | 'break' | 'window' | 'times' | 'rule' | 'endpoint' | 'tier-days' | 'tier-minutes' | 'tier-dropped' | 'date-dropped';
export type Violation = { stopId: string; constraint: Constraint; detail: string };
/**
 * Per level, the plans its stops are held against. `around` has every dated stop and the undated ones down to this level:
 * it gives each stop its best day. `dated` has only the dated stops down to this level: nothing else may cost
 * a dated stop its place.
 */
export type References = Map<number, { around?: SchedulePlan; dated?: SchedulePlan }>;
type Travel = (from: [number, number], to: [number, number]) => number;

const REASONS = new Set(['too-long', 'window', 'rule', 'max-days', 'date']);
// Replies round clock times to a minute, so a reported time may be half a minute off.
const ROUNDING = 31;
const SLACK = 1;

export const toSeconds = (clock: string) => { const [hours, minutes] = clock.split(':').map(Number); return hours * 3600 + minutes * 60; };
export const toClock = (seconds: number) => { const minutes = Math.round(seconds / 60); return [Math.floor(minutes / 60), minutes % 60].map(part => String(part).padStart(2, '0')).join(':'); };
export const levelOf = (stop: ScheduleStop) => stop.priority ?? Infinity;
export const isDated = (stop: ScheduleStop) => !!(stop.dates || stop.earliestDate || stop.latestDate);
export const mayBeOn = (stop: ScheduleStop, date?: string) => !isDated(stop)
	|| (!!date && (stop.dates?.includes(date) ?? true) && date >= (stop.earliestDate ?? '') && date <= (stop.latestDate ?? '9999'));

/** Seconds at the `straight` driving cost: 1.3 times the direct line at 40 km/h. */
export const straightSeconds: Travel = ([lngA, latA], [lngB, latB]) => {
	const [a, b, turn] = [latA, latB, lngB - lngA].map(degrees => degrees * Math.PI / 180);
	const chord = Math.hypot(Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(turn), Math.cos(b) * Math.sin(turn));
	return Math.atan2(chord, Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(turn)) * 6_371_008.8 * 1.3 / (40 / 3.6);
};

/** What the request allows on day `index`, or null when the plan may not have that day. */
export function workingDay({ days, departAt = '08:00' }: ScheduleInput, index: number): { date?: string; start: number; end: number; rest: number; windows?: { start: number; end: number }[] } | null {
	if (!days) return index ? null : { start: toSeconds(departAt), end: Infinity, rest: 0 };
	if (index >= (days.maxDays ?? Infinity)) return null;
	let own: Partial<FreeDay> = {};
	if (days.dates) {
		const listed = days.dates.map(entry => typeof entry === 'string' ? { date: entry } : entry).sort((a, b) => a.date < b.date ? -1 : 1);
		if (!listed[index]) return null;
		own = listed[index];
	} else if (days.startDate) {
		const date = new Date(`${days.startDate}T00:00:00Z`);
		for (let left = index; ; date.setUTCDate(date.getUTCDate() + 1)) if (!days.skipWeekdays?.includes(date.getUTCDay()) && !left--) break;
		own = { date: date.toISOString().slice(0, 10) };
	}
	const { date, dayStart = departAt, dayEnd, maxMinutesPerDay = Infinity, breakMinutes = 0 } = { ...days, ...own };
	// Hours of one date replace the windows of all days.
	const listed = own.windows ?? (own.dayStart || own.dayEnd || own.maxMinutesPerDay ? undefined : days.windows);
	if (listed) {
		const windows = listed.map(window => ({ start: toSeconds(window.start), end: toSeconds(window.end) })).sort((a, b) => a.start - b.start);
		// Time off that is long enough is the break.
		const rested = windows.some((window, at) => at && window.start - windows[at - 1].end >= breakMinutes * 60);
		return { date, start: windows[0].start, end: windows.at(-1)!.end, rest: rested ? 0 : breakMinutes * 60, windows };
	}
	const start = toSeconds(dayStart);
	return { date, start, end: Math.min(dayEnd ? toSeconds(dayEnd) : Infinity, start + maxMinutesPerDay * 60), rest: breakMinutes * 60 };
}

const runsOf = (plan: SchedulePlan) => plan.days ?? [{ index: 0, stopIds: plan.orderedStopIds, start: '', end: '' }];

/** Drives every day again. Times come from the travel cost, never from the reply, apart from where the break falls. */
function replay(input: ScheduleInput, plan: SchedulePlan, travel: Travel) {
	const stops = new Map(input.stops.map(stop => [stop.id, stop]));
	const reported = new Map(plan.schedule.map(entry => [entry.id, entry]));
	const runs = runsOf(plan);
	const home = input.fixedStart === false ? stops.get(runs.flatMap(run => run.stopIds)[0]) ?? input.stops[0] : input.stops[0];
	const returns = input.days?.returnToStart ?? input.roundtrip ?? true;
	const { continueFromLastStop: continued } = input.days ?? {};
	const lastUsed = runs.reduce((last, run, day) => run.stopIds.length ? day : last, 0);
	let from = home;
	return runs.map((run, day) => {
		const allowed = workingDay(input, day);
		let clock = run.start ? toSeconds(run.start) : allowed?.start ?? 0;
		const leaves = from;
		let at = from.coordinates;
		const needed = returns ? travel(at, home.coordinates) : 0;
		// Nobody drives home on an empty day that is too short for it: the next day goes on from the same stop.
		const short = !run.stopIds.length && !!allowed && !(allowed.windows ?? [allowed]).some(({ start, end }) => start + needed <= end + 1e-3);
		// The last day with visits always ends as `returnToStart` says.
		const stays = day < lastUsed && (short || continued === true || (Array.isArray(continued) && continued.includes(day)));
		/** When something of this length begins: in the first working window with room for it. */
		const begin = (needed: number) => {
			const window = allowed?.windows?.find(({ start, end }) => Math.max(clock, start) + needed <= end + 1e-3);
			return window ? Math.max(clock, window.start) : clock;
		};
		let restAt: number | undefined;
		const rest = allowed?.rest ?? 0;
		const visits = run.stopIds.filter(id => stops.has(id)).map(id => {
			const stop = stops.get(id)!;
			const way = travel(at, stop.coordinates);
			let arrive = begin(way) + way;
			const said = toSeconds(reported.get(id)?.arrive ?? toClock(arrive));
			if (rest && restAt === undefined && Math.abs(said - arrive - rest) < Math.abs(said - arrive)) { restAt = clock; arrive += rest; }
			const work = ((stop.serviceMinutes ?? 0) + (stop.bufferMinutes ?? 0)) * 60;
			clock = Math.max(arrive, stop.window?.start ? toSeconds(stop.window.start) : 0);
			const start = begin(work);
			clock = start + work;
			at = stop.coordinates;
			return { stop, day, arrive, start, depart: clock };
		});
		// A day without stops that only drives home needs no break.
		if (rest && restAt === undefined && visits.length) { restAt = clock; clock += rest; }
		const back = returns && !stays ? travel(at, home.coordinates) : 0;
		from = stays ? visits.at(-1)?.stop ?? from : home;
		return { run, allowed, visits, restAt, leaves, home, stays, returns, finish: begin(back) + back };
	});
}

/** The requests whose answers are the References. The last level needs no `around`: nothing undated is below it. */
export function referenceInputs(input: ScheduleInput): { level: number; around?: ScheduleInput; dated?: ScheduleInput }[] {
	const movable = input.stops.filter((_, index) => !isPinned(input, index));
	const only = (keep: (stop: ScheduleStop) => boolean): ScheduleInput => {
		const ids = new Set(input.stops.filter((stop, index) => isPinned(input, index) || keep(stop)).map(stop => stop.id));
		// A stop that a rule puts first belongs to the plan of the stop it holds back.
		for (const id of ids) for (const rule of input.rules ?? []) if (rule.after === id) ids.add(rule.before);
		return { ...input, stops: input.stops.filter(stop => ids.has(stop.id)), rules: input.rules?.filter(rule => ids.has(rule.before) && ids.has(rule.after)) };
	};
	return [...new Set(movable.map(levelOf))].sort((a, b) => a - b).map((level, at, levels) => ({
		level,
		...(at < levels.length - 1 ? { around: only(stop => levelOf(stop) <= level || isDated(stop)) } : {}),
		...(movable.some(stop => levelOf(stop) === level && isDated(stop)) ? { dated: only(stop => levelOf(stop) <= level && isDated(stop)) } : {})
	}));
}
export async function solveReferences(input: ScheduleInput, solve: (input: ScheduleInput) => SchedulePlan | Promise<SchedulePlan>): Promise<References> {
	const references: References = new Map();
	for (const { level, around, dated } of referenceInputs(input)) references.set(level, { ...(around ? { around: await solve(around) } : {}), ...(dated ? { dated: await solve(dated) } : {}) });
	return references;
}

/** One line per plan, short enough to send to somebody else. */
export const compactPlan = (plan: SchedulePlan) => {
	const at = new Map(plan.schedule.map(entry => [entry.id, `${entry.id} ${entry.arrive}-${entry.depart}`]));
	return [...runsOf(plan).map(run => `d${run.index}${run.date ? ` ${run.date}` : ''} [${run.stopIds.map(id => at.get(id) ?? id).join(', ')}]`), `out [${(plan.unassigned ?? []).map(item => `${item.stopId} ${item.reason}`).join(', ')}]`].join(' | ');
};
/** The violations, the plan, and for each broken level the reference plans it was held against. */
export function explainViolations(found: Violation[], input: ScheduleInput, plan: SchedulePlan, label: string, references?: References): string {
	const broken = new Set(found.filter(item => /^tier-|^date-/.test(item.constraint)).map(item => levelOf(input.stops.find(stop => stop.id === item.stopId)!)));
	return [
		label, ...found.map(item => `${item.stopId} ${item.constraint}: ${item.detail}`), `tolerance ${JSON.stringify(input.priorityTolerance ?? {})}`, `plan: ${compactPlan(plan)}`,
		...[...broken].flatMap(level => Object.entries(references?.get(level) ?? {}).map(([name, reference]) => `reference ${name}, level ${level}: ${compactPlan(reference)}`))
	].join('\n');
}

function isPinned(input: ScheduleInput, index: number) {
	return (index === 0 && input.fixedStart !== false) || (index === input.stops.length - 1 && (input.fixedEnd ?? input.roundtrip === false));
}

/**
 * Every hard constraint the plan breaks; empty when it keeps them all. Without `references`, tier
 * protection is only checked against the delays the reply admits to.
 */
export function verifySchedulePlanIndependently(input: ScheduleInput, plan: SchedulePlan, { references, travel = straightSeconds }: { references?: References; travel?: Travel } = {}): Violation[] {
	const found: Violation[] = [];
	const report = (stopId: string, constraint: Constraint, detail: string) => { found.push({ stopId, constraint, detail }); };
	const runs = replay(input, plan, travel);
	const order = runsOf(plan).flatMap(run => run.stopIds);
	const unassigned = plan.unassigned ?? [];
	const stops = new Map(input.stops.map(stop => [stop.id, stop]));

	// Every stop once, and the three lists of the reply agree.
	for (const id of new Set([...stops.keys(), ...order, ...unassigned.map(item => item.stopId)])) {
		const placed = order.filter(other => other === id).length;
		const left = unassigned.filter(item => item.stopId === id).length;
		if (!stops.has(id) || placed + left !== 1) report(id, 'coverage', `${stops.has(id) ? '' : 'not in the request, '}placed ${placed} times, unassigned ${left} times`);
		const [listed, scheduled] = [plan.orderedStopIds, plan.schedule.map(entry => entry.id)].map(ids => ids.filter(other => other === id).length);
		if (listed !== placed || scheduled !== placed) report(id, 'coverage', `in days ${placed} times, orderedStopIds ${listed}, schedule ${scheduled}`);
	}
	if (!found.length) order.forEach((id, at) => {
		if (plan.orderedStopIds[at] !== id || plan.schedule[at].id !== id) report(id, 'coverage', `visit ${at} in days, but orderedStopIds has ${plan.orderedStopIds[at]} and schedule ${plan.schedule[at].id}`);
	});
	for (const { stopId, reason } of unassigned) {
		const dated = stops.has(stopId) && isDated(stops.get(stopId)!);
		if (!input.days) report(stopId, 'coverage', `unassigned (${reason}), but one route without days keeps every stop`);
		else if (!REASONS.has(reason)) report(stopId, 'reason', `unknown reason ${reason}`);
		else if (dated ? reason === 'max-days' : reason === 'date') report(stopId, 'reason', `${reason} for a stop ${dated ? 'with' : 'without'} dates`);
	}

	const entries = new Map(plan.schedule.map(entry => [entry.id, entry]));
	runs.forEach(({ run, allowed, visits, restAt, leaves, home, stays, returns, finish }, day) => {
		if (input.days && run.from !== (leaves === home ? undefined : leaves.id)) report(leaves.id, 'start-point', `day ${day} starts at ${leaves.id}, reply says ${run.from}`);
		if (input.days && plan.legs) {
			const [path, legs] = [[...new Set([leaves.id, ...run.stopIds])], plan.legs.filter(leg => leg.day === day)];
			if (returns && !stays && (path.length > 1 || leaves !== home)) path.push(home.id);
			if (legs.map(leg => `${leg.from} ${leg.to}`).join() !== path.slice(1).map((id, at) => `${path[at]} ${id}`).join()) report(leaves.id, 'start-point', `day ${day} drives ${path.join(' ')}, legs say ${legs.map(leg => `${leg.from} to ${leg.to}`).join(', ')}`);
		}
		if (!visits.length) {
			if (allowed && (finish > allowed.end + SLACK || Math.abs(toSeconds(run.end) - finish) > ROUNDING)) report(leaves.id, 'hours', `day ${day} without stops says it ends ${run.end}, it ends ${toClock(finish)}`);
			return;
		}
		const last = visits.at(-1)!.stop.id;
		for (const { stop, arrive, start, depart } of visits) {
			const said = entries.get(stop.id);
			const dates = [run.date, said?.date];
			if (!allowed) report(stop.id, 'free-days', `on day ${day}, past the last allowed day`);
			else if (dates.some(date => date !== allowed.date) || (input.days && (run.index !== day || said?.day !== day))) report(stop.id, 'free-days', `day ${day} is ${allowed.date}, reply says day ${said?.day}, dates ${dates.join(' and ')}`);
			if (!mayBeOn(stop, run.date)) report(stop.id, 'dates', `on ${run.date}, allowed ${stop.dates?.join(', ') ?? 'any'} from ${stop.earliestDate ?? 'any'} to ${stop.latestDate ?? 'any'}`);
			// A working day may not be late. One route without days may: the stop stays and is reported late, as
			// 'windows are met when feasible, reported late when not, and early arrivals wait' in routeOrder.test.ts pins for 1.5.0.
			const lateBy = Math.max(0, arrive - (stop.window?.end ? toSeconds(stop.window.end) : Infinity)) / 60;
			if (!input.days && said?.lateMinutes !== undefined && Math.abs(said.lateMinutes - lateBy) > 0.1) report(stop.id, 'window', `reply says ${said.lateMinutes} minutes late, travel and service give ${Math.round(lateBy * 10) / 10}`);
			if (input.days && stop.window?.end && start > toSeconds(stop.window.end) + SLACK) report(stop.id, 'window', `starts ${toClock(start)}, window ends ${stop.window.end}`);
			if (said && [[said.arrive, arrive], [said.start, start], [said.depart, depart]].some(([text, real]) => Math.abs(toSeconds(text as string) - (real as number)) > ROUNDING))
				report(stop.id, 'times', `reply says ${said.arrive}/${said.start}/${said.depart}, travel and service give ${[arrive, start, depart].map(toClock).join('/')}`);
		}
		if (!allowed || !input.days) return;
		if (toSeconds(run.start) < allowed.start) report(visits[0].stop.id, 'hours', `day ${day} starts ${run.start}, before ${toClock(allowed.start)}`);
		if (finish > allowed.end + SLACK) report(last, 'hours', `day ${day} finishes ${toClock(finish)}, after ${toClock(allowed.end)}`);
		if (Math.abs(toSeconds(run.end) - finish) > ROUNDING) report(last, 'times', `day ${day} says it ends ${run.end}, it ends ${toClock(finish)}`);
		if (allowed.rest && !(run.break && Math.abs(toSeconds(run.break.start) - restAt!) <= ROUNDING && Math.abs(toSeconds(run.break.end) - restAt! - allowed.rest) <= ROUNDING))
			report(last, 'break', `day ${day} needs ${allowed.rest / 60} minutes at ${toClock(restAt!)}, reply says ${run.break ? `${run.break.start} to ${run.break.end}` : 'no break'}`);
	});

	for (const { before, after } of input.rules ?? []) {
		const [first, second] = [order.indexOf(before), order.indexOf(after)];
		if (second >= 0 && (first < 0 || first > second)) report(after, 'rule', `visit ${second}, but ${before} must come first and is ${first < 0 ? 'unassigned' : `visit ${first}`}`);
	}
	input.stops.forEach(({ id }, index) => {
		if (!isPinned(input, index) || !order.includes(id)) return;
		const spot = index ? order.length - 1 : 0;
		if (order.indexOf(id) !== spot) report(id, 'endpoint', `visit ${order.indexOf(id)}, fixed at ${spot}`);
	});

	if (input.priorityMode === 'tiered') {
		const { days = 0, minutes = Infinity } = input.priorityTolerance ?? {};
		const late = (id: string, byDays: number, byMinutes: number, source: string) => {
			if (byDays > days) report(id, 'tier-days', `${byDays} days later than ${source}, tolerance ${days}`);
			else if (!byDays && byMinutes > minutes + SLACK / 60) report(id, 'tier-minutes', `${Math.round(byMinutes * 10) / 10} minutes later than ${source}, tolerance ${minutes}`);
		};
		if (!references) for (const { id, priorityDelay } of plan.schedule) if (priorityDelay) late(id, priorityDelay.days, priorityDelay.minutes - 0.1, 'its own reference');
		const visitsIn = (some: SchedulePlan) => new Map(replay(input, some, travel).flatMap(run => run.visits).map(visit => [visit.stop.id, visit]));
		const now = new Map(runs.flatMap(run => run.visits).map(visit => [visit.stop.id, visit]));
		for (const [level, { around, dated }] of references ?? []) {
			const [best, kept] = [around, dated].map(some => some && visitsIn(some));
			input.stops.forEach((stop, index) => {
				if (levelOf(stop) !== level || isPinned(input, index)) return;
				const [visit, reference, datedVisit] = [now.get(stop.id), best?.get(stop.id), kept?.get(stop.id)];
				// Dates outrank priority, so an undated stop may lose its place to any dated one, and a dated stop only to a dated one of a higher or equal level.
				if (!visit && isDated(stop) && datedVisit) report(stop.id, 'date-dropped', `unassigned, but on day ${datedVisit.day} among the dated stops of its level and higher`);
				if (!visit && !isDated(stop) && reference) report(stop.id, 'tier-dropped', `unassigned, but on day ${reference.day} without undated lower levels`);
				if (visit && reference) late(stop.id, visit.day - reference.day, (visit.arrive - reference.arrive) / 60, `day ${reference.day} at ${toClock(reference.arrive)}`);
			});
		}
	}
	return found;
}
