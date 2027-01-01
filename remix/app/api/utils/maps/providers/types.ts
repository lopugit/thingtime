import type { RouteCosts } from '../routeCalculation';
import type { MapCoordinate, MapboxProfile } from '~/schemas/maps';

export class MapsError extends Error {
	constructor(public status: number, message: string) { super(message); }
}

export const fail = (status: number, message: string): never => { throw new MapsError(status, message); };
export const coordinate = (value: unknown): value is MapCoordinate =>
	Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n)) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;

export type MapProviderId = 'mapbox' | 'photon' | 'geoapify' | 'openrouteservice';
export const OPENSTREETMAP_CREDIT = { label: 'OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' };
/** `houseNumber` is what the result itself holds. It is compared with the query and not sent to the caller. */
export type ProviderSuggestion = {
	id: string; label: string; address: string; coordinates: MapCoordinate;
	featureType?: string; accuracy?: string; matchCode?: Record<string, string>; houseNumber?: string;
};
export type SuggestOptions = {
	/** A list of queries, as the caller sent `queries`. A provider with a batch request uses it only then. */
	batch: boolean; autocomplete: boolean; permanent: boolean; limit: number;
	/** Lower-case two-letter codes, joined with commas. */
	country?: string; proximity?: MapCoordinate;
};
export type RoadLine = { coordinates: MapCoordinate[]; meters: number; seconds: number };
/** `key` is empty for a provider that needs none. */
export type ProviderCall = { key: string; transport: typeof fetch; signal?: AbortSignal };

/** One source of map data. An operation a provider has no function for answers 400. */
export interface MapProvider {
	id: MapProviderId;
	/** The name in error sentences. */
	name: string;
	needsKey: boolean;
	/** What a key from the Vault must look like before it is sent. */
	keyPattern?: RegExp;
	/** Whether the provider's terms allow its results to be saved. */
	storable: boolean;
	/** The credit to show with saved or displayed results. Empty when `storable` is false. */
	attribution: string;
	/** The names in `attribution` that must be links, each with its address. */
	attributionLinks: { label: string; href: string }[];
	/** Requests in flight at once. */
	concurrency: number;
	/** The suggestions for each query, in the order of `queries`. */
	suggest?(queries: string[], options: SuggestOptions, call: ProviderCall): Promise<ProviderSuggestion[][]>;
	/** Road seconds and metres between every pair of distinct places. */
	costs?(places: MapCoordinate[], profile: MapboxProfile, call: ProviderCall): Promise<RouteCosts>;
	/** One line along the roads through each path. With `each`, a path without a route answers its own error. */
	lines?(paths: MapCoordinate[][], profile: MapboxProfile, call: ProviderCall, each?: boolean): Promise<(RoadLine | MapsError)[]>;
}
