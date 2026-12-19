# Posts, comments and feed

Anonymous `api.client.ts` resolves `local-*` algorithm previews from the leased
`LocalAlgorithms` store before public discovery. Missing local IDs stay local
404s and retired facades refuse; they never trigger public capability/HTTP reads.
Regression: `local-workspace/api.client.test.ts` and `algorithms.test.ts`.

## Prefilled incoming shares

`PostComposer.initialDraft` and Messenger's `Composer.initialDraft` admit a stable
share once, retaining typed text across destination switches. `/share` defaults
to Post and composes the existing chat and Things surfaces behind the reusable
`ContextActionToolbar`. `api.chats-messages` 1.3.0 and
`api.chats-messages-edit` 1.1.0 remove product text/attachment-count ceilings;
existing transport, authorization, purpose, storage and moderation gates remain.
See [incoming sharing](../incoming-sharing.md) and the matching manual checklist.
The page hides the app shell, so its editable heading always includes a
Close/Done exit chosen per host (`IncomingShare/incomingShareExit.ts`); keep it
when changing `incomingShareBlocks.ts`. `npm --prefix remix run test:attachments`
covers the host matrix and layout repair.

Uncapped comment creation uses `app/api/utils/things/relatedWindows.ts` for
identity-only preview windows, aggregate interaction counts and batched keyset
thread counts. `things.ts` hydrates only selected bodies through the existing
moderation checks. Processing pages do not limit the stored thread. Run
`node remix/scripts/feed-window-acceptance.mjs <private-fixture-path> <evidence-path>`
against the task-owned disposable incoming-share host to verify more than 500
comments through real APIs, exact counts, all cursor pages, ordering and privacy.


Typed Posts and comments retain explicit `crystal.renderComponent` metadata.
The root declaration takes precedence over legacy nested `crystal.thing` in
`PostInteractiveThing`; the linked embed still reads its Component through its
own ACL. See [the presentation contract](api-endpoints-and-capabilities.md)
for validation, versions and regression checks.

Posts are `post` Things; comments share the post schema
(`thingtime` includes `comment`, including canonical comment-only records;
`targetId` = parent) so every comment is
reactable and has a `/post/:id` permalink. Reactions, saves, votes and views are
relational children aggregated on read (`FUNDAMENTALS.md` §3).

## Link previews and inline players

Every Editor.js field (posts, comments, Things, Builder rich text and text
blocks) has a `linkPreview` block: `{ link, meta? }`, where `meta` is
display-only unfurled metadata. Never store or render a player URL: the shared
registry `app/utils/linkPreview/mediaProviders.ts` rebuilds it from the link,
and its tests prove every player origin is in `embedOrigins.mjs`, which also
feeds CSP `frame-src` (`scripts/csp.mjs`).

| Concern | Path |
| --- | --- |
| Editor tool (paste pattern, conversion, refresh, plain-link) | `app/components/Editor/LinkPreviewTool.ts` |
| Auto-add for typed/pasted links | `app/components/Editor/editorLinkPreviewAutoDetect.ts` (wired in `LongTextEditor.tsx`) |
| Read view card / click-to-play player | `app/components/LinkPreview/LinkPreviewCard.tsx`, used by `RichTextBlocks` and the `tt-link-preview` html element |
| Text linkify + players for links in text, legacy `embed` upgrade | `app/components/Kinds/kindRenderersMedia.tsx`, `Editor/inlineHtmlText.ts` (`linkify` option, read views only) |
| Builder html round trip | `app/components/Builder/editorJsHtml.ts` (`tt-link-preview`), `Kinds/HtmlThingRenderer.tsx` |
| Unfurl API + guarded fetcher | `routes/api/v1/links/preview/_preview.tsx`, `api/utils/linkPreview/` (`api.links-preview`) |
| Per-browser preferences | `app/components/LinkPreview/linkPreviewPreferences.ts`, `Settings/LinkPreviewSettings.tsx` |

Adding a provider: extend `mediaProviders.ts` (strict id patterns), add its
player origin to `embedOrigins.mjs`, add cases to `mediaProviders.test.ts`, and
an oEmbed endpoint in `linkPreviewCore.ts` only if it is public and
credential-free. Run `test:editorjs` and the TESTING.md "Link previews"
checklist.

## Where the code lives

