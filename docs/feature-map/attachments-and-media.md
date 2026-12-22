# Attachments and media

Conditional file sync prerequisites reuse `attachmentStore.annotateOwnedAttachment`
and `managedPlacement.moveManagedContent`. Annotation 1.2.0 accepts optional
`expectedUpdatedAt` and returns the committed timestamp; bulk 1.6.0 accepts it
only for single-item moves and reports stale per-item status 409. Both manifests
must carry these versions. `accountTransport.client.ts` negotiates them;
`accountFiles.browser.test.ts` covers real concurrent edits, moves, private bytes
and canonical attachment cleanup. Durable metadata reconciliation now lives in `accountFileMetadata.ts`;
completed-file deletion now uses the durable queue described below; ordinary standalone file UI now uses the adapter below; existing owned-file byte retention now uses the checkpoint below; see [local workspaces](../local-workspaces.md#conditional-account-file-metadata--2026-10-16).

- Add a long image and a video in Photos, select Grid → 1 column, then use Gallery styling → Contain all. Verify the original proportions in Final View Preview. In the image pencil menu, edit the title and description alongside Fit, position, width, height, and aspect ratio. Save a cropped override, switch to Rows and Auto, and confirm the override follows that attachment after reordering. Reload the draft, publish, reopen the post in the feed and permalink, and verify the same settings after Edit and reload. Check the pencil and gallery controls at mobile width and confirm Cancel discards edits. Apply Reset all and confirm the original layout framing returns.


Photos pending source discovery uses transfer-admissions 1.8.0. The live exact
run writes sequenced metadata pages; full-owner `read-source-index` reads private
atomic source Things without a run handle after Pause/expiry. See
[the source-index contract](../sync-source-index.md), `sourceIndex.ts`, native
`PhotoSourceIndexOutbox`, and the source-index cases in the built transfer
admission fixture. Metadata never substitutes for verified Files publication.

`api.attachment-link` 1.1.0 accepts optional owner-scoped request IDs for
metadata-only post/comment links. Exact canonical URL/purpose/media-kind retries
return the same attachment and current version after binding, without renewing
draft expiry; changed requests conflict. `api.attachment-delete` 1.8.0 adds exact
request-ID/version/target cleanup for these links, retaining the existing small
accounted cancellation receipt on every cleanup path. The store transaction
keeps quota and identity together; URLs are never fetched by the server. See
`linkedAttachmentRequest.test.ts`, route/capability tests and the disposable
`scripts/linked-attachment-requests.integration.mts` real-API fixture.

Local post/comment linked galleries and normal Attach-by-URL selections now use
`local-workspace/attachments.ts` metadata markers and the ordinary importer,
composer and draft pipeline. URL rows never claim stored bytes. Mixed transfer
preserves annotations/order; copies get fresh identities. Account registration
reuses `AccountFileSync` claims and stable request IDs, verifies canonical receipts,
and waits before parent binding; conditional metadata edits and durable deletion
retain owner/target/content identity. Bound byte annotations use the same checks.
Known registered URL drafts/posts refresh without fetching external bytes;
unfamiliar server-only links and other managed targets retain their dedicated
online boundaries. Local API/draft/receipt tests pass; final-package native
acceptance is tracked in [linked-media evidence](../../artifacts/anonymous-local-first-2026-10-23/linked-media/README.md).

Ordinary iOS folder Backup uploads use independent `fileUploadPolicyVersion`
1.1.0 and saved v5 `uploadPolicy`; they share Photos device/folder budgets without
advertising CPU, scan or download enforcement. See
[iOS folder upload policy](../ios-folder-upload-policy.md), `uploadPolicy.test.ts`,
the folder cases in `photoSettingsRecovery.test.ts`, native scoped-policy tests
and `scripts/test-folder-upload-limits-ui.mjs`.

`attachments.ts` reconciles opted-in multipart retries through exact provider
part metadata (`api.attachment-upload-parts` 1.3 / transfer-admissions 1.7).
`privateS3.ts` uses a one-part lookup; `localAttachmentStorage.ts` exercises the
same boundary with real stored checksums. Native `NativeFileSession`, deferred
transport and browser `cloudTransport.ts` skip only verified accepted parts,
retain full legacy grants and final fingerprints, and preserve all hourly
consumption. Run attachment/provider, transport and capability tests plus native
multipart/session-owner race tests; exercise real multi-allowance resume after
host replacement before delivery.

Photos transfer settings are visible on the saved device/folder/config cards.
`PhotoTransferScopeControls` uses the iOS automation 1.6 native policy bridge;
`NativePhotoTransferPolicyStore`, `NativePhotoUploadBudget` and the background
admission calendar share device/folder limits across config workers. Config
policy remains in the canonical saved Thing. Run the visible saved-card browser
check and native scope/legacy-budget regressions. Closed transfer-admission
1.5.1 diagnostics distinguish actual configuration/destination changes from
permission, expiry and other transfer conflicts; raw server errors stay private.
`files/inventory.ts` queues exact-path observations behind two active snapshots
instead of rejecting concurrent Photos reservations (`api.files` 1.13.1).
Exercise five concurrent reserves through the built HTTP API, plus FIFO,
cancellation, access revalidation and deadline checks in `inventory.test.ts`.

iOS automatic setup uses native device pairing 1.2.0 to queue same-scope
status behind connection work with fresh authority and independent cancellation.
`MobileDeviceBridgeQueueTests` reproduces startup contention beyond the former
client delay; `syncEnrollmentRecoveryBusy.test.ts` exercises natural recovery
through durable admission. See [device sync configs](../device-sync-configs.md).
`folderSetupRecovery.ts` narrows only an unexecuted version-1 Two-way setup to
the exact saved deletion-disabled Backup. `syncJobJournal.ts` audits all scoped
execution stores and records the old job atomically with admission;
`folderSetupRecovery.test.ts` covers no-effects, Pause/CAS and storage failures.

Folder management and its sync configs share the editable device UI. Enrollment
and config-scoped activity live in `fileSync/`; shared file payloads use the
protected `attachments/attachmentBlobs.ts` lifecycle and
`attachments/attachmentBlobMaintenance.ts` historical migration. Logical reads
still authorize the attachment before resolving physical content. See
[device sync configs](../device-sync-configs.md) and the matching `TESTING.md`
checklist for quota, concurrent reference/deletion and installed-app acceptance.
Streaming publication fences are recorded by `streamingForegroundSync.ts` via
the final native/cloud publication hooks in `cloudSyncPort.client.ts` and
`cloudTransport.ts`, after staging. `nativeSyncTasks.client.ts` queues exact
saved-job recovery under the root lock; `syncJobJournal.ts` preserves the job ID
and requires the normal worker validation before effects.
An approved native Photos upload that carries direct publication marks the
original ID immediately before that native request, after its source and
authority checks. A later browser metadata replay does not mark it twice.
Ordinary byte-only native staging retains the final publication hook.
For a legacy marked file upload whose source changed, `files.ts` can occupy its
original Timeline operation ID with a terminal no-effect receipt. The client
requires `api.files` 1.13.0, validates the exact file ID, operation ID and
expected revision, and retains the journal on missing, pending or refused
responses. The fence is owner-authorized and accounted through the normal
Timeline transaction; it does not bind staged bytes or create a file revision.
Only an exact terminal or completed receipt permits the old row to advance.
For Mac 1.22.0, `mobileFolders.client.ts` and `desktopFolders.client.ts` also
negotiate a metadata-only `inspect-stamp` action through the existing Electron
and Mac folder bridge. `foregroundSyncContext.ts` uses it solely for the
captured source of a local file upload after fresh saved policy and native grant
checks. `execute.ts` and `cloudSyncPort.client.ts` keep the captured fingerprint
provisional until `cloudTransport.ts` checks uploaded byte digests or the
canonical verified ready attachment. Other reads retain full inspection.

**Image presentation.** The shared upload-first `ProfileMediaField` opens
`ImagePresentationDialog` for profile avatar/banner and subspace icon/banner.
It uses Builder's `ElementInspector` for CSS declarations and HTML image
attributes. `imagePresentation.ts` validates the same data on write and before
`PresentedImage` renders it. Layout stays inside the image slot; styles and
attributes cannot replace the validated source or start new network requests.
Profile 1.2 and subspace update 1.6 persist presentation independently in the
same authorized transaction as the original source. A replacement clears stale
presentation unless the new presentation is saved with it. Signup/invite photo
thumbnails remain a transient image suggestion. See TESTING's profile media
checklist and the disposable browser acceptance script.

Paired-device background staging uses the existing private file reservation and
multipart provider. `files/transferAdmissions.ts` verifies the browser session,
exact pairing, saved configuration and private destination. It authorizes signing and
completing that one reservation. An explicit Photos publication descriptor can
also bind the verified attachment through the canonical Files transaction. A
revocable 1.2 Photos run can replenish original reservations under the same
private destination and current settings. Version 1.3 supports guarded same-grant original updates with retained Files history. See the [transfer admission
contract and fixture](../file-sync-transfer-admissions.md). Browser session
replacement cleans unbound browser drafts. Exact file-sync provenance fences
both the cleanup query and deletion claim. Explicit abort, expiry and live
admission checks still apply.

The 1.5 transfer-admission contract adds an explicit Photos-only background-file
opt-in. Only `attachments/privateS3.ts` can describe a canonical regional provider
target; local adapters retain foreground behavior. Native URLSession recovery,
five-minute automatic retry and current publication authority remain separate
from a continued-task progress presentation. Run the private S3/attachment and
capability tests plus `scripts/test-file-sync-transfer-admissions.mts` against
the built isolated API. `scripts/test-photo-sync-stable-ui.mjs` checks editable
Photos settings, stable desktop/mobile progress and saved transfer limits.
`nativePhotoRun.client.ts` recovers unchanged saved-settings authority holds only
through fresh grant/config verification and normal native authorization; its
WebView-lifetime retry cooldown is five minutes. The focused
`mobileFolders.client.test.ts` covers refusal, grants, pauses and unrelated holds.

The shared `MobileFolderInventoryTests` use macOS strict capture and iOS's
explicit supported backup mode for persisted paging/integrity assertions.
The real embedded iOS transport must advertise no strict watcher coverage and
refuse strict capture, async strict preparation and inline strict preparation.
`MobileFolderBridge.startInventoryCapture` requires `backup-supported` for
folders and calls `prepareBackup`/`sealBackup`; legacy strict calls still refuse.
Run that suite on both platforms and Rust workspace tests; see `TESTING.md`
"Shared Rust filesystem index and sync" for the separate coverage guarantees.

## Incoming shares

Live Photo pairing uses `attachments/attachmentCore.ts` and the normal attachment
metadata contract, native `ShareComposerSession` descriptors and lazy source
files. The image/motion identity survives upload, projection and private copy.
`LivePhoto`/gallery presentation consumes only complete authorized pairs;
`VideoPreview` and `ProgressiveImage` handle paused frames and bounded image
fallback. Run `test:attachments`, `test:share-media-previews:browser`,
`test:live-photo-playback:browser` and native importer/session tests. Real Photos share
provider and physical-device acceptance remain separate from synthetic fixtures.

The iOS system Share extension hosts the ordinary `/share` web composer through
`iOS/ShareSupport/ShareComposerBridge.swift`. `components/IncomingShare/` verifies
the exact native request, account and origin; `attachmentFileSource.ts` supplies
lazy multipart slices and bounded thumbnails without rebuilding an entire file
in JavaScript. Post, Message and Save retain the original source independently
of their purpose-bound upload drafts. See [incoming sharing](../incoming-sharing.md)
for native recovery, destination fences and the acceptance matrix.
Zero-byte post/comment/message originals use the shared verified-empty upload
path (`api.attachment-uploads` 1.9.0 and completion 1.7.0), retaining draft expiry,
owner/request fencing and quota accounting. Image-only and recording uploads
retain nonempty validation. `attachments.test.ts` covers local empty bytes,
replay, lease recovery and exact input/access refusals.


The packaged Mac Files uploader uses a versioned Electron bridge for nonempty
S3 parts when the bundled loopback UI targets a remote HTTPS API. It reuses the
ordinary attachment reservation, scoped part signer and completion checks. The
host streams bounded chunks to the signed S3 object with exact length and
checksum, and invalidates on account, endpoint or frame changes. HTTPS browser
and same-origin local storage retain the existing upload path. Run
`electron/test/attachment-upload.test.cjs` and `desktopAttachmentUpload.test.ts`
for transport, origin, integrity and cancellation coverage.


Cloud sync HTTP 403 diagnostics retain only the operation and a closed policy
reason (upload approval, origin, account or credential-purpose refusal).
`cloudTransport.test.ts` verifies redaction and terminal refusal behavior; a
refusal never bypasses the ordinary attachment upload-approval gate.

## iOS incoming shares

`iOS/ShareExtension` supplies the system Share target. `iOS/ShareSupport` owns
provider representations and the atomic local App Group inbox; the containing
app drains complete batches into Documents/Shared on launch/foreground. The
extension accepts arbitrary offered types and batches, preserves provider files
and Live Photo resources, and never uploads under an implicit account. Normal
Thingtime upload authorization/accounting applies when users explicitly upload
the saved files. XcodeGen and the Fastlane archive verifier own embedding,
signing and App Group validation. Run native importer/inbox tests and
`iOS/scripts/share-acceptance.sh`; see TESTING's incoming-share checklist and
[the iOS runbook](../../iOS/README.md#receive-content-from-the-ios-share-sheet).

Durable cancellation now uses abort 1.2.0 `{requestId}` and the existing unique
attachment identity. `reserveCancellation`, the retained deleting claim and
`cancelledAttachmentReceipt` keep a private accounted zero-object tombstone after
cleanup. The closed envelope is validated in `attachmentCore.ts`; never expire or
purge it through ordinary cleanup. Legacy abort stays separate; full-user auth
is required for this new mode. `accountFiles.ts` persists start/cancel intent,
fences tab claims and retains bytes until confirmation. `AccountSyncStatus`
provides offline Cancel upload and completed-file deletion review.

Stored files are `attachment` Things (`thingtime: ['attachment']`) whose bytes
live in a private, versioned S3 bucket (or the local filesystem stand-in).
Every attachment is bound to exactly one target (post, comment, page, message,
profile slot, emoji, subspace branding) or is an owner-only draft/recording.
Canonical rules: [`FUNDAMENTALS.md`](../../FUNDAMENTALS.md) §3 (appended data
is relational; attachments target their parent via `targetId`).

Parent deletion uses the canonical version check before bound-file cleanup.
`AccountThingSync` and `AccountFileSync.contentHooks` retain recovery while the
parent is refused/conflicting and restore files with the reviewed account version.
Same-origin owner DELETE opts into durable cascade receipts through `api.things`
1.34.0; `attachments.beforeCascade` reuses cancellation claims. See the
[parent conflict checkpoint](../local-workspaces.md#parent-deletion-conflicts-preserve-media--2026-10-17).
`offlinePostTemplate.browser.test.ts` now covers both accepted and refused deletes.

## Where the code lives

| Layer | Path | Notes |
| --- | --- | --- |
| Service (upload lifecycle, download signing, copy, cascade, reap) | `app/api/utils/attachments/attachments.ts` | `createAttachmentService(deps)`; exports `startAttachmentUpload`, `signAttachmentUploadParts`, `completeAttachmentUpload`, `getAttachmentDownload`, `copySharedAttachment`, … |
| Storage documents | `app/api/utils/attachments/attachmentStore.ts` | `AttachmentDoc` shape, `MAX_ATTACHMENTS_PER_TARGET`, sort/bind helpers |
| Pure metadata helpers | `app/api/utils/attachments/attachmentCore.ts` | purposes, `toAttachmentPublicMetadata`, `orderAttachmentDocsByStoredSort`, name/type sanitizing |
| Object storage interface | `app/api/utils/attachments/privateS3.ts` | `AttachmentS3` interface + `getPrivateS3()`; presigned upload parts and downloads |
| Local stand-in | `app/api/utils/attachments/localAttachmentStorage.ts` | same interface on disk when `THINGTIME_LOCAL_ATTACHMENT_STORAGE_DIR` is set; serves `/api/v1/attachments/local-object` (signed-URL gated, so it carries no rate key — the only attachments route without one); `THINGTIME_LOCAL_ATTACHMENT_STORAGE_ORIGIN` makes the signed URLs absolute for native/script clients; `fetchStoredObject()` for server-side reads (honours abort signals) |
| Access rules | `app/api/utils/attachments/attachmentAccess.ts` | `canViewHomeAttachmentTarget` — purpose-specific target checks (post/page ACL, comment inheritance, chat membership, profile slot, emoji) |
| Shared compositions | `app/api/utils/actions/sharedComposition.ts`, `compositionMediaCore.ts` | media embedded by pages/components authorized through a `sharedRoot` |
| Image previews | `app/api/utils/attachments/imageVariants.ts` | bounded WebP variants (`width=`), in-memory cache |
| Download-all archives | `app/api/utils/attachments/attachmentArchive.ts`, `attachmentArchiveCore.ts`, `zipStream.ts` | plan → manifest → streamed stored ZIP; exactly one stored file and no linked media redirects to that file (`archiveDirectEntry`) |
| Moderation | `app/api/utils/moderation/analyzeAttachment.ts` | stamps `moderation.status` (`pending`/`clear`/`nsfw`/`blocked`) |
| Routes | `app/routes/api/v1/attachments/*` | `uploads`, `uploads/parts`, `uploads/complete`, `uploads/abort`, `content`, `archive`, `local-object`, `link`, `annotate`, `delete`, `cleanup` (cron), `backfill-detected-types` (admin) |

## Authorization helper (every read of bytes)

`getAttachmentDownload(viewer, id, forceDownload)` is the single gate for
bytes: ready state, moderation, draft expiry, exact object version, custom
data-plane refusal, and the purpose-specific target check via
`canViewHomeAttachmentTarget`. Never sign or stream an object without it. The
content route builds the viewer as
`withFriendIds(withLinkKeys(withFoundPostBrowser(viewerOf(user), request, anonymous), [key]))`
and adds `isAdmin` / `sharedRoot`; copy that shape for any new byte-reading route.
Uniform 404 for missing and unauthorized.

Uploads are gated by `createAttachmentMutationAction({ requireUploadPermission })`
in `attachmentResponses.ts`: new accounts start with `meta.publicUploads: false`
until an admin enables them (`POST /api/v1/admin/users/public-uploads`).

## Client entry points

| Surface | Path |
| --- | --- |
| Composer uploads (XHR PUT to signed part URLs, retries, drafts) | `app/components/Attachments/useAttachmentUploads.ts`, `AttachmentComposer.tsx` |
| Composer gallery order: ⠿ drag grips, Reverse order, select circles, ⋯/right-click group move and delete, Delete all | `app/components/Media/useMediaReorder.ts`, `MediaArrange.tsx`, `mediaArrangeCore.ts` (pure, tested); used by `AttachmentComposer.tsx` and `AttachmentReorderGallery.tsx` |
| Editable Component draft uploads and media | `app/components/Builder/ComponentAttachments.tsx`: `tt-attachments` reuses the composer; the saved Action commits. `tt-media` reuses `PostAttachments` with authorized source metadata. |
| Rendering a post's gallery, file rows, NSFW shield, download-all pill (`inlineDownloadAll={false}` keeps it in the popup only, as feed posts do; galleries without a `postId`, such as messages, save each file in turn) | `app/components/Attachments/PostAttachments.tsx` |
| Lightbox and bounded image pinch/pan | `app/components/Attachments/MediaLightbox.tsx`, `ZoomableImage.tsx`, `imageZoomCore.ts` |
| Gallery deeplinks (`?gallery=<id>&image=<n>`, share link `/post/<id>?image=<n>`) | `app/components/Attachments/mediaGalleryCore.ts` (URL grammar), `PostAttachments.tsx` (writes the address with `replaceState`, opens from a link on mount; `galleryId` comes from `PostCard`'s `PostBody`), `routes.tsx` (on page load, `galleryRedirectPath` moves a non-post page's deeplink to `/post/<id>?image=<n>` before the router starts), `MediaLightbox.tsx` (Copy gallery link / Copy image link / Download all) |
| Media Thing page `/media/:id` | `app/routes/media.tsx` (annotate, download, gallery download-all) |
| URL helpers (`attachmentContentUrl`, `attachmentArchiveUrl`, labels) | `app/components/Attachments/attachmentUiCore.ts` |
| Download-all menu section + browser download | `app/components/Attachments/attachmentArchiveActions.ts`, `useAttachmentArchive.ts` |
| Shared-link context (`key`, `sharedRoot` propagation) | `app/components/Sharing/SharedMedia.tsx`, `sharedMediaCore.ts` |
| API client | `app/hooks/useApi.tsx` → `api.v1.attachments.*` (negotiates `api.attachment-*` capabilities first) |

## Registration when you add an attachment endpoint

1. Route file `app/routes/api/v1/attachments/<name>/_<name>.tsx` (wrap in
   `withAttachmentPrivateResponse`).
2. Import map in `remix/server/routes/api/[...].ts`.
3. `endpoint({ id, contractVersion, featureVersion, … })` in
   `app/docs/apiDocs.ts` — this also feeds both capability manifests and the
   Nitro route table. Bump `featureVersion` deliberately on contract changes.
4. Rate key in `app/api/utils/rateLimit/config.ts` (`attachments.<verb>`).
5. Client requirement (`requireThingtimeCapability('api.<id>', '<min>')`) in
   `useApi.tsx` / the UI hook before calling.
6. Docs: README "Private S3 media and attachments" for env/setup, `TESTING.md`
   "Post and comment attachments" or "Media thing pages".

## Tests

- `npm --prefix remix run test:attachments` — service, store, access, archive,
  ZIP stream, local stand-in, UI cores, routes (`attachmentsRoutes.test.ts`).
- `test:api-capabilities` after any docs/route change.
- Live checks need object storage: locally set
  `THINGTIME_LOCAL_ATTACHMENT_STORAGE_DIR` and seed with
  `node remix/scripts/seed-fixture.mjs create` (see
  [local-development-and-worktrees.md](local-development-and-worktrees.md));
  on Vercel previews the real bucket is available.
- `TESTING.md`: "Post and comment attachments", "Media thing pages", "Persistent
  media and progressive image regression".

## Gotchas

- Linked (external URL) attachments have no bytes: renderers use `url`
  directly; the content endpoint never redirects to them.
- `attachmentSortIndex` on child docs is the display order; the parent never
  stores an id list.
- Blocked media vanishes for everyone except admins reviewing evidence;
  pending media is visible only to its owner.
- Mongo projections must not name both `crystal` and a `crystal.<field>`
  (path collision → 500).

## Standalone file Things

Purpose `file` uses the existing private upload, quota, moderation and exact-owner
content gates. Completion makes it durable in the owner library; `file-import`
remains an expiring draft until the protected transfer writer commits it.
`AccountFileSync` now supplies the filesystem browser's local save and upload queue, preserving
original bytes; portable exports/imports retain the immutable file purpose.
`test:attachments` covers file lifecycle and access alongside recordings.
The minimum origin contracts are listed in [remote-files.md](../remote-files.md).

## Account drafts and templates

See [account-drafts-and-templates.md](account-drafts-and-templates.md) for the
private draft API, editor recovery, account isolation and independent media copies.

## Builder uploads and Lopu file saves

`ComponentUpload.tsx` commits selected bytes through `componentUploadCommit.ts`: a valid private text Post and a non-reserved retry ID hold the upload. `copyStoredAttachment.ts` also supports owner-private `file` copies for Lopu's `save_attachment` in `chatTools.ts`. It reads an authorized pinned source version, reserves quota, copies bytes and uses normal moderation/finalization. The returned file ID and content URL can be used as Thing properties; `managedPlacement.ts` files it in an owned folder. Request replay returns the existing file. Rollback only claims unfinished private uploads, so concurrent retries cannot delete a committed file. Shared/public copy revocation still removes its draft.

Run `test:attachments`, `test:components`, `test:lopu` and the isolated real-byte `scripts/verify-schema-files.ts` acceptance flow. See the public-schema/upload/Lopu checklist in `TESTING.md`.

## Anonymous workspace bytes and transfer

`app/local-workspace/attachments.ts` is the dedicated local metadata adapter;
`storage.ts` stores bounded byte arrays and JSON atomically under the same scope
and quota ledger. `things.ts` imports/exports/copies/deletes canonical ZIP content
using the existing transfer validators and composition-media rewriter. The normal
`ThingImportDialog` bypasses uploading only for local-only workspaces, while
`thingTransfer/browser.ts` accepts an identity-scoped in-process byte reader.
No server storage key, approval, ownership or moderation verdict is synthesized.

Bounds: 16 MiB per file, 1 MiB per JSON record, 64 MiB total and 10,000 records.
Missing bytes or checksum failures reject the operation. Account file import is
not enabled by this adapter; account access gates above remain authoritative.
Linked galleries, annotation and account sync remain separate work. Run `test:local-workspace` and `test:things`; see
[the coverage matrix](../local-workspaces.md) for local browser evidence.


## Anonymous normal file UI and media URLs

`FilesystemThingsBrowser` uses the existing workspace API for anonymous file-picker
saves, downloads, folders and copy/move. `LocalThings.saveFile/readFile` atomically
store canonical metadata with bytes and validate checksums. `media.ts` owns bounded,
reference-counted object URLs; `media.client.tsx` connects them to `SharedMedia` and
root diagnostics. Local media routes reuse `ThingPage` and its native attachment
renderer. Pending src/href values are omitted. Server media access is unchanged; account device previews use the scoped adapter below.
`apiIdentity.ts` keeps workspace API callbacks stable without retargeting retired
account closures. Run `test:local-workspace`, `test:attachments`, `test:things` and
`test:webpages`; see the local-workspace manual checklist for offline browser and
identity-retirement checks. The normal composer queue now supports local post/comment files; restored edit
previews use `SharedMedia` as well. `LocalDrafts` owns atomic independent media
copies and draft binding; unbound post/comment files expire after 24 hours and
are reaped on later file/draft writes. Annotation, linked galleries, audio/video
acceptance and account byte synchronization still need their adapters/checks.


## Durable account upload foundation

`app/local-workspace/accountFiles.ts` supplies scoped atomic file/byte/intent
admission and durable multipart recovery. `accountTransport.client.ts` negotiates
the existing upload capabilities and fences account/data-plane requests and
credentialless signed PUTs. `accountApi.client.ts` drains it alongside content and
interaction queues; `AccountSyncStatus.tsx` renders its retry panel. The ordinary standalone account picker/list/media now uses this adapter; see the checkpoint below. Run `test:local-workspace`
and the opt-in `accountFiles.browser.test.ts` (README local workspace setup),
plus the attachment suite. Preserve start identity and completion phase on lost
responses; never restart uncertain completion as a fresh upload.


## Account file metadata queue

`accountFileMetadata.ts` retains independent annotation/placement intent inside
the local file write transaction, negotiates the existing conditional APIs via
`accountTransport.client.ts`, and uses upload receipts plus ordinary folder-sync
state as dependencies. `AccountSyncStatus.tsx` provides comparison and reviewed
choices. Run `accountFileMetadata.test.ts`, the local workspace suite and the
file browser fixture. Preserve immutable pending operations on lost replies;
newer device edits and unrelated account edits must survive reconciliation.
The ordinary standalone account picker/list/media path now uses this queue (checkpoint below).

## Durable completed-file deletion

Delete 1.3.0 accepts a canonical id, its original requestId and expectedUpdatedAt
for full-user standalone-file deletion. It reuses retained cancellation receipts
and version-fenced cleanup; legacy deletion behavior remains compatible.
`AccountFileSync.remove` moves the local snapshot into recovery with queued intent;
`inspectDeletion`/`resolveDeletion` drive the native review and protect both sides.
Metadata sync skips deleting files. Only a durable `deleted:true` acknowledgement
releases bytes. The worker coalesces wake-ups arriving during a drain, and the
moderation stamper only updates ready files. Run workspace, attachment, capability
and moderation suites plus the real file browser fixture, including full quota,
lost replies, stale reviews and the concurrent edit/delete race. Existing owned-file retention is implemented in the checkpoint below.


## Normal account file browser and scoped media

`FilesystemThingsBrowser` now uses `saveLocalFile`, local folder writers and the
file metadata move adapter for account files. `AccountFileSync.library/views`
project standalone device files and their owned server aliases; `readFile`
excludes cancellation/deletion recovery data. `accountApi.client.ts` exposes them
through normal get/list, and the Files browser combines bounded device pages
with authorized account discovery without blocking local completion.
`media.client.tsx` scopes URL registries to `workspaceIdentityKey`; shared media
contexts remain on their server authorization path. Tests: workspace, Things,
attachments, `accountFileUi.browser.test.ts` and `accountFiles.browser.test.ts`.
Existing owned-file retention is implemented below; managed imports/exports remain completion gates.


## Existing account file deletion receipts

Delete 1.4.0 adds `retainReceipt:true` with an existing owned standalone file's
canonical ID and observed version, without its original upload request ID. The
service reuses exact-version cleanup and private accounted cancellation receipts.
`attachmentDeleteClaimFence` keeps standalone eligibility atomic. Unlike the
request-ID mode, missing IDs return 404 and are never reserved. Full-user and
same-origin gates remain; uncertain legacy cleanup never acknowledges a fence.
Run the attachment/capability suites and `accountExistingFile.browser.test.ts`
with the same disposable loopback/admin setup as `accountFiles.browser.test.ts`.
Existing-account byte retention is now covered by the later retention checkpoint; see the
[local workspace checkpoint](../local-workspaces.md#existing-saved-file-deletion-receipts--2026-10-16).


## Retaining existing owned originals

Content 1.13.0 adds `cache=retain&download=1`: the same-origin full-user route
returns an opaque version key and canonical owned-file metadata without storage
URLs. `attachments.download(..., true)` additionally restricts retention to
standalone, non-expiring, unblocked originals owned by the caller.
`AccountFileSync.retain` double-checks the descriptor and atomically stores
versioned bytes, metadata and a device alias; no upload request ID is invented.
The normal Thing/media page reads the alias, edits through `AccountFileMetadata`
and deletes through receipt mode 1.4.0. Retention failure preserves the online
view with a warning. Keyed/shared media stays on the existing authorization path.

Run `accountFileRetention.test.ts`, attachment/capability/workspace/Things suites
and `accountFileRetention.browser.test.ts` with explicit local fixture settings.
Set `TT_LOCAL_FILE_RETENTION_COLD=1` against a production client build to prove
true offline reload, edit/download and reconnect. See the
[dated scope and evidence](../local-workspaces.md#retained-account-files--2026-10-17);
parent-folder discovery, managed transfers and bound media are still open.


`local-workspace/accountExport.ts` now feeds live standalone account file records
into the shared `exportLocalThingSnapshot` collector and supplies a scoped
in-process byte reader to the normal Download dialog. Canonical account aliases
and retained portable byte bindings are rewritten with `rewriteTransferMedia`;
old snapshots do not grant file access. Run `accountFileExport.test.ts`, the
opt-in `accountFileExport.browser.test.ts` and the extended cold-retention browser
fixture. Account file import and complete remote-folder/managed transfer coverage
remain pending; see [the transfer checkpoint](../local-workspaces.md#account-file-transfer-exports--2026-10-17).
