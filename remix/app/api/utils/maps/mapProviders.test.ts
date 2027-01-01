import assert from 'node:assert/strict';
import test from 'node:test';
import { mapboxGeocode, mapboxLines, mapboxOptimize, MapsError } from './mapbox';
import { MAP_PROVIDERS } from './providers';
import { createGeoapify } from './providers/geoapify';
import { openrouteservice } from './providers/openrouteservice';
import { createPhoton } from './providers/photon';
import { mapRoute } from './route';
import type { RouteWork } from './routeCalculation';
import { planRoute } from './routePlanner';

// Every place, key and answer here is invented. No test sends a request.
const KEYS: Record<string, string> = { 'vault-mapbox': 'sk.synthetic-token', 'vault-geoapify': 'syntheticgeoapifykey0123456789ab', 'vault-ors': 'synthetic-ors-key-0123456789', 'vault-bad': 'has spaces' };
const reveal = async (owner: string, id: string) => {
	assert.equal(owner, 'owner-1');
	return KEYS[id] ?? null;
};
const unread = (async () => assert.fail('refused before the credential is read')) as any;
const unsent = (async () => assert.fail('refused before a provider request')) as typeof fetch;
const refused = (status: number, message?: RegExp) => (error: any) => {
	assert.ok(error instanceof MapsError, String(error));
	assert.equal(error.status, status);
	assert.doesNotMatch(error.message, /SECRET|synthetic|Sample|Example/);
	if (message) assert.match(error.message, message);
	return true;
};
const STORABLE = { photon: '© OpenStreetMap contributors', geoapify: 'Powered by Geoapify | © OpenStreetMap contributors', openrouteservice: '© openrouteservice by HeiGIT | Data from OpenStreetMap' };
const OSM_LINK = { label: 'OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' };
const call = (transport: typeof fetch, key = '', signal?: AbortSignal) => ({ key, transport, signal });
const options = { batch: false, autocomplete: true, permanent: false, limit: 8 };

test('the registry offers each kind of work from the providers that have it, and Mapbox first', () => {
	assert.deepEqual(MAP_PROVIDERS.map(provider => provider.id), ['mapbox', 'photon', 'geoapify', 'openrouteservice']);
	const offers = (work: 'suggest' | 'costs' | 'lines') => MAP_PROVIDERS.filter(provider => provider[work]).map(provider => provider.id);
	assert.deepEqual(offers('suggest'), ['mapbox', 'photon', 'geoapify']);
	assert.deepEqual(offers('costs'), ['mapbox', 'openrouteservice']);
	assert.deepEqual(offers('lines'), ['mapbox', 'openrouteservice']);
	for (const provider of MAP_PROVIDERS) {
		assert.equal(provider.needsKey, !!provider.keyPattern);
		assert.equal(!!provider.attribution, provider.storable);
		// Every name that must be a link is in the text to show.
		for (const link of provider.attributionLinks) assert.ok(provider.attribution.includes(link.label) && link.href.startsWith('https://'));
	}
});

test('an unknown provider, or one without the operation, is a 400 with a plain sentence before any credential is read', async () => {
	const stops = [{ id: 'a', coordinates: [0, 0] }, { id: 'b', coordinates: [1, 0] }];
	const paths = [{ id: 'a', coordinates: [[0, 0], [1, 0]] }];
	for (const provider of ['nope', 7, ['photon'], 'Mapbox']) {
		const unknown = refused(400, /^provider must be mapbox, photon, geoapify, or openrouteservice\.$/);
		await assert.rejects(mapboxGeocode('owner-1', { provider, query: 'Sampletown' }, unsent, unread), unknown);
		await assert.rejects(mapboxOptimize('owner-1', { provider, stops }, unsent, unread), unknown);
		await assert.rejects(mapboxLines('owner-1', { provider, paths }, unsent, unread), unknown);
	}
	await assert.rejects(mapboxGeocode('owner-1', { provider: 'openrouteservice', query: 'Sampletown' }, unsent, unread), refused(400, /^openrouteservice does not offer address search\. Use mapbox, photon, or geoapify\.$/));
	for (const provider of ['photon', 'geoapify']) {
		await assert.rejects(mapboxOptimize('owner-1', { provider, stops }, unsent, unread), refused(400, new RegExp(`^${provider} does not offer road travel times\\. Use mapbox or openrouteservice\\.$`)));
		await assert.rejects(mapboxLines('owner-1', { provider, paths }, unsent, unread), refused(400, new RegExp(`^${provider} does not offer road lines\\. Use mapbox or openrouteservice\\.$`)));
		await assert.rejects(mapboxGeocode('owner-1', { provider, query: 'Sampletown', permanent: true, expectedId: 'x' }, unsent, unread), refused(400, /^permanent is for mapbox results\./));
	}
});

