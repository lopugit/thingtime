import { json, readJsonBody, requireJsonContentType } from '~/api/http';

import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { deriveWebAuthnParams, describePasskeyEnvironment, passkeyLabel } from '~/api/utils/auth/passkeys';
import { resolvePublicOrigin } from '~/api/utils/auth/publicOrigin';
import {
	createSignInAlias,
	deleteSignInAlias,
	listSignInAliases,
	renameSignInAlias,
	setPasskeySignInAlias,
	signInAliasesAvailable,
	type PublicSignInAlias
} from '~/api/utils/auth/signInAliases';
import type { PublicUser } from '~/api/utils/auth/users';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';

const MAX_BODY_BYTES = 16 * 1024;
const PRIVATE = { 'Cache-Control': 'private, no-store' };

// Private: the aliases plus the label new passkeys use and that the browser's
// WebAuthn Signal API can apply to this account's existing passkeys. The user
// handle is this environment's own account id, so a relabel never reaches
// another environment's passkeys.
const view = (request: Request, user: PublicUser, aliases: PublicSignInAlias[]) => {
	const label = passkeyLabel(user, aliases);
	return {
		ok: true,
		username: user.username,
		// Aliases belong to this account environment only (production and
		// development keep separate accounts).
		environment: describePasskeyEnvironment(request),
		aliases,
		passkeys: {
			rpId: deriveWebAuthnParams(request).rpID,
			userHandle: Buffer.from(String(user.id), 'utf8').toString('base64url'),
			name: label.name,
			displayName: label.displayName
		}
	};
};

const signedInUser = async (request: Request) => {
	const user = await getCurrentUser(request);
	if (!user) return { response: json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: PRIVATE }) };
	if (!signInAliasesAvailable(user)) return { response: json({ ok: false, error: 'Sign-in aliases need a full Thingtime account' }, { status: 403, headers: PRIVATE }) };
	return { user };
};

// GET /api/v1/auth/sign-in-aliases — the session account's sign-in aliases.
export const loader = async ({ request }: { request: Request }) => {
	const { user, response } = await signedInUser(request);
	if (!user) return response;
	return json(view(request, user, await listSignInAliases(user)), { headers: PRIVATE });
};

// POST /api/v1/auth/sign-in-aliases
//   { operation: 'create', alias }       → add `<username>-<alias>`
//   { operation: 'rename', id, alias }   → rename one alias in place (1.1)
//   { operation: 'delete', id }          → remove one alias
//   { operation: 'passkey-name', id }    → name new passkeys after an alias (null = username)
// Same-origin JSON only (the content type is the CSRF fence). An alias never weakens sign-in: the account password (and
// email 2FA when enabled) still decide every password sign-in.
export const action = async ({ request }: { request: Request }) => {
	const { user, response } = await signedInUser(request);
	if (!user) return response;

	const origin = resolvePublicOrigin(request).origin;
	const requestOrigin = request.headers.get('Origin');
	if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || (requestOrigin && requestOrigin !== origin)) {
		return json({ ok: false, error: 'Use the same Thingtime origin.' }, { status: 403, headers: PRIVATE });
	}

	const notJson = requireJsonContentType(request);
	if (notJson) return notJson;

	const limit = await enforceRateLimit(request, 'auth.signInAliases', user.id);
	if (!limit.allowed) return json({ ok: false, error: 'Too many alias changes — take a breather 🌸' }, rateLimitedResponseInit(limit));

	const body = await readJsonBody(request, MAX_BODY_BYTES);
	const operation = body?.operation;
	const result =
		operation === 'create'
			? await createSignInAlias(user, body?.alias)
			: operation === 'rename'
				? await renameSignInAlias(user, body?.id, body?.alias)
				: operation === 'delete'
					? await deleteSignInAlias(user, body?.id)
					: operation === 'passkey-name'
						? await setPasskeySignInAlias(user, body?.id ?? null)
						: ({ ok: false, status: 400, error: 'operation must be create, rename, delete or passkey-name' } as const);
	if (result.ok === false) return json({ ok: false, error: result.error }, { status: result.status, headers: PRIVATE });
	return json(view(request, user, result.aliases), { headers: PRIVATE });
};
