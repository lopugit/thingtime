import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createDueWorkHandlers, DUE_WORK_PATH } from './_due-work';
import type { DueWorkRunResult } from '~/api/utils/automation/dueWorkEngine';

const origin = 'https://thingtime.example';
const secret = 'synthetic-scheduler-secret';
const sign = (timestamp: string, path = DUE_WORK_PATH, key = secret) =>
	'sha256=' + createHmac('sha256', key).update(['thingtime-scheduled-job-v1', 'GET', origin, path, timestamp].join('\n')).digest('hex');

const harness = (options: { admin?: boolean; sameOrigin?: boolean; nextDueAt?: Date | null } = {}) => {
	const calls: { run: unknown[]; recorded: (Date | null)[]; armed: Date[] } = { run: [], recorded: [], armed: [] };
	const result = (trigger: DueWorkRunResult['trigger']): DueWorkRunResult => ({
		trigger,
		ran: { 'storage-recovery': { completed: 1 } },
		failed: ['recording-jobs'],
		skipped: [],
		nextDueAt: options.nextDueAt === undefined ? new Date('2026-12-13T09:15:00.000Z') : options.nextDueAt
	});
	const handlers = createDueWorkHandlers({
		run: async (input) => { calls.run.push(input); return result(input.trigger); },
		recordArmed: async (at) => { calls.recorded.push(at); },
		arm: async (at) => { calls.armed.push(at); },
		secret: () => secret,
		isAdmin: async () => options.admin ?? true,
		sameOrigin: () => options.sameOrigin ?? true
	});
	return { ...handlers, calls };
};

const get = (headers: Record<string, string>, url = origin + DUE_WORK_PATH) => new Request(url, { headers });

test('the scheduler GET needs a fresh signature over this exact path and nothing runs otherwise', async () => {
	const h = harness();
	const now = new Date().toISOString();
	const stale = new Date(Date.now() - 5 * 60_000).toISOString();
	for (const [label, request] of [
		['unsigned', get({})],
		['wrong secret', get({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': sign(now, DUE_WORK_PATH, 'other') })],
		['another job path', get({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': sign(now, '/api/v1/lopu/recordings/run') })],
		['stale', get({ 'x-thingtime-schedule-time': stale, 'x-thingtime-ci-signature': sign(stale) })],
		['query string', get({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': sign(now) }, origin + DUE_WORK_PATH + '?all=1')]
	] as const) {
		const response = await h.loader({ request });
		assert.equal(response.status, 401, label);
	}
	for (const header of ['cookie', 'authorization', 'x-tt-mongo-url']) {
		const response = await h.loader({ request: get({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': sign(now), [header]: 'x' }) });
		assert.equal(response.status, 403, header);
	}
	assert.deepEqual(h.calls.run, []);
});

test('a signed wake-up runs due work, remembers the armed time and returns counts only', async () => {
	const h = harness();
	const now = new Date().toISOString();
	const response = await h.loader({ request: get({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': sign(now) }) });
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('cache-control'), 'private, no-store');
	assert.deepEqual(await response.json(), {
		ok: true, trigger: 'alarm', nextDueAt: '2026-12-13T09:15:00.000Z',
		ran: { 'storage-recovery': { completed: 1 } }, failed: ['recording-jobs'], skipped: []
	});
	assert.deepEqual(h.calls.run, [{ trigger: 'alarm' }]);
	assert.deepEqual(h.calls.recorded, [new Date('2026-12-13T09:15:00.000Z')]);
	const sweep = await h.loader({ request: get({ 'x-thingtime-schedule-time': now, 'x-thingtime-ci-signature': sign(now), 'x-thingtime-due-work': 'sweep' }) });
	assert.equal((await sweep.json()).trigger, 'sweep');
});

test('Run now is a same-origin administrator sweep that arms the next wake-up itself', async () => {
	const post = () => new Request(origin + DUE_WORK_PATH, { method: 'POST' });
	assert.equal((await harness({ sameOrigin: false }).action({ request: post() })).status, 403);
	const notAdmin = harness({ admin: false });
	assert.equal((await notAdmin.action({ request: post() })).status, 403);
	assert.deepEqual(notAdmin.calls.run, []);
	const h = harness();
	const response = await h.action({ request: post() });
	assert.equal(response.status, 200);
	assert.deepEqual(h.calls.run, [{ trigger: 'manual', sweep: true }]);
	assert.deepEqual(h.calls.armed, [new Date('2026-12-13T09:15:00.000Z')]);
	const idle = harness({ nextDueAt: null });
	await idle.action({ request: post() });
	assert.deepEqual(idle.calls.armed, [], 'nothing due: no wake-up');
});