test('a straight-line route asks no provider, reads no credential and may be saved', async () => {
	const stops = [{ id: 'a', coordinates: [0, 0] }, { id: 'b', coordinates: [1, 0] }, { id: 'c', coordinates: [2, 0] }];
	// The figures are this server's own arithmetic, so the provider field is not read, not even a wrong one.
	for (const provider of [undefined, 'photon', 'openrouteservice', 'nope']) {
		const answer = await mapboxOptimize('owner-1', { provider, costSource: 'straight', roundtrip: false, stops }, unsent, unread) as any;
		assert.equal(answer.cachePolicy, 'storable');
		assert.equal(answer.notice, 'Times and distances are straight-line estimates, not road directions.');
		assert.equal(answer.costSource, 'straight');
		for (const field of ['provider', 'attribution', 'attributionLinks']) assert.equal(field in answer, false, field);
		assert.deepEqual(answer.orderedStopIds, ['a', 'b', 'c']);
	}
});

test('a provider with a key reads it from the Vault, and a provider without one reads nothing', async () => {
	const stops = [{ id: 'a', coordinates: [0, 0] }, { id: 'b', coordinates: [1, 0] }];
	await assert.rejects(mapboxGeocode('owner-1', { provider: 'geoapify', query: 'Sampletown' }, unsent, unread), refused(400, /^Choose a Geoapify Vault credential\.$/));
	await assert.rejects(mapboxOptimize('owner-1', { provider: 'openrouteservice', stops }, unsent, unread), refused(400, /^Choose an openrouteservice Vault credential\.$/));
	await assert.rejects(mapboxLines('owner-1', { provider: 'openrouteservice', paths: [{ id: 'a', coordinates: [[0, 0]] }] }, unsent, unread), refused(400, /^Choose an openrouteservice Vault credential\.$/));
	for (const vaultId of ['vault-bad', 'vault-missing']) {
		await assert.rejects(mapboxGeocode('owner-1', { provider: 'geoapify', vaultId, query: 'Sampletown' }, unsent, reveal), refused(409, /^The selected Geoapify Vault credential is unavailable\.$/));
		await assert.rejects(mapboxOptimize('owner-1', { provider: 'openrouteservice', vaultId, stops }, unsent, reveal), refused(409, /^The selected openrouteservice Vault credential is unavailable\.$/));
	}
	const keyless = await mapboxGeocode('owner-1', { provider: 'photon', query: 'Sampletown' }, (async () => Response.json({ type: 'FeatureCollection', features: [] })) as typeof fetch, unread);
	assert.deepEqual(keyless, { ok: true, suggestions: [], cachePolicy: 'storable', attribution: STORABLE.photon, attributionLinks: [OSM_LINK], provider: 'photon' });
});

test('Mapbox answers keep their fields and gain only provider, with or without the field in the request', async () => {
	const transport = (async (url: URL) => {
		assert.equal(url.origin, 'https://api.mapbox.com');
		return Response.json({ features: [{ properties: { mapbox_id: 'street-1', name: 'Example Road', place_formatted: 'Sampletown', feature_type: 'street' }, geometry: { coordinates: [10, 20] } }] });
	}) as typeof fetch;
	for (const provider of [undefined, null, '', 'mapbox']) {
		const answer = await mapboxGeocode('owner-1', { vaultId: 'vault-mapbox', query: '12 Example Road', provider }, transport, reveal);
		assert.deepEqual(answer, {
			ok: true, suggestions: [{ id: 'street-1', label: 'Example Road', address: 'Example Road, Sampletown', coordinates: [10, 20], featureType: 'street', match: { houseNumber: 'missing' } }],
			cachePolicy: 'transient', provider: 'mapbox'
		});
	}
});

// An invented Photon answer in the shape of its public server (confirmed by one landmark read on 2 January 2027).
const photonFeature = (properties: Record<string, unknown>, coordinates: unknown = [10.5, 20.5]) => ({ type: 'Feature', properties: { osm_type: 'W', osm_id: 42, osm_key: 'building', osm_value: 'yes', ...properties }, geometry: { type: 'Point', coordinates } });
const house = photonFeature({ type: 'house', housenumber: '12', street: 'Example Road', locality: 'Northside', district: 'Ignored', city: 'Sampletown', state: 'Sample State', postcode: '0000', country: 'Sampleland', countrycode: 'ZZ', extent: [0, 0, 1, 1] });
const photonAnswer = (features: unknown[]) => (async () => Response.json({ type: 'FeatureCollection', features })) as typeof fetch;

