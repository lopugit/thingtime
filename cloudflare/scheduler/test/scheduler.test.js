import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';

import worker, { DUE_WORK_PATH, DueWorkAlarm, MIN_GAP_MS, WAKE_PATH, callDueWork, signJob, signWake, verifyWake } from '../src/index.js';

const ORIGIN = 'https://thingtime.example';
const SECRET = 'synthetic-scheduler-secret';
const env = (extra = {}) => ({ ORIGIN, THINGTIME_CI_ROUTER_SECRET: SECRET, SCHEDULER_VERSION: '1.0.0', ...extra });

// Independent derivations with Node's crypto: the Worker must produce exactly
// what Thingtime verifies, and accept exactly what Thingtime signs.
const nodeJob = (timestamp, path = DUE_WORK_PATH) =>
	'sha256=' + createHmac('sha256', SECRET).update(['thingtime-scheduled-job-v1', 'GET', ORIGIN, path, timestamp].join('\n')).digest('hex');
const nodeWake = (timestamp, at, secret = SECRET) =>
	'sha256=' + createHmac('sha256', secret).update(['thingtime-wakeup-v1', 'POST', ORIGIN, WAKE_PATH, timestamp, at].join('\n')).digest('hex');

const storage = (alarm = null) => {
	const values = new Map();
	const state = { alarm, sets: [] };
	return {
		state,
		storage: {
			get: async (key) => values.get(key),
			put: async (key, value) => { values.set(key, value); },
			getAlarm: async () => state.alarm,
			setAlarm: async (at) => { state.alarm = at; state.sets.push(at); }
		}
	};
};

const withFetch = async (handler, run) => {
	const original = globalThis.fetch;
	const calls = [];
	globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return handler(url, init); };
	try { return await run(calls); } finally { globalThis.fetch = original; }
};

test('signatures match an independent HMAC derivation in both directions', async () => {
	const timestamp = '2026-12-13T09:00:00.000Z';
	const at = '2026-12-13T10:00:00.000Z';
	assert.equal(await signJob(SECRET, ORIGIN, DUE_WORK_PATH, timestamp), nodeJob(timestamp));
	assert.equal(await signWake(SECRET, ORIGIN, timestamp, at), nodeWake(timestamp, at));
	const now = Date.parse(timestamp);
	assert.equal(await verifyWake({ secret: SECRET, origin: ORIGIN, timestamp, at, signature: nodeWake(timestamp, at), now }), true);
	assert.equal(await verifyWake({ secret: SECRET, origin: ORIGIN, timestamp, at: '2026-12-13T09:30:00.000Z', signature: nodeWake(timestamp, at), now }), false, 'the time is signed');
	assert.equal(await verifyWake({ secret: SECRET, origin: ORIGIN, timestamp, at, signature: nodeWake(timestamp, at, 'other'), now }), false);
	assert.equal(await verifyWake({ secret: SECRET, origin: ORIGIN, timestamp, at, signature: nodeJob(timestamp), now }), false, 'a job signature is not a wake signature');
	assert.equal(await verifyWake({ secret: SECRET, origin: ORIGIN, timestamp, at, signature: nodeWake(timestamp, at), now: now + 61_000 }), false, 'stale');
});

