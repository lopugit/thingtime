// The names server code reads from the admin vault, in plain words. A name
// outside this list is fine: integrations can use any saved secret.
export const ADMIN_SECRET_USES: ReadonlyMap<string, string> = new Map([
	['domains-cloudflare-dns', 'Your domain (Cloudflare DNS token)'],
	['google-mail-oauth', 'Google Mail sign-in'],
	['iOS TestFlight credentials', 'iOS releases'],
	['iOS TestFlight policy', 'iOS releases'],
	['portable-backup-destinations', 'Backups']
]);

const CONNECTION = /^connections-([a-z0-9]+)-oauth$/;

export const adminSecretUse = (name: string): string | null => {
	const known = ADMIN_SECRET_USES.get(name);
	if (known) return known;
	const provider = CONNECTION.exec(name)?.[1];
	return provider ? `Connections: ${provider[0].toUpperCase()}${provider.slice(1)} sign-in` : null;
};

/**
 * A sign-in bundle holds one entry per environment and origin. Typing over it
 * would drop the others, so it is replaced through the file import, which merges.
 */
export const adminSecretIsBundle = (name: string): boolean => CONNECTION.test(name) || name === 'google-mail-oauth';
