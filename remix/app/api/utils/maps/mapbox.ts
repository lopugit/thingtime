import { revealUserVaultValue } from '../lopu/userVault';
import { freeHeapBytes, sharedNow } from '../serverWorkGuard';
import { costBytes, emptyCosts, type RouteCosts, type RouteWork } from './routeCalculation';
import { workingTime, type RouteDayRules, type RouteHours } from './routeDays';
import { findRouteConflict, firstFrom, type RouteConflict, type RouteProblem, type RouteStop } from './routeOrder';
import { planRoute } from './routePlanner';
import { HOST_RUN_MS, SERVER_HOLD_MS, WorkGuardError, createWorkGuard } from '~/utils/workGuard';
import { MAPBOX_PROFILES, type MapCoordinate, type MapStop, type MapboxProfile } from '~/schemas/maps';

const ORIGIN = 'https://api.mapbox.com';
const TIMEOUT_MS = 12_000;
// Processing chunks, not a maximum number of addresses accepted from a caller.
// Mapbox permits 1,000 queries per batch; smaller chunks keep each response short.
const GEOCODE_BATCH_SIZE = 50;
// Provider request sizes, not limits on a route. A Matrix request takes 25
// coordinates (10 with live traffic), so a block of a larger matrix uses half
// for its rows and half for its columns. `perMinute` is Mapbox's default quota.
const MATRIX_LIMITS = { standard: { coordinates: 25, block: 12, perMinute: 60 }, traffic: { coordinates: 10, block: 5, perMinute: 30 } };
const DIRECTIONS_COORDINATES = 25;
const PROVIDER_CONCURRENCY = 6;
// The speed for `straight` costs.
const STRAIGHT_KMH: Record<MapboxProfile, number> = { driving: 40, 'driving-traffic': 30, walking: 4.8, cycling: 15 };
const DAY_SECONDS = 86_400;
// How long reading or answering a request works before other requests get a turn.
const PAUSE_EVERY_MS = 20;
const NAVIGATION_NOTICE = 'Mapbox navigation results are for current display only and must not be stored or cached.';
const matchStatuses = new Set(['matched', 'unmatched', 'not_applicable', 'inferred', 'plausible']);
const matchFields = ['address_number', 'street', 'postcode', 'place', 'region', 'locality', 'country', 'secondary_address'] as const;
const confidences = new Set(['exact', 'high', 'medium', 'low']);
const accuracies = new Set(['rooftop', 'parcel', 'point', 'interpolated', 'approximate', 'intersection']);
const featureTypes = new Set(['country', 'region', 'postcode', 'district', 'place', 'locality', 'neighborhood', 'street', 'address', 'secondary_address']);

export class MapsError extends Error {
	constructor(public status: number, message: string) { super(message); }
}

const fail = (status: number, message: string): never => { throw new MapsError(status, message); };
const coordinate = (value: unknown): value is MapCoordinate =>
	Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n)) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;

async function keyFor(ownerId: string, vaultId: unknown, reveal = revealUserVaultValue): Promise<string> {
	if (typeof vaultId !== 'string' || !vaultId) return fail(400, 'Choose a Mapbox Vault credential.');
	const key = await reveal(ownerId, vaultId);
	if (!key || !/^(pk|sk)\.[A-Za-z0-9._-]+$/.test(key)) return fail(409, 'The selected Mapbox Vault credential is unavailable.');
	return key;
}

async function providerJson(path: string, params: Record<string, string>, key: string, transport: typeof fetch, signal?: AbortSignal, body?: unknown): Promise<any> {
	const url = new URL(path, ORIGIN);
	if (url.origin !== ORIGIN) return fail(500, 'Map service configuration is invalid.');
	for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
	url.searchParams.set('access_token', key);
	const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
	try {
		requestSignal.throwIfAborted();
		const response = await transport(url, { method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), redirect: 'error', credentials: 'omit', cache: 'no-store', signal: requestSignal });
		requestSignal.throwIfAborted();
		if (!response.ok) {
			if (response.status === 429) return fail(429, 'Mapbox rate limit reached. Try again shortly.');
			if (response.status === 401 || response.status === 403) return fail(409, 'Mapbox rejected the selected credential or its API permissions.');
			if (response.status === 400 || response.status === 422) return fail(422, 'Mapbox could not process these locations.');
			return fail(502, 'Mapbox is unavailable. Try again shortly.');
		}
		const reader = response.body?.getReader();
		if (!reader) return fail(502, 'Mapbox returned an empty response.');
		const chunks: Uint8Array[] = [];
		try {
			for (;;) {
				const next = await reader.read();
				requestSignal.throwIfAborted();
				if (next.done) break;
				chunks.push(next.value);
			}
		} finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
		return JSON.parse(Buffer.concat(chunks).toString('utf8'));
	} catch (error) {
		if (error instanceof MapsError) throw error;
		if (signal?.aborted) return fail(499, 'Map request was cancelled.');
		return fail(502, 'Mapbox could not be reached. Try again shortly.');
	}
}

/** The house number a query asks for: a number that starts a part of the address and has a word after it, such as 12 in "3/12 Example St, Sampletown".
 * shortcut: reads the number where English addresses put it, before the street; a query with the number after the street answers "none-asked". */
function askedHouseNumber(query: string): string | undefined {
	for (const part of query.split(',')) {
		const match = /^\s*(?:\d+[a-z]?\s*\/\s*)?(\d+[a-z]?)(?:\s*-\s*\d+[a-z]?)?\s+\p{L}/iu.exec(part);
		if (match) return match[1].toLowerCase();
	}
}

/** The suggestions in a reply, each with `match`: the house number of the query against the one in the result. */
function geocodeSuggestions(data: any, query: string) {
	const asked = askedHouseNumber(query);
	if (!Array.isArray(data?.features)) return fail(502, 'Mapbox returned an incomplete address result.');
	return data.features.flatMap((feature: any) => {
		const coordinates = feature?.geometry?.coordinates;
		const id = feature?.properties?.mapbox_id;
		const properties = feature?.properties;
		const address = typeof properties?.full_address === 'string' ? properties.full_address :
			[properties?.name, properties?.place_formatted].filter(part => typeof part === 'string' && part).join(', ');
		const matchCode: Record<string, string> = {};
		if (confidences.has(properties?.match_code?.confidence)) matchCode.confidence = properties.match_code.confidence;
		for (const field of matchFields) if (matchStatuses.has(properties?.match_code?.[field])) matchCode[field] = properties.match_code[field];
		// The number of an address is in its context, or leads its name.
		const number = properties?.context?.address?.address_number;
		const houseNumber: string | undefined = typeof number === 'string' && number ? number
			: properties?.feature_type === 'address' && typeof properties.name === 'string' ? /^\s*(\d+[a-z]?)\b/i.exec(properties.name)?.[1] : undefined;
		return coordinate(coordinates) && typeof id === 'string' && id && typeof address === 'string' && address
			? [{ id, label: typeof properties.name === 'string' ? properties.name : address, address, coordinates,
				...(featureTypes.has(properties.feature_type) ? { featureType: properties.feature_type as string } : {}),
				...(accuracies.has(properties.coordinates?.accuracy) ? { accuracy: properties.coordinates.accuracy as string } : {}),
				...(Object.keys(matchCode).length ? { matchCode } : {}),
				match: { houseNumber: !asked ? 'none-asked' as const : houseNumber?.toLowerCase().split(/[^0-9a-z]+/).includes(asked) ? 'matched' as const : 'missing' as const } }]
			: [];
	});
}

