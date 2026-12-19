import { createCanViewHomeAttachmentTarget } from './attachmentAccess';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalAttachmentStorage } from './localAttachmentStorage';

import {
	ATTACHMENT_MIN_PART_BYTES,
  ATTACHMENT_MAX_OBJECT_BYTES,
  ATTACHMENT_MAX_PART_BYTES,
  attachmentPartPlan,
	attachmentExpectedPartBytes,
	attachmentIdForRequest,
	createReadyAttachmentPostInsertHook,
	createAttachmentService as createProductionAttachmentService,
	validateCompletedAttachmentParts
} from './attachments';
import {
    ATTACHMENT_FINALIZATION_LEASE_MS,
	assertUnboundPostAnnotation,
	cancelledAttachmentReceipt,
	attachmentDeleteClaimFence,
	attachmentDeletingRetryAt,
	attachmentDeletingRetryUpdate,
	attachmentMpuSettlementAt,
	attachmentObjectlessPendingDeleteFence,
	AttachmentBindingError,
	AttachmentStoreConflictError,
	expiredAttachmentDraftFilter,
	type AttachmentDoc
} from './attachmentStore';
import type { AttachmentS3 } from './privateS3';
import { StorageMutationError } from '../storage/storageCore';
import { PrivateS3ConfigError } from './config';

const createAttachmentService = (overrides: Parameters<typeof createProductionAttachmentService>[0] = {}) =>
  createProductionAttachmentService({ ownedMediaDraftIds: async () => [], ...overrides, ...(overrides.store ? { store: { getOwned: async () => attachmentDoc(), ...overrides.store } } : {}) });

const checksum = (byte: number) => Buffer.alloc(32, byte).toString('base64');
const now = new Date('2026-08-09T00:00:00.000Z');

const attachmentDoc = (overrides: Partial<AttachmentDoc> = {}): AttachmentDoc => ({
	shareId: 'attachment-1',
	schemaVersion: 2,
	thingtime: ['attachment'],
	crystal: { name: 'launch.bin', size: 10 * 1024 * 1024, contentType: 'application/octet-stream', mediaKind: 'file' },
	extended: null,
	ownerId: 'user-1',
	acl: ['tt:user'],
	tags: [],
	storageClass: 'content',
	storageAccountingVersion: 1,
	sizeBytes: 10 * 1024 * 1024 + 100,
	attachmentEnvelopeVersion: 1,
	attachmentState: 'pending',
	objectSizeBytes: 10 * 1024 * 1024,
	objectKey: 'objects/attachment-1',
	uploadId: 'mpu-1',
	attachmentExpiresAt: new Date(now.getTime() + 60_000),
	createdAt: now,
	updatedAt: now,
	...overrides
});

const noopS3 = (overrides: Partial<AttachmentS3> = {}): AttachmentS3 => ({
    putEmptyObject: async () => ({ versionId: 'version-1' }),
	copyUploadPart: async () => {},
	createMultipartUpload: async () => ({ uploadId: 'mpu-1' }),
	signUploadPart: async ({ partNumber, checksumSha256 }) => ({
		url: `https://s3.example/${partNumber}`,
		expiresAt: now.toISOString(),
		headers: { 'x-amz-checksum-sha256': checksumSha256 }
	}),
	listParts: async () => [],
	completeMultipartUpload: async () => ({ versionId: 'version-1' }),
	headObject: async () => ({
		sizeBytes: 1,
		checksumSha256: checksum(1),
		checksumType: 'COMPOSITE',
		attachmentId: 'attachment-1',
		versionId: 'version-1'
	}),
	detectContentType: async () => undefined,
	markObjectReady: async () => {},
	abortMultipartUpload: async () => {},
	deleteObject: async () => {},
	signDownload: async () => ({ url: 'https://s3.example/download', expiresAt: now.toISOString() }),
	isNoSuchUpload: () => false,
	isNotFound: () => false,
	...overrides
});

test('revocation during exact-version HEAD withholds a delegated completion receipt', async () => {
	const doc = attachmentDoc({ attachmentPurpose: 'file', attachmentState: 'ready', objectVersionId: 'version-1', uploadId: undefined });
	const composite = createHash('sha256').update(Buffer.concat([Buffer.alloc(32, 1), Buffer.alloc(32, 2)])).digest();
	let revoked = false;
	let tags = 0;
	const service = createAttachmentService({
		store: { getOwned: async () => doc, claimFinalizing: async () => ({ doc, acquired: false }) } as any,
		getS3: () => noopS3({
			headObject: async () => {
				revoked = true;
				return { sizeBytes: doc.objectSizeBytes, checksumType: 'COMPOSITE', checksumSha256: composite.toString('base64') + '-2', attachmentId: doc.shareId, versionId: 'version-1' };
			},
			markObjectReady: async () => { tags++; }
		})
	});
	const result = await service.complete(doc.ownerId, { uploadId: doc.shareId }, {
		expiresAt: new Date(now.getTime() + 60_000),
		expectedFingerprint: { algorithm: 'sha256-parts-v1', ...attachmentPartPlan(doc.objectSizeBytes), sha256: composite.toString('hex') },
		check: async () => revoked ? { ok: false, status: 410, error: 'Revoked while awaiting storage' } : null
	});
	assert.equal(result.ok, false);
	if (!result.ok) assert.equal(result.status, 410);
	assert.equal(tags, 0);
});

test('excluded export bytes skip storage without bypassing live authorization', async () => {
	let doc = attachmentDoc({ attachmentState: 'ready', targetId: 'post', objectVersionId: undefined });
	let storageReads = 0;
	const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now,
		customMongoActive: () => false, canViewTarget: async () => false, canViewSharedTarget: async () => false,
		getS3: () => { storageReads++; throw new Error('Storage unavailable'); } });
	assert.deepEqual(await service.describeTransfer({ id: doc.ownerId }, doc.shareId, { includeFiles: false }), { ok: true, excluded: true });
	assert.equal(storageReads, 0);
	assert.equal((await service.describeTransfer({ id: 'stranger' }, doc.shareId, { includeFiles: false })).ok, false);
	assert.equal((await service.describeTransfer({ id: doc.ownerId, sharedRoot: 'wrong-root' }, doc.shareId, { includeFiles: false })).ok, false);
	assert.equal((await service.describeTransfer({ id: doc.ownerId }, doc.shareId)).ok, false);
	assert.equal(storageReads, 1);
	doc = { ...doc, moderation: { status: 'blocked' } } as AttachmentDoc;
	assert.equal((await service.describeTransfer({ id: doc.ownerId }, doc.shareId, { includeFiles: false })).ok, false);
});

test('import annotation fence refuses already-bound, expired and non-post drafts', () => {
	const fresh = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'post' });
	assert.doesNotThrow(() => assertUnboundPostAnnotation(fresh, now));
	for (const patch of [{ targetId: 'existing-gallery' }, { attachmentPurpose: 'message' }, { attachmentProfileSlot: 'avatar' }, { attachmentExpiresAt: new Date(0) }, { attachmentExpiresAt: new Date(NaN) }, { attachmentExpiresAt: undefined }]) {
		assert.throws(() => assertUnboundPostAnnotation({ ...fresh, ...patch } as AttachmentDoc, now), /fresh unbound/);
	}
});

for (const purpose of ['recording', 'file'] as const) test(`${purpose}: durable recording export and download work without a draft expiry, for the owner only`, async () => {
	const saved = attachmentDoc({ attachmentPurpose: purpose, attachmentState: 'ready', attachmentExpiresAt: undefined, objectVersionId: 'version-1' });
	let doc = saved;
	let signs = 0;
	let custom = false;
	const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now,
		customMongoActive: () => custom, canViewSharedTarget: async () => false,
		getS3: () => noopS3({ signDownload: async () => { signs++; return { url: 'https://s3.example/recording', expiresAt: now.toISOString() }; } }) });
	assert.equal((await service.describeTransfer({ id: saved.ownerId }, saved.shareId)).ok, true);
	assert.equal((await service.download({ id: saved.ownerId }, saved.shareId, true)).ok, true);
	assert.equal(signs, 1);
	for (const viewer of [null, { id: 'stranger' }, { id: 'admin', isAdmin: true }, { id: saved.ownerId, sharedRoot: 'unrelated-page' }]) {
		assert.equal((await service.describeTransfer(viewer, saved.shareId)).ok, false);
		assert.equal((await service.download(viewer, saved.shareId, true)).ok, false);
	}
	for (const patch of [
		{ attachmentPurpose: 'post' }, { attachmentImportDraft: true }, { attachmentLinked: true },
		{ attachmentProfileSlot: 'avatar' }, { attachmentExpiresAt: new Date(0) },
		{ attachmentExpiresAt: new Date(NaN) }, { attachmentState: 'pending' },
		{ moderation: { status: 'blocked' } }
	]) {
		doc = { ...saved, ...patch } as AttachmentDoc;
		assert.equal((await service.describeTransfer({ id: saved.ownerId }, saved.shareId)).ok, false);
	}
	doc = saved; custom = true;
	assert.equal((await service.download({ id: saved.ownerId }, saved.shareId, true)).ok, false);
	assert.equal(signs, 1);
});

test('portable linked metadata refuses flagged sources even for administrators and never signs a redirect', async () => {
	let doc = attachmentDoc({ attachmentLinked: true, attachmentState: 'ready', attachmentPurpose: 'post', targetId: 'page', objectSizeBytes: 0,
		crystal: { name: 'a.png', size: 0, contentType: 'image/png', mediaKind: 'image', url: 'https://example.com/a.png' } });
	let allowed = true;
	const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now,
		customMongoActive: () => false, canViewSharedTarget: async () => allowed,
		getS3: () => { throw new Error('Links must not access S3'); } });
	const viewer = { id: 'user-1', isAdmin: true, sharedRoot: 'page' };
	assert.equal((await service.describeTransfer(viewer, doc.shareId)).ok, true);
	assert.equal((await service.download(viewer, doc.shareId, false)).ok, false);
	for (const status of ['blocked', 'pending', 'nsfw'] as const) {
		doc = { ...doc, moderation: { status } };
		assert.equal((await service.describeTransfer(viewer, doc.shareId)).ok, false);
	}
	doc = { ...doc, moderation: undefined }; allowed = false;
	assert.equal((await service.describeTransfer(viewer, doc.shareId)).ok, false);
});

test('shared media downloads reauthorize without bypassing readiness, moderation or home-storage fences', async () => {
	let doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'post', targetId: 'private-post', objectVersionId: 'version-1' });
	let rootAllowed = true;
	let customMongo = false;
	let rootChecks = 0;
	let signs = 0;
	const viewer = { id: '', sharedRoot: 'shared-page', linkKeys: new Set(['fixture-key']) };
	const service = createAttachmentService({
		store: { getById: async () => doc } as any,
		now: () => now,
		customMongoActive: () => customMongo,
		canViewTarget: async () => { throw Error('shared requests must authorize their root'); },
		canViewSharedTarget: async (actual, attachment, root) => {
			rootChecks += 1;
			assert.equal(actual, viewer);
			assert.equal(root, 'shared-page');
			assert.equal(attachment.ownerId, 'user-1');
			return rootAllowed;
		},
		getS3: () => noopS3({ signDownload: async () => { signs += 1; return { url: 'https://s3.example/download', expiresAt: now.toISOString() }; } })
	});
	assert.equal((await service.download(viewer, doc.shareId, false)).ok, true);
	assert.equal((await service.download(viewer, doc.shareId, false)).ok, true);
	assert.equal(rootChecks, 2);
	rootAllowed = false;
	assert.equal((await service.download(viewer, doc.shareId, false)).ok, false);
	assert.equal(signs, 2, 'Revocation must prevent signing another URL');
	rootAllowed = true;
	for (const status of ['blocked', 'pending'] as const) {
		doc = { ...doc, moderation: { status } };
		assert.equal((await service.download(viewer, doc.shareId, false)).ok, false);
	}
	doc = { ...doc, moderation: undefined, attachmentState: 'pending' };
	assert.equal((await service.download(viewer, doc.shareId, false)).ok, false);
	doc = { ...doc, attachmentState: 'ready' };
	customMongo = true;
	assert.equal((await service.download(viewer, doc.shareId, false)).ok, false);
	assert.equal(rootChecks, 3, 'Storage and moderation failures do not reach the root grant');
	assert.equal(signs, 2);
});

test('file copies use the download authorization fences before reserving or copying bytes', async () => {
	let doc: AttachmentDoc | null = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'post', targetId: 'page', objectVersionId: 'version-1' });
	const original = doc;
	let allowed = true;
	let customMongo = false;
	let reservations = 0;
	let copies = 0;
	const service = createAttachmentService({
		canCopyFiles: async () => true,
		store: { getById: async () => doc, reservePending: async () => { reservations++; throw Error('must not reserve'); } } as any,
		now: () => now, customMongoActive: () => customMongo,
		canViewSharedTarget: async () => allowed,
		getS3: () => noopS3({ copyUploadPart: async () => { copies++; } })
	});
	const denied = async () => {
		const result = await service.copy({ id: 'visitor', sharedRoot: 'page', linkKeys: new Set(['test-key']) }, 'attachment-1');
		assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 404);
	};
	for (const patch of [
		{ attachmentState: 'pending' }, { moderation: { status: 'blocked' } }, { moderation: { status: 'pending' } },
		{ targetId: undefined, attachmentExpiresAt: new Date(0) }, { attachmentLinked: true },
		{ objectVersionId: 'null' }, { attachmentPurpose: 'message' }
	] as Partial<AttachmentDoc>[]) { doc = { ...original, ...patch }; await denied(); }
	doc = original; allowed = false; await denied();
	allowed = true; customMongo = true; await denied();
	customMongo = false; doc = null; await denied();
	assert.equal(reservations, 0); assert.equal(copies, 0);
});

test('start reserves billed pending metadata before creating the S3 MPU', async () => {
	const events: string[] = [];
	let reserved: any;
	const store: any = {
		listExpiredOwned: async () => [],
		reservePending: async (input: any) => {
			events.push('reserve');
			reserved = input;
			return attachmentDoc({ uploadId: undefined, attachmentExpiresAt: input.expiresAt });
		},
		setUploadId: async (_ownerId: string, _id: string, uploadId: string) => {
			events.push('persist-upload-id');
			return attachmentDoc({ uploadId, attachmentExpiresAt: reserved.expiresAt });
		}
	};
	const s3 = noopS3({
		createMultipartUpload: async () => {
			events.push('create-mpu');
			return { uploadId: 'mpu-1' };
		}
	});
	const service = createAttachmentService({
		store,
		getS3: () => s3,
		now: () => now,
		uuid: () => 'attachment-1',
		customMongoActive: () => false
	});

	const result = await service.start('user-1', {
		filename: 'launch.svg',
		contentType: 'image/svg+xml',
		sizeBytes: 10 * 1024 * 1024
	});
	assert.equal(result.ok, true);
	assert.deepEqual(events, ['reserve', 'create-mpu', 'persist-upload-id']);
	assert.equal(reserved.objectKey, 'objects/attachment-1');
	assert.deepEqual(reserved.crystal, {
		name: 'launch.svg',
		size: 10 * 1024 * 1024,
		contentType: 'application/octet-stream',
		mediaKind: 'file'
	});
	if (result.ok) {
		assert.deepEqual(result.upload, {
			id: 'attachment-1',
			partSizeBytes: ATTACHMENT_MIN_PART_BYTES,
			partCount: 2,
			expiresAt: '2026-08-10T00:00:00.000Z'
		});
	}
});

test('image-only starts reject zero bytes before reserving quota or creating an MPU', async () => {
	let touched = false;
	const service = createAttachmentService({
		store: {
			reservePending: async () => {
				touched = true;
				return attachmentDoc();
			}
		} as any,
		getS3: () => {
			touched = true;
			return noopS3();
		}
	});
	assert.deepEqual(
		await service.start('user-1', {
			filename: 'empty.bin',
      purpose: 'profile-avatar',
			contentType: 'application/octet-stream',
			sizeBytes: 0
		}),
		{
			ok: false,
			status: 400,
			error: 'Attachment size must be between 1 byte and the S3 multipart ceiling of 53687091200000 bytes (10000 parts of at most 5 GiB)'
		}
	);
	assert.equal(touched, false);
});

test('start preserves safe quota and storage-configuration failure codes', async () => {
	let createdMpu = false;
	const quota = createAttachmentService({
		store: {
			listExpiredOwned: async () => [],
			getById: async () => null,
			reservePending: async () => {
				throw new StorageMutationError(507, 'quota_exceeded', 'Private account byte counts');
			}
		} as any,
		getS3: () =>
			noopS3({
				createMultipartUpload: async () => {
					createdMpu = true;
					return { uploadId: 'mpu-never' };
				}
			}),
		now: () => now,
		uuid: () => 'quota-attachment',
		customMongoActive: () => false
	});
	assert.deepEqual(
		await quota.start('user-1', {
			filename: 'too-large-for-tier.bin',
			contentType: 'application/octet-stream',
			sizeBytes: 1024
		}),
		{
			ok: false,
			status: 507,
			error: 'Private account byte counts',
			code: 'quota_exceeded',
			retryable: false
		}
	);
	assert.equal(createdMpu, false);

	const unconfigured = createAttachmentService({
		store: {} as any,
		getS3: () => {
			throw new PrivateS3ConfigError();
		},
		customMongoActive: () => false
	});
	assert.deepEqual(
		await unconfigured.start('user-1', {
			filename: 'photo.jpg',
			contentType: 'image/jpeg',
			sizeBytes: 1024
		}),
		{
			ok: false,
			status: 503,
			error: 'Private attachment storage is not configured',
			code: 'storage_unconfigured',
			retryable: false
		}
	);
});

test('profile upload purpose is home-pinned, fingerprinted, raster-only, and bounded before reservation', async () => {
	const stored = new Map<string, AttachmentDoc>();
	const reservations: any[] = [];
	let creates = 0;
	const store: any = {
		listExpiredOwned: async () => [],
		getById: async (id: string) => stored.get(id) || null,
		reservePending: async (input: any) => {
			reservations.push(input);
			const doc = attachmentDoc({
				shareId: input.id,
				ownerId: input.ownerId,
				crystal: input.crystal,
				objectSizeBytes: input.crystal.size,
				objectKey: input.objectKey,
				attachmentRequestFingerprint: input.requestFingerprint,
				attachmentPurpose: input.purpose,
				attachmentProfileSlot: input.profileSlot,
				attachmentExpiresAt: input.expiresAt,
				uploadId: undefined
			});
			stored.set(input.id, doc);
			return doc;
		},
		setUploadId: async (_ownerId: string, id: string, uploadId: string) => {
			const doc = { ...stored.get(id)!, uploadId };
			stored.set(id, doc);
			return doc;
		}
	};
	const service = createAttachmentService({
		store,
		getS3: () =>
			noopS3({
				createMultipartUpload: async () => {
					creates += 1;
					return { uploadId: `mpu-${creates}` };
				}
			}),
		now: () => now,
		customMongoActive: () => true
	});
	const sizeBytes = Math.floor(31.6 * 1024 * 1024);
	const started = await service.start('user-1', {
		requestId: 'profile-avatar-request',
		purpose: 'profile-avatar',
		filename: 'avatar.jpg',
		contentType: 'image/jpeg',
		sizeBytes
	});
	assert.equal(started.ok, true);
	if (started.ok) {
		assert.equal(started.upload.partCount, 4);
		assert.equal(started.upload.partSizeBytes, ATTACHMENT_MIN_PART_BYTES);
	}
	assert.equal(reservations[0].purpose, 'profile');
	assert.equal(reservations[0].profileSlot, 'avatar');
	assert.equal(reservations[0].crystal.contentType, 'application/octet-stream');

	assert.deepEqual(
		await service.start('user-1', {
			requestId: 'profile-avatar-request',
			purpose: 'profile-banner',
			filename: 'avatar.jpg',
			contentType: 'image/jpeg',
			sizeBytes
		}),
		{ ok: false, status: 409, error: 'Attachment request id is already in use' }
	);
	for (const [contentType, size] of [
		['image/svg+xml', 1024],
		['video/mp4', 1024],
		['image/jpeg', 64 * 1024 * 1024 + 1]
	] as const) {
		const rejected = await service.start('user-1', {
			requestId: `${contentType}-${size}`.replace(/[^A-Za-z0-9._:-]/g, '-'),
			purpose: 'profile-avatar',
			filename: 'profile.bin',
			contentType,
			sizeBytes: size
		});
		assert.equal(rejected.ok, false);
		if (!rejected.ok) assert.equal(rejected.status, 400);
	}
	assert.equal(reservations.length, 1);
	assert.equal(creates, 1);
});

test('stable requestId makes reservation and MPU creation idempotent while rejecting metadata or owner collisions', async () => {
	const stored = new Map<string, AttachmentDoc>();
	let reserves = 0;
	let creates = 0;
	const store: any = {
		listExpiredOwned: async () => [],
		getById: async (id: string) => stored.get(id) || null,
		reservePending: async (input: any) => {
			reserves += 1;
			const doc = attachmentDoc({
				shareId: input.id,
				ownerId: input.ownerId,
				crystal: input.crystal,
				objectSizeBytes: input.crystal.size,
				objectKey: input.objectKey,
				attachmentRequestFingerprint: input.requestFingerprint,
				attachmentExpiresAt: input.expiresAt,
				uploadId: undefined
			});
			stored.set(input.id, doc);
			return doc;
		},
		setUploadId: async (_ownerId: string, id: string, uploadId: string) => {
			const doc = { ...stored.get(id)!, uploadId };
			stored.set(id, doc);
			return doc;
		}
	};
	const service = createAttachmentService({
		store,
		getS3: () =>
			noopS3({
				createMultipartUpload: async () => {
					creates += 1;
					return { uploadId: 'mpu-1' };
				}
			}),
		now: () => now,
		customMongoActive: () => false
	});
	const request = {
		requestId: 'stable-client-uuid',
		filename: 'launch.bin',
		contentType: 'application/octet-stream',
		sizeBytes: 10 * 1024 * 1024
	};

	const first = await service.start('user-1', request);
	const retried = await service.start('user-1', request);
	assert.deepEqual(retried, first);
	assert.equal(reserves, 1);
	assert.equal(creates, 1);

	assert.deepEqual(await service.start('user-1', { ...request, filename: 'other.bin' }), {
		ok: false,
		status: 409,
		error: 'Attachment request id is already in use'
	});
	const otherOwner = await service.start('user-2', request);
	assert.equal(otherOwner.ok, true);
	if (first.ok && otherOwner.ok) assert.notEqual(first.upload.id, otherOwner.upload.id);
	assert.equal(reserves, 2);
	assert.equal(creates, 2);
});

