import assert from 'node:assert/strict';
import test from 'node:test';
import { nextPushRetry, drainPushRetries, PUSH_RETRY_DELAYS_MS, type PushRetryDependencies } from '../notifications/pushRetry';
import { createDetailedPushSender, RETRYABLE_APNS_REASONS } from '../notifications/apns';
import { isRetryableEmailError, nextEmailAttemptAt, EMAIL_RETRY_DELAYS_MS } from '../email/service';
import { nextScheduledJobSlot } from './jobSchedules';
import { DUE_WORK_SCHEDULED_JOBS, runDueScheduledJobs, nextScheduledJobDueAt, type ScheduledJobsDependencies } from './scheduledJobsDue';
import { SCHEDULED_HTTP_JOBS, defaultPolicy } from './scheduledJobs';

const envelope = { recipientId: 'owner', notificationId: 'n-1', type: 'comment', actor: { id: 'a', displayName: 'A' }, preview: 'hi' } as never;

test('push: only registrations Apple asked to retry (or whose answer was lost) are retried', async () => {
	const devices = ['ok', 'busy', 'gone', 'lost', 'refused'].map((id) => ({ id, platform: 'ios' as const })) as never[];
	const send = createDetailedPushSender({
		token: () => 'token',
		devices: async () => devices,
		send: async (_token: string, device: { id: string }) => {
			if (device.id === 'ok') return { status: 200, reason: null };
			if (device.id === 'busy') return { status: 429, reason: 'TooManyRequests' };
			if (device.id === 'gone') return { status: 410, reason: 'Unregistered' };
			if (device.id === 'lost') throw new Error('socket hang up');
			return { status: 400, reason: 'BadTopic' };
		},
		remove: async () => {}
	} as never);
	const { report, retryDeviceIds } = await send(envelope);
	assert.deepEqual(retryDeviceIds.sort(), ['busy', 'lost']);
	assert.equal(report.status, 'partial');
	assert.equal('retryDeviceIds' in report, false, 'registration ids never reach the report');
	// A retry is limited to the named registrations.
	const only = await send({ ...(envelope as object), deviceIds: ['ok'] } as never);
	assert.equal(only.report.attempted, 1);
	assert.ok(RETRYABLE_APNS_REASONS.has('ServiceUnavailable') && !RETRYABLE_APNS_REASONS.has('BadDeviceToken'));
});

test('push: retries back off 1, 5, 30, 120 minutes and then give up', () => {
	assert.deepEqual(PUSH_RETRY_DELAYS_MS.map((ms) => ms / 60_000), [1, 5, 30, 120]);
	assert.deepEqual(nextPushRetry(1, 0, 0), { done: true, abandoned: false });
	const waits = [1, 2, 3, 4].map((attempt) => (nextPushRetry(attempt, 1, 0) as { nextRunAt: Date }).nextRunAt.getTime() / 60_000);
	assert.deepEqual(waits, [1, 5, 30, 120]);
	assert.deepEqual(nextPushRetry(5, 1, 0), { done: true, abandoned: true });
});

test('push: the drain re-checks preferences and read state, delivers, reschedules and gives up by attempts', async () => {
	const rows = [
		{ shareId: 'muted', ownerId: 'u1', crystal: { attempts: 1, deviceIds: ['d'], envelope: { ...(envelope as object), type: 'reaction' } } },
		{ shareId: 'delivers', ownerId: 'u2', crystal: { attempts: 1, deviceIds: ['d'], envelope } },
		{ shareId: 'still-busy', ownerId: 'u3', crystal: { attempts: 2, deviceIds: ['d'], envelope } },
		{ shareId: 'last-try', ownerId: 'u4', crystal: { attempts: 4, deviceIds: ['d'], envelope } },
		{ shareId: 'malformed', ownerId: 'u5', crystal: { attempts: 1, deviceIds: [], envelope } }
	] as never[];
	const finished: string[] = [], rescheduled: Array<[string, number]> = [];
	const deps: PushRetryDependencies = {
		claim: async () => rows.shift() ?? null,
		stillWanted: async (row) => row.crystal.envelope.type !== 'reaction',
		send: async (sent) => sent.recipientId === 'u2'
			? { report: { status: 'accepted', attempted: 1, accepted: 1, rejected: 0, ios: 1, watchos: 0, reasons: [] }, retryDeviceIds: [] }
			: { report: { status: 'failed', attempted: 1, accepted: 0, rejected: 1, ios: 0, watchos: 0, reasons: ['ServiceUnavailable'] }, retryDeviceIds: ['d'] },
		reschedule: async (row, _ids, at) => { rescheduled.push([row.shareId, at.getTime()]); },
		finish: async (row) => { finished.push(row.shareId); },
		now: () => 0
	};
	assert.deepEqual(await drainPushRetries({ deadlineAt: 1 }, deps), { delivered: 1, retrying: 1, abandoned: 2, muted: 1, failed: 0 });
	assert.deepEqual(finished, ['muted', 'delivers', 'last-try', 'malformed'], 'a row naming no registration never sends to every device');
	assert.deepEqual(rescheduled, [['still-busy', 30 * 60_000]]);
});