/** Optional search bias, in the forms Mapbox takes. Proximity is [lng, lat]. */
function searchBias(input: any): { country?: string; proximity?: MapCoordinate } {
	const { country, proximity } = input ?? {};
	const codes: unknown[] = absent(country) ? [] : Array.isArray(country) ? country : [country];
	if (!absent(country) && !(codes.length && codes.every(code => typeof code === 'string' && /^[a-z]{2}$/i.test(code)))) return fail(400, 'country must be a two-letter country code such as au, or a list of them.');
	const near = absent(proximity) ? undefined : [proximity.lng, proximity.lat];
	if (near && !coordinate(near)) return fail(400, 'proximity must be {lat, lng} with lat from -90 to 90 and lng from -180 to 180.');
	return { country: codes.length ? codes.join(',').toLowerCase() : undefined, proximity: near as MapCoordinate | undefined };
}

export async function mapboxGeocode(ownerId: string, input: any, transport: typeof fetch = fetch, reveal = revealUserVaultValue, signal?: AbortSignal) {
	if (input?.autocomplete !== undefined && typeof input.autocomplete !== 'boolean') return fail(400, 'Autocomplete must be true or false.');
	const { country, proximity } = searchBias(input);
	const permanent = input?.permanent === true;
	const autocomplete = permanent ? false : input?.autocomplete ?? true;
	const cachePolicy = permanent ? 'permanent-geocoding-only' as const : 'transient' as const;
	if (input?.queries !== undefined) {
		if (input.query !== undefined || !Array.isArray(input.queries)) return fail(400, 'Choose one address or a list of address queries.');
		const entries: { id: string; query: string; expectedId?: string }[] = input.queries.map((entry: any) => {
			if (!entry || typeof entry.id !== 'string' || !entry.id || typeof entry.query !== 'string' || !entry.query.trim()) return fail(400, 'Every address query needs an ID and address.');
			if (permanent && (typeof entry.expectedId !== 'string' || !entry.expectedId)) return fail(400, 'Choose each address suggestion before saving it.');
			return { id: entry.id, query: entry.query.trim(), ...(permanent ? { expectedId: entry.expectedId } : {}) };
		});
		if (new Set(entries.map(entry => entry.id)).size !== entries.length) return fail(400, 'Address query IDs must be unique.');
		const key = await keyFor(ownerId, input.vaultId, reveal);
		const unique = [...new Set(entries.map(entry => entry.query))];
		const byQuery = new Map<string, ReturnType<typeof geocodeSuggestions>>();
		for (let offset = 0; offset < unique.length; offset += GEOCODE_BATCH_SIZE) {
			if (signal?.aborted) return fail(499, 'Map request was cancelled.');
			const queries = unique.slice(offset, offset + GEOCODE_BATCH_SIZE);
			const data = await providerJson('/search/geocode/v6/batch', { permanent: String(permanent) }, key, transport, signal,
				queries.map(query => ({ q: query, autocomplete, limit: permanent ? 1 : 8, types: ['address', 'street', 'place', 'locality'], country, proximity })));
			if (!Array.isArray(data?.batch) || data.batch.length !== queries.length) return fail(502, 'Mapbox returned an incomplete address batch.');
			queries.forEach((query, index) => byQuery.set(query, geocodeSuggestions(data.batch[index], query)));
		}
		const results = entries.map(entry => {
			const suggestions = byQuery.get(entry.query)!;
			if (permanent && suggestions[0]?.id !== entry.expectedId) return fail(409, 'A selected address changed. Search again before saving.');
			return { id: entry.id, suggestions };
		});
		return { ok: true as const, results, cachePolicy };
	}
	const query = typeof input?.query === 'string' ? input.query.trim() : '';
	if (!query) return fail(400, 'Enter an address.');
	if (permanent && (typeof input?.expectedId !== 'string' || !input.expectedId)) return fail(400, 'Choose an address suggestion before saving it.');
	const key = await keyFor(ownerId, input?.vaultId, reveal);
	const data = await providerJson('/search/geocode/v6/forward', { q: query, autocomplete: String(autocomplete), permanent: String(permanent), limit: permanent ? '1' : '8', types: 'address,street,place,locality', ...(country ? { country } : {}), ...(proximity ? { proximity: proximity.join(',') } : {}) }, key, transport, signal);
	const suggestions = geocodeSuggestions(data, query);
	if (permanent && suggestions[0]?.id !== input.expectedId) return fail(409, 'The selected address changed. Search again before saving.');
	return { ok: true as const, suggestions, cachePolicy };
}

let pausedAt = 0;
/** `items.map(turn)` for lists that can be very long: other requests are answered in between. */
async function mapWithPauses<T, R>(items: T[], turn: (item: T, index: number) => R): Promise<R[]> {
	const results: R[] = [];
	for (let index = 0; index < items.length; index++) {
		if (performance.now() - pausedAt > PAUSE_EVERY_MS) {
			await new Promise(resolve => setImmediate(resolve));
			pausedAt = performance.now();
		}
		results.push(turn(items[index], index));
	}
	return results;
}

const absent = (value: unknown) => value === undefined || value === null || value === '';

/** Runs every job with a few in flight; the first failure cancels the rest. */
async function providerJobs<T>(jobs: ((signal: AbortSignal) => Promise<T>)[], signal?: AbortSignal): Promise<T[]> {
	const stop = new AbortController();
	const shared = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
	const results: T[] = new Array(jobs.length);
	let next = 0;
	const worker = async () => {
		while (next < jobs.length && !shared.aborted) { const index = next++; results[index] = await jobs[index](shared); }
	};
	try { await Promise.all(Array.from({ length: Math.min(PROVIDER_CONCURRENCY, jobs.length) }, worker)); }
	catch (error) { stop.abort(); throw error; }
	if (signal?.aborted) return fail(499, 'Map request was cancelled.');
	return results;
}

