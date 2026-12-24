import { readAllThingAclEntries } from '../things/relationalAcl';
import { recordCreationContentEpoch } from '../things/contentExecutionGate';
import { isPartIds } from '../things/sharedParts';
import { recordPageComponentBindings } from './componentBindings';
import { TIMELINE_SNAPSHOT_MAX_BYTES } from '../../../timeline/snapshotParts.ts';
import { splitLargeThingSnapshot, storeTimelineSnapshotParts } from './snapshotParts.ts';
import { randomUUID } from 'node:crypto';
import { copyBoundedJson } from '../../../utils/boundedJson.ts';
import { TIMELINE_RESERVED_PREFIX, parseTimelineEvent, type TimelineEvent, type TimelineSnapshot } from '../../../timeline/contract.ts';
import { appendTimelineEvent } from './repository.ts';
import { recordIdReturnsTo } from './publishedHead.ts';
import { MAX_STORABLE_NESTING, isProtectedThingtime } from '../../../schemas/registry.ts';
import { currentContentStorageSizeBytes, thingStorageSizeBytes, StorageMutationError } from '../storage/storageCore.ts';
import { markUserStorageNeedsReconcile, retainDeletedThingStorage } from '../storage/userStorage';
import { timelineMutationContext } from './mutationContext';
import { folderPlacementSnapshot } from '../../../timeline/folderPlacement.ts';

/** Explicit content projection. Never copy a Mongo document wholesale: secure,
 * tokens, hidden-link keys, grants and platform ledger state are not revisions.
 * Dedicated protected families must supply their own approved snapshot adapter. */
export function thingContentSnapshotValue(doc: any) {
	if (doc.aclGeneration) throw new Error('Relational audiences must be materialized before content snapshots');
	return {
		thingtime: doc.thingtime ?? ['data'], crystal: doc.crystal ?? null, extended: doc.extended ?? null,
		tags: doc.tags ?? [], acl: doc.acl ?? ['tt:user'], folderId: doc.folderId ?? null, targetId: doc.targetId ?? null,
		geo: doc.geo ?? null,
		// Present only on what an app's run wrote, so a recovery or a restore keeps
		// the mark. Which app it was is not content.
		...(doc.appWritten ? { appWritten: true } : {}),
		// The record of shared parts comes back with the content too (sharedParts.ts).
		...(isPartIds(doc.sharedPartIds) ? { sharedPartIds: doc.sharedPartIds } : {})
	};
}
/** Trusted serialization projection only. Preserve the caller's raw document
 * for authorization; this independent copy carries complete authored ACL data. */
export async function materializeThingContentSnapshotDocument(things: any, doc: any, session?: any) {
	if (!doc || !doc.aclGeneration) return doc;
	return { ...doc, acl: await readAllThingAclEntries(things, doc, session), aclGeneration: undefined };
}
export function thingContentSnapshot(doc: any): TimelineSnapshot | null {
	if (!doc) return null;
	return {
		adapter: 'thing-content', version: 1,
		value: copyBoundedJson(thingContentSnapshotValue(doc), { maxBytes: TIMELINE_SNAPSHOT_MAX_BYTES, maxDepth: MAX_STORABLE_NESTING + 1, maxNodes: Infinity, sortKeys: true }, 'Thing revision')
	};
}

export type ThingMutationCapture = {
	id: string;
	operationId: string;
	actorId: string;
	source: TimelineEvent['source'];
	label?: string;
	operation?: TimelineEvent['operation'];
	parentIds?: string[];
	branchId?: string;
	/** The limited credential that makes this change (`limitedCredential` in things.ts). */
	credential?: string | null;
	/** The hash of the text that the owner saved in the comment editor (transcriptCheck.ts). */
	ownerSaved?: string;
	/** Content that comes back: an earlier version, or a copy that a restore makes. Its
	 * owner chose it, but somebody else may have written it (contentApproval.ts). */
	restored?: 'version' | 'copy';
	now: Date;
};

/** Create ONCE, outside transaction retry callbacks, preserving operation ids. */
export const newThingMutationCapture = (actorId: string, source?: TimelineEvent['source']): ThingMutationCapture => {
	// Explicit internal captures (restore/merge, for example) retain their own
	// identity contract. Ordinary writes inherit only trusted executor context.
	const context = source === undefined ? timelineMutationContext(actorId) : null;
	return { id: randomUUID(), operationId: context?.operationId ?? randomUUID(), actorId: context?.attributedTo ?? actorId,
		source: source ?? context?.source ?? 'api', now: new Date() };
};

