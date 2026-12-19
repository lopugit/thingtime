import { ownedListPage, OWNED_LIST_QUERY_TIMEOUT_MS } from '../ownedListPage';
import { lockFolderDestination } from '../things/folderPlacement';
import { prepareManagedPlacement } from '../things/managedPlacementCore';
import { normalizeAlgorithmName, sanitizeAlgorithmEmoji as sanitizeEmoji, sanitizeAlgorithmEvents as sanitizeEvents } from './algorithmContent';
import { isDefaultAlgorithm } from '~/components/Feed/defaultAlgorithms';
import { randomUUID } from 'node:crypto';
import { ObjectId, type ClientSession } from 'mongodb';

// feed-algorithm is a PROTECTED system kind: algorithm things stay on the home
// deployment DB even while a data-plane endpoint override is active.
import { getFeedAlgorithmsCollection, getHomeThingsCollection as getThingsCollection, getUsersCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { clearUserActiveFeedAlgorithm, setUserActiveFeedAlgorithm } from '../auth/users';
import { applyEventsToWeights, emptyWeights, topInterests, type AlgorithmWeights, type EngagementEvent } from '../things/feedRanking';
import { getPostFeatures } from '../things/things';
import { StorageMutationError, USER_STORAGE_ACCOUNTING_VERSION, currentContentStorageSizeBytes, thingStorageSizeBytes } from '../storage/storageCore';
import { applyUserStorageDelta, markUserStorageNeedsReconcile, readyUserStorageMatch } from '../storage/userStorage';
import { hydrateAlgorithmWeights, replaceAlgorithmWeights, deleteAlgorithmWeights, algorithmWeightCounts } from './weightEntries';
import { parseAlgorithmTransfer, type AlgorithmTransferContent } from './algorithmTransferCore';

// Personal feed algorithms: named, branchable interest-weight profiles trained
// by doomscroll engagement. A user can keep many and switch the active one
// (users.meta.activeFeedAlgorithmId).
//
// Feed algorithms are THINGS now (thingtime ['feed-algorithm'], see
// TODO/claude-todo/22-everything-is-a-thing-collections.md): the trained
// profile lives in crystal, ALWAYS private (acl ['tt:user']) because the
// weight maps encode the owner's reading habits.
// This module keeps the legacy FeedAlgorithmDoc shape as its interchange
// format — every things-era read adapts back to it, so projectAlgorithm and
// the /api/v1/algorithms* routes are untouched. Reads are dual-era (things
// first, legacy feedAlgorithms collection fallback) until the
// feed-algorithms-to-things admin migration converts old docs; writes create
// things for new algorithms, and updates target whichever store holds the doc.

export type FeedAlgorithmDoc = {
  _id?: any;
  shareId: string;
  ownerId: string;
  title?: string | null;
  name: string;
  emoji: string;
  parentId: string | null;
  weights: AlgorithmWeights;
  eventCount: number;
  lastTrainedAt: Date | null;
  // "try my feed brain 🧠" (claude-todo/10): an explicit owner-granted branch
  // invitation. The doc itself STAYS private (acl never changes) — shared:true
  // only lets link-holders read the tiny preview and branch their own copy.
  shared: boolean;
  schemaVersion: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PublicAlgorithm = {
  id: string;
  name: string;
  emoji: string;
  parentId: string | null;
  eventCount: number;
  lastTrainedAt: string | null;
  shared: boolean;
  createdAt: string;
  updatedAt: string;
  topInterests: Array<{ kind: 'type' | 'tag' | 'author'; key: string; label?: string; weight: number }>;
};

// What a share-link holder may see BEFORE branching: identity + training size
// only. Never weights or topInterests — those are the owner's behavioral
// profile, and the always-private invariant above stays intact.
export type SharedAlgorithmPreview = {
  id: string;
  name: string;
  emoji: string;
  eventCount: number;
  ownerUsername: string | null;
};

const MAX_ALGORITHMS_PER_USER = 50;
const MAX_NAME_CHARS = 60;
const MAX_EVENTS_PER_BATCH = 100;
const DEFAULT_EMOJI = '🧠';

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

const storageFail = (error: unknown): Fail | null => (error instanceof StorageMutationError ? fail(error.status, error.message) : null);

const storedAlgorithmSizeBytes = (thing: any): number => {
	const canonical = currentContentStorageSizeBytes(thing || {});
	if (canonical === null) {
		throw new StorageMutationError(409, 'storage_conflict', 'This feed algorithm requires the current storage migration before it can be changed');
	}
	return canonical;
};

const algorithmStorageCas = (thing: any): Record<string, unknown> => ({
	updatedAt: thing.updatedAt,
	storageClass: 'content',
	storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION,
	sizeBytes: thing.sizeBytes
});

const assertLegacyAlgorithmMutationAllowed = async (ownerId: string, things: any, session: any): Promise<void> => {
	const ready = await things.findOne(readyUserStorageMatch(ownerId), { projection: { _id: 1 }, session });
	if (ready) {
		throw new StorageMutationError(
			409,
			'storage_conflict',
			'This feed algorithm is still in legacy storage and must be migrated before it can be changed'
		);
	}
};

// thing → legacy FeedAlgorithmDoc view (same move as users.ts userThingToDoc):
// shareId/ownerId stay at the root, the trained profile comes out of crystal.
const algorithmThingToDoc = (thing: any): FeedAlgorithmDoc => ({
  _id: thing._id,
  shareId: thing.shareId,
  ownerId: thing.ownerId,
  name: thing.crystal?.name || '',
  ...(Object.prototype.hasOwnProperty.call(thing.crystal || {}, 'title') ? { title: thing.crystal.title } : {}),
  emoji: thing.crystal?.emoji || DEFAULT_EMOJI,
  parentId: thing.crystal?.parentId ?? null,
  weights: thing.crystal?.weights || emptyWeights(),
  eventCount: thing.crystal?.eventCount || 0,
  lastTrainedAt: thing.crystal?.lastTrainedAt ?? null,
  shared: thing.crystal?.shared === true,
  schemaVersion: thing.schemaVersion,
  createdAt: thing.createdAt,
  updatedAt: thing.updatedAt
});

// Resolve author-interest userIds to usernames (one batched pass across any
// number of algorithms) so the UI can show "@rick" instead of a Mongo id.
// Dual-era like resolveProfiles in things/things.ts: user things first
// (shareId = the id weight keys carry), legacy users collection for the rest.
const resolveAuthorUsernames = async (ids: string[], signal?: AbortSignal, maxTimeMS?: number): Promise<Map<string, string>> => {
  signal?.throwIfAborted();
  const queryOptions = { ...(maxTimeMS === undefined ? {} : { maxTimeMS }), ...(signal ? { signal } : {}) };
  const wanted = [...new Set(ids)].filter((id) => typeof id === 'string' && id.trim());
  if (!wanted.length) return new Map();
  const usernames = new Map<string, string>();

  const things = await getThingsCollection();
  signal?.throwIfAborted();
  const userThings = await things
    .find({ thingtime: 'user', shareId: { $in: wanted } } as any, queryOptions)
    .project({ shareId: 1, 'crystal.username': 1 })
    .toArray();
  signal?.throwIfAborted();
  for (const doc of userThings as any[]) {
    if (doc.crystal?.username) usernames.set(String(doc.shareId), doc.crystal.username);
  }

  const remaining = wanted.filter((id) => !usernames.has(id) && ObjectId.isValid(id));
  if (remaining.length) {
    const users = await getUsersCollection();
    signal?.throwIfAborted();
    const docs = await users
      .find({ _id: { $in: remaining.map((id) => new ObjectId(id)) } }, queryOptions)
      .project({ username: 1 })
      .toArray();
    signal?.throwIfAborted();
    for (const doc of docs as any[]) usernames.set(String(doc._id), doc.username);
  }
  return usernames;
};

const projectAlgorithm = (doc: FeedAlgorithmDoc, usernames: Map<string, string>): PublicAlgorithm => ({
  id: doc.shareId,
  name: doc.name,
  emoji: doc.emoji || DEFAULT_EMOJI,
  parentId: doc.parentId || null,
  shared: doc.shared === true,
  eventCount: doc.eventCount || 0,
  lastTrainedAt: doc.lastTrainedAt ? new Date(doc.lastTrainedAt).toISOString() : null,
  createdAt: new Date(doc.createdAt).toISOString(),
  updatedAt: new Date(doc.updatedAt).toISOString(),
  topInterests: topInterests(doc.weights || emptyWeights()).map((entry) =>
		entry.kind === 'author' && usernames.has(entry.key) ? { ...entry, label: `@${usernames.get(entry.key)}` } : entry
  )
});

export const toPublicAlgorithm = async (doc: FeedAlgorithmDoc): Promise<PublicAlgorithm> => {
  const interests = topInterests(doc.weights || emptyWeights());
	const usernames = await resolveAuthorUsernames(interests.filter((entry) => entry.kind === 'author').map((entry) => entry.key));
  return projectAlgorithm(doc, usernames);
};

// Ownership-scoped lookup, dual-era with the era kept so writes can target the
// store the doc actually lives in. HOT PATH: getOwnedAlgorithmWeights rides
// this on every ranked feed load — at most two indexed findOnes (things via
// the unique shareId index first, legacy feedAlgorithms shareId index second).
type OwnedAlgorithm = { doc: FeedAlgorithmDoc; era: 'things' | 'legacy' };

const findOwnedAlgorithmWithEra = async (ownerId: string, shareId: unknown, session?: ClientSession): Promise<OwnedAlgorithm | null> => {
  if (typeof shareId !== 'string' || !shareId.trim()) return null;
  const id = shareId.trim();
  const things = await getThingsCollection();
  const thing = await things.findOne({ shareId: id, ownerId, thingtime: 'feed-algorithm' } as any, { session });
  if (thing) return { doc: algorithmThingToDoc(thing), era: 'things' };
  const algorithms = await getFeedAlgorithmsCollection();
  const legacy = (await algorithms.findOne({ shareId: id, ownerId } as any, { session })) as any as FeedAlgorithmDoc | null;
  return legacy ? { doc: legacy, era: 'legacy' } : null;
};

const findOwnedAlgorithm = async (ownerId: string, shareId: unknown, session?: ClientSession): Promise<FeedAlgorithmDoc | null> =>
  (await findOwnedAlgorithmWithEra(ownerId, shareId, session))?.doc ?? null;

// Any-owner lookup honoured ONLY for algorithms whose owner flipped shared:true
// — the branch-invitation gate. shareId is an unguessable UUID, so possession
// of the link + the explicit flag together are the consent.
const findSharedAlgorithm = async (shareId: unknown): Promise<FeedAlgorithmDoc | null> => {
  if (typeof shareId !== 'string' || !shareId.trim()) return null;
  const id = shareId.trim();
  const things = await getThingsCollection();
  const thing = await things.findOne({ shareId: id, thingtime: 'feed-algorithm', 'crystal.shared': true } as any);
  if (thing) return algorithmThingToDoc((await hydrateAlgorithmWeights(things, [thing]))[0]);
  const algorithms = await getFeedAlgorithmsCollection();
  const legacy = (await algorithms.findOne({ shareId: id, shared: true } as any)) as any as FeedAlgorithmDoc | null;
  return legacy || null;
};

// The share-link preview: identity + training size, never the profile.
export const getSharedAlgorithmPreview = async (shareId: unknown): Promise<SharedAlgorithmPreview | null> => {
  const doc = await findSharedAlgorithm(shareId);
  if (!doc) return null;
  const usernames = await resolveAuthorUsernames([String(doc.ownerId)]);
  return {
    id: doc.shareId,
    name: doc.name,
    emoji: doc.emoji || DEFAULT_EMOJI,
    eventCount: doc.eventCount || 0,
    ownerUsername: usernames.get(String(doc.ownerId)) ?? null
  };
};

// Any-owner lookup honoured ONLY for algorithms whose owner flipped shared:true
// — the branch-invitation gate. shareId is an unguessable UUID, so possession
// of the link + the explicit flag together are the consent.
const findSharedAlgorithm = async (shareId: unknown): Promise<FeedAlgorithmDoc | null> => {
  if (typeof shareId !== 'string' || !shareId.trim()) return null;
  const id = shareId.trim();
  const things = await getThingsCollection();
  const thing = await things.findOne({ shareId: id, thingtime: 'feed-algorithm', 'crystal.shared': true } as any);
  if (thing) return algorithmThingToDoc(thing);
  const algorithms = await getFeedAlgorithmsCollection();
  const legacy = (await algorithms.findOne({ shareId: id, shared: true } as any)) as any as FeedAlgorithmDoc | null;
  return legacy || null;
};

// The share-link preview: identity + training size, never the profile.
export const getSharedAlgorithmPreview = async (shareId: unknown): Promise<SharedAlgorithmPreview | null> => {
  const doc = await findSharedAlgorithm(shareId);
  if (!doc) return null;
  const usernames = await resolveAuthorUsernames([String(doc.ownerId)]);
  return {
    id: doc.shareId,
    name: doc.name,
    emoji: doc.emoji || DEFAULT_EMOJI,
    eventCount: doc.eventCount || 0,
    ownerUsername: usernames.get(String(doc.ownerId)) ?? null
  };
};

export const listAlgorithmsForUser = async (ownerId: string): Promise<PublicAlgorithm[]> => {
  // things era rides {thingtime, ownerId, createdAt, shareId}; legacy rides
  // {ownerId}. Merge both (dedup by shareId), keep the picker's stable
  // createdAt-ascending order across the pair.
  const things = await getThingsCollection();
  const thingDocs = (await hydrateAlgorithmWeights(things,
    await things
      .find({ thingtime: 'feed-algorithm', ownerId } as any)
      .sort({ createdAt: 1 })
      .limit(LEGACY_OWNED_LIST_LIMIT)
      .toArray()
  )).map(algorithmThingToDoc);

  const algorithms = await getFeedAlgorithmsCollection();
  const legacyDocs = (await algorithms
    .find({ ownerId })
    .sort({ createdAt: 1 })
    .limit(LEGACY_OWNED_LIST_LIMIT)
    .toArray()) as any as FeedAlgorithmDoc[];

  const seen = new Set<string>();
  const docs: FeedAlgorithmDoc[] = [];
  for (const doc of [...thingDocs, ...legacyDocs]) {
    if (seen.has(doc.shareId)) continue;
    seen.add(doc.shareId);
    docs.push(doc);
  }
  docs.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const page = docs.slice(0, LEGACY_OWNED_LIST_LIMIT);

  const interestsByDoc = page.map((doc) => topInterests(doc.weights || emptyWeights()));
  const usernames = await resolveAuthorUsernames(
		interestsByDoc
			.flat()
			.filter((entry) => entry.kind === 'author')
			.map((entry) => entry.key)
  );
  return page.map((doc) => projectAlgorithm(doc, usernames));
};

export const listAlgorithmsPageForUser = async (ownerId: string, cursor?: string | null, signal?: AbortSignal): Promise<{ algorithms: PublicAlgorithm[]; nextCursor: string | null }> => {
  signal?.throwIfAborted();
  const page = await ownedListPage<FeedAlgorithmDoc>({ ownerId, purpose: 'algorithms', things: await getThingsCollection(), legacy: await getFeedAlgorithmsCollection(),
    kind: 'feed-algorithm', field: 'createdAt', direction: 1, cursor, signal, fromThing: algorithmThingToDoc });
  const usernames = await resolveAuthorUsernames(page.items.flatMap(doc => topInterests(doc.weights || emptyWeights()))
    .filter(entry => entry.kind === 'author').map(entry => entry.key), signal, OWNED_LIST_QUERY_TIMEOUT_MS);
  const algorithms = page.items.map(doc => projectAlgorithm(doc, usernames));
  signal?.throwIfAborted();
  return { algorithms, nextCursor: page.nextCursor };
};

export const getOwnedAlgorithmWeights = async (ownerId: string, shareId: string): Promise<AlgorithmWeights | null> => {
  const doc = await findOwnedAlgorithm(ownerId, shareId);
  return doc ? doc.weights || emptyWeights() : null;
};

/** Owner-only full portable profile. Shared previews deliberately omit weights;
 * possessing a preview URL is not authority for this export path. */
export const getOwnedAlgorithmTransfer = async (ownerId: string, shareId: string): Promise<AlgorithmTransferContent | null> => {
  const doc = await findOwnedAlgorithm(ownerId, shareId);
  return doc ? parseAlgorithmTransfer({ ...(Object.prototype.hasOwnProperty.call(doc, 'title') ? { title: doc.title } : {}), name: doc.name, emoji: doc.emoji, weights: doc.weights || emptyWeights(),
    eventCount: doc.eventCount, lastTrainedAt: doc.lastTrainedAt ? new Date(doc.lastTrainedAt).toISOString() : null }) : null;
};

/** Server-only entry point. Normal algorithm HTTP input cannot supply a seed.
 * The canonical writer still owns storage admission, private ACL and IDs. */
export const importAlgorithmTransfer = async (ownerId: string, content: unknown) => {
  const parsed = parseAlgorithmTransfer(content);
  return createAlgorithm(ownerId, { name: parsed.name, emoji: parsed.emoji }, parsed);
};

export type CreateAlgorithmInput = {
  name?: unknown;
  emoji?: unknown;
  branchFrom?: unknown;
  events?: unknown;
  description?: unknown;
};

/** Trusted in-process boundary for conditional device synchronization. Public
 * request bodies are never spread into these transaction callbacks. */
export type AlgorithmMutationBoundary = {
  createId?: string;
  folderId?: string | null;
  parentId?: string | null;
  content?: AlgorithmTransferContent;
  beforeWrite?(before: any | null, legacy: any | null, session: any): Promise<void>;
  afterWrite?(after: any | null, session: any): Promise<void>;
};

// Create a fresh algorithm, optionally branched from an existing one (weights
// copied, lineage kept in parentId) and optionally seed-trained from a batch
// of session events ("save this doomscroll session as an algorithm").
export const createAlgorithm = async (ownerId: string, input: CreateAlgorithmInput, transferSeed?: AlgorithmTransferContent, boundary: AlgorithmMutationBoundary = {}): Promise<Fail | { ok: true; algorithm: PublicAlgorithm }> => {
  // Validate again at the writer boundary, even for an in-process caller.
  const imported = transferSeed === undefined ? undefined : parseAlgorithmTransfer(transferSeed);
  if (imported && (input.branchFrom != null || input.events !== undefined)) return fail(400, 'An imported profile cannot also branch or train');
  const name = normalizeAlgorithmName(input.name);
  if (!name) return fail(400, 'Algorithm name is required');

  const things = await getThingsCollection();
  let weights = imported?.weights || emptyWeights();
  let parentId: string | null = null;
  if (input.branchFrom !== undefined && input.branchFrom !== null) {
    // own algorithms first; otherwise a share-link branch — allowed only when
    // the parent's owner explicitly flipped shared:true. The copied weights
    // land in the CALLER's own always-private algorithm; the parent stays
    // untouched and unreadable.
    const parent = (await findOwnedAlgorithm(ownerId, input.branchFrom)) || (await findSharedAlgorithm(input.branchFrom));
    if (!parent) return fail(404, 'Algorithm to branch from was not found');
    weights = {
      types: { ...(parent.weights?.types || {}) },
      tags: { ...(parent.weights?.tags || {}) },
      authors: { ...(parent.weights?.authors || {}) }
    };
    parentId = parent.shareId;
  }

  const now = new Date();
  let eventCount = imported?.eventCount || 0;
  let lastTrainedAt: Date | null = imported?.lastTrainedAt ? new Date(imported.lastTrainedAt) : null;

  const seedEvents = sanitizeEvents(input.events);
  if (seedEvents.length) {
		const features = await getPostFeatures(
			ownerId,
			seedEvents.map((event) => event.thingId)
		);
    const trained = applyEventsToWeights(weights, seedEvents, features);
    weights = trained.weights;
    eventCount = trained.applied;
    lastTrainedAt = trained.applied ? now : null;
  }

  const doc: FeedAlgorithmDoc = {
    shareId: boundary.createId ?? randomUUID(),
    ownerId,
    ...(imported && Object.prototype.hasOwnProperty.call(imported, 'title') ? { title: imported.title } : {}),
    name,
    description: typeof input.description === 'string' ? input.description.trim() : '',
    listed: false,
    emoji: sanitizeEmoji(input.emoji),
    parentId: boundary.parentId === undefined ? parentId : boundary.parentId,
    weights,
    eventCount,
    lastTrainedAt,
    // branches always start unshared — sharing is a per-algorithm owner choice
    shared: false,
    schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
    createdAt: now,
    updatedAt: now
  };
  // New algorithms are things. ALWAYS private (acl [ACL_OWNER]) — the weight
  // maps are a behavioral profile of the owner and must never be discoverable.
  // targetId stays null (branch lineage lives ONLY in crystal.parentId) so the
  // things_reaction_unique partial index (string targetId + crystal.emoji) can
  // never collide two same-emoji branches of one parent.
	const thing = {
    shareId: doc.shareId,
    schemaVersion: doc.schemaVersion,
    thingtime: ['feed-algorithm'],
    crystal: {
      name: doc.name,
      ...(Object.prototype.hasOwnProperty.call(doc, 'title') ? { title: doc.title } : {}),
      emoji: doc.emoji,
      parentId: doc.parentId,
      weightsGeneration: randomUUID(),
      weightsCounts: algorithmWeightCounts(doc.weights),
      eventCount: doc.eventCount,
      lastTrainedAt: doc.lastTrainedAt,
      shared: doc.shared
    },
		extended: null,
    ownerId,
    acl: [ACL_OWNER],
    targetId: null,
    tags: [],
    createdAt: now,
    updatedAt: now
	};
	let sizeBytes = thingStorageSizeBytes(thing);
	Object.assign(thing, {
		storageClass: 'content',
		sizeBytes,
		storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION
	});
	try {
		await withHomeMongoTransaction(async (session) => {
      await boundary.beforeWrite?.(null, null, session);
      if (boundary.folderId !== undefined) Object.assign(thing, prepareManagedPlacement(thing, ownerId, await lockFolderDestination(things, ownerId, boundary.folderId, session), now));
			await applyUserStorageDelta(ownerId, sizeBytes, session);
			await things.insertOne(thing as any, { session });
      await boundary.afterWrite?.(thing, session);
		});
	} catch (error) {
		const projected = storageFail(error);
		if (projected) return projected;
		throw error;
	}
  // Import must return the minted ID without a fallible username lookup after
  // commit; its caller needs that ID to compensate a later mixed-import failure.
  doc.updatedAt = thing.updatedAt;
  return { ok: true, algorithm: imported ? projectAlgorithm(doc, new Map()) : await toPublicAlgorithm(doc) };
};

export const updateAlgorithm = async (
  ownerId: string,
  input: { id?: unknown; name?: unknown; emoji?: unknown; shared?: unknown }
): Promise<Fail | { ok: true; algorithm: PublicAlgorithm }> => {
  const found = await findOwnedAlgorithmWithEra(ownerId, input.id);
  if (!found) return fail(404, 'Algorithm not found');
  const { doc, era } = found;
  const content = boundary.content === undefined ? undefined : parseAlgorithmTransfer(boundary.content);
  if (content && era === 'legacy') return fail(409, 'Migrate this algorithm before synchronizing its content');

  const set: Record<string, any> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    const name = normalizeAlgorithmName(input.name);
    if (!name) return fail(400, 'Algorithm name is required');
    set.name = name;
  }
  if (input.emoji !== undefined) {
    set.emoji = sanitizeEmoji(input.emoji);
  }
  if (input.shared !== undefined) {
    // strict boolean — a truthy string must not silently publish a share link
    if (typeof input.shared !== 'boolean') return fail(400, 'shared must be a boolean');
    set.shared = input.shared;
  }

  // write to the store the doc actually lives in
  if (era === 'things') {
    const thingSet: Record<string, any> = { updatedAt: set.updatedAt };
    if (set.name !== undefined) thingSet['crystal.name'] = set.name;
    if (set.emoji !== undefined) thingSet['crystal.emoji'] = set.emoji;
    if (set.shared !== undefined) thingSet['crystal.shared'] = set.shared;
    await (await getThingsCollection()).updateOne(
      { shareId: doc.shareId, ownerId, thingtime: 'feed-algorithm' } as any,
      { $set: thingSet }
    );
  } else {
    await (await getFeedAlgorithmsCollection()).updateOne({ shareId: doc.shareId, ownerId } as any, { $set: set });
  }

  if (input.description !== undefined) {
    if (typeof input.description !== 'string') return fail(400, 'description must be text');
    set.description = input.description.trim();
  }
  if (input.listed !== undefined) {
    if (typeof input.listed !== 'boolean') return fail(400, 'listed must be a boolean');
    if (input.listed && input.shared === false) return fail(400, 'Listed algorithms must be shared');
    set.listed = input.listed;
    if (input.listed) set.shared = true;
  }
  if (set.shared === false) set.listed = false;

	let updatedDoc: FeedAlgorithmDoc | null = null;
	try {
		// Write to the store the doc actually lives in. Thing-era updates read a
		// before-image, debit its exact byte delta, then CAS the document in the
		// same transaction. Legacy writes are allowed only before the account
		// ledger becomes ready; after that, migration is mandatory.
  if (era === 'things') {
			const things = await getThingsCollection();
			await withHomeMongoTransaction(async (session) => {
				const before = await things.findOne({ shareId: doc.shareId, ownerId, thingtime: 'feed-algorithm' } as any, { session });
				if (!before) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being updated — try again');
				}
				await boundary.beforeWrite?.(before, null, session);
				const placement: Partial<ReturnType<typeof prepareManagedPlacement>> = boundary.folderId === undefined ? {} : prepareManagedPlacement(before as any, ownerId, await lockFolderDestination(things, ownerId, boundary.folderId, session), set.updatedAt!);
				const crystal = { ...(before.crystal || {}) };
        if (content) Object.assign(crystal, content, { lastTrainedAt: content.lastTrainedAt ? new Date(content.lastTrainedAt) : null });
				if (set.name !== undefined) crystal.name = set.name;
				if (set.emoji !== undefined) crystal.emoji = set.emoji;
				if (set.shared !== undefined) crystal.shared = set.shared;
        if (set.listed !== undefined) crystal.listed = set.listed;
        if (set.description !== undefined) crystal.description = set.description;
				const extended = before.extended ?? null;
				const tags = Array.isArray(before.tags) ? before.tags : [];
				const sizeBytes = thingStorageSizeBytes({ crystal, extended, tags });
				const deltaBytes = sizeBytes - storedAlgorithmSizeBytes(before);
				if (deltaBytes !== 0) await applyUserStorageDelta(ownerId, deltaBytes, session);
				const write = await things.updateOne(
					{
						_id: before._id,
						ownerId,
						thingtime: 'feed-algorithm',
						...algorithmStorageCas(before)
					} as any,
					{
						$set: {
							...placement,
							crystal,
							extended,
							tags,
							schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
							storageClass: 'content',
							sizeBytes,
							storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION,
							updatedAt: placement.updatedAt ?? set.updatedAt
						}
					},
					{ session }
    );
				if (write.matchedCount === 0) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being updated — try again');
				}
				updatedDoc = algorithmThingToDoc((await hydrateAlgorithmWeights(things, [{
					...before,
					...placement,
					crystal,
					extended,
					tags,
					schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
					storageClass: 'content',
					sizeBytes,
					storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION,
					updatedAt: placement.updatedAt ?? set.updatedAt
				});
        await boundary.afterWrite?.(await things.findOne({ _id: before._id, ownerId } as any, { session }), session);
			});
  } else {
			const things = await getThingsCollection();
			const algorithms = await getFeedAlgorithmsCollection();
			await withHomeMongoTransaction(async (session) => {
				await assertLegacyAlgorithmMutationAllowed(ownerId, things, session);
				const before = (await algorithms.findOne({ shareId: doc.shareId, ownerId } as any, { session })) as any as FeedAlgorithmDoc | null;
				if (!before) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being updated — try again');
				}
				await boundary.beforeWrite?.(null, before, session);
				if (boundary.folderId !== undefined) throw new StorageMutationError(409, 'storage_conflict', 'Legacy algorithms must be migrated before library placement can change');
				const write = await algorithms.updateOne({ _id: before._id, ownerId, updatedAt: before.updatedAt } as any, { $set: set }, { session });
				if (write.matchedCount === 0) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being updated — try again');
				}
				updatedDoc = { ...before, ...set };
        await boundary.afterWrite?.(updatedDoc, session);
			});
		}
	} catch (error) {
		const projected = storageFail(error);
		if (projected) return projected;
		throw error;
  }
	return { ok: true, algorithm: await toPublicAlgorithm(updatedDoc || { ...doc, ...set }) };
};

