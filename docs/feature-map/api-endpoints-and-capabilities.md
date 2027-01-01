Admin migration status 1.5.0 and run 1.7.0 register
`provision-relational-acl-validator`. `migrations/aclWriteFence.ts` composes the
canonical MongoDB validator installer; `requireAdmin` remains the auth boundary.
Dry run inspects home collection metadata and closed effective collMod authority
without DDL; real run preserves independent
constraints and verifies strict/error readback. Custom plane requests fail before
the lease. Version 1.6.1 adds only safe numeric error codes and closed
driver/code-name labels; raw driver messages and causes are discarded. No
privilege or business-data changes. Test `test:migrations`,
`test:api-capabilities`, ACL fence tests and
`agent-reporting-acceptance.mjs --acl-provisioning` against the built server.

# API endpoints and capabilities

Device commands and node command leases 1.12.0 support empty-input display
sleep and wake for Macs advertising the matching per-action capabilities.
Existing owner and approval checks apply. Run `test:devices` and
`test:api-capabilities` for the command and manifest contracts.

**Cloudflare runtime (2026-11-27).** An endpoint can also run on the Cloudflare
API Worker (`cloudflare/api`) behind the thingtime.com router
(`cloudflare/router`). To enable one:

1. Add `cloudflare: { methods }` to its doc in `apiDocs.ts`, plus
   `sessionFree: true` only if the handler never reads a session.
   `endpoint()` adds the "Cloudflare deployment" docs note.
2. Run `npm --prefix cloudflare/api run generate`, then commit
   `src/routes.generated.ts`.

