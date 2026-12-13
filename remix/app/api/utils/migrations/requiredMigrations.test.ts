import assert from 'node:assert/strict';
import test from 'node:test';
import { getMigration, migrations, type Migration } from './migrations';
import { isAutoRemediable, remediateRequiredMigrations, REQUIRED_MIGRATION_SOURCES, type RequiredMigrationSource } from './requiredMigrations';
import { USER_STORAGE_ACCOUNTING_MIGRATION_ID } from '../storage/userStorageReadiness';

const migration = (overrides: Partial<Migration> = {}): Migration => ({
	id: 'fix-me',
	collection: 'things',
	fromVersion: 2,
	toVersion: 2,
	title: 'Fix',
	description: 'Fix',
	autoRemediate: true,
	pending: async () => 0,
	run: async () => ({ dryRun: false, matched: 1, migrated: 1, created: 0, skipped: 0, notes: [] }),
	...overrides
});

// A source whose state flips to ready once its migration has run.
const source = (states: Array<{ state: string; migrationId: string | null } | Error>) => {
	let reads = 0;
	let invalidations = 0;
	const value: RequiredMigrationSource & { reads: () => number; invalidations: () => number } = {
		id: 'storageAccounting',
		read: async () => {
			const next = states[Math.min(reads++, states.length - 1)];
			if (next instanceof Error) throw next;
			return next;
		},
		invalidate: () => {
			invalidations += 1;
		},
		reads: () => reads,
		invalidations: () => invalidations
	};
	return value;
};

const required = { state: 'migration-required', migrationId: 'fix-me' };
const ready = { state: 'ready', migrationId: null };

test('a ready check runs nothing', async () => {
	const runs: unknown[] = [];
	const sources = [source([ready])];
	const result = await remediateRequiredMigrations({
		sources,
		getMigration: () => migration(),
		runMigration: async (id, options) => {
			runs.push([id, options]);
			return { ok: true, migration: 'fix-me', report: { dryRun: false, matched: 0, migrated: 0, created: 0, skipped: 0, notes: [] } };
		}
	});
	assert.equal(result.ok, true);
	assert.deepEqual(result.results.map((entry) => entry.outcome), ['not-required']);
	assert.equal(runs.length, 0);
	assert.equal(sources[0].invalidations(), 1, 'the first read is fresh, never a cached pre-run answer');
});

test('an opted-in migration runs once for real, then the check is re-read fresh', async () => {
	const runs: unknown[] = [];
	const sources = [source([required, ready])];
	const result = await remediateRequiredMigrations({
		sources,
		getMigration: () => migration(),
		runMigration: async (id, options) => {
			runs.push([id, options]);
			return { ok: true, migration: 'fix-me', report: { dryRun: false, matched: 7, migrated: 1, created: 0, skipped: 6, notes: ['private note'] } };
		}
	});
	assert.equal(result.ok, true);
	assert.deepEqual(runs, [['fix-me', { dryRun: false }]]);
	assert.equal(sources[0].invalidations(), 2);
	assert.deepEqual(result.results, [
		{ source: 'storageAccounting', migrationId: 'fix-me', before: 'migration-required', after: 'ready', outcome: 'remediated', report: { matched: 7, migrated: 1, created: 0, skipped: 6 } }
	]);
});

test('destructive or non-opted-in migrations are never run automatically', async () => {
	for (const candidate of [migration({ autoRemediate: false }), migration({ autoRemediate: undefined }), migration({ destructive: true }), null]) {
		let ran = false;
		const result = await remediateRequiredMigrations({
			sources: [source([required])],
			getMigration: () => candidate,
			runMigration: async () => {
				ran = true;
				throw new Error('must not run');
			}
		});
		assert.equal(ran, false);
		assert.equal(result.ok, false);
		assert.equal(result.results[0].outcome, 'not-automatic');
	}
});

