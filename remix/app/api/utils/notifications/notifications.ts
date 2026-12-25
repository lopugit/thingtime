import { withGatewayWork } from '../deployment/environmentGateway';
import { waitUntil } from '@vercel/functions';
import { createHash, randomUUID } from 'node:crypto';
import type { NotificationDelivery } from '../lopu/remindersCore';
import { ObjectId } from 'mongodb';

// Notifications are identity-adjacent (they belong to the RECIPIENT, not to
// whatever data plane the actor's request was riding), so every access here is
// home-pinned — same rationale as users.ts.
import { getHomeThingsCollection as getThingsCollection, getUsersCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { getUserNotificationPrefs } from '../auth/users';
import {
  ACL_OWNER,
  COLLECTION_SCHEMA_VERSIONS,
  SYSTEM_NOTIFICATION_ACTOR_ID,
  normalizeNotificationPrefs,
  notificationCategoryOf
} from '~/schemas/registry';
import type { NotificationCategory, NotificationType } from '~/schemas/registry';
import { emailNotificationsBulk, maybeEmailNotification } from './emails';
import { sendNotificationPush, type PushDeliveryReport } from './apns';
import {
  buildNotificationListFilters,
  resolveNotificationListQuery,
  type NotificationListOptions as NotificationListQueryOptions,
  type ResolvedNotificationListQuery
} from './listQuery';
import { bellMuteClauses, bellMutesOf, notificationIsMuted } from './mutes';
import { notificationIdentity } from '~/schemas/notificationMutes';
import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { effectiveProfileMediaUrl } from '~/utils/profileMediaUrl';
import { safeInternalHref } from '~/utils/notificationDestination';

// Notifications are PROTECTED things minted only here (see registry.ts
// PROTECTED_THINGTIME): ownerId = recipient, targetId = the subject thing
// (post/comment/user), crystal carries the type + actor snapshot, root readAt
// flips when read. History is durable and independent of delivery preferences.
// The bell still applies push preferences; history=1 explicitly reads all rows.

const MAX_PREVIEW_CHARS = 140;
const MAX_CURSOR_CHARS = 512;
// The page-size bounds live in listQuery.ts — normalizeNotificationListOptions
// delegates the limit to resolveNotificationListQuery so both entry points
// clamp identically.

export type NotificationActor = {
  id: string;
  username?: string | null;
  displayName?: string | null;
};

export type EmitNotificationInput = {
  richText?: string;
  image?: string;
  delivery?: NotificationDelivery;
  recipientId: string;
  type: NotificationType;
  actor: NotificationActor;
  // shareId of the subject thing (the post/comment/user the click-through opens)
  targetId?: string | null;
  // post for click-through when targetId is a comment/reaction subject
  postId?: string | null;
  preview?: string | null;
  // A system note's headline (emitSystemNotification), or what another sender's notification is about.
  title?: string | null;
  href?: string | null;
  outcome?: 'ok' | 'error' | null;
  detail?: string | null;
  // Already displayed in-app, or a quiet component refresh: store without sending.
  historyOnly?: boolean;
};

export type PublicNotification = {
  richText?: string | null;
  image?: string | null;
  delivery?: NotificationDelivery;
  detail: string | null;
  id: string;
  type: NotificationType;
  category: NotificationCategory;
  actorId: string;
  actorUsername: string | null;
  actorName: string | null;
  actorAvatarUrl: string | null;
  targetId: string | null;
  postId: string | null;
  preview: string | null;
  title: string | null;
  href: string | null;
  outcome: 'ok' | 'error' | null;
  readAt: string | null;
  createdAt: string;
  // system-message rows: the identity of the toast this row saved
  noticeType: string | null;
  noticeSubType: string | null;
};

export const clampPreview = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > MAX_PREVIEW_CHARS ? `${text.slice(0, MAX_PREVIEW_CHARS - 1)}…` : text;
};

// Many callers know the sender's id and username only. The row, the push and the
// email are written once, so they need the name that the bell reads live.
const withActorName = async <T extends { actor: NotificationActor }>(input: T): Promise<T> => {
  const { id, displayName } = input.actor;
  if (!id || displayName || id === SYSTEM_NOTIFICATION_ACTOR_ID) return input;
  try {
    const live = (await loadActors([id])).get(id)?.displayName;
    return live ? { ...input, actor: { ...input.actor, displayName: live } } : input;
  } catch {
    return input; // the username still names the sender
  }
};

