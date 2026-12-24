import { resolveOwnedChatGPTPlan } from '~/api/utils/ai/chatgptPlanAdmission';
import { isChatGPTPlanProvider, chatGPTPlanFailure } from '~/api/utils/ai/chatgptPlanScope';
import type { OwnedPlanAdmission } from '~/api/utils/ai/chatgptPlanAdmissionCore';
import { isLopuAccessActor } from '~/api/utils/lopu/accessMode';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { json, readJsonBody, requireJsonContentType } from '~/api/http';

import { getScopedActor } from '~/api/utils/auth/scopedUser';
import { chatReach, readableChats, shownChats } from '~/api/utils/lopu/credentialReach';
import { assertLopuAccess, LOPU_GUEST_CODE, LOPU_GUEST_ERROR, lopuAccessResponse, resolveLopuBilling } from '~/api/utils/lopu/access';
import { hasLopuChatProviderConfigured, lopuChatProviderMode } from '~/api/utils/lopu/chat';
import { createLopuChat, findLopuDirectChat, listLopuChats, lopuDirectChatId, openLopuDirectChat } from '~/api/utils/messenger/lopuChats';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const objectBody = (body: unknown): Record<string, unknown> =>
	body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

// The JSON-only CSRF fence lives in api/http.ts now (every Lopu POST applies
// it); re-exported so the sibling routes keep their import.
export { requireJsonContentType };

// Chat writes fail CLOSED on a limiter outage: an unthrottled client could
// otherwise create MAX_LOPU_CHATS_PER_USER conversations in one go.
export const chatWriteLimitError = (limit: { unavailable?: boolean }): string =>
	limit.unavailable ? 'Lopu cannot check its rate limit right now — try again shortly' : 'Slow down a little 🌸';

// GET /api/v1/lopu/chats?limit= — the caller's Lopu conversations, newest
// activity first, in the same list-entry shape as /api/v1/chats (unread count,
// lastMessage preview, membership) so the messenger sidebar and the Lopu
// page render them from one projection.
export const loader = async ({ request }: { request: Request }) => {
	const actor = await getScopedActor(request, 'lopu.chat'), user = actor?.user;
	if (!user) {
		return json({ ok: false, error: 'Unauthorized' }, { status: 401 });
	}
	const limit = await enforceRateLimit(request, 'lopu.chats', `user:${user.id}`);
	if (!limit.allowed) {
		return json({ ok: false, error: 'Slow down a little 🌸' }, rateLimitedResponseInit(limit));
	}
	const params = new URL(request.url).searchParams;
	const result = await listLopuChats(user.id, { limit: params.get('limit'), allowed: readableChats(actor) });
	if (result.ok === false) {
		return json({ ok: false, error: result.error }, { status: result.status });
	}
	return json({ ...result, chats: await shownChats(actor, result.chats) });
};

// POST /api/v1/lopu/chats — { chatId?, title?, providerId?, model?, effort?, speed? } creates a new
// conversation with Lopu (a one-member messenger group discriminated by
// externalSource.access === 'lopu'). Settings are validated against the model
// catalog or the selected owner-only Secure Vault provider template.
// { direct: true } instead finds-or-creates the caller's fixed 1:1 Lopu chat
// (externalSource.direct): reopening an existing one creates nothing and, like
// listing, is not credit-gated; only a first creation runs the access gate.
export const action = async ({ request }: { request: Request }) => {
	const actor = await getScopedActor(request, 'lopu.chat'), user = actor?.user;
	if (!user) {
		return json({ ok: false, error: 'Unauthorized' }, { status: 401 });
	}
	// a temporary (guest) session never starts a conversation — the same wall
	// the reply, voice and vault routes hold (verified-access design note §1)
	if (user.temporary) return json({ ok: false, error: LOPU_GUEST_ERROR, code: LOPU_GUEST_CODE }, { status: 403 });
	const limit = await enforceRateLimit(request, 'lopu.chats.write', `user:${user.id}`, { failClosed: true });
	if (!limit.allowed) {
		return json({ ok: false, error: chatWriteLimitError(limit) }, rateLimitedResponseInit(limit));
	}
	const unsupported = requireJsonContentType(request);
	if (unsupported) return unsupported;
	const body = objectBody(await readJsonBody(request, 16 * 1024));
	if (body.direct !== undefined && typeof body.direct !== 'boolean') return json({ ok: false, error: 'direct must be a boolean' }, { status: 400 });
	const direct = body.direct === true;
	if (direct) {
		const outside = await chatReach(actor, lopuDirectChatId(user.id));
		if (outside) return json({ ok: false, error: outside.error }, { status: outside.status });
		const found = await findLopuDirectChat(user.id);
		if (found) return found.ok === false ? json({ ok: false, error: found.error }, { status: found.status }) : json(found);
	}
	let ownedPlan: OwnedPlanAdmission | null = null;
	if (isChatGPTPlanProvider(body.providerId)) {
		try { ownedPlan = (await resolveOwnedChatGPTPlan(request, user.id, body.providerId)).admission; }
		catch (error) { return json({ ok: false, ...chatGPTPlanFailure(error) }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } }); }
	}
	// the access gate: verified access, and credits when the conversation
	// will run on Thingtime's keys (a pinned vault provider bills the viewer)
	const billing = resolveLopuBilling({
		vault: typeof body.providerId === 'string' && body.providerId.trim().length > 0,
		mode: lopuChatProviderMode(),
		configured: hasLopuChatProviderConfigured()
	});
	const access = await assertLopuAccess(user, { billing, ownedPlan });
	if (access.ok === false) return lopuAccessResponse(access);
	if (body.accessMode !== undefined && !isLopuAccessActor(await getCurrentUser(request), user.id)) return json({ ok: false, error: 'Change chat access from your first-party account session' }, { status: 403 });
	const result = direct ? await openLopuDirectChat(user.id, body, ownedPlan) : await createLopuChat(user.id, body, undefined, ownedPlan, actor.writer);
	if (result.ok === false) {
		return json({ ok: false, error: result.error }, { status: result.status });
	}
	return json(result);
};
