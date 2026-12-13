import { randomUUID } from 'node:crypto';
import { getHomeThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { deleteAccountedThing, deleteAccountedThings, insertAccountedThing, updateAccountedThing, HOME_ACCOUNTED_STORAGE_OPTIONS } from '../storage/accountedThings';
import { findUserById } from '../auth/users';
import { emitSystemNotification } from '../notifications/notifications';
import { resolveProfiles } from '../things/things';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { PASSWORD_ENTRY_KIND, validPasswordId } from '~/passwords/model';
import {
  PASSWORD_GRANT_KIND, PASSWORD_VAULT_KIND, canManagePasswordAccess, validatePasswordGrantRole, validatePasswordGrantSubject,
  validatePasswordPrincipal, validatePasswordVaultDetails, type PasswordGrant, type PasswordInvite, type PasswordPerson, type PasswordVault, type PasswordVaultRole
} from '~/passwords/vaults';
import {
  ACCESS_BATCH, accessibleIndex, canShareEntry, createSharedKeyRegistry, entryAccess, fenceSubject, findVaultDoc, homeGroup, homeGroupMemberCount,
  isHomeGroupMember, accessActor, vaultRole, vaultSubject, type Actor
} from './access';
import { PasswordManagerError, ensureShareableEntryDomain } from './passwords';
import { deletePasswordFiles } from './files';

// Vault lifecycle and grants for api.passwords 1.11. See access.ts for the key
// domains and the grant record shape. Every operation reauthorizes the caller
// from current records; nothing is cached between requests.

const HOME = HOME_ACCOUNTED_STORAGE_OPTIONS;
const person = (id: string, profiles: Map<string, any>): PasswordPerson => {
  const profile = profiles.get(id);
  return { id, ...(profile?.username ? { username: profile.username } : {}), ...(profile?.displayName || profile?.username ? { name: profile.displayName || profile.username } : {}), ...(profile?.avatarUrl ? { avatar: profile.avatarUrl } : {}) };
};
const itemCount = async (vaultId: string) => (await getHomeThingsCollection()).countDocuments({ targetId: vaultId, thingtime: PASSWORD_ENTRY_KIND, passwordVaultId: vaultId, passwordDeleted: { $ne: true } } as any);
const projectVault = (doc: any, role: PasswordVaultRole, owner: PasswordPerson | null, items: number): PasswordVault => ({
  id: String(doc.shareId), ownerId: String(doc.ownerId), owner, role,
  name: String(doc.crystal?.name || 'Vault'), description: String(doc.crystal?.description || ''), icon: String(doc.crystal?.icon || '🔐'), color: doc.crystal?.color || 'blue',
  grantCount: Math.max(0, doc.passwordGrantCount ?? 0), itemCount: items, revision: doc.passwordRevision ?? 1,
  createdAt: new Date(doc.createdAt).toISOString(), updatedAt: new Date(doc.updatedAt).toISOString()
});

export async function listPasswordVaults(actorId: string) {
  const actor = await accessActor(actorId);
  const index = await accessibleIndex(actor);
  const docs = [...index.vaults.values()];
  const profiles = await resolveProfiles([...new Set(docs.map(({ doc }) => String(doc.ownerId)))]);
  const counts = await Promise.all(docs.map(({ doc }) => itemCount(String(doc.shareId))));
  const vaults = docs.map(({ doc, role }, i) => projectVault(doc, role, person(String(doc.ownerId), profiles), counts[i]))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  // Individually shared items from other people (not counting your own shares).
  const ids = [...index.entries.keys()];
  let sharedCount = 0;
  for (let offset = 0; offset < ids.length; offset += ACCESS_BATCH)
    sharedCount += await (await getHomeThingsCollection()).countDocuments({ shareId: { $in: ids.slice(offset, offset + ACCESS_BATCH) }, thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true }, passwordGrantCount: { $gt: 0 }, ownerId: { $ne: actor.id } } as any);
  return { vaults, sharedCount, invites: await listInvites(actor.id) };
}

