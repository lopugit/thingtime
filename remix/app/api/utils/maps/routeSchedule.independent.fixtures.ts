// Synthetic schedule requests, and a planner simple enough to trust. Used by tests only.
import { isDated, levelOf, mayBeOn, straightSeconds, toClock, toSeconds, workingDay, type FreeDay, type ScheduleInput, type References, type SchedulePlan, type ScheduleStop } from './routeSchedule.independent.verifier';

/** Repeatable random numbers: the seed in a failure message brings the case back. */
export const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const dateAfter = (days: number) => new Date(Date.UTC(2027, 0, 4 + days)).toISOString().slice(0, 10);

/** Free days with gaps and own hours; levels, dates, windows and rules on a made-up grid. */
export function randomInput(seed: number, count: number, freeDays: number, longestService = 90): ScheduleInput {
	const random = seeded(seed);
	const whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
	let offset = 0;
	const dates = Array.from({ length: freeDays }, (): string | FreeDay => {
		const date = dateAfter(offset);
		offset += whole(1, 4);
		return random() < 0.6 ? date : { date, ...(random() < 0.5 ? { dayStart: '09:30' } : {}), ...(random() < 0.5 ? { dayEnd: '14:00' } : {}), ...(random() < 0.3 ? { maxMinutesPerDay: 240 } : {}), ...(random() < 0.4 ? { breakMinutes: 20 } : {}) };
	});
	const listed = dates.map(entry => typeof entry === 'string' ? entry : entry.date);
	const pick = () => listed[whole(0, listed.length - 1)];
	const stops = Array.from({ length: count + 1 }, (_, index): ScheduleStop => {
		if (!index) return { id: 's0', coordinates: [10, 0] };
		const kind = random();
		const opens = whole(8, 13);
		return {
			id: `s${index}`, coordinates: [10 + (random() - 0.5) * 0.3, (random() - 0.5) * 0.3], serviceMinutes: whole(5, longestService),
			...(random() < 0.2 ? { bufferMinutes: 10 } : {}), ...(random() < 0.75 ? { priority: whole(1, 3) } : {}),
			...(random() < 0.2 ? { window: { start: toClock(opens * 3600), end: toClock((opens + 3) * 3600) } } : {}),
			...(kind < 0.18 ? { dates: [...new Set([pick(), pick()])] } : kind < 0.24 ? { earliestDate: pick() } : kind < 0.3 ? { latestDate: pick() } : kind < 0.33 ? { dates: ['2028-01-01'] } : {})
		};
	});
	// Each stop is in at most one rule and every pair shares a workable order, so no request is contradictory.
	const rules: { before: string; after: string }[] = [];
	for (let index = 1; index + 1 < stops.length; index += 2) {
		const [before, after] = [stops[index], stops[index + 1]].map(stop => listed.filter(date => mayBeOn(stop, date)));
		if (random() < 0.3 && before.length && after.length && before[0] <= after.at(-1)!) rules.push({ before: stops[index].id, after: stops[index + 1].id });
	}
	return {
		stops, rules, priorityMode: 'tiered', priorityTolerance: { days: whole(0, 2), ...(random() < 0.5 ? { minutes: whole(0, 45) } : {}) },
		days: { dayStart: '08:00', dayEnd: '17:00', ...(random() < 0.4 ? { breakMinutes: 30 } : {}), dates }
	};
}

/**
 * Dated stops first, then level by level, each stop goes to the end of the first day that takes it.
 * Nothing already placed ever moves, so no later stop can delay it. It knows no fixed end.
 */
