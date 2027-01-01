import { json } from '~/api/http';

import { clearRetiredSharedCookie, otherHintOrigins, resolveAccountHints } from '~/api/utils/auth/accountHints';
import { privateAccountHintsHeaders } from '~/api/utils/auth/accountHintsHeaders';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

// GET /api/v1/auth/account-hints — this browser's own accounts on this origin,
// and the built-in Thingtime origins to ask for more (`unresolved`). Powers the
// auto-login "continue as" popup for signed-out visitors; picking one still
// requires that account's password or passkey. Same-origin only — no CORS
// headers, so no cross-site page can read this browser's suggestions.
export const loader = async ({ request }: { request: Request }) => {
	const limit = await enforceRateLimit(request, 'auth.accountHints', null);
	if (!limit.allowed) {
		const init = rateLimitedResponseInit(limit);
		return json({ ok: false, error: 'Too many requests — take a breather 🌸' }, { ...init, headers: privateAccountHintsHeaders(init.headers) });
	}

	const headers = privateAccountHintsHeaders();
	const cleared = await clearRetiredSharedCookie(request);
	if (cleared) headers.append('Set-Cookie', cleared);
	return json({ ok: true, hints: await resolveAccountHints(request, true), unresolved: otherHintOrigins(request) }, { headers });
};
