import { randomUUID } from 'node:crypto';
import { getHomeThingsCollection } from '../mongodb/collections';
import { updateAccountedThing, HOME_ACCOUNTED_STORAGE_OPTIONS } from '../storage/accountedThings';
import { withUserVaultKey } from '../auth/vaultKeys';
import { createVaultDataKey, type VaultDataKey } from '../auth/vaultEnvelope';
import { decryptOwnerValue, encryptOwnerValue, type EncryptedVaultValue } from '../auth/vaultCipher';
import { PASSWORD_ENTRY_KIND } from '~/passwords/model';
import { PASSWORD_GRANT_KIND, PASSWORD_VAULT_KIND, strongestPasswordRole, isPasswordVaultRole, type PasswordVaultRole } from '~/passwords/vaults';

// Vaults and individually shared items (api.passwords 1.11).
//
// Key domains. Every entry is sealed in exactly one domain:
//   account  - the owner's account data key (unchanged pre-1.11 personal items).
//              withUserVaultKey binds browser requests to the OWNER's live
//              session, so no other account can ever open these records.
//   vault    - a random per-vault data key.
//   entry    - a random per-item data key, created when a personal item is
//              first shared with someone.
// Shared keys are wrapped by the deployment recovery key bound to their subject
// (vault or entry id). Like the account vault this is server-assisted
// encryption: authorization is decided here before a key is unwrapped, raw keys
// never leave the server, and deleting a vault discards its key.
//
// Grants are protected `password-grant` Things: ownerId = the subject's storage
// owner (their data, their storage), targetId = the principal (user or group
// id). A caller's grants resolve through the existing (targetId, thingtime)
// index; a subject's grants through (thingtime, ownerId). Every grant mutation
// also writes its subject document, so a revocation and a dependent write
// conflict and the transaction retries from a fresh snapshot.

export type SharedKeyRegistry = { version: 1; keyId: string; recovery: EncryptedVaultValue };
export type KeyDomain = { subject: string; registry?: SharedKeyRegistry };
const SHARED_RECOVERY = 'thingtime-password-shared-key:v1:';
const KEY_ID = /^vault-key-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const vaultSubject = (vaultId: string) => `password-vault:${vaultId}`;
export const entrySubject = (entryId: string) => `password-entry:${entryId}`;
// Processing batch for $in lookups; never a product limit on vaults, grants or items.
export const ACCESS_BATCH = 100;

export function createSharedKeyRegistry(subject: string): SharedKeyRegistry {
  const key = createVaultDataKey();
  try { return { version: 1, keyId: key.id, recovery: encryptOwnerValue(SHARED_RECOVERY, subject, key.id, key.bytes.toString('base64url')) }; }
  finally { key.bytes.fill(0); }
}
const restoreShared = (subject: string, registry: SharedKeyRegistry): VaultDataKey => {
  if (registry?.version !== 1 || typeof registry.keyId !== 'string' || !KEY_ID.test(registry.keyId)) throw new Error('The shared vault key could not be unlocked.');
  const bytes = Buffer.from(decryptOwnerValue(SHARED_RECOVERY, subject, registry.keyId, registry.recovery), 'base64url');
  if (bytes.length !== 32) { bytes.fill(0); throw new Error('The shared vault key could not be unlocked.'); }
  return { id: registry.keyId, bytes };
};
/** Server-only: callers MUST authorize the actor for this domain first. Account
 * domains additionally require the owner's own live browser session. */
export async function withDomainKey<T>(domain: KeyDomain, work: (key: VaultDataKey, subject: string) => T | Promise<T>): Promise<T> {
  if (!domain.registry) return withUserVaultKey(domain.subject, key => work(key, domain.subject));
  const key = restoreShared(domain.subject, domain.registry);
  try { return await work(key, domain.subject); } finally { key.bytes.fill(0); }
}
export function entryDomain(doc: any, vault?: any): KeyDomain {
  if (doc.passwordVaultId) {
    if (!vault || vault.shareId !== doc.passwordVaultId || !vault.passwordVaultKey) throw new Error('The vault for this item is unavailable.');
    return { subject: vaultSubject(vault.shareId), registry: vault.passwordVaultKey };
  }
  if (doc.passwordItemKey) return { subject: entrySubject(doc.shareId), registry: doc.passwordItemKey };
  return { subject: String(doc.ownerId) };
}
export const vaultDomain = (vault: any): KeyDomain => ({ subject: vaultSubject(vault.shareId), registry: vault.passwordVaultKey });

/** Audience groups are resolved on the HOME data plane only. A custom data-plane
 * endpoint can never mint memberships that unlock credentials. Group owners are
 * implicit members; orphaned or re-owned memberships grant nothing. Direct
 * membership only, on purpose: unlike users/social.ts groupIdsOf this never
 * follows a group inside a group, so nesting cannot widen vault access. */
