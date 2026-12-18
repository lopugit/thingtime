import { json, readJsonBody } from '~/api/http';

import { getCurrentUser } from '~/api/utils/auth/getCurrentUser';
import { resolveThingsActor } from '~/api/utils/auth/patTokens';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { listPostViewers, recordPostViews } from '~/api/utils/things/views';
import { friendIdsOf } from '~/api/utils/users/social';
import { normalizeViewReporting } from '~/utils/viewReporting';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

type ViewsLoaderDependencies = {
  resolveActor: typeof resolveThingsActor;
  rateLimit: typeof enforceRateLimit;
  listViewers: typeof listPostViewers;
};

// GET /api/v1/things/views?postId=&sort=recent|views&cursor=&limit=
// Owner-only: who viewed one of the caller's posts and how many times. Rows
// cover signed-in viewers who report views normally; everyone anonymous
// (logged out, or who chose anonymous/don't-report) is only ever a total.
// The first page carries the summary; later pages pass the opaque cursor.
export const createViewsLoader = (overrides: Partial<ViewsLoaderDependencies> = {}) => {
  const dependencies: ViewsLoaderDependencies = {
    resolveActor: resolveThingsActor,
    rateLimit: enforceRateLimit,
    listViewers: listPostViewers,
    ...overrides
  };
  return async ({ request }: { request: Request }) => {
    const auth = await dependencies.resolveActor(request, 'things.read');
    if (auth.ok === false) return json({ ok: false, error: auth.error }, { status: auth.status, headers: PRIVATE_HEADERS });
    const user = auth.actor.user;
    if (!user) return json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: PRIVATE_HEADERS });

    const limit = await dependencies.rateLimit(request, 'things.views.read', `user:${user.id}`, { failClosed: true });
    if (!limit.allowed) {
      const init = rateLimitedResponseInit(limit);
      return json({ ok: false, error: 'Too many requests — try again in a moment' }, { ...init, headers: { ...init.headers, ...PRIVATE_HEADERS } });
    }

    const url = new URL(request.url);
    const result = await dependencies.listViewers(
      { id: user.id },
      {
        postId: url.searchParams.get('postId') ?? undefined,
        sort: url.searchParams.get('sort') ?? undefined,
        cursor: url.searchParams.get('cursor') ?? undefined,
        limit: url.searchParams.get('limit') ?? undefined
      }
    );
    if (result.ok === false) return json({ ok: false, error: result.error }, { status: result.status, headers: PRIVATE_HEADERS });
    return json(result, { headers: PRIVATE_HEADERS });
  };
};

export const loader = createViewsLoader();

// POST /api/v1/things/views — { events: [{ id, dwellMs?, ratio?, pos? }] } —
// record post view/impression telemetry (batched by the client, beacon-safe).
// Works logged out: anonymous viewers dedup on a salted hash of ip+UA. The
// server treats every field as hostile — see views.ts for the anti-bot /
// anti-manipulation layers (dedup by viewer identity, self-view drop, dwell
// clamps, visibility checks, rate limit). A signed-in viewer's own View
// reporting choice (standard / anonymous / none) decides how — or whether —
// their views are stored.
export const action = async ({ request }: { request: Request }) => {
  const user = await getCurrentUser(request);
  const limit = await enforceRateLimit(request, 'things.views', user ? `user:${user.id}` : null);
  if (!limit.allowed) {
    // view telemetry is fire-and-forget on the client — 429 with no drama
    return json({ ok: false, error: 'Too many view reports' }, rateLimitedResponseInit(limit));
  }

  const viewReporting = user ? normalizeViewReporting(user.viewReporting) : 'standard';
  // "Don't report my views": nothing is read or stored for this batch
  if (viewReporting === 'none') return json({ ok: true, counted: 0 });

  const body = await readJsonBody(request, 64 * 1024);
  const viewer = user ? { id: user.id, username: user.username, viewReporting } : null;
  // friends-only posts count views from actual friends
  const friendIds = user ? await friendIdsOf(user.id) : undefined;
  const result = await recordPostViews(request, viewer, body?.events, friendIds);
  return json({ ok: true, counted: result.counted });
};