test('email: only an answer the provider actually gave is retried', () => {
	const aws = (name: string, status: number) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
	assert.equal(isRetryableEmailError(aws('ThrottlingException', 400)), true);
	assert.equal(isRetryableEmailError(aws('ServiceUnavailable', 503)), true);
	assert.equal(isRetryableEmailError(aws('Anything', 429)), true);
	assert.equal(isRetryableEmailError(aws('MessageRejected', 400)), false, 'a rejected message is final');
	assert.equal(isRetryableEmailError(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), false, 'no answer: it may have been accepted');
	assert.equal(isRetryableEmailError(null), false);
	assert.deepEqual(EMAIL_RETRY_DELAYS_MS.map((ms) => ms / 60_000), [1, 5, 30, 120]);
	assert.equal(nextEmailAttemptAt(1, 0)?.getTime(), 60_000);
	assert.equal(nextEmailAttemptAt(5, 0), null);
});

test('scheduled jobs: the next slot mirrors the switch, the saved hour, the weekday and the day claim', () => {
	const daily = SCHEDULED_HTTP_JOBS.find((job) => job.id === 'invites-expire')!;
	const weekly = SCHEDULED_HTTP_JOBS.find((job) => job.id === 'email-weekly-summary')!;
	const at = (iso: string) => new Date(iso);
	const policy = { ...defaultPolicy(daily), hour: 5 };
	assert.equal(nextScheduledJobSlot(daily, policy, null, false, at('2026-12-13T10:00:00Z')), null, 'switch off');
	assert.equal(nextScheduledJobSlot(daily, { ...policy, enabled: false }, null, true, at('2026-12-13T10:00:00Z')), null, 'schedule off');
	assert.equal(nextScheduledJobSlot(daily, policy, null, true, at('2026-12-13T03:00:00Z'))?.toISOString(), '2026-12-13T05:00:00.000Z');
	assert.equal(nextScheduledJobSlot(daily, policy, '2026-12-12', true, at('2026-12-13T10:00:00Z'))?.toISOString(), '2026-12-13T10:00:00.000Z', 'missed slot is due now');
	assert.equal(nextScheduledJobSlot(daily, policy, '2026-12-13', true, at('2026-12-13T10:00:00Z'))?.toISOString(), '2026-12-14T05:00:00.000Z', 'claimed today: tomorrow');
	// 2026-12-13 is a Sunday.
	const sunday = defaultPolicy(weekly);
	assert.equal(nextScheduledJobSlot(weekly, sunday, null, true, at('2026-12-14T22:00:00Z'))?.toISOString(), '2026-12-20T21:00:00.000Z');
	assert.equal(nextScheduledJobSlot(weekly, sunday, '2026-12-13', true, at('2026-12-13T22:00:00Z'))?.toISOString(), '2026-12-20T21:00:00.000Z');
	assert.equal(nextScheduledJobSlot(weekly, sunday, null, true, at('2026-12-13T22:00:00Z'))?.toISOString(), '2026-12-13T22:00:00.000Z');
});

test('scheduled jobs: due jobs are claimed and run in order; claims refused or failed runs never repeat', async () => {
	assert.equal(DUE_WORK_SCHEDULED_JOBS.some((job) => job.id === 'recordings-run'), false, 'the due-work pass never runs itself');
	assert.equal(DUE_WORK_SCHEDULED_JOBS.length, SCHEDULED_HTTP_JOBS.length - 1);
	const ran: string[] = [];
	let clock = Date.parse('2026-12-13T10:00:00Z');
	const deps: ScheduledJobsDependencies = {
		jobs: DUE_WORK_SCHEDULED_JOBS,
		switches: async () => ({}),
		slots: async (jobs, _switches, now) => jobs.map((job) => ({ job, at: job.id === 'peers-sync' ? new Date(now.getTime() + 3_600_000) : now })),
		claim: async (job) => job.id !== 'models-sync',
		run: async (job) => { ran.push(job.id); clock += 1_000; if (job.id === 'moderation-sweep') throw new Error('provider'); return { ok: job.id !== 'backups-run' }; },
		now: () => clock
	};
	assert.deepEqual(await runDueScheduledJobs({ deadlineAt: clock + 60_000 }, deps), { completed: 4, failed: 2 });
	assert.deepEqual(ran, ['invites-expire', 'attachments-cleanup', 'moderation-sweep', 'email-weekly-summary', 'backups-run', 'observations-cleanup']);
	// The deadline stops before the next claim.
	ran.length = 0;
	assert.deepEqual(await runDueScheduledJobs({ deadlineAt: clock + 1_500 }, deps), { completed: 2, failed: 0 });
	assert.deepEqual(ran, ['invites-expire', 'attachments-cleanup']);
	assert.equal((await nextScheduledJobDueAt(deps))?.getTime(), clock);
});

// Escapes every regular-expression metacharacter, backslash included.
const escapeRegExp = (value: string) => value.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');

test('scheduled jobs: each in-process job loads the same route module the API serves for its path', async () => {
	const { readFile } = await import('node:fs/promises');
	const routes = await readFile(new URL('../../../../server/routes/api/[...].ts', import.meta.url), 'utf8');
	const due = await readFile(new URL('./scheduledJobsDue.ts', import.meta.url), 'utf8');
	for (const job of DUE_WORK_SCHEDULED_JOBS) {
		const key = job.path.replace(/^\/api\//, '');
		const served = routes.match(new RegExp(`'${escapeRegExp(key)}': \\(\\) => import\\('\\.\\./\\.\\./\\.\\./app/routes/([^']+)'\\)`))?.[1];
		const loaded = due.match(new RegExp(`'${escapeRegExp(job.id)}': \\(\\) => import\\('\\.\\./\\.\\./\\.\\./routes/([^']+)'\\)`))?.[1];
		assert.ok(served, `${job.path} is in the API import map`);
		assert.equal(loaded, served, `${job.id} loads ${served}`);
	}
});