export function naivePlan(input: ScheduleInput): SchedulePlan {
	const [home, ...others] = input.stops;
	const returns = input.days?.returnToStart ?? input.roundtrip ?? true;
	const days: { visits: SchedulePlan['schedule']; clock: number; at: [number, number] }[] = [];
	const dayOf = new Map<string, number>();
	const unassigned: { stopId: string; reason: string }[] = [];
	const homeward = (from: [number, number]) => returns ? straightSeconds(from, home.coordinates) : 0;
	const place = (stop: ScheduleStop) => {
		if (dayOf.has(stop.id) || unassigned.some(item => item.stopId === stop.id)) return;
		const priors = (input.rules ?? []).filter(rule => rule.after === stop.id).map(rule => rule.before);
		for (const id of priors) place(input.stops.find(other => other.id === id)!);
		if (priors.some(id => !dayOf.has(id))) { unassigned.push({ stopId: stop.id, reason: 'rule' }); return; }
		for (let day = Math.max(0, ...priors.map(id => dayOf.get(id)!)); day <= 366; day++) {
			const allowed = workingDay(input, day);
			if (!allowed) break;
			while (days.length <= day) days.push({ visits: [], clock: workingDay(input, days.length)!.start, at: home.coordinates });
			const { clock, at, visits } = days[day];
			const arrive = clock + straightSeconds(at, stop.coordinates);
			const start = Math.max(arrive, stop.window?.start ? toSeconds(stop.window.start) : 0);
			const depart = start + ((stop.serviceMinutes ?? 0) + (stop.bufferMinutes ?? 0)) * 60;
			if (!mayBeOn(stop, allowed.date) || (input.days && stop.window?.end && arrive > toSeconds(stop.window.end)) || depart + allowed.rest + homeward(stop.coordinates) > allowed.end) continue;
			visits.push({ id: stop.id, ...(input.days ? { day, date: allowed.date } : {}), arrive: toClock(arrive), start: toClock(start), depart: toClock(depart) });
			Object.assign(days[day], { clock: depart, at: stop.coordinates });
			dayOf.set(stop.id, day);
			return;
		}
		unassigned.push({ stopId: stop.id, reason: isDated(stop) ? 'date' : 'max-days' });
	};
	place(home);
	const byLevel = [...others].sort((a, b) => levelOf(a) === levelOf(b) ? 0 : levelOf(a) - levelOf(b));
	for (const stop of [...byLevel.filter(isDated), ...byLevel]) place(stop);
	while (days.length && !days.at(-1)!.visits.length) days.pop();
	const schedule = days.flatMap(day => day.visits);
	const orderedStopIds = schedule.map(visit => visit.id);
	if (!input.days) return { orderedStopIds, schedule };
	return {
		orderedStopIds, schedule, unassigned, days: days.map(({ visits, clock, at }, index) => {
			const { date, start, rest } = workingDay(input, index)!;
			const used = visits.length > 0;
			return {
				index, date, stopIds: visits.map(visit => visit.id), start: toClock(start), end: toClock(used ? clock + rest + homeward(at) : start),
				...(rest && used ? { break: { start: toClock(clock), end: toClock(clock + rest) } } : {})
			};
		})
	};
}

const minutesOf = (stop: ScheduleStop) => (stop.serviceMinutes ?? 0) + (stop.bufferMinutes ?? 0);
type Rules = NonNullable<ScheduleInput['rules']>;
/** `members` are in visiting order. */
export type Group = { id: string; members: ScheduleStop[] };
export type Conflict = { ok: false; field: 'dates' | 'window' | 'rule'; members: [string, string] };
export type Collapsed = { ok: true; stop: ScheduleStop; members: ScheduleStop[] } | Conflict;

/** Saved order, except where a rule between two members says otherwise. */
function orderMembers(saved: ScheduleStop[], rules: Rules): ScheduleStop[] | Conflict {
	const waiting = [...saved];
	const blocker = (stop: ScheduleStop) => waiting.find(other => rules.some(rule => rule.before === other.id && rule.after === stop.id));
	const ordered: ScheduleStop[] = [];
	while (waiting.length) {
		const next = waiting.findIndex(stop => !blocker(stop));
		if (next >= 0) { ordered.push(...waiting.splice(next, 1)); continue; }
		// Everybody waits for somebody, so walking back ends in the loop.
		let current = waiting[0];
		for (const seen = new Set<ScheduleStop>(); !seen.has(current); current = blocker(current)!) seen.add(current);
		return { ok: false, field: 'rule', members: [blocker(current)!.id, current.id] };
	}
	return ordered;
}

/**
 * One stop for the whole group: the saved lead's place, all the work, the highest level, and only
 * what suits every member. Nobody waits between members, so each window counts from the work before it.
 */
