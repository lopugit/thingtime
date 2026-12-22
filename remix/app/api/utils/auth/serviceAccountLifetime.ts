/** How long a newly minted service-account credential stays valid.

A leaked bearer cannot extend this. Rotation starts a new window only after
the account password checks out. Ninety days is long enough for a backend
integration and short enough that a stolen token is not permanent.
*/
export const SERVICE_ACCOUNT_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 90;

export const serviceAccountExpiresAt = (now = new Date()): Date => new Date(now.getTime() + SERVICE_ACCOUNT_TOKEN_TTL_MS);

/** jose `setExpirationTime` span, at least one second. */
export const serviceAccountExpiresIn = (expiresAt: Date, now = new Date()): string =>
	`${Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000))}s`;
