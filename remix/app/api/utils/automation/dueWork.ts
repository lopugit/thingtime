import { waitUntil } from '@vercel/functions';
import { getSettingsCollection } from '../mongodb/collections';
import { withGatewayWork } from '../deployment/environmentGateway';
import { getDeploymentDataEnvironment } from '../deployment/dataEnvironment';
import { runWithMongoEndpoint } from '../mongodb/endpoint';
import { readAutomationSwitches } from './automationSwitchesStore';
import { DUE_WORK_KINDS, WAKE_PATH, signWake, type DueWorkKindId, type DueWorkKindPolicy } from './dueWorkCore';
import { createDueWorkEngine, type DueWorkHint, type DueWorkHintStore, type DueWorkKindRunner } from './dueWorkEngine';
import { installDueWorkHandler } from './dueWorkSignals';

// Production wiring for the due-work engine (see dueWorkCore.ts for the model).
//
// The wake hint is one `settings` singleton: { key, nextDueAt?, revision,
// stalls, armedAt? }. It is a cache of "when should anything run next", never
// the source of truth: every full run recomputes it from the work rows, and the
// hourly sweep repairs anything a lost write never announced. An absent field
// means nothing is due; an absent document means "unknown", which is due now.
export const DUE_WORK_HINT_KEY = 'due-work-wake';

const validDate = (value: unknown): value is Date => value instanceof Date && Number.isFinite(value.getTime());
const duplicate = (error: unknown) => (error as { code?: number } | null)?.code === 11000;

const hintStore: DueWorkHintStore = {
	read: async (): Promise<DueWorkHint> => {
		const row = await (await getSettingsCollection()).findOne({ key: DUE_WORK_HINT_KEY }, { projection: { _id: 0, nextDueAt: 1, revision: 1, stalls: 1 } });
		if (!row) return { nextDueAt: new Date(0), revision: 0, stalls: 0 };
		return {
			nextDueAt: validDate(row.nextDueAt) ? row.nextDueAt : null,
			revision: Number.isSafeInteger(row.revision) ? row.revision : 0,
			stalls: Number.isSafeInteger(row.stalls) && row.stalls >= 0 ? row.stalls : 0
		};
	},
	lower: async (at: Date) => {
		try {
			const result = await (await getSettingsCollection()).updateOne(
				{ key: DUE_WORK_HINT_KEY, $or: [{ nextDueAt: { $exists: false } }, { nextDueAt: { $gt: at } }] },
				{ $set: { nextDueAt: at, updatedAt: new Date() }, $inc: { revision: 1 } },
				{ upsert: true }
			);
			return result.modifiedCount + result.upsertedCount > 0;
		} catch (error) {
			// The unique key means the row exists with an earlier time: nothing to lower.
			if (duplicate(error)) return false;
			throw error;
		}
	},
	replace: async (revision: number, value: { nextDueAt: Date | null; stalls: number }) => {
		const settings = await getSettingsCollection();
		const update = value.nextDueAt
			? { $set: { nextDueAt: value.nextDueAt, stalls: value.stalls, updatedAt: new Date() }, $inc: { revision: 1 } }
			: { $set: { stalls: value.stalls, updatedAt: new Date() }, $unset: { nextDueAt: '' }, $inc: { revision: 1 } };
		const filter = revision === 0
			? { key: DUE_WORK_HINT_KEY, $or: [{ revision: 0 }, { revision: { $exists: false } }] }
			: { key: DUE_WORK_HINT_KEY, revision };
		try {
			const result = await settings.updateOne(filter, update, { upsert: revision === 0 });
			if (result.matchedCount + result.upsertedCount > 0) return;
		} catch (error) {
			if (!duplicate(error)) throw error;
		}
		// A writer lowered the hint while this run worked: keep the earlier time.
		if (value.nextDueAt) await hintStore.lower(value.nextDueAt);
	}
};

