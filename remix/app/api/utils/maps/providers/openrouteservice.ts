import { emptyCosts } from '../routeCalculation';
import { joinedLines, providerJobs, providerJson, type ProviderHost } from './shared';
import { coordinate, fail, OPENSTREETMAP_CREDIT, type MapProvider, type ProviderCall } from './types';
import type { MapCoordinate, MapboxProfile } from '~/schemas/maps';

// openrouteservice answers 404 when it finds no route or no road near a point, and 413 for a request over its size.
const HOST: ProviderHost = { origin: 'https://api.openrouteservice.org', name: 'openrouteservice', timeoutMs: 20_000, needsKey: true, unprocessable: [400, 404, 413, 422] };
// Provider request sizes, not limits on a route: 3,500 table cells and 50 waypoints per request.
const MATRIX_CELLS = 3500;
const DIRECTIONS_COORDINATES = 50;
const PROVIDER_CONCURRENCY = 2;
const PROFILES: Partial<Record<MapboxProfile, string>> = { driving: 'driving-car', walking: 'foot-walking', cycling: 'cycling-regular' };
const NO_ROUTE = 'openrouteservice could not find a route between some of these stops.';

const profileOf = (profile: MapboxProfile) => PROFILES[profile] ?? fail(400, 'openrouteservice has no live-traffic travel profile. Choose driving, walking or cycling.');
const post = (path: string, body: unknown, call: ProviderCall) => providerJson(HOST, path, {}, call, { Authorization: call.key, Accept: 'application/json, application/geo+json' }, body);

export const openrouteservice: MapProvider = {
	id: 'openrouteservice', name: 'openrouteservice', needsKey: true, keyPattern: /^[A-Za-z0-9._~+/=-]{16,512}$/, storable: true,
	attribution: '© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors',
	attributionLinks: [{ label: 'openrouteservice.org', href: 'https://openrouteservice.org/' }, OPENSTREETMAP_CREDIT], concurrency: PROVIDER_CONCURRENCY,

	async costs(places, profile, call) {
		const path = `/v2/matrix/${profileOf(profile)}`;
		const costs = emptyCosts(places.length);
		if (places.length < 2) return costs;
		const all = places.map((_, index) => index);
		const whole = places.length ** 2 <= MATRIX_CELLS;
		// Blocks of rows by columns within the cell limit: 100 places are 3 requests of 35 rows by 100 columns.
		// shortcut: every request lists all places, fine up to some thousands; send only a block's own places when a table needs more.
		const wide = Math.min(places.length, MATRIX_CELLS);
		const tall = Math.floor(MATRIX_CELLS / wide);
		const cut = (size: number) => Array.from({ length: Math.ceil(all.length / size) }, (_, index) => all.slice(index * size, (index + 1) * size));
		const jobs = cut(tall).flatMap(rows => cut(wide).map(columns => async (jobSignal: AbortSignal) => {
			const data = await post(path, { locations: places, metrics: ['duration', 'distance'], ...(whole ? {} : { sources: rows, destinations: columns }) }, { ...call, signal: jobSignal });
			const table = (value: any) => Array.isArray(value) && value.length === rows.length && value.every((row: any) => Array.isArray(row) && row.length === columns.length);
			if (!table(data?.durations) || !table(data?.distances)) return fail(502, 'openrouteservice returned an incomplete travel-time table.');
			rows.forEach((from, row) => columns.forEach((to, column) => {
				if (from === to) return;
				const duration = data.durations[row][column];
				const distance = data.distances[row][column];
				if (duration === null || distance === null) return fail(422, NO_ROUTE);
				if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(distance) || distance < 0) return fail(502, 'openrouteservice returned an incomplete travel-time table.');
				costs.seconds[from][to] = duration;
				costs.meters[from][to] = distance;
			}));
		}));
		await providerJobs(jobs, PROVIDER_CONCURRENCY, call.signal);
		return costs;
	},

	async lines(paths, profile, call, each = false) {
		const path = `/v2/directions/${profileOf(profile)}/geojson`;
		return joinedLines(paths, DIRECTIONS_COORDINATES, async (part, jobSignal) => {
			const data = await post(path, { coordinates: part }, { ...call, signal: jobSignal });
			const feature = data?.features?.[0];
			const line = feature?.geometry;
			const summary = feature?.properties?.summary;
			// A route of no length has a summary without numbers.
			const [meters, seconds] = [summary?.distance ?? 0, summary?.duration ?? 0];
			if (line?.type !== 'LineString' || !Array.isArray(line.coordinates) || line.coordinates.length < 2 || !line.coordinates.every(coordinate)
				|| typeof summary !== 'object' || !summary || ![meters, seconds].every(total => Number.isFinite(total) && total >= 0)) return fail(502, 'openrouteservice returned an incomplete route line.');
			return { coordinates: line.coordinates as MapCoordinate[], meters, seconds };
		}, PROVIDER_CONCURRENCY, call.signal, each);
	}
};
