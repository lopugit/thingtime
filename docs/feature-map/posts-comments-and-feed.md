# Posts, comments and feed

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
(`thingtime: ['post', 'comment']`, `targetId` = parent) so every comment is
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
| Feed ranking / algorithms | `app/api/utils/things/feedRanking.ts`, `app/components/Feed/defaultAlgorithms.ts`, `AlgorithmMenu.tsx` |
| Which posts a feed algorithm draws from | `app/api/utils/algorithms/feedFilter.ts` (shape, validation, query clauses), `app/components/Feed/AlgorithmFilterFields.tsx`, `algorithmFilterCore.ts` |
| Engagement | `app/api/utils/things/updown.ts`, `vote.ts`, `saved.ts`, `views.ts`; routes under `app/routes/api/v1/things/{react,save,vote,updown,views,comment,share}` |
| Client types | `app/components/Feed/feedTypes.ts` (`PublicPost`, `PublicComment`, `CIRCLE_META`) |
| Request payload shaping (carry every new field through here) | `app/hooks/thingsRequestPayload.ts` |
| Card | `app/components/Feed/PostCard.tsx` (body, actions, edit, privacy, reactions, comments, `mediaThing`, `gallery`) |
| Full-width posts (`crystal.width: 'full'`, author's ⋯ menu "Show full width"; per-browser opt-out in Settings → Things → Post width) | Stored by `sanitizePostCrystal` (`app/schemas/registry.ts`), projected as `width` by `app/api/utils/things/things.ts`; layout in `app/components/Feed/postWidth.ts` (`useFullBleed`, `postSpansFullWidth`, bleed root `[data-tt-post-bleed]` or `.mainFlexChildrenContainer`) and `PostCard.tsx` (`allowFullWidth`, reading column + `data-tt-post-stage`); `app/components/Settings/PostWidthSettings.tsx`; needs `api.things` 1.75.0 / `api.things-update` 1.35.0; tests `postWidth.test.ts` in `test:feed` and `test:schemas` |
| Comments open by default, first page size, full editor or one-line box (per-browser, Settings → Things → Comments) | `app/components/Feed/commentPreferences.ts` (`commentsStartOpen`), `app/components/Settings/CommentSettings.tsx`; tests `commentPreferences.test.ts` in `test:feed` |
| Editing a comment or reply; full editor as the comment box | `app/components/Feed/PostComposer.tsx` (`inThread`: no audience, title, subspace or flair) mounted by `CommentRow` and the card in `PostCard.tsx`; `commentEditCore.ts` (`canEditCommentBody`, fields an edit replaces), `reactionOverlay.ts` and `threadCache.ts` keep the saved body over older reads. A text-only `['comment']` becomes `['post','comment']` on save through `builderThingUpdateKinds` in `app/schemas/builderThing.ts` (`api.things-update` 1.39.0); tests `commentEditCore.test.ts`, `builderThing.test.ts` |
| Post ⋯ menu (privacy submenu, moderation, flair, Files section) | `app/components/Feed/PostThingMenu.tsx` |
| Composer (Editor.js rich text, attachments, tags, audience) | `app/components/Feed/PostComposer.tsx`, `app/components/Editor/*` |
| Lists and pages | `app/components/Feed/PostList.tsx`, `Feed.tsx`, `app/routes/feed.tsx`, `post.tsx`, `media.tsx`, `explore.tsx` |
| Builder feed page (`/feed` in Builder Thingtime) | `app/schemas/thingtimeApp/feedPageComponent.ts` drawn by `Shell/ShellPageHost.tsx` (`page="feed"`); `Feed.tsx` `FeedBuilderLayout` portals each native `PostRow` into a keyed `feed-post` slot; `PostList.tsx` exports `PostRow`, `SkeletonCard`, `useLoadMoreSentinel` (from `hooks/useLoadMoreSentinel.ts`, test in `test:hooks`) for both layouts. See the UI shell map, **Builder feed page**. Tests `feedPageComponent.test.ts` in `test:schemas` |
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

## Post designs

A post's author can have it drawn through a saved Component. The native
`PostCard` stays the host and always draws its own author row and ⋯ menu above
the design, outside it, so menus, reactions, comments, attachments and
their authorization are the same code as the standard card.

| Concern | Path |
| --- | --- |
| Contract: part names, size cap, scope, capability minimums | `app/components/Feed/postDesign.ts` |
| Drawing a design and placing native parts in its anchors | `app/components/Feed/PostDesignHost.tsx` (`usePostDesign`, `PostDesignPreview`) |
| Whether a design really shows its `actions` anchor | `app/components/Feed/postDesignTree.ts` |
| Linked designs: one shared read per viewer and Component | `app/components/Thingtime/renderComponentCache.ts` |
| Picker, argument fields, preview, the Appearance dialog | `app/components/Feed/PostDesignPicker.tsx`, `postDesignChoices.ts` |
| Composer row and post menu items | `PostComposer.tsx` (Appearance), `PostThingMenu.tsx` (**Appearance…**; for every viewer **Show standard card** / **Show the design**, this card only) |
| Bare frame for attached Things | `PostLinkedThings.tsx` (`frame`), `PostInteractiveThing.tsx`, `Thingtime/ThingView.tsx` (`bare`) |
| Viewer preference | `postWidth.ts` (`usePostDesigns`, `writePostDesigns`), `Settings/PostDesignSettings.tsx` |
| Stored fields and validation | `app/schemas/registry.ts` (`renderArgs`, post `thingFrame`), projection in `api/utils/things/things.ts` |

Rules:

- A design is a Component Thing. Nothing about a design lives in source;
  the picker lists the viewer's saved Components.
- The design is display-only. It places native parts with
  `data-user-post-part="<name>"` (`title`, `text`, `media`, `things`, `tags`,
  `body`, `actions`). The older names `header`, `avatar` and `menu` mount
  nothing. When the design does not surely show an `actions` anchor, the host
  draws the actions below.
- Template scope: the post's stored fields at the top level (`postThingData`,
  through the same `renderComponentScope` as any Thing), then Component
  defaults, the Component's saved arguments and the post's `renderArgs`. The
  `post` scope wins over all of them.
