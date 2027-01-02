import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import v8 from 'node:v8';
import { mapboxBrowserConfig, mapboxGeocode, mapboxOptimize, MapsError } from './mapbox';

const reveal = async (owner: string, id: string) => {
	assert.equal(owner, 'owner-1');
	assert.equal(id, 'vault-1');
	return 'sk.synthetic-token';
};
const stops = [
	{ id: 'start', coordinates: [144.96, -37.81] },
	{ id: 'stop', coordinates: [144.97, -37.82] },
	{ id: 'middle', coordinates: [144.975, -37.825] },
	{ id: 'end', coordinates: [144.98, -37.83] }
];

test('geocoding keeps autocomplete transient and validates permanent selected ID', async () => {
	const transport = (async (url: URL, init: RequestInit) => {
		assert.equal(url.origin, 'https://api.mapbox.com');
		assert.equal(url.pathname, '/search/geocode/v6/forward');
		assert.equal(url.searchParams.get('access_token'), 'sk.synthetic-token');
		assert.equal(init.redirect, 'error');
		return Response.json({ features: [{ properties: { mapbox_id: 'place-1', name: 'Place', full_address: '1 Example Street' }, geometry: { coordinates: [144.96, -37.81] } }] });
	}) as typeof fetch;
	const preview = await mapboxGeocode('owner-1', { vaultId: 'vault-1', query: 'Example' }, transport, reveal);
	assert.equal(preview.cachePolicy, 'transient');
	assert.deepEqual(preview.suggestions[0].coordinates, [144.96, -37.81]);
	const saved = await mapboxGeocode('owner-1', { vaultId: 'vault-1', query: 'Example', permanent: true, expectedId: 'place-1' }, transport, reveal);
	assert.equal(saved.cachePolicy, 'permanent-geocoding-only');
	await assert.rejects(mapboxGeocode('owner-1', { vaultId: 'vault-1', query: 'Example', permanent: true, expectedId: 'other' }, transport, reveal), (error: any) => error instanceof MapsError && error.status === 409);
});

