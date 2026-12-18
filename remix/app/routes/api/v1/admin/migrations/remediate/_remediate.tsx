import { json } from '~/api/http';
import { withAdminPrivateResponse } from '~/api/utils/admin/adminResponse';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { requireAdmin } from '~/api/utils/auth/requireAdmin';
import { signedJobValid } from '~/api/utils/automation/scheduledDispatch';
import { runRequiredMigrationRemediation } from '~/api/utils/migrations/remediateRequired';

// GET  /api/v1/admin/migrations/remediate — signed by the protected controller
//      (the production storage monitor) with the scheduled-job HMAC.
// POST /api/v1/admin/migrations/remediate — a current administrator, same origin.
//
// Runs only the registered, non-destructive, `autoRemediate` migrations that a
// readiness check currently names, then re-reads that check. Unlike the daily
// scheduled jobs this is not day-claimed: the controller calls it whenever it
// observes `migration-required`, and the migration lease serializes overlaps.
// The due-work engine runs the same pass on its own when a health read finds
// `migration-required` (see automation/dueWork.ts), so this route is the
// controller's and administrator's explicit path, not the only one.
export const REMEDIATE_PATH = '/api/v1/admin/migrations/remediate';
const headers = { 'Cache-Control': 'private, no-store' };

const remediate = async () => json(await runRequiredMigrationRemediation(), { headers });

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
