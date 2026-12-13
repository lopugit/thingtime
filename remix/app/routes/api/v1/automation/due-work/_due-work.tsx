import { json } from '~/api/http';
import { signedJobValid } from '~/api/utils/automation/scheduledDispatch';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { requireAdmin } from '~/api/utils/auth/requireAdmin';
import { runWithMongoEndpoint } from '~/api/utils/mongodb/endpoint';
import type { DueWorkRunResult } from '~/api/utils/automation/dueWorkEngine';

// /api/v1/automation/due-work — run deferred work that is due now.
//
// GET  The scheduler's wake-up (`alarm`) or hourly backup (`sweep`, header
//      `X-Thingtime-Due-Work: sweep`). Signed with the scheduled-job identity
//      over the exact origin, path and a fresh timestamp. The scheduler arms
//      its next one-shot wake-up from the returned `nextDueAt`.
// POST An administrator's Run now (same-origin session): a full sweep.
//
// Responses carry counts and kind ids only: never account ids or content.
export const DUE_WORK_PATH = '/api/v1/automation/due-work';
const noStore = { 'Cache-Control': 'private, no-store' };

type Dependencies = {
	run: (input: { trigger: 'alarm' | 'sweep' | 'manual'; sweep?: boolean }) => Promise<DueWorkRunResult>;
	recordArmed: (at: Date | null) => Promise<void>;
	arm: (at: Date) => Promise<void>;
	secret: () => string;
	isAdmin: (request: Request) => Promise<boolean>;
	sameOrigin: (request: Request) => boolean;
	now?: () => Date;
};

const present = (result: DueWorkRunResult) => ({
	ok: true,
	trigger: result.trigger,
	nextDueAt: result.nextDueAt ? result.nextDueAt.toISOString() : null,
	ran: result.ran,
	failed: result.failed,
	skipped: result.skipped
});

export const createDueWorkHandlers = (dependencies: Dependencies) => ({
	loader: async ({ request }: { request: Request }) => {
		// A scheduler call never carries a browser session, data-plane selection
		// or bearer identity; refuse them rather than guess which one applies.
		if (request.headers.has('cookie') || request.headers.has('x-tt-mongo-url') || request.headers.has('authorization'))
			return json({ ok: false, error: 'Forbidden' }, { status: 403, headers: noStore });
		const secret = dependencies.secret();
		if (!secret || !signedJobValid(request, DUE_WORK_PATH, (dependencies.now ?? (() => new Date()))(), secret))
			return json({ ok: false, error: 'Unauthorized scheduler.' }, { status: 401, headers: noStore });
		const trigger = request.headers.get('x-thingtime-due-work') === 'sweep' ? 'sweep' : 'alarm';
		const result = await dependencies.run({ trigger });
		// The scheduler arms itself from this response; remember what it holds
		// so writers only ask for an earlier wake-up.
		await dependencies.recordArmed(result.nextDueAt).catch(() => undefined);
		return json(present(result), { headers: noStore });
	},
	action: async ({ request }: { request: Request }) => {
		if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, { status: 405, headers: noStore });
		if (!dependencies.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin requests are not allowed.' }, { status: 403, headers: noStore });
		if (!(await dependencies.isAdmin(request))) return json({ ok: false, error: 'Admins only.' }, { status: 403, headers: noStore });
		const result = await dependencies.run({ trigger: 'manual', sweep: true });
		if (result.nextDueAt) await dependencies.arm(result.nextDueAt);
		return json(present(result), { headers: noStore });
	}
});

const handlers = createDueWorkHandlers({
	// Due work always lives on the home data plane.
	run: async (input) => {
		const { runDueWork } = await import('~/api/utils/automation/dueWork');
		return runWithMongoEndpoint(null, () => runDueWork(input));
	},
	recordArmed: async (at) => (await import('~/api/utils/automation/dueWork')).recordSchedulerArmed(at),
	arm: async (at) => (await import('~/api/utils/automation/dueWork')).armDueWork(at),
	secret: () => process.env.THINGTIME_CI_ROUTER_SECRET?.trim() || '',
	isAdmin: async (request) => !('error' in (await requireAdmin(request))),
	sameOrigin: isSameOriginAttachmentRequest
});

export const loader = handlers.loader;
export const action = handlers.action;