export const deleteAlgorithm = async (ownerId: string, shareId: unknown, boundary: AlgorithmMutationBoundary = {}): Promise<Fail | { ok: true }> => {
  if (typeof shareId !== 'string' || !shareId.trim()) return fail(400, 'Algorithm id is required');
  const id = shareId.trim();

	// Delete from BOTH stores. The Thing before-image and its account-ledger
	// refund commit together. If a ready account still has a legacy twin, stop
	// and require migration rather than mutating bytes outside the ledger.
  const things = await getThingsCollection();
	const algorithms = await getFeedAlgorithmsCollection();
	let deletedThing = false;
	let deletedLegacy = false;
	try {
		await withHomeMongoTransaction(async (session) => {
			const legacy = await algorithms.findOne({ shareId: id, ownerId } as any, { ...(!boundary.beforeWrite ? { projection: { _id: 1 } } : {}), session });
      if (boundary.beforeWrite) await boundary.beforeWrite(
        await things.findOne({ shareId: id, ownerId, thingtime: 'feed-algorithm' } as any, { session }), legacy, session
      );
			if (legacy) await assertLegacyAlgorithmMutationAllowed(ownerId, things, session);
			const before = await things.findOneAndDelete({ shareId: id, ownerId, thingtime: 'feed-algorithm' } as any, { session });
			const legacyRes = await algorithms.deleteOne({ shareId: id, ownerId } as any, { session });
			if (before) {
        await deleteAlgorithmWeights(things, id, ownerId, session);
				const exactBytes = currentContentStorageSizeBytes(before);
				if (exactBytes === null) await markUserStorageNeedsReconcile(ownerId, session);
				else await applyUserStorageDelta(ownerId, -exactBytes, session);
			}
      if (before || legacyRes.deletedCount > 0) {
        await clearUserActiveFeedAlgorithm(String(ownerId), id, session);
        await boundary.afterWrite?.(null, session);
      }
			deletedThing = !!before;
			deletedLegacy = legacyRes.deletedCount > 0;
		});
	} catch (error) {
		const projected = storageFail(error);
		if (projected) return projected;
		throw error;
	}
	if (!deletedThing && !deletedLegacy) return fail(404, 'Algorithm not found');

  // Active selection was cleared by auth/users in the same transaction.
  // The secure users-store layout stays owned by that module.
  // orphaned branches keep working — parentId is lineage metadata, not a live link
  return { ok: true };
};

