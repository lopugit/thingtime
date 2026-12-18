import { evaluatedAcl, prepareRelationalAcls } from './relationalAcl';
import { groupIdsOf } from '../users/social';
import { findUsersByIds } from '../auth/users';
import { createHash, randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { normalizeViewReporting } from '~/utils/viewReporting';
import { effectiveProfileMediaUrl } from '~/utils/profileMediaUrl';
import { ANONYMOUS_USER_NAME } from '~/utils/userIdentity';

import { getPostViewsCollection, getThingsCollection } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { getRequestIp } from '../rateLimit/enforce';
import { aclAllows, aclFromVisibility, ACL_ALL, ACL_INHERIT } from '~/schemas/registry';
import type { AclViewer } from '~/schemas/registry';

// Post view telemetry: one postViews doc per (postId, viewerKey), so the
// public "views" number is UNIQUE VIEWERS — the manipulation-resistant count
// (replaying events only bumps impressions, which the rate limiter bounds;
// inflating uniques needs distinct accounts or distinct IP+UA pairs).
//
// Anti-bot / anti-manipulation layers, server side (the client is untrusted):
//   1. rate limit `things.views` per user-or-hashed-IP (route-level)
//   2. unique (postId, viewerKey) dedup — the count that matters can't be
//      replayed from one identity
//   3. owner self-views dropped entirely (owners can't inflate their own posts)
//   4. anonymous events without a plausible User-Agent are dropped
//   5. dwell clamped per event, event batch capped, unknown posts and posts
//      the viewer can't see are dropped (no probing private posts either —
//      a view write is only accepted where a read would succeed)
//   6. anonymous identities are salted sha256(ip|ua) — no raw IP at rest
//
// The client adds its own honesty layers (>=50% visible for >=1s, one event
// per post per pageview, navigator.webdriver skip) but nothing here trusts it.
//
// Viewer privacy (Settings → Profile → Privacy → View reporting, see
// utils/viewReporting): `standard` (default) stores `user:<id>` rows that the
// post author can list; `anonymous` stores a per-post `anon:` hash with no
// account id (indistinguishable from logged-out viewers) and folds any older
// identified row for that post into it; `none` records nothing. Switching to
// anonymous/none also folds the viewer's whole identified history
// (foldIdentifiedViews), and the author's list re-checks every viewer's
// current choice so a race can never reveal someone who opted out.

const MAX_EVENTS_PER_BATCH = 50;
const MAX_DWELL_MS_PER_EVENT = 120_000;
const MIN_ANON_UA_CHARS = 8;
// Obfuscation salt for at-rest anon keys (env-overridable). Not a secret in
// the auth sense — it just makes offline IP enumeration non-trivial.
const ANON_SALT = process.env.VIEWS_HASH_SALT || 'tt-views-v1';

export type ViewEventInput = { id?: unknown; dwellMs?: unknown; ratio?: unknown; pos?: unknown };

type CleanEvent = { id: string; dwellMs: number; ratio: number; pos: number | null };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const sanitizeEvents = (raw: unknown): CleanEvent[] => {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, CleanEvent>();
  for (const entry of raw.slice(0, MAX_EVENTS_PER_BATCH)) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, dwellMs, ratio, pos } = entry as ViewEventInput;
    if (typeof id !== 'string' || !id.trim() || id.length > 128) continue;
    const clean: CleanEvent = {
      id: id.trim(),
      dwellMs: typeof dwellMs === 'number' && Number.isFinite(dwellMs) ? clamp(Math.floor(dwellMs), 0, MAX_DWELL_MS_PER_EVENT) : 0,
      ratio: typeof ratio === 'number' && Number.isFinite(ratio) ? clamp(ratio, 0, 1) : 0,
      pos: typeof pos === 'number' && Number.isFinite(pos) ? clamp(pos, 0, 1) : null
    };
    // same post twice in one batch: merge (sum dwell, max ratio, last pos)
    const prior = byId.get(clean.id);
    if (prior) {
      prior.dwellMs = clamp(prior.dwellMs + clean.dwellMs, 0, MAX_DWELL_MS_PER_EVENT);
      prior.ratio = Math.max(prior.ratio, clean.ratio);
      prior.pos = clean.pos ?? prior.pos;
    } else {
      byId.set(clean.id, clean);
    }
  }
  return [...byId.values()];
};

