import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';

// The social graph is identity: follow/friend edges always live on the home
// deployment DB regardless of any data-plane endpoint override (they gate
// notifications and the tt:userFriends acl circle — an override endpoint must
// never be able to fake or hide relationships).
import { getHomeThingsCollection as getThingsCollection, getUsersCollection } from '../mongodb/collections';
import { findUserById, findUserByUsername } from '../auth/users';
import type { PublicProfile } from '../auth/users';
import { isFollowing, toggleFollow } from '../messenger/follows';
import { relationshipUniqueKeys } from '../messenger/shared';
import { relationshipLookupFilter } from '../mongodb/relationshipLookup';
import { emitNotification } from '../notifications/notifications';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { effectiveProfileMediaUrl } from '~/utils/profileMediaUrl';

// Two separate relationship types (see registry.ts follow/friend schemas):
//   follow — one-way, no approval; one thing per (follower, followed), deduped
//            by the protected followKey namespace in shared uniqueKeys.
//   friend — mutual, request → accept; ONE thing per unordered pair keyed by
//            friendKey ('<minId>~<maxId>') in that same shared index, so
//            crossed/duplicate requests are structurally impossible.
// Both kinds are PROTECTED: only these utils mint them.

export type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export type FriendState = 'none' | 'pending-outgoing' | 'pending-incoming' | 'friends';
export type FriendIntent = 'request' | 'cancel' | 'accept' | 'decline' | 'unfriend';
export const FRIEND_INTENTS: FriendIntent[] = ['request', 'cancel', 'accept', 'decline', 'unfriend'];

const MAX_CONNECTIONS_LIMIT = 50;
const DEFAULT_CONNECTIONS_LIMIT = 20;

const friendKeyOf = (a: string, b: string): string => [a, b].sort().join('~');

const isDuplicateKey = (err: any): boolean => err?.code === 11000;

// Resolve the OTHER user of a social action from a body/query that may carry
// either id or username. Returns the dual-era user doc (users.ts adapter
// shape) or null.
export const resolveSocialTarget = async (input: { userId?: unknown; username?: unknown }) => {
  if (typeof input.userId === 'string' && input.userId.trim()) {
    return findUserById(input.userId.trim());
  }
  if (typeof input.username === 'string' && input.username.trim()) {
    return findUserByUsername(input.username.trim());
  }
  return null;
};

// ---------------------------------------------------------------------------
// Follows

export type SetFollowResult = Fail | { ok: true; following: boolean; followerCount: number };

export const setFollow = async (
  viewer: { id: string; username?: string | null; displayName?: string | null },
  target: { _id?: any; username?: string } | null,
  follow?: unknown
): Promise<SetFollowResult> => {
  if (!target?._id) return fail(404, 'User not found');
  const targetId = String(target._id);
  if (targetId === viewer.id) return fail(400, 'You already have your own undivided attention 💅');

  const things = await getThingsCollection();
  const existing = await isFollowing(viewer.id, targetId);
  const desired = typeof follow === 'boolean' ? follow : !existing;

  // One canonical writer for every caller: messenger + social both persist the
  // home-pinned crystal.followKey shape. `created` identifies the unique-index
  // winner so concurrent idempotent follows cannot emit duplicate notices.
  const mutation = await toggleFollow(viewer.id, { userId: targetId, follow: desired });
  if (mutation.ok === false) return mutation;
  if (mutation.created) {
    await emitNotification({
      recipientId: targetId,
      type: 'new-follower',
      actor: { id: viewer.id, username: viewer.username, displayName: viewer.displayName },
      targetId: viewer.id
    });
  }

  const followerCount = await things.countDocuments({ thingtime: 'follow', targetId } as any);
  return { ok: true, following: mutation.following, followerCount };
};

// Newest follower ids, capped — the post fan-out audience.
export const followerIdsOf = async (userId: string, cap: number): Promise<string[]> => {
  const things = await getThingsCollection();
  const docs = await things
    .find({ thingtime: 'follow', targetId: userId } as any)
    .sort({ createdAt: -1, shareId: 1 })
    .limit(cap)
    .project({ ownerId: 1 })
    .toArray();
  return docs.map((doc: any) => String(doc.ownerId));
};

// ---------------------------------------------------------------------------
// Friends

export type FriendActionResult = Fail | { ok: true; friendState: FriendState };

