import { scopeCovers } from './scopes';
import { PAT_ACCOUNT_SCOPE_CATALOG, PAT_CAPABILITY_SCOPE_CATALOG } from '../auth/patScopes';

// Preserve the historical `things` picker grant. Account permissions have an
// explicit, separate namespace, so no pre-existing app token gains access.
export const appAccountThingScopes = (granted: string[]): string[] =>
  PAT_ACCOUNT_SCOPE_CATALOG.map((scope) => scope.id).filter((scope) => scopeCovers(granted, `account.${scope}`));

// Capabilities keep one id on both screens; everything else is `account.<id>`.
const appScopeId = (scope: string) => PAT_CAPABILITY_SCOPE_CATALOG.some((entry) => entry.id === scope) ? scope : `account.${scope}`;

export const appAccountAllows = (granted: string[], required: string | string[]): boolean =>
  (Array.isArray(required) ? required : [required]).every((scope) => scopeCovers(granted, appScopeId(scope)));
