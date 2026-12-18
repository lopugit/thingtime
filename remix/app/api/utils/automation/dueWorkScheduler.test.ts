import assert from 'node:assert/strict';
import test from 'node:test';
import { signedJobValid } from './scheduledDispatch';
import { DUE_WORK_PATH } from '../../../routes/api/v1/automation/due-work/_due-work';
import { WAKE_PATH, signWake } from './dueWorkCore';
// The Cloudflare scheduler Worker is plain JavaScript; both sides must agree
// on every signed byte, so test them against each other rather than a copy.
import * as scheduler from '../../../../../cloudflare/scheduler/src/index.js';

const origin = 'https://thingtime.example';
const secret = 'synthetic-scheduler-secret';

test('Thingtime accepts the scheduler’s signed due-work call and the scheduler accepts Thingtime’s wake-up', async () => {
	assert.equal(scheduler.DUE_WORK_PATH, DUE_WORK_PATH);
	assert.equal(scheduler.WAKE_PATH, WAKE_PATH);
	const now = new Date();
	const timestamp = now.toISOString();
	const request = new Request(origin + DUE_WORK_PATH, {
		headers: { 'X-Thingtime-Schedule-Time': timestamp, 'X-Thingtime-CI-Signature': await scheduler.signJob(secret, origin, DUE_WORK_PATH, timestamp) }
	});
	assert.equal(signedJobValid(request, DUE_WORK_PATH, now, secret), true);
	assert.equal(signedJobValid(request, DUE_WORK_PATH, now, 'other-secret'), false);

	const at = new Date(now.getTime() + 3_600_000).toISOString();
	const signature = signWake(secret, origin, timestamp, at);
	assert.equal(await scheduler.verifyWake({ secret, origin, timestamp, at, signature, now: now.getTime() }), true);
	assert.equal(await scheduler.verifyWake({ secret, origin: 'https://preview.example', timestamp, at, signature, now: now.getTime() }), false, 'origin-bound');
});