| Concern | Path |
| --- | --- |
| Public projections (`PublicPost`, attachments, counts, audiences) | `app/api/utils/things/things.ts` (`resolvePostAttachments`, post projection block) |
| Anonymous local algorithm profiles | `app/local-workspace/algorithms.ts`, `api.client.ts`; canonical `api/utils/algorithms/algorithmContent.ts`, `algorithmTransferCore.ts` and `utils/thingTransfer/algorithm.ts` |
| Conditional account algorithm profile sync | `app/api/utils/algorithms/algorithmSync*.ts`, `app/routes/api/v1/algorithms/sync/`; extends the canonical protected writer, home storage and Timeline receipts |
| Feed ranking / algorithms | `app/api/utils/things/feedRanking.ts`, `app/components/Feed/defaultAlgorithms.ts`, `AlgorithmMenu.tsx` |
| Engagement | `app/api/utils/things/updown.ts`, `vote.ts`, `saved.ts`, `views.ts`; routes under `app/routes/api/v1/things/{react,save,vote,updown,views,comment,share}` |
| Client types | `app/components/Feed/feedTypes.ts` (`PublicPost`, `PublicComment`, `CIRCLE_META`) |
| Request payload shaping (carry every new field through here) | `app/hooks/thingsRequestPayload.ts` |
| Card | `app/components/Feed/PostCard.tsx` (body, actions, edit, privacy, reactions, comments, `mediaThing`, `gallery`) |
| Full-width posts (`crystal.width: 'full'`, author's ⋯ menu "Show full width"; per-browser opt-out in Settings → Things → Post width) | Stored by `sanitizePostCrystal` (`app/schemas/registry.ts`), projected as `width` by `app/api/utils/things/things.ts`; layout in `app/components/Feed/postWidth.ts` (`useFullBleed`, `postSpansFullWidth`, bleed root `[data-tt-post-bleed]` or `.mainFlexChildrenContainer`) and `PostCard.tsx` (`allowFullWidth`, reading column + `data-tt-post-stage`); `app/components/Settings/PostWidthSettings.tsx`; needs `api.things` 1.75.0 / `api.things-update` 1.35.0; tests `postWidth.test.ts` in `test:feed` and `test:schemas` |
| Comments open by default + first page size (per-browser, Settings → Things → Comments) | `app/components/Feed/commentPreferences.ts` (`commentsStartOpen`), `app/components/Settings/CommentSettings.tsx`; tests `commentPreferences.test.ts` in `test:feed` |
| Post ⋯ menu (privacy submenu, moderation, flair, Files section) | `app/components/Feed/PostThingMenu.tsx` |
| Composer (Editor.js rich text, attachments, tags, audience) | `app/components/Feed/PostComposer.tsx`, `app/components/Editor/*` |
| Lists and pages | `app/components/Feed/PostList.tsx`, `Feed.tsx`, `app/routes/feed.tsx`, `post.tsx`, `media.tsx`, `explore.tsx` |
| Account offline read snapshots and conditional bookmarks/reactions | `app/local-workspace/accountPosts.ts`, `accountInteractions.ts`, `accountApi.client.ts`; native Saved and post permalink consumers |
| Device feed and scoped pagination | `app/local-workspace/feed.ts`, anonymous/account API facades, `components/Feed/Feed.tsx`; owned roots and retained account projections, Latest/New or local profile page ranking, type/audience/tag/date filters |
| Reaction overlays and thread cache (optimistic rendering) | `app/components/Feed/reactionOverlay.ts`, `threadCache.ts`, `useFeedEngagement.ts` |
| Emoji picker, retained input and personal quick reactions | `app/components/Emoji/EmojiPicker.tsx`, `useRecentReactions.tsx`, `reactionPickerState.ts`; `PostCard.tsx` shares them across posts/comments |
| Messenger reaction chips and retained emoji input | `app/components/Messenger/MessageRow.tsx`, `MessengerEmojiPicker.tsx`, `Composer.tsx`; shared `Emoji/useEmojiPickerDraft.ts` scopes drafts to identity and message/chat/thread |
| Subspaces (communities) moderation on posts | `app/api/utils/subspaces/*`, `app/components/Subspaces/*` |
| @mentions — one grammar, one autocomplete for every field, shared renderers | grammar `app/utils/mentions.ts`; field rules/insertion maths `app/utils/mentionInput.ts`; app-wide autocomplete `app/components/Mentions/MentionAutocompleteHost.tsx` (mounted once in `root.tsx`); links `app/components/Mentions/MentionText.tsx` + render-only `linkMentions` in `app/components/Editor/inlineHtmlText.ts`; per-browser prefs `app/components/Mentions/mentionPreferences.ts` (Settings → Things → Mentions); notifications `app/api/utils/notifications/mentions.ts` (posts/comments) and `app/api/utils/messenger/messageNotifications.ts` (chat send + edit) |

## Authorization helper

Reads go through `findViewableThing` / `canViewInherited`; engagement on
`tt:custom` Things needs the comment capability. Attachments on a post are
authorized per file (see [attachments-and-media.md](attachments-and-media.md)).
Moderation actions require subspace moderator roles (`canModerateSubspace`).

## @mentions everywhere

`MentionAutocompleteHost` watches the focused field of the whole document, so a
new text input gets @-suggestions with no wiring. Opt a field (or a subtree) out
with `data-tt-mentions="off"`; search/filter boxes, credential/identifier
inputs, comboboxes, datalists and monospaced code fields are excluded by
`classifyMentionField`. Never store the sanitizer's mention anchors — the
literal `@name` text is the source of truth and is re-linked on render. Chat
mentions upgrade an active member's `chat-message` notification to `mention`
(rings through mute, no preview); never notify non-members or pending requests.

## Rules that bite

- Trace new fields end to end: composer → `thingsRequestPayload.ts` →
  route/body validation → `createThing`/`updateThing` → storage → public
  projection → `PostCard`. Adding a field to one layer is not enough.
- Await the live Editor.js snapshot before freezing a create/edit payload.
  Draft account sync and cleanup run independently: neither may block a post,
  edit, comment or reply. Retire only the completed draft, preserving newer input.
- Optimistic rendering: paint cached state, reconcile in the background, revert
  on failure; never flash a spinner when prior state exists.
- Retries after an uncertain write reuse the original operation identity
  (`shareId`/`requestId`) — never create a second post or upload.
- Every user-facing notification goes through `useLopu()`.
- Comments render open on every card by default. An open comment box must not
  resume synced drafts (`/api/v1/drafts`) or send the `expand` ranking signal
  until the viewer shows intent (💬, focus, full composer, reveal) — otherwise
  one feed page costs a draft lookup per post.

## Shared Thing discussions and references

`app/components/Things/ThingComments.tsx` uses the canonical `PostCard` discussion
on the original Thing id, including cached first paint, nested replies and rich
comments. `PostThingPicker.tsx` selects bounded existing-Thing collections;
`PostLinkedThings.tsx` and `PostInteractiveThing.tsx` render Data/Interactive
choices without registering a viewed attachment as an editable builder target.
`resolvePostLinkedThings` in `things.ts` checks every source ACL using one
request-local viewer so workspace membership lookups can be shared safely.
`test:things` includes `postLinkedThings.test.ts`; `test:feed` covers attachment
registration. Reader revocation must remove linked content on the next read.

Builder Components can render the same discussion through `tt-discussion`
(`app/components/Builder/ComponentDiscussion.tsx`). It accepts a Thing id,
description and collection-controls preference, stays inert in previews, and
refreshes page sources after a comment. It never accepts an authored post
projection or changes target permissions.

## Post view stats and private views

`postViews` (home satellite) holds one row per (post, viewer key). The public
👁 count is unique viewer keys. `GET /api/v1/things/views` (`api.things-views`
1.1.0, `listPostViewers` in `app/api/utils/things/views.ts`) gives the post's
author — and nobody else — who viewed it and how many times (impressions),
paged by keyset cursor; anonymous viewers are one total. The UI is
`app/components/Feed/PostViewersModal.tsx`, opened from the 👁 button in
`PostCard.tsx` when `isOwner`.

Each account's **Private views** choice (`meta.viewReporting` in the secure
blob; `app/utils/viewReporting.ts`: `standard` default, `anonymous`, `none`)
is written through `POST /api/v1/users/profile` (`api.users-profile` 1.3.0)
and projected on `auth/me` (`api.auth-me` 1.5.0). `recordPostViews` stores
`none` as nothing and `anonymous` under a per-post `anon:` hash with
`userId: null`. Choosing anonymous/none runs `foldIdentifiedViews`, which uses
the partial `postViews { userId }` index to rewrite that account's identified
rows into anonymous ones without losing counts (claim → upsert → delete, so
concurrent folds never double-add). The author list also re-checks each
viewer's current choice. Run `test:feed`, the profile tests in
`test:attachments`, `test:api-capabilities` and
`scripts/post-viewers-acceptance.mjs`; see "Post views" in `TESTING.md`.