const friendStateOf = (doc: any, viewerId: string): FriendState => {
  if (!doc) return 'none';
  if (doc.crystal?.status === 'accepted') return 'friends';
  return String(doc.ownerId) === viewerId ? 'pending-outgoing' : 'pending-incoming';
};

export const friendAction = async (
  viewer: { id: string; username?: string | null; displayName?: string | null },
  target: { _id?: any; username?: string } | null,
  intent: unknown
): Promise<FriendActionResult> => {
  if (!target?._id) return fail(404, 'User not found');
  const targetId = String(target._id);
  if (targetId === viewer.id) return fail(400, 'Self-friendship is called self-care, and you already have it 🫶');
  if (typeof intent !== 'string' || !FRIEND_INTENTS.includes(intent as FriendIntent)) {
    return fail(400, `intent must be one of ${FRIEND_INTENTS.join(', ')}`);
  }

  const things = await getThingsCollection();
  const key = friendKeyOf(viewer.id, targetId);
  const existing = await things.findOne({ thingtime: 'friend', ...await relationshipLookupFilter('friendKey', key, { home: true }) } as any);
  const now = new Date();
  const actor = { id: viewer.id, username: viewer.username, displayName: viewer.displayName };

  const accept = async (doc: any): Promise<FriendActionResult> => {
		await things.updateOne({ _id: doc._id, 'crystal.status': 'pending' } as any, { $set: { 'crystal.status': 'accepted', updatedAt: now } });
    await emitNotification({
      recipientId: String(doc.ownerId),
      type: 'friend-accepted',
      actor,
      targetId: viewer.id
    });
    return { ok: true, friendState: 'friends' };
  };

  switch (intent as FriendIntent) {
    case 'request': {
      if (existing) {
        // requesting someone who already asked YOU is an accept, not a dupe
        if (existing.crystal?.status === 'pending' && String(existing.targetId) === viewer.id) {
          return accept(existing);
        }
        return { ok: true, friendState: friendStateOf(existing, viewer.id) };
      }
      try {
        await things.insertOne({
          shareId: randomUUID(),
          schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
          thingtime: ['friend'],
          crystal: { status: 'pending', friendKey: key },
          // dedupe rides the server-only uniqueKeys namespace (messenger/
          // shared.ts) — the same stamp newThingDoc applies for the other
          // relationship kinds; this writer builds its doc inline for the
          // owner-only acl, so it stamps through the shared helper directly
          uniqueKeys: relationshipUniqueKeys('friend', { friendKey: key }),
          ownerId: viewer.id,
          acl: [ACL_OWNER],
          targetId,
          tags: [],
          createdAt: now,
          updatedAt: now
        } as any);
      } catch (err: any) {
        if (!isDuplicateKey(err)) throw err;
        // raced a crossed request — re-read and report the real state
        const raced = await things.findOne({ thingtime: 'friend', ...await relationshipLookupFilter('friendKey', key, { home: true }) } as any);
        return { ok: true, friendState: friendStateOf(raced, viewer.id) };
      }
      await emitNotification({
        recipientId: targetId,
        type: 'friend-request',
        actor,
        targetId: viewer.id
      });
      return { ok: true, friendState: 'pending-outgoing' };
    }
    case 'cancel': {
      if (existing?.crystal?.status === 'pending' && String(existing.ownerId) === viewer.id) {
        await things.deleteOne({ _id: existing._id } as any);
        return { ok: true, friendState: 'none' };
      }
      return { ok: true, friendState: friendStateOf(existing, viewer.id) };
    }
    case 'accept': {
      if (existing?.crystal?.status === 'pending' && String(existing.targetId) === viewer.id) {
        return accept(existing);
      }
      if (existing?.crystal?.status === 'accepted') return { ok: true, friendState: 'friends' };
      return fail(404, 'No pending friend request from that user');
    }
    case 'decline': {
      if (existing?.crystal?.status === 'pending' && String(existing.targetId) === viewer.id) {
        await things.deleteOne({ _id: existing._id } as any);
        return { ok: true, friendState: 'none' };
      }
      return { ok: true, friendState: friendStateOf(existing, viewer.id) };
    }
    case 'unfriend': {
      if (existing?.crystal?.status === 'accepted') {
        await things.deleteOne({ _id: existing._id } as any);
        return { ok: true, friendState: 'none' };
      }
      return { ok: true, friendState: friendStateOf(existing, viewer.id) };
    }
  }
  return fail(400, 'Unsupported intent');
};