// Not a stop limit: refuses only work this server has no memory for, or that has no first plan by the time the host ends the request.
const refuseHeldServer = (error: unknown): never => {
	if (!(error instanceof WorkGuardError)) throw error;
	return fail(503, error.reason === 'memory' ? 'The map service does not have enough free memory for this many different locations right now.' : 'The map service could not plan this many stops and dates in time right now.');
};

/** Road seconds and metres between every pair of distinct places. */
async function roadCosts(places: MapCoordinate[], profile: MapboxProfile, key: string, transport: typeof fetch, signal?: AbortSignal): Promise<RouteCosts> {
	// Three times: this table, the copy for the calculation, and the message that carries it there.
	createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes: freeHeapBytes }).allocate(3 * costBytes(places.length));
	const costs = emptyCosts(places.length);
	if (places.length < 2) return costs;
	const limits = profile === 'driving-traffic' ? MATRIX_LIMITS.traffic : MATRIX_LIMITS.standard;
	const all = places.map((_, index) => index);
	// Even blocks: a trailing 1x1 request would be below the provider's minimum.
	const count = places.length <= limits.coordinates ? 1 : Math.ceil(places.length / limits.block);
	const blocks = Array.from({ length: count }, (_, index) => all.slice(Math.floor(index * all.length / count), Math.floor((index + 1) * all.length / count)));
	const jobs = blocks.flatMap(rows => blocks.map(columns => async (jobSignal: AbortSignal) => {
		const listed = rows === columns ? rows : [...rows, ...columns];
		const params: Record<string, string> = { annotations: 'duration,distance' };
		if (rows !== columns) {
			params.sources = rows.map((_, index) => index).join(';');
			params.destinations = columns.map((_, index) => rows.length + index).join(';');
		}
		const data = await providerJson(`/directions-matrix/v1/mapbox/${profile}/${listed.map(index => places[index].join(',')).join(';')}`, params, key, transport, jobSignal);
		if (data?.code === 'NoRoute') return fail(422, 'Mapbox could not find a route between some of these stops.');
		const table = (value: any) => Array.isArray(value) && value.length === rows.length && value.every((row: any) => Array.isArray(row) && row.length === columns.length);
		if (data?.code !== 'Ok' || !table(data.durations) || !table(data.distances)) return fail(502, 'Mapbox returned an incomplete travel-time table.');
		rows.forEach((from, row) => columns.forEach((to, column) => {
			if (from === to) return;
			const duration = data.durations[row][column];
			const distance = data.distances[row][column];
			if (duration === null || distance === null) return fail(422, 'Mapbox could not find a route between some of these stops.');
			if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(distance) || distance < 0) return fail(502, 'Mapbox returned an incomplete travel-time table.');
			costs.seconds[from][to] = duration;
			costs.meters[from][to] = distance;
		}));
	}));
	try { await providerJobs(jobs, signal); }
	catch (error) {
		// Retrying cannot help when one route needs more than a minute's quota.
		if (error instanceof MapsError && error.status === 429 && jobs.length > limits.perMinute) return fail(429, `This route has ${places.length} different locations and needs ${jobs.length} Mapbox Matrix requests, more than your Mapbox rate limit allows at once. Use straight-line costs, fewer locations, or a higher Mapbox limit.`);
		throw error;
	}
	return costs;
}

/** The caller's travel times and distances, which have a row and a column for every stop, as a table between distinct places.
 * `firsts` has the first stop at each place: its row and column count for every stop there. */
async function tableCosts(costs: any, stops: MapStop[], firsts: number[]): Promise<RouteCosts> {
	for (const name of ['seconds', 'meters'] as const) {
		const table: unknown = costs?.[name];
		if (!Array.isArray(table)) return fail(400, `costs.${name} must be a list with one row for every stop.`);
		if (table.length !== stops.length) return fail(400, `costs.${name} has ${table.length} rows, but this route has ${stops.length} stops.`);
		await mapWithPauses(table, (row: unknown, from) => {
			if (!Array.isArray(row) || row.length !== stops.length) return fail(400, `costs.${name}[${from}], the row of stop ${stops[from].id}, must have ${stops.length} numbers: one for every stop.`);
			const to = row.findIndex(cost => !(typeof cost === 'number' && Number.isFinite(cost) && cost >= 0));
			if (to >= 0) fail(400, `costs.${name}[${from}][${to}], from stop ${stops[from].id} to stop ${stops[to].id}, must be a number from 0.`);
		});
	}
	// As for roads: this table, the copy for the calculation, and the message that carries it there.
	createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes: freeHeapBytes }).allocate(3 * costBytes(firsts.length));
	// Staying at a place is free, as in a table of roads. The solver counts on that.
	const between = (table: number[][]) => mapWithPauses(firsts, from => firsts.map(to => from === to ? 0 : table[from][to]));
	return { seconds: await between(costs.seconds), meters: await between(costs.meters) };
}

type RoadLine = { coordinates: MapCoordinate[]; meters: number; seconds: number };

/** One line along the roads through each path, in order. All paths share one set of provider jobs.
 * With `each`, a path Mapbox cannot route answers its own error and the other paths keep their lines. */
async function roadLines(paths: MapCoordinate[][], profile: MapboxProfile, key: string, transport: typeof fetch, signal?: AbortSignal, each = false): Promise<(RoadLine | MapsError)[]> {
	const jobs: ((signal: AbortSignal) => Promise<RoadLine | MapsError>)[] = [];
	const parts = paths.map(path => {
		const points = path.filter((point, index) => !index || point.join() !== path[index - 1].join());
		const first = jobs.length;
		for (let start = 0; start < points.length - 1; start += DIRECTIONS_COORDINATES - 1) {
			const part = points.slice(start, start + DIRECTIONS_COORDINATES);
			jobs.push(async (jobSignal: AbortSignal) => {
				try {
					const data = await providerJson(`/directions/v5/mapbox/${profile}/${part.map(point => point.join(',')).join(';')}`, { geometries: 'geojson', overview: 'full', steps: 'false' }, key, transport, jobSignal);
					if (data?.code === 'NoRoute' || data?.code === 'NoSegment') return fail(422, 'Mapbox could not find a route between some of these stops.');
					const route = data?.routes?.[0];
					const line = route?.geometry;
					if (data?.code !== 'Ok' || line?.type !== 'LineString' || !Array.isArray(line.coordinates) || line.coordinates.length < 2 || !line.coordinates.every(coordinate)) return fail(502, 'Mapbox returned an incomplete route line.');
					// Only `lines` reports the totals, so only it refuses a reply without them.
					if (each && ![route.distance, route.duration].every(total => Number.isFinite(total) && total >= 0)) return fail(502, 'Mapbox returned an incomplete route line.');
					return { coordinates: line.coordinates as MapCoordinate[], meters: route.distance as number, seconds: route.duration as number };
				} catch (error) {
					// A 422 is about the points of this path. A rate limit, a refused credential or an outage is about every path.
					if (each && error instanceof MapsError && error.status === 422) return error;
					throw error;
				}
			});
		}
		return { start: points[0], first, end: jobs.length };
	});
	const answers = await providerJobs(jobs, signal);
	return parts.map(({ start, first, end }) => {
		const pieces = answers.slice(first, end);
		const refused = pieces.find((piece): piece is MapsError => piece instanceof MapsError);
		if (refused) return refused;
		const roads = pieces as RoadLine[];
		return {
			coordinates: roads.length ? roads.flatMap(({ coordinates: line }, index) => index && line[0].join() === roads[index - 1].coordinates.at(-1)!.join() ? line.slice(1) : line) : [start, start],
			meters: roads.reduce((total, road) => total + road.meters, 0), seconds: roads.reduce((total, road) => total + road.seconds, 0)
		};
	});
}
/** The lines alone, as `optimize` draws them: one failure fails them all. */
const roadGeometry = async (paths: MapCoordinate[][], profile: MapboxProfile, key: string, transport: typeof fetch, signal?: AbortSignal) =>
	(await roadLines(paths, profile, key, transport, signal) as RoadLine[]).map(road => road.coordinates);