export const viewerKeyFor = (
  request: Request,
  viewerId: string | null
): { key: string; userId: string | null } | null => {
  if (viewerId) return { key: `user:${viewerId}`, userId: viewerId };
  const ua = request.headers.get('user-agent')?.trim() || '';
  if (ua.length < MIN_ANON_UA_CHARS) return null; // UA-less clients are bots until proven otherwise
  const ip = getRequestIp(request);
  const digest = createHash('sha256').update(`${ANON_SALT}|${ip}|${ua}`).digest('hex');
  return { key: `anon:${digest}`, userId: null };
};

// Minimal standalone visibility check (views.ts must not import things.ts —
// things.ts imports resolveViewStats below). Mirrors doc-level canView for
// top-level posts: owner always sees; tt:inherit posts are skipped (attached
// things aren't view-tracked surfaces); legacy visibility derives an acl.
const viewableByViewer = (doc: any, viewer: AclViewer & { friendIds?: ReadonlySet<string> }): boolean => {
  const ownerId = String(doc.ownerId || '');
  if (viewer?.id && viewer.id === ownerId) return true;
  const relational = doc.aclGeneration ? evaluatedAcl(doc, viewer) : null;
  if (doc.aclGeneration && !relational) return false;
  const acl: string[] = relational || (Array.isArray(doc.acl) && doc.acl.length
    ? doc.acl
    : aclFromVisibility(doc.visibility) || [ACL_ALL]);
  if (acl.includes(ACL_INHERIT)) return false;
  return aclAllows(acl, viewer, ownerId);
};

export type RecordViewsResult = { ok: true; counted: number };

// A signed-in viewer who reports anonymously gets one stable key per post: it
// still dedups their repeat views (unique counts stay honest) but carries no
// account id and cannot be joined across posts without the salt.
export const anonymousViewerKeyFor = (userId: string, postId: string): string =>
  `anon:${createHash('sha256').update(`${ANON_SALT}|viewer|${userId}|${postId}`).digest('hex')}`;

const FOLD_BATCH = 500;
const FOLD_CLAIM_STALE_MS = 5 * 60_000;

const isDuplicateKeyError = (err: any) =>
  err?.code === 11000 || (Array.isArray(err?.writeErrors) && err.writeErrors.length > 0 && err.writeErrors.every((e: any) => e?.code === 11000));

// Rewrite a viewer's identified rows (`user:<id>`) as per-post anonymous rows,
// keeping every count: impressions and dwell add into the anonymous row, the
// earliest first-view and latest last-view win. Rows are claimed with a run
// id before they are folded so two concurrent folds (two tabs saving the
// setting, a view batch racing the settings save) never double-add a row;
// a claim left by a crashed run becomes claimable again after a few minutes.
// `postIds` narrows the fold to the posts in one view batch.
export const foldIdentifiedViews = async (userId: string, postIds?: readonly string[]): Promise<number> => {
  if (!userId || isCustomMongoEndpointActive()) return 0;
  if (postIds && !postIds.length) return 0;
  const postViews = await getPostViewsCollection();
  const runId = randomUUID();
  let folded = 0;
  for (;;) {
    const claimable: Record<string, unknown> = {
      // $type keeps the query inside the partial { userId } index
      userId: { $eq: userId, $type: 'string' },
      ...(postIds ? { postId: { $in: [...postIds] } } : {}),
      $or: [{ foldRun: { $exists: false } }, { foldAt: { $lt: new Date(Date.now() - FOLD_CLAIM_STALE_MS) } }]
    };
    const candidates = await postViews.find(claimable as any).project({ _id: 1 }).limit(FOLD_BATCH).toArray();
    if (!candidates.length) break;
    const ids = candidates.map((row: any) => row._id);
    await postViews.updateMany({ ...claimable, _id: { $in: ids } } as any, { $set: { foldRun: runId, foldAt: new Date() } });
    const claimed = (await postViews.find({ _id: { $in: ids }, foldRun: runId } as any).toArray()) as any[];
    if (claimed.length) {
      const writes = claimed.map((row) => {
        const firstAt = row.createdAt instanceof Date ? row.createdAt : row.lastAt instanceof Date ? row.lastAt : new Date();
        const lastAt = row.lastAt instanceof Date ? row.lastAt : firstAt;
        return {
          updateOne: {
            filter: { postId: String(row.postId), viewerKey: anonymousViewerKeyFor(userId, String(row.postId)) },
            update: {
              $setOnInsert: { userId: null },
              $min: { createdAt: firstAt },
              $max: { lastAt, maxRatio: typeof row.maxRatio === 'number' ? row.maxRatio : 0 },
              $inc: { impressions: Number(row.impressions) || 0, dwellMs: Number(row.dwellMs) || 0 }
            },
            upsert: true
          }
        };
      });
      try {
        await postViews.bulkWrite(writes as any, { ordered: false });
      } catch (err: any) {
        if (!isDuplicateKeyError(err)) throw err;
        // an upsert race on the unique (postId, viewerKey) index: the rows that
        // lost now exist, so the retry lands as plain updates
        const failed = new Set<number>((err.writeErrors || []).map((e: any) => e?.index));
        const retry = writes.filter((_write, index) => failed.has(index));
        if (retry.length) await postViews.bulkWrite(retry as any, { ordered: false });
      }
      await postViews.deleteMany({ _id: { $in: claimed.map((row) => row._id) }, foldRun: runId } as any);
      folded += claimed.length;
    }
    if (candidates.length < FOLD_BATCH) break;
  }
  return folded;
};