/** Pending invitations addressed to the caller, newest first. */
async function listInvites(userId: string): Promise<PasswordInvite[]> {
  const things = await getHomeThingsCollection();
  const grants = await things.find({ thingtime: PASSWORD_GRANT_KIND, targetId: userId, 'crystal.principalType': 'user', passwordGrantPending: true } as any).sort({ createdAt: -1, shareId: 1 }).batchSize(ACCESS_BATCH).toArray();
  const invites: PasswordInvite[] = [];
  const profiles = await resolveProfiles([...new Set<string>(grants.map(grant => String(grant.crystal?.grantedBy || grant.ownerId)))]);
  for (const grant of grants) {
    const type = grant.crystal?.subjectType, kind = type === 'vault' ? PASSWORD_VAULT_KIND : type === 'entry' ? PASSWORD_ENTRY_KIND : null;
    // Only invitations whose subject is still live and still owned by the inviter's storage owner.
    const subject = kind && await things.findOne({ shareId: String(grant.crystal.subjectId), thingtime: kind, ownerId: String(grant.ownerId), passwordDeleted: { $ne: true } } as any, { projection: { crystal: 1 } });
    if (!subject) continue;
    invites.push({ id: String(grant.shareId), subject: { type, id: String(grant.crystal.subjectId) }, role: grant.crystal.role,
      name: String(subject.crystal?.name || subject.crystal?.title || (type === 'vault' ? 'Vault' : 'Item')),
      ...(type === 'vault' ? { icon: String(subject.crystal?.icon || '🔐'), color: subject.crystal?.color || 'blue' } : {}),
      from: person(String(grant.crystal?.grantedBy || grant.ownerId), profiles), createdAt: new Date(grant.createdAt).toISOString() });
  }
  return invites;
}

/** The invitee accepts; declining is grant-revoke on the same grant id. */
export async function acceptPasswordInvite(actorId: string, input: any) {
  if (!validPasswordId(input?.grantId)) throw new PasswordManagerError(400, 'Choose an invitation.');
  const things = await getHomeThingsCollection();
  return withHomeMongoTransaction(async session => {
    const grant = await things.findOne({ shareId: input.grantId, thingtime: PASSWORD_GRANT_KIND, 'crystal.principalType': 'user', targetId: actorId } as any, { session });
    if (!grant) throw new PasswordManagerError(404, 'Invitation not found.');
    if (!grant.passwordGrantPending) return { accepted: true };
    const kind = grant.crystal?.subjectType === 'vault' ? PASSWORD_VAULT_KIND : PASSWORD_ENTRY_KIND;
    try { await fenceSubject(kind, String(grant.crystal?.subjectId), session); }
    catch (error) { if ((error as any)?.fenceFailed) throw new PasswordManagerError(404, 'This invitation is no longer available.'); throw error; }
    await updateAccountedThing(things, { shareId: grant.shareId, thingtime: PASSWORD_GRANT_KIND, passwordGrantPending: true } as any, { $unset: { passwordGrantPending: '' }, $set: { updatedAt: new Date() } }, { session, ...HOME });
    return { accepted: true };
  });
}

export async function savePasswordVault(actorId: string, input: any) {
  const actor = await accessActor(actorId);
  if (!validPasswordId(input?.id) || !validPasswordId(input?.writeId) || !Number.isSafeInteger(input?.revision) || input.revision < 0) throw new PasswordManagerError(400, 'A valid vault id, write id, and revision are required.');
  let details;
  try { details = validatePasswordVaultDetails(input.vault); } catch (error) { throw new PasswordManagerError(400, (error as Error).message); }
  const things = await getHomeThingsCollection();
  const { doc, role } = await withHomeMongoTransaction(async session => {
    const previous = await things.findOne({ shareId: input.id }, { session });
    if (previous && (previous.thingtime?.length !== 1 || previous.thingtime[0] !== PASSWORD_VAULT_KIND)) throw new PasswordManagerError(404, 'Vault not found.');
    if (previous?.passwordDeleted) throw new PasswordManagerError(String(previous.ownerId) === actor.id ? 410 : 404, String(previous.ownerId) === actor.id ? 'This vault was deleted.' : 'Vault not found.');
    const now = new Date();
    if (!previous) {
      if (input.revision !== 0) throw new PasswordManagerError(404, 'Vault not found.');
      const doc = { shareId: input.id, ownerId: actor.id, thingtime: [PASSWORD_VAULT_KIND], schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, acl: [ACL_OWNER],
        crystal: details, extended: null, tags: [], targetId: null, passwordVaultKey: createSharedKeyRegistry(vaultSubject(input.id)), passwordGrantCount: 0,
        passwordRevision: 1, passwordWriteId: input.writeId, createdAt: now, updatedAt: now };
      await insertAccountedThing(things, doc, { session, ...HOME });
      return { doc, role: 'owner' as PasswordVaultRole };
    }
    const role = await vaultRole(actor, previous, session);
    if (!role) throw new PasswordManagerError(404, 'Vault not found.');
    if (!canManagePasswordAccess(role)) throw new PasswordManagerError(403, 'Only vault owners and managers can change vault details.');
    // Vault details are not secret, so a replay compares them directly.
    if (previous.passwordWriteId === input.writeId) {
      if (JSON.stringify(previous.crystal) !== JSON.stringify(details)) throw new PasswordManagerError(409, 'This save id was already used for different details.');
      return { doc: previous, role };
    }
    if (previous.passwordRevision !== input.revision) throw new PasswordManagerError(409, 'This vault changed elsewhere. Reopen it before saving.');
    const set = { crystal: details, passwordRevision: previous.passwordRevision + 1, passwordWriteId: input.writeId, updatedAt: now };
    const updated = await updateAccountedThing(things, { shareId: input.id, thingtime: PASSWORD_VAULT_KIND, passwordDeleted: { $ne: true }, passwordRevision: previous.passwordRevision }, { $set: set }, { session, ...HOME });
    if (updated.matchedCount !== 1) throw new PasswordManagerError(409, 'This vault changed while saving.');
    return { doc: { ...previous, ...set }, role };
  });
  const profiles = await resolveProfiles([String(doc.ownerId)]);
  return { vault: projectVault(doc, role, person(String(doc.ownerId), profiles), await itemCount(input.id)) };
}