test('photon asks its fixed public server and maps the answer to suggestions that may be saved', async () => {
	const transport = (async (url: URL, init: RequestInit) => {
		assert.equal(url.origin, 'https://photon.komoot.io');
		assert.equal(url.pathname, '/api/');
		assert.deepEqual(Object.fromEntries(url.searchParams), { q: '12 Example Road, Sampletown', limit: '8', lang: 'en', countrycode: 'zz', lat: '20', lon: '10' });
		assert.match((init.headers as Record<string, string>)['User-Agent'], /^Thingtime\/\S+ \(\+https:\/\/thingtime\.com\/support\)$/);
		assert.equal(init.method, 'GET');
		assert.equal(init.redirect, 'error');
		assert.equal(init.credentials, 'omit');
		return Response.json({ type: 'FeatureCollection', features: [
			house,
			photonFeature({ osm_type: 'R', osm_id: 7, type: 'street', name: 'Example Road', city: 'Sampletown', country: 'Sampleland' }, [10.6, 20.6]),
			photonFeature({ osm_type: 'N', osm_id: 8, type: 'house', name: 'Sample Hall', housenumber: '3/12', street: 'Example Road', city: 'Sampletown', private: 'SECRET' }),
			photonFeature({ osm_type: 'N', osm_id: 9, type: 'city', name: 'Sampletown', country: 'Sampleland' }),
			photonFeature({ osm_type: 'N', osm_id: 10, type: 'other', name: 'Sample Ford' }),
			// Dropped: no place, a made-up kind of object, no number, and nothing to show.
			photonFeature({ type: 'house', name: 'Nowhere' }, [500, 0]), photonFeature({ osm_type: 'X', name: 'Odd' }), photonFeature({ osm_id: '42', name: 'Text number' }), photonFeature({ type: 'house' }), null
		] });
	}) as typeof fetch;
	const answer = await mapboxGeocode('owner-1', { provider: 'photon', query: ' 12 Example Road, Sampletown ', country: 'ZZ', proximity: { lat: 20, lng: 10 }, autocomplete: false }, transport, unread);
	assert.deepEqual(answer, {
		ok: true,
		suggestions: [
			{ id: 'W42', label: '12 Example Road', address: '12 Example Road, Northside, Sampletown, Sample State, 0000, Sampleland', coordinates: [10.5, 20.5], featureType: 'address', accuracy: 'address', match: { houseNumber: 'matched' } },
			{ id: 'R7', label: 'Example Road', address: 'Example Road, Sampletown, Sampleland', coordinates: [10.6, 20.6], featureType: 'street', accuracy: 'street', match: { houseNumber: 'missing' } },
			{ id: 'N8', label: 'Sample Hall', address: 'Sample Hall, 3/12 Example Road, Sampletown', coordinates: [10.5, 20.5], featureType: 'address', accuracy: 'address', match: { houseNumber: 'matched' } },
			{ id: 'N9', label: 'Sampletown', address: 'Sampletown, Sampleland', coordinates: [10.5, 20.5], featureType: 'place', accuracy: 'place', match: { houseNumber: 'missing' } },
			{ id: 'N10', label: 'Sample Ford', address: 'Sample Ford', coordinates: [10.5, 20.5], accuracy: 'place', match: { houseNumber: 'missing' } }
		],
		cachePolicy: 'storable', attribution: STORABLE.photon, attributionLinks: [OSM_LINK], provider: 'photon'
	});
	assert.doesNotMatch(JSON.stringify(answer), /SECRET|houseNumber":"(?!matched|missing)/);
});

test('match.houseNumber compares the number typed with the number in the result', async () => {
	const numbered = (housenumber?: string) => photonAnswer([photonFeature({ type: 'house', street: 'Example Road', ...(housenumber ? { housenumber } : {}) })]);
	const match = async (query: string, housenumber?: string) => ((await mapboxGeocode('owner-1', { provider: 'photon', query }, numbered(housenumber), unread)) as any).suggestions[0].match.houseNumber;
	for (const [query, housenumber, expected] of [
		['12 Example Road', '12', 'matched'], ['12a Example Road', '12A', 'matched'], ['3/12 Example Road', '12', 'matched'], ['12-14 Example Road', '12-14', 'matched'],
		['Level 2, 12 Example Road', '12', 'matched'], ['12 Example Road', '14', 'missing'], ['12 Example Road', '12A', 'missing'], ['12 Example Road', '121', 'missing'], ['12 Example Road', undefined, 'missing'],
		['Example Road', '12', 'none-asked'], ['Example Road, Sampletown 0000', undefined, 'none-asked'], ['Sampletown', undefined, 'none-asked']
	] as const) assert.equal(await match(query, housenumber), expected, `${query} against ${housenumber}`);
});

