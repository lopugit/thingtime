import assert from 'node:assert/strict';
import test from 'node:test';
import { mapboxLines, MapsError } from './mapbox';
import { mapRoute } from './route';
import { mapOperation } from '../../../routes/api/v1/maps/_maps';

const reveal = async (owner: string, id: string) => {
	assert.equal(owner, 'owner-1');
	assert.equal(id, 'vault-1');
	return 'sk.synthetic-token';
};
const unread = (async () => assert.fail('refused before the credential is read')) as any;
const NO_ROUTE = 'Mapbox could not find a route between some of these stops.';
const NOTICE = 'Mapbox navigation results are for current display only and must not be stored or cached.';

type Seen = { points: number; profile: string }[];
// A synthetic road network: 1 degree of longitude is 1,000 s and 10,000 m. Each
// reply adds 0.04 of both, so a test can tell a sum of pieces from one piece.
// A point at latitude 80 has no road, and one at latitude 70 is refused by the provider.
const roads = (seen: Seen = []) => (async (url: URL, init: RequestInit) => {
	assert.equal(url.origin, 'https://api.mapbox.com');
	assert.equal(url.searchParams.get('access_token'), 'sk.synthetic-token');
	assert.equal(url.searchParams.get('geometries'), 'geojson');
	assert.equal(url.searchParams.get('overview'), 'full');
	assert.equal(init.redirect, 'error');
	const [, profile, points] = /^\/directions\/v5\/mapbox\/([a-z-]+)\/(.+)$/.exec(decodeURIComponent(url.pathname))!;
	const coordinates = points.split(';').map(point => point.split(',').map(Number));
	seen.push({ points: coordinates.length, profile });
	if (coordinates.some(point => point[1] === 80)) return Response.json({ code: 'NoRoute', message: 'SECRET provider words' });
	if (coordinates.some(point => point[1] === 70)) return new Response('SECRET provider words', { status: 422 });
	const degrees = coordinates.slice(1).reduce((total, point, index) => total + Math.abs(point[0] - coordinates[index][0]), 0);
	return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates }, distance: degrees * 10_000 + 0.04, duration: degrees * 1000 + 0.04 }] });
}) as typeof fetch;
const row = (count: number, latitude = 0, from = 0) => Array.from({ length: count }, (_, index) => [from + index, latitude]);
const lines = (input: any, transport: typeof fetch = roads(), signal?: AbortSignal) => mapboxLines('owner-1', { vaultId: 'vault-1', ...input }, transport, reveal, signal) as Promise<any>;
const refused = (status: number, message?: RegExp) => (error: any) => {
	assert.ok(error instanceof MapsError);
	assert.equal(error.status, status);
	assert.doesNotMatch(error.message, /SECRET|synthetic-token/);
	if (message) assert.match(error.message, message);
	return true;
};

test('lines answers one road line for each path, with its id unchanged and in request order', async () => {
	const seen: Seen = [];
	const result = await lines({ paths: [{ id: '2027-01-05', coordinates: row(3, 1) }, { id: ' 0 ', coordinates: row(2, 2) }, { id: 'B', coordinates: row(4, 3) }] }, roads(seen));
	assert.deepEqual(result, {
		ok: true, operation: 'lines',
		lines: [
			{ id: '2027-01-05', geometry: { type: 'LineString', coordinates: row(3, 1) }, distanceMeters: 20_000, durationSeconds: 2000 },
			{ id: ' 0 ', geometry: { type: 'LineString', coordinates: row(2, 2) }, distanceMeters: 10_000, durationSeconds: 1000 },
			{ id: 'B', geometry: { type: 'LineString', coordinates: row(4, 3) }, distanceMeters: 30_000, durationSeconds: 3000 }
		],
		cachePolicy: 'transient', notice: NOTICE, provider: 'mapbox'
	});
	assert.deepEqual(seen.map(request => request.profile), ['driving', 'driving', 'driving']);
	seen.length = 0;
	await lines({ profile: 'walking', paths: [{ id: 'a', coordinates: row(2) }] }, roads(seen));
	assert.deepEqual(seen, [{ points: 2, profile: 'walking' }]);
});

test('a path over 25 points is split into provider requests and joined, with distance and duration summed', async () => {
	const seen: Seen = [];
	const result = await lines({ paths: [{ id: 'long', coordinates: row(60) }, { id: 'short', coordinates: row(2, 1) }] }, roads(seen));
	assert.deepEqual(seen.map(request => request.points).sort((a, b) => b - a), [25, 25, 12, 2]);
	// Each piece starts where the one before it ended, and that point is in the line once.
	assert.deepEqual(result.lines[0].geometry.coordinates, row(60));
	// Three replies: 3 x 0.04 rounds to 0.1, where one reply would round to 0.
	assert.equal(result.lines[0].distanceMeters, 590_000.1);
	assert.equal(result.lines[0].durationSeconds, 59_000.1);
	assert.equal(result.lines[1].distanceMeters, 10_000);
	assert.equal(result.lines[1].durationSeconds, 1000);
	seen.length = 0;
	// 49 points are exactly two requests of 25 that share one point.
	assert.deepEqual((await lines({ paths: [{ id: 'even', coordinates: row(49) }] }, roads(seen))).lines[0].geometry.coordinates, row(49));
	assert.deepEqual(seen.map(request => request.points), [25, 25]);
});

