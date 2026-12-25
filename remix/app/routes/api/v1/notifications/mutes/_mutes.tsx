import { json, readJsonBody } from '~/api/http';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { addNotificationMutes, listNotificationMutes, removeNotificationMutes } from '~/api/utils/notifications/mutes';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

// "Don't show again". Same guard as /api/v1/notifications/settings: the full
// signed-in account, never a scoped token, and only ever its own mutes.

const unauthorized = () => json({ ok: false, error: 'Unauthorized' }, { status: 401 });

// GET ?limit&cursor — what the caller has turned off, newest first.
export const loader = async ({ request }: { request: Request }) => {
	const user = await getCurrentUser(request);
	if (!user) return unauthorized();
	const limit = await enforceRateLimit(request, 'notifications.mutes.read', `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Too many requests. Try again in a minute.' }, rateLimitedResponseInit(limit));
	const params = new URL(request.url).searchParams;
	const result = await listNotificationMutes(user.id, { limit: params.get('limit'), cursor: params.get('cursor') });
	return json(result, { status: result.ok === false ? result.status : 200, headers: { 'Cache-Control': 'private, no-store' } });
};

// POST { mutes: [{ type, subType?, actorId?, label? }] } turns things off.
// DELETE { ids: [...] } or { all: true } turns them back on.
export const action = async ({ request }: { request: Request }) => {
	if (request.method !== 'POST' && request.method !== 'DELETE') {
		return json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET, POST, DELETE' } });
	}
	const user = await getCurrentUser(request);
	if (!user) return unauthorized();
	const limit = await enforceRateLimit(request, 'notifications.mutes', `user:${user.id}`);
	if (!limit.allowed) return json({ ok: false, error: 'Too many changes. Try again in a minute.' }, rateLimitedResponseInit(limit));
	const body = await readJsonBody(request, 64 * 1024);
	const result = request.method === 'DELETE' ? await removeNotificationMutes(user.id, body || {}) : await addNotificationMutes(user.id, body?.mutes);
	return json(result, { status: result.ok === false ? result.status : 200 });
};