test('Live Photo upload metadata is purpose-bound, validated and fenced on retry', async () => {
 const stored = new Map<string, AttachmentDoc>();
 const store: any = {
  listExpiredOwned: async () => [], getById: async (id: string) => stored.get(id) || null,
  reservePending: async (input: any) => {
   const doc = attachmentDoc({ shareId: input.id, ownerId: input.ownerId, crystal: input.crystal,
    objectSizeBytes: input.crystal.size, objectKey: input.objectKey,
    attachmentRequestFingerprint: input.requestFingerprint, attachmentExpiresAt: input.expiresAt });
   stored.set(input.id, doc); return doc;
  },
  setUploadId: async (_ownerId: string, id: string, uploadId: string) => {
   const doc = { ...stored.get(id)!, uploadId }; stored.set(id, doc); return doc;
  }
 };
 const service = createAttachmentService({ store, getS3: () => noopS3(), now: () => now, customMongoActive: () => false });
 const livePhoto = { pairId: '166b6596-37e9-4f51-b589-cf90c912d54d', role: 'photo' };
 const request = { requestId: 'pair-request', filename: 'still.jpeg', contentType: 'image/jpeg', sizeBytes: 42, livePhoto };
 const first = await service.start('user-1', request);
 assert.equal(first.ok, true);
 assert.deepEqual(await service.start('user-1', request), first);
 const saved = stored.get(attachmentIdForRequest('user-1', request.requestId));
 assert.deepEqual(saved?.crystal.livePhoto, livePhoto);
 assert.deepEqual(await service.start('user-1', { ...request, livePhoto: { ...livePhoto, role: 'motion' } }),
  { ok: false, status: 400, error: 'Live Photo pairing requires supported image and motion uploads' });
 const changedPair = await service.start('user-1', { ...request, livePhoto: { ...livePhoto, pairId: '266b6596-37e9-4f51-b589-cf90c912d54d' } });
 assert.equal(changedPair.ok, false);
 if (!changedPair.ok) assert.equal(changedPair.status, 409);
 for (const invalid of [
  { ...request, purpose: 'profile' }, { ...request, contentType: 'text/html' }, { ...request, contentType: 'image/heic' },
  { ...request, livePhoto: { pairId: 'bad', role: 'photo' } }
 ]) {
  const result = await service.start('user-1', invalid);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 400);
 }
 const savedFile = await service.start('user-1', { ...request, purpose: 'file', requestId: 'pair-file-request' });
 assert.equal(savedFile.ok, true);
 assert.deepEqual(stored.get(attachmentIdForRequest('user-1', 'pair-file-request'))?.crystal.livePhoto, livePhoto);
});

test('concurrent stable start aborts its redundant MPU and returns the persisted winner plan', async () => {
	const reserved = attachmentDoc({
		shareId: 'stable-race-id',
		uploadId: undefined,
		attachmentRequestFingerprint: 'a'.repeat(64)
	});
	let fingerprint = '';
	const aborted: string[] = [];
	const service = createAttachmentService({
		store: {
			listExpiredOwned: async () => [],
			getById: async () => null,
			reservePending: async (input: any) => {
				fingerprint = input.requestFingerprint;
				return {
					...reserved,
					shareId: input.id,
					objectKey: input.objectKey,
					attachmentRequestFingerprint: input.requestFingerprint,
					attachmentExpiresAt: input.expiresAt
				};
			},
			setUploadId: async () => ({
				...reserved,
				shareId: attachmentIdForRequest('user-1', 'stable-race-id'),
				objectKey: `objects/${attachmentIdForRequest('user-1', 'stable-race-id')}`,
				attachmentRequestFingerprint: fingerprint,
				uploadId: 'mpu-winner'
			})
		} as any,
		getS3: () =>
			noopS3({
				createMultipartUpload: async () => ({ uploadId: 'mpu-redundant' }),
				abortMultipartUpload: async ({ uploadId }) => {
					aborted.push(uploadId);
				}
			}),
		now: () => now,
		customMongoActive: () => false
	});

	const result = await service.start('user-1', {
		requestId: 'stable-race-id',
		filename: 'launch.bin',
		contentType: 'application/octet-stream',
		sizeBytes: 10 * 1024 * 1024
	});
	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.upload.id, attachmentIdForRequest('user-1', 'stable-race-id'));
	assert.deepEqual(aborted, ['mpu-redundant']);
});

test('ambiguous setUploadId success never aborts the canonical persisted MPU', async () => {
	let persisted: AttachmentDoc | null = null;
	const aborted: string[] = [];
	const service = createAttachmentService({
		store: {
			listExpiredOwned: async () => [],
			getById: async () => null,
			reservePending: async (input: any) => {
				persisted = attachmentDoc({
					shareId: input.id,
					ownerId: input.ownerId,
					crystal: input.crystal,
					objectSizeBytes: input.crystal.size,
					objectKey: input.objectKey,
					attachmentRequestFingerprint: input.requestFingerprint,
					attachmentExpiresAt: input.expiresAt,
					uploadId: undefined
				});
				return persisted;
			},
			setUploadId: async (_owner: string, _id: string, uploadId: string) => {
				persisted = { ...persisted!, uploadId };
				throw new Error('response lost after commit');
			},
			getOwned: async () => persisted
		} as any,
		getS3: () =>
			noopS3({
				createMultipartUpload: async () => ({ uploadId: 'mpu-canonical' }),
				abortMultipartUpload: async ({ uploadId }) => {
					aborted.push(uploadId);
				}
			}),
		now: () => now,
		customMongoActive: () => false
	});

	const result = await service.start('user-1', {
		requestId: 'ambiguous-commit',
		filename: 'launch.bin',
		contentType: 'application/octet-stream',
		sizeBytes: 10 * 1024 * 1024
	});
	assert.equal(result.ok, true);
	assert.deepEqual(aborted, []);
	assert.equal(persisted?.uploadId, 'mpu-canonical');
});

test('a duplicate start cannot initialize or clean up a fresh shared reservation', async () => {
	let raced: AttachmentDoc | null = null;
	let creates = 0;
	let cleanupClaims = 0;
	const service = createAttachmentService({
		store: {
			listExpiredOwned: async () => [],
			getById: async () => raced,
			reservePending: async (input: any) => {
				raced = attachmentDoc({
					shareId: input.id,
					ownerId: input.ownerId,
					objectKey: input.objectKey,
					objectSizeBytes: input.crystal.size,
					crystal: input.crystal,
					uploadId: undefined,
					attachmentRequestFingerprint: input.requestFingerprint,
					attachmentExpiresAt: input.expiresAt,
					updatedAt: now
				});
				throw Object.assign(new Error('duplicate'), { code: 11000 });
			},
			claimUploadInitialization: async () => null,
			claimObjectlessPendingDeleting: async () => {
				cleanupClaims += 1;
				return null;
			}
		} as any,
		getS3: () =>
			noopS3({
				createMultipartUpload: async () => {
					creates += 1;
					throw new Error('duplicate caller must not create');
				}
			}),
		now: () => now,
		customMongoActive: () => false
	});

	assert.deepEqual(
		await service.start('user-1', {
			requestId: 'same-request',
			filename: 'launch.bin',
			contentType: 'application/octet-stream',
			sizeBytes: 10 * 1024 * 1024
		}),
		{
			ok: false,
			status: 409,
			error: 'Attachment upload is still initializing — try again',
			code: 'upload_initializing',
			retryable: true
		}
	);
	assert.equal(creates, 0);
	assert.equal(cleanupClaims, 0);
});

test('completion trusts S3 list/head data, detects magic bytes, and returns canonical metadata only', async () => {
	const pending = attachmentDoc();
	let readyInput: any;
	let claimedLease = '';
	let tagged = false;
	const ready = attachmentDoc({
		attachmentState: 'ready',
		crystal: { name: 'launch.bin', size: pending.objectSizeBytes, contentType: 'image/png', mediaKind: 'image' },
		objectVersionId: 'version-1',
		uploadId: undefined
	});
	const store: any = {
		claimFinalizing: async (_ownerId: string, _id: string, leaseId: string) => {
			claimedLease = leaseId;
			return {
				doc: { ...pending, attachmentState: 'finalizing', attachmentFinalizationLeaseId: leaseId },
				acquired: true
			};
		},
		renewFinalizing: async (_ownerId: string, _id: string, leaseId: string) =>
			leaseId === claimedLease ? { ...pending, attachmentState: 'finalizing', attachmentFinalizationLeaseId: leaseId } : null,
		markReady: async (_ownerId: string, _id: string, crystal: any, objectVersionId: string, expiresAt: Date, leaseId: string) => {
			readyInput = { crystal, objectVersionId, expiresAt, leaseId };
			return ready;
		}
	};
	const s3 = noopS3({
		listParts: async () => [
			{ partNumber: 1, etag: 'etag-1', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) },
			{ partNumber: 2, etag: 'etag-2', sizeBytes: 2 * 1024 * 1024, checksumSha256: checksum(2) }
		],
		headObject: async () => ({
			sizeBytes: pending.objectSizeBytes,
			checksumSha256: `${checksum(3)}-2`,
			checksumType: 'COMPOSITE',
			attachmentId: pending.shareId,
			versionId: 'version-1'
		}),
		detectContentType: async () => 'image/png',
		markObjectReady: async () => {
			tagged = true;
		}
	});
	const service = createAttachmentService({ store, getS3: () => s3, now: () => now });
	const result = await service.complete('user-1', { uploadId: 'attachment-1' });
	assert.equal(result.ok, true);
	assert.deepEqual(readyInput.crystal, {
		name: 'launch.bin',
		size: 10 * 1024 * 1024,
		contentType: 'image/png',
		mediaKind: 'image'
	});
	assert.equal(readyInput.expiresAt.toISOString(), '2026-08-10T00:00:00.000Z');
	assert.equal(readyInput.objectVersionId, 'version-1');
	assert.equal(readyInput.leaseId, claimedLease);
	assert.equal(tagged, true);
	if (result.ok) {
		assert.deepEqual(result.attachment, {
			id: 'attachment-1',
			name: 'launch.bin',
			size: 10 * 1024 * 1024,
			contentType: 'image/png',
			mediaKind: 'image'
		});
	}
});

test('completion publishes browser-playable containers inline and preserves sniffed types on opaque downloads', async () => {
	const cases = [
		{ sniffed: 'video/quicktime', expected: { contentType: 'video/quicktime', mediaKind: 'video' } },
		{ sniffed: 'video/x-matroska', expected: { contentType: 'video/x-matroska', mediaKind: 'video' } },
		{ sniffed: 'audio/x-m4a', expected: { contentType: 'audio/x-m4a', mediaKind: 'audio' } },
		{ sniffed: 'audio/flac', expected: { contentType: 'audio/flac', mediaKind: 'audio' } },
		{
			sniffed: 'video/x-msvideo',
			expected: { contentType: 'application/octet-stream', mediaKind: 'file', detectedContentType: 'video/x-msvideo' }
		}
	] as const;
	for (const { sniffed, expected } of cases) {
		const pending = attachmentDoc();
		let readyCrystal: any;
		let claimedLease = '';
		const store: any = {
			claimFinalizing: async (_ownerId: string, _id: string, leaseId: string) => {
				claimedLease = leaseId;
				return {
					doc: { ...pending, attachmentState: 'finalizing', attachmentFinalizationLeaseId: leaseId },
					acquired: true
				};
			},
			renewFinalizing: async (_ownerId: string, _id: string, leaseId: string) =>
				leaseId === claimedLease ? { ...pending, attachmentState: 'finalizing', attachmentFinalizationLeaseId: leaseId } : null,
			markReady: async (_ownerId: string, _id: string, crystal: any, objectVersionId: string) => {
				readyCrystal = crystal;
				return attachmentDoc({ attachmentState: 'ready', crystal, objectVersionId, uploadId: undefined });
			}
		};
		const s3 = noopS3({
			listParts: async () => [
				{ partNumber: 1, etag: 'etag-1', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) },
				{ partNumber: 2, etag: 'etag-2', sizeBytes: 2 * 1024 * 1024, checksumSha256: checksum(2) }
			],
			headObject: async () => ({
				sizeBytes: pending.objectSizeBytes,
				checksumSha256: `${checksum(3)}-2`,
				checksumType: 'COMPOSITE',
				attachmentId: pending.shareId,
				versionId: 'version-1'
			}),
			detectContentType: async () => sniffed,
			markObjectReady: async () => {}
		});
		const service = createAttachmentService({ store, getS3: () => s3, now: () => now });
		const result = await service.complete('user-1', { uploadId: 'attachment-1' });
		assert.equal(result.ok, true, sniffed);
		assert.deepEqual(readyCrystal, { name: 'launch.bin', size: 10 * 1024 * 1024, ...expected }, sniffed);
		if (result.ok) {
			assert.deepEqual(result.attachment, { id: 'attachment-1', name: 'launch.bin', size: 10 * 1024 * 1024, ...expected }, sniffed);
		}
	}
});

test('completed part verification rejects gaps, wrong sizes, and malformed checksums', () => {
	assert.deepEqual(
		validateCompletedAttachmentParts(10 * 1024 * 1024, [
			{ partNumber: 1, etag: 'one', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) },
			{ partNumber: 2, etag: 'two', sizeBytes: 2 * 1024 * 1024, checksumSha256: checksum(2) }
		]).ok,
		true
	);
	assert.deepEqual(
		validateCompletedAttachmentParts(10 * 1024 * 1024, [{ partNumber: 1, etag: 'one', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) }]),
		{ ok: false, status: 409, error: 'Upload parts are incomplete' }
	);
	assert.equal(
		validateCompletedAttachmentParts(10 * 1024 * 1024, [
			{ partNumber: 1, etag: 'one', sizeBytes: 8 * 1024 * 1024, checksumSha256: 'not-a-checksum' },
			{ partNumber: 2, etag: 'two', sizeBytes: 2 * 1024 * 1024, checksumSha256: checksum(2) }
		]).ok,
		false
	);
	assert.equal(attachmentExpectedPartBytes(10 * 1024 * 1024, 1), 8 * 1024 * 1024);
	assert.equal(attachmentExpectedPartBytes(10 * 1024 * 1024, 2), 2 * 1024 * 1024);
	assert.throws(() => attachmentExpectedPartBytes(10 * 1024 * 1024, 3), /Invalid upload part number/);
});

test('incomplete completion atomically reverts finalizing to pending and returns a retryable authored code', async () => {
	const finalizing = attachmentDoc({ attachmentState: 'finalizing' });
	let revertedWith = '';
	let completed = false;
	const service = createAttachmentService({
		store: {
			claimFinalizing: async (_owner: string, _id: string, leaseId: string) => ({
				doc: { ...finalizing, attachmentFinalizationLeaseId: leaseId },
				acquired: true
			}),
			renewFinalizing: async (_owner: string, _id: string, leaseId: string) => ({
				...finalizing,
				attachmentFinalizationLeaseId: leaseId
			}),
			revertFinalizing: async (_owner: string, _id: string, leaseId: string) => {
				revertedWith = leaseId;
				return { ...finalizing, attachmentState: 'pending' };
			}
		} as any,
		getS3: () =>
			noopS3({
				listParts: async () => [{ partNumber: 1, etag: 'one', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) }],
				completeMultipartUpload: async () => {
					completed = true;
					return { versionId: 'version-1' };
				}
			})
	});

	assert.deepEqual(await service.complete('user-1', { uploadId: finalizing.shareId }), {
		ok: false,
		status: 409,
		error: 'Upload parts are incomplete',
		code: 'upload_parts_retryable',
		retryable: true
	});
	assert.match(revertedWith, /^[0-9a-f-]{36}$/);
	assert.equal(completed, false);
});

test('a concurrent completion observer cannot revert or execute the active finalization lease', async () => {
	const finalizing = attachmentDoc({ attachmentState: 'finalizing' });
	let listed = false;
	let reverted = false;
	const service = createAttachmentService({
		store: {
			claimFinalizing: async () => ({ doc: finalizing, acquired: false }),
			revertFinalizing: async () => {
				reverted = true;
				return null;
			}
		} as any,
		getS3: () =>
			noopS3({
				listParts: async () => {
					listed = true;
					return [];
				}
			})
	});

	assert.deepEqual(await service.complete('user-1', { uploadId: finalizing.shareId }), {
		ok: false,
		status: 409,
		error: 'Attachment finalization is in progress — try again',
		code: 'finalization_in_progress',
		retryable: true
	});
	assert.equal(listed, false);
	assert.equal(reverted, false);
});

test('a stale finalizer that loses its lease after Complete cannot publish or delete the takeover version', async () => {
	const pending = attachmentDoc();
	let renewals = 0;
	let markedReady = false;
	let reverted = false;
	const deletedVersions: string[] = [];
	const service = createAttachmentService({
		uuid: () => 'lease-old',
		store: {
			claimFinalizing: async (_owner: string, _id: string, leaseId: string) => ({
				doc: {
					...pending,
					attachmentState: 'finalizing',
					attachmentFinalizationLeaseId: leaseId
				},
				acquired: true
			}),
			renewFinalizing: async () => {
				renewals += 1;
				return renewals === 1
					? attachmentDoc({
							attachmentState: 'finalizing',
							attachmentFinalizationLeaseId: 'lease-old'
					  })
					: null;
			},
			getOwned: async () =>
				attachmentDoc({
					attachmentState: 'finalizing',
					attachmentFinalizationLeaseId: 'lease-new',
					updatedAt: new Date(now.getTime() + 16 * 60 * 1000)
				}),
			markReady: async () => {
				markedReady = true;
				throw new Error('stale lease reached markReady');
			},
			revertFinalizing: async () => {
				reverted = true;
				return null;
			}
		} as any,
		getS3: () =>
			noopS3({
				listParts: async () => [
					{ partNumber: 1, etag: 'one', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) },
					{ partNumber: 2, etag: 'two', sizeBytes: 2 * 1024 * 1024, checksumSha256: checksum(2) }
				],
				completeMultipartUpload: async () => ({ versionId: 'version-takeover' }),
				deleteObject: async ({ versionId }) => {
					deletedVersions.push(versionId);
				}
			})
	});

	assert.deepEqual(await service.complete('user-1', { uploadId: pending.shareId }), {
		ok: false,
		status: 409,
		error: 'Attachment finalization is in progress — try again',
		code: 'finalization_in_progress',
		retryable: true
	});
	assert.equal(renewals, 2);
	assert.equal(markedReady, false);
	assert.equal(reverted, false);
	assert.deepEqual(deletedVersions, []);
});

test('NoSuchUpload followed by HEAD 404 stays finalizing because an older fenced Complete may still settle', async () => {
	const finalizing = attachmentDoc({
		attachmentState: 'finalizing',
		attachmentFinalizationLeaseId: 'lease-new'
	});
	let reverted = false;
	const noSuchUpload = new Error('NoSuchUpload');
	const notFound = new Error('NotFound');
	const service = createAttachmentService({
		uuid: () => 'lease-new',
		store: {
			claimFinalizing: async () => ({ doc: finalizing, acquired: true }),
			renewFinalizing: async () => finalizing,
			revertFinalizing: async () => {
				reverted = true;
				return null;
			}
		} as any,
		getS3: () =>
			noopS3({
				listParts: async () => {
					throw noSuchUpload;
				},
				headObject: async () => {
					throw notFound;
				},
				isNoSuchUpload: (error) => error === noSuchUpload,
				isNotFound: (error) => error === notFound
			})
	});

	assert.deepEqual(await service.complete('user-1', { uploadId: finalizing.shareId }), {
		ok: false,
		status: 409,
		error: 'Attachment finalization is still settling — try again',
		code: 'finalization_settling',
		retryable: true
	});
	assert.equal(reverted, false);
});

test('part signing passes the server-derived exact length for every checksum-locked URL', async () => {
	const lengths: number[] = [];
	let partsIssuedAt: Date | undefined;
	const service = createAttachmentService({
		store: {
			getOwned: async () => attachmentDoc(),
			markPartsIssued: async (_owner: string, _id: string, issuedAt: Date) => {
				partsIssuedAt = issuedAt;
				return attachmentDoc({ attachmentPartsIssuedAt: issuedAt });
			}
		} as any,
		now: () => now,
		getS3: () =>
			noopS3({
				signUploadPart: async ({ partNumber, checksumSha256, contentLength }) => {
					lengths.push(contentLength);
					return {
						url: `https://s3.example/${partNumber}`,
						expiresAt: now.toISOString(),
						headers: { 'x-amz-checksum-sha256': checksumSha256 }
					};
				}
			})
	});
	const result = await service.signParts('user-1', {
		uploadId: 'attachment-1',
		parts: [
			{ partNumber: 1, checksumSha256: checksum(1) },
			{ partNumber: 2, checksumSha256: checksum(2) }
		]
	});
	assert.equal(result.ok, true);
	assert.deepEqual(lengths, [8 * 1024 * 1024, 2 * 1024 * 1024]);
	assert.equal(partsIssuedAt, now);
});

test('native background byte grants are bounded by admission and reservation expiry and cannot be requested in a client body', async () => {
	const calls: { seconds?: number; background?: boolean }[] = [];
	const fingerprint = { algorithm: 'sha256-parts-v1' as const, partCount: 2, partSizeBytes: 8 * 1024 * 1024,
		sha256: createHash('sha256').update(Buffer.concat([Buffer.alloc(32, 1), Buffer.alloc(32, 2)])).digest('hex') };
	let reservationSeconds = 900, refused = false, checks = 0;
	const service = createAttachmentService({
		now: () => now,
		store: { getOwned: async () => attachmentDoc({ attachmentPurpose: 'file',
			attachmentExpiresAt: new Date(now.getTime() + reservationSeconds * 1000) }), markPartsIssued: async () => {} } as any,
		getS3: () => noopS3({ signUploadPart: async ({ expiresInSeconds, backgroundFileTransport, checksumSha256 }) => {
			calls.push({ seconds: expiresInSeconds, background: backgroundFileTransport });
			return { url: 'https://s3.example/part', headers: { 'x-amz-checksum-sha256': checksumSha256 },
				expiresAt: new Date(now.getTime() + (expiresInSeconds || 0) * 1000).toISOString() };
		} })
	});
	const body = { uploadId: 'attachment-1', parts: [{ partNumber: 1, checksumSha256: checksum(1) }] };
	const authority = { expiresAt: new Date(now.getTime() + 1200_000), expectedFingerprint: fingerprint,
		check: async () => { checks++; return refused ? { ok: false as const, status: 410, error: 'Revoked' } : null; } };
	assert.equal((await service.signParts('user-1', body, authority)).ok, true);
	assert.equal((await service.signParts('user-1', body, { ...authority, backgroundFileTransport: true })).ok, true);
	assert.equal((await service.signParts('user-1', body, { ...authority, backgroundFileTransport: true,
		expiresAt: new Date(now.getTime() + 300_000) })).ok, true);
	reservationSeconds = 60;
	assert.equal((await service.signParts('user-1', body, { ...authority, backgroundFileTransport: true })).ok, true);
	assert.deepEqual(calls, [{ seconds: 120, background: undefined }, { seconds: 600, background: true },
		{ seconds: 300, background: true }, { seconds: 60, background: true }]);
	assert.equal(checks, 8, 'legacy authority checked before signing and before returning grants');
	assert.equal((await service.signParts('user-1', { ...body, backgroundFileTransport: true }, authority)).ok, false);
	refused = true;
	assert.equal((await service.signParts('user-1', body, { ...authority, backgroundFileTransport: true })).ok, false);
	assert.equal(calls.length, 4, 'no byte grants after refusal or client-supplied override');
});