## Tests

- `npm --prefix remix run test:feed` (card change contracts, hidden-link
  contract, reactions, algorithms), `test:things`, `test:editorjs`,
  `test:hooks` (payload shaping).
- `TESTING.md`: "Post interactions & inherit chains", "Post views", poll and
  up/down sections, "Post and comment attachments", "@Mentions".
- Mentions: `test:inline-tokens` (grammar, field eligibility, insertion,
  ranking, dropdown placement), `test:editorjs` (render-only mention links in
  the inline sanitizer), `test:messenger` (chat mention notifications on send
  and edit), `test:notifications` (push click-through).
- `test:feed` includes reaction token/schema, recent ordering and identity-scope
  regressions. `test:emoji-picker-acceptance` exercises long combinations,
  dismissal/reopening, nine quick recents and real post/comment reaction readback
  in an isolated API/browser environment at desktop and mobile sizes. It also
  checks Messenger Chats/Spaces reaction readback, full wrapping chips, dismissal
  drafts and composer insertion; `test:messenger` covers its API contracts.

Reaction combinations share `utils/reactionTokens.ts` across feed, Messenger
and the canonical reaction schema. `api.things-react` 1.2.1,
`api.chats-react` 1.0.3, `api.things` 1.46.2, `api.things-update` 1.15.1 and
`api.schemas` 1.1.1 remove the obsolete token-length caps. Emoji-only grammar,
ACLs, storage accounting and request transport validation remain enforced.
The custom input survives popover dismissal per account/origin/database/target;
the quick popup supplements defaults with nine unique recent tokens. Server
snapshots retain current server order, including other-device use; delayed
older replies cannot displace newer confirmed selections.

