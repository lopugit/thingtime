import assert from 'node:assert/strict';
import test from 'node:test';
import { mapRoute } from './route';
import { mapboxBrowserConfig, mapboxOptimize, MapsError } from './mapbox';
import { SERVER_HOLD_MS, createWorkGuard } from '../../../utils/workGuard';
import { mapOperation } from '../../../routes/api/v1/maps/_maps';
import { sessionPurposeCanActAsAccount } from '../auth/credentialPurpose';

const request = (body: unknown, contentType = 'application/json') => new Request('https://thingtime.example/api/v1/maps', {
	method: 'POST', headers: { 'Content-Type': contentType }, body: typeof body === 'string' ? body : JSON.stringify(body)
});
const allowed = async () => ({ allowed: true, limit: 60, remaining: 59, resetAt: new Date().toISOString() });
const user = { id: 'owner-1', temporary: false } as any;
const dependencies = { getCurrentUser: async () => user, enforceRateLimit: allowed as any };

test('maps requires a full account before any Vault or provider work', async () => {
	let called = false;
	const operation = async () => { called = true; return { ok: true }; };
	const anonymous = await mapRoute(request({ operation: 'browser-config', vaultId: 'vault-1' }), operation, { ...dependencies, getCurrentUser: async () => null });
	assert.equal(anonymous.status, 401);
	const guest = await mapRoute(request({ operation: 'browser-config', vaultId: 'vault-1' }), operation, { ...dependencies, getCurrentUser: async () => ({ ...user, temporary: true }) });
	assert.equal(guest.status, 401);
	assert.equal(called, false);
	// The real getCurrentUser resolver excludes PAT and app-scoped token
	// purposes; route admission depends on that full-account resolver.
	for (const purpose of ['pat', 'app', 'sandbox', 'device']) assert.equal(sessionPurposeCanActAsAccount(purpose), false);
});

test('maps refuses form MIME, malformed JSON and unknown operations', async () => {
	let called = false;
	const operation = async () => { called = true; return { ok: true }; };
	const form = await mapRoute(request('operation=optimize', 'application/x-www-form-urlencoded'), operation, dependencies);
	assert.equal(form.status, 415);
	assert.equal(form.headers.get('Cache-Control'), 'private, no-store');
	assert.equal(called, false);
	const invalid = await mapRoute(request('{bad json'), mapOperation, dependencies);
	assert.equal(invalid.status, 400);
	const unknown = await mapRoute(request({ operation: 'other' }), mapOperation, dependencies);
	assert.equal(unknown.status, 400);
	assert.equal(unknown.headers.get('Cache-Control'), 'private, no-store');
});

test('maps uses owner identity for Vault lookup, rejects another owner ID and redacts errors', async () => {
	const seen: string[] = [];
	const reveal = async (owner: string, id: string) => {
		seen.push(`${owner}:${id}`);
		return id === 'owner-vault' ? 'pk.synthetic' : null;
	};
	const operation = (ownerId: string, input: any) => mapboxBrowserConfig(ownerId, input, reveal);
	const success = await mapRoute(request({ operation: 'browser-config', vaultId: 'owner-vault', ownerId: 'victim' }), operation, dependencies);
	assert.equal(success.status, 200);
	assert.deepEqual(seen, ['owner-1:owner-vault']);
	const refused = await mapRoute(request({ operation: 'browser-config', vaultId: 'victim-vault' }), operation, dependencies);
	assert.equal(refused.status, 409);
	assert.doesNotMatch(JSON.stringify(await refused.json()), /pk\.synthetic|victim-vault/);
	const sanitized = await mapRoute(request({ operation: 'browser-config' }), async () => { throw new Error('SECRET provider URL https://api.mapbox.com/?access_token=sk.secret'); }, dependencies);
	assert.equal(sanitized.status, 502);
	assert.doesNotMatch(JSON.stringify(await sanitized.json()), /SECRET|access_token|sk\.secret/);
});

test('maps operation dispatch rejects unsupported operation without provider call', async () => {
	assert.throws(() => mapOperation('owner-1', { operation: 'forbidden' }, new AbortController().signal), (error: any) => error instanceof MapsError && error.status === 400);
});