test('post preflight is owner-bound, ready, unexpired and unattached, then atomic bind remains separate', async () => {
	const visual = attachmentDoc({
		attachmentState: 'ready',
		crystal: { name: 'x.png', size: 10 * 1024 * 1024, contentType: 'image/png', mediaKind: 'image' },
		uploadId: undefined
	});
	let requestedOwner = '';
	const service = createAttachmentService({
		store: {
			getOwnedMany: async (ownerId: string) => {
				requestedOwner = ownerId;
				return [visual];
			}
		} as any,
		now: () => now,
		customMongoActive: () => false
	});
	assert.deepEqual(await service.inspectForPost('user-1', ['attachment-1']), {
		ok: true,
		hasAny: true,
		hasVisual: true
	});
	assert.equal(requestedOwner, 'user-1');
});

test('conversation attachment preflight is purpose-bound and accepts only one consistent draft or idempotent target state', async () => {
	let docs: AttachmentDoc[] = [
		attachmentDoc({
			attachmentState: 'ready',
			attachmentPurpose: 'comment',
			uploadId: undefined,
			crystal: { name: 'comment.png', size: 10, contentType: 'image/png', mediaKind: 'image' }
		})
	];
	const service = createAttachmentService({
		store: { getOwnedMany: async () => docs } as any,
		now: () => now,
		customMongoActive: () => false
	});

	const draft = await service.inspectForComment('user-1', ['attachment-1'], 'comment-1');
	assert.equal(draft.ok, true);
	if (draft.ok)
		assert.deepEqual(
			draft.attachments.map((attachment) => attachment.id),
			['attachment-1']
		);

	docs = docs.map((doc) => ({ ...doc, targetId: 'comment-1', attachmentExpiresAt: undefined }));
	assert.equal((await service.inspectForComment('user-1', ['attachment-1'], 'comment-1')).ok, true);
	assert.deepEqual(await service.inspectForComment('user-1', ['attachment-1'], 'other-comment'), {
		ok: false,
		status: 409,
		error: 'One or more attachments are unavailable or already attached'
	});

	docs = [
		...docs,
		attachmentDoc({
			shareId: 'attachment-2',
			attachmentState: 'ready',
			attachmentPurpose: 'comment',
			uploadId: undefined
		})
	];
	assert.equal((await service.inspectForComment('user-1', ['attachment-1', 'attachment-2'], 'comment-1')).ok, false);
	docs = [attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'message', uploadId: undefined })];
	assert.equal((await service.inspectForComment('user-1', ['attachment-1'], 'comment-1')).ok, false);
});

test('message and custom emoji retries may re-inspect only their exact already-bound target', async () => {
	let doc = attachmentDoc({
		attachmentState: 'ready',
		attachmentPurpose: 'message',
		targetId: 'message-1',
		attachmentExpiresAt: undefined,
		uploadId: undefined
	});
	const service = createAttachmentService({
		store: { getOwnedMany: async () => [doc] } as any,
		now: () => now,
		customMongoActive: () => false
	});
	assert.equal((await service.inspectForMessage('user-1', ['attachment-1'], 'message-1')).ok, true);
	assert.equal((await service.inspectForMessage('user-1', ['attachment-1'])).ok, false);

	doc = {
		...doc,
		attachmentPurpose: 'emoji',
		targetId: 'emoji-1',
		objectSizeBytes: 10,
		crystal: { name: 'party.gif', size: 10, contentType: 'image/gif', mediaKind: 'image' }
	};
	assert.equal((await service.inspectForEmoji('user-1', ['attachment-1'], 'emoji-1')).ok, true);
	assert.equal((await service.inspectForEmoji('user-1', ['attachment-1'], 'emoji-2')).ok, false);
});

test('post insert hook binds the stable created shareId in-session and binding failures are authored storage errors', async () => {
	const calls: unknown[][] = [];
	const session = { transaction: true };
	const hook = createReadyAttachmentPostInsertHook(['attachment-1'], async (...args: unknown[]) => {
		calls.push(args);
	});
	await hook({ shareId: 'stable-post-id', ownerId: 'user-1' }, session);
	assert.deepEqual(calls, [['user-1', ['attachment-1'], 'stable-post-id', session]]);

	const authored = new AttachmentBindingError(409, 'One or more attachments changed');
	assert.ok(authored instanceof StorageMutationError);
	const failing = createReadyAttachmentPostInsertHook(['attachment-1'], async () => {
		throw authored;
	});
	await assert.rejects(failing({ shareId: 'stable-post-id', ownerId: 'user-1' }, session), (error) => error === authored);
});

test('session replacement cleanup is owner-scoped, bounded, and preserves deferred MPU billing', async () => {
	const pending = attachmentDoc({ attachmentState: 'pending', attachmentPartsIssuedAt: now });
	const ready = attachmentDoc({
		shareId: 'attachment-2',
		objectKey: 'objects/attachment-2',
		attachmentState: 'ready',
		uploadId: undefined,
		objectVersionId: 'version-2'
	});
	const scopes: unknown[] = [];
	let listArgs: unknown[] = [];
	const deleted: string[] = [];
	const service = createAttachmentService({
		now: () => now,
		customMongoActive: () => false,
		store: {
			listBrowserDrafts: async (...args: unknown[]) => {
				listArgs = args;
				return [pending, ready];
			},
			claimDeleting: async (_owner: string, id: string, _states: unknown, scope: unknown) => {
				scopes.push(scope);
				return id === pending.shareId
					? { ...pending, attachmentState: 'deleting', attachmentExpiresAt: attachmentMpuSettlementAt(now) }
					: { ...ready, attachmentState: 'deleting' };
			},
			removeDeleting: async () => true
		} as any,
		getS3: () =>
			noopS3({
				deleteObject: async ({ objectKey }) => {
					deleted.push(objectKey);
				}
			})
	});

	assert.deepEqual(await service.beforeSessionReplacement('user-1'), {
		ok: true,
		scanned: 2,
		deleted: 1,
		deferred: 1,
		skipped: 0,
		failed: 0,
		hasMore: false
	});
	assert.deepEqual(listArgs, ['user-1', 26]);
	assert.deepEqual(scopes, [{ kind: 'draft', browserOnly: true }, { kind: 'draft', browserOnly: true }]);
	assert.deepEqual(deleted, ['objects/attachment-2']);
});

test('cascade preparation never queries home attachments for a custom-plane shareId and scopes normal lookup by owner', async () => {
	let calls = 0;
	const custom = createAttachmentService({
		customMongoActive: () => true,
		store: {
			listForTarget: async () => {
				calls += 1;
				return [];
			}
		} as any
	});
	assert.deepEqual(await custom.beforeCascade({ shareId: 'collision', ownerId: 'custom-user' }), { ok: true });
	assert.equal(calls, 0);

	let lookup: string[] = [];
	const home = createAttachmentService({
		customMongoActive: () => false,
		store: {
			listForTarget: async (ownerId: string, targetId: string) => {
				lookup = [ownerId, targetId];
				return [];
			}
		} as any
	});
	assert.deepEqual(await home.beforeCascade({ shareId: 'post-1', ownerId: 'user-1' }), { ok: true });
	assert.deepEqual(lookup, ['user-1', 'post-1']);
});

test('download authorization keeps active files opaque and hides unauthorized existence', async () => {
	const signed: any[] = [];
	const file = attachmentDoc({
		attachmentState: 'ready',
		targetId: 'post-1',
		objectVersionId: 'version-1',
		uploadId: undefined,
		crystal: { name: 'active.svg', size: 10, contentType: 'application/octet-stream', mediaKind: 'file' }
	});
	const service = createAttachmentService({
		store: { getById: async () => file } as any,
		canViewTarget: async (viewer) => viewer?.id === 'reader',
		getS3: () =>
			noopS3({
				signDownload: async (input) => {
					signed.push(input);
					return { url: 'https://s3.example/private', expiresAt: now.toISOString() };
				}
			})
	});
	assert.deepEqual(await service.download({ id: 'stranger' }, 'attachment-1', false), {
		ok: false,
		status: 404,
		error: 'Attachment not found'
	});
	assert.equal(signed.length, 0);
	assert.equal((await service.download({ id: 'reader' }, 'attachment-1', false)).ok, true);
	assert.equal(signed[0].contentType, 'application/octet-stream');
	assert.match(signed[0].contentDisposition, /^attachment;/);

	const audio = attachmentDoc({
		attachmentState: 'ready',
		targetId: 'post-1',
		objectVersionId: 'audio-version-1',
		uploadId: undefined,
		crystal: { name: 'watch-recording.m4a', size: 10, contentType: 'audio/x-m4a', mediaKind: 'audio' }
	});
	const audioSigned: any[] = [];
	const audioService = createAttachmentService({
		store: { getById: async () => audio } as any,
		canViewTarget: async (viewer) => viewer?.id === 'reader',
		getS3: () =>
			noopS3({
				signDownload: async (input) => {
					audioSigned.push(input);
					return { url: 'https://s3.example/audio', expiresAt: now.toISOString() };
				}
			})
	});
	assert.equal((await audioService.download({ id: 'reader' }, 'attachment-1', false)).ok, true);
	assert.equal(audioSigned[0].contentType, 'audio/x-m4a');
	assert.match(audioSigned[0].contentDisposition, /^inline;/);
});

test('pending moderation quarantines bytes from the audience while owner and admin evidence access remain available', async () => {
	const file = attachmentDoc({
		attachmentState: 'ready',
		targetId: 'post-1',
		objectVersionId: 'version-1',
		uploadId: undefined,
		moderation: { status: 'pending' }
	});
	let signed = 0;
	const service = createAttachmentService({
		store: { getById: async () => file } as any,
		canViewTarget: async () => true,
		getS3: () =>
			noopS3({
				signDownload: async () => {
					signed += 1;
					return { url: 'https://s3.example/private', expiresAt: now.toISOString() };
				}
			})
	});

	assert.deepEqual(await service.download({ id: 'reader' }, file.shareId, false), {
		ok: false,
		status: 404,
		error: 'Attachment not found'
	});
	assert.equal((await service.download({ id: file.ownerId }, file.shareId, false)).ok, true);
	assert.equal((await service.download({ id: 'admin-1', isAdmin: true }, file.shareId, false)).ok, true);
	assert.equal(signed, 2);
});

test('download never authorizes a home S3 object against a custom data plane', async () => {
	let storeReads = 0;
	let visibilityChecks = 0;
	const service = createAttachmentService({
		customMongoActive: () => true,
		store: {
			getById: async () => {
				storeReads += 1;
				return attachmentDoc({ attachmentState: 'ready', targetId: 'spoofed-post' });
			}
		} as any,
		canViewTarget: async () => {
			visibilityChecks += 1;
			return true;
		}
	});
	assert.deepEqual(await service.download({ id: 'attacker' }, 'attachment-1', false), {
		ok: false,
		status: 404,
		error: 'Attachment not found'
	});
	assert.equal(storeReads, 1);
	assert.equal(visibilityChecks, 0);
});

test('profile download under a custom post data plane requires the exact home user slot even for its owner', async () => {
	const profile = attachmentDoc({
		attachmentState: 'ready',
		targetId: 'user-1',
		attachmentPurpose: 'profile',
		attachmentProfileSlot: 'avatar',
		objectVersionId: 'version-1',
		uploadId: undefined,
		attachmentExpiresAt: undefined,
		crystal: { name: 'avatar.jpg', size: 10, contentType: 'image/jpeg', mediaKind: 'image' }
	});
	let checked: AttachmentDoc | null = null;
	const allowed = createAttachmentService({
		customMongoActive: () => true,
		store: { getById: async () => profile } as any,
		canViewTarget: async (_viewer, attachment) => {
			checked = attachment;
			return true;
		},
		getS3: () => noopS3()
	});
	assert.equal((await allowed.download(null, 'attachment-1', false)).ok, true);
	assert.equal(checked, profile);

	const stale = createAttachmentService({
		customMongoActive: () => true,
		store: { getById: async () => profile } as any,
		canViewTarget: async () => false,
		getS3: () => noopS3()
	});
	assert.deepEqual(await stale.download({ id: 'user-1' }, 'attachment-1', false), {
		ok: false,
		status: 404,
		error: 'Attachment not found'
	});
});

test('an expired released profile draft is inaccessible to its owner while exact-version cleanup remains pending', async () => {
	let s3Reads = 0;
	const released = attachmentDoc({
		attachmentState: 'ready',
		attachmentPurpose: 'profile',
		attachmentProfileSlot: 'avatar',
		targetId: undefined,
		attachmentExpiresAt: now,
		objectVersionId: 'version-1',
		uploadId: undefined
	});
	const service = createAttachmentService({
		now: () => now,
		store: { getById: async () => released } as any,
		getS3: () => {
			s3Reads += 1;
			return noopS3();
		}
	});
	assert.deepEqual(await service.download({ id: 'user-1' }, 'attachment-1', false), {
		ok: false,
		status: 404,
		error: 'Attachment not found'
	});
	assert.equal(s3Reads, 0);
});

test('explicit delete cannot remove an attachment after an ambiguously successful post create', async () => {
	let claimed = false;
	const service = createAttachmentService({
		store: {
			getOwned: async () => attachmentDoc({ attachmentState: 'ready', targetId: 'post-1' }),
			claimDeleting: async () => {
				claimed = true;
				return null;
			}
		} as any
	});
	assert.deepEqual(await service.remove('user-1', { id: 'attachment-1' }), {
		ok: false,
		status: 409,
		error: 'Attached files must be removed from their post'
	});
	assert.equal(claimed, false);
});

test('explicit edit deletion requires and claims the exact bound target', async () => {
	let claimScope: unknown;
	const service = createAttachmentService({
		store: {
			getOwned: async () => attachmentDoc({ attachmentState: 'ready', targetId: 'post-1' }),
			claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: unknown) => {
				claimScope = scope;
				return null;
			}
		} as any,
		getS3: () => noopS3()
	});
	assert.deepEqual(await service.remove('user-1', { id: 'attachment-1', targetId: 'post-1' }), { ok: true, deferred: false });
	assert.deepEqual(claimScope, { kind: 'target', targetId: 'post-1' });
	assert.deepEqual(await service.remove('user-1', { id: 'attachment-1', targetId: 'post-2' }), {
		ok: false,
		status: 409,
		error: 'Attached files must be removed from their post'
	});
});

test('conditional deletion rejects malformed and stale versions before storage access', async () => {
	let reads = 0, storage = 0;
	const doc = attachmentDoc({ attachmentState: 'ready', uploadId: undefined });
	const service = createAttachmentService({
		store: { getOwned: async () => { reads++; return doc; } } as any,
		getS3: () => { storage++; throw Error('Must not access storage'); }
	});
	for (const expectedUpdatedAt of [null, 0, {}, '', 'not a date']) {
		assert.deepEqual(await service.remove('user-1', { id: doc.shareId, expectedUpdatedAt }), {
			ok: false, status: 400, error: 'expectedUpdatedAt must be an ISO timestamp'
		});
	}
	assert.equal(reads, 0);
	assert.deepEqual(await service.remove('user-1', { id: doc.shareId, expectedUpdatedAt: new Date(now.getTime() - 1).toISOString() }), {
		ok: false, status: 409, error: 'Attachment changed; refresh before deleting'
	});
	assert.equal(storage, 0);
});

test('conditional deletion reports a racing edit instead of acknowledging a skipped claim', async () => {
	for (const targetId of [undefined, 'post-1']) {
		let doc = attachmentDoc({ attachmentState: 'ready', targetId, uploadId: undefined }), removals = 0;
		const service = createAttachmentService({
			store: {
				getOwned: async () => doc,
				claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: any) => {
					assert.equal(scope.expectedUpdatedAt.getTime(), now.getTime());
					assert.equal(scope.targetId, targetId);
					doc = { ...doc, updatedAt: new Date(now.getTime() + 1) };
					return null; // The version predicate lost to the concurrent edit.
				},
				removeDeleting: async () => { removals++; return true; }
			} as any,
			getS3: () => noopS3({ deleteObject: async () => { removals++; } })
		});
		assert.deepEqual(await service.remove('user-1', { id: doc.shareId, targetId, expectedUpdatedAt: now.toISOString() }), {
			ok: false, status: 409, error: 'Attachment changed; refresh before deleting'
		});
		assert.equal(removals, 0);
	}
});

test('conditional deletion resumes a prior claim and keeps deferred multipart storage billed', async () => {
	const deleting = attachmentDoc({ attachmentState: 'deleting', updatedAt: new Date(now.getTime() + 1), attachmentPartsIssuedAt: now });
	let removed = 0, aborted = 0;
	const service = createAttachmentService({ now: () => now,
		store: { getOwned: async () => deleting, claimDeleting: async () => deleting, removeDeleting: async () => { removed++; return true; } } as any,
		getS3: () => noopS3({ abortMultipartUpload: async () => { aborted++; } })
	});
	assert.deepEqual(await service.remove('user-1', { id: deleting.shareId, expectedUpdatedAt: now.toISOString() }), {
		ok: true, deferred: true, retryAt: deleting.attachmentExpiresAt!.toISOString()
	});
	assert.equal(aborted, 1); assert.equal(removed, 0);
});

test('conditional deletion accepts absence but never acknowledges unfinished cleanup as complete', async () => {
	let doc: AttachmentDoc | null = attachmentDoc({ attachmentState: 'deleting', uploadId: undefined, attachmentExpiresAt: undefined });
	const service = createAttachmentService({ store: { getOwned: async () => doc, claimDeleting: async () => null } as any, getS3: () => noopS3() });
	const input = { id: 'attachment-1', expectedUpdatedAt: now.toISOString() };
	assert.deepEqual(await service.remove('user-1', input), { ok: false, status: 503, error: 'Attachment cleanup is still in progress; retry deletion' });
	doc = null;
	assert.deepEqual(await service.remove('user-1', input), { ok: true, deferred: false });
});

test('delete claim fences distinguish unattached drafts, expired drafts, and one exact target', () => {
	assert.deepEqual(attachmentDeleteClaimFence({ kind: 'draft' }), { targetId: { $exists: false } });
	assert.deepEqual(attachmentDeleteClaimFence({ kind: 'draft', browserOnly: true }), {
		targetId: { $exists: false }, attachmentFileSyncOrigin: { $exists: false }
	});
	assert.deepEqual(attachmentDeleteClaimFence({ kind: 'draft', expiredAtOrBefore: now }), {
		targetId: { $exists: false },
		attachmentExpiresAt: { $lte: now }
	});
	assert.deepEqual(attachmentDeleteClaimFence({ kind: 'target', targetId: 'post-1' }), { targetId: 'post-1' });
	assert.deepEqual(attachmentDeleteClaimFence({ kind: 'target', targetId: 'post-1', expectedUpdatedAt: now }), { targetId: 'post-1', updatedAt: now });
	assert.deepEqual(attachmentObjectlessPendingDeleteFence({ kind: 'draft', expectedUpdatedAt: now }), {
		targetId: { $exists: false }, updatedAt: now, attachmentState: 'pending', uploadId: { $exists: false },
		objectVersionId: { $exists: false }, attachmentObjectlessDelete: { $exists: false }
	});
	assert.deepEqual(attachmentObjectlessPendingDeleteFence({ kind: 'draft', expiredAtOrBefore: now }), {
		targetId: { $exists: false },
		attachmentExpiresAt: { $lte: now },
		attachmentState: 'pending',
		uploadId: { $exists: false },
		objectVersionId: { $exists: false },
		attachmentObjectlessDelete: { $exists: false }
	});
	assert.equal(attachmentDeletingRetryAt(now).toISOString(), '2026-08-09T00:15:00.000Z');
	assert.equal(attachmentMpuSettlementAt(now).toISOString(), '2026-08-17T00:00:00.000Z');
	assert.deepEqual(attachmentDeletingRetryUpdate(attachmentDeletingRetryAt(now), now), {
		$max: { attachmentExpiresAt: attachmentDeletingRetryAt(now) },
		$set: { updatedAt: now }
	});
});

test('draft cleanup loses safely when a concurrent post bind wins the atomic claim', async () => {
	let deleteCalls = 0;
	let claimScope: unknown;
	const service = createAttachmentService({
		store: {
			getOwned: async () => attachmentDoc({ attachmentState: 'ready', uploadId: undefined }),
			claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: unknown) => {
				claimScope = scope;
				// Simulates bindReadyAttachmentsToTarget winning first: the store's
				// targetId-absent fence no longer matches, so cleanup claims nothing.
				return null;
			}
		} as any,
		getS3: () =>
			noopS3({
				deleteObject: async () => {
					deleteCalls += 1;
				}
			})
	});
	assert.deepEqual(await service.remove('user-1', { id: 'attachment-1' }), { ok: true, deferred: false });
	assert.deepEqual(claimScope, { kind: 'draft' });
	assert.equal(deleteCalls, 0);
});

