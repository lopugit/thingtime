import { appAccountThingScopes } from '../apps/accountScopes';
import { patScopeCovers } from '../auth/patScopes';
import type { TokenPermissionId } from '../auth/permissions';

// The permission behind each capability that a saved Action declares.
// http.request and lookup have no matching permission.
const CAPABILITY_PERMISSIONS: Record<string, TokenPermissionId> = {
	'things.read': 'things.read',
	'things.create': 'things.create',
	'things.update': 'things.update',
	'things.delete': 'things.delete',
	'actions.invoke': 'actions.run'
};

/** What a connected app may do on the account, as access token permissions. */
export const appTokenScopes = (granted: string[]): string[] => [...appAccountThingScopes(granted), ...['actions.run', 'lopu.chat'].filter((scope) => granted.includes(scope))];

/** Refuses a token or app that lacks a permission which this Action declares.
 * Unknown permissions count as none. A signed-in account passes null. */
export const actionPermissionFail = (token: { scopes?: readonly string[] } | null | undefined, capabilities: unknown): { ok: false; status: number; error: string } | null => {
	if (!token) return null;
	const missing = (Array.isArray(capabilities) ? capabilities : [])
		.map((entry) => CAPABILITY_PERMISSIONS[entry?.capability])
		.find((permission) => permission && !patScopeCovers([...(token.scopes || [])], permission));
	return missing ? { ok: false, status: 403, error: `This Action uses the ${missing} permission, which this token does not have 🔐` } : null;
};
