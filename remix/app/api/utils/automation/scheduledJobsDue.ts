import { getDeploymentDataEnvironment } from '../deployment/dataEnvironment';
import { readAutomationSwitches } from './automationSwitchesStore';
import { earliest } from './dueWorkCore';
import { claimScheduledDay, scheduledJobSlots } from './jobSchedules';
import { platformScheduledRunSink } from './platformReporting';
import { createScheduledRunReporter } from './scheduledRunReporting';
import { SCHEDULED_HTTP_JOBS, type Job } from './scheduledJobs';
import { withVerifiedScheduledRequest } from './scheduledJobSecret';

/**
 * The daily and weekly scheduled jobs as one due-work kind (`scheduled-jobs`).
 *
 * Each job keeps everything it had: its administrator switch, its saved
 * schedule (enabled + hour), the once-per-UTC-day claim shared with the signed
 * HTTP path, its own route handler and authorization, and the platform run
 * reporting. Only the trigger changes: the due-work engine wakes at the job's
 * slot (scheduler alarm), rediscovers it in the hourly sweep, or picks it up
 * on a request already in flight, instead of a GitHub workflow polling nine
 * paths every hour. A claim taken here and one taken over HTTP are the same
 * claim, so a job never runs twice in a day while both paths exist.
 *
 * `recordings-run` is not here: its path runs the due-work engine itself.
 */
export const DUE_WORK_SCHEDULED_JOBS: readonly Job[] = SCHEDULED_HTTP_JOBS.filter((job) => job.id !== 'recordings-run');

type Loader = (args: { request: Request }) => unknown;
// The jobs' own route modules, loaded only when a job runs.
const ROUTE_LOADERS: Readonly<Record<string, () => Promise<{ loader: Loader }>>> = {
	'invites-expire': () => import('../../../routes/api/v1/auth/invites/expire/_expire') as Promise<{ loader: Loader }>,
	'attachments-cleanup': () => import('../../../routes/api/v1/attachments/cleanup/_cleanup') as Promise<{ loader: Loader }>,
	'moderation-sweep': () => import('../../../routes/api/v1/moderation/sweep/_sweep') as Promise<{ loader: Loader }>,
	'peers-sync': () => import('../../../routes/api/v1/peers/sync/_sync') as Promise<{ loader: Loader }>,
	'email-weekly-summary': () => import('../../../routes/api/v1/notifications/email/weekly-summary/_weekly-summary') as Promise<{ loader: Loader }>,
	'models-sync': () => import('../../../routes/api/v1/ai/models/sync/_sync') as Promise<{ loader: Loader }>,
	'backups-run': () => import('../../../routes/api/v1/backups/run/_run') as Promise<{ loader: Loader }>,
	'observations-cleanup': () => import('../../../routes/api/v1/devices/observations/cleanup/_cleanup') as Promise<{ loader: Loader }>
};

const reportScheduledRequest = createScheduledRunReporter({ sink: platformScheduledRunSink });

/** Origin the jobs see as their request URL (backup and peer jobs scope by it). */
export const scheduledJobOrigin = (env: Record<string, string | undefined> = process.env) => {
	for (const candidate of [env.THINGTIME_PUBLIC_ORIGIN, getDeploymentDataEnvironment(env)?.authorityOrigin]) {
		try { if (candidate) return new URL(candidate).origin; } catch { /* next */ }
	}
	return 'http://localhost';
};

export type ScheduledJobsDependencies = {
	jobs: readonly Job[];
	switches: () => Promise<Readonly<Record<string, boolean>>>;
	slots: typeof scheduledJobSlots;
	claim: (job: Job, now: Date) => Promise<boolean>;
	run: (job: Job) => Promise<{ ok: boolean }>;
	now?: () => number;
};

/** Run one job in-process through its own loader, exactly as a verified controller call would. */
export const runScheduledJobInProcess = async (job: Job, origin = scheduledJobOrigin()): Promise<{ ok: boolean }> => {
	const load = ROUTE_LOADERS[job.id];
	if (!load) return { ok: false };
	const { loader } = await load();
	const response = await withVerifiedScheduledRequest(new Request(origin + job.path, { method: 'GET' }), (request) =>
		reportScheduledRequest(request, job.path, async () => {
			const value = await loader({ request });
			return value instanceof Response ? value : Response.json(value ?? null);
		})
	);
	// Streaming jobs (peer sync) do their work while the body is read.
	await response.text().catch(() => '');
	return { ok: response.ok || response.status === 204 };
};

const defaultDependencies = (): ScheduledJobsDependencies => ({
	jobs: DUE_WORK_SCHEDULED_JOBS,
	switches: async () => (await readAutomationSwitches()).switches,
	slots: scheduledJobSlots,
	claim: claimScheduledDay,
	run: (job) => runScheduledJobInProcess(job)
});

export const nextScheduledJobDueAt = async (dependencies: ScheduledJobsDependencies = defaultDependencies()) => {
	const now = new Date((dependencies.now ?? Date.now)());
	const slots = await dependencies.slots(dependencies.jobs, await dependencies.switches(), now);
	return earliest(slots.map((slot) => slot.at));
};

/** Claim and run every job whose slot has opened, in order, until the deadline. Counts only. */
export const runDueScheduledJobs = async (input: { deadlineAt: number }, dependencies: ScheduledJobsDependencies = defaultDependencies()) => {
	const now = dependencies.now ?? Date.now;
	const counts = { completed: 0, failed: 0 };
	const due = (await dependencies.slots(dependencies.jobs, await dependencies.switches(), new Date(now())))
		.filter((slot) => slot.at && slot.at.getTime() <= now());
	for (const { job } of due) {
		if (now() >= input.deadlineAt) break;
		// The shared claim re-checks the switch, schedule and day atomically.
		if (!(await dependencies.claim(job, new Date(now())))) continue;
		try {
			const result = await dependencies.run(job);
			if (result.ok) counts.completed++;
			else counts.failed++;
		} catch {
			// A failed run keeps its claim, as on the HTTP path: it may have sent
			// mail or started a workflow. The platform run report records it.
			counts.failed++;
		}
	}
	return counts;
};