const isSystemActor = (input: EmitNotificationInput) => input.actor.id === SYSTEM_NOTIFICATION_ACTOR_ID;
const identityOf = (input: EmitNotificationInput) =>
  notificationIdentity({ type: input.type, actorId: input.actor.id, targetId: input.targetId, postId: input.postId, title: clampPreview(input.title), outcome: input.outcome });

// Whether a push goes out now. The row is saved to history either way.
const pushWanted = async (input: EmitNotificationInput): Promise<boolean> => {
  const prefs = normalizeNotificationPrefs(await getUserNotificationPrefs(input.recipientId));
  return prefs.masters.push && prefs.push[input.type] !== false && !(await notificationIsMuted(input.recipientId, identityOf(input)));
};

export const notificationDoc = (input: EmitNotificationInput, now: Date) => ({
  shareId: randomUUID(),
  schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
  thingtime: ['notification'],
  crystal: {
    ...(input.richText ? { richText: input.richText.slice(0, 2000) } : {}),
    ...(input.image === '/notification-test.svg' ? { image: input.image } : {}),
    ...(input.delivery ? { delivery: input.delivery } : {}),
    type: input.type,
    actorId: input.actor.id,
    actorName: input.actor.displayName || input.actor.username || null,
    ...(input.actor.username ? { actorUsername: input.actor.username } : {}),
    ...(input.postId ? { postId: input.postId } : {}),
    ...(clampPreview(input.preview) ? { preview: clampPreview(input.preview) } : {}),
    ...(clampPreview(input.title) ? { title: clampPreview(input.title) } : {}),
    ...(input.detail ? { detail: input.detail } : {}),
    ...(safeInternalHref(input.href) ? { href: safeInternalHref(input.href) } : {}),
    ...(input.outcome === 'ok' || input.outcome === 'error' ? { outcome: input.outcome } : {}),
    // Which action, reminder or alert a system note is about, for "Don't show again".
    ...(isSystemActor(input) && input.type !== 'system-message' && identityOf(input).subType ? { subType: identityOf(input).subType } : {})
  },
  ownerId: input.recipientId,
  ...(input.historyOnly ? { historyOnly: true } : {}),
  acl: [ACL_OWNER],
  targetId: input.targetId || null,
  tags: [],
  readAt: null,
  createdAt: now,
  updatedAt: now
});

// Emit one notification to one recipient. NEVER throws — a failed notification
// must not fail the social action that triggered it (the action is the
// product; the notification is a side effect).
export const emitNotification = (input: EmitNotificationInput): Promise<void> => {
  const task = withGatewayWork(() => emitNotificationNow(input));
  waitUntil(task);
  return task;
};
const emitNotificationNow = async (given: EmitNotificationInput): Promise<void> => {
  try {
    if (!given.recipientId || given.recipientId === given.actor.id) return;
    const input = await withActorName(given);
    const things = await getThingsCollection();
    const doc = notificationDoc(input, new Date());
    await things.insertOne(doc as any);
    if (input.historyOnly) return;
    if (await pushWanted(input)) {
      await sendNotificationPush({ ...input, notificationId: doc.shareId }).catch((err: any) => {
        console.error('[notifications] APNs delivery failed:', err?.message || err);
      });
    }
    // The email channel rides the same emit but is fire-and-forget — the
    // social action never waits on SES (emails.ts re-checks its own gates).
    void maybeEmailNotification(input).catch(() => {});
  } catch (err: any) {
    console.error('[notifications] emit failed:', err?.message || err);
  }
};