test('cascade S3 claim is fenced to the exact owner target relation', async () => {
	let claimArgs: unknown[] = [];
	const linked = attachmentDoc({ attachmentState: 'ready', targetId: 'post-1', uploadId: undefined });
	const service = createAttachmentService({
		customMongoActive: () => false,
		store: {
			listForTarget: async () => [linked],
			claimDeleting: async (...args: unknown[]) => {
				claimArgs = args;
				return null;
			},
			getOwned: async () => null
		} as any,
		getS3: () => noopS3()
	});
	assert.deepEqual(await service.beforeCascade({ shareId: 'post-1', ownerId: 'user-1' }), { ok: true });
	assert.equal(claimArgs[0], 'user-1');
	assert.equal(claimArgs[1], 'attachment-1');
	assert.deepEqual(claimArgs[3], { kind: 'target', targetId: 'post-1' });
});

test('parent receipt retention uses the existing owner/target cleanup claim only for stored post media', async () => {
 const claims: any[] = [];
 const docs = [attachmentDoc({ attachmentState: 'ready', targetId: 'post-1', attachmentPurpose: 'post', uploadId: undefined }),
  attachmentDoc({ shareId:'linked', attachmentState:'ready', targetId:'post-1', attachmentPurpose:'post', attachmentLinked:true, uploadId:undefined })];
 const service = createAttachmentService({ customMongoActive:()=>false, getS3:()=>noopS3(), store:{
  listForTarget:async()=>docs, claimDeleting:async(...args:any[])=>{claims.push(args);return null;}, getOwned:async()=>null
 } as any });
 assert.deepEqual(await service.beforeCascade({shareId:'post-1',ownerId:'user-1'},true),{ok:true});
 assert.deepEqual(claims.map(args=>args[3]),[
  {kind:'target',targetId:'post-1',retainCancellation:true}, {kind:'target',targetId:'post-1'}
 ]);
});

test('cascade removes each exact-version row immediately and leaves a later failure retryable', async () => {
	const first = attachmentDoc({
		shareId: 'attachment-1',
		objectKey: 'objects/attachment-1',
		objectVersionId: 'version-1',
		attachmentState: 'ready',
		targetId: 'post-1',
		uploadId: undefined
	});
	const second = attachmentDoc({
		shareId: 'attachment-2',
		objectKey: 'objects/attachment-2',
		objectVersionId: 'version-2',
		attachmentState: 'ready',
		targetId: 'post-1',
		uploadId: undefined
	});
	const removed: string[] = [];
	const deleted: string[] = [];
	const service = createAttachmentService({
		customMongoActive: () => false,
		store: {
			listForTarget: async () => [first, second],
			claimDeleting: async (_owner: string, id: string) => ({
				...(id === first.shareId ? first : second),
				attachmentState: 'deleting'
			}),
			removeDeleting: async (_owner: string, id: string) => {
				removed.push(id);
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				deleteObject: async ({ objectKey, versionId }) => {
					deleted.push(`${objectKey}@${versionId}`);
					if (objectKey === second.objectKey) throw new Error('S3 unavailable');
				}
			})
	});
	const result = await service.beforeCascade({ shareId: 'post-1', ownerId: 'user-1' });
	assert.equal(result.ok, false);
	assert.deepEqual(deleted, ['objects/attachment-1@version-1', 'objects/attachment-2@version-2']);
	assert.deepEqual(removed, ['attachment-1']);
});

test('pending cancellation stays billed until delayed repeated abort/list verification', async () => {
	const pending = attachmentDoc({ attachmentPartsIssuedAt: now });
	let aborts = 0;
	let removals = 0;
	const delayed = attachmentDoc({
		attachmentState: 'deleting',
		attachmentPartsIssuedAt: now,
		attachmentExpiresAt: attachmentMpuSettlementAt(now)
	});
	const cancelService = createAttachmentService({
		now: () => now,
		store: {
			getOwned: async () => pending,
			claimDeleting: async () => delayed,
			removeDeleting: async () => {
				removals += 1;
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				abortMultipartUpload: async () => {
					aborts += 1;
				}
			})
	});
	assert.deepEqual(await cancelService.cancel('user-1', { uploadId: pending.shareId }), {
		ok: true,
		deferred: true,
		retryAt: '2026-08-17T00:00:00.000Z'
	});
	assert.equal(aborts, 1);
	assert.equal(removals, 0);

	const mature = attachmentDoc({
		attachmentState: 'deleting',
		attachmentPartsIssuedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
		attachmentExpiresAt: new Date(now.getTime() - 1),
		updatedAt: new Date(now.getTime() - 15 * 60 * 1000)
	});
	const missing = Object.assign(new Error('not found'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
	let firstEmptyAt: Date | null = null;
	let firstRetryAt: Date | null = null;
	let lists = 0;
	const firstVerificationService = createAttachmentService({
		now: () => now,
		clock: () => 0,
		store: {
			listExpired: async () => [mature],
			claimDeleting: async () => mature,
			recordMpuCleanupVerification: async (_owner: string, _id: string, verifiedAt: Date | null, retryAt: Date) => {
				firstEmptyAt = verifiedAt;
				firstRetryAt = retryAt;
			}
		} as any,
		getS3: () =>
			noopS3({
				abortMultipartUpload: async () => {
					aborts += 1;
				},
				listParts: async () => {
					lists += 1;
					return [];
				}
			})
	});
	const firstPass = await firstVerificationService.reapExpired();
	assert.equal(firstPass.ok, true);
	if (firstPass.ok) {
		assert.equal(firstPass.deleted, 0);
		assert.equal(firstPass.deferred, 1);
	}
	assert.equal(firstEmptyAt?.toISOString(), '2026-08-09T00:00:00.000Z');
	assert.equal(firstRetryAt?.toISOString(), '2026-08-09T01:00:00.000Z');
	assert.equal(removals, 0);

	const secondNow = new Date(now.getTime() + 60 * 60 * 1000 + 1);
	const confirmed = attachmentDoc({
		...mature,
		attachmentMpuEmptyVerifiedAt: now,
		attachmentExpiresAt: new Date(now.getTime() + 60 * 60 * 1000)
	});
	const secondVerificationService = createAttachmentService({
		now: () => secondNow,
		clock: () => 0,
		store: {
			listExpired: async () => [confirmed],
			claimDeleting: async () => confirmed,
			removeDeleting: async () => {
				removals += 1;
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				abortMultipartUpload: async () => {
					aborts += 1;
				},
				listParts: async () => {
					lists += 1;
					return [];
				},
				headObject: async () => {
					throw missing;
				},
				isNotFound: (error) => error === missing
			})
	});
	const secondPass = await secondVerificationService.reapExpired();
	assert.equal(secondPass.ok, true);
	if (secondPass.ok) {
		assert.equal(secondPass.deleted, 1);
		assert.equal(secondPass.deferred, 0);
	}
	assert.equal(lists, 2);
	assert.equal(removals, 1);
});

test('an MPU with no issued part URL aborts and refunds promptly after one empty verification', async () => {
	const pending = attachmentDoc({ attachmentPartsIssuedAt: undefined });
	const deleting = attachmentDoc({
		attachmentState: 'deleting',
		attachmentPartsIssuedAt: undefined,
		attachmentExpiresAt: attachmentDeletingRetryAt(now)
	});
	const missing = Object.assign(new Error('not found'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
	let aborts = 0;
	let lists = 0;
	let removals = 0;
	const service = createAttachmentService({
		now: () => now,
		store: {
			getOwned: async () => pending,
			claimDeleting: async () => deleting,
			removeDeleting: async () => {
				removals += 1;
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				abortMultipartUpload: async () => {
					aborts += 1;
				},
				listParts: async () => {
					lists += 1;
					return [];
				},
				headObject: async () => {
					throw missing;
				},
				isNotFound: (error) => error === missing
			})
	});

	assert.deepEqual(await service.cancel('user-1', { uploadId: pending.shareId }), {
		ok: true,
		deferred: false
	});
	assert.equal(aborts, 1);
	assert.equal(lists, 1);
	assert.equal(removals, 1);
});

test('unexpected MPU parts without an issuance marker escalate to the full settlement hold', async () => {
	const deleting = attachmentDoc({
		attachmentState: 'deleting',
		attachmentPartsIssuedAt: undefined,
		attachmentExpiresAt: new Date(now.getTime() - 1)
	});
	let recorded: { retryAt: Date; partsIssuedAt?: Date } | undefined;
	const service = createAttachmentService({
		now: () => now,
		clock: () => 0,
		store: {
			listExpired: async () => [deleting],
			claimDeleting: async () => deleting,
			recordMpuCleanupVerification: async (_owner: string, _id: string, _empty: Date | null, retryAt: Date, partsIssuedAt?: Date) => {
				recorded = { retryAt, partsIssuedAt };
			}
		} as any,
		getS3: () =>
			noopS3({
				listParts: async () => [{ partNumber: 1, etag: 'etag', sizeBytes: 1, checksumSha256: checksum(1) }]
			})
	});

	const result = await service.reapExpired();
	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.deferred, 1);
	assert.equal(recorded?.partsIssuedAt, now);
	assert.equal(recorded?.retryAt.toISOString(), '2026-08-17T00:00:00.000Z');
});

test('expired pending reservation without an upload id persists objectless proof before HEAD-404 refund', async () => {
	const pending = attachmentDoc({
		uploadId: undefined,
		attachmentExpiresAt: new Date(now.getTime() - 1)
	});
	const claimed = attachmentDoc({
		uploadId: undefined,
		attachmentState: 'deleting',
		attachmentObjectlessDelete: true,
		attachmentExpiresAt: new Date(now.getTime() + 15 * 60 * 1000)
	});
	const missing = Object.assign(new Error('not found'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
	let objectlessClaimScope: unknown;
	let ordinaryClaims = 0;
	let removed = 0;
	const service = createAttachmentService({
		now: () => now,
		clock: () => 0,
		store: {
			listExpired: async () => [pending],
			claimObjectlessPendingDeleting: async (_owner: string, _id: string, scope: unknown) => {
				objectlessClaimScope = scope;
				return claimed;
			},
			claimDeleting: async () => {
				ordinaryClaims += 1;
				return null;
			},
			removeDeleting: async () => {
				removed += 1;
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				headObject: async () => {
					throw missing;
				},
				isNotFound: (error) => error === missing
			})
	});

	const result = await service.reapExpired();
	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.deleted, 1);
	assert.deepEqual(objectlessClaimScope, {
		kind: 'draft',
		expiredAtOrBefore: now,
		finalizingUpdatedAtOrBefore: new Date(now.getTime() - 60 * 60 * 1000)
	});
	assert.equal(ordinaryClaims, 0);
	assert.equal(removed, 1);
});

test('durable objectless deleting tombstone survives a process crash and remains safely refundable', async () => {
	const tombstone = attachmentDoc({
		uploadId: undefined,
		attachmentState: 'deleting',
		attachmentObjectlessDelete: true,
		attachmentExpiresAt: new Date(now.getTime() - 1)
	});
	const missing = Object.assign(new Error('not found'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
	let removed = 0;
	const service = createAttachmentService({
		now: () => now,
		clock: () => 0,
		store: {
			listExpired: async () => [tombstone],
			claimDeleting: async () => tombstone,
			removeDeleting: async () => {
				removed += 1;
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				headObject: async () => {
					throw missing;
				},
				isNotFound: (error) => error === missing
			})
	});

	const result = await service.reapExpired();
	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.deleted, 1);
	assert.equal(removed, 1);
});

test('failed deleting tombstones are pushed out of the oldest-first reaper window', async () => {
	const deleting = attachmentDoc({
		attachmentState: 'deleting',
		objectVersionId: 'version-1',
		uploadId: undefined,
		attachmentExpiresAt: new Date(now.getTime() - 1)
	});
	let retryAt: Date | undefined;
	const service = createAttachmentService({
		now: () => now,
		clock: () => 0,
		store: {
			listExpired: async () => [deleting],
			claimDeleting: async () => deleting,
			deferDeletingRetry: async (_owner: string, _id: string, next: Date) => {
				retryAt = next;
			}
		} as any,
		getS3: () =>
			noopS3({
				deleteObject: async () => {
					throw new Error('temporary S3 failure');
				}
			})
	});
	const result = await service.reapExpired();
	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.failed, 1);
	assert.equal(retryAt?.toISOString(), '2026-08-09T00:15:00.000Z');
});

test('global reaper stops before its wall-clock budget and reports remaining work', async () => {
	let clockCalls = 0;
	let claims = 0;
	const service = createAttachmentService({
		now: () => now,
		clock: () => (clockCalls++ === 0 ? 0 : 25_000),
		store: {
			listExpired: async () => [
				attachmentDoc({ attachmentExpiresAt: new Date(now.getTime() - 1) }),
				attachmentDoc({ shareId: 'attachment-2', attachmentExpiresAt: new Date(now.getTime() - 1) })
			],
			claimDeleting: async () => {
				claims += 1;
				return null;
			}
		} as any,
		getS3: () => noopS3()
	});
	const result = await service.reapExpired();
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.equal(result.scanned, 0);
		assert.equal(result.hasMore, true);
		assert.equal(result.stoppedForTimeBudget, true);
	}
	assert.equal(claims, 0);
});

test('global expired draft scan is expiry-first, unattached, bounded, and repeat-safe', async () => {
	assert.deepEqual(expiredAttachmentDraftFilter(now), {
		thingtime: 'attachment',
		attachmentExpiresAt: { $lte: now },
		$or: [
			{ targetId: { $exists: false }, attachmentState: 'pending' },
			{ targetId: { $exists: false }, attachmentState: 'ready', $or: [{ attachmentPurpose: { $nin: ['recording', 'file'] } }, { attachmentPurpose: { $in: ['recording', 'file'] }, attachmentImportDraft: true }] },
			{
				targetId: { $exists: false },
				attachmentState: 'finalizing',
				updatedAt: { $lte: now }
			},
			{ attachmentState: 'deleting' }
		]
	});

	const first = attachmentDoc({
		attachmentState: 'ready',
		objectVersionId: 'version-1',
		uploadId: undefined,
		attachmentExpiresAt: new Date(now.getTime() - 2_000)
	});
	const raced = attachmentDoc({
		shareId: 'attachment-2',
		objectKey: 'objects/attachment-2',
		attachmentExpiresAt: new Date(now.getTime() - 1_000)
	});
	const events: string[] = [];
	let firstClaimed = false;
	let listArgs: unknown[] = [];
	const service = createAttachmentService({
		now: () => now,
		clock: () => 0,
		store: {
			listExpired: async (...args: unknown[]) => {
				listArgs = args;
				return [first, raced];
			},
			claimDeleting: async (_owner: string, id: string, _states: unknown, scope: unknown) => {
				events.push(`claim:${id}:${JSON.stringify(scope)}`);
				if (id === first.shareId && !firstClaimed) {
					firstClaimed = true;
					return { ...first, attachmentState: 'deleting' };
				}
				return null;
			},
			removeDeleting: async (_owner: string, id: string) => {
				events.push(`remove:${id}`);
				return true;
			}
		} as any,
		getS3: () =>
			noopS3({
				abortMultipartUpload: async ({ objectKey }) => {
					events.push(`abort:${objectKey}`);
				},
				deleteObject: async ({ objectKey }) => {
					events.push(`delete:${objectKey}`);
				}
			})
	});

	assert.deepEqual(await service.reapExpired(), {
		ok: true,
		scanned: 2,
		deleted: 1,
		deferred: 0,
		skipped: 1,
		failed: 0,
		hasMore: false,
		stoppedForTimeBudget: false
	});
	assert.deepEqual(listArgs, [1001, now]);
	assert.ok(events.indexOf('delete:objects/attachment-1') < events.indexOf('remove:attachment-1'));

	assert.deepEqual(await service.reapExpired(), {
		ok: true,
		scanned: 2,
		deleted: 0,
		deferred: 0,
		skipped: 2,
		failed: 0,
		hasMore: false,
		stoppedForTimeBudget: false
	});
	assert.equal(events.filter((event) => event === 'delete:objects/attachment-1').length, 1);
});

// Rows finalized before magic-byte detection existed: ready, opaque crystal,
// no sniffed label — the detection backfill's exact candidate shape.
const legacyReadyDoc = (overrides: Partial<AttachmentDoc> = {}) =>
	attachmentDoc({
		attachmentState: 'ready',
		uploadId: undefined,
		objectVersionId: 'version-1',
		targetId: 'post-1',
		attachmentExpiresAt: undefined,
		...overrides
	});

test('detection backfill publishes exactly what completion would have and never touches names or sizes', async () => {
	const docs = [
		legacyReadyDoc({
			shareId: 'att-avi',
			objectKey: 'objects/att-avi',
			crystal: {
				...attachmentDoc().crystal,
				name: 'clip.avi',
				title: 'Owner title',
				description: 'Owner description'
			} as any
		}),
		legacyReadyDoc({ shareId: 'att-mov', objectKey: 'objects/att-mov', crystal: { ...attachmentDoc().crystal, name: 'clip.mov' } }),
		legacyReadyDoc({ shareId: 'att-raw', objectKey: 'objects/att-raw' })
	];
	const sniffed: Record<string, string | undefined> = {
		'objects/att-avi': 'video/x-msvideo',
		'objects/att-mov': 'video/quicktime',
		'objects/att-raw': undefined
	};
	let listArgs: unknown[] = [];
	const upgrades = new Map<string, { crystal: any; versionId: string }>();
	const service = createAttachmentService({
		store: {
			listReadyUndetected: async (...args: unknown[]) => {
				listArgs = args;
				return docs;
			},
			upgradeReadyCrystal: async (id: string, crystal: any, versionId: string) => {
				upgrades.set(id, { crystal, versionId });
				return legacyReadyDoc({ shareId: id, crystal });
			}
		} as any,
		getS3: () => noopS3({ detectContentType: async ({ objectKey }) => sniffed[objectKey] }),
		customMongoActive: () => false
	});

	const result = await service.backfillDetectedTypes({});
	assert.deepEqual(result, {
		ok: true,
		dryRun: false,
		scanned: 3,
		upgradedInline: 1,
		labeledOpaque: 1,
		undetected: 1,
		missingObject: 0,
		conflicts: 0,
		failed: 0,
		hasMore: false,
		stoppedForTimeBudget: false
	});
	assert.deepEqual(listArgs, [201, undefined]);
	assert.deepEqual(upgrades.get('att-mov'), {
		crystal: { name: 'clip.mov', size: 10 * 1024 * 1024, contentType: 'video/quicktime', mediaKind: 'video' },
		versionId: 'version-1'
	});
	assert.deepEqual(upgrades.get('att-avi'), {
		crystal: {
			name: 'clip.avi',
			size: 10 * 1024 * 1024,
			contentType: 'application/octet-stream',
			mediaKind: 'file',
			detectedContentType: 'video/x-msvideo',
			title: 'Owner title',
			description: 'Owner description'
		},
		versionId: 'version-1'
	});
	// Undetectable bytes stay untouched so a later, wider detector can claim them.
	assert.equal(upgrades.has('att-raw'), false);

	// Once the candidate set is empty a re-run reports pure zeros — idempotent.
	const drained = createAttachmentService({
		store: { listReadyUndetected: async () => [] } as any,
		getS3: () => noopS3(),
		customMongoActive: () => false
	});
	assert.deepEqual(await drained.backfillDetectedTypes({}), {
		ok: true,
		dryRun: false,
		scanned: 0,
		upgradedInline: 0,
		labeledOpaque: 0,
		undetected: 0,
		missingObject: 0,
		conflicts: 0,
		failed: 0,
		hasMore: false,
		stoppedForTimeBudget: false
	});
});

test('detection backfill fails closed instead of erasing malformed annotation metadata', async () => {
	let wrote = false;
	const service = createAttachmentService({
		store: {
			listReadyUndetected: async () => [
				legacyReadyDoc({
					shareId: 'att-malformed-annotation',
					crystal: { ...attachmentDoc().crystal, title: { unexpected: true } } as any
				})
			],
			upgradeReadyCrystal: async () => {
				wrote = true;
				throw new Error('malformed annotation must not be rewritten');
			}
		} as any,
		getS3: () => noopS3({ detectContentType: async () => 'video/quicktime' }),
		customMongoActive: () => false
	});
	const result = await service.backfillDetectedTypes({});
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.equal(result.conflicts, 1);
		assert.equal(result.upgradedInline, 0);
	}
	assert.equal(wrote, false);
});

test('detection backfill dry run counts changes, writes nothing, and pages with a cursor', async () => {
	const docs = [
		legacyReadyDoc({ shareId: 'att-1', objectKey: 'objects/att-1' }),
		legacyReadyDoc({ shareId: 'att-2', objectKey: 'objects/att-2' }),
		legacyReadyDoc({ shareId: 'att-3', objectKey: 'objects/att-3' })
	];
	const listCalls: Array<unknown[]> = [];
	let wrote = false;
	const service = createAttachmentService({
		store: {
			listReadyUndetected: async (...args: unknown[]) => {
				listCalls.push(args);
				const after = args[1] as string | undefined;
				return docs.filter((doc) => !after || doc.shareId > after).slice(0, Number(args[0]));
			},
			upgradeReadyCrystal: async () => {
				wrote = true;
				throw new Error('dry run must not write');
			},
			setObjectVersionId: async () => {
				wrote = true;
				throw new Error('dry run must not write');
			}
		} as any,
		getS3: () => noopS3({ detectContentType: async () => 'video/quicktime' }),
		customMongoActive: () => false
	});

	const first = await service.backfillDetectedTypes({ dryRun: true, limit: 2 });
	assert.deepEqual(first, {
		ok: true,
		dryRun: true,
		scanned: 2,
		upgradedInline: 2,
		labeledOpaque: 0,
		undetected: 0,
		missingObject: 0,
		conflicts: 0,
		failed: 0,
		hasMore: true,
		stoppedForTimeBudget: false,
		nextCursor: 'att-2'
	});
	assert.deepEqual(listCalls[0], [3, undefined]);

	const second = await service.backfillDetectedTypes({ dryRun: true, limit: 2, cursor: 'att-2' });
	assert.deepEqual(listCalls[1], [3, 'att-2']);
	assert.equal(second.ok, true);
	if (second.ok) {
		assert.equal(second.scanned, 1);
		assert.equal(second.hasMore, false);
		assert.equal('nextCursor' in second, false);
	}
	assert.equal(wrote, false);
});

test('detection backfill adopts missing object versions and counts gone objects and losing races', async () => {
	const versionless = legacyReadyDoc({ shareId: 'att-nover', objectKey: 'objects/att-nover', objectVersionId: undefined });
	const gone = legacyReadyDoc({ shareId: 'att-gone', objectKey: 'objects/att-gone' });
	const raced = legacyReadyDoc({ shareId: 'att-raced', objectKey: 'objects/att-raced' });
	const events: string[] = [];
	const upgrades = new Map<string, { versionId: string }>();
	const s3 = noopS3({
		headObject: async () => ({
			sizeBytes: versionless.objectSizeBytes,
			checksumSha256: `${checksum(3)}-2`,
			checksumType: 'COMPOSITE',
			attachmentId: versionless.shareId,
			versionId: 'version-9'
		}),
		detectContentType: async ({ objectKey }) => {
			if (objectKey === 'objects/att-gone') {
				throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
			}
			return 'video/quicktime';
		},
		isNotFound: (error) => (error as any)?.name === 'NoSuchKey'
	});
	const store: any = {
		listReadyUndetected: async () => [versionless, gone, raced],
		setObjectVersionId: async (_ownerId: string, id: string, versionId: string) => {
			events.push(`adopt:${id}:${versionId}`);
			return legacyReadyDoc({ shareId: id, objectKey: `objects/${id}`, objectVersionId: versionId });
		},
		upgradeReadyCrystal: async (id: string, _crystal: any, versionId: string) => {
			if (id === 'att-raced') throw new AttachmentStoreConflictError();
			upgrades.set(id, { versionId });
			return legacyReadyDoc({ shareId: id });
		}
	};
	const service = createAttachmentService({ store, getS3: () => s3, customMongoActive: () => false });

	const result = await service.backfillDetectedTypes({});
	assert.deepEqual(result, {
		ok: true,
		dryRun: false,
		scanned: 3,
		upgradedInline: 1,
		labeledOpaque: 0,
		undetected: 0,
		missingObject: 1,
		conflicts: 1,
		failed: 0,
		hasMore: false,
		stoppedForTimeBudget: false
	});
	assert.deepEqual(events, ['adopt:att-nover:version-9']);
	assert.deepEqual(upgrades.get('att-nover'), { versionId: 'version-9' });

	// A dry run reads the recovered version but never persists it.
	events.length = 0;
	const dry = await service.backfillDetectedTypes({ dryRun: true });
	assert.equal(dry.ok, true);
	assert.deepEqual(events, []);
});

test('detection backfill validates input, fails closed off the home plane, and stops on its wall-clock budget', async () => {
	const untouched = createAttachmentService({
		store: {
			listReadyUndetected: async () => {
				throw new Error('must not list');
			}
		} as any,
		getS3: () => noopS3(),
		customMongoActive: () => false
	});
	assert.deepEqual(await untouched.backfillDetectedTypes(null), { ok: false, status: 400, error: 'Invalid backfill request' });
	assert.deepEqual(await untouched.backfillDetectedTypes({ nonsense: true }), { ok: false, status: 400, error: 'Invalid backfill request' });
	assert.deepEqual(await untouched.backfillDetectedTypes({ dryRun: 'yes' }), { ok: false, status: 400, error: 'dryRun must be a boolean' });
	assert.deepEqual(await untouched.backfillDetectedTypes({ limit: 0 }), {
		ok: false,
		status: 400,
		error: 'limit must be an integer between 1 and 200'
	});
	assert.deepEqual(await untouched.backfillDetectedTypes({ limit: 201 }), {
		ok: false,
		status: 400,
		error: 'limit must be an integer between 1 and 200'
	});
	assert.deepEqual(await untouched.backfillDetectedTypes({ cursor: ' bad cursor ' }), {
		ok: false,
		status: 400,
		error: 'Invalid backfill cursor'
	});

	const customPlane = createAttachmentService({
		store: {} as any,
		getS3: () => noopS3(),
		customMongoActive: () => true
	});
	assert.deepEqual(await customPlane.backfillDetectedTypes({}), {
		ok: false,
		status: 400,
		error: 'Attachment maintenance is unavailable with a custom MongoDB endpoint'
	});

	const unconfigured = createAttachmentService({
		store: { listReadyUndetected: async () => [legacyReadyDoc()] } as any,
		getS3: () => {
			throw new PrivateS3ConfigError();
		},
		customMongoActive: () => false
	});
	assert.deepEqual(await unconfigured.backfillDetectedTypes({}), {
		ok: false,
		status: 503,
		error: 'Private attachment storage is not configured',
		code: 'storage_unconfigured',
		retryable: false
	});

	let clockCalls = 0;
	let detections = 0;
	const budgeted = createAttachmentService({
		clock: () => (clockCalls++ === 0 ? 0 : 25_000),
		store: {
			listReadyUndetected: async () => [legacyReadyDoc({ shareId: 'att-1' }), legacyReadyDoc({ shareId: 'att-2' })]
		} as any,
		getS3: () =>
			noopS3({
				detectContentType: async () => {
					detections += 1;
					return 'video/quicktime';
				}
			}),
		customMongoActive: () => false
	});
	assert.deepEqual(await budgeted.backfillDetectedTypes({}), {
		ok: true,
		dryRun: false,
		scanned: 0,
		upgradedInline: 0,
		labeledOpaque: 0,
		undetected: 0,
		missingObject: 0,
		conflicts: 0,
		failed: 0,
		hasMore: true,
		stoppedForTimeBudget: true
	});
	assert.equal(detections, 0);
});


for (const purpose of ['recording', 'file'] as const) test(`${purpose}: recording upload starts remain owner-bound and replay a completed Thing without a second reservation`, async () => {
  const stored = new Map<string, AttachmentDoc>();
  let reservations = 0;
  let creates = 0;
  const store: any = {
    listExpiredOwned: async () => [],
    getById: async (id: string) => stored.get(id) ?? null,
    reservePending: async (input: any) => {
      reservations++;
      const doc = attachmentDoc({ shareId: input.id, ownerId: input.ownerId, crystal: input.crystal,
        attachmentPurpose: input.purpose, attachmentRequestFingerprint: input.requestFingerprint,
        attachmentExpiresAt: input.expiresAt, uploadId: undefined });
      stored.set(doc.shareId, doc);
      return doc;
    },
    setUploadId: async (_owner: string, id: string, uploadId: string) => {
      const doc = { ...stored.get(id)!, uploadId }; stored.set(id, doc); return doc;
    }
  };
  const service = createAttachmentService({ store, now: () => now, customMongoActive: () => false,
    getS3: () => noopS3({ createMultipartUpload: async () => { creates++; return { uploadId: 'mpu' }; } }) });
  const input = { requestId: 'voice-recording-1', filename: 'Lopu.m4a', contentType: 'audio/mp4', sizeBytes: 100, purpose };
  const start = await service.start('user-1', input);
  assert.equal(start.ok, true);
  if (!start.ok) return;
  const id = start.upload.id as string;
  const draft = stored.get(id)!;
  assert.deepEqual(draft.acl, ['tt:user']);
  assert.equal(draft.attachmentPurpose, purpose);
  stored.set(id, { ...draft, attachmentState: 'ready', attachmentExpiresAt: undefined, uploadId: undefined, objectVersionId: 'version-1' });
  const replay = await service.start('user-1', input);
  assert.equal(replay.ok, true);
  if (replay.ok) { assert.equal(replay.upload.id, id); assert.equal(replay.upload.state, 'ready'); assert.equal(replay.upload.expiresAt, null); }
  assert.equal(reservations, 1); assert.equal(creates, 1);
  const wrongPurpose = await service.start('user-1', { ...input, purpose: 'post' });
  assert.equal(wrongPurpose.ok, false);
  const other = await service.start('user-2', input);
  assert.equal(other.ok, true);
  if (other.ok) assert.notEqual(other.upload.id, id);
});

test('subspace uploads stamp slot-specific purposes and bound raster limits before reservation', async () => {
  const reserved: any[] = [];
  const service = createAttachmentService({
    store: {
      listExpiredOwned: async () => [],
      reservePending: async (input: any) => { reserved.push(input); return attachmentDoc({ uploadId: undefined, attachmentExpiresAt: input.expiresAt }); },
      setUploadId: async () => attachmentDoc()
    } as any,
    getS3: () => noopS3(), now: () => now, uuid: () => 'image-id', customMongoActive: () => false
  });
  for (const purpose of ['subspace-icon', 'subspace-banner']) {
    assert.equal((await service.start('user-1', { filename: 'image.png', contentType: 'image/png', sizeBytes: 128, purpose })).ok, true);
    assert.equal(reserved.at(-1).purpose, purpose);
    const count = reserved.length;
    for (const [contentType, sizeBytes] of [['image/svg+xml', 128], ['text/plain', 128], ['image/png', 64 * 1024 * 1024 + 1]]) assert.equal((await service.start('user-1', { filename: 'bad', contentType, sizeBytes, purpose })).ok, false);
    assert.equal(reserved.length, count);
  }
});


test('posts and messages accept large owned selections without relaxing comment or identity validation', async () => {
	let purpose: 'post' | 'comment' | 'message' = 'post';
	const ids = Array.from({ length: 80 }, (_, index) => `large-gallery-${index}`);
	const service = createAttachmentService({
		store: { getOwnedMany: async (owner: string, requested: string[]) => requested.map(shareId => attachmentDoc({
			shareId, ownerId: owner, attachmentPurpose: purpose, attachmentState: 'ready', uploadId: undefined
		})) } as any,
		now: () => now, customMongoActive: () => false
	});
	assert.equal((await service.inspectForPost('user-1', ids)).ok, true);
	assert.equal((await service.inspectForPost('user-1', [...ids, ids[0]])).ok, false);
	purpose = 'comment';
	assert.equal((await service.inspectForComment('user-1', ids)).ok, false);
	purpose = 'message';
	assert.equal((await service.inspectForMessage('user-1', ids)).ok, true);
	assert.equal((await service.inspectForPost('user-1', ids)).ok, false);
});


test('a fresh anonymous video download follows its plain permalink through a comment and rechecks revocation', async () => {
  const root: any = { shareId: 'hidden-root', ownerId: 'root-owner', thingtime: ['post'], acl: ['tt:hidden', 'tt:custom', 'tt:user/invited'] };
  const comment: any = { shareId: 'comment', ownerId: 'user-1', thingtime: ['post', 'comment'], targetId: root.shareId, acl: ['tt:inherit'] };
  const doc = attachmentDoc({ attachmentPurpose: 'comment', attachmentState: 'ready', targetId: comment.shareId, acl: ['tt:inherit'], objectVersionId: 'version-1', attachmentExpiresAt: undefined,
    moderation: { status: 'clean' } as any, crystal: { name: 'clip.mp4', contentType: 'video/mp4', mediaKind: 'video', size: 10 } });
  const canViewTarget = createCanViewHomeAttachmentTarget({ getThings: async () => ({ findOne: async ({ shareId }: any) => [root, comment].find(row => row.shareId === shareId) || null } as any) });
  let signs = 0;
  const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now,
    customMongoActive: () => false, canViewTarget, canViewSharedTarget: async () => false,
    getS3: () => noopS3({ signDownload: async () => { signs++; return { url: 'https://s3.example/video', expiresAt: now.toISOString() }; } }) });
  assert.equal((await service.download(null, doc.shareId, false)).ok, true);
  assert.equal(signs, 1);
  root.acl = ['tt:custom', 'tt:group/family'];
  assert.equal((await service.download(null, doc.shareId, false)).ok, false);
  assert.equal(signs, 1, 'revoked viewers never reach S3');
  assert.equal((await service.download({ id: 'member', groupIds: new Set(['family']) }, doc.shareId, false)).ok, true);
  root.acl = ['tt:user'];
  assert.equal((await service.download(null, doc.shareId, false)).ok, false);
});