test('busy, needs-repair, failed, still-required and unreadable checks are reported, not retried', async () => {
	const cases: Array<[Parameters<typeof remediateRequiredMigrations>[0], string]> = [
		[{ sources: [source([required, required])], getMigration: () => migration(), runMigration: async () => ({ ok: false, status: 409, error: 'Another database migration is already running', remedy: 'wait' }) }, 'busy'],
		// The same HTTP 409, but a record must be repaired first: never "busy".
		[{ sources: [source([required, required])], getMigration: () => migration(), runMigration: async () => ({ ok: false, status: 409, error: 'A billable Thing still requires its schema migration.', outcome: 'rejected', remedy: 'repair' }) }, 'needs-repair'],
		[{ sources: [source([required, required])], getMigration: () => migration(), runMigration: async () => ({ ok: false, status: 409, error: 'A billable Thing kept changing during storage migration.', outcome: 'unknown', remedy: 'retry' }) }, 'failed'],
		[{ sources: [source([required, required])], getMigration: () => migration(), runMigration: async () => { throw new Error('lease lost'); } }, 'failed'],
		[{ sources: [source([required, required])], getMigration: () => migration(), runMigration: async () => ({ ok: true, migration: 'fix-me', report: { dryRun: false, matched: 1, migrated: 0, created: 0, skipped: 1, notes: [] } }) }, 'still-required'],
		[{ sources: [source([new Error('census timed out')])], getMigration: () => migration(), runMigration: async () => { throw new Error('must not run'); } }, 'unavailable']
	];
	for (const [dependencies, outcome] of cases) {
		let runs = 0;
		const result = await remediateRequiredMigrations({
			...dependencies!,
			runMigration: async (...args) => {
				runs += 1;
				return dependencies!.runMigration(...args);
			}
		});
		assert.equal(result.ok, false, outcome);
		assert.equal(result.results[0].outcome, outcome);
		assert.ok(runs <= 1, `${outcome} must not retry`);
	}
});

test('a failed run reports a bounded failure without the raw error', async () => {
	const failures: string[] = [];
	const result = await remediateRequiredMigrations({
		sources: [source([required, required])],
		getMigration: () => migration(),
		runMigration: async () => {
			throw new Error('mongodb+srv://user:secret@host');
		},
		onFailure: (id) => {
			failures.push(id);
		}
	});
	assert.deepEqual(failures, ['fix-me']);
	assert.equal(JSON.stringify(result).includes('secret'), false);
	assert.equal(result.results[0].status, 500);
});

test('only the storage backfill opts in, and no destructive migration can', () => {
	assert.equal(isAutoRemediable(getMigration(USER_STORAGE_ACCOUNTING_MIGRATION_ID)), true);
	for (const entry of migrations) {
		if (entry.destructive) assert.notEqual(entry.autoRemediate, true, `${entry.id} is destructive`);
	}
	assert.deepEqual(migrations.filter((entry) => entry.autoRemediate).map((entry) => entry.id), [USER_STORAGE_ACCOUNTING_MIGRATION_ID]);
	assert.deepEqual(REQUIRED_MIGRATION_SOURCES.map((entry) => entry.id), ['storageAccounting']);
});