// Accepted-friend ids of one user (both directions of the pair doc). Powers
// the tt:userFriends acl circle (AclViewer.friendIds) and post fan-out.
export const friendIdsOf = async (userId: string): Promise<Set<string>> => {
  const things = await getThingsCollection();
  const docs = await things
    .find({
      thingtime: 'friend',
      'crystal.status': 'accepted',
      $or: [{ ownerId: userId }, { targetId: userId }]
    } as any)
    .project({ ownerId: 1, targetId: 1 })
    .toArray();
  const ids = new Set<string>();
  for (const doc of docs as any[]) {
    const other = String(doc.ownerId) === userId ? String(doc.targetId) : String(doc.ownerId);
    if (other && other !== userId) ids.add(other);
  }
  return ids;
};

// The viewer's audience-group memberships — the preload behind tt:group/<id>
// acl entries (AclViewer.groupIds), shaped exactly like friendIdsOf: member
// docs carry targetId = the MEMBER's user id (api/utils/groups), so one query
// on the existing { targetId, thingtime, createdAt, shareId } index answers.
// Groups inside groups add one aggregation on the same index, whatever the
// depth. Password vaults do NOT use this; they count direct membership only
// (passwords/access.ts).
export const groupIdsOf = async (userId: string): Promise<Set<string>> => {
  const things = await getThingsCollection();
  // Group owners are implicit members: creation deliberately omits an owner
  // membership row. Read current roots so deletion revokes that authority.
  const [owned, memberships] = await Promise.all([
    things.find({ thingtime: 'group', ownerId: userId } as any).project({ shareId: 1 }).batchSize(100).toArray(),
    things.find({ thingtime: 'group-member', targetId: userId } as any).project({ ownerId: 1, crystal: 1 }).batchSize(100).toArray()
  ]);
  // Every verified group with its owner. Also the visited set, so cycles end.
  const owners = new Map<string, string>(owned.map((doc: any) => [String(doc.shareId), userId]));
  // An orphan/stale membership cannot revive a deleted or differently owned
  // group. Batch root checks through the existing unique shareId index.
  const rootOwners = async (ids: string[]): Promise<Map<string, string>> => {
    const found = new Map<string, string>(), wanted = ids.filter((id) => !owners.has(id));
    for (let offset = 0; offset < wanted.length; offset += 100) {
      const roots = await things.find({ thingtime: 'group', shareId: { $in: wanted.slice(offset, offset + 100) } } as any)
        .project({ shareId: 1, ownerId: 1 }).batchSize(100).toArray();
      for (const root of roots as any[]) found.set(String(root.shareId), String(root.ownerId));
    }
    return found;
  };
  const direct = new Map<string, string>();
  for (const row of memberships as any[]) {
    if (typeof row.crystal?.groupId === 'string') direct.set(row.crystal.groupId, String(row.ownerId));
  }
  const verified: string[] = [];
  const verify = (id: string, ownerId: string) => { owners.set(id, ownerId); verified.push(id); };
  for (const [id, ownerId] of await rootOwners([...direct.keys()])) if (direct.get(id) === ownerId) verify(id, ownerId);
  // Anything above an owned group is owned too, so it is already here, and a
  // viewer who joined no group pays no further query.
  if (!verified.length) return new Set(owners.keys());
  // A group can be a member of another group of the same owner. The depth is
  // chosen by whoever built those groups, never by this viewer, so the server
  // walks the whole chain in one aggregation. One start document carries every
  // joined id; $unwind keeps each result small.
  const walk = (ids: string[]) => things.aggregate([
    { $match: { thingtime: 'group', shareId: ids[0] } },
    { $limit: 1 },
    { $graphLookup: {
      from: things.collectionName,
      startWith: { $literal: ids },
      connectFromField: 'crystal.groupId',
      connectToField: 'targetId',
      restrictSearchWithMatch: { thingtime: 'group-member', 'crystal.memberGroupId': { $exists: true } },
      as: 'link'
    } },
    { $unwind: '$link' },
    { $project: { _id: 0, ownerId: '$link.ownerId', targetId: '$link.targetId', crystal: '$link.crystal' } }
  ]).toArray();
  let links: any[] = [];
  try {
    links = await walk([...verified]);
  } catch (error) {
    // One owner's chain can exceed MongoDB's $graphLookup memory limit. Walk each
    // owner alone, so that owner loses only its own nested grants.
    console.warn('[groups] nested group lookup failed; retrying per owner:', (error as any)?.codeName || (error as Error)?.name);
    const byOwner = new Map<string, string[]>();
    for (const id of verified) {
      const ownerId = owners.get(id)!, ids = byOwner.get(ownerId);
      if (ids) ids.push(id);
      else byOwner.set(ownerId, [id]);
    }
    for (const ids of byOwner.values()) {
      try {
        for (const row of await walk(ids)) links.push(row);
      } catch { /* Fails closed: this owner's direct groups still count. */ }
    }
  }
  const outerOf = new Map<string, { id: string; ownerId: string }[]>(), claimed = new Set<string>();
  for (const row of links) {
    const inner = row.targetId, id = row.crystal?.groupId;
    if (typeof id !== 'string' || id === inner || row.crystal.memberGroupId !== inner) continue;
    claimed.add(id);
    const outer = { id, ownerId: String(row.ownerId) }, known = outerOf.get(inner);
    if (known) known.push(outer);
    else outerOf.set(inner, [outer]);
  }
  const roots = await rootOwners([...claimed]);
  // The aggregation checks no owner, so a link counts only once its inner group
  // is verified. The list grows while it is read, until nothing new is added.
  for (const inner of verified) {
    const ownerId = owners.get(inner)!;
    for (const outer of outerOf.get(inner) || []) {
      if (!owners.has(outer.id) && outer.ownerId === ownerId && roots.get(outer.id) === ownerId) verify(outer.id, ownerId);
    }
  }
  return new Set(owners.keys());
};