// Only the production data authority asks the production scheduler for
// wake-ups. Previews, local development and forks run due work on events and
// on their own traffic; they never wake production.
export const wakeTarget = (env: Record<string, string | undefined> = process.env) => {
	const data = getDeploymentDataEnvironment(env);
	const secret = env.THINGTIME_CI_ROUTER_SECRET?.trim();
	if (!secret || data?.kind !== 'production' || !data.authorityOrigin) return null;
	return { origin: data.authorityOrigin, secret };
};

const arm = async (at: Date) => {
	const target = wakeTarget();
	if (!target) return;
	const settings = await getSettingsCollection();
	const now = new Date();
	// One request per new earliest time: skip when an earlier, still-pending
	// wake-up is already armed.
	let claimed = false;
	try {
		const result = await settings.updateOne(
			{ key: DUE_WORK_HINT_KEY, $or: [{ armedAt: { $exists: false } }, { armedAt: { $lte: now } }, { armedAt: { $gt: at } }] },
			{ $set: { armedAt: at } },
			{ upsert: true }
		);
		claimed = result.modifiedCount + result.upsertedCount > 0;
	} catch (error) {
		if (!duplicate(error)) return;
	}
	if (!claimed) return;
	const timestamp = now.toISOString();
	const atText = at.toISOString();
	try {
		const response = await fetch(target.origin + WAKE_PATH, {
			method: 'POST',
			redirect: 'error',
			signal: AbortSignal.timeout(5_000),
			headers: {
				'content-type': 'application/json',
				'x-thingtime-schedule-time': timestamp,
				'x-thingtime-ci-signature': signWake(target.secret, target.origin, timestamp, atText)
			},
			body: JSON.stringify({ at: atText })
		});
		await response.body?.cancel();
		if (!response.ok) throw new Error('wake-up refused');
	} catch {
		// Let a later announcement try again; the hourly sweep re-arms regardless.
		await settings.updateOne({ key: DUE_WORK_HINT_KEY, armedAt: at }, { $unset: { armedAt: '' } }).catch(() => undefined);
	}
};

/** The scheduler arms itself from a wake-up response; remember what it holds. */
export const recordSchedulerArmed = async (at: Date | null) => {
	const settings = await getSettingsCollection();
	await settings.updateOne({ key: DUE_WORK_HINT_KEY }, at ? { $set: { armedAt: at } } : { $unset: { armedAt: '' } }).catch(() => undefined);
};

const policy = (id: DueWorkKindId): DueWorkKindPolicy => DUE_WORK_KINDS.find((kind) => kind.id === id)!;

