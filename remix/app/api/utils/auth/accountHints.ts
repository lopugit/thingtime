import { createCookie } from '~/api/cookies';
import { FIRST_PARTY_SSO_HUB_ORIGINS, SSO_HUB_PRODUCTION } from '~/components/Account/ssoHubOrigins.mjs';
import { isThingtimeHost } from '~/utils/thingtimeHosts';

import { resolveRoster } from './accounts';
import { resolvePublicOrigin } from './publicOrigin';
import type { PublicUser } from './users';

// "Continue as" suggestions: accounts this browser is signed in to on another
// Thingtime deployment. Each deployment answers only for its own sessions, from
// its own host-only cookies, and the browser asks the other built-in origins
// directly (/account-hints/resolve). No cookie is shared across thingtime.com:
// browsers would also send it to the servers people run on *.u.thingtime.com.

// Deliberately slimmer than PublicUser: hints render a "continue as" list for
// a browser that is NOT signed in here, so only what the list paints ships —
// no email, no verification state, no subscription.
export type AccountHintUser = {
	id: string;
	username: string;
	displayName: string;
	avatarUrl: string | null;
};

export type AccountHint = {
	user: AccountHintUser;
	// Deployments this account is live on, newest pointer first.
	origins: Array<{ origin: string; lastSeenAt: string }>;
	// Already signed in on THIS deployment (in the local roster) — the popup
	// skips these; the login page may still show them as shortcuts.
	alreadyHere: boolean;
};

const toHintUser = (user: PublicUser): AccountHintUser => ({
	id: user.id,
	username: user.username,
	displayName: user.displayName,
	avatarUrl: user.avatarUrl ?? null
});

/** The live accounts of this request's own sign-in on this origin. */
export const resolveAccountHints = async (request: Request, alreadyHere: boolean): Promise<AccountHint[]> => {
	const { origin } = resolvePublicOrigin(request);
	const { accounts } = await resolveRoster(request);
	return accounts
		// temporary scratch accounts are per-origin and passwordless — a
		// cross-deployment "continue as" could never complete for them
		.filter((account) => !account.user.temporary)
		.map((account) => ({ user: toHintUser(account.user), origins: [{ origin, lastSeenAt: account.addedAt.toISOString() }], alreadyHere }))
		.sort((a, b) => b.origins[0].lastSeenAt.localeCompare(a.origins[0].lastSeenAt));
};

/** The built-in origins the browser should also ask. Production asks none: its visitors need no answer from a test deployment. */
export const otherHintOrigins = (request: Request): string[] => {
	const { hostname, origin } = resolvePublicOrigin(request);
	if (origin === SSO_HUB_PRODUCTION || !isThingtimeHost(hostname)) return [];
	return FIRST_PARTY_SSO_HUB_ORIGINS.filter((hub) => hub !== origin);
};

// Until January 2027 sign-in wrote a pointer cookie for all of thingtime.com.
const retiredSharedCookie = createCookie('tt_hints', { httpOnly: true, sameSite: 'lax', path: '/' });

/** The Set-Cookie that removes the retired shared cookie from a browser that still has it. */
export const clearRetiredSharedCookie = async (request: Request): Promise<string | null> =>
	isThingtimeHost(resolvePublicOrigin(request).hostname) && /(?:^|;\s*)tt_hints=/.test(request.headers.get('Cookie') ?? '')
		? retiredSharedCookie.serialize('', { maxAge: 0, domain: 'thingtime.com' })
		: null;
