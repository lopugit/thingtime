import { syncAttachmentDedupActive } from './attachmentBlobActivation';
import { purgeRedundantAttachmentObject, startRedundantAttachmentDrain } from './attachmentBlobMaintenance';
import { attachmentPhysicalObject, sameAttachmentBlobFingerprint } from './attachmentBlobs';
import { attachmentPurposeAllowsEmpty } from './attachmentCore';
import { parseFileSyncUploadOrigin, sameFileSyncUploadOrigin } from '../../../fileSync/uploadOrigin';
import { logFinalizationFailure, type AttachmentFinalizationStage } from './finalizationDiagnostic';
import { activeAttachmentRetention, attachmentRetention } from './attachmentRetention';
import { fingerprintFromVerifiedHead, attachmentContentVersion } from './contentFingerprint';
import { contentPartPlan, equalContentFingerprints, MIN_CONTENT_PART_BYTES, MAX_CONTENT_PART_BYTES, validContentFingerprint, type ContentFingerprint } from '../../../fileSync/contentFingerprint';
import { ownedMediaDraftIds } from '../drafts/media';
import { attachmentCountLimit } from '../../../schemas/attachmentLimits';
import { createHash, randomUUID } from 'node:crypto';

import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { StorageMutationError } from '../storage/storageCore';
import {
	isStandaloneAttachmentPurpose,
	attachmentMediaKindForContentType,
	canonicalLinkedAttachmentUrl,
	isAttachmentObjectVersionId,
	isLinkedAttachmentMediaKind,
	linkedAttachmentNameForUrl,
	linkedMediaTypeForUrl,
	sanitizeAttachmentPublicMetadata,
	toAttachmentPublicMetadata,
	type AttachmentCrystal,
	type AttachmentPublicMetadata
} from './attachmentCore';
import { canViewHomeAttachmentTarget, type AttachmentAccessViewer } from './attachmentAccess';
import { canViewSharedCompositionAttachment } from '../actions/sharedComposition';
import {
	AttachmentStoreConflictError,
	AttachmentBlobBusyError,
	ATTACHMENT_DELETING_RETRY_DELAY_MS,
	ATTACHMENT_FINALIZING_DELETE_GRACE_MS,
	ATTACHMENT_MPU_EMPTY_RECHECK_MS,
	ATTACHMENT_UPLOAD_INITIALIZATION_LEASE_MS,
	MAX_ATTACHMENTS_PER_TARGET,
	MAX_PROFILE_ATTACHMENT_BYTES,
	PROFILE_ATTACHMENT_CONTENT_TYPES,
	attachmentMpuSettlementAt,
	attachmentStore,
	isIdempotentLinkedAttachment,
	bindReadyCommentAttachmentsToTarget,
	bindReadyEmojiAttachmentToTarget,
	bindReadyMessageAttachmentsToTarget,
	annotateOwnedAttachment,
	bindReadyAttachmentsToTarget,
	syncBoundTargetAttachments,
	type AttachmentDoc,
	type AttachmentDeleteClaimScope,
	type AttachmentPurpose,
	type ProfileAttachmentSlot,
	type AttachmentStore
} from './attachmentStore';
import {
	attachmentContentDisposition,
	attachmentMayRenderInline,
	attachmentPublicProjection,
	detectedAttachmentType
} from './attachmentPresentation';
import { PrivateS3ConfigError } from './config';
import { getPrivateS3, type AttachmentObjectHead, type AttachmentS3, type AttachmentUploadedPart } from './privateS3';
import { queueAttachmentModeration } from '../moderation/analyzeAttachment';
import { copyStoredAttachment } from './copyStoredAttachment';
import { findUserById, userPublicUploadsEnabled, userPrivateUploadsEnabled } from '../auth/users';

export const ATTACHMENT_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
export const ATTACHMENT_READY_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
export const ATTACHMENT_MIN_PART_BYTES = MIN_CONTENT_PART_BYTES;
export const ATTACHMENT_MAX_PART_BYTES = MAX_CONTENT_PART_BYTES;
// AWS multipart limit:10000 parts of at most5GiB each (current S3 object ceiling).
export const ATTACHMENT_MAX_OBJECT_BYTES = 10_000 * ATTACHMENT_MAX_PART_BYTES;
export const MAX_PART_URLS_PER_REQUEST = 20;
export const MAX_EXPIRED_ATTACHMENTS_PER_REAP = 1000;
export const ATTACHMENT_REAP_WALL_CLOCK_MS = 25 * 1000;
export const ATTACHMENT_REAP_CONCURRENCY = 5;
export const MAX_SESSION_REPLACEMENT_ATTACHMENT_CLEANUP = 25;
export const MAX_ATTACHMENT_DETECTION_BACKFILL_PER_RUN = 200;
export const ATTACHMENT_DETECTION_BACKFILL_WALL_CLOCK_MS = 25 * 1000;
export const ATTACHMENT_DETECTION_BACKFILL_CONCURRENCY = 5;
export const ATTACHMENT_UPLOAD_PURPOSES = ['post', 'comment', 'message', 'profile-avatar', 'profile-banner', 'custom-emoji', 'recording', 'recording-import', 'file', 'file-import', 'subspace-icon', 'subspace-banner', 'password'] as const;
export type AttachmentUploadPurpose = (typeof ATTACHMENT_UPLOAD_PURPOSES)[number];
export const MAX_CUSTOM_EMOJI_ATTACHMENT_BYTES = 512 * 1024;
export const CUSTOM_EMOJI_ATTACHMENT_CONTENT_TYPES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp']);

type AttachmentFail = {
	ok: false;
	status: number;
	error: string;
	code?: string;
	retryable?: boolean;
};
type AttachmentOk<T extends object = object> = { ok: true } & T;
export type AttachmentResult<T extends object = object> = AttachmentFail | AttachmentOk<T>;
type AttachmentCleanupOutcome = { status: 'deleted' | 'skipped' } | { status: 'deferred'; retryAt: Date };

type AttachmentViewer = AttachmentAccessViewer;

type AttachmentServiceDependencies = {
	closeRetention: typeof attachmentRetention.closeForDeletion;
  dedupActive: typeof syncAttachmentDedupActive;
	// Only the full-session password endpoint constructs this internal adapter.
	passwordVault?: boolean;
  ownedMediaDraftIds: typeof ownedMediaDraftIds;
	store: AttachmentStore;
	getS3: () => AttachmentS3;
	now: () => Date;
	uuid: () => string;
	customMongoActive: () => boolean;
	canViewTarget: (viewer: AttachmentViewer, attachment: AttachmentDoc) => Promise<boolean>;
	canViewSharedTarget: typeof canViewSharedCompositionAttachment;
	canCopyFiles: (ownerId: string, purpose?: 'post' | 'comment' | 'file') => Promise<boolean>;
	clock: () => number;
	// Fire-and-forget NSFW/TOS analysis kickoff after markReady; optional so
	// unit tests that stub the store never trigger network analysis.
	queueModeration?: (shareId: string) => void;
};

class AttachmentServiceError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = 'AttachmentServiceError';
		this.status = status;
	}
}

const fail = (status: number, error: string, details: Pick<AttachmentFail, 'code' | 'retryable'> = {}): AttachmentFail => ({
	ok: false,
	status,
	error,
	...details
});

/** Server-only restriction on an existing multipart operation. A delegated
 * worker cannot choose the expected bytes, extend its lease, or publish a file. */
export type AttachmentTransferAuthority = {
	expiresAt: Date;
	expectedFingerprint: ContentFingerprint;
	check: () => Promise<AttachmentFail | null>;
	/** Server-derived native Photos grant. Other delegated transfers stay at 120 seconds. */
	backgroundFileTransport?: boolean;
};

const matchesTransferFingerprint = (head: AttachmentObjectHead, authority: AttachmentTransferAuthority): boolean => {
	const fingerprint = fingerprintFromVerifiedHead(head);
	return !!fingerprint && equalContentFingerprints(fingerprint, authority.expectedFingerprint);
};

const normalizeId = (value: unknown): string | null => {
	if (typeof value !== 'string' || value !== value.trim() || !value || value.length > 128) return null;
	return /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value) ? value : null;
};

const attachmentRequestFingerprint = (metadata: AttachmentCrystal, purpose: AttachmentUploadPurpose): string =>
	createHash('sha256')
		.update(
			JSON.stringify({
				name: metadata.name,
				size: metadata.size,
				contentType: metadata.contentType,
				...(metadata.livePhoto ? { livePhoto: metadata.livePhoto } : {}),
				// Preserve the original post-upload fingerprint so in-flight uploads
				// created before purpose stamping remain safely resumable.
				...(purpose === 'post' ? {} : { purpose })
			})
		)
		.digest('hex');

const attachmentUploadIntent = (
	value: unknown
): { requestPurpose: AttachmentUploadPurpose; purpose: AttachmentPurpose; profileSlot?: ProfileAttachmentSlot; recordingImportDraft?: true } | null => {
	if (value === undefined || value === 'post') return { requestPurpose: 'post', purpose: 'post' };
	if (value === 'comment') return { requestPurpose: value, purpose: 'comment' };
	if (value === 'message') return { requestPurpose: value, purpose: 'message' };
	if (value === 'password') return { requestPurpose: value, purpose: 'password' };
	if (value === 'file') return { requestPurpose: value, purpose: 'file' };
	if (value === 'file-import') return { requestPurpose: value, purpose: 'file', recordingImportDraft: true };
	if (value === 'recording') return { requestPurpose: value, purpose: 'recording' };
	if (value === 'recording-import') return { requestPurpose: value, purpose: 'recording', recordingImportDraft: true };
	if (value === 'profile-avatar') return { requestPurpose: value, purpose: 'profile', profileSlot: 'avatar' };
	if (value === 'profile-banner') return { requestPurpose: value, purpose: 'profile', profileSlot: 'banner' };
	if (value === 'subspace-icon' || value === 'subspace-banner') return { requestPurpose: value, purpose: value };
	if (value === 'custom-emoji') return { requestPurpose: value, purpose: 'emoji' };
	return null;
};

export const attachmentIdForRequest = (ownerId: string, requestId: string): string =>
	`att_${createHash('sha256').update('thingtime-attachment-request-v1\0').update(ownerId).update('\0').update(requestId).digest('hex')}`;

export const attachmentPartPlan = (sizeBytes: number) => {
	try { return contentPartPlan(sizeBytes); }
	catch (error) { throw new AttachmentServiceError(400, (error as Error).message); }
};

export const attachmentExpectedPartBytes = (objectSizeBytes: number, partNumber: number): number => {
	const plan = attachmentPartPlan(objectSizeBytes);
	if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > plan.partCount) {
		throw new AttachmentServiceError(400, 'Invalid upload part number');
	}
	return partNumber === plan.partCount ? objectSizeBytes - plan.partSizeBytes * (plan.partCount - 1) : plan.partSizeBytes;
};

const isCanonicalSha256 = (value: unknown): value is string => {
	if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
	const bytes = Buffer.from(value, 'base64');
	return bytes.byteLength === 32 && bytes.toString('base64') === value;
};

export const validateCompletedAttachmentParts = (
	objectSizeBytes: number,
	parts: readonly AttachmentUploadedPart[]
): { ok: true; parts: AttachmentUploadedPart[] } | AttachmentFail => {
	const plan = attachmentPartPlan(objectSizeBytes);
	const ordered = [...parts].sort((left, right) => left.partNumber - right.partNumber);
	if (ordered.length !== plan.partCount) {
		return fail(409, 'Upload parts are incomplete');
	}

	let total = 0;
	for (let index = 0; index < ordered.length; index += 1) {
		const part = ordered[index];
		const expectedPartNumber = index + 1;
		const expectedSize = expectedPartNumber === plan.partCount ? objectSizeBytes - plan.partSizeBytes * (plan.partCount - 1) : plan.partSizeBytes;
		if (part.partNumber !== expectedPartNumber || part.sizeBytes !== expectedSize || !part.etag || !isCanonicalSha256(part.checksumSha256)) {
			return fail(409, 'Upload parts failed integrity verification');
		}
		total += part.sizeBytes;
	}
	if (total !== objectSizeBytes) return fail(409, 'Uploaded object size does not match the reservation');
	return { ok: true, parts: ordered };
};

const knownFailure = (error: unknown): AttachmentFail | null => {
  if (error instanceof AttachmentBlobBusyError) return fail(409, error.message, { code: 'upload_initializing', retryable: true });
	if (error instanceof StorageMutationError) {
		return fail(error.status, error.message, {
			code: error.code,
			retryable: error.code === 'accounting_unavailable'
		});
	}
	if (error instanceof AttachmentServiceError) {
		return fail(error.status, error.message);
	}
	if (error instanceof AttachmentStoreConflictError) return fail(409, 'Attachment changed — try again');
	return null;
};

const unavailable = (operation: string, error: unknown, stage?: AttachmentFinalizationStage): AttachmentFail => {
	if (stage) logFinalizationFailure(stage, error);
	else {
		const name = String((error as any)?.name || 'Error')
			.replace(/[^A-Za-z0-9_.-]/g, '')
			.slice(0, 80);
		const requestId = String((error as any)?.$metadata?.requestId || '')
			.replace(/[^A-Za-z0-9-]/g, '')
			.slice(0, 80);
		console.error(`[attachments] ${operation} failed (${name || 'Error'}${requestId ? `, request ${requestId}` : ''})`);
	}
	if (error instanceof PrivateS3ConfigError) {
		return fail(503, 'Private attachment storage is not configured', {
			code: 'storage_unconfigured',
			retryable: false
		});
	}
	return fail(503, 'Attachment storage is temporarily unavailable', {
		code: 'storage_unavailable',
		retryable: true
	});
};

const exactPartRequest = (value: unknown, partCount: number) => {
	if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PART_URLS_PER_REQUEST) {
		throw new AttachmentServiceError(400, `Request between 1 and ${MAX_PART_URLS_PER_REQUEST} upload parts at a time`);
	}
	const seen = new Set<number>();
	return value.map((entry) => {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			throw new AttachmentServiceError(400, 'Invalid upload part request');
		}
		const raw = entry as Record<string, unknown>;
		if (Object.keys(raw).some((key) => key !== 'partNumber' && key !== 'checksumSha256')) {
			throw new AttachmentServiceError(400, 'Invalid upload part request');
		}
		const partNumber = Number(raw.partNumber);
		if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partCount || seen.has(partNumber)) {
			throw new AttachmentServiceError(400, 'Invalid upload part number');
		}
		if (!isCanonicalSha256(raw.checksumSha256)) {
			throw new AttachmentServiceError(400, 'Upload part checksum must be a base64 SHA-256 digest');
		}
		seen.add(partNumber);
		return { partNumber, checksumSha256: raw.checksumSha256 };
	});
};

