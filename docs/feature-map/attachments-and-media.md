# Attachments and media

Post galleries save optional `mediaDefaults` and attachment-ID-indexed
`mediaStyles` in the existing `crystal.mediaLayout`. The composer pencil keeps
annotation metadata on the attachment and presentation in the post draft. The
post renderer and composer preview share fit, position, dimensions and frame
resolution. Original ratio lets contained media size by its intrinsic ratio
within grid and row tracks. CSS values and style property names are selected
from a shared allowlist. Run `mediaLayout.test.ts` and this browser check:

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

Cloud JSON sync requests classify HTTP 408/429/5xx as temporary transport waits.
`syncJobJournal.ts` persists an optional, revision-guarded `retryAt`; automatic
discovery respects it across restart and repeated wake events. Retry-After is
bounded to 30 seconds through five minutes. The next attempt retains its
operation ID and checks receipts before publishing; explicit Retry can clear
the delay, while Stop, authority and integrity failures retain their safeguards.


iOS publication 1.2 hosts now use the same app-owned runner and durable admissions
as Mac. `nativeSyncHost.client.ts` binds the device/session; `folderHostFetch.client.ts`
shares the strict account transport. `nativeSyncVisibility.ts` preserves runnable
jobs on background interruption, permits only an accepted current-file lease,
and fences new work at lease expiry. `test:files:ios-lifecycle` verifies the
production UI with isolated synthetic native/HTTP grants and a real Chromium
restart. Physical iOS background/relaunch and passive OS scheduling remain open.

Mac publication 1.2.0 adds `write-check`: exact saved approval can be read
without opening a dialog or saving consent. `mobileSyncTarget.client.ts` uses
it before staging/publication/Trash on capable hosts and offers an explicit
`existing` consent mode for resume. Legacy foreground behavior is unchanged;
legacy hosts cannot use non-interactive resume. `MacFolderSyncTests`,
`mobileSyncTarget.test.ts`, Electron folder-host checks and the disposable
`test:files:mac-paged` acceptance cover the boundary. The Mac connection now delegates explicit runs to `nativeSyncTasks.client.ts`
and `syncTaskRuntime.ts`; view detachment preserves execution and review. The
Electron `SyncWindowLease` keeps an active window hidden on Close. Durable explicit job admission and root-app resume now live in
`syncJobJournal.ts` and `NativeSyncBootstrap.tsx` (journal v11). Automatic
resume uses existing native consent only; Stop persists a pause. Explicit
recurring admission adds due times and fresh cycle IDs. `DesktopSyncAutomation`
and `syncAutomationBlocks` expose separate editable interval/Start/Stop blocks;
`syncWindowRetention` composes active and scheduled window holders. Root discovery
checks selected origin before retaining an idle schedule. Installed relaunch/reboot
and iOS workers remain open. Run
`test:files:desktop-lifecycle` for the isolated production-UI regression.

`fileSync/pagedReviewDraft.ts` adds bounded mutable conflict-review storage to
the version-10 journal. It binds complete plans/captures, persists revision-checked
choices, seals reviewed pages for fresh-plan run preparation and shares bounded
maintenance. Run `pagedReviewDraft.test.ts` and `test:file-sync`; the generated-data
`review-draft.browser.ts` fixture covers a real Chromium restart. `pagedForegroundSync.ts` now consumes sealed drafts through fresh-plan checks
and resumable run import. `pagedForegroundReview.ts` exposes bounded reads and
revisioned choices for the editable Builder adapter, plus a streaming
SHA-256 that preserves existing repeat-Ignore identities. The new `conflictReviewController.ts` retains one page, persists revisioned
choices and fences stale completion; the journal now supports byte-bounded
Previous/Next navigation without a cursor-history array. Mac/iOS popups now use
`PagedSyncConflictReview`, editable Builder blocks and the shared transient/settings
hosts. Isolated desktop/phone editing and restart checks pass; installed acceptance
remains open. Legacy clients retain the bounded array path.