function clockSeconds(value: unknown, label: string): number {
	const match = typeof value === 'string' ? /^(\d{2,3}):([0-5]\d)$/.exec(value) : null;
	if (!match) return fail(400, `${label} must be a time such as 08:30.`);
	return Number(match[1]) * 3600 + Number(match[2]) * 60;
}
// Hours keep counting past midnight: 01:10 the next day is 25:10.
const clockText = (seconds: number) => {
	const minutes = Math.round(seconds / 60);
	return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};
const tenths = (value: number) => Math.round(value * 10) / 10;
const inMinutes = (seconds: number) => tenths(seconds / 60);

const STOP_CONSTRAINTS = ['priority', 'serviceMinutes', 'bufferMinutes', 'window'] as const;
const ROUTE_CONSTRAINTS = ['rules', 'departAt', 'priorityMode', 'priorityTolerance', 'costSource', 'costs', 'fixedStart', 'fixedEnd', 'days'] as const;
/** In the fields of a stop an empty list of dates sets nothing, like a missing field. */
const unset = (value: unknown) => absent(value) || (Array.isArray(value) && !value.length);
const dateField = (stop: any) => (['dates', 'earliestDate', 'latestDate'] as const).find(name => !unset(stop[name]));

function choice<T extends string>(value: unknown, options: readonly [T, ...T[]], label: string): T {
	if (absent(value)) return options[0];
	return options.includes(value as T) ? value as T : fail(400, `${label} must be ${options.join(' or ')}.`);
}
function flag(value: unknown, fallback: boolean, label: string): boolean {
	if (absent(value)) return fallback;
	return typeof value === 'boolean' ? value : fail(400, `${label} must be true or false.`);
}

/** Where travel times come from. A table and another source contradict each other, so sending both is refused. */
function costSourceOf(input: any) {
	const source = choice(input.costSource, ['road', 'straight', 'table'], 'Cost source');
	if (absent(input.costs)) return source === 'table' ? fail(400, 'costSource table needs costs: {seconds, meters}.') : source;
	return absent(input.costSource) || source === 'table' ? 'table' : fail(400, `Send costs or costSource ${source}, not both.`);
}

/** Whole days since 1970, so dates can be counted. */
function dateNumber(value: unknown, label: string): number {
	const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
	// A day such as 30 February rolls over to another date.
	if (!date || Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value as string)) return fail(400, `${label} must be a date such as 2027-01-04.`);
	return date.getTime() / DAY_SECONDS / 1000;
}
const dateText = (number: number) => new Date(number * DAY_SECONDS * 1000).toISOString().split('T')[0];

/** The working hours in `value`. `on` names the date they are for. */
function dayHours(value: any, departAt: number, on = ''): RouteHours {
	const { maxMinutesPerDay, breakMinutes } = value;
	const breakSeconds = absent(breakMinutes) ? 0 : typeof breakMinutes === 'number' && breakMinutes >= 0 ? breakMinutes * 60 : fail(400, `Break minutes${on} must be 0 or more.`);
	if (!absent(value.windows)) return windowHours(value, breakSeconds, on);
	if (absent(value.dayEnd) && absent(maxMinutesPerDay)) return fail(400, `Days need a dayEnd time or maxMinutesPerDay${on}.`);
	const start = absent(value.dayStart) ? departAt : clockSeconds(value.dayStart, `The day start${on}`);
	if (start >= DAY_SECONDS) return fail(400, `The day start${on} must be before 24:00.`);
	if (!absent(maxMinutesPerDay) && !(typeof maxMinutesPerDay === 'number' && maxMinutesPerDay > 0 && maxMinutesPerDay <= 1440)) return fail(400, `Minutes per day${on} must be more than 0 and at most 1440.`);
	const dayEnd = absent(value.dayEnd) ? Infinity : clockSeconds(value.dayEnd, `The day end${on}`);
	if (dayEnd <= start) return fail(400, `The day end${on} must be after the day start.`);
	if (dayEnd < Infinity && dayEnd > start + DAY_SECONDS) return fail(400, `A working day${on} cannot be longer than 24 hours.`);
	const end = Math.min(dayEnd, absent(maxMinutesPerDay) ? Infinity : start + maxMinutesPerDay * 60);
	if (breakSeconds >= end - start) return fail(400, `The break${on} must be shorter than the working day.`);
	return { start, end, breakSeconds };
}

const ONE_WINDOW = ['dayStart', 'dayEnd', 'maxMinutesPerDay'] as const;
/** A day with several working windows. Time off that is long enough is the break. */
function windowHours(value: any, breakSeconds: number, on: string): RouteHours {
	const other = ONE_WINDOW.find(field => !absent(value[field]));
	if (other) return fail(400, `Send windows or ${other}${on}, not both.`);
	if (!Array.isArray(value.windows) || !value.windows.length) return fail(400, `The windows${on} must be a list with at least one start and end time.`);
	const windows = value.windows.map((window: any) => ({ start: clockSeconds(window?.start, `Every window start${on}`), end: clockSeconds(window?.end, `Every window end${on}`) })).sort((a: { start: number }, b: { start: number }) => a.start - b.start) as { start: number; end: number }[];
	const [{ start }, { end }] = [windows[0], windows.at(-1)!];
	if (start >= DAY_SECONDS) return fail(400, `The first window${on} must start before 24:00.`);
	if (windows.some(window => window.end <= window.start)) return fail(400, `Every window${on} must end after it starts.`);
	if (windows.some((window, at) => at > 0 && window.start < windows[at - 1].end)) return fail(400, `The windows${on} must not overlap.`);
	if (end > start + DAY_SECONDS) return fail(400, `The windows${on} cannot span more than 24 hours.`);
	const rested = windows.some((window, at) => at > 0 && window.start - windows[at - 1].end >= breakSeconds);
	if (!rested && windows.every(window => breakSeconds >= window.end - window.start)) return fail(400, `The break${on} must be shorter than the longest window.`);
	return { start, end, breakSeconds: rested ? 0 : breakSeconds, ...(windows.length > 1 ? { windows } : {}) };
}