test('photon refuses several countries, and a bad, refused or slow answer is one clear error and never a partial success', async () => {
	await assert.rejects(mapboxGeocode('owner-1', { provider: 'photon', query: 'Sampletown', country: ['zz', 'yy'] }, unsent, unread), refused(400, /^photon searches one country at a time\./));
	const suggest = (transport: typeof fetch) => mapboxGeocode('owner-1', { provider: 'photon', query: 'Sampletown' }, transport, unread);
	for (const body of [{}, [], { type: 'FeatureCollection' }, { type: 'Other', features: [] }, { features: [house] }])
		await assert.rejects(suggest((async () => Response.json(body)) as typeof fetch), refused(502, /^Photon \(OpenStreetMap search\) returned an incomplete address result\.$/));
	await assert.rejects(suggest((async () => new Response('not json')) as typeof fetch), refused(502, /could not be reached/));
	await assert.rejects(suggest((async () => { throw new DOMException('SECRET slow', 'TimeoutError'); }) as typeof fetch), refused(502, /^Photon \(OpenStreetMap search\) could not be reached\. Try again shortly\.$/));
	await assert.rejects(suggest((async () => new Response('SECRET words', { status: 429 })) as typeof fetch), refused(429, /rate limit reached/));
	// There is no credential to refuse, so a 403 is an outage, and a 400 is about this server's request.
	for (const status of [400, 403, 500]) await assert.rejects(suggest((async () => new Response('SECRET words', { status })) as typeof fetch), refused(502, /is unavailable/));
	let requests = 0;
	const second = (async () => ++requests === 2 ? new Response('SECRET words', { status: 500 }) : Response.json({ type: 'FeatureCollection', features: [house] })) as typeof fetch;
	await assert.rejects(createPhoton(async () => {}).suggest!(['Sampletown', 'Example Road', 'Northside'], options, call(second)), refused(502));
	assert.equal(requests, 2);
});

test('photon asks a list of queries one after another with a second between them, and one request at a time for the server', async () => {
	const events: string[] = [];
	let inFlight = 0, most = 0;
	const transport = (async (url: URL) => {
		most = Math.max(most, ++inFlight);
		events.push(`ask ${url.searchParams.get('q')}`);
		await new Promise(resolve => setImmediate(resolve));
		inFlight--;
		return Response.json({ type: 'FeatureCollection', features: [photonFeature({ name: url.searchParams.get('q') })] });
	}) as typeof fetch;
	const provider = createPhoton(async ms => { events.push(`wait ${ms}`); });
	const results = await provider.suggest!(['a', 'b', 'c'], { ...options, batch: true }, call(transport));
	assert.deepEqual(events, ['ask a', 'wait 1000', 'ask b', 'wait 1000', 'ask c']);
	assert.deepEqual(results.map(suggestions => suggestions[0].label), ['a', 'b', 'c']);
	// Requests of different callers wait for each other.
	await Promise.all(['d', 'e', 'f', 'g'].map(query => provider.suggest!([query], options, call(transport))));
	assert.equal(most, 1);
	assert.deepEqual(events.slice(5), ['ask d', 'ask e', 'ask f', 'ask g']);
	// A request that fails does not hold up the next one.
	await assert.rejects(provider.suggest!(['h'], options, call((async () => { throw new Error('SECRET'); }) as typeof fetch)), refused(502));
	assert.equal((await provider.suggest!(['i'], options, call(transport)))[0][0].label, 'i');
	// The endpoint asks the same address once, so a list of one address has no pause.
	const listed = await mapboxGeocode('owner-1', { provider: 'photon', queries: [{ id: 'first', query: 'Sampletown' }, { id: 'again', query: 'Sampletown ' }] }, photonAnswer([house]), unread) as any;
	assert.deepEqual(listed.results.map((result: any) => [result.id, result.suggestions[0].id]), [['first', 'W42'], ['again', 'W42']]);
	assert.equal(listed.cachePolicy, 'storable');
});

test('a cancelled photon request stops in its pause and publishes nothing', async () => {
	const controller = new AbortController();
	let requests = 0;
	const transport = (async () => { requests++; return Response.json({ type: 'FeatureCollection', features: [] }); }) as typeof fetch;
	const provider = createPhoton(async (_ms, signal) => { controller.abort(); signal!.throwIfAborted(); });
	await assert.rejects(provider.suggest!(['a', 'b'], options, call(transport, '', controller.signal)), refused(499));
	assert.equal(requests, 1);
});

// An invented Geoapify answer in the shape of its documentation. No request was ever sent to Geoapify.
const geoapifyFeature = (properties: Record<string, unknown>, coordinates: unknown = [10.5, 20.5]) => ({ type: 'Feature', properties: { datasource: { sourcename: 'openstreetmap' }, lon: 10.5, lat: 20.5, ...properties }, geometry: { type: 'Point', coordinates } });