test('optimization returns transient ordered GeoJSON and never reflects provider errors', async () => {
	const transport = (async (url: URL, init: RequestInit) => {
		assert.equal(url.origin, 'https://api.mapbox.com');
		assert.match(url.pathname, /^\/optimized-trips\/v1\/mapbox\/driving\//);
		assert.equal(url.searchParams.get('roundtrip'), 'false');
		assert.equal(url.searchParams.get('source'), 'first');
		assert.equal(url.searchParams.get('destination'), 'last');
		assert.equal(init.redirect, 'error');
		return Response.json({ code: 'Ok', trips: [{ geometry: { type: 'LineString', coordinates: [[144.96, -37.81], [144.975, -37.825], [144.97, -37.82], [144.98, -37.83]] }, distance: 1800, duration: 320 }], waypoints: [{ waypoint_index: 0 }, { waypoint_index: 2 }, { waypoint_index: 1 }, { waypoint_index: 3 }] });
	}) as typeof fetch;
	const result = await mapboxOptimize('owner-1', { vaultId: 'vault-1', stops, roundtrip: false }, transport, reveal);
	assert.deepEqual(result.orderedStopIds, ['start', 'middle', 'stop', 'end']);
	assert.equal(result.cachePolicy, 'transient');
	assert.equal(result.distanceMeters, 1800);
	await assert.rejects(mapboxOptimize('owner-1', { vaultId: 'vault-1', stops }, (async () => new Response('SECRET provider message', { status: 403 })) as typeof fetch, reveal), (error: any) => {
		assert.equal(error.status, 409);
		assert.doesNotMatch(error.message, /SECRET|synthetic-token/);
		return true;
	});
});

test('malformed optimization geometry, estimates and fixed endpoints fail closed', async () => {
	const valid = { code: 'Ok', trips: [{ geometry: { type: 'LineString', coordinates: [[144.96, -37.81], [144.98, -37.83]] }, distance: 100, duration: 60 }], waypoints: stops.map((_, index) => ({ waypoint_index: index })) };
	for (const mutate of [
		(data: any) => { data.trips[0].geometry.type = 'Polygon'; },
		(data: any) => { data.trips[0].geometry.coordinates = []; },
		(data: any) => { data.trips[0].duration = -1; },
		(data: any) => { data.trips[0].distance = -1; },
		(data: any) => { data.waypoints = [1, 0, 2, 3].map(waypoint_index => ({ waypoint_index })); },
		(data: any) => { data.waypoints = [0, 1, 3, 2].map(waypoint_index => ({ waypoint_index })); }
	]) {
		const data = structuredClone(valid);
		mutate(data);
		await assert.rejects(mapboxOptimize('owner-1', { vaultId: 'vault-1', stops, roundtrip: false }, (async () => Response.json(data)) as typeof fetch, reveal), (error: any) => error instanceof MapsError && error.status === 502);
	}
});

test('invalid stops fail before credential reveal, and browser config reveals only public tokens', async () => {
	let revealed = false;
	await assert.rejects(mapboxOptimize('owner-1', { vaultId: 'vault-1', stops: [{ id: 'one', coordinates: [0, 0] }] }, fetch, async () => { revealed = true; return 'pk.example'; }), (error: any) => error.status === 400);
	assert.equal(revealed, false);
	await assert.rejects(mapboxBrowserConfig('owner-1', { vaultId: 'vault-1' }, reveal), (error: any) => error.status === 409);
	assert.deepEqual(await mapboxBrowserConfig('owner-1', { vaultId: 'vault-1' }, async () => 'pk.synthetic-token'), { ok: true, publicToken: 'pk.synthetic-token' });
});

test('complete-address lookups preserve street and allowlisted match quality without provider extras', async () => {
	const result = await mapboxGeocode('owner-1', { vaultId: 'vault-1', query: '12 Example Road', autocomplete: false }, (async (url: URL) => {
		assert.equal(url.searchParams.get('autocomplete'), 'false');
		assert.equal(url.searchParams.get('permanent'), 'false');
		return Response.json({ features: [{ geometry: { coordinates: [144.96, -37.81] }, properties: {
			mapbox_id: 'address-1', name: '12 Example Road', place_formatted: 'Example Town', feature_type: 'address',
			coordinates: { accuracy: 'rooftop', private: 'DO_NOT_PROJECT' },
			match_code: { confidence: 'exact', address_number: 'matched', street: 'matched', country: 'inferred', postcode: 'unknown-value', secret: 'DO_NOT_PROJECT' },
			private: 'DO_NOT_PROJECT'
		} }] });
	}) as typeof fetch, reveal);
	assert.deepEqual(result.suggestions![0], {
		id: 'address-1', label: '12 Example Road', address: '12 Example Road, Example Town', coordinates: [144.96, -37.81],
		featureType: 'address', accuracy: 'rooftop', matchCode: { confidence: 'exact', address_number: 'matched', street: 'matched', country: 'inferred' },
		match: { houseNumber: 'matched' }
	});
	assert.equal(result.cachePolicy, 'transient');
	assert.doesNotMatch(JSON.stringify(result), /DO_NOT_PROJECT|unknown-value/);
});

test('match.houseNumber compares the number typed with the number in the result', async () => {
	const feature = (properties: object) => ({ geometry: { coordinates: [10, 20] }, properties: { mapbox_id: 'address-1', full_address: 'Example', ...properties } });
	const transport = (properties: object) => (async () => Response.json({ features: [feature(properties)], batch: [{ features: [feature(properties)] }] })) as typeof fetch;
	const match = async (query: string, properties: object) => {
		const single = await mapboxGeocode('owner-1', { vaultId: 'vault-1', query }, transport(properties), reveal);
		const batch = await mapboxGeocode('owner-1', { vaultId: 'vault-1', queries: [{ id: 'row', query }] }, transport(properties), reveal);
		assert.deepEqual(batch.results![0].suggestions, single.suggestions);
		return single.suggestions![0].match.houseNumber;
	};
	for (const [query, address_number, expected] of [
		['12 Example Road', '12', 'matched'], ['12a Example Road', '12A', 'matched'], ['3/12 Example Road', '12', 'matched'], ['12-14 Example Road', '12-14', 'matched'],
		['Level 2, 12 Example Road', '12', 'matched'], ['12 Example Road', '14', 'missing'], ['12 Example Road', '12A', 'missing'], ['12 Example Road', '121', 'missing'], ['12 Example Road', undefined, 'missing'],
		['Example Road', '12', 'none-asked'], ['Example Road, Sampletown 0000', undefined, 'none-asked'], ['Sampletown', undefined, 'none-asked']
	] as const) assert.equal(await match(query, { context: { address: { address_number } } }), expected, `${query} against ${address_number}`);
	// Without the number in the context it leads the name, but only the name of an address.
	assert.equal(await match('12 Example Road', { feature_type: 'address', name: '12 Example Road' }), 'matched');
	assert.equal(await match('12 Example Road', { feature_type: 'street', name: '12 Mile Road' }), 'missing');
});

test('batch geocoding deduplicates provider queries, chunks processing, and retains caller identity/order', async () => {
	const queries = Array.from({ length: 53 }, (_, n) => ({ id: `row-${n}`, query: `${n} Example Street` }));
	queries.push({ id: 'same-address', query: queries[0].query });
	const sizes: number[] = [];
	const result = await mapboxGeocode('owner-1', { vaultId: 'vault-1', autocomplete: false, queries }, (async (url: URL, init: RequestInit) => {
		assert.equal(url.origin, 'https://api.mapbox.com');
		assert.equal(url.pathname, '/search/geocode/v6/batch');
		assert.equal(url.searchParams.get('permanent'), 'false');
		assert.equal(init.method, 'POST');
		assert.equal(init.redirect, 'error');
		assert.equal(init.cache, 'no-store');
		const body = JSON.parse(String(init.body));
		sizes.push(body.length);
		assert.ok(body.every((q: any) => q.autocomplete === false && q.limit === 8 && !q.id && !q.expectedId));
		return Response.json({ batch: body.map((q: any) => ({ features: [{ properties: { mapbox_id: q.q, full_address: q.q }, geometry: { coordinates: [144.96, -37.81] } }] })) });
	}) as typeof fetch, reveal);
	assert.deepEqual(sizes, [50, 3]);
	assert.deepEqual(result.results!.map(row => row.id), queries.map(row => row.id));
	assert.equal(result.results![53].suggestions[0].id, queries[0].query);
	assert.equal(result.cachePolicy, 'transient');
});

test('batch input and permanent selection checks cannot bypass validation or reveal provider details', async () => {
	for (const invalid of [
		{ autocomplete: 'false', query: 'Example' },
		{ query: 'Example', queries: [] },
		{ queries: [{ id: 'same', query: 'First' }, { id: 'same', query: 'Second' }] },
		{ queries: [{ id: 'row', query: '  ' }] },
		{ permanent: true, queries: [{ id: 'row', query: 'Example' }] }
	]) {
		let revealed = false;
		await assert.rejects(mapboxGeocode('owner-1', { vaultId: 'vault-1', ...invalid }, fetch, async () => { revealed = true; return 'sk.synthetic-token'; }), (error: any) => error.status === 400);
		assert.equal(revealed, false);
	}
	const input = { vaultId: 'vault-1', permanent: true, queries: [{ id: 'row', query: 'Example', expectedId: 'chosen' }] };
	const transport = (async (url: URL, init: RequestInit) => {
		assert.equal(url.searchParams.get('permanent'), 'true');
		assert.equal(JSON.parse(String(init.body))[0].autocomplete, false);
		return Response.json({ batch: [{ features: [{ properties: { mapbox_id: 'other', full_address: 'Example' }, geometry: { coordinates: [0, 0] } }] }] });
	}) as typeof fetch;
	await assert.rejects(mapboxGeocode('owner-1', input, transport, reveal), (error: any) => error.status === 409);
	await assert.rejects(mapboxGeocode('owner-1', input, (async () => Response.json({ batch: [] })) as typeof fetch, reveal), (error: any) => error.status === 502);
});

test('suggest passes country and proximity to Mapbox and is unchanged without them', async () => {
	const sent = async (more: object) => {
		const urls: string[] = [];
		const bodies: any[] = [];
		const transport = (async (url: URL, init: RequestInit) => {
			urls.push(url.search);
			if (init.body) bodies.push(...JSON.parse(String(init.body)));
			return Response.json({ features: [], batch: [{ features: [] }] });
		}) as typeof fetch;
		await mapboxGeocode('owner-1', { vaultId: 'vault-1', query: 'Example', ...more }, transport, reveal);
		await mapboxGeocode('owner-1', { vaultId: 'vault-1', queries: [{ id: 'one', query: 'Example' }], ...more }, transport, reveal);
		return { forward: urls[0], batch: bodies[0] };
	};
	const plain = '?q=Example&autocomplete=true&permanent=false&limit=8&types=address%2Cstreet%2Cplace%2Clocality';
	const token = '&access_token=sk.synthetic-token';
	const batch = { q: 'Example', autocomplete: true, limit: 8, types: ['address', 'street', 'place', 'locality'] };
	for (const none of [{}, { country: null, proximity: null }, { country: '' }]) assert.deepEqual(await sent(none), { forward: plain + token, batch });
	assert.deepEqual(await sent({ country: 'AU' }), { forward: `${plain}&country=au${token}`, batch: { ...batch, country: 'au' } });
	assert.deepEqual(await sent({ proximity: { lat: -37.81, lng: 144.96 } }), { forward: `${plain}&proximity=144.96%2C-37.81${token}`, batch: { ...batch, proximity: [144.96, -37.81] } });
	assert.deepEqual(await sent({ country: ['AU', 'nz'], proximity: { lat: 0, lng: 0 } }), { forward: `${plain}&country=au%2Cnz&proximity=0%2C0${token}`, batch: { ...batch, country: 'au,nz', proximity: [0, 0] } });
});

test('invalid country or proximity is a 400 naming the field, before the credential is read', async () => {
	const invalid = [
		...['aus', 'a', 'au,nz', 'a1', 'au\n', 36, {}, [], ['au', ''], ['au', null]].map(country => ({ country })),
		...['144,-37', 7, {}, [144, -37], { lat: -37 }, { lat: '-37', lng: 144 }, { lat: 91, lng: 0 }, { lat: 0, lng: -181 }, { lat: NaN, lng: 0 }, { lat: 0, lng: Infinity }].map(proximity => ({ proximity }))
	];
	for (const input of invalid) {
		await assert.rejects(mapboxGeocode('owner-1', { vaultId: 'vault-1', query: 'Example', ...input }, (async () => assert.fail('no provider call')) as typeof fetch, async () => assert.fail('no credential read')), (error: any) => {
			assert.ok(error instanceof MapsError, JSON.stringify(input));
			assert.equal(error.status, 400);
			assert.ok(error.message.startsWith(Object.keys(input)[0]));
			return true;
		});
	}
});

test('cancelled address batches never publish a partial success or start a further chunk', async () => {
	const controller = new AbortController();
	let calls = 0;
	await assert.rejects(mapboxGeocode('owner-1', { vaultId: 'vault-1', queries: Array.from({ length: 51 }, (_, n) => ({ id: String(n), query: `Example ${n}` })) }, (async (_url: URL, init: RequestInit) => {
		calls++;
		const body = JSON.parse(String(init.body));
		controller.abort();
		return Response.json({ batch: body.map(() => ({ features: [] })) });
	}) as typeof fetch, reveal, controller.signal), (error: any) => error.status === 499);
	assert.equal(calls, 1);
});


test('cancellation during the last batch or single result cannot publish success', async () => {
 for (const input of [{ query: 'Example' }, { queries: [{ id: 'one', query: 'Example' }] }]) {
  const controller = new AbortController();
  await assert.rejects(mapboxGeocode('owner-1', { vaultId: 'vault-1', ...input }, (async () => {
   controller.abort();
   return Response.json({ features: [], batch: [{ features: [] }] });
  }) as typeof fetch, reveal, controller.signal), (error: any) => error.status === 499);
 }
});

// A synthetic road network: 1 degree of longitude is 1,000 s and 10,000 m.
const roads = (seen: { matrix: { coordinates: number; elements: number }[]; directions: number[] }) => (async (url: URL, init: RequestInit) => {
	assert.equal(url.origin, 'https://api.mapbox.com');
	assert.equal(init.redirect, 'error');
	const [, kind, points] = /^\/(directions-matrix\/v1|directions\/v5)\/mapbox\/[a-z-]+\/(.+)$/.exec(decodeURIComponent(url.pathname))!;
	const coordinates = points.split(';').map(point => point.split(',').map(Number));
	if (kind === 'directions/v5') {
		assert.equal(url.searchParams.get('geometries'), 'geojson');
		seen.directions.push(coordinates.length);
		return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates } }] });
	}
	assert.equal(url.searchParams.get('annotations'), 'duration,distance');
	const pick = (name: string) => (url.searchParams.get(name)?.split(';').map(Number) ?? coordinates.map((_, index) => index)).map(index => coordinates[index]);
	const rows = pick('sources'), columns = pick('destinations');
	seen.matrix.push({ coordinates: coordinates.length, elements: rows.length * columns.length });
	const table = (scale: number) => rows.map(from => columns.map(to => Math.abs(from[0] - to[0]) * scale));
	return Response.json({ code: 'Ok', durations: table(1000), distances: table(10_000) });
}) as typeof fetch;
const line = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `s${index}`, coordinates: [index, 0] }));
const plan = (input: any, transport: typeof fetch = roads({ matrix: [], directions: [] })) => mapboxOptimize('owner-1', { vaultId: 'vault-1', roundtrip: false, ...input }, transport, reveal) as Promise<any>;