/** The days that stay at their last stop. No day in the list is the same as no list. */
function stayingDays(value: unknown): Pick<RouteDayRules, 'continueFromLastStop'> {
	if (absent(value) || value === false) return {};
	if (value === true) return { continueFromLastStop: true };
	if (!Array.isArray(value) || !value.every(day => Number.isSafeInteger(day) && day >= 0)) return fail(400, 'days.continueFromLastStop must be true, false or a list of day numbers: whole numbers from 0, the first day.');
	return value.length ? { continueFromLastStop: value } : {};
}

/** Links days of the plan to dates: the date of a day, and how many of its days come before a date. */
type Calendar = { dateOf: (day: number) => string; daysBefore: (date: number) => number };
type DayOptions = RouteDayRules & { calendar?: Calendar };
/** Validates `days`; without it the route stays one continuous run. */
async function dayOptions(value: any, departAt: number, roundtrip: boolean): Promise<DayOptions | null> {
	if (absent(value)) return null;
	if (typeof value !== 'object' || Array.isArray(value)) return fail(400, 'Days must be an object with working hours or minutes per day.');
	const { maxDays, startDate, skipWeekdays } = value;
	const listed = absent(value.dates) ? null : await freeDays(value, departAt);
	// An entry can replace the windows or the hours of every day, so having both would go unnoticed.
	if (listed && !absent(value.windows)) dayHours(value, departAt);
	const hours = listed ? listed.each[0] : dayHours(value, departAt);
	if (!absent(maxDays) && !(Number.isSafeInteger(maxDays) && maxDays >= 1)) return fail(400, 'The most days must be a whole number from 1.');
	const first = absent(startDate) ? null : dateNumber(startDate, 'The start date');
	const skipped: unknown[] = absent(skipWeekdays) ? [] : Array.isArray(skipWeekdays) ? skipWeekdays : [skipWeekdays];
	if (!skipped.every((day): day is number => Number.isInteger(day) && (day as number) >= 0 && (day as number) <= 6)) return fail(400, 'Skipped weekdays must be a list of numbers from 0 (Sunday) to 6 (Saturday).');
	if (new Set(skipped).size === 7) return fail(400, 'At least one weekday must stay a working day.');
	return {
		...hours, returnToStart: flag(value.returnToStart, roundtrip, 'returnToStart'), maxDays: absent(maxDays) ? Infinity : maxDays,
		...(choice(value.fill, ['driving', 'front'], 'days.fill') === 'front' ? { fill: 'front' } : {}), ...stayingDays(value.continueFromLastStop),
		...(listed ?? (first === null ? {} : { calendar: workingDays(first, skipped) }))
	};
}
/** The listed free days in order, each with its own hours. */
async function freeDays(days: any, departAt: number): Promise<{ each: RouteHours[]; calendar: Calendar }> {
	if (!Array.isArray(days.dates)) return fail(400, 'days.dates must be a list of dates.');
	if (!days.dates.length) return fail(400, 'days.dates needs at least one free day. Leave it out to plan without dates.');
	for (const other of ['startDate', 'skipWeekdays']) if (!unset(days[other])) return fail(400, `days.${other} cannot be used together with days.dates.`);
	const listed = (await mapWithPauses(days.dates, (entry: any) => {
		const own = typeof entry === 'object' && entry && !Array.isArray(entry) ? entry : { date: entry };
		return { own, number: dateNumber(own.date, 'Every date in days.dates') };
	})).sort((a, b) => a.number - b.number);
	const numbers = listed.map(day => day.number);
	const twice = numbers.find((number, index) => number === numbers[index + 1]);
	if (twice !== undefined) return fail(400, `days.dates lists ${dateText(twice)} more than once.`);
	const each = await mapWithPauses(listed, ({ own, number }) => {
		const set = Object.fromEntries(Object.entries(own).filter(([, value]) => !absent(value)));
		// Windows replace the hours that the days have, and the other way round.
		const replaced = set.windows ? ONE_WINDOW : ONE_WINDOW.some(field => field in set) ? ['windows'] : [];
		return dayHours({ ...days, ...Object.fromEntries(replaced.map(field => [field, undefined])), ...set }, departAt, ` on ${dateText(number)}`);
	});
	return { each, calendar: { dateOf: day => dateText(numbers[day]), daysBefore: date => firstFrom(numbers, date) } };
}
/** Every day from `first` on except the skipped weekdays, counted in whole weeks: dates can be far apart. */
function workingDays(first: number, skipped: number[]): Calendar {
	const works = (number: number) => !skipped.includes(new Date(number * DAY_SECONDS * 1000).getUTCDay());
	const perWeek = 7 - new Set(skipped).size;
	return {
		dateOf: day => {
			let number = first + Math.floor(day / perWeek) * 7;
			for (let more = day % perWeek; more || !works(number); number++) if (works(number)) more--;
			return dateText(number);
		},
		daysBefore: date => {
			const weeks = Math.max(0, Math.floor((date - first) / 7));
			let count = weeks * perWeek;
			for (let number = first + weeks * 7; number < date; number++) if (works(number)) count++;
			return count;
		}
	};
}
/** The days of the plan that a stop's date fields allow. */
function stopDays(stop: any, days: DayOptions | null): Pick<RouteStop, 'firstDay' | 'lastDay' | 'onDays'> {
	const field = dateField(stop);
	if (!field) return {};
	if (!days?.calendar) return fail(400, `${field} for stop ${stop.id} needs dated days: send days.dates or days.startDate.`);
	if (!unset(stop.dates) && !Array.isArray(stop.dates)) return fail(400, `dates for stop ${stop.id} must be a list of dates.`);
	const { daysBefore } = days.calendar;
	const day = (name: string, value: unknown) => dateNumber(value, `${name} for stop ${stop.id}`);
	const allowed = {
		...(absent(stop.earliestDate) ? {} : { firstDay: daysBefore(day('earliestDate', stop.earliestDate)) }),
		...(absent(stop.latestDate) ? {} : { lastDay: daysBefore(day('latestDate', stop.latestDate) + 1) - 1 }),
		// A date that is no day of the plan has as many days before it as the date after it.
		...(unset(stop.dates) ? {} : { onDays: [...new Set<number>(stop.dates.map((value: unknown) => day('Every date in dates', value)))].filter(date => daysBefore(date) < daysBefore(date + 1)).map(daysBefore).sort((a, b) => a - b) })
	};
	return days.each && allowed.firstDay === days.each.length ? { onDays: [] } : allowed;
}

