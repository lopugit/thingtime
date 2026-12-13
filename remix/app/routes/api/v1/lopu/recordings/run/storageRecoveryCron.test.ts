import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import type * as RecordingAutomationHandlers from './_run';

// The legacy scheduler/admin route is now one more trigger of the due-work
// engine. These tests pin its authorization gates and the legacy response
// shape; the engine's ordering and isolation are covered in dueWorkEngine.test.ts.
const runs: unknown[] = [];
let failed: string[] = [];
mock.module('~/api/utils/automation/dueWork', {
	namedExports: {
		runDueWork: async (input: unknown) => {
			runs.push(input);
			return {
				trigger: 'manual',
				ran: { 'storage-recovery': { ready: 1, pending: 0 }, 'lopu-reminders': { sent: 0 }, ...(failed.includes('recording-jobs') ? {} : { 'recording-jobs': { processed: 1 } }) },
				failed,
				skipped: ['recording-handoffs'],
				nextDueAt: new Date('2026-12-13T09:15:00.000Z')
			};
		}
	}
});
mock.module('~/api/utils/auth/requireAdmin', { namedExports: { requireAdmin: async () => ({ error: { status: 403, message: 'Forbidden' } }) } });
mock.module('~/api/utils/attachments/attachmentResponses', { namedExports: { isSameOriginAttachmentRequest: () => false } });
mock.module('~/api/utils/mongodb/endpoint', { namedExports: { runWithMongoEndpoint: (_selection: unknown, run: () => unknown) => run() } });
let loader: typeof RecordingAutomationHandlers.loader;
let action: typeof RecordingAutomationHandlers.action;
before(async () => { ({ loader, action } = await import('./_run.tsx')); });
const previous = process.env.CRON_SECRET;
process.env.CRON_SECRET = 'synthetic-cron-secret';
after(() => { if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous; });
const request = (authorization?: string, method = 'GET') => new Request('https://thingtime.example/api/v1/lopu/recordings/run', { method, headers: authorization ? { authorization } : {} });

test('legacy run route preserves exact cron-secret and admin/origin authorization gates', async () => {
	for (const header of [undefined, 'synthetic-cron-secret', 'Bearer synthetic-cron-secret-extra']) {
		assert.equal((await loader({ request: request(header) })).status, 401);
	}
	assert.equal((await action({ request: request(undefined, 'POST') })).status, 403);
	assert.deepEqual(runs, []);
});

test('the route runs one full due-work sweep and keeps its legacy count keys', async () => {
	runs.length = 0; failed = [];
	const response = await loader({ request: request('Bearer synthetic-cron-secret') });
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('cache-control'), 'private, no-store');
	const body = await response.json();
	assert.deepEqual(runs, [{ trigger: 'manual', sweep: true }]);
	assert.deepEqual(body.storageRecovery, { ready: 1, pending: 0 });
	assert.deepEqual(body.scheduledReminders, { sent: 0 });
	assert.deepEqual(body.recordings, { processed: 1 });
	assert.deepEqual(body.dueWork, { failed: [], skipped: ['recording-handoffs'], nextDueAt: '2026-12-13T09:15:00.000Z' });
});

test('a provider failure is reported as unavailable instead of failing storage repair or the response', async () => {
	runs.length = 0; failed = ['recording-jobs'];
	const response = await loader({ request: request('Bearer synthetic-cron-secret') });
	assert.equal(response.status, 200);
	const body = await response.json();
	assert.deepEqual(body.recordings, { unavailable: true });
	assert.deepEqual(body.storageRecovery, { ready: 1, pending: 0 });
});