test('12 plain stops keep the Optimization v1 request; a 13th or any constraint uses the route solver', async () => {
	const paths: string[] = [];
	const transport = (async (url: URL, init: RequestInit) => {
		paths.push(url.pathname.split('/')[1]);
		if (!url.pathname.startsWith('/optimized-trips/')) return roads({ matrix: [], directions: [] })(url, init);
		assert.deepEqual([...url.searchParams.keys()], ['geometries', 'overview', 'steps', 'source', 'destination', 'roundtrip', 'access_token']);
		return Response.json({ code: 'Ok', trips: [{ geometry: { type: 'LineString', coordinates: [[0, 0], [11, 0]] }, distance: 1, duration: 1 }], waypoints: line(12).map((_, index) => ({ waypoint_index: index })) });
	}) as typeof fetch;
	const blank = line(12).map(stop => ({ ...stop, priority: null, window: undefined }));
	const plain = await plan({ stops: blank }, transport);
	assert.equal(plain.solver, 'mapbox-optimization-v1');
	assert.equal(plain.schedule, undefined);
	assert.deepEqual(paths.splice(0), ['optimized-trips']);
	for (const input of [{ stops: line(13) }, { stops: line(12), departAt: '09:00' }, { stops: line(12).map(stop => ({ ...stop, serviceMinutes: 0 })) }]) {
		assert.equal((await plan(input, transport)).solver, 'thingtime-route-order');
		assert.deepEqual(paths.splice(0), ['directions-matrix', 'directions']);
	}
});

