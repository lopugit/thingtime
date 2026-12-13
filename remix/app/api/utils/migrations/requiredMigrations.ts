import { announceDueWork } from '../automation/dueWorkSignals';
import { getMigration, runMigration, type Migration } from './migrations';
import {
	getUserStorageAccountingReadiness,
	invalidateUserStorageAccountingReadiness
} from '../storage/userStorageReadiness';

// Readiness checks that refuse writes or releases until a migration has run
// name the registered migration that clears them. Remediation re-reads each
// check fresh, runs the named migration only when it explicitly opts in with
// `autoRemediate` and is not destructive, then reads the check again. Every
// other requirement stays an administrator decision in the migrations panel.
//
// Add a source here when a new readiness check can name a migration; do not
// add a dedicated endpoint or controller step per migration.
export type RequiredMigrationSource = {
	id: string;
	read: () => Promise<{ state: string; migrationId: string | null }>;
	invalidate: () => void;
};

export const REQUIRED_MIGRATION_SOURCES: readonly RequiredMigrationSource[] = [
	{
		id: 'storageAccounting',
		read: async () => {
			const readiness = await getUserStorageAccountingReadiness();
			return { state: readiness.state, migrationId: readiness.state === 'migration-required' ? readiness.migrationId : null };
		},
		invalidate: invalidateUserStorageAccountingReadiness
	}
];

export type RemediationOutcome =
	| 'not-required'
	| 'remediated'
	| 'still-required'
	| 'not-automatic'
	| 'busy'
	| 'failed'
	| 'unavailable';

export type RemediationResult = {
	source: string;
	migrationId: string | null;
	before: string | null;
	after: string | null;
	outcome: RemediationOutcome;
	report?: { matched: number; migrated: number; created: number; skipped: number };
	status?: number;
	error?: string;
};

type RunResult = Awaited<ReturnType<typeof runMigration>>;

export type RemediationDependencies = {
	sources: readonly RequiredMigrationSource[];
	getMigration: (id: unknown) => Migration | null;
	runMigration: (id: unknown, options: { dryRun?: unknown; confirm?: unknown }) => Promise<RunResult>;
	onFailure?: (migrationId: string, failure: Extract<RunResult, { ok: false }>) => void | Promise<void>;
};

export const isAutoRemediable = (migration: Migration | null): migration is Migration =>
	Boolean(migration && migration.autoRemediate === true && migration.destructive !== true);

const readSafely = async (source: RequiredMigrationSource) => {
	try {
		const value = await source.read();
		return { state: String(value.state), migrationId: typeof value.migrationId === 'string' && value.migrationId ? value.migrationId : null };
	} catch {
		return null;
	}
};

// `ok` is true only when every source ends ready or was never blocked. A busy
// lease, a refused or failed run, or a still-required check is reported so the
// controller can retry later or surface it; nothing here retries in a loop.
export const remediateRequiredMigrations = async (
	dependencies: RemediationDependencies = { sources: REQUIRED_MIGRATION_SOURCES, getMigration, runMigration }
): Promise<{ ok: boolean; results: RemediationResult[] }> => {
	const results: RemediationResult[] = [];
	const attempted = new Map<string, RunResult>();
	for (const source of dependencies.sources) {
		source.invalidate();
		const before = await readSafely(source);
		if (!before) {
			results.push({ source: source.id, migrationId: null, before: null, after: null, outcome: 'unavailable' });
			continue;
		}
		if (!before.migrationId) {
			results.push({ source: source.id, migrationId: null, before: before.state, after: before.state, outcome: 'not-required' });
			continue;
		}
		const migration = dependencies.getMigration(before.migrationId);
		if (!isAutoRemediable(migration)) {
			results.push({ source: source.id, migrationId: before.migrationId, before: before.state, after: before.state, outcome: 'not-automatic' });
			continue;
		}
		// Two sources naming one migration share a single run per pass.
		let run = attempted.get(migration.id);
		if (!run) {
			run = await dependencies
				.runMigration(migration.id, { dryRun: false })
				.catch((): RunResult => ({ ok: false, status: 500, error: `Migration ${migration.id} stopped before completion` }));
			attempted.set(migration.id, run);
			if (run.ok === false) await Promise.resolve(dependencies.onFailure?.(migration.id, run)).catch(() => {});
		}
		source.invalidate();
		const after = await readSafely(source);
		const base = { source: source.id, migrationId: migration.id, before: before.state, after: after?.state ?? null };
		if (run.ok === false) {
			results.push({ ...base, outcome: run.status === 409 ? 'busy' : 'failed', status: run.status, error: run.error });
			continue;
		}
		const { matched, migrated, created, skipped } = run.report;
		results.push({
			...base,
			outcome: !after ? 'unavailable' : after.migrationId ? 'still-required' : 'remediated',
			report: { matched, migrated, created, skipped }
		});
	}
	return { ok: results.every((result) => result.outcome === 'not-required' || result.outcome === 'remediated'), results };
};

/**
 * Cheap pre-check from each source's own cache (a fresh read can scan a whole
 * collection): whether any check currently names a migration. Remediation
 * itself always re-reads fresh.
 */
export const anyRequiredMigration = async (sources: readonly RequiredMigrationSource[] = REQUIRED_MIGRATION_SOURCES) => {
	for (const source of sources) if ((await readSafely(source))?.migrationId) return true;
	return false;
};

/** Counts only, for the due-work run summary. */
export const countRemediationOutcomes = (results: readonly RemediationResult[]) => {
	const counts: Record<RemediationOutcome, number> = {
		'not-required': 0, remediated: 0, 'still-required': 0, 'not-automatic': 0, busy: 0, failed: 0, unavailable: 0
	};
	for (const result of results) counts[result.outcome] += 1;
	return {
		remediated: counts.remediated,
		stillRequired: counts['still-required'],
		notAutomatic: counts['not-automatic'],
		busy: counts.busy,
		failed: counts.failed,
		unavailable: counts.unavailable
	};
};

// A health read that finds `migration-required` asks the due-work engine to
// remediate right away instead of waiting for the release controller. At
// most once per instance per 15 minutes: the readiness scan and the migration
// are both heavy, and the migration lease already serializes instances. A
// requirement that is not automatic (or keeps failing) stays visible in
// health and the admin panel; it is never retried in a loop.
export const REQUIRED_MIGRATION_ANNOUNCE_GAP_MS = 15 * 60_000;
let lastAnnouncedAt = Number.NEGATIVE_INFINITY;
export const announceRequiredMigration = (state: string, now = Date.now()): boolean => {
	if (state !== 'migration-required' || now - lastAnnouncedAt < REQUIRED_MIGRATION_ANNOUNCE_GAP_MS) return false;
	lastAnnouncedAt = now;
	announceDueWork('required-migrations', new Date(now));
	return true;
};
