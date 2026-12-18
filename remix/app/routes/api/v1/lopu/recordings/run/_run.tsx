import { scheduledJobSecret } from '~/api/utils/automation/scheduledJobSecret';
import { recordScheduledPassResult } from '~/api/utils/automation/scheduledRunContext';
import { timingSafeEqual } from 'node:crypto';
import { json } from '~/api/http';
import { requireAdmin } from '~/api/utils/auth/requireAdmin';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { runWithMongoEndpoint } from '~/api/utils/mongodb/endpoint';
import { runDueWork } from '~/api/utils/automation/dueWork';

const headers = { 'Cache-Control': 'private, no-store' };
const cronAuthorized = (request: Request) => {
	const secret = scheduledJobSecret()?.trim();
	if (!secret) return false;
	const provided = Buffer.from(request.headers.get('authorization') || '');
	const expected = Buffer.from(`Bearer ${secret}`);
	return provided.length === expected.length && timingSafeEqual(provided, expected);
};

// The daily scheduled job and the administrator's manual run are now just two
// more triggers of the due-work engine (automation/dueWork.ts): one full sweep
// of everything due, with each kind isolated so a provider failure can never
// starve storage repair or reminders. The response keeps its legacy count keys.
const LEGACY_KEYS = {
	'storage-recovery': 'storageRecovery',
	'recording-reminders': 'reminders',
	'lopu-reminders': 'scheduledReminders',
	'recording-jobs': 'recordings',
	'recording-handoffs': 'handoffs',
	'recording-scan': 'scan'
} as const;

const run = async () =>
	runWithMongoEndpoint(null, async () => {
		const result = await runDueWork({ trigger: 'manual', sweep: true });
		const legacy: Record<string, unknown> = {};
		for (const [kind, key] of Object.entries(LEGACY_KEYS)) {
			const counts = result.ran[kind as keyof typeof LEGACY_KEYS];
			if (counts) legacy[key] = counts;
			else if (result.failed.includes(kind as keyof typeof LEGACY_KEYS)) legacy[key] = { unavailable: true };
		}
		recordScheduledPassResult('/api/v1/lopu/recordings/run', legacy);
		return json({ ok: true, ...legacy, dueWork: { failed: result.failed, skipped: result.skipped, nextDueAt: result.nextDueAt?.toISOString() ?? null } }, { headers });
	});

export const loader = async ({ request }: { request: Request }) => {
	if (!cronAuthorized(request)) return json({ ok: false, error: 'Unauthorized scheduler.' }, { status: 401, headers });
	return run();
};

export const action = async ({ request }: { request: Request }) => {
	if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, { status: 405, headers });
	if (!isSameOriginAttachmentRequest(request)) return json({ ok: false, error: 'Cross-origin requests are not allowed.' }, { status: 403, headers });
	const gate = await requireAdmin(request);
	if ('error' in gate) return json({ ok: false, error: gate.error.message }, { status: gate.error.status, headers });
	return run();
};