test('only an authorized working draft can donate a bound file to a post', async () => {
  const doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'post', targetId: 'draft-1', attachmentExpiresAt: undefined });
  let eligible = true;
  const service = createAttachmentService({
    store: { getOwnedMany: async () => [doc] } as any, now: () => now, customMongoActive: () => false,
    ownedMediaDraftIds: async (owner, targets) => { assert.equal(owner, 'user-1'); assert.deepEqual(targets, ['draft-1']); return eligible ? ['draft-1'] : []; }
  });
  assert.equal((await service.inspectForPost('user-1', ['attachment-1'])).ok, true);
  eligible = false;
  const rejected = await service.inspectForPost('user-1', ['attachment-1']);
  assert.equal(rejected.ok, false);
  if (rejected.ok === false) assert.equal(rejected.status, 409);
});

test('fingerprints reveal only verified exact-version content after live attachment authorization', async () => {
	const original = attachmentDoc({ attachmentPurpose: 'file', attachmentState: 'ready', attachmentExpiresAt: undefined, objectVersionId: 'version-1' });
	let doc = original; let reads = 0; let custom = false;
	let head = { sizeBytes: doc.objectSizeBytes, checksumSha256: `${checksum(3)}-2`, checksumType: 'COMPOSITE', attachmentId: doc.shareId, versionId: 'version-1' };
	let onRead = () => {};
	const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now, customMongoActive: () => custom,
		getS3: () => noopS3({ headObject: async input => { assert.equal(input.versionId, 'version-1'); reads++; onRead(); return head; }, signDownload: async () => { throw Error('fingerprints never sign byte URLs'); } }) });
	const result = await service.fingerprint({ id: doc.ownerId }, doc.shareId);
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.deepEqual(result.fingerprint, { algorithm: 'sha256-parts-v1', partSizeBytes: ATTACHMENT_MIN_PART_BYTES, partCount: 2, sha256: Buffer.alloc(32, 3).toString('hex') });
		assert.match(result.version, /^[a-f0-9]{64}$/);
		assert.equal(JSON.stringify(result).includes('objects/'), false); assert.equal(JSON.stringify(result).includes('version-1'), false);
	}
	for (const viewer of [null, { id: 'other' }]) { const before = reads; assert.equal((await service.fingerprint(viewer, doc.shareId)).ok, false); assert.equal(reads, before); }
	for (const patch of [{ checksumType: 'FULL_OBJECT' }, { checksumSha256: `${checksum(3)}-1` }, { checksumSha256: 'invalid' }, { sizeBytes: 1 }, { attachmentId: 'other' }, { versionId: 'other' }]) {
		const saved = head; head = { ...head, ...patch }; const rejected = await service.fingerprint({ id: doc.ownerId }, doc.shareId); assert.equal(rejected.ok, false); if (!rejected.ok) assert.equal(rejected.status, 409); head = saved;
	}
	onRead = () => { doc = { ...original, attachmentState: 'deleting' }; };
	assert.equal((await service.fingerprint({ id: original.ownerId }, original.shareId)).ok, false);
	onRead = () => {}; doc = original; custom = true; const before = reads;
	assert.equal((await service.fingerprint({ id: doc.ownerId }, doc.shareId)).ok, false); assert.equal(reads, before);
});

test('request cancellation reserves an owner-scoped receipt before a delayed start', async () => {
	const docs = new Map<string, AttachmentDoc>(); let starts = 0;
	const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
		store: {
			reserveCancellation: async (owner: string, id: string) => {
				const doc = docs.get(id) || cancelledAttachmentReceipt(owner, id, now); docs.set(id, doc); return doc;
			},
			getById: async (id: string) => docs.get(id) || null,
			getOwned: async (owner: string, id: string) => docs.get(id)?.ownerId === owner ? docs.get(id) : null,
			listExpiredOwned: async () => []
		} as any,
		getS3: () => noopS3({ createMultipartUpload: async () => { starts++; throw Error('Must not create an upload'); } })
	});
	const requestId = 'original-request';
	assert.deepEqual(await service.cancel('user-1', { requestId }), { ok: true, cancelled: true, deferred: false });
	assert.deepEqual(await service.cancel('user-1', { requestId }), { ok: true, cancelled: true, deferred: false });
	assert.deepEqual(await service.start('user-1', { filename: 'file.txt', sizeBytes: 42, contentType: 'text/plain', purpose: 'file', requestId }), {
		ok: false, status: 409, error: 'This upload request was cancelled', code: 'upload_cancelled', retryable: false
	});
	assert.deepEqual(await service.remove('user-1', { id: attachmentIdForRequest('user-1', requestId) }), { ok: true, deferred: false });
	assert.equal(starts, 0); assert.equal(docs.size, 1);
	await service.cancel('user-2', { requestId }); assert.equal(docs.size, 2);
	assert.equal((await service.download({ id: 'user-1' }, attachmentIdForRequest('user-1', requestId), false)).ok, false);
});

test('cancellation winning the reserve race fences a start that already observed absence', async () => {
	let receipt: AttachmentDoc | null = null;
	const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
		store: { listExpiredOwned: async () => [], getById: async () => receipt,
			reservePending: async (input: any) => { receipt = cancelledAttachmentReceipt(input.ownerId, input.id, now); throw Object.assign(Error('Duplicate'), { code: 11000 }); }
		} as any, getS3: () => noopS3({ createMultipartUpload: async () => { throw Error('Must not initialize cancelled upload'); } })
	});
	const result = await service.start('user-1', { filename: 'file.txt', sizeBytes: 42, requestId: 'race', purpose: 'file' });
	assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, 'upload_cancelled');
});

test('request cancellation retains the fence during deferred cleanup and refuses finalization or binding', async () => {
	let doc = attachmentDoc({ attachmentPartsIssuedAt: now }), removed = 0;
	const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
		store: { reserveCancellation: async () => doc,
			claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: any) => {
				assert.equal(scope.retainCancellation, true);
				doc = { ...doc, attachmentState: 'deleting', attachmentCancellationRequested: true }; return doc;
			}, removeDeleting: async () => { removed++; return true; }
		} as any, getS3: () => noopS3()
	});
	assert.deepEqual(await service.cancel('user-1', { requestId: 'pending' }), { ok: true, cancelled: true, deferred: true, retryAt: doc.attachmentExpiresAt!.toISOString() });
	assert.equal(removed, 0); assert.equal(doc.attachmentCancellationRequested, true);
	for (const patch of [{ attachmentState: 'ready' }, { attachmentState: 'finalizing' }, { targetId: 'post' }]) {
		doc = attachmentDoc(patch as any);
		const result = await service.cancel('user-1', { requestId: 'pending' });
		assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, 'upload_already_finalized');
	}
});

test('request cancellation validates its closed input, bounded retries and custom-plane refusal', async () => {
	let attempts = 0;
	const service = createAttachmentService({ customMongoActive: () => false,
		store: { reserveCancellation: async () => { attempts++; throw Object.assign(Error('Concurrent start'), { code: 11000 }); } } as any
	});
	for (const input of [{ requestId: '' }, { requestId: null }, { requestId: 'x', uploadId: 'x' }, { requestId: 'x', ownerId: 'other' }]) {
		const result = await service.cancel('user-1', input); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 400);
	}
	assert.equal(attempts, 0);
	const result = await service.cancel('user-1', { requestId: 'x' });
	assert.equal(attempts, 3); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 503);
	const custom = createAttachmentService({ customMongoActive: () => true });
	assert.equal((await custom.cancel('user-1', { requestId: 'x' })).ok, false);
});

test('durable file deletion retains exact-version cleanup and fences lost replies and delayed starts', async () => {
 for (const purpose of ['file', 'recording'] as const) {
	const requestId = 'delete-ready-request', id = attachmentIdForRequest('user-1', requestId);
	let doc: AttachmentDoc | null = attachmentDoc({ shareId: id, attachmentState: 'ready', attachmentPurpose: purpose, attachmentExpiresAt: undefined, objectVersionId: 'ready-version', uploadId: undefined });
	const deleted: unknown[] = [];
	const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
		store: {
			reserveCancellation: async () => doc ||= cancelledAttachmentReceipt('user-1', id, now),
			getById: async () => doc, getOwned: async () => doc, listExpiredOwned: async () => [],
			claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: any) => {
				assert.equal(scope.standalonePurpose, purpose); assert.equal(scope.retainCancellation, true); assert.equal(scope.expectedUpdatedAt.toISOString(), now.toISOString());
				doc = { ...doc!, attachmentState: 'deleting', attachmentCancellationRequested: true }; return doc;
			},
			removeDeleting: async () => { doc = cancelledAttachmentReceipt('user-1', id, now); return true; }
		} as any, getS3: () => noopS3({ deleteObject: async input => { deleted.push(input); } })
	});
	const input = { id, requestId, expectedUpdatedAt: now.toISOString() };
	assert.deepEqual(await service.remove('user-1', input), { ok: true, deleted: true, deferred: false });
	assert.deepEqual(await service.remove('user-1', input), { ok: true, deleted: true, deferred: false });
	assert.equal(deleted.length, 1); assert.equal((deleted[0] as any).versionId, 'ready-version');
	const replay = await service.start('user-1', { requestId, filename: 'file.txt', sizeBytes: 42, purpose });
	assert.equal(replay.ok, false); if (!replay.ok) assert.equal(replay.code, 'upload_cancelled');
	doc = null;
	assert.deepEqual(await service.remove('user-1', input), { ok: true, deleted: true, deferred: false });
	assert.equal(doc!.attachmentState, 'cancelled');
 }
});

test('durable file deletion refuses mismatched identities, unfinished/bound files and stale versions without cleanup', async () => {
	const requestId = 'delete-ready-request', id = attachmentIdForRequest('user-1', requestId);
	let reservations = 0, doc = attachmentDoc({ shareId: id, attachmentState: 'ready', attachmentPurpose: 'file' });
	const service = createAttachmentService({ customMongoActive: () => false,
		store: { reserveCancellation: async () => { reservations++; return doc; }, getOwned: async () => doc } as any,
		getS3: () => { throw Error('Must not touch storage'); }
	});
	const input = { id, requestId, expectedUpdatedAt: now.toISOString() };
	for (const patch of [{ requestId: 'wrong' }, { requestId: null }, { expectedUpdatedAt: undefined }, { targetId: '' }, { id: 'wrong' }]) {
		const result = await service.remove('user-1', { ...input, ...patch }); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 400);
	}
	assert.equal(reservations, 0);
	for (const patch of [{ attachmentState: 'pending' }, { attachmentState: 'finalizing' }, { targetId: 'post' }, { attachmentPurpose: 'message' }, { updatedAt: new Date(now.getTime() + 1) }]) {
		doc = attachmentDoc({ shareId: id, attachmentState: 'ready', attachmentPurpose: 'file', ...patch } as any);
		const result = await service.remove('user-1', input); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 409);
	}
	assert.equal((await createAttachmentService({ customMongoActive: () => true }).remove('user-1', input)).ok, false);
});