## Account drafts and templates

See [account-drafts-and-templates.md](account-drafts-and-templates.md) for the
private draft API, editor recovery, account isolation and independent media copies.

## Post as a Character

`components/Characters/CharacterComposer.tsx` supplies the selected account to
the existing PostComposer, useApi and private drafts through a keyed context.
Quick comments and nested replies use PostAsSelect with a captured actor header.
See [Characters](../characters.md). Subspace permissions are checked as the
selected Character; owning the Character does not inherit private membership.

## Subspace messages and embedded Things

Subspaces provision a stable Messenger space and general channel through
`api/utils/messenger/subspaceMessages.ts`. `subspaceAccess.ts` checks current
subspace membership for chats, previews and media. The registered
`subspace-messaging-spaces` migration provisions existing subspaces.

`SubspaceViewControls.tsx` uses editable Builder blocks. Viewer-scoped
`subspaceViewPrefs.ts` persists Posts/Messages and automatic comment expansion.
`SubspaceMessagesPanel.tsx` shares Messenger's ChatView; hidden views preserve
drafts without advancing message read receipts.

Moderators manage sidebar and above-feed Thing placements with
`/api/v1/subspaces/embeds` (`api.subspaces-embeds` 1.0.0). Each placement is a
protected relational `subspace-embed` Thing. Readers must pass the subspace gate
and the referenced Thing's independent ACL on every load. Embedding never
changes an audience or shares a hidden link secret.

`PostInteractiveThing` delegates ordinary data Things to the shared `ThingView`.
Human-facing data declares `renderComponent: { id: "<saved Component Thing ID>" }`
or embeds the canonical Component crystal directly, for example
`renderComponent: { render: { tag: "p", children: ["{text}"] } }`.
`ThingRenderComponent` reads a referenced Component through the normal Things
API and its independent ACL, then uses the existing Component argument/template
resolver and inert HTML/Chakra renderers. Bindings receive the displayed data
(also available as `thing`), defaults and saved arguments. Sources and Actions
do not execute in this display context. Saved Component/Webpage Things retain
their existing editable definitions and rendering paths.