const defaultDependencies: AttachmentServiceDependencies = {
	closeRetention: attachmentRetention.closeForDeletion,
  dedupActive: syncAttachmentDedupActive,
  ownedMediaDraftIds,
	store: attachmentStore,
	getS3: getPrivateS3,
	now: () => new Date(),
	uuid: randomUUID,
	customMongoActive: isCustomMongoEndpointActive,
	canViewTarget: canViewHomeAttachmentTarget,
	canViewSharedTarget: (viewer, attachment, rootId) => canViewSharedCompositionAttachment(viewer, attachment, rootId),
	canCopyFiles: async (ownerId, purpose = 'post') => {
		const user = await findUserById(ownerId);
		return !!user && user.accountKind !== 'service' && (purpose === 'file' ? userPrivateUploadsEnabled(user) : userPublicUploadsEnabled(user));
	},
	clock: Date.now,
	queueModeration: queueAttachmentModeration
};

export const createAttachmentService = (overrides: Partial<AttachmentServiceDependencies> = {}) => {
	const dependencies = { ...defaultDependencies, ...overrides };

	const getOwnedByAttachmentOrRequestId = async (ownerId: string, idOrRequestId: string): Promise<AttachmentDoc | null> => {
		const direct = await dependencies.store.getOwned(ownerId, idOrRequestId);
		if (direct) return direct;
		return dependencies.store.getOwned(ownerId, attachmentIdForRequest(ownerId, idOrRequestId));
	};

	const verifiedHeadForDoc = async (s3: AttachmentS3, doc: AttachmentDoc, versionId?: string): Promise<AttachmentObjectHead> => {
    const physical = attachmentPhysicalObject(doc);
    const exactVersion = doc.attachmentBlob ? physical.versionId : versionId;
		const head = await s3.headObject({ objectKey: physical.objectKey, ...(exactVersion ? { versionId: exactVersion } : {}) });
		if (
			head.sizeBytes !== doc.objectSizeBytes ||
			head.attachmentId !== physical.attachmentId ||
			!isAttachmentObjectVersionId(head.versionId) ||
			(exactVersion && head.versionId !== exactVersion)
		) {
			throw new AttachmentServiceError(409, 'Uploaded object failed integrity verification');
		}
		return head;
	};

  const tagReady = (s3: AttachmentS3, doc: AttachmentDoc) => {
    const physical = attachmentPhysicalObject(doc);
    if (!isAttachmentObjectVersionId(physical.versionId)) throw new AttachmentServiceError(409, 'Attachment object version is unavailable');
    return s3.markObjectReady({ objectKey: physical.objectKey, versionId: physical.versionId });
  };

	const deleteS3ForDoc = async (s3: AttachmentS3, inputDoc: AttachmentDoc, finalSharedReference = false) => {
    if (inputDoc.attachmentBlob) {
      if (!finalSharedReference) throw new AttachmentServiceError(409, 'Shared object deletion requires the final-reference claim');
      const physical = attachmentPhysicalObject(inputDoc);
      await s3.deleteObject({ objectKey: physical.objectKey, versionId: physical.versionId! });
      return;
    }
		let doc = inputDoc;

		let versionId = doc.objectVersionId;
		if (!versionId) {
			let head: AttachmentObjectHead;
			try {
				head = await verifiedHeadForDoc(s3, doc);
			} catch (error) {
				// A deleting MPU row is refundable only after repeated Abort/ListParts
				// proves the upload is gone and a strongly consistent HEAD sees no
				// completed object. Ready/current-object rows without a VersionId stay
				// conservatively billed: a delete marker could be hiding retained
				// noncurrent bytes.
				if ((doc.uploadId || doc.attachmentObjectlessDelete === true) && s3.isNotFound(error)) return;
				throw error;
			}
			versionId = head.versionId;
			doc = await dependencies.store.setObjectVersionId(doc.ownerId, doc.shareId, versionId);
		}
		if (!isAttachmentObjectVersionId(versionId)) {
			throw new AttachmentServiceError(409, 'Attachment object version is unavailable');
		}
		await s3.deleteObject({ objectKey: doc.objectKey, versionId });
	};

	const verifyMultipartCleanupPass = async (s3: AttachmentS3, doc: AttachmentDoc): Promise<AttachmentCleanupOutcome | null> => {
		if (!doc.uploadId) return null;
		const checkedAt = dependencies.now();
		try {
			await s3.abortMultipartUpload({ objectKey: doc.objectKey, uploadId: doc.uploadId });
		} catch (error) {
			if (!s3.isNoSuchUpload(error)) throw error;
		}

		let empty = false;
		try {
			empty = !(await s3.listParts({ objectKey: doc.objectKey, uploadId: doc.uploadId })).length;
		} catch (error) {
			if (!s3.isNoSuchUpload(error)) throw error;
			empty = true;
		}

		if (!empty) {
			const firstObservedParts = !doc.attachmentPartsIssuedAt;
			const retryAt = firstObservedParts ? attachmentMpuSettlementAt(checkedAt) : new Date(checkedAt.getTime() + ATTACHMENT_MPU_EMPTY_RECHECK_MS);
			await dependencies.store.recordMpuCleanupVerification(doc.ownerId, doc.shareId, null, retryAt, firstObservedParts ? checkedAt : undefined);
			return { status: 'deferred', retryAt };
		}

		// No part URL ever left the server, so after Abort/ListParts proves this
		// empty MPU has no bytes there is no late signed request to fence.
		if (!doc.attachmentPartsIssuedAt) return null;

		const firstEmptyAt = doc.attachmentMpuEmptyVerifiedAt;
		if (!firstEmptyAt || checkedAt.getTime() - firstEmptyAt.getTime() < ATTACHMENT_MPU_EMPTY_RECHECK_MS) {
			const verifiedAt = firstEmptyAt || checkedAt;
			const retryAt = new Date(verifiedAt.getTime() + ATTACHMENT_MPU_EMPTY_RECHECK_MS);
			await dependencies.store.recordMpuCleanupVerification(doc.ownerId, doc.shareId, verifiedAt, retryAt);
			return { status: 'deferred', retryAt };
		}
		return null;
	};

	const cleanupClaimedDoc = async (
		getS3: () => AttachmentS3,
		doc: AttachmentDoc,
		scope: AttachmentDeleteClaimScope
	): Promise<AttachmentCleanupOutcome> => {
		// Linked docs never touch S3. For everything else, resolve the client
		// BEFORE the destructive deleting claim so an unconfigured/broken S3
		// fails atomically — no half-deleted cascade, no doc stranded in
		// 'deleting' retry loops. attachmentLinked is immutable, so the pre-claim
		// doc is authoritative for this branch.
		const s3 = doc.attachmentLinked === true ? null : getS3();
		const allowedStates = doc.attachmentState === 'deleting' ? (['deleting'] as const) : ([doc.attachmentState, 'deleting'] as const);
		let claimed: AttachmentDoc | null = null;
		if (scope.kind === 'draft' && doc.attachmentState === 'pending' && !doc.uploadId && !doc.objectVersionId) {
			// This CAS is the durable proof that the reservation never issued a
			// part URL. Once pending becomes deleting, an ordinary state check can
			// no longer distinguish this safe objectless crash window from a
			// completed object whose VersionId was lost.
			claimed = await dependencies.store.claimObjectlessPendingDeleting(doc.ownerId, doc.shareId, scope);
		}
		if (!claimed) {
			claimed = await dependencies.store.claimDeleting(doc.ownerId, doc.shareId, [...allowedStates], scope);
		}
		if (!claimed) return { status: 'skipped' };
		if (claimed.attachmentRetainUntil !== undefined) {
			claimed = await dependencies.closeRetention(claimed.ownerId, claimed.shareId);
			if (!claimed) return { status: 'skipped' };
			if (claimed.attachmentRetentionClosed !== true) {
				await dependencies.store.deferDeletingRetry(claimed.ownerId, claimed.shareId, claimed.attachmentRetainUntil!);
				return { status: 'deferred', retryAt: claimed.attachmentRetainUntil! };
			}
		}
		// Linked attachments never had an S3 object: no MPU to abort, no HEAD to
		// verify, no version to delete. Straight to the transactional row removal
		// and exact quota refund — S3 stays untouched (and unrequired, so linked
		// cleanup works even where private storage is unconfigured).
		if (s3 === null || claimed.attachmentLinked === true) {
			return (await dependencies.store.removeDeleting(claimed.ownerId, claimed.shareId)) ? { status: 'deleted' } : { status: 'skipped' };
		}
		// A just-cancelled MPU remains billed until its retry-not-before. Part PUTs
		// already in flight may finish after Abort; the later sweep repeats
		// Abort/ListParts/HEAD before any refund.
		if (
			claimed.uploadId &&
			claimed.attachmentPartsIssuedAt &&
			claimed.attachmentExpiresAt &&
			claimed.attachmentExpiresAt.getTime() > dependencies.now().getTime()
		) {
			try {
				await s3.abortMultipartUpload({ objectKey: claimed.objectKey, uploadId: claimed.uploadId });
			} catch (error) {
				if (!s3.isNoSuchUpload(error)) throw error;
			}
			return { status: 'deferred', retryAt: claimed.attachmentExpiresAt };
		}
    if (claimed.attachmentBlob) {
      if (claimed.attachmentRedundantDeleteAfter !== undefined) {
        const retryAt = claimed.attachmentRedundantDeleteAfter ?? await startRedundantAttachmentDrain(claimed);
        if (!retryAt) return { status: 'skipped' };
        if (claimed.attachmentRedundantDeleteAfter === null || retryAt > dependencies.now()) {
          await dependencies.store.deferDeletingRetry(claimed.ownerId, claimed.shareId, retryAt);
          return { status: 'deferred', retryAt };
        }
        await purgeRedundantAttachmentObject(s3, claimed, dependencies.now());
      }
      if (!dependencies.store.prepareBlobDeletion) throw new AttachmentServiceError(503, 'Shared content cleanup is unavailable');
      const outcome = await dependencies.store.prepareBlobDeletion(claimed.ownerId, claimed.shareId);
      if (outcome !== 'last') return { status: outcome };
    }
		const multipartDeferred = await verifyMultipartCleanupPass(s3, claimed);
		if (multipartDeferred) return multipartDeferred;
		await deleteS3ForDoc(s3, claimed, !!claimed.attachmentBlob);
		return (await dependencies.store.removeDeleting(claimed.ownerId, claimed.shareId)) ? { status: 'deleted' } : { status: 'skipped' };
	};

	const cleanupExpiredOwned = async (getS3: () => AttachmentS3, ownerId: string) => {
		const cleanupTime = dependencies.now();
		const finalizingBefore = new Date(cleanupTime.getTime() - ATTACHMENT_FINALIZING_DELETE_GRACE_MS);
		const expired = await dependencies.store.listExpiredOwned(ownerId, 5);
		for (const doc of expired) {
			try {
				await cleanupClaimedDoc(
					getS3,
					doc,
					doc.targetId
						? { kind: 'target', targetId: doc.targetId }
						: { kind: 'draft', expiredAtOrBefore: cleanupTime, finalizingUpdatedAtOrBefore: finalizingBefore }
				);
			} catch (error) {
				unavailable('expired upload cleanup', error);
			}
		}
	};

	const beforeSessionReplacement = async (
		ownerId: string
	): Promise<
		AttachmentResult<{
			scanned: number;
			deleted: number;
			deferred: number;
			skipped: number;
			failed: number;
			hasMore: boolean;
		}>
	> => {
		try {
			if (dependencies.customMongoActive()) {
				return { ok: true, scanned: 0, deleted: 0, deferred: 0, skipped: 0, failed: 0, hasMore: false };
			}
			const docs = await dependencies.store.listBrowserDrafts(ownerId, MAX_SESSION_REPLACEMENT_ATTACHMENT_CLEANUP + 1);
			const queue = docs.slice(0, MAX_SESSION_REPLACEMENT_ATTACHMENT_CLEANUP);
			if (!queue.length) {
				return { ok: true, scanned: 0, deleted: 0, deferred: 0, skipped: 0, failed: 0, hasMore: false };
			}
			// resolved lazily so a queue of linked-only drafts never needs S3
			let s3: AttachmentS3 | null = null;
			const getS3 = () => (s3 ??= dependencies.getS3());
			let deleted = 0;
			let deferred = 0;
			let skipped = 0;
			let failed = 0;
			for (const doc of queue) {
				try {
					// A concurrent file-sync provenance write must also block the claim.
					const outcome = await cleanupClaimedDoc(getS3, doc, { kind: 'draft', browserOnly: true });
					if (outcome.status === 'deleted') deleted += 1;
					else if (outcome.status === 'deferred') deferred += 1;
					else skipped += 1;
				} catch (error) {
					failed += 1;
					unavailable('session replacement draft cleanup', error);
				}
			}
			return {
				ok: true,
				scanned: queue.length,
				deleted,
				deferred,
				skipped,
				failed,
				hasMore: docs.length > queue.length
			};
		} catch (error) {
			return knownFailure(error) || unavailable('session replacement draft scan', error);
		}
	};

	const reapExpired = async (): Promise<
		AttachmentResult<{
			scanned: number;
			deleted: number;
			deferred: number;
			skipped: number;
			failed: number;
			hasMore: boolean;
			stoppedForTimeBudget: boolean;
		}>
	> => {
		try {
			const expiredAtOrBefore = dependencies.now();
			const finalizingBefore = new Date(expiredAtOrBefore.getTime() - ATTACHMENT_FINALIZING_DELETE_GRACE_MS);
			const docs = await dependencies.store.listExpired(MAX_EXPIRED_ATTACHMENTS_PER_REAP + 1, expiredAtOrBefore);
			if (!docs.length) {
				return {
					ok: true,
					scanned: 0,
					deleted: 0,
					deferred: 0,
					skipped: 0,
					failed: 0,
					hasMore: false,
					stoppedForTimeBudget: false
				};
			}

			// resolved lazily so a reap pass of linked-only drafts never needs S3
			let s3Client: AttachmentS3 | null = null;
			const getS3 = () => (s3Client ??= dependencies.getS3());
			const queue = docs.slice(0, MAX_EXPIRED_ATTACHMENTS_PER_REAP);
			const hasMoreFromLimit = docs.length > queue.length;
			const startedAt = dependencies.clock();
			let nextIndex = 0;
			let scanned = 0;
			let deleted = 0;
			let deferred = 0;
			let skipped = 0;
			let failed = 0;
			let stoppedForTimeBudget = false;
			const worker = async () => {
				while (nextIndex < queue.length) {
					if (dependencies.clock() - startedAt >= ATTACHMENT_REAP_WALL_CLOCK_MS) {
						stoppedForTimeBudget = true;
						return;
					}
					const doc = queue[nextIndex++];
					scanned += 1;
					try {
						const outcome = await cleanupClaimedDoc(
							getS3,
							doc,
							doc.targetId
								? { kind: 'target', targetId: doc.targetId }
								: {
										kind: 'draft',
										expiredAtOrBefore,
										finalizingUpdatedAtOrBefore: finalizingBefore
								  }
						);
						if (outcome.status === 'deleted') deleted += 1;
						else if (outcome.status === 'deferred') deferred += 1;
						else skipped += 1;
					} catch (error) {
						failed += 1;
						try {
							await dependencies.store.deferDeletingRetry(
								doc.ownerId,
								doc.shareId,
								new Date(dependencies.now().getTime() + ATTACHMENT_DELETING_RETRY_DELAY_MS)
							);
						} catch (retryError) {
							unavailable('global cleanup retry scheduling', retryError);
						}
						unavailable('global expired draft cleanup', error);
					}
				}
			};
			await Promise.all(Array.from({ length: Math.min(ATTACHMENT_REAP_CONCURRENCY, queue.length) }, () => worker()));
			return {
				ok: true,
				scanned,
				deleted,
				deferred,
				skipped,
				failed,
				hasMore: hasMoreFromLimit || nextIndex < queue.length,
				stoppedForTimeBudget
			};
		} catch (error) {
			return knownFailure(error) || unavailable('global expired draft scan', error);
		}
	};

	// Re-run magic-byte detection for ready rows finalized before detection
	// existed (opaque contentType, no sniffed label) and publish exactly what
	// completion would have: browser-playable containers flip to their inline
	// contentType/mediaKind, other canonical sniffed types become
	// detectedContentType display metadata. Undetectable bytes stay untouched —
	// deliberately, so a later pass under a wider detector can still claim them.
	const backfillDetectedTypes = async (
		input: unknown
	): Promise<
		AttachmentResult<{
			dryRun: boolean;
			scanned: number;
			upgradedInline: number;
			labeledOpaque: number;
			undetected: number;
			missingObject: number;
			conflicts: number;
			failed: number;
			hasMore: boolean;
			stoppedForTimeBudget: boolean;
			nextCursor?: string;
		}>
	> => {
		try {
			if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'Invalid backfill request');
			const raw = input as Record<string, unknown>;
			if (Object.keys(raw).some((key) => !['dryRun', 'limit', 'cursor'].includes(key))) {
				return fail(400, 'Invalid backfill request');
			}
			if (raw.dryRun !== undefined && typeof raw.dryRun !== 'boolean') return fail(400, 'dryRun must be a boolean');
			const dryRun = raw.dryRun === true;
			if (
				raw.limit !== undefined &&
				(!Number.isInteger(raw.limit) || Number(raw.limit) < 1 || Number(raw.limit) > MAX_ATTACHMENT_DETECTION_BACKFILL_PER_RUN)
			) {
				return fail(400, `limit must be an integer between 1 and ${MAX_ATTACHMENT_DETECTION_BACKFILL_PER_RUN}`);
			}
			const limit = raw.limit === undefined ? MAX_ATTACHMENT_DETECTION_BACKFILL_PER_RUN : Number(raw.limit);
			const cursor = raw.cursor === undefined ? undefined : normalizeId(raw.cursor);
			if (raw.cursor !== undefined && !cursor) return fail(400, 'Invalid backfill cursor');
			if (dependencies.customMongoActive()) {
				return fail(400, 'Attachment maintenance is unavailable with a custom MongoDB endpoint');
			}

			const docs = await dependencies.store.listReadyUndetected(limit + 1, cursor);
			const queue = docs.slice(0, limit);
			const hasMoreFromLimit = docs.length > queue.length;
			const empty = {
				ok: true as const,
				dryRun,
				scanned: 0,
				upgradedInline: 0,
				labeledOpaque: 0,
				undetected: 0,
				missingObject: 0,
				conflicts: 0,
				failed: 0,
				hasMore: false,
				stoppedForTimeBudget: false
			};
			if (!queue.length) return empty;

			const s3 = dependencies.getS3();
			const startedAt = dependencies.clock();
			let nextIndex = 0;
			let scanned = 0;
			let upgradedInline = 0;
			let labeledOpaque = 0;
			let undetected = 0;
			let missingObject = 0;
			let conflicts = 0;
			let failed = 0;
			let stoppedForTimeBudget = false;
			const worker = async () => {
				while (nextIndex < queue.length) {
					if (dependencies.clock() - startedAt >= ATTACHMENT_DETECTION_BACKFILL_WALL_CLOCK_MS) {
						stoppedForTimeBudget = true;
						return;
					}
					let doc = queue[nextIndex++];
					scanned += 1;
					try {
						let versionId = doc.objectVersionId;
						if (!isAttachmentObjectVersionId(versionId)) {
							// Adopt the exact current object version the way download and
							// completion recovery do; a dry run only reads it.
							const head = await verifiedHeadForDoc(s3, doc);
							versionId = head.versionId;
							if (!dryRun) doc = await dependencies.store.setObjectVersionId(doc.ownerId, doc.shareId, versionId);
						}
            const physical = attachmentPhysicalObject(doc);
						const detected = detectedAttachmentType(await s3.detectContentType({ objectKey: physical.objectKey, versionId: physical.versionId ?? versionId }), doc.crystal.name);
						if (detected.contentType === 'application/octet-stream' && !detected.detectedContentType) {
							undetected += 1;
							continue;
						}
						// #312 adds owner-authored presentation fields to the protected
						// attachment crystal. Re-detection owns only the type fields: preserve
						// existing annotation exactly, and fail closed rather than erase a
						// malformed value written by some other path.
						const existingPresentation = doc.crystal as AttachmentCrystal & {
							filenamePreview?: unknown;
							title?: unknown;
							description?: unknown;
						};
						const presentation: Record<string, string> = {};
						for (const key of ['filenamePreview', 'title', 'description'] as const) {
							if (!Object.prototype.hasOwnProperty.call(existingPresentation, key)) continue;
							const value = existingPresentation[key];
							if (typeof value !== 'string') throw new AttachmentStoreConflictError(`Attachment ${key} is malformed`);
							presentation[key] = value;
						}
						const crystal: AttachmentCrystal = {
							name: doc.crystal.name,
							size: doc.crystal.size,
							contentType: detected.contentType,
							mediaKind: detected.mediaKind,
							...(detected.detectedContentType ? { detectedContentType: detected.detectedContentType } : {}),
							...presentation
						};
						if (!dryRun) await dependencies.store.upgradeReadyCrystal(doc.shareId, crystal, versionId);
						if (crystal.contentType === 'application/octet-stream') labeledOpaque += 1;
						else upgradedInline += 1;
					} catch (error) {
						if (s3.isNotFound(error)) missingObject += 1;
						else if (error instanceof AttachmentStoreConflictError) conflicts += 1;
						else {
							failed += 1;
							unavailable('detection backfill', error);
						}
					}
				}
			};
			await Promise.all(Array.from({ length: Math.min(ATTACHMENT_DETECTION_BACKFILL_CONCURRENCY, queue.length) }, () => worker()));
			const hasMore = hasMoreFromLimit || nextIndex < queue.length;
			const lastClaimedId = nextIndex > 0 ? queue[Math.min(nextIndex, queue.length) - 1].shareId : undefined;
			return {
				...empty,
				scanned,
				upgradedInline,
				labeledOpaque,
				undetected,
				missingObject,
				conflicts,
				failed,
				hasMore,
				stoppedForTimeBudget,
				...(hasMore && lastClaimedId ? { nextCursor: lastClaimedId } : {})
			};
		} catch (error) {
			return knownFailure(error) || unavailable('detection backfill scan', error);
		}
	};

	const start = async (ownerId: string, input: unknown): Promise<AttachmentResult<{ upload: Record<string, unknown> }>> => {
		try {
			if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'Invalid attachment upload request');
			const raw = input as Record<string, unknown>;
			if (Object.keys(raw).some((key) => !['filename', 'contentType', 'sizeBytes', 'requestId', 'purpose', 'fileSyncOrigin', 'contentFingerprint', 'livePhoto'].includes(key))) {
				return fail(400, 'Invalid attachment upload request');
			}
			const intent = attachmentUploadIntent(raw.purpose);
			if (!intent || (intent.purpose === 'password' && !dependencies.passwordVault)) return fail(400, 'Invalid attachment upload purpose');
			if (intent.purpose !== 'profile' && dependencies.customMongoActive()) {
				return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
			}
			let fileSyncOrigin: ReturnType<typeof parseFileSyncUploadOrigin> | undefined;
      if (raw.fileSyncOrigin !== undefined) {
        try { fileSyncOrigin = parseFileSyncUploadOrigin(raw.fileSyncOrigin); } catch { return fail(400, 'Invalid sync upload origin'); }
        if (raw.purpose !== 'file' || !raw.requestId || fileSyncOrigin.path.split('/').at(-1) !== raw.filename) return fail(400, 'Sync origin requires an exact file upload request');
      }
			const requestedId = raw.requestId === undefined ? null : normalizeId(raw.requestId);
			if (raw.requestId !== undefined && !requestedId) return fail(400, 'Invalid attachment request id');
			const sizeBytes = Number(raw.sizeBytes);
			if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || (sizeBytes === 0 && (!attachmentPurposeAllowsEmpty(intent.purpose) || raw.sizeBytes !== 0)) || sizeBytes > ATTACHMENT_MAX_OBJECT_BYTES) {
				return fail(400, `Attachment size must be between ${attachmentPurposeAllowsEmpty(intent.purpose) ? '0 bytes' : '1 byte'} and the S3 multipart ceiling of ${ATTACHMENT_MAX_OBJECT_BYTES} bytes (10000 parts of at most 5 GiB)`);
			}
      const expectedFingerprint = raw.contentFingerprint === undefined ? undefined
        : fileSyncOrigin && validContentFingerprint(raw.contentFingerprint, sizeBytes) &&
          Object.keys(raw.contentFingerprint).length === 4
          ? { algorithm: raw.contentFingerprint.algorithm, partSizeBytes: raw.contentFingerprint.partSizeBytes,
              partCount: raw.contentFingerprint.partCount, sha256: raw.contentFingerprint.sha256 }
          : null;
      if (expectedFingerprint === null) return fail(400, 'An exact sync upload origin and canonical content fingerprint are required');
			const sanitized = sanitizeAttachmentPublicMetadata({
				name: raw.filename,
				size: sizeBytes,
				contentType: raw.contentType,
				livePhoto: raw.livePhoto
			});
			if (sanitized.ok === false) return fail(400, sanitized.error);
			if (sanitized.crystal.livePhoto && (!['post', 'comment', 'message', 'file'].includes(intent.purpose) || sizeBytes === 0 ||
				(sanitized.crystal.livePhoto.role === 'photo' ? !['image/jpeg', 'image/png'].includes(sanitized.crystal.contentType) : !['video/quicktime', 'video/mp4'].includes(sanitized.crystal.contentType)))) {
				return fail(400, 'Live Photo pairing requires supported image and motion uploads');
			}
			if (intent.purpose === 'profile' || intent.purpose === 'subspace-icon' || intent.purpose === 'subspace-banner') {
				if (sizeBytes > MAX_PROFILE_ATTACHMENT_BYTES) {
					return fail(400, `Profile images can contain at most ${MAX_PROFILE_ATTACHMENT_BYTES} bytes`);
				}
				if (!PROFILE_ATTACHMENT_CONTENT_TYPES.has(sanitized.crystal.contentType)) {
					return fail(400, 'Profile attachments must be a supported raster image');
				}
			}
			if (intent.purpose === 'emoji') {
				if (sizeBytes > MAX_CUSTOM_EMOJI_ATTACHMENT_BYTES) {
					return fail(400, `Custom emoji images can contain at most ${MAX_CUSTOM_EMOJI_ATTACHMENT_BYTES} bytes`);
				}
				if (!CUSTOM_EMOJI_ATTACHMENT_CONTENT_TYPES.has(sanitized.crystal.contentType)) {
					return fail(400, 'Custom emojis must be a GIF, PNG, JPEG, or WebP image');
				}
			}
			const crystal: AttachmentCrystal = {
				name: sanitized.crystal.name,
				size: sizeBytes,
				// Never trust a browser-provided media type for inline rendering. The
				// finalized value comes only from server-side magic-byte detection.
				contentType: 'application/octet-stream',
				mediaKind: attachmentMediaKindForContentType('application/octet-stream'),
				...(sanitized.crystal.livePhoto ? { livePhoto: sanitized.crystal.livePhoto } : {})
			};
			const plan = attachmentPartPlan(sizeBytes);
			const s3 = dependencies.getS3();
			await cleanupExpiredOwned(() => s3, ownerId);

			const id = requestedId ? attachmentIdForRequest(ownerId, requestedId) : dependencies.uuid();
			const objectKey = `objects/${id}`;
			const expires = new Date(dependencies.now().getTime() + ATTACHMENT_UPLOAD_TTL_MS);
			const requestFingerprint = attachmentRequestFingerprint(sanitized.crystal, intent.requestPurpose);
			const uploadPlan = (doc: AttachmentDoc) => ({
				id: doc.shareId,
				partSizeBytes: plan.partSizeBytes,
				partCount: plan.partCount,
				expiresAt: doc.attachmentExpiresAt?.toISOString() ?? null
			});
			const sameRequest = (doc: AttachmentDoc) =>
				doc.ownerId === ownerId && (doc.attachmentState === 'cancelled' || (
				doc.attachmentRequestFingerprint === requestFingerprint &&
				(intent.purpose === 'post'
					? (doc.attachmentPurpose === undefined || doc.attachmentPurpose === 'post') && doc.attachmentProfileSlot === undefined
					: doc.attachmentPurpose === intent.purpose && doc.attachmentProfileSlot === intent.profileSlot)));

			let ownsInitialization = false;
			let reserved = requestedId ? await dependencies.store.getById(id) : null;
			if (reserved && !sameRequest(reserved)) {
				return fail(409, 'Attachment request id is already in use');
			}
			if (!reserved) {
				try {
					reserved = await dependencies.store.reservePending({
						id,
						ownerId,
						crystal,
						objectKey,
						requestFingerprint,
						purpose: intent.purpose,
						...(fileSyncOrigin ? { fileSyncOrigin } : {}),
            ...(expectedFingerprint && await dependencies.dedupActive() ? { expectedFingerprint } : {}),
						profileSlot: intent.profileSlot,
						...(intent.recordingImportDraft ? { recordingImportDraft: true as const } : {}),
						expiresAt: expires
					});
					ownsInitialization = true;
				} catch (error) {
					const raced = await dependencies.store.getById(id);
					if (!raced || !sameRequest(raced)) {
						if (Number((error as any)?.code) === 11000) {
							return fail(409, 'Attachment request id is already in use');
						}
						throw error;
					}
					reserved = raced;
				}
			}
			if (reserved.attachmentState === 'cancelled') return fail(409, 'This upload request was cancelled', { code: 'upload_cancelled', retryable: false });
      if (expectedFingerprint && reserved.attachmentExpectedFingerprint &&
        !equalContentFingerprints(expectedFingerprint, reserved.attachmentExpectedFingerprint)) return fail(409, 'Sync upload fingerprint changed');
      // Persist provenance before returning any byte-upload authority, including
      // retries of a pre-provenance deterministic reservation. Never infer it.
      if (fileSyncOrigin) {
        if (reserved.attachmentFileSyncOrigin && !sameFileSyncUploadOrigin(reserved.attachmentFileSyncOrigin, fileSyncOrigin)) return fail(409, 'Sync upload origin changed');
        if (!reserved.attachmentFileSyncOrigin) reserved = await dependencies.store.recordFileSyncOrigin(ownerId, id, requestFingerprint, fileSyncOrigin);
      }
            // Empty social drafts have no multipart work to repeat. Return the
            // original ready plan only while its ordinary draft is unbound/live.
            if (sizeBytes === 0 && attachmentPurposeAllowsEmpty(intent.purpose) && intent.purpose !== 'file' && reserved.attachmentState === 'ready') {
                if (reserved.targetId || !(reserved.attachmentExpiresAt instanceof Date) || reserved.attachmentExpiresAt.getTime() <= dependencies.now().getTime()) return fail(409, 'Attachment request cannot be resumed', { code: 'upload_unavailable', retryable: false });
                return { ok: true, upload: { ...uploadPlan(reserved), state: 'ready' } };
            }
			// Recording starts can be replayed after a lost completion receipt.
			// The owner and exact metadata fingerprint have already been checked.
			if (['recording', 'file', 'password'].includes(intent.purpose) && reserved.attachmentState === 'ready') {
        if (reserved.attachmentBlob) {
          const head = await verifiedHeadForDoc(s3, reserved, reserved.objectVersionId);
          if (!reserved.attachmentExpectedFingerprint ||
            !sameAttachmentBlobFingerprint(reserved.attachmentExpectedFingerprint, fingerprintFromVerifiedHead(head), reserved.objectSizeBytes))
            return fail(409, 'Stored bytes do not match the sync upload fingerprint');
          await tagReady(s3, reserved);
          if (reserved.objectSizeBytes > 0) dependencies.queueModeration?.(reserved.shareId);
        }
				if (intent.recordingImportDraft && (reserved.attachmentImportDraft !== true ||
					!(reserved.attachmentExpiresAt instanceof Date) || !Number.isFinite(reserved.attachmentExpiresAt.getTime()) ||
					reserved.attachmentExpiresAt.getTime() <= dependencies.now().getTime())) {
					return fail(409, 'Recording import upload has expired or already been committed');
				}
				return { ok: true, upload: { ...uploadPlan(reserved), state: 'ready' } };
			}
			// Exact file starts recover interrupted completion through the same
			// fenced finalizer, including a completed MPU whose ready write was lost.
			const resumableFileFinalization = (intent.purpose === 'file' || (sizeBytes === 0 && attachmentPurposeAllowsEmpty(intent.purpose))) && reserved.objectSizeBytes === sizeBytes &&
				reserved.attachmentPurpose === intent.purpose && reserved.attachmentState === 'finalizing';
			if (
				(reserved.attachmentState !== 'pending' && !resumableFileFinalization) ||
				!reserved.attachmentExpiresAt ||
				reserved.attachmentExpiresAt.getTime() <= dependencies.now().getTime()
			) {
				return fail(409, 'Attachment request cannot be resumed', {
					code: 'upload_unavailable',
					retryable: false
				});
			}
			if (sizeBytes === 0 || resumableFileFinalization) {
                const completed = await complete(ownerId, { uploadId: id });
                if (completed.ok === false) return completed;
                const ready = await dependencies.store.getOwned(ownerId, id);
                if (!ready || ready.attachmentState !== 'ready') return fail(409, 'Attachment finalization changed; retry the same request id');
                return { ok: true, upload: { ...uploadPlan(ready), state: 'ready' } };
            }
			if (reserved.uploadId) return { ok: true, upload: uploadPlan(reserved) };
			if (!ownsInitialization) {
				const claimed = await dependencies.store.claimUploadInitialization(
					ownerId,
					id,
					new Date(dependencies.now().getTime() - ATTACHMENT_UPLOAD_INITIALIZATION_LEASE_MS)
				);
				if (!claimed) {
					return fail(409, 'Attachment upload is still initializing — try again', {
						code: 'upload_initializing',
						retryable: true
					});
				}
				reserved = claimed;
				ownsInitialization = true;
			}

			let uploadId: string;
			try {
				uploadId = (await s3.createMultipartUpload({ objectKey, attachmentId: id })).uploadId;
			} catch (error) {
				// No part URL has been issued, so an ambiguously created empty MPU can
				// safely age out under the bucket's seven-day lifecycle rule. Keep a
				// durable objectless deletion intent, verify HEAD, and only then refund.
				try {
					await cleanupClaimedDoc(() => s3, reserved, { kind: 'draft' });
				} catch (cleanupError) {
					unavailable('failed upload reservation cleanup', cleanupError);
				}
				throw error;
			}

			try {
				const persisted = await dependencies.store.setUploadId(ownerId, id, uploadId);
				if (persisted.uploadId !== uploadId) {
					await s3.abortMultipartUpload({ objectKey, uploadId }).catch(() => {});
				}
				reserved = persisted;
			} catch (error) {
				// Mongo may have committed the upload id even if its response was
				// lost. Re-read before aborting: aborting the canonical persisted MPU
				// would make an idempotent retry return a dead plan.
				let persisted: AttachmentDoc | null;
				try {
					persisted = await dependencies.store.getOwned(ownerId, id);
				} catch {
					// Ambiguous persistence stays billed and the empty redundant MPU is
					// lifecycle-cleaned; never risk aborting a possibly canonical id.
					throw error;
				}
				if (persisted?.attachmentState === 'pending' && persisted.uploadId) {
					if (persisted.uploadId !== uploadId) {
						await s3.abortMultipartUpload({ objectKey, uploadId }).catch(() => {});
					}
					reserved = persisted;
				} else {
					if (!persisted || persisted.attachmentState === 'cancelled') await s3.abortMultipartUpload({ objectKey, uploadId }).catch(() => {});
					throw error;
				}
			}

			return {
				ok: true,
				upload: uploadPlan(reserved)
			};
		} catch (error) {
			return knownFailure(error) || unavailable('start', error);
		}
	};

	const signParts = async (ownerId: string, input: unknown, authority?: AttachmentTransferAuthority): Promise<AttachmentResult<{ parts: Array<Record<string, unknown>> }>> => {
		try {
			if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'Invalid upload part request');
			const raw = input as Record<string, unknown>;
			if (Object.keys(raw).some((key) => key !== 'uploadId' && key !== 'parts' && key !== 'reconcileAcceptedParts') ||
				(raw.reconcileAcceptedParts !== undefined && typeof raw.reconcileAcceptedParts !== 'boolean')) {
				return fail(400, 'Invalid upload part request');
			}
			const id = normalizeId(raw.uploadId);
			if (!id) return fail(400, 'Invalid attachment upload id');
			const refused = await authority?.check();
			if (refused) return refused;
			const doc = await dependencies.store.getOwned(ownerId, id);
			if (!doc || (doc.attachmentPurpose === 'password' && !dependencies.passwordVault) || doc.attachmentState !== 'pending' || !doc.uploadId) return fail(404, 'Attachment upload not found');
			if (!doc.attachmentExpiresAt || doc.attachmentExpiresAt.getTime() <= dependencies.now().getTime()) {
				return fail(410, 'Attachment upload expired');
			}
			const plan = attachmentPartPlan(doc.objectSizeBytes);
			const requested = exactPartRequest(raw.parts, plan.partCount);
			const expiresInSeconds = authority ? Math.min(authority.backgroundFileTransport ? 600 : 120,
				Math.floor((Math.min(authority.expiresAt.getTime(), doc.attachmentExpiresAt.getTime()) - dependencies.now().getTime()) / 1000)) :
				raw.reconcileAcceptedParts === true ? Math.min(600, Math.floor((doc.attachmentExpiresAt.getTime() - dependencies.now().getTime()) / 1000)) : undefined;
			if (expiresInSeconds !== undefined && expiresInSeconds < 1) return fail(410, 'Transfer admission expired');
			// A one-part object's entire committed source can be verified before
			// giving storage any URL. Multipart objects are verified before Complete.
			if (plan.partCount === 1 && (authority || doc.attachmentExpectedFingerprint)) {
        const fingerprint = createHash('sha256').update(Buffer.from(requested[0].checksumSha256, 'base64')).digest('hex');
        if ((authority && fingerprint !== authority.expectedFingerprint.sha256) ||
          (doc.attachmentExpectedFingerprint && fingerprint !== doc.attachmentExpectedFingerprint.sha256))
          return fail(409, 'Upload part does not match the admitted source');
			}
			const s3 = dependencies.getS3();
			// Provider acceptance survives client/process loss. A payload cache or
			// local progress never proves that the exact remote part was accepted.
			const retained = raw.reconcileAcceptedParts === true ? await Promise.all(requested.map(async part => {
				const rows = await s3.listParts({ objectKey: doc.objectKey, uploadId: doc.uploadId!, partNumber: part.partNumber });
				const seen = new Set<number>();
				for (const row of rows) {
					if (!Number.isInteger(row.partNumber) || row.partNumber < 1 || row.partNumber > plan.partCount ||
						seen.has(row.partNumber) || row.sizeBytes !== attachmentExpectedPartBytes(doc.objectSizeBytes, row.partNumber) ||
						typeof row.etag !== 'string' || !row.etag || !isCanonicalSha256(row.checksumSha256))
						throw new Error('Storage returned invalid multipart acceptance metadata');
					seen.add(row.partNumber);
				}
				return rows.some(row => row.partNumber === part.partNumber && row.checksumSha256 === part.checksumSha256);
			})) : [];
			const currentUpload = async () => {
				const current = await dependencies.store.getOwned(ownerId, id);
				if (!current || current.attachmentState !== 'pending' || current.uploadId !== doc.uploadId ||
					current.objectKey !== doc.objectKey || current.objectSizeBytes !== doc.objectSizeBytes)
					return fail(409, 'Attachment upload changed during part reconciliation');
				if (!current.attachmentExpiresAt || current.attachmentExpiresAt.getTime() <= dependencies.now().getTime())
					return fail(410, 'Attachment upload expired');
				return await authority?.check();
			};
			const afterLookup = raw.reconcileAcceptedParts === true ? await currentUpload() : undefined;
			if (afterLookup) return afterLookup;
			const parts = await Promise.all(
				requested.map(async (part, index) => ({
					partNumber: part.partNumber,
					...(retained[index] ? { alreadyUploaded: true } : {}),
					...(await s3.signUploadPart({
						objectKey: doc.objectKey,
						uploadId: doc.uploadId!,
						partNumber: part.partNumber,
						checksumSha256: part.checksumSha256,
						// Signed Content-Length closes the cost bypass where a tiny quota
						// reservation could otherwise accept an oversized incomplete part.
						contentLength: attachmentExpectedPartBytes(doc.objectSizeBytes, part.partNumber),
						...(expiresInSeconds === undefined ? {} : { expiresInSeconds }),
						...(authority?.backgroundFileTransport ? { backgroundFileTransport: true } : {})
					}))
				}))
			);
			await dependencies.store.markPartsIssued(ownerId, id, dependencies.now());
			const changed = raw.reconcileAcceptedParts === true ? await currentUpload() : await authority?.check();
			if (changed) return changed;
			if (authority && parts.some(part => Date.parse(part.expiresAt) > authority.expiresAt.getTime())) return fail(410, 'Transfer admission expired');
			if (raw.reconcileAcceptedParts === true && parts.some(part => !Number.isFinite(Date.parse(String(part.expiresAt))) || Date.parse(String(part.expiresAt)) > doc.attachmentExpiresAt!.getTime())) return fail(410, 'Attachment upload grant outlived its reservation');
			return { ok: true, parts };
		} catch (error) {
			return knownFailure(error) || unavailable('sign parts', error);
		}
	};

	const complete = async (ownerId: string, input: unknown, authority?: AttachmentTransferAuthority): Promise<AttachmentResult<{ attachment: Record<string, unknown> }>> => {
		let stage: AttachmentFinalizationStage = 'validate-request';
		try {
			if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'Invalid completion request');
			const raw = input as Record<string, unknown>;
			if (Object.keys(raw).some((key) => key !== 'uploadId')) return fail(400, 'Invalid completion request');
			const id = normalizeId(raw.uploadId);
			if (!id) return fail(400, 'Invalid attachment upload id');
			stage = 'load-upload';
			const candidate = await dependencies.store.getOwned(ownerId, id);
			if (candidate?.attachmentPurpose === 'password' && !dependencies.passwordVault) return fail(404, 'Attachment upload not found');
			const refused = await authority?.check();
			if (refused) return refused;
			const finalizationLeaseId = dependencies.uuid();
			stage = 'claim-lease';
			const finalizationClaim = await dependencies.store.claimFinalizing(ownerId, id, finalizationLeaseId);
			if (!finalizationClaim) return fail(404, 'Attachment upload not found');
			let doc = finalizationClaim.doc;
			stage = 'create-client';
			const s3 = dependencies.getS3();

			const finalizationInProgress = (): AttachmentFail =>
				fail(409, 'Attachment finalization is in progress — try again', {
					code: 'finalization_in_progress',
					retryable: true
				});

			// A stale request can resume after another request has taken over the
			// durable lease. Never let that old request publish, revert, or delete
			// the exact version the new lease holder may be adopting.
			const settleLostFinalizationLease = async (completedVersionId?: string): Promise<AttachmentResult<{ attachment: Record<string, unknown> }>> => {
				stage = 'reconcile-lease';
				const refused = await authority?.check();
				if (refused) return refused;
				let raced = await dependencies.store.getOwned(ownerId, id);
				if (raced?.attachmentState === 'ready') {
					if (authority && (!raced.objectVersionId || !matchesTransferFingerprint(await verifiedHeadForDoc(s3, raced, raced.objectVersionId), authority)))
						return fail(409, 'Stored bytes do not match the admitted source');
					const changed = await authority?.check();
					if (changed) return changed;
					if (!raced.objectVersionId) {
						const recovered = completedVersionId ? await verifiedHeadForDoc(s3, raced, completedVersionId) : await verifiedHeadForDoc(s3, raced);
						raced = await dependencies.store.setObjectVersionId(ownerId, id, recovered.versionId);
					} else if (doc.attachmentPurpose !== 'file' && !raced.attachmentBlob && completedVersionId && raced.objectVersionId !== completedVersionId) {
						await s3.deleteObject({ objectKey: doc.objectKey, versionId: completedVersionId });
					}
					if (!isAttachmentObjectVersionId(raced.objectVersionId)) return finalizationInProgress();
					await tagReady(s3, raced);
					const refused = await authority?.check();
					if (refused) return refused;
					return { ok: true, attachment: attachmentPublicProjection(raced.shareId, raced.crystal) };
				}

				if (raced?.attachmentState === 'finalizing') {
					// The exact version belongs to the shared object key/MPU. The active
					// lease holder will recover it via HEAD if Complete already won.
					return finalizationInProgress();
				}

				if (raced?.attachmentState === 'deleting') {
					if (completedVersionId && doc.attachmentPurpose !== 'file' && !raced.attachmentBlob) {
						if (!raced.objectVersionId) {
							raced = await dependencies.store.setObjectVersionId(ownerId, id, completedVersionId);
						} else if (raced.objectVersionId !== completedVersionId) {
							await s3.deleteObject({ objectKey: doc.objectKey, versionId: completedVersionId });
						}
						await deleteS3ForDoc(s3, raced);
						await dependencies.store.removeDeleting(ownerId, id);
					}
					return fail(409, 'Attachment changed — try again', {
						code: 'finalization_lease_lost',
						retryable: true
					});
				}

        // An older file finalizer may outlive migration and deletion of the
        // original logical reference, while aliases still own its bytes. Only
        // the canonical file cleanup may remove a file version in this race.
				if (completedVersionId && doc.attachmentPurpose !== 'file') {
					// A different lease may have safely reverted to pending, or cleanup
					// may have removed the row. This exact noncanonical version is ours
					// to remove; the surviving billed row remains retryable/cleanable.
					await s3.deleteObject({ objectKey: doc.objectKey, versionId: completedVersionId });
				}
				return fail(409, 'Attachment changed — try again', {
					code: 'finalization_lease_lost',
					retryable: true
				});
			};

			const renewFinalizationLease = async (completedVersionId?: string): Promise<AttachmentResult<{ attachment: Record<string, unknown> }> | null> => {
				stage = 'renew-lease';
				return (await dependencies.store.renewFinalizing(ownerId, id, finalizationLeaseId)) ? null : settleLostFinalizationLease(completedVersionId);
			};

			if (doc.attachmentState === 'ready') {
				if (authority && (!doc.objectVersionId || !matchesTransferFingerprint(await verifiedHeadForDoc(s3, doc, doc.objectVersionId), authority)))
					return fail(409, 'Stored bytes do not match the admitted source');
				const refused = await authority?.check();
				if (refused) return refused;
				if (!doc.objectVersionId) {
					stage = 'verify-object';
					const recovered = await verifiedHeadForDoc(s3, doc);
					stage = 'persist-version';
					doc = await dependencies.store.setObjectVersionId(ownerId, id, recovered.versionId);
				}
				if (!isAttachmentObjectVersionId(doc.objectVersionId)) {
					return fail(409, 'Attachment object version is unavailable');
				}
				stage = 'tag-ready';
				await tagReady(s3, doc);
				stage = 'queue-moderation';
				if (doc.attachmentPurpose !== 'password') dependencies.queueModeration?.(doc.shareId);
				const changed = await authority?.check();
				if (changed) return changed;
				return { ok: true, attachment: attachmentPublicProjection(doc.shareId, doc.crystal) };
			}
			if (!finalizationClaim.acquired) {
				return finalizationInProgress();
			}
			if (!doc.uploadId && !(doc.objectSizeBytes === 0 && attachmentPurposeAllowsEmpty(doc.attachmentPurpose))) {
				stage = 'revert-lease';
				await dependencies.store.revertFinalizing(ownerId, id, finalizationLeaseId);
				return fail(409, 'Attachment upload is not ready to finalize', {
					code: 'upload_not_ready',
					retryable: true
				});
			}

            if (doc.objectSizeBytes === 0) {
                // A conditional single PUT is valid for empty content. Never
                // complete an MPU with zero parts. The object-only runtime role
                // has no ListBucket permission, so HEAD of a missing key is 403.
                // Conditional creation needs no absence probe and cannot replace
                // an existing version. HEAD still verifies identity and checksum
                // after creation or an ambiguous/already-accepted PUT response.
                if (!doc.objectVersionId) {
                    try {
                        stage = 'store-empty';
                        const empty = await s3.putEmptyObject({ objectKey: doc.objectKey, attachmentId: doc.shareId });
                        if (empty.versionId && !isAttachmentObjectVersionId(empty.versionId)) return fail(409, 'Empty object did not receive a valid version id');
                        if (empty.versionId) doc = { ...doc, objectVersionId: empty.versionId };
                    } catch (writeError) {
                        // Includes conditional-write races and lost responses.
                        // Only the expected identity and exact empty checksum
                        // can recover; arbitrary occupied keys fail below.
                        stage = 'verify-object';
                        try { await verifiedHeadForDoc(s3, doc); }
                        catch (verificationError) {
                            if (verificationError instanceof AttachmentServiceError) throw verificationError;
                            stage = 'store-empty'; throw writeError;
                        }
                    }
                }
                stage = 'verify-object';
                const head = await verifiedHeadForDoc(s3, doc, doc.objectVersionId);
                const lost = await renewFinalizationLease(head.versionId); if (lost) return lost;
                const fingerprint = fingerprintFromVerifiedHead(head);
                if (!fingerprint || (doc.attachmentExpectedFingerprint && !equalContentFingerprints(fingerprint, doc.attachmentExpectedFingerprint)))
                  return fail(409, 'Empty object failed integrity verification');
                const crystal: AttachmentCrystal = { ...doc.crystal, contentType: 'application/octet-stream', mediaKind: 'file' };
                stage = 'persist-ready';
                try { doc = await dependencies.store.markReady(ownerId, id, crystal, head.versionId,
                    new Date(dependencies.now().getTime() + ATTACHMENT_READY_DRAFT_TTL_MS), finalizationLeaseId, fingerprint); }
                catch (error) { if (!(error instanceof AttachmentStoreConflictError)) throw error; return settleLostFinalizationLease(head.versionId); }
                if (!isAttachmentObjectVersionId(doc.objectVersionId)) return fail(409, 'Empty object version is unavailable');
                stage = 'tag-ready';
                await tagReady(s3, doc);
                return { ok: true, attachment: attachmentPublicProjection(doc.shareId, doc.crystal) };
            }
			let uploadStillOpen = true;
			let parts: AttachmentUploadedPart[] = [];
			try {
				stage = 'list-parts';
				parts = await s3.listParts({ objectKey: doc.objectKey, uploadId: doc.uploadId });
			} catch (error) {
				if (!s3.isNoSuchUpload(error)) {
					stage = 'revert-lease';
					await dependencies.store.revertFinalizing(ownerId, id, finalizationLeaseId);
					stage = 'list-parts';
					throw error;
				}
				uploadStillOpen = false;
			}

			const lostAfterList = await renewFinalizationLease();
			if (lostAfterList) return lostAfterList;

			if (uploadStillOpen) {
				const verified = validateCompletedAttachmentParts(doc.objectSizeBytes, parts);
				if (verified.ok === false) {
					stage = 'revert-lease';
					const reverted = await dependencies.store.revertFinalizing(ownerId, id, finalizationLeaseId);
					if (!reverted) return fail(409, 'Attachment changed — try again');
					return {
						...verified,
						code: 'upload_parts_retryable',
						retryable: true
					};
				}
				if (authority || doc.attachmentExpectedFingerprint) {
					const digest = createHash('sha256');
					for (const part of verified.parts) digest.update(Buffer.from(part.checksumSha256, 'base64'));
					const changed = await authority?.check();
          const sha256 = digest.digest('hex');
					if (changed || (authority && sha256 !== authority.expectedFingerprint.sha256) ||
            (doc.attachmentExpectedFingerprint && sha256 !== doc.attachmentExpectedFingerprint.sha256)) {
						await dependencies.store.revertFinalizing(ownerId, id, finalizationLeaseId);
						return changed ?? fail(409, 'Uploaded parts do not match the admitted source', { code: 'upload_parts_retryable', retryable: true });
					}
				}
				try {
					stage = 'complete-multipart';
					const completed = await s3.completeMultipartUpload({
						objectKey: doc.objectKey,
						uploadId: doc.uploadId,
						parts: verified.parts
					});
					if (completed.versionId && !isAttachmentObjectVersionId(completed.versionId)) {
						return fail(409, 'Uploaded object did not receive a valid version id');
					}
					if (completed.versionId) doc = { ...doc, objectVersionId: completed.versionId };
				} catch (error) {
					if (!s3.isNoSuchUpload(error)) throw error;
				}

				const lostAfterComplete = await renewFinalizationLease(doc.objectVersionId);
				if (lostAfterComplete) return lostAfterComplete;
			}

			let head: AttachmentObjectHead;
			try {
				stage = 'verify-object';
				head = await verifiedHeadForDoc(s3, doc, doc.objectVersionId);
			} catch (error) {
				if (s3.isNotFound(error)) {
					if (!uploadStillOpen) {
						// NoSuchUpload followed immediately by HEAD 404 can be the window
						// where an older fenced Complete is still settling. Keep this
						// lease durable instead of reverting to a dead pending MPU.
						return fail(409, 'Attachment finalization is still settling — try again', {
							code: 'finalization_settling',
							retryable: true
						});
					}
					return fail(409, 'Attachment finalization is still settling — try again', {
						code: 'finalization_settling',
						retryable: true
					});
				}
				throw error;
			}

			const lostAfterHead = await renewFinalizationLease(head.versionId);
			if (lostAfterHead) return lostAfterHead;
			if (!head.checksumSha256 || head.checksumType !== 'COMPOSITE' || !isAttachmentObjectVersionId(head.versionId)) {
				return fail(409, 'Uploaded object failed integrity verification');
			}
			if (authority && !matchesTransferFingerprint(head, authority)) return fail(409, 'Stored bytes do not match the admitted source');
      if (doc.attachmentExpectedFingerprint &&
        !sameAttachmentBlobFingerprint(doc.attachmentExpectedFingerprint, fingerprintFromVerifiedHead(head), doc.objectSizeBytes))
        return fail(409, 'Stored bytes do not match the sync upload fingerprint');

			stage = 'detect-content';
			const detected = doc.attachmentPurpose === 'password' ? { contentType: 'application/octet-stream', mediaKind: 'file' as const } : detectedAttachmentType(await s3.detectContentType({ objectKey: doc.objectKey, versionId: head.versionId }), doc.crystal.name);
			const lostAfterDetection = await renewFinalizationLease(head.versionId);
			if (lostAfterDetection) return lostAfterDetection;
			const readyCrystal: AttachmentCrystal = { ...doc.crystal, ...detected };
			try {
				stage = 'persist-ready';
				const refused = await authority?.check();
				if (refused) return refused;
				doc = await dependencies.store.markReady(
					ownerId,
					id,
					readyCrystal,
					head.versionId,
					new Date(dependencies.now().getTime() + ATTACHMENT_READY_DRAFT_TTL_MS),
					finalizationLeaseId,
          fingerprintFromVerifiedHead(head) ?? undefined
				);
			} catch (error) {
				if (!(error instanceof AttachmentStoreConflictError)) throw error;
				return settleLostFinalizationLease(head.versionId);
			}
			if (!isAttachmentObjectVersionId(doc.objectVersionId)) {
				return fail(409, 'Attachment object version is unavailable');
			}
			stage = 'tag-ready';
			await tagReady(s3, doc);
			// Moderation runs AFTER the upload is durable and never affects the
			// response — the analyzer stamps the protected root field async and the
			// admin sweep retries anything that misses this kickoff.
			stage = 'queue-moderation';
			if (doc.attachmentPurpose !== 'password') dependencies.queueModeration?.(doc.shareId);
			// A request already inside the provider/DB operation may leave this
			// owner-private, unbound attachment staged. It grants no node receipt
			// after revocation, and the worker has no Files publication authority.
			const changed = await authority?.check();
			if (changed) return changed;
			return { ok: true, attachment: attachmentPublicProjection(doc.shareId, doc.crystal) };
		} catch (error) {
			const known = knownFailure(error);
			if (known) {
				if (known.status >= 500) logFinalizationFailure(stage, error);
				return known;
			}
			return unavailable('complete', error, stage);
		}
	};

	const cleanupResponse = (outcome: AttachmentCleanupOutcome): AttachmentOk<{ deferred: boolean; retryAt?: string }> =>
		outcome.status === 'deferred' ? { ok: true, deferred: true, retryAt: outcome.retryAt.toISOString() } : { ok: true, deferred: false };

	const deferredDeletingResponse = (doc: AttachmentDoc | null): AttachmentOk<{ deferred: boolean; retryAt?: string }> | null =>
		doc?.attachmentState === 'deleting' &&
		!!doc.uploadId &&
		!!doc.attachmentExpiresAt &&
		doc.attachmentExpiresAt.getTime() > dependencies.now().getTime()
			? { ok: true, deferred: true, retryAt: doc.attachmentExpiresAt.toISOString() }
			: null;

	const cancelRequest = async (ownerId: string, requestId: string): Promise<AttachmentResult<{ cancelled: true; deferred: boolean; retryAt?: string }>> => {
		if (dependencies.customMongoActive()) return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
		const id = attachmentIdForRequest(ownerId, requestId);
		// A competing start/cleanup may win the unique-row race. Re-read through
		// the same reservation operation; never acknowledge an absent row as fenced.
		for (let attempt = 0; attempt < 3; attempt++) {
			let existing: AttachmentDoc;
			try { existing = await dependencies.store.reserveCancellation(ownerId, id); }
			catch (error) { if (Number((error as any)?.code) === 11000) continue; throw error; }
			if (existing.attachmentPurpose === 'password' && !dependencies.passwordVault) return fail(404, 'Attachment not found');
			if (existing.attachmentState === 'cancelled') return { ok: true, cancelled: true, deferred: false };
			if (existing.targetId || !['pending', 'deleting'].includes(existing.attachmentState)) {
				return fail(409, 'Upload already finalized or attached; refresh before deleting', { code: 'upload_already_finalized', retryable: false });
			}
			const outcome = await cleanupClaimedDoc(() => dependencies.getS3(), existing, { kind: 'draft', retainCancellation: true });
			if (outcome.status !== 'skipped') return { ...cleanupResponse(outcome), cancelled: true };
		}
		return fail(503, 'Upload cancellation is still in progress; retry the same request id', { retryable: true });
	};

	const cancel = async (ownerId: string, input: unknown): Promise<AttachmentResult<{ deferred: boolean; retryAt?: string; cancelled?: true }>> => {
		try {
			if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'Invalid cancellation request');
			const raw = input as Record<string, unknown>;
			if ('requestId' in raw) {
				if (Object.keys(raw).some(key => key !== 'requestId')) return fail(400, 'Invalid cancellation request');
				const requestId = normalizeId(raw.requestId);
				if (!requestId) return fail(400, 'Invalid attachment request id');
				return await cancelRequest(ownerId, requestId);
			}
			if (Object.keys(raw).some((key) => key !== 'uploadId')) return fail(400, 'Invalid cancellation request');
			const id = normalizeId(raw.uploadId);
			if (!id) return fail(400, 'Invalid attachment upload id');
			const existing = await getOwnedByAttachmentOrRequestId(ownerId, id);
			if (!existing) return { ok: true, deferred: false };
			if (existing.attachmentPurpose === 'password' && !dependencies.passwordVault) return fail(404, 'Attachment not found');
			if (existing.attachmentState === 'cancelled') return { ok: true, deferred: false };
			if (existing.targetId) return fail(409, 'Attached files must be removed from their post');
			if (existing.attachmentState === 'finalizing') {
				return fail(409, 'Attachment finalization is in progress — try again');
			}
			const outcome = await cleanupClaimedDoc(() => dependencies.getS3(), existing, { kind: 'draft',
				...(dependencies.passwordVault && existing.attachmentPurpose === 'password' ? { retainCancellation: true as const } : {}) });
			if (outcome.status === 'skipped') {
				const raced = await getOwnedByAttachmentOrRequestId(ownerId, id);
				if (raced?.targetId) return fail(409, 'Attached files must be removed from their post');
				if (raced?.attachmentState === 'finalizing') {
					return fail(409, 'Attachment finalization is in progress — try again');
				}
				return deferredDeletingResponse(raced) || { ok: true, deferred: false };
			}
			return cleanupResponse(outcome);
		} catch (error) {
			return knownFailure(error) || unavailable('cancel', error);
		}
	};

	const remove = async (ownerId: string, input: unknown, options?: { pendingOnly?: boolean; retainCancellation?: true }): Promise<AttachmentResult<{ deferred: boolean; retryAt?: string; deleted?: true }>> => {
		try {
			if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'Invalid attachment deletion request');
			const raw = input as Record<string, unknown>;
			if (Object.keys(raw).some((key) => !['id', 'targetId', 'expectedUpdatedAt', 'requestId', 'retainReceipt'].includes(key))) return fail(400, 'Invalid attachment deletion request');
			if (raw.expectedUpdatedAt !== undefined && (typeof raw.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(raw.expectedUpdatedAt)))) {
				return fail(400, 'expectedUpdatedAt must be an ISO timestamp');
			}
			const expectedUpdatedAt = raw.expectedUpdatedAt === undefined ? undefined : new Date(raw.expectedUpdatedAt as string);
			const id = normalizeId(raw.id);
			const targetId = raw.targetId === undefined ? null : normalizeId(raw.targetId);
			if (!id) return fail(400, 'Invalid attachment id');
			if (raw.targetId !== undefined && !targetId) return fail(400, 'Invalid attachment target id');
			if ('retainReceipt' in raw) {
				if (raw.retainReceipt !== true || !expectedUpdatedAt || 'requestId' in raw)
					return fail(400, 'Existing file deletion requires retainReceipt:true and expectedUpdatedAt, without requestId');
				if (dependencies.customMongoActive()) return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
				// Existing account files do not store their original upload request ID.
				// Only a current, exact owned ID can establish this receipt. Never
				// reserve an arbitrary missing ID or interpret it as a request ID.
				const existing = await dependencies.store.getOwned(ownerId, id);
				if (!existing || existing.shareId !== id || existing.ownerId !== ownerId) return fail(404, 'Attachment not found');
				if (existing.attachmentState === 'cancelled' && existing.attachmentCancellationRequested)
					return { ok: true, deleted: true, deferred: false };
				const contentPurpose = existing.attachmentPurpose === 'post' || existing.attachmentPurpose === 'comment' ? existing.attachmentPurpose : undefined;
				const eligible = targetId ? !!contentPurpose && existing.targetId === targetId : !existing.targetId && isStandaloneAttachmentPurpose(existing.attachmentPurpose);
				if (!eligible || existing.attachmentLinked || existing.attachmentImportDraft || existing.attachmentProfileSlot ||
					!['ready', 'deleting'].includes(existing.attachmentState) || (existing.attachmentState === 'ready' && existing.attachmentExpiresAt))
					return fail(409, 'Only a saved standalone file or matching post/comment file can use an existing-file receipt');
				if (existing.attachmentState !== 'deleting' && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime())
					return fail(409, 'Attachment changed; refresh before deleting');
				const outcome = await cleanupClaimedDoc(() => dependencies.getS3(), existing, {
					...(targetId ? { kind: 'target' as const, targetId, contentPurpose } : { kind: 'draft' as const, standalonePurpose: existing.attachmentPurpose as 'file' | 'recording' }), retainCancellation: true, expectedUpdatedAt
				});
				const receipt = await dependencies.store.getOwned(ownerId, id);
				if (receipt?.shareId === id && receipt.ownerId === ownerId && receipt.attachmentCancellationRequested &&
					['cancelled', 'deleting'].includes(receipt.attachmentState))
					return { ...(outcome.status === 'skipped' ? deferredDeletingResponse(receipt) || { ok: true as const, deferred: receipt.attachmentState === 'deleting' } : cleanupResponse(outcome)), deleted: true };
				if (receipt && receipt.attachmentState !== 'deleting') return fail(409, 'Attachment changed; refresh before deleting');
				// A legacy cleanup may have removed the row concurrently. Absence
				// cannot prove a replay fence, so keep the caller's recovery intent.
				return fail(503, 'File deletion receipt is not confirmed; retry the same request', { retryable: true });
			}
			if ('requestId' in raw) {
				const requestId = normalizeId(raw.requestId);
				if (!requestId || !expectedUpdatedAt || attachmentIdForRequest(ownerId, requestId) !== id)
					return fail(400, 'Durable file deletion requires the matching upload request id and expectedUpdatedAt');
				if (dependencies.customMongoActive()) return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
				// Reserve absence as well as existing uploads. A missing row alone is
				// not proof against a delayed replay of the original start request.
				for (let attempt = 0; attempt < 3; attempt++) {
					let reserved: AttachmentDoc;
					try { reserved = await dependencies.store.reserveCancellation(ownerId, id); }
					catch (error) { if (Number((error as any)?.code) === 11000) continue; throw error; }
					if (reserved.attachmentState === 'cancelled') return { ok: true, deleted: true, deferred: false };
					const contentPurpose = reserved.attachmentPurpose === 'post' || reserved.attachmentPurpose === 'comment' ? reserved.attachmentPurpose : undefined;
					const eligible = targetId ? !!contentPurpose && (!reserved.targetId || reserved.targetId === targetId)
						: !reserved.targetId && isStandaloneAttachmentPurpose(reserved.attachmentPurpose) && !(reserved.attachmentState === 'ready' && reserved.attachmentExpiresAt);
					if (!eligible || (reserved.attachmentLinked && (!targetId || !isIdempotentLinkedAttachment(reserved))) || reserved.attachmentImportDraft || reserved.attachmentProfileSlot || !['ready', 'deleting'].includes(reserved.attachmentState))
						return fail(409, 'This upload must finish or be removed through its owning surface');
					if (reserved.attachmentState !== 'deleting' && reserved.updatedAt.getTime() !== expectedUpdatedAt.getTime()) return fail(409, 'Attachment changed; refresh before deleting');
					// A content-file receipt fences the exact target and immutable purpose
					// in the same cleanup claim. Unbound ready uploads may be discarded
					// before their local parent ever synchronizes.
					const result = targetId ? cleanupResponse(await cleanupClaimedDoc(() => dependencies.getS3(), reserved, {
						...(reserved.targetId ? { kind: 'target' as const, targetId } : { kind: 'draft' as const }), contentPurpose, expectedUpdatedAt, retainCancellation: true,
						...(reserved.attachmentLinked ? { linkedRequestFingerprint: reserved.attachmentRequestFingerprint } : {})
					})) : await remove(ownerId, { id, expectedUpdatedAt: raw.expectedUpdatedAt }, { retainCancellation: true });
					if (!result.ok) return result;
					const receipt = await dependencies.store.getById(id);
					if (receipt?.ownerId === ownerId && receipt.attachmentCancellationRequested && ['cancelled', 'deleting'].includes(receipt.attachmentState))
						return { ...result, deleted: true };
					// A concurrent legacy cleanup removed the row: reserve its fence
					// on the next pass, never acknowledge an unprotected missing row.
				}
				return fail(503, 'File deletion is still in progress; retry the same request', { retryable: true });
			}
			const existing = await getOwnedByAttachmentOrRequestId(ownerId, id);
			if (!existing) return { ok: true, deferred: false };
			if (existing.attachmentPurpose === 'password' && !dependencies.passwordVault) return fail(404, 'Attachment not found');
			if (existing.attachmentState === 'cancelled') return { ok: true, deferred: false };
			// Internal copy rollback may only discard unfinished uploads. The
			// cleanup claim below CAS-fences the observed state, so a concurrent
			// finalization cannot turn this retry into deletion of a durable file.
			if (options?.pendingOnly && !['pending', 'deleting'].includes(existing.attachmentState)) return { ok: true, deferred: false };
			// A client may miss a successful post-create response and then try to
			// clean up its former draft ids. Once bound, only post cascade deletion
			// may remove the object; this check makes that ambiguous success safe.
			if (existing.targetId && existing.targetId !== targetId) return fail(409, 'Attached files must be removed from their post');
			if (existing.targetId && existing.attachmentPurpose && !['post', 'comment', ...(dependencies.passwordVault ? ['password'] : [])].includes(existing.attachmentPurpose)) {
				return fail(409, 'This attached file must be removed from its owning surface');
			}
			if (existing.attachmentState === 'finalizing') {
				return fail(409, 'Attachment finalization is in progress — try again');
			}
			// Once deleting, the original content version no longer applies: cleanup
			// retries must still finish exact-version removal and quota settlement.
			if (expectedUpdatedAt && existing.attachmentState !== 'deleting' && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
				return fail(409, 'Attachment changed; refresh before deleting');
			}
			const reason: AttachmentDeleteClaimScope = {
				...(existing.targetId ? { kind: 'target', targetId: existing.targetId } : { kind: 'draft', ...(options?.retainCancellation ? { retainCancellation: true as const, ...(isStandaloneAttachmentPurpose(existing.attachmentPurpose) ? { standalonePurpose: existing.attachmentPurpose } : {}) } : {}) }),
				...(options?.retainCancellation ? { retainCancellation: true as const } : {}),
				...(expectedUpdatedAt ? { expectedUpdatedAt } : {})
			};
			const outcome = await cleanupClaimedDoc(() => dependencies.getS3(), existing, reason);
			if (outcome.status === 'skipped') {
				const raced = await getOwnedByAttachmentOrRequestId(ownerId, id);
				if (raced?.targetId && raced.targetId !== targetId) return fail(409, 'Attached files must be removed from their post');
				if (raced?.attachmentState === 'finalizing') {
					return fail(409, 'Attachment finalization is in progress — try again');
				}
				if (expectedUpdatedAt && raced && raced.attachmentState !== 'cancelled') {
					if (raced.attachmentState !== 'deleting') return fail(409, 'Attachment changed; refresh before deleting');
					return deferredDeletingResponse(raced) || fail(503, 'Attachment cleanup is still in progress; retry deletion');
				}
				return deferredDeletingResponse(raced) || { ok: true, deferred: false };
			}
			return cleanupResponse(outcome);
		} catch (error) {
			return knownFailure(error) || unavailable('delete', error);
		}
	};

	const readableStoredAttachment = async (
		viewer: AttachmentViewer,
		idInput: unknown,
		allowLinkedCopy = false,
		verifyStoredObject = true,
		retainedVersion?: string
	): Promise<AttachmentResult<{ doc: AttachmentDoc }>> => {
		try {
			const id = normalizeId(idInput);
			if (!id) return fail(404, 'Attachment not found');
			let doc = await dependencies.store.getById(id);
			if (!doc) return fail(404, 'Attachment not found');
			const retained = retainedVersion !== undefined && viewer?.id === doc.ownerId && !viewer?.sharedRoot &&
				/^[a-f0-9]{64}$/.test(retainedVersion) && activeAttachmentRetention(doc, dependencies.now()) &&
				isAttachmentObjectVersionId(doc.objectVersionId) &&
				attachmentContentVersion(doc.shareId, doc.objectKey, doc.objectVersionId!) === retainedVersion;
			if ((retainedVersion !== undefined && !retained) || (doc.attachmentState !== 'ready' && !(retained && doc.attachmentState === 'deleting')))
				return fail(404, 'Attachment not found');
			if (doc.attachmentPurpose === 'password' && (!dependencies.passwordVault || viewer?.id !== doc.ownerId || !doc.targetId || !(await dependencies.canViewTarget(viewer, doc)))) return fail(404, 'Attachment not found');
			// Pending analysis fails closed for everyone except the owner preview and
			// an administrator reviewing evidence. Blocked attachments stay admin-only.
			// 404 (not 403) keeps moderation state from becoming an existence oracle.
			if (doc.moderation?.status === 'blocked' && !viewer?.isAdmin) return fail(404, 'Attachment not found');
			if (doc.moderation?.status === 'pending' && !viewer?.isAdmin && viewer?.id !== doc.ownerId) {
				return fail(404, 'Attachment not found');
			}
			// Unbound drafts are owner-previewable only while their reservation is
			// live. Profile replacement stamps immediate expiry in the same Mongo
			// transaction that removes the user-slot reference, making the old object
			// inaccessible while it remains billed until exact-version cleanup.
			// Saved recordings intentionally have no expiry: they are private
			// library content, not abandoned upload drafts. This exception is
			// exact-owner only and must not revive an expiring/import draft.
			const durableRecording = ['recording', 'file'].includes(doc.attachmentPurpose || '') &&
				doc.attachmentImportDraft !== true && !doc.attachmentExpiresAt &&
				!doc.attachmentLinked && !doc.attachmentProfileSlot &&
				doc.thingtime.length === 1 && doc.thingtime[0] === 'attachment' &&
				viewer?.id === doc.ownerId;
			if (!retained && !doc.targetId && !durableRecording && (!doc.attachmentExpiresAt ||
				!Number.isFinite(doc.attachmentExpiresAt.getTime()) || doc.attachmentExpiresAt.getTime() <= dependencies.now().getTime())) {
				return fail(404, 'Attachment not found');
			}
			// Post attachments must never authorize a home object against a caller-
			// selected data plane. Profile media is different: both its attachment and
			// exact user-slot reference are protected home identity data, so the lean
			// home-pinned helper remains authoritative under a custom post data plane.
			if (dependencies.customMongoActive() && (retainedVersion !== undefined || doc.attachmentPurpose !== 'profile')) return fail(404, 'Attachment not found');
			const allowed = retained ? true : viewer?.sharedRoot
				? await dependencies.canViewSharedTarget(viewer, doc, viewer.sharedRoot)
				: ['profile', 'message', 'emoji'].includes(doc.attachmentPurpose || '') && doc.targetId
					? await dependencies.canViewTarget(viewer, doc)
					: viewer?.id === doc.ownerId || (!!doc.targetId && (await dependencies.canViewTarget(viewer, doc)));
			if (!allowed) return fail(404, 'Attachment not found');

			// Linked attachments have no stored object and are NEVER served or
			// redirected through this endpoint: a 302 to crystal.url would turn the
			// first-party content URL into an open redirect to an attacker-chosen
			// origin (CWE-601). Renderers always use crystal.url directly.
			if (doc.attachmentLinked === true) return allowLinkedCopy ? { ok: true, doc } : fail(404, 'Attachment not found');
			// Export may omit stored bytes, but only after all live read gates.
			if (!verifyStoredObject) return { ok: true, doc };

			const s3 = dependencies.getS3();
			if (!doc.objectVersionId) {
				const recovered = await verifiedHeadForDoc(s3, doc);
				doc = await dependencies.store.setObjectVersionId(doc.ownerId, doc.shareId, recovered.versionId);
			}
			if (!isAttachmentObjectVersionId(doc.objectVersionId)) {
				return fail(404, 'Attachment not found');
			}
			return { ok: true, doc };
		} catch (error) {
			return knownFailure(error) || unavailable('read', error);
		}
	};

	// Content-only export metadata, behind the exact same live read gates as
	// download/copy. Never expose object keys, versions or signed URLs.
	const describeTransfer = async (viewer: AttachmentViewer, id: unknown, options: { includeFiles?: boolean; includeLinks?: boolean } = {}) => {
		const readable = await readableStoredAttachment(viewer, id, true, options.includeFiles !== false);
		if (readable.ok === false) return readable;
		if (readable.doc.attachmentLinked ? options.includeLinks === false : options.includeFiles === false) {
			return { ok: true as const, excluded: true as const };
		}
		// Link import does not upload/re-moderate bytes. Never turn a flagged
		// source into an unmoderated portable gallery, even for its owner/admin.
		if (readable.doc.attachmentLinked && ['blocked', 'pending', 'nsfw'].includes(readable.doc.moderation?.status || '')) return fail(403, 'Flagged linked media cannot be exported');
		const attachment = toAttachmentPublicMetadata(readable.doc.shareId, readable.doc.crystal);
		if (!attachment) return fail(404, 'Attachment not found');
		return { ok: true as const, attachment, linked: readable.doc.attachmentLinked === true };
	};

	const download = async (
		viewer: AttachmentViewer, idInput: unknown, forceDownload: boolean, retainedVersion?: string, retainOwnedFile = false
	): Promise<AttachmentResult<{ url: string; expiresAt: string; cacheKey: string; version: string; size: number; contentType: string; disposition: string; image: boolean; retention?: { purpose: 'file' | 'recording' | 'post' | 'comment'; targetId?: string; ownerId: string; updatedAt: string; folderId: string | null; attachment: AttachmentPublicMetadata } }>> => {
		try {
			const readable = await readableStoredAttachment(viewer, idInput, false, true, retainedVersion);
			if (readable.ok === false) return readable;
			const { doc } = readable;
			if (retainOwnedFile && (viewer?.id !== doc.ownerId || viewer.sharedRoot || !(isStandaloneAttachmentPurpose(doc.attachmentPurpose) ? !doc.targetId : ['post','comment'].includes(doc.attachmentPurpose) && !!doc.targetId) ||
				doc.attachmentExpiresAt || doc.attachmentImportDraft || doc.attachmentProfileSlot || doc.attachmentLinked || doc.moderation?.status === 'blocked'))
				return fail(404, 'Saved owned file not found');
			const retainedMetadata = retainOwnedFile ? toAttachmentPublicMetadata(doc.shareId, doc.crystal, doc.moderation, { ownerView: true }) : null;
			if (retainOwnedFile && !retainedMetadata) return fail(404, 'Saved owned file metadata is unavailable');
			const s3 = dependencies.getS3();
			const inline = !forceDownload && attachmentMayRenderInline(doc.crystal);
      const physical = attachmentPhysicalObject(doc);
			const signed = await s3.signDownload({
				objectKey: physical.objectKey,
				versionId: physical.versionId!,
				contentDisposition: attachmentContentDisposition(doc.crystal.name, inline),
				contentType: inline ? doc.crystal.contentType : 'application/octet-stream'
			});
      // During historical consolidation a logical version keeps its identity
      // but can move to another exact object. Do not release a URL from before
      // the switch (the backfill drains the previously issued URLs).
      if (doc.attachmentFileSyncOrigin) {
        const fresh = await readableStoredAttachment(viewer, idInput, false, false, retainedVersion);
        if (fresh.ok === false) return fresh;
        const current = attachmentPhysicalObject(fresh.doc);
        if (current.objectKey !== physical.objectKey || current.versionId !== physical.versionId)
          return fail(409, 'Attachment changed while signing; retry the same version');
      }

			return {
				ok: true,
				...signed,
				version: attachmentContentVersion(doc.shareId, doc.objectKey, doc.objectVersionId!),
				// Opaque and viewer-scoped: never expose an object key, bucket or VersionId.
				cacheKey: createHash('sha256')
					.update(JSON.stringify([doc.shareId, doc.objectVersionId, viewer?.id || 'anonymous', forceDownload, doc.crystal.contentType]))
					.digest('hex'),
				size: doc.objectSizeBytes,
				contentType: inline ? doc.crystal.contentType : 'application/octet-stream',
				disposition: attachmentContentDisposition(doc.crystal.name, inline),
				image: inline && doc.crystal.mediaKind === 'image',
				...(retainOwnedFile ? { retention: {
					purpose: doc.attachmentPurpose as 'file' | 'recording' | 'post' | 'comment', ...(doc.targetId ? { targetId: doc.targetId } : {}), ownerId: doc.ownerId, updatedAt: doc.updatedAt.toISOString(), folderId: doc.folderId || null,
					attachment: retainedMetadata!
				} } : {})
			};
		} catch (error) {
			return knownFailure(error) || unavailable('download', error);
		}
	};

	// Exact-version integrity receipt through the same authorization as content.
	const fingerprint = async (viewer: AttachmentViewer, idInput: unknown): Promise<AttachmentResult<{ id: string; version: string; size: number; fingerprint: ContentFingerprint }>> => {
		try {
			const result = await readableStoredAttachment(viewer, idInput);
			if (result.ok === false) return result;
			const { doc } = result;
			const head = await verifiedHeadForDoc(dependencies.getS3(), doc, doc.objectVersionId);
			const value = fingerprintFromVerifiedHead(head);
			if (!value) return fail(409, 'Verified content fingerprint is unavailable; keep both files and retry or re-upload.');
			// Recheck access and lifecycle after the storage request; a revoked or
			// deleted attachment cannot yield a fresh comparison receipt.
			const current = await readableStoredAttachment(viewer, idInput, false, false);
			if (current.ok === false) return current;
      const physical = attachmentPhysicalObject(current.doc);
			if (current.doc.objectVersionId !== doc.objectVersionId || current.doc.objectKey !== doc.objectKey ||
        physical.versionId !== head.versionId || physical.attachmentId !== head.attachmentId) return fail(409, 'Attachment changed during fingerprint verification');
			const version = attachmentContentVersion(doc.shareId, doc.objectKey, doc.objectVersionId!);
			return { ok: true, id: doc.shareId, version, size: head.sizeBytes, fingerprint: value };
		} catch (error) { return knownFailure(error) || unavailable('fingerprint', error); }
	};

	/** Short-lived owner-only transport authority for one exact stored range.
	 * The fingerprint describes the whole attachment, not a range digest. */
	const downloadTarget = async (viewer: AttachmentViewer, idInput: unknown, range: { version: string; offset: number; length: number }) => {
		try {
			if (!viewer?.id || !range || !/^[a-f0-9]{64}$/.test(range.version) || !Number.isSafeInteger(range.offset) || range.offset < 0 || !Number.isSafeInteger(range.length) || range.length < 1 || range.length > 2 * 1024 * 1024 || !Number.isSafeInteger(range.offset + range.length)) return fail(400, 'Invalid signed download range');
			const readable = await readableStoredAttachment(viewer, idInput);
			if (readable.ok === false) return readable;
			const { doc } = readable;
			if (doc.ownerId !== viewer.id) return fail(404, 'Attachment not found');
			const currentVersion = attachmentContentVersion(doc.shareId, doc.objectKey, doc.objectVersionId!);
			if (currentVersion !== range.version) return fail(409, 'Attachment version changed');
			if (range.offset + range.length > doc.objectSizeBytes) return fail(416, 'Attachment range is outside the file');
			const s3 = dependencies.getS3();
			if (!s3.signDownloadRange) return fail(503, 'Signed range downloads are unavailable for this storage provider');
			const receipt = await fingerprint(viewer, idInput);
			if (receipt.ok === false) return receipt;
			if (receipt.version !== range.version || receipt.size !== doc.objectSizeBytes) return fail(409, 'Attachment changed during target verification');
      const physical = attachmentPhysicalObject(doc);
			const signed = await s3.signDownloadRange({ objectKey: physical.objectKey, versionId: physical.versionId!, offset: range.offset, length: range.length });
			const expires = Date.parse(signed.expiresAt), now = dependencies.now().getTime();
			let targetUrl: URL; try { targetUrl = new URL(signed.url); } catch { return fail(503, 'Signed range download target unavailable'); }
			if (targetUrl.protocol !== 'https:' || targetUrl.username || targetUrl.password || targetUrl.hash || !Number.isFinite(expires) || expires <= now || expires > now + 60_000) return fail(503, 'Signed range download target unavailable');
			const fresh = await readableStoredAttachment(viewer, idInput, false, false);
			if (fresh.ok === false) return fresh;
      const currentPhysical = attachmentPhysicalObject(fresh.doc);
			if (fresh.doc.ownerId !== viewer.id || fresh.doc.objectKey !== doc.objectKey || fresh.doc.objectVersionId !== doc.objectVersionId ||
        currentPhysical.objectKey !== physical.objectKey || currentPhysical.versionId !== physical.versionId)
        return fail(409, 'Attachment changed during target verification');
			return { ok: true as const, target: { version: 1 as const, ownerId: viewer.id, attachmentId: doc.shareId, contentVersion: range.version, size: receipt.size, offset: range.offset, length: range.length, fingerprint: receipt.fingerprint, url: signed.url, expiresAt: signed.expiresAt, headers: { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` } } };
		} catch (error) { return knownFailure(error) || unavailable('download-target', error); }
	};

	// The download gates without a signed URL: size and served type only. The
	// archive planner uses it for manifests and HEAD probes so those never
	// presign hundreds of objects nobody is about to fetch.
	const inspectDownload = async (viewer: AttachmentViewer, idInput: unknown): Promise<AttachmentResult<{ size: number; contentType: string }>> => {
		try {
			const readable = await readableStoredAttachment(viewer, idInput);
			if (readable.ok === false) return readable;
			return { ok: true, size: readable.doc.objectSizeBytes, contentType: 'application/octet-stream' };
		} catch (error) {
			return knownFailure(error) || unavailable('inspect', error);
		}
	};

	const copy = (viewer: AttachmentViewer, id: unknown, signal?: AbortSignal, purpose: 'post' | 'comment' | 'file' = 'post', requestId?: string) => copyStoredAttachment({
		canCopy: dependencies.canCopyFiles,
		read: (viewer, id) => readableStoredAttachment(viewer, id, true), start, complete, remove,
		readyDraftTtlMs: ATTACHMENT_READY_DRAFT_TTL_MS,
		store: dependencies.store, getS3: dependencies.getS3,
		plan: attachmentPartPlan, uuid: dependencies.uuid, now: dependencies.now
	}, viewer, id, signal, purpose, requestId);

	type ContentAttachmentPurpose = Extract<AttachmentPurpose, 'post' | 'comment' | 'message' | 'emoji'>;
	type InspectedAttachments = {
		hasAny: boolean;
		hasVisual: boolean;
		attachments: AttachmentPublicMetadata[];
	};

	const inspectForPurpose = async (
		ownerId: string,
		attachmentIds: readonly unknown[],
		purpose: ContentAttachmentPurpose,
		maxAttachments = attachmentCountLimit(purpose),
		expectedTargetId?: unknown, allowMixed = false
	): Promise<AttachmentResult<InspectedAttachments>> => {
		try {
			if (dependencies.customMongoActive()) {
				return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
			}
			const ids = attachmentIds.map(normalizeId);
			if (ids.some((id) => !id)) return fail(400, 'Invalid attachment id');
			const normalizedExpectedTargetId = expectedTargetId === undefined ? undefined : normalizeId(expectedTargetId);
			if (expectedTargetId !== undefined && !normalizedExpectedTargetId) return fail(400, 'Invalid attachment target id');
			const normalized = ids as string[];
			if (new Set(normalized).size !== normalized.length || normalized.length > maxAttachments) {
				return fail(400, `This ${purpose === 'emoji' ? 'custom emoji' : purpose} has too many attachments`);
			}
			if (!normalized.length) return { ok: true, hasAny: false, hasVisual: false, attachments: [] };
			const docs = await dependencies.store.getOwnedMany(ownerId, normalized);
			const now = dependencies.now().getTime();
			const byId = new Map(docs.map((doc) => [doc.shareId, doc]));
			const ordered = normalized.map((id) => byId.get(id)).filter((doc): doc is AttachmentDoc => !!doc);
			const bindingStates = new Set<'draft' | 'bound'>();
            const sourceDrafts = purpose === 'post' || purpose === 'comment'
              ? await dependencies.ownedMediaDraftIds(ownerId, ordered.map(doc => doc.targetId).filter((id): id is string => typeof id === 'string' && id !== normalizedExpectedTargetId))
              : [];
			if (
				ordered.length !== normalized.length ||
				ordered.some((doc) => {
					const draft = (!doc.targetId && !!doc.attachmentExpiresAt && doc.attachmentExpiresAt.getTime() > now) || (!!doc.targetId && sourceDrafts.includes(doc.targetId) && doc.attachmentExpiresAt === undefined);
					const idempotentlyBound =
						!!normalizedExpectedTargetId && doc.targetId === normalizedExpectedTargetId && doc.attachmentExpiresAt === undefined;
					if (draft) bindingStates.add('draft');
					if (idempotentlyBound) bindingStates.add('bound');
					return (
						doc.attachmentState !== 'ready' ||
						(purpose === 'post' ? doc.attachmentPurpose !== undefined && doc.attachmentPurpose !== 'post' : doc.attachmentPurpose !== purpose) ||
						doc.attachmentProfileSlot !== undefined ||
						(!draft && !idempotentlyBound) ||
						!toAttachmentPublicMetadata(doc.shareId, doc.crystal)
					);
				}) ||
				(bindingStates.size > 1 && !allowMixed)
			) {
				return fail(409, 'One or more attachments are unavailable or already attached');
			}
			const projected = ordered.map((doc) => toAttachmentPublicMetadata(doc.shareId, doc.crystal));
			if (projected.some((attachment) => !attachment)) {
				return fail(409, 'One or more attachments failed metadata validation');
			}
			const attachments = projected as AttachmentPublicMetadata[];
			return {
				ok: true,
				hasAny: true,
				hasVisual: ordered.some((doc) => doc.crystal.mediaKind === 'image' || doc.crystal.mediaKind === 'video'),
				attachments
			};
		} catch (error) {
			return knownFailure(error) || unavailable('inspect', error);
		}
	};

	const inspectForPost = async (
		ownerId: string,
		attachmentIds: readonly unknown[], expectedTargetId?: unknown
	): Promise<AttachmentResult<{ hasAny: boolean; hasVisual: boolean }>> => {
		const inspected = await inspectForPurpose(ownerId, attachmentIds, 'post', attachmentCountLimit('post'), expectedTargetId);
		return inspected.ok ? { ok: true, hasAny: inspected.hasAny, hasVisual: inspected.hasVisual } : inspected;
	};

	const inspectForUpdate = (ownerId: string, attachmentIds: readonly unknown[], purpose: 'post' | 'comment', targetId: string) =>
		inspectForPurpose(ownerId, attachmentIds, purpose, attachmentCountLimit(purpose), targetId, true);

	const inspectForComment = (ownerId: string, attachmentIds: readonly unknown[], expectedTargetId?: unknown) =>
		inspectForPurpose(ownerId, attachmentIds, 'comment', MAX_ATTACHMENTS_PER_TARGET, expectedTargetId);

	const inspectForMessage = (ownerId: string, attachmentIds: readonly unknown[], expectedTargetId?: unknown) =>
		inspectForPurpose(ownerId, attachmentIds, 'message', attachmentCountLimit('message'), expectedTargetId);

	const inspectForEmoji = async (ownerId: string, attachmentIds: readonly unknown[], expectedTargetId?: unknown) => {
		if (attachmentIds.length !== 1) return fail(400, 'Choose exactly one custom emoji image');
		const inspected = await inspectForPurpose(ownerId, attachmentIds, 'emoji', 1, expectedTargetId);
		if (!inspected.ok) return inspected;
		const attachment = inspected.attachments[0];
		if (
			!attachment ||
			attachment.mediaKind !== 'image' ||
			attachment.size > MAX_CUSTOM_EMOJI_ATTACHMENT_BYTES ||
			!CUSTOM_EMOJI_ATTACHMENT_CONTENT_TYPES.has(attachment.contentType)
		) {
			return fail(400, 'Custom emojis must be a GIF, PNG, JPEG, or WebP image up to 512 KiB');
		}
		return inspected;
	};

	const beforeCascade = async (root: { shareId: string; ownerId: string }, retainReceipts = false): Promise<AttachmentResult> => {
		try {
			// A custom data-plane shareId can collide with a home post id. Those
			// roots cannot own private Thingtime S3 attachments and must never drive
			// a home-object query or deletion.
			if (dependencies.customMongoActive()) return { ok: true };
			const docs = await dependencies.store.listForTarget(root.ownerId, root.shareId);
			// resolved lazily so deleting a linked-only post never requires S3
			let s3: AttachmentS3 | null = null;
			const getS3 = () => (s3 ??= dependencies.getS3());
			for (const doc of docs) {
				const outcome = await cleanupClaimedDoc(getS3, doc, { kind: 'target', targetId: root.shareId,
					...(retainReceipts && !doc.attachmentLinked && ['post', 'comment'].includes(doc.attachmentPurpose || '') ? { retainCancellation: true as const } : {}) });
				if (outcome.status === 'deferred') {
					throw new AttachmentServiceError(503, 'Attachment deletion is still settling — try again');
				}
				if (outcome.status === 'skipped') {
					const raced = await dependencies.store.getOwned(doc.ownerId, doc.shareId);
					if (raced?.targetId === root.shareId) {
						throw new AttachmentServiceError(409, 'Attachment deletion changed — try again');
					}
				}
			}
			return { ok: true };
		} catch (error) {
			return knownFailure(error) || unavailable('cascade preparation', error);
		}
	};

	return {
		link: (ownerId: string, input: unknown) => linkAttachmentWithDependencies(ownerId, input, dependencies),
		start,
		signParts,
		complete,
		cancel,
		remove,
		download,
		downloadTarget,
		inspectDownload,
		fingerprint,
		describeTransfer,
		copy,
		inspectForPost,
		inspectForUpdate,
		inspectForComment,
		inspectForMessage,
		inspectForEmoji,
		beforeCascade,
		beforeSessionReplacement,
		reapExpired,
		backfillDetectedTypes
	};
};

const service = createAttachmentService();

export const linkAttachment = service.link;
export const startAttachmentUpload = service.start;
export const signAttachmentUploadParts = service.signParts;
export const completeAttachmentUpload = service.complete;
export const cancelAttachmentUpload = service.cancel;
export const deleteAttachment = service.remove;
export const getAttachmentDownload = service.download;
export const getAttachmentDownloadTarget = service.downloadTarget;
export const inspectAttachmentDownload = service.inspectDownload;
export const getAttachmentFingerprint = service.fingerprint;
export const describeAttachmentTransfer = service.describeTransfer;
export const copySharedAttachment = service.copy;
export const inspectReadyAttachmentsForPost = service.inspectForPost;
export const inspectReadyAttachmentsForUpdate = service.inspectForUpdate;
export const inspectReadyAttachmentsForComment = service.inspectForComment;
export const inspectReadyAttachmentsForMessage = service.inspectForMessage;
export const inspectReadyAttachmentForEmoji = service.inspectForEmoji;
export const prepareAttachmentCascadeForThing = service.beforeCascade;
export const prepareUnboundAttachmentCleanupForSessionReplacement = service.beforeSessionReplacement;
export const reapExpiredAttachments = service.reapExpired;
export const backfillAttachmentDetectedTypes = service.backfillDetectedTypes;

export const createReadyAttachmentPostInsertHook =
	(attachmentIds: readonly string[], bind = bindReadyAttachmentsToTarget) =>
	async (doc: { shareId: string; ownerId: string }, session: any) => {
		await bind(doc.ownerId, attachmentIds, doc.shareId, session);
	};

// POST /api/v1/attachments/annotate — owner-authored display metadata on a
// ready attachment (draft or bound). The media's own Thing page and the post
// lightbox render these; binding, audience, and object bytes are untouched.
export const annotateAttachment = async (ownerId: string, input: unknown, options: { unboundPostOnly?: boolean } = {}): Promise<AttachmentResult<{ attachment: AttachmentPublicMetadata; updatedAt: string }>> => {
	try {
		if (isCustomMongoEndpointActive()) {
			return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
		}
		const record = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
		if (Object.keys(record).some((key) => !['id', 'filenamePreview', 'title', 'description', 'expectedUpdatedAt'].includes(key))) {
			return fail(400, 'Invalid attachment annotation request');
		}
		if (record.expectedUpdatedAt !== undefined && (typeof record.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(record.expectedUpdatedAt)))) {
			return fail(400, 'expectedUpdatedAt must be an ISO timestamp');
		}
		const id = normalizeId(record.id);
		if (!id) return fail(400, 'Invalid attachment id');
		const patchField = (value: unknown, label: string): string | null | undefined => {
			if (value === undefined) return undefined;
			if (value === null) return null;
			if (typeof value !== 'string') throw new AttachmentServiceError(400, `Attachment ${label} must be text`);
			return value;
		};
		const title = patchField(record.title, 'title');
		const description = patchField(record.description, 'description');
		const filenamePreview = patchField(record.filenamePreview, 'filename preview');
		if (title === undefined && description === undefined && filenamePreview === undefined) {
			return fail(400, 'Provide a filename preview, title or description to update');
		}
		const doc = await annotateOwnedAttachment(ownerId, id, { filenamePreview, title, description }, { ...options, expectedUpdatedAt: record.expectedUpdatedAt as string | undefined });
		const attachment = toAttachmentPublicMetadata(doc.shareId, doc.crystal);
		if (!attachment) return fail(409, 'Attachment metadata failed validation after update');
		return { ok: true, attachment, updatedAt: doc.updatedAt.toISOString() };
	} catch (error) {
		return knownFailure(error) || unavailable('annotate', error);
	}
};

// POST /api/v1/attachments/link — mint a READY linked-attachment draft from an
// external media URL. It binds, orders, annotates, projects, and deletes like
// any uploaded attachment, but no bytes ever touch Thingtime storage: the
// crystal's url renders straight from the original site (img/video/anchor safe
// sinks; the server never fetches it, so there is no SSRF surface). Duplicate
// URLs are deliberately allowed — each new request is its own attachment thing.
// Unbound mints expire on the same 24h draft TTL as uploads.
async function linkAttachmentWithDependencies(ownerId: string, input: unknown, dependencies: AttachmentServiceDependencies): Promise<AttachmentResult<{ attachment: AttachmentPublicMetadata; updatedAt: string }>> {
	try {
		if (dependencies.customMongoActive()) {
			return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
		}
		const record = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
		if (Object.keys(record).some((key) => !['url', 'purpose', 'mediaKind', 'requestId'].includes(key))) {
			return fail(400, 'Invalid linked media request');
		}
		const requestId = 'requestId' in record ? normalizeId(record.requestId) : undefined;
		if (requestId === null) return fail(400, 'Invalid attachment request id');
		const url = canonicalLinkedAttachmentUrl(record.url);
		if (!url) return fail(400, 'Linked media must be a plain http(s) URL of at most 2048 characters');
		const purpose = record.purpose === undefined ? 'post' : record.purpose;
		if (purpose !== 'post' && purpose !== 'comment') {
			return fail(400, 'Linked media is available on posts and comments');
		}
		const derived = linkedMediaTypeForUrl(url);
		// The declared kind is a render hint the client may DEMOTE (an
		// extensionless URL that failed an image probe becomes a plain file) but
		// never promote: a known file extension cannot claim a visual kind.
		let mediaKind = derived.mediaKind;
		if (record.mediaKind !== undefined) {
			if (!isLinkedAttachmentMediaKind(record.mediaKind)) return fail(400, 'Invalid linked media kind');
			if (record.mediaKind !== 'file' && record.mediaKind !== derived.mediaKind) {
				return fail(400, 'Linked media kind does not match the URL');
			}
			mediaKind = record.mediaKind;
		}
		const crystal: AttachmentCrystal = {
			name: linkedAttachmentNameForUrl(url),
			size: 0,
			contentType: derived.contentType,
			mediaKind,
			url
		};
		const id = requestId ? attachmentIdForRequest(ownerId, requestId) : dependencies.uuid();
		// Domain separation prevents an upload and a link from sharing a request
		// receipt even if their serialized metadata happens to match.
		const requestFingerprint = requestId ? createHash('sha256').update('thingtime-linked-attachment-request-v1\0')
			.update(JSON.stringify({ url, purpose, mediaKind })).digest('hex') : undefined;
		const reply = (doc: AttachmentDoc): AttachmentResult<{ attachment: AttachmentPublicMetadata; updatedAt: string }> => {
			if (doc.ownerId !== ownerId || doc.shareId !== id) return fail(409, 'Attachment request identity changed');
			if (doc.attachmentState === 'cancelled') return fail(409, 'Attachment request was cancelled', { code: 'upload_cancelled', retryable: false });
			if (doc.attachmentState !== 'ready' || !doc.attachmentLinked ||
				(requestFingerprint && doc.attachmentRequestFingerprint !== requestFingerprint))
				return fail(409, 'Attachment request already exists with different metadata or is being deleted', { retryable: false });
			// A replay cannot renew a draft or resurrect an expired request. Bound
			// attachments have no expiry and return their current annotated metadata.
			if ((!doc.targetId && !doc.attachmentExpiresAt) || (doc.attachmentExpiresAt &&
				(!Number.isFinite(doc.attachmentExpiresAt.getTime()) || doc.attachmentExpiresAt.getTime() <= dependencies.now().getTime())))
				return fail(409, 'Linked attachment draft expired; create a new request', { retryable: false });
			const attachment = toAttachmentPublicMetadata(doc.shareId, doc.crystal, doc.moderation);
			if (!attachment) return fail(409, 'Linked media failed validation after creation');
			return { ok: true, attachment, updatedAt: doc.updatedAt.toISOString() };
		};
		if (requestId) {
			const existing = await dependencies.store.getById(id);
			if (existing) return reply(existing);
		}
		try {
			return reply(await dependencies.store.insertLinkedReady({ id, ownerId, crystal, purpose, requestFingerprint,
				expiresAt: new Date(dependencies.now().getTime() + ATTACHMENT_READY_DRAFT_TTL_MS) }));
		} catch (error) {
			// The unique attachment identity and quota charge commit together. A
			// concurrent winner can be replayed, without charging or minting again.
			if (requestId) {
				const raced = await dependencies.store.getById(id);
				if (raced) return reply(raced);
			}
			throw error;
		}
	} catch (error) {
		return knownFailure(error) || unavailable('link', error);
	}
}

// PATCH-time sync: re-stamp the display order of a target's bound attachments
// AND bind any newly uploaded ready drafts an edit appends. The store helper
// verifies target ownership, rejects removals (deletes stay their own
// operation), and claims additions with the same fences create-time binding
// uses — so this can never move an attachment onto a thing the editor does
// not own.
export const syncReadyAttachmentsForTarget = async (
	ownerId: string,
	targetId: unknown,
	attachmentIds: readonly unknown[]
): Promise<AttachmentResult> => {
	try {
		if (isCustomMongoEndpointActive()) {
			return fail(400, 'Private attachments are unavailable with a custom MongoDB endpoint');
		}
		const normalizedTargetId = typeof targetId === 'string' ? targetId.trim() : '';
		if (!normalizedTargetId) return fail(400, 'Thing id is required');
		await syncBoundTargetAttachments(ownerId, normalizedTargetId, attachmentIds);
		return { ok: true };
	} catch (error) {
		return knownFailure(error) || unavailable('attachment update', error);
	}
};

const createReadyAttachmentInsertHook =
	(attachmentIds: readonly string[], bind: typeof bindReadyAttachmentsToTarget) =>
	async (doc: { shareId: string; ownerId: string }, session: any) => {
		await bind(doc.ownerId, attachmentIds, doc.shareId, session);
	};

export const createReadyAttachmentCommentInsertHook = (attachmentIds: readonly string[]) =>
	createReadyAttachmentInsertHook(attachmentIds, bindReadyCommentAttachmentsToTarget);

export const createReadyAttachmentMessageInsertHook = (attachmentIds: readonly string[]) =>
	createReadyAttachmentInsertHook(attachmentIds, bindReadyMessageAttachmentsToTarget);

export const createReadyAttachmentEmojiInsertHook = (attachmentIds: readonly string[]) =>
	createReadyAttachmentInsertHook(attachmentIds, bindReadyEmojiAttachmentToTarget);
