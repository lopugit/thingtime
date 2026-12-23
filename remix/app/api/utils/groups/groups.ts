import { randomUUID } from 'node:crypto';

import { getThingsCollection, withMongoTransaction } from '../mongodb/collections';
import { deleteAccountedThing, deleteAccountedThings, insertAccountedThing, insertAccountedThings, updateAccountedThing } from '../storage/accountedThings';
import { findUserById } from '../auth/users';
import { friendIdsOf } from '../users/social';
import { resolveProfiles, type FeedAuthor } from '../things/things';
import { COLLECTION_SCHEMA_VERSIONS, ACL_OWNER } from '~/schemas/registry';

// Audience groups — the reusable "share with these people" lists behind the
// custom-visibility picker (acl entries tt:group/<group id>). Everything is a
// thing (FUNDAMENTALS §3):
//
//   group          one doc per group — ownerId = creator, crystal.name.
//   group-member   one doc per (group, member) — ownerId = the GROUP OWNER
//                  (their data, their storage), targetId = the MEMBER's user
//                  id, crystal.groupId = the group's shareId. Mirroring the
//                  friend-doc shape keeps every query on existing indexes:
//                  a viewer's memberships resolve on the { targetId, thingtime,
//                  createdAt, shareId } index, so NO new index is
//                  needed (the local 64-index budget stays untouched).
//                  A group inside a group is the same row with the INNER
//                  group's id in targetId and crystal.memberGroupId; both
//                  groups have one owner. groupIdsOf expands these rows on
//                  every read. Code here that means "people" excludes them.
//
// Both kinds are PROTECTED_THINGTIME: only these utils (via /api/v1/groups)
// mint or delete them; the generic things CRUD refuses them, and deleting a
// group removes its member docs here (they are not targetId-children of the
// group — targetId carries the member — so the generic cascade never sees
// them).

const THINGS_SCHEMA_VERSION = COLLECTION_SCHEMA_VERSIONS.things;

// A processing batch is not a product limit. Memberships remain relational.
const GROUP_BATCH_SIZE = 100;

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export type PublicGroup = {
  id: string;
  name: string;
  /** What this role is for, in the owner's words. */
  description?: string;
  /** People only, and only direct ones. */
  memberCount: number;
  members: FeedAuthor[];
  /** Groups directly inside this one. Their people count as members too. */
  memberGroups: { id: string; name: string }[];
  createdAt: string;
  updatedAt: string;
};

const sanitizeName = (value: unknown): string | Fail => {
  if (typeof value !== 'string' || !value.trim()) return fail(400, 'Groups need a name');
  return value.trim();
};

const sanitizeDescription = (value: unknown): string | null | Fail =>
  value === undefined || value === null ? null : typeof value === 'string' ? value.trim() || null : fail(400, 'A group description must be text');

// member ids must be real users (and never the owner — they're implicit)
const sanitizeMemberIds = async (ownerId: string, value: unknown): Promise<string[] | Fail> => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return fail(400, 'memberIds must be a list of user ids');
  const wanted = [...new Set(value.filter((id): id is string => typeof id === 'string' && !!id.trim()).map((id) => id.trim()))].filter(
    (id) => id !== ownerId
  );
  if (!wanted.length) return [];
  // findUserById resolves BOTH user eras (things-era user things and legacy
  // users-collection rows) — new signups only exist as user things
  for (let offset = 0; offset < wanted.length; offset += GROUP_BATCH_SIZE) {
    const resolved = await Promise.all(wanted.slice(offset, offset + GROUP_BATCH_SIZE).map(async (id) => ({ id, user: await findUserById(id) })));
    const missing = resolved.find((entry) => !entry.user);
    if (missing) return fail(400, `Unknown member user id: ${missing.id}`);
  }
  return wanted;
};

// Removal must also work after an account has been deleted. Do not require a
// live user for that side of the delta, but reject malformed input explicitly.
const normalizeIds = (value: unknown, field: string, what: 'user' | 'group'): string[] | Fail => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !id.trim())) return fail(400, `${field} must be a list of ${what} ids`);
  return [...new Set(value.map((id: string) => id.trim()))];
};