test('a path with one point, or the same point repeated, is that point twice and needs no provider', async () => {
	const none = (async () => assert.fail('one point needs no provider')) as typeof fetch;
	const result = await lines({ paths: [{ id: 'one', coordinates: [[5, 5]] }, { id: 'same', coordinates: [[6, 6], [6, 6], [6, 6]] }] }, none);
	assert.deepEqual(result.lines, [
		{ id: 'one', geometry: { type: 'LineString', coordinates: [[5, 5], [5, 5]] }, distanceMeters: 0, durationSeconds: 0 },
		{ id: 'same', geometry: { type: 'LineString', coordinates: [[6, 6], [6, 6]] }, distanceMeters: 0, durationSeconds: 0 }
	]);
});

test('bad input refuses the whole call with 400 before the credential is read', async () => {
	const path = { id: 'a', coordinates: row(2) };
	for (const [input, message] of [
		[{}, /at least 1 path/],
		[{ paths: [] }, /at least 1 path/],
		[{ paths: { id: 'a', coordinates: row(2) } }, /at least 1 path/],
		[{ paths: [path, null] }, /ID and valid coordinates/],
		[{ paths: [{ coordinates: row(2) }] }, /ID and valid coordinates/],
		[{ paths: [{ id: '', coordinates: row(2) }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 7, coordinates: row(2) }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 'a' }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 'a', coordinates: [] }] }, /ID and valid coordinates/],
		[{ paths: [path, { id: 'b', coordinates: [[0, 0], [181, 0]] }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 'a', coordinates: [[0, 0], [0, 91]] }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 'a', coordinates: [[0, 0], ['1', 0]] }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 'a', coordinates: [[0, 0], [1, 0, 2]] }] }, /ID and valid coordinates/],
		[{ paths: [{ id: 'a', coordinates: [{ lng: 0, lat: 0 }] }] }, /ID and valid coordinates/],
		[{ paths: [path, { id: 'b', coordinates: row(2) }, { ...path }] }, /Path IDs must be unique/],
		[{ paths: [path], profile: 'flying' }, /travel profile/]
	] as const) await assert.rejects(mapboxLines('owner-1', { vaultId: 'vault-1', ...input }, roads(), unread), refused(400, message), JSON.stringify(input));
	for (const vaultId of [undefined, '', 7]) await assert.rejects(mapboxLines('owner-1', { vaultId, paths: [path] }, roads(), unread), refused(400, /Vault credential/));
	await assert.rejects(mapboxLines('owner-1', { vaultId: 'vault-1', paths: [path] }, roads(), async () => null), refused(409));
});

test('a path the provider cannot route answers its own error and the other paths keep their lines', async () => {
	const seen: Seen = [];
	const result = await lines({ paths: [{ id: 'first', coordinates: row(2) }, { id: 'island', coordinates: row(2, 80) }, { id: 'last', coordinates: row(3) }] }, roads(seen));
	assert.equal(result.ok, true);
	assert.deepEqual(result.lines, [
		{ id: 'first', geometry: { type: 'LineString', coordinates: row(2) }, distanceMeters: 10_000, durationSeconds: 1000 },
		{ id: 'island', error: NO_ROUTE },
		{ id: 'last', geometry: { type: 'LineString', coordinates: row(3) }, distanceMeters: 20_000, durationSeconds: 2000 }
	]);
	assert.equal(seen.length, 3);
	// One piece without a road is the whole path: there is no partial line.
	const broken = [...row(30), [30, 80], [31, 0]];
	assert.deepEqual((await lines({ paths: [{ id: 'long', coordinates: broken }, { id: 'ok', coordinates: row(2) }] })).lines.map((line: any) => Object.keys(line)), [['id', 'error'], ['id', 'geometry', 'distanceMeters', 'durationSeconds']]);
	// The same holds for a request of one path, and for the other code Mapbox uses.
	assert.deepEqual((await lines({ paths: [{ id: 'only', coordinates: row(2, 80) }] })).lines, [{ id: 'only', error: NO_ROUTE }]);
	assert.deepEqual((await lines({ paths: [{ id: 'only', coordinates: row(2) }] }, (async () => Response.json({ code: 'NoSegment' })) as typeof fetch)).lines, [{ id: 'only', error: NO_ROUTE }]);
});