test('geoapify searches with the key from the Vault and maps the answer to suggestions that may be saved', async () => {
	const seen: string[] = [];
	const transport = (async (url: URL, init: RequestInit) => {
		assert.equal(url.origin, 'https://api.geoapify.com');
		seen.push(url.pathname);
		assert.deepEqual(Object.fromEntries(url.searchParams), { text: '12 Example Road, Sampletown', limit: '8', lang: 'en', format: 'geojson', filter: 'countrycode:zz,yy', bias: 'proximity:10,20|countrycode:none', apiKey: KEYS['vault-geoapify'] });
		assert.equal(init.method, 'GET');
		assert.equal(init.redirect, 'error');
		return Response.json({ type: 'FeatureCollection', features: [
			geoapifyFeature({ place_id: 'place-house', housenumber: '12', street: 'Example Road', city: 'Sampletown', formatted: '12 Example Road, Sampletown 0000, Sampleland', address_line1: '12 Example Road', address_line2: 'Sampletown 0000, Sampleland', result_type: 'building', rank: { confidence: 1, match_type: 'full_match', private: 'SECRET' } }),
			geoapifyFeature({ place_id: 'place-street', street: 'Example Road', formatted: 'Example Road, Sampletown, Sampleland', address_line1: 'Example Road', result_type: 'street', rank: { confidence: 0.5, match_type: 'match_by_street' } }, [10.6, 20.6]),
			geoapifyFeature({ place_id: 'place-town', name: 'Sampletown', address_line1: 'Sampletown', address_line2: 'Sampleland', result_type: 'city', rank: { match_type: 'made_up' } }),
			geoapifyFeature({ place_id: 'place-hall', name: 'Sample Hall', formatted: 'Sample Hall, Sampletown', result_type: 'amenity' }),
			// Dropped: no identity, no place, nothing to show.
			geoapifyFeature({ formatted: 'No identity' }), geoapifyFeature({ place_id: 'x', formatted: 'Nowhere' }, [0, 500]), geoapifyFeature({ place_id: 'y' }), null
		] });
	}) as typeof fetch;
	const input = { provider: 'geoapify', vaultId: 'vault-geoapify', query: '12 Example Road, Sampletown', country: ['ZZ', 'yy'], proximity: { lat: 20, lng: 10 } };
	const answer = await mapboxGeocode('owner-1', input, transport, reveal);
	assert.deepEqual(answer, {
		ok: true,
		suggestions: [
			{ id: 'place-house', label: '12 Example Road', address: '12 Example Road, Sampletown 0000, Sampleland', coordinates: [10.5, 20.5], featureType: 'address', accuracy: 'address', matchCode: { match_type: 'full_match' }, match: { houseNumber: 'matched' } },
			{ id: 'place-street', label: 'Example Road', address: 'Example Road, Sampletown, Sampleland', coordinates: [10.6, 20.6], featureType: 'street', accuracy: 'street', matchCode: { match_type: 'match_by_street' }, match: { houseNumber: 'missing' } },
			{ id: 'place-town', label: 'Sampletown', address: 'Sampletown, Sampleland', coordinates: [10.5, 20.5], featureType: 'place', accuracy: 'place', match: { houseNumber: 'missing' } },
			{ id: 'place-hall', label: 'Sample Hall', address: 'Sample Hall, Sampletown', coordinates: [10.5, 20.5], accuracy: 'place', match: { houseNumber: 'missing' } }
		],
		cachePolicy: 'storable', attribution: STORABLE.geoapify, attributionLinks: [{ label: 'Geoapify', href: 'https://www.geoapify.com/' }, OSM_LINK], provider: 'geoapify'
	});
	// Type-ahead is the default; a finished address uses the search endpoint.
	await mapboxGeocode('owner-1', { ...input, autocomplete: false }, transport, reveal);
	assert.deepEqual(seen, ['/v1/geocode/autocomplete', '/v1/geocode/search']);
	// Without a place to prefer, only the country of this server's address is switched off.
	const plain = (async (url: URL) => {
		assert.deepEqual(Object.fromEntries(url.searchParams), { text: 'Sampletown', limit: '8', lang: 'en', format: 'geojson', bias: 'countrycode:none', apiKey: KEYS['vault-geoapify'] });
		return Response.json({ type: 'FeatureCollection', features: [] });
	}) as typeof fetch;
	assert.deepEqual((await mapboxGeocode('owner-1', { provider: 'geoapify', vaultId: 'vault-geoapify', query: 'Sampletown' }, plain, reveal) as any).suggestions, []);
});