test('a road matrix prices each address once, in provider-sized blocks that cover every pair exactly once', async () => {
	for (const [count, profile, most] of [[25, 'driving', 25], [26, 'driving', 24], [61, 'walking', 24], [157, 'cycling', 24], [23, 'driving-traffic', 10]] as const) {
		const seen = { matrix: [] as { coordinates: number; elements: number }[], directions: [] as number[] };
		const shuffled = line(count).map((stop, index) => ({ ...stop, coordinates: [(index * 7) % count, 0] }));
		const units = shuffled.map(stop => ({ ...stop, id: `${stop.id}-unit` }));
		const result = await plan({ stops: [...shuffled, ...units], profile, costSource: 'road', fixedEnd: false }, roads(seen));
		assert.equal(seen.matrix.reduce((sum, request) => sum + request.elements, 0), count * count);
		assert.ok(seen.matrix.every(request => request.coordinates <= most && request.elements > 1));
		assert.equal(new Set(result.orderedStopIds).size, count * 2);
		assert.equal(result.durationSeconds, (count - 1) * 1000);
		assert.equal(result.distanceMeters, (count - 1) * 10_000);
	}
});

test('route lines are joined from 25-point Directions requests with shared ends', async () => {
	const seen = { matrix: [], directions: [] as number[] };
	const result = await plan({ stops: line(60) }, roads(seen));
	assert.deepEqual([...seen.directions].sort((a, b) => b - a), [25, 25, 12]);
	assert.deepEqual(result.geometry, { type: 'LineString', coordinates: line(60).map(stop => stop.coordinates) });
	const loop = await plan({ stops: line(3), roundtrip: true, departAt: '08:00' });
	assert.deepEqual(loop.geometry.coordinates.at(-1), [0, 0]);
	assert.equal(loop.legs.length, 3);
	const single = await plan({ stops: line(2).map(stop => ({ ...stop, coordinates: [5, 5] })), departAt: '08:00' }, (async () => assert.fail('one address needs no provider')) as typeof fetch);
	assert.deepEqual(single.geometry.coordinates, [[5, 5], [5, 5]]);
});

