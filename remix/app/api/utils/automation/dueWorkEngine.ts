import {
	DUE_WORK_KINDS,
	EVENT_GRACE_MS,
	IMMEDIATE_MS,
	RUN_BUDGET_MS,
	earliest,
	nextWakeAfterRun,
	piggybackDecision,
	runProgressed,
	summarizeRun,
	type DueWorkKindId,
	type DueWorkKindPolicy,
	type DueWorkTrigger
} from './dueWorkCore';

export type DueWorkScope = { ownerId?: string };
export type DueWorkDrainInput = DueWorkScope & { deadlineAt: number; sweep: boolean };

export type DueWorkKindRunner = {
	policy: DueWorkKindPolicy;
	/** Earliest time this kind has work, including the expiry of a held lease. */
	nextDueAt: () => Promise<Date | null>;
	drain: (input: DueWorkDrainInput) => Promise<unknown>;
};

export type DueWorkHint = { nextDueAt: Date | null; revision: number; stalls: number };

export type DueWorkHintStore = {
	read: () => Promise<DueWorkHint>;
	/** Lower the hint to `at` (never raise it). Returns whether it changed. */
	lower: (at: Date) => Promise<boolean>;
	/** Replace the hint if nobody lowered it since `revision`; otherwise lower it. */
	replace: (revision: number, value: { nextDueAt: Date | null; stalls: number }) => Promise<void>;
};

export type DueWorkEngineDependencies = {
	kinds: readonly DueWorkKindRunner[];
	hint: DueWorkHintStore;
	/** Current administrator switches; failures must resolve to all-off. */
	switches: () => Promise<Readonly<Record<string, boolean>>>;
	/** Ask the scheduler for a one-shot wake-up at `at`. Never throws. */
	arm: (at: Date) => Promise<void>;
	/**
	 * Run detached work after the response: production keeps it alive with
	 * Vercel `waitUntil` inside a gateway work lease. Returns the work's promise.
	 */
	background: <T>(work: () => Promise<T>) => Promise<T>;
	now?: () => number;
};

export type DueWorkRunResult = {
	trigger: DueWorkTrigger;
	ran: Partial<Record<DueWorkKindId, Record<string, number>>>;
	failed: DueWorkKindId[];
	skipped: DueWorkKindId[];
	nextDueAt: Date | null;
};

