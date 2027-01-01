import { oneAtATime, pause, providerJson, type ProviderHost } from './shared';
import { coordinate, fail, OPENSTREETMAP_CREDIT, type MapProvider, type ProviderSuggestion } from './types';

// Geoapify address search, with the owner's key. Its free plan allows business use and saving results,
// with a credit shown, and 5 requests a second. Request and answer follow its documentation
// (apidocs.geoapify.com/docs/geocoding, read 2 January 2027); no live request has confirmed them.
const HOST: ProviderHost = { origin: 'https://api.geoapify.com', name: 'Geoapify', timeoutMs: 10_000, needsKey: true, unprocessable: [400, 422] };
// 5 requests a second for one key, and this server instance sends one at a time.
const REQUEST_GAP_MS = 200;
// Geoapify's `result_type`, in the words Mapbox results use, so a page reads one vocabulary.
const FEATURE_TYPES: Record<string, string> = { building: 'address', street: 'street', suburb: 'neighborhood', district: 'district', postcode: 'postcode', city: 'place', county: 'district', state: 'region', country: 'country' };
const MATCH_TYPES = new Set(['full_match', 'inner_part', 'match_by_building', 'match_by_street', 'match_by_postcode', 'match_by_city_or_disrict', 'match_by_country_or_state']);

const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;

function suggestions(data: any): ProviderSuggestion[] {
	if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) return fail(502, 'Geoapify returned an incomplete address result.');
	return data.features.flatMap((feature: any): ProviderSuggestion[] => {
		const properties = feature?.properties;
		const coordinates = feature?.geometry?.coordinates;
		const id = text(properties?.place_id);
		const first = text(properties?.address_line1);
		const address = text(properties?.formatted) ?? [first, text(properties?.address_line2)].filter(Boolean).join(', ');
		if (!coordinate(coordinates) || !id || !address) return [];
		const houseNumber = text(properties.housenumber);
		const featureType = FEATURE_TYPES[properties.result_type];
		const matchType = properties.rank?.match_type;
		return [{
			id, label: first ?? text(properties.name) ?? address, address, coordinates, ...(featureType ? { featureType } : {}),
			accuracy: houseNumber ? 'address' : properties.result_type === 'street' || matchType === 'match_by_street' ? 'street' : 'place',
			// How exact Geoapify says the match is, in its own words.
			...(MATCH_TYPES.has(matchType) ? { matchCode: { match_type: matchType as string } } : {}), ...(houseNumber ? { houseNumber } : {})
		}];
	});
}

/** `wait` is the pause that keeps requests `gapMs` apart; a test passes its own. */
export function createGeoapify(wait: typeof pause = pause, gapMs = REQUEST_GAP_MS): MapProvider {
	const spaced = oneAtATime(gapMs, wait);
	return {
		id: 'geoapify', name: 'Geoapify', needsKey: true, keyPattern: /^[A-Za-z0-9_-]{16,128}$/, storable: true,
		attribution: 'Powered by Geoapify | © OpenStreetMap contributors',
		attributionLinks: [{ label: 'Geoapify', href: 'https://www.geoapify.com/' }, OPENSTREETMAP_CREDIT], concurrency: 1,
		async suggest(queries, { autocomplete, limit, country, proximity }, call) {
			// Without `countrycode:none` Geoapify prefers the country of the caller's address, which here is this server's.
			const bias = [...(proximity ? [`proximity:${proximity.join(',')}`] : []), 'countrycode:none'].join('|');
			const results: ProviderSuggestion[][] = [];
			for (const query of queries) {
				const params = { text: query, limit: String(limit), lang: 'en', format: 'geojson', ...(country ? { filter: `countrycode:${country}` } : {}), bias, apiKey: call.key };
				results.push(suggestions(await spaced(() => providerJson(HOST, `/v1/geocode/${autocomplete ? 'autocomplete' : 'search'}`, params, call), call.signal)));
			}
			return results;
		}
	};
}

export const geoapify = createGeoapify();