test('geoapify errors name the provider and never the request, the key or the answer', async () => {
	const suggest = (transport: typeof fetch) => mapboxGeocode('owner-1', { provider: 'geoapify', vaultId: 'vault-geoapify', query: 'Sampletown' }, transport, reveal);
	const status = (code: number) => (async () => new Response('SECRET words', { status: code })) as typeof fetch;
	for (const code of [401, 403]) await assert.rejects(suggest(status(code)), refused(409, /^Geoapify rejected the selected credential or its API permissions\.$/));
	await assert.rejects(suggest(status(429)), refused(429, /^Geoapify rate limit reached\. Try again shortly\.$/));
	await assert.rejects(suggest(status(400)), refused(422, /^Geoapify could not process these locations\.$/));
	await assert.rejects(suggest(status(500)), refused(502, /^Geoapify is unavailable\. Try again shortly\.$/));
	for (const body of [{}, { results: [] }, { type: 'FeatureCollection', features: 'none' }])
		await assert.rejects(suggest((async () => Response.json(body)) as typeof fetch), refused(502, /^Geoapify returned an incomplete address result\.$/));
	await assert.rejects(suggest((async () => { throw new Error(`SECRET ${KEYS['vault-geoapify']}`); }) as typeof fetch), refused(502, /could not be reached/));
});

test('geoapify sends one request at a time and keeps them a set time apart', async () => {
	const events: string[] = [];
	let inFlight = 0, most = 0;
	const transport = (async (url: URL) => {
		most = Math.max(most, ++inFlight);
		events.push(`ask ${url.searchParams.get('text')}`);
		await new Promise(resolve => setImmediate(resolve));
		inFlight--;
		return Response.json({ type: 'FeatureCollection', features: [] });
	}) as typeof fetch;
	// An hour, so a slow machine cannot let the gap pass by itself.
	const provider = createGeoapify(async ms => { assert.ok(ms > 0 && ms <= 3_600_000, String(ms)); events.push('wait'); }, 3_600_000);
	await Promise.all([provider.suggest!(['a', 'b'], { ...options, batch: true }, call(transport, 'k')), provider.suggest!(['c'], options, call(transport, 'k'))]);
	assert.equal(most, 1);
	assert.deepEqual(events.filter(event => event === 'wait').length, 2);
	assert.deepEqual(events.map(event => event.slice(0, 3)), ['ask', 'wai', 'ask', 'wai', 'ask']);
	assert.deepEqual(events.filter(event => event !== 'wait').sort(), ['ask a', 'ask b', 'ask c']);
	const controller = new AbortController();
	const stopped = createGeoapify(async (_ms, signal) => { controller.abort(); signal!.throwIfAborted(); }, 3_600_000);
	await assert.rejects(stopped.suggest!(['a', 'b'], options, call(transport, 'k', controller.signal)), refused(499));
});

// A synthetic road network for openrouteservice: 1 degree of longitude is 1,000 s and 10,000 m. Latitude 80 has no road.
type Asked = { path: string; locations: number; cells: number; points: number };
const orsRoads = (asked: Asked[] = []) => (async (url: URL, init: RequestInit) => {
	assert.equal(url.origin, 'https://api.openrouteservice.org');
	assert.equal(url.search, '');
	assert.equal(init.method, 'POST');
	assert.equal(init.redirect, 'error');
	const headers = init.headers as Record<string, string>;
	assert.equal(headers.Authorization, KEYS['vault-ors']);
	assert.equal(headers['Content-Type'], 'application/json');
	const body = JSON.parse(init.body as string);
	if (url.pathname.startsWith('/v2/matrix/')) {
		assert.deepEqual(body.metrics, ['duration', 'distance']);
		const all = body.locations.map((_: unknown, index: number) => index);
		const rows: number[] = body.sources ?? all, columns: number[] = body.destinations ?? all;
		asked.push({ path: url.pathname, locations: body.locations.length, cells: rows.length * columns.length, points: 0 });
		const table = (scale: number) => rows.map(from => columns.map(to => body.locations[from][1] === 80 || body.locations[to][1] === 80 ? null : Math.abs(body.locations[from][0] - body.locations[to][0]) * scale));
		return Response.json({ durations: table(1000), distances: table(10_000), metadata: { private: 'SECRET' } });
	}
	const coordinates: number[][] = body.coordinates;
	asked.push({ path: url.pathname, locations: 0, cells: 0, points: coordinates.length });
	if (coordinates.some(point => point[1] === 80)) return Response.json({ error: { code: 2009, message: 'SECRET provider words' } }, { status: 404 });
	const degrees = coordinates.slice(1).reduce((total, point, index) => total + Math.abs(point[0] - coordinates[index][0]), 0);
	return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { summary: degrees ? { distance: degrees * 10_000, duration: degrees * 1000 } : {} } }] });
}) as typeof fetch;
const row = (count: number, latitude = 0) => Array.from({ length: count }, (_, index): [number, number] => [index / 10, latitude]);
const orsCall = (asked?: Asked[]) => call(orsRoads(asked), KEYS['vault-ors']);

