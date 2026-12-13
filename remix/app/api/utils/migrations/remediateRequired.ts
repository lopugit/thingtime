import { recordErrorLog } from '../errors/errorLogs';
import type { MigrationFailure } from './migrationFailure';
import { getMigration, runMigration } from './migrations';
import { REQUIRED_MIGRATION_SOURCES, nextRepairHold, remediateRequiredMigrations, repairHoldActive, type RepairHold } from './requiredMigrations';
import { getSettingsCollection, withHomeIndexRecovery } from '../mongodb/collections';
import { runWithMongoEndpoint } from '../mongodb/endpoint';

/**
 * The production remediation pass, shared by the protected controller route
 * (/api/v1/admin/migrations/remediate) and the due-work engine's
 * `required-migrations` kind. Home data plane only. No administrator owns
 * these runs' diagnostic Thing, so a redacted failure goes to the admin error
 * log instead of the response.
 */
export const runRequiredMigrationRemediation = () =>
	runWithMongoEndpoint(null, () =>
		withHomeIndexRecovery(async () => {
			const result = await remediateRequiredMigrations({
				sources: REQUIRED_MIGRATION_SOURCES,
				getMigration,
				runMigration,
				onFailure: async (migrationId, failure) => {
					const source = (failure as MigrationFailure).diagnosticSource;
					if (source !== undefined) await recordErrorLog(source, { source: 'migration-remediation', status: failure.status, code: migrationId });
				}
			});
			console.log(
				JSON.stringify({
					event: 'migration-remediation',
					ok: result.ok,
					results: result.results.map(({ source, migrationId, before, after, outcome }) => ({ source, migrationId, before, after, outcome }))
				})
			);
			await updateRepairHold(result.results).catch(() => undefined);
			return result;
		})
	);

/** Settings singleton for the automatic-run hold (see nextRepairHold). */
export const REPAIR_HOLD_KEY = 'required-migration-hold';

const readRepairHold = async (): Promise<RepairHold | null> => {
	const row = await (await getSettingsCollection()).findOne({ key: REPAIR_HOLD_KEY }, { projection: { _id: 0, until: 1, failures: 1 } });
	if (!row || !(row.until instanceof Date) || !Number.isSafeInteger(row.failures)) return null;
	return { until: row.until, failures: row.failures };
};

const updateRepairHold = async (results: Parameters<typeof nextRepairHold>[1]) => {
	const now = new Date();
	const next = nextRepairHold(await readRepairHold(), results, now);
	if (next === 'keep') return;
	const settings = await getSettingsCollection();
	if (next) await settings.updateOne({ key: REPAIR_HOLD_KEY }, { $set: { until: next.until, failures: next.failures, updatedAt: now } }, { upsert: true });
	else await settings.deleteOne({ key: REPAIR_HOLD_KEY });
};

/**
 * The due-work engine's entry point: the same pass, unless an earlier
 * automatic pass found a record that needs an administrator's repair.
 */
export const runAutomaticRequiredMigrationRemediation = async () =>
	runWithMongoEndpoint(null, async () => {
		const hold = await readRepairHold().catch(() => null);
		if (repairHoldActive(hold, new Date())) return { held: true as const };
		return { held: false as const, result: await runRequiredMigrationRemediation() };
	});