// ---------------------------------------------------------------------------
// Read side: counts, viewer state, lists

export type RelationshipSummary = {
  ok: true;
  userId: string;
  counts: { followers: number; following: number; friends: number };
  viewer: {
    following: boolean;
    followedBy: boolean;
    friendState: FriendState;
    // pending requests the viewer received (shown as a badge on their own profile)
    incomingRequests?: number;
  } | null;
};

export const relationshipSummary = async (viewerId: string | null, target: { _id?: any } | null): Promise<Fail | RelationshipSummary> => {
  if (!target?._id) return fail(404, 'User not found');
  const userId = String(target._id);
  const things = await getThingsCollection();

  const [followers, following, friends] = await Promise.all([
    things.countDocuments({ thingtime: 'follow', targetId: userId } as any),
    things.countDocuments({ thingtime: 'follow', ownerId: userId } as any),
    things.countDocuments({
      thingtime: 'friend',
      'crystal.status': 'accepted',
      $or: [{ ownerId: userId }, { targetId: userId }]
    } as any)
  ]);

  let viewer: RelationshipSummary['viewer'] = null;
  if (viewerId) {
    if (viewerId === userId) {
      const incomingRequests = await things.countDocuments({
        thingtime: 'friend',
        'crystal.status': 'pending',
        targetId: viewerId
      } as any);
      viewer = { following: false, followedBy: false, friendState: 'none', incomingRequests };
    } else {
      const [followDoc, followedByDoc, friendDoc] = await Promise.all([
        things.findOne({ thingtime: 'follow', ownerId: viewerId, targetId: userId } as any, { projection: { _id: 1 } }),
        things.findOne({ thingtime: 'follow', ownerId: userId, targetId: viewerId } as any, { projection: { _id: 1 } }),
        things.findOne({ thingtime: 'friend', ...await relationshipLookupFilter('friendKey', friendKeyOf(viewerId, userId), { home: true }) } as any)
      ]);
      viewer = {
        following: !!followDoc,
        followedBy: !!followedByDoc,
        friendState: friendStateOf(friendDoc, viewerId)
      };
    }
  }

  return { ok: true, userId, counts: { followers, following, friends }, viewer };
};