// One message for a missing group and for somebody else's, so an id cannot be probed.
const unknownGroup = (id: string) => fail(400, `Unknown group id: ${id}`);

const sanitizeMemberGroupIds = async (ownerId: string, value: unknown, field: string, self?: string): Promise<string[] | Fail> => {
  const wanted = normalizeIds(value, field, 'group');
  if (!Array.isArray(wanted)) return wanted;
  if (self && wanted.includes(self)) return fail(400, 'A group cannot be a member of itself');
  const things = await getThingsCollection();
  for (let offset = 0; offset < wanted.length; offset += GROUP_BATCH_SIZE) {
    const batch = wanted.slice(offset, offset + GROUP_BATCH_SIZE);
    const roots = await things.find({ thingtime: 'group', ownerId, shareId: { $in: batch } } as any).project({ shareId: 1 }).toArray();
    const found = new Set(roots.map((root: any) => String(root.shareId)));
    const missing = batch.find((id) => !found.has(id));
    if (missing) return unknownGroup(missing);
  }
  return wanted;
};

/** Hold every newly nested group in the transaction that nests it, so a
 * concurrent delete cannot leave a row that names a group which is gone. */
const fenceMemberGroups = async (things: any, ownerId: string, ids: string[], session: any): Promise<Fail | null> => {
  const authorizationFence = randomUUID();
  for (let offset = 0; offset < ids.length; offset += GROUP_BATCH_SIZE) {
    const batch = ids.slice(offset, offset + GROUP_BATCH_SIZE), filter = { thingtime: 'group', ownerId, shareId: { $in: batch } };
    const { matchedCount } = await things.updateMany(filter, { $set: { authorizationFence } }, { session });
    if (matchedCount === batch.length) continue;
    const found = new Set((await things.find(filter, { session }).project({ shareId: 1 }).toArray()).map((root: any) => String(root.shareId)));
    return unknownGroup(batch.find((id) => !found.has(id)) ?? batch[0]);
  }
  return null;
};

type DirectMembers = { users: string[]; groups: string[] };
const directMembersByGroup = async (ownerId: string, groupIds: string[]): Promise<Map<string, DirectMembers>> => {
  const map = new Map<string, DirectMembers>();
  if (!groupIds.length) return map;
  const things = await getThingsCollection();
  for (let offset = 0; offset < groupIds.length; offset += GROUP_BATCH_SIZE) {
    const docs = await things
      .find({ thingtime: 'group-member', ownerId, 'crystal.groupId': { $in: groupIds.slice(offset, offset + GROUP_BATCH_SIZE) } } as any)
      .project({ targetId: 1, crystal: 1 })
      .batchSize(GROUP_BATCH_SIZE)
      .toArray();
    for (const doc of docs as any[]) {
      const groupId = String(doc.crystal?.groupId || '');
      if (!groupId) continue;
      const direct = map.get(groupId) || { users: [], groups: [] };
      (doc.crystal.memberGroupId === undefined ? direct.users : direct.groups).push(String(doc.targetId));
      map.set(groupId, direct);
    }
  }
  return map;
};