test('the schedule, legs, totals and violations follow the constraints', async () => {
	const stop = (id: string, at: number, more = {}) => ({ id, coordinates: [at, 0], ...more });
	const result = await plan({ departAt: '23:30', stops: [
		stop('home', 0), stop('a', 0.6, { serviceMinutes: 10, bufferMinutes: 5, window: { start: '24:00' } }), stop('b', 1.2, { window: { end: '23:35' } }), stop('end', 1.8)
	], rules: [{ before: 'a', after: 'b' }] });
	assert.deepEqual(result.orderedStopIds, ['home', 'a', 'b', 'end']);
	assert.deepEqual(result.schedule[1], { id: 'a', arrive: '23:40', start: '24:00', depart: '24:15', waitMinutes: 20, lateMinutes: 0, travelMinutesFromPrevious: 10, distanceMetersFromPrevious: 6000 });
	assert.equal(result.schedule[2].arrive, '24:25');
	assert.deepEqual(result.violations, [{ type: 'window', stopId: 'b', lateMinutes: 50 }]);
	assert.deepEqual(result.legs[0], { from: 'home', to: 'a', travelMinutes: 10, distanceMeters: 6000 });
	assert.deepEqual(result.totals, { travelMinutes: 30, serviceMinutes: 10, bufferMinutes: 5, waitMinutes: 20, lateMinutes: 50, finish: '24:35', distanceMeters: 18000 });
	assert.equal(result.durationSeconds, 1800);
	assert.equal(result.costSource, 'road');
	assert.equal(result.cachePolicy, 'transient');
	const strict = await plan({ priorityMode: 'strict', stops: [stop('home', 0), stop('a', 1), stop('b', 2, { priority: 2 }), stop('c', 3, { priority: 1 }), stop('end', 4)] });
	assert.deepEqual(strict.orderedStopIds, ['home', 'c', 'b', 'a', 'end']);
});