// Actor-preserving server events. Resolve current authorization again before delivery;
// immutable event identity deduplicates retries without resetting history/read state.
// Delivery is best effort after persistence, not an exactly-once external transport.
export const emitNotificationOnce = (eventKey: string, resolve: () => Promise<EmitNotificationInput | null>, coalesceKey?: (input: EmitNotificationInput) => string | undefined): Promise<void> => {
  const task = withGatewayWork(async () => {
    try {
      const resolved = await resolve();
      if (!resolved || !resolved.recipientId || resolved.recipientId === resolved.actor.id) return;
      const input = await withActorName(resolved);
      const doc = notificationDoc(input, new Date());
      const keys = [thingUniqueKey('notificationEvent', createHash('sha256').update(eventKey).digest('hex'))];
      const coalescing = coalesceKey?.(input);
      if (coalescing) keys.push(thingUniqueKey('notificationCoalescing', createHash('sha256').update(coalescing).digest('hex')));
      const things = await getThingsCollection();
      try { await things.insertOne({ ...doc, uniqueKeys: keys } as any); }
      catch (error: any) { if (error?.code === 11000) return; throw error; }
      const current = await resolve();
      if (!current || current.recipientId !== input.recipientId || current.actor.id !== input.actor.id || current.type !== input.type || input.historyOnly || current.historyOnly) return;
      const fresh = current.actor.displayName ? current : { ...current, actor: { ...current.actor, displayName: input.actor.displayName } };
      if (await pushWanted(fresh))
        await sendNotificationPush({ ...fresh, notificationId: doc.shareId }).catch(() => {});
      await maybeEmailNotification(fresh).catch(() => {});
    } catch (error: any) {
      console.error('[notifications] event emit failed:', error?.message || 'Unavailable');
    }
  });
  waitUntil(task);
  return task;
};

/**
 * Save one notification under an id that the caller derives from its request, then deliver it like any
 * other, after this has answered. Returns false when that id was saved before. A storage failure
 * throws: the caller reports it.
 */
export const emitNotificationWithId = async (shareId: string, input: EmitNotificationInput): Promise<boolean> => {
  try { await (await getThingsCollection()).insertOne({ ...notificationDoc(input, new Date()), shareId } as any); }
  catch (error: any) { if (error?.code === 11000) return false; throw error; }
  const task = withGatewayWork(async () => {
    try {
      if (await pushWanted(input)) await sendNotificationPush({ ...input, notificationId: shareId });
    } catch (error: any) {
      console.error('[notifications] delivery failed:', error?.message || 'Unavailable');
    }
    await maybeEmailNotification(input).catch(() => {});
  });
  waitUntil(task.catch(() => {}));
  return true;
};

type BulkRecipient = { recipientId: string; type: NotificationType };
export type EmitNotificationsBulkOptions = {
  // skip every recipient who already holds an UNREAD copy of this exact
  // notification (same type, actor, subject thing and preview). For request-
  // shaped emits (a join request filed, cancelled and filed again) each
  // moderator's bell rings once until they have looked — a re-request can't
  // become a fan-out amplifier. One query on the partial unread index.
  dedupeUnread?: boolean;
};

const withoutUnreadDuplicates = async (recipients: BulkRecipient[], base: Omit<EmitNotificationInput, 'recipientId' | 'type'>): Promise<BulkRecipient[]> => {
  const things = await getThingsCollection();
  const preview = clampPreview(base.preview);
  const held = (await things
    .find({
      thingtime: 'notification',
      ownerId: { $in: recipients.map(({ recipientId }) => recipientId) },
      readAt: null,
      targetId: base.targetId || null,
      'crystal.actorId': base.actor.id,
      'crystal.type': { $in: [...new Set(recipients.map(({ type }) => type))] },
      ...(preview ? { 'crystal.preview': preview } : {})
    } as any)
    .project({ ownerId: 1, 'crystal.type': 1 })
    .toArray()) as any[];
  if (!held.length) return recipients;
  const heldKeys = new Set(held.map((doc) => `${String(doc.ownerId)} ${String(doc.crystal?.type)}`));
  return recipients.filter(({ recipientId, type }) => !heldKeys.has(`${recipientId} ${type}`));
};
// System notes: the platform speaking through Lopu — an action you ran
// finished, and whatever comes next. Same protected doc; preferences gate
// delivery only, never the durable history. The synthetic
// actor id never collides with a user, so the "never notify yourself" guard
// in emitNotification stays intact for people while letting Lopu address you.
// The headline replaces "<actor> <verb>" in every row; href is the in-app
// click-through. Never throws.
export const SYSTEM_NOTIFICATION_ACTOR: NotificationActor = {
  id: SYSTEM_NOTIFICATION_ACTOR_ID,
  username: null,
  displayName: 'Lopu'
};

