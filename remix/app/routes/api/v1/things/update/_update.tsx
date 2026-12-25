import { drawnThings } from '~/api/utils/actions/renderedRun';
import { JSON_BODY_WITHOUT_APPLICATION_LIMIT, json } from '~/api/http';

import { actorCors, actorPat, actorUser, resolveActor } from '~/api/utils/auth/resolveActor';
import { appDataPreflight, readJsonBodyWithCors } from '~/api/utils/apps/cors';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { ownProgramEdit } from '~/api/utils/actions/ownProgramEdit';
import { updateThing, viewerOf } from '~/api/utils/things/things';

// POST /api/v1/things/update — { id, crystal?, extended?, visibility?, tags? }
// — update your own thing. Crystal patches merge over the existing crystal and
// are re-validated against the thing's schemas; extended replaces as a whole
// value (null clears it), with the same storage validation as /things.
// App tokens update only inside their namespace: acl-clamped, byte-delta
// charged, per-(user, app) rate limited.
export const action = async ({ request }: { request: Request }) => {
  const preflight = appDataPreflight(request);
  if (preflight) return preflight;

  const actor = await resolveActor(request, { thingsScope: 'things.update' });
  if (actor instanceof Response) return actor;
  if (actor.kind === 'anonymous') {
    return json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const user = actorUser(actor)!;
  const app = actor.kind === 'app' ? actor.scope : null;
  const cors = actorCors(actor);

  {
    const limit = await enforceRateLimit(request, actor.kind === 'app' ? 'appData.write' : user.accountKind === 'service' ? 'things.write.service' : 'things.write', actor.kind === 'app' ? actor.rateIdentity : `user:${user.id}`);
    if (!limit.allowed) {
      const init = rateLimitedResponseInit(limit);
      return json(
        { ok: false, error: 'Writing too fast — take a breather 🌸' },
        { ...init, headers: { ...init.headers, ...cors } }
      );
    }
  }

  const body: any = await readJsonBodyWithCors(request, JSON_BODY_WITHOUT_APPLICATION_LIMIT, cors);
  const result = await updateThing(
    viewerOf(user, actorPat(actor)),
    body?.id,
    {
      thingtime: body?.thingtime,
      crystal: body?.crystal,
      extended: body?.extended,
      acl: body?.acl,
      visibility: body?.visibility,
      tags: body?.tags,
      tokenAcl: body?.tokenAcl,
      tokenAclRevision: body?.tokenAclRevision,
      expectedTokenAclRevision: body?.expectedTokenAclRevision,
      // folderId only when present — undefined means "leave it filed where it is"
      ...(body && typeof body === 'object' && 'folderId' in body ? { folderId: body.folderId } : {})
    },
    {
      ownerPostWrite: actor.kind === 'user',
      ownProgramEdit: ownProgramEdit(request, actor, user),
      needsReview: !!body?.needsReview,
      replaceCrystal: body?.replaceCrystal === true,
      expectedAclRevision: body?.expectedAclRevision,
      expectedUpdatedAt: body?.expectedUpdatedAt
    },
    app
  );

  if (result.ok === false) {
    return json({ ok: false, error: result.error }, { status: result.status, headers: cors });
  }
  return json({ ok: true, thing: result.thing, post: result.post, ...(actor.kind === 'user' ? await drawnThings(user.id, [result.thing]) : {}) }, { headers: cors });
};
