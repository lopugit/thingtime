import assert from 'node:assert/strict';
import test from 'node:test';
import {
	DUE_WORK_KINDS,
	EVENT_GRACE_MS,
	HINT_CACHE_MS,
	MAX_STALL_BACKOFF_MS,
	MIN_WAKE_GAP_MS,
	SCHEDULED_WORK_SWITCH,
	nextWakeAfterRun,
	piggybackDecision,
	runProgressed,
	signWake,
	summarizeRun,
	verifyWakeSignature,
	type DueWorkKindId
} from './dueWorkCore';
import { createDueWorkEngine, type DueWorkHint, type DueWorkKindRunner } from './dueWorkEngine';
import { AUTOMATION_SWITCHES, scheduledJobSwitchId } from '../../../automation/automationSwitches';
import { SCHEDULED_HTTP_JOBS } from './scheduledJobs';

const policy = (id: DueWorkKindId) => DUE_WORK_KINDS.find((kind) => kind.id === id)!;

// A synthetic world: a clock, a hint row, switches, and kinds whose due times
// and drains are plain values. Nothing here touches Mongo or the network.
const world = (options: {
	due?: Partial<Record<DueWorkKindId, number | null>>;
	fail?: DueWorkKindId[];
	counts?: Partial<Record<DueWorkKindId, Record<string, number>>>;
	switches?: Record<string, boolean> | 'throws';
	hint?: DueWorkHint;
	register?: DueWorkKindId[];
} = {}) => {
	let clock = 1_000_000;
	const ran: { id: DueWorkKindId; sweep: boolean; ownerId?: string }[] = [];
	const armed: number[] = [];
	let hint: DueWorkHint = options.hint ?? { nextDueAt: null, revision: 1, stalls: 0 };
	const hintWrites: string[] = [];
	let reads = 0;
	const due = { ...options.due };
	const register = options.register ?? DUE_WORK_KINDS.map((kind) => kind.id);
	const kinds: DueWorkKindRunner[] = register.map((id) => ({
		policy: policy(id),
		nextDueAt: async () => (due[id] === undefined || due[id] === null ? null : new Date(due[id]!)),
		drain: async (input) => {
			ran.push({ id, sweep: input.sweep, ...(input.ownerId ? { ownerId: input.ownerId } : {}) });
			if (options.fail?.includes(id)) throw new Error(`private-provider-detail ${id}`);
			const counts = options.counts?.[id] ?? { processed: 1 };
			// Draining settles this kind unless the test says it stays due.
			if (!options.counts?.[id]) due[id] = null;
			return counts;
		}
	}));
	const background: <T>(work: () => Promise<T>) => Promise<T> = (work) => work();
	const engine = createDueWorkEngine({
		kinds,
		now: () => clock,
		switches: async () => {
			if (options.switches === 'throws') throw new Error('settings unavailable');
			return options.switches ?? { [SCHEDULED_WORK_SWITCH]: true };
		},
		arm: async (at) => { armed.push(at.getTime()); },
		background,
		hint: {
			read: async () => { reads += 1; return hint; },
			lower: async (at) => {
				if (hint.nextDueAt && hint.nextDueAt.getTime() <= at.getTime()) return false;
				hint = { ...hint, nextDueAt: at, revision: hint.revision + 1 };
				hintWrites.push('lower');
				return true;
			},
			replace: async (revision, value) => {
				hintWrites.push('replace');
				if (revision === hint.revision) hint = { ...value, revision: hint.revision + 1 };
				else if (value.nextDueAt && (!hint.nextDueAt || value.nextDueAt < hint.nextDueAt)) hint = { ...hint, nextDueAt: value.nextDueAt };
			}
		}
	});
	return {
		engine,
		ran,
		armed,
		due,
		hintWrites,
		get hint() { return hint; },
		set hint(value: DueWorkHint) { hint = value; },
		get now() { return clock; },
		get reads() { return reads; },
		advance: (ms: number) => { clock += ms; }
	};
};

