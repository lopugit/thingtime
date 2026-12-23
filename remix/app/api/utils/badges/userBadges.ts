import { randomUUID } from 'node:crypto';

import { hasRenderComponent, referencedRenderComponent, renderComponentDeclaration, renderRootOf } from '~/components/Thingtime/renderComponentDeclaration';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { findUserById, findUserByUsername } from '../auth/users';
import { getHomeThingsCollection, getThingsCollection } from '../mongodb/collections';
import { thingUniqueKey, thingUniqueKeyFilter } from '../mongodb/uniqueKeys';
import { readReferencedThings, type ReferencedThing, type Viewer } from '../things/things';

// User badges (FUNDAMENTALS.md §3: appended/child data is relational): one
// PROTECTED `user-badge` thing per (user, badge Thing), root targetId = the
// recipient. A badge is any Thing the viewer can read that declares a render
// Component, or a Component itself; designs are saved Things, never source.
// The row grants nothing: every read re-checks the badge Thing and its
// Component for the current viewer, without link capability.

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export const USER_BADGE_THINGTIME = 'user-badge';
const KEY_FIELD = 'userBadgeKey';
const ID_CHUNK = 500;
const CANDIDATE_PAGE = 20;

export type BadgeAssignment = { id: string; userId: string; badgeId: string; hidden: boolean };
export type PublicBadge = {
  id: string;
  name: string | null;
  description: string | null;
  thing: Record<string, unknown>;
  component: { render: unknown; args?: unknown; savedArgs?: unknown; name?: string };
};
export type UserBadgeList = {
  users: Record<string, Array<{ id: string; badgeId: string; hidden?: true }>>;
  badges: Record<string, PublicBadge>;
};

const validId = (value: unknown): value is string => typeof value === 'string' && /^[^$.\s\p{Cc}]{1,128}$/u.test(value);
const keyOf = (userId: string, badgeId: string) => `${userId}:${badgeId}`;
const textOf = (...values: unknown[]): string | null =>
  values.map((value) => (typeof value === 'string' ? value.trim() : '')).find(Boolean) ?? null;

const toAssignment = (doc: any): BadgeAssignment => ({
  id: String(doc.shareId),
  userId: String(doc.targetId),
  badgeId: String(doc.crystal?.badgeId ?? ''),
  hidden: doc.crystal?.hidden === true
});

const referenceOf = (badge: ReferencedThing): string | null => {
  const declaration = renderComponentDeclaration(badge.crystal);
  return declaration?.kind === 'reference' ? declaration.id : null;
};

const publicBadge = (badge: ReferencedThing, components: ReadonlyMap<string, ReferencedThing>): PublicBadge | null => {
  const { renderComponent: _renderComponent, ...data } = badge.crystal;
  let source: Record<string, unknown> | null = null;
  let thing: Record<string, unknown> = data;
  if (hasRenderComponent(badge.crystal)) {
    const declaration = renderComponentDeclaration(badge.crystal);
    if (declaration?.kind === 'embedded') source = declaration.component;
    else if (declaration?.kind === 'reference') source = referencedRenderComponent(components.get(declaration.id), declaration.id);
  } else if (badge.thingtime.includes('component') && renderRootOf(badge.crystal.render)) {
    // Binding the Component's own crystal would let `name`, `args` and the like
    // replace same-named arguments, so it draws with its defaults alone.
    source = badge.crystal;
    thing = {};
  }
  if (!source) return null;
  return {
    id: badge.id,
    name: textOf(data.name, data.title, data.label),
    description: textOf(data.description),
    thing,
    component: {
      render: source.render,
      ...(source.args !== undefined ? { args: source.args } : {}),
      ...(source.savedArgs !== undefined ? { savedArgs: source.savedArgs } : {}),
      ...(typeof source.name === 'string' ? { name: source.name } : {})
    }
  };
};

// Two batched reads whatever the number of badges: the badge Things, then the
// Component Things they reference.
const readBadges = async (viewer: Viewer, badgeIds: readonly string[]): Promise<Map<string, PublicBadge>> => {
  const things = await readReferencedThings(viewer, badgeIds);
  const components = await readReferencedThings(viewer, [...things.values()].map(referenceOf).filter(validId));
  const badges = new Map<string, PublicBadge>();
  for (const [id, thing] of things) {
    const badge = publicBadge(thing, components);
    if (badge) badges.set(id, badge);
  }
  return badges;
};

