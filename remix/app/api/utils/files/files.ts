import { replaceRelationalAcl } from '../things/relationalAcl';
import { contentExecutionHold, recordCreationContentEpoch, type ContentExecutionHold } from '../things/contentExecutionGate';
import { ExactCloudSyncDestinationChanged, SYNC_DESTINATION_CHANGED } from '../../../fileSync/cloudSyncDestination';
import { assertCloudSyncDestination } from './inventory';
import { symbolicLinkBytes, symbolicLinkFingerprint } from '../../../fileSync/symbolicLink';
import { equalContentFingerprints, type ContentFingerprint } from '../../../fileSync/contentFingerprint';
import { parseFileSyncUploadOrigin } from '../../../fileSync/uploadOrigin';
import { createHash } from 'node:crypto';
import { getHomeThingsCollection, withHomeMongoTransaction } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { attachmentContentVersion } from '../attachments/contentFingerprint';
import { attachmentIsBlocked } from '../moderation/moderationCore';
import { getAttachmentFingerprint } from '../attachments/attachments';
import { AUTOMATIC_STORAGE_PLACEMENT_EXCLUDED, AutomaticStoragePlacementExcluded } from '../../../utils/thingStoragePolicy';
import { automaticThingCloudSyncAllowed } from '../things/thingStoragePolicy';
import { currentContentStorageSizeBytes, thingStorageSizeBytes, USER_STORAGE_ACCOUNTING_VERSION, StorageMutationError } from '../storage/storageCore';
import { applyUserStorageDelta } from '../storage/userStorage';
import { lockFolderDestination } from '../things/folderPlacement';
import { appendTimelineEvent, readTimelineEntries } from '../timeline/repository';
import { chosenIdWasUsed } from '../timeline/publishedHead';
import { parseTimelineEvent, type TimelineEvent } from '../../../timeline/contract';
import { COLLECTION_SCHEMA_VERSIONS } from '../../../schemas/registry';
import { CLOUD_FILE_KIND, CLOUD_FILE_ADAPTER, parseCloudFile, parseCloudFileCommit, parseCloudFileRetention, parseCloudFileNoEffectFence, type CloudFile, type CloudFileCommit } from '../../../fileSync/cloudFile';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const eventId = (ownerId: string, id: string, operationId: string, retained = false) => `file-${retained ? 'retain' : 'commit'}-${digest([ownerId, id, operationId])}`;
const TERMINAL_FILE_ADAPTER = 'file-sync-terminal';
const failure = (status: number, error: string) => ({ ok: false as const, status, error });
const conflict = (message: string): never => { throw new StorageMutationError(409, 'storage_conflict', message); };
const identity = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(value);
const publicFile = (doc: any): CloudFile => parseCloudFile({ id: doc.shareId, revision: doc.timelineHeadId,
	name: doc.crystal?.name, folderId: doc.folderId ?? null, trashed: doc.crystal?.trashed, content: doc.crystal?.content, ...(doc.crystal?.symbolicLink === undefined ? {} : { symbolicLink: doc.crystal.symbolicLink }) });
const snapshot = (doc: any, requestHash: string | null) => ({ adapter: CLOUD_FILE_ADAPTER, version: 1,
	value: { ...publicFile(doc), requestHash } });

/** One canonical file identity; byte versions remain ordinary accounted
 * attachments. Timeline contains the durable operation receipt and history. */