test('existing owned file deletion retains its canonical identity without the original request ID', async () => {
	for (const purpose of ['file', 'recording'] as const) for (const id of [attachmentIdForRequest('user-1', 'older-upload'), 'legacy-file-uuid']) {
		let doc: AttachmentDoc | null = attachmentDoc({ shareId: id, attachmentState: 'ready', attachmentPurpose: purpose, objectVersionId: 'immutable-version', uploadId: undefined, attachmentExpiresAt: undefined });
		const deletes: unknown[] = [];
		const service = createAttachmentService({ customMongoActive: () => false, now: () => now,
			store: {
				getOwned: async (owner: string, requested: string) => owner === doc?.ownerId && requested === doc.shareId ? doc : null,
				getById: async () => doc, listExpiredOwned: async () => [],
				reserveCancellation: async () => { throw Error('Existing-ID mode cannot reserve caller-chosen IDs'); },
				claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: any) => {
					assert.equal(scope.standalonePurpose, purpose); assert.equal(scope.retainCancellation, true);
					doc = { ...doc!, attachmentState: 'deleting', attachmentCancellationRequested: true }; return doc;
				},
				removeDeleting: async () => { doc = cancelledAttachmentReceipt('user-1', id, now); return true; }
			} as any, getS3: () => noopS3({ deleteObject: async input => { deletes.push(input); } })
		});
		const input = { id, retainReceipt: true, expectedUpdatedAt: now.toISOString() };
		assert.deepEqual(await service.remove('user-1', input), { ok: true, deleted: true, deferred: false });
		assert.deepEqual(await service.remove('user-1', input), { ok: true, deleted: true, deferred: false });
		assert.equal(deletes.length, 1); assert.equal((deletes[0] as any).versionId, 'immutable-version');
		if (id.startsWith('att_')) {
			const replay = await service.start('user-1', { requestId: 'older-upload', filename: 'old.txt', sizeBytes: 42, purpose });
			assert.equal(replay.ok, false); if (!replay.ok) assert.equal(replay.code, 'upload_cancelled');
		}
		const foreign = await service.remove('user-2', input); assert.equal(foreign.ok, false); if (!foreign.ok) assert.equal(foreign.status, 404);
		doc = null;
		const missing = await service.remove('user-1', input); assert.equal(missing.ok, false); if (!missing.ok) assert.equal(missing.status, 404);
	}
});

test('existing file receipts reject malformed, non-library and stale deletion attempts before cleanup', async () => {
	let reads = 0, doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'file', attachmentExpiresAt: undefined });
	const service = createAttachmentService({ customMongoActive: () => false,
		store: { getOwned: async () => { reads++; return doc; } } as any,
		getS3: () => { throw Error('Must not touch storage'); }
	});
	const input = { id: doc.shareId, retainReceipt: true, expectedUpdatedAt: now.toISOString() };
	for (const patch of [{ retainReceipt: false }, { retainReceipt: null }, { requestId: 'x' }, { expectedUpdatedAt: undefined }, { targetId: '' }, { ownerId: 'user-2' }]) {
		const result = await service.remove('user-1', { ...input, ...patch }); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 400);
	}
	assert.equal(reads, 0);
	for (const patch of [{ attachmentState: 'pending' }, { attachmentState: 'finalizing' }, { targetId: 'post' }, { attachmentPurpose: 'message' }, { attachmentImportDraft: true }, { attachmentProfileSlot: 'avatar' }, { attachmentExpiresAt: now }, { attachmentLinked: true }, { updatedAt: new Date(now.getTime() + 1) }]) {
		doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'file', attachmentExpiresAt: undefined, ...patch } as any);
		const result = await service.remove('user-1', input); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, 409);
	}
	assert.equal((await createAttachmentService({ customMongoActive: () => true }).remove('user-1', input)).ok, false);
});

test('an existing file cleanup race never acknowledges an absent or unfenced row', async () => {
	for (const race of ['missing', 'edited', 'receipt', 'deleting', 'unfenced'] as const) {
		let doc: AttachmentDoc | null = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'file', attachmentExpiresAt: undefined, uploadId: undefined, objectVersionId: 'version' });
		const input = { id: doc.shareId, retainReceipt: true, expectedUpdatedAt: now.toISOString() };
		const service = createAttachmentService({ customMongoActive: () => false,
			store: { getOwned: async () => doc, claimDeleting: async () => {
				if (race === 'missing') doc = null;
				else if (race === 'receipt') doc = cancelledAttachmentReceipt('user-1', input.id, now);
				else if (race === 'edited') doc = { ...doc!, updatedAt: new Date(now.getTime() + 1) };
				else doc = { ...doc!, attachmentState: 'deleting', attachmentCancellationRequested: race === 'deleting' ? true : undefined };
				return null;
			} } as any, getS3: () => noopS3({ deleteObject: async () => { throw Error('Losing claim must not delete bytes'); } })
		});
		const result = await service.remove('user-1', input);
		if (race === 'receipt' || race === 'deleting') assert.deepEqual(result, { ok: true, deleted: true, deferred: race === 'deleting' });
		else { assert.equal(result.ok, false); if (!result.ok) assert.equal(result.status, race === 'edited' ? 409 : 503); }
	}
});

test('existing file delete claims retain standalone eligibility through concurrent changes and cleanup retries', () => {
 for (const purpose of ['file', 'recording'] as const) {
	const fence = attachmentDeleteClaimFence({ kind: 'draft', standalonePurpose: purpose, retainCancellation: true, expectedUpdatedAt: now });
	assert.equal(fence.attachmentPurpose, purpose);
	assert.deepEqual(fence.targetId, { $exists: false });
	assert.deepEqual(fence.attachmentLinked, { $ne: true });
	assert.deepEqual(fence.$and, [{ $or: [{ attachmentState: 'deleting' }, { attachmentExpiresAt: { $exists: false } }] }]);
	assert.equal(fence.updatedAt, now);
 assert.deepEqual(fence.attachmentImportDraft, { $ne: true });
 assert.deepEqual(fence.attachmentProfileSlot, { $exists: false });
 }
});

test('owned file retention descriptors reuse content gates and disclose no storage credentials', async () => {
 let doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'file', attachmentExpiresAt: undefined, uploadId: undefined, objectVersionId: 'version', folderId: 'folder', moderation: { status: 'nsfw' } });
 doc.crystal = { ...doc.crystal, title: 'Saved title', description: 'Saved description', filenamePreview: 'Display filename' };
 const service = createAttachmentService({ customMongoActive: () => false, store: { getById: async () => doc } as any, getS3: () => noopS3() });
 const result = await service.download({ id: 'user-1' }, doc.shareId, true, undefined, true);
 assert.equal(result.ok, true);
 if (result.ok) {
  assert.deepEqual(result.retention, { purpose: 'file', ownerId: 'user-1', updatedAt: now.toISOString(), folderId: 'folder', attachment: { id: doc.shareId, ...doc.crystal, nsfw: true } });
  assert.ok(!JSON.stringify(result.retention).includes('objects/'));
 }
 doc.attachmentPurpose='recording';
 const recording=await service.download({id:'user-1'},doc.shareId, true, undefined, true);assert.equal(recording.ok,true);if(recording.ok){assert.equal(recording.retention?.purpose,'recording');assert.equal(recording.retention?.attachment.title,'Saved title');assert.equal(recording.retention?.attachment.description,'Saved description');assert.equal(recording.retention?.attachment.filenamePreview,'Display filename');}
 for (const patch of [{ attachmentPurpose: 'post', attachmentExpiresAt: new Date(Date.now()+60000) }, { attachmentPurpose: 'message' }, { targetId: 'post' }, { attachmentImportDraft: true }, { attachmentLinked: true }, { moderation: { status: 'blocked' } }]) {
  doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'file', attachmentExpiresAt: undefined, objectVersionId: 'version', ...patch } as any);
  assert.equal((await service.download({ id: 'user-1', isAdmin: true }, doc.shareId, true, undefined, true)).ok, false);
 }
 doc = attachmentDoc({ attachmentState: 'ready', attachmentPurpose: 'file', attachmentExpiresAt: undefined, objectVersionId: 'version' });
 assert.equal((await service.download({ id: 'other', isAdmin: true },doc.shareId, true, undefined, true)).ok,false);
 assert.equal((await service.download(null,doc.shareId, true, undefined, true)).ok,false);
 const custom = createAttachmentService({ customMongoActive: () => true, store: {getById:async()=>doc} as any });
 assert.equal((await custom.download({id:'user-1'},doc.shareId, true, undefined, true)).ok,false);
 doc.objectSizeBytes=doc.crystal.size=70*1024*1024;
 const large=await service.download({id:'user-1'},doc.shareId, true, undefined, true);assert.equal(large.ok,true);if(large.ok){assert.equal(large.size,70*1024*1024);assert.equal(large.retention?.attachment.size,large.size);}
});


test('post edit preflight admits additions alongside exact-target files without weakening creation replay', async () => {
 const bound = attachmentDoc({ shareId: 'bound', attachmentState: 'ready', attachmentPurpose: 'post', targetId: 'post', attachmentExpiresAt: undefined });
 const draft = attachmentDoc({ shareId: 'new', attachmentState: 'ready', attachmentPurpose: 'post' });
 const service = createAttachmentService({ store: { getOwnedMany: async () => [bound,draft] } as any, now: () => now, customMongoActive: () => false, ownedMediaDraftIds: async () => [] });
 const updated = await service.inspectForUpdate('user-1', ['bound','new'], 'post', 'post');
 assert.equal(updated.ok,true);
 assert.equal((await service.inspectForPost('user-1',['bound','new'],'post')).ok,false);
 assert.equal((await service.inspectForUpdate('user-1',['bound','new'],'post','other')).ok,false);
 assert.equal((await service.inspectForUpdate('user-1',['bound','new'],'comment','post')).ok,false);
});


test('post/comment deletion receipts fence the exact binding and survive lost replies and delayed starts',async()=>{
 for(const purpose of ['post','comment'] as const) for(const bound of [true,false]){
  const requestId='bound-removal',id=attachmentIdForRequest('user-1',requestId),targetId='post-1';
  let doc=attachmentDoc({shareId:id,attachmentState:'ready',attachmentPurpose:purpose,objectVersionId:'exact-version',uploadId:undefined,...(bound?{targetId,attachmentExpiresAt:undefined}:{})});let deletes=0;
  const service=createAttachmentService({customMongoActive:()=>false,now:()=>now,store:{
   reserveCancellation:async()=>doc,getById:async()=>doc,getOwned:async()=>doc,listExpiredOwned:async()=>[],
   claimDeleting:async(_owner:string,_id:string,_states:any,scope:any)=>{
    assert.equal(scope.kind,bound?'target':'draft');assert.equal(scope.contentPurpose,purpose);assert.equal(scope.retainCancellation,true);
    assert.deepEqual(attachmentDeleteClaimFence(scope),{targetId:bound?targetId:{$exists:false},attachmentPurpose:purpose,attachmentLinked:{$ne:true},attachmentImportDraft:{$ne:true},attachmentProfileSlot:{$exists:false},updatedAt:now});
    doc={...doc,attachmentState:'deleting',attachmentCancellationRequested:true};return doc;
   },removeDeleting:async()=>{doc=cancelledAttachmentReceipt('user-1',id,now);return true;}
  } as any,getS3:()=>noopS3({deleteObject:async input=>{assert.equal(input.versionId,'exact-version');deletes++;}})});
  const input={id,requestId,targetId,expectedUpdatedAt:now.toISOString()};
  assert.deepEqual(await service.remove('user-1',input),{ok:true,deleted:true,deferred:false});
  assert.deepEqual(await service.remove('user-1',input),{ok:true,deleted:true,deferred:false});assert.equal(deletes,1);
  const replay=await service.start('user-1',{requestId,filename:'old.png',sizeBytes:42,purpose});assert.equal(replay.ok,false);if(!replay.ok)assert.equal(replay.code,'upload_cancelled');
 }
});

test('content-file receipt rejects foreign targets, purposes, versions and binding races without touching bytes',async()=>{
 const requestId='bound-refusal',id=attachmentIdForRequest('user-1',requestId),input={id,requestId,targetId:'post-1',expectedUpdatedAt:now.toISOString()};
 let doc=attachmentDoc({shareId:id,attachmentState:'ready',attachmentPurpose:'post',targetId:'post-1',attachmentExpiresAt:undefined}),claims=0;
 const service=createAttachmentService({customMongoActive:()=>false,store:{reserveCancellation:async()=>doc,getById:async()=>doc,claimDeleting:async()=>{claims++;doc={...doc,targetId:'other'};return null;}} as any,getS3:()=>noopS3({deleteObject:async()=>{throw Error('No bytes may be deleted');}})});
 for(const patch of [{targetId:'other'},{attachmentPurpose:'file'},{attachmentPurpose:'message'},{attachmentLinked:true},{attachmentImportDraft:true},{attachmentProfileSlot:'avatar'},{updatedAt:new Date(now.getTime()+1)},{attachmentState:'finalizing'}]){
  doc=attachmentDoc({shareId:id,attachmentState:'ready',attachmentPurpose:'post',targetId:'post-1',attachmentExpiresAt:undefined,...patch} as any);
  const result=await service.remove('user-1',input);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.status,409);
 }
 assert.equal(claims,0);doc=attachmentDoc({shareId:id,attachmentState:'ready',attachmentPurpose:'post',targetId:'post-1',attachmentExpiresAt:undefined});
 const race=await service.remove('user-1',input);assert.equal(race.ok,false);if(!race.ok)assert.equal(race.status,409);assert.equal(claims,1);
});


test('owned post/comment original retention keeps binding and access gates, without exposing storage identity',async()=>{
 for(const purpose of ['post','comment'] as const){
  let doc=attachmentDoc({attachmentState:'ready',attachmentPurpose:purpose,targetId:'parent',attachmentExpiresAt:undefined,objectVersionId:'version',uploadId:undefined});
  const service=createAttachmentService({customMongoActive:()=>false,store:{getById:async()=>doc} as any,canViewTarget:async()=>true,getS3:()=>noopS3()});
  const read=await service.download({id:'user-1'},doc.shareId, true, undefined, true);assert.equal(read.ok,true);
  if(read.ok){assert.equal(read.retention?.targetId,'parent');assert.equal(read.retention?.purpose,purpose);assert.doesNotMatch(JSON.stringify(read.retention),/objectKey|objectVersionId|uploadId/);}
  assert.equal((await service.download({id:'foreign',isAdmin:true},doc.shareId, true, undefined, true)).ok,false);
  assert.equal((await service.download({id:'user-1',sharedRoot:'parent'},doc.shareId, true, undefined, true)).ok,false);
  for(const patch of [{targetId:undefined},{attachmentImportDraft:true},{attachmentLinked:true},{attachmentProfileSlot:'avatar'},{attachmentExpiresAt:now},{moderation:{status:'blocked'}}]){
   doc=attachmentDoc({attachmentState:'ready',attachmentPurpose:purpose,targetId:'parent',attachmentExpiresAt:undefined,objectVersionId:'version',...patch} as any);
   assert.equal((await service.download({id:'user-1',isAdmin:true},doc.shareId, true, undefined, true)).ok,false);
  }
 }
});

test('existing bound-file deletion receipts fence exact target and never reserve a missing identity',async()=>{
 for(const purpose of ['post','comment'] as const){
  let doc:AttachmentDoc|null=attachmentDoc({attachmentState:'ready',attachmentPurpose:purpose,targetId:'parent',attachmentExpiresAt:undefined,objectVersionId:'version',uploadId:undefined});let deletes=0;
  const service=createAttachmentService({customMongoActive:()=>false,store:{getOwned:async()=>doc,claimDeleting:async(_owner:string,_id:string,_states:any,scope:any)=>{
   assert.deepEqual(attachmentDeleteClaimFence(scope),{targetId:'parent',attachmentPurpose:purpose,attachmentLinked:{$ne:true},attachmentImportDraft:{$ne:true},attachmentProfileSlot:{$exists:false},updatedAt:now});assert.equal(scope.retainCancellation,true);
   doc={...doc!,attachmentState:'deleting',attachmentCancellationRequested:true};return doc;
  },removeDeleting:async()=>{doc=cancelledAttachmentReceipt('user-1','attachment-1',now);return true;}} as any,getS3:()=>noopS3({deleteObject:async()=>{deletes++;}})});
  const input={id:'attachment-1',targetId:'parent',expectedUpdatedAt:now.toISOString(),retainReceipt:true};
  assert.equal((await service.remove('user-1',{...input,targetId:'foreign'})).ok,false);
  assert.deepEqual(await service.remove('user-1',input),{ok:true,deleted:true,deferred:false});assert.deepEqual(await service.remove('user-1',input),{ok:true,deleted:true,deferred:false});assert.equal(deletes,1);
  doc=null;const missing=await service.remove('user-1',input);assert.equal(missing.ok,false);if(!missing.ok)assert.equal(missing.status,404);
 }
});

test('password files cannot use ordinary attachment start, parts, complete, download, export or cleanup APIs', async () => {
  const doc = attachmentDoc({ attachmentPurpose: 'password', attachmentState: 'ready', targetId: 'vault-entry', objectVersionId: 'version-1' });
  let claims = 0;
  const store = { getById: async () => doc, getOwned: async () => doc, claimFinalizing: async () => { claims++; return { doc }; } } as any;
  const service = createAttachmentService({ store, now: () => now, customMongoActive: () => false, getS3: () => { throw new Error('Must not access storage'); } });
  assert.equal((await service.start(doc.ownerId, { purpose: 'password' })).ok, false);
  assert.equal((await service.signParts(doc.ownerId, { uploadId: doc.shareId, parts: [] })).ok, false);
  assert.equal((await service.complete(doc.ownerId, { uploadId: doc.shareId })).ok, false);
  assert.equal((await service.cancel(doc.ownerId, { uploadId: doc.shareId })).ok, false);
  assert.equal((await service.remove(doc.ownerId, { id: doc.shareId, targetId: doc.targetId })).ok, false);
  assert.equal((await service.download({ id: doc.ownerId }, doc.shareId, true)).ok, false);
  assert.equal((await service.describeTransfer({ id: doc.ownerId }, doc.shareId, { includeFiles: false })).ok, false);
  assert.equal(claims, 0);
});
test('internal password file adapter requires an active owned parent even for the owner', async () => {
  const doc = attachmentDoc({ attachmentPurpose: 'password', attachmentState: 'ready', targetId: 'vault-entry', objectVersionId: 'version-1' });
  let active = false;
  const service = createAttachmentService({ passwordVault: true, store: { getById: async () => doc } as any, now: () => now, customMongoActive: () => false, canViewTarget: async () => active, getS3: () => noopS3() });
  assert.equal((await service.download({ id: doc.ownerId }, doc.shareId, true)).ok, false);
  active = true;
  assert.equal((await service.download({ id: 'different-owner' }, doc.shareId, true)).ok, false);
  assert.equal((await service.download({ id: doc.ownerId }, doc.shareId, true)).ok, true);
});

test('bound Messenger media rechecks target membership even for its uploader', async () => {
  for (const attachmentPurpose of ['message', 'emoji'] as const) {
    const doc = attachmentDoc({ attachmentPurpose, attachmentState: 'ready', targetId: `${attachmentPurpose}-1`,
      objectVersionId: 'version-1', attachmentExpiresAt: undefined, moderation: { status: 'clean' } as any });
    let allowed = true;
    let signs = 0;
    const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now,
      customMongoActive: () => false, canViewTarget: async () => allowed, canViewSharedTarget: async () => false,
      getS3: () => noopS3({ signDownload: async () => { signs++; return { url: 'https://s3.example/private', expiresAt: now.toISOString() }; } }) });
    assert.equal((await service.download({ id: doc.ownerId }, doc.shareId, false)).ok, true);
    assert.equal(signs, 1);
    allowed = false;
    assert.equal((await service.download({ id: doc.ownerId }, doc.shareId, false)).ok, false);
    assert.equal(signs, 1, 'revoked uploaders never reach S3');
  }
});

test('empty social uploads require an exact numeric zero before storage reservation', async () => {
    let reserves = 0;
    const service = createAttachmentService({ store: { reservePending: async () => { reserves++; throw Error('must not reserve'); } } as any });
    for (const purpose of ['post', 'comment', 'message']) for (const sizeBytes of ['0', null, false, -1]) {
        const result = await service.start('user-1', { purpose, filename: 'empty.custom', contentType: 'application/octet-stream', sizeBytes });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.status, 400);
    }
    assert.equal(reserves, 0);
});