Native folder captures now use `apple/FileSync/MobileFolderInventory.swift`
(under `Sources/AppleFileSync`), negotiated by `fileSync/nativeInventory.ts`:
Mac file-access 1.5.1 / iOS 1.3.1. A private SQLite capture supplies immutable
128-entry / 512-KiB pages; `pagedForegroundSync.ts` imports complete generations
before planning and checkpoints. Run `MobileFolderInventoryTests`,
`MacFolderSyncTests`, `nativeInventory.test.ts`, `pagedForegroundSync.test.ts`
and `test:file-sync`. Photos/older clients retain bounded legacy scans; cloud
paging is integrated; persistent workers and installed large-root acceptance remain open.
See [native paged captures](../mobile-file-sync.md#native-paged-folder-captures--2026-10-18).

Attachment-content 1.14.0 also serves bounded exact-version byte ranges through
`attachmentRanges.ts` and the existing content loader. `cloudDownloadSource.ts`
checks current file metadata and exact range/ETag framing. Download operations
reuse `CloudSyncRun` and the existing journal/executor; `LocalSyncTarget` requires
verified private staging, atomic destination checks and durable native receipts.
`MobileSyncStaging.swift` supplies verified iOS staging (`fileStagingVersion`
1.0.0) and coordinated publication (`filePublicationVersion` 1.0.0). Native
Keychain approvals bind the account, origin, device, connection, selected grant
and reviewed settings. `mobileSyncTarget.client.ts` connects stage/publish/lookup
to the shared runner. iOS Download now supports explicit deletion propagation with native Trash 1.2;
per-platform publication acceptance and background workers are tracked in the sync ledger.
Publication uses same-volume exclusive rename or swap with no-follow/beneath
resolution, retains displaced inodes in the existing transfer record, and
recovers durable receipts without touching later edits. This is not an inode-CAS
primitive: a racing uncoordinated writer is retained and leaves a pending conflict.
Unsupported providers/volumes refuse. Process-kill, provider and authenticated
installed-app acceptance remain tracked in the full sync ledger.

`NativeFileDestination.rename` validates both descriptor-relative paths and
directory anchors, retaining no-follow and exclusive/swap semantics. An older
host kernel may reject `RENAME_RESOLVE_BENEATH` with `EINVAL`; only that error
permits retry without the unsupported bit. Validated components and
`RENAME_NOFOLLOW_ANY` still prevent path escape. Identity, content and recovery
checks remain mandatory. `NativeFileDestinationTests` cover the compatibility
path, symlinks, occupied destinations and mutation between attempts.


`apple/FileSync/MobileSyncTrash.swift` (under `Sources/AppleFileSync`) provides
recoverable same-volume Apple moves and explicit exclusive restore. It reuses
`NativeFileJournal` and `NativeFileDestination`; these are operation recovery,
not Timeline history. Mac/iOS bridge actions negotiate `fileTrashVersion` 1.2.0
and separately bind deletion consent (`allowTrash`). Run the Apple package tests,
`apple/FileSync/scripts/test-trash-process.sh`, the focused Mac adapter suite,
iOS `MobileSyncTrashTests`/`MobileSyncStagingTests`, and the real Mac/API fixture.
`localTrash.ts` derives bounded parent/child receipt links so the shared runner
can remove children before empty parents. `NativeFileRecovery.tsx` lists owned
retained records under the same surviving picker grant and requests native
confirmation for exclusive restoration. Android Trash, regrant recovery and
whole-account backup of native recovery bytes remain open; see the
[recovery checkpoint](../mobile-file-sync.md#recoverable-apple-native-trash-foundation--2026-10-17).


Persistent file sync work lives in `app/fileSync/`: `reconcile.ts` plans bounded
three-way inventory reconciliation, `execute.ts` persists stable operations and
resolves uncertain receipts, and `journal.client.ts` stores the browser queue.
Its inventory namespace in `inventoryJournal.ts` stores: immutable, scope/generation-bound
observation pages, exact retry receipts, cross-page path/ID uniqueness and
resumable ancestry validation. Reads stay unavailable until the terminal count
and every ancestor have been verified. This is a storage prerequisite for large
roots. The version-4 journal adds `pagedPlanJournal.ts`: four pinned sealed
captures, a resumable cross-capture validation/changed-ancestor pass, then bounded
decisions using the shared `decideSyncPath` policy. `journalScope.ts` fences both
namespaces. Plans stay unreadable until complete; pins prevent source replacement
and are released per plan. The complete paged native/cloud/review path has passed a real 10,003-path
Swift/API run; legacy or incomplete adapters retain the 10,000-path cap. Run `pagedPlanJournal.test.ts` for parity, late deletion conflicts,
exclusions, restart/concurrency, Unicode folded cursors, byte bounds and migration.
Run `test:file-sync` for the 100,000-path reopen/readback and partial-scan guards.
The content endpoint also serves exact-version `sha256-parts-v1` fingerprints
through `getAttachmentFingerprint`; `contentFingerprint.ts` shares part planning
and bounded local hashing, and `attachmentFingerprint.client.ts` reads the
authorized receipt. Run `test:file-sync` and `test:attachments`. The editable `file-sync` schema in `configuration.ts` persists bounded connection
preferences through ordinary Things (1.35.0, private by default).
`configuredPlan.ts` checks owned/private projections, separately supplied local
approval, conditions and symmetric exclusions, including excluded ancestor
deletion protection. Run `scripts/file-sync-configuration.integration.mts` for
real API storage/revision and editor lost-response recovery checks.
`components/Devices/MobileSyncConnections.tsx` connects selected roots to those
Things through shared `configurationEditor.ts` save/recovery logic. Drafts are
local, scoped and verified before writes; fixed IDs and revision guards survive
reloads. A saved connection is not native execution approval. Native write acceptance and persistent workers remain tracked in the sync ledger. `foregroundSync.ts` now
connects explicit mobile upload/backup and approved iOS download controls to complete scans, live native
policy signals, journal retries and durable common-baseline checkpoints;
see [mobile sync acceptance](../mobile-file-sync.md). File writes must continue
through the canonical attachment and Timeline paths described below.

`api/utils/files/inventory.ts` adds complete private cloud folder scans through
`GET /api/v1/files?rootId=...` (Files 1.1.0). Snapshot transactions and bounded
breadth queries produce exact file/folder observations; any inaccessible,
ambiguous or oversized tree fails without partial data. `cloudInventory.ts`
validates the shared response and `cloudInventory.client.ts` pins account,
origin and home storage while reading it. Run `test:files`, `test:file-sync`
and `scripts/file-versions.integration.mts`. Files 1.2.0 additionally supplies immutable folder-creation receipts through
`api/utils/files/folders.ts`, composing the ordinary Things writer and Timeline.
`prepareCloudInventoryRun` pins new parent IDs for nested uploads, and the cloud
port resumes them through the same journal. Mac/iOS local publication and directory Trash are integrated. Android is
deferred; background workers remain pending.

Stable file roots are protected `file` Things written by `api/utils/files/files.ts`
through `/api/v1/files`. The shared `fileSync/cloudFile.ts` contract maps a file
revision into a sync entry. Bound `file` attachments retain each byte version;
Timeline stores the guarded commit/receipt and prior metadata. Run `test:files`
and the opt-in `scripts/file-versions.integration.mts` acceptance. Retention,
sharing and full native sync acceptance remain tracked in the sync ledger.

`fileSync/cloudWrite.ts`, `cloudTransport.ts` and `cloudSyncPort.client.ts` connect
prepared upload/backup and remote Trash runs to the real file/attachment APIs.
Pinned destinations persist in the existing sync journal; multipart retries reuse
the operation ID, and exact receipts recover accepted writes without reading the
source again. `test:file-sync` and `scripts/file-sync-cloud.integration.mts` cover
this path. Background workers and cross-platform download acceptance remain separate work.

`iOS/Thingtime/Files/` now supplies account/origin-scoped native picker grants,
complete bounded scans and version-checked descriptor-relative reads.
`fileSync/mobileFolders.client.ts` validates bridge replies and adapts chunked
reads to the shared fingerprint/upload source contract. The paired-device card
uses `MobileFolderAccess.tsx` to choose/check/remove access; it does not launch
transfers. Bookmarks remain native. Android's equivalent adapters live in
`android/app/src/main/java/com/thingtime/mobile/FolderBridge.java`, `FolderStore.java`,
`FolderReader.java` and `SafFolderProvider.java`. The shared controls negotiate
both native platforms. Android keeps read-only tree URIs in encrypted native
storage and verifies content despite unreliable provider timestamps. Mac/iOS native
destination writes are integrated; persistent schedulers remain pending and
unfinished Android work is explicitly deferred.

Anonymous large-file acceptance now covers native 70 MiB save/copy/offline reload,
exact download, canonical ZIP export, normal import and re-export with fresh IDs
at 1440/390/320px. Invalid input and cancelled parsing are covered, with zero
account writes. `archive.ts` coalesces small inflater results into bounded 256 KiB
Blob parts; `transferBlobs.test.ts` checks handle count and exact bytes. See the
[native checkpoint](../local-workspaces.md#native-large-file-and-zip-checkpoint--2026-10-19).
The account file browser now obtains canonical export plans independently of
paired-device capability negotiation. Native 70 MiB offline save, private upload,
clean-context download and owned-original retention/cold offline reuse pass,
including guest/foreign-owner refusal. Paired-device and broader transfer capacity
remain separate work. See the [account checkpoint](../local-workspaces.md#account-large-file-download-and-retention--2026-10-19).

Owned-original retention negotiates `api.attachment-content` 1.16.0 and streams
`cache=retain-bytes&download=1` through the existing full-user/owned-file gates.
`accountTransport.client.ts` and `accountFiles.ts` carry Blobs with chunk hashing
and atomic quota/refusal checks. Run account retention/transport, attachment route
and both manifest suites; `accountLargeFiles.browser.test.ts` now supplies native
ordinary-account acceptance at 1440/390/320px. See the
[streaming checkpoint](../local-workspaces.md#owned-originals-stream-into-blob-storage--2026-10-18).

Native transfer export carries Blob handles through `collectTransfer`,
`exportLocalThingSnapshot`, `accountExport.ts` and `bundleFromPlan`. Downloads use
the chunked Blob ZIP encoder; byte/clipboard compatibility callers materialize only
their final serialized output. Prepared anonymous bundles preserve identity and
cancellation fences; account file availability remains scoped. Regressions:
`transferBlobs.test.ts`, `accountFileExport.test.ts`, `api.client.test.ts` and
`thingTransfer/{browser,collect}.test.ts`. See the
[export checkpoint](../local-workspaces.md#blob-export-collection--2026-10-18) for
native acceptance and remaining retention/transport work.


## Device Blob storage

`local-workspace/binary.ts` supplies bounded checksum reads and immutable binary
snapshot comparisons. `WorkspaceDatabase` keeps Blobs in the existing scoped
binary collection, with storage revisions for atomic post/draft rechecks; legacy
byte arrays remain readable. `LocalThings.readFileBlob`, `AccountFileSync` and the
in-process `readLocalFile` Blob option feed the normal picker, file browser,
draft copies and scoped media registry. Account permission checks still apply
before and after reads; native download/upload paths do not buffer a whole file.
`filesystemTransfer.ts` applies paired-device byte limits only to those transports.

Run `fileBlobs.test.ts`, `media.test.ts`, `filesystemTransfer.test.ts` and
`test:local-workspace`; opt-in `fileBlobs.browser.test.ts` requires enforced browser
and backend isolation. See the [Blob checkpoint](../local-workspaces.md#native-blob-file-storage--2026-10-18)
for historical results; the native checkpoint above supersedes the anonymous
browser blocker. Remaining account and buffered adapters stay open.


Account password-file sync groundwork reuses `passwords/fileTransfer.ts` and the
local encrypted chunk writer through `local-workspace/passwordFileSync.ts`,
`passwordFileReconcile.ts` and `passwordFileTransport.client.ts`. Local file
completion queues encrypted intents; remote parent admission is a worker concern.
The account UI is not switched yet. Delete replay, attachment-preserving entry
conflicts and native acceptance remain gates. Run `test:local-workspace` and
`test:passwords`; see the latest [local workspace checkpoint](../local-workspaces.md#account-password-file-sync-groundwork--2026-10-18).

`localThingProjection` derives standalone file edit eligibility from scoped
storage; `thingAttachmentDetailCore.canEditLocalFileDetails` applies current
viewer/link checks. Never infer edit rights from an ID prefix. The normal
anonymous import/edit/export browser regression lives in
`accountRecordingImport.browser.test.ts`; see the [metadata checkpoint](../local-workspaces.md#anonymous-imported-file-metadata--2026-10-17).

Normal account ZIP import uses `local-workspace/accountImport.ts` for shared
UI/facade routing, and `AccountThingSync` plus `AccountFileSync.contentHooks`
for atomic local admission and receipt-dependent media remapping. Regressions:
`accountFileImport.test.ts` and opt-in production-client
`accountFileImport.browser.test.ts`. Standalone files, recordings, post/comment files and ordinary content use this path;
linked and managed imports remain separate acceptance work. Recording
regression: `accountRecordingImport.browser.test.ts`; retention negotiates content
1.14.0 and deletion 1.5.0. Offline rename/delete compares complete known metadata
snapshots so deletion does not wait for annotation sync; unknown account changes
still require review. Native device audio skips the legacy audio cache.
See [local workspaces](../local-workspaces.md#account-file-transfer-imports--2026-10-17).

Conditional file sync prerequisites reuse `attachmentStore.annotateOwnedAttachment`
and `managedPlacement.moveManagedContent`. Annotation 1.2.0 accepts optional
`expectedUpdatedAt` and returns the committed timestamp; bulk 1.6.0 accepts it
only for single-item moves and reports stale per-item status 409. Both manifests
must carry these versions. `accountTransport.client.ts` negotiates them;
`accountFiles.browser.test.ts` covers real concurrent edits, moves, private bytes
and canonical attachment cleanup. Durable metadata reconciliation now lives in `accountFileMetadata.ts`;
completed-file deletion now uses the durable queue described below; ordinary standalone file UI now uses the adapter below; existing owned-file byte retention now uses the checkpoint below; see [local workspaces](../local-workspaces.md#conditional-account-file-metadata--2026-10-16).

Conditional deletion uses the same cleanup claims: delete 1.2.0 accepts
`expectedUpdatedAt` and fences both ordinary and objectless initial claims.
Retries of already-deleting rows retain owner/target/expiry checks but omit the
pre-claim timestamp. `attachments.test.ts` covers racing/skipped claims and
multipart deferral; the real account file browser test races annotation/deletion.
Legacy missing-row success is not a durable late-start cancellation receipt;
the request-id mode in delete 1.3.0 and the local queue below supply that fence.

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

## Mac native/cloud acceptance and throttling

`remix/scripts/mac-file-sync.integration.mts` runs the shared foreground engine
against the real loopback APIs and `MacFolderSync` through the test-only Swift
`MacFolderSyncFixture` executable. It exercises actual native bytes, explicit
synthetic picker/consent, live credential verification, both directions, independent
replacements, lost replies, process restart and revoked-device refusal. It does
not cover signed Electron/XPC, installed Keychain/TCC or AppKit. See the command
and fixture prerequisites in README's Mac sync acceptance section.
`ThingtimeAPIClient.verifyFileSyncIdentity` honors one integer `Retry-After`
(1–60 seconds) for a 429, then rechecks cancellation and the exact local credential
before repeating the live request. Identity remains uncached; auth errors,
invalid/long delays and repeated 429s fail. Streaming/throughput remains open.


`CloudTransportRuntime.authorizeMutation` supplies the foreground configuration,
device and policy recheck before each POST/PUT. `cloudRequests` and the signed
part writer await it before creating their HTTP deadline, then recheck scope,
cancellation and (for parts) source identity. Request bodies are captured before
the wait. Read requests still bypass mutation authorization. This prevents a
native consent/cooldown wait from expiring an unsent request; caller cancellation
and 30-second JSON / 120-second upload deadlines remain enforced. Regression
coverage lives in `foregroundSync.test.ts`, `cloudTransport.test.ts` and the
`--cooldown-before-upload` Mac integration option.

## Mac range stream

Mac file access 1.2 uses `mobileFolderSource` → `read-range` →
`electron/lib/folder-sync.cjs` → `thingtime-node-bridge.cjs` / `folder-stream.cjs`
→ the signed XPC byte sink → `MacFolderSync` → `MobileFolderReader.stream`.
One coordinated range (32 MiB maximum) carries acknowledged 64 KiB frames,
with source checks between frames, live identity before/after and browser-account
verification before returning binary bytes. A 15-second missing-ack limit,
cancellation and exact range/binding validation reject unfinished transfers.
Ordinary XPC frames remain capped; no new HTTP endpoint or device permission.
Tests: `folder-stream.test.cjs`, `folder-sync.test.cjs`, isolated Electron
`test/fixtures/folder-sync-host.cjs`, `FolderStreamXPCTests`, `MacFolderSyncTests`,
`MobileFolderTests`, and `mobileFolders.client.test.ts`. Real API acceptance is
`mac-file-sync.integration.mts --large-upload`. Installed Mac acceptance,
mobile streaming and sustained large-folder throughput remain open.

Mac staging 1.1 negotiates `stage-range` in `stageMobileCopy`. Binary bytes cross
Electron IPC and a length-prefixed helper pipe; `NodeFolderStreamInput` serves
sequential 64 KiB XPC pulls to `MobileSyncStaging.appendStream`. A range flushes
before its checkpoint, and unfinished tails/replayed ranges retain the existing
recovery semantics. `append` uses the same primitive for older/mobile bridges.
Tests extend `mobileStaging.test.ts`, `folder-stream.test.cjs`, native staging and
XPC tests; `mac-file-sync.integration.mts --large-upload --large-download` verifies
real transfers and a native restart after a lost accepted staging reply.

## iOS transport receiver

`MobileSyncConnections` wraps the mobile `window.fetch` call before passing it
to inventory and cloud transports. WebKit rejects invoking a copied native fetch
with a transport object as its receiver. `mobile-sync-editor.browser.tsx` now
models that receiver constraint; installed iOS two-way acceptance exercises the
real WebKit call through canonical inventory, upload and download APIs.

## Android saved-settings consent acceptance

`DeviceLiveTest.verifySettingsReapproval` extends the opt-in two-way installed
test after independent edits converge. It updates the saved Thing through the
revision-guarded API, refreshes the real connection controls, and requires fresh
native consent. Cancellation and an approved retry must preserve the complete
cloud inventory, native identities and full byte hashes. The Android README
documents the two consent prompts; this covers settings saved elsewhere, not
the connection edit form or background execution.

## Retained file history

`components/Timeline/TimelineFileVersions.tsx` renders canonical `file-content`
Timeline snapshots and uses `fileSync/fileVersions.ts` for content identity and
restore validation. `useApi().v1.files` reads/commits through the existing files
API with account/origin/home fences. Downloads use `attachmentContentUrl` and the
existing `getAttachmentDownload` permission gate. Restore commands persist only
retry metadata; bytes/history remain in accounted attachments and Timeline.
`fileVersions.test.ts`, `storageScope.test.ts`, `scripts/file-history.browser.html`
and `scripts/file-versions.integration.mts` cover this path. Installed native
History/download acceptance and native retained-version browsing remain open.

`android/app/src/androidTest/java/com/thingtime/mobile/FileHistoryAcceptance.java` is the opt-in installed History check
(`THINGTIME_FILE_HISTORY_TEST=1` on `android/scripts/test-mobile-devices.sh`). It
uses real private file uploads, History filters, guarded restore and exact byte
readback. It does not claim a native exported file. `timeline/browserModel.ts`
uses `timelineFileVersion` for canonical file card names and Files filtering.

Android History exports negotiate `fileExportVersion` 1.0.0 through
`fileSync/fileExport.client.ts` and the bounded native `FileExportBridge` /
`AttachmentExport` adapters. Exact authorized attachment ranges are verified
before Save As; the provider document is read back before success. No general
WebView download listener or arbitrary-URL fetch is installed. Tests:
`fileExport.client.test.ts`, `AttachmentExportTest.java`, and the opt-in installed
`THINGTIME_FILE_EXPORT_TEST=1` History check documented in `android/README.md`.

`SessionCookie` pins the exact native export authentication credential from the
canonical `tt_auth` cookie; unrelated cookie refreshes do not invalidate it.
Missing, duplicate or changed credentials remain refused. `SessionCookieTest`
and `fileExport.client.test.ts` cover the session and native-error regressions.


## iOS History exports

`iOS/Thingtime/Files/FileExportBridge.swift` negotiates the shared
`fileExportVersion` 1.0.0 contract. `apple/FileSync/.../FileVersionExport.swift`
validates immutable attachment metadata, reads bounded ranges into private cache,
verifies fingerprints and publishes an exclusive copy into a one-use Files folder
selection. WebView main-frame/origin checks, exact-auth-cookie pinning and fresh
owner checks surround the picker/save. No persistent grant or new API is added.
Tests: `FileVersionExportTests`, `FileExportBridgeTests`, and opt-in
`FileExportInstalledTests` via `THINGTIME_FILE_EXPORT_TEST=1` on the existing iOS
installed acceptance script. See README for the disposable fixture and manual
steps. Installed simulator export and restore pass; physical providers, Mac
exports and cross-folder content-ID retrieval remain in the sync ledger.


## Android binary upload ranges

Access 1.4 selects `read-range` in `fileSync/mobileFolders.client.ts`.
`mobileRangeFrames.receiveMobileReadFrame` assembles strictly ordered, correlated
binary frames and acknowledges each native nonce. Android `FolderRangeSink`
bounds backpressure; `FolderReader.readRange` and `ManagedFileStore.readRange`
return verified bounded bytes through the existing `FolderBridge` grant and
owner checks. `MainActivity` advertises 1.4 only with WebView ArrayBuffer support.
Tests extend mobile folder/frame tests, `FolderRangeSinkTest`, `FolderReaderTest`,
`ManagedFileStoreTest`, and `DeviceLiveTest`'s opt-in real SAF upload acceptance.

`api.files` 1.3.0 accepts `kind=retained-version` via the existing files route and
`api/utils/files/files.ts`. This binds a verified alternate upload and records a
canonical Timeline effect without advancing the live file or Published head.
Receipt lookup requires the same kind, file and operation. `fileVersions.ts`
recognizes only server retention effects with the reserved receipt identity;
existing History download/restore cards and Files filtering apply. The real
`file-versions.integration.mts` check covers concurrent publication, exact replay,
restore and byte readback. Shared conflict capture now reuses these APIs and native source adapters;
installed capture acceptance and independent backups remain unfinished; see `docs/mobile-file-sync.md`.


`foregroundSync.ts` plans explicit conflict retention through
`conflictResolution.ts`; `executeRetentionRun` and the version-2 journal intent
separate capture from sync/checkpoint publication. `createCloudRetentionTransport`
uses the ordinary verified multipart source and immutable retention receipts.
`conflictRetention.test.ts` covers reopen/source-loss, unchanged live/baseline,
repeat capture and account/configuration/cancellation fences.

## Portable backup vault

`app/backups/manifest.ts` defines bounded portable metadata/range pages and the
small canonical Timeline snapshot descriptor. `api/utils/backups/portableBackup.ts`
freezes a supplied inventory, captures independent chunk bytes, validates source
fingerprints, seals and resumes copies without re-fetching existing chunks.
`localBackupStore.ts` supplies private immutable filesystem storage, not a public
HTTP route or a new database. Providers must supply access/quota and source
boundary guarantees. Run `test:backups`, the `backup:vault` offline CLI and the
foreground API fixture's `--portable-backup` mode. [Format, limits and unfinished
product integration](../portable-backups.md).

`api/utils/backups/cloudFolderBackup.ts` now freezes an explicitly selected Files
inventory into that vault and resumes exact retained attachment ranges after live
edits/Trash. `backup:cloud` runs the worker with a private caller-supplied session
configuration. Creation now uses the shared `cloudInventoryStream.ts` decoder
(Files 1.5.0) and `cloudBackupTree.ts` private SQLite scratch index for bounded
ordering, physical ancestry and identity/path uniqueness. Resume retains its
Files 1.2.0 requirement and unchanged sealed format. Run `test:backups`,
`test-cloud-inventory-pages.mjs`, and the foreground fixture's `--portable-backup
--large-download` for their distinct storage, handler and API/CLI boundaries.
Scratch/snapshot limits remain explicit. See the [cloud capture coverage](../portable-backups.md#cloud-folder-capture);
this does not enumerate all account Things or add server Timeline backup events.

`backups/treeRestorePlan.ts` preflights selected filesystem trees using a bounded
private disk index, including ancestry, paths and final verification records.
Review output streams with backpressure and retains the v1 digest; the former
10,001-item/32-MiB planner bound is removed. The shared
`openSealedBackup` lazy reader avoids per-file inventory rescans.
`backups/localTreeRestore.ts` restores reviewed trees into an exclusively created
private local recovery directory, with durable range checkpoints and exclusive
file publication. `backup:vault plan-tree/restore-tree/resume-tree` and
`test:backups` cover real process-exit recovery, output preservation and local
process exclusion. See [restore boundaries](../portable-backups.md#reviewed-tree-restore).

Mac historical Save As uses `electron/lib/file-export.cjs` and the negotiated
preload `fileExportVersion` bridge consumed by `fileSync/fileExport.client.ts`.
It shares retained attachment identity and canonical multipart fingerprints,
uses session-bound ranges, native destination selection and exclusive verified
publication. See the Mac acceptance section in `docs/mobile-file-sync.md`.


Fresh sync path observations (`api.files` 1.4.0) use
`api/utils/files/inventory.ts` through the existing Files route. Client parsing
and identity/capability checks live in `fileSync/cloudPath.ts` and
`cloudPath.client.ts`; `cloudSyncPort.client.ts` checks the pinned root/path
before native download publication. Keep path absence distinct from HTTP 404
or incomplete inventories. Regressions: `inventory.test.ts`, `cloudPath.test.ts`,
`cloudDownloadPort.test.ts`, and `scripts/mac-file-sync.integration.mts`.


`fileSync/pagedRunJournal.ts` prepares bounded durable operation rows from sealed
paged plans, pins plan identity, and excludes legacy writers on the same root.
`pagedExecute.ts` uses the existing Web Lock and shared per-operation execution,
ordering and receipt policy in `execute.ts`. Journal version 5 preserves prior
captures/plans/runs/checkpoints. Started runs remain retained until a future
paged checkpoint handoff. `pagedRunJournal.test.ts` covers recovery, ordering,
conflicts, concurrency, migration and baseline preservation. The isolated
Chromium 10,001-operation proof uses generated metadata and independent receipts;
native/cloud integration and the live 10,000-path limit remain open.


### Paged baseline publication (2026-10-18)

`fileSync/pagedCheckpointJournal.ts` advances version-6 journal baselines after
complete runs and fresh sealed scans. A bounded five-stream merge overlays
confirmed receipts on the previous baseline before applying the shared agreement
rule, preserving later edits. Exact internal capture instances, distinct pins,
paired-page retries, sealed outputs and atomic publication protect recovery.
Old retries cannot release a newer run or replace its head; legacy writers cannot
downgrade a published paged baseline. `pagedCheckpointJournal.test.ts` and the
400-operation isolated browser proof cover these boundaries. Native/cloud adapter
integration and installed Mac/iOS acceptance are still open; Android is deferred.


### Paged cloud bindings (2026-10-18)

Version-7 inventory pages retain canonical cloud metadata and verify physical
ancestry. `fileSync/cloudBinding.ts` and `pagedRunJournal.ts` prepare bounded
immutable destinations and native Trash receipt links before effects; interrupted
pages and binding configuration changes fail closed. `createPagedCloudSyncPort`
uses the same transport as legacy foreground sync, with indexed binding lookup.
`cloudInventoryJournal.test.ts`, `pagedCloudBindings.test.ts` and a 270-download,
two-browser-restart proof cover storage/transport recovery with generated data.
Stable scan producers, live foreground/worker integration and installed Mac/iOS
acceptance remain open. Android is deferred.


### Mac/iOS foreground paged recovery (2026-10-18)

`MobileSyncConnections.tsx` selects `fileSync/pagedForegroundSync.ts` for Mac/iOS;
Android remains on the legacy runner and deferred. `foregroundSyncContext.ts`
shares live authorization with both runners. Version-8 durable review pages use
`pagedRunReview.ts` and the canonical conflict policy before operation preparation.
Retention releases the active root without changing the baseline, and exact
repeated Ignore reuses receipts. Fresh post-run observation generations prevent
mixing scans across interruption; checkpoint publication remains atomic. Legacy
uncertain work completes before migration. `pagedForegroundSync.test.ts`,
`pagedRunReview.test.ts` and desktop/iOS browser fixtures cover these paths.
Native/cloud producers still supply complete bounded scans; the 10,000-path cap,
installed-device acceptance, worker integration and journal cleanup remain open.


### Bounded foreground metadata lifecycle (2026-10-18)

`fileSync/journalRetention.ts` registers foreground-owned metadata in journal
version 9. `journalMaintenance.ts` retires and deletes it in bounded transactions
under the root lock; tombstones prevent ID reuse until child removal completes.
Active roots/inputs, current baselines, retained receipts and other reader pins
remain protected. `pagedForegroundSync.ts` runs maintenance before new work;
`pagedCheckpointJournal.ts` queues replaced observations for the same cleanup.
Unmanaged/legacy observations are preserved. Eight `journalMaintenance.test.ts`
regressions and `scripts/journal-maintenance.browser.ts` cover interruption,
transaction rollback, scope, stable storage counts and browser-process recovery.


### Native single-path observation (2026-10-18)

`MobileFolderReader.inspect` observes one exact path with bounded retained
metadata, descriptor-relative access and before/after identity checks. Mac folder
access 1.4.0 and iOS 1.2.0 expose it behind final owner/grant revalidation.
`supportsNativePathInspection` negotiates those independent minimums;
`foregroundSyncContext.readLocal` shares the observation between both runners.
`MobileSyncConnections` enables it only for supported non-Photos roots. Missing
entries are explicit; errors never become absence or trigger a scan fallback.
The existing complete scans/10,000-path cap remain until paged producers ship.
Native reader/adapter tests, shared runner tests and the `?capture&inspect`
browser fixture cover the path. Installed acceptance remains open; Android is
deferred. See the dated section in `docs/mobile-file-sync.md` for evidence.


### Cloud inventory stream

`api.files` 1.5.0 routes `rootId&pages=1` to `files/inventoryPages.ts` and
`inventoryStream.ts`, using the shared root authorization and a request-owned
`inventoryQueue.ts`. `fileSync/cloudInventoryPages.client.ts` decodes bounded
NDJSON; `pagedForegroundSync.ts` seals cloud metadata before planning or
checkpoint stamp import. The registry supplies both manifest generators.
Tests: `inventoryPages.test.ts`, `cloudInventoryPages.test.ts`, paged foreground
and Files route tests; `test:files:inventory-pages` uses actual API handlers and
an isolated replica. See the dated sync ledger for acceptance boundaries.

### Bounded cloud path checks

`files/inventory.ts` reads only the matching ancestor chain and streams each
parent's siblings; `inventoryUniqueness.ts` proves cross-row ID/path uniqueness
in bounded anonymous scratch storage. `readCloudInventoryNode` is shared by all
three inventory readers. `api.files` 1.6.0 and `fileSync/cloudPath.ts` negotiate
this wider path-observation contract. Tests: `inventory.test.ts`,
`inventoryUniqueness.test.ts`, `cloudPath.test.ts` and
`test:files:inventory-pages`. See the dated mobile sync ledger for bounds and
installed/large-production acceptance gaps.


### Mac paged transfer acceptance

The early proof's `scripts/mac-fixture-host.mts` composes the production Electron
manager and renderer host factories with only synthetic IPC/window/session
adapters. Negotiation, composite authorization, native guards, transfer worker,
byte/CPU governors and signing remain canonical. Its server observes worker PUTs;
timing rows separate native identity admission/HTTP and digest-worker wall time.
`scripts/mac-fixture-http-observer.mjs` records the canonical native PUT method
and normalized object endpoint through an append barrier; its regression uses
the actual native HTTP uploader without recording signed query/body data.
Full native two-way acceptance requires a provider-backed signed HTTPS download
target; local attachment storage currently lacks it. The explicit
`--upload-start-diagnostic` keeps the same connection/capabilities with an empty
cloud folder, measures only upload, and cannot pass the two-way proof validator.

The test-only `scripts/mac-fixture-transport.mjs` multiplexes result/chunk request
IDs and preserves the native manager's independent polling and active lanes.
Run `test:files:mac-fixture-transport` for held-poll, out-of-order, binary framing,
cancellation and EOF regressions before the native/HTTP proof. Early proof
queue/service and identity-duration aggregates distinguish fixture scheduling
from native work; they do not weaken identity checks or prove installed latency.

`test:files:mac-paged` uses `scripts/test-mac-paged-sync.mjs` to own an isolated
HTTP server, replica and synthetic identity. `mac-file-sync.integration.mts
--paged` connects the real Swift folder adapter to `pagedForegroundSync`,
`nativeInventory`, `cloudInventoryPages.client` and durable conflict choices.
The README documents signing and network isolation. Installed-app/provider
acceptance and the combined foreground path limit remain separate gates.


Wide destination compatibility: `NativeFileDestination.swift` streams sibling
alias checks; Mac access 1.5.1/publication 1.1.1 and iOS access 1.3.1/publication
1.0.1 advertise the correction (Trash 1.2.1). `supportsNativeInventoryPages`
requires the patched contract, so older clients retain bounded scans. The shared
runner lifts the combined path ceiling only with all paged/path/review adapters.
Run `test:files:mac-paged -- --wide` for the API-provisioned 10,003-path Mac proof,
plus Apple staging/Trash tests and `nativeInventory.test.ts` for version gates.
Add `--wide-mixed` to that same runner for 10,033 paths with nested folders and
24 mixed-size native files, exact local/cloud hashes, restart/reply recovery,
complete checkpoints, phase times and unchanged-run transfer reuse. This
remains an isolated local API/native fixture, not installed or provider evidence.
The authenticated attachment-content byte-cache route must also serve a
verified empty stored object as HTTP 200 with zero bytes when its storage GET
has no stream. It checks the current exact-version empty checksum, size and
object existence; missing objects and nonempty null streams remain errors.
Its semantic contract is `api.attachment-content` 1.17.2. Regression:
`attachmentsRoutes.test.ts` plus the mixed native/HTTP fixture.
See [wide native destinations](../mobile-file-sync.md#wide-native-destination-checks--2026-10-19).


### iOS saved-consent resume prerequisite (2026-10-19)

Native publication 1.2.0 adds non-interactive exact approval checks and per-folder
publication capability. The bridge verifies paired-device authority, bookmark
access and final owner/grant/approval state; Photos remains read-only. Shared target
checks now cover Mac and iOS. The iOS runner is still view-owned, so durable
app/background execution and installed-device acceptance remain unfinished.

`attachmentRetention.ts` owns exact-version backup holds (content 1.15.0;
abort/delete/reap 1.2.0). The existing content route accepts bounded owner POST
batches and owner-only `retained=1` ranges. `attachments.ts` fences purge through
that service; the normal retry sweep and storage refund remain canonical. Run
`test:attachments:retention` for real isolated Mongo concurrency/accounting plus
`test:attachments`, `test:backups` and `test:api-capabilities`. See
[the retention rollout boundary](../portable-backups.md#source-version-retention--2026-10-19).

## Anonymous workspace bytes and transfer

`app/local-workspace/attachments.ts` is the dedicated local metadata adapter;
`storage.ts` stores immutable Blobs, legacy byte arrays and JSON atomically under
the same scope and storage ledger. `things.ts` imports/exports/copies/deletes canonical ZIP content
using the existing transfer validators and composition-media rewriter. The normal
`ThingImportDialog` bypasses uploading only for local-only workspaces, while
`thingTransfer/browser.ts` accepts an identity-scoped in-process byte reader.
No server storage key, approval, ownership or moderation verdict is synthesized.

Device admission uses browser capacity and atomic quota failure, rather than
fixed aggregate/record ceilings. Canonical transfer budgets and transport-specific
limits still apply. Missing bytes or checksum failures reject the operation.
Account imports use the separately authorized account adapter described above.
Run `test:local-workspace` and `test:things`; see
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
`media.client.tsx` scopes URL registries to `workspaceIdentityKey` plus the
validated principal/Character partition. Last-view cleanup revokes object URLs;
the existing file lease checks both reads and returned URLs. Shared media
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


## Account post file binding

`AccountFileSync` stages unsubmitted post/comment files without network work;
`AccountThingSync` and `contentHooks.prepare` bind local content to confirmed upload
receipts. `accountThingTransport` pairs PublicThing with the same-ID post companion
for authoritative attachment receipts. `accountExport` includes live bound bytes.
`attachments.remove` discards only unsubmitted device selections. The native
composer saves locally even when the account upload scope has not been approved;
remote upload still requires approval.

PATCH `/things` passes validated attachment IDs to `updateThing`, which inspects
purpose and applies `syncBoundTargetAttachments` inside the content transaction.
Negotiate `api.things-update` 1.11.0 for this atomic behavior; the two manifests use
the same docs entry. Tests: `accountBoundMedia.test.ts`, opt-in
`accountBoundMedia.browser.test.ts`, workspace/attachments/Things/capability suites.
See the [binding checkpoint](../local-workspaces.md#account-post-file-admission-and-binding--2026-10-17)
for explicit remaining coverage.


## Offline removal of authored post/comment files

`AccountFileSync.removeBound` atomically hides device media and preserves deletion
intent/recovery bytes. `accountApi.client.ts` routes the normal editor removal and
idempotent retries directly to that operation; it never waits for draft saving.
`contentHooks.prepare` and the file worker order deletion against immutable parent
writes. Delete 1.6.0 negotiates request-ID + target + version cleanup through the
existing attachment service/store, retaining a private cancellation receipt.
Run workspace, attachment, Things and capability suites plus the enabled
`accountBoundMedia.browser.test.ts`. Cover lost upload/delete responses, wrong
target/purpose, concurrent edits, full quota and cold offline reload; existing
remote bound-file retention/import remain separate gates. See the
[checkpoint](../local-workspaces.md#account-post-and-comment-file-removal--2026-10-17).


Existing owned post/comment originals use `AccountFileSync.retainPost` and the
parent's conditional `AccountThingSync.remember` transaction. Content 1.15.0
returns a whitelisted target/purpose descriptor; delete 1.7.0 supports an observed
bound ID/version/target with `retainReceipt:true`. No upload identity is invented.
`accountBoundRetention.test.ts` covers atomic admission, stale/read-refusal and
quota races; `accountBoundRetention.browser.test.ts` uses a second clean context
for native offline edits/removals and actual private reconnect. Comment update
transport omits the inherited audience snapshot while preserving server policy.
See the [fresh-device checkpoint](../local-workspaces.md#existing-account-post-and-comment-originals--2026-10-17)
and README for the opt-in loopback fixture.


## Offline account post/comment ZIP import

`accountImportSupported` and `LocalThings.import` admit validated bound post/comment
files through the existing `AccountFileSync.contentHooks` transaction. All content,
bytes and queue intents commit locally; upload approval and exact account/plane
verification remain remote requirements. The normal Import dialog does not wait
for uploads. Regressions: `accountBoundImport.test.ts` and the expanded
`accountFileImport.browser.test.ts` using README's existing loopback fixture.
Complete exports of previously remote bound content still require the separate
complete-snapshot acceptance work; partial read caches never prove completeness.


Complete owned post/comment retention now records the original account file IDs
inside the existing `thing-sync` record, atomically with content and bytes.
`accountExport.ts` recognizes this proof for native offline Downloads without a
prior online export. Missing file records still fail; intentional device removals
and pending edits are included. The proof is internal and never portable.
`accountBoundRetention.test.ts` and its opt-in browser fixture cover exact-byte
round trips, retained order, conflict recovery and fresh anonymous import.


`AccountFileSync` checks canonical read-refusal watermarks before exposing retained
account bytes. Only definitive owned-descriptor refusals write those watermarks;
transient failures keep offline access. Reauthorization rechecks descriptors and
atomically fences older responses. `accountApi.client.ts` announces affected
local aliases so active blob previews recheck access; unsynced metadata/recovery
bytes remain in their original scope. `accountExport.ts` also fences dedicated
and keyed remote plans through the existing in-process `assertCurrent` hook.
Run file-retention/export, account read-refusal and workspace suites, plus
`accountFileRetention.browser.test.ts` with the existing cold production-client
fixture. See the [lifetime checkpoint](../local-workspaces.md#retained-file-access-and-remote-export-lifetimes--2026-10-17).


`AccountThingSync.remove` now delegates selected post/comment file children to
`AccountFileSync.contentHooks.removeBound` in its own transaction. Generic protected
children still refuse and roll back; dedicated upload/deletion records retain
recovery bytes and immutable operations. `prepareRemove` holds remote parent
deletion until file cleanup completes, after any uncertain parent write settles.
Tests: `accountBoundMedia.test.ts` and enabled `offlinePostTemplate.browser.test.ts`;
see the [deletion checkpoint](../local-workspaces.md#offline-post-templates-and-bound-parent-deletion--2026-10-17).
## Password-vault attachments

`api/utils/passwords/files.ts` uses an internal `passwordVault` adapter to the
canonical multipart service. The immutable password purpose is refused by normal
attachment routes. Content is browser-encrypted; the per-file key and real name
are wrapped by the account vault on the protected attachment root. Only a saved,
owned password entry may bind the file; deletion and expiry keep existing
exact-version cleanup and accounting. Ciphertext skips external moderation.

Anonymous password attachments use the device password vault rather than the
ordinary attachment store. Their shared UI/archive backend and scoped encrypted
chunk lifecycle are documented in [auth and accounts](auth-accounts-and-admin.md#anonymous-password-files-and-shared-archive-storage).


Password cleanup retains a minimal parent relation in canonical cancellation
receipts (`api.passwords` 1.2.0); the dedicated adapter can acknowledge retries
without retaining names or keys. Ordinary request-ID cancellation refuses that
purpose. Run `passwords/fileLifecycle.test.ts`, attachment tests and the opt-in
`passwordFileLifecycle.api.test.ts`; README documents disposable loopback setup.

Account password files now use `local-workspace/passwordFiles.ts` in the native
UI. `passwordFileReconcile.ts` retains encrypted metadata separately from bytes;
missing objects cannot produce a successful incomplete archive. Independent file
workers and retry review live in `AccountPasswordWorkspace.tsx`. Tests and the
new opt-in `accountPasswordFiles.browser.test.ts` are documented in the
[native account-file checkpoint](../local-workspaces.md#native-account-password-files--2026-10-18).

## Local media processing in reusable Components

`app/webPlatform/mediaPipeline.ts` validates the saved `program.media` contract.
`liveMediaPipeline.ts` binds declarative controls inside the opaque frame;
`hostMediaPipeline.ts` fences requests and owns a terminable secure-context
`mediaWorker.ts`. Mediabunny/WebCodecs decode, scale, encode and mux a selected
local Blob. `mediaOutput.ts` handles random-access mux writes; `mediaExport.ts`
validates the host download. No attachment upload or remote fetch is involved.
`schemas/appSuites/mediaTools.ts` composes ordinary saved Page/Component/Action
Things, with the existing save-draft Action preserving settings as data.
Canonical docs and Lopu discovery guidance live in `docs/builderGuide.ts`.
Run `test:web-platform`, `test:api-capabilities`, `test:vercel-config` and the
isolated real-browser flow in README; see TESTING's local video checklist.

### Sync upload provenance (2026-10-22)

`fileSync/uploadOrigin.ts` defines closed private original-source metadata.
Attachment upload-start 1.7.0 persists the approved client-supplied relative path,
device/root IDs and intended file/folder identity before multipart authority,
including exact queued retries of older reservations. It never grants native
access. Private batch preparation 1.2.1 supplies the same metadata from its
authorized immutable descriptor, including ready/finalizing recovery.
`api.files` 1.8.1 checks initial publication against that destination. Current
moves/restores never rewrite the original source. `api.things` 1.40.0 exposes
provenance only on full owner-session individual detail reads; public, PAT, app
and list projections omit it. Legacy unbound uploads without an explicit saved
retry cannot acquire an inferred path. Standalone upload semantics stay intact.

### General local compressor (2026-10-22)

`webPlatform/LocalMediaPipeline.tsx` binds the same media worker to ordinary
editable child elements through `tt-media-pipeline`. Author the controls directly
as saved Things; `templateToBlocks` preserves individual Builder identity.
No new compressor Page/Component definition ships in the application.
Legacy Web Platform media surfaces mount automatically and read current settings
on Start. `imageFiles.ts` classifies images without loading codec code into the
main bundle; `imageAssets.ts` fetches pinned same-origin WASM only;
`imagePipeline.ts` decodes, auto-orients, resizes, encodes and verifies output
frames, alpha and timing inside the network-disabled worker. See README for
format/animation/SVG limits. Run the media/image tests, template-block tests,
capability coverage and the isolated Chrome acceptance runner.

Local object storage 1.1.0 implements the shared `signDownloadRange` provider
contract with a separate 60-second HMAC GET scope bound to the immutable version
and exact Range. Native target issuance preserves owner/fingerprint gates and
requires an absolute HTTPS storage origin. Run `localAttachmentStorage.test.ts`
and `attachments.test.ts` for scope refusal, byte correctness and owner checks.

### Mac compound transport

`MacSingleUploadOperation.swift`, `folder-upload-single.cjs` and the shared
`FingerprintSource.uploadSingle` negotiate `fileSingleUploadVersion` 1.0.0 for
a bounded regular-file transport under the existing single-file executor.
Strong source checks surround emission, PUT and stored verification. Current
account/configuration/grant authority and shared resources remain mandatory;
publication stays in `cloudTransport.ts`'s guarded `/files` path. Larger files,
symbolic links, custom hooks and unsupported capabilities retain their existing
transport. Run `MacSingleUploadOperationTests`, `folder-upload-single.test.cjs`,
`nativeUpload.client.test.ts` and `cloudTransport.test.ts`; see the dated
[transport contract](../mobile-file-sync.md#bounded-compound-mac-upload-transport--2026-11-06).

### Shared native scan pacing

`filesystem-indexer/crates/indexer/src/resources.rs` owns the shared scan-byte
schedule used by strict and backup hashing in `backup.rs`. Reservations retain
elapsed hashing/metadata work and timer overshoot, with at most 100 ms of idle
credit shared across workers. Cancellation checks remain bounded to 25 ms sleeps.
This is internal resource scheduling; native/HTTP contracts, user-selected scan
and transfer rates, CPU targets and data-size acceptance are unchanged.
Tests: `cargo test --locked --manifest-path filesystem-indexer/Cargo.toml -p commander-indexer`
(fake clock, aggregate small reads, burst bounds and real concurrent cancellation).

### Native HTTP fixture compatibility

`remix/scripts/mac-fixture-capabilities.mjs` declares the native paged fixture's
minimum file, content and batch API requirements. `test-mac-paged-sync.mjs`
checks the exact fixture origin and the shared `capabilitySatisfies` contract
before disposable registration, so compatible additive releases do not stop
real byte-transfer acceptance. Missing, malformed, old or breaking features
still refuse. Run `node --test remix/scripts/mac-fixture-capabilities.test.mjs`
and the relevant `test:files:mac-paged` scenario. The closed HTTP observer records
first parsed body-byte enqueue and completed payload length without switching
the request into flowing mode; its real-network regression delays consumption
and verifies unchanged bytes and diagnostic redaction.
### Reviewed account-file restore

`backups/accountFileRestoreBytes.ts` privately verifies offline current/history
ranges before `cloudTransport.stageCloudFileBytes` uses ordinary approved uploads.
Upload request and target file IDs are independent; runtime scope stays pinned
across stages. `backups/accountFileRestore.ts` composes `cloudFiles.commit` with
current actor/session/root fencing and a durable checkpoint. Existing file writes
negotiate `api.files` 1.12.1 for restore epochs. Attachment inventory reads only
`moderation.status`, excluding provider diagnostics/Dates, and current file
snapshots preserve inert symlink metadata. Run `test:backups`, `test:files`,
`test:api-capabilities` and `test:backups:file-restore`; see the dated contract in
[portable backups](../portable-backups.md#reviewed-account-file-publication--6-november-2026).

The native mixed fixture retains legacy fallback coverage by default. Add
`--canonical-worker` to select the canonical desktop manager, negotiated native
compound/batch/authorization context and scoped TLS, while keeping the same
synthetic bytes, accepted-reply losses and restart assertions. Proof validation
rejects legacy/missing worker parity when the modern lane was requested. Server
PUT observations, retained IDs, exact hashes and admission/HTTP timing make the
transport and cost visible without cached authorization.

`streamingForegroundSync.ts` retains one inventory chunk of no-op folder pairs
only after fresh policy and both point reads. An opposite-feed exact echo can
only defer; it cannot authorize a copy or child. New/changed/evicted observations
and every effect retain current checks; strict reconciliation always reads
fresh. `twoWayStreaming.test.ts` covers policy, scope, stale ancestors, restart
and eviction. Use `--canonical-worker --streaming-two-way` in the mixed native
fixture for the actual deletes-off dual-feed path; scalar deletes-on and legacy
transport lanes remain separate evidence.

For initial folder prefixes, `pagedRunJournal.queuedFolderPeer` reads only
already committed opposite-replica folder inputs through the existing path
index, with a bounded revision scan and fresh-preparation fallback. Guarded
streaming may defer a paired folder without authorizing any effect, child or
checkpoint. Consumed source rows are not peer evidence. Strict reconciliation
still reads both replicas afresh. The canonical mixed fixture reports queued
peer deferrals before first confirmed file alongside byte/hash/recovery proof.
- Local file-sync recovery details: `pagedRunJournal.reservedPublication` performs an owner/root/run-fenced read of the original reserved operation and cloud file binding; `SyncProgressViewer` shows its safe identity and receipt markers only inside the expanded Progress → Recovery details disclosure. This diagnostic does not authorize publication, reset saved work, or interpret a missing server receipt as a terminal fence.

### File media presentation and PDF reading — 2026-11-13

`ThingFilePreview` reads the exact bound attachment for a canonical Files Thing;
`fileMediaPresentation` supplies an explicit embedded render Component. Existing
`renderComponent` declarations retain precedence. Names mode keeps image/video
thumbnails independently of expanded rendered previews. Detail and quick look
reuse the same media path and preserve shared-root/Character authorization.

`PdfDocument` supplies a narrow document/page adapter to `tt-pdf` / `tt-pdf-page`.
Its toolbar is the editable HTML Component tree in `pdfPresentation.ts`; local
`data-tt-pdf` controls do not execute saved Actions or PDF JavaScript. Uploaded
PDFs are recognized from canonical MIME/detected MIME, read through fingerprint
and pinned bounded ranges, and destroyed on identity/navigation changes. Worker,
font, CMap and decoder assets are self-hosted by `ensure-pdf-assets.mjs` during
dev/build; no external document viewer receives file content. Browser integration
is `node remix/scripts/file-media.browser.mjs` (synthetic transport, actual
PDF.js/React, desktop/mobile); production/installed acceptance remains separate.

`pdfViewerBlocks()` exposes the toolbar, individual labels, inputs, buttons,
status and page canvas as ordinary saved element blocks. `HtmlBlockElement`
applies the narrow PDF context to each block while preserving Builder selection
and editing. `api.things` 1.66 / update 1.30 negotiate the additive saved grammar.
PDF documents load on viewport approach; ComponentMedia no longer rejects a
valid attachment list merely because it exceeds 50 items.

### Decoded previews for untyped and encoded files — 2026-12-02

The server keeps every non-media upload opaque (`application/octet-stream`;
`file-type` cannot name text or Apple archives), so files such as the rich-text
"Document" an iPhone shares only downloaded. `EncodedFilePreview` now decodes
them in the browser, as text-only data:

- `encodedFileCore.ts` — sniffing and decoders: Unicode/legacy text, JSON, RTF,
  binary and XML property lists, NSKeyedArchiver graphs (attributed strings,
  Foundation collections, cycles/shared objects bounded), Base64 and gzip/zlib
  layers, hex dumps and tree summaries. Pure; covered by `encodedFileCore.test.ts`
  with Apple-generated synthetic fixtures in `Attachments/fixtures/encoded/`.
- `encodedFileSources.ts` — byte layers: prefix cache, forward-only
  decompression, whole-file decode budget (8 MiB work-on-open, never a limit).
- `attachmentByteReader.client.ts` — the shared exact-version range reader
  (`api.attachment-content` 1.14 fingerprint + ranges), also used by `PdfDocument`.
- `EncodedFilePreview.tsx` — Readable / Structure / Source / Hex views, Show
  more batches, wrap and copy. `FilePreviewModeContext` (`OpenFilePreviews`)
  opens previews on single-file surfaces: `ThingFilePreview`, the `/things`
  quick look (which now renders attachment Things instead of their fields),
  `ThingAttachmentDetail` on `/thing/:id` and `/media/:id`. `PostAttachments`
  rows elsewhere start collapsed with separate Preview and Download controls.
- `filePreviewPreferences.ts` + Settings → Appearance → File previews
  (`FilePreviewSettings.tsx`): enable, expand in posts, wrap, start view; per browser.

No API or capability change. Tests: `encodedFileCore.test.ts` (in
`test:attachments` and `test:file-media`) and `scripts/encoded-file.browser.mjs`.

### Production PDF worker initialization — 2026-11-14

`pdfRuntime.client.getPdfRuntime()` sets the self-hosted worker on the executed loading path. Keep this inside the called initializer: the app’s `sideEffects: false` package contract allows production bundlers to drop setup beside re-exports. `build:client` verifies emitted worker initialization; `test:file-media:production-build` renders a synthetic PDF from the emitted Vite chunks under production CSP with a real worker. The reusable synthetic bytes live in `scripts/pdf-fixture.mjs`; existing desktop/mobile media fixtures use the same document.
