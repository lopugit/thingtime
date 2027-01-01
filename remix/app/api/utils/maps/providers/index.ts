import { geoapify } from './geoapify';
import { mapbox } from './mapbox';
import { openrouteservice } from './openrouteservice';
import { photon } from './photon';
import { fail, type MapProvider } from './types';

/** Every source of map data. The first is the one a request without `provider` gets. */
export const MAP_PROVIDERS: readonly MapProvider[] = [mapbox, photon, geoapify, openrouteservice];

/** "a or b", "a, b, or c". */
const either = (providers: readonly MapProvider[]) => {
	const ids = providers.map(({ id }) => id);
	return ids.length > 2 ? `${ids.slice(0, -1).join(', ')}, or ${ids.at(-1)}` : ids.join(' or ');
};
const WORK = { suggest: 'address search', costs: 'road travel times', lines: 'road lines' } as const;

/** The provider a request names, for one kind of work. Without `provider` it is Mapbox, as before the field existed. */
export function providerFor(value: unknown, work: keyof typeof WORK): MapProvider {
	if (value === undefined || value === null || value === '') return MAP_PROVIDERS[0];
	const provider = MAP_PROVIDERS.find(({ id }) => id === value);
	if (!provider) return fail(400, `provider must be ${either(MAP_PROVIDERS)}.`);
	return provider[work] ? provider : fail(400, `${provider.id} does not offer ${WORK[work]}. Use ${either(MAP_PROVIDERS.filter(other => other[work]))}.`);
}