const projectGroups = async (ownerId: string, docs: any[]): Promise<PublicGroup[]> => {
  const members = await directMembersByGroup(ownerId, docs.map((doc) => String(doc.shareId)));
  const names = new Map<string, string>(docs.map((doc) => [String(doc.shareId), String(doc.crystal?.name || 'Group')]));
  const unnamed = [...new Set([...members.values()].flatMap((direct) => direct.groups))].filter((id) => !names.has(id));
  const things = await getThingsCollection();
  for (let offset = 0; offset < unnamed.length; offset += GROUP_BATCH_SIZE) {
    const roots = await things.find({ thingtime: 'group', ownerId, shareId: { $in: unnamed.slice(offset, offset + GROUP_BATCH_SIZE) } } as any)
      .project({ shareId: 1, crystal: 1 }).toArray();
    for (const root of roots as any[]) names.set(String(root.shareId), String(root.crystal?.name || 'Group'));
  }
  const ids = [...new Set([...members.values()].flatMap((direct) => direct.users))];
  const profiles = new Map<string, FeedAuthor>();
  for (let offset = 0; offset < ids.length; offset += GROUP_BATCH_SIZE) {
    for (const [id, profile] of await resolveProfiles(ids.slice(offset, offset + GROUP_BATCH_SIZE))) profiles.set(id, profile);
  }
  return docs.map((doc) => {
    const { users: ids, groups } = members.get(String(doc.shareId)) || { users: [], groups: [] };
    return {
      id: String(doc.shareId),
      name: names.get(String(doc.shareId))!,
      ...(typeof doc.crystal?.description === 'string' ? { description: doc.crystal.description } : {}),
      memberCount: ids.length,
      members: ids.map((id) => profiles.get(id)).filter((entry): entry is FeedAuthor => !!entry),
      memberGroups: groups.flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : [])),
      createdAt: new Date(doc.createdAt).toISOString(),
      updatedAt: new Date(doc.updatedAt).toISOString()
    };
  });
};

export const listGroups = async (ownerId: string): Promise<{ ok: true; groups: PublicGroup[] }> => {
  const things = await getThingsCollection();
  const docs = await things
    .find({ thingtime: 'group', ownerId } as any)
    .sort({ createdAt: -1 })
    .batchSize(GROUP_BATCH_SIZE)
    .toArray();
  return { ok: true, groups: await projectGroups(ownerId, docs as any[]) };
};

/** Hold the exact canonical group root in its active content transaction.
 * Platform callers explicitly enter home before obtaining their session. A
 * concurrent deletion or ownership change cannot commit with a dependent post. */
export async function fenceOwnedGroup(ownerId: string, groupId: string, session: any, token: string): Promise<boolean> {
  if (typeof session?.inTransaction !== 'function' || !session.inTransaction() || typeof token !== 'string' || !token) throw new Error('Group authorization requires an active transaction and fence token');
  const things = await getThingsCollection();
  const filter = { thingtime: 'group', shareId: groupId, ownerId };
  const options = { session };
  const row = await things.findOne(filter, options);
  if (!row) return false;
  const result = await things.updateOne({ ...filter, _id: row._id }, { $set: { authorizationFence: `${token}:${randomUUID()}` } }, options);
  return result.matchedCount === 1;
}

// People and nested groups are separate lists over one kind of row.
type MemberKind = 'user' | 'group';
const memberFilter = (ownerId: string, groupId: string, kind: MemberKind) =>
  ({ thingtime: 'group-member', ownerId, 'crystal.groupId': groupId, 'crystal.memberGroupId': { $exists: kind === 'group' } }) as any;

const memberDoc = (ownerId: string, groupId: string, memberId: string, kind: MemberKind, now: Date) => ({
  shareId: randomUUID(),
  schemaVersion: THINGS_SCHEMA_VERSION,
  thingtime: ['group-member'],
  crystal: { groupId, ...(kind === 'group' ? { memberGroupId: memberId } : {}) },
  extended: null,
  ownerId,
  targetId: memberId,
  acl: [ACL_OWNER],
  tags: [],
  createdAt: now,
  updatedAt: now
});

const insertMembers = async (things: any, session: any, ownerId: string, groupId: string, ids: string[], kind: MemberKind, now: Date) => {
  for (let offset = 0; offset < ids.length; offset += GROUP_BATCH_SIZE) {
    await insertAccountedThings(things, ids.slice(offset, offset + GROUP_BATCH_SIZE).map((id) => memberDoc(ownerId, groupId, id, kind, now)) as any, { session });
  }
};

