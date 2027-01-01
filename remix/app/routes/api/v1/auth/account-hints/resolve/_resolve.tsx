import { json } from '~/api/http';

import { resolveAccountHints } from '~/api/utils/auth/accountHints';
import { privateAccountHintsHeaders } from '~/api/utils/auth/accountHintsHeaders';
import { isThingtimeHost } from '~/utils/thingtimeHosts';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

// Thingtime's own pages (plus localhost dev, which is same-site across ports)
// may read this cross-origin WITH credentials. Anything else, including a
// person's own *.u.thingtime.com page, gets no CORS headers.
const corsHeadersFor = (request: Request): Record<string, string> => {
	const origin = request.headers.get('Origin');
	if (!origin) return { Vary: 'Origin' };
	let hostname = '';
	try {
		hostname = new URL(origin).hostname;
	} catch {
		return { Vary: 'Origin' };
	}
	const allowed =
		isThingtimeHost(hostname) ||
		hostname === 'localhost' ||
		hostname === '127.0.0.1';
	if (!allowed) return { Vary: 'Origin' };
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Credentials': 'true',
		Vary: 'Origin'
	};
};

// GET /api/v1/auth/account-hints/resolve — another Thingtime deployment's page
// (same site, so this origin's own cookies arrive) asks THIS deployment which
// accounts the browser is signed in to here. Each environment answers only for
// its own sessions; the user's browser assembles the full picture. Read-only.
export const loader = async ({ request }: { request: Request }) => {
	const cors = corsHeadersFor(request);
	const limit = await enforceRateLimit(request, 'auth.hintsResolve', null);
	if (!limit.allowed) {
		const init = rateLimitedResponseInit(limit);
		return json({ ok: false, error: 'Too many requests — take a breather 🌸' }, { ...init, headers: privateAccountHintsHeaders(init.headers, cors) });
	}

	const hints = await resolveAccountHints(request, false);
	return json({ ok: true, hints }, { headers: privateAccountHintsHeaders(cors) });
};