test('each day has its own road line from the start point', async () => {
	const seen = { matrix: [], directions: [] as number[] };
	const stops = [0, 1, 2, -1, -2].map((at, index) => ({ id: `s${index}`, coordinates: [at, 0], ...(index ? { serviceMinutes: 60 } : {}) }));
	const result = await plan({ stops, fixedEnd: false, days: { dayStart: '07:00', dayEnd: '10:10', returnToStart: true } }, roads(seen));
	assert.equal(result.days.length, 2);
	assert.deepEqual(seen.directions, [4, 4]);
	for (const day of result.days) assert.deepEqual([day.geometry.coordinates[0], day.geometry.coordinates.at(-1)], [[0, 0], [0, 0]]);
	assert.deepEqual(result.geometry.coordinates, result.days.flatMap((day: any) => day.geometry.coordinates));
});

test('all days together stay within the provider concurrency', async () => {
	let flying = 0;
	let peak = 0;
	const network = roads({ matrix: [], directions: [] });
	const transport = (async (url: URL, init: RequestInit) => {
		peak = Math.max(peak, ++flying);
		await new Promise(resolve => setTimeout(resolve, 5));
		flying--;
		return network(url, init);
	}) as typeof fetch;
	const stops = line(201).map((stop, index) => ({ ...stop, coordinates: [index / 1000, 0], ...(index ? { serviceMinutes: 10 } : {}) }));
	const result = await plan({ stops, fixedEnd: false, days: { maxMinutesPerDay: 600, returnToStart: true } }, transport);
	assert.ok(result.days.length > 3 && result.days.some((day: any) => day.stopIds.length > 24));
	assert.equal(peak, 6);
});

test('straight costs need neither a credential nor a provider', async () => {
	const never = (async () => assert.fail('no provider call')) as typeof fetch;
	const result: any = await mapboxOptimize('owner-1', { costSource: 'straight', roundtrip: false, stops: line(3) }, never, async () => assert.fail('no credential read'));
	assert.deepEqual(result.geometry.coordinates, [[0, 0], [1, 0], [2, 0]]);
	// 1 degree at the equator is 111.195 km; 1.3 detour at 40 km/h.
	assert.ok(Math.abs(result.legs[0].distanceMeters - 144_553.6) < 1);
	assert.ok(Math.abs(result.legs[0].travelMinutes - 216.8) < 0.11);
	assert.equal(result.costSource, 'straight');
	assert.doesNotMatch(result.notice, /Mapbox/);
});

// Costs that differ by direction, so a table read the wrong way round gives another plan.
const apart = ([fromLng, fromLat]: number[], [toLng, toLat]: number[]) => Math.abs(fromLng - toLng) * (toLng < fromLng ? 1400 : 1000) + Math.abs(fromLat - toLat) * 700;
const costsOf = (stops: { coordinates: number[] }[]) => {
	const table = (scale: number) => stops.map(from => stops.map(to => apart(from.coordinates, to.coordinates) * scale));
	return { seconds: table(1), meters: table(12) };
};
const oneWay = (async (url: URL, init: RequestInit) => {
	const answer = await (await roads({ matrix: [], directions: [] })(url, init)).json() as any;
	if (!answer.durations) return Response.json(answer);
	const points = decodeURIComponent(url.pathname).split('/').at(-1)!.split(';').map(point => point.split(',').map(Number));
	const pick = (name: string) => (url.searchParams.get(name)?.split(';').map(Number) ?? points.map((_, index) => index)).map(index => points[index]);
	const table = (scale: number) => pick('sources').map(from => pick('destinations').map(to => apart(from, to) * scale));
	return Response.json({ code: 'Ok', durations: table(1), distances: table(12) });
}) as typeof fetch;
const jobs = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `j${index * 7 % count}`, coordinates: [(index * 37 % 101) / 50, (index * 53 % 89) / 60], ...(index ? { serviceMinutes: 20 } : {}) }));
/** Fails on any provider request and any read of a credential. */
const withCosts = (input: object) => mapboxOptimize('owner-1', input, (async () => assert.fail('no provider call')) as typeof fetch, async () => assert.fail('no credential read')) as Promise<any>;