test('openrouteservice cuts a travel-time table into requests within its cell limit and covers every pair once', async () => {
	for (const [count, requests] of [[2, 1], [59, 1], [60, 2], [100, 3], [130, 5]] as const) {
		const asked: Asked[] = [];
		const places = row(count);
		const costs = await openrouteservice.costs!(places, 'driving', orsCall(asked));
		assert.equal(asked.length, requests, `${count} places`);
		assert.ok(asked.every(request => request.path === '/v2/matrix/driving-car' && request.cells <= 3500 && request.locations === count));
		assert.equal(asked.reduce((total, request) => total + request.cells, 0), count * count);
		for (const [from, to] of [[0, count - 1], [count - 1, 0], [1, 0], [Math.floor(count / 2), count - 1]]) {
			assert.ok(Math.abs(costs.seconds[from][to] - Math.abs(from - to) * 100) < 1e-6);
			assert.ok(Math.abs(costs.meters[from][to] - Math.abs(from - to) * 1000) < 1e-6);
		}
		assert.ok(costs.seconds.every((line, index) => line.length === count && line[index] === 0));
	}
	assert.deepEqual(await openrouteservice.costs!([[0, 0]], 'driving', call(unsent, 'k')), { seconds: [[0]], meters: [[0]] });
	const seen: Asked[] = [];
	await openrouteservice.costs!(row(2), 'walking', orsCall(seen));
	await openrouteservice.costs!(row(2), 'cycling', orsCall(seen));
	assert.deepEqual(seen.map(request => request.path), ['/v2/matrix/foot-walking', '/v2/matrix/cycling-regular']);
});

test('openrouteservice refuses what it cannot answer with its own name and no detail of the request', async () => {
	await assert.rejects(openrouteservice.costs!(row(2), 'driving-traffic', call(unsent, 'k')), refused(400, /^openrouteservice has no live-traffic travel profile\./));
	await assert.rejects(openrouteservice.lines!([row(2)], 'driving-traffic', call(unsent, 'k')), refused(400, /no live-traffic/));
	await assert.rejects(openrouteservice.costs!([...row(3), [1, 80]], 'driving', orsCall()), refused(422, /^openrouteservice could not find a route between some of these stops\.$/));
	const answers = (body: unknown, status = 200) => call((async () => Response.json(body, { status })) as typeof fetch, 'k');
	for (const body of [{}, { durations: [[0, 1]], distances: [[0, 1], [1, 0]] }, { durations: [[0, 1], [1, 0]], distances: [[0, -1], [1, 0]] }, { durations: [[0, 'SECRET'], [1, 0]], distances: [[0, 1], [1, 0]] }])
		await assert.rejects(openrouteservice.costs!(row(2), 'driving', answers(body)), refused(502, /^openrouteservice returned an incomplete travel-time table\.$/));
	for (const [status, answered] of [[401, 409], [403, 409], [429, 429], [404, 422], [413, 422], [500, 502]]) await assert.rejects(openrouteservice.costs!(row(2), 'driving', answers({ error: 'SECRET' }, status)), refused(answered, /^openrouteservice /));
	for (const body of [{}, { features: [] }, { features: [{ geometry: { type: 'Polygon', coordinates: row(2) }, properties: { summary: {} } }] }, { features: [{ geometry: { type: 'LineString', coordinates: row(2) } }] }, { features: [{ geometry: { type: 'LineString', coordinates: row(2) }, properties: { summary: { distance: -1, duration: 1 } } }] }])
		await assert.rejects(openrouteservice.lines!([row(2)], 'driving', answers(body)), refused(502, /^openrouteservice returned an incomplete route line\.$/));
});

test('openrouteservice joins a road line from requests of 50 points, and with each a path without a route has its own error', async () => {
	const asked: Asked[] = [];
	const [long, still, short] = await openrouteservice.lines!([row(120), [[5, 5], [5, 5]], row(2, 1)], 'driving', orsCall(asked)) as any[];
	assert.deepEqual(asked.map(request => request.points).sort((a, b) => b - a), [50, 50, 22, 2]);
	assert.ok(asked.every(request => request.path === '/v2/directions/driving-car/geojson'));
	assert.deepEqual(long.coordinates, row(120));
	assert.ok(Math.abs(long.seconds - 11_900) < 1e-6 && Math.abs(long.meters - 119_000) < 1e-6);
	assert.deepEqual(still, { coordinates: [[5, 5], [5, 5]], meters: 0, seconds: 0 });
	assert.deepEqual(short.coordinates, row(2, 1));
	// `optimize` draws all its days or none.
	await assert.rejects(openrouteservice.lines!([row(2), row(2, 80)], 'driving', orsCall()), refused(422, /^openrouteservice could not process these locations\.$/));
	const answer = await mapboxLines('owner-1', { provider: 'openrouteservice', vaultId: 'vault-ors', paths: [{ id: 'island', coordinates: row(2, 80) }, { id: 'road', coordinates: row(3) }] }, orsRoads(), reveal);
	assert.deepEqual(answer, {
		ok: true, operation: 'lines',
		lines: [{ id: 'island', error: 'openrouteservice could not process these locations.' }, { id: 'road', geometry: { type: 'LineString', coordinates: row(3) }, distanceMeters: 2000, durationSeconds: 200 }],
		cachePolicy: 'storable', attribution: STORABLE.openrouteservice, attributionLinks: [{ label: 'openrouteservice', href: 'https://openrouteservice.org/' }, OSM_LINK], provider: 'openrouteservice'
	});
});