export type EmitSystemNotificationInput = {
  skipEmail?: boolean;
  richText?: string;
  image?: string;
  delivery?: NotificationDelivery;
  historyOnly?: boolean;
  recipientId: string;
  type: NotificationType;
  title: string;
  preview?: string | null;
  href?: string | null;
  targetId?: string | null;
  outcome?: 'ok' | 'error' | null;
};

export const emitLoginNotification = (recipientId: string) => emitSystemNotification({
  recipientId, type: 'login-success', title: 'Signed in successfully 🗝️',
  href: '/settings', outcome: 'ok'
});

export const emitSystemNotification = (input: EmitSystemNotificationInput): Promise<void> =>
  emitNotification({
    richText: input.richText,
    image: input.image,
    delivery: input.delivery,
    historyOnly: input.historyOnly,
    recipientId: input.recipientId,
    type: input.type,
    actor: SYSTEM_NOTIFICATION_ACTOR,
    targetId: input.targetId ?? null,
    preview: input.preview ?? null,
    title: input.title,
    href: input.href ?? null,
    outcome: input.outcome ?? null
  });

// Durable scheduler variant. The caller's unique id is server-generated and
// reserved from generic Thing creation. Its checkpoint and bell entry commit
// together; storage failures throw so the scheduler can retry, never silently
// acknowledge a reminder that was not saved.
export const emitSystemNotificationOnce = async (
	input: EmitSystemNotificationInput,
	uniqueId: string,
	checkpoint: (session: any) => Promise<boolean>,
	onPush?: (report: PushDeliveryReport) => void
): Promise<boolean> => {
	const prefs = normalizeNotificationPrefs(await getUserNotificationPrefs(input.recipientId));
	const things = await getThingsCollection();
	const fullInput = { ...input, actor: SYSTEM_NOTIFICATION_ACTOR };
	const switchedOn = prefs.masters.push && prefs.push[input.type] !== false;
	const muted = await notificationIsMuted(input.recipientId, identityOf(fullInput));
	const doc = { ...notificationDoc(fullInput, new Date()), shareId: uniqueId };
	const inserted = await withHomeMongoTransaction(async (session) => {
		if (await things.findOne({ shareId: uniqueId }, { session })) return false;
		if (!await checkpoint(session)) return false;
		await things.insertOne(doc as any, { session });
		return true;
	});
	if (!inserted) return false;
	// Fan out only after the deduplicated bell/checkpoint transaction commits.
	// Push is best-effort; a delivery failure must not duplicate the daily row.
	// Turned off (the push switch or "Don't show again"): saved to history only.
	if (!switchedOn) return true;
	const report = muted ? undefined : await sendNotificationPush({ ...fullInput, notificationId: uniqueId }).catch(() => ({ status: 'failed' as const, attempted: 0, accepted: 0, rejected: 0, ios: 0, watchos: 0, reasons: ['TransportError'] }));
	if (report) onPush?.(report);
	if (!input.skipEmail) await maybeEmailNotification(fullInput).catch(() => {});
	return true;
};