type MemberChange = { replacement?: string[]; additions: string[]; removals: string[] };
/** What a change really adds and removes, against the rows that exist now. */
const resolveMemberChange = async (things: any, session: any, ownerId: string, groupId: string, kind: MemberKind, change: MemberChange) => {
  const filter = memberFilter(ownerId, groupId, kind);
  let toRemove = change.removals, toAdd = change.additions;
  if (change.replacement) {
    const currentDocs = await things.find(filter, { session }).project({ targetId: 1 }).batchSize(GROUP_BATCH_SIZE).toArray();
    const current = new Set<string>(currentDocs.map((row: any) => String(row.targetId)));
    const wanted = new Set(change.replacement);
    toRemove = [...current].filter((id) => !wanted.has(id));
    toAdd = change.replacement.filter((id) => !current.has(id));
  } else if (toAdd.length) {
    const existing = await things.find({ ...filter, targetId: { $in: toAdd } }, { session }).project({ targetId: 1 }).batchSize(GROUP_BATCH_SIZE).toArray();
    const have = new Set(existing.map((row: any) => String(row.targetId)));
    toAdd = toAdd.filter((id) => !have.has(id));
  }
  return { toAdd, toRemove };
};

const writeMemberChange = async (things: any, session: any, ownerId: string, groupId: string, kind: MemberKind, { toAdd, toRemove }: { toAdd: string[]; toRemove: string[] }, now: Date) => {
  const filter = memberFilter(ownerId, groupId, kind);
  for (let offset = 0; offset < toRemove.length; offset += GROUP_BATCH_SIZE) {
    await deleteAccountedThings(things, { ...filter, targetId: { $in: toRemove.slice(offset, offset + GROUP_BATCH_SIZE) } }, { session });
  }
  await insertMembers(things, session, ownerId, groupId, toAdd, kind, now);
};

export const createGroup = async (
  ownerId: string,
  input: { name?: unknown; description?: unknown; memberIds?: unknown; memberGroupIds?: unknown }
): Promise<Fail | { ok: true; group: PublicGroup }> => {
  const name = sanitizeName(input.name);
  if (typeof name !== 'string') return name;
  const description = sanitizeDescription(input.description);
  if (description && typeof description !== 'string') return description;
  const memberIds = await sanitizeMemberIds(ownerId, input.memberIds);
  if (!Array.isArray(memberIds)) return memberIds;
  const memberGroupIds = await sanitizeMemberGroupIds(ownerId, input.memberGroupIds, 'memberGroupIds');
  if (!Array.isArray(memberGroupIds)) return memberGroupIds;

  const things = await getThingsCollection();

  const now = new Date();
  const doc = {
    shareId: randomUUID(),
    schemaVersion: THINGS_SCHEMA_VERSION,
    thingtime: ['group'],
    crystal: { name, ...(description ? { description } : {}) },
    extended: null,
    ownerId,
    targetId: null,
    acl: [ACL_OWNER],
    tags: [],
    createdAt: now,
    updatedAt: now
  };
  const refused = await withMongoTransaction(async (session) => {
    const gone = await fenceMemberGroups(things, ownerId, memberGroupIds, session);
    if (gone) return gone;
    await insertAccountedThing(things, doc as any, { session });
    await insertMembers(things, session, ownerId, doc.shareId, memberIds, 'user', now);
    await insertMembers(things, session, ownerId, doc.shareId, memberGroupIds, 'group', now);
    return null;
  });
  if (refused) return refused;
  return { ok: true, group: (await projectGroups(ownerId, [doc]))[0] };
};

