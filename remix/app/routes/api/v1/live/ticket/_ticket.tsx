import { json } from '~/api/http';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { resolveDeviceActor } from '~/api/utils/devices/deviceAuth';
import { createLiveTicket, type LiveConnection } from '~/api/utils/live/liveLink';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const headers = { 'Cache-Control': 'private, no-store' };

// POST /api/v1/live/ticket - one short-lived ticket for the caller's own live
// link. The credential decides the owner, role and device; nothing in the
// request can name another.
export const action = async ({ request }: { request: Request }) => {
	if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers });
	const device = await resolveDeviceActor(request);
	const user = device ? null : await getCurrentUser(request);
	if (!device && !user) return json({ ok: false, error: 'Unauthorized' }, { status: 401, headers });
	if (user && user.accountKind !== 'user') return json({ ok: false, error: 'The live link requires a full Thingtime account' }, { status: 403, headers });
	const limit = await enforceRateLimit(request, 'live.ticket', device ? `device:${device.sessionId}` : `user:${user!.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Live connections are opening too quickly' }, rateLimitedResponseInit(limit));
	const connection: LiveConnection = device ? { role: 'device', deviceId: device.deviceId } : { role: 'viewer' };
	const link = await createLiveTicket(device ? device.userId : user!.id, connection);
	return json(link ? { ok: true, enabled: true, ...link } : { ok: true, enabled: false }, { headers });
};