export const setActiveAlgorithm = async (ownerId: string, algorithmId: unknown, options: { session?: ClientSession; expectedVersion?: string } = {}): Promise<Fail | { ok: true; activeAlgorithmId: string | null }> => {
  if (algorithmId === null || algorithmId === undefined || algorithmId === '') {
    await setUserActiveFeedAlgorithm(ownerId, null, options);
    return { ok: true, activeAlgorithmId: null };
  }
  if (isDefaultAlgorithm(algorithmId)) {
    await setUserActiveFeedAlgorithm(ownerId, algorithmId, options);
    return { ok: true, activeAlgorithmId: algorithmId };
  }
  const doc = await findOwnedAlgorithm(ownerId, algorithmId, options.session);
  if (!doc) return fail(404, 'Algorithm not found');
  await setUserActiveFeedAlgorithm(ownerId, doc.shareId, options);
  return { ok: true, activeAlgorithmId: doc.shareId };
};

// Apply a batch of engagement events to the given (or active) algorithm.
// trained:false (still ok) when there's nothing to train — no active
// algorithm, or no visible referenced posts.
export const trackEngagement = async (
  ownerId: string,
  activeAlgorithmId: string | null,
  input: { algorithmId?: unknown; events?: unknown }
): Promise<Fail | { ok: true; trained: boolean; applied: number; eventCount?: number }> => {
  const events = sanitizeEvents(input.events);
  if (!events.length) {
    return fail(400, 'events are required');
  }

	const targetId = typeof input.algorithmId === 'string' && input.algorithmId.trim() ? input.algorithmId.trim() : activeAlgorithmId;
  if (!targetId) return { ok: true, trained: false, applied: 0 };

  const found = await findOwnedAlgorithmWithEra(ownerId, targetId);
  if (!found) return fail(404, 'Algorithm not found');
  const { doc, era } = found;

	const features = await getPostFeatures(
		ownerId,
		events.map((event) => event.thingId)
	);
  const now = new Date();
	let applied = 0;
	// Captured from the in-transaction before-image, not the pre-transaction
	// read above: a concurrent flush (second tab/device) commits between them,
	// and a stale total makes the client's before/after crossing check both
	// miss milestones and re-fire ones already celebrated.
	let eventCount = 0;
	try {
		// Weight rows and the root generation replace atomically; the
		// before-image is read inside the transaction so concurrent training is
		// composed rather than lost. Its exact size delta shares the commit with
		// the account ledger.
  if (era === 'things') {
			const things = await getThingsCollection();
			await withHomeMongoTransaction(async (session) => {
				const before = await things.findOne({ shareId: doc.shareId, ownerId, thingtime: 'feed-algorithm' } as any, { session });
				if (!before) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being trained — try again');
				}
				const [complete] = await hydrateAlgorithmWeights(things, [before], session);
        const trained = applyEventsToWeights(complete.crystal?.weights || emptyWeights(), events, features);
				if (!trained.applied) {
					applied = 0;
					eventCount = Math.max(0, Number(before.crystal?.eventCount || 0));
					return;
				}
				const crystal = {
					...(before.crystal || {}),
					weightsGeneration: await replaceAlgorithmWeights(things, before, trained.weights, session),
          weightsCounts: algorithmWeightCounts(trained.weights),
					eventCount: Math.max(0, Number(before.crystal?.eventCount || 0)) + trained.applied,
					lastTrainedAt: now
				};
        delete crystal.weights;
				const extended = before.extended ?? null;
				const tags = Array.isArray(before.tags) ? before.tags : [];
				const sizeBytes = thingStorageSizeBytes({ crystal, extended, tags });
				const deltaBytes = sizeBytes - storedAlgorithmSizeBytes(before);
				if (deltaBytes !== 0) await applyUserStorageDelta(ownerId, deltaBytes, session);
				const write = await things.updateOne(
					{
						_id: before._id,
						ownerId,
						thingtime: 'feed-algorithm',
						...algorithmStorageCas(before)
					} as any,
      {
						$set: {
							crystal,
							extended,
							tags,
							schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
							storageClass: 'content',
							sizeBytes,
							storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION,
							updatedAt: now
						}
					},
					{ session }
    );
				if (write.matchedCount === 0) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being trained — try again');
				}
				applied = trained.applied;
				eventCount = crystal.eventCount;
			});
  } else {
			const things = await getThingsCollection();
			const algorithms = await getFeedAlgorithmsCollection();
			await withHomeMongoTransaction(async (session) => {
				await assertLegacyAlgorithmMutationAllowed(ownerId, things, session);
				const before = (await algorithms.findOne({ shareId: doc.shareId, ownerId } as any, { session })) as any as FeedAlgorithmDoc | null;
				if (!before) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being trained — try again');
				}
				const trained = applyEventsToWeights(before.weights || emptyWeights(), events, features);
				if (!trained.applied) {
					applied = 0;
					eventCount = Math.max(0, Number(before.eventCount || 0));
					return;
				}
				const write = await algorithms.updateOne(
					{ _id: before._id, ownerId, updatedAt: before.updatedAt } as any,
      {
        $set: { weights: trained.weights, lastTrainedAt: now, updatedAt: now },
        $inc: { eventCount: trained.applied }
					} as any,
					{ session }
    );
				if (write.matchedCount === 0) {
					throw new StorageMutationError(409, 'storage_conflict', 'Algorithm changed while it was being trained — try again');
				}
				applied = trained.applied;
				eventCount = Math.max(0, Number(before.eventCount || 0)) + trained.applied;
			});
		}
	} catch (error) {
		const projected = storageFail(error);
		if (projected) return projected;
		throw error;
  }
	// authoritative post-flush total so clients can detect growth-stage
	// crossings (🥚→🐣→🐥→🧠) without double-counting session events
	return { ok: true, trained: applied > 0, applied, eventCount };
};