// memberIds and memberGroupIds each replace their own whole list. Delta fields below are
// additive, idempotent and independently batchable by clients. Every group
// mutation writes its root in the same transaction as its member rows, so
// concurrent changes to the same group conflict and the driver retries from
// a fresh snapshot. A delete cannot race a late add into orphaned membership.
export const updateGroup = async (
  ownerId: string,
  id: unknown,
  input: {
    name?: unknown; description?: unknown; memberIds?: unknown; addMemberIds?: unknown; removeMemberIds?: unknown;
    memberGroupIds?: unknown; addMemberGroupIds?: unknown; removeMemberGroupIds?: unknown;
  }
): Promise<Fail | { ok: true; group: PublicGroup } | { ok: true; membership: { id: string; memberCount: number; memberGroupCount: number } }> => {
  if (typeof id !== 'string' || !id.trim()) return fail(404, 'Group not found');
  const things = await getThingsCollection();
  const groupId = id.trim();
  // Do not disclose member validation details for another owner's group.
  if (!await things.findOne({ shareId: groupId, thingtime: 'group', ownerId } as any)) return fail(404, 'Group not found');
  const isDelta = [input.addMemberIds, input.removeMemberIds, input.addMemberGroupIds, input.removeMemberGroupIds].some((value) => value !== undefined);
  if (isDelta && (input.memberIds !== undefined || input.memberGroupIds !== undefined)) {
    return fail(400, 'Choose memberIds and memberGroupIds replacement or member deltas');
  }
  const replacement = input.memberIds === undefined ? undefined : await sanitizeMemberIds(ownerId, input.memberIds);
  if (replacement !== undefined && !Array.isArray(replacement)) return replacement;
  const additions = input.addMemberIds === undefined ? [] : await sanitizeMemberIds(ownerId, input.addMemberIds);
  if (!Array.isArray(additions)) return additions;
  const removals = normalizeIds(input.removeMemberIds, 'removeMemberIds', 'user');
  if (!Array.isArray(removals)) return removals;
  if (additions.some((id) => removals.includes(id))) return fail(400, 'A member cannot be added and removed together');
  const groupReplacement = input.memberGroupIds === undefined ? undefined : await sanitizeMemberGroupIds(ownerId, input.memberGroupIds, 'memberGroupIds', groupId);
  if (groupReplacement !== undefined && !Array.isArray(groupReplacement)) return groupReplacement;
  // Not looked up: a removal may name a group that is gone.
  const groupRemovals = normalizeIds(input.removeMemberGroupIds, 'removeMemberGroupIds', 'group');
  if (!Array.isArray(groupRemovals)) return groupRemovals;
  const groupAdditions = await sanitizeMemberGroupIds(ownerId, input.addMemberGroupIds, 'addMemberGroupIds', groupId);
  if (!Array.isArray(groupAdditions)) return groupAdditions;
  if (groupAdditions.some((id) => groupRemovals.includes(id))) return fail(400, 'A group cannot be added and removed together');
  const now = new Date();
  const patch: Record<string, any> = { updatedAt: now };
  if (input.name !== undefined) {
    const name = sanitizeName(input.name);
    if (typeof name !== 'string') return name;
    patch['crystal.name'] = name;
  }
  if (input.description !== undefined) {
    const description = sanitizeDescription(input.description);
    if (description && typeof description !== 'string') return description;
    patch['crystal.description'] = description;
  }

  // Refusals returned above; without strict null checks TypeScript keeps Fail here.
  const people = replacement as string[] | undefined, nested = groupReplacement as string[] | undefined;
  const outcome = await withMongoTransaction(async (session) => {
    // Refuse before the first write: returning commits. A concurrent change to
    // this group still conflicts on the root below and retries from here.
    const groupChange = await resolveMemberChange(things, session, ownerId, groupId, 'group', { replacement: nested, additions: groupAdditions, removals: groupRemovals });
    const gone = await fenceMemberGroups(things, ownerId, groupChange.toAdd, session);
    if (gone) return gone;
    const rootFilter = { shareId: groupId, thingtime: 'group', ownerId } as any;
    const rootUpdate = await updateAccountedThing(things, rootFilter, { $set: patch }, { session });
    if (!rootUpdate.matchedCount) return fail(404, 'Group not found');
    const updated = await things.findOne(rootFilter, { session });
    if (!updated) return fail(404, 'Group not found');
    const change = await resolveMemberChange(things, session, ownerId, groupId, 'user', { replacement: people, additions, removals });
    await writeMemberChange(things, session, ownerId, groupId, 'user', change, now);
    await writeMemberChange(things, session, ownerId, groupId, 'group', groupChange, now);
    return { ok: true as const, doc: updated };
  });
  if (outcome.ok === false) return fail(outcome.status, outcome.error);
  if (isDelta) {
    const [memberCount, memberGroupCount] = await Promise.all([
      things.countDocuments(memberFilter(ownerId, groupId, 'user')),
      things.countDocuments(memberFilter(ownerId, groupId, 'group'))
    ]);
    return { ok: true, membership: { id: groupId, memberCount, memberGroupCount } };
  }
  return { ok: true, group: (await projectGroups(ownerId, [outcome.doc]))[0] };
};

