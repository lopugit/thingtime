import { passwordWebsiteOrigins } from '~/passwords/icons';
import { passwordAutofillOrigins } from '~/passwords/websites';
import { openPasswordIcon, sealPasswordIcon } from './icons';
import { deletePasswordFiles } from './files';
import { BSON, ObjectId } from 'mongodb';
import { createHmac } from 'node:crypto';
import { ensureIndexes, getHomeThingsCollection, getUsersCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { deleteAccountedThings, insertAccountedThing, updateAccountedThing, HOME_ACCOUNTED_STORAGE_OPTIONS } from '../storage/accountedThings';
import { openVaultValue, sealVaultValue, type VaultDataKey } from '../auth/vaultEnvelope';
import { accessibleIndex, createSharedKeyRegistry, entryAccess, entryDomain, entrySubject, fenceSubject, findVaultDoc, passwordActor, vaultDomain, vaultRole, withDomainKey, type Actor, type EntryAccess, type KeyDomain } from './access';
import { PASSWORD_GRANT_KIND, PASSWORD_VAULT_KIND, canEditPasswordItems, strongestPasswordRole, validPasswordScope, type PasswordVaultRole } from '~/passwords/vaults';
import { ACL_OWNER, COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { PASSWORD_ENTRY_KIND, passwordPreviewUsername, isPasswordFillEntry, validatePasswordEntry, validPasswordId, type PasswordMetadata } from '~/passwords/model';

export class PasswordManagerError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
// MongoDB's actual BSON document maximum, not a password-manager product cap.
export const PASSWORD_STORAGE_DOCUMENT_BYTES = 16 * 1024 * 1024;
const storageSizeError = () => new PasswordManagerError(413, 'This entry exceeds the database document capacity after encryption. Your source data has not been truncated.');
const project = (doc: any): PasswordMetadata => ({ id: doc.shareId, title: doc.crystal.title, passwordType: doc.crystal.passwordType, revision: doc.passwordRevision, updatedAt: new Date(doc.updatedAt).toISOString() });
// api.passwords 1.11 location/role projection: additive, non-secret metadata
// (vaultId is null for Personal items).
const located = (doc: any, role: PasswordVaultRole): PasswordMetadata => ({ ...project(doc), vaultId: doc.passwordVaultId ?? null, role, shared: (doc.passwordGrantCount ?? 0) > 0, ownerId: String(doc.ownerId) });
const pageCursor = (doc: any) => Buffer.from(JSON.stringify([new Date(doc.createdAt).toISOString(), doc.shareId])).toString('base64url');
const pageMatch = (cursor?: string | null) => {
  if (!cursor) return {};
  try {
    if (typeof cursor !== 'string' || cursor.length > 200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
    const [timestamp, id, ...extra] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (extra.length || typeof timestamp !== 'string' || !validPasswordId(id) || new Date(timestamp).toISOString() !== timestamp) throw new Error();
    const createdAt = new Date(timestamp);
    return { $or: [{ createdAt: { $lt: createdAt } }, { createdAt, shareId: { $gt: id } }] };
  } catch { throw new PasswordManagerError(400, 'Invalid cursor.'); }
};
const newestFirst = (a: any, b: any) => (new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) || (a.shareId < b.shareId ? -1 : a.shareId > b.shareId ? 1 : 0);
const requireActor = async (actor: Actor | string) => typeof actor === 'string' ? passwordActor(actor) : actor;
type Located = { doc: any; role: PasswordVaultRole; domain: KeyDomain };
/** One page across every source in a scope. Each source reads its next 51
 * records from the same (createdAt, id) position through an existing index:
 * personal (thingtime, ownerId, createdAt), vaults (targetId, thingtime,
 * createdAt) and shared items by exact id. Merging the sorted sources keeps one
 * global order and an exact continuation cursor with no product limits. */
async function scopedPage(actor: Actor, scope: unknown, cursor: string | null | undefined, query: string, projection?: Record<string, number>) {
  if (scope !== undefined && scope !== null && !validPasswordScope(scope)) throw new PasswordManagerError(400, 'Choose a vault.');
  const selected = (scope ?? 'personal') as string;
  const index = selected === 'personal' ? null : await accessibleIndex(actor);
  const sources: Record<string, any>[] = [];
  if (selected === 'personal' || selected === 'all') sources.push({ ownerId: actor.id, passwordVaultId: null });
  if (selected === 'all' && index!.vaults.size) sources.push({ targetId: { $in: [...index!.vaults.keys()] }, passwordVaultId: { $in: [...index!.vaults.keys()] } });
  if (validPasswordId(selected)) {
    if (!index!.vaults.has(selected)) throw new PasswordManagerError(404, 'Vault not found.');
    sources.push({ targetId: selected, passwordVaultId: selected });
  }
  if ((selected === 'shared' || selected === 'all') && index!.entries.size) sources.push({ shareId: { $in: [...index!.entries.keys()] } });
  const title = query.trim();
  const titleMatch = title ? { 'crystal.title': { $regex: title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } } : {};
  const things = await getHomeThingsCollection(), position = pageMatch(cursor);
  const batches = await Promise.all(sources.map(source => things.find({ thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true }, ...source, ...position, ...titleMatch },
    projection ? { projection: { ...projection, ownerId: 1, targetId: 1, passwordVaultId: 1, passwordItemKey: 1, passwordGrantCount: 1, createdAt: 1, shareId: 1, thingtime: 1 } } : {}).sort({ createdAt: -1, shareId: 1 }).limit(51).toArray()));
  const unique = new Map<string, any>();
  for (const doc of batches.flat()) unique.set(doc.shareId, doc);
  const ordered = [...unique.values()].sort(newestFirst);
  // A source that filled its 51-record window may hold unseen records after its
  // last one; merged order is exact only before the earliest such frontier.
  const frontier = batches.filter(batch => batch.length > 50).map(batch => batch[50]).sort(newestFirst)[0];
  const located: Located[] = [];
  const missingVaults = new Map<string, any>();
  let examined: any = null, more = false;
  for (const doc of ordered) {
    if (frontier && newestFirst(doc, frontier) >= 0) { more = true; break; }
    if (located.length === 50) { more = true; break; }
    examined = doc;
    if (doc.thingtime?.length !== 1) continue;
    const personal = !doc.passwordVaultId && String(doc.ownerId) === actor.id ? 'owner' as const : null;
    const inVault = doc.passwordVaultId && doc.targetId === doc.passwordVaultId ? index?.vaults.get(doc.passwordVaultId) : undefined;
    const grant = index?.entries.get(doc.shareId);
    const item = grant && grant.ownerId === String(doc.ownerId) && (doc.passwordGrantCount ?? 0) > 0 ? grant.role : null;
    if (selected === 'shared' && (personal || !item)) continue;
    const role = strongestPasswordRole(personal, inVault?.role, item);
    if (!role) continue;
    let vault = inVault?.doc ?? null;
    if (doc.passwordVaultId && !vault) {
      if (!missingVaults.has(doc.passwordVaultId)) missingVaults.set(doc.passwordVaultId, await findVaultDoc(doc.passwordVaultId));
      vault = missingVaults.get(doc.passwordVaultId);
      if (!vault || doc.targetId !== doc.passwordVaultId) continue;
    }
    located.push({ doc, role, domain: entryDomain(doc, vault) });
  }
  // The cursor is the last examined record, readable or not, so skipped
  // records are never revisited and no readable record is skipped.
  return { located, nextCursor: more && examined ? pageCursor(examined) : null };
}
/** Decrypts each record with its own domain key, unlocking each domain once per page. */
async function openByDomain<T>(items: Located[], open: (item: Located, key: VaultDataKey, subject: string) => T): Promise<T[]> {
  const groups = new Map<string, Located[]>();
  for (const item of items) groups.set(item.domain.subject, [...(groups.get(item.domain.subject) || []), item]);
  const results = new Map<Located, T>();
  for (const group of groups.values()) await withDomainKey(group[0].domain, (key, subject) => { for (const item of group) results.set(item, open(item, key, subject)); });
  return items.map(item => results.get(item)!);
}
const openEntry = (doc: any, key: VaultDataKey, subject: string) => validatePasswordEntry(JSON.parse(openVaultValue(subject, key, doc.shareId, 'secret', doc.crystal.encryptedValue, PASSWORD_STORAGE_DOCUMENT_BYTES)));
export async function listPasswords(actorInput: Actor | string, cursor?: string | null, query = '', previews = false, scope?: unknown) {
  // Match private title metadata before the page limit, without decrypting
  // fields for search. Optional previews below decode only the selected page.
  const actor = await requireActor(actorInput);
  const { located: page, nextCursor } = await scopedPage(actor, scope, cursor, query, { 'crystal.title': 1, 'crystal.passwordType': 1, 'crystal.encryptedIcon': 1, ...(previews ? { 'crystal.encryptedValue': 1 } : {}), passwordRevision: 1, updatedAt: 1 });
  // Username is an explicitly allowlisted private preview. Only the bounded
  // selected page is decoded; passwords/keys never enter metadata responses.
  const decorate = (item: Located, key: VaultDataKey, subject: string) => {
    const { doc } = item;
    const entry = previews ? openEntry(doc, key, subject) : null;
    const username = entry ? passwordPreviewUsername(entry) : '';
    const icon = openPasswordIcon(subject, key, doc.shareId, doc.crystal.encryptedIcon, PASSWORD_STORAGE_DOCUMENT_BYTES) || entry?.icon;
    return { ...located(doc, item.role), ...(icon ? { icon } : {}), ...(username ? { username } : {}), ...(!icon && entry && passwordWebsiteOrigins(entry).length ? { websiteIcon: true } : {}) };
  };
  const entries = previews || page.some(item => item.doc.crystal.encryptedIcon) ? await openByDomain(page, decorate) : page.map(item => located(item.doc, item.role));
  return { entries, nextCursor };
}
async function requireEntry(actor: Actor, id: unknown, edit = false, session?: any) {
  if (!validPasswordId(id)) throw new PasswordManagerError(400, 'Invalid password entry.');
  const access = await entryAccess(actor, id, session);
  if (!access) throw new PasswordManagerError(404, 'Password entry not found.');
  if (edit && !canEditPasswordItems(access.role)) throw new PasswordManagerError(403, 'You can view this item but not change it.');
  return access;
}
export async function readPassword(actorInput: Actor | string, id: unknown) {
  const actor = await requireActor(actorInput);
  const access = await requireEntry(actor, id);
  const entry = await withDomainKey(access.domain, (key, subject) => openEntry(access.doc, key, subject));
  return { ...located(access.doc, access.role), entry, verificationChangedAt: access.doc.passwordVerificationChangedAt ?? 0 };
}
// Explicit backups default to the caller's Personal items (the pre-1.11 export);
// a scope selects a vault, shared items or everything readable.
export async function exportPasswordPage(actorInput: Actor | string, cursor?: string | null, scope: unknown = 'personal') {
  const actor = await requireActor(actorInput);
  const { located: page, nextCursor } = await scopedPage(actor, scope, cursor, '');
  const entries = await openByDomain(page, (item, key, subject) => ({ ...located(item.doc, item.role), entry: openEntry(item.doc, key, subject) }));
  return { entries, nextCursor };
}
// The native picker gets names and exact domains, never passwords, TOTP seeds,
// or signing keys. The catalog covers every readable item, including shared
// vaults, so autofill and one-time codes work for shared logins.
export async function passwordCatalog(actorInput: Actor | string, cursor?: string | null, scope: unknown = 'all') {
  const page = await exportPasswordPage(actorInput, cursor, scope);
  const catalog = page.entries.map(({ id, entry, vaultId }) => {
    const value = (id: string) => entry.fields.find(field => field.id === id)?.value || '';
    const origins = passwordAutofillOrigins(entry.fields);
    const domains = [...new Set(origins.map(origin => new URL(origin).hostname.toLowerCase()))];
    return { id, title: entry.title, username: passwordPreviewUsername(entry), domains, origins, ...(vaultId ? { vaultId } : {}),
      fillEligible: isPasswordFillEntry(entry), hasPassword: entry.passwordType !== 'passkey' && !!value('password'), hasTotp: entry.fields.some(field => field.type === 'totp' && field.value),
      ...(entry.passwordType === 'passkey' ? { relyingParty: value('relyingParty'), credentialId: value('credentialId'), userHandle: value('userHandle') } : {}) };
  });
  return { catalog, nextCursor: page.nextCursor };
}
const sameDomain = (a: KeyDomain, b: KeyDomain) => a.subject === b.subject && (a.registry?.keyId ?? null) === (b.registry?.keyId ?? null);
const bumpVerificationEpoch = async (things: any, userId: string, session: any) => {
  // One account-wide policy epoch avoids same-millisecond ambiguity and covers
  // every canonical writer, including imports and editor saves. Other members'
  // remembered approvals for a shared item end through its passwordVerificationChangedAt.
  const owner = await things.findOne({ shareId: userId, thingtime: 'user' }, { session, projection: { shareId: 1 } });
  if (owner) await updateAccountedThing(things, { shareId: userId, thingtime: 'user' }, { $set: { passwordVerificationEpoch: crypto.randomUUID() } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
  else if (ObjectId.isValid(userId)) await (await getUsersCollection()).updateOne({ _id: new ObjectId(userId) }, { $set: { passwordVerificationEpoch: crypto.randomUUID() } }, { session });
  else throw new PasswordManagerError(401, 'Your account changed.');
};
export async function savePassword(actorInput: Actor | string, input: any) {
  const actor = await requireActor(actorInput);
  if (!validPasswordId(input.id) || !validPasswordId(input.writeId) || !Number.isSafeInteger(input.revision) || input.revision < 0)
    throw new PasswordManagerError(400, 'A valid entry id, write id, and revision are required.');
  if (input.vaultId !== undefined && input.vaultId !== null && !validPasswordId(input.vaultId)) throw new PasswordManagerError(400, 'Choose a vault.');
  let entry;
  try { entry = validatePasswordEntry(input.entry); }
  catch (error) { throw new PasswordManagerError(400, (error as Error).message); }
  const plain = JSON.stringify(entry);
  if (Buffer.byteLength(plain) >= PASSWORD_STORAGE_DOCUMENT_BYTES) throw storageSizeError();
  // Existing entries keep their key domain; Move changes it. New entries go to
  // the caller's account domain or, with vaultId, to that vault's domain.
  const existing = await entryAccess(actor, input.id);
  let domain: KeyDomain, vaultId: string | null;
  if (existing) {
    if (!canEditPasswordItems(existing.role)) throw new PasswordManagerError(403, 'You can view this item but not change it.');
    vaultId = existing.doc.passwordVaultId ?? null;
    if (input.vaultId !== undefined && (input.vaultId ?? null) !== vaultId) throw new PasswordManagerError(409, 'Use Move to put this item in another vault.');
    domain = existing.domain;
  } else if (input.vaultId) {
    const vault = await findVaultDoc(input.vaultId);
    if (!vault || !await vaultRole(actor, vault)) throw new PasswordManagerError(404, 'Vault not found.');
    if (!canEditPasswordItems(await vaultRole(actor, vault))) throw new PasswordManagerError(403, 'You can view this vault but not add items to it.');
    vaultId = input.vaultId; domain = vaultDomain(vault);
  } else { vaultId = null; domain = { subject: actor.id }; }
  // Keyed digest gives stable retry identity without publishing password hashes.
  const { digest, encryptedValue, encryptedIcon } = await withDomainKey(domain, (key, subject) => ({
    digest: createHmac('sha256', key.bytes).update(input.id).update(plain).digest('base64url'),
    encryptedValue: sealVaultValue(subject, key, input.id, 'secret', plain, PASSWORD_STORAGE_DOCUMENT_BYTES),
    encryptedIcon: entry.icon ? sealPasswordIcon(subject, key, input.id, entry.icon, PASSWORD_STORAGE_DOCUMENT_BYTES) : undefined
  }));
  await ensureIndexes();
  const things = await getHomeThingsCollection();
  return withHomeMongoTransaction(async session => {
    const previous = await things.findOne({ shareId: input.id }, { session });
    if (previous && (previous.thingtime?.length !== 1 || previous.thingtime[0] !== PASSWORD_ENTRY_KIND)) throw new PasswordManagerError(404, 'Password entry not found.');
    if (previous?.passwordDeleted) {
      if (String(previous.ownerId) === actor.id) throw new PasswordManagerError(410, 'This entry was deleted. Save a new entry instead.');
      throw new PasswordManagerError(404, 'Password entry not found.');
    }
    // Recheck access inside the snapshot. Grant revocation and vault deletion
    // write the same subject documents, so they conflict with this commit.
    const current = previous ? await entryAccess(actor, input.id, session) : null;
    if (previous && !current) throw new PasswordManagerError(404, 'Password entry not found.');
    if (current && !canEditPasswordItems(current.role)) throw new PasswordManagerError(403, 'You can view this item but not change it.');
    if (previous && (!existing || !sameDomain(current!.domain, domain))) throw new PasswordManagerError(409, 'This entry moved or changed elsewhere. Reopen it before saving.');
    if (!previous && vaultId) {
      const vault = await findVaultDoc(vaultId, session);
      if (!vault || !sameDomain(vaultDomain(vault), domain) || !canEditPasswordItems(await vaultRole(actor, vault, session))) throw new PasswordManagerError(403, 'You can no longer add items to this vault.');
    }
    if (vaultId) await fenceSubject(PASSWORD_VAULT_KIND, vaultId, session);
    const role = current?.role ?? 'owner', storageOwner = previous ? String(previous.ownerId) : actor.id;
    if (previous?.passwordWriteId === input.writeId) {
      if (previous.passwordWriteDigest !== digest) throw new PasswordManagerError(409, 'This save id was already used for different content.');
      return { ...located(previous, role), ...(entry.icon ? { icon: entry.icon } : {}) };
    }
    if ((previous?.passwordRevision ?? 0) !== input.revision) throw new PasswordManagerError(409, 'This entry changed elsewhere. Reopen it before saving.');
    if (entry.icon?.kind === 'attachment' && !await things.findOne({ ownerId: storageOwner, shareId: entry.icon.fileId, thingtime: 'attachment', attachmentPurpose: 'password', targetId: input.id, passwordFileParent: input.id, attachmentState: 'ready' }, { session, projection: { _id: 1 } })) throw new PasswordManagerError(400, 'Choose an uploaded icon belonging to this entry.');
    const now = new Date();
    const doc: any = { shareId: input.id, ownerId: storageOwner, thingtime: [PASSWORD_ENTRY_KIND], schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
      acl: [ACL_OWNER], crystal: { title: entry.title, passwordType: entry.passwordType, encryptedValue, ...(encryptedIcon ? { encryptedIcon } : {}) }, extended: null, tags: [], targetId: previous ? previous.targetId ?? null : vaultId,
      ...(vaultId ? { passwordVaultId: vaultId } : {}), ...(previous?.passwordItemKey ? { passwordItemKey: previous.passwordItemKey } : {}), passwordGrantCount: previous?.passwordGrantCount ?? 0,
      passwordVerificationChangedAt: previous?.passwordVerificationChangedAt ?? 0, passwordRevision: input.revision + 1, passwordWriteId: input.writeId, passwordWriteDigest: digest, createdAt: previous?.createdAt ?? now, updatedAt: now };
    if (previous) {
      const old = await withDomainKey(domain, (key, subject) => openEntry(previous, key, subject));
      if ((old.verificationWindow ?? 'global') !== (entry.verificationWindow ?? 'global')) {
        doc.passwordVerificationChangedAt = Date.now();
        await bumpVerificationEpoch(things, actor.id, session);
      }
    }
    if (BSON.calculateObjectSize({ ...previous, ...doc }) >= PASSWORD_STORAGE_DOCUMENT_BYTES) throw storageSizeError();
    if (previous) {
      const updated = await updateAccountedThing(things, { shareId: input.id, thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true }, passwordRevision: previous.passwordRevision }, { $set: { crystal: doc.crystal, passwordVerificationChangedAt: doc.passwordVerificationChangedAt, passwordRevision: doc.passwordRevision, passwordWriteId: input.writeId, passwordWriteDigest: digest, updatedAt: now } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
      if (updated.matchedCount !== 1) throw new PasswordManagerError(409, 'This entry changed while saving.');
    } else await insertAccountedThing(things, doc, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    return { ...located(doc, role), ...(entry.icon ? { icon: entry.icon } : {}) };
  });
}
export async function deletePassword(actorInput: Actor | string, input: any) {
  const actor = await requireActor(actorInput);
  if (!validPasswordId(input.id) || !Number.isSafeInteger(input.revision)) throw new PasswordManagerError(400, 'Select an entry and its current revision.');
  const things = await getHomeThingsCollection();
  const storageOwner = await withHomeMongoTransaction(async session => {
    const previous = await things.findOne({ shareId: input.id, thingtime: PASSWORD_ENTRY_KIND }, { session });
    if (!previous || previous.thingtime?.length !== 1) throw new PasswordManagerError(404, 'Password entry not found.');
    if (previous.passwordDeleted) {
      if (String(previous.ownerId) === actor.id) return actor.id;
      throw new PasswordManagerError(404, 'Password entry not found.');
    }
    const access = await requireEntry(actor, input.id, true, session);
    if (previous.passwordRevision !== input.revision) throw new PasswordManagerError(409, 'This entry changed. Reopen it before deleting.');
    if (access.doc.passwordVaultId) await fenceSubject(PASSWORD_VAULT_KIND, access.doc.passwordVaultId, session);
    // Minimal tombstone stops delayed saves resurrecting deleted credentials.
    // Discarding an item key makes any stale ciphertext unrecoverable.
    await updateAccountedThing(things, { shareId: input.id, thingtime: PASSWORD_ENTRY_KIND, passwordRevision: previous.passwordRevision }, { $set: { crystal: {}, passwordDeleted: true, passwordGrantCount: 0, passwordVerificationChangedAt: previous?.passwordVerificationChangedAt ?? 0, passwordRevision: input.revision + 1, updatedAt: new Date() }, $unset: { passwordWriteDigest: '', passwordWriteId: '', passwordItemKey: '' } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    await deleteAccountedThings(things, { thingtime: PASSWORD_GRANT_KIND, ownerId: String(previous.ownerId), 'crystal.subjectType': 'entry', 'crystal.subjectId': input.id }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    return String(previous.ownerId);
  });
  await deletePasswordFiles(storageOwner, input.id);
}

/** Re-encrypts one entry, its icon and its attachment keys from one key domain
 * to another inside the caller's transaction. Object storage bytes are
 * already sealed with per-file keys and are never rewritten. */
export async function resealPasswordEntry(doc: any, from: KeyDomain, to: KeyDomain, session: any) {
  const things = await getHomeThingsCollection();
  const files = await things.find({ ownerId: String(doc.ownerId), thingtime: 'attachment', attachmentPurpose: 'password', passwordFileParent: doc.shareId, passwordFileEnvelope: { $exists: true } }, { session, projection: { shareId: 1, passwordFileEnvelope: 1 } }).toArray();
  const opened = await withDomainKey(from, (key, subject) => ({
    value: openVaultValue(subject, key, doc.shareId, 'secret', doc.crystal.encryptedValue, PASSWORD_STORAGE_DOCUMENT_BYTES),
    icon: openPasswordIcon(subject, key, doc.shareId, doc.crystal.encryptedIcon, PASSWORD_STORAGE_DOCUMENT_BYTES),
    files: files.map(file => ({ id: file.shareId, value: openVaultValue(subject, key, file.shareId, 'secret', file.passwordFileEnvelope, PASSWORD_STORAGE_DOCUMENT_BYTES) }))
  }));
  const sealed = await withDomainKey(to, (key, subject) => ({
    encryptedValue: sealVaultValue(subject, key, doc.shareId, 'secret', opened.value, PASSWORD_STORAGE_DOCUMENT_BYTES),
    encryptedIcon: opened.icon ? sealPasswordIcon(subject, key, doc.shareId, opened.icon, PASSWORD_STORAGE_DOCUMENT_BYTES) : undefined,
    files: opened.files.map(file => ({ id: file.id, envelope: sealVaultValue(subject, key, file.id, 'secret', file.value, PASSWORD_STORAGE_DOCUMENT_BYTES) }))
  }));
  for (const file of sealed.files) {
    const updated = await updateAccountedThing(things, { ownerId: String(doc.ownerId), shareId: file.id, thingtime: 'attachment', attachmentPurpose: 'password', passwordFileParent: doc.shareId }, { $set: { passwordFileEnvelope: file.envelope } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    if (updated.matchedCount !== 1) throw new PasswordManagerError(409, 'An attachment changed while moving. Try again.');
  }
  const { encryptedIcon: _old, ...crystal } = doc.crystal;
  return { ...crystal, encryptedValue: sealed.encryptedValue, ...(sealed.encryptedIcon ? { encryptedIcon: sealed.encryptedIcon } : {}) };
}

/** Moves an item between Personal and vaults. Requires edit access at both
 * ends; only the item's storage owner can move it into their own Personal items. */
export async function movePassword(actorInput: Actor | string, input: any) {
  const actor = await requireActor(actorInput);
  if (!validPasswordId(input.id) || !Number.isSafeInteger(input.revision)) throw new PasswordManagerError(400, 'Select an entry and its current revision.');
  const target = input.vaultId ?? null;
  if (target !== null && !validPasswordId(target)) throw new PasswordManagerError(400, 'Choose a vault.');
  const things = await getHomeThingsCollection();
  return withHomeMongoTransaction(async session => {
    const access = await requireEntry(actor, input.id, true, session);
    const { doc } = access, source = doc.passwordVaultId ?? null;
    if (doc.passwordRevision !== input.revision) throw new PasswordManagerError(409, 'This entry changed. Reopen it before moving.');
    if (source === target) return { ...located(doc, access.role) };
    if (source && !canEditPasswordItems(access.vaultRole)) throw new PasswordManagerError(403, 'You need edit access to this vault to move items out of it.');
    if (!source && String(doc.ownerId) !== actor.id) throw new PasswordManagerError(403, 'Only the owner of this personal item can move it.');
    let domain: KeyDomain, role: PasswordVaultRole;
    let itemKey: any = undefined;
    if (target === null) {
      if (String(doc.ownerId) !== actor.id) throw new PasswordManagerError(403, 'Only the person who added this item can move it to their Personal items. Move it to another vault instead.');
      // A personal item that is individually shared keeps its own item key.
      if ((doc.passwordGrantCount ?? 0) > 0) { itemKey = doc.passwordItemKey ?? createSharedKeyRegistry(entrySubject(doc.shareId)); domain = { subject: entrySubject(doc.shareId), registry: itemKey }; }
      else domain = { subject: actor.id };
      role = 'owner';
    } else {
      const vault = await findVaultDoc(target, session);
      const targetRole = vault ? await vaultRole(actor, vault, session) : null;
      if (!vault || !targetRole) throw new PasswordManagerError(404, 'Vault not found.');
      if (!canEditPasswordItems(targetRole)) throw new PasswordManagerError(403, 'You can view that vault but not add items to it.');
      domain = vaultDomain(vault); role = targetRole;
      await fenceSubject(PASSWORD_VAULT_KIND, target, session);
    }
    if (source) await fenceSubject(PASSWORD_VAULT_KIND, source, session);
    const crystal = await resealPasswordEntry(doc, access.domain, domain, session);
    const now = new Date();
    const set: any = { crystal, targetId: target, passwordRevision: doc.passwordRevision + 1, updatedAt: now, ...(target ? { passwordVaultId: target } : {}), ...(itemKey ? { passwordItemKey: itemKey } : {}) };
    const unset: any = { passwordWriteId: '', passwordWriteDigest: '', ...(target ? { passwordItemKey: '' } : { passwordVaultId: '' }), ...(!target && !itemKey ? { passwordItemKey: '' } : {}) };
    const updated = await updateAccountedThing(things, { shareId: doc.shareId, thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true }, passwordRevision: doc.passwordRevision }, { $set: set, $unset: unset }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    if (updated.matchedCount !== 1) throw new PasswordManagerError(409, 'This entry changed while moving.');
    const moved = { ...doc, ...set };
    for (const key of Object.keys(unset)) delete moved[key];
    return { ...located(moved, role) };
  });
}

/** Gives a personal account-domain item its own key the first time it is shared,
 * so recipients never need the owner's account key. Caller holds the transaction. */
export async function ensureShareableEntryDomain(access: EntryAccess, session: any) {
  const { doc } = access;
  if (doc.passwordVaultId || doc.passwordItemKey) return;
  const registry = createSharedKeyRegistry(entrySubject(doc.shareId));
  const crystal = await resealPasswordEntry(doc, access.domain, { subject: entrySubject(doc.shareId), registry }, session);
  const things = await getHomeThingsCollection();
  const updated = await updateAccountedThing(things, { shareId: doc.shareId, thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true }, passwordRevision: doc.passwordRevision, passwordItemKey: { $exists: false } },
    { $set: { crystal, passwordItemKey: registry, passwordRevision: doc.passwordRevision + 1, updatedAt: new Date() }, $unset: { passwordWriteId: '', passwordWriteDigest: '' } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
  if (updated.matchedCount !== 1) throw new PasswordManagerError(409, 'This entry changed while sharing. Reopen it and try again.');
}
