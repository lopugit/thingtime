import { useLocalApiView } from '~/local-workspace/LocalApiView';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { attachmentSourcePreview, isAttachmentSourceFile, readAttachmentSlice } from './attachmentFileSource';
import { attachmentCountLimit } from '~/schemas/attachmentLimits';
import { withAttachmentRateLimitRetry } from './attachmentRateLimitRetry';
import { HeicImageError, isHeicImage, prepareHeicImage } from './heicImage';
import { requireSubspaceMediaCapabilities } from '~/utils/subspaceMediaCapabilities';
import React from 'react';

import { useApi, type ThingRequestOptions } from '~/hooks/useApi';
import { useDataPlane } from '~/hooks/useDataPlane';
import { resolveDesktopFileUpload } from './desktopAttachmentUpload';
import {
	attachmentCleanupAction,
	attachmentCompleteRetryPhase,
	attachmentSnapshot,
	attachmentUploadError,
	attachmentUploadFailurePhase,
	canonicalLinkedMediaUrl,
	dedupeSelectedFiles,
	linkedMediaKindForUrl,
	linkedMediaNameForUrl,
	localFileMediaKind,
	multipartPartRange,
	normalizePublicAttachment
} from './attachmentUiCore';
import type { AttachmentUploadOptions, ComposerAttachmentUpload, PublicAttachment, SignedUploadPart } from './attachmentTypes';
import { registerAttachmentDraftCleanup } from './attachmentDraftCleanup';

const MAX_CONCURRENT_FILES = 3;
const PART_SIGNATURE_BATCH = 3;

const localUploadId = () =>
	typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
		? crypto.randomUUID()
		: `upload-${Date.now()}-${Math.random().toString(16).slice(2)}`;

// Legacy-image seed ids are LOCAL placeholders (never known to the server) —
// the composer swaps them for freshly minted linked-attachment ids at save.
export const LEGACY_LINKED_SEED_ID_PREFIX = 'legacyurl-';
export const isLegacyLinkedSeedId = (id: string): boolean => id.startsWith(LEGACY_LINKED_SEED_ID_PREFIX);

// Best-effort browser probe for extensionless URLs: an <img> load/error tells
// image-vs-not without CORS (pixels stay unreadable, events still fire).
const probeLinkedImage = (url: string): Promise<boolean> =>
	new Promise((resolve) => {
		if (typeof Image === 'undefined') {
			resolve(true);
			return;
		}
		const img = new Image();
		let settled = false;
		const settle = (loaded: boolean) => {
			if (settled) return;
			settled = true;
			resolve(loaded);
		};
		const timer = setTimeout(() => settle(true), 8000); // slow hosts stay images (legacy default)
		img.onload = () => {
			clearTimeout(timer);
			settle(true);
		};
		img.onerror = () => {
			clearTimeout(timer);
			settle(false);
		};
		img.referrerPolicy = 'no-referrer';
		img.src = url;
	});

const linkedSeedEntry = (url: string): ComposerAttachmentUpload | null => {
	const canonical = canonicalLinkedMediaUrl(url);
	if (!canonical) return null;
	const name = linkedMediaNameForUrl(canonical);
	const detected = linkedMediaKindForUrl(canonical);
	const mediaKind = detected === 'file' ? 'file' : 'image'; // legacy crystal.images were images
	const localId = localUploadId();
	return {
		localId,
		file: new File([], name),
		previewUrl: mediaKind === 'file' ? null : canonical,
		status: 'ready',
		progress: 100,
		uploadId: null,
		attachment: {
			id: `${LEGACY_LINKED_SEED_ID_PREFIX}${localId}`,
			name,
			size: 0,
			contentType: 'application/octet-stream',
			mediaKind,
			url: canonical
		},
		error: null,
		failedAt: null,
		linked: { url: canonical, legacySeed: true }
	};
};

const sha256Base64 = async (blob: Blob): Promise<string> => {
	const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
};

const putSignedPart = (
	part: SignedUploadPart,
	body: Blob,
	onProgress: (loaded: number) => void,
	onXhr: (xhr: XMLHttpRequest | null) => void
): Promise<void> =>
	new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		onXhr(xhr);
		xhr.open('PUT', part.url);
		Object.entries(part.headers || {}).forEach(([key, value]) => xhr.setRequestHeader(key, value));
		xhr.upload.onprogress = (event) => onProgress(event.lengthComputable ? event.loaded : 0);
		xhr.onerror = () => {
			onXhr(null);
			reject(new Error('upload failed'));
		};
		xhr.onabort = () => {
			onXhr(null);
			reject(new DOMException('Upload cancelled', 'AbortError'));
		};
		xhr.onload = () => {
			onProgress(body.size);
			onXhr(null);
			if (xhr.status >= 200 && xhr.status < 300) resolve();
			else reject(new Error(`upload status ${xhr.status}`));
		};
		// Clear this exact XHR before resolving. Waiting for `loadend` can race
		// the async loop: the next part may install its XHR first, then the prior
		// part's loadend would erase that newer cancellation handle.
		// Keep the Blob's type empty and set only the exact signed checksum header.
		// Adding Content-Type here would invalidate signatures that did not sign it.
		xhr.send(body);
	});