test('policies run correctness first and keep notification switches on everything that costs money', () => {
	assert.deepEqual(DUE_WORK_KINDS.slice(0, 2).map((kind) => [kind.id, kind.switchId]), [['required-migrations', null], ['storage-recovery', null]]);
	// Retrying a delivery already sent once is part of that send; each scheduled
	// job keeps its own switch inside the kind.
	const ungated = ['required-migrations', 'storage-recovery', 'notification-deliveries', 'email-outbox', 'scheduled-jobs'];
	assert.deepEqual(DUE_WORK_KINDS.filter((kind) => kind.switchId === null).map((kind) => kind.id), ungated);
	for (const kind of DUE_WORK_KINDS.filter((entry) => !ungated.includes(entry.id))) assert.equal(kind.switchId, SCHEDULED_WORK_SWITCH, kind.id);
	assert.equal(DUE_WORK_KINDS.at(-1)?.id, 'scheduled-jobs', 'long daily jobs never delay reminders or deliveries');
	for (const job of SCHEDULED_HTTP_JOBS) assert.ok(AUTOMATION_SWITCHES.find((entry) => entry.id === scheduledJobSwitchId(job.id))?.covers.includes('/api/v1/automation/due-work'), job.id);
	assert.deepEqual(DUE_WORK_KINDS.filter((kind) => !kind.wakes).map((kind) => kind.id), ['required-migrations', 'recording-scan']);
	assert.equal(SCHEDULED_WORK_SWITCH, scheduledJobSwitchId('recordings-run'), 'gated by the registered administrator switch');
	assert.ok(AUTOMATION_SWITCHES.find((entry) => entry.id === SCHEDULED_WORK_SWITCH)?.covers.includes('/api/v1/automation/due-work'));
});

test('a sweep runs every enabled kind in policy order and isolates a failing kind by id only', async () => {
	// Registered out of order on purpose: the policy table decides.
	const w = world({ register: ['scheduled-jobs', 'recording-jobs', 'email-outbox', 'storage-recovery', 'lopu-reminders', 'required-migrations', 'recording-scan', 'notification-deliveries', 'recording-reminders', 'recording-handoffs'], fail: ['recording-jobs'] });
	const result = await w.engine.runDueWork({ trigger: 'sweep' });
	assert.deepEqual(w.ran.map((entry) => entry.id), DUE_WORK_KINDS.map((kind) => kind.id));
	assert.deepEqual(result.failed, ['recording-jobs']);
	assert.equal(JSON.stringify(result).includes('private-provider'), false);
	assert.deepEqual(result.ran['recording-handoffs'], { processed: 1 }, 'kinds after the failure still ran');
	assert.ok(w.ran.every((entry) => entry.sweep));
});

test('switched-off kinds never run, never set the wake-up, and correctness work runs regardless', async () => {
	for (const switches of [{}, 'throws'] as const) {
		const w = world({ switches, due: { 'storage-recovery': 0, 'lopu-reminders': 0, 'recording-jobs': 0 } });
		const result = await w.engine.runDueWork({ trigger: 'sweep' });
		assert.deepEqual(w.ran.map((entry) => entry.id), ['required-migrations', 'storage-recovery', 'notification-deliveries', 'email-outbox', 'scheduled-jobs']);
		assert.equal(result.nextDueAt, null, 'disabled reminders do not wake the system');
	}
	const w = world({ switches: {}, due: { 'lopu-reminders': 0 } });
	await w.engine.noteDueWork('lopu-reminders', new Date(w.now));
	assert.deepEqual(w.ran, []);
	assert.deepEqual(w.hintWrites, [], 'a disabled kind writes nothing');
	assert.deepEqual(w.armed, []);
});

test('an alarm runs only what is due; discovery kinds wait for their event or the sweep', async () => {
	const w = world({ due: { 'lopu-reminders': 1_000_000 - 1, 'recording-jobs': 1_000_000 + 60_000 } });
	const result = await w.engine.runDueWork({ trigger: 'alarm' });
	assert.deepEqual(w.ran.map((entry) => entry.id), ['lopu-reminders']);
	assert.equal(result.nextDueAt?.getTime(), 1_000_000 + 60_000, 'next wake-up is the next real due time');
	assert.equal(w.hint.nextDueAt?.getTime(), 1_000_000 + 60_000);
});

test('a run past its budget reports the remaining kinds as skipped', async () => {
	const w = world({ due: { 'storage-recovery': 0, 'lopu-reminders': 0 } });
	const result = await w.engine.runDueWork({ trigger: 'sweep', deadlineAt: w.now });
	assert.deepEqual(w.ran, []);
	assert.equal(result.skipped.length, DUE_WORK_KINDS.length);
});

