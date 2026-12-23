import { json, readJsonBody } from '~/api/http';

import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { requireAdmin } from '~/api/utils/auth/requireAdmin';
import { assignUserBadge, listBadgeCandidates, listBadgesForUsers, setUserBadgeVisibility, unassignUserBadge } from '~/api/utils/badges/userBadges';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { viewerOf } from '~/api/utils/things/things';

// The same URL answers differently per signed-in viewer (audiences, hidden
// rows), so no response here may be stored by a shared cache.
const headers = { 'Cache-Control': 'private, no-store' };

// GET /api/v1/users/badges?userIds=<id>,<id>&includeHidden=1 — the badges shown
// beside these users' names, with everything needed to draw them. Works logged
// out. Scoped tokens resolve to no session here and get the anonymous view.
// GET ?candidates=1&q=<text>&cursor=<nextCursor> — the badges an admin can
// assign; the same admin session gate as assigning.
export const loader = async ({ request }: { request: Request }) => {
  const user = await getCurrentUser(request);
  const limit = await enforceRateLimit(request, 'users.badges', user ? `user:${user.id}` : null);
  if (!limit.allowed) return json({ ok: false, error: 'Too many badge reads. Try again shortly.' }, rateLimitedResponseInit(limit));

  const params = new URL(request.url).searchParams;
  if (params.get('candidates') === '1') {
    const gate = await requireAdmin(request);
    if ('error' in gate) return json({ ok: false, error: gate.error.message }, { status: gate.error.status, headers });
    const candidates = await listBadgeCandidates({
      admin: { id: gate.user.id, username: gate.user.username },
      q: params.get('q'),
      cursor: params.get('cursor')
    });
    return candidates.ok === false
      ? json({ ok: false, error: candidates.error }, { status: candidates.status, headers })
      : json(candidates, { headers });
  }
  const result = await listBadgesForUsers({
    viewer: viewerOf(user),
    isAdmin: user?.isAdmin === true,
    userIds: params.getAll('userIds').flatMap((value) => value.split(',')).map((id) => id.trim()),
    includeHidden: params.get('includeHidden') === '1'
  });
  return json(result, { headers });
};

// POST /api/v1/users/badges — { action: 'assign' | 'unassign' | 'visibility' }.
// Assigning is admin-only; showing or hiding belongs to the recipient alone.
export const action = async ({ request }: { request: Request }) => {
  const user = await getCurrentUser(request);
  if (!user) return json({ ok: false, error: 'Unauthorized' }, { status: 401, headers });
  const limit = await enforceRateLimit(request, 'users.badges.write', `user:${user.id}`);
  if (!limit.allowed) return json({ ok: false, error: 'Too many badge changes. Try again shortly.' }, rateLimitedResponseInit(limit));

  const body = await readJsonBody(request, 16 * 1024);
  let result;
  if (body?.action === 'visibility') {
    result = await setUserBadgeVisibility(user.id, { id: body.id, hidden: body.hidden });
  } else if (body?.action === 'assign' || body?.action === 'unassign') {
    const gate = await requireAdmin(request);
    if ('error' in gate) return json({ ok: false, error: gate.error.message }, { status: gate.error.status, headers });
    result = body.action === 'assign'
      ? await assignUserBadge({ admin: { id: gate.user.id, username: gate.user.username }, userId: body.userId, username: body.username, badgeId: body.badgeId })
      : await unassignUserBadge({ id: body.id, userId: body.userId, username: body.username, badgeId: body.badgeId });
  } else {
    return json({ ok: false, error: "action must be 'assign', 'unassign' or 'visibility'" }, { status: 400, headers });
  }
  return result.ok === false
    ? json({ ok: false, error: result.error }, { status: result.status, headers })
    : json(result, { headers });
};
