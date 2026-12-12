// Client-safe sign-in alias naming rules, shared by the server module
// (`signInAliases.ts`), the Settings → Security section and registration.
// Keep this file free of server imports: the browser bundle loads it.

export const SIGN_IN_ALIASES_FEATURE = 'api.auth-sign-in-aliases';
// Published contract version. 1.1 added `rename`; every other operation still
// works against a 1.0 server, so the client requires 1.0 for those.
export const SIGN_IN_ALIASES_VERSION = '1.1.0';
export const SIGN_IN_ALIASES_BASE_VERSION = '1.0.0';
export const SIGN_IN_ALIASES_PATH = '/api/v1/auth/sign-in-aliases';

export const USERNAME_HYPHEN_ERROR = 'Usernames can’t contain “-”. A hyphen starts a sign-in alias, like yourname-dev.';

export type PublicSignInAlias = {
	id: string;
	alias: string;
	signInName: string;
	passkeyName: boolean;
	createdAt: string | null;
	lastUsedAt: string | null;
};

const ALIAS_PATTERN = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;

/** Lowercased alias, or null when it is not a valid alias. */
export const normalizeSignInAlias = (value: unknown): string | null => {
	if (typeof value !== 'string') return null;
	const alias = value.trim().toLowerCase();
	return ALIAS_PATTERN.test(alias) ? alias : null;
};

/** The complete sign-in name: `<username>-<alias>`. */
export const signInAliasName = (username: string, alias: string) => `${username.trim().toLowerCase()}-${alias}`;

export const usernameHasHyphen = (value: unknown) => typeof value === 'string' && value.includes('-');

/** The name a new passkey is saved under: the chosen alias, else the username. */
export const passkeyUserNameFor = (username: string, aliases: PublicSignInAlias[]): string =>
	aliases.find((alias) => alias.passkeyName)?.signInName || username;