/** Owner only. Tombstones the vault and discards its key first (no further
 * access or decryption), then removes its items, files and grants in batches.
 * Re-issuing the request resumes an interrupted cleanup. */
export async function deletePasswordVault(actorId: string, input: any) {
  const actor = await accessActor(actorId);
  if (!validPasswordId(input?.id)) throw new PasswordManagerError(400, 'Choose a vault.');
  const things = await getHomeThingsCollection();
  const vault = await withHomeMongoTransaction(async session => {
    const previous = await things.findOne({ shareId: input.id, thingtime: PASSWORD_VAULT_KIND }, { session });
    if (!previous || previous.thingtime?.length !== 1) throw new PasswordManagerError(404, 'Vault not found.');
    if (previous.passwordDeleted) {
      if (String(previous.ownerId) !== actor.id) throw new PasswordManagerError(404, 'Vault not found.');
      return previous;
    }
    const role = await vaultRole(actor, previous, session);
    if (!role) throw new PasswordManagerError(404, 'Vault not found.');
    if (role !== 'owner') throw new PasswordManagerError(403, 'Only the vault owner can delete it.');
    if (previous.passwordRevision !== input.revision) throw new PasswordManagerError(409, 'This vault changed. Reopen it before deleting.');
    const updated = await updateAccountedThing(things, { shareId: input.id, thingtime: PASSWORD_VAULT_KIND, passwordRevision: previous.passwordRevision },
      { $set: { crystal: {}, passwordDeleted: true, passwordGrantCount: 0, passwordRevision: previous.passwordRevision + 1, updatedAt: new Date() }, $unset: { passwordVaultKey: '', passwordWriteId: '' } }, { session, ...HOME });
    if (updated.matchedCount !== 1) throw new PasswordManagerError(409, 'This vault changed while deleting.');
    return previous;
  });
  let deleted = 0;
  for (;;) {
    const batch = await things.find({ targetId: input.id, thingtime: PASSWORD_ENTRY_KIND, passwordVaultId: input.id, passwordDeleted: { $ne: true } } as any, { projection: { shareId: 1, ownerId: 1, passwordRevision: 1 } }).limit(ACCESS_BATCH).toArray();
    if (!batch.length) break;
    for (const item of batch) {
      await withHomeMongoTransaction(async session => {
        const result = await updateAccountedThing(things, { shareId: item.shareId, thingtime: PASSWORD_ENTRY_KIND, passwordVaultId: input.id, passwordDeleted: { $ne: true } },
          { $set: { crystal: {}, passwordDeleted: true, passwordGrantCount: 0, passwordRevision: (item.passwordRevision ?? 0) + 1, updatedAt: new Date() }, $unset: { passwordWriteDigest: '', passwordWriteId: '', passwordItemKey: '' } }, { session, ...HOME });
        if (result.matchedCount) await deleteAccountedThings(things, { thingtime: PASSWORD_GRANT_KIND, ownerId: String(item.ownerId), 'crystal.subjectType': 'entry', 'crystal.subjectId': item.shareId }, { session, ...HOME });
      });
      await deletePasswordFiles(String(item.ownerId), item.shareId);
      deleted++;
    }
  }
  await withHomeMongoTransaction(session => deleteAccountedThings(things, { thingtime: PASSWORD_GRANT_KIND, ownerId: String(vault.ownerId), 'crystal.subjectType': 'vault', 'crystal.subjectId': input.id }, { session, ...HOME }));
  return { deleted };
}