/** Public directory: explicit listing consent, bounded search, no behavioral profile. */
export const searchListedAlgorithms = async (query: { q?: string | null; cursor?: string | null }) => {
  const things = await getThingsCollection();
  const text = (query.q || '').trim().slice(0, 80);
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match: Record<string, unknown> = {
    thingtime: 'feed-algorithm', 'crystal.shared': true, 'crystal.listed': true,
    ...(text ? { $or: [{ 'crystal.name': { $regex: escaped, $options: 'i' } }, { 'crystal.description': { $regex: escaped, $options: 'i' } }] } : {}),
    ...(query.cursor ? { shareId: { $gt: query.cursor.slice(0, 100) } } : {})
  };
  const legacy = await getFeedAlgorithmsCollection();
  const legacyMatch = {
    shared: true, listed: true,
    ...(text ? { $or: [{ name: { $regex: escaped, $options: 'i' } }, { description: { $regex: escaped, $options: 'i' } }] } : {}),
    ...(query.cursor ? { shareId: { $gt: query.cursor.slice(0, 100) } } : {})
  };
  const [current, old] = await Promise.all([
    things.find(match as any).sort({ shareId: 1 }).limit(21).maxTimeMS(5000)
      .project({ shareId: 1, ownerId: 1, 'crystal.name': 1, 'crystal.emoji': 1, 'crystal.description': 1, 'crystal.eventCount': 1 }).toArray(),
    legacy.find(legacyMatch as any).sort({ shareId: 1 }).limit(21).maxTimeMS(5000)
      .project({ shareId: 1, ownerId: 1, name: 1, emoji: 1, description: 1, eventCount: 1 }).toArray()
  ]);
  // A current-era twin is authoritative even after it was unlisted/unshared.
  const twins = old.length ? await things.find({ thingtime: 'feed-algorithm', shareId: { $in: old.map((doc) => doc.shareId) } } as any).project({ shareId: 1 }).toArray() : [];
  const superseded = new Set(twins.map((doc) => doc.shareId));
  const docs = [...current.map((doc) => ({ ...doc, ...doc.crystal, current: true })), ...old.map((doc) => ({ ...doc, current: false }))]
    .sort((a, b) => a.shareId.localeCompare(b.shareId));
  // Keep both eras at a cursor boundary together so a legacy twin cannot
  // advance the cursor past the authoritative current listing.
  const cutoff = docs[19]?.shareId;
  const page = cutoff ? docs.filter((doc) => doc.shareId.localeCompare(cutoff) <= 0) : docs;
  const visible = page.filter((doc) => doc.current || !superseded.has(doc.shareId));
  const usernames = await resolveAuthorUsernames(visible.map((doc) => String(doc.ownerId)));
  return {
    algorithms: visible.map((doc) => ({ id: doc.shareId, name: doc.name || '', emoji: doc.emoji || '🧠',
      description: doc.description || '', eventCount: doc.eventCount || 0,
      ownerUsername: usernames.get(String(doc.ownerId)) ?? null })),
    nextCursor: docs.length > page.length ? page[page.length - 1].shareId : null
  };
};