test('costs give the plan that the same costs from a provider give, also with two stops at one address', async () => {
	const shared = jobs(15);
	// The first two stops of an address are not next to each other, and the last stop is at the address of the first.
	shared[9] = { ...shared[9], coordinates: shared[2].coordinates };
	shared[14] = { ...shared[14], coordinates: shared[0].coordinates };
	for (const [stops, more] of [[jobs(5), { departAt: '08:00' }], [jobs(30), {}], [shared, {}], [shared, { roundtrip: true, days: { dayStart: '08:00', dayEnd: '12:00' } }]] as const) {
		const input = { stops, roundtrip: false, ...more };
		const { costSource, cachePolicy, notice, ...fetched } = await plan(input, oneWay);
		const answer = await withCosts({ ...input, costs: costsOf(stops) });
		assert.deepEqual([costSource, cachePolicy], ['road', 'transient']);
		assert.match(notice, /Mapbox/);
		// The drawn lines are another matter: roads from a provider, and straight here.
		const plain = (reply: object) => JSON.parse(JSON.stringify(reply, (key, value) => key === 'geometry' ? undefined : value));
		assert.deepEqual(plain(answer), plain({ ...fetched, costSource: 'table', cachePolicy: 'storable', notice: 'Times and distances come from the costs sent with the request. Lines are straight, not roads.' }));
		assert.equal(answer.solver, 'thingtime-route-order');
		assert.doesNotMatch(JSON.stringify(answer), /mapbox|provider/i);
	}
	// Of two stops at one address the first one's row and column count, and staying at a stop is free.
	const input = { stops: shared, costs: costsOf(shared) };
	const answer = await withCosts(input);
	for (const table of Object.values(input.costs)) shared.forEach((_, index) => { table[9][index] = table[index][9] = 1e6; table[index][index] = 1e6; });
	assert.deepEqual(await withCosts(input), answer);
});

test('costs need no credential and no provider at any size, with costSource table or without it', async () => {
	for (const stops of [line(2), line(12), line(13)]) for (const more of [{}, { costSource: 'table' }, { costSource: null }, { vaultId: 'vault-1' }, { profile: 'walking' }]) {
		const answer = await withCosts({ stops, costs: costsOf(stops), roundtrip: false, ...more });
		assert.equal(answer.costSource, 'table');
		assert.equal(answer.durationSeconds, (stops.length - 1) * 1000);
		assert.equal(answer.distanceMeters, (stops.length - 1) * 12_000);
		assert.deepEqual(answer.geometry.coordinates, stops.map(stop => stop.coordinates));
	}
});

test('a malformed table, or costs with another source, is a 400 that says what is wrong', async () => {
	const stops = line(3);
	const { seconds, meters } = costsOf(stops);
	const cell = (value: unknown) => seconds.map((row, from) => row.map((cost, to) => from === 1 && to === 2 ? value : cost));
	const cases: [object, RegExp][] = [
		[{ costs: { meters } }, /^costs\.seconds must be a list with one row for every stop\.$/],
		[{ costs: { seconds } }, /^costs\.meters must be a list/],
		[{ costs: 'table' }, /^costs\.seconds must be a list/],
		[{ costs: [seconds, meters] }, /^costs\.seconds must be a list/],
		[{ costs: { seconds: seconds.slice(1), meters } }, /^costs\.seconds has 2 rows, but this route has 3 stops\.$/],
		[{ costs: costsOf(line(4)) }, /^costs\.seconds has 4 rows, but this route has 3 stops\.$/],
		[{ costs: { seconds, meters: meters.map((row, index) => index ? row : row.slice(1)) } }, /^costs\.meters\[0\], the row of stop s0, must have 3 numbers: one for every stop\.$/],
		[{ costs: { seconds: [seconds[0], null, seconds[2]], meters } }, /^costs\.seconds\[1\], the row of stop s1, must have 3 numbers/],
		...[NaN, Infinity, -1, '5', null, undefined].map((value): [object, RegExp] => [{ costs: { seconds: cell(value), meters } }, /^costs\.seconds\[1\]\[2\], from stop s1 to stop s2, must be a number from 0\.$/]),
		[{ costs: { seconds, meters }, costSource: 'road' }, /^Send costs or costSource road, not both\.$/],
		[{ costs: { seconds, meters }, costSource: 'straight' }, /^Send costs or costSource straight, not both\.$/],
		[{ costSource: 'table' }, /^costSource table needs costs/],
		[{ costSource: 'table', costs: null }, /^costSource table needs costs/]
	];
	for (const [input, message] of cases) await assert.rejects(withCosts({ stops, ...input }), (error: any) => {
		assert.ok(error instanceof MapsError, String(error));
		assert.equal(error.status, 400);
		assert.match(error.message, message);
		return true;
	});
});

