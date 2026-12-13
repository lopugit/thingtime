import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Due work: every piece of deferred server work (a reminder, a recording to
 * transcribe, a storage repair) is a durable Thing row that says when it is
 * due. Nothing polls for it. Work runs when:
 *
 * - **event**: the request that creates or changes it finds it due now;
 * - **request**: any later API request notices the shared wake hint has passed
 *   (no new traffic, it rides on a request that is already happening);
 * - **alarm**: the scheduler's one-shot wake-up fires at the exact due time;
 * - **sweep**: the hourly backup check, which also rediscovers anything a lost
 *   write never announced;
 * - **manual**: an administrator's Run now.
 *
 * Correctness kinds (storage repair, required migrations) and the retry of
 * deliveries already sent once (push, email) always run; reminder and
 * recording kinds keep their administrator switch because they send new
 * notifications and spend provider credits; each daily or weekly scheduled
 * job keeps its own switch, checked with its day claim.
 *
 * This module is pure: policies, timing rules and the wake-up signature.
 * `dueWorkEngine.ts` runs it; `dueWork.ts` wires production dependencies.
 */
export type DueWorkTrigger = 'event' | 'request' | 'alarm' | 'sweep' | 'manual';

export type DueWorkKindId =
	| 'required-migrations'
	| 'storage-recovery'
	| 'lopu-reminders'
	| 'recording-reminders'
	| 'notification-deliveries'
	| 'email-outbox'
	| 'recording-scan'
	| 'recording-jobs'
	| 'recording-handoffs'
	| 'scheduled-jobs';

/** Master switch for reminders, recordings and scheduled Lopu work. */
export const SCHEDULED_WORK_SWITCH = 'scheduled.recordings-run';

export type DueWorkKindPolicy = {
	id: DueWorkKindId;
	title: string;
	/**
	 * Administrator automation switch that must be on before this kind runs on
	 * any trigger. `null` marks correctness work (storage repair, required
	 * migrations), which has no external cost and always runs so the system
	 * can heal itself.
	 */
	switchId: string | null;
	/**
	 * Whether this kind's due time may set the exact wake-up. Discovery scans
	 * do not: one per account would wake the system on a timer. They run on
	 * their own events and in the hourly sweep instead.
	 */
	wakes: boolean;
	/**
	 * Triggers this kind may run on; all when unset. Long jobs leave out the
	 * request and event triggers so they never run inside someone's request:
	 * there they stay due, the run arms the scheduler for now, and the alarm
	 * runs them in an invocation of their own.
	 */
	triggers?: readonly DueWorkTrigger[];
};

// Order matters: correctness first, then time-sensitive notifications, then
// long provider work, so a slow transcription cannot delay a reminder.
export const DUE_WORK_KINDS: readonly DueWorkKindPolicy[] = [
	// Runs when a health read finds a readiness check naming an opt-in,
	// non-destructive migration (and in the hourly sweep); never on a timer.
	{ id: 'required-migrations', title: 'Required migrations', switchId: null, wakes: false },
	{ id: 'storage-recovery', title: 'Storage accounting repair', switchId: null, wakes: true },
	{ id: 'lopu-reminders', title: 'Lopu reminders and scheduled messages', switchId: SCHEDULED_WORK_SWITCH, wakes: true },
	{ id: 'recording-reminders', title: 'Recording todo reminders', switchId: SCHEDULED_WORK_SWITCH, wakes: true },
	// Delivery of notifications and mail the product already sent once: the
	// retry of a provider refusal is part of that send, not new automation.
	{ id: 'notification-deliveries', title: 'Retry push notifications', switchId: null, wakes: true },
	{ id: 'email-outbox', title: 'Retry and close email deliveries', switchId: null, wakes: true },
	{ id: 'recording-scan', title: 'Find new Watch recordings', switchId: SCHEDULED_WORK_SWITCH, wakes: false },
	{ id: 'recording-jobs', title: 'Transcribe and organize recordings', switchId: SCHEDULED_WORK_SWITCH, wakes: true },
	{ id: 'recording-handoffs', title: 'Hand recordings to Lopu chat', switchId: SCHEDULED_WORK_SWITCH, wakes: true },
	// Daily and weekly jobs. Each keeps its own administrator switch, checked
	// with its schedule and day claim inside the kind (automation/jobSchedules.ts).
	{ id: 'scheduled-jobs', title: 'Daily and weekly scheduled jobs', switchId: null, wakes: true, triggers: ['alarm', 'sweep', 'manual'] }
];

export const isDueWorkKindId = (value: unknown): value is DueWorkKindId =>
	typeof value === 'string' && DUE_WORK_KINDS.some((kind) => kind.id === value);