test('a 422 from the provider is the error of its path, in the existing words and without provider text', async () => {
	const result = await lines({ paths: [{ id: 'bad', coordinates: row(2, 70) }, { id: 'good', coordinates: row(2) }] });
	assert.deepEqual(result.lines[0], { id: 'bad', error: 'Mapbox could not process these locations.' });
	assert.equal(result.lines[1].distanceMeters, 10_000);
	assert.doesNotMatch(JSON.stringify(result), /SECRET|synthetic-token/);
});

test('a rate limit, a refused credential, an outage or an incomplete reply fails the whole call as for optimize', async () => {
	const paths = [{ id: 'a', coordinates: row(2) }, { id: 'b', coordinates: row(2, 1) }];
	const failing = (reply: () => Response) => (async (url: URL, init: RequestInit) => decodeURIComponent(url.pathname).endsWith(',1') ? reply() : roads()(url, init)) as typeof fetch;
	await assert.rejects(lines({ paths }, failing(() => new Response('SECRET', { status: 429 }))), refused(429, /Try again shortly/));
	await assert.rejects(lines({ paths }, failing(() => new Response('SECRET', { status: 403 }))), refused(409));
	await assert.rejects(lines({ paths }, failing(() => new Response('SECRET', { status: 503 }))), refused(502));
	const line = { type: 'LineString', coordinates: row(2, 1) };
	for (const route of [undefined, { geometry: line }, { geometry: line, distance: 1 }, { geometry: line, distance: -1, duration: 1 }, { geometry: line, distance: 1, duration: 'x' }, { geometry: { ...line, type: 'Polygon' }, distance: 1, duration: 1 }, { geometry: { ...line, coordinates: [[0, 1]] }, distance: 1, duration: 1 }])
		await assert.rejects(lines({ paths }, failing(() => Response.json({ code: 'Ok', routes: route ? [route] : [] }))), refused(502, /incomplete route line/), JSON.stringify(route));
	const controller = new AbortController();
	let calls = 0;
	await assert.rejects(lines({ paths: Array.from({ length: 40 }, (_, index) => ({ id: `p${index}`, coordinates: row(2, index) })) }, (async () => { calls++; controller.abort(); throw new Error('aborted'); }) as typeof fetch, controller.signal), refused(499));
	assert.ok(calls <= 6);
});

test('lines has no maximum: it refuses only a reply this server has no memory left to write', async () => {
	const long = Array.from({ length: 300_000 }, (_, index) => [index / 10_000, 0]);
	const transport = (async () => Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: long }, distance: 1, duration: 1 }] })) as typeof fetch;
	const input = { vaultId: 'vault-1', paths: [{ id: 'a', coordinates: row(2) }] };
	assert.equal((await mapboxLines('owner-1', input, transport, reveal) as any).lines[0].geometry.coordinates.length, 300_000);
	await assert.rejects(mapboxLines('owner-1', input, transport, reveal, undefined, () => 0), refused(503, /enough free memory/));
});

test('the maps endpoint runs lines in its own rate bucket and answers 200 when one path fails', async () => {
	const buckets: string[] = [];
	const dependencies = {
		getCurrentUser: async () => ({ id: 'owner-1', temporary: false }) as any,
		enforceRateLimit: (async (_request: Request, bucket: string, key: string) => { buckets.push(`${bucket} ${key}`); return { allowed: true, limit: 60, remaining: 59, resetAt: new Date().toISOString() }; }) as any
	};
	const request = (body: unknown) => new Request('https://thingtime.example/api/v1/maps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const operation = (ownerId: string, input: any, signal: AbortSignal) => mapboxLines(ownerId, input, roads(), reveal, signal);
	const response = await mapRoute(request({ operation: 'lines', vaultId: 'vault-1', paths: [{ id: 'island', coordinates: row(2, 80) }, { id: 'road', coordinates: row(2) }] }), operation, dependencies);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
	const body = await response.json();
	assert.deepEqual(body.lines.map((line: any) => [line.id, line.error ?? line.distanceMeters]), [['island', NO_ROUTE], ['road', 10_000]]);
	assert.deepEqual(buckets, ['maps.lines user:owner-1']);
	// The real endpoint knows the operation: it refuses the input, not the name.
	const invalid = await mapRoute(request({ operation: 'lines', vaultId: 'vault-1', paths: [] }), mapOperation, dependencies);
	assert.equal(invalid.status, 400);
	assert.deepEqual(await invalid.json(), { ok: false, error: 'Choose at least 1 path.' });
	const limited = await mapRoute(request({ operation: 'lines', paths: [] }), mapOperation, { ...dependencies, enforceRateLimit: (async () => ({ allowed: false, limit: 60, remaining: 0, resetAt: new Date().toISOString() })) as any });
	assert.equal(limited.status, 429);
});