test('optimize with openrouteservice gives the solver the same tables as Mapbox and an answer that may be saved', async () => {
	const stops = [[0, 0], [3, 0], [1, 0], [2, 0], [1, 0]].map((coordinates, index) => ({ id: `s${index}`, coordinates }));
	const mapboxRoads = (async (url: URL) => {
		const [, kind, points] = /^\/(directions-matrix\/v1|directions\/v5)\/mapbox\/driving\/(.+)$/.exec(decodeURIComponent(url.pathname))!;
		const coordinates = points.split(';').map(point => point.split(',').map(Number));
		if (kind === 'directions/v5') return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates } }] });
		const table = (scale: number) => coordinates.map(from => coordinates.map(to => Math.abs(from[0] - to[0]) * scale));
		return Response.json({ code: 'Ok', durations: table(1000), distances: table(10_000) });
	}) as typeof fetch;
	const works: RouteWork[] = [];
	const watched = ((owner: string, work: RouteWork, ends: number, signal?: AbortSignal) => { works.push(work); return planRoute(owner, work, ends, signal); }) as typeof planRoute;
	// Five plain stops: Mapbox would use its own Optimization request, so a departure time sends both through the solver.
	const viaMapbox = await mapboxOptimize('owner-1', { vaultId: 'vault-mapbox', stops, roundtrip: false, departAt: '08:00' }, mapboxRoads, reveal, undefined, watched) as any;
	const asked: Asked[] = [];
	const viaOrs = await mapboxOptimize('owner-1', { provider: 'openrouteservice', vaultId: 'vault-ors', stops, roundtrip: false }, orsRoads(asked), reveal, undefined, watched) as any;
	assert.deepEqual(works[1].costs, works[0].costs);
	assert.deepEqual((works[0].costs as any).seconds.length, 4);
	assert.deepEqual(asked.map(request => request.path), ['/v2/matrix/driving-car', '/v2/directions/driving-car/geojson']);
	const { cachePolicy, notice, provider, ...route } = viaMapbox;
	const { cachePolicy: orsPolicy, attribution, attributionLinks, provider: orsProvider, ...orsRoute } = viaOrs;
	assert.deepEqual(orsRoute, route);
	assert.deepEqual([cachePolicy, provider, typeof notice], ['transient', 'mapbox', 'string']);
	assert.deepEqual([orsPolicy, orsProvider, attribution, attributionLinks.length, 'notice' in viaOrs, viaOrs.solver], ['storable', 'openrouteservice', STORABLE.openrouteservice, 2, false, 'thingtime-route-order']);
});

test('lookups from photon and geoapify have rate buckets of their own', async () => {
	const buckets: string[] = [];
	const dependencies = {
		getCurrentUser: async () => ({ id: 'owner-1', temporary: false }) as any,
		enforceRateLimit: (async (_request: Request, bucket: string, key: string) => { buckets.push(`${bucket} ${key}`); return { allowed: true, limit: 30, remaining: 29, resetAt: new Date().toISOString() }; }) as any
	};
	const request = (body: unknown) => new Request('https://thingtime.example/api/v1/maps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const operation = (ownerId: string, input: any, signal: AbortSignal) => mapboxGeocode(ownerId, input, photonAnswer([house]), unread, signal);
	const response = await mapRoute(request({ operation: 'suggest', provider: 'photon', query: '12 Example Road' }), operation, dependencies);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
	assert.equal((await response.json()).suggestions[0].match.houseNumber, 'matched');
	const nothing = async () => ({ ok: true });
	for (const body of [{ operation: 'suggest', provider: 'geoapify' }, { operation: 'suggest', provider: 'mapbox' }, { operation: 'suggest' }, { operation: 'lines', provider: 'photon' }, { operation: 'optimize', provider: 'openrouteservice' }]) await mapRoute(request(body), nothing, dependencies);
	assert.deepEqual(buckets, ['maps.photon', 'maps.geoapify', 'maps.suggest', 'maps.suggest', 'maps.lines', 'maps.optimize'].map(bucket => `${bucket} user:owner-1`));
});