export function createCloudFileService(overrides: Partial<{
	collection: () => Promise<any>; transaction: (work: (session: any) => Promise<any>) => Promise<any>;
	customPlane: () => boolean; fingerprint: typeof getAttachmentFingerprint;
	append: typeof appendTimelineEvent; entries: typeof readTimelineEntries; debit: typeof applyUserStorageDelta;
	lockFolder: typeof lockFolderDestination; now: () => Date;
}> = {}) {
	const deps = { collection: getHomeThingsCollection, transaction: withHomeMongoTransaction, customPlane: isCustomMongoEndpointActive,
		fingerprint: getAttachmentFingerprint, append: appendTimelineEvent, entries: readTimelineEntries,
		debit: applyUserStorageDelta, lockFolder: lockFolderDestination, now: () => new Date(), ...overrides };
	const owned = async (things: any, ownerId: string, id: string, session?: any) => {
		const doc = await things.findOne({ shareId: id }, session ? { session } : {});
		if (doc && (doc.ownerId !== ownerId || doc.thingtime?.length !== 1 || doc.thingtime[0] !== CLOUD_FILE_KIND || doc.appId != null || doc.sandbox != null || doc.sandboxSpace != null || doc.targetId != null))
			throw new StorageMutationError(404, 'storage_conflict', 'File not found');
		return doc;
	};
	const validateReceipt = (entry: any, ownerId: string, id: string, operationId: string, retained = false) => {
		const eid = eventId(ownerId, id, operationId, retained);
		const e = entry.event;
		if (e.id !== eid || e.ownerId !== ownerId || e.actorId !== ownerId || e.thingId !== id || e.operationId !== operationId ||
			e.source !== 'api' || e.mode !== (retained ? 'effect' : 'revision') || (retained && e.operation !== 'effect') || e.branchId !== 'main' || e.after?.adapter !== CLOUD_FILE_ADAPTER || e.after.version !== 1)
			conflict('File operation identity is already occupied');
		const value = e.after!.value as any;
		if (typeof value.requestHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.requestHash)) conflict('File operation receipt is invalid');
		const file = parseCloudFile(value);
		if (file.id !== id || file.revision !== eid) conflict('File operation receipt changed identity');
		return { file, requestHash: value.requestHash as string };
	};
	const terminalReceipt = (entry: any, ownerId: string, id: string, operationId: string) => {
		const e = entry.event;
		if (e.id !== eventId(ownerId, id, operationId) || e.ownerId !== ownerId || e.actorId !== ownerId || e.thingId !== id ||
			e.operationId !== operationId || e.source !== 'api' || e.mode !== 'effect' || e.operation !== 'effect' ||
			e.branchId !== 'main' || e.before !== null || e.after?.adapter !== TERMINAL_FILE_ADAPTER || e.after.version !== 1)
			conflict('File operation identity is already occupied');
		try {
			const fence = parseCloudFileNoEffectFence(e.after.value);
			if (fence.id !== id || fence.operationId !== operationId) conflict('File operation fence changed identity');
			return fence;
		}
		catch { conflict('File operation fence is invalid'); }
	};
	const outcome = async (things: any, ownerId: string, id: string, operationId: string, session?: any) => {
		const entry = (await deps.entries(things, ownerId, [eventId(ownerId, id, operationId)], session))[0];
		if (!entry) return null;
		return entry.event.after?.adapter === TERMINAL_FILE_ADAPTER
			? { status: 'terminal' as const, fence: terminalReceipt(entry, ownerId, id, operationId) }
			: { status: 'complete' as const, ...validateReceipt(entry, ownerId, id, operationId) };
	};
	const receipt = async (things: any, ownerId: string, id: string, operationId: string, session?: any, retained = false) => {
		const eid = eventId(ownerId, id, operationId, retained);
		const entry = (await deps.entries(things, ownerId, [eid], session))[0];
		if (!entry) return null;
		return validateReceipt(entry, ownerId, id, operationId, retained);
	};
	const errorResult = (error: unknown) => error instanceof ExactCloudSyncDestinationChanged
		? { ...failure(409, error.message), code: SYNC_DESTINATION_CHANGED } : error instanceof AutomaticStoragePlacementExcluded
		? { ...failure(409, error.message), code: AUTOMATIC_STORAGE_PLACEMENT_EXCLUDED } : error instanceof StorageMutationError ? failure(error.status, error.message) :
		(error as any)?.code === 11000 ? failure(409, 'File changed before publication; reconcile and retry with the original operation') : failure(503, 'File storage is temporarily unavailable');
	return {
        async readReceipts(ownerId: string, requests: { id: string; operationId: string }[], signal?: AbortSignal) {
            if (deps.customPlane()) return failure(409, 'Files currently require the home data plane');
            if (!ownerId || !Array.isArray(requests) || requests.length > 256 || requests.some(r => !identity(r.id) || !identity(r.operationId))) return failure(400, 'Invalid receipt identities');
            try {
                const things = await deps.collection();
                signal?.throwIfAborted();
                const boundedThings = signal ? new Proxy(things, { get(target, key) { if (key === 'find') return (filter: any, options: any) => target.find(filter, { ...options, maxTimeMS: 5000, signal }); const value = target[key]; return typeof value === 'function' ? value.bind(target) : value; } }) : things;
                const ids = requests.map(r => eventId(ownerId, r.id, r.operationId));
                const entries = [];
                for (let offset = 0; offset < ids.length; offset += 128) { signal?.throwIfAborted(); entries.push(...await deps.entries(boundedThings, ownerId, ids.slice(offset, offset + 128))); }
                const byId = new Map(entries.map(entry => [entry.event.id, entry]));
                const receipts = requests.map((r, i) => {
                    const entry = byId.get(ids[i]);
                    return entry ? validateReceipt(entry, ownerId, r.id, r.operationId) : null;
                });
                return { ok: true as const, receipts };
            } catch (error) { return errorResult(error); }
        },
		async read(ownerId: string, id: unknown, operationId?: unknown, retained = false) {
			if (deps.customPlane()) return failure(409, 'Files currently require the home data plane');
			if (!ownerId || !identity(id) || (operationId !== undefined && !identity(operationId)) || (retained && operationId === undefined)) return failure(400, 'Invalid file identity');
			try {
				const things = await deps.collection(); const doc = await owned(things, ownerId, id);
				if (operationId !== undefined) {
					if (!retained) {
						const saved = await outcome(things, ownerId, id, operationId as string);
						return { ok: true as const, receipt: saved?.status === 'complete' ? { file: saved.file } : null,
							...(saved?.status === 'terminal' ? { terminal: saved.fence } : {}) };
					}
					const saved = await receipt(things, ownerId, id, operationId as string, undefined, true);
					return { ok: true as const, receipt: saved ? { file: saved.file } : null };
				}
				return doc ? { ok: true as const, file: publicFile(doc) } : failure(404, 'File not found');
			} catch (error) { return errorResult(error); }
		},
		async fence(ownerId: string, value: unknown) {
			if (deps.customPlane()) return failure(409, 'Files currently require the home data plane');
			if (!ownerId) return failure(401, 'Unauthorized');
			let input: ReturnType<typeof parseCloudFileNoEffectFence>;
			try { input = parseCloudFileNoEffectFence(value); } catch { return failure(400, 'Invalid file publication fence'); }
			const now = deps.now(), eid = eventId(ownerId, input.id, input.operationId);
			const settled = (saved: NonNullable<Awaited<ReturnType<typeof outcome>>>) => {
				if (saved.status === 'terminal') {
					if (JSON.stringify(saved.fence) !== JSON.stringify(input)) conflict('File publication fence changed input');
					return { ok: true as const, status: 'terminal' as const, fence: saved.fence, replayed: true };
				}
				return { ok: true as const, status: 'complete' as const, receipt: { file: saved.file }, replayed: true };
			};
			try {
				const things = await deps.collection(); await owned(things, ownerId, input.id);
				const prior = await outcome(things, ownerId, input.id, input.operationId); if (prior) return settled(prior);
				return await deps.transaction(async session => {
					await owned(things, ownerId, input.id, session);
					const saved = await outcome(things, ownerId, input.id, input.operationId, session); if (saved) return settled(saved);
					const event = parseTimelineEvent({ formatVersion: 1, id: eid, ownerId, thingId: input.id, branchId: 'main', parentIds: [],
						operationId: input.operationId, actorId: ownerId, source: 'api', clientId: null, occurredAt: now.toISOString(),
						mode: 'effect', operation: 'effect', label: 'File publication stopped without an effect', before: null,
						after: { adapter: TERMINAL_FILE_ADAPTER, version: 1, value: input }, dependencies: [] } as TimelineEvent);
					await deps.append(things, event, session, { plane: 'home' });
					return { ok: true as const, status: 'terminal' as const, fence: input, replayed: false };
				});
			} catch (error) { return errorResult(error); }
		},
		async commit(ownerId: string, value: unknown, context?: { session: any; executionHold?: ContentExecutionHold; auditLabel?: string; consumeImportDraft?: true; expectedFingerprint?: ContentFingerprint; syncSourceGrant?: { localRootId: string; grantRevision: string; sourceVersion?: string } }) {
			if (context && !context.session?.inTransaction?.()) throw Error('File composition requires an active transaction');
			if (deps.customPlane()) return failure(409, 'Files currently require the home data plane');
			if (!ownerId) return failure(401, 'Unauthorized');
			const retained = (value as any)?.kind === 'retained-version';
			let input: CloudFileCommit;
			try { input = retained ? parseCloudFileRetention(value) : parseCloudFileCommit(value); } catch { return failure(400, 'Invalid file commit'); }
			const requestHash = digest(input), eid = eventId(ownerId, input.id, input.operationId, retained), now = deps.now();
			const replay = (saved: { file: CloudFile; requestHash: string }) => {
				if (context?.expectedFingerprint && !equalContentFingerprints(context.expectedFingerprint, saved.file.content.fingerprint))
					conflict('File bytes differ from the approved fingerprint');
				if (saved.requestHash !== requestHash) conflict('File operation was reused with different content');
				return { ok: true as const, file: saved.file, replayed: true, ...(retained ? { retained: true as const } : {}) };
			};
			try {
				const things = await deps.collection(); await owned(things, ownerId, input.id, context?.session);
				const prior = await receipt(things, ownerId, input.id, input.operationId, context?.session, retained); if (prior) return replay(prior);
				const verified = await deps.fingerprint({ id: ownerId }, input.attachmentId);
				if (verified.ok === false) return verified;
				if (context?.expectedFingerprint && !equalContentFingerprints(context.expectedFingerprint, verified.fingerprint))
					conflict('File bytes differ from the approved fingerprint');
				if (verified.version !== input.contentVersion) conflict('File bytes changed before commit');
				if (input.symbolicLink && (symbolicLinkBytes(input.symbolicLink).byteLength !== verified.size || !equalContentFingerprints(await symbolicLinkFingerprint(input.symbolicLink), verified.fingerprint))) conflict('Symbolic link metadata does not match its verified target bytes');
				return await (context ? async (work: (session: any) => Promise<any>) => work(context.session) : deps.transaction)(async session => {
					const before = await owned(things, ownerId, input.id, session);
					const saved = await receipt(things, ownerId, input.id, input.operationId, session, retained); if (saved) return replay(saved);
					if ((before?.timelineHeadId ?? null) !== input.expectedRevision) {
						if (input.syncDestination) throw new ExactCloudSyncDestinationChanged();
						conflict('File changed; preserve both versions and reconcile');
					}
					// As in createThing; the answer is that of `owned`.
					if (!before && (await chosenIdWasUsed(things, ownerId, input.id, null, session))) throw new StorageMutationError(404, 'storage_conflict', 'File not found');
					if (retained && (!before || before.crystal?.trashed || before.crystal?.name !== input.name || (before.folderId ?? null) !== input.folderId))
						conflict('The reviewed file changed before retention');
					if (before && currentContentStorageSizeBytes(before) === null) conflict('File storage requires reconciliation');
					const attachment = await things.findOne({ shareId: input.attachmentId, ownerId, thingtime: 'attachment' }, { session });
          const bindingNow = deps.now();
          const consumeImport = context?.consumeImportDraft === true && attachment?.attachmentImportDraft === true && attachment.targetId == null &&
            attachment.attachmentExpiresAt instanceof Date && attachment.attachmentExpiresAt.getTime() > bindingNow.getTime();
					if (!attachment || attachment.thingtime?.length !== 1 || attachment.thingtime[0] !== 'attachment' || attachment.attachmentState !== 'ready' || attachment.attachmentPurpose !== 'file' || attachment.attachmentLinked ||
						attachmentIsBlocked(attachment) || ((attachment.attachmentImportDraft || attachment.attachmentExpiresAt != null) && !consumeImport) || attachment.appId != null || attachment.sandbox != null || attachment.sandboxSpace != null ||
						(attachment.targetId != null && attachment.targetId !== input.id) || currentContentStorageSizeBytes(attachment) === null ||
						attachment.objectSizeBytes !== verified.size || attachmentContentVersion(attachment.shareId, attachment.objectKey, attachment.objectVersionId) !== verified.version)
						conflict('Use an owned, ready file upload or a retained version of this file');
          if (attachment.attachmentFileSyncOrigin && attachment.targetId == null) {
            const origin = parseFileSyncUploadOrigin(attachment.attachmentFileSyncOrigin);
            if (origin.fileId !== input.id || origin.folderId !== input.folderId || origin.path.split('/').at(-1) !== input.name) conflict('Sync upload publication differs from its recorded destination');
          }
					if (!retained && before?.storagePolicyFence && (input.syncDestination || context?.syncSourceGrant ||
						(attachment.targetId == null && attachment.attachmentFileSyncOrigin)) &&
						!(await automaticThingCloudSyncAllowed(things, ownerId, input.id, session)))
						throw new AutomaticStoragePlacementExcluded('Cloud sync is paused for this file');
					await deps.lockFolder(things, ownerId, input.folderId, session);
					if (input.syncDestination)
						await assertCloudSyncDestination(things, session, ownerId, input.syncDestination, input.folderId!,
							input.expectedRevision === null ? null : { id: input.id, revision: input.expectedRevision });
					// Binding writes the attachment even on restore: cleanup and content
					// publication cannot both win a concurrent transaction.
					const bound = await things.updateOne({ _id: attachment._id, ownerId, attachmentState: 'ready', objectVersionId: attachment.objectVersionId,
            ...(consumeImport ? { attachmentImportDraft: true, attachmentExpiresAt: { $gt: bindingNow } } : {}),
						...(attachment.targetId == null ? { targetId: { $in: [null] } } : { targetId: input.id }) },
						{ $set: { targetId: input.id, parentId: input.id, folderId: null, acl: ['tt:inherit'], updatedAt: now, fileBindingToken: eid, ...(context?.syncSourceGrant ? { fileSyncSourceGrant: context.syncSourceGrant } : {}), ...(consumeImport ? { attachmentImportDraft: false, attachmentExpiresAt: null } : {}) } }, { session });
					if (bound.matchedCount !== 1) conflict('File upload changed before publication');
					const crystal = { name: input.name, trashed: input.trashed, ...(input.symbolicLink ? { symbolicLink: input.symbolicLink } : {}), content: { attachmentId: verified.id, version: verified.version, size: verified.size, fingerprint: verified.fingerprint } };
					const next: any = { ...(before ?? {}), ...(context?.executionHold && !before ? { executionHold: contentExecutionHold(context.executionHold) } : {}), shareId: input.id, ownerId, thingtime: [CLOUD_FILE_KIND], schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
						crystal, extended: null, tags: [], acl: ['tt:user'], targetId: null, folderId: input.folderId, timelineHeadId: eid,
						storageClass: 'content', storageAccountingVersion: USER_STORAGE_ACCOUNTING_VERSION, createdAt: before?.createdAt ?? now, updatedAt: now };
					// A sync publication must not expose replacement bytes through
					// a previous version's audience. Reset the relational baseline too.
					if (!retained && before?.aclGeneration) {
						await replaceRelationalAcl(things, next, ['tt:user'], session);
						next.linkKey = null;
					}
					// A retention writes a bounded token on the existing root, fencing
					// concurrent publication/deletion without changing its live content,
					// revision, placement or modification date. The Timeline effect owns
					// the alternate snapshot; Published history must not advance.
					const stored = retained ? { ...before, fileRetentionToken: eid } : next;
					await recordCreationContentEpoch(things, before, stored, session);
					stored.sizeBytes = thingStorageSizeBytes(stored);
					await deps.debit(ownerId, stored.sizeBytes - (before?.sizeBytes ?? 0), session);
					if (before) {
						const { _id, ...fields } = stored;
						const updated = await things.updateOne({ _id, ownerId, timelineHeadId: input.expectedRevision, updatedAt: before.updatedAt }, { $set: fields }, { session });
						if (updated.matchedCount !== 1) conflict('File changed before publication');
					} else await things.insertOne(stored, { session });
					const event = parseTimelineEvent({ formatVersion: 1, id: eid, ownerId, thingId: input.id, branchId: 'main', parentIds: before?.timelineHeadId ? [before.timelineHeadId] : [],
						operationId: input.operationId, actorId: ownerId, source: 'api', clientId: null, occurredAt: now.toISOString(), mode: retained ? 'effect' : 'revision',
						operation: retained ? 'effect' : before ? 'update' : 'create', label: context?.auditLabel ?? (retained ? 'Saved conflicting file version' : input.trashed ? 'Moved file to Trash' : before?.crystal?.trashed ? 'Restored file' : before ? 'Updated file' : 'Created file'),
						before: before ? snapshot(before, null) : null, after: snapshot(next, requestHash), dependencies: [] } as TimelineEvent);
					await deps.append(things, event, session, { plane: 'home' });
					return { ok: true as const, file: publicFile(next), replayed: false, ...(retained ? { retained: true as const } : {}) };
				});
			} catch (error) { if (context) throw error; return errorResult(error); }
		}
	};
}
export const cloudFiles = createCloudFileService();