type QueueEntry = {
	localId: string;
	file: File;
	attempt: number;
	completeOnly?: boolean;
	resumeExisting?: boolean;
	signal?: AbortSignal;
};

type UploadPlan = { uploadId: string; partSizeBytes: number; partCount: number; scope?: ThingRequestOptions };

export const useAttachmentUploads = (
	ownerId: string | null | undefined,
	onCleanupError?: (message: string) => void,
	onSelectionError?: (message: string) => void,
	preserveReadyOnUnmount = false,
	onCleanupDeferred?: () => void,
	options: AttachmentUploadOptions = {}
) => {
	const workspace = useWorkspaceUser();
	const uploadPurpose = options.purpose ?? 'post';
	const saveOnDevice = !useLocalApiView().cloudOnly && workspace?.id === ownerId && (workspace?.localOnly === true || ['post','comment'].includes(uploadPurpose));
	const prepareLocalImage = options.prepareLocalImage;
	// Archive imports promise byte-for-byte fidelity; ordinary media selections are normalized.
	const convertHeic = options.selectionScope !== 'transfer';
	const purposeForFileRef = React.useRef(options.purposeForFile);
	purposeForFileRef.current = options.purposeForFile;
	// An import uploads every file of its archive: how many an import may carry
	// is the account's tier setting (transferFiles), checked by the server.
	const maxFiles = options.selectionScope === 'transfer'
		? Number.POSITIVE_INFINITY
		: Number.isSafeInteger(options.maxFiles)
			? Math.max(1, Math.min(attachmentCountLimit(uploadPurpose), Number(options.maxFiles)))
			: attachmentCountLimit(uploadPurpose);
	const imageOnly = options.imageOnly === true;
	const configuredMaxBytes = Number.isSafeInteger(options.maxBytesPerFile) && Number(options.maxBytesPerFile) > 0 ? Number(options.maxBytesPerFile) : null;
	const maxBytesPerFile = configuredMaxBytes;
	const allowedContentTypes = React.useMemo(
		() => (options.allowedContentTypes?.length ? new Set(options.allowedContentTypes.map((value) => value.toLowerCase())) : null),
		[options.allowedContentTypes]
	);
	const uploadErrorContextRef = React.useRef({
		remainingBytes: options.remainingBytes,
		storageStatus: options.storageStatus
	});
	uploadErrorContextRef.current = {
		remainingBytes: options.remainingBytes,
		storageStatus: options.storageStatus
	};
	const api = useApi();
	const apiRef = React.useRef(api.v1.attachments);
	apiRef.current = api.v1.attachments;

	// Legacy crystal.images seeds mount as READY local linked entries whose
	// synthetic ids are pre-committed — cleanup must never fire a server delete
	// for an id the server has never seen.
	const [seedEntries] = React.useState<ComposerAttachmentUpload[]>(() =>
		(options.initialLinkedSeeds || []).flatMap((url) => {
			const entry = linkedSeedEntry(url);
			return entry ? [entry] : [];
		})
	);
	const [uploads, setUploads] = React.useState<ComposerAttachmentUpload[]>(seedEntries);
	const uploadsRef = React.useRef(uploads);
	// Mutators advance this queue synchronously before publishing React state.
	// A concurrent render may observe an older state snapshot; copying that
	// snapshot back here would resurrect Waiting/Verifying after completion.
	const mountedRef = React.useRef(true);
	const ownerRef = React.useRef(ownerId ?? null);
	const attemptsRef = React.useRef(new Map<string, number>(seedEntries.map((entry) => [entry.localId, 1])));
	const activeXhrsRef = React.useRef(new Map<string, XMLHttpRequest>());
	const activeRequestsRef = React.useRef(new Map<string, AbortController>());
	const committedAttachmentIdsRef = React.useRef(new Set<string>(seedEntries.flatMap((entry) => (entry.attachment ? [entry.attachment.id] : []))));
	const uploadPlansRef = React.useRef(new Map<string, UploadPlan>());
	const preserveReadyOnUnmountRef = React.useRef(preserveReadyOnUnmount);
	preserveReadyOnUnmountRef.current = preserveReadyOnUnmount;
	const queueRef = React.useRef<QueueEntry[]>([]);
	const runningRef = React.useRef(0);
	const pumpRef = React.useRef<() => void>(() => {});

	const cleanupUpload = React.useCallback((upload: ComposerAttachmentUpload) => {
		if (prepareLocalImage) return null;
		const action = attachmentCleanupAction(upload, committedAttachmentIdsRef.current);
		if (action?.kind === 'delete') return apiRef.current.remove({ id: action.attachmentId });
		if (action?.kind === 'abort') return apiRef.current.uploads.abort({ uploadId: action.uploadId }, uploadPlansRef.current.get(upload.localId)?.scope);
		return null;
	}, [prepareLocalImage]);

	const isCurrent = React.useCallback((localId: string, attempt: number) => mountedRef.current && attemptsRef.current.get(localId) === attempt, []);

	const patchUpload = React.useCallback(
		(localId: string, attempt: number, patch: Partial<ComposerAttachmentUpload>) => {
			if (!isCurrent(localId, attempt)) return;
			const next = uploadsRef.current.map((upload) => (upload.localId === localId ? { ...upload, ...patch } : upload));
			uploadsRef.current = next;
			setUploads(next);
		},
		[isCurrent]
	);

	const completeUpload = React.useCallback(
		async (localId: string, uploadId: string, attempt: number, signal?: AbortSignal) => {
			patchUpload(localId, attempt, { status: 'finalizing', progress: 100, error: null, failedAt: null });
			try {
				const response = await withAttachmentRateLimitRetry(() => apiRef.current.uploads.complete({ uploadId }, { ...uploadPlansRef.current.get(localId)?.scope, signal }), signal);
				if (!isCurrent(localId, attempt)) return;
				const attachment = normalizePublicAttachment(response?.attachment);
				if (!attachment) throw new Error('invalid attachment projection');
				patchUpload(localId, attempt, { status: 'ready', attachment, progress: 100, uploadId, error: null, failedAt: null });
			} catch (error) {
				if (!isCurrent(localId, attempt)) return;
				// Only the server paths that explicitly CAS finalizing -> pending may
				// safely re-upload parts. Other 409s deliberately leave finalization in
				// progress, so retry must poll/complete instead of calling /parts.
				patchUpload(localId, attempt, {
					status: 'error',
					error: attachmentUploadError(error, 'complete'),
					failedAt: attachmentCompleteRetryPhase(error)
				});
			}
		},
		[isCurrent, patchUpload]
	);

	const runUpload = React.useCallback(
		async ({ localId, file, attempt, completeOnly, resumeExisting, signal }: QueueEntry) => {
			if (!isCurrent(localId, attempt) || signal?.aborted) return;
			const controller = new AbortController();
			const selectedApi = apiRef.current;
			const abort = () => controller.abort(signal?.reason);
			signal?.addEventListener('abort', abort, { once: true });
			activeRequestsRef.current.set(localId, controller);
			const existing = uploadsRef.current.find((upload) => upload.localId === localId);
			const purpose = existing?.purpose ?? uploadPurpose;
			if (completeOnly && existing?.uploadId) {
				await completeUpload(localId, existing.uploadId, attempt, controller.signal);
				signal?.removeEventListener('abort', abort);
				if (activeRequestsRef.current.get(localId) === controller) activeRequestsRef.current.delete(localId);
				return;
			}

			const savedPlan = uploadPlansRef.current.get(localId);
			const canResume = resumeExisting === true && !!existing?.uploadId && !!savedPlan && savedPlan.uploadId === existing.uploadId;
			patchUpload(localId, attempt, {
				status: canResume ? 'uploading' : 'preparing',
				progress: 0,
				error: null,
				failedAt: null,
				attachment: null
			});
			let uploadId: string | null = canResume ? savedPlan.uploadId : null;
			let partSizeBytes = canResume ? savedPlan.partSizeBytes : 0;
			let partCount = canResume ? savedPlan.partCount : 0;
			try {
				if (isAttachmentSourceFile(file) && !existing?.previewUrl) {
					// A native preview is a bounded thumbnail, never the original file.
					const preview = await attachmentSourcePreview(file).catch(() => null);
					if (!isCurrent(localId, attempt) || controller.signal.aborted) return;
					if (preview) patchUpload(localId, attempt, { previewUrl: URL.createObjectURL(preview), previewContentType: preview.type });
				}
				if (convertHeic && !prepareLocalImage && !isAttachmentSourceFile(file) && isHeicImage(file)) {
					file = await prepareHeicImage(file);
					if (!isCurrent(localId, attempt) || controller.signal.aborted) return;
					if (maxBytesPerFile && file.size > maxBytesPerFile)
						throw new HeicImageError(`The converted photo exceeds ${Math.round(maxBytesPerFile / 1024)} KiB. Choose a smaller photo.`);
					if (!prepareLocalImage) {
						const previewUrl = URL.createObjectURL(file);
						if (existing?.previewUrl) URL.revokeObjectURL(existing.previewUrl);
						patchUpload(localId, attempt, { file, previewUrl });
					}
				}
				if (prepareLocalImage) {
					const previewUrl = await prepareLocalImage(file);
					if (!isCurrent(localId, attempt) || controller.signal.aborted) return;
					const previous = uploadsRef.current.find((upload) => upload.localId === localId)?.previewUrl;
					if (previous) URL.revokeObjectURL(previous);
					patchUpload(localId, attempt, { file, previewUrl, status: 'ready', progress: 100 });
					return;
				}
				if (saveOnDevice) {
					if (!['post', 'comment', 'file'].includes(purpose)) throw new Error('This attachment target requires its account service.');
					controller.signal.throwIfAborted();
					const result = await selectedApi.saveLocalFile({ requestId: localId, name: file.name, contentType: file.type || 'application/octet-stream', bytes: file, purpose: purpose as 'post' | 'comment' | 'file' }, { signal: controller.signal });
					const attachment = normalizePublicAttachment(result?.attachment);
					if (!attachment) throw new Error('Invalid local attachment metadata');
					if (!isCurrent(localId, attempt)) { void selectedApi.remove({ id: attachment.id }).catch(() => {}); return; }
					patchUpload(localId, attempt, { status: 'ready', attachment, progress: 100, uploadId: null, error: null, failedAt: null });
					return;
				}
				const desktop = purpose === 'file' && ownerId ? await resolveDesktopFileUpload(ownerId) : null;
				controller.signal.throwIfAborted();
				if (canResume && savedPlan?.scope?.expectedApiOrigin !== desktop?.scope.expectedApiOrigin)
					throw new Error('The selected API server changed.');
				if (!canResume) {
          if (purpose === 'subspace-icon' || purpose === 'subspace-banner') {
            await requireSubspaceMediaCapabilities();
            if (controller.signal.aborted) return;
          }
					const response = await withAttachmentRateLimitRetry(() => apiRef.current.uploads.create(
						{
							requestId: localId,
							filename: file.name,
							contentType: file.type || 'application/octet-stream',
							sizeBytes: file.size,
							...(attachmentSourceLivePhoto(existing?.sourceFile || file) ? { livePhoto: attachmentSourceLivePhoto(existing?.sourceFile || file) } : {}),
							...(purpose === 'post' ? {} : { purpose })
						},
						{ ...desktop?.scope, signal: controller.signal }
					), controller.signal);
					const prepared = response?.upload;
					uploadId = typeof prepared?.id === 'string' ? prepared.id : null;
					partSizeBytes = Number(prepared?.partSizeBytes);
					partCount = Number(prepared?.partCount);
					const readyEmptyFile = file.size === 0 && prepared?.state === 'ready' && partCount === 0;
					if (!uploadId || !Number.isSafeInteger(partSizeBytes) || partSizeBytes <= 0 || !Number.isSafeInteger(partCount) || (partCount <= 0 && !readyEmptyFile)) {
						throw new Error('invalid upload plan');
					}
					uploadPlansRef.current.set(localId, { uploadId, partSizeBytes, partCount, scope: desktop?.scope });
					if (!isCurrent(localId, attempt)) {
						void apiRef.current.uploads.abort({ uploadId }, desktop?.scope).catch(() => {});
						return;
					}
					patchUpload(localId, attempt, { uploadId, status: 'uploading' });
					if (prepared.state === 'ready') {
						await completeUpload(localId, uploadId, attempt, controller.signal);
						return;
					}
				}

				let committedBytes = 0;
				const progressState = { lastReported: -1 };
				const reportProgress = (loaded: number) => {
					const progress = Math.min(99, Math.round(((committedBytes + loaded) / file.size) * 100));
					if (progress === progressState.lastReported) return;
					progressState.lastReported = progress;
					patchUpload(localId, attempt, { progress });
				};
				if (desktop) {
					for (let partNumber = 1; partNumber <= partCount; partNumber++) {
						const range = multipartPartRange(partNumber, partSizeBytes, file.size);
						const body = await readAttachmentSlice(file, range.start, range.end, controller.signal);
						await desktop.put(uploadId!, partNumber, body, controller.signal, reportProgress);
						committedBytes += body.size;
					}
				} else {
					for (let first = 1; first <= partCount; first += PART_SIGNATURE_BATCH) {
						const last = Math.min(partCount, first + PART_SIGNATURE_BATCH - 1);
						const requested: Array<{ partNumber: number; checksumSha256: string }> = [];
						const bodies = new Map<number, Blob>();
						for (let partNumber = first; partNumber <= last; partNumber += 1) {
							if (!isCurrent(localId, attempt)) return;
							const range = multipartPartRange(partNumber, partSizeBytes, file.size);
							const body = await readAttachmentSlice(file, range.start, range.end, controller.signal);
							bodies.set(partNumber, body);
							requested.push({ partNumber, checksumSha256: await sha256Base64(body) });
						}

						const signedResponse = await withAttachmentRateLimitRetry(() => apiRef.current.uploads.parts({ uploadId: uploadId!, parts: requested }, { signal: controller.signal }), controller.signal);
						const signedParts = Array.isArray(signedResponse?.parts) ? (signedResponse.parts as SignedUploadPart[]) : [];
						if (signedParts.length !== requested.length) throw new Error('invalid signed parts');
						const signedByNumber = new Map(signedParts.map((part) => [part.partNumber, part]));

						for (let partNumber = first; partNumber <= last; partNumber += 1) {
							if (!isCurrent(localId, attempt)) return;
							const body = bodies.get(partNumber);
							const signed = signedByNumber.get(partNumber);
							if (!body || !signed) throw new Error('missing signed part');
							await putSignedPart(
								signed,
								body,
								reportProgress,
								(xhr) => {
									if (xhr) activeXhrsRef.current.set(localId, xhr);
									else activeXhrsRef.current.delete(localId);
								}
							);
							committedBytes += body.size;
						}
					}
				}

				await completeUpload(localId, uploadId, attempt, controller.signal);
			} catch (error) {
				if (!isCurrent(localId, attempt)) return;
				const phase = uploadId ? 'upload' : 'prepare';
				patchUpload(localId, attempt, {
					status: 'error',
					error: error instanceof HeicImageError || (saveOnDevice && error instanceof Error) ? error.message : attachmentUploadError(error, phase, {
						...uploadErrorContextRef.current,
						fileSizeBytes: file.size
					}),
					failedAt: attachmentUploadFailurePhase(error, phase)
				});
			} finally {
				signal?.removeEventListener('abort', abort);
				if (activeRequestsRef.current.get(localId) === controller) activeRequestsRef.current.delete(localId);
			}
		},
		[completeUpload, convertHeic, isCurrent, saveOnDevice, maxBytesPerFile, patchUpload, prepareLocalImage, uploadPurpose, ownerId]
	);

	pumpRef.current = () => {
		while (runningRef.current < MAX_CONCURRENT_FILES && queueRef.current.length) {
			const entry = queueRef.current.shift()!;
			if (!isCurrent(entry.localId, entry.attempt)) continue;
			runningRef.current += 1;
			void runUpload(entry).finally(() => {
				runningRef.current = Math.max(0, runningRef.current - 1);
				pumpRef.current();
			});
		}
	};

	const enqueue = React.useCallback((entry: QueueEntry) => {
		queueRef.current.push(entry);
		pumpRef.current();
	}, []);

	const addFilesInternal = React.useCallback(
		(files: File[], replaceExisting: boolean, signal?: AbortSignal) => {
			const current = replaceExisting ? [] : uploadsRef.current;
			const eligible = files.filter(
				(file) =>
					(!imageOnly || localFileMediaKind(file) === 'image') &&
					(!allowedContentTypes || allowedContentTypes.has(convertHeic && isHeicImage(file) ? 'image/png' : file.type.toLowerCase())) &&
					(!maxBytesPerFile || file.size <= maxBytesPerFile)
			);
			if (eligible.length < files.length) {
				onSelectionError?.(
					maxBytesPerFile
						? `Choose a supported ${imageOnly ? 'image' : 'file'} no larger than ${Math.round(maxBytesPerFile / 1024)} KiB.`
						: 'Choose a JPEG, PNG, GIF, WebP, AVIF, HEIC, or HEIF image.'
				);
			}
			const unique = dedupeSelectedFiles(current, eligible);
			const availableSlots = Math.max(0, maxFiles - current.length);
			const accepted = unique.slice(0, availableSlots);
			if (accepted.length < unique.length) {
				onSelectionError?.(maxFiles === 1 ? 'Choose one image for this profile field.' : `Posts can include up to ${maxFiles} attachments.`);
			}
			if (!accepted.length) return;

			if (replaceExisting) {
				for (const upload of uploadsRef.current) {
					attemptsRef.current.set(upload.localId, (attemptsRef.current.get(upload.localId) || 0) + 1);
					queueRef.current = queueRef.current.filter((entry) => entry.localId !== upload.localId);
					activeRequestsRef.current.get(upload.localId)?.abort();
					activeRequestsRef.current.delete(upload.localId);
					activeXhrsRef.current.get(upload.localId)?.abort();
					activeXhrsRef.current.delete(upload.localId);
					if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
					const cleanup = preserveReadyOnUnmountRef.current && upload.attachment ? null : cleanupUpload(upload);
					uploadPlansRef.current.delete(upload.localId);
					void cleanup
						?.then((result: any) => {
							if (result?.deferred === true) onCleanupDeferred?.();
						})
						.catch((error: unknown) => onCleanupError?.(attachmentUploadError(error, 'cleanup')));
				}
				uploadsRef.current = [];
				setUploads([]);
			}
			const next = accepted.map((file) => {
				const localId = localUploadId();
				const mediaKind = localFileMediaKind(file);
				const previewUrl = !isAttachmentSourceFile(file) && !isHeicImage(file) && (mediaKind === 'image' || mediaKind === 'video') ? URL.createObjectURL(file) : null;
				attemptsRef.current.set(localId, 1);
				return {
					purpose: purposeForFileRef.current?.(file) ?? uploadPurpose,
					localId,
					file,
					sourceFile: file,
					previewUrl,
					status: 'queued' as const,
					progress: 0,
					uploadId: null,
					attachment: null,
					error: null,
					failedAt: null
				};
			});
			const nextUploads = [...current, ...next];
			uploadsRef.current = nextUploads;
			setUploads(nextUploads);
			for (const upload of next) enqueue({ localId: upload.localId, file: upload.file, attempt: 1, signal });
		},
		[allowedContentTypes, cleanupUpload, convertHeic, enqueue, imageOnly, maxBytesPerFile, maxFiles, onCleanupDeferred, onCleanupError, onSelectionError, uploadPurpose]
	);

	const addFiles = React.useCallback((files: File[]) => addFilesInternal(files, false), [addFilesInternal]);
	const replaceFiles = React.useCallback((files: File[], signal?: AbortSignal) => addFilesInternal(files, true, signal), [addFilesInternal]);

	// Add media by external URL: append a linked entry, probe extensionless
	// URLs (image-or-file), mint through /api/v1/attachments/link, and land it
	// READY in the same list uploads use — so reorder, snapshot ordering,
	// markCommitted, and remove all treat it exactly like an uploaded file.
	// Duplicate URLs are allowed on purpose: each Add is its own attachment.
	// Returns synchronously (true = entry appended, mint continues async) so
	// the URL field can clear for the next link right away.
	const addLinkedUrl = React.useCallback(
		(rawUrl: string): boolean => {
			const url = canonicalLinkedMediaUrl(rawUrl);
			if (!url) {
				onSelectionError?.('Use a full http(s) media URL without spaces.');
				return false;
			}
			if (imageOnly || (uploadPurpose !== 'post' && uploadPurpose !== 'comment')) {
				onSelectionError?.('Linked media is not available here.');
				return false;
			}
			if (uploadsRef.current.length >= maxFiles) {
				onSelectionError?.(`Posts can include up to ${maxFiles} attachments.`);
				return false;
			}
			const localId = localUploadId();
			attemptsRef.current.set(localId, 1);
			const name = linkedMediaNameForUrl(url);
			const detected = linkedMediaKindForUrl(url);
			const entry: ComposerAttachmentUpload = {
				localId,
				file: new File([], name),
				previewUrl: detected === 'image' || detected === 'video' ? url : null,
				status: 'preparing',
				progress: 100,
				uploadId: null,
				attachment: null,
				error: null,
				failedAt: null,
				linked: { url }
			};
			const nextUploads = [...uploadsRef.current, entry];
			uploadsRef.current = nextUploads;
			setUploads(nextUploads);
			void (async () => {
				try {
					const demoteToFile = detected === 'probe' && !saveOnDevice ? !(await probeLinkedImage(url)) : false;
					if (!isCurrent(localId, 1)) return;
					const response = await apiRef.current.link({
						url,
						...(uploadPurpose === 'comment' ? { purpose: 'comment' as const } : {}),
						...(demoteToFile ? { mediaKind: 'file' as const } : {})
					});
					const attachment = normalizePublicAttachment(response?.attachment);
					if (!attachment) throw new Error('invalid attachment projection');
					if (!isCurrent(localId, 1)) {
						// the tile was removed (or the composer torn down) while the mint
						// was in flight — compensate so the just-minted draft doesn't sit
						// orphaned until the TTL reap
						void apiRef.current.remove({ id: attachment.id }).catch(() => {});
						return;
					}
					patchUpload(localId, 1, {
						status: 'ready',
						attachment,
						previewUrl: attachment.mediaKind === 'image' || attachment.mediaKind === 'video' ? url : null,
						error: null,
						failedAt: null
					});
				} catch (error) {
					if (!isCurrent(localId, 1)) return;
					// no resumable server state — remove and re-add is the retry
					patchUpload(localId, 1, { status: 'error', error: attachmentUploadError(error, 'prepare'), failedAt: 'terminal' });
				}
			})();
			return true;
		},
		[imageOnly, isCurrent, maxFiles, onSelectionError, patchUpload, saveOnDevice, uploadPurpose]
	);

	const retry = React.useCallback(
		async (localId: string) => {
			const upload = uploadsRef.current.find((entry) => entry.localId === localId);
			if (!upload || upload.status !== 'error' || upload.failedAt === 'terminal') return;
			const nextAttempt = (attemptsRef.current.get(localId) || 0) + 1;
			attemptsRef.current.set(localId, nextAttempt);
			activeRequestsRef.current.get(localId)?.abort();
			activeRequestsRef.current.delete(localId);
			activeXhrsRef.current.get(localId)?.abort();
			activeXhrsRef.current.delete(localId);
			const completeOnly = upload.failedAt === 'complete' && Boolean(upload.uploadId);
			const savedPlan = uploadPlansRef.current.get(localId);
			const resumeExisting = !completeOnly && !!upload.uploadId && !!savedPlan && savedPlan.uploadId === upload.uploadId;
			const nextUploads = uploadsRef.current.map((entry) =>
					entry.localId === localId
						? {
								...entry,
								status: 'queued' as const,
								progress: completeOnly ? 100 : 0,
								uploadId: entry.uploadId,
								error: null,
								failedAt: null
						  }
						: entry
			);
			uploadsRef.current = nextUploads;
			setUploads(nextUploads);
			if (!completeOnly && !resumeExisting && upload.uploadId) {
				patchUpload(localId, nextAttempt, {
					status: 'error',
					error: 'This upload can no longer resume. Remove the file, then add it again.',
					failedAt: 'upload'
				});
				return;
			}
			enqueue({ localId, file: upload.file, attempt: nextAttempt, completeOnly, resumeExisting });
		},
		[enqueue, patchUpload]
	);

	const retryAll = React.useCallback(() => {
		for (const upload of uploadsRef.current) {
			if (upload.status === 'error' && upload.failedAt !== 'terminal') void retry(upload.localId);
		}
	}, [retry]);

	const remove = React.useCallback(
		(localId: string) => {
			const upload = uploadsRef.current.find((entry) => entry.localId === localId);
			if (!upload) return;
			attemptsRef.current.set(localId, (attemptsRef.current.get(localId) || 0) + 1);
			queueRef.current = queueRef.current.filter((entry) => entry.localId !== localId);
			activeRequestsRef.current.get(localId)?.abort();
			activeRequestsRef.current.delete(localId);
			activeXhrsRef.current.get(localId)?.abort();
			activeXhrsRef.current.delete(localId);
			if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
			const next = uploadsRef.current.filter((entry) => entry.localId !== localId);
			uploadsRef.current = next;
			setUploads(next);
			const cleanup = preserveReadyOnUnmountRef.current && upload.attachment ? null : cleanupUpload(upload);
			uploadPlansRef.current.delete(localId);
			void cleanup
				?.then((result: any) => {
					if (result?.deferred === true) onCleanupDeferred?.();
				})
				.catch((error: unknown) => onCleanupError?.(attachmentUploadError(error, 'cleanup')));
		},
		[cleanupUpload, onCleanupDeferred, onCleanupError]
	);

	// Move one upload to another upload's position (the snapshot's attachmentIds
	// order follows this array, so this IS the order the server will store).
	const reorder = React.useCallback((sourceLocalId: string, targetLocalId: string) => {
		if (sourceLocalId === targetLocalId) return;
		const current = uploadsRef.current;
		const from = current.findIndex((upload) => upload.localId === sourceLocalId);
		const to = current.findIndex((upload) => upload.localId === targetLocalId);
		if (from < 0 || to < 0 || from === to) return;
		const next = [...current];
		const [moved] = next.splice(from, 1);
		next.splice(to, 0, moved);
		uploadsRef.current = next;
		setUploads(next);
	}, []);

	// Apply a whole new order (Reverse order, group moves). Only an exact
	// permutation of the current uploads lands, so an upload added or removed
	// since the caller read the list can never be dropped or duplicated.
	const applyOrder = React.useCallback((localIds: readonly string[]) => {
		const current = uploadsRef.current;
		const byId = new Map(current.map((upload) => [upload.localId, upload]));
		if (localIds.length !== current.length || new Set(localIds).size !== current.length) return;
		const next = localIds.map((localId) => byId.get(localId));
		if (next.some((upload) => !upload) || next.every((upload, index) => upload === current[index])) return;
		uploadsRef.current = next as ComposerAttachmentUpload[];
		setUploads(next as ComposerAttachmentUpload[]);
	}, []);

	const markCommitted = React.useCallback((attachmentIds: string[]) => {
		for (const id of attachmentIds) committedAttachmentIdsRef.current.add(id);
	}, []);

	// Reflect an owner annotate (title/description) the popover already
	// persisted server-side onto the matching READY upload's projection.
	// Writes the ref alongside the state like every other mutator: Retry all
	// and the XHR progress ticks read uploadsRef synchronously, so a functional
	// update here would let the next ref-based write rebuild from a stale array
	// and silently drop the annotation.
	const updateAttachment = React.useCallback((localId: string, attachment: PublicAttachment) => {
		const next = uploadsRef.current.map((upload) =>
			upload.localId === localId && upload.status === 'ready' && upload.attachment?.id === attachment.id ? { ...upload, attachment } : upload
		);
		uploadsRef.current = next;
		setUploads(next);
	}, []);

	const flushDraftsBeforeSessionChange = React.useCallback(async () => {
		const current = uploadsRef.current;
		if (!current.length) return;
		uploadsRef.current = [];
		queueRef.current = [];
		const operations: Array<Promise<unknown>> = [];
		for (const upload of current) {
			attemptsRef.current.set(upload.localId, (attemptsRef.current.get(upload.localId) || 0) + 1);
			activeRequestsRef.current.get(upload.localId)?.abort();
			activeXhrsRef.current.get(upload.localId)?.abort();
			if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
			const cleanup = preserveReadyOnUnmountRef.current && upload.attachment ? null : cleanupUpload(upload);
			if (cleanup) operations.push(cleanup);
		}
		activeRequestsRef.current.clear();
		activeXhrsRef.current.clear();
		uploadPlansRef.current.clear();
		setUploads([]);
		await Promise.allSettled(operations);
	}, [cleanupUpload]);

	React.useEffect(() => registerAttachmentDraftCleanup(flushDraftsBeforeSessionChange), [flushDraftsBeforeSessionChange]);

	React.useEffect(() => {
		const nextOwner = ownerId ?? null;
		if (ownerRef.current === nextOwner) return;
		ownerRef.current = nextOwner;
		for (const upload of uploadsRef.current) {
			attemptsRef.current.set(upload.localId, (attemptsRef.current.get(upload.localId) || 0) + 1);
			activeRequestsRef.current.get(upload.localId)?.abort();
			activeXhrsRef.current.get(upload.localId)?.abort();
			if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
			const cleanup = preserveReadyOnUnmountRef.current && upload.attachment ? null : cleanupUpload(upload);
			void cleanup?.catch(() => {});
		}
		queueRef.current = [];
		uploadPlansRef.current.clear();
		activeRequestsRef.current.clear();
		activeXhrsRef.current.clear();
		committedAttachmentIdsRef.current.clear();
		// Clear the ref with the state, exactly like flushDraftsBeforeSessionChange:
		// these drafts are already aborted and their previewUrls revoked, so a
		// ref-based write landing before the commit must not resurrect them.
		uploadsRef.current = [];
		setUploads([]);
	}, [cleanupUpload, ownerId]);

	React.useEffect(() => {
		mountedRef.current = true;
		const activeRequests = activeRequestsRef.current;
		const activeXhrs = activeXhrsRef.current;
		const uploadPlans = uploadPlansRef.current;
		return () => {
			mountedRef.current = false;
			// React StrictMode replays this effect in the same turn. A ref-based
			// incoming selection may already be uploading; abort only a real
			// unmount, after allowing that same instance to re-establish its effect.
			// isCurrent is false immediately; owner changes still abort synchronously.
			queueMicrotask(() => {
			if (mountedRef.current) return;
			queueRef.current = [];
			// Teardown intentionally reads the latest upload snapshot, not the one
			// captured when this mount-only effect was installed.
			// eslint-disable-next-line react-hooks/exhaustive-deps
			for (const upload of uploadsRef.current) {
				activeRequests.get(upload.localId)?.abort();
				activeXhrs.get(upload.localId)?.abort();
				if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
				if (!preserveReadyOnUnmountRef.current || !upload.attachment) {
					void cleanupUpload(upload)?.catch(() => {});
				}
			}
			activeRequests.clear();
			activeXhrs.clear();
			uploadPlans.clear();
			});
		};
	}, [cleanupUpload]);

	const snapshot = React.useMemo(() => attachmentSnapshot(uploads), [uploads]);

	return {
		uploads,
		addFiles,
		replaceFiles,
		addLinkedUrl,
		retry,
		retryAll,
		remove,
		reorder,
		applyOrder,
		markCommitted,
		updateAttachment,
		snapshot
	};
};