test('a health read announces remediation to the due-work engine at most once per instance per window', async () => {
	const { installDueWorkHandler } = await import('../automation/dueWorkSignals');
	const { announceRequiredMigration, REQUIRED_MIGRATION_ANNOUNCE_GAP_MS, countRemediationOutcomes } = await import('./requiredMigrations');
	const notes: string[] = [];
	installDueWorkHandler({ note: (kind) => { notes.push(kind); }, lower: () => {}, refresh: async () => {} });
	try {
		const start = 10 ** 12;
		assert.equal(announceRequiredMigration('ready', start), false);
		assert.equal(announceRequiredMigration('recovering', start), false, 'resumable recovery needs a worker, not a migration');
		assert.equal(announceRequiredMigration('migration-required', start), true);
		assert.equal(announceRequiredMigration('migration-required', start + 1_000), false, 'repeated health polls do not repeat a heavy pass');
		assert.equal(announceRequiredMigration('migration-required', start + REQUIRED_MIGRATION_ANNOUNCE_GAP_MS), true);
		assert.deepEqual(notes, ['required-migrations', 'required-migrations']);
	} finally {
		installDueWorkHandler(null);
	}
	assert.deepEqual(
		countRemediationOutcomes([
			{ source: 'a', migrationId: 'm', before: 'migration-required', after: 'ready', outcome: 'remediated' },
			{ source: 'b', migrationId: 'm', before: 'migration-required', after: 'migration-required', outcome: 'busy' },
			{ source: 'c', migrationId: null, before: 'ready', after: 'ready', outcome: 'not-required' }
		]),
		{ remediated: 1, stillRequired: 0, notAutomatic: 0, busy: 1, needsRepair: 0, failed: 0, unavailable: 0 }
	);
});

test('migration refusals carry the remedy that decides busy versus needs-repair', async () => {
	const { MigrationOperatorError, migrationFailureResult } = await import('./migrationFailure');
	const { failureOutcome } = await import('./requiredMigrations');
	const failure = (code: ConstructorParameters<typeof MigrationOperatorError>[0]) => migrationFailureResult('fix-me', new MigrationOperatorError(code));
	assert.equal(failure('schema_prerequisite').status, 409);
	assert.equal(failureOutcome(failure('schema_prerequisite')), 'needs-repair');
	assert.equal(failureOutcome(failure('orphan_billable_thing')), 'needs-repair');
	assert.equal(failureOutcome(failure('billable_thing_churn')), 'failed');
	assert.equal(failureOutcome(failure('lease_lost')), 'failed');
	assert.equal(failureOutcome(migrationFailureResult('fix-me', new Error('socket closed'))), 'failed');
	assert.equal(failureOutcome({ status: 409, remedy: 'wait' }), 'busy');
	// An older result without a remedy is never guessed to be busy.
	assert.equal(failureOutcome({ status: 409 }), 'failed');
});

test('automatic runs hold off after needs-repair, doubling to a day, and resume once it clears', async () => {
	const { nextRepairHold, repairHoldActive, REPAIR_HOLD_FIRST_MS, REPAIR_HOLD_MAX_MS } = await import('./requiredMigrations');
	const now = new Date('2026-12-13T00:00:00.000Z');
	const result = (outcome: string) => [{ source: 'storageAccounting', migrationId: 'fix-me', before: 'migration-required', after: 'migration-required', outcome }] as never;
	const hold = nextRepairHold(null, result('needs-repair'), now);
	assert.deepEqual(hold, { until: new Date(now.getTime() + REPAIR_HOLD_FIRST_MS), failures: 1 });
	assert.equal(repairHoldActive(hold as never, now), true);
	assert.equal(repairHoldActive(hold as never, new Date(now.getTime() + REPAIR_HOLD_FIRST_MS)), false);
	const spans: number[] = [];
	let previous = null as null | { until: Date; failures: number };
	for (let i = 0; i < 8; i++) {
		previous = nextRepairHold(previous, result('needs-repair'), now) as { until: Date; failures: number };
		spans.push((previous.until.getTime() - now.getTime()) / 3_600_000);
	}
	assert.deepEqual(spans, [1, 2, 4, 8, 16, 24, 24, 24]);
	assert.ok(REPAIR_HOLD_MAX_MS === 24 * 3_600_000);
	assert.equal(nextRepairHold(previous, result('busy'), now), 'keep');
	assert.equal(nextRepairHold(previous, result('failed'), now), 'keep');
	assert.equal(nextRepairHold(previous, result('remediated'), now), null);
	assert.equal(nextRepairHold(previous, result('not-required'), now), null);
	assert.equal(repairHoldActive(null, now), false);
});