// Capped fan-out (posts from followed/friends): one insertMany, pref-agnostic
// at write (only bell reads filter). recipients map lets followers and friends of the
// same author get differently-typed notifications in one call. Never throws.
export const emitNotificationsBulk = (
  recipients: BulkRecipient[], base: Omit<EmitNotificationInput, 'recipientId' | 'type'>,
  options: EmitNotificationsBulkOptions = {}
): Promise<void> => {
  const task = withGatewayWork(() => emitNotificationsBulkNow(recipients, base, options));
  waitUntil(task);
  return task;
};
const emitNotificationsBulkNow = async (
  recipients: BulkRecipient[], given: Omit<EmitNotificationInput, 'recipientId' | 'type'>,
  options: EmitNotificationsBulkOptions
): Promise<void> => {
  try {
    const seen = new Set<string>([given.actor.id]);
    const now = new Date();
    const wanted = recipients.filter(({ recipientId }) => {
      if (!recipientId || seen.has(recipientId)) return false;
      seen.add(recipientId);
      return true;
    });
    if (!wanted.length) return;
    const base = await withActorName(given);
    const deliverable = options.dedupeUnread ? await withoutUnreadDuplicates(wanted, base) : wanted;
    const deliveryIds = new Set(deliverable.map(row => row.recipientId));
    const docs = wanted.map(({ recipientId, type }) => notificationDoc({ ...base, recipientId, type,
      historyOnly: base.historyOnly || !deliveryIds.has(recipientId) }, now));
    const things = await getThingsCollection();
    await things.insertMany(docs as any, { ordered: false });
    const deduped = docs.filter(doc => !doc.historyOnly).map((doc) => ({
      recipientId: String(doc.ownerId),
      type: doc.crystal.type as NotificationType
    }));
    // Bulk social notifications need the native channel too. Bound concurrency
    // and keep the enclosing request alive until the complete delivery finishes.
    const eligible = docs.filter(doc => !doc.historyOnly);
    for (let offset = 0; offset < eligible.length; offset += 4) {
      await Promise.allSettled(eligible.slice(offset, offset + 4).map(async doc => {
        const input = { ...base, recipientId: String(doc.ownerId), type: doc.crystal.type as NotificationType };
        if (await pushWanted(input)) await sendNotificationPush({ ...input, notificationId: doc.shareId });
      }));
    }
    // Email retains its existing delivery boundary.
    void emailNotificationsBulk(deduped, base).catch(() => {});
  } catch (err: any) {
    console.error('[notifications] bulk emit failed:', err?.message || err);
  }
};

// Batch actor enrichment (dual-era, one query per store). Live profile data
// wins over the write-time snapshot so renames/avatars stay fresh.
export const loadActors = async (
  actorIds: string[]
): Promise<Map<string, { username: string | null; displayName: string | null; avatarUrl: string | null }>> => {
  const ids = [...new Set(actorIds)].filter(Boolean);
  const map = new Map<string, { username: string | null; displayName: string | null; avatarUrl: string | null }>();
  if (!ids.length) return map;
  const things = await getThingsCollection();
  const objectIds = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const [userThings, legacyUsers] = await Promise.all([
    things
      .find({ thingtime: 'user', shareId: { $in: ids } } as any)
			.project({ shareId: 1, crystal: 1, avatarAttachmentId: 1 })
      .toArray(),
    objectIds.length
			? (
					await getUsersCollection()
			  )
          .find({ _id: { $in: objectIds } })
					.project({ username: 1, displayName: 1, avatarUrl: 1, avatarAttachmentId: 1 })
          .toArray()
      : Promise.resolve([])
  ]);
  for (const doc of legacyUsers as any[]) {
    map.set(String(doc._id), {
      username: doc.username || null,
      displayName: doc.displayName || null,
			avatarUrl: effectiveProfileMediaUrl(doc, 'avatar')
    });
  }
  for (const doc of userThings as any[]) {
    map.set(String(doc.shareId), {
      username: doc.crystal?.username || null,
      displayName: doc.crystal?.displayName || null,
			avatarUrl: effectiveProfileMediaUrl(doc, 'avatar')
    });
  }
  return map;
};

export type ListNotificationsResult = {
  historyUnreadCount?: number;
  ok: true;
  notifications: PublicNotification[];
  // unread across ALL enabled types — the bell badge, regardless of filters
  unreadCount: number;
  // how many rows match the filters in full (cursor ignored); only computed
  // for withTotal callers so the bell's 90s poll stays a single query
  total: number | null;
  nextBefore: string | null;
  nextCursor: string | null;
};

// The history page's filter grammar (category / types / unread / q / since /
// until) comes from listQuery; the Watch client adds stable cursor pagination
// and its own inclusive-from / exclusive-to window on top.
export type NotificationListOptions = NotificationListQueryOptions & {
  cursor?: unknown;
  from?: unknown;
  to?: unknown;
  withTotal?: unknown;
};

type NormalizedNotificationListOptions = {
  limit: number;
  before: Date | null;
  cursor: { createdAt: Date; shareId: string } | null;
  from: Date | null;
  to: Date | null;
  query: ResolvedNotificationListQuery;
  withTotal: boolean;
};