export function prepareThingMutation(before: any, after: any, capture: ThingMutationCapture) {
	const target = after ?? before;
	if (!target?.shareId || !target?.ownerId || target.shareId.startsWith(TIMELINE_RESERVED_PREFIX)) return null;
	// Protected credentials/operational kinds require an explicit outcome
	// adapter; a future generic caller cannot accidentally snapshot their crystal.
	if (isProtectedThingtime(target.thingtime ?? [])) return null;
	if (before && after && (before.shareId !== after.shareId || before.ownerId !== after.ownerId)) throw new Error('A Timeline mutation cannot change Thing identity');
	let previous = thingContentSnapshot(before);
	let next = thingContentSnapshot(after);
	if (JSON.stringify(previous) === JSON.stringify(next) && !capture.operation) return null;
	// Placement keeps its saved content ancestor instead of retaining another
	// full copy of unchanged content. A pre-Timeline Thing first needs a complete
	// baseline; later placement versions reconstruct through that parent chain.
	const placementOnly = previous && next && !capture.operation &&
		JSON.stringify({ ...previous.value as any, folderId: null }) === JSON.stringify({ ...next.value as any, folderId: null });
	if (placementOnly && before.timelineHeadId) {
		previous = folderPlacementSnapshot(before.folderId ?? null);
		next = folderPlacementSnapshot(after.folderId ?? null);
	}
	const operation = capture.operation ?? (!before ? 'create' : !after ? 'delete' : 'update');
	const beforeParts = splitLargeThingSnapshot(previous, target.ownerId, capture.id, 'before');
	const afterParts = splitLargeThingSnapshot(next, target.ownerId, capture.id, 'after');
	const event = parseTimelineEvent({
		formatVersion: 1, id: capture.id, ownerId: target.ownerId, thingId: target.shareId,
		branchId: capture.branchId ?? 'main', parentIds: capture.parentIds ?? (before?.timelineHeadId ? [before.timelineHeadId] : []),
		operationId: capture.operationId, actorId: capture.actorId, source: capture.source, clientId: null,
		occurredAt: capture.now.toISOString(), mode: 'revision', operation,
		label: capture.label ?? (placementOnly ? 'Moved Thing' : { create: 'Created Thing', update: 'Edited Thing', delete: 'Deleted Thing', restore: 'Restored version', merge: 'Merged versions', effect: 'Completed action' }[operation]),
		before: beforeParts.snapshot, after: afterParts.snapshot, dependencies: []
	});
	return { event, parts: [...beforeParts.parts, ...afterParts.parts] };
}

export function thingMutationEvent(before: any, after: any, capture: ThingMutationCapture): TimelineEvent | null {
	return prepareThingMutation(before, after, capture)?.event ?? null;
}

/** Call within the content transaction after its successful CAS. A thrown
 * append/accounting error rolls back the content and head as one operation. */
export async function recordThingMutation(things: any, before: any, after: any, capture: ThingMutationCapture, session: any) {
	await recordCreationContentEpoch(things, before, after, session);
	const prepared = prepareThingMutation(
		await materializeThingContentSnapshotDocument(things, before, session),
		await materializeThingContentSnapshotDocument(things, after, session), capture);
	if (!prepared) return null;
	const { parts } = prepared;
	const event = await recordPageComponentBindings(things, session, before, after, prepared.event);
	// An untrusted legacy byte stamp must not prevent deletion. The old payload
	// moves into a fully stamped history record; the existing delete path and
	// this append fence the ledger for exact reconciliation, never guess a delta.
	const entry = await appendTimelineEvent(things, event, session, before && !after ? { debit: async (ownerId, bytes) => {
		if (bytes !== thingStorageSizeBytes(before)) throw new Error('Retained deletion bytes must equal the removed Thing payload');
		if (currentContentStorageSizeBytes(before) === null) await markUserStorageNeedsReconcile(ownerId, session);
		else await retainDeletedThingStorage(ownerId, bytes, session);
	} } : {});
	await storeTimelineSnapshotParts(things, parts, session, capture.now);
	if (before && !after) {
		const credentials = [...new Set([before.appId || before.limitedCreator, capture.credential].filter((id): id is string => !!id))];
		if (credentials.length) await recordIdReturnsTo(things, before.ownerId, before.shareId, credentials, session);
	}
	if (after) {
		const result = await things.updateOne({ shareId: after.shareId, ownerId: after.ownerId }, { $set: { timelineHeadId: event.id } }, { session });
		if (result.matchedCount !== 1) throw new Error('Timeline mutation lost its Thing');
		after.timelineHeadId = event.id;
	}
	return entry;
}

/** Dedicated placement adapter for the protected library families. It retains
 * only folder ids: never file keys, archive messages, credentials or crystal.
 * Protected content restore remains owned by each family's dedicated writer. */
export async function recordFolderPlacement(things: any, before: any, after: any, capture: ThingMutationCapture, session: any) {
	if (!isProtectedThingtime(before.thingtime ?? [])) return recordThingMutation(things, before, after, capture, session);
	if (before.ownerId !== after.ownerId || before.shareId !== after.shareId ||
		before.thingtime?.length !== 1 || !['attachment', 'file', 'theme', 'feed-algorithm', 'custom-emoji', 'chat-archive'].includes(before.thingtime[0]) ||
		JSON.stringify(before.thingtime) !== JSON.stringify(after.thingtime)) throw new StorageMutationError(409, 'storage_conflict', 'This folder contains a managed item that must be moved through its own editor before deleting the folder');
	if ((before.folderId ?? null) === (after.folderId ?? null)) return null;
	await recordCreationContentEpoch(things, before, after, session);
	const event = parseTimelineEvent({ formatVersion: 1, id: capture.id, ownerId: before.ownerId, thingId: before.shareId,
		branchId: 'main', parentIds: before.timelineHeadId ? [before.timelineHeadId] : [], operationId: capture.operationId,
		actorId: capture.actorId, source: capture.source, clientId: null, occurredAt: capture.now.toISOString(),
		mode: 'revision', operation: 'update', label: capture.label ?? 'Moved Thing',
		before: folderPlacementSnapshot(before.folderId ?? null, true), after: folderPlacementSnapshot(after.folderId ?? null, true), dependencies: [] });
	const entry = await appendTimelineEvent(things, event, session);
	const result = await things.updateOne({ ...(after._id ? { _id: after._id } : {}), shareId: after.shareId, ownerId: after.ownerId }, { $set: { timelineHeadId: event.id } }, { session });
	if (result.matchedCount !== 1) throw new Error('Timeline placement lost its Thing');
	after.timelineHeadId = event.id;
	return entry;
}
