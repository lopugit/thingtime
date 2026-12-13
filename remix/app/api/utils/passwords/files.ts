import { isDeepStrictEqual } from 'node:util';
import { getHomeThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { updateAccountedThing, HOME_ACCOUNTED_STORAGE_OPTIONS } from '../storage/accountedThings';
import { createAttachmentService } from '../attachments/attachments';
import { entryAccess, passwordActor, withDomainKey, type Actor, type EntryAccess } from './access';
import { canEditPasswordItems } from '~/passwords/vaults';
import { openVaultValue, sealVaultValue } from '../auth/vaultEnvelope';
import { PASSWORD_ENTRY_KIND, validPasswordId } from '~/passwords/model';
import { passwordFileCipherSize, validatePasswordFile } from '~/passwords/fileCrypto';
import { PasswordManagerError, PASSWORD_STORAGE_DOCUMENT_BYTES } from './passwords';
const entryMatch = (ownerId: string, id: string) => ({ ownerId, shareId: id, thingtime: PASSWORD_ENTRY_KIND, passwordDeleted: { $ne: true } });
/** The canonical filter for password attachment Things, optionally by id. */
export const fileMatch = (ownerId: string, id?: string) => ({ ownerId, thingtime: 'attachment', attachmentPurpose: 'password', ...(id ? { shareId: id } : {}) });
const service = createAttachmentService({ passwordVault: true, canViewTarget: async (viewer, doc) => !!viewer?.id && !!doc.targetId && !!await (await getHomeThingsCollection()).findOne(entryMatch(viewer.id, doc.targetId), { projection: { _id: 1 } }) });
const checked = <T extends { ok: boolean; status?: number; error?: string }>(result: T): T => { if (!result.ok) throw new PasswordManagerError(result.status || 503, result.error || 'File unavailable.'); return result; };
// Files belong to their entry's storage owner and are sealed in the entry's key
// domain. Viewers may list and download; editors may upload and delete.
const READ_OPERATIONS = new Set(['file-list', 'file-download']);
const unwrap = (access: EntryAccess, doc: any) => withDomainKey(access.domain, (key, subject) => validatePasswordFile(JSON.parse(openVaultValue(subject, key, doc.shareId, 'secret', doc.passwordFileEnvelope, PASSWORD_STORAGE_DOCUMENT_BYTES))));
async function fileEntry(actor: Actor, id: unknown, edit: boolean, session?: any) {
  if (!validPasswordId(id)) throw new PasswordManagerError(400, 'Select a saved password entry.');
  const access = await entryAccess(actor, id, session);
  if (!access) throw new PasswordManagerError(404, 'Password entry not found.');
  if (edit && !canEditPasswordItems(access.role)) throw new PasswordManagerError(403, 'You can view this item but not change its files.');
  return access;
}
export async function passwordFileOperation(actorId: string, input: any, privateUploadsEnabled = false) {
  const actor = await passwordActor(actorId);
  const things = await getHomeThingsCollection();
  if (input.operation === 'file-list') {
    const entryIds: string[] = Array.isArray(input.entryIds) ? [...new Set<string>(input.entryIds)] : [input.entryId];
    if (!entryIds.length || !entryIds.every(validPasswordId)) throw new PasswordManagerError(400, 'Select saved password entries.');
    const parents = new Map<string, EntryAccess>();
    for (const id of entryIds) { const access = await entryAccess(actor, id); if (!access) throw new PasswordManagerError(404, 'Password entry not found.'); parents.set(id, access); }
    if (input.cursor !== undefined && (typeof input.cursor !== 'string' || !/^att_[a-f0-9]{64}$/.test(input.cursor))) throw new PasswordManagerError(400, 'Invalid file cursor.');
    // Import provenance (source archives) is included only where the caller can read it.
    const sourceIds = Array.isArray(input.sourceIds) ? [...new Set<string>(input.sourceIds.filter(validPasswordId))] : [];
    for (const id of sourceIds) { if (parents.has(id)) continue; const access = await entryAccess(actor, id); if (access) parents.set(id, access); }
    const owners = [...new Set([...parents.values()].map(access => String(access.doc.ownerId)))];
    const docs = (await things.find({ thingtime: 'attachment', attachmentPurpose: 'password', ownerId: { $in: owners }, targetId: { $in: [...parents.keys()] }, attachmentState: 'ready', ...(input.cursor ? { shareId: { $gt: input.cursor } } : {}) }).sort({ shareId: 1 }).limit(51).toArray())
      .map(doc => ({ doc, access: parents.get(doc.targetId)! })).filter(({ doc, access }) => access && String(access.doc.ownerId) === String(doc.ownerId));
    const files = [];
    for (const { doc, access } of docs.slice(0, 50)) files.push({ id: doc.shareId, entryId: doc.targetId, metadata: await unwrap(access, doc) });
    return { files, nextCursor: docs.length > 50 ? docs[49].doc.shareId : null };
  }
  const parent = await fileEntry(actor, input.entryId, !READ_OPERATIONS.has(input.operation));
  const ownerId = String(parent.doc.ownerId);
  if (input.operation === 'file-start') {
    if (!privateUploadsEnabled) throw new PasswordManagerError(403, 'Private uploads are disabled for this account.');
    let metadata; try { metadata = validatePasswordFile(input.metadata); } catch { throw new PasswordManagerError(400, 'Invalid encrypted file metadata.'); }
    const result: any = checked(await service.start(ownerId, { requestId: metadata.token, purpose: 'password', filename: 'encrypted.bin', contentType: 'application/octet-stream', sizeBytes: passwordFileCipherSize(metadata.size) }));
    const id = result.upload.id;
    await withHomeMongoTransaction(async session => {
      const current = await fileEntry(actor, input.entryId, true, session);
      if (current.domain.subject !== parent.domain.subject) throw new PasswordManagerError(409, 'This entry moved while uploading. Try again.');
      const doc = await things.findOne(fileMatch(ownerId, id), { session });
      if (!doc || !['pending', 'ready'].includes(doc.attachmentState)) throw new PasswordManagerError(409, 'File changed while starting.');
      if (doc.passwordFileEnvelope) {
        if (doc.passwordFileParent !== input.entryId || !isDeepStrictEqual(await unwrap(current, doc), metadata)) throw new PasswordManagerError(409, 'This upload id was used for different file data.');
        return;
      }
      const envelope = await withDomainKey(current.domain, (key, subject) => sealVaultValue(subject, key, id, 'secret', JSON.stringify(metadata), PASSWORD_STORAGE_DOCUMENT_BYTES));
      await updateAccountedThing(things, { ...fileMatch(ownerId, id), passwordFileEnvelope: { $exists: false } }, { $set: { passwordFileEnvelope: envelope, passwordFileParent: input.entryId } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
      // Touch the parent to serialize attachment creation against entry deletion and moves.
      await updateAccountedThing(things, entryMatch(ownerId, input.entryId), { $set: { updatedAt: new Date() } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    });
    return result;
  }
  if (typeof input.fileId !== 'string') throw new PasswordManagerError(400, 'Select a file.');
  const doc = await things.findOne(fileMatch(ownerId, input.fileId));
  if (!doc || doc.passwordFileParent !== input.entryId || !doc.passwordFileEnvelope) throw new PasswordManagerError(404, 'File not found.');
  if (input.operation === 'file-parts') return checked(await service.signParts(ownerId, { uploadId: doc.shareId, parts: input.parts }));
  if (input.operation === 'file-complete') {
    checked(await service.complete(ownerId, { uploadId: doc.shareId }));
    await withHomeMongoTransaction(async session => {
      await fileEntry(actor, input.entryId, true, session);
      const current = await things.findOne(fileMatch(ownerId, doc.shareId), { session });
      if (!current || current.attachmentState !== 'ready' || (current.targetId && current.targetId !== input.entryId) || (!current.targetId && (!current.attachmentExpiresAt || current.attachmentExpiresAt <= new Date()))) throw new PasswordManagerError(409, 'File expired or changed.');
      await updateAccountedThing(things, { ...fileMatch(ownerId, doc.shareId), attachmentState: 'ready' }, { $set: { targetId: input.entryId }, $unset: { attachmentExpiresAt: '' } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
      await updateAccountedThing(things, entryMatch(ownerId, input.entryId), { $set: { updatedAt: new Date() } }, { session, ...HOME_ACCOUNTED_STORAGE_OPTIONS });
    });
    return { file: { id: doc.shareId, metadata: await unwrap(await fileEntry(actor, input.entryId, false), doc) } };
  }
  if (input.operation === 'file-download') return { ...checked(await service.download({ id: ownerId }, doc.shareId, true)), metadata: await unwrap(parent, doc) };
  if (input.operation === 'file-delete') return checked(await service.remove(ownerId, { id: doc.shareId, ...(doc.targetId ? { targetId: input.entryId } : {}) }));
  if (input.operation === 'file-abort') return checked(await service.cancel(ownerId, { uploadId: doc.shareId }));
  throw new PasswordManagerError(400, 'Unknown password file operation.');
}
export async function deletePasswordFiles(ownerId: string, entryId: string) {
  const things = await getHomeThingsCollection();
  // Parent is tombstoned first, so no new file can bind while cleanup advances.
  for await (const doc of things.find({ ...fileMatch(ownerId), passwordFileParent: entryId })) {
    const result = checked(await service.remove(ownerId, { id: doc.shareId, ...(doc.targetId ? { targetId: entryId } : {}) }));
    if ('deferred' in result && result.deferred) throw new PasswordManagerError(409, 'File cleanup is in progress. Retry deleting the entry.');
  }
}