test('costs count on the memory guard, like a table of roads', async t => {
	const row = new Array(700).fill(1);
	const table = new Array(700).fill(row);
	const heap = v8.getHeapStatistics();
	t.mock.method(v8, 'getHeapStatistics', () => ({ ...heap, heap_size_limit: heap.used_heap_size + 40 * 1024 * 1024 }));
	syncBuiltinESMExports();
	try { await assert.rejects(withCosts({ stops: line(700).map(stop => ({ ...stop, coordinates: [stop.coordinates[0] / 10, 0] })), costs: { seconds: table, meters: table } }), (error: any) => error instanceof MapsError && error.status === 503 && /enough free memory/.test(error.message)); }
	finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test('a road answer is byte for byte the 1.11.1 answer', async () => {
	const digests: string[] = [];
	for (const input of [{}, { roundtrip: true, days: { dayStart: '08:00', dayEnd: '12:00' } }]) digests.push(createHash('sha256').update(JSON.stringify(await plan({ stops: jobs(13), ...input }, oneWay))).digest('hex').slice(0, 16));
	assert.deepEqual(digests, ['91b34b1f04eccde3', '154764516a609d65']);
});

test('route solver provider failures keep the provider error shape and never switch cost source', async () => {
	const rejects = (transport: any, status: number, message?: RegExp, count = 13) => assert.rejects(plan({ stops: line(count) }, transport), (error: any) => {
		assert.ok(error instanceof MapsError);
		assert.equal(error.status, status);
		assert.doesNotMatch(error.message, /SECRET|synthetic-token/);
		if (message) assert.match(error.message, message);
		return true;
	});
	await rejects(async () => new Response('SECRET', { status: 503 }), 502);
	await rejects(async () => new Response('SECRET', { status: 429 }), 429, /Try again shortly/);
	await rejects(async () => new Response('SECRET', { status: 429 }), 429, /100 different locations and needs 81 /, 100);
	const table = (cell: unknown) => line(13).map(() => line(13).map(() => cell));
	await rejects(async () => Response.json({ code: 'Ok', durations: table(null), distances: table(1) }), 422);
	await rejects(async () => Response.json({ code: 'NoRoute' }), 422);
	for (const cell of [-1, 'x']) await rejects(async () => Response.json({ code: 'Ok', durations: table(cell), distances: table(1) }), 502);
	await rejects(async () => Response.json({ code: 'Ok', durations: table(1).slice(1), distances: table(1) }), 502);
	await rejects(async (url: URL, init: RequestInit) => url.pathname.startsWith('/directions/') ? Response.json({ code: 'Ok', routes: [] }) : roads({ matrix: [], directions: [] })(url, init), 502);
	const controller = new AbortController();
	let calls = 0;
	await assert.rejects(mapboxOptimize('owner-1', { vaultId: 'vault-1', stops: line(100) }, (async () => { calls++; controller.abort(); throw new Error('aborted'); }) as typeof fetch, reveal, controller.signal), (error: any) => error.status === 499);
	assert.ok(calls <= 6);
});

test('ties keep the input order, and optimising the answer again returns the same answer', async () => {
	// 51 stops, IDs in no useful order: every third address holds a cluster of units.
	const street = Array.from({ length: 51 }, (_, index) => ({ id: `s${index * 37 % 51}`, coordinates: [index < 20 ? 20 : index < 30 ? 7 : index, index % 4 && index >= 30 ? 1 : 0], serviceMinutes: 5 }));
	const cluster = street.slice(3, 9).map(stop => stop.id);
	const solve = (stops: any[], more: object) => mapboxOptimize('owner-1', { costSource: 'straight', fixedStart: false, fixedEnd: false, ...more, stops }) as Promise<any>;
	const again = (ids: string[]) => ids.map(id => street.find(stop => stop.id === id)!);
	for (const roundtrip of [true, false]) for (const fixedStart of [true, false]) for (const rules of [[], [{ before: cluster[4], after: cluster[1] }]]) {
		const options = { roundtrip, fixedStart, rules };
		const first = await solve(street, options);
		const ids: string[] = first.orderedStopIds;
		for (const { before, after } of rules) assert.ok(ids.indexOf(before) < ids.indexOf(after));
		const place = (id: string) => again([id])[0].coordinates.join();
		const input = (id: string) => street.findIndex(stop => stop.id === id);
		for (let k = 1; k < ids.length; k++) {
			if (place(ids[k - 1]) !== place(ids[k]) || input(ids[k - 1]) < input(ids[k])) continue;
			assert.ok(rules.some(rule => rule.before === ids[k - 1] && rule.after === ids[k]), `${ids[k - 1]} before ${ids[k]}`);
		}
		assert.deepEqual(first.schedule.map((visit: any) => visit.id), ids);
		assert.deepEqual(first.legs.map((leg: any) => leg.from), roundtrip ? ids : ids.slice(0, -1));
		const second = await solve(again(ids), options);
		assert.deepEqual(second.orderedStopIds, ids);
		assert.deepEqual(second.schedule, first.schedule);
	}
});
