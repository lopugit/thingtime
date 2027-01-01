import { requestWithSignal } from '~/api/http';
import { isForeignSubdomain } from '~/utils/thingtimeHosts';

import { resolvePublicOrigin } from '../auth/publicOrigin';

// Browsers treat every page under thingtime.com as the same site, so a page on
// a person's own `*.u.thingtime.com` server sends the visitor's Thingtime
// cookies. Such a page is someone else's website: its requests run signed out.
// Bearer tokens, which "Login with Thingtime" apps use, are not affected.

const fromForeignSubdomain = (request: Request): boolean => {
	const origin = request.headers.get('Origin');
	if (!origin) return false;
	// A no-referrer page hides its name. Only a sibling host is both.
	if (origin === 'null') return request.headers.get('Sec-Fetch-Site') === 'same-site';
	try {
		return isForeignSubdomain(new URL(origin).hostname) && origin !== resolvePublicOrigin(request).origin;
	} catch {
		return false;
	}
};

export const withoutSiblingSiteCookies = (request: Request): Request => {
	if (!request.headers.has('Cookie') || !fromForeignSubdomain(request)) return request;
	const headers = new Headers(request.headers);
	headers.delete('Cookie');
	return requestWithSignal(request, request.signal, headers);
};