test('the wake endpoint arms the alarm only for a fresh signed request', async () => {
	const armed = [];
	const binding = {
		idFromName: (name) => name,
		get: () => ({ fetch: async (url, init) => { armed.push(JSON.parse(init.body).at); return Response.json({ ok: true, alarmAt: JSON.parse(init.body).at }); } })
	};
	const now = new Date().toISOString();
	const at = new Date(Date.now() + 3_600_000).toISOString();
	const wake = (headers, body = JSON.stringify({ at }), method = 'POST', path = WAKE_PATH) =>
		worker.fetch(new Request(ORIGIN + path, { method, headers, ...(method === 'POST' ? { body } : {}) }), env({ DUE_WORK: binding }));
	const signed = { 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': nodeWake(now, at) };
	assert.equal((await wake({})).status, 401);
	assert.equal((await wake({ ...signed, 'x-thingtime-ci-signature': nodeWake(now, at, 'other') })).status, 401);
	assert.equal((await wake(signed, JSON.stringify({ at: new Date().toISOString() }))).status, 401, 'a different time than signed');
	assert.equal((await wake(signed, 'x'.repeat(2048))).status, 401, 'oversized body');
	assert.equal((await wake(signed, undefined, 'GET')).status, 405);
	assert.equal((await wake(signed, undefined, 'GET', '/__scheduler/other')).status, 404);
	const unconfigured = await worker.fetch(new Request(ORIGIN + WAKE_PATH, { method: 'POST', headers: signed, body: JSON.stringify({ at }) }), env({ THINGTIME_CI_ROUTER_SECRET: '', DUE_WORK: binding }));
	assert.equal(unconfigured.status, 503);
	assert.deepEqual(armed, []);
	const response = await wake(signed);
	assert.equal(response.status, 202);
	assert.deepEqual(armed, [Date.parse(at)]);
	const far = new Date(Date.now() + 500 * 24 * 3_600_000).toISOString();
	assert.equal((await wake({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': nodeWake(now, far) }, JSON.stringify({ at: far }))).status, 400);
	const health = await (await worker.fetch(new Request(ORIGIN + '/__scheduler/health'), env())).json();
	assert.deepEqual(health, { ok: true, service: 'thingtime-scheduler', version: '1.0.0', configured: true });
});

test('arming only ever moves the wake-up earlier and never inside the minimum gap after a run', async () => {
	const s = storage();
	const alarm = new DueWorkAlarm({ storage: s.storage }, env());
	let clock = 1_000_000;
	alarm.now = () => clock;
	assert.equal(await alarm.arm(clock + 600_000), clock + 600_000);
	assert.equal(await alarm.arm(clock + 900_000), clock + 600_000, 'a later request keeps the earlier alarm');
	assert.equal(await alarm.arm(clock + 60_000), clock + 60_000);
	assert.equal(await alarm.arm(clock - 5_000), clock, 'overdue work fires now');
	await s.storage.put('lastRunAt', clock);
	s.state.alarm = null;
	assert.equal(await alarm.arm(clock), clock + MIN_GAP_MS, 'a burst after a run waits for the gap');
});

test('an alarm calls Thingtime with a signed GET and re-arms from its answer; a failure throws for retry', async () => {
	const s = storage();
	const alarm = new DueWorkAlarm({ storage: s.storage }, env());
	const clock = Date.parse('2026-12-13T09:00:00.000Z');
	alarm.now = () => clock;
	await withFetch(async () => Response.json({ ok: true, trigger: 'alarm', nextDueAt: '2026-12-13T09:15:00.000Z', ran: { 'lopu-reminders': { sent: 1 } }, failed: [], skipped: [] }), async (calls) => {
		await alarm.alarm();
		assert.equal(calls.length, 1);
		assert.equal(calls[0].url, ORIGIN + DUE_WORK_PATH);
		assert.equal(calls[0].init.method, 'GET');
		assert.equal(calls[0].init.redirect, 'manual');
		const headers = calls[0].init.headers;
		assert.equal(headers['x-thingtime-ci-signature'], nodeJob(headers['x-thingtime-schedule-time']));
		assert.equal(headers['x-thingtime-due-work'], undefined);
	});
	assert.equal(s.state.alarm, Date.parse('2026-12-13T09:15:00.000Z'));
	assert.deepEqual(await s.storage.get('lastRun'), { trigger: 'alarm', at: '2026-12-13T09:00:00.000Z', ran: 1, failed: 0, nextDueAt: Date.parse('2026-12-13T09:15:00.000Z') });

	const failing = storage();
	const broken = new DueWorkAlarm({ storage: failing.storage }, env());
	await withFetch(async () => new Response('busy', { status: 503 }), async () => {
		await assert.rejects(broken.alarm(), /HTTP 503/);
	});
	assert.deepEqual(failing.state.sets, [], 'nothing armed from a failed run');
	await withFetch(async () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example' } }), async () => {
		await assert.rejects(broken.alarm(), /HTTP 302/, 'redirects are refused, never followed');
	});
});

test('the hourly cron sweeps through the Durable Object, and an unconfigured scheduler does nothing', async () => {
	const paths = [];
	const binding = { idFromName: (name) => name, get: () => ({ fetch: async (url) => { paths.push(new URL(url).pathname); return Response.json({ ok: true }); } }) };
	const waits = [];
	await worker.scheduled({}, env({ DUE_WORK: binding }), { waitUntil: (promise) => waits.push(promise) });
	await Promise.all(waits);
	assert.deepEqual(paths, ['/sweep']);
	await worker.scheduled({}, env({ DUE_WORK: binding, THINGTIME_CI_ROUTER_SECRET: '' }), { waitUntil: (promise) => waits.push(promise) });
	assert.deepEqual(paths, ['/sweep']);

	const s = storage();
	const alarm = new DueWorkAlarm({ storage: s.storage }, env());
	await withFetch(async () => Response.json({ ok: true, trigger: 'sweep', nextDueAt: null, ran: {}, failed: [], skipped: [] }), async (calls) => {
		const response = await alarm.fetch(new Request('https://scheduler.internal/sweep', { method: 'POST' }));
		assert.equal(response.status, 200);
		assert.equal(calls[0].init.headers['x-thingtime-due-work'], 'sweep');
	});
	assert.equal(s.state.alarm, null, 'nothing due: no alarm');
});

test('callDueWork refuses to run without a secret', async () => {
	await assert.rejects(callDueWork(env({ THINGTIME_CI_ROUTER_SECRET: ' ' }), 'alarm'), /not set/);
});
