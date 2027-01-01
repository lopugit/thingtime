import { emptyCosts } from '../routeCalculation';
import { joinedLines, providerJobs, providerJson, type ProviderHost } from './shared';
import { coordinate, fail, MapsError, type MapProvider, type ProviderCall, type ProviderSuggestion } from './types';
import type { MapCoordinate } from '~/schemas/maps';

const HOST: ProviderHost = { origin: 'https://api.mapbox.com', name: 'Mapbox', timeoutMs: 12_000, needsKey: true, unprocessable: [400, 422] };
// Processing chunks, not a maximum number of addresses accepted from a caller.
// Mapbox permits 1,000 queries per batch; smaller chunks keep each response short.
const GEOCODE_BATCH_SIZE = 50;
// Provider request sizes, not limits on a route. A Matrix request takes 25
// coordinates (10 with live traffic), so a block of a larger matrix uses half
// for its rows and half for its columns. `perMinute` is Mapbox's default quota.
const MATRIX_LIMITS = { standard: { coordinates: 25, block: 12, perMinute: 60 }, traffic: { coordinates: 10, block: 5, perMinute: 30 } };
const DIRECTIONS_COORDINATES = 25;
const PROVIDER_CONCURRENCY = 6;
const matchStatuses = new Set(['matched', 'unmatched', 'not_applicable', 'inferred', 'plausible']);
const matchFields = ['address_number', 'street', 'postcode', 'place', 'region', 'locality', 'country', 'secondary_address'] as const;
const confidences = new Set(['exact', 'high', 'medium', 'low']);
const accuracies = new Set(['rooftop', 'parcel', 'point', 'interpolated', 'approximate', 'intersection']);
const featureTypes = new Set(['country', 'region', 'postcode', 'district', 'place', 'locality', 'neighborhood', 'street', 'address', 'secondary_address']);

/** One request to Mapbox, with the key as Mapbox takes it. */
export const mapboxJson = (path: string, params: Record<string, string>, call: ProviderCall, body?: unknown) =>
	providerJson(HOST, path, { ...params, access_token: call.key }, call, {}, body);

function geocodeSuggestions(data: any): ProviderSuggestion[] {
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
		const houseNumber = typeof number === 'string' && number ? number
			: properties?.feature_type === 'address' && typeof properties.name === 'string' ? /^\s*(\d+[a-z]?)\b/i.exec(properties.name)?.[1] : undefined;
		return coordinate(coordinates) && typeof id === 'string' && id && typeof address === 'string' && address
			? [{ id, label: typeof properties.name === 'string' ? properties.name : address, address, coordinates,
				...(featureTypes.has(properties.feature_type) ? { featureType: properties.feature_type as string } : {}),
				...(accuracies.has(properties.coordinates?.accuracy) ? { accuracy: properties.coordinates.accuracy as string } : {}),
				...(Object.keys(matchCode).length ? { matchCode } : {}), ...(houseNumber ? { houseNumber } : {}) }]
			: [];
	});
}

export const mapbox: MapProvider = {
	id: 'mapbox', name: 'Mapbox', needsKey: true, keyPattern: /^(pk|sk)\.[A-Za-z0-9._-]+$/, storable: false, attribution: '', attributionLinks: [], concurrency: PROVIDER_CONCURRENCY,

	async suggest(queries, { batch, autocomplete, permanent, limit, country, proximity }, call) {
		if (!batch) {
			const data = await mapboxJson('/search/geocode/v6/forward', { q: queries[0], autocomplete: String(autocomplete), permanent: String(permanent), limit: String(limit), types: 'address,street,place,locality', ...(country ? { country } : {}), ...(proximity ? { proximity: proximity.join(',') } : {}) }, call);
			return [geocodeSuggestions(data)];
		}
		const results: ProviderSuggestion[][] = [];
		for (let offset = 0; offset < queries.length; offset += GEOCODE_BATCH_SIZE) {
			if (call.signal?.aborted) return fail(499, 'Map request was cancelled.');
			const chunk = queries.slice(offset, offset + GEOCODE_BATCH_SIZE);
			const data = await mapboxJson('/search/geocode/v6/batch', { permanent: String(permanent) }, call,
				chunk.map(query => ({ q: query, autocomplete, limit, types: ['address', 'street', 'place', 'locality'], country, proximity })));
			if (!Array.isArray(data?.batch) || data.batch.length !== chunk.length) return fail(502, 'Mapbox returned an incomplete address batch.');
			for (const answer of data.batch) results.push(geocodeSuggestions(answer));
		}
		return results;
	},

	async costs(places, profile, call) {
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
			const data = await mapboxJson(`/directions-matrix/v1/mapbox/${profile}/${listed.map(index => places[index].join(',')).join(';')}`, params, { ...call, signal: jobSignal });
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
		try { await providerJobs(jobs, PROVIDER_CONCURRENCY, call.signal); }
		catch (error) {
			// Retrying cannot help when one route needs more than a minute's quota.
			if (error instanceof MapsError && error.status === 429 && jobs.length > limits.perMinute) return fail(429, `This route has ${places.length} different locations and needs ${jobs.length} Mapbox Matrix requests, more than your Mapbox rate limit allows at once. Use straight-line costs, fewer locations, or a higher Mapbox limit.`);
			throw error;
		}
		return costs;
	},

	lines: (paths, profile, call, each = false) => joinedLines(paths, DIRECTIONS_COORDINATES, async (part, jobSignal) => {
		const data = await mapboxJson(`/directions/v5/mapbox/${profile}/${part.map(point => point.join(',')).join(';')}`, { geometries: 'geojson', overview: 'full', steps: 'false' }, { ...call, signal: jobSignal });
		if (data?.code === 'NoRoute' || data?.code === 'NoSegment') return fail(422, 'Mapbox could not find a route between some of these stops.');
		const route = data?.routes?.[0];
		const line = route?.geometry;
		if (data?.code !== 'Ok' || line?.type !== 'LineString' || !Array.isArray(line.coordinates) || line.coordinates.length < 2 || !line.coordinates.every(coordinate)) return fail(502, 'Mapbox returned an incomplete route line.');
		// Only `lines` reports the totals, so only it refuses a reply without them.
		if (each && ![route.distance, route.duration].every(total => Number.isFinite(total) && total >= 0)) return fail(502, 'Mapbox returned an incomplete route line.');
		return { coordinates: line.coordinates as MapCoordinate[], meters: route.distance as number, seconds: route.duration as number };
	}, PROVIDER_CONCURRENCY, call.signal, each)
};