An explicit declaration takes priority over legacy kind rendering, including
when invalid or inaccessible; it never falls back to a type alias. The data
inspector is a deliberate toggle. Identity changes fence pending reads, and
focus/visibility refreshes recheck referenced Component access. The containing
Thing does not grant access to its renderer or dependencies. Preserve data,
ownership and audiences when assigning renderers to older Things.
`TransientBlockHost` captures only its own transient Action controls, allowing
the embedded Thing's native view toggle and nested controls to receive events.

Run `test:subspaces`, `test:messenger`, `test:feed`, `test:api-capabilities`, then
`test:subspace-messages-acceptance` against the built server. The latter creates
its own OS-fenced disposable replica and real API fixtures; `--ui` additionally
checks desktop/mobile rendering and saved controls.

## Device-only algorithms (rollout in progress)

The workspace adapter stores protected algorithm Things locally, trains only on
bounded credential-free public-feed features and ranks each returned page on the
device. Settings and the feed menu use content identity without changing account
authentication. Training flushes, including page-hide, use the captured workspace
facade; identity changes discard queued/session events. Canonical exports omit
lineage and authority and imports do not change active selection. Account profile
sync and full multi-tab acceptance remain outstanding in
[the coverage matrix](../local-workspaces.md).


## Anonymous post authoring

The feed's **On this device** control and offline first-page fallback display
only the selected workspace's owned or retained posts, with explicit partial
coverage. Device cursors bind account, origin, data plane, filters and profile;
they cannot extend an online page. Current subspace membership, community sorts
and nearby discovery remain online operations. Retained posts do not acquire
ownership or write authority; known refusals and local deletion remove cached
copies. `AccountPostCache.fenceRead` rechecks late refusals after feed ranking;
authored deletion and retained-copy cleanup commit together.
`local-workspace/feed*.test.ts` covers these boundaries and local profile
training. The native inherited-audience fixture also checks the device feed.

`local-workspace/posts.ts` and `LocalThings.savePost` map and validate native
composer inputs, bind local attachments atomically and project native PostCards.
`anonymousApi` supplies local post GET, comment/reply list and mutation adapters.
Feed creation navigates to the local permalink without injecting it into public
feed results. Local identity and audience never grant server access. Run
`test:local-workspace`, `test:feed`, `test:drafts` and `test:hooks`; verify cold
reload of images and relational comments with the network disabled. `local-workspace/interactions.ts` supplies scoped relational saves, reactions,
polls and up/down votes through the same facade, validators and tally helpers.
The normal Saved page is discoverable without login and isolates caches by full
workspace scope. Content export excludes these managed activity rows; deletion
cascades them. Account interaction sync and full acceptance remain tracked in the
coverage matrix.


Anonymous post/reply controls derive local identity from the adapter's local
author projection matching the active workspace, including restored components'
discussions. `PersistedThingMenu` uses workspace content identity and separately
checks the resolved author for Rename. `restoredRouting.test.ts` plus the clean
offline History/detail browser regressions cover this path; public discussions
and remote recipient operations keep their account requirements.

Account post snapshots are read-only, scoped by account/origin/data plane and
bounded by the existing workspace quota. They never enter owned Things or
content sync. Retain only normal authorized projections, strip bearer-link and
server-only envelopes, and keep attachment bytes behind their existing resolver.
A known 403/404/410 removes the snapshot and nested retained references; refusal
watermarks fence older in-flight reads. The Saved page's first-paint cache is
cleared only for the affected scope. Anonymous workspaces never adopt these
snapshots or account interaction intents.

`accountPosts.browser.test.ts` uses `TT_LOCAL_ACCOUNT_POSTS_URL` and optional
`TT_LOCAL_ACCOUNT_POSTS_ARTIFACTS` with the shared Playwright/Chrome paths. It
creates two disposable local accounts and a username-granted private post,
then exercises offline Save/react, Saved/permalink reload, two tabs, reconnect,
logout isolation and permission revocation. `test:local-workspace` includes its
unit tests; enable the browser test separately against the disposable stack.


