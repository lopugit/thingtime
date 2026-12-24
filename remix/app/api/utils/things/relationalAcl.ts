import { createHash, randomUUID } from 'node:crypto';
import { COLLECTION_SCHEMA_VERSIONS, aclFromVisibility, type AclViewer } from '../../../schemas/registry';
import type { ThingDoc } from './things';
import { StorageMutationError } from '../storage/storageCore';
import { ACL_ROOT_BASELINE } from '../mongodb/aclWriteFence';

export const ACL_ENTRY_KIND = 'acl-entry';
/** One row per grant family. `run` answers one question only: may this subject
 * start this exact Action with its owner's authority. It has no root value, so
 * a root without a run generation means nobody but the owner. */
const GRANT_FAMILIES = {
  audience: { generation: 'aclGeneration', revision: 'aclRevision', count: 'aclEntryCount', value: 'acl', idSegment: '', match: { 'crystal.family': { $in: ['audience', null] } } },
  token: { generation: 'tokenAclGeneration', revision: 'tokenAclRevision', count: 'tokenAclEntryCount', value: 'tokenAcl', idSegment: 'token:', match: { 'crystal.family': 'token' } },
  run: { generation: 'runAclGeneration', revision: 'runAclRevision', count: 'runAclEntryCount', value: null, idSegment: 'run:', match: { 'crystal.family': 'run' } }
} as const;
export type GrantFamily = keyof typeof GRANT_FAMILIES;
export const isGrantFamily = (value: unknown): value is GrantFamily => typeof value === 'string' && Object.prototype.hasOwnProperty.call(GRANT_FAMILIES, value);
/** An unknown family must never fall back to audience rows. */
export const grantFields = (family: GrantFamily) => {
  if (!isGrantFamily(family)) throw new Error(`Unknown grant family: ${String(family)}`);
  return GRANT_FAMILIES[family];
};
export const grantFamilyMatch = (family: GrantFamily): Record<string, unknown> => ({ ...grantFields(family).match });
export const legacyTokenAcl = (doc: ThingDoc): string[] => {
  if (doc.tokenAclGeneration !== undefined) return [];
  const entries = Array.isArray(doc.tokenAcl) ? doc.tokenAcl.filter((entry): entry is string => typeof entry === 'string') : [];
  if (doc.createdByTokenId && !entries.includes(`tt:token/${doc.createdByTokenId}`)) entries.push(`tt:token/${doc.createdByTokenId}`);
  return entries;
};

// Only this finite vocabulary remains on a root. Subject membership is a
// relation, never an ever-growing root document or an authorization snapshot.
const BASELINE = new Set(ACL_ROOT_BASELINE);
/** Legacy full-document conversion uses updatedAt CAS but knows no ACL
 * revision. Always invalidate its captured timestamp, even within one ms. */
export const nextAclUpdatedAt = (previous: Date | string, now = Date.now()): Date => {
  const before = new Date(previous).getTime();
  if (!Number.isFinite(before) || !Number.isFinite(now) || Math.max(now, before + 1) > 8640000000000000)
    throw new StorageMutationError(409, 'storage_conflict', 'The Thing timestamp is unavailable. Refresh before editing grants.');
  return new Date(Math.max(now, before + 1));
};
/** Strict-private flows must not infer an owner-only audience from the finite
 * root baseline when additional entries live in a relation. Missing counts on
 * a relational root are unavailable, never an empty audience. */
export const hasRelationalAclEntries = (doc: { aclGeneration?: unknown; aclEntryCount?: unknown }): boolean => doc?.aclGeneration !== undefined && (typeof doc.aclGeneration !== 'string' || !doc.aclGeneration || doc.aclEntryCount !== 0);
export const aclSubject = (entry: string): string => entry.replace(/^-/, '').replace(/^(tt:(?:user|group)\/[^/]+)\/(?:comment|write)$/, '$1');
export const ACL_BASELINE_VERSION = 1;
/** Old evaluators see only owner authority and exclusions. Negative hints keep
 * the existing acl index useful without admitting an old nonowner reader. */
export const legacyAclFence = (baseline: readonly string[]): string[] => ['tt:user', ...new Set(baseline.map(entry => `-${entry.replace(/^-/, '')}`))];
const validBaseline = (doc: ThingDoc): boolean => doc.aclBaselineVersion === ACL_BASELINE_VERSION && Array.isArray(doc.aclBaseline) &&
  doc.aclBaseline.every(entry => typeof entry === 'string' && (BASELINE.has(entry.replace(/^-/, '')) || (!!doc.appId && entry.replace(/^-/, '') === `tt:app/${doc.appId}`))) &&
  JSON.stringify(doc.acl) === JSON.stringify(legacyAclFence(doc.aclBaseline));
