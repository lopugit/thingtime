import { getCurrentUser } from './getCurrentUser';
import { connectedAppPat, patCapabilityLive, resolvePatCapabilityActor, type PatContext } from './patTokens';
import { resolveAppToken } from '../apps/appTokens';
import { scopeCovers } from '../apps/scopes';
import type { PublicUser } from './users';
import type { CapabilityPermissionId } from './permissions';

export type ScopedActor =
  | { user: PublicUser; kind: 'account' }
  // A connected app; `pat` holds what it was granted on the account's Things.
  | { user: PublicUser; kind: 'app'; pat: PatContext }
  // A personal access token holding the literal capability scope (Settings →
  // Token minter, agent requests, MCP connections). Callers that build a
  // Things viewer must thread `pat` into viewerOf so its fences still apply.
  | { user: PublicUser; kind: 'pat'; pat: PatContext };

// Explicit per-route opt-in, never a change to getCurrentUser. OAuth grants
// and personal access tokens cannot mint credentials, edit account security,
// or access unrelated APIs: each only reaches routes that ask for a scope it
// was granted.
export const getScopedActor = async (request: Request, required: CapabilityPermissionId): Promise<ScopedActor | null> => {
  const user = await getCurrentUser(request);
  if (user) return { user, kind: 'account' };
  const app = await resolveAppToken(request);
  if (app) {
    if (app.sandbox || !scopeCovers(app.scopes, required)) return null;
    const origin = request.headers.get('Origin');
    if (origin && origin !== app.origin) return null;
    return { user: app.user, kind: 'app', pat: connectedAppPat(app) };
  }
  const pat = await resolvePatCapabilityActor(request, required);
  return pat ? { user: pat.user, kind: 'pat', pat: pat.pat } : null;
};

/** Whether an admitted credential still holds: asked again during work that takes a while. */
export const scopedActorLive = async (request: Request, actor: ScopedActor, required: CapabilityPermissionId): Promise<boolean> => {
  if (actor.kind === 'account') return true;
  if (actor.kind === 'pat') return patCapabilityLive(actor.pat, actor.user.id, required);
  const app = await resolveAppToken(request);
  return !!app && app.jti === actor.pat.jti && scopeCovers(app.scopes, required);
};

// Preserve the existing user-only interface where full-account authority is
// not needed. Callers that distinguish credentials must retain actor.kind.
export const getScopedUser = async (request: Request, required: CapabilityPermissionId) =>
  (await getScopedActor(request, required))?.user ?? null;