export const listBadgesForUsers = async (input: {
  viewer: Viewer;
  isAdmin?: boolean;
  userIds: readonly unknown[];
  includeHidden?: boolean;
}): Promise<{ ok: true } & UserBadgeList> => {
  const userIds = [...new Set(input.userIds.filter(validId))];
  const home = userIds.length ? await getHomeThingsCollection() : null;
  const rows: BadgeAssignment[] = [];
  for (let offset = 0; home && offset < userIds.length; offset += ID_CHUNK) {
    const docs = await home
      .find({ targetId: { $in: userIds.slice(offset, offset + ID_CHUNK) }, thingtime: USER_BADGE_THINGTIME })
      .project({ shareId: 1, targetId: 1, 'crystal.badgeId': 1, 'crystal.hidden': 1 })
      .sort({ createdAt: 1, shareId: 1 })
      .toArray();
    for (const doc of docs) {
      const row = toAssignment(doc);
      // A hidden badge is dropped before it is resolved, so its id never leaks.
      if (!row.hidden || (input.includeHidden && (input.isAdmin || input.viewer?.id === row.userId))) rows.push(row);
    }
  }

  const badges = await readBadges(input.viewer, rows.map((row) => row.badgeId));
  const users = new Map<string, UserBadgeList['users'][string]>(userIds.map((id) => [id, []]));
  for (const row of rows) {
    if (badges.has(row.badgeId)) users.get(row.userId)?.push({ id: row.id, badgeId: row.badgeId, ...(row.hidden ? { hidden: true as const } : {}) });
  }
  return { ok: true, users: Object.fromEntries(users), badges: Object.fromEntries(badges) };
};

// What an admin can pick from: their own Things that reference a render
// Component, plus every badge someone already has. Callers must have passed
// requireAdmin; `admin` is that verified viewer. Ordered by id, so the existing
// ownerId+shareId and shareId indexes serve each page without a sort, and the
// cursor is the last id returned.
export const listBadgeCandidates = async (input: {
  admin: NonNullable<Viewer>;
  q?: string | null;
  cursor?: string | null;
}): Promise<Fail | { ok: true; badges: PublicBadge[]; nextCursor: string | null }> => {
  if (input.cursor && !validId(input.cursor)) return fail(400, 'cursor is not valid');
  const q = (input.q ?? '').trim().toLowerCase();
  const matches = (badge: PublicBadge) =>
    !q || [badge.name, badge.description, badge.thing.label].some((value) => typeof value === 'string' && value.toLowerCase().includes(q));

  const after = { $gt: input.cursor || '' };
  const assigned = (await (await getHomeThingsCollection()).distinct('crystal.badgeId', { thingtime: USER_BADGE_THINGTIME })).filter(validId);
  const rows = (await getThingsCollection())
    .find({
      $or: [
        { ownerId: input.admin.id, shareId: after, 'crystal.renderComponent.id': { $exists: true } },
        { shareId: { $in: assigned, ...after } }
      ]
    })
    .project({ shareId: 1 })
    .sort({ shareId: 1 })
    .batchSize(ID_CHUNK);

  const badges: PublicBadge[] = [];
  let ids: string[] = [];
  const resolve = async () => {
    const found = await readBadges(input.admin, ids);
    badges.push(...ids.flatMap((id) => found.get(id) ?? []).filter(matches));
    ids = [];
  };
  // One more than a page tells whether another page exists.
  for await (const row of rows) {
    ids.push(String(row.shareId));
    if (ids.length > CANDIDATE_PAGE) await resolve();
    if (badges.length > CANDIDATE_PAGE) break;
  }
  if (ids.length) await resolve();
  const page = badges.slice(0, CANDIDATE_PAGE);
  return { ok: true, badges: page, nextCursor: badges.length > page.length ? page[page.length - 1].id : null };
};

const findRecipientId = async (input: { userId?: unknown; username?: unknown }): Promise<string | Fail> => {
  const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  if (!userId && !username) return fail(400, 'userId or username is required');
  const user = userId ? await findUserById(userId) : await findUserByUsername(username);
  return user?._id ? String(user._id) : fail(404, 'User not found');
};