export const validRelationalAclRoot = (doc: ThingDoc): boolean => typeof doc.aclGeneration === 'string' && !!doc.aclGeneration && validBaseline(doc);
export const rootAcl = (doc: Pick<ThingDoc, 'acl' | 'visibility' | 'aclGeneration' | 'aclBaseline' | 'aclBaselineVersion' | 'appId'>): string[] => {
  if (doc.aclGeneration !== undefined) return validBaseline(doc as ThingDoc) ? [...doc.aclBaseline!] : ['-tt:all'];
  return Array.isArray(doc.acl) && doc.acl.length ? doc.acl : aclFromVisibility(doc.visibility) || ['tt:user'];
};
/** Indexed coarse candidates only. Hints lose sign, so the protected baseline
 * must also contain the exact logical marker. The prepared evaluator still
 * validates the full baseline and fence before granting nonowner authority. */
export const aclMarkerClause = (...markers: string[]): any => ({ $or: [
  { aclGeneration: { $exists: false }, acl: { $in: markers } },
  { aclGeneration: { $exists: true }, aclBaselineVersion: ACL_BASELINE_VERSION, acl: { $in: markers.map(entry => `-${entry.replace(/^-/, '')}`) }, aclBaseline: { $in: markers } }
] });
export const aclWithoutMarkersClause = (...markers: string[]): any => ({ $or: [
  { aclGeneration: { $exists: false }, acl: { $exists: true, $nin: markers } },
  { aclGeneration: { $exists: true }, aclBaselineVersion: ACL_BASELINE_VERSION, aclBaseline: { $exists: true, $nin: markers } }
] });
export const aclEntryPrefix = (targetId: string, revision: string, family: GrantFamily = 'audience'): string => `acl-entry:${Buffer.byteLength(targetId, 'utf8')}:${targetId}:${grantFields(family).idSegment}${revision}:`;
export const aclEntryId = (targetId: string, revision: string, entry: string, family: GrantFamily = 'audience'): string => `${aclEntryPrefix(targetId, revision, family)}${entry}`;
export const partitionAcl = (entries: readonly string[], appId?: string | null) => {
  const baseline: string[] = [], relational: string[] = [];
  for (const entry of entries) {
    const base = entry.replace(/^-/, '');
    // The namespace clamp admits exactly one app audience; keep that fixed
    // single audience beside its server-stamped namespace for app clients.
    (BASELINE.has(base) || (appId && base === `tt:app/${appId}`) ? baseline : relational).push(entry);
  }
  return { baseline, relational };
};

export const aclSubjectsFor = (viewer: AclViewer): string[] => {
  const subjects: string[] = [];
  if (viewer?.id && viewer.username) subjects.push(`tt:user/${viewer.username.toLowerCase()}`);
  if (viewer?.id) for (const id of viewer.groupIds || []) subjects.push(`tt:group/${id}`);
  if (viewer?.id) for (const id of viewer.extAccountIds || []) subjects.push(`tt:extacct/${id}`);
  return subjects;
};

// A sync caller without a matching, freshly prepared proof fails closed,
// including public roots whose relational rows may contain an exclusion.
const viewerProofKey = (viewer: AclViewer): string => createHash('sha256').update(JSON.stringify([viewer?.id || null, viewer?.username?.toLowerCase() || null, aclSubjectsFor(viewer).sort()])).digest('hex');
const proofs = new WeakMap<object, { viewerKey: string; revision: string; mutationRevision?: string; baselineKey: string; entries: string[] }>();
export const evaluatedAcl = (doc: ThingDoc, viewer: AclViewer): string[] | null => {
  if (doc.aclGeneration === undefined) return rootAcl(doc);
  if (typeof doc.aclGeneration !== 'string' || !doc.aclGeneration || !validBaseline(doc)) return null;
  const proof = proofs.get(doc);
  return proof && proof.viewerKey === viewerProofKey(viewer) && proof.revision === doc.aclGeneration && proof.mutationRevision === doc.aclRevision && proof.baselineKey === JSON.stringify(doc.aclBaseline) ? [...rootAcl(doc), ...proof.entries] : null;
};