for (const purpose of ['file', 'post', 'comment', 'message']) test(`zero-byte ${purpose} starts finalize a real stored object and replay without MPU or duplicate quota`, async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
    const { createLocalAttachmentStorage } = await import('./localAttachmentStorage');
    const directory = await mkdtemp(join(tmpdir(), 'tt-empty-file-service-'));
    try {
        const stored = new Map<string, AttachmentDoc>(); let reserves = 0, emptyPuts = 0, multipart = 0;
        const local = createLocalAttachmentStorage({ directory });
        const s3: AttachmentS3 = { ...local, putEmptyObject: async input => { emptyPuts++; await local.putEmptyObject(input); throw Error('lost empty-object PUT response'); },
            createMultipartUpload: async () => { multipart++; throw Error('empty files must not use multipart'); } };
        const store: any = {
            listExpiredOwned: async () => [], getById: async (id: string) => stored.get(id) || null,
            getOwned: async (owner: string, id: string) => stored.get(id)?.ownerId === owner ? stored.get(id)! : null,
            reservePending: async (input: any) => { reserves++;
                const doc = attachmentDoc({ shareId: input.id, ownerId: input.ownerId, crystal: input.crystal, objectSizeBytes: 0,
                    sizeBytes: 100, objectKey: input.objectKey, attachmentRequestFingerprint: input.requestFingerprint,
                    attachmentPurpose: input.purpose, uploadId: undefined, attachmentExpiresAt: input.expiresAt });
                stored.set(input.id, doc); return doc;
            },
            claimFinalizing: async (owner: string, id: string, lease: string) => {
                const doc = stored.get(id); if (!doc || doc.ownerId !== owner) return null;
                if (doc.attachmentState === 'ready') return { doc, acquired: false };
                doc.attachmentState = 'finalizing'; doc.attachmentFinalizationLeaseId = lease; return { doc, acquired: true };
            },
            renewFinalizing: async (_owner: string, id: string, lease: string) => stored.get(id)?.attachmentFinalizationLeaseId === lease ? stored.get(id)! : null,
            markReady: async (_owner: string, id: string, crystal: any, version: string, expires: Date, lease: string) => {
                const doc = stored.get(id)!; assert.equal(doc.attachmentFinalizationLeaseId, lease);
                Object.assign(doc, { crystal, objectVersionId: version, attachmentState: 'ready', moderation: { status: 'skipped' } });
                if (purpose === 'file') delete doc.attachmentExpiresAt; else doc.attachmentExpiresAt = expires; delete doc.attachmentFinalizationLeaseId; return doc;
            }
        };
        const service = createAttachmentService({ store, getS3: () => s3, customMongoActive: () => false, now: () => now });
        const input = { requestId: 'empty-backup-1', purpose, filename: 'empty.txt', contentType: 'application/octet-stream', sizeBytes: 0 };
        const first = await service.start('user-1', input); assert.ok(first.ok);
        if (!first.ok) return;
        assert.equal(first.upload.state, 'ready'); assert.equal(first.upload.partCount, 0);
        const id = first.upload.id as string, doc = stored.get(id)!;
        assert.equal(doc.objectSizeBytes, 0); assert.ok(doc.objectVersionId); if (purpose === 'file') assert.equal(doc.attachmentExpiresAt, undefined); else assert.ok(doc.attachmentExpiresAt instanceof Date);
        const receipt = await service.fingerprint({ id: 'user-1' }, id); assert.ok(receipt.ok);
        if (receipt.ok) { assert.equal(receipt.size, 0); assert.equal(receipt.fingerprint.partCount, 0);
            assert.equal(receipt.fingerprint.sha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'); }
        const download = await service.download({ id: 'user-1' }, id, false); assert.ok(download.ok);
        if (download.ok) { const response = await local.handleRequest(new Request('http://empty-test.invalid' + download.url));
            assert.equal(response.status, 200); assert.equal((await response.arrayBuffer()).byteLength, 0); }
        assert.deepEqual(await service.start('user-1', input), first);
        assert.equal((await service.complete('user-1', { uploadId: id })).ok, true);
        assert.equal((await service.start('user-1', { ...input, filename: 'different.txt' })).ok, false);
        assert.equal((await service.fingerprint({ id: 'other' }, id)).ok, false);
        if (purpose !== 'file') {
            doc.targetId = 'already-bound';
            assert.equal((await service.start('user-1', input)).ok, false);
            delete doc.targetId; doc.attachmentExpiresAt = now;
            assert.equal((await service.start('user-1', input)).ok, false);
        }
        assert.equal(reserves, 1); assert.equal(emptyPuts, 1); assert.equal(multipart, 0);
    } finally { await rm(directory, { recursive: true, force: true }); }
});

test('empty object finalization preserves lease fencing and never publishes after lease loss', async () => {
    const doc = attachmentDoc({ objectSizeBytes: 0, crystal: { name: 'empty', size: 0, contentType: 'application/octet-stream', mediaKind: 'file' },
        uploadId: undefined, attachmentPurpose: 'file', attachmentState: 'finalizing' });
    let exists = false, marked = 0, deleted = 0;
    const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
        store: { getOwned: async () => doc, claimFinalizing: async () => ({ doc, acquired: true }), renewFinalizing: async () => null,
            markReady: async () => { marked++; return doc; } } as any,
        getS3: () => noopS3({
            headObject: async () => { if (!exists) throw Object.assign(Error('missing'), { name: 'NotFound' });
                return { sizeBytes: 0, attachmentId: doc.shareId, versionId: 'empty-version', checksumType: 'FULL_OBJECT', checksumSha256: '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=' }; },
            isNotFound: error => (error as Error).name === 'NotFound',
            putEmptyObject: async () => { exists = true; return { versionId: 'empty-version' }; }, deleteObject: async () => { deleted++; }
        }) });
    const result = await service.complete('user-1', { uploadId: doc.shareId });
    assert.equal(result.ok, false); if (!result.ok) { assert.equal(result.status, 409); assert.equal(result.retryable, true); }
    assert.equal(marked, 0); assert.equal(deleted, 0); assert.equal(doc.attachmentState, 'finalizing');
});

test('empty finalization needs no missing-object HEAD permission and recovers a lost conditional PUT reply', async (t) => {
    const { HeadObjectCommand, PutObjectCommand, PutObjectTaggingCommand } = await import('@aws-sdk/client-s3');
    const { createPrivateS3 } = await import('./privateS3');
    t.mock.method(console, 'error', () => {});
    for (const scenario of ['fresh', 'lost-reply', 'existing', 'read-denied', 'write-denied', 'wrong-checksum', 'wrong-identity', 'wrong-version', 'occupied-wrong-identity', 'occupied-read-denied', 'occupied-wrong-checksum']) {
        const doc = attachmentDoc({ objectSizeBytes: 0,
            crystal: { name: 'empty', size: 0, contentType: 'application/octet-stream', mediaKind: 'file' },
            uploadId: undefined, attachmentPurpose: 'file', attachmentState: 'pending' });
        let exists = scenario === 'existing' || scenario.startsWith('occupied-'), writes = 0, heads = 0, marks = 0, tags = 0;
        const version = 'immutable-empty-version';
        const sha = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';
        const s3 = createPrivateS3({ region: 'us-east-1', bucket: 'fixture-private-bucket',
            expectedBucketOwner: '123456789012', roleArn: 'arn:aws:iam::123456789012:role/fixture' }, {
            send: async (command: any) => {
                if (command instanceof HeadObjectCommand) {
                    heads++;
                    // S3 conceals missing keys with 403 when the object-only
                    // runtime role deliberately has no s3:ListBucket grant.
                    if (!exists || scenario.endsWith('read-denied')) throw Object.assign(new Error('no response body'), {
                        name: 'Unknown', $metadata: { httpStatusCode: 403, attempts: 1 }, $fault: 'client' });
                    if (command.input.VersionId) assert.equal(command.input.VersionId, version);
                    return { ContentLength: 0, VersionId: scenario === 'wrong-version' ? 'other-version' : version,
                        ChecksumSHA256: scenario.endsWith('wrong-checksum') ? checksum(3) : sha,
                        ChecksumType: 'FULL_OBJECT', Metadata: { 'attachment-id': scenario.endsWith('wrong-identity') ? 'other-attachment' : doc.shareId } };
                }
                if (command instanceof PutObjectCommand) {
                    assert.equal(command.input.IfNoneMatch, '*');
                    assert.equal(command.input.Metadata?.['attachment-id'], doc.shareId);
                    assert.equal(command.input.ChecksumSHA256, sha);
                    if (scenario === 'write-denied') throw Object.assign(new Error('denied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } });
                    if (exists) throw Object.assign(new Error('already stored'), { name: 'PreconditionFailed' });
                    exists = true; writes++;
                    if (scenario === 'lost-reply') throw Object.assign(new Error('accepted reply lost'), { name: 'TimeoutError' });
                    return { VersionId: version };
                }
                assert.ok(command instanceof PutObjectTaggingCommand);
                tags++;
                assert.equal(command.input.VersionId, version);
                return {};
            }
        } as any);
        const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
            getS3: () => s3, store: {
                getOwned: async () => doc,
                claimFinalizing: async (_owner: string, _id: string, lease: string) => {
                    doc.attachmentState = 'finalizing'; doc.attachmentFinalizationLeaseId = lease;
                    return { doc, acquired: true };
                },
                renewFinalizing: async (_owner: string, _id: string, lease: string) =>
                    doc.attachmentFinalizationLeaseId === lease ? doc : null,
                markReady: async (_owner: string, _id: string, crystal: any, objectVersionId: string, _expires: Date, lease: string) => {
                    assert.equal(doc.attachmentFinalizationLeaseId, lease); assert.equal(objectVersionId, version);
                    marks++; Object.assign(doc, { crystal, objectVersionId, attachmentState: 'ready' }); return doc;
                }
            } as any });
        const result = await service.complete('user-1', { uploadId: doc.shareId });
        if (['fresh', 'lost-reply', 'existing'].includes(scenario)) {
            assert.equal(result.ok, true, `${scenario}: missing-key 403 must not prevent conditional creation`);
            assert.equal(doc.objectVersionId, version); assert.equal(writes, scenario === 'existing' ? 0 : 1); assert.equal(marks, 1);
            assert.equal(tags, 1);
        } else {
            assert.equal(result.ok, false, scenario);
            if (!result.ok) assert.equal(result.status, scenario.endsWith('denied') ? 503 : 409);
            assert.equal(marks, 0); assert.equal(tags, 0); assert.equal(doc.attachmentState, 'finalizing');
            if (scenario.startsWith('occupied-')) assert.equal(writes, 0);
        }
        assert.ok(heads >= 1);
    }
});

test('completion failures log fixed stages and closed throwable diagnostics without changing the HTTP contract', async (t) => {
    const logs: unknown[][] = [];
    t.mock.method(console, 'error', (...args: unknown[]) => { logs.push(args); });
    for (const stage of ['list-parts', 'complete-multipart', 'verify-object', 'detect-content', 'persist-ready', 'tag-ready']) {
        for (const plain of [false, true]) {
            logs.length = 0;
            const sensitive = 'private-message/path?credential=never-log';
            const failure = plain
                ? { name: 'Unknown', Code: 'InvalidPart', message: sensitive, $metadata: { httpStatusCode: 400, attempts: 3 }, objectKey: sensitive }
                : Object.assign(new Error(sensitive), { name: 'Unknown', code: 'ECONNRESET', $metadata: { httpStatusCode: 503, attempts: 3 } });
            let doc = attachmentDoc({ objectSizeBytes: 3, attachmentPurpose: 'file' });
            const step = async <T>(name: string, value: T): Promise<T> => { if (stage === name) throw failure; return value; };
            const service = createAttachmentService({ now: () => now, customMongoActive: () => false,
                store: {
                    getOwned: async () => doc,
                    claimFinalizing: async (_owner: string, _id: string, lease: string) => ({ acquired: true, doc: doc = { ...doc, attachmentState: 'finalizing', attachmentFinalizationLeaseId: lease } }),
                    renewFinalizing: async () => doc, revertFinalizing: async () => doc,
                    markReady: async () => { await step('persist-ready', undefined); return doc = { ...doc, attachmentState: 'ready', objectVersionId: 'version-1' }; }
                } as any,
                getS3: () => noopS3({
                    listParts: async () => step('list-parts', [{ partNumber: 1, etag: 'etag', sizeBytes: 3, checksumSha256: checksum(1) }]),
                    completeMultipartUpload: async () => step('complete-multipart', { versionId: 'version-1' }),
                    headObject: async () => step('verify-object', { attachmentId: doc.shareId, sizeBytes: 3, versionId: 'version-1', checksumSha256: checksum(2), checksumType: 'COMPOSITE' }),
                    detectContentType: async () => step('detect-content', undefined),
                    markObjectReady: async () => step('tag-ready', undefined)
                }) });
            assert.deepEqual(await service.complete('user-1', { uploadId: doc.shareId }),
                { ok: false, status: 503, error: 'Attachment storage is temporarily unavailable', code: 'storage_unavailable', retryable: true });
            assert.equal(logs.length, 1); assert.equal(logs[0][0], '[attachments] complete failed (Unknown)');
            assert.equal(typeof logs[0][1], 'string');
            const diagnostic = JSON.parse(logs[0][1] as string);
            assert.deepEqual(diagnostic, { stage, thrownKind: plain ? 'object' : 'error', errorClass: 'Unknown', errorCode: plain ? 'InvalidPart' : 'ECONNRESET', upstreamStatus: plain ? 400 : 503, attempts: 3 });
            assert.doesNotMatch(JSON.stringify(logs), /private-message|credential|never-log|objects\/|etag|version-1|attachment-1/);
        }
    }
});

test('same nonempty file start resumes interrupted completion through the original finalization lease and MPU', async () => {
    let clock = new Date(now), doc: AttachmentDoc | null = null, creates = 0, completions = 0, marks = 0;
    const store: any = {
        listExpiredOwned: async () => [], getById: async () => doc, getOwned: async () => doc,
        reservePending: async (input: any) => doc = attachmentDoc({ shareId: input.id, ownerId: input.ownerId,
            crystal: input.crystal, objectKey: input.objectKey, objectSizeBytes: input.crystal.size,
            attachmentRequestFingerprint: input.requestFingerprint, attachmentPurpose: input.purpose,
            attachmentExpiresAt: input.expiresAt, uploadId: undefined, updatedAt: clock }),
        setUploadId: async (_owner: string, _id: string, uploadId: string) => Object.assign(doc!, { uploadId }),
        claimFinalizing: async (_owner: string, _id: string, lease: string) => {
            if (doc!.attachmentState === 'finalizing' && clock.getTime() - doc!.updatedAt.getTime() < ATTACHMENT_FINALIZATION_LEASE_MS)
                return { doc, acquired: false };
            Object.assign(doc!, { attachmentState: 'finalizing', attachmentFinalizationLeaseId: lease, updatedAt: clock });
            return { doc, acquired: true };
        },
        renewFinalizing: async (_owner: string, _id: string, lease: string) => doc!.attachmentFinalizationLeaseId === lease ? doc : null,
        markReady: async (_owner: string, _id: string, crystal: any, version: string, _expiry: Date, lease: string) => {
            marks++; assert.equal(doc!.attachmentFinalizationLeaseId, lease);
            if (marks === 1) throw Error('ready persistence unavailable after accepted multipart completion');
            Object.assign(doc!, { crystal, objectVersionId: version, attachmentState: 'ready' });
            delete doc!.attachmentExpiresAt; return doc;
        }
    };
    const noUpload = new Error('NoSuchUpload');
    const service = createAttachmentService({ store, now: () => clock, customMongoActive: () => false,
        getS3: () => noopS3({
            createMultipartUpload: async () => { creates++; return { uploadId: 'original-mpu' }; },
            listParts: async ({ uploadId }) => {
                assert.equal(uploadId, 'original-mpu'); if (completions) throw noUpload;
                return [{ partNumber: 1, etag: 'part-etag', sizeBytes: 3, checksumSha256: checksum(1) }];
            },
            completeMultipartUpload: async () => { completions++; return { versionId: 'original-version' }; },
            headObject: async () => ({ attachmentId: doc!.shareId, versionId: 'original-version', sizeBytes: 3,
                checksumSha256: checksum(2), checksumType: 'COMPOSITE' }),
            isNoSuchUpload: error => error === noUpload
        }) });
    const input = { requestId: 'multipart-recovery', purpose: 'file', filename: 'file.bin', contentType: 'application/octet-stream', sizeBytes: 3 };
    assert.ok((await service.start('user-1', input)).ok);
    const identity = doc!.shareId;
    const interrupted = await service.complete('user-1', { uploadId: identity });
    assert.equal(interrupted.ok, false); if (!interrupted.ok) assert.equal(interrupted.status, 503);
    const active = await service.start('user-1', input);
    assert.equal(active.ok, false); if (!active.ok) assert.equal(active.code, 'finalization_in_progress');
    assert.equal(completions, 1); assert.equal(marks, 1);
    const mismatch = await service.start('user-1', { ...input, filename: 'changed.bin' });
    assert.equal(mismatch.ok, false); if (!mismatch.ok) { assert.equal(mismatch.status, 409); assert.equal(mismatch.retryable, undefined); }
    const expiry = doc!.attachmentExpiresAt; doc!.attachmentExpiresAt = new Date(clock.getTime() - 1);
    const expired = await service.start('user-1', input);
    assert.equal(expired.ok, false); if (!expired.ok) { assert.equal(expired.code, 'upload_unavailable'); assert.equal(expired.retryable, false); }
    doc!.attachmentExpiresAt = expiry;
    clock = new Date(clock.getTime() + ATTACHMENT_FINALIZATION_LEASE_MS + 1);
    const recovered = await service.start('user-1', input); assert.ok(recovered.ok);
    if (recovered.ok) assert.equal(recovered.upload.state, 'ready');
    assert.equal(doc!.shareId, identity); assert.equal(doc!.objectVersionId, 'original-version');
    assert.equal(creates, 1); assert.equal(completions, 1); assert.equal(marks, 2);
    assert.equal((await service.start('user-1', { ...input, sizeBytes: 4 })).ok, false);
});

for (const purpose of ['file', 'post', 'message']) test(`same empty ${purpose} start resumes failed finalization only through active and expired lease fences`, async () => {
    const { mkdtemp, rm, readdir } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
    const { createLocalAttachmentStorage } = await import('./localAttachmentStorage');
    const directory = await mkdtemp(join(tmpdir(), 'tt-empty-file-resume-'));
    try {
        let clock = new Date(now), reserves = 0, puts = 0, heads = 0, marks = 0;
        let doc: AttachmentDoc | null = null;
        const local = createLocalAttachmentStorage({ directory });
        const store: any = {
            listExpiredOwned: async () => [], getById: async (id: string) => doc?.shareId === id ? doc : null,
            getOwned: async (owner: string, id: string) => doc?.ownerId === owner && doc.shareId === id ? doc : null,
            reservePending: async (input: any) => {
                reserves++;
                doc = attachmentDoc({ shareId: input.id, ownerId: input.ownerId, crystal: input.crystal, objectKey: input.objectKey,
                    objectSizeBytes: 0, sizeBytes: 100, attachmentRequestFingerprint: input.requestFingerprint, attachmentPurpose: input.purpose,
                    attachmentExpiresAt: input.expiresAt, uploadId: undefined, updatedAt: clock });
                return doc;
            },
            claimFinalizing: async (owner: string, id: string, lease: string) => {
                if (!doc || doc.ownerId !== owner || doc.shareId !== id) return null;
                if (doc.attachmentState === 'ready') return { doc, acquired: false };
                if (doc.attachmentState === 'finalizing' && clock.getTime() - doc.updatedAt.getTime() < ATTACHMENT_FINALIZATION_LEASE_MS)
                    return { doc, acquired: false };
                doc.attachmentState = 'finalizing'; doc.attachmentFinalizationLeaseId = lease; doc.updatedAt = clock;
                return { doc, acquired: true };
            },
            renewFinalizing: async (_owner: string, _id: string, lease: string) => doc?.attachmentFinalizationLeaseId === lease ? doc : null,
            markReady: async (_owner: string, _id: string, crystal: any, version: string, expiry: Date, lease: string) => {
                marks++; assert.equal(doc!.attachmentFinalizationLeaseId, lease);
                if (marks === 1) throw Error('transient ready persistence failure after stored empty PUT');
                Object.assign(doc!, { crystal, objectVersionId: version, attachmentState: 'ready', moderation: { status: 'skipped' } });
                if (purpose === 'file') delete doc!.attachmentExpiresAt; else doc!.attachmentExpiresAt = expiry; delete doc!.attachmentFinalizationLeaseId; return doc;
            }
        };
        const service = createAttachmentService({ store, now: () => clock, customMongoActive: () => false,
            getS3: () => ({ ...local, putEmptyObject: async input => { puts++; return local.putEmptyObject(input); },
                headObject: async input => { heads++; return local.headObject(input); } }) });
        const input = { requestId: 'empty-recovery-request', purpose, filename: 'empty.txt', contentType: 'application/octet-stream', sizeBytes: 0 };
        const failed = await service.start('user-1', input);
        assert.equal(failed.ok, false); if (!failed.ok) assert.equal(failed.status, 503);
        const reserved = doc! as AttachmentDoc, identity = reserved.shareId, key = reserved.objectKey;
        assert.equal(reserved.attachmentState, 'finalizing');
        const storedVersion = (await local.headObject({ objectKey: key })).versionId;
        const beforeRetryHeads = heads;
        const active = await service.start('user-1', input);
        assert.equal(active.ok, false); if (!active.ok) { assert.equal(active.status, 409); assert.equal(active.retryable, true); assert.equal(active.code, 'finalization_in_progress'); }
        assert.equal(heads, beforeRetryHeads); assert.equal(puts, 1); assert.equal(reserves, 1);
        clock = new Date(clock.getTime() + ATTACHMENT_FINALIZATION_LEASE_MS + 1);
        const recovered = await service.start('user-1', input); assert.ok(recovered.ok);
        if (recovered.ok) { assert.equal(recovered.upload.id, identity); assert.equal(recovered.upload.state, 'ready'); }
        assert.equal((doc! as AttachmentDoc).objectKey, key); assert.equal((doc! as AttachmentDoc).objectVersionId, storedVersion);
        // The second conditional PUT cannot replace the stored version; its
        // precondition failure is reconciled through immutable HEAD metadata.
        assert.equal(reserves, 1); assert.equal(puts, 2); assert.equal(marks, 2);
        assert.equal((await readdir(join(directory, 'objects', identity))).filter(name => name.endsWith('.bin')).length, 1);
        assert.equal((await service.start('user-1', { ...input, filename: 'different.txt' })).ok, false);
    } finally { await rm(directory, { recursive: true, force: true }); }
});

test('password cleanup retains a minimal parent-bound receipt for target and unbound files', async () => {
  for (const bound of [false, true]) {
    let doc = attachmentDoc({ attachmentPurpose: 'password', passwordFileParent: '725d1312-9d6f-4460-8ae0-c1c5689861b1', attachmentState: 'ready',
      ...(bound ? { targetId: '725d1312-9d6f-4460-8ae0-c1c5689861b1' } : {}), objectVersionId: 'version-1', uploadId: undefined });
    let deleted = 0;
    const service = createAttachmentService({ passwordVault: true, customMongoActive: () => false, now: () => now, getS3: () => noopS3({ deleteObject: async () => { deleted++; } }), store: {
      getOwned: async () => doc,
      claimDeleting: async (_owner: string, _id: string, _states: unknown, scope: any) => {
        assert.equal(scope.retainCancellation, true); assert.equal(scope.kind, bound ? 'target' : 'draft');
        doc = { ...doc, attachmentState: 'deleting', attachmentCancellationRequested: true }; return doc;
      },
      removeDeleting: async () => { doc = cancelledAttachmentReceipt(doc.ownerId, doc.shareId, now, doc); return true; }
    } as any });
    const input = { id: doc.shareId, ...(bound ? { targetId: '725d1312-9d6f-4460-8ae0-c1c5689861b1' } : {}) };
    assert.deepEqual(await service.remove(doc.ownerId, input, { retainCancellation: true }), { ok: true, deferred: false });
    assert.equal(doc.passwordFileParent, '725d1312-9d6f-4460-8ae0-c1c5689861b1'); assert.equal(doc.attachmentPurpose, 'password'); assert.equal(doc.attachmentState, 'cancelled');
    assert.equal(doc.objectSizeBytes, 0); assert.equal(doc.objectVersionId, undefined); assert.equal(doc.uploadId, undefined); assert.equal(doc.targetId, undefined);
    assert.equal(doc.crystal.name, 'Cancelled upload'); assert.equal(JSON.stringify(doc).includes('launch.bin'), false);
    assert.deepEqual(await service.remove(doc.ownerId, input, { retainCancellation: true }), { ok: true, deferred: false }); assert.equal(deleted, 1);
  }
});