function priorityTolerance(value: any, mode: RouteProblem['priorityMode']): RouteProblem['tolerance'] {
	if (absent(value)) return undefined;
	if (mode !== 'tiered') return fail(400, 'priorityTolerance only works with priorityMode tiered.');
	if (typeof value !== 'object' || Array.isArray(value)) return fail(400, 'priorityTolerance must be an object with days or minutes.');
	const { days, minutes } = value;
	if (!absent(days) && !(Number.isSafeInteger(days) && days >= 0)) return fail(400, 'priorityTolerance.days must be a whole number from 0.');
	if (!absent(minutes) && !(typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0)) return fail(400, 'priorityTolerance.minutes must be 0 or more.');
	return { days: absent(days) ? 0 : days, ...(absent(minutes) ? {} : { seconds: minutes * 60 }) };
}

/** Validates the constraint fields and turns them into solver indexes and seconds. */
async function routeConstraints(input: any, stops: any[], roundtrip: boolean) {
	const duration = (value: unknown, id: string, label: string) => absent(value) ? 0
		: typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value * 60 : fail(400, `${label} for stop ${id} must be 0 or more.`);
	const constrained = await mapWithPauses(stops, (stop): Omit<RouteStop, 'location'> => {
		const { id, priority, window } = stop;
		if (!absent(priority) && !(Number.isSafeInteger(priority) && priority >= 1)) return fail(400, `Priority for stop ${id} must be a whole number from 1.`);
		if (!absent(window) && (typeof window !== 'object' || Array.isArray(window))) return fail(400, `The time window for stop ${id} needs a start or end time.`);
		const windowStart = absent(window?.start) ? undefined : clockSeconds(window.start, `The window start for stop ${id}`);
		const windowEnd = absent(window?.end) ? undefined : clockSeconds(window.end, `The window end for stop ${id}`);
		if (windowStart !== undefined && windowEnd !== undefined && windowStart > windowEnd) return fail(400, `The time window for stop ${id} ends before it starts.`);
		return { serviceSeconds: duration(stop.serviceMinutes, id, 'Service minutes'), bufferSeconds: duration(stop.bufferMinutes, id, 'Buffer minutes'), windowStart, windowEnd, priority: absent(priority) ? undefined : priority };
	});
	if (!absent(input.rules) && !Array.isArray(input.rules)) return fail(400, 'Rules must be a list of before and after stops.');
	const indexes = new Map(stops.map((stop, index) => [stop.id, index]));
	const rules = (absent(input.rules) ? [] : input.rules).map((rule: any): [number, number] => {
		const find = (id: unknown) => indexes.get(id) ?? fail(400, typeof id === 'string' && id ? `A rule names stop ${id}, which is not on this route.` : 'Every rule needs a before and an after stop.');
		return [find(rule?.before), find(rule?.after)];
	});
	const departAt = absent(input.departAt) ? 8 * 3600 : clockSeconds(input.departAt, 'The departure time');
	if (departAt >= DAY_SECONDS) return fail(400, 'The departure time must be before 24:00.');
	const fixedStart = flag(input.fixedStart, true, 'fixedStart');
	const fixedEnd = flag(input.fixedEnd, !roundtrip, 'fixedEnd');
	const priorityMode = choice(input.priorityMode, ['prefer', 'strict', 'tiered'], 'Priority mode');
	const refuse = (conflict: RouteConflict | null) => {
		if (!conflict) return;
		const ids = conflict.stops.map(index => stops[index].id as string);
		fail(400, {
			cycle: `These rules form a loop: ${[...ids, ids[0]].join(' → ')}.`,
			'fixed-start': `A rule puts stop ${ids[0]} before ${ids[1]}, but ${ids[1]} is the fixed start.`,
			'fixed-end': `A rule puts stop ${ids[0]} before ${ids[1]}, but ${ids[0]} is the fixed end.`,
			priority: `A rule puts stop ${ids[0]} before ${ids[1]}, but strict priorities visit ${ids[1]} first.`,
			date: `The rules put stop ${ids[0]} before ${ids[1]}, but every date of ${ids[0]} is after the last date of ${ids[1]}.`
		}[conflict.kind]);
	};
	refuse(findRouteConflict({ stops: constrained as RouteStop[], rules, fixedStart, fixedEnd, priorityMode }));
	const tolerance = priorityTolerance(input.priorityTolerance, priorityMode);
	const days = await dayOptions(input.days, departAt, roundtrip);
	await mapWithPauses(stops, (stop, index) => {
		const field = dateField(stop);
		const end = !index && fixedStart ? 'start' : index === stops.length - 1 && fixedEnd ? 'end' : '';
		if (field && end) fail(400, `Stop ${stop.id} is the fixed ${end}, so it cannot have ${field}.`);
		Object.assign(constrained[index], stopDays(stop, days));
	});
	const dated = stops.some(dateField);
	// Dates can leave years of days without stops between two others, and the plan would have to count and return them all.
	if (dated && Array.isArray(days?.continueFromLastStop) && !days.each) return fail(400, 'With dates on stops, a list in days.continueFromLastStop needs the free days in days.dates. Send those, or true for every day.');
	if (dated) refuse(findRouteConflict({ stops: constrained as RouteStop[], rules, fixedStart, fixedEnd, priorityMode }));
	// Replies to requests without any of the schedule fields stay as they were.
	const scheduled = priorityMode === 'tiered' || !!days?.each || dated;
	return { constrained, scheduled, days, tolerance, rules, departAt, fixedStart, fixedEnd, priorityMode, costSource: costSourceOf(input) };
}