The same handler and the shared pipeline
(`app/api/utils/http/routeExecution.ts`, also used by Nitro's dispatcher) run on
both runtimes. Never fork a handler for Cloudflare. A handler whose imports
include a native module stays Vercel-only. The Worker serves a route only in production mode, and with the JWT keys unless it is `sessionFree`. MongoDB state for each runtime lives
in `mongodb/runtimeState.ts`; Cloudflare runs it in a fixed pool of Durable
Object shards. Run `npm --prefix cloudflare/api test`,
`npm --prefix cloudflare/router test` and `test:api-capabilities`. See
`cloudflare/api/README.md`.

Device Things use `api.devices-node-things` 1.0.0:
`POST /api/v1/devices/node/things` takes a paired device credential only
(`resolveDeviceActor`, rate bucket `devices.liveSync`) and saves that Mac's
device Things, events, notes and names to its own account
(`api/utils/devices/deviceThings.ts`). No token scope can grant it, so it has no
permissions-table row. Run `test:thing-storage:integration` and
`node --import tsx --test app/api/utils/devices/deviceThings.test.ts`; see
[unified Timeline](../unified-timeline.md#files-on-this-mac--2026-12-20).

The live link uses `api.live-ticket` 1.0.0: `POST /api/v1/live/ticket` returns a
one-minute ticket for a paired device or a signed-in person, and
`nudgeLive` (`api/utils/live/liveLink.ts`) tells the
[Worker](../../cloudflare/live/README.md) that a command or device changed. Call
it after a successful write; it never fails the request. Pages listen through
`useLiveLink` (`app/live/`), Macs through `LiveLink.swift`. Switch `mac.live`,
default off. Run `node --import tsx --test app/live/*.test.ts
app/api/utils/live/*.test.ts` and `npm test` in `cloudflare/live`.

Private diagnostics use `api.devices-diagnostics` and
`api.devices-node-diagnostics` 1.0.0: home-only, private owner management and
narrow paired safe-event append. The service owns live-session/pairing fences,
default provisioning, immutable IDs, accounting and watermarked clear. Both
manifests derive registered routes. `api.auth-me` 1.3 adds non-failing provisioning;
Things 1.68/Things-update 1.30 retain private managed-folder boundaries. See
[the contract](../private-device-diagnostics.md); run diagnostic, schema, owner
query, capability suites and the built API diagnostics fixture.
Run scopes use `api.actions-run-scope` 2.0.0 at `/api/v1/actions/run-scope`
(owner GET review; POST approve, with the `X-Thingtime-Owner-Edit` header).
Relational access uses `api.things-acl` 1.1.0 at
`/api/v1/things/acl` (owner GET pages; POST add/remove). `api.things` 1.65.0
and `api.things-update` 1.29.0 add ACL revision metadata and optional
replacement fencing while preserving complete legacy ACL projections.
Search 1.8.0 and bulk 1.10.0 preserve relational access across list/copy paths.
Private reporting 1.2.0 resumes incomplete preparation with atomic grants and
the same Character; it never restores explicitly revoked access. Group
contracts 1.1.0 remove total group/member ceilings. Follow/friend 1.1.0,
subspaces 1.8.0 and join 1.5.0 remove relational membership admission ceilings.
Run `test:acl:relational`, `test:agent-reporting`, `test:api-capabilities` and
the built HTTP acceptance described in [relational access](../relational-access.md).

`api.things-pins` 1.0.0 registers the private session-only GET/POST
`/api/v1/things/pins` contract. Pins use owner/origin/data-plane/parent-path
identity, bounded cursor reads and revision-fenced writes. Generic Things
reads/writes exclude its protected relational kinds. The shared browser client
negotiates the feature before pin work. See [parent-path pins](../thing-browser-pins.md)
and run `test:things` plus the disposable real API/browser pin acceptance.

`api.chatgpt-mcp` 2.2.1 and `chatgpt.ui` 1.1.1 fix the shared result card's
MCP Apps bridge. `pluginLimitlessCore.ts` initializes the parent host before
standard `tools/call`, bounds and correlates requests, and retains displayed
results on failure. `plugin.ts` advertises the versioned review resource while
serving the historical URI alias. `apiDocs.ts` supplies both API manifests;
`pluginCore.ts` supplies the connector manifest. Legacy `window.openai` is
selected only after initialization is unsupported or times out, never after a
tool dispatch. The read-only MCP Lab hosts the same handshake and refuses tool
execution. Run `test:chatgpt`, `test:api-capabilities` and `test:mcp-demo`, then
complete the connected-host and desktop/mobile checklist in `TESTING.md`.


`api.links-preview` 1.0.0 (`POST /api/v1/links/preview { url }`) unfurls one
public link for the Editor.js link-preview block. The route
(`routes/api/v1/links/preview/_preview.tsx`) is signed-in, same-origin JSON and
fail-closed rate limited (`links.preview`). `api/utils/linkPreview/linkPreview.server.ts`
is the only preview fetcher: public-unicast DNS with a pinned socket
(`api/utils/network/publicAddress.ts`, shared with archive avatars),
re-validated redirects, no credentials, head-only bounded reads, a 10 s
deadline and a short per-process memo. `linkPreviewCore.ts` parses Open Graph /
Twitter / oEmbed and never returns provider HTML. Clients negotiate the feature
in `components/LinkPreview/linkPreviewClient.ts`. Run `test:editorjs` and
`test:api-capabilities`.

`api.ai-models-check` 1.0.0 (`POST /api/v1/ai/models/check`) backs the Lopu model
picker's **Check Models** button. The route (`routes/api/v1/ai/models/check/_check.tsx`)
checks one `{ model }` or `{ providerId }` per request; `api/utils/ai/modelCheck.ts`
sends that choice only "Live? Y/N" on the same client a chat turn uses (no tools,
history or provider fallback), runs the Lopu access gate first and records a
`model-check` usage row (`api.lopu-account-history` 1.1.0). The client store
`components/Lopu/lopuModelCheck.ts` runs rows two at a time, fenced per viewer and
run, and retries short-`Retry-After` 429s boundedly. Rate bucket `ai.models.check`.
Run `test:ai-models`, `test:lopu-ui` and `test:api-capabilities`, then the Lopu
picker checklist in `TESTING.md`.

`api.lopu-chats-reply` 1.27.0 streams `{ type: 'accepted', chatId,
userMessageId, requestId }` first, as soon as `routes/api/v1/lopu/chats/reply/_reply.tsx`
has persisted the user turn; `meta` (provider/model/billing) follows when a
provider starts answering. Clients treat whichever arrives first as acceptance
(`isLopuTurnAccepted` in `components/Lopu/lopuTurnCore.ts`, consumed by
`sendLopuMessagePart` in `lopuChatStore.ts`), and `api/utils/lopu/backgroundTasks.ts`
binds the task's chat from either. Run `test:lopu`, `test:lopu-ui`,
`test:lopu-chat-streaming` and `test:api-capabilities` (Node 24).

Who wrote a Lopu chat or message is a root field, `writtenBy`, from
`ScopedActor.writer` (`utils/auth/scopedUser.ts`); it is never in the crystal or
in an answer. Every writer in `utils/messenger/lopuChats.ts` takes it, and
`readBy` there is the one rule for what a turn reads, its tools included. `writtenWith` on a message
names only the kind. Tests: `utils/lopu/turnWriters.test.mts` and
`turnWriters.integration.test.ts`.

A credential reaches a conversation or a recording only with its scope and
inside its own limits. `utils/lopu/credentialReach.ts` answers that for the chat
and recordings routes. `utils/messenger/conversationReads.ts` answers it for
Things: chats and messages need `lopu.chat` there and are Lopu's; `canView` and
the query clause use the same rule. The owner's session manages the audience of
a conversation (`api.things-acl` 1.1.4). In a chat that it started, a credential
with a read limit has its own messages; `readIn` (`lopuChats.ts`) and `shownChats`
add the owner's when the chat itself is granted to it (`POST /api/v1/things/acl`
with `family: "token"`). `deletesOnlyItsOwn` keeps a chat with other messages.
`startedBy` never counts the direct chat. A new route that takes a chat or recording
id from a credential asks `chatReach` or `recordingReach` first. Test:
`utils/lopu/credentialReach.integration.test.ts`.

A recording's transcript goes to Lopu as its owner saw it last.
`utils/lopu/transcriptCheck.ts` is the one place for that: the job row keeps a
hash per transcript comment (`transcriptHashes`, a protected root field), written
by the worker and by `keepTranscriptHash`, which `things.ts` calls in the
transaction of each create, update and delete, whether or not the change is in
the Thing's History. A new writer of comments must call it too. `ownerSaved` (`utils/actions/ownProgramEdit.ts`)
says that a change came from the comment editor: only `PostComposer` passes
`ownerEdit` to `things.update`, and no shared helper adds it.
`recordingHandoff.ts` sends the text that was compared, and
`transcriptForTurn` adds it again for later turns. The chat keeps the job's id
(`recordingJobId`), and its turns run every Lopu tool and each attached Thing
through `transcriptGuard`: a part that is no longer as it was sent comes back as a
note that it is not available. An Action can save what it reads, so each answer
goes through `whole`: the Action gets all of it, or stops with that note.
`readTranscriptParts` reads the texts first and the job's hashes after them. Page:
`components/Lopu/RecordingHandoff.tsx`. Test:
`utils/lopu/transcriptAsSeen.integration.test.ts`.

`api.lopu-chats` 1.8.0 adds `POST /api/v1/lopu/chats { direct: true }`: it finds
or creates the caller's fixed 1:1 Lopu chat, so Messenger can message Lopu like
a person (people search, **New message**, incoming shares). The stable id is
`lopuDirectChatId` in `api/utils/messenger/lopuChats.ts`
(`findLopuDirectChat` / `openLopuDirectChat`); reopening is ungated and restores
an archived chat, a first creation runs the normal Lopu access gate. The chat
row's `externalSource.direct: true` is projected by `publicExternalAiSource`
(`api.chats` and `api.chats-get` 1.3.0). Clients use
`useMessengerApi().openLopuChat`, `components/Messenger/lopuContact.ts` for the
search match, `isDirectLopuChat`/`shareableChats` for visibility, and
`LopuChatView`'s `share` prop for share delivery. Run `test:lopu`,
`test:messenger`, `test:lopu-ui`, `test:api-capabilities` and
`/scripts/share-lopu.browser.html`.

**Tier item-count allowances (2026-12-02).** `TierQuotas` gains five optional
allowances (`TIER_ALLOWANCE_FIELDS` in `api/utils/subscriptions/tierCatalog.ts`,
`null` = Unlimited, every built-in tier Unlimited): `lopuFilesPerMessage`,
`lopuThingsPerMessage`, `lopuPagesPerMessage`, `lopuRecalledFiles`,
`reminderRelatedThings`. Historical revisions inherit the built-in value
(`optionalTierQuota`, `withResolvedOptionalQuotas`); admins set them per
revision (TierManager, `api.admin-tiers` 1.2.0) or per account
(SubscriptionEditorModal, `api.admin-subscriptions` 1.2.0). `toPublicUser`
projects the resolved `tierAllowances` (`api.auth-me` 1.4.0) for the UI;
servers enforce through `accountTierAllowances` + `checkTierAllowances`
(403 `TIER_ALLOWANCE`) in the Lopu reply route (`api.lopu-chats-reply` 1.25.0,
which also drops the ten-page ceiling) and reminders (`api.lopu-reminders`
1.2.0, body bound 256 KiB). Run `test:subscriptions`, `test:lopu`,
`test:api-capabilities` and `/scripts/tier-allowances.browser.html`.

**Live Claude subscription streaming (2026-12-04).** `api.lopu-chats-reply`
1.26.0: the Claude Code adapter (`createClaudeOAuthClient` in
`api/utils/ai/claudeOAuth.ts`) forwards Claude Code's stream-json reasoning as
`thinking` events and opens SSE blocks in arrival order — a tool starts once
`createTtToolTextParser` (`api/utils/lopu/toolTextParser.ts`) has a closed name,
streams exact input-JSON prefixes and closes when its fence closes; a mismatch
between streamed and parsed arguments fails the reply. `claudeOAuthPrompt`
drops reasoning from later hops. The waiting bubble (`Thinking` in
`components/Lopu/LopuChatView.tsx`, helpers `lopuThinkingPreview` /
`formatLopuElapsed`) shows elapsed time and the newest reasoning. Run
`test:ai-models`, `test:lopu-chat-streaming`, `test:lopu-ui`,
`test:api-capabilities` and `/scripts/lopu-thinking.browser.html`.

`api.lopu-chats-reply` 1.24.0 removes the ten-item ceiling on `attachmentIds`
and `thingIds` (`lopuReferenceIds` in `api/utils/lopu/chatAttachments.ts`);
`api.lopu-background-tasks` 1.4.0 raises the shared request-body bound to
`AI_TASK_MAX_REQUEST_BYTES` (1 MiB). `resolveLopuMedia`
(`api/utils/lopu/chatMedia.server.ts`) lists every file and sends contents
within `LOPU_MEDIA_MAX_ITEMS` (Claude's 20-block many-image rule) and the byte
budgets; `lopuReferenceContext` inlines whole Things and names the rest for
`get_thing`. Clients negotiate only when a turn exceeds ten files/Things
(`lopuReplyNeedsUncappedReferences`) or 256 KiB (`aiTaskFetch`). Run
`test:lopu`, `test:lopu-ui` and `test:api-capabilities`.

`api.lopu-chats-reply` 1.23.2 provides fixed safe Console failure diagnostics
for recognized structured billing, spend-limit, model-access and unsupported
parameter responses. `ai/anthropicApiKey.ts` classifies complete known templates;
unknown errors retain status only. No raw upstream body is returned or logged.
Personal-provider chat clients negotiate this patch. Run `test:anthropic-api-key`,
`test:lopu-chat-streaming`, and `test:api-capabilities`.

Connections feed 2.0.2 identifies exact Facebook Graph HTTP 400 code 200/subcode
2069030 as a New Pages Experience endpoint/account restriction using fixed copy.
Diagnostics 1.0.1 retains `permission-denied` for that restriction independently
of confirmed grants. Existing client shapes and minimum ranges remain compatible.
Run `test:connections` and the compiled Connections smoke after building.

Device sync control 1.6.0 adds an optional exact saved-intent recovery command
for an idle worker with a retained strict scanner. The browser requires both the
selected origin's compatible feature, the executing worker's independent
recovery advertisement and an owner-private strictCapturePending job hint;
earlier workers and first-time intents keep queue-only enrollment. The worker
rechecks pause, config revision, original job and scanner under the root lock
before native cleanup and preserves the original receipts and job ID. Version
1.5.0 added config-scoped activity and paged receipt history
to the existing command/status protocol. `fileSync/remoteSyncWorker.client.ts` reads the
same native receipt journal used locally; `api/utils/devices/` enforces pairing,
owning account and private-config authorization. Closed result validation and
client requirement maps must stay aligned. Attachment upload deduplication and
its activation/consolidation migrations use the canonical attachment lifecycle;
see [device sync configs](../device-sync-configs.md) for rollout and deletion
invariants, and the `TESTING.md` checklist for real API acceptance.
`api.files` 1.13.0 adds a terminal no-effect response to the existing Files
operation lookup and a same-route POST fence for the original file upload ID.
The canonical Timeline event identity resolves races against late commits;
complete-first returns the immutable original receipt. `cloudTransport.ts`
negotiates 1.13.0 only for this recovery action, and `pagedRunJournal.ts`
requires the exact receipt before retiring a dispatched row. A null lookup
alone is never proof that an old write cannot still commit. Run the focused
file sync tests and `test-cloud-inventory-pages.mjs --empty-files` for its
real-route replica-set race.

`api.agent-overview` 2.1.0 adds optional multi-select task level, status and
project filters to `GET /api/v1/agent-overview`. The read adapter applies them
to the authorized hierarchy before pagination. The response includes effective
selections and unfiltered authorized choices. Saved pages negotiate 2.1.0 to use
the new filters. See [the overview adapter](../agent-overview.md) and run
`test:agent-overview` and `test:api-capabilities`.

`api.agent-overview` 2.2.0 adds optional `archive` task filtering and
allowlisted per-task `lastActivityAt`, `statusGroup` and `openQuestions` fields.
Archive remains saved task data updated through authorized saved Actions; this
read adapter does not mutate it or use owner-home library Archive. The cursor
includes archive selection. See [the overview adapter](../agent-overview.md).

`api.agent-overview` 2.3.0 adds optional `pageSize` (1 to 500, default 50; a
response batch that `nextCursor` continues, never a record limit) and
allowlisted task-row `priority`, `priorityRank`, `dueAt` and `projectTitle`. Saved pages may
name 2.3.0 in a live source (`remix/app/schemas/liveSources.ts`). 2.4.0 adds
a `Server-Timing` header to the JSON read (durations and page/record counts
per source, no record content). 2.5.0 adds optional `fields` (send only the
named record lists; counts unchanged) and `query`/`project` durations per
source in that header. Run
`test:agent-overview` and `test:api-capabilities`.

Saved source `retainOnInputChange` is an additive Builder composition contract:
`api.things` 1.65.0, `api.things-update` 1.29.0 and
`api.webpages-resolve` 1.20.0 validate and preserve unique non-ID source
input names. Runtime retention remains scoped to the same authorized page,
source and identity. See [the overview adapter](../agent-overview.md).
The Builder endpoint docs (`things`, `things-update`, `webpages-resolve`,
`components-browse`, `actions-run`, `webpages-demos`, `webpages-suites-install`,
`builder-workspaces`) carry the shared `BUILDER_FAST_PAGES_NOTE` from
`app/docs/apiDocs.ts`; see [fast Builder pages](../builder-performance.md).
`api.things` 1.73.0, `api.things-update` 1.33.0 and `api.webpages-resolve`
1.22.0 carry `BUILDER_LISTS_NOTE` (keyed/windowed `ttEach`, `$ui`
scroll/focus/batch/toast, component-block `props`); clients negotiate them
through `LIST_WINDOW_REQUIREMENTS` / `usesListWindows` in
`app/schemas/authoredControls.ts`. Agent-readable docs (`/llms.txt`,
`/docs/builder/<section>.md`, `/docs/template-schema.json`) are page-shell
routes, not API endpoints; they are listed in the `/api/docs` entry. See
[Builder lists, scrolling and state](../builder-lists-and-scrolling.md).
Run `node scripts/live-source-navigation.browser.mjs` from `remix/` for the
synthetic desktop/mobile query, cache, focus and target-identity regression;
the Agent overview checklist in `TESTING.md` covers saved-page acceptance.

Owner Things archive uses additive `api.things` 1.59.0,
`api.things-search` 1.5.0 and `api.things-bulk` 1.8.0. Explicit home-owner
filters apply before pagination; the bulk route updates only protected private
library metadata. See [Things and folders](things-and-folders.md).

Thing storage choices use `api.things-storage-policy` 1.0.0 and the registered
`/api/v1/things/storage-policy` GET/POST route. The Things utility layer rechecks
source ownership and per-device identity, atomically fences policy revisions,
and pages exact authorized attachment descriptors. Browser credentials are
HttpOnly; private policy rows are excluded from generic Thing discovery. See
[the placement contract](../thing-storage.md) and its opt-in real replica test.

`api.things-metadata` 1.0.0 registers GET/POST
`/api/v1/things/metadata` in the canonical docs registry and Nitro import map.
GET reads authorized current measurements; same-origin owning-session POST
saves a protected derived reference. Clients negotiate this feature before
either operation. Both manifests and `test:api-capabilities` cover it; run
`test:thing-metadata:integration` for real handlers, ACLs, concurrent rebuilds,
deletion and checksum-verified original file bytes. See [Thing metadata](../thing-metadata.md).

`api.file-sync-transfer-admissions` 1.3.0 extends
`POST /api/v1/files/sync-transfer-admissions`. The owner can admit publication
of an exact private Photos original or open a revocable iPhone run for subsequent original reservations. The current native runner can update a previously verified same-grant original through the canonical Files revision guard. Existing 1.0.0 admissions still authorize
signing and completing only the original reservation. Optional v4 Photos policy
requires `api.things` 1.53.0 and `api.things-update` 1.21.0. The import map and registry describe the route;
`test:api-capabilities` checks negotiation and `test:files:transfer-admissions`
exercises the built API. See [transfer admissions](../file-sync-transfer-admissions.md).

## Public downloads catalog

`GET /api/v1/downloads` (`api.downloads` 1.0.0, route
`app/routes/api/v1/downloads/_downloads.tsx`) is public and identical for every
caller. `app/api/utils/downloads/releases.ts` holds the product list
(`DOWNLOAD_PRODUCTS`: platform, copy, install steps, and either a GitHub tag
prefix plus asset pattern, a real link, or an unavailable reason), pages through
the GitHub releases API, drops drafts and pre-releases, and keeps a 5-minute
in-instance cache that also serves stale data when GitHub fails. The route sets
`s-maxage=300, stale-while-revalidate=86400`. Asset URLs must start with
`https://github.com/`. To list a newly published app, add one product row; the
page at `/downloads` (`app/routes/downloads.tsx`) needs no change. Tests:
`app/api/utils/downloads/releases.test.ts` (in `test:api-capabilities`).

## Private device observations and locate actions

`deviceObservations.ts` implements owner-only location reads/settings and
device-bearer observations, with collection-generation fencing, immutable
sample IDs, observed/received timestamps and accounted retention cleanup.
The observations, observation-settings, node-observations and cleanup routes
have independently negotiated `api.devices-*` features at 1.0.0, except two at
1.1.0. Node-observations also takes `{observations: [...]}`: one transaction,
with a result for each sample. Devices queue samples and send a batch every few
minutes; do not add a client that sends one request per sample
([why](../../NOTES/device-location-upload-cost-2026-12-24.md)). POST to
observations asks one phone for a fresh fix through `sendDeviceWake` in
`notifications/apns.ts`; the web side is `DeviceLocationRequest.tsx`, and
`MobileDeviceLocation.answerRequest()` answers. History is
relational protected `device-observation` Things, not a growing device array.

`deviceAlerts.ts` and `deviceAlertMedia.ts` implement owner-targeted alerts,
bound APNs registrations, lease-authorized attachment versions and prepared
notification sounds. Their alerts/node-push/node-media/node-alert-sounds
features are 1.0.0; command features are 1.11.0. Devices/node-state 1.15.0
accept a closed optional model descriptor patch. Notification lists/settings
1.8.0 include device-alert history. Notifications-devices 1.3.0 removes the
old registration count limits that could discard existing device bindings.
Reuse existing ownership/session checks,
command approvals, leases, media holds and notification history. APNs provider
acceptance never asserts playback; uncertain effects retain their request ID.

Run `test:devices`, `test:api-capabilities`, the built-server manifest smoke,
and the native mobile/Node suites. `DeviceLocationWorkspace` is a scope-fenced
read/action adapter for private saved editable layouts, with canonical uploads
and a separately negotiated native location bridge. No new MCP is introduced.

## Independent backup destinations

`api.backup-destinations` 1.0.0 registers private full-account home-plane
`GET /api/v1/backups/destinations` in the docs registry and Nitro map. The shared
client negotiates its explicit requirement map before reading. Fixed-label
administrator vault registration is selected by exact deployment environment
and origin; only opaque destination IDs, labels and configured-unverified
status are projected. Primary attachment bucket reuse refuses. This is
configuration discovery only: execution remains unavailable. Run destination
unit/route tests, `test:api-capabilities` and the compiled
`scripts/smoke-built-backup-destinations.mjs --bundle <output>` proof; see
[independent destination setup](../backup-destinations.md).

## Incoming-share message compatibility

`api.chats-messages` 1.3.0 accepts large purpose-matched attachment selections
and message text without the old 25-item/4,000-character product ceilings.
`api.chats-messages-edit` 1.1.0 removes the matching edit ceiling. Both public
manifests derive these versions from `apiDocs.ts`; the Messenger client
negotiates them before mutation. No new HTTP route or permission is introduced.
Native sharing negotiates its own exact-origin `thingtimeShare` 1.x bridge.
Zero-byte social files require upload-start 1.9.0 and upload-complete 1.7.0.
Long shared Data text requires Things 1.50.0; updates, imports and the built-in
schema descriptor publish compatible contracts 1.19.0, 1.13.0 and 1.2.0.
Run `test:api-capabilities`, the attachment service tests, and the built-server
incoming-share acceptance before release.


## Connector confirmations and large mutation plans

`api.settings-connector-protections` 1.0.0 registers GET/POST
`/api/v1/settings/connector-protections`; the current owning account alone may
write its ten confirmation preferences, with `X-Thingtime-Expected-Actor` and
same-origin validation. Connected Things PATs can read their own effective
policy but cannot disable it. Missing settings default to enabled; failed
negotiation/read requires confirmation. `api.chatgpt-mcp` 2.0.0 uses compact
signed preview references, encrypted staged plans, paged review/history and
single-use application. Current account preferences are checked again at
application, including the underlying operation and workflow/undo rules.
Run `test:chatgpt`, `test:api-capabilities`, and
`test:connector-mutations:acceptance`. See the hosted connector documentation
for staged text parts and unavoidable upstream transport constraints.

## MCP permission upgrades

`api.chatgpt-mcp` 2.2.0 adds tool-level `insufficient_scope` and exact-account
scope requests on the existing `login_thingtime` tool. `api.chatgpt-oauth-authorize`
1.3.0 displays independent requested permissions and binds consent to an exact
first-party browser session. `api.chatgpt-oauth-token` 1.1.0 issues and rotates
the approved OAuth scopes, with PKCE, one-use and live backing PAT checks.
`api.chatgpt-oauth-register` 1.1.0 validates optional scope metadata. The MCP's
own manifest publishes `chatgpt.oauth` 1.12.0 and maps its existing discovery and
token routes. `api.chatgpt-oauth-authorize` 1.4.0, `api.chatgpt-oauth-register`
1.2.0 and `chatgpt.oauth` 1.13.0 add Claude clients: the pinned Claude Code CIMD
with a loopback `/callback`, and registered exact Claude callbacks
(`claude://claude.ai/mcp-auth-callback/sdk` for the desktop app, plus the
`claude.ai`/`claude.com` hosted connector callbacks) in `pluginCore.ts`.
`api.chatgpt-oauth-authorize` 1.5.0, `api.chatgpt-oauth-register` 1.3.0 and
`chatgpt.oauth` 1.14.0 default new connections to `things` plus
`agents.report` (`DEFAULT_MCP_CONNECTION_SCOPES`), open the access rules with
covered capabilities ticked and locked, name tokens per app through
`oauthClientIdentity`/`mcpConnectionTokenName`, and sign a bounded
`client_name` hint into DCR client IDs. Test both public manifests and run the built scoped reconnect
check in [reporting](../agent-reporting.md).

`api.devices` and `api.devices-node-state` 1.14.0 add optional host resource
measurements to the existing device state mirror. `DeviceResources.swift`
samples host counters, `ThingtimeAPIClient` sends the fields only to a
compatible paired origin, and `normalizeDeviceState` validates the scalar
allowlist for writes and the owner-only read projection. Older snapshots omit
these fields. Run `test:devices`, `test:api-capabilities`, and the
`DeviceResourcesTests` Swift suite. See the [native node guide](../../macos/ThingtimeNode/README.md).

`api.devices-sync-control` 1.1.0 adds `/api/v1/devices/sync-control` for the
account browser and installed sync worker. `deviceSyncControl.ts` authenticates
the owner and current device pairing, delivers an immutable request once, and
accepts a result only from its claiming lease. Protected `device-sync-control`
Things reuse the device queue/unique-key indexes, secure BinData payloads and
shared control TTL; no new collection or index is introduced. File bytes and
native grants remain on the device. Optional owner-private `roots[].sourcePath`
location metadata survives the encrypted status result; it grants no ancestor
access and never appears in a public manifest. Run `test:devices`, `test:api-capabilities`
and `test:schemas`; see [browser device sync](../browser-device-sync.md).

`api.admin-mongodb-connections` 1.1.0 registers the private administrator
`GET /api/v1/admin/mongodb/connections` in the docs registry and Nitro map.
The shared `useApi` client negotiates it against the selected origin. Its reply
separates optional selected-server totals from paginated runtime/pool observations
and explicitly declares incomplete coverage. Optional monitoring topology models,
pool retention settings and allowlisted cumulative request-feature use explain
deployment costs without claiming measured monitoring or exclusive socket use.
Run `test:mongodb-connections`,
`test:api-capabilities` and `scripts/mongodb-connections-acceptance.mjs`; see
[connection inventory](../mongodb-connections.md).

Private task reporting publishes `api.agent-reporting` 1.4.0 on
`POST /api/v1/agents/reporting`; both manifests derive it from `apiDocs.ts` and
the Nitro route map. Version 1.1.0 can reconcile an already saved coordination
post with the same receipt and payload after moderation release, without
writing the post again. Version 1.3.0 adds the `upload` and `publish`
operations and `postIds` on `get`, for further Character posts with files. Those
two operations need the exact `agents.publish` row as well as `agents.report`.
Version 1.4.0 notifies the workspace owner of a saved question. The
ChatGPT MCP surface publishes `api.chatgpt-mcp` 2.4.0 and its separate
`chatgpt.agent-reporting` 1.2.0 contract. OAuth authorization
publishes `api.chatgpt-oauth-authorize` 1.7.0 and `chatgpt.oauth` 1.16.0, which
advertise `agents.publish` and `notifications.send` beside `agents.report`. The
`agents.publish` row is new in
`api.tokens` 1.4.0, `api.user-request-token` 1.2.0, `api.tokens-requests` 1.2.0,
`api.oauth-scopes` 1.2.0, `api.oauth-authorize` 1.2.0 and
`api.oauth-desktop-authorize` 1.4.0.
The reporting tools
negotiate reporting, Characters and overview at the connected account's exact
origin, and require `agents.report` independently of `things`. Run
`test:agent-reporting`, `test:chatgpt` and `test:api-capabilities`; see
[the reporting runbook](../agent-reporting.md).

Explicit Thing presentation is shared crystal metadata: `registry.ts`
`validateThingtimeCrystal` retains `renderComponent` after each typed content
allowlist and validates embedded definitions through the canonical Component
sanitizer. `api.things` 1.42.0 and `api.things-update` 1.13.0 advertise it through
both generated manifests. The first-party create/PATCH/PUT client negotiates
1.42.0 when it sends a declaration. Omitted PATCH metadata survives content
edits; `null` clears the declaration (the key is removed, and readers treat an
older stored `null` as absent); replacement omission removes it too. Malformed declarations fail validation. Saved pointers
never grant Component/dependency access. `renderComponentDeclaration.ts` shares
the declaration grammar and root-over-nested post precedence with rendering.
`renderArgs` sits beside it with the same presence rules: the Thing's own JSON
values for the Component's arguments, where `null` or `{}` removes the key. Posts
and rich comments also accept `thingFrame: 'bare'` (attached Things without a
surface, padding or title row). `api.things` 1.82.0 and `api.things-update`
1.42.0 advertise both; post and comment projections return `renderComponent`,
`renderArgs` and `thingFrame` through `postDesignOf` in `things.ts`, all null
for a body removed by moderators. The client contract is
`components/Feed/postDesign.ts` (`POST_DESIGN_REQUIREMENTS`).
Run `test:schemas`, `test:feed`, `test:api-capabilities` and the isolated
`subspace-messages-acceptance.mjs` typed-post/comment persistence checks.

Environment API gateway ingress is negotiated through `api.environment-gateway`
1.2.2 and `/.well-known/thingtime-capabilities.json`. Server deployments use
the build-bundled `mongoConnectionPolicy` (`proxy` by default, `dedicated` by
opt-in) with the `THINGTIME_MONGODB_CONNECTION_MODE` runtime override. Dedicated
mode executes its own backend, advertises `gateway: null`, and refuses relay
traffic; it does not imply an isolated database. See [the gateway runbook](../environment-api-gateway.md)
for the audited environment mapping and observed activation evidence. Admitted
work leases in `deployment/environmentGateway.ts` fence demotion and preserve
inflight streams/background saves; static and follower traffic cannot delay
pool drain. `mongodb/mongodb.ts` attaches idle-enabled clients to Vercel's
suspension helper. Run gateway, collections and built transport acceptance.

Mobile device descriptors use `app/devices/platform.ts` across validation,
projection, schemas and client types. `api.devices` 1.10.0 and
`api.devices-pairing-claim` 1.1.0 add iOS/Android to the existing signed pairing
protocol. Run `test:devices`, `test:schemas` and `test:api-capabilities`.
See [mobile sync acceptance](../mobile-file-sync.md) for pending native clients.

`api.devices-node-identity` 1.0.0 is a private device-token-only GET: the token
fixes both IDs and the owned device must still exist. `api.devices-disconnect`
1.0.0 is a full-user POST accepting only `deviceId`; `disconnectDevice.ts` revokes
that owner's matching device sessions in the home transaction while retaining
Things/files. Both routes use the import map and docs registry. Native
`ThingtimeAPIClient.verifyFileSyncIdentity` negotiates the optional identity
feature and selects the exact local credential. `device-identity.integration.mts`
checks real signed pairing, privacy, owner-only disconnect, no claim revival, and
repair/take over of one entry.

`api.devices-pairing` 1.2.0 accepts an optional owned `deviceId` and echoes it;
completing that claim runs `relinkDevice()` in `devices/devices.ts`. The entry
keeps its ID, folders, history and permission mode; its descriptor and
capabilities are replaced, earlier device sessions are revoked, live state rows
are dropped and unfinished commands are cancelled. `api.devices` 1.17.0 adds
`connected`: whether any device credential is still valid, apart from `online`.
Clients must check the echoed `deviceId`, because an older server ignores it and
would add another device. Run `test:devices` (`relinkDevice.test.mts`).
Character agent discovery uses `remix/scripts/character-coordination-preflight.ts`
and the shared `capabilityContract.ts` SemVer/origin contract. Run
`npm --prefix remix run characters:preflight -- --origin <selected-origin>` and
`test:characters-preflight`; see [the coordination runbook](../characters.md#agent-coordination).
This read-only client adds no route, permission or server contract. Edge refusal
must remain distinct from missing capabilities, authentication and membership.

Paired Mac inventory uses `api.devices` 1.10.0 and `api.devices-node-state`
1.11.0 (`deviceMenuBar.ts`, native `MenuBarTelemetry.swift`). Approved Bash uses
`api.devices-commands` / `api.devices-node-commands` 1.10.0 (`deviceScript.ts`,
native `DeviceScript.swift`). Both extend existing routes. Optional native
negotiation preserves compatibility with older origins; script leases require
explicit approved envelopes. Editable suites live in `appSuites/macMenuBar.ts`
and `appSuites/deviceScripts.ts`; scripts retain results only on explicit
private-Thing creation. See README and TESTING for limits and acceptance.

Timeline 1.18.0 adds named versions, undo and version export on the existing
route: the POST command `name-version` (`api/utils/timeline/versionNames.ts`,
shared `timeline/versionNames.ts`, protected kind `timeline-version-name`),
`mode: 'undo'` on preview-version/apply-version (`api/utils/timeline/versions.ts`
with injectable `entries/nodes/snapshot/deleted/recorded/live` seams,
`TIMELINE_UNDO_LABEL` in `timeline/publishedVersion.ts`), GET `export=1`
(`api/utils/timeline/exportVersion.ts`, `timeline.export` rate limit), and
page / `eventId` reads carrying `names` beside `notes`. Register changes in
`apiDocs.ts` (both capability pins), keep the kind in `schemas/registry.ts`,
and run `test:timeline`, `test:api-capabilities` and `test:timeline:versions`.

Timeline 1.17.0 adds contextual notes on the existing route: POST commands
`add-note`, `explain-change` and `remove-note` (`api/utils/timeline/notes.ts`,
shared `timeline/notes.ts`), page and `eventId` reads carry `notes`, and
`timeline.explain` rate-limits Lopu explanations (`api/utils/timeline/explain.ts`
over the Lopu platform model routing). Register changes in `apiDocs.ts`, keep the
`timeline-note` protected kind in `schemas/registry.ts`, and run
`test:timeline`, `test:api-capabilities` and `test:timeline:notes`.

Server Action admission/outcomes use `api/utils/timeline/actionOutcome.ts` and
shared `timeline/actionOutcome.ts`, called from the canonical server executor.
They retain safe effect receipts in the existing Timeline, never a new history
store or growing array. `api.actions-run` 1.37.0 and `api.timeline` 1.16.0 publish
this contract; the first-party client negotiates it. `test:timeline:action-outcomes`
checks real replica APIs, optional quota, privacy, partial failures and sealed
completion recovery. `timeline/actionRecovery.ts` validates delivery bundles;
`api/utils/timeline/actionRecovery.ts` verifies server proofs and admissions.
`localBackend.client.ts`, the existing IndexedDB store/sync and `useApi` retain
and resend the identical canonical event. `auth/jwt.ts` provides a durable
content seal using configured keys, never the development fallback. See
[the Timeline ledger](../unified-timeline.md) for incomplete-receipt boundaries.

Timeline 1.13.0 adds `related=1` with an owned webpage `thingId` to the existing
GET route. Cursor reads require `relatedRevision`; changed current-composition
membership returns `reset: true`. Shared definitions never expose another author's
private event graph. See `api/utils/timeline/relatedHistory.ts`,
`test:timeline:related` and [the Timeline contract](../unified-timeline.md).

Timeline 1.9.0 adds direct private `branchId` + `thingId` lookup on the same
route; the shared client/sync path validates identity and caches canonical
branch/head records without consuming queued pushes. See
[the Timeline contract](../unified-timeline.md).

Timeline 1.6.0 accepts explicit `storage=home` on the existing route while
`ownerId`/`dataPlane` remain authorization and identity fences. The scoped home
context applies to discovery, paging, drafts, exact versions, branches and
restoration without changing the surrounding request's database selection.

`api.mongodb-endpoint` 1.1.0 publishes root-data `dataPlane` using the same
canonical key as Timeline. `X-Thingtime-Expected-Data-Plane` is an optional
precondition on dispatched API requests: malformed keys return 400; a changed
selection returns 409 before the handler. It checks the selected source before
any explicit home/admin routing and grants no access. Ordinary source-fenced
requests preserve their header and selection through the same fallback as root
data; the upstream enforces the precondition. `app/api/utils/mongodb/dataPlane.ts` owns the identity and guard;
`app/utils/dataPlane.ts` owns the shared public validation/header/link helpers.

Saved theme history uses `api.themes` / `api.themes-delete` 1.1.0 and
`api.timeline` 1.5.0. The dedicated home writer records approved token versions
and retained deletion in its content transaction; no new endpoint or collection
is introduced. See [the Timeline contract](../unified-timeline.md).

`api.themes` 1.2.0 and `api.themes-shared` 1.1.0 add optional focus border,
two glow colours, blur and strength tokens. Theme saves negotiate 1.2.0 through
`theme/capabilities.ts`; older theme documents receive defaults without losing
other settings. `test:theme` covers normalization and the authenticated route,
while `test:api-capabilities` covers both manifests and client compatibility.

All data access goes through `/api/v1/...` (`FUNDAMENTALS.md` §1). Nitro
routes every documented endpoint to one catch-all handler; the docs registry is
the source of truth for the route table and both capability manifests.

Saved Webpage writes with editable intrinsic `tt-form`, `tt-select`, `tt-style`,
`tt-change` and `tt-mapbox` blocks require `api.things` 1.44.0 on create and
`api.things-update` 1.14.0 on update. Builder negotiates these before saving;
`api.webpages-resolve` remains the independent read contract.

Stored map source Actions are discovered through shared composition
(`api.actions-run` 1.39.0) and retargeted to their copied IDs in private copies
(`api.things-fork` 1.8.0). Map inputs and runtime row values do not grant access.

`scope: "app"` on the same endpoint copies a whole app without its rows
(`api.things-fork` 1.11.0). See [Copy a whole app](../copy-an-app.md).

## Where the code lives

| Concern | Path |
| --- | --- |
| Catch-all handler and import map (`routeModules`) | `remix/server/routes/api/[...].ts` |
| Endpoint docs registry (`endpoint({...})` entries, `apiV1RouteKeys`, `createApiCapabilitiesManifest`) | `app/docs/apiDocs.ts` |
| Discovery manifest `/.well-known/thingtime-capabilities.json` | `app/api/utils/capabilities/thingtimeCapabilities.ts`, handler `remix/server/handlers/thingtime-capabilities.ts` |
| Legacy manifest `/api/v1/capabilities` | built in the catch-all from `createApiCapabilitiesManifest` |
| Client negotiation | `app/api/utils/capabilities/requireCapability.client.ts` (`requireThingtimeCapability(feature, minVersion)`), `capabilityContract.ts` |
| Nitro config (route table derived from docs, assets mounts) | `remix/nitro.config.ts` |
| HTTP helpers | `app/api/http.ts` (`json`, `readJsonBody`, `requireJsonContentType`, `redirect`) |
| Current user / actors | `app/api/utils/auth/getCurrentUser.ts`, `resolveThingsActor` (PATs, app tokens) |
| Rate limiting | `app/api/utils/rateLimit/config.ts` (`RATE_LIMIT_DEFAULTS`), `enforce.ts` (`enforceRateLimit(request, key, identity, { failClosed })`) |
| Route conventions example | the `themes` family and `app/routes/api/v1/attachments/content/_content.tsx` (dependency-injected loader factory for tests) |

## Adding or changing an endpoint (all steps, in order)

1. **Route file** `app/routes/api/v1/<group>/<name>/_<name>.tsx` exporting
   `loader` (GET/HEAD) and/or `action` (everything else). Return `json(...)`
   with `{ ok: true, ... } | { ok: false, error }`; use `readJsonBody` with a
   size cap for mutations; export a `create<Name>Loader(overrides)` factory so
   tests can inject dependencies.
2. **Import map** entry in `remix/server/routes/api/[...].ts`
   (`'v1/<group>/<name>': () => import(...)`). Missing this → Nitro 404.
3. **Docs entry** in `app/docs/apiDocs.ts`: `endpoint({ id, contractVersion,
   featureVersion, group, title, endpoint, summary, detail, auth, methods,
   steps, requestExamples, responseExamples })`. This registers the route in
   Nitro, creates the `-docs` twin, and publishes `api.<id>` on both manifests.
   Bump versions deliberately: PATCH for compatible corrections, MINOR for
   additive behaviour, MAJOR for removals or incompatible changes.
4. **Rate key** in `RATE_LIMIT_DEFAULTS` when the endpoint reads storage or
   mutates; call `enforceRateLimit` with `failClosed: true` for storage paths.
5. **Client**: add the call to `app/hooks/useApi.tsx` and negotiate
   `requireThingtimeCapability('api.<id>', '<minimum>')` before persisting or
   acting; keep a small requirement map per feature.
6. **Tests**: assert the feature on both manifests and the route in
   `routeModules` (`app/docs/apiCapabilities.test.ts`); route tests beside the
   route; the docs entry auto-generates two `-docs` smoke tests.
7. **Docs**: README section for any env/setup, `TESTING.md` checklist,
   `remix/CHANGELOG.md` under `[Unreleased]`, and the relevant feature map.

## Lopu continuity and native activity contracts

`api.lopu-chats-reply` 1.14.0 and `api.lopu-background-tasks` 1.3.0 describe safe
continuation metadata and local/server management. `continuationWorkflow.server.ts`,
`continuationSteps.server.ts`, `continuationFinalization.server.ts` and
`backgroundTasks.ts` retain a conversation claim until the executor saves its
last output and acknowledges completion. Uncertain work never replays. The
`api.lopu-live-activity` 1.0.0 route registers one aggregate native chat activity.
`readContext.ts` retains up to 16 private JSON-page locators in assistant message
`secure` BinData. `loadLopuHistory` returns them only after chat membership checks;
`restoreReadContext` rereads exact revisions through `get_thing` before any provider
disclosure. Reply 1.19.2 reuses the existing private background transcript for up to eight
completed tool results on an exact verified continuation (`checkpointResults.ts`
and `backgroundTasks.ts`); no Action is replayed. `aiTasks.client.test.mts` covers
terminal output polling and account/deployment boundaries. Reply 1.19.1 repairs tool-protocol stalls without replaying displayed
JSON or mutations. Canonical `test:lopu` includes workflow/admission and reload/account-switch
regressions; `test:lopu-ui` covers presentation and client state.

Thing discussions, linked references and metadata rename require `api.things`
1.27.0; rich linked comments require `api.things-comment` 1.8.0. Client negotiation
must reject main's earlier 1.23.0/1.7.0 workspace-only contracts for those features.

## Verify

Timeline is registered at `/api/v1/timeline` with `api.timeline` 1.7.0. Its
route handles private discovery, paging, immutable draft upload and explicit
version preview/apply commands, exact version reads, and named branch create/push/pull. Branch commands use an immutable operation id and per-Thing head revision; divergence refuses without changing published content. Shared formats and the client queue live in
`app/timeline`; storage, transaction integration and merge ancestry live in
`app/api/utils/timeline`. `test:timeline` and its opt-in replica-set integration
cover the contract. See [Unified Timeline](../unified-timeline.md).

Lopu reply 1.19.0 adds read-only `inspect_action` in `chatTools.ts`, reusing
`actions/execute.ts` resolution and `actions/actionInputs.ts` validation.
`test:lopu` covers confirmation ordering, revoked reads and incomplete contracts;
`test:lopu-chat-streaming` covers provider transport. `workspaceAppComposition.ts`
authors typed save inputs from the canonical service fields (`test:schemas`).

Lopu reply 1.18.0 adds bounded, lossless crystal inspection to `get_thing`.
`app/api/utils/lopu/thingInspection.ts` walks only the authorized public crystal;
JSON Pointer, revision and offset select exact pages without relaxing ACLs.
`test:lopu` covers the parser, output bounds and per-page authorization; the
provider transport regression lives in `test:lopu-chat-streaming`.

Lopu page contexts require `api.lopu-chats-reply` 1.16.0: dirty/ready flags and
omitted blocks survive transport and continuation. Missing blocks are never an
empty page; only known-clean saved pages may fetch their persisted tree.

- `npm --prefix remix run test:api-capabilities` — every `routeModules` key
  appears on the manifest, versions parse.
- Built server smoke: the discovery endpoint must return JSON with the selected
  origin, not the SPA shell (`verify:vercel-output`, preview `curl`).
- `curl <base>/api/v1/<group>/<name>-docs` returns the entry as JSON.

## MongoDB health failure shape

`app/routes/api/v1/health/mongodb/_mongodb.tsx` preserves the complete
`MongoConnectionStatus` shape when remote probes fail. `api.health-mongodb` 1.0.2
includes `custom: false` (the remote request has no viewer-selected database)
and `replicaSet: null` (unknown), alongside the existing disconnected/null
fields, timestamp and sanitized error. The status response remains HTTP 200;
it does not imply the database is connected. Remote health/status-data probes
must not forward the local session cookie. Run the adjacent `_mongodb.test.ts`
through `node --import tsx --test` from `remix/`, plus `test:api-capabilities`.

## Gotchas

- Auth modes: `none`, `optional`, `session`, `bearer`, `session-or-bearer`.
  Service accounts are not first-party attachment principals.
- `withAttachmentPrivateResponse` (or equivalent `private, no-store` headers)
  for anything touching private data.
- A duplicate object key in `nitro.config.ts` silently drops the earlier one
  (last wins); the ratchet catches it as TS1117.

## Remote filesystem commands

The existing devices command routes carry the bounded `filesystem` operation;
no arbitrary filesystem HTTP path is added. `deviceFilesystemCore.ts` validates
closed request/result shapes, `deviceCommands.ts` leases and fences reports,
and only an exact owner/device/command read returns short-lived bytes. History
and events exclude file data. Native and browser clients each negotiate a small
requirement map. `filesystemCommandRoute.test.mts` tests the real service with
a test collection; both manifest suites assert the additive contracts.
See [remote-files.md](../remote-files.md) for semantic versions and limits.

## Integration library runtime

`app/library/platformApis.ts` adds fixed read-only provider operations to
`api.library-request` 1.2.0, including Google Places POST search templates.
`app/library/request.ts` is the request builder and client requirement source;
`app/api/utils/library/request.ts` bounds and redacts upstream transport.
Browser Mapbox and Google SDKs use `app/library/sdkSandbox.ts` and the separately
restricted `/library/sdk.html` document. Browser keys never enter saved Things.
Run `npm --prefix remix run test:library`, included in `test:unit`, for catalog,
builder hierarchy, credential boundaries, and SDK recipe contract coverage.

## Browser Action programs

`api.actions-run` 1.7.0 prepares owner-only browser programs; `api.things` 1.28.0
and `api.things-update` 1.5.0 store the runtime and request grammar. The shared
HTTP catch-all checks `expectedActor.ts` before endpoint execution. Browser
transport/interpreter live in `components/Actions/browserActionHost.ts` and
`browserActionRuntime.ts`; no endpoint-specific UI behavior lives there.
See [authoring and verification](../builder-browser-actions.md).

Private webpage cutoff settings use `api.webpages-resolve` 1.15.0 and
`api.actions-run` 1.45.0. The ordinary owning-account resolve projects a
revision and validated local wall time from an exact private Data Thing.
The Action route verifies the settings, page and Action revisions before
automatic writes. Ordered ensure batches use the same existing Action
authorization, operation budget and protected intent keys. Saved definitions
require `api.things` 1.57.0 or `api.things-update` 1.23.0. See the
[cutoff and batch contracts](../builder-browser-actions.md#run-an-action-when-a-private-page-opens).

JSON Action inputs and Web standards draft saving add `api.things` 1.33.0,
`api.things-update` 1.10.0, `api.actions-run` 1.12.0 and
`api.webpages-suites-install` 1.3.0. Both manifests and client negotiation cover
these versions. Input validation includes resolved defaults and child calls;
see the JSON input section in the browser Action contract above.


Live Web Platform form-event programs require `api.actions-run` 1.15.0. The
existing catalogue Action emits complete saved program data; `liveDOM.ts`
provides generic native method/event backing. The explicit `allowFormEvents`
context is confined by the runtime CSP and never enables form navigation. See
[Web standards runtime and tests](../web-standards-builder.md).

ECMAScript built-in receiver recipes add `api.actions-run` 1.16.0, negotiated by
the same manifests and client. Complete Component program data implements the
examples through existing language nodes; no additional runtime permissions or
new execution endpoint is required. See [coverage and native behavior](../web-standards-builder.md#ecmascript-built-in-receivers).

TypedArray, iterator and generator intrinsic recipes add `api.actions-run`
1.17.0. They extend the same catalogue with saved data programs using existing
language nodes; `javascriptIntrinsics.test.ts` checks native byte conversion,
protocol cleanup, engine differences and edited draft round trips. See
[intrinsic receiver coverage](../web-standards-builder.md#ecmascript-intrinsic-receivers).

Native constructor signature programs require `api.actions-run` 1.18.0. Both
manifests and client negotiation cover the additive catalogue contract.
`javascriptConstructors.test.ts` verifies native invocation requirements,
overloads, mutation/identity, callbacks, errors and saved edited defaults through
the existing data compiler. No new execution endpoint or permission is added.

Reusable binding and assignment patterns add `api.actions-run` 1.19.0. The
existing catalogue and Component runtime accept bounded pattern nodes in
declarations, assignments, parameters, catches and loops. Both manifests and
client negotiation advance together; no new execution endpoint or permission
is introduced. See the native-pattern section in the Web standards guide.


Web IDL option and callback programs add `api.actions-run` 1.20.0. The existing
catalogue Action emits complete dictionary/event/fetch/geometry/stream programs;
no new endpoint, runtime grant or storage shape is needed. Both manifest
assertions and client negotiation advance together. `webIdlFixtures.test.ts`
checks native semantics and edited saved data; browser checks cover geometry
and platform-specific behavior.


Native live-event bindings add `api.actions-run` 1.21.0. The existing catalogue
Action returns 107 more complete editable Component programs for HTML event
surfaces and GlobalEventHandlers attributes. Listener options, propagation and
cancellation flags, IDL replacement/return-false behavior and bounded native
receipts are saved data shared by the renderer, compiler and existing Thing
write/save/reopen flow. No endpoints or permission expansion are added.


Native media Component programs add `api.actions-run` 1.22.0. `mediaFixtures.ts`
authors 95 complete media examples; `mediaPolicy.ts`, `liveMedia.ts` and the
existing DOM binding interpreter provide the reusable property/method/event
backing. Both manifests and client negotiation advance together. No endpoint,
external media source or device grant is added. Save/reopen uses the unchanged
opaque program and private Component write boundary.

Canvas catalogue programs negotiate `api.actions-run` 1.23.0. Existing DOM worker
transport now accepts bounded surface roots and Path2D/ImageData construction;
`canvasPolicy.ts`/`canvasSupport.ts` own native receiver/resource limits and
`canvasFixtures.ts` owns editable program data. Surface access never exposes the
runtime Document or permits unrelated tree mutation. See the Web standards
Canvas checklist for native pixels/fonts, private save/reload and scope refusal.

SVG catalogue programs negotiate `api.actions-run` 1.24.0. `svgFixtures.ts`
authors 311 complete namespace-aware Component programs; `svgPolicy.ts` and
`svgSupport.ts` register bounded surface receivers and local resources. The DOM
transport adds primitive IDL constants without constructor handles. Native bbox
option probes distinguish ignored options from implemented behavior. Both
manifests and the client advance together; storage, endpoints and CSP remain
unchanged. See the SVG section of the Web standards guide and native checklist.

CSS Typed OM programs add `api.actions-run` 1.27.0 for registered native CSS
factories/parsers, constructors, arithmetic, transforms and scoped style maps.
The existing opaque receiver bridge and catalogue/save Action contracts remain
canonical. See [native CSS Typed OM programs](../web-standards-builder.md#native-css-typed-om-programs).


CSSOM programs add `api.actions-run` 1.28.0 for native declarations, bounded
stylesheet/rule receivers, scoped adopted sheets and awaited replacement.
`cssomPolicy.ts`/`cssomSupport.ts` define generic contracts; `cssomFixtures.ts`
contains reusable program data. Worker Stop/deadline handling fences late
native Promise replies. The canonical catalogue and private Component save
contracts are unchanged. See [CSSOM programs](../web-standards-builder.md#native-css-object-model-programs).

Observer programs add `api.actions-run` 1.30.0. Saved `dom-callback` expressions
carry authored functions through the existing worker transport; synchronous
`dom` batches preserve native mutation queue semantics. Observer targets,
options, receivers and callback delivery are bounded and run-owned. Completion
and Stop disconnect native observers without extending the shared deadline.
The catalogue, save Action and private Component contracts remain canonical.
See [observer programs](../web-standards-builder.md#native-observer-programs).

Range programs require `api.actions-run` 1.31.0. Forty additional saved programs
use owned live/static ranges, native boundary/mutation methods and bounded
contextual fragments through the existing DOM bridge. See
[live and static ranges](../web-standards-builder.md#native-live-and-static-ranges).

Animation programs add `api.actions-run` 1.32.0. `animationPolicy.ts` and
`animationSupport.ts` bound native objects, keyframes and options; the existing
DOM bridge transports promises and authored callbacks and cancels native
animations on completion/Stop. Both manifests and client negotiation advance
together. See [native animation programs](../web-standards-builder.md#native-web-animation-programs).

## Account drafts and templates

See [account-drafts-and-templates.md](account-drafts-and-templates.md) for the
private draft API, editor recovery, account isolation and independent media copies.
ARIA object programs add `api.actions-run` 1.33.0. `ariaPolicy.ts` adds bounded
nullable Element reflection and owned relationships; the existing worker bridge
preserves native frozen-list and element identity. Catalogue inputs/projections
remain saved data. See [native ARIA programs](../web-standards-builder.md#native-aria-object-programs).


## Lopu Action access

`api.lopu-chats` 1.6.0, `api.lopu-chats-update` 1.5.0 and
`api.lopu-chats-reply` 1.15.0 carry per-chat Ask/Full mode and browser/server
Action execution. `chatTools.ts` gates every mutation and Action; the
first-party host reuses `browserActionRuntime.ts` and the canonical
`server/utils/actionDataRoutes.ts` import map, which Nitro's `routeModules`
also spreads. Register a new delegable data route in that shared map; other
routes stay in the catch-all. Both still need the API docs registry entry.
See [authorization and validation](../lopu-action-access.md).

Native traversal and editable synchronous callback objects/functions require `api.actions-run` 1.35.0. `synchronousCallback.ts` evaluates bounded data instructions; `domBridge.ts` retains native ownership, traversal and callback/error transport. Both manifests and the existing Actions client negotiate the contract. See [runtime limits and acceptance](../web-standards-builder.md#native-traversal-and-synchronous-callback-programs).

## Lopu schemas, files and prompt settings

`api.lopu-chats-reply` 1.17.0 combines all earlier page-context and Ask/Full contracts with current base/personal prompt composition, visible-schema inspection and extension, and independent private attachment saving. The new `api.settings-lopu-prompt` 1.0.0 route supports authenticated personal checklists and admin base edits with revision conflicts. `api.lopu-voice-session` 1.2.0 returns composed session instructions consumed by both web and iOS direct voice clients. Endpoint docs remain the executable registration source; tests cover both manifests and the route import map.


Named-branch comparison uses `preview-branch-merge` on that same endpoint;
`api/utils/timeline/branchMerge.ts` reads the exact fenced head and shared merge
base. `TimelineBranchMerge` reuses `TimelineVersionComparison`, persists the
canonical draft merge event, then queues ordinary `advance-branch`. No new
endpoint, storage schema or collection is introduced. Both manifests assert
1.7.0 and `useApi.v1.timeline.branchMerge` negotiates it. Run `test:timeline` and
`test:timeline:branch-merge`; see the named-branch section of Unified Timeline.


Timeline 1.8.0 adds read-only `checkout-branch` on the registered Timeline route.
The exact branch revision and head are required. A transient materialized snapshot
accompanies the unchanged canonical entry; ordinary client events and branch
commands remain the only branch-edit writes. See the Unified Timeline contract.


`api.webpages-resolve` 1.5.0 adds bounded private POST component previews on the
existing registered resolve route. `webpages/componentPreview.ts` accepts only
blocks plus exact account/source query scope, then reuses the viewer-only batch
resolver without page/root grants. Both manifests, client negotiation, unit
checks and guarded `test:timeline:visual-branch` cover it. GET is unchanged.


Timeline 1.10.0 adds `components=1` with exact `eventId`/owner/dataPlane on the
existing registered route. The private response is `{ok,eventId,entries}` using
unchanged canonical events. Maximum 120 direct component dependencies; scalar
byte metadata is checked before payload decoding, then the result is capped at
4 MiB. Unknown/duplicate selectors, foreign accounts and stale sources refuse.
`useApi.timeline.componentBindings` negotiates 1.10.0; both generated capability
manifests derive it from the canonical docs entry. No new route or index.


Timeline 1.11.0 extends `preview-branch-merge` with optional `componentChoices`.
Opt-in responses include three bounded component-link maps and canonical capture
entries; old clients refuse versions with retained dependencies. Metadata is
preflighted before up to 360 unique captures are read in batches of 128, with
aggregate 4 MiB/200,000-node response bounds. No new route, collection or schema;
both manifests and conditional client negotiation use the canonical docs entry.


## Password manager

`PasswordGenerator.tsx`, `PasswordIcon.tsx` and `PasswordPasskeySetup.tsx` compose
editable settings blocks; secret output stays in the controlled entry draft.
`passwords/generator.ts` owns WebCrypto/preset validation. `passwords/icons.ts`,
`icons.client.ts` and `api/utils/passwords/icons.ts` own descriptors, anonymous
image loading and the separately sealed list projection. `test:passwords` covers
these boundaries; `scripts/password-tools.browser.html` is an isolated synthetic
UI fixture, not native-provider acceptance.

See [password-manager.md](../password-manager.md). `api.passwords` 1.3.0 is a
private, session-bound home-plane API over protected `password-manager-entry`
Things. `api/utils/passwords/passwords.ts` owns accounted mutations, revision
fences and secret-free native catalog projections; `auth/vaultEnvelope.ts` and
`vaultKeys.ts` own password/session/recovery key wrapping. `passwords/client.ts`
intentionally bypasses general request diagnostics and automatic origin fallback
so decrypted fields never enter shared client history/cache. The reusable
`Thingtime` fields mod renders the entry without global Thing persistence.
Native integrations live in `apple/Passwords`, `apple/PasswordProvider`,
`iOS/Thingtime/Web/PasswordBridge.swift` and `electron/lib/password-provider.cjs`.

Vaults and sharing (`api.passwords` 1.11.0): `passwords/vaults.ts` is the shared
role/validation contract and `vaults.client.ts` its client.
`api/utils/passwords/access.ts` resolves the caller (user plus home-plane audience
groups), roles, per-vault and per-item key domains and the grant fence;
`api/utils/passwords/vaults.ts` owns vault and grant lifecycle;
`passwords.ts` scopes listing, access-checked read/save/delete and `move`
re-encryption, and `files.ts` applies the same roles to attachments. Vault and
grant records are protected `password-vault`/`password-grant` Things.
`test:passwords:vaults` is the disposable-replica integration flow.
Invites (1.12.0): a user grant starts with root `passwordGrantPending` and
`access.ts` `grantRole` ignores it; `vaults.ts` lists invites in `vault-list`,
accepts with `invite-accept` and notifies through `emitSystemNotification`.
Field dates (1.13.0): `model.ts` `validatePasswordEntry` accepts an optional
`fields[].addedAt` ISO 8601 UTC timestamp; `totp.ts` `totpField` sets it on every
new verification code field.


## Incoming mail

See [incoming-mail.md](incoming-mail.md) for Email settings, IMAP/POP3, private cloud storage, the paired local connector, offline reading and proxy inbox views.

## iOS TestFlight delivery

`api.integration-ios-release` 1.0.0 registers the production-only
`POST /api/v1/integrations/ios-release` in both manifests and the Nitro import map.
The native release script negotiates the origin manifest before requesting a
single-use GitHub OIDC credential delivery or explicitly enabled create-only
migration. No origin fallback is allowed. Run `test:ios-release`, capability and
API fallback tests; see [the release runbook](../ios-automatic-testflight.md).

Password migration coverage and encrypted file lifecycle: `passwords/onePassword.ts`,
`transfer.ts`, `fileCrypto.ts`, `files.client.ts`, `backup.client.ts`, and
`api/utils/passwords/files.ts`. Every original 1PUX member is retained as an
encrypted attachment to a source archive entry; item editors preserve structured
values, source context and password history. See [the password contract](../password-manager.md).

The admin migration status/run contracts are `1.4.0` for guarded incident cleanup;
the migration UI negotiates both before use. Missing local Mongo/JWT settings
produce a no-store `503 LOCAL_API_NOT_CONFIGURED` before handler/body execution.
Public docs and capability discovery remain local and available.


`api.ai-chatgpt-plan` 1.2.0 adds OS-protected device storage and redacted text
availability to the signed desktop's existing loopback flow. The desktop
verifies the current session against its selected account API and leaves remote
self-hosted plan runtimes available. `api.lopu-chats-reply` 1.22.0 routes a
device pin only on the desktop owning the grant; there is no hosted inference or
billing fallback. The desktop negotiates `api.lopu-chats-device-turns` 1.0.0 on
the exact remote API for text history and idempotent private transcript writes.
The transcript route cannot invoke models, tools, actions, or billing. Both
manifests use the canonical docs registry. Verify the plan, API capabilities,
API fallback and Lopu stream suites, then run installed-app acceptance in TESTING.

General compressor storage adds `api.things` 1.41.0, `api.things-update`
1.12.0 and `api.webpages-resolve` 1.8.0 for validated intrinsic media containers
with separately editable children. `api.webpages-suites-install` 1.7.0 installs
the upgraded media-tools definitions. Both manifest generators consume the
canonical endpoint registry; media suite clients require the new minor before
installation. No image-byte HTTP endpoint is introduced.


## Mapbox provider integration

`POST /api/v1/maps` negotiates `api.maps` 1.6.0. `api/utils/maps/route.ts`
uses full-account authorization, owner-scoped Vault references and operation
rate limits; `mapbox.ts` fixes provider destinations and redacts responses.
Register `_maps.tsx` in Nitro and the canonical docs registry. Run `test:maps`
and `test:api-capabilities`; see [maps](../maps.md) for provider storage constraints.
The saved Builder `tt-mapbox` viewport loads the official `mapbox-gl` npm
distribution JavaScript and CSS staged as Vite's same-origin public assets
(`components/Builder/Maps/mapboxSdk.ts`).
The application CSP permits only the Mapbox service and events origins in
`connect-src`, with its existing `blob:` worker allowance; it does not permit a
remote Mapbox script or eval. The separate Library SDK demo keeps its own
opaque-origin policy and CDN loader.

## Storage readiness and recovery

`api.storage-accounting` 1.0.0 publishes shared deferred-accounting semantics
from the canonical shared-feature registry to both manifests.
`api.health-nitro` 1.3.0 adds honest recovering state and source-stamp checks;
1.5.0 adds `routeThreads`, whether this server can start the thread that plans large
routes (`routeThreadsStart` in `maps/routeWorker.ts`);
`api.lopu-recordings-run` 1.6.0 adds aggregate storageRecovery outcomes on the
existing protected scheduler. Both manifests derive versions from apiDocs.ts.
The dispatcher records allowlisted storage failure codes without logging response
bodies. See [storage recovery](../storage-recovery.md) for transactional queue,
worker, controller gates and the scheduled production monitor.


Connections catalog, account/list, unlink, feed, filters and OAuth begin/callback
publish independent 2.0.0 contracts through `apiDocs.ts` and both generated
manifests. The existing `useApi` connection methods negotiate these requirements.
There is no new endpoint. Owner-private encrypted grants replace shared tokens;
OAuth app configuration is exact-origin/environment scoped. Read the auth map,
README social OAuth setup and TESTING before provider acceptance.
### Branch health diagnostics

Health frontend 1.0.2, MongoDB 1.0.4, Nitro 1.3.2 and Vercel 1.0.2 preserve
the selected Branch target. `health/statusTarget.ts` checks anonymously, rejects
redirects and bounds headers, bodies and legacy fallback by one 3.5s deadline.
An observed 401/403 from the exact platform-generated branch/deployment
origin gets the redacted authentication-required label. An HTTP 302 to the literal
`https://vercel.com/sso-api` with exactly one full matching `url` and one nonempty
`nonce` also qualifies on a resolver-allowed first-party or configured target.
This covers custom preview aliases without status-origin overrides. Unconfigured
arbitrary vercel.app targets, foreign endpoints, extra/duplicate parameters and
unbound URLs remain unavailable. The challenge is never followed or returned. No bypass credential is
sent, so public diagnostics cannot grant access to protected previews.
Run `test:api-capabilities` and verify the footer at desktop/mobile widths.

## Request cost controls

`server/handlers/thingtime-capabilities.ts` hashes the complete exact-origin
manifest for ETag/304 and supports HEAD/OPTIONS without caching alias ownership.
`requireCapability.client.ts` deduplicates checks, revalidates after its freshness
window and scopes retained manifests to origin/transport; active-API checks keep
their independent authority. Both public and active manifests remain registered.
`seo-robots` 1.1.1 serves each deployment's crawler policy locally, outside
gateway data ingress; an older or unavailable gateway cannot turn its exclusion
into a 409. API and data-backed sitemap requests retain normal admission.
`marketingPublications.ts` and its public/admin routes return explicit stale or
unavailable read results; a committed write is distinct from failed readback.
`mongodb/requestBudget.ts` carries opt-in driver/transaction deadlines through
existing collection access. Device event/command/state routes reuse it alongside
`devicePolling.ts` cancellation and bounded collision retries. Authentication,
rate limits, accounting and private projections stay on their existing paths.
Run the capability, marketing, devices and collections suites; see the
[manual cost-control checks](../../TESTING.md#request-cost-controls-13-november-2026).

## Environment gateway and index readiness

The negotiated ingress contract and connection-mode policy are summarized at the
top of this map. `app/api/utils/deployment/environmentGateway.ts` owns bounded discovery,
admission and pool draining; `server/utils/environmentGateway.ts` validates
origin-preserving signed relays before the normal route authorization path.
`server/middleware/environment-gateway.ts`, the SPA fallback and capability
handler retain local discovery/static serving while routing data operations.
`mongodb/indexLifecycle.ts` and `indexMaintenance.mts` coordinate durable index
readiness without blocking read-only authentication. Existing admin migration
status/run contracts and Lopu background-task contracts carry their deliberate
compatible patch versions in both generated manifests.
`collections.ts` gives shared connection/index initialization its own admitted
gateway lifetime while `requestBudget.ts` cancels only each caller's wait.
The crossed cancellation/demotion regressions live in
`mongodb/indexCollectionsLifecycle.test.mts`.

Run `test:environment-gateway`, `test:collections`, `test:api-capabilities` and
the built `test:environment-gateway:acceptance` runner. See
[the gateway runbook](../environment-api-gateway.md) for server settings,
environment partitioning and outstanding live rollout acceptance.

## Public social metadata

`GET /api/v1/social-previews?path=` exposes `api.social-previews` 1.2.0.
`api.social-card` 1.4.0 and `utils/socialPreviewDesign.ts` share five template
IDs and four layout choices. Only `previewTheme`/`previewLayout` survive into
share metadata and matching canonical URLs so each chosen card stays identifiable. The anonymous JSON
projection adds resolved design and choice catalogues.
`meta/socialMetadata.ts` reuses the anonymous `resolveSocialPreview` projection
and `socialMetaFromPreview`; the route resets custom data-plane selection and
never resolves caller identity. Same-origin inputs lose query/fragment before
lookup, remote URLs are refused, and private/missing content uses generic
metadata. The JSON response is an explicit title/description/URL/type/image
allowlist. `social-previews.read` applies fail-closed anonymous rate limiting.
`meta/socialCardImages.ts` embeds canonical public attachment thumbnails in
cards, with bounded decoding and a fresh anonymous authorization/version check.
`api.social-card` 1.3.0 shares automatic route defaults from the actual browser
router (`scripts/generate-route-previews.mjs` →
`app/utils/automaticRoutePreviews.generated.json`), with optional literal
`socialPreview` exports in route modules. New app pages need no parallel backend
metadata registry. Saved `/p/:id` and `/t/:id` pages use
`meta/publicWebpageContent.ts` over the anonymous `resolveWebpage` projection:
visible supported copy/managed images are inferred; saved `name`/`description`
remain optional overrides. Runtime sources, Actions, private bindings and system
`siteRoute` layouts are never executed or inferred. Endpoint capability manifests
and semantic version negotiation still apply. See
[the automatic metadata contract](../seo-social-metadata.md).
Run `test:social-previews` and `test:api-capabilities`.

Named Connections management is opt-in at `api.connections`,
`api.connections-oauth-begin`, `api.connections-oauth-callback` and
`api.connections-unlink` 2.1. `POST /api/v1/connections/named`
(`api.connections-named` 1.0) verifies exact actor, origin, connection ID and
a fixed operation. Token envelopes never cross the response boundary.
Generic Things 1.46.3 also keeps private account and named grant metadata
behind the origin-scoped Connections API. See
`test:connections:oauth` and `test:api-capabilities`.

Connection provider artwork negotiates `api.connections-provider-icon` 1.0.0.
`GET /api/v1/connections/provider-icon?provider=<built-in-id>` serves cached
PNG bytes, 204 when unavailable, or 404 for an unknown provider. This public
asset stays on the document origin without opening a data-plane connection or
forwarding user headers to the provider. Verify both manifests and route
registration with `test:api-capabilities` and `test:connections:built`.

## Write-only credential handoff

The shared `api.credentials-import` 1.1.0 contract accompanies seven registered
`/api/v1/credentials/import/{start,status,inspect,approve,revoke,upload,direct}`
operations, each explicitly versioned in the canonical docs registry and present
in both generated manifests. Browser clients and `scripts/credential-import.ts`
negotiate the selected origin. The signed home gateway binds the exact import
headers; generic origin fallback and background dispatch are refused. Responses
are private/no-store and project only destination metadata/status/receipts.
See [the runbook](../agent-credential-workflows.md); run the credential, gateway
and API-capability checks and smoke the built Nitro discovery/route family.
## Dynamic map workspaces

`api.things` 1.47.0 / `api.things-update` 1.16.0 accept editable `tt-upload` blocks.
`api.webpages-resolve` 1.9.0 identifies the updated page contract.
`PageActionSurface` and `webpageRuntime` support `$ui` query `scope: page`;
`Builder/Maps/` renders custom marker text, labels, icon lists and authorized
attachment avatars. `useWebpage` negotiates the upload save minimums.
`GET /things` numeric summaries reuse canonical ACL-checked `listThings` pages
through `api/utils/things/numericSummary.ts`, with exact schema/parent filters,
the optional list `folder` (`api.things` 1.89.0),
no item-count cap and no partial success. Run the summary, map overlay/data,
local UI, Webpage and capability tests plus live saved-page acceptance.


`api.things` 1.49.0 advertises exact authenticated counts (`count=true`), shared
literal archive filtering, and visible ordinal list windows (`offset`) on the
existing Things endpoint. Both manifests derive this additive contract from
`apiDocs.ts`; count and list reuse the same canonical scope and exact ACL gates.
See [Things and folders](things-and-folders.md#exact-authorized-counts-and-visible-offset-windows)
for query and response semantics, performance limits, and real replica coverage.


`api.maps` 1.1.0 adds exact-address `autocomplete:false`, allowlisted geocoding
confidence/accuracy metadata, and correlated `queries` batches on the existing
owner/Vault-scoped suggest operation. Batch inputs are validated before key
access, duplicate addresses share provider calls, processing chunks are not a
product cap, and failures never return partial results. Permanent results retain
the exact expected-selection and storage-policy contract. See [Maps](../maps.md).

`api.maps` 1.3.0 lets `optimize` order any number of stops with priorities,
service and buffer minutes, arrival windows, before/after rules and fixed ends.
`routeOrder.ts` is the pure solver; `mapbox.ts` builds its travel table (Mapbox
Matrix, or straight-line estimates) and the Directions line. Up to 12 stops
without constraints still use Mapbox Optimization v1. Run `test:maps`.

`api.maps` 1.4.0 adds optional `country` (one two-letter code or a list) and
`proximity` (`{lat,lng}`) to `suggest`, for single, batch and permanent lookups.
Both absent sends the same provider request as before.

`api.maps` 1.5.0 adds optional `days` to `optimize`: working hours split the
route into days, and stops that cannot be placed come back in `unassigned`.
`routeDays.ts` is the pure day solver on top of `routeOrder.ts`.

`api.maps` 1.6.0 adds schedules to `optimize`: `days.dates` lists the free days,
each with its own hours if needed; `dates`, `earliestDate` and `latestDate` on a
stop are must-do dates; `priorityMode:'tiered'` plans level by level and
`priorityTolerance` says how far a lower level may delay a higher one.
`mapbox.ts` turns dates into day numbers and back, so `routeDays.ts` only counts
days. `test:maps` compares every level with a plan that leaves the lower ones
out; `MAPS_FUZZ=25` runs that on more random routes. See [Maps](../maps.md).

`api.maps` 1.7.0 calculates routes in a thread, so a long plan no longer holds up
other requests and may take up to 285 seconds. `routeCalculation.ts` is the pure
calculation, `routeWorker.ts` the thread, and `routePlanner.ts` decides where a
route is calculated and who has the next turn. Import `routeWorker.ts` only with
`import()`: the bundle needs it as a file of its own. Run `test:maps-built` after
`NITRO_PRESET=node-server npm run build:server`.

`api.maps` 1.7.1 searches schedules more thoroughly in the same time:
`explore()` in `routeDays.ts`, only for requests that `hasSchedule()` accepts,
because the others were promised the replies of 1.5.0. After a change to the
solver, run `benchmark:route-quality` with the seeds of
[How good are planned routes](../route-plan-quality.md) and with seeds you did not
tune on. 1.7.2 gives the long route its full search again where its order decides
the plan: with priorities in `prefer` mode, and when there can only be one day.

`api.maps` 1.8.0 adds `days.fill`: with `front` no stop waits for a later day while
an earlier one has room for it. In `routeDays.ts` the usual plan is made first, and
`fillDays()` and a second `explore()` go on from there. `benchmark:route-quality
-- --fill` compares both. Without the field nothing changes.

`api.maps` 1.9.0 adds `days.windows`: several working windows a day, also for one
date of `days.dates`. `windowHours()` in `mapbox.ts` checks them, and `soonest()` in
`routeDays.ts` starts each drive, stop and break in the first window with room for it.

`api.maps` 1.10.0 adds `days.continueFromLastStop`: a listed day stays at its last
stop and the next one starts there. In `routeDays.ts` such days are `chained`:
`chain()` works out a day and the ones it changes, `changeOf()` prices a move over
all of them, and `wedge()` cuts a day in two for a stop too far away for a day
there and back. Without the field that code does not run.

`api.maps` 1.12.0 adds an optional `provider` to `suggest`, `optimize` and `lines`.
`api/utils/maps/providers/` holds one file for each source behind the `MapProvider`
interface (`types.ts`): `mapbox.ts` (the requests that were in `maps/mapbox.ts`),
`photon.ts` and `geoapify.ts` (`suggest`), `openrouteservice.ts` (`costs`, `lines`);
`index.ts` lists them and `providerFor()` answers 400 for an unknown provider or
one without that work. `shared.ts` has the one fetch (`providerJson`: fixed origin,
timeout, no redirect, errors without provider words), `joinedLines()` (was
`roadLines()`) and `oneAtATime()`. `maps/mapbox.ts` keeps the operations and is
provider-neutral: `keyFor()` reads the chosen provider's key from the Vault,
`sourceOf()` adds `provider` and, for a provider whose results may be saved,
`cachePolicy: "storable"`, `attribution` and `attributionLinks`; `matched()` adds
`match.houseNumber` to every suggestion. `route.ts` puts `suggest` from `photon`
and `geoapify` in the buckets `maps.photon` and `maps.geoapify`
(`rateLimit/config.ts`). No new permission: the route still needs a full account.
Tests: `mapProviders.test.ts` in `test:maps`, with invented answers only. To add a
provider see [Maps](../maps.md#providers-whose-results-may-be-saved-apimaps-1120).

`api.maps` 1.11.1 goes on past an empty day that is too short for the drive home,
instead of ending the plan there: `startAfter()` in `routeDays.ts` has the rule, and
`planAll()` plans a level again with `passes` on when stops were left out.

`api.maps` 1.11.0 adds the operation `lines`: road lines, distance and duration for
paths that are already in order, such as the days of a saved plan. `mapboxLines()`
in `mapbox.ts` validates the paths and calls `roadLines()`, the helper `optimize`
draws its days with; there a path Mapbox cannot route (422) answers `{id,error}`
and the other paths keep their lines. Its rate bucket is `maps.lines`.

`api.things` 1.49.0 also adds ordered authenticated `ids` JSON-array exact reads
on the existing GET endpoint. Missing/denied/protected positions are null;
canonical ACLs and projections are shared with single reads. This remains a
registered read-only Action request. URL/response transport limits require
chunkable clients, never truncation or a maximum dataset size.


`api.actions-run` 1.40.0 adds unary `ttExpr:["encodeURIComponent",value]`
for authored URL components. It accepts string/nullish inputs, refuses other
types and malformed UTF-16 without leaking the value, and retains the existing
expression output budget. Programs using it negotiate execution protocol 1.40;
encoding performs no HTTP operation. Both capability manifests derive this
version from the canonical registry. Run expression, browser Action protocol
and capability tests.

Large/deep editable Webpage capture is corrected by `api.things` 1.49.2,
`api.things-update` 1.18.1 and `api.timeline` 1.19.1. The shared iterative
Timeline block traversal removes the hidden 1,200-block/24-level write and
comparison limits; existing Component authorization and capture contracts remain.
Both manifests derive these PATCH versions from the canonical endpoint registry.

The bounded Mac byte transport negotiates independent native
`fileSingleUploadVersion` 1.0.0; it does not add HTTP endpoints or alter existing
API feature versions. The host/client continue to negotiate the selected origin's
attachment start/part/complete/content contracts and use those canonical routes.
The native proof includes attachment identity/version/size/fingerprint only;
publication remains the existing guarded Files contract. See the
[compound transport contract](../mobile-file-sync.md#bounded-compound-mac-upload-transport--2026-11-06).


## Shared-content request transport

Incoming sharing negotiates `api.things` 1.51.0, `api.things-update` 1.20.0,
`api.things-comment` 1.11.0, `api.chats-messages` 1.4.0,
`api.chats-messages-edit` 1.2.0, `api.attachment-uploads` 1.10.0,
`api.attachment-annotate` 1.3.0, `api.attachment-link` 1.2.0 and `api.files`
1.12.0. Both manifest generators derive these independent minors from apiDocs.
The scoped shared-content JSON reader admits authorization/rate limits before
streaming fatal UTF-8 decoding with no application body ceiling. Other control
requests retain numeric budgets. Completion accepts only uploadId and enumerates
parts server-side; presigning pages every part. See [incoming sharing](../incoming-sharing.md);
run `test:shared-content`, `test:api-capabilities` and the isolated real-API
`remix/scripts/shared-body-acceptance.mjs` harness.

The merged shared-value Action contract is `api.actions-run` 1.42.0. The
authored-controls branch independently used 1.41.0, so that origin alone must
not satisfy clients requiring complete shared Data values. Both generators
read the canonical version; shared-content Action clients require 1.42.0, while
older authored-control-only minima remain valid for their narrower contract.

Optional saved map `pointsSource` descriptors use `api.things` 1.56.0,
`api.things-update` 1.22.0, `api.webpages-resolve` 1.14.0 and
`api.actions-run` 1.44.0. Existing source authorization and cursor paths
apply. `mapboxSource.ts` publishes the completed points layer, and a failed
refresh clears only that layer. The shared composition visitor and copy
rewriter follow its literal Action ID. See [map source authoring](../builder-browser-actions.md#load-an-independent-map-points-layer).

`api.timeline` 1.19.2 corrects ordinary revision copy/reconstruction for valid
broad content. Existing snapshot parts handle breadth beyond inline processing
windows; no total-content node cap remains. Full-content checkout, merge,
export and restore clients require this patch. Metadata reads retain their
older minima. Run `test:timeline`; the wire/parts formats are unchanged.

## Reviewed creation projections and execution admission

Things 1.52.0 adds derived `executionHeld` and owner-only scalar
`creationProgress`. Component browse 1.1.0 and Webpage resolve 1.13.0 retain the
hold; Actions run 1.43.0 refuses held server/browser/shared/child admission.
Both manifests derive from `apiDocs.ts`; clients negotiate the small maps in
`backups/contentCreation.ts` and `utils/sharedContentCapabilities.ts`.
There is no new restore route/import-map entry. Run capability coverage plus
`backups/creationContract.test.ts`, the real ordinary-restore replica proof and
the isolated execution-hold browser check. After the canonical Remix build,
`test:content-execution:built` imports the compiled Vercel fetch handler in a
clean synthetic runtime and checks both manifests and all four docs routes.


## Client discovery failure classification

`requireCapability.client.ts` uses the canonical `ThingtimeApiError` for network,
deadline and HTTP discovery errors, including an interrupted response body.
Parsing and compatibility checks remain separate: malformed/missing/breaking or
wrong-origin manifests and 401/403/404 cannot retain protected projections.
Temporary failures may retain a same-scope readable template only while execution
remains unverified and inert. This is a client lifecycle correction, with no
endpoint/manifest feature change. Run its focused tests and the full real-route
Schema refresh/revocation fixture documented in `TESTING.md`.

### Account-file restore writer epoch corrections

`api.files` 1.12.1, `api.things-bulk` 1.7.1 and `api.things-delete` 1.1.1 fence
writes/moves/drains of held restored content through the root content epoch.
`ACCOUNT_FILE_RESTORE_REQUIREMENTS` negotiates them with existing Things,
Timeline and exact attachment content contracts. Both manifest generators derive
versions from `apiDocs.ts`. Trusted transaction composition and audit labels are
internal options, never new accepted HTTP fields; public retained-version input
and upload approval remain unchanged. Run `test:api-capabilities`, the backup
contract test, canonical build/output smoke and `test:backups:file-restore`.


Backup dispatch recovery is `/api/v1/backups/run` (`api.backup-dispatch` 1.0.0),
registered in the docs registry, Nitro import map and existing Vercel cron config.
GET uses the existing scheduler secret; POST uses full same-origin administrator
permission and no selectors/payload. `backupDispatch.server.ts` reserves opaque
attempt IDs before SDK start; `backupJobs.ts` keeps original-session and
transaction/lease fences. No browser call can supply a Workflow run ID, store
address, original session or runnable intent. Source configuration and compiled
routing are not deployed scheduler/provider evidence; see TESTING and README.

The first-party `/api/v1/backups/workspace` contract (`api.backup-workspace`
1.0.0) provides catalog, sealed snapshot pages, durable job progress and completed
review reads, plus fixed snapshot/review/restore/control commands. Its route,
Nitro map, `useApi` wrappers and explicit requirements share the DTO in
`app/backups/workspace.ts`. Saved source paths come from a bounded worker catalog
stage over retained exact-timestamp descriptors. Browser reads never obtain
provider configuration, session references, execution leases or writable intents.
See the first-party backup workspace checklist in TESTING for real HTTP/Builder
acceptance and the separate deployed scheduler/provider gates.

Saved private page activation uses `schemas/webpageActivation.ts`,
`components/Builder/WebpageActivation.tsx` and the existing Actions run
route. The route verifies the exact private owner/page/revision/action/date
and uses the literal saved inputs; the viewer protects manual page query
selection and keeps preview/edit/shared execution inert. A page saved after it
was opened answers 409 `activation-page-changed` (`savedPageActivation`), and the
viewer reads the page once and runs again. Which sources wait for
the first run and which are read again is in `components/Builder/activationWait.ts`;
the saved `readAfter` needs `api.things` 1.86.0. `$app.dataFolderId`
comes from the same `ownAppContext` as a run pressed on the page. See
[Builder Actions](../builder-browser-actions.md#run-an-action-when-a-private-page-opens).

## Anthropic Console API-key mode

The additive saved-provider kind `anthropic-api-key` is published by
`api.lopu-vault` 1.3.0 and `api.ai-models` 1.9.0, and consumed by
`api.lopu-chats-reply` 1.23.0, `api.lopu-voice-reply` 1.5.0 and
`api.ai-complete` 1.3.0. No route or permission was added. Existing `anthropic`
records retain their original Claude Code runtime; Console keys never infer
subscription access or fall back to platform billing. Both manifests derive
these versions from `apiDocs.ts`. Test the negotiated floors and compiled manifests.

## Shared owner-library Archive actions

`api.things-actions` 1.1.0 adds same-origin full-user-session GET availability
and POST Archive/Restore at `/api/v1/things/actions`. The existing Nitro
`actionDataRoutes` registration serves both methods. The canonical helper in
`api/utils/things/things.ts` and the pure `libraryArchiveEligibility.ts`
predicate serve single actions, bulk placement and archived lists. Dedicated
message/community/subspace content uses static private library descriptors;
source bodies, participants, media bindings and credential/control Things stay
behind their own APIs. Full-content inherited Things retain the canonical
ancestor ACL check. Versions Things 1.63.0, Things search 1.7.0 and Things bulk
1.9.0 advertise the expanded placement and safe projection contracts. The
Archive read minimum is 1.63, while upstream Component argument bindings keep
their 1.62 floor; `libraryArchiveCapabilities.client.ts` composes canonical
origin and active-API checks to prevent mixed-deployment false positives.
Run the Things actions, owner-library predicate, comment projection and both
capability suites, plus the real API/Chrome library Archive acceptance script.

Protected metadata cards are discoverable through the owner Archived list and
kind filters. Generic structured search retains normal content authority and
excludes these metadata-only kinds, so body predicates cannot reveal private
message text through result existence.

## Google service actions on named grants

The existing Connections list contract is 2.3.0, named-action contract 1.1.0,
and OAuth begin/callback 2.2.0. Current clients negotiate the selected origin and
request `includeNamed=1&includeServiceOperations=1`; original clients receive
only original named-operation IDs. POST named accepts typed `resourceId` and
opaque `pageToken` for fixed allowlisted Google operations. Routes remain in the
canonical registry/import map; both manifests derive from their explicit
versions. Run Connections and capability tests, the compiled Connections
manifest smoke, and the isolated desktop/mobile OAuth-tab fixture. See
[service actions](../google-service-actions.md) for the exact operations/scopes.

The canonical client checker also exposes the fixed same-origin `active-api`
source. Connections requires modern and active API capability maps; an older
shared API behind a newer frontend cannot enable service actions. Neither
manifest-supplied foreign URLs nor frontend-only versions establish support.

Photos source discovery extends the existing sync-transfer-admissions route at
1.8.0; both manifest generators consume its canonical docs entry. Scoped native
writes, owner reads/discard and watermark pagination share that route; no generic
Things permission is delegated. See [source index](../sync-source-index.md).

### Editable PDF media controls — 2026-11-13

`api.things` 1.67.0 and `api.things-update` 1.30.0 add compatible optional
`tt-pdf` / `tt-pdf-page` element blocks to canonical Webpage validation. The
client gates only writes containing these blocks through
`PDF_BUILDER_REQUIREMENTS`. Both manifest generators derive these versions
from `apiDocs.ts`; capability tests assert the published versions and refusal
of missing/breaking features. `src` remains an ordinary canonical attachment
media dependency, with existing sharing, copy and ACL traversal.

The relational collection release updates app/OAuth/FedCM, algorithm transfer
and training, saved database/deployment settings, community invites and
subspace definitions/feed contracts. Use the current explicit feature versions
in `apiDocs.ts`; client requirements stay limited to the operations they use.
New local tests are grouped under `test:acl:relational`. Real five-family
acceptance uses `agent-reporting-acceptance.mjs` with scale flags described in
[relational access](../relational-access.md).


Platform scheduled reporting uses `api.admin-platform-reporting` 1.0.0 at
`/api/v1/admin/platform-reporting`, registered in the docs and Nitro import map.
`automation/scheduledRunReporting.ts` admits only configured cron GET requests;
`automation/platformReporting.ts` validates the administrator, owned root,
active Character and private group on each event. The editable Admin settings
surface negotiates this contract before configuration. Chosen Character handles
require `api.auth-characters` 1.3.0. Group 1.2.1 restores implicit owner membership
for shared audience reads. Run `test:platform-reporting`, `test:characters`,
`test:api-capabilities`, and `scripts/platform-reporting-acceptance.mjs` against
a built Node server and disposable replica set; use
`scripts/test-platform-reporting-ui.mjs` for the actual editable UI fixture.


`api.ai-models` 1.10.0 and model sync 1.3.0 project validated provider effort
capabilities saved by authenticated catalogue discovery. `modelDiscovery.ts`
uses an independent Anthropic Models API version, `modelSync.ts` persists
verified effort snapshots atomically, and `modelsCore.ts` resolves current
choices against those snapshots. Incomplete metadata/public-doc fallback retains
the prior options; enabled policy and stored user defaults are preserved.
Run `test:ai-models` and `test:api-capabilities`.

The Admin scheduled jobs document uses `api.admin-job-schedules` 1.0.0 to
read or update one registered policy on the home database. In the API
dispatcher, `automation/scheduledDispatch.ts` verifies signed controller GETs
or the existing cron bearer before `jobSchedules.ts` reserves the UTC day.
The same claim covers both wakeup sources. Unauthenticated requests retain the
route’s ordinary authorization checks. Run the automation tests and the
desktop/mobile platform reporting UI fixture for changes to this flow.

The environment gateway 1.3.0 adds an optional enrolled Vercel workload relay.
Its build inputs, preview-only data boundary and production cutover dependency
are documented in [the environment gateway runbook](../environment-api-gateway.md).
Run `test:environment-gateway` and `test:api-capabilities` from Remix.

## GET-only agents: `-get` twins and agent token requests

Every documented `/api/v1/<endpoint>` also answers
`GET /api/v1/<endpoint>-get?payload=<JSON|base64url>` (`api.get-layer` 1.0.0).
`apiV1GetRouteKeys` in `apiDocs.ts` adds the twins to Nitro's route table, and
`server/routes/api/[...].ts` serves them through
`api/utils/http/getLayerServe.ts`. That module rebuilds the real request in
`getLayer.ts`, forwarding `payload.token` only as Bearer and never cookies, then
runs it through the same dispatcher. Raw-credential families listed in
`getLayerContract.ts` are refused. A new endpoint gets its twin by being
documented; add its prefix to `GET_LAYER_REFUSED_PREFIXES` only when its
request carries passwords, secrets or a sign-in ceremony.

Agents ask a user for a token with the anonymous
`user-request-token` (`api.user-request-token` 1.1.0: `presets` and `scopes`
lists), poll `user-request-token-status` (`api.user-request-token-status`
1.1.0), and the owner decides through `tokens/requests` (`api.tokens-requests`
1.1.0: any combination of rules plus explicit scopes, full session only).
`api.tokens` 1.2.0 adds `sandboxReads` and 1.3.0 the feature capability scopes
(`actions.run`, `lopu.chat`, `lopu.voice`, `lopu.recordings`); notifications
1.10.0 add the `agent-request` type. Routes gated by `getScopedActor` accept a
PAT holding the literal capability, so the Lopu chat, voice and recordings
features and `actions-run` took a minor bump. Logic is in `api/utils/agents/tokenRequestCore.ts`
(pure) and `tokenRequests.ts`, with rate limits under `agent-requests.*`.
Status and usage links use `resolvePublicOrigin(request)`, never the internal
Nitro origin. Run `test:agent-requests` and `test:api-capabilities`. See
[agent GET requests](../agent-get-requests.md).

`api.actions-run` 1.52.1: a token runs only the Actions it can read. Direct
queries in Action steps go through `findTokenReadable` (`things/things.ts`),
which adds the token clause and row check of the Things list and keeps one
plain query for everyone without a read limit. Use it for any new step that
queries Things itself. Tests: `tokenReadable.test.mts` and
`auth/tokenActionReads.integration.test.ts`.

`api.actions-run` 1.52.4 and `api.things` 1.86.4: a token or connected app needs
every permission that an Action declares to save it, and to run it unless the
owner made it. One rule, `actionPermissionFail` (`actions/actionPermissions.ts`),
answers both: `resolveActionProgram` asks at each run, also for a called Action,
and `createThing` and `updateThing` ask at each save. A new capability needs a
line in its table. Test: `auth/tokenActionPermissions.integration.test.ts`.

`api.things` 1.86.5 (with `api.things-update` 1.46.4, `api.things-acl` 1.1.3,
`api.things-delete` 1.2.1, `api.things-share` 1.6.1 and `api.actions-run`
1.52.5): writes by id follow what the token may read. A new write by id asks
`outsideTokenReads` before any other refusal and answers 404. A write that a
token without `things.read` may make asks `writesWithoutReading`, answers with
`writeReceipt`, and leaves the audience alone. All in `things/things.ts`. Test:
`auth/tokenChanges.integration.test.ts`.

`api.things` 1.87.0 (with `api.webpages-resolve` 1.37.3, `api.actions-run`
1.52.6, `api.things-fork` 1.11.3, `api.webpages-suites-install` 1.8.1 and
`api.users-profile` 1.4.1): one order for the Things that hold the same name. A
new lookup by a key, name or route uses `things/nameOrder.ts` (`nameOrderStages`
in a query, `answersFirst` in a list, `named` in `findTokenReadable`) and never
sorts by itself. The id of a Thing that gives way answers after the name. With
`api.things-update` 1.46.5, `limitedNameFail` also keeps the key or name of an
unmarked Action, Component, schema or page. Tests:
`webpages/nameRanking.integration.test.ts`, `auth/tokenNames.integration.test.ts`.

`api.notifications-send` 1.0.0 (`POST /api/v1/notifications/send`, service
`notifications/connectionMessage.ts`): a personal access token notifies its own
account. Guard: `resolveThingsActor(request, 'notifications.send')`, an exact row
in `auth/permissions.ts` with a token column only. Sessions, app tokens, tokens
limited to what they created and custom databases are refused. The recipient and
the sender come from the token, never from the body. A `requestId` makes a retry
idempotent per account and token. The rate limit `notifications.send` counts per
account and fails closed. The MCP tool is `send_thingtime_notification`
(`api.chatgpt-mcp` 2.4.0, `chatgpt.notifications` 1.0.0). The new row reaches
`api.tokens` 1.5.0, `api.user-request-token` 1.3.0, `api.tokens-requests` 1.3.0
and `api.chatgpt-oauth-authorize` 1.7.0. The types `question` and
`connection-message` are in `api.notifications-list` 1.12.0,
`api.notifications-settings` 1.12.0 and `api.notifications-mutes` 1.1.0. Tests:
`routes/api/v1/notifications/send/send.test.mts`,
`notifications/senderVisible.test.ts` and `notifications/questions.test.mts`, in
`test:notifications`.

`api.notifications-mutes` 1.0.0 (`GET`, `POST` and `DELETE /api/v1/notifications/mutes`,
service `notifications/mutes.ts`): what an account turned off with "Don't show again".
Each mute is a protected, owner-only `notification-mute` Thing, unique per owner,
type, sub type and person through `uniqueKeys`. The bell, its count, push and push
retries leave out a match (`api.notifications-list` 1.11.0); `history=1` keeps it. A
whole-type mute moves the push switch too (`api.notifications-settings` 1.11.0), and
`api.notifications-record` 1.1.0 saves a toast's identity. Guard: the full account
session, as in the settings route. Tests: `notifications/mutes.test.mts` and
`test:notification-mutes:browser`.

`api.notifications-list` 1.13.0 adds `id=<notification id>` to
`GET /api/v1/notifications`: that one notification when it is the caller's own, and an
empty list for an unknown id or another account's (`listQuery.ts` keeps `ownerId`
beside it). The page behind a push banner's "Don't show again" reads it with
`history=1` and negotiates 1.13.0 first (`useApi` `notifications.list`).
`api.notifications-devices` 1.4.0: every push names the category
`thingtime.notification` and carries `dontShowAgainUrl` (`apns.ts`
`buildApnsPayload`). Tests: `listQuery.test.ts`, `pushDevices.test.ts`,
`notificationRowFields.test.ts` and `test:dont-show-again-link:browser`.

`api.thing-url-names` 1.0.0 (`/api/v1/things/url-names`, with `api.things` 1.90.0
and `api.webpages-resolve` 1.40.0): names in the address of a Thing. A single read
and a page lookup accept `<name>` or `<username>/<name>` in `id`; every other
parameter takes the real id. `<username>/…` opens only Things of that account, or else the caller's own Thing with that id, and
a new id cannot start with another account's username. See [URL names](../url-names.md). Test:
`things/urlNames.integration.test.ts`.

`api.things` 1.87.1: the id of a deleted Thing stays with its account. `createThing`
asks `chosenIdWasUsed` (`timeline/publishedHead.ts`) inside the insert transaction
for every chosen id, so a new route that lets the caller choose an id creates
through it. A deletion notes on the Published head which limited credentials may
use the id again (`returnsTo`): the one that made the Thing, and the one that
deleted it and may also change it (`credential` of the capture). The id of
what is deleted with a Thing goes back to its maker alone. Test:
`things/chosenId.integration.test.ts`.

`api.things-review` 1.0.0 (`/api/v1/things/review`) with `api.actions-run` 1.55.0,
`api.things` 1.92.0, `api.things-update` 1.48.0, `api.webpages-resolve` 1.44.0,
`api.components-browse` 1.3.0, `api.things-fork` 1.11.4 and `api.things-bulk`
1.13.1: a run uses content that its owner approved. A read returns `drawn`, a
statement for each document; a run from drawn content sends it back. A run that
waits answers 409 `review_needed` with the documents. GET on the route shows their
content and who saved last, and POST approves exactly the hashes that were shown.
A new read that a client draws controls from returns `drawnThings` or
`drawnContent` (`actions/renderedRun.ts`). From `NAMED_FROM` (5 January 2027,
00:00 UTC) a run from drawn content names its page or what was drawn, also from an
older client. Tests: see [sharing and audiences](sharing-and-audiences.md#tests).

`api.webpages-resolve` 1.46.0 reads several pages with `ids=`. `readPage` in the
route answers one page for both forms, so an access rule belongs there or below
it, never in the `ids` branch. `enforceRateLimit` takes the number of ids as
`cost`. Test: `webpages/webpagesTogether.integration.test.ts`.

`files/upload` (`api.files-upload` 1.0.0) takes file bytes inside the JSON body,
so its `-get` twin lets a link-only agent upload. It has no `loader` export on
purpose: the `-get` layer then treats bare arguments as the POST body.

## Tier feature limits

`app/api/utils/subscriptions/featureLimits.ts` is the only place a Builder,
component, page, Action or Builder-API limit may live. `accountFeatureLimits.ts`
resolves an account's values on the server; the page owner's values reach the
renderers through `webpages/resolve` and `Builder/featureLimitsContext.ts`.
`definitionMeasurements.ts` measures saves, `rateLimit/enforce.ts` reads rates,
`utils/workGuard.ts` holds the runaway guards. Admin editing is
`Admin/FeatureLimitsEditor.tsx`. Never add a constant cap. See
[tier feature limits](../tier-feature-limits.md); run `test:subscriptions`.
