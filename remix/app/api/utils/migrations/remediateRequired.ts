import { recordErrorLog } from '../errors/errorLogs';
import type { MigrationFailure } from './migrationFailure';
import { getMigration, runMigration } from './migrations';
import { REQUIRED_MIGRATION_SOURCES, remediateRequiredMigrations } from './requiredMigrations';
import { withHomeIndexRecovery } from '../mongodb/collections';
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
			return result;
		})
	);