// Record a batch of view events for one viewer identity. `friendIds` lets
// friends-only posts count views from actual friends; pass what the caller
// already loaded (or an empty set — those events just get dropped).
export const recordPostViews = async (
  request: Request,
  viewer: { id: string; username?: string | null; viewReporting?: unknown } | null,
  eventsInput: unknown,
  friendIds?: ReadonlySet<string>
): Promise<RecordViewsResult> => {
	// Custom Mongo is an untrusted data plane and its shareIds are not globally
	// namespaced. Never authorize there and then mutate home telemetry: a caller
	// could clone a home post id and inflate its real stats.
	if (isCustomMongoEndpointActive()) return { ok: true, counted: 0 };
  // the viewer's own privacy choice: `none` never reaches storage at all
  const mode = viewer?.id ? normalizeViewReporting(viewer.viewReporting) : 'standard';
  if (mode === 'none') return { ok: true, counted: 0 };
  const events = sanitizeEvents(eventsInput);
  if (!events.length) return { ok: true, counted: 0 };
  const identity = viewerKeyFor(request, viewer?.id || null);
  if (!identity) return { ok: true, counted: 0 };
  const signedInId = viewer?.id || null;
  const anonymous = mode === 'anonymous' && !!signedInId;

  // resolve the referenced things (data plane, same place posts are read from)
  const things = await getThingsCollection();
  const docs = await things
    .find({ shareId: { $in: events.map((event) => event.id) } } as any)
    .project({ shareId: 1, ownerId: 1, acl: 1, aclGeneration: 1, aclBaseline: 1, aclBaselineVersion: 1, aclRevision: 1, visibility: 1, thingtime: 1, kind: 1 })
    .toArray();
  const aclViewer: AclViewer = viewer?.id
    ? { id: viewer.id, username: viewer.username || null, friendIds: friendIds || new Set(), groupIds: await groupIdsOf(viewer.id) }
    : null;
  await prepareRelationalAcls(things, docs as any, aclViewer);
  const viewable = new Map<string, any>();
  for (const doc of docs as any[]) {
    const isPost = (Array.isArray(doc.thingtime) && doc.thingtime.includes('post')) || doc.kind === 'post';
    if (!isPost) continue;
    if (signedInId && String(doc.ownerId) === signedInId) continue; // self-views never count
    if (!viewableByViewer(doc, aclViewer)) continue;
    viewable.set(String(doc.shareId), doc);
  }
  const accepted = events.filter((event) => viewable.has(event.id));
  if (!accepted.length) return { ok: true, counted: 0 };

  // anonymous reporting: an identified row this viewer left on one of these
  // posts before switching becomes part of the anonymous row first, so the
  // switch neither double-counts them nor keeps their name on the post
  if (anonymous) await foldIdentifiedViews(signedInId!, accepted.map((event) => event.id));

  const now = new Date();
  const postViews = await getPostViewsCollection();
  const writes = accepted.map((event) => ({
    updateOne: {
      filter: { postId: event.id, viewerKey: anonymous ? anonymousViewerKeyFor(signedInId!, event.id) : identity.key },
      update: {
        $setOnInsert: { createdAt: now, userId: anonymous ? null : identity.userId },
        $set: { lastAt: now, ...(event.pos !== null ? { lastPos: event.pos } : {}) },
        $inc: { impressions: 1, dwellMs: event.dwellMs },
        $max: { maxRatio: event.ratio }
      },
      upsert: true
    }
  }));
  try {
    await postViews.bulkWrite(writes as any, { ordered: false });
  } catch (err: any) {
    // upsert races on the unique index surface as duplicate-key write errors;
    // retry ONLY the writes that lost the race (their row now exists, so they
    // land as plain updates). Re-running the whole batch would add the
    // already-applied $inc a second time.
    if (!isDuplicateKeyError(err)) throw err;
    const failed = new Set<number>((err.writeErrors || []).map((e: any) => e?.index));
    const retry = failed.size ? writes.filter((_write, index) => failed.has(index)) : writes;
    await postViews.bulkWrite(retry as any, { ordered: false }).catch(() => {});
  }
  return { ok: true, counted: accepted.length };
};

