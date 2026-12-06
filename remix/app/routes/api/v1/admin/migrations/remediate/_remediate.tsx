import { json } from '~/api/http';
import { withAdminPrivateResponse } from '~/api/utils/admin/adminResponse';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { requireAdmin } from '~/api/utils/auth/requireAdmin';
import { signedJobValid } from '~/api/utils/automation/scheduledDispatch';
import { recordErrorLog } from '~/api/utils/errors/errorLogs';
import type { MigrationFailure } from '~/api/utils/migrations/migrationFailure';
import { getMigration, runMigration } from '~/api/utils/migrations/migrations';
import { REQUIRED_MIGRATION_SOURCES, remediateRequiredMigrations } from '~/api/utils/migrations/requiredMigrations';
import { withHomeIndexRecovery } from '~/api/utils/mongodb/collections';
import { runWithMongoEndpoint } from '~/api/utils/mongodb/endpoint';

// GET  /api/v1/admin/migrations/remediate — signed by the protected controller
//      (the production storage monitor) with the scheduled-job HMAC.
// POST /api/v1/admin/migrations/remediate — a current administrator, same origin.
//
// Runs only the registered, non-destructive, `autoRemediate` migrations that a
// readiness check currently names, then re-reads that check. Unlike the daily
// scheduled jobs this is not day-claimed: the controller calls it whenever it
// observes `migration-required`, and the migration lease serializes overlaps.
export const REMEDIATE_PATH = '/api/v1/admin/migrations/remediate';
const headers = { 'Cache-Control': 'private, no-store' };

const remediate = () =>
	runWithMongoEndpoint(null, () =>
		withHomeIndexRecovery(async () => {
			const result = await remediateRequiredMigrations({
				sources: REQUIRED_MIGRATION_SOURCES,
				getMigration,
				runMigration,
				// No administrator owns a controller run's diagnostic Thing; keep the
				// redacted failure in the admin error log instead of the response.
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
			return json(result, { headers });
		})
	);

export const loader = async ({ request }: { request: Request }) => {
	// A controller call never carries a browser session, data-plane selection
	// or bearer identity; refuse them rather than guess which one applies.
	if (request.headers.has('cookie') || request.headers.has('x-tt-mongo-url') || request.headers.has('authorization'))
		return json({ ok: false, error: 'Forbidden' }, { status: 403, headers });
	const secret = process.env.THINGTIME_CI_ROUTER_SECRET?.trim() || '';
	if (!secret || !signedJobValid(request, REMEDIATE_PATH, new Date(), secret))
		return json({ ok: false, error: 'Unauthorized controller.' }, { status: 401, headers });
	return remediate();
};

export const action = async ({ request }: { request: Request }) =>
	withAdminPrivateResponse(async () => {
		if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, { status: 405, headers });
		if (!isSameOriginAttachmentRequest(request)) return json({ ok: false, error: 'Cross-origin requests are not allowed.' }, { status: 403, headers });
		const gate = await requireAdmin(request);
		if ('error' in gate) return json({ ok: false, error: gate.error.message }, { status: gate.error.status, headers });
		return remediate();
	});