/** Page-sized, subject-selective lookup. Does not enumerate an audience. */
export const prepareRelationalAcls = async (things: any, docs: readonly ThingDoc[], viewer: AclViewer, session?: any): Promise<void> => {
  // Page preparation is the one shared step before every synchronous canView
  // page filter, so read-fenced tokens prove their grants here too.
  await prepareTokenReadGrants(things, docs, viewer as TokenReadViewer, session);
  for (const doc of docs) if (doc.aclGeneration !== undefined) proofs.delete(doc);
  const relational = docs.filter(doc => typeof doc.aclGeneration === 'string' && !!doc.aclGeneration);
  if (!relational.length) return;
  const entries = candidateEntriesFor(viewer, true);
  const byTarget = new Map<string, string[]>();
  // Several copies of one document may be judged together: ask for it once.
  const ids = [...new Set(relational.flatMap(doc => entries.map(entry => aclEntryId(doc.shareId, doc.aclGeneration!, entry))))];
  // Rows are matched back by target id, not by scanning the page per row.
  const byShareId = new Map<string, ThingDoc[]>();
  for (const doc of relational) byShareId.set(doc.shareId, [...(byShareId.get(doc.shareId) || []), doc]);
  // Point lookups use the existing unique shareId index. Query batches are
  // backpressure, not an audience or membership limit.
  for (let offset = 0; offset < ids.length; offset += 250) {
    const cursor = things.find({ ...grantFamilyMatch('audience'), thingtime: ACL_ENTRY_KIND, 'crystal.revoked': { $ne: true }, shareId: { $in: ids.slice(offset, offset + 250) } },
      { projection: { targetId: 1, ownerId: 1, crystal: 1 }, ...(session ? { session } : {}) });
    for await (const row of cursor) {
      if (!byShareId.get(row.targetId)?.some(doc => doc.ownerId === row.ownerId && doc.aclGeneration === row.crystal.revision)) continue;
      const matches = byTarget.get(row.targetId) || [];
      matches.push(row.crystal.entry);
      byTarget.set(row.targetId, matches);
    }
  }
  // A generation replacement removes old rows atomically. Revalidate the
  // root after looking up its rows, otherwise an old public baseline combined
  // with a just-deleted negative entry could grant a reader neither committed
  // audience admitted. A changed/deleted root leaves no usable proof.
  const current = new Map<string, any>();
  const targetIds = [...new Set(relational.map(doc => doc.shareId))];
  for (let offset = 0; offset < targetIds.length; offset += 250) {
    const cursor = things.find({ shareId: { $in: targetIds.slice(offset, offset + 250) } },
      { projection: { shareId: 1, ownerId: 1, appId: 1, acl: 1, aclBaseline: 1, aclBaselineVersion: 1, aclGeneration: 1, aclRevision: 1 }, ...(session ? { session } : {}) });
    for await (const row of cursor) current.set(row.shareId, row);
  }
  const viewerKey = viewerProofKey(viewer);
  for (const doc of relational) {
    const live = current.get(doc.shareId);
    if (live?.ownerId === doc.ownerId && live.aclGeneration === doc.aclGeneration && live.aclRevision === doc.aclRevision && validRelationalAclRoot(live) && JSON.stringify(live.aclBaseline) === JSON.stringify(doc.aclBaseline))
      proofs.set(doc, { viewerKey, revision: doc.aclGeneration!, mutationRevision: doc.aclRevision, baselineKey: JSON.stringify(doc.aclBaseline), entries: byTarget.get(doc.shareId) || [] });
  }
};

/** Relational candidate join, before filtering/sort/limit. The exact evaluator
 * still applies specificity, exclusions and all non-ACL authorization fences. */
export const candidateEntriesFor = (viewer: AclViewer, exclusions = false): string[] => aclSubjectsFor(viewer).flatMap(subject => {
  const grants = /^(tt:user|tt:group)\//.test(subject) ? [subject, `${subject}/comment`, `${subject}/write`] : [subject];
  return exclusions ? [...grants, ...grants.map(entry => `-${entry}`)] : grants;
});

export const relationalAclCandidateStages = (collectionName: string, viewer: AclViewer): any[] => [
  { $set: { _aclCandidateIds: { $map: { input: candidateEntriesFor(viewer), as: 'entry', in: {
    $concat: ['acl-entry:', { $toString: { $strLenBytes: '$shareId' } }, ':', '$shareId', ':', { $ifNull: ['$aclGeneration', ''] }, ':', '$$entry']
  } } } } },
  { $lookup: { from: collectionName, localField: '_aclCandidateIds', foreignField: 'shareId', pipeline: [
    { $match: { ...grantFamilyMatch('audience'), thingtime: ACL_ENTRY_KIND, 'crystal.revoked': { $ne: true } } }, { $limit: 1 }, { $project: { _id: 1 } }
  ], as: '_aclCandidate' } },
  { $unset: '_aclCandidateIds' }
];