test('request-id cancellation cannot bypass password-purpose protection and native abort retains its receipt', async () => {
  let doc = attachmentDoc({ attachmentPurpose: 'password', passwordFileParent: '725d1312-9d6f-4460-8ae0-c1c5689861b1', attachmentState: 'pending', uploadId: undefined });
  let claims = 0;
  const store = {
    reserveCancellation: async () => doc, getOwned: async () => doc,
    claimObjectlessPendingDeleting: async (_owner: string, _id: string, scope: any) => {
      claims++; assert.equal(scope.retainCancellation, true); doc = { ...doc, attachmentState: 'deleting', attachmentCancellationRequested: true, attachmentObjectlessDelete: true }; return doc;
    },
    removeDeleting: async () => { doc = cancelledAttachmentReceipt(doc.ownerId, doc.shareId, now, doc); return true; }
  } as any;
  const ordinary = createAttachmentService({ store, customMongoActive: () => false, getS3: () => { throw Error('Private storage must not be reached'); } });
  assert.equal((await ordinary.cancel(doc.ownerId, { requestId: 'known-password-token' })).ok, false); assert.equal(claims, 0);
  const native = createAttachmentService({ store, passwordVault: true, customMongoActive: () => false, getS3: () => noopS3({ headObject: async () => { throw Error('No object'); }, isNotFound: () => true }) });
  assert.deepEqual(await native.cancel(doc.ownerId, { uploadId: doc.shareId }), { ok: true, deferred: false });
  assert.equal(doc.attachmentState, 'cancelled'); assert.equal(doc.passwordFileParent, '725d1312-9d6f-4460-8ae0-c1c5689861b1'); assert.equal(claims, 1);
  assert.equal((await ordinary.cancel(doc.ownerId, { requestId: 'known-password-token' })).ok, false);
});

test('a completed password deletion receipt refuses the delayed original upload start', async () => {
  const requestId = 'original-password-request', ownerId = 'user-1', id = attachmentIdForRequest(ownerId, requestId);
  const receipt = cancelledAttachmentReceipt(ownerId, id, now, { attachmentPurpose: 'password', passwordFileParent: '725d1312-9d6f-4460-8ae0-c1c5689861b1' });
  let starts = 0;
  const service = createAttachmentService({ passwordVault: true, customMongoActive: () => false, now: () => now,
    store: { getById: async (candidate: string) => candidate === id ? receipt : null, listExpiredOwned: async () => [] } as any,
    getS3: () => noopS3({ createMultipartUpload: async () => { starts++; throw Error('A deleted password file must not restart'); } })
  });
  assert.deepEqual(await service.start(ownerId, { requestId, filename: 'encrypted.bin', sizeBytes: 16, contentType: 'application/octet-stream', purpose: 'password' }), {
    ok: false, status: 409, error: 'This upload request was cancelled', code: 'upload_cancelled', retryable: false
  });
  assert.equal(starts, 0);
});

test('signed native download targets are owner-only, version/range/fingerprint bound and fail closed without provider support', async () => {
 const { attachmentContentVersion } = await import('./contentFingerprint');
 const original = attachmentDoc({ attachmentPurpose: 'file', attachmentState: 'ready', attachmentExpiresAt: undefined, objectVersionId: 'version-1' }); let doc = original, signs = 0, supported = true, expiry = new Date(now.getTime() + 60000).toISOString();
 const provider = () => noopS3({ headObject: async () => ({ sizeBytes: original.objectSizeBytes, checksumSha256: `${checksum(3)}-2`, checksumType: 'COMPOSITE', attachmentId: original.shareId, versionId: 'version-1' }),
 ...(supported ? { signDownloadRange: async (input: any) => { signs++; assert.deepEqual(input, { objectKey: original.objectKey, versionId: 'version-1', offset: 0, length: 100 }); return { url: 'https://s3.example/signed-range', expiresAt: expiry }; } } : {}) });
 const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => now, customMongoActive: () => false, canViewTarget: async () => true, getS3: provider });
 const range = { version: attachmentContentVersion(doc.shareId, doc.objectKey, 'version-1'), offset: 0, length: 100 };
 const result = await service.downloadTarget({ id: doc.ownerId }, doc.shareId, range); assert.equal(result.ok, true);
 if (result.ok) { assert.equal(result.target.ownerId, doc.ownerId); assert.equal(result.target.contentVersion, range.version); assert.equal(result.target.fingerprint.partCount, 2); assert.equal(result.target.headers.Range, 'bytes=0-99'); assert.equal(result.target.size, doc.objectSizeBytes); }
 const before = signs;
 for (const viewer of [null, { id: 'other' }]) { const denied = await service.downloadTarget(viewer, doc.shareId, range); assert.equal(denied.ok, false); }
 assert.equal(signs, before);
 assert.equal((await service.downloadTarget({ id: doc.ownerId }, doc.shareId, { ...range, version: 'a'.repeat(64) })).ok, false);
 assert.equal((await service.downloadTarget({ id: doc.ownerId }, doc.shareId, { ...range, offset: doc.objectSizeBytes })).ok, false);
 supported = false; assert.equal((await service.downloadTarget({ id: doc.ownerId }, doc.shareId, range)).ok, false); supported = true;
 expiry = new Date(now.getTime() + 61000).toISOString(); assert.equal((await service.downloadTarget({ id: doc.ownerId }, doc.shareId, range)).ok, false);
 doc = { ...original, attachmentState: 'deleting' }; assert.equal((await service.downloadTarget({ id: doc.ownerId }, doc.shareId, range)).ok, false);
});

test('sync upload origin is saved before byte authority and exact legacy retries retain the original path', async () => {
  let doc: AttachmentDoc | null = null, stamps = 0, creates = 0;
  const origin = { version: 1 as const, deviceId: 'device', localRootId: 'local-root', cloudRootId: 'cloud-root', fileId: 'file', folderId: 'folder', path: 'Icons/search.svg' };
  const store: any = {
    listExpiredOwned: async () => [], getById: async () => doc,
    reservePending: async (input: any) => {
      doc = attachmentDoc({ shareId: input.id, ownerId: input.ownerId, crystal: input.crystal, attachmentPurpose: input.purpose, attachmentRequestFingerprint: input.requestFingerprint,
        attachmentFileSyncOrigin: input.fileSyncOrigin, objectSizeBytes: input.crystal.size, uploadId: undefined }); return doc;
    },
    recordFileSyncOrigin: async (ownerId: string, id: string, fingerprint: string, value: any) => {
      assert.equal(doc?.ownerId, ownerId); assert.equal(doc?.shareId, id); assert.equal(doc?.attachmentRequestFingerprint, fingerprint);
      stamps++; doc = { ...doc!, attachmentFileSyncOrigin: value }; return doc;
    },
    setUploadId: async (_owner: string, _id: string, uploadId: string) => { doc = { ...doc!, uploadId }; return doc; }
  };
  const service = createAttachmentService({ store, now: () => now, customMongoActive: () => false, getS3: () => noopS3({ createMultipartUpload: async () => {
    assert.deepEqual(doc?.attachmentFileSyncOrigin, origin, 'path persisted before any multipart authority'); creates++; return { uploadId: 'mpu' };
  } }) });
  const input = { requestId: 'sync-operation', filename: 'search.svg', contentType: 'application/octet-stream', sizeBytes: 494, purpose: 'file', fileSyncOrigin: origin };
  assert.equal((await service.start('user-1', input)).ok, true);
  assert.equal(creates, 1);
  // Simulate bytes ready but logical-file publication failed, then a resumed
  // pre-contract queued operation explicitly resupplies its saved origin.
  doc = { ...doc!, attachmentState: 'ready', attachmentExpiresAt: undefined, attachmentFileSyncOrigin: undefined };
  assert.equal((await service.start('user-1', input)).ok, true);
  assert.equal(stamps, 1); assert.deepEqual(doc.attachmentFileSyncOrigin, origin); assert.equal(creates, 1);
  assert.equal((await service.start('user-1', { ...input, fileSyncOrigin: { ...origin, localRootId: 'different-root' } })).ok, false);
  assert.equal((await service.start('other-owner', input)).ok, false);
  assert.equal((await service.start('user-1', input)).ok, true);
  assert.equal(stamps, 1); assert.equal(creates, 1);
});

test('message shares preserve more than 25 opaque attachments while rejecting duplicates and wrong purpose', async () => {
 const docs = Array.from({ length: 41 }, (_, index) => attachmentDoc({
  shareId: `shared-file-${index}`, attachmentState: 'ready', attachmentPurpose: 'message', uploadId: undefined,
  crystal: { name: `${index}.custom`, size: 10, contentType: 'application/x-custom', mediaKind: 'file' }
 }));
 const service = createAttachmentService({ store: { getOwnedMany: async () => docs } as any, now: () => now, customMongoActive: () => false });
 const ids = docs.map(doc => doc.shareId);
 const result = await service.inspectForMessage('user-1', ids, 'message-1');
 assert.equal(result.ok, true);
 if (result.ok) assert.deepEqual(result.attachments.map(file => file.id), ids);
 assert.equal((await service.inspectForMessage('user-1', [...ids, ids[0]], 'message-1')).ok, false);
 docs[40].attachmentPurpose = 'post';
 assert.equal((await service.inspectForMessage('user-1', ids, 'message-1')).ok, false);
});

test('multipart planning accepts files beyond the old5TiB product cap and reports only the current S3 part ceiling', async () => {
 const beyondOldCap = 5 * 1024 ** 4 + 1;
 const plan = attachmentPartPlan(beyondOldCap);
 assert.ok(plan.partCount <= 10000); assert.ok(plan.partSizeBytes <= ATTACHMENT_MAX_PART_BYTES);
 const maximum = attachmentPartPlan(ATTACHMENT_MAX_OBJECT_BYTES);
 assert.equal(maximum.partCount, 10000); assert.equal(maximum.partSizeBytes, ATTACHMENT_MAX_PART_BYTES);
 assert.throws(() => attachmentPartPlan(ATTACHMENT_MAX_OBJECT_BYTES + 1), /too large/);
 let reserved = false;
 const service = createAttachmentService({ store: { reservePending: async () => { reserved = true; throw Error('must not reserve'); } } as any });
 const overProtocol = await service.start('user-1', { purpose: 'post', filename: 'large.custom', contentType: 'application/octet-stream', sizeBytes: ATTACHMENT_MAX_OBJECT_BYTES + 1 });
 assert.equal(overProtocol.ok, false); assert.equal(reserved, false);
 if (!overProtocol.ok) assert.match(overProtocol.error, /S3 multipart ceiling/);
});

test('local provider mints HTTPS native targets only after exact owner and version verification', async () => {
	const { mkdtemp, rm } = await import('node:fs/promises');
	const { tmpdir } = await import('node:os');
	const { join } = await import('node:path');
	const { createHash } = await import('node:crypto');
	const { createLocalAttachmentStorage } = await import('./localAttachmentStorage');
	const { attachmentContentVersion } = await import('./contentFingerprint');
	const directory = await mkdtemp(join(tmpdir(), 'tt-local-native-target-'));
	try {
		const clock = new Date();
		const local = createLocalAttachmentStorage({ directory, origin: 'https://localhost:28471' }, () => clock.getTime());
		const bytes = Buffer.from('exact local range bytes');
		const objectKey = 'objects/attachment-1';
		const { uploadId } = await local.createMultipartUpload({ objectKey, attachmentId: 'attachment-1' });
		const signed = await local.signUploadPart({ objectKey, uploadId, partNumber: 1, checksumSha256: createHash('sha256').update(bytes).digest('base64'), contentLength: bytes.length });
		assert.equal((await local.handleRequest(new Request(signed.url, { method: 'PUT', body: bytes, headers: signed.headers }))).status, 200);
		const { versionId } = await local.completeMultipartUpload({ objectKey, uploadId, parts: await local.listParts({ objectKey, uploadId }) });
		const doc = attachmentDoc({ attachmentPurpose: 'file', attachmentState: 'ready', attachmentExpiresAt: undefined, objectVersionId: versionId, objectSizeBytes: bytes.length });
		const service = createAttachmentService({ store: { getById: async () => doc } as any, now: () => clock, customMongoActive: () => false, getS3: () => local });
		const range = { version: attachmentContentVersion(doc.shareId, objectKey, versionId), offset: 2, length: 7 };
		for (const viewer of [null, { id: 'other-account' }]) {
			const denied = await service.downloadTarget(viewer, doc.shareId, range);
			assert.equal(denied.ok, false);
			if (!denied.ok) assert.equal(denied.status, viewer ? 404 : 400);
		}
		const result = await service.downloadTarget({ id: doc.ownerId }, doc.shareId, range);
		assert.equal(result.ok, true);
		if (result.ok) {
			assert.equal(new URL(result.target.url).protocol, 'https:');
			const response = await local.handleRequest(new Request(result.target.url, { headers: result.target.headers }));
			assert.equal(response.status, 206);
			assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(2, 9));
			assert.equal((await local.handleRequest(new Request(result.target.url))).status, 403);
		}
	} finally { await rm(directory, { recursive: true, force: true }); }

});

test('a legacy file finalizer cannot delete a version that consolidation moved behind another logical reference', async () => {
  for (const deletingOrigin of [false, true]) {
    const original = attachmentDoc({ attachmentPurpose: 'file', attachmentState: 'finalizing' });
    const retiringOrigin = { ...original, attachmentState: 'deleting' as const, objectVersionId: 'stored-version', uploadId: undefined,
      attachmentBlob: { id: 'blob-' + 'a'.repeat(64), objectAttachmentId: original.shareId, objectVersionId: 'stored-version' } };
    let reads = 0, renewals = 0, deletions = 0;
    const service = createAttachmentService({
      store: {
        getOwned: async () => ++reads === 1 ? original : deletingOrigin ? retiringOrigin : null,
        claimFinalizing: async () => ({ doc: original, acquired: true }),
        renewFinalizing: async () => ++renewals === 1 ? original : null,
        removeDeleting: async () => { throw Error('stale finalizer cannot remove a logical reference'); }
      } as any,
      getS3: () => noopS3({
        listParts: async () => [
          { partNumber: 1, etag: 'one', sizeBytes: 8 * 1024 * 1024, checksumSha256: checksum(1) },
          { partNumber: 2, etag: 'two', sizeBytes: 2 * 1024 * 1024, checksumSha256: checksum(2) }
        ],
        completeMultipartUpload: async () => ({ versionId: 'stored-version' }),
        deleteObject: async () => { deletions++; }
      })
    });
    const result = await service.complete(original.ownerId, { uploadId: original.shareId });
    assert.ok(result.ok === false && result.code === 'finalization_lease_lost');
    assert.equal(deletions, 0);
  }
});

test('provider-confirmed parts survive budget rounds and host reconstruction using real stored bytes', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'tt-resume-parts-'));
 try {
  let storage = createLocalAttachmentStorage({directory},()=>now.getTime()); const objectKey='objects/attachment-1';
  const {uploadId}=await storage.createMultipartUpload({objectKey,attachmentId:'attachment-1'});
  const chunks=[Buffer.alloc(8*1024*1024,17),Buffer.alloc(8*1024*1024,29),Buffer.alloc(71,43)];
  const doc=attachmentDoc({uploadId,objectSizeBytes:chunks.reduce((n,b)=>n+b.length,0)}),sent:number[]=[],charged:number[]=[];
  for(let round=0;round<3;round++) {
   storage=createLocalAttachmentStorage({directory},()=>now.getTime());
   const service=createAttachmentService({now:()=>now,getS3:()=>storage,store:{getOwned:async(owner:string,id:string)=>owner==='user-1'&&id===doc.shareId?doc:null,markPartsIssued:async()=>attachmentDoc()} as any});
   let remaining=8*1024*1024;
   for(const [i,bytes] of chunks.entries()) {
    const r=await service.signParts('user-1',{uploadId:doc.shareId,reconcileAcceptedParts:true,parts:[{partNumber:i+1,checksumSha256:createHash('sha256').update(bytes).digest('base64')}]});
    assert.equal(r.ok,true);if(!r.ok)throw Error('Reconciliation failed');const p=r.parts[0];
    if(p.alreadyUploaded===true)continue;
    if(bytes.length>remaining)break;
    const response=await storage.handleRequest(new Request(new URL(p.url as string,'http://storage.test'),{method:'PUT',headers:{...(p.headers as Record<string,string>),'content-length':String(bytes.length)},body:bytes}));
    assert.equal(response.status,200);sent.push(i+1);charged.push(bytes.length);remaining-=bytes.length;
   }
  }
  assert.deepEqual(sent,[1,2,3],'no accepted part is retransmitted across allowance waits or reconstructed hosts');
  assert.deepEqual(charged,chunks.map(b=>b.length),'verified skips add zero payload bytes');
  const legacyService=createAttachmentService({now:()=>now,getS3:()=>storage,store:{getOwned:async()=>doc,markPartsIssued:async()=>doc} as any});
  const legacy=await legacyService.signParts('user-1',{uploadId:doc.shareId,parts:[{partNumber:1,checksumSha256:createHash('sha256').update(chunks[0]).digest('base64')}]});
  assert.equal(legacy.ok,true);if(!legacy.ok)throw Error('Legacy signing refused');
  assert.equal(legacy.parts[0].alreadyUploaded,undefined);
  // A pre-upgrade caller ignores the additive flag. Its unchanged full-size
  // signed grant still accepts the full PUT; no zero-byte admission was issued.
  const oldPut=await storage.handleRequest(new Request(new URL(legacy.parts[0].url as string,'http://storage.test'),{method:'PUT',headers:{...(legacy.parts[0].headers as Record<string,string>),'content-length':String(chunks[0].length)},body:chunks[0]}));
  assert.equal(oldPut.status,200);
  const parts=await storage.listParts({objectKey,uploadId});const completed=await storage.completeMultipartUpload({objectKey,uploadId,parts});
  const signed=await storage.signDownload({objectKey,versionId:completed.versionId,contentType:'application/octet-stream',contentDisposition:'attachment'});
  const result=await storage.handleRequest(new Request(new URL(signed.url,'http://storage.test')));assert.equal(result.status,200);
  assert.equal(createHash('sha256').update(Buffer.from(await result.arrayBuffer())).digest('hex'),createHash('sha256').update(Buffer.concat(chunks)).digest('hex'));
 } finally {await rm(directory,{recursive:true,force:true});}
});

test('reconciliation fails closed for malformed or unavailable proof and reservation changes', async()=>{
 const row={partNumber:1,sizeBytes:8*1024*1024,checksumSha256:checksum(1),etag:'one'},body={uploadId:'attachment-1',reconcileAcceptedParts:true,parts:[{partNumber:1,checksumSha256:checksum(1)}]};
 for(const rows of [[row,row],[{...row,sizeBytes:1}],[{...row,checksumSha256:''}]]){
  let signed=0;const service=createAttachmentService({now:()=>now,store:{markPartsIssued:async()=>attachmentDoc()} as any,getS3:()=>noopS3({listParts:async()=>rows,signUploadPart:async()=>{signed++;throw Error('must not sign');}})});
  assert.equal((await service.signParts('user-1',body)).ok,false);assert.equal(signed,0);
 }
 let live=true,signed=0;
 const service=createAttachmentService({now:()=>now,store:{getOwned:async()=>live?attachmentDoc():null,markPartsIssued:async()=>attachmentDoc()} as any,getS3:()=>noopS3({listParts:async()=>{live=false;return[row]},signUploadPart:async()=>{signed++;throw Error('must not sign');}})});
 assert.equal((await service.signParts('user-1',body)).ok,false);assert.equal(signed,0);
 const unavailable=createAttachmentService({now:()=>now,store:{markPartsIssued:async()=>attachmentDoc()} as any,getS3:()=>noopS3({listParts:async()=>{throw Error('provider unavailable')}})});
 const result=await unavailable.signParts('user-1',body);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.status,503);
});

test('legacy signing remains available without provider proof while opt-in lookup failures are retryable',async()=>{
 let lookups=0;const service=createAttachmentService({now:()=>now,store:{markPartsIssued:async()=>attachmentDoc()} as any,getS3:()=>noopS3({listParts:async()=>{lookups++;throw Error('ListParts unavailable')}})});
 const body={uploadId:'attachment-1',parts:[{partNumber:1,checksumSha256:checksum(1)}]};
 const legacy=await service.signParts('user-1',body);assert.equal(legacy.ok,true);assert.equal(lookups,0);
 if(legacy.ok){assert.equal(legacy.parts[0].alreadyUploaded,undefined);assert.equal(typeof legacy.parts[0].url,'string');}
 const guarded=await service.signParts('user-1',{...body,reconcileAcceptedParts:true});assert.equal(guarded.ok,false);assert.equal(lookups,1);if(!guarded.ok)assert.equal(guarded.status,503);
 for(const flag of [null,'true',1])assert.equal((await service.signParts('user-1',{...body,reconcileAcceptedParts:flag})).ok,false);
});

test('opted-in acceptance refuses expiry and revoked authority after provider awaits',async()=>{
 const row={partNumber:1,sizeBytes:8*1024*1024,checksumSha256:checksum(1),etag:'one'};
 const body={uploadId:'attachment-1',reconcileAcceptedParts:true,parts:[{partNumber:1,checksumSha256:checksum(1)}]};
 let clock=now.getTime(),signed=0;
 const expired=createAttachmentService({now:()=>new Date(clock),store:{markPartsIssued:async()=>attachmentDoc()} as any,getS3:()=>noopS3({listParts:async()=>{clock=now.getTime()+60001;return[row]},signUploadPart:async()=>{signed++;throw Error('must not sign')}})});
 const expiry=await expired.signParts('user-1',body);assert.equal(expiry.ok,false);if(!expiry.ok)assert.equal(expiry.status,410);assert.equal(signed,0);
 let revoked=false;
 const denied=createAttachmentService({now:()=>now,store:{markPartsIssued:async()=>attachmentDoc()} as any,getS3:()=>noopS3({listParts:async()=>{revoked=true;return[row]},signUploadPart:async()=>{signed++;throw Error('must not sign')}})});
 const authority={expiresAt:new Date(now.getTime()+60000),expectedFingerprint:{algorithm:'sha256-parts-v1' as const,partSizeBytes:8*1024*1024,partCount:2,sha256:'a'.repeat(64)},check:async()=>revoked?{ok:false as const,status:403,error:'revoked'}:undefined};
 const result=await denied.signParts('user-1',body,authority);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.status,403);assert.equal(signed,0);
});