const parseOptionalDate = (value: unknown): Date | null | undefined => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 64) return undefined;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp);
};

export const notificationCursorFor = (createdAt: Date, shareId: string): string =>
  Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), shareId }), 'utf8').toString('base64url');

export const parseNotificationCursor = (value: unknown): NormalizedNotificationListOptions['cursor'] | undefined => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > MAX_CURSOR_CHARS) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (Object.keys(decoded).some((key) => key !== 'createdAt' && key !== 'shareId')) return undefined;
    const createdAt = parseOptionalDate(decoded.createdAt);
    const shareId = typeof decoded.shareId === 'string' ? decoded.shareId.trim() : '';
    if (!createdAt || !shareId || shareId.length > 128) return undefined;
    return { createdAt, shareId };
  } catch {
    return undefined;
  }
};

export const notificationCursorClauseFor = (cursor: { createdAt: Date; shareId: string }) => ({
  $or: [
    { createdAt: { $lt: cursor.createdAt } },
    { createdAt: cursor.createdAt, shareId: { $gt: cursor.shareId } }
  ]
});

export const normalizeNotificationListOptions = (
  options: NotificationListOptions = {}
): { ok: true; value: NormalizedNotificationListOptions } | { ok: false; error: string } => {
  const query = resolveNotificationListQuery(options);
  const before = parseOptionalDate(options.before);
  const from = parseOptionalDate(options.from);
  const to = parseOptionalDate(options.to);
  const cursor = parseNotificationCursor(options.cursor);
  if (before === undefined) return { ok: false, error: 'before must be a valid date' };
  if (from === undefined) return { ok: false, error: 'from must be a valid date' };
  if (to === undefined) return { ok: false, error: 'to must be a valid date' };
  if (cursor === undefined) return { ok: false, error: 'cursor is invalid' };
  if (before && cursor) return { ok: false, error: 'Pass before or cursor, not both' };
  if (from && to && from.getTime() >= to.getTime()) return { ok: false, error: 'from must be earlier than to' };
  const withTotal = options.withTotal === true || options.withTotal === '1' || options.withTotal === 'true';
  return { ok: true, value: { limit: query.limit, before, cursor, from, to, query, withTotal } };
};

const publicNotification = (
  doc: any,
  actors: Map<string, { username: string | null; displayName: string | null; avatarUrl: string | null }>
): PublicNotification => {
  const actorId = String(doc.crystal?.actorId || '');
  const live = actors.get(actorId);
  const outcome = doc.crystal?.outcome;
  return {
    detail: typeof doc.crystal?.detail === 'string' ? doc.crystal.detail : null,
    id: String(doc.shareId),
    delivery: ['quiet', 'normal', 'urgent'].includes(doc.crystal?.delivery) ? doc.crystal.delivery : 'normal',
    richText: typeof doc.crystal?.richText === 'string' ? doc.crystal.richText.slice(0, 2000) : null,
    image: doc.crystal?.image === '/notification-test.svg' ? doc.crystal.image : null,
    type: doc.crystal?.type,
    category: notificationCategoryOf(doc.crystal?.type),
    actorId,
    actorUsername: live?.username || (typeof doc.crystal?.actorUsername === 'string' ? doc.crystal.actorUsername : null),
    actorName: live?.displayName || live?.username || doc.crystal?.actorName || null,
    actorAvatarUrl: live?.avatarUrl || null,
    targetId: doc.targetId ? String(doc.targetId) : null,
    postId: doc.crystal?.postId ? String(doc.crystal.postId) : null,
    preview: typeof doc.crystal?.preview === 'string' ? doc.crystal.preview : null,
    title: typeof doc.crystal?.title === 'string' ? doc.crystal.title : null,
    href: safeInternalHref(doc.crystal?.href),
    outcome: outcome === 'ok' || outcome === 'error' ? outcome : null,
    readAt: doc.readAt ? new Date(doc.readAt).toISOString() : null,
    createdAt: new Date(doc.createdAt).toISOString(),
    noticeType: typeof doc.crystal?.noticeType === 'string' ? doc.crystal.noticeType : null,
    noticeSubType: typeof doc.crystal?.noticeSubType === 'string' ? doc.crystal.noticeSubType : null
  };
};

