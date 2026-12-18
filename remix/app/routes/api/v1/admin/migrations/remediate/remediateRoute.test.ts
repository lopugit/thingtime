import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { loader, REMEDIATE_PATH } from './_remediate';

const origin = 'https://thingtime.com';
const sign = (secret: string, timestamp: string, path = REMEDIATE_PATH) =>
	'sha256=' + createHmac('sha256', secret).update(['thingtime-scheduled-job-v1', 'GET', origin, path, timestamp].join('\n')).digest('hex');

const call = (headers: Record<string, string>, url = origin + REMEDIATE_PATH) => loader({ request: new Request(url, { headers }) }) as Promise<Response>;

// Every refusal must happen before any readiness read or migration lease.
test('controller remediation refuses every request it cannot attribute to the controller', async () => {
	const previous = process.env.THINGTIME_CI_ROUTER_SECRET;
	process.env.THINGTIME_CI_ROUTER_SECRET = 'controller-secret';
	try {
		const now = new Date().toISOString();
		const valid = { 'X-Thingtime-Schedule-Time': now, 'X-Thingtime-CI-Signature': sign('controller-secret', now) };
		assert.equal((await call({})).status, 401, 'unsigned');
		assert.equal((await call({ ...valid, 'X-Thingtime-CI-Signature': sign('wrong-secret', now) })).status, 401, 'wrong secret');
		assert.equal((await call({ ...valid, 'X-Thingtime-CI-Signature': sign('controller-secret', now, '/api/v1/lopu/recordings/run') })).status, 401, 'another job path');
		const stale = new Date(Date.now() - 5 * 60_000).toISOString();
		assert.equal((await call({ 'X-Thingtime-Schedule-Time': stale, 'X-Thingtime-CI-Signature': sign('controller-secret', stale) })).status, 401, 'stale');
		assert.equal((await call(valid, origin + REMEDIATE_PATH + '?force=1')).status, 401, 'query string');
		assert.equal((await call(valid, 'http://thingtime.com' + REMEDIATE_PATH)).status, 401, 'plain http');
		for (const header of ['cookie', 'authorization', 'x-tt-mongo-url']) {
			assert.equal((await call({ ...valid, [header]: 'x' })).status, 403, header);
		}
		process.env.THINGTIME_CI_ROUTER_SECRET = '';
		assert.equal((await call(valid)).status, 401, 'unconfigured secret');
	} finally {
		if (previous === undefined) delete process.env.THINGTIME_CI_ROUTER_SECRET;
		else process.env.THINGTIME_CI_ROUTER_SECRET = previous;
	}
});