test('work that stays due without progress backs off exponentially to an hour', async () => {
	const stuck = { counts: { 'storage-recovery': { blocked: 1 } }, due: { 'storage-recovery': 0 } };
	const w = world(stuck);
	const gaps: number[] = [];
	for (let attempt = 0; attempt < 9; attempt += 1) {
		const result = await w.engine.runDueWork({ trigger: 'alarm' });
		gaps.push(result.nextDueAt!.getTime() - w.now);
		w.advance(gaps.at(-1)!);
	}
	assert.deepEqual(gaps.slice(0, 7), [1, 2, 4, 8, 16, 32, 60].map((minutes) => minutes * 60_000));
	assert.equal(Math.max(...gaps), MAX_STALL_BACKOFF_MS);
	const progressed = world({ counts: { 'storage-recovery': { recovered: 1 } }, due: { 'storage-recovery': 0 }, hint: { nextDueAt: null, revision: 1, stalls: 6 } });
	const result = await progressed.engine.runDueWork({ trigger: 'alarm' });
	assert.equal(result.nextDueAt!.getTime() - progressed.now, MIN_WAKE_GAP_MS, 'progress resets the backoff');
	assert.equal(progressed.hint.stalls, 0);
});

test('later work arms one exact wake-up; due-now work runs only its own kind after the response', async () => {
	const w = world();
	await w.engine.noteDueWork('lopu-reminders', new Date(w.now + 3_600_000));
	assert.deepEqual(w.ran, []);
	assert.deepEqual(w.armed, [w.now + 3_600_000]);
	assert.equal(w.hint.nextDueAt?.getTime(), w.now + 3_600_000);
	// A later announcement never raises an earlier wake-up.
	await w.engine.noteDueWork('recording-reminders', new Date(w.now + 7_200_000));
	assert.deepEqual(w.armed, [w.now + 3_600_000]);

	const now = world({ due: { 'recording-scan': 0, 'lopu-reminders': 0 } });
	await now.engine.noteDueWork('recording-scan', new Date(now.now), { ownerId: 'synthetic-owner' });
	assert.deepEqual(now.ran, [{ id: 'recording-scan', sweep: false, ownerId: 'synthetic-owner' }], 'an event never drains other kinds');
	assert.equal(now.hintWrites[0], 'lower', 'the grace hint is written before the run, so a frozen run is resumed');
	assert.ok(now.hint.nextDueAt!.getTime() <= now.now + EVENT_GRACE_MS);
});

test('piggyback reads the hint at most once a minute per instance and runs only overdue work', async () => {
	const w = world({ due: { 'lopu-reminders': 1_000_000 + 10 * 60_000 }, hint: { nextDueAt: new Date(1_000_000 + 10 * 60_000), revision: 1, stalls: 0 } });
	const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
	w.engine.maybeRunDueWorkAfterRequest();
	await flush();
	assert.equal(w.reads, 1);
	assert.deepEqual(w.ran, [], 'nothing due yet');
	w.advance(HINT_CACHE_MS / 2);
	for (let i = 0; i < 20; i += 1) w.engine.maybeRunDueWorkAfterRequest();
	await flush();
	assert.equal(w.reads, 1, 'twenty requests inside the cache window add no reads');
	w.advance(10 * 60_000);
	w.engine.maybeRunDueWorkAfterRequest();
	await flush();
	assert.deepEqual(w.ran.map((entry) => entry.id), ['lopu-reminders']);
});

test('work announced on an instance is picked up by that instance’s next request after it falls due', async () => {
	const w = world();
	const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
	w.engine.maybeRunDueWorkAfterRequest();
	await flush();
	assert.equal(w.reads, 1);
	w.due['lopu-reminders'] = w.now + 20_000;
	await w.engine.noteDueWork('lopu-reminders', new Date(w.now + 20_000));
	w.advance(25_000);
	w.engine.maybeRunDueWorkAfterRequest();
	await flush();
	assert.deepEqual(w.ran.map((entry) => entry.id), ['lopu-reminders'], 'no need to wait for the one-minute re-read');
	assert.equal(w.reads, 2, 'the run itself reads the hint once; the cache window was not reset by an extra read');
});