type Subject = { type: 'vault' | 'entry'; id: string };
/** The caller's role on a subject, whether they can change its sharing, and its storage owner. */
async function subjectAccess(actor: Actor, subject: Subject, session?: any) {
  if (subject.type === 'vault') {
    const vault = await findVaultDoc(subject.id, session);
    const role = vault ? await vaultRole(actor, vault, session) : null;
    return role ? { role, canManage: canManagePasswordAccess(role), ownerId: String(vault!.ownerId), doc: vault, entry: null } : null;
  }
  const access = await entryAccess(actor, subject.id, session);
  return access ? { role: access.role, canManage: canShareEntry(access, actor), ownerId: String(access.doc.ownerId), doc: access.doc, entry: access } : null;
}
const grantFilter = (ownerId: string, subject: Subject) => ({ thingtime: PASSWORD_GRANT_KIND, ownerId, 'crystal.subjectType': subject.type, 'crystal.subjectId': subject.id });
async function projectGrants(docs: any[], subject: Subject): Promise<PasswordGrant[]> {
  const users = docs.filter(doc => doc.crystal?.principalType === 'user').map(doc => String(doc.targetId));
  const profiles = await resolveProfiles(users);
  const groups = new Map<string, { name: string; memberCount: number }>();
  for (const doc of docs.filter(doc => doc.crystal?.principalType === 'group')) {
    const group = await homeGroup(String(doc.targetId));
    groups.set(String(doc.targetId), group ? { name: String(group.crystal?.name || 'Group'), memberCount: await homeGroupMemberCount(group) } : { name: 'Deleted group', memberCount: 0 });
  }
  return docs.map(doc => {
    const id = String(doc.targetId), type = doc.crystal.principalType as 'user' | 'group';
    const principal = type === 'user'
      ? (() => { const p = person(id, profiles); return { type, id, name: p.name || p.username || 'Thingtime member', ...(p.username ? { username: p.username } : {}), ...(p.avatar ? { avatar: p.avatar } : {}) }; })()
      : { type, id, ...groups.get(id)! };
    return { id: String(doc.shareId), subject, principal, role: doc.crystal.role, ...(doc.passwordGrantPending ? { pending: true } : {}), createdAt: new Date(doc.createdAt).toISOString() };
  });
}

export async function listPasswordGrants(actorId: string, input: any) {
  const actor = await accessActor(actorId);
  let subject: Subject;
  try { subject = validatePasswordGrantSubject(input?.subject); } catch (error) { throw new PasswordManagerError(400, (error as Error).message); }
  const access = await subjectAccess(actor, subject);
  if (!access) throw new PasswordManagerError(404, subject.type === 'vault' ? 'Vault not found.' : 'Password entry not found.');
  const docs = await (await getHomeThingsCollection()).find(grantFilter(access.ownerId, subject) as any).sort({ createdAt: 1, shareId: 1 }).toArray();
  const profiles = await resolveProfiles([access.ownerId]);
  return { grants: await projectGrants(docs, subject), role: access.role, canManage: access.canManage, owner: person(access.ownerId, profiles) };
}