const kinds: DueWorkKindRunner[] = [
	{
		policy: policy('required-migrations'),
		nextDueAt: async () => null,
		drain: async () => {
			const required = await import('../migrations/requiredMigrations');
			// The cached readiness answer gates the heavy pass: a sweep on a ready
			// system costs one cached (or one fresh) read, never a migration.
			if (!(await required.anyRequiredMigration())) return { checked: 1 };
			const pass = await (await import('../migrations/remediateRequired')).runAutomaticRequiredMigrationRemediation();
			if (pass.held) return { checked: 1, held: 1 };
			return { checked: 1, ...required.countRemediationOutcomes(pass.result.results) };
		}
	},
	{
		policy: policy('storage-recovery'),
		nextDueAt: async () => (await import('../storage/userStorageRecovery')).nextUserStorageRecoveryDueAt(),
		drain: async ({ deadlineAt, sweep, ownerId }) =>
			(await import('../storage/userStorageRecovery')).runUserStorageRecovery({ discover: sweep, deadlineAt, ...(ownerId ? { ownerId } : {}) })
	},
	{
		policy: policy('lopu-reminders'),
		nextDueAt: async () => (await import('../lopu/reminders')).nextLopuReminderDueAt(),
		drain: async () => (await import('../lopu/reminders')).runLopuReminders()
	},
	{
		policy: policy('recording-reminders'),
		nextDueAt: async () => (await import('../lopu/recordingsReminders')).nextRecordingReminderDueAt(),
		drain: async () => (await import('../lopu/recordingsReminders')).sendRecordingReminders()
	},
	{
		policy: policy('notification-deliveries'),
		nextDueAt: async () => (await import('../notifications/pushRetry')).nextPushRetryDueAt(),
		drain: async ({ deadlineAt }) => (await import('../notifications/pushRetry')).drainPushRetries({ deadlineAt })
	},
	{
		policy: policy('email-outbox'),
		nextDueAt: async () => (await import('../email/service')).nextEmailOutboxDueAt(),
		drain: async ({ deadlineAt }) => (await import('../email/service')).drainEmailOutbox({ deadlineAt })
	},
	{
		policy: policy('recording-scan'),
		nextDueAt: async () => null,
		drain: async ({ ownerId, sweep }) => {
			const queued = await (await import('../lopu/recordingsStore')).discoverRecordingUploads(ownerId);
			// A sweep runs the jobs kind next anyway; an event starts it now.
			if (queued > 0 && !sweep) engine.noteDueWork('recording-jobs', new Date());
			return { queued };
		}
	},
	{
		policy: policy('recording-jobs'),
		nextDueAt: async () => (await import('../lopu/recordingsWorker')).nextRecordingJobDueAt(),
		drain: async () => {
			const result = await (await import('../lopu/recordingsWorker')).runRecordingAutomation({ discover: false });
			return { queued: result.queued, processed: result.processed, providerConfigured: result.providerConfigured };
		}
	},
	{
		policy: policy('recording-handoffs'),
		nextDueAt: async () => (await import('../lopu/recordingHandoff')).nextRecordingHandoffDueAt(),
		drain: async () => (await import('../lopu/recordingHandoff')).runRecordingHandoffs()
	},
	{
		policy: policy('scheduled-jobs'),
		nextDueAt: async () => (await import('./scheduledJobsDue')).nextScheduledJobDueAt(),
		drain: async ({ deadlineAt }) => (await import('./scheduledJobsDue')).runDueScheduledJobs({ deadlineAt })
	}
];

const engine = createDueWorkEngine({
	kinds,
	hint: hintStore,
	switches: async () => (await readAutomationSwitches()).switches,
	arm: (at) => arm(at).catch(() => undefined),
	// Detached runs hold a gateway work lease (so a promotion drain waits for
	// them) and are kept alive after the response by Vercel `waitUntil`. Due
	// work lives on the home data plane, whatever endpoint the request selected.
	background: <T>(work: () => Promise<T>) => {
		const task = withGatewayWork(() => runWithMongoEndpoint(null, work));
		try { waitUntil(task); } catch { /* Outside a platform request the promise simply runs. */ }
		return task;
	}
});

/** Run due work inside the current request (scheduler, admin, legacy route). */
export const runDueWork = engine.runDueWork;

/** Writers announce work that is due at `at`; due-now work runs after the response. */
export const noteDueWork = (kind: DueWorkKindId, at: Date | null, scope: { ownerId?: string } = {}): void => {
	void engine.noteDueWork(kind, at, scope);
};

/** Lower the wake hint for a held lease or a scheduled retry. Never throws. */
export const lowerDueWorkHint = (at: Date): void => {
	void engine.lowerDueWorkHint(at).catch(() => undefined);
};

/** Recompute the hint from the work rows after out-of-band work finished. */
export const refreshDueWorkHint = (): Promise<void> => engine.refreshDueWorkHint();

/** Piggyback on a request that is already happening; never affects the response. */
export const maybeRunDueWorkAfterRequest = (): void => {
	try { engine.maybeRunDueWorkAfterRequest(); } catch { /* Never affects the response. */ }
};

/** Ask the scheduler for a wake-up (production only; deduplicated). */
export const armDueWork = (at: Date): Promise<void> => arm(at).catch(() => undefined);

installDueWorkHandler({
	note: (kind, at, scope) => noteDueWork(kind, at, scope),
	lower: (at) => lowerDueWorkHint(at),
	refresh: () => refreshDueWorkHint()
});