test('work that was not attempted stays due now and is never counted as a stall', async () => {
	// The switch-on recompute (kinds: []) and another kind's event both leave an
	// overdue reminder untouched: it must stay due now, not back off.
	const w = world({ due: { 'lopu-reminders': 1_000_000 - 60_000 }, hint: { nextDueAt: null, revision: 1, stalls: 2 } });
	const refresh = await w.engine.runDueWork({ trigger: 'event', kinds: [] });
	assert.equal(refresh.nextDueAt?.getTime(), 1_000_000 - 60_000);
	assert.equal(w.hint.stalls, 2);
	const other = await w.engine.runDueWork({ trigger: 'event', kinds: ['recording-jobs'] });
	assert.equal(other.nextDueAt?.getTime(), 1_000_000 - 60_000);
	assert.equal(w.hint.stalls, 2);
	const budget = await w.engine.runDueWork({ trigger: 'alarm', deadlineAt: w.now });
	assert.deepEqual(budget.skipped.includes('lopu-reminders'), true);
	assert.equal(budget.nextDueAt?.getTime(), 1_000_000 - 60_000, 'a kind skipped for time is resumed promptly');
});

test('scheduled jobs never run inside a request or event: they stay due and the alarm runs them', async () => {
	assert.deepEqual(policy('scheduled-jobs').triggers, ['alarm', 'sweep', 'manual']);
	const w = world({ due: { 'scheduled-jobs': 1_000_000 - 1_000, 'notification-deliveries': 1_000_000 - 1_000 }, hint: { nextDueAt: new Date(1_000_000 - 1_000), revision: 1, stalls: 0 } });
	const piggyback = await w.engine.runDueWork({ trigger: 'request' });
	assert.deepEqual(w.ran.map((entry) => entry.id), ['notification-deliveries'], 'other due work still runs on the request');
	assert.equal(piggyback.nextDueAt?.getTime(), 1_000_000 - 1_000, 'the job stays due now, so the run arms the alarm for it');
	assert.equal(w.hint.stalls, 0, 'waiting for its trigger is not a stall');
	const named = await w.engine.runDueWork({ trigger: 'event', kinds: ['scheduled-jobs'] });
	assert.equal(named.ran['scheduled-jobs'], undefined);
	await w.engine.runDueWork({ trigger: 'alarm' });
	assert.deepEqual(w.ran.map((entry) => entry.id), ['notification-deliveries', 'scheduled-jobs']);
});

test('core timing and signature rules', () => {
	const now = new Date(5_000_000);
	assert.deepEqual(nextWakeAfterRun({ now, computed: null, progressed: false, stalls: 4 }), { nextDueAt: null, stalls: 0 });
	assert.equal(nextWakeAfterRun({ now, computed: new Date(5_000_001), progressed: false, stalls: 0 }).nextDueAt!.getTime(), 5_000_000 + MIN_WAKE_GAP_MS, 'bursts collapse to the minimum gap');
	assert.equal(piggybackDecision({ checkedAt: 0, nextDueAt: null, running: true }, 10 ** 9), 'skip');
	assert.equal(piggybackDecision({ checkedAt: 0, nextDueAt: null, running: false }, HINT_CACHE_MS), 'refresh');
	assert.equal(piggybackDecision({ checkedAt: 10, nextDueAt: 20, running: false }, 30), 'run');
	assert.deepEqual(summarizeRun({ sent: 2, ok: true, ownerId: 'private', outcomes: ['done'], bad: -1 }), { sent: 2, ok: 1 });
	assert.equal(runProgressed({ blocked: 3, checked: 1 }), false);
	assert.equal(runProgressed({ remediated: 1 }), true);
	const origin = 'https://thingtime.example';
	const timestamp = new Date(now).toISOString();
	const at = new Date(6_000_000).toISOString();
	const signature = signWake('synthetic-secret', origin, timestamp, at);
	assert.ok(verifyWakeSignature({ secret: 'synthetic-secret', origin, timestamp, at, signature, now: now.getTime() }));
	assert.equal(verifyWakeSignature({ secret: 'other', origin, timestamp, at, signature, now: now.getTime() }), false);
	assert.equal(verifyWakeSignature({ secret: 'synthetic-secret', origin, timestamp, at: new Date(0).toISOString(), signature, now: now.getTime() }), false, 'the wake time is signed');
	assert.equal(verifyWakeSignature({ secret: 'synthetic-secret', origin, timestamp, at, signature, now: now.getTime() + 120_000 }), false, 'stale');
});
