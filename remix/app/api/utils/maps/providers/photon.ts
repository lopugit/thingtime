import { oneAtATime, pause, providerJson, type ProviderHost } from './shared';
import { coordinate, fail, OPENSTREETMAP_CREDIT, type MapProvider, type ProviderSuggestion } from './types';

// Photon's public server: OpenStreetMap data, no key. Its operators allow occasional searches and
// promise no service, so requests go one at a time and a list of queries is asked slowly.
// A 4xx answer is about this server's request, not the caller's locations, so none is a 422.
const HOST: ProviderHost = { origin: 'https://photon.komoot.io', name: 'Photon (OpenStreetMap search)', timeoutMs: 10_000, needsKey: false, unprocessable: [] };
const USER_AGENT = 'Thingtime/1.0 (+https://thingtime.com/support)';
const QUERY_GAP_MS = 1000;
// Photon's `type`, in the words Mapbox results use, so a page reads one vocabulary.
const FEATURE_TYPES: Record<string, string> = { house: 'address', street: 'street', locality: 'locality', district: 'district', city: 'place', county: 'district', state: 'region', country: 'country' };

const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;

function suggestions(data: any): ProviderSuggestion[] {
	if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) return fail(502, `${HOST.name} returned an incomplete address result.`);
	return data.features.flatMap((feature: any): ProviderSuggestion[] => {
		const properties = feature?.properties;
		const coordinates = feature?.geometry?.coordinates;
		if (!coordinate(coordinates) || typeof properties?.osm_type !== 'string' || !/^[NWR]$/.test(properties.osm_type) || !Number.isSafeInteger(properties.osm_id)) return [];
		const houseNumber = text(properties.housenumber);
		const street = text(properties.street);
		const line = street ? [houseNumber, street].filter(Boolean).join(' ') : undefined;
		const parts = [text(properties.name), line, text(properties.locality) ?? text(properties.district), text(properties.city), text(properties.state), text(properties.postcode), text(properties.country)]
			.filter((part, index, all): part is string => !!part && all.indexOf(part) === index);
		if (!parts.length) return [];
		const featureType = FEATURE_TYPES[properties.type];
		return [{
			id: `${properties.osm_type}${properties.osm_id}`, label: parts[0], address: parts.join(', '), coordinates,
			...(featureType ? { featureType } : {}), accuracy: houseNumber ? 'address' : properties.type === 'street' ? 'street' : 'place',
			...(houseNumber ? { houseNumber } : {})
		}];
	});
}

/** `wait` is the pause between the queries of a list; a test passes its own. */
export function createPhoton(wait: typeof pause = pause): MapProvider {
	const alone = oneAtATime();
	return {
		id: 'photon', name: HOST.name, needsKey: false, storable: true, attribution: '© OpenStreetMap contributors', attributionLinks: [OPENSTREETMAP_CREDIT], concurrency: 1,
		async suggest(queries, { limit, country, proximity }, call) {
			// One landmark read on 2 January 2027 answered nothing for a list of codes, so a list is refused, not guessed at.
			if (country?.includes(',')) return fail(400, 'photon searches one country at a time. Send one country code, or none.');
			const results: ProviderSuggestion[][] = [];
			for (const [index, query] of queries.entries()) {
				if (index) await wait(QUERY_GAP_MS, call.signal).catch(() => fail(499, 'Map request was cancelled.'));
				const params = { q: query, limit: String(limit), lang: 'en', ...(country ? { countrycode: country } : {}), ...(proximity ? { lat: String(proximity[1]), lon: String(proximity[0]) } : {}) };
				results.push(suggestions(await alone(() => providerJson(HOST, '/api/', params, call, { 'User-Agent': USER_AGENT, Accept: 'application/json' }))));
			}
			return results;
		}
	};
}

export const photon = createPhoton();