export async function homeGroupIdsOf(userId: string): Promise<string[]> {
  const things = await getHomeThingsCollection();
  const [owned, memberships] = await Promise.all([
    things.find({ thingtime: 'group', ownerId: userId } as any).project({ shareId: 1 }).batchSize(ACCESS_BATCH).toArray(),
    things.find({ thingtime: 'group-member', targetId: userId } as any).project({ ownerId: 1, crystal: 1 }).batchSize(ACCESS_BATCH).toArray()
  ]);
  const ids = new Set<string>(owned.map((doc: any) => String(doc.shareId)));
  const memberOwners = new Map<string, string>();
  for (const row of memberships as any[]) if (typeof row.crystal?.groupId === 'string') memberOwners.set(row.crystal.groupId, String(row.ownerId));
  const candidates = [...memberOwners.keys()];
  for (let offset = 0; offset < candidates.length; offset += ACCESS_BATCH) {
    const roots = await things.find({ thingtime: 'group', shareId: { $in: candidates.slice(offset, offset + ACCESS_BATCH) } } as any).project({ shareId: 1, ownerId: 1 }).toArray();
    for (const root of roots as any[]) if (memberOwners.get(String(root.shareId)) === String(root.ownerId)) ids.add(String(root.shareId));
  }
  return [...ids];
}
export async function homeGroup(groupId: string) {
  return (await getHomeThingsCollection()).findOne({ thingtime: 'group', shareId: groupId } as any, { projection: { shareId: 1, ownerId: 1, crystal: 1 } });
}
/** People only: a group nested in this one gives its members no vault access. */
export async function homeGroupMemberCount(group: any) {
  return 1 + await (await getHomeThingsCollection()).countDocuments({ thingtime: 'group-member', ownerId: String(group.ownerId), 'crystal.groupId': String(group.shareId), 'crystal.memberGroupId': { $exists: false } } as any);
}
export async function isHomeGroupMember(group: any, userId: string) {
  if (String(group.ownerId) === userId) return true;
  return !!await (await getHomeThingsCollection()).findOne({ thingtime: 'group-member', ownerId: String(group.ownerId), 'crystal.groupId': String(group.shareId), targetId: userId } as any, { projection: { _id: 1 } });
}

/** The caller plus their audience groups. Groups are resolved lazily, once per
 * request, and only when a grant could matter (never for personal items). */
export type Actor = { id: string; principals: () => Promise<string[]> };
export function accessActor(userId: string): Actor {
  let cached: Promise<string[]> | undefined;
  return { id: userId, principals: () => (cached ??= homeGroupIdsOf(userId).then(ids => [userId, ...ids.filter(id => id !== userId)])) };
}
// A grant applies only when its principal kind matches the resolved principal.
const grantRole = (actorId: string, principals: string[], grant: any): PasswordVaultRole | null => {
  const role = grant?.crystal?.role, type = grant?.crystal?.principalType, target = String(grant?.targetId);
  if (!isPasswordVaultRole(role) || role === 'owner' || grant?.passwordGrantPending) return null;
  if (type === 'user' && target === actorId) return role;
  if (type === 'group' && target !== actorId && principals.includes(target)) return role;
  return null;
};
async function subjectGrantRole(actor: Actor, ownerId: string, subjectType: 'vault' | 'entry', subjectId: string, session?: any) {
  const things = await getHomeThingsCollection(), principals = await actor.principals();
  let best: PasswordVaultRole | null = null;
  for (let offset = 0; offset < principals.length; offset += ACCESS_BATCH) {
    const grants = await things.find({ thingtime: PASSWORD_GRANT_KIND, ownerId, targetId: { $in: principals.slice(offset, offset + ACCESS_BATCH) }, 'crystal.subjectType': subjectType, 'crystal.subjectId': subjectId } as any, { session }).toArray();
    for (const grant of grants) best = strongestPasswordRole(best, grantRole(actor.id, principals, grant));
  }
  return best;
}
export const findVaultDoc = async (vaultId: string, session?: any) =>
  (await getHomeThingsCollection()).findOne({ shareId: vaultId, thingtime: PASSWORD_VAULT_KIND, passwordDeleted: { $ne: true } } as any, { session });
export async function vaultRole(actor: Actor, vault: any, session?: any): Promise<PasswordVaultRole | null> {
  if (!vault || vault.passwordDeleted) return null;
  if (String(vault.ownerId) === actor.id) return 'owner';
  return subjectGrantRole(actor, String(vault.ownerId), 'vault', String(vault.shareId), session);
}
export type EntryAccess = { doc: any; vault: any | null; role: PasswordVaultRole; vaultRole: PasswordVaultRole | null; domain: KeyDomain };
/** Resolves the actor's effective role from current records. Missing and
 * unauthorized entries are indistinguishable (404). */