/** Work due within this window runs in the request that announced it. */
export const IMMEDIATE_MS = 1_000;
/** Shortest gap between two scheduler wake-ups, so a burst becomes one run. */
export const MIN_WAKE_GAP_MS = 30_000;
/** Longest backoff for work that stays due without progress. */
export const MAX_STALL_BACKOFF_MS = 60 * 60_000;
/** How long one instance trusts its cached copy of the wake hint. */
export const HINT_CACHE_MS = 60_000;
/** Run budgets. Event and request runs ride on someone's request. */
export const RUN_BUDGET_MS: Readonly<Record<DueWorkTrigger, number>> = {
	event: 20_000,
	request: 20_000,
	alarm: 45_000,
	sweep: 45_000,
	manual: 45_000
};
/** A run that dies keeps the hint at most this far ahead, so it is resumed. */
export const EVENT_GRACE_MS = 5 * 60_000;

export const earliest = (values: readonly (Date | null | undefined)[]): Date | null => {
	let best: Date | null = null;
	for (const value of values) {
		if (!(value instanceof Date) || !Number.isFinite(value.getTime())) continue;
		if (!best || value.getTime() < best.getTime()) best = value;
	}
	return best;
};

/** The later of two times; a missing lease never delays due work. */
export const later = (due: Date, lease: unknown): Date =>
	lease instanceof Date && Number.isFinite(lease.getTime()) && lease.getTime() > due.getTime() ? lease : due;

/**
 * Decide the next wake-up after a full run.
 *
 * - Nothing due: no wake-up, stalls reset.
 * - Due later: wake then (never sooner than the minimum gap), stalls reset.
 * - Still due now after the run made progress: continue after the minimum gap.
 * - Still due now with no progress: exponential backoff (1, 2, 4 … 60 minutes),
 *   so one broken item can never wake the system every few seconds.
 */
export const nextWakeAfterRun = (input: { now: Date; computed: Date | null; progressed: boolean; stalls: number }) => {
	const now = input.now.getTime();
	if (!input.computed) return { nextDueAt: null, stalls: 0 };
	const due = input.computed.getTime();
	if (due > now) return { nextDueAt: new Date(Math.max(due, now + MIN_WAKE_GAP_MS)), stalls: 0 };
	if (input.progressed) return { nextDueAt: new Date(now + MIN_WAKE_GAP_MS), stalls: 0 };
	const stalls = Math.min(30, Math.max(0, Math.floor(input.stalls)) + 1);
	const backoff = Math.min(MAX_STALL_BACKOFF_MS, 60_000 * 2 ** (stalls - 1));
	return { nextDueAt: new Date(now + backoff), stalls };
};

/** Piggyback check: should this instance look at (or act on) the wake hint? */
export const piggybackDecision = (state: { checkedAt: number; nextDueAt: number | null; running: boolean }, now: number) => {
	if (state.running) return 'skip' as const;
	if (now - state.checkedAt >= HINT_CACHE_MS) return 'refresh' as const;
	return state.nextDueAt !== null && state.nextDueAt <= now ? ('run' as const) : ('skip' as const);
};

// The wake-up request from Thingtime to the scheduler. Domain-separated from
// the scheduled-job signature so neither can be replayed as the other.
export const WAKE_PATH = '/__scheduler/wake';
export const WAKE_SIGNATURE_DOMAIN = 'thingtime-wakeup-v1';
export const SIGNATURE_SKEW_MS = 60_000;

export const wakeSignatureMessage = (origin: string, timestamp: string, at: string) =>
	[WAKE_SIGNATURE_DOMAIN, 'POST', origin, WAKE_PATH, timestamp, at].join('\n');

export const signWake = (secret: string, origin: string, timestamp: string, at: string) =>
	'sha256=' + createHmac('sha256', secret).update(wakeSignatureMessage(origin, timestamp, at)).digest('hex');

export const verifyWakeSignature = (input: { secret: string; origin: string; timestamp: string; at: string; signature: string | null; now: number }) => {
	const instant = Date.parse(input.timestamp);
	if (!input.secret || !input.signature || !Number.isFinite(instant) || Math.abs(input.now - instant) > SIGNATURE_SKEW_MS) return false;
	const expected = Buffer.from(signWake(input.secret, input.origin, input.timestamp, input.at));
	const actual = Buffer.from(input.signature);
	return expected.length === actual.length && timingSafeEqual(expected, actual);
};

/** Counts only: a run summary never carries account ids or content. */
export const summarizeRun = (value: unknown): Record<string, number> => {
	const counts: Record<string, number> = {};
	if (!value || typeof value !== 'object') return counts;
	for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
		if (typeof entry === 'number' && Number.isSafeInteger(entry) && entry >= 0) counts[key] = entry;
		else if (typeof entry === 'boolean') counts[key] = entry ? 1 : 0;
	}
	return counts;
};

/** Whether a kind's summary shows it did something this run. */
export const runProgressed = (counts: Record<string, number>) =>
	Object.entries(counts).some(
		([key, value]) => value > 0 && /^(sent|processed|ready|pending|queued|completed|recovered|remediated|stamped|delivered|scanned|handed)$/.test(key)
	);