export async function savePasswordGrant(actorId: string, input: any) {
  const actor = await accessActor(actorId);
  let subject: Subject, principal: { type: 'user' | 'group'; id: string }, role;
  try {
    subject = validatePasswordGrantSubject(input?.subject);
    principal = validatePasswordPrincipal(input?.principal);
    role = validatePasswordGrantRole(subject, input?.role);
  } catch (error) { throw new PasswordManagerError(400, (error as Error).message); }
  if (principal.type === 'user') {
    if (principal.id === actor.id) throw new PasswordManagerError(400, 'You already have access.');
    const user: any = await findUserById(principal.id);
    if (!user || user.temporary || user.accountKind === 'service') throw new PasswordManagerError(404, 'Person not found.');
  } else {
    // Only groups you own or belong to; other people's private groups stay private.
    const group = await homeGroup(principal.id);
    if (!group || !await isHomeGroupMember(group, actor.id)) throw new PasswordManagerError(404, 'Group not found.');
  }
  const things = await getHomeThingsCollection();
  let invited = null as string | null;
  const doc = await withHomeMongoTransaction(async session => {
    invited = null;
    let access = await subjectAccess(actor, subject, session);
    if (!access) throw new PasswordManagerError(404, subject.type === 'vault' ? 'Vault not found.' : 'Password entry not found.');
    if (!access.canManage) throw new PasswordManagerError(403, subject.type === 'vault' ? 'Only vault owners and managers can share this vault.' : 'Only the item owner or a vault manager can share this item.');
    if (principal.type === 'user' && principal.id === access.ownerId && (subject.type === 'vault' || !access.doc.passwordVaultId)) throw new PasswordManagerError(400, 'The owner already has full access.');
    if (access.entry) {
      // Recipients must never need the owner's account key.
      await ensureShareableEntryDomain(access.entry, session);
      access = (await subjectAccess(actor, subject, session))!;
    }
    const kind = subject.type === 'vault' ? PASSWORD_VAULT_KIND : PASSWORD_ENTRY_KIND;
    const existing = await things.findOne({ ...grantFilter(access.ownerId, subject), 'crystal.principalType': principal.type, targetId: principal.id } as any, { session });
    const now = new Date();
    if (existing) {
      await fenceSubject(kind, subject.id, session);
      if (existing.crystal.role === role) return existing;
      const crystal = { ...existing.crystal, role, grantedBy: actor.id };
      await updateAccountedThing(things, { shareId: existing.shareId, thingtime: PASSWORD_GRANT_KIND }, { $set: { crystal, updatedAt: now } }, { session, ...HOME });
      return { ...existing, crystal, updatedAt: now };
    }
    await fenceSubject(kind, subject.id, session, { $inc: { passwordGrantCount: 1 } });
    const grant = { shareId: randomUUID(), ownerId: access.ownerId, thingtime: [PASSWORD_GRANT_KIND], schemaVersion: COLLECTION_SCHEMA_VERSIONS.things, acl: [ACL_OWNER],
      crystal: { subjectType: subject.type, subjectId: subject.id, principalType: principal.type, role, grantedBy: actor.id }, extended: null, tags: [], targetId: principal.id,
      // A person is invited and must accept; a group's own membership is its consent.
      ...(principal.type === 'user' ? { passwordGrantPending: true } : {}), createdAt: now, updatedAt: now };
    await insertAccountedThing(things, grant, { session, ...HOME });
    invited = principal.type === 'user' ? String(access.doc.crystal?.name || access.doc.crystal?.title || '') : null;
    return grant;
  });
  if (invited !== null) {
    const from = person(actor.id, await resolveProfiles([actor.id]));
    const what = subject.type === 'vault' ? `the “${invited || 'Vault'}” vault` : `“${invited || 'an item'}”`;
    void emitSystemNotification({ recipientId: principal.id, type: 'system-message', title: `${from.name || from.username || 'Someone'} invited you to ${what} 🔐`,
      preview: 'Open Passwords to accept or decline.', href: '/passwords#invites' });
  }
  return { grant: (await projectGrants([doc], subject))[0] };
}

/** Managers (or an item's owner) may remove anyone's grant; any person may
 * remove their own user grant to leave a vault or a shared item. */
export async function revokePasswordGrant(actorId: string, input: any) {
  const actor = await accessActor(actorId);
  if (!validPasswordId(input?.grantId)) throw new PasswordManagerError(400, 'Choose who to remove.');
  const things = await getHomeThingsCollection();
  return withHomeMongoTransaction(async session => {
    const grant = await things.findOne({ shareId: input.grantId, thingtime: PASSWORD_GRANT_KIND }, { session });
    if (!grant) return { revoked: false };
    const subject: Subject = { type: grant.crystal?.subjectType, id: String(grant.crystal?.subjectId) };
    const self = grant.crystal?.principalType === 'user' && String(grant.targetId) === actor.id;
    const access = subject.type === 'vault' || subject.type === 'entry' ? await subjectAccess(actor, subject, session) : null;
    if (!access && !self) throw new PasswordManagerError(404, 'Access not found.');
    if (!self && !access!.canManage) throw new PasswordManagerError(403, 'Only owners and managers can remove people.');
    const kind = subject.type === 'vault' ? PASSWORD_VAULT_KIND : PASSWORD_ENTRY_KIND;
    // The subject may already be gone; its grant is still removed.
    const live = await things.findOne({ shareId: subject.id, thingtime: kind, passwordDeleted: { $ne: true } }, { session, projection: { _id: 1, passwordGrantCount: 1 } });
    if (live) await fenceSubject(kind, subject.id, session, (live.passwordGrantCount ?? 0) > 0 ? { $inc: { passwordGrantCount: -1 } } : {});
    await deleteAccountedThing(things, { shareId: grant.shareId, thingtime: PASSWORD_GRANT_KIND }, { session, ...HOME });
    return { revoked: true };
  });
}