export const deleteGroup = async (ownerId: string, id: unknown): Promise<Fail | { ok: true }> => {
  if (typeof id !== 'string' || !id.trim()) return fail(404, 'Group not found');
  const things = await getThingsCollection();
  return withMongoTransaction(async (session) => {
    const groupId = id.trim();
    const removed = await deleteAccountedThing(things, { shareId: groupId, thingtime: 'group', ownerId } as any, { session });
    if (!removed.deletedCount) return fail(404, 'Group not found');
    // targetId carries the member, so the generic group cascade cannot see these.
    await deleteAccountedThings(things, { thingtime: 'group-member', ownerId, 'crystal.groupId': groupId } as any, { session });
    // Rows that put this group inside another one.
    await deleteAccountedThings(things, { thingtime: 'group-member', ownerId, targetId: groupId, 'crystal.memberGroupId': groupId } as any, { session });
    return { ok: true };
  });
};

// The viewer-membership preload (groupIdsOf) lives in users/social.ts beside
// friendIdsOf — things.ts imports it from there, keeping this module free of
// an import cycle (this file imports resolveProfiles FROM things.ts).
export { groupIdsOf } from '../users/social';

// One call feeding the custom-audience picker: the caller's friends,
// connections (people they follow), recently-interacted users (owners of
// things they recently engaged with), and their groups.
export const audienceSources = async (
  userId: string
): Promise<{ ok: true; friends: FeedAuthor[]; connections: FeedAuthor[]; recents: FeedAuthor[]; groups: PublicGroup[] }> => {
  const things = await getThingsCollection();

  const [friendIds, followDocs, engagementDocs, groups] = await Promise.all([
    friendIdsOf(userId),
    things
      .find({ thingtime: 'follow', ownerId: userId } as any)
      .sort({ createdAt: -1 })
      .limit(100)
      .project({ targetId: 1 })
      .toArray(),
    things
      .find({ thingtime: { $in: ['comment', 'reaction', 'save', 'share'] }, ownerId: userId } as any)
      .sort({ createdAt: -1 })
      .limit(100)
      .project({ targetId: 1 })
      .toArray(),
    listGroups(userId)
  ]);

  const followingIds = [...new Set((followDocs as any[]).map((doc) => String(doc.targetId)).filter(Boolean))];

  // recents: resolve the things I engaged with, take their owners
  const engagedTargetIds = [...new Set((engagementDocs as any[]).map((doc) => String(doc.targetId)).filter(Boolean))].slice(0, 100);
  const targets = engagedTargetIds.length
    ? await things
        .find({ shareId: { $in: engagedTargetIds } } as any)
        .project({ ownerId: 1 })
        .toArray()
    : [];
  const recentIds = [...new Set((targets as any[]).map((doc) => String(doc.ownerId)))].filter((id) => id && id !== userId).slice(0, 30);

  const profiles = await resolveProfiles([...new Set([...friendIds, ...followingIds, ...recentIds])]);
  const pick = (ids: Iterable<string>): FeedAuthor[] =>
    [...ids].map((id) => profiles.get(id)).filter((entry): entry is FeedAuthor => !!entry);

  return {
    ok: true,
    friends: pick(friendIds),
    connections: pick(followingIds),
    recents: pick(recentIds),
    groups: groups.groups
  };
};