/** Called only inside the root's content transaction. Child rows are private,
 * non-billable authorization plumbing and use the same data-plane client. */
export const replaceRelationalAcl = async (things: any, doc: ThingDoc, entries: readonly string[], session: any, family: GrantFamily = 'audience'): Promise<void> => {
  const fields = grantFields(family);
  const { baseline, relational } = family === 'audience' ? partitionAcl(entries, doc.appId) : { baseline: [], relational: entries };
  const revision = randomUUID();
  await things.deleteMany({ ...grantFamilyMatch(family), thingtime: ACL_ENTRY_KIND, targetId: doc.shareId, ownerId: doc.ownerId }, { session });
  for (let offset = 0; offset < relational.length; offset += 250) {
    await things.insertMany(relational.slice(offset, offset + 250).map(entry => ({
      schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, shareId: aclEntryId(doc.shareId, revision, entry, family),
      thingtime: [ACL_ENTRY_KIND], ownerId: doc.ownerId, targetId: doc.shareId, parentId: doc.shareId,
      acl: ['tt:user'], storageClass: 'control', crystal: { family, revision, entry, subject: aclSubject(entry) },
      createdAt: doc.updatedAt, updatedAt: doc.updatedAt
    })), { session });
  }
  // Run grants never touch the audience or token values and their write fence.
  if (fields.value) {
    doc.aclWriteFenceAfter = new Date(doc.updatedAt);
    (doc as any)[fields.value] = family === 'audience' ? legacyAclFence(baseline) : baseline;
  }
  if (family === 'audience') { doc.aclBaseline = baseline; doc.aclBaselineVersion = ACL_BASELINE_VERSION; }
  (doc as any)[fields.generation] = revision;
  (doc as any)[fields.revision] = randomUUID();
  (doc as any)[fields.count] = relational.length;
  if (family === 'token') delete doc.createdByTokenId;
};

export const assertRelationalAclSnapshot = async (things: any, docs: readonly ThingDoc[], counts: ReadonlyMap<string, number>, session?: any, family: GrantFamily = 'audience'): Promise<void> => {
  const fields = grantFields(family);
  const relational = docs.filter(doc => !!(doc as any)[fields.generation]);
  const conflict = () => new StorageMutationError(409, 'storage_conflict', 'The audience changed while it was being read. Refresh and try again.');
  for (const doc of relational) if ((family === 'audience' && !validRelationalAclRoot(doc)) || !Number.isSafeInteger((doc as any)[fields.count]) || (doc as any)[fields.count] < 0 || counts.get(doc.shareId) !== (doc as any)[fields.count]) throw conflict();
  // Before-image snapshots may intentionally follow root deletion in this
  // same transaction. Its snapshot already binds the complete generation.
  if (session || !relational.length) return;
  const current = new Map<string, any>();
  const ids = [...new Set(relational.map(doc => doc.shareId))];
  for (let offset = 0; offset < ids.length; offset += 250) {
    for await (const row of things.find({ shareId: { $in: ids.slice(offset, offset + 250) } }, { projection: { shareId: 1, ownerId: 1, appId: 1, acl: 1, aclBaseline: 1, aclBaselineVersion: 1, [fields.generation]: 1, [fields.revision]: 1 } })) current.set(row.shareId, row);
  }
  for (const doc of relational) {
    const live = current.get(doc.shareId);
    if (!live || live.ownerId !== doc.ownerId || live[fields.generation] !== (doc as any)[fields.generation] || live[fields.revision] !== (doc as any)[fields.revision] || (family === 'audience' && (!validRelationalAclRoot(live) || JSON.stringify(live.aclBaseline) !== JSON.stringify(doc.aclBaseline)))) throw conflict();
  }
};

/** Run entries name a subject and nothing else: no capability suffix, circle or
 * exclusion. Null means the list is not usable. */