export function collapseGroup(saved: ScheduleStop[], rules: Rules = []): Collapsed {
	const members = orderMembers(saved, rules);
	if (!Array.isArray(members)) return members;
	const defined = <T>(values: (T | undefined)[]) => values.filter((value): value is T => value !== undefined);
	const sharedDates = (some: ScheduleStop[]) => {
		const lists = defined(some.map(stop => stop.dates));
		const earliestDate = defined(some.map(stop => stop.earliestDate)).sort().at(-1);
		const latestDate = defined(some.map(stop => stop.latestDate)).sort()[0];
		const dates = lists.length ? lists[0].filter(date => some.every(stop => mayBeOn(stop, date))) : undefined;
		return { empty: dates ? !dates.length : !!earliestDate && !!latestDate && earliestDate > latestDate, fields: { ...(dates ? { dates } : {}), ...(earliestDate ? { earliestDate } : {}), ...(latestDate ? { latestDate } : {}) } };
	};
	for (let b = 1; b < members.length; b++) for (let a = 0; a < b; a++) if (sharedDates([members[a], members[b]]).empty) return { ok: false, field: 'dates', members: [members[a].id, members[b].id] };
	const { empty, fields } = sharedDates(members);
	if (empty) {
		// Every two date lists can overlap while all of them do not: name the member that empties the list and the one that narrowed it last.
		const last = members.findIndex((_, at) => sharedDates(members.slice(0, at + 1)).empty);
		return { ok: false, field: 'dates', members: [members.slice(0, last).filter(isDated).at(-1)!.id, members[last].id] };
	}

	const sum = (values: (number | undefined)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
	const before = members.map((_, at) => sum(members.slice(0, at).map(minutesOf)) * 60);
	const opens = members.map((stop, at) => stop.window?.start ? toSeconds(stop.window.start) - before[at] : -Infinity);
	const closes = members.map((stop, at) => stop.window?.end ? toSeconds(stop.window.end) - before[at] : Infinity);
	// Whole minutes inside the exact window, and not before midnight: that is all a request can say.
	const start = Math.ceil(Math.max(0, ...opens) / 60) * 60;
	const end = Math.floor(Math.min(...closes) / 60) * 60;
	if (start > end) {
		const [first, second] = [opens.indexOf(Math.max(...opens)), closes.indexOf(Math.min(...closes))];
		// One member alone can clash with the work before it.
		const alone = opens[first] <= 0 || first === second;
		return { ok: false, field: 'window', members: [members[alone ? Math.max(0, second - 1) : first].id, members[second].id] };
	}
	const level = Math.min(...members.map(levelOf));
	return { ok: true, members, stop: {
		id: `group-${saved[0].id}`, coordinates: saved[0].coordinates, serviceMinutes: sum(members.map(stop => stop.serviceMinutes)), bufferMinutes: sum(members.map(stop => stop.bufferMinutes)),
		...(level < Infinity ? { priority: level } : {}), ...fields,
		...(start || end < Infinity ? { window: { ...(start ? { start: toClock(start) } : {}), ...(end < Infinity ? { end: toClock(end) } : {}) } } : {})
	} };
}

/** Rules for the solver: a group stands in for its members, and a rule inside one group is already in its order. */
export const rulesForGroups = (rules: Rules, groups: Group[]): Rules => {
	const standIn = (id: string) => groups.find(group => group.members.some(stop => stop.id === id))?.id ?? id;
	const seen = new Set<string>();
	return rules.map(rule => ({ before: standIn(rule.before), after: standIn(rule.after) })).filter((rule, at) => {
		const key = JSON.stringify(rule);
		if (seen.has(key) || (rule.before === rule.after && rules[at].before !== rules[at].after)) return false;
		return seen.add(key);
	});
};

/** Puts the members where the group is: same day, one after the other, no travel in between. */
export function expandGroupInPlan(plan: SchedulePlan, groupId: string, members: ScheduleStop[]): SchedulePlan {
	const ids = (list: string[]) => list.flatMap(id => id === groupId ? members.map(stop => stop.id) : [id]);
	return {
		...plan, orderedStopIds: ids(plan.orderedStopIds),
		schedule: plan.schedule.flatMap(visit => {
			if (visit.id !== groupId) return [visit];
			let clock = toSeconds(visit.start);
			return members.map((stop, at) => {
				const start = clock;
				clock += minutesOf(stop) * 60;
				return { ...visit, id: stop.id, arrive: at ? toClock(start) : visit.arrive, start: toClock(start), depart: toClock(clock) };
			});
		}),
		...(plan.days ? { days: plan.days.map(day => ({ ...day, stopIds: ids(day.stopIds) })) } : {}),
		...(plan.unassigned ? { unassigned: plan.unassigned.flatMap(item => item.stopId === groupId ? members.map(stop => ({ ...item, stopId: stop.id })) : [item]) } : {})
	};
}
// The legs still name the groups, so they say nothing about the members.
export const expandPlan = (plan: SchedulePlan, groups: Group[]) => groups.reduce<SchedulePlan>((all, group) => expandGroupInPlan(all, group.id, group.members), { ...plan, legs: undefined });
export const expandReferences = (references: References, groups: Group[]): References => new Map([...references].map(([level, plans]) =>
	[level, Object.fromEntries(Object.entries(plans).map(([name, plan]) => [name, expandPlan(plan, groups)]))]));

/**
 * The request the expanded plan answers: the original rules, dates and windows, but members share
 * the group's place and level. The first member also waits for the shared window to open, as the
 * group did.
 */
export const expandInput = (input: ScheduleInput, groups: Group[], rules: Rules): ScheduleInput => ({
	...input, rules, stops: input.stops.flatMap(stop => groups.find(group => group.id === stop.id)?.members.map((member, at) => ({
		...member, coordinates: stop.coordinates, priority: stop.priority, ...(!at && stop.window?.start ? { window: { ...member.window, start: stop.window.start } } : {})
	})) ?? [stop])
});

/** What expansion alone can still break, as "stop constraint". Windows are exact, so only reasons are left: a group left out for one member's dates passes that reason on to members without dates. */
export const expansionBreaks = (plan: SchedulePlan, { id, members }: Group): string[] =>
	plan.unassigned?.some(item => item.stopId === id && item.reason === 'date') ? members.filter(stop => !isDated(stop)).map(stop => `${stop.id} reason`) : [];

/** Can every stop in a rule get a listed day, not before the stops it waits for? Anything else may be refused as contradictory. */
function datesFollowRules({ stops, rules = [], days }: ScheduleInput): boolean {
	const listed = days!.dates!.map(entry => typeof entry === 'string' ? entry : entry.date).sort();
	const first = (id: string): string => {
		const from = rules.filter(rule => rule.after === id).map(rule => first(rule.before)).reduce((a, b) => a > b ? a : b, '');
		return listed.find(date => date >= from && mayBeOn(stops.find(stop => stop.id === id)!, date)) ?? 'never';
	};
	return rules.every(rule => first(rule.after) !== 'never');
}

/** A random request in which some neighbours became groups, with rules inside and across them; members that clash stay single. */
export function randomGroupedInput(seed: number, count: number, freeDays: number): { input: ScheduleInput; groups: Group[]; rules: Rules } {
	let input = randomInput(seed, count, freeDays, 40);
	const rules = input.rules!;
	const random = seeded(seed + 10_000);
	const singles = input.stops.slice(1);
	const groups: Group[] = [];
	for (let at = 0; at < singles.length;) {
		const size = 1 + Math.floor(random() * 4);
		// Shuffled, so that some rules contradict the saved order.
		const saved = singles.slice(at, at + size).map(stop => ({ stop, rank: random() })).sort((a, b) => a.rank - b.rank).map(({ stop }) => stop);
		at += size;
		const collapsed = collapseGroup(saved, rules);
		if (saved.length < 2 || !collapsed.ok) continue;
		const group = { id: collapsed.stop.id, members: collapsed.members };
		const grouped = { ...input, rules: rulesForGroups(rules, [...groups, group]), stops: input.stops.flatMap(stop => stop.id === saved[0].id ? [collapsed.stop] : saved.some(other => other.id === stop.id) ? [] : [stop]) };
		if (!datesFollowRules(grouped)) continue;
		input = grouped;
		groups.push(group);
	}
	return { input, groups, rules };
}
