// The whole calculation of one route: the straight-line cost table and the plan. Pure, and it
// only sees numbers and rules, so it can run in a thread of its own (routeWorker.ts).

import type { WorkGuard } from '~/utils/workGuard';
import type { MapCoordinate } from '~/schemas/maps';
import { planRouteDays, type RouteDay, type RouteDayPlan, type RouteDayRules } from './routeDays';
import { orderRoute, scheduleRoute, type RouteProblem } from './routeOrder';

export type RouteCosts = Pick<RouteProblem, 'seconds' | 'meters'>;
export type RouteWork = Omit<RouteProblem, keyof RouteCosts> & {
	/** Road costs, or the places between which straight lines are drawn. */
	costs: RouteCosts | { places: MapCoordinate[]; kmh: number };
	days: RouteDayRules | null;
	inputOrder: number[];
};
/** Without days there is one run, which has no `day`. */
export type RouteAnswer = Omit<RouteDayPlan, 'days'> & { runs: (Omit<RouteDay, 'day'> & { day?: number })[]; budgetReached: boolean };

// Roads are about 1.3 times longer than the direct line.
const STRAIGHT_DETOUR = 1.3;

/** What the two tables of costs between this many places take in memory. */
export const costBytes = (places: number) => places * places * 16;
export const emptyCosts = (size: number): RouteCosts =>
	({ seconds: Array.from({ length: size }, () => new Array(size).fill(0)), meters: Array.from({ length: size }, () => new Array(size).fill(0)) });

function straightCosts(places: MapCoordinate[], kmh: number, guard: WorkGuard): RouteCosts {
	guard.allocate(costBytes(places.length));
	const costs = emptyCosts(places.length);
	const radians = Math.PI / 180;
	places.forEach(([fromLng, fromLat], from) => places.forEach(([toLng, toLat], to) => {
		guard.step();
		const half = Math.sin((toLat - fromLat) * radians / 2) ** 2 + Math.cos(fromLat * radians) * Math.cos(toLat * radians) * Math.sin((toLng - fromLng) * radians / 2) ** 2;
		costs.meters[from][to] = 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(half))) * STRAIGHT_DETOUR;
		costs.seconds[from][to] = costs.meters[from][to] * 3.6 / kmh;
	}));
	return costs;
}

export function calculateRoute({ costs, days, inputOrder, ...rest }: RouteWork, guard: WorkGuard): RouteAnswer {
	const problem: RouteProblem = { ...rest, ...('places' in costs ? straightCosts(costs.places, costs.kmh, guard) : costs) };
	let budgetReached = false;
	const search = { guard, inputOrder, ranOut: () => { budgetReached = true; } };
	// Tiered without days fills one day that never ends.
	const oneDay: RouteDayRules = { start: problem.departAt, end: Infinity, breakSeconds: 0, returnToStart: problem.roundtrip, maxDays: 1, lateAllowed: true };
	const planned = days || problem.priorityMode === 'tiered' ? planRouteDays(problem, days ?? oneDay, search) : null;
	const runs = planned && days ? planned.days : [scheduleRoute(problem, planned ? planned.days[0].visits.map(visit => visit.stop) : orderRoute(problem, search))];
	return { runs, unassigned: planned?.unassigned ?? [], delays: planned?.delays ?? [], budgetReached };
}