export const sanitizeRunEntries = (value: unknown): string[] | null => {
  if (!Array.isArray(value) || !value.length) return null;
  const entries = value.map(raw => typeof raw !== 'string' || !/^tt:(user|group)\/[^/\s]+$/.test(raw.trim()) ? null
    // Usernames are stored in lower case; group ids are opaque and stay exact.
    : raw.trim().startsWith('tt:user/') ? raw.trim().toLowerCase() : raw.trim());
  return entries.some(entry => entry === null) ? null : [...new Set(entries as string[])];
};

/** Entries stored on the root itself. Run grants have none. */
export const grantBaseline = (doc: ThingDoc, family: GrantFamily): string[] =>
  family === 'audience' ? [...rootAcl(doc)] : family === 'token' ? legacyTokenAcl(doc) : [];

/** Trusted compatibility only: normal authorization always uses subject queries. */
export const readAllThingAclEntries = async (things: any, doc: ThingDoc, session?: any, family: GrantFamily = 'audience'): Promise<string[]> => {
  const fields = grantFields(family);
  const result = grantBaseline(doc, family);
  const generation = (doc as any)[fields.generation];
  if (generation === undefined) return result;
  if (family === 'audience' && !validBaseline(doc)) throw new StorageMutationError(409, 'storage_conflict', 'Audience compatibility fence is unavailable. Refresh and retry.');
  if (typeof generation !== 'string' || !generation) throw new StorageMutationError(409, 'storage_conflict', 'Grant generation is unavailable. Refresh and retry.');
  const cursor = things.find({ ...grantFamilyMatch(family), thingtime: ACL_ENTRY_KIND, targetId: doc.shareId, ownerId: doc.ownerId,
    'crystal.revision': generation, 'crystal.revoked': { $ne: true } }, { ...(session ? { session } : {}), projection: { 'crystal.entry': 1 } });
  let count = 0;
  for await (const row of cursor) { result.push(row.crystal.entry); count++; }
  await assertRelationalAclSnapshot(things, [doc], new Map([[doc.shareId, count]]), session, family);
  return result;
};

// ---------------------------------------------------------------------------
// Token read fence. A personal access token minted with sandboxReads may only
// READ things carrying its tt:token/<id> grant (its own creations plus things
// the owner granted it). canView is synchronous, so grant rows are proven in
// one page-sized query beforehand and remembered per exact document object,
// token and grant generation/revision. A document without a fresh proof is
// invisible to a read-fenced token: an unprepared caller fails closed.
type TokenReadViewer = { pat?: { tokenId: string; sandboxReads?: boolean } | null } | null | undefined;
const tokenReadProofs = new WeakMap<object, { tokenId: string; generation: string; revision: string }>();

/** The token id a read-fenced viewer is confined to, or null. */
export const tokenReadFenceOf = (viewer: TokenReadViewer): string | null =>
  viewer?.pat?.sandboxReads === true && typeof viewer.pat.tokenId === 'string' && viewer.pat.tokenId ? viewer.pat.tokenId : null;

export const tokenReadProven = (doc: ThingDoc, tokenId: string): boolean => {
  if (doc.tokenAclGeneration === undefined) return legacyTokenAcl(doc).includes(`tt:token/${tokenId}`);
  const proof = tokenReadProofs.get(doc);
  return !!proof && proof.tokenId === tokenId && proof.generation === doc.tokenAclGeneration && proof.revision === doc.tokenAclRevision;
};

/** True when a read-fenced viewer has no proven grant on this exact document. */
export const tokenReadFenceBlocks = (viewer: TokenReadViewer, doc: ThingDoc): boolean => {
  const tokenId = tokenReadFenceOf(viewer);
  return !!tokenId && !tokenReadProven(doc, tokenId);
};

/** Page-sized point lookup on the unique shareId index (same shape as the
 * audience proofs). Grants only restrict: a proof never widens the audience
 * check canView performs afterwards. */
export const prepareTokenReadGrants = async (things: any, docs: readonly ThingDoc[], viewer: TokenReadViewer, session?: any): Promise<void> => {
  const tokenId = tokenReadFenceOf(viewer);
  if (!tokenId) return;
  const entry = `tt:token/${tokenId}`;
  const relational = docs.filter(doc => typeof doc.tokenAclGeneration === 'string' && !!doc.tokenAclGeneration && typeof doc.tokenAclRevision === 'string' && !!doc.tokenAclRevision);
  for (const doc of relational) tokenReadProofs.delete(doc);
  if (!relational.length) return;
  const ids = relational.map(doc => aclEntryId(doc.shareId, doc.tokenAclGeneration!, entry, 'token'));
  const granted = new Set<string>();
  for (let offset = 0; offset < ids.length; offset += 250) {
    const cursor = things.find({ ...grantFamilyMatch('token'), thingtime: ACL_ENTRY_KIND, 'crystal.entry': entry, 'crystal.revoked': { $ne: true }, shareId: { $in: ids.slice(offset, offset + 250) } },
      { projection: { targetId: 1, ownerId: 1, 'crystal.revision': 1 }, ...(session ? { session } : {}) });
    for await (const row of cursor) granted.add(JSON.stringify([row.targetId, row.ownerId, row.crystal?.revision]));
  }
  for (const doc of relational) {
    if (granted.has(JSON.stringify([doc.shareId, doc.ownerId, doc.tokenAclGeneration])))
      tokenReadProofs.set(doc, { tokenId, generation: doc.tokenAclGeneration!, revision: doc.tokenAclRevision! });
  }
};