- A design cannot leave its box: out-of-flow positions are dropped
  (`ComponentInFlowOnly`) and the box has layout and paint containment
  (`POST_DESIGN_BOX_SX`).
- A designed post and each full-width stage stop at `100vw` by `100dvh` and
  scroll inside (`POST_LIMIT_SX`).
- Designs draw on feeds, profiles and `/post/:id`. Comments, shared
  originals, media-viewer cards and posts being edited use the standard card.
- A missing or unreadable design falls back to the standard card with one
  muted note. It never picks another renderer.
- `api.things` 1.82.0 and `api.things-update` 1.42.0 carry the fields; the
  client checks them before saving (`POST_DESIGN_REQUIREMENTS`).

## Tests

- `npm --prefix remix run test:feed` (card change contracts, hidden-link
  contract, reactions, algorithms), `test:things`, `test:editorjs`,
  `test:hooks` (payload shaping).
- Post designs: `test:feed` (`postDesign.test.ts`, `postDesignChoices.test.ts`)
  and `test:schemas` (`postDesign.test.ts`); `TESTING.md` "Post designs".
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

### Where a notification opens

`app/utils/notificationDestination.ts` is the only place that decides it. The
bell, `/notifications` (native and Builder), the push `url` and the email button
all call `notificationDestination(row)`: the stored `href`, else the post
(`/post/<postId>?comment=<targetId>` when the row is about a comment), the
subspace, the page of the kind, the actor's profile, and last the notification
history. A new kind needs a row in `Notifications/notificationDestination.test.ts`.

A question for a person goes through `emitQuestionNotification`
(`notifications/questions.ts`), with the page that shows the question as `href`.
Every emitter fills in the sender's display name when the caller gives only an
id and a username (`withActorName` in `notifications/notifications.ts`), so the
bell, push and email agree.

- `/messages?chat=<id>&thread=<root message id>` selects the chat and opens its
  thread (`MessengerPage`, `ChatView`). A chat that is not in the list yet is
  fetched. `?view=requests&chat=<id>` shows the requests until that chat is
  accepted.
- `/post/<id>?comment=<id>` and `/thing/<id>?comment=<id>` scroll to the comment
  (`Feed/useFocusComment.ts`, `PostCard`). One that is not among the shown
  comments is read by id and opens in the Thread panel. A post link to a Thing
  without a post view goes on to its `/thing` page.
- A saved toast keeps only the ids `chat`, `thread`, `comment` and `view` of its
  link (`notifications/recordMessage.ts`).

`test:notification-destinations:browser` clicks real notifications on a local
stack.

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

First-party owner post writes use `syncPostAudience` in `things.ts` inside the
post transaction. The server marks participating posts with `sharesPostAudience`.
Eligible same-owner Things follow the union of participating posts. Removing
the last reference defaults to owner-only. Comments, foreign references and
app or token writes cannot enrol a post. Private subspaces, pending moderation
and exclusion-based audiences contribute no grants. Existing posts participate
on their next owner audience or attachment change.