export type PostViewStats = {
  viewCount: number; // unique viewer identities
  impressions: number;
  totalDwellMs: number;
};

// Batch per-post view stats for a page of posts — one aggregate, mirroring
// resolveRelated's shape (Map keyed by post shareId).
export const resolveViewStats = async (postIds: string[]): Promise<Map<string, PostViewStats>> => {
  const map = new Map<string, PostViewStats>();
	// Symmetric with recordPostViews: custom-plane cards must not inherit stats
	// from an unrelated home post that happens to share their public id.
	if (isCustomMongoEndpointActive()) return map;
  if (!postIds.length) return map;
  const postViews = await getPostViewsCollection();
  const rows = await postViews
    .aggregate([
      { $match: { postId: { $in: postIds } } },
      {
        $group: {
          _id: '$postId',
          viewCount: { $sum: 1 },
          impressions: { $sum: { $ifNull: ['$impressions', 0] } },
          totalDwellMs: { $sum: { $ifNull: ['$dwellMs', 0] } }
        }
      }
    ])
    .toArray();
  for (const row of rows as any[]) {
    map.set(String(row._id), {
      viewCount: row.viewCount || 0,
      impressions: row.impressions || 0,
      totalDwellMs: row.totalDwellMs || 0
    });
  }
  return map;
};

// ── Owner-only viewer list (GET /api/v1/things/views?postId=…) ─────────────
// The post author sees WHO viewed and how many times: one row per signed-in
// viewer who reports views normally, plus totals for everyone anonymous
// (logged-out viewers and anyone who chose anonymous/none). Nobody else can
// read this list, and a viewer's current choice is re-checked on every page.

export const POST_VIEWER_SORTS = ['recent', 'views'] as const;
export type PostViewerSort = (typeof POST_VIEWER_SORTS)[number];
const DEFAULT_VIEWER_PAGE = 25;
const MAX_VIEWER_PAGE = 100;

export type PostViewerRow = {
  user: { id: string; username: string; displayName: string | null; avatarUrl: string | null; temporary: boolean };
  impressions: number;
  dwellMs: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
};

export type PostViewersSummary = {
  viewCount: number;
  impressions: number;
  totalDwellMs: number;
  identified: { viewers: number; impressions: number };
  anonymous: { viewers: number; impressions: number };
};

export type PostViewersResult =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      postId: string;
      sort: PostViewerSort;
      summary: PostViewersSummary | null; // first page only
      viewers: PostViewerRow[];
      nextCursor: string | null;
    };

type ViewerCursor = { s: PostViewerSort; l: number; i: number; id: string };

const encodeViewerCursor = (cursor: ViewerCursor) => Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');

const decodeViewerCursor = (raw: unknown, sort: PostViewerSort): ViewerCursor | null | false => {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || raw.length > 512) return false;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      parsed?.s !== sort ||
      typeof parsed.l !== 'number' ||
      !Number.isFinite(parsed.l) ||
      typeof parsed.i !== 'number' ||
      !Number.isFinite(parsed.i) ||
      typeof parsed.id !== 'string' ||
      !ObjectId.isValid(parsed.id)
    ) {
      return false;
    }
    return parsed as ViewerCursor;
  } catch {
    return false;
  }
};

const isPostDoc = (doc: any) => (Array.isArray(doc?.thingtime) && doc.thingtime.includes('post')) || doc?.kind === 'post';

const emptyViewersSummary = (): PostViewersSummary => ({
  viewCount: 0,
  impressions: 0,
  totalDwellMs: 0,
  identified: { viewers: 0, impressions: 0 },
  anonymous: { viewers: 0, impressions: 0 }
});