async function constrainedOptimize(ownerId: string, input: any, stops: MapStop[], profile: MapboxProfile, roundtrip: boolean, transport: typeof fetch, reveal: typeof revealUserVaultValue, plan: typeof planRoute, signal?: AbortSignal) {
	const ends = sharedNow() + HOST_RUN_MS;
	const { constrained, costSource, days, scheduled, ...options } = await routeConstraints(input, stops, roundtrip);
	const road = costSource === 'road';
	const key = road ? await keyFor(ownerId, input.vaultId, reveal) : '';
	// Stops at one address share a matrix row, so each place is priced once.
	const placeOf = new Map<string, number>();
	const places: MapCoordinate[] = [];
	const firsts: number[] = [];
	const routeStops = constrained.map((stop, index): RouteStop => {
		const name = stops[index].coordinates.join();
		if (!placeOf.has(name)) { placeOf.set(name, places.length); places.push(stops[index].coordinates); firsts.push(index); }
		return { ...stop, location: placeOf.get(name)! };
	});
	const costs = road ? await roadCosts(places, profile, key, transport, signal) : costSource === 'table' ? await tableCosts(input.costs, stops, firsts) : { places, kmh: STRAIGHT_KMH[profile] };
	// The search sees the stops by ID, not in request order, so sending its answer back finds the same answer.
	const last = stops.length - 1;
	const pinned = (index: number) => index === 0 && options.fixedStart ? -1 : index === last && options.fixedEnd ? 1 : 0;
	const listed = stops.map((_, index) => index).sort((a, b) => pinned(a) - pinned(b) || (stops[a].id < stops[b].id ? -1 : 1));
	const inputOrder = new Array<number>(stops.length);
	listed.forEach((index, at) => { inputOrder[index] = at; });
	// Only numbers and rules: no IDs, no credential, and no calendar, which a thread could not be given anyway.
	const { calendar, ...dayRules } = days ?? {} as DayOptions;
	const work: RouteWork = { ...options, costs, roundtrip, stops: listed.map(index => routeStops[index]), rules: options.rules.map(([before, after]): [number, number] => [inputOrder[before], inputOrder[after]]), days: days && dayRules, inputOrder };
	const planned = await plan(ownerId, work, ends, signal);
	const { budgetReached } = planned;
	const original = (at: number) => listed[at];
	const runs = await mapWithPauses(planned.runs, run => ({ ...run, ...(run.from === undefined ? {} : { from: original(run.from) }), visits: run.visits.map(visit => ({ ...visit, stop: original(visit.stop) })) }));
	const delays = new Map(planned.delays.map(({ stop, days: later, seconds }) => [original(stop), { days: later, minutes: inMinutes(seconds) }]));
	const dateOf = ({ day }: { day?: number }) => calendar && day !== undefined ? { date: calendar.dateOf(day) } : {};
	const delayOf = (stop: number) => { const priorityDelay = delays.get(stop); return priorityDelay && (priorityDelay.days || priorityDelay.minutes) ? { priorityDelay } : {}; };
	const visits = runs.flatMap(run => run.visits);
	const order = visits.map(visit => visit.stop);
	const pathOf = (run: (typeof runs)[number]) => [...(run.from === undefined ? [] : [run.from]), ...run.visits.map(visit => visit.stop)];
	// The first day always leaves from the start point, where every drive back ends.
	const [home = 0] = runs.length ? pathOf(runs[0]) : [];
	const paths = await mapWithPauses(runs, run => {
		const path = pathOf(run).map(index => stops[index].coordinates);
		if (run.returnLeg) path.push(stops[home].coordinates);
		return path.length > 1 ? path : [path[0], path[0]];
	});
	const lines = road ? await roadGeometry(paths, profile, key, transport, signal) : paths;
	const coordinates = lines.length ? lines.flat() : [stops[0].coordinates, stops[0].coordinates];
	const orderedStopIds = order.map(index => stops[index].id);
	const inDay = (day: number) => days ? { day } : {};
	const schedule = runs.flatMap((run, day) => run.visits.map(visit => ({
		id: stops[visit.stop].id, ...inDay(day), ...(scheduled ? dateOf(run) : {}), arrive: clockText(visit.arrive), start: clockText(visit.start), depart: clockText(visit.depart),
		waitMinutes: inMinutes(visit.wait), lateMinutes: inMinutes(visit.late), travelMinutesFromPrevious: inMinutes(visit.travel), distanceMetersFromPrevious: tenths(visit.meters),
		...delayOf(visit.stop)
	})));
	const legs = runs.flatMap((run, day) => {
		const leg = (from: number, to: number, { travel, meters }: { travel: number; meters: number }) => ({ from: stops[from].id, to: stops[to].id, ...inDay(day), travelMinutes: inMinutes(travel), distanceMeters: tenths(meters) });
		const path = pathOf(run);
		const driven = run.from === undefined ? run.visits.slice(1) : run.visits;
		return [...driven.map((visit, index) => leg(path[index], visit.stop, visit)), ...(run.returnLeg && (path.length > 1 || path[0] !== home) ? [leg(path.at(-1)!, home, run.returnLeg)] : [])];
	});
	const sum = (values: (number | undefined)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
	const travelOf = (some: typeof runs) => tenths(sum(some.flatMap(run => run.visits.map(visit => visit.travel))) + sum(some.map(run => run.returnLeg?.travel)));
	const metersOf = (some: typeof runs) => tenths(sum(some.flatMap(run => run.visits.map(visit => visit.meters))) + sum(some.map(run => run.returnLeg?.meters)));
	const durationSeconds = travelOf(runs);
	const distanceMeters = metersOf(runs);
	const placed = new Set(order);
	const visited = routeStops.filter((_, index) => placed.has(index));
	const dayPlan = days ? {
		days: await mapWithPauses(runs, (run, index) => {
			const hours = days.each?.[index] ?? days;
			return {
				index, ...dateOf(run), ...(run.from === undefined || run.from === home ? {} : { from: stops[run.from].id }), stopIds: run.visits.map(visit => stops[visit.stop].id), start: clockText(hours.start), end: clockText(run.finish),
				travelMinutes: inMinutes(travelOf([run])), serviceMinutes: inMinutes(sum(run.visits.map(visit => routeStops[visit.stop].serviceSeconds))), bufferMinutes: inMinutes(sum(run.visits.map(visit => routeStops[visit.stop].bufferSeconds))),
				waitMinutes: inMinutes(sum(run.visits.map(visit => visit.wait))), distanceMeters: metersOf([run]),
				...(run.breakStart === undefined ? {} : { break: { start: clockText(run.breakStart), end: clockText(run.breakStart + hours.breakSeconds) } }),
				...(scheduled ? { freeMinutes: inMinutes(Math.max(0, workingTime(hours, run.finish) - (run.visits.length ? 0 : hours.breakSeconds))) } : {}),
				geometry: { type: 'LineString' as const, coordinates: lines[index] }
			};
		}),
		unassigned: planned.unassigned.map(({ stop, reason }) => ({ stopId: stops[original(stop)].id, reason }))
	} : {};
	return {
		ok: true as const, orderedStopIds, geometry: { type: 'LineString' as const, coordinates }, distanceMeters, durationSeconds, schedule, legs,
		totals: {
			travelMinutes: inMinutes(durationSeconds), serviceMinutes: inMinutes(sum(visited.map(stop => stop.serviceSeconds))), bufferMinutes: inMinutes(sum(visited.map(stop => stop.bufferSeconds))),
			waitMinutes: inMinutes(sum(visits.map(visit => visit.wait))), lateMinutes: inMinutes(sum(visits.map(visit => visit.late))), finish: clockText(runs.at(-1)?.finish ?? days!.start), distanceMeters
		},
		violations: schedule.filter(visit => visit.lateMinutes > 0).map(visit => ({ type: 'window' as const, stopId: visit.id, lateMinutes: visit.lateMinutes })),
		...dayPlan, ...(budgetReached ? { budgetReached } : {}), costSource, solver: 'thingtime-route-order' as const, cachePolicy: road ? 'transient' as const : 'storable' as const,
		notice: road ? NAVIGATION_NOTICE : costSource === 'table' ? 'Times and distances come from the costs sent with the request. Lines are straight, not roads.' : 'Times and distances are straight-line estimates, not road directions.'
	};
}

export async function mapboxOptimize(ownerId: string, input: any, transport: typeof fetch = fetch, reveal = revealUserVaultValue, signal?: AbortSignal, plan = planRoute) {
	const stops: unknown = input?.stops;
	if (!Array.isArray(stops) || stops.length < 2) return fail(400, 'Choose at least 2 stops.');
	if (!stops.every((stop: any) => stop && typeof stop.id === 'string' && stop.id && coordinate(stop.coordinates))) return fail(400, 'Every stop needs an ID and valid coordinates.');
	if (new Set(stops.map((stop: MapStop) => stop.id)).size !== stops.length) return fail(400, 'Stop IDs must be unique.');
	const profile: MapboxProfile = input?.profile ?? 'driving';
	if (!(MAPBOX_PROFILES as readonly string[]).includes(profile)) return fail(400, 'Choose a supported travel profile.');
	const roundtrip = input?.roundtrip !== false;
	// Optimization v1 takes 12 stops and no constraints; it keeps serving those.
	if (stops.length > 12 || ROUTE_CONSTRAINTS.some(name => !absent(input[name])) || stops.some((stop: any) => dateField(stop) || STOP_CONSTRAINTS.some(name => !absent(stop[name]))))
		return constrainedOptimize(ownerId, input, stops, profile, roundtrip, transport, reveal, plan, signal)
			.catch(error => signal?.aborted ? fail(499, 'Map request was cancelled.') : refuseHeldServer(error));
	const key = await keyFor(ownerId, input?.vaultId, reveal);
	const coordinates = (stops as MapStop[]).map((stop) => stop.coordinates.join(',')).join(';');
	const data = await providerJson(`/optimized-trips/v1/mapbox/${profile}/${coordinates}`, { geometries: 'geojson', overview: 'full', steps: 'false', source: 'first', destination: roundtrip ? 'any' : 'last', roundtrip: String(roundtrip) }, key, transport, signal);
	const trip = data?.trips?.[0];
	const waypoints = data?.waypoints;
	if (data?.code !== 'Ok' || !trip || !Array.isArray(waypoints) || waypoints.length !== stops.length || trip?.geometry?.type !== 'LineString' || !Array.isArray(trip.geometry.coordinates) || trip.geometry.coordinates.length < 2 || !trip.geometry.coordinates.every(coordinate) || !Number.isFinite(trip.distance) || trip.distance < 0 || !Number.isFinite(trip.duration) || trip.duration < 0)
		return fail(502, 'Mapbox returned an incomplete optimized route.');
	const indices = waypoints.map((point: any) => point?.waypoint_index);
	if (indices.some((index: any) => !Number.isInteger(index) || index < 0 || index >= stops.length) || new Set(indices).size !== stops.length)
		return fail(502, 'Mapbox returned an incomplete stop order.');
	if (indices[0] !== 0 || (!roundtrip && indices[indices.length - 1] !== stops.length - 1))
		return fail(502, 'Mapbox returned a route that does not preserve the selected endpoints.');
	const orderedStopIds = (stops as MapStop[]).map((stop, index) => ({ id: stop.id, order: indices[index] })).sort((a, b) => a.order - b.order).map((stop) => stop.id);
	return { ok: true as const, orderedStopIds, geometry: { type: 'LineString' as const, coordinates: trip.geometry.coordinates as MapCoordinate[] }, distanceMeters: trip.distance as number, durationSeconds: trip.duration as number, costSource: 'road' as const, solver: 'mapbox-optimization-v1' as const, cachePolicy: 'transient' as const, notice: NAVIGATION_NOTICE };
}

// The reply holds every point as text and again as bytes.
const REPLY_BYTES_PER_POINT = 64;

/** Road lines through paths that are already in order, such as the days of a saved plan. Nothing is ordered here. */
export async function mapboxLines(ownerId: string, input: any, transport: typeof fetch = fetch, reveal = revealUserVaultValue, signal?: AbortSignal, freeBytes = freeHeapBytes) {
	const paths: unknown = input?.paths;
	if (!Array.isArray(paths) || !paths.length) return fail(400, 'Choose at least 1 path.');
	if (!paths.every((path: any) => path && typeof path.id === 'string' && path.id && Array.isArray(path.coordinates) && path.coordinates.length && path.coordinates.every(coordinate))) return fail(400, 'Every path needs an ID and valid coordinates.');
	if (new Set(paths.map((path: { id: string }) => path.id)).size !== paths.length) return fail(400, 'Path IDs must be unique.');
	const profile: MapboxProfile = input?.profile ?? 'driving';
	if (!(MAPBOX_PROFILES as readonly string[]).includes(profile)) return fail(400, 'Choose a supported travel profile.');
	const key = await keyFor(ownerId, input?.vaultId, reveal);
	const roads = await roadLines(paths.map((path: { coordinates: MapCoordinate[] }) => path.coordinates), profile, key, transport, signal, true);
	// Not a limit on paths or points: refuses only a reply this server has no memory left to write.
	try { createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes }).allocate(REPLY_BYTES_PER_POINT * roads.reduce((points, road) => points + (road instanceof MapsError ? 0 : road.coordinates.length), 0)); }
	catch (error) { return refuseHeldServer(error); }
	return {
		ok: true as const, operation: 'lines' as const,
		lines: roads.map((road, index) => {
			const id: string = paths[index].id;
			return road instanceof MapsError ? { id, error: road.message }
				: { id, geometry: { type: 'LineString' as const, coordinates: road.coordinates }, distanceMeters: tenths(road.meters), durationSeconds: tenths(road.seconds) };
		}),
		cachePolicy: 'transient' as const, notice: NAVIGATION_NOTICE
	};
}

export async function mapboxBrowserConfig(ownerId: string, input: any, reveal = revealUserVaultValue) {
	const key = await keyFor(ownerId, input?.vaultId, reveal);
	if (!key.startsWith('pk.')) return fail(409, 'Choose a public Mapbox pk token for browser map display.');
	return { ok: true as const, publicToken: key };
}