test('optimize refuses invalid constraints with a readable 400 before any provider work', async () => {
	const stops = ['a', 'b', 'c', 'd'].map((id, index) => ({ id, coordinates: [index, 0] }));
	const change = (more: object) => stops.map((stop, index) => index === 1 ? { ...stop, ...more } : stop);
	const cases: [object, RegExp][] = [
		[{ stops: stops.slice(1, 2) }, /at least 2 stops/],
		[{ stops: change({ coordinates: [181, 0] }) }, /valid coordinates/],
		[{ stops: change({ id: 'a' }) }, /unique/],
		[{ stops: change({ priority: 0 }) }, /Priority for stop b/],
		[{ stops: change({ priority: 1.5 }) }, /Priority for stop b/],
		[{ stops: change({ serviceMinutes: -1 }) }, /Service minutes for stop b/],
		[{ stops: change({ bufferMinutes: '5' }) }, /Buffer minutes for stop b/],
		[{ stops: change({ window: '09:00' }) }, /window for stop b/],
		[{ stops: change({ window: { start: '9am' } }) }, /window start for stop b/],
		[{ stops: change({ window: { end: '09:60' } }) }, /window end for stop b/],
		[{ stops: change({ window: { start: '10:00', end: '09:00' } }) }, /ends before it starts/],
		[{ stops, departAt: '24:00' }, /before 24:00/],
		[{ stops, priorityMode: 'hard' }, /prefer or strict/],
		[{ stops, costSource: 'guess' }, /road or straight/],
		[{ stops, fixedStart: 'yes' }, /true or false/],
		[{ stops, rules: {} }, /Rules must be a list/],
		[{ stops, rules: [{ before: 'a' }] }, /before and an after/],
		[{ stops, rules: [{ before: 'a', after: 'zz' }] }, /zz, which is not on this route/],
		[{ stops, rules: [{ before: 'b', after: 'c' }, { before: 'c', after: 'b' }] }, /loop: (b → c → b|c → b → c)\./],
		[{ stops, rules: [{ before: 'b', after: 'a' }] }, /a is the fixed start/],
		[{ stops, roundtrip: false, rules: [{ before: 'd', after: 'b' }] }, /d is the fixed end/],
		[{ stops: change({ priority: 1 }), priorityMode: 'strict', rules: [{ before: 'c', after: 'b' }] }, /strict priorities visit b first/]
	];
	for (const [input, message] of cases) {
		const response = await mapRoute(request({ operation: 'optimize', ...input }), mapOperation, dependencies);
		const body = await response.json();
		assert.equal(response.status, 400, JSON.stringify(input));
		assert.match(body.error, message);
	}
});

test('optimize accepts hundreds of stops in one private, uncached reply', async () => {
	const stops = Array.from({ length: 1000 }, (_, index) => ({ id: `stop-${index}-${'x'.repeat(100)}`, coordinates: [144 + (index * 37 % 1000) / 1000, -37], serviceMinutes: 5 }));
	const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', stops }), mapOperation, dependencies);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
	const body = await response.json();
	assert.equal(new Set(body.orderedStopIds).size, 1000);
	assert.equal(body.schedule.length, 1000);
	assert.equal(body.solver, 'thingtime-route-order');
});

test('optimize answers 503 when the work guard trips while pricing or first placing stops', async () => {
	const apart = Array.from({ length: 60 }, (_, index) => ({ id: `s${index}`, coordinates: [index, 0] }));
	const together = apart.map(stop => ({ ...stop, coordinates: [144, -37] }));
	for (const stops of [apart, together]) {
		let clock = 0;
		const held = createWorkGuard({ holdMs: SERVER_HOLD_MS, now: () => clock += SERVER_HOLD_MS + 1 });
		const full = createWorkGuard({ holdMs: SERVER_HOLD_MS, freeBytes: () => 0 });
		for (const [guard, message] of [[held, /in time/], [full, /free memory/]] as const) {
			const response = await mapRoute(request({ operation: 'optimize', costSource: 'straight', stops }), (ownerId, input, signal) => mapboxOptimize(ownerId, input, fetch, undefined, signal, guard), dependencies);
			assert.equal(response.status, 503);
			assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
			const body = await response.json();
			assert.deepEqual(Object.keys(body), ['ok', 'error']);
			assert.equal(body.ok, false);
			assert.match(body.error, message);
		}
	}
});