// Callers must have passed requireAdmin; `admin` is that verified viewer.
export const assignUserBadge = async (input: {
  admin: NonNullable<Viewer>;
  userId?: unknown;
  username?: unknown;
  badgeId?: unknown;
}): Promise<Fail | { ok: true; assignment: BadgeAssignment; created: boolean; warnings: string[] }> => {
  const badgeId = typeof input.badgeId === 'string' ? input.badgeId.trim() : '';
  if (!validId(badgeId)) return fail(400, 'badgeId must be a Thing id');
  const userId = await findRecipientId(input);
  if (typeof userId !== 'string') return userId;

  const badge = (await readReferencedThings(input.admin, [badgeId])).get(badgeId);
  if (!badge) return fail(404, 'Badge Thing not found');
  const componentId = referenceOf(badge);
  const components = componentId ? await readReferencedThings(input.admin, [componentId]) : new Map<string, ReferencedThing>();
  if (!publicBadge(badge, components)) {
    return fail(400, 'That Thing cannot be drawn as a badge. Give it a render Component you can read, or choose a Component.');
  }

  // Ask the same question every visitor's read asks, instead of guessing from
  // the acl: what does a logged-out viewer actually get?
  const everyone = await readReferencedThings(null, componentId ? [badgeId, componentId] : [badgeId]);
  const warnings = [
    ...(everyone.has(badgeId) ? [] : ['This badge Thing is not public, so other people will not see the badge. Share it with everyone to show it.']),
    ...(!componentId || everyone.has(componentId)
      ? []
      : ['The Component that draws this badge is not public, so other people will not see the badge. Share the Component with everyone to show it.'])
  ];

  const home = await getHomeThingsCollection();
  const key = keyOf(userId, badgeId);
  const now = new Date();
  const doc = {
    shareId: randomUUID(),
    schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
    thingtime: [USER_BADGE_THINGTIME],
    crystal: { userId, badgeId, hidden: false, [KEY_FIELD]: key },
    uniqueKeys: [thingUniqueKey(KEY_FIELD, key)],
    extended: null,
    ownerId: input.admin.id,
    acl: [ACL_OWNER],
    targetId: userId,
    tags: [],
    createdAt: now,
    updatedAt: now
  };
  try {
    await home.insertOne(doc as any);
    return { ok: true, assignment: toAssignment(doc), created: true, warnings };
  } catch (err: any) {
    if (err?.code !== 11000) throw err;
  }
  const existing = await home.findOne({ thingtime: USER_BADGE_THINGTIME, ...thingUniqueKeyFilter(KEY_FIELD, key) });
  if (!existing) return fail(409, 'This badge changed at the same time. Try again.');
  return { ok: true, assignment: toAssignment(existing), created: false, warnings };
};

export const unassignUserBadge = async (input: {
  id?: unknown;
  userId?: unknown;
  username?: unknown;
  badgeId?: unknown;
}): Promise<Fail | { ok: true; removed: boolean }> => {
  let match: Record<string, unknown>;
  if (input.id !== undefined) {
    if (!validId(input.id)) return fail(400, 'id must be a badge assignment id');
    match = { shareId: input.id };
  } else {
    const badgeId = typeof input.badgeId === 'string' ? input.badgeId.trim() : '';
    if (!validId(badgeId)) return fail(400, 'id, or a user and badgeId, is required');
    const userId = await findRecipientId(input);
    if (typeof userId !== 'string') return userId;
    match = thingUniqueKeyFilter(KEY_FIELD, keyOf(userId, badgeId));
  }
  const result = await (await getHomeThingsCollection()).deleteOne({ thingtime: USER_BADGE_THINGTIME, ...match });
  return { ok: true, removed: result.deletedCount > 0 };
};

// Showing or hiding a badge is the recipient's own choice, admins included.
export const setUserBadgeVisibility = async (
  recipientId: string,
  input: { id?: unknown; hidden?: unknown }
): Promise<Fail | { ok: true; assignment: BadgeAssignment }> => {
  if (!validId(input.id)) return fail(400, 'id must be a badge assignment id');
  if (typeof input.hidden !== 'boolean') return fail(400, 'hidden must be true or false');
  const home = await getHomeThingsCollection();
  const match = { shareId: input.id, thingtime: USER_BADGE_THINGTIME };
  const doc = await home.findOne(match);
  if (!doc) return fail(404, 'Badge not found');
  if (String(doc.targetId) !== recipientId) return fail(403, 'Only the person who has this badge can show or hide it');
  const result = await home.updateOne({ ...match, targetId: recipientId }, { $set: { 'crystal.hidden': input.hidden, updatedAt: new Date() } });
  if (!result.matchedCount) return fail(404, 'Badge not found');
  return { ok: true, assignment: { ...toAssignment(doc), hidden: input.hidden } };
};