export const listNotifications = async (
  userId: string,
  options: NotificationListOptions = {}
): Promise<ListNotificationsResult | { ok: false; status: 400; error: string }> => {
  const normalized = normalizeNotificationListOptions(options);
  if (normalized.ok === false) return { ok: false, status: 400, error: normalized.error };
  const { cursor, from, to, query, withTotal } = normalized.value;

  const [stored, bellMutes] = await Promise.all([getUserNotificationPrefs(userId), bellMutesOf(userId)]);
  const prefs = normalizeNotificationPrefs(stored);
  const muted = bellMuteClauses(bellMutes);
  // Push master off = the bell goes quiet entirely (list AND badge), without
  // touching the stored per-type switches. The same short-circuit covers a
  // filter that asks only for disabled or unknown types.
  const filters = buildNotificationListFilters(userId, prefs, query, muted);
  if (!filters) {
    return { ok: true, notifications: [], unreadCount: 0, ...(query.history ? { historyUnreadCount: 0 } : {}), total: withTotal ? 0 : null, nextBefore: null, nextCursor: null };
  }

  // The badge count is filter-agnostic: everything enabled and unread.
  const unreadFilter = buildNotificationListFilters(userId, prefs, resolveNotificationListQuery({ unread: '1' }), muted);

  // `before`, `since` and `until` are already folded into filters.base/.page.
  // The Watch's inclusive `from` / exclusive `to` window rides alongside as its
  // own clause so the two createdAt bounds never collide on a single key. It is
  // a filter, so it narrows `total` too; the cursor is pagination, so it
  // narrows the page only.
  const rangeClauses: Record<string, any>[] = [];
  if (from || to) {
    rangeClauses.push({
      createdAt: {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lt: to } : {})
      }
    });
  }
  const baseFilter = rangeClauses.length ? { $and: [filters.base, ...rangeClauses] } : filters.base;
  const pageClauses: Record<string, any>[] = [filters.page, ...rangeClauses];
  if (cursor) pageClauses.push(notificationCursorClauseFor(cursor));
  const pageFilter = pageClauses.length === 1 ? filters.page : { $and: pageClauses };

  const things = await getThingsCollection();
  const [docs, unreadCount, total, historyUnreadCount] = await Promise.all([
    things
      .find(pageFilter as any)
      .sort({ createdAt: -1, shareId: 1 })
      .limit(query.limit)
      .toArray(),
    unreadFilter ? things.countDocuments(unreadFilter.base as any) : Promise.resolve(0),
    withTotal ? things.countDocuments(baseFilter as any) : Promise.resolve(null),
    query.history ? things.countDocuments({ thingtime: 'notification', ownerId: userId, readAt: null } as any) : Promise.resolve(undefined)
  ]);

  const actors = await loadActors(docs.map((doc: any) => String(doc.crystal?.actorId || '')));
  const notifications = (docs as any[]).map((doc) => publicNotification(doc, actors));

	const nextBefore = docs.length === query.limit ? new Date((docs as any[])[docs.length - 1].createdAt).toISOString() : null;
  const nextCursor = docs.length === query.limit
    ? notificationCursorFor(new Date((docs as any[])[docs.length - 1].createdAt), String((docs as any[])[docs.length - 1].shareId))
    : null;
  return { ok: true, notifications, unreadCount, ...(historyUnreadCount === undefined ? {} : { historyUnreadCount }), total, nextBefore, nextCursor };
};

export const markNotificationsRead = async (
  userId: string,
  input: { ids?: unknown; all?: unknown }
): Promise<{ ok: false; status: number; error: string } | { ok: true; updated: number }> => {
  const all = input.all === true;
	const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === 'string' && !!id.trim()).slice(0, 200) : [];
  if (!all && !ids.length) {
    return { ok: false, status: 400, error: 'Pass ids to mark, or all: true' };
  }
  const filter: Record<string, any> = { thingtime: 'notification', ownerId: userId, readAt: null };
  if (!all) filter.shareId = { $in: ids };
  const things = await getThingsCollection();
  const res = await things.updateMany(filter as any, { $set: { readAt: new Date(), updatedAt: new Date() } });
  return { ok: true, updated: res.modifiedCount || 0 };
};