/** Token grants restrict already-authenticated sandbox PAT mutations only.
 * They never grant audience visibility, app access, or a broader token scope. */
export const tokenGrantAllows = async (things: any, doc: ThingDoc, tokenId: string, session?: any): Promise<boolean> => {
  const entry = `tt:token/${tokenId}`;
  if (doc.tokenAclGeneration === undefined) return legacyTokenAcl(doc).includes(entry);
  if (typeof doc.tokenAclGeneration !== 'string' || !doc.tokenAclGeneration || typeof doc.tokenAclRevision !== 'string' || !doc.tokenAclRevision) return false;
  const grant = await things.findOne({ shareId: aclEntryId(doc.shareId, doc.tokenAclGeneration, entry, 'token'), thingtime: ACL_ENTRY_KIND,
    ownerId: doc.ownerId, targetId: doc.shareId, 'crystal.family': 'token', 'crystal.revision': doc.tokenAclGeneration,
    'crystal.entry': entry, 'crystal.revoked': { $ne: true } }, session ? { session, projection: { _id: 1 } } : { projection: { _id: 1 } });
  if (!grant) return false;
  return !!await things.findOne({ shareId: doc.shareId, ownerId: doc.ownerId,
    tokenAclGeneration: doc.tokenAclGeneration, tokenAclRevision: doc.tokenAclRevision }, session ? { session, projection: { _id: 1 } } : { projection: { _id: 1 } });
};

/** May this visitor start this Action with its owner's authority? Point
 * lookups only: the visitor's username and each group they belong to now.
 * `groupIds` must be freshly resolved (users/social.ts groupIdsOf). A group
 * counts only while it belongs to the Action's owner, so another account can
 * never add members to a grant. Never consulted by any audience check. */
export const runGrantAllows = async (things: any, action: ThingDoc, visitor: { id: string; username?: string | null; groupIds: ReadonlySet<string> }, session?: any): Promise<boolean> => {
  const generation = action.runAclGeneration, revision = action.runAclRevision;
  if (typeof generation !== 'string' || !generation || typeof revision !== 'string' || !revision || !visitor.id || visitor.id === action.ownerId) return false;
  const options = (projection: Record<string, 1>) => ({ projection, ...(session ? { session } : {}) });
  const userEntry = visitor.username ? `tt:user/${visitor.username.toLowerCase()}` : null;
  const entries = [...(userEntry ? [userEntry] : []), ...[...visitor.groupIds].map(id => `tt:group/${id}`)];
  let allowed = false;
  for (let offset = 0; offset < entries.length && !allowed; offset += 250) {
    const matched: string[] = [];
    for await (const row of things.find({ ...grantFamilyMatch('run'), shareId: { $in: entries.slice(offset, offset + 250).map(entry => aclEntryId(action.shareId, generation, entry, 'run')) },
      thingtime: ACL_ENTRY_KIND, ownerId: action.ownerId, targetId: action.shareId, 'crystal.revision': generation, 'crystal.revoked': { $ne: true } }, options({ 'crystal.entry': 1 }))) matched.push(row.crystal.entry);
    const groupIds = matched.filter(entry => entry.startsWith('tt:group/')).map(entry => entry.slice('tt:group/'.length));
    allowed = (!!userEntry && matched.includes(userEntry)) ||
      (groupIds.length > 0 && !!await things.findOne({ shareId: { $in: groupIds }, thingtime: 'group', ownerId: action.ownerId }, options({ _id: 1 })));
  }
  return allowed && !!await things.findOne({ shareId: action.shareId, ownerId: action.ownerId, runAclGeneration: generation, runAclRevision: revision }, options({ _id: 1 }));
};
