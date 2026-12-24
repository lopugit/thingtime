import { resolveOwnedChatGPTPlan } from '~/api/utils/ai/chatgptPlanAdmission';
import { isChatGPTPlanProvider, chatGPTPlanFailure } from '~/api/utils/ai/chatgptPlanScope';
import type { OwnedPlanAdmission } from '~/api/utils/ai/chatgptPlanAdmissionCore';
import { isLopuAccessActor } from '~/api/utils/lopu/accessMode';
import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { json, readJsonBody } from '~/api/http';

import { getScopedActor } from '~/api/utils/auth/scopedUser';
import { chatReach, shownChats } from '~/api/utils/lopu/credentialReach';
import { updateLopuChat } from '~/api/utils/messenger/lopuChats';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { chatWriteLimitError, requireJsonContentType } from '../_chats';

// POST /api/v1/lopu/chats/update — { chatId, title?, providerId?, model?, effort?, speed? }.
// Renames the conversation and/or retunes its model settings (validated
// against the catalog; null resets a field to the catalog default). Unlike
// /api/v1/chats/update no system message is inserted.
export const action = async ({ request }: { request: Request }) => {
	const actor = await getScopedActor(request, 'lopu.chat'), user = actor?.user;
	if (!user) {
		return json({ ok: false, error: 'Unauthorized' }, { status: 401 });
	}
	const limit = await enforceRateLimit(request, 'lopu.chats.write', `user:${user.id}`, { failClosed: true });
	if (!limit.allowed) {
		return json({ ok: false, error: chatWriteLimitError(limit) }, rateLimitedResponseInit(limit));
	}
	const unsupported = requireJsonContentType(request);
	if (unsupported) return unsupported;
	const body = await readJsonBody(request, 16 * 1024);
	const input = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
	const outside = await chatReach(actor, input.chatId);
	if (outside) return json({ ok: false, error: outside.error }, { status: outside.status });
	let ownedPlan: OwnedPlanAdmission | null = null;
	if (isChatGPTPlanProvider(input.providerId)) {
		try { ownedPlan = (await resolveOwnedChatGPTPlan(request, user.id, input.providerId)).admission; }
		catch (error) { return json({ ok: false, ...chatGPTPlanFailure(error) }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } }); }
	}
	if (input.accessMode !== undefined && !isLopuAccessActor(await getCurrentUser(request), user.id)) return json({ ok: false, error: 'Change chat access from your first-party account session' }, { status: 403 });
	const result = await updateLopuChat(user.id, input.chatId, input, ownedPlan);
	if (result.ok === false) {
		return json({ ok: false, error: result.error }, { status: result.status });
	}
	return json({ ...result, chat: (await shownChats(actor, [result.chat]))[0] });
};