export const listPostViewers = async (
  viewer: { id: string } | null,
  input: { postId?: unknown; sort?: unknown; cursor?: unknown; limit?: unknown }
): Promise<PostViewersResult> => {
  if (!viewer?.id) return { ok: false, status: 401, error: 'Log in to see who viewed your post' };
  const postId = typeof input.postId === 'string' ? input.postId.trim() : '';
  if (!postId || postId.length > 128) return { ok: false, status: 400, error: 'postId is required' };
  const sort: PostViewerSort = (POST_VIEWER_SORTS as readonly string[]).includes(input.sort as string)
    ? (input.sort as PostViewerSort)
    : 'recent';
  const cursor = decodeViewerCursor(input.cursor, sort);
  if (cursor === false) return { ok: false, status: 400, error: 'Invalid cursor' };
  const requested = typeof input.limit === 'string' ? Number(input.limit) : input.limit;
  const limit =
    typeof requested === 'number' && Number.isInteger(requested) && requested > 0
      ? Math.min(requested, MAX_VIEWER_PAGE)
      : DEFAULT_VIEWER_PAGE;

  // only the post's author may read its viewers; a missing post and someone
  // else's post answer identically so the route can't probe post ids
  const things = await getThingsCollection();
  const post = (await things.findOne({ shareId: postId } as any, { projection: { ownerId: 1, thingtime: 1, kind: 1 } })) as any;
  if (!post || !isPostDoc(post) || String(post.ownerId) !== viewer.id) {
    return { ok: false, status: 404, error: 'Post not found' };
  }
  // symmetric with recordPostViews/resolveViewStats: custom-plane posts carry
  // no home telemetry
  if (isCustomMongoEndpointActive()) {
    return { ok: true, postId, sort, summary: cursor ? null : emptyViewersSummary(), viewers: [], nextCursor: null };
  }

  const postViews = await getPostViewsCollection();

  let summary: PostViewersSummary | null = null;
  if (!cursor) {
    summary = emptyViewersSummary();
    const groups = (await postViews
      .aggregate([
        { $match: { postId } },
        {
          $group: {
            _id: { $cond: [{ $eq: [{ $type: '$userId' }, 'string'] }, 'identified', 'anonymous'] },
            viewers: { $sum: 1 },
            impressions: { $sum: { $ifNull: ['$impressions', 0] } },
            dwellMs: { $sum: { $ifNull: ['$dwellMs', 0] } }
          }
        }
      ])
      .toArray()) as any[];
    for (const group of groups) {
      const bucket = group._id === 'identified' ? summary.identified : summary.anonymous;
      bucket.viewers = group.viewers || 0;
      bucket.impressions = group.impressions || 0;
      summary.viewCount += group.viewers || 0;
      summary.impressions += group.impressions || 0;
      summary.totalDwellMs += group.dwellMs || 0;
    }
  }

  // Keyset paging over the post's identified rows. The unique
  // { postId, viewerKey } index narrows the scan to this one post; the
  // ordering is an in-memory sort bounded by that post's unique viewers.
  const sortSpec: Record<string, 1 | -1> = sort === 'views' ? { impressions: -1, lastAt: -1, _id: -1 } : { lastAt: -1, _id: -1 };
  let keyset: Record<string, unknown> = {};
  if (cursor) {
    const lastAt = new Date(cursor.l);
    const id = new ObjectId(cursor.id);
    keyset =
      sort === 'views'
        ? {
            $or: [
              { impressions: { $lt: cursor.i } },
              { impressions: cursor.i, lastAt: { $lt: lastAt } },
              { impressions: cursor.i, lastAt, _id: { $lt: id } }
            ]
          }
        : { $or: [{ lastAt: { $lt: lastAt } }, { lastAt, _id: { $lt: id } }] };
  }
  const rows = (await postViews
    .find({ postId, userId: { $type: 'string' }, ...keyset } as any)
    .project({ userId: 1, impressions: 1, dwellMs: 1, createdAt: 1, lastAt: 1 })
    .sort(sortSpec)
    .limit(limit + 1)
    .toArray()) as any[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? encodeViewerCursor({
          s: sort,
          l: last.lastAt instanceof Date ? last.lastAt.getTime() : 0,
          i: Number(last.impressions) || 0,
          id: String(last._id)
        })
      : null;

  const users = await findUsersByIds(page.map((row) => String(row.userId)));
  const usersById = new Map(users.map((user: any) => [String(user._id), user]));
  const viewers: PostViewerRow[] = [];
  for (const row of page) {
    const user = usersById.get(String(row.userId));
    // deleted accounts and anyone whose CURRENT choice hides them stay out
    if (!user || normalizeViewReporting(user.meta?.viewReporting) !== 'standard') continue;
    viewers.push({
      user: {
        id: String(user._id),
        username: String(user.username || ''),
        displayName: user.meta?.temporary === true ? ANONYMOUS_USER_NAME : user.displayName ?? null,
        avatarUrl: effectiveProfileMediaUrl(user, 'avatar') || null,
        temporary: user.meta?.temporary === true
      },
      impressions: Number(row.impressions) || 0,
      dwellMs: Number(row.dwellMs) || 0,
      firstViewedAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
      lastViewedAt: row.lastAt instanceof Date ? row.lastAt.toISOString() : null
    });
  }

  return { ok: true, postId, sort, summary, viewers, nextCursor };
};