export const createDueWorkEngine = (dependencies: DueWorkEngineDependencies) => {
	const now = dependencies.now ?? (() => Date.now());
	const byId = new Map(dependencies.kinds.map((kind) => [kind.policy.id, kind]));
	const ordered = DUE_WORK_KINDS.map((policy) => byId.get(policy.id)).filter((kind): kind is DueWorkKindRunner => Boolean(kind));

	// This instance's copy of the wake hint, also refreshed by everything the
	// engine itself learns (runs and announcements), so work announced here is
	// picked up by this instance's next request after it falls due.
	const piggyback = { checkedAt: 0, nextDueAt: null as number | null, running: false };
	const learn = (at: Date | null, mode: 'replace' | 'lower') => {
		const value = at ? at.getTime() : null;
		if (mode === 'replace') {
			piggyback.nextDueAt = value;
			piggyback.checkedAt = now();
		} else if (value !== null && (piggyback.nextDueAt === null || value < piggyback.nextDueAt)) piggyback.nextDueAt = value;
	};

	const enabledKinds = async () => {
		let switches: Readonly<Record<string, boolean>> = {};
		try { switches = await dependencies.switches(); } catch { switches = {}; }
		return ordered.filter((kind) => kind.policy.switchId === null || switches[kind.policy.switchId] === true);
	};

	// A kind whose due time cannot be read counts as due now, so a broken read
	// is retried (with backoff) rather than silently forgotten.
	const dueTimes = (kinds: readonly DueWorkKindRunner[]) =>
		Promise.all(
			kinds
				.filter((kind) => kind.policy.wakes)
				.map(async (kind) => ({ id: kind.policy.id, at: await kind.nextDueAt().catch(() => new Date(now())) }))
		);
	const nextDueAcross = async (kinds: readonly DueWorkKindRunner[]) => earliest((await dueTimes(kinds)).map((entry) => entry.at));

	/**
	 * Run what is due. Every kind is isolated: one failing kind is reported by id
	 * and never stops the others. The run ends by recomputing the shared wake
	 * hint from the rows themselves, so the hint can only drift for as long as
	 * one run.
	 */
	const runDueWork = async (input: {
		trigger: DueWorkTrigger;
		kinds?: readonly DueWorkKindId[];
		ownerId?: string;
		sweep?: boolean;
		deadlineAt?: number;
	}): Promise<DueWorkRunResult> => {
		const deadlineAt = input.deadlineAt ?? now() + RUN_BUDGET_MS[input.trigger];
		const sweep = input.sweep === true || input.trigger === 'sweep';
		const before = await dependencies.hint.read().catch(() => ({ nextDueAt: null, revision: -1, stalls: 0 }));
		const enabled = await enabledKinds();
		const selected = input.kinds ? enabled.filter((kind) => input.kinds!.includes(kind.policy.id)) : enabled;
		const result: DueWorkRunResult = { trigger: input.trigger, ran: {}, failed: [], skipped: [], nextDueAt: null };
		let progressed = false;
		const attempted = new Set<DueWorkKindId>();
		for (const kind of selected) {
			if (now() >= deadlineAt) { result.skipped.push(kind.policy.id); continue; }
			// Discovery kinds run when asked for by name or in a sweep, never on a
			// plain wake-up; everything else runs only when actually due.
			// A kind limited to other triggers waits, still due, for its alarm.
			if (kind.policy.triggers && !kind.policy.triggers.includes(input.trigger)) continue;
			const named = Boolean(input.kinds?.includes(kind.policy.id));
			if (!kind.policy.wakes && !named && !sweep) continue;
			if (kind.policy.wakes && !sweep && !named) {
				const due = await kind.nextDueAt().catch(() => null);
				if (!due || due.getTime() > now()) continue;
			}
			attempted.add(kind.policy.id);
			try {
				const counts = summarizeRun(await kind.drain({ deadlineAt, sweep, ...(input.ownerId ? { ownerId: input.ownerId } : {}) }));
				result.ran[kind.policy.id] = counts;
				if (runProgressed(counts)) progressed = true;
			} catch {
				// Persist and return only the kind id: driver and provider errors can
				// contain private data or secrets.
				result.failed.push(kind.policy.id);
			}
		}
		const due = await dueTimes(enabled);
		// Work that is due but was not attempted (another kind's event, a
		// recompute, the run budget) is simply waiting its turn: keep it due now
		// and do not count it as a stall. Backoff is only for attempted work.
		const waiting = earliest(due.filter((entry) => !attempted.has(entry.id)).map((entry) => entry.at));
		const decision = waiting && waiting.getTime() <= now()
			? { nextDueAt: waiting, stalls: before.stalls }
			: nextWakeAfterRun({ now: new Date(now()), computed: earliest(due.map((entry) => entry.at)), progressed, stalls: before.stalls });
		result.nextDueAt = decision.nextDueAt;
		await dependencies.hint.replace(before.revision, decision).catch(() => undefined);
		learn(decision.nextDueAt, 'replace');
		return result;
	};

	/** Lower the wake hint and ask for a wake-up. Used for leases and retries. */
	const lowerDueWorkHint = async (at: Date) => {
		const changed = await dependencies.hint.lower(at).catch(() => false);
		learn(at, 'lower');
		if (changed) await dependencies.arm(at);
		return changed;
	};

	/**
	 * Writers call this when they create or reschedule work. Work due now runs in
	 * the same request (after the response); later work sets the exact wake-up.
	 * Never throws and never delays the caller's response.
	 */
	const noteDueWork = (kind: DueWorkKindId, at: Date | null, scope: DueWorkScope = {}): Promise<void> =>
		dependencies.background(async () => {
			if (!at || !Number.isFinite(at.getTime())) return;
			// A switched-off kind is not work: no hint write, no wake-up, no run.
			if (!(await enabledKinds()).some((runner) => runner.policy.id === kind)) return;
			if (at.getTime() > now() + IMMEDIATE_MS) {
				await lowerDueWorkHint(at);
				return;
			}
			// If this run dies (the platform freezes the function), the grace hint
			// lets the next request, alarm or sweep resume it.
			await dependencies.hint.lower(new Date(now() + EVENT_GRACE_MS)).catch(() => false);
			const result = await runDueWork({ trigger: 'event', kinds: [kind], ...scope });
			if (result.nextDueAt) await dependencies.arm(result.nextDueAt);
		}).catch(() => undefined);

	// Piggyback: an instance that is already serving traffic looks at the hint at
	// most once a minute, and runs overdue work after the response. It adds no
	// requests of its own.
	const maybeRunDueWorkAfterRequest = (): void => {
		const decision = piggybackDecision(piggyback, now());
		if (decision === 'skip') return;
		piggyback.running = true;
		void dependencies.background(async () => {
			try {
				if (decision === 'refresh') {
					const hint = await dependencies.hint.read();
					piggyback.checkedAt = now();
					piggyback.nextDueAt = hint.nextDueAt ? hint.nextDueAt.getTime() : null;
					if (piggyback.nextDueAt === null || piggyback.nextDueAt > now()) return;
				}
				// The run refreshes this instance's copy of the hint itself.
				const result = await runDueWork({ trigger: 'request' });
				if (result.nextDueAt) await dependencies.arm(result.nextDueAt);
			} catch {
				piggyback.checkedAt = now();
			} finally {
				piggyback.running = false;
			}
		}).catch(() => {
			piggyback.running = false;
		});
	};

	/** Recompute the hint from the work rows after out-of-band work finished. */
	const refreshDueWorkHint = () =>
		dependencies.background(async () => {
			const result = await runDueWork({ trigger: 'event', kinds: [] });
			if (result.nextDueAt) await dependencies.arm(result.nextDueAt);
		}).catch(() => undefined);

	return { runDueWork, noteDueWork, lowerDueWorkHint, refreshDueWorkHint, maybeRunDueWorkAfterRequest, nextDueAcross, enabledKinds };
};