export async function entryAccess(actor: Actor, entryId: string, session?: any): Promise<EntryAccess | null> {
  const things = await getHomeThingsCollection();
  const doc = await things.findOne({ shareId: entryId, thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true } } as any, { session });
  if (!doc || doc.thingtime?.length !== 1) return null;
  const vault = doc.passwordVaultId ? await findVaultDoc(doc.passwordVaultId, session) : null;
  if (doc.passwordVaultId && (!vault || doc.targetId !== doc.passwordVaultId)) return null;
  const inVault = vault ? await vaultRole(actor, vault, session) : null;
  const personal = !doc.passwordVaultId && String(doc.ownerId) === actor.id ? 'owner' as const : null;
  const item = doc.passwordGrantCount > 0 ? await subjectGrantRole(actor, String(doc.ownerId), 'entry', entryId, session) : null;
  const role = strongestPasswordRole(inVault, personal, item);
  if (!role) return null;
  return { doc, vault, role, vaultRole: inVault, domain: entryDomain(doc, vault) };
}
/** Who may change an item's sharing: its personal owner, or a vault manager. */
export const canShareEntry = (access: EntryAccess, actor: Actor) =>
  access.doc.passwordVaultId ? access.vaultRole === 'owner' || access.vaultRole === 'manager' : String(access.doc.ownerId) === actor.id;

/** Serializes dependent writes against grant changes on the same subject. */
export async function fenceSubject(kind: string, shareId: string, session: any, extra: Record<string, any> = {}) {
  const things = await getHomeThingsCollection();
  const { $inc, ...set } = extra;
  const result = await updateAccountedThing(things, { shareId, thingtime: kind, passwordDeleted: { $ne: true } } as any,
    { $set: { passwordAccessFence: randomUUID(), ...set }, ...($inc ? { $inc } : {}) }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
  if (result.matchedCount !== 1) throw Object.assign(new Error('This item or vault changed. Reopen it and try again.'), { fenceFailed: true });
}

export type AccessibleIndex = {
  /** vaultId -> { doc, role } for every live vault the actor can open. */
  vaults: Map<string, { doc: any; role: PasswordVaultRole }>;
  /** entryId -> { ownerId, role } for individually shared entries. */
  entries: Map<string, { ownerId: string; role: PasswordVaultRole }>;
};
/** Everything the actor can list: owned vaults plus current user/group grants. */
export async function accessibleIndex(actor: Actor): Promise<AccessibleIndex> {
  const things = await getHomeThingsCollection();
  const vaults = new Map<string, { doc: any; role: PasswordVaultRole }>();
  for (const doc of await things.find({ thingtime: PASSWORD_VAULT_KIND, ownerId: actor.id, passwordDeleted: { $ne: true } } as any).batchSize(ACCESS_BATCH).toArray())
    vaults.set(String(doc.shareId), { doc, role: 'owner' });
  const vaultGrants = new Map<string, { ownerId: string; role: PasswordVaultRole }>(), entries = new Map<string, { ownerId: string; role: PasswordVaultRole }>();
  const principals = await actor.principals();
  for (let offset = 0; offset < principals.length; offset += ACCESS_BATCH) {
    const grants = await things.find({ thingtime: PASSWORD_GRANT_KIND, targetId: { $in: principals.slice(offset, offset + ACCESS_BATCH) } } as any).batchSize(ACCESS_BATCH).toArray();
    for (const grant of grants) {
      const role = grantRole(actor.id, principals, grant), subject = String(grant.crystal?.subjectId || '');
      if (!role || !subject) continue;
      const target = grant.crystal?.subjectType === 'vault' ? vaultGrants : grant.crystal?.subjectType === 'entry' ? entries : null;
      const previous = target?.get(subject);
      if (target && (!previous || (previous.ownerId === String(grant.ownerId) && strongestPasswordRole(previous.role, role) === role)))
        target.set(subject, { ownerId: String(grant.ownerId), role: previous ? strongestPasswordRole(previous.role, role)! : role });
    }
  }
  const ids = [...vaultGrants.keys()].filter(id => !vaults.has(id));
  for (let offset = 0; offset < ids.length; offset += ACCESS_BATCH) {
    for (const doc of await things.find({ thingtime: PASSWORD_VAULT_KIND, shareId: { $in: ids.slice(offset, offset + ACCESS_BATCH) }, passwordDeleted: { $ne: true } } as any).toArray()) {
      const grant = vaultGrants.get(String(doc.shareId));
      // A grant only counts for the vault owner that issued it.
      if (grant && grant.ownerId === String(doc.ownerId)) vaults.set(String(doc.shareId), { doc, role: grant.role });
    }
  }
  return { vaults, entries };
}