// Batch dual-era public-profile loader (order preserved by the caller).
const loadPublicProfiles = async (ids: string[]): Promise<Map<string, PublicProfile>> => {
  const unique = [...new Set(ids)].filter(Boolean);
  const map = new Map<string, PublicProfile>();
  if (!unique.length) return map;
  const things = await getThingsCollection();
  const objectIds = unique.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const [userThings, legacyUsers] = await Promise.all([
    things
      .find({ thingtime: 'user', shareId: { $in: unique } } as any)
			.project({ shareId: 1, crystal: 1, avatarAttachmentId: 1, bannerAttachmentId: 1, createdAt: 1 })
      .toArray(),
    objectIds.length
			? (
					await getUsersCollection()
			  )
          .find({ _id: { $in: objectIds } })
					.project({
						username: 1,
						displayName: 1,
						bio: 1,
						avatarUrl: 1,
						bannerUrl: 1,
						avatarAttachmentId: 1,
						bannerAttachmentId: 1,
						createdAt: 1
					})
          .toArray()
      : Promise.resolve([])
  ]);
  for (const doc of legacyUsers as any[]) {
    map.set(String(doc._id), {
      id: String(doc._id),
      username: doc.username,
      displayName: doc.displayName ?? null,
      bio: typeof doc.bio === 'string' ? doc.bio : null,
			avatarUrl: effectiveProfileMediaUrl(doc, 'avatar'),
			bannerUrl: effectiveProfileMediaUrl(doc, 'banner'),
      createdAt: new Date(doc.createdAt).toISOString()
    });
  }
  for (const doc of userThings as any[]) {
    map.set(String(doc.shareId), {
      id: String(doc.shareId),
      username: doc.crystal?.username,
      displayName: doc.crystal?.displayName ?? null,
      bio: typeof doc.crystal?.bio === 'string' ? doc.crystal.bio : null,
			avatarUrl: effectiveProfileMediaUrl(doc, 'avatar'),
			bannerUrl: effectiveProfileMediaUrl(doc, 'banner'),
      createdAt: new Date(doc.createdAt).toISOString()
    });
  }
  return map;
};

export type ConnectionsType = 'followers' | 'following' | 'friends' | 'requests';

export type ConnectionsResult = Fail | { ok: true; users: PublicProfile[]; nextBefore: string | null };

// Public connection lists (followers/following/friends are public, matching
// the public counts). 'requests' (pending incoming) is viewer-private.
export const listConnections = async (
  viewerId: string | null,
  target: { _id?: any } | null,
  type: unknown,
  options: { limit?: unknown; before?: unknown } = {}
): Promise<ConnectionsResult> => {
  if (!target?._id) return fail(404, 'User not found');
  const userId = String(target._id);
  if (type !== 'followers' && type !== 'following' && type !== 'friends' && type !== 'requests') {
    return fail(400, 'type must be followers, following, friends, or requests');
  }
  if (type === 'requests' && viewerId !== userId) {
    return fail(403, 'Only you can see your pending friend requests');
  }

  const limitRaw = Number(options.limit);
	const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), MAX_CONNECTIONS_LIMIT) : DEFAULT_CONNECTIONS_LIMIT;
	const before = typeof options.before === 'string' && !Number.isNaN(Date.parse(options.before)) ? new Date(options.before) : null;

  const filter: Record<string, any> =
    type === 'followers'
      ? { thingtime: 'follow', targetId: userId }
      : type === 'following'
        ? { thingtime: 'follow', ownerId: userId }
        : type === 'requests'
          ? { thingtime: 'friend', 'crystal.status': 'pending', targetId: userId }
          : { thingtime: 'friend', 'crystal.status': 'accepted', $or: [{ ownerId: userId }, { targetId: userId }] };
  if (before) filter.createdAt = { $lt: before };

  const things = await getThingsCollection();
  const docs = await things
    .find(filter as any)
    .sort({ createdAt: -1, shareId: 1 })
    .limit(limit)
    .project({ ownerId: 1, targetId: 1, createdAt: 1 })
    .toArray();

  const otherIdOf = (doc: any): string =>
    type === 'followers' || type === 'requests'
      ? String(doc.ownerId)
      : type === 'following'
        ? String(doc.targetId)
        : String(doc.ownerId) === userId
          ? String(doc.targetId)
          : String(doc.ownerId);

  const profiles = await loadPublicProfiles((docs as any[]).map(otherIdOf));
	const users = (docs as any[]).map((doc) => profiles.get(otherIdOf(doc))).filter((profile): profile is PublicProfile => !!profile);
	const nextBefore = docs.length === limit ? new Date((docs as any[])[docs.length - 1].createdAt).toISOString() : null;
  return { ok: true, users, nextBefore };
};