Account generic discussions use `local-workspace/accountDiscussions.ts` through
`accountApi.client.ts`. `accountDiscussionProjection` shares the post cache's
allowlisted serializer while retaining the separate discussion shape. Native
`ThingComments` and its pager carry partial-coverage/retention diagnostics.
`accountReadRevocation.ts` atomically clears both read projections, descendants
and embedded references; watermarks fence older responses. Read snapshots never
create owned Things or authorize writes. Run `test:local-workspace`, `test:feed`,
`test:things`, and the opt-in `accountDiscussions.browser.test.ts`; see the
[discussion checkpoint](../local-workspaces.md#account-discussion-reads-and-refusal-cleanup--2026-10-17).


Account post/comment authorship reuses `LocalThings.savePost`, `AccountThingSync`
and the normal `accountThingTransport` comment endpoint. Retained foreign
projections authorize only device storage; server access is checked on sync.
`accountAuthoring.browser.test.ts` exercises the native private post composer;
`accountDiscussions.browser.test.ts` also creates offline comments and replies.
Known refusal prunes synced owned read copies while preserving pending work.
Bound media and remaining native mutation coverage stay open in the matrix.


Offline permalink parent/root navigation uses `posts.postThreadContext` and
`AccountDiscussionCache.threadContext`. Account context reads owned content,
read-only snapshots and refusal/deletion fences in one scoped transaction.
`AccountPostCache` retains the canonical response's root reference without
fabricating intervening targets. `accountReadRevocation` clears those references
with descendants; generic parents remain discussion snapshots. Regressions:
`threadContext.test.ts`, plus enabled `details.browser.test.ts`,
`accountDiscussions.browser.test.ts` and `accountBoundRetention.browser.test.ts`.
See the [context checkpoint](../local-workspaces.md#offline-conversation-context--2026-10-17).


Plain comments and replies use the same scoped draft adapter as other workspace
editors. `PlainCommentDraftTools` provides reviewed earlier-device recovery;
`plainCommentDraft.ts` preserves current text and refuses changed/unsupported
sources. PostCard's compact textareas retain line breaks and guard IME Enter.
`plainCommentDraft.browser.test.ts` covers actual local draft-write failure,
independent submission and verified private reconnect; the anonymous discussion
fixture awaits real submission completion before asserting rendered comments.
See [draft recovery](../local-workspaces.md#plain-comment-draft-recovery--2026-10-17).


Older account-only plain comment/reply drafts are discoverable through the existing
recovery dialog. Explicit read-only review uses the exact target context; copying
rechecks the source and appends text to an independent workspace draft. Original
IDs/templates remain unchanged, rich/media state is refused, and anonymous fields
never query account drafts. See [account draft recovery](account-drafts-and-templates.md#read-only-account-legacy-review)
for native offline and account-switch acceptance.


Rich composer recovery now uses the canonical scoped workspace context for new
posts, edits and rich comments. Automatic resume and working-draft selection cannot
choose another database's context; reusable templates create independent scoped
copies. Shared draft identity is available before editing, with unchanged SHA-256
keys. See [draft scope acceptance](../local-workspaces.md#rich-composer-workspace-scope--2026-10-17)
for native fixtures and the remaining legacy rich/media and identity-transition gates.


The native post template menu supports owned offline account posts through the
same scoped draft adapter. Parent deletion includes bound media through the
existing file cleanup service; reusable templates and their independent bytes
survive. See [offline template acceptance](../local-workspaces.md#offline-post-templates-and-bound-parent-deletion--2026-10-17)
for cold browser, private reconnect and uncertain-operation coverage.


The conditional algorithm sync contract is available independently of editor
integration. It transfers canonical profile state with exact stored versions and
immutable receipts; it never replays training events or changes publication.
Normal deletion now clears only its matching active selection in the same home
transaction. `test:feed` covers command/receipt validation and route admission;
`test:api-capabilities` pins both manifests. The opt-in
`algorithmSync.api.test.ts` proves real storage, concurrency and normal transfer
round-trip using disposable API-created accounts. Account local editing,
selection sync and native reconnect remain outstanding in the coverage matrix.


Account algorithm queue preparation now lives in
`local-workspace/accountAlgorithms.ts`, reusing `LocalAlgorithms` transaction
hooks and home-scoped Things. `algorithmTransport.client.ts` verifies current
selected authority independently of storage destination. Frozen retries,
catalogue epochs, tombstones and conflict review use the same workspace/lease
infrastructure as other account queues. Native facade/feed/editor activation,
selection sync and transfer/library hooks remain pending. Run
`test:local-workspace`; dedicated cases cover two tabs, deletion during creation,
training after lost responses, stale review, large profiles and branch ordering.

### Independent account algorithm selection

`algorithmSelectionContract.ts` and `algorithmSelection.ts` under
`api/utils/algorithms` add bounded conditional pointer synchronization to
`algorithms/sync` 1.1.0. The normal secure account writer owns selection CAS;
its receipt commits in the same home transaction. The matching local-workspace
selection queue records local choices atomically, preserves uncertain retries,
and protects referenced profiles during catalogue refresh. Account native
facade/feed/transfer and review integration remains outstanding.

### Account algorithm library transfer

`AccountAlgorithmSync` supplies protected import, move, delete, projection and
portable export hooks to `LocalThings`, `AccountThingSync` and
`exportAccountThings`. The normal importer owns validation and ID remapping.
`algorithms/sync` 1.2.0 accepts explicit folder placement through the existing
canonical writer and home-folder transaction locks. Account content and
placement retries remain separate from active-selection synchronization.
`accountAlgorithmLibrary.test.ts` covers offline round trips, folder prerequisites,
uncertain writes, conflict copies and export revocation. Native facade/editor/feed
activation remains pending.


Native account algorithms use `local-workspace/accountAlgorithmWorker.client.ts`
and `accountApi.client.ts` to bind home profile/selection pumps to selected
account authority. `AlgorithmSyncStatus.tsx` exposes fresh conflict review.
`accountAlgorithmFacade.test.ts` covers source-plane observations, offline
normal transfers and independent pumps; `accountAlgorithms.browser.test.ts`
covers the native manager round-trip on the built Nitro app. The broader feed
and account/plane browser gates remain in the coverage matrix.


Character delegation and device scopes: `useRootUser` reads the root-loader
identity; `CharacterScope` changes only the composer actor. `characterRequest.client.ts`
fences delegated requests with the current root workspace, while `draftClient.ts`
uses server-checked Character drafts and separate recovery keys. Matching owner
selectors keep the ordinary offline comment path. `characterDelegation.test.ts`
covers offline refusal, queue isolation and stale responses; native acceptance
and full delegated offline workspace coverage remain open.
The feed suite includes `thingRenderComponent.test.ts`; the acceptance harness
covers saved/embedded render declarations, exact saved content and both embed
placements with rendered/data views and reload.


## Private Messenger notification delivery

`app/api/utils/messenger/messageNotifications.ts` runs cursor-paged, bounded
post-commit fanout through canonical `notifications.emitNotificationOnce`.
`sendMessage` and exact-request reconciliation both schedule this request-owned
work. Every recipient retains current `resolveChatAccess` checks (including
linked-subspace access); message content stays in the chat. Active members get
`chat-message`; pending members get one coalesced `chat-request`, and acceptance
never replays it. Muted delivery retains history only. The notification registry,
UI copy/preferences, APNs and email template share these actor-preserving types.
Event deduplication and request coalescing use the existing protected root
`uniqueKeys` index; notification IDs retain their ordinary random identities. External delivery after persistence
is best effort, not an exactly-once transport guarantee. API contracts are
`api.chats-messages` 1.7.0 and notification list/settings 1.9.0. Run
`test:messenger`, `test:notifications`, `test:api-capabilities` and the Messenger
manual checklist in `TESTING.md`.
`node remix/scripts/verify-message-notifications.mjs --ui` exercises the compiled
handler with a disposable replica, synthetic Character and owner, and isolated
Chrome receiver views. See `TESTING.md` for its optional browser prerequisites.

Growing subspace rules/flairs/reasons are ordered billable child Things in
`subspaces/definitions.ts`; pin cursors in `subspaces/pinPaging.ts` exhaust all
pins before ordinary posts. `algorithms/weightEntries.ts` stores each learned
weight separately with generation/count integrity and canonical accounting.
Ranking math is unchanged. Run `test:subspaces`, `test:feed` and the new
`test:acl:relational` regressions; scale acceptance exercises real moderator
forms and feed pagination. See [relational access](../relational-access.md).

## macOS incoming system shares

The signed `macos/ThingtimeShare` extension stages private provider content and
opens Electron’s `electron/lib/incoming-share.cjs` bridge. Its scoped modal
uses the existing `/share` route and iOS `ShareInbox`/`ShareComposerSession`
contract. See [macOS sharing](../macos-sharing.md) for the App Group, packaging,
account/origin boundaries and installed acceptance. Run Electron tests and
`pnpm --dir electron run test:share-native`.
