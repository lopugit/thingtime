# Changelog

All notable changes to the **Thingtime web app** are recorded here. The format
is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with
assistant and manual changes attributed so future PR archaeology is less cursed.

**Author legend** — every entry is attributed:

- **Codex (AI)** — change made by the Codex AI assistant.
- **Claude (AI)** — change made by the Claude AI assistant.
- **Lopu** — change made manually by the developer.

> When you make a manual change, add a bullet under `[Unreleased]` ending with

- 2026-12-15: **The Thingtime Mac app now updates itself.** When it runs
  from `~/Applications/Thingtime.app`, it checks GitHub about a minute after
  launch and then every four hours for a newer release built from `main`. It
  downloads and verifies the release in the background: Developer ID
  signature, notarization, the installed app's signing team, and the build
  named in the release. The update installs the next time Thingtime quits,
  without a prompt, and nothing is force-quit. **Thingtime → Restart to
  Update** applies it now. **Settings → Thingtime desktop → Install app
  updates automatically** turns this off; it is on by default. Three bugs also
  stopped in-app installs from working: the packaged signature checker was
  missing a file it imports; the detached installer counted its own process
  as a running copy of Thingtime; and Electron's `fs` treats `app.asar` as a
  folder, so deleting an extracted bundle failed with `ENOTEMPTY`. The
  release cache now uses `original-fs`. See `electron/README.md` →
  Automatic app updates. **Claude (AI)**
- 2026-12-15: **A post can span the whole page.** The author picks "Show full
  width" in the post's ⋯ menu (`crystal.width: 'full'`, `api.things` 1.75.0,
  `api.things-update` 1.35.0). In feeds, profiles, subspaces and on the post's
  own page the card then breaks out of the 680px column to the edges of the
  content area, so an attached interactive Thing, a game or wide media gets
  the whole window. The text, actions and comments stay in the reading column.
  Settings → Things → Post width turns it off for one browser.
  **Claude (AI)**
- 2026-12-14: **Holding a drawer row and dragging it reorders it on iPhone
  again.** On iOS a long press on a drawer link started Safari's own link drag
  (a floating URL bubble) and the drawer scrolled instead of the row moving,
  because the scroll-blocking touch listener was added after the touch began.
  Each reorderable row now keeps that listener from the start and only blocks
  scrolling once a hold arms the drag. On touch screens, rows switch off native
  link dragging, the long-press callout, text selection and the Android
  context menu during a hold; desktop link dragging is unchanged.
  **Claude (AI)**
- 2026-12-14: Builder templates accept `autoFocus` (any focusable element)
  and `autoPlay` (video, audio) by their React names, and HTML imports map
  `autofocus` and `autoplay` (`api.webpages-resolve` 1.28.0, template schema
  1.7.0). They act only on a live page, never in previews, cards or
  display-only embeds. A render-mode flag (`live`, `edit`, `static`) now drops
  props a surface must not apply: while you edit in the Builder, `autoFocus`,
  `autoPlay`, `disabled`, `inert` and `draggable` stay saved and appear in
  block settings with an "Off while you edit here" note, but are not applied,
  so a field can no longer take focus from the settings panel and a disabled
  or inert block can still be selected (before, clicking a disabled button in
  the canvas did nothing). They apply in View and on the live page.
  **Claude (AI)**
- 2026-12-14: **Password entries read and edit like a compact field list.**
  The Thing fields renderer (`mods.layout=fields`, `ThingFields.tsx`) now draws
  any schema-backed Thing as flush label-over-value rows in view mode and as
  grouped rows with a reorder handle, inline label, value and remove button in
  edit mode, with "add another field" opening the schema's field types. The
  password manager feeds each entry and the `password-manager-entry` schema
  (version 3) into that renderer instead of keeping its own form: entries open
  in view mode, **Edit** / **Cancel** / **Save entry** switch modes, and the
  generator, confirmation, icon and authenticator tools fold into disclosure
  rows. New Quiet recipes `fieldLabel`, `fieldValue` and `fieldRows` and a
  **Field rows** design-system page. The JSON tree's add row reads "add another
  field". Removed the unused `CopyPasswordButton` and its fixture. No API
  change. **Claude (AI)**
- 2026-12-14: **Desktop releases work again and ship web changes.** Every
  `Electron App Release` run had failed since the Password AutoFill helper
  joined the build (the runner lacked `xcodegen`, then had no way to provision
  the helper for Developer ID). The protected controller now installs
  `xcodegen` and provisions manual Developer ID profiles through the App Store
  Connect API; `build-native-passwords.mjs` adds the secure timestamp and
  drops the debug-only `get-task-allow` entitlement that a plain manual
  Developer ID build otherwise has (notarization rejected it). The `main` listener also triggers
  on `remix/**`, `apple/**` and `iOS/ShareSupport/**`, with one release running
  and only the newest merge queued, so web-only merges reach the desktop
  app's updater. **Claude (AI)**
- 2026-12-14: **Password sharing invites** (`api.passwords` 1.12.0). Sharing a
  vault or item with a person now sends an invite instead of granting access
  straight away. The invitee gets a notification and a **Pending invites** list
  on the Passwords page with Accept and Decline; nothing opens until they
  accept. Owners see "Invited, not accepted yet". Group grants still apply at
  once. New `invite-accept` operation; `vault-list` returns `invites`.
  **Claude (AI)**
- 2026-12-13: **Password vaults and sharing** (`api.passwords` 1.11.0).
  Create, rename, recolour and delete vaults like 1Password, and share a vault
  or a single item with people and groups as **Can view**, **Can edit** or
  **Manager** (vaults only). Shared logins, notes and one-time codes open,
  copy and AutoFill for recipients; viewers get a read-only editor. Each vault and each
  individually shared item has its own server-wrapped key, so revoking access
  needs no re-encryption and deleting a vault shreds its key. New `move`,
  `vault-*` and `grant-*` operations, a `scope` list/catalog filter and
  non-secret `vaultId`/`role`/`shared` metadata; protected `password-vault`
  and `password-grant` Things. Docs: `docs/password-manager.md` "Vaults and
  sharing"; tests: `test:passwords:vaults`. Details:
  [PR #1635 notes](../PRs/1635-codex-password-vaults-sharing--password-vaults-and-vault-item-sharing-with-roles-and-groups.md).
  **Claude (AI)**
- 2026-12-14: Checkbox and radio inputs accept `defaultChecked`, as in React
  (`api.webpages-resolve` 1.27.0, template schema 1.6.0): it ticks the input
  when there is no `checked`. In Component templates an exact binding such as
  `checked: "{query.awd}"` to a missing value now leaves a boolean attribute
  (`checked`, `disabled`, `hidden`, …) out, as Webpage blocks already did;
  before, the empty result read as a present attribute, so an unset key ticked
  the checkbox or disabled the button. Literal markup keeps its HTML meaning.
  Inputs also take `autoCorrect` and `capture`, textareas `autoCorrect`, and
  options `label`, by their React names; the React-parity doc lists every
  React DOM prop and its Thingtime mapping, including the ones refused.
  The authored-controls browser test now checks capability versions for
  compatibility instead of pinning exact versions. **Claude (AI)**
- 2026-12-13: The share composer (`/share`) now always has a way out. It hides
  the app's drawer and navigation, so a share reopened in the iOS app, or the
  "Shared" screen after finishing, had nothing to tap. Its heading now has a
  Close button (Done once shared): home in the iOS app and browsers, closes the
  Mac share window, hidden in the iOS Share extension which keeps its native
  Cancel. It is an editable Builder block, and saved layouts missing it get it
  back. The finished screen no longer says "Choose where it goes below", and
  its "Finishing the local receipt…" status now settles. **Claude (AI)**
- 2026-12-13: Template fields accept `defaultValue`, as in React
  (`api.webpages-resolve` 1.26.0, template schema 1.5.0). An input, select or
  textarea with no `value` starts with it; a select that also has a `value`
  shows the `defaultValue` option whenever no option matches the value (a
  missing or `""` page-state key, an older preset), instead of its first
  option. On text fields an empty value stays empty. The Builder element
  settings list `value` and `defaultvalue` for fields. Keyed `ttEach` rows in
  Chakra-style templates are now their own form scope too, so a row button
  never sends a same-named field from outside the row. The pitfalls guide,
  template schema, `/llms.txt`, API notes, Lopu prompt and MCP instructions
  describe both, and `test:builder-pitfalls:browser` covers them.
  **Claude (AI)**
- 2026-12-13: The Builder guide has a new "Common pitfalls & best practices
  for agents" section (`/docs/builder/pitfalls`, also in `/docs/builder.md`,
  `/llms-full.txt`, docs search and Lopu's prompt, summarised in `/llms.txt`,
  the template schema, the API notes and the MCP instructions). It covers
  select defaults, fieldset form scope, guarding destructive Actions, what
  refreshes after an Action, remembered filters with presets and paging, and
  a fast-list recipe. Every example is drawn and clicked by the new
  `test:builder-pitfalls:browser`. Two runtime fixes ship with it
  (`api.webpages-resolve` 1.25.0, template schema 1.4.0): a select whose
  bound value matches no option shows its first option instead of a blank,
  and a button inside a keyed `ttEach` row treats the row as its own form, so
  a same-named field outside the row no longer overrides the row's id.
  **Claude (AI)**
- 2026-12-13: Flagged Things in `/admin/moderation` now link to their own
  review page at `/admin/moderation/<thingId>`. The page shows the Thing with
  its flag, where it is used (bound post, folder and parent lineage, plus file
  Things that wrap the media) and its related Things (other media and
  comments on the same post). Each related Thing links to its canonical page
  and `/thing/<id>`, and flagged relatives link to their own review. The data
  comes from an admin-only, flag-scoped read, `GET
  /api/v1/admin/moderation?subject=` (`api.admin-moderation` 1.1.0). Generic
  Thing pages keep their access rules. The layout is made of editable
  settings-document blocks. Moderators only see the content of public and
  link-shared Things: for private, friends, family, group and other
  restricted Things, the queue and review page show kind, owner, audience and
  verdict but withhold excerpts, file names, labels and text. **Claude (AI)**
- 2026-11-16: The wordmark now matches the owner's artwork: the first i is
  red over cyan and the n is `#ffa9dd` (was cyan over red and `#ffa3b1`), so
  every generated wordmark and square file is refreshed. `/branding` gains 96
  curated ready-to-post pictures in `public/branding/imagery/` (every lock-up
  and fun cut across posts, stories, link cards, banners, slides and
  wallpapers; 0.6 MB in all), a filterable gallery over those plus the classic
  press kit, and a studio that builds new pictures from size, logo, background,
  pattern and seed with PNG/SVG download. One rectangle-list scene engine
  (`brandScenes.ts`) paints the committed files, the studio canvas and the
  SVG. The sitemap lists the new pictures. See
  [the PR note](../PRs/1537-codex-branding-artwork-wordmark-imagery-studio--branding-artwork-matched-wordmark-96-ready-to-post-pictures-imagery-studio.md).
  **Claude (AI)**
- 2026-11-15: `/branding` gains the square two-line logo, a transparent /
  light / dark background for every cut (SVG plus the full PNG ladder), ten
  fun cuts and a press kit covering every format × logo × background. One
  registry (`logoVariants.ts`) drives the page, the generator and the tests;
  ladder PNGs are palette-encoded (pixel-identical, far smaller). Local
  checks need an isolated stack: without a signing secret the dev API answers
  `503 LOCAL_API_NOT_CONFIGURED`. See
  [the PR note](../PRs/1534-claude-thingtime-branding-resources-349adb--branding-square-logo-light-dark-backgrounds-ten-fun-cuts.md).
  **Claude (AI)**
- 2026-11-12: Harden authorized-part refusal, scoped policy-edit wake and draft-safe
  legacy recovery; hide redundant unsupported iOS resource controls.
- 2026-11-12: Preserve all unsaved upload-policy fields across independent input
  and unit events, keep v5 iOS Backup directions valid, and prevent policy edits
  from reopening completed or attention jobs on a shared device. **Codex (AI)**
- 2026-11-12: Resume accepted multipart parts from exact provider metadata across
  hourly waits and host restarts, retaining operation identity and consumed
  usage. New native/browser clients opt in; legacy signing remains independent
  of lookup availability. See [the contract](../docs/ios-folder-upload-policy.md).
  **Codex (AI)**
- 2026-11-12: Add negotiated iOS folder Backup upload speed and hourly policy
  controls with shared persisted device/folder budgets, exact scoped native
  enforcement, legacy-part accounting and policy-only interrupted-job recovery.
  See [the contract and remaining native acceptance](../docs/ios-folder-upload-policy.md).

- 2026-11-07: Wake indexed native sync feeds when their durable consumer drains,
  keeping live 25-second change reads during uploads instead of repeated
  two-second polling. Retain fresh admission, cancellation and native revision
  finish checks; installed startup timing remains a separate gate. **Codex (AI)**

- 2026-11-06: Defer already queued two-replica folder hints before expensive
  initial point reads. Preserve sequential journal processing, fresh effect
  policy and strict reconciliation; measure first-file startup and queued-peer
  effectiveness in the canonical mixed recovery fixture. **Codex (AI)**

- 2026-11-06: Avoid repeated point reads for exact opposite-feed folder echoes
  already proven to need no early copy. Keep fresh policy/effect checks, bounded
  observation memory and independent strict reconciliation. **Codex (AI)**

- 2026-11-06: Add an explicit canonical desktop-worker lane to mixed-file sync
  acceptance, preserving legacy fallback coverage, exact real-byte/restart
  checks and uncached native admission/HTTP timing. **Codex (AI)**

- 2026-11-06: Negotiate compatible minimum API versions in the disposable native
  paged-sync acceptance runner, retaining exact-origin and missing/breaking
  capability refusals before registration; record first body-byte timing, exact
  payload lengths and checkpoint/hash evidence without consuming request data. **Codex (AI)**

- 2026-11-06: Retain ordinary backup content with the versioned streaming v2
  codec while preserving v1 bytes/readers; verify deep/wide content, scalars beyond
  the legacy 128 MiB processing budget, immutable retries and independent source
  loss through worker tests and disposable production handlers. Whole-account
  coverage and destination acceptance remain gated. **Codex (AI)**

- 2026-11-06: Keep Add connection available while other sync drafts exist;
  preserve separate new/saved drafts and incomplete resource inputs through
  switching and reload, with compatible single-draft migration. **Codex (AI)**

- 2026-11-06: Builder app cards open their declared saved Thing entry point through independent read checks; explicit Browse/Edit remains, and kind/search/view changes retain the current app scope.

- 2026-11-04: Add Linux/Windows scoped desktop password delivery with a private agent CLI, OS-encrypted retry state, exact-origin catalog metadata (`api.passwords` 1.7.0), and the existing editable per-entry approval policy. Preserve the macOS Apple provider; system-wide autofill, passkey export and first-sign-in handoff are not advertised. See [implementation and acceptance](../PRs/1328-codex-native-autofill-linux-windows-add-scoped-native-password-delivery.md). **Codex (AI)**

- 2026-11-03: Resolve social OAuth apps from exact-origin/environment encrypted platform-vault entries; isolate encrypted multi-account grants per owner and fence callback replay, client changes and refresh/disconnect races. Preserve existing connection UI and legacy link IDs on reconnect. Real provider/deployed acceptance remains separate.

- 2026-10-29: Documented and verified popup-free native sync fixture acceptance, with focused byte/restart tests and separate signed installed UI acceptance gates.

- 2026-10-22: Add immediate per-connection Pause/Resume with durable restart fences, coalesced status work and individually editable optional bandwidth, transfer/index concurrency and sync-only CPU ceilings. Legacy policy IDs remain compatible; new limits require negotiated configuration3/native support. Release acceptance pending. [Details](../PRs/1086-codex-sync-resource-controls-make-sync-pause-immediate-and-add-scoped-resource-controls.md). **Codex (AI)**

- 2026-10-21: Keep eligible small-file batches running when a full preparation queue is refilled, preserve priority ancestry/receipt recovery at the actual preparation capacity, and add private bounded batch-result counts to the existing desktop timing log. Installed throughput remains unverified. [Details](../PRs/codex-sync-batch-full-queue.md). **Codex (AI)**

- 2026-10-20: Streaming file sync implementation and verification details: [PR 1062](../PRs/1062-codex-streaming-file-sync-stream-device-file-transfers-as-indexing-produces-entries.md).

- 2026-10-19: Cloud snapshot workers acquire renewable source-version holds;
  attachment deletion defers physical purge/refund and retained byte reads stay
  owner-only. Added isolated Mongo race/accounting proof and 1.15.0 content /
  1.2.0 cleanup contracts. Fleet/provider rollout, policy UI and safe backup
  pruning remain open; see [PR1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19: Added bounded Previous/Next conflict-review navigation and a
  disposable, revision-guarded controller; Chromium restart checks now cover
  controller-driven choices and handoff. Editable Builder wiring remains open.
  See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19: Add automatic subspace message spaces, Posts/Messages controls,
  saved per-subspace comment expansion, and moderator-managed embedded Things
  above posts and in the sidebar. Message access follows live subspace membership;
  embedded Things retain their own access rules. Includes a retry-safe existing
  subspace migration and isolated acceptance harness. See [PR 1045](../PRs/1045-subspace-messages-views-and-moderated-embeds.md) for verification and rollout status. — Codex (AI)

- 2026-10-20: Add editable Lopu AI defaults and per-chat credential settings, with saved connection endpoint/model labels and explicit Thingtime-credit selection. Preserve unavailable pins, isolate defaults from chat changes, persist AI choices immediately and fence cold-link/pending-save routing. See [PR 1070](../PRs/1070-lopu-credential-selection-add-lopu-defaults-and-per-chat-ai-credentials.md) for validation and remaining live acceptance. — Codex (AI)

- 2026-10-19: Keep personal-plan chats on local management, make repeated verified provider selections idempotent, and align the floating header with plan eligibility. Added regressions for first sends, follow-ups, old-client background admission and revoked proofs. Reconcile completed Responses output items before executing tools; incomplete/conflicting output remains fail-closed (installed tool acceptance pending). — Codex (AI)

- 2026-10-18: Admit full-session owners to Lopu text chat through their live ChatGPT plan without an admin grant, preserve provider ownership on chat writes, and discard cached eligibility across identity changes. Catalog/API-key/voice invitation policy is unchanged. Live consent/model discovery/restart passed; rebuilt inference acceptance remains pending. See [PR 1034](../PRs/1034-chatgpt-plan-usage-local-runtime-and-encrypted-connection-moves.md). — Codex (AI)

- 2026-10-18: Fix rejected Mac telemetry after menu bar/script support pushed the native capability list to 65 entries. Pairing, heartbeat and owner projections now share a bounded 128-entry contract, with native-vocabulary regression coverage. See [PR 1038](../PRs/1038-device-scripts-page-layout-restore-full-mac-telemetry.md) for acceptance findings and the installed page layout correction.

- 2026-10-18: Refresh Claude public lifecycle metadata without an API key, preserve
  account-access uncertainty and admin admission, include discovered models in
  workflow settings, and persist the shared order when Save & apply is used.


- 2026-09-22 — **Claude (AI)**: PR preview docs. README and the preview
  listener's manual-dispatch description now state what the protected
  controller already does: every same-repository PR previews into the
  `develop` environment at `pr-<n>.previews.dev.thingtime.com` regardless of
  its base branch (`develop`, `main`, feature branches); production-environment
  previews stay an explicit admin choice. Evidence: PR #888 (base `main`) was
  built and published by the controller. No workflow logic changed.

- 2026-09-22 — **Claude (AI)**: Service workspaces (the builder's franchise
  app block) run live again on `/p/` pages and in the seamless editor. Html
  blocks now provide `NativeControlsEnabled` for live viewers in every runtime
  mode (Edit/Layout show a preview hint, View and the page run the app; Builder
  mode and previews stay inert with a named placeholder). Workspace Back
  returns to the previous record, new logs/sub-jobs/links keep their parent
  open, and creating a workspace on an unsaved page explains how to connect
  it. Validation: `test:webpages`, `test:service-workspaces`, `test:editorjs`,
  lint, ratchet, `build:client`, local desktop/390px click-through. Details:
  [PR #888](../PRs/888-claude-task-completion-43f339--run-service-workspaces-live-on-pages-and-in-the-editor.md).

- 2026-09-19 — **Claude (AI)**: Brand logo SEO. Every public shell now
  publishes an `Organization` JSON-LD node (logo = the 1024px voxel tree icon,
  wordmark image, `sameAs` profiles) linked from `WebSite.publisher`; the
  `/branding` hero previews and the landing `<Logo>` render real committed
  PNG `<img>` files instead of `data:` URIs / bare `<div>`s so image search can
  index the marks. New Nitro routes `GET /robots.txt` (everything allowed,
  AI crawlers named explicitly, origin-scoped `Sitemap:` line) and
  `GET /sitemap.xml` (index + bounded `static` / `posts` / `pages` / `profiles`
  sections with image-sitemap entries), twinned by `GET /api/v1/sitemap` and
  the offline `npm run sitemap:generate` script. Vercel routing sends both
  root files to Nitro ahead of the SPA shell (`patch-vercel-output.mjs`,
  verified by `verify-vercel-output.mjs`). Validation: `test:seo`,
  `test:social-previews`, `test:api-capabilities`, `test:vercel-config`, Vercel
  preview curl checks. Details: [PR note](../PRs/brand-logo-seo-robots-sitemap-organization.md).

- 2026-09-16: Added public legal directory, versioned privacy/Apple TV privacy/terms pages and copy/text exports; retained legacy notices as labelled archives. Verified anonymous preview routes and responsive exports.


- 2026-09-12 — CI Control now distinguishes target activity, waiting, conflicts,
  failed workers and confirmed merges; removes the rolling finish estimate.
  Adds private per-run Ask Lopu status chat with capability negotiation, durable
  delivery/retry states, and an optional responder in the matching controller.
  Requires both product and controller rollout for new live conversations.
  Validation and rollout: [PR #782](../PRs/782-codex-stack-progress-chat-clarify-stack-progress-and-add-ask-lopu-run-chat.md).

- 2026-09-11: Add Settings saved AI waterfalls and reusable select, edit, save-copy and save-and-apply controls with private storage and stale-edit protection. See [PR 771](../PRs/771-ci-stack-model-selection-reusable-model-and-endpoint-waterfall.md).

- 2026-09-11: Add a reusable AI model/endpoint waterfall dialog and per-stack
  immutable routing, with a protected completion gateway and mixed-provider
  availability fallback. [Contract and rollout](../docs/ai-waterfall-selector.md). [PR #771 notes](../PRs/771-ci-stack-model-selection-reusable-model-and-endpoint-waterfall.md).

> `— Lopu, YYYY-MM-DD`. Keep the newest entries at the top.

---

## [Unreleased]

- 2026-12-20: Add a manual, independently gated publisher for the Hobby
  production gateway, with Hobby-only alias assignment and rollback.
  **Codex (AI)**

- 2026-12-19: Document the planned account-scoped Hobby production gateway
  and its bootstrap and verification requirements. **Codex (AI)**

- 2026-12-19: Fix Builder saves in the Mac app when it uses a separate API
  origin. Storage checks and the conditional Thing update use the same selected
  API, so Save and Visit can publish through the desktop gateway. **Codex (AI)**

- 2026-12-18: Document the Hobby production-source deploy check, dedicated
  test alias, independent publishing and vault-backed configuration. **Codex (AI)**

- 2026-11-25: Add explicit per-profile Hobby production, development and PR
  pilot lanes with authority-local data enrollment, exact alias and Vercel
  environment checks, and same-origin protected Admin manifest access. The
  public domain remains on the existing publisher. See the
  [gateway runbook](../docs/environment-api-gateway.md). **Codex (AI)**
- 2026-12-19: **The Lopu page is a Builder page in Builder Thingtime.**
  `/lopu` draws the viewer's `thingtime-lopu` page around the native
  conversations list and chat; the header, avatar, Chat | Voice, the
  conversations toggle, the phone header and the signed-out welcome are
  editable blocks. Voice mode, the desktop app and native mode keep the native
  page. Template CSS may now set a one-line clamp and the tap highlight.
  [PR #1714 notes](../PRs/1714-claude-builder-lopu-page--lopu-page-as-a-builder-page.md) **Claude (AI)**

- 2026-12-18: **The app layout is a Builder page.** `root.tsx` keeps only the
  providers and renders one Builder page, the Thingtime app's layout
  (`schemas/thingtimeApp/appLayout.ts`), through the Builder renderer: one
  native block per region (every global host, the navbar, the page, the
  footer, the drawer), with frame regions wrapping their child blocks so the
  page's DOM is unchanged. `components/Shell/AppLayoutHost.tsx` maps each
  region to its component and keeps its gate in code. Native Thingtime draws
  the built-in layout; Builder Thingtime draws the viewer's own `thingtime-app`
  page when it keeps every region once, and the built-in layout otherwise.
  Settings → Appearance gains **Customise app layout in Builder**. Native
  blocks keep a `children` list on the server (`api.things` 1.77.0,
  `api.things-update` 1.37.0). Parity checked side by side at 1280 and 360 px,
  signed in and out, light and dark, in both interfaces. **Claude (AI)**

- 2026-12-18: **Builder Thingtime: dark buttons hover like native.** The
  feed, settings and Thing page Builder templates now turn the theme's text
  colour on hover and press, as native Chakra buttons do. One test checks
  every ink-filled block in every Thingtime app Component.
  [PR #1702 notes](../PRs/1702-claude-builder-dark-hover--builder-dark-buttons-hover-like-native.md).
  **Claude (AI)**
- 2026-12-18: **New public downloads page at `/downloads`.** It lists every
  installable Thingtime app by platform (macOS, Windows, Linux, iOS and iPadOS,
  Android, Browser and extensions, Developer tools). Thingtime Desktop,
  Thingtime Recovery, Commander and Thingtime Widgets show their latest
  version with one Download button and a collapsed list of every published
  version (date, size, architecture, the commit it was built from and a
  download link). Apps with no public build say "Not available yet" and have
  no link. The page detects the visitor's device and opens that section first.
  The release list comes from the new `GET /api/v1/downloads` (`api.downloads`
  1.0.0), which reads GitHub releases at request time and caches the result
  (`s-maxage=300, stale-while-revalidate=86400`); links go straight to GitHub
  release assets. The landing page's "Works everywhere" row gains Mac and
  Downloads chips, and `/downloads` is in the sitemap, the site footer, the
  drawer's Home menu and the marketing footer, with `SoftwareApplication`
  JSON-LD for each Mac app. (Claude (AI))
- 2026-12-18: **Builder Thingtime: search is a Builder page.** In Builder
  Thingtime (not the desktop app) `/search` draws its own page from the
  Thingtime app. The query frame and Search button, the filter buttons, the
  schema browser, the refine header, the result count, the Standard/Data
  switch, the empty card and Load more are individually editable blocks; the
  query box, menus, filter rows and each result, person and subspace card
  stay native in named slots. Native stays the default. Settings → Appearance
  → **Customise search in Builder** opens the page. Dark pressed buttons on
  the notifications page now hover like native too.
  [PR #1701 notes](../PRs/1701-claude-builder-search-page--search-page-as-a-builder-page.md).
  **Claude (AI)**
- 2026-12-18: **Desktop loads newer web builds without a restart.** The Vite
  build now writes `/desktop-web-bundle.json` (every client file with its
  SHA-256). Desktop downloads newer builds from the selected https origin in
  the background, verifies each file, and serves them on the next refresh or
  navigation. Settings → Thingtime desktop → "Load web updates automatically"
  turns it off. See `electron/README.md` "Automatic web updates". (Claude (AI))
- 2026-12-18: **Builder Thingtime: the notification history is a Builder
  page.** In Builder Thingtime (not the desktop app) `/notifications` draws its
  own page from the Thingtime app. The header, category chips, Unread only, the
  summary, Mark all read, the error, loading and empty messages, Load older and
  the signed-out card are individually editable blocks; the search box, type
  menu, day fields and each notification row stay native in named slots.
  Native stays the default. Settings → Appearance → **Customise notifications
  in Builder** opens the page. Also fixed: **Retry** after a failed load now
  reloads; it used to change nothing.
  [PR #1700 notes](../PRs/1700-claude-builder-notifications-page--notification-history-as-a-builder-page.md).
  **Claude (AI)**
- 2026-12-18: **Builder Thingtime: Messages is a Builder page.** In Builder
  Thingtime (not the desktop app) `/messages` draws its own page from the
  Thingtime app. The column card, the Spaces / Chats switch, the ✦ AI button
  and the empty message are individually editable blocks; the Lopu-chats
  checkbox, the chat list and the open conversation stay native in named
  slots, and every Messenger dialog opens as before. Native stays the default.
  Settings → Appearance → **Customise Messages in Builder** opens the page.
  [PR #1698 notes](../PRs/1698-claude-builder-messages-page--draw-the-messages-page-as-a-builder-page.md).
  **Claude (AI)**
- 2026-12-18: **Builder Thingtime: every settings category is a Builder
  page.** In Builder Thingtime (not the desktop app) each settings category
  (Account, Characters, Email, Profile, Things, Appearance, Notifications,
  Security, Password manager, Connections, Lopu, AI waterfalls, Admin) draws
  its own page from the Thingtime app, on the settings page and in the
  settings popup alike. The category tabs, section cards, titles, descriptions,
  summaries and the signed-out card are individually editable blocks; each
  section's controls stay native in named slots. Tab links, the popup's
  `?settings=` links, deep links such as `#lopu-credits` and `#secure-vault`,
  and Drawer layouts loading only once opened all work as before. One shared
  table (`Settings/settingsPageItems.ts`) now lists every category's items for
  both layouts. Native stays the default. Settings → Appearance → **Customise
  settings in Builder** opens the Appearance page. Builder block ids no longer
  end with a dash when a long name is cut short.
  [PR #1697 notes](../PRs/1697-claude-builder-settings-pages--draw-every-settings-category-as-a-builder-page.md).
  **Claude (AI)**
- 2026-12-18: **Builder Thingtime: the home feed is a Builder page.** In
  Builder Thingtime (not the desktop app) `/feed` draws the viewer's own "Feed
  page" from the Thingtime app, built from individually editable blocks: the
  eyebrow and title, the shared-feed-brain card with **Branch a copy** and
  **Dismiss**, the tag banner with **Clear**, the **My subspaces** chip, the
  empty message and **Load more**. The algorithm menu, filters, location and
  advanced panels, composer, memories and loading cards stay native in named
  slots, and every post is the unchanged native post card in its own slot.
  Pagination, infinite scroll, keyboard shortcuts, optimistic posts and view
  reporting work as before. Native stays the default. Settings → Appearance →
  **Customise feed in Builder** opens it, adding the page to an existing app
  copy. **Claude (AI)**
- 2026-12-18: **Builder Thingtime: the Things library is a Builder page.**
  In Builder Thingtime (not the desktop app) the main `/things` view draws the
  viewer's own "Things page" from the Thingtime app, built from individually
  editable blocks: the heading, Archived toggle, Import / Paste / Download
  pills, view and display pills, the kind pills (one repeated block), the
  clipboard pill, the selection bar, the Mail link, the loading and empty
  messages and Load more. The menus, search, sort and group, breadcrumbs,
  folder tree, pinned Things and the grid / list / columns views stay native
  and sit in named slots. Dialogs and context menus are unchanged. Native
  stays the default, and device views, the Builder library and the location
  picker stay native. Settings → Appearance → **Customise Things page in
  Builder** opens it, adding the page to an existing app copy. **Claude (AI)**
- 2026-12-18: **Builder Thingtime: one style on all devices, your copies
  stay yours, and your own data in the editor.** Settings → Appearance →
  Navigation style → **Same on all my devices** (off by default) saves the
  interface mode and Builder style in one private `settings-config` Thing
  (`surface: interface`), which every device with it on follows on load; off
  keeps this device's own choice. In the Builder, a saved copy of an app page
  now has **Reset to default**, and says **A newer built-in version of this
  page is available.** when the built-in page changed since the copy was made
  or last reset. Built-in updates never overwrite a copy.
  `api.webpages-suites-install` 1.8.0 adds `pages` (reset those pages and the
  Components they draw) and records each page's built-in revision in the app
  folder's `metadata.builtinRevisions`. **Show my data on the canvas** swaps
  the editor's example Thing page and profile for the last ones opened in
  this tab (memory only, nothing saved), and expanded page blocks now show
  that example data instead of raw `{shell.*}` bindings. **Claude (AI)**
- 2026-12-18: **Contrast theme.** A fifth built-in theme, Contrast, is
  Thingtime with a deeper pink (`#d6127a`) so white text on accent buttons and
  accent text on a wash read at 4.5:1 or better. The default pink and the
  default theme are unchanged. It comes from `BUILTIN_THEMES`, so Settings →
  Appearance, the Builder settings page and Commander all offer it.
  Device status text (paired, Always allow, Ask, the Locked icon) now mixes
  the theme's positive or warning colour half and half with ink, so it reads
  at 4.5:1 or better in light and dark themes. It used `--tt-success`, which no
  theme sets, and the raw warning yellow, which is 1.7:1 on white.
  The new `quietStatusText` and `quietStatusTint` recipes in
  `app/theme/quiet.ts` carry this, and the Chakra `Alert` theme uses them, so
  admin warnings (vault not configured, CI setup needed) are a status tint with
  ink text in Midnight instead of a pale orange sheet with white text.
- 2026-12-18: **The profile page is rebuilt from Builder blocks in Builder
  Thingtime.** With the interface switch on Builder (logo menu), `/profile`
  and `/profile/<username>` draw `schemas/thingtimeApp/profilePageComponent.ts`
  around the native banner, picture, bio, counts, activity, filters, composer
  and posts. Native stays the default and the desktop app keeps the native
  profile. Every state (signed out, not found, loading, a profile) and every
  control (Edit profile, Share, All settings, Log out, Resend, the theme chip,
  Advanced filters) matches the native page; the controls run the native
  handlers. Settings → Appearance → **Customise profile page in Builder**
  opens the viewer's own copy. The Thing page and the profile now share one
  host, `Shell/ShellPageHost.tsx`. Template CSS may now set
  `-webkit-background-clip` and `-webkit-text-fill-color` (gradient text);
  other vendor properties stay out. **Claude (AI)**
- 2026-12-18: **The Thing page is rebuilt from Builder blocks in Builder
  Thingtime.** With **Switch to Builder Thingtime** on, `/thing/<id>` draws a
  Builder Component (`schemas/thingtimeApp/thingPageComponent.ts`) for the
  header, summary card, Views card, preview and data sections, around the
  same native panels (Thing actions, metadata, storage, paths, files, post,
  preview, scheduled, comments). It matches the native page text for text at
  desktop and phone widths, in light and dark themes. Native Thingtime, the
  default, is unchanged. Settings → Appearance → **Customise Thing page in
  Builder** makes your own copy, shown with an example Thing while you edit.
  Templates gain `shell.thing.*`, the `thing.copy`, `thing.retry`,
  `thing.view.toggle` and `thing.go` commands, and fourteen `thing-*` slots.
  Native parts are portalled from outside the trusted page surface, so markup
  in a previewed Thing never runs shell commands. **Claude (AI)**

- 2026-12-18: **Builder drawer and logo menu icon fixes.** In Builder
  Thingtime the drawer's top-level labels sat 3 px right of the native ones
  (the row icon box was 16 px wide, native is 13 px); they now line up. The
  logo menu's Back, Forward and Share drew 🤷‍♂️ because `←`, `→` and `↗` were
  not known icons; `Icon` now draws them as they are, and a test fails if any
  menu or drawer icon would draw the unknown-icon shrug. Checked the drawer
  rebuild in production at 1280 and 360 px, light and Midnight.
  **Claude (AI)**
- 2026-12-18: **The drawer is rebuilt from Builder blocks in Builder
  Thingtime.** With **Switch to Builder Thingtime** on, the drawer panel and
  its desktop hover preview now draw a Builder Component
  (`schemas/thingtimeApp/drawerComponent.ts`) that matches the native drawer
  row for row: top items, More/Less, breadcrumb and Back, groups, second-level
  rows, your own items, the account row, the page-layout toggle and settings,
  including hold-and-drag reordering of all three lists. Native Thingtime, the
  default, is unchanged and both drawers share one menu model, so order,
  folded groups and settings carry across. Settings → Appearance → **Customise
  drawer in Builder** makes your own copy, where every element is its own
  block. Templates gain `shell.drawer.*`, eight drawer commands, the `icon`
  and drawer slots, `ttReorder` (drag to reorder any keyed list) and `$ui`
  actions on links that still open in a new tab (template schema 1.11.0). The
  desktop app keeps the native drawer. Also fixed: the Actions row showed 🤷‍♂️
  instead of ⚡️ in the native drawer. Details: [PR 1671 note](../PRs/1671-claude-shell-drawer-builder--drawer-rebuilt-from-builder-blocks-behind-the-interface-switch.md).
  **Claude (AI)**
- 2026-12-17: **Switch between native and Builder Thingtime from the logo
  menu.** The navigation logo's menu now ends its Thingtime section with
  **Switch to Builder Thingtime** / **Switch to native Thingtime**, and a
  **Navigation** section lists every style (Classic, Halo, Command, Orbit)
  with a tick on the one in use. Native, with the Classic bar, stays the
  default; the choice is saved with your other appearance settings and is the
  same one Settings → Appearance → Navigation style shows. Switching back to
  Builder restores the style you last used. Also in this change: the logo
  menu offers **Edit** on a page that shows one Thing whenever that Thing's
  own menu does; the phone navbar shows one brand mark (the logo, with Home in
  its menu) instead of the logo and a 🦄; and the Builder navigation styles
  gained the classic bar's unread count and spoken label, a Lopu busy mark,
  the drawer hover preview, ArrowDown on the page menu, layouts for 400 and
  340 px screens, and reserved space on a cold load so nothing shifts.
  Templates can read `shell.notifications.badge`, `shell.notifications.label`,
  `shell.lopu.busy`, `shell.pageMenu.open` and
  `shell.preferences.interfaceMode` (template schema 1.10.0). Details:
  [PR 1667 note](../PRs/1667-claude-shell-nav-default-logo-edit--logo-menu-switch-between-native-and-builder-thingtime-pick-any-navigation.md).
  **Claude (AI)**
- 2026-12-17: **Your navigation logo shows in every navigation style.** Halo,
  Command and Orbit drew a fixed four-square mark; they now draw the logo you
  saved in Settings → Appearance → Navigation logo, as the classic bar does. In
  the Builder the logo is an ordinary element with
  `data-user-shell-slot="logo"`: move it, restyle it, delete it, or remove the
  attribute to show your own children instead. Those children are also what
  shows while you edit the element and outside the app. A page cannot read the
  logo. Template schema **1.9.0** documents the attribute. Map:
  [ui-shell-menus-and-design-system](../docs/feature-map/ui-shell-menus-and-design-system.md).
  **Claude (AI)**
- 2026-12-17: **Thingtime has a Builder app, and the navigation bar can be a
  Builder page.** Install the **Thingtime** app (Builder → Demo library → Apps, or
  `/p/thingtime`) to get three navigation styles built from ordinary blocks:
  **Halo** (floating bar with a rainbow rim), **Command** (dark bar with a
  centred prompt) and **Orbit** (page bar on top, thumb dock on a phone).
  **Settings → Appearance → Navigation style** switches between Classic and
  the three; **Customise in Builder** opens your own copy, where **Expand into
  editable blocks** turns the bar into individual elements. Saving it changes
  your live navigation. The app also has a **Settings** Component (theme,
  navigation style, drawer side, links to every settings tab). Each bar does
  what the classic one does: drawer, back, forward, refresh, home, search,
  Lopu, notifications, page menu, the page-edit toggles and your profile or
  Log in. The desktop app keeps the classic bar for now.
  - **Builder controls can run the app shell.** `ttAction: "$ui"` takes a new
    `command` step (`drawer.toggle`, `history.back`, `history.forward`,
    `page.reload`, `home.open`, `search.open`, `lopu.toggle`,
    `notifications.toggle`, `page-menu.toggle`, `edit.toggle`, `editor.toggle`
    and `preference.set`), and templates can read a `shell` scope (place,
    section, drawer, Lopu, notifications, account, preferences). Changing a
    preference only works from your own pages and Thingtime app pages. The
    template schema is 1.8.0; see `/docs/builder/app-shell`.
  - **The Builder palette adds plain HTML elements.** Div, Section, Header,
    Nav, Footer, Heading, Paragraph, Span, Link, List, Image, Button, Input and
    Label sit beside Column, Row and Grid, which are now a `div` with the
    layout in its CSS. The inspector edits the tag and attributes such as
    `href`, `target`, `rel` and `aria-label`. Pages saved with the older
    container blocks render and save unchanged.
  - **"Edit reusable program" left the live page.** The Web Platform program
    editor now appears only in the Builder inspector, for the selected
    Component. Visitors to a live page can no longer edit a program there.
  - **Installing an app suite creates a Builder app.** The install keeps one
    private app folder per suite, puts the parts it creates inside, and sets
    the entry page. Parts you filed elsewhere stay where they are
    (`api.webpages-suites-install` 1.7.0, new `appId` in the response). App
    parts no longer carry "demo" in their names.
  - **Smaller Builder fixes.** The Blocks list names a Component block by the
    Component's name instead of its id, and app pages can follow the viewer's
    theme background (`SuiteAppDef.background`).
  See `docs/feature-map/ui-shell-menus-and-design-system.md` → Thingtime
  Builder app and Builder navigation, and
  `PRs/1662-claude-thingtime-builder-app--thingtime-builder-app-builder-navigation-and-plain-html-element-presets.md`.
  **Claude (AI)**
- 2026-12-16: **The navbar has a Thingtime logo with a page menu.** The
  four-square logo sits at the far right of the navigation bar as an SVG that
  follows your theme's accent colour. Click it for a menu of actions for the
  page you are on: the Builder editor offers the live page, your own live page
  offers Edit in Builder, a Thing offers its editor, and every page offers copy
  link, the page-layout Builder, refresh, search and settings. **Settings →
  Appearance → Navigation logo** recolours each square, and **Edit in the
  Builder** opens the logo's SVG and squares as ordinary Builder blocks for any
  attribute or style. The logo is saved to your account as a private settings
  document and painted from a local cache, so page loads make no extra request.
  Pages can add their own menu actions with `useNavPageActions`. —
  **Claude (AI)**
- 2026-12-15: Importing a Builder app keeps it launchable. `POST /api/v1/things/import` now points an imported app folder's `metadata.entryPointThingId` at the imported copy of its entry page instead of the source ID, which the importer cannot read (`api.things-import` 1.15.1).
- 2026-12-14: Quiet surfaces, all themes. A browser audit of every route in the Thingtime, Fable, Prism and Midnight themes led to darker `--tt-muted` and `--tt-faint` tokens (muted at least 4.5:1 on a card and 4:1 on the wash, faint at least 3.5:1 on the wash, pinned in `quiet.test.ts`), borderless Chakra menus and popovers, 36px wash search fields on Things, Builder, Search, Components and Schemas, a borderless long text editor, and the last tall buttons, bordered cards and hard-coded radii on docs, admin, settings, branding, history and Messenger. See `docs/design/QUIET_SURFACES.md`.
- 2026-12-15: **Only `main` replaces the stable Mac app; everything else
  installs as a separate app.** `install:local`, the in-app updater and
  Thingtime Recovery now refuse any build that is not a clean build of freshly
  fetched `origin/main` or a notarized main release. Each refusal names the
  branch and commit. **Install as separate app** (`install:local --separate`,
  Settings → Desktop, Recovery) installs branch, PR and local builds as
  `Thingtime (<name>).app` with their own bundle identifier, data, ports and
  no system-wide helpers. The desktop versions panel uses Quiet surfaces.
  See `electron/README.md` (Stable app: main only; Separate apps). — Claude (AI)
- 2026-12-14: Quiet surfaces polish. Buttons and page controls are one size (32px tall, 12px horizontal padding; fields 36px), the control radius is 8px (`--tt-radius-sm`) and the row wash 6px, and the remaining borders on cards, chips, panels and selected states became the shared shadow edge or a tint. Text on a wash now uses `--tt-text` or `--tt-ink` (placeholders included), tick boxes and radios have a visible edge, and one-of-many switches use the new `QUIET.segmented`/`segment`/`segmentOn` recipes. `docs/design/QUIET_SURFACES.md`, the design-system gallery and `AI_ALL.md` describe the rules.
- 2026-12-13: **Quiet surfaces is the one design system for the web app.**
  The Chakra theme renders `outline` buttons as a borderless wash, `solid` as
  the ink primary and `ghost` as plain, with borderless wash fields, pill
  badges and a 2px accent focus outline; native `<details>` shows one trailing
  chevron; `SettingsSection` is a hairline disclosure row; and each product
  area moved off local bordered cards, controls and caret glyphs onto the
  `QUIET` recipes (`~/theme/quiet`) and `~/components/Quiet`. Control radius is
  `--tt-radius-sm` (9px). The `--tt-shadow-*` frame tokens carry a 1px edge so
  borderless menus and sheets keep a boundary on dark themes. Rules and
  examples: `docs/design/QUIET_SURFACES.md`, `/docs/design-system` (Quiet
  surfaces, Disclosure rows, Button weights, List rows) and the "Quiet
  surfaces" section of `AI_ALL.md`. Details:
  `PRs/1642-codex-quiet-surfaces-rollout--quiet-surfaces-apply-the-design-system-across-the-web-app.md`. Claude (AI)

- 2026-12-13: **Event-driven due work; storage heals itself.** Reminders,
  scheduled Lopu messages, recording jobs, handoffs, storage repair and
  required migrations are now due-work kinds. They run when due, never on a
  polling cron:
  - after the response of the request that created the work;
  - on any later request that finds the shared wake hint overdue (one
    settings read per instance per minute);
  - at one exact Cloudflare Durable Object alarm (`cloudflare/scheduler`, an
    owner deploy step);
  - in an hourly backup sweep.

  Changes:
  - Storage repair no longer hides in the notification job, so it runs even
    with `scheduled.recordings-run` off.
  - A provider failure can no longer starve storage repair or reminders.
  - A recovery job whose lease expired reports `recovering`
    (`api.health-nitro` 1.4.0) instead of `migration-required`.
  - A health read that finds `migration-required` starts #1601's opt-in
    remediation itself, at most once per instance per 15 minutes.
  - New `api.automation-due-work` 1.1.0.
  - `api.lopu-recordings-run` 1.9.0 delegates to one sweep.
  - **Push retries:** registrations Apple asked to retry, or whose answer was
    lost in transit, are retried after 1, 5, 30 and 120 minutes. Each
    notification gets one protected `notification-delivery` row. A retry is
    skipped once the notification is read or the push muted.
  - **Email outbox:** a throttling or server refusal of non-sensitive mail is
    resent on the same schedule. A send with no answer is never resent, and a
    send interrupted before the provider answered is closed as `failed` with
    `interrupted: true`.
  - **Scheduled jobs:** the daily and weekly jobs run at their saved hour
    through the scheduler alarm. They share the day claim with the signed
    GitHub dispatch, which the controller PR retires once production's
    scheduler is configured.
  - **Migration refusals:** each now carries a remedy
    (`api.admin-migrations-remediate` 1.1.0). A record that needs an operator
    reports `needs-repair` instead of `busy`, and automatic runs back off
    from 1 to 24 hours.
  - `api.lopu-reminders` 1.2.1 runs at the due time.
  - Stale "checked every five minutes" copy is corrected.

  See `NOTES/scheduled-work-and-storage-readiness-2026-12-13.md`,
  `PLAN/event-driven-due-work.md` and [PR 1636](../PRs/1636-claude-cool-johnson-oojc6n-run-deferred-work-on-events-instead-of-polling-crons.md).
- 2026-12-13: **Builder React-parity primitives.** Components can name child
  templates (`ttTemplates` on the root element, `ttUse` with props, slots and
  children, `ttSlot` with render-slot `bind`), derive memoised values
  (`ttExpr`, `ttLet`, `ttIf.expr`), run `$ui` steps from `tt-effect` (mount,
  change, interval, visible/hidden, keyboard shortcuts; never an Action),
  drive elements with `$ui` `blur`/`media`/`dialog`/`download`, remember
  page state with `persist` (`persistScope: "suite"` for app-level state;
  the URL wins, sign-out clears) and use `tt-style` `minWidth`, container
  queries, `colorScheme`, `reducedMotion` and scoped `keyframes`. One `$ui`
  page dispatcher (`pageUi.ts`) now serves live Components and Builder
  blocks. `api.webpages-resolve` 1.23.0, `api.things` 1.74.0,
  `api.things-update` 1.34.0. Docs: six new `/docs/builder/<section>`
  pages (also as Markdown and in `/llms.txt`), `/docs/template-schema.json`
  1.2.0, API notes, Lopu and MCP hints, `docs/builder-react-parity.md`. See
  [the PR note](../PRs/1628-claude-thingtime-builder-runtime-fixes-a539f0--builder-react-parity-primitives-child-templates-expressions-effects-element-controls-remembered-state.md).
  **Claude (AI)**
- 2026-12-12: **One MCP sign-in now includes agent access, and connections are
  named after their app.** The Thingtime consent page ticks Private agent
  reporting next to Read/write all Things, opens Advanced connection settings,
  and shows every capability full access includes as ticked and locked;
  Connect regenerates the token if the rules changed, so nothing else needs
  clicking. Tokens are named `Thingtime MCP · <app> · @<username>`: Claude
  Code, Claude desktop, Claude, Codex and ChatGPT are identified from a pinned
  client ID or exact callback, other apps from their registered `client_name`
  (unverified, never shown as a verified app). OAuth error text no longer says
  "ChatGPT" to every app. `api.chatgpt-oauth-authorize` 1.5.0,
  `api.chatgpt-oauth-register` 1.3.0, `chatgpt.oauth` 1.14.0. — **Claude (AI)**
- 2026-12-12: **Sign-in aliases can be renamed.** Settings → Security →
  Sign-in aliases has a Rename button on each alias: `lopu-dev` becomes
  `lopu-staging` in place, keeping its passkey-name choice, and the old name
  stops signing in right away. `POST /api/v1/auth/sign-in-aliases`
  `{ operation: 'rename', id, alias }`, `api.auth-sign-in-aliases` 1.1.0 (the
  client asks for 1.1 only to rename). **Claude (AI)**
- 2026-12-12: The Chrome password workspace reconnects to an existing
  Thingtime session, ranks saved accounts by completed autofills, and offers
  an account-aware suggestion on password fields. Entries saved for Google’s
  home page can fill on the official Google Accounts sign-in origin. **Codex (AI)**

- 2026-12-12: **Sign-in aliases, and passkeys that say which environment
  they belong to.** Settings → Security → Sign-in aliases adds private extra
  sign-in names such as `lopu-dev` that sign in with the normal password, so a
  password manager can keep one clearly named entry per Thingtime environment
  (`/api/v1/auth/sign-in-aliases`, `api.auth-sign-in-aliases` 1.0.0). A hyphen
  starts the alias, so new usernames, invite usernames and Character handles
  can no longer contain `-`; existing hyphenated accounts keep signing in.
  New passkeys are saved under the chosen alias (e.g. `lopu-dev`, "Lopu
  (dev)"), and supporting browsers rename this account's existing passkeys
  through the WebAuthn Signal API. Picking another environment's passkey (all
  `*.thingtime.com` environments share one passkey domain but keep separate
  accounts) now says which environment you're on instead of a generic
  failure. Test fixtures that registered hyphenated usernames now use
  underscores. See
  [the PR note](../PRs/1617-claude-charming-mccarthy-d2cx4q--sign-in-aliases-and-passkeys-that-name-their-environment.md).
  **Claude (AI)**
- 2026-12-12: **Claude can sign in to the Thingtime MCP.** The OAuth server
  refused every Claude client: the desktop app's Dynamic Client Registration of
  `claude://claude.ai/mcp-auth-callback/sdk` got `invalid_redirect_uri`, and
  Claude Code's pinned CIMD client got `Unknown OAuth client`, so the
  `thingtime` server stayed on **Reconnect**. Registration now accepts the exact
  Claude desktop and hosted-connector callbacks, and authorization accepts the
  Claude Code CIMD with a loopback `/callback`. `api.chatgpt-oauth-authorize`
  1.4.0, `api.chatgpt-oauth-register` 1.2.0, `chatgpt.oauth` 1.13.0. Regression
  tests in `pluginCore.test.ts` and `plugin.test.ts`; checklist in
  `TESTING.md`. **Claude (AI)**
- 2026-12-12: **Builder lists behave like keyed React lists, and every Builder
  doc is readable without JavaScript.** `ttEach` rows are keyed (`keyField`,
  default `id`) and memoised: a filter, sort or unrelated page-state change no
  longer redraws unchanged cards, and React moves card DOM instead of rewriting
  it. List windows (`max`/`maxArg`, `offset`/`offsetArg`/`pageArg`,
  `before`/`after` with `{list.page}`, `{list.totalPages}`, `{list.hasMore}`…)
  replace copying a card per page into `ttMap` branches; `virtualize` mounts
  only nearby rows. Every page-state change (selects, checkboxes, profile,
  pager and Clear buttons, `tt-change queryKey`) runs as a React transition.
  In-page `#id` links scroll without navigating, `/p/<page>#id` lands on load,
  `$ui` gains `scroll`, `focus`, `batch` and `toast`, `data-tt-reveal` works on
  template nodes and component blocks, `item: "{itemKey}"` gives each card its
  own state, `op: "query"` gains `merge` and `replace`, and a block that throws
  shows an inline retry instead of blanking the page. On a synthetic 69-card,
  ~1,370-photo page at 360px and 4× CPU slowdown, tap-to-next-paint fell from
  200–530 ms to 15–36 ms (PR #1611). Agent docs: `/llms.txt`, `/llms-full.txt`,
  `/docs/builder.md`, `/docs/builder/<section>.md`, `/docs/template-schema.json`;
  `/docs/builder` HTML carries its text for non-JS clients. `api.things`
  1.73.0, `api.things-update` 1.33.0, `api.webpages-resolve` 1.22.0. Guides:
  [lists, scrolling and state](../docs/builder-lists-and-scrolling.md),
  [React parity roadmap](../docs/builder-react-parity.md). See
  [the PR note](../PRs/1611-claude-builder-keyed-lists-scroll-transitions--builder-lists-behave-like-keyed-react-lists-scroll-to-element-transitions-and-agent-readable-docs.md).
  **Claude (AI)**

- 2026-12-11: **Builder pages stay snappy while you type.** A component now
  redraws only when a page-state key its template reads changes, and `$ui`
  text fields show each keystroke at once while the redraw runs as a React
  transition. Clear and saved values still win. On a 64-listing, 1,274-photo
  synthetic page at 4× CPU slowdown, a keystroke went from 208 ms to 58 ms.
  New canonical guide [fast Builder pages](../docs/builder-performance.md),
  linked from `/docs/builder/fast-pages`, Lopu, the MCP instructions, the
  Builder endpoint docs, `AI_ALL.md`, `FUNDAMENTALS.md` and `TESTING.md`. See
  [the PR note](../PRs/1610-claude-van-tracker-typing-lag--keep-builder-pages-snappy-redraw-only-for-read-page-state-keys-instant-typing-and-fast-pages-docs-everywhere.md).
  **Claude (AI)**
- 2026-12-08: **Exports, imports, drafts, version history and formats have no
  size limits either.** Builds on the tier feature limits below (now 99
  settings). Export and import were capped at 1,000 Things, 2,000 files and
  512 MB; post drafts at 512 KB and 4,096 files; each page version at 2,048
  component links; keys, argument names, block ids, routes and schema fields at
  40–128 characters. Each is now a tier setting (unlimited on every tier) or
  removed; formats keep their character patterns. Archives stream through Blobs
  and switch to ZIP64 past 4 GB or 65,535 entries. A version stores each
  component link as its own record, so a page with 20,000 components keeps them
  all, and more than 128 changed components no longer fail the save. List rows
  no longer give their DOM back far from the screen: every row mounts through a
  frame-budgeted queue, so find-in-page and print see the whole page. Limits
  that remain are the platform's and say so: MongoDB's 16 MB per document,
  Vercel's 4.5 MB request and 300-second function and its 14 KB URL. See
  [the settings](../docs/tier-feature-limits.md) and
  [the PR note](../PRs/1609-claude-optimistic-turing-4uckse--make-exports-drafts-version-history-and-formats-unlimited-and-keep-every-list-row-on-the-page.md).
  **Claude (AI)**
- 2026-12-08: **Components, pages and Actions have no size limits.** Every
  Builder and Builder-API limit (92 of them) is now a subscription-tier setting
  in `subscriptions/featureLimits.ts`, every tier is `null` (unlimited), and
  unlimited skips the check. Long and nested lists draw as they come near the
  screen. `$ui` controls with `scope: "page"` share state between components, so
  `where`, `search` and `sort` filter a list at once without an Apply button.
  New `tt-carousel` and image `preload`. Fixes content silently cut after 600
  elements and shared photos that visitors could not open. Admin → Tiers and
  account subscriptions gain Feature limits. See
  [the settings](../docs/tier-feature-limits.md) and
  [the PR note](../PRs/1608-claude-tier-feature-limits--make-every-builder-limit-a-tier-setting-unlimited-on-every-tier.md).
  **Claude (AI)**
- 2026-12-06: **Required storage migrations now run automatically.** A
  single unstamped `passkey-app-link` row, written by a passkey login, made
  production storage `migration-required` and failed every PR's release gate.
  Nothing ran the migration until an administrator noticed. Passkey
  credentials and app links now carry the server-owned `storageClass:
  'control'` stamp. New `api.admin-migrations-remediate` 1.0.0 runs only
  non-destructive, opted-in (`autoRemediate`) migrations named by a readiness
  check, then re-reads it. The protected storage monitor calls it with the
  scheduled-job HMAC whenever it observes `migration-required`. See
  `docs/storage-recovery.md`.

- 2026-12-06: Connections OAuth can return from the system browser to Thingtime
  on desktop, iOS and Android. The initiating app completes the link using its
  original session and refreshes Connections. The shared callback remains
  registered at the same provider URL.

- 2026-12-06: **Post comments are open by default.** Every post in the feed,
  profiles, subspaces, search, Explore and Connections shows its latest
  comments and the comment box without tapping 💬 (which still hides and
  reopens one post). Settings → Things → Comments adds "Open comments by
  default" (on) and "Comments shown at first" (1/2/3/5/10, default 5), stored
  per browser in `Feed/commentPreferences.ts` so the first paint is final. An
  open box resumes synced drafts and sends the feed `expand` signal only on
  intent (💬, focus, full composer, reveal), so a feed of open cards makes no
  per-post `/api/v1/drafts` lookups. **Claude (AI)**

- 2026-12-06: **Grok and Gemini join the Connections library.** The AI accounts
  section now saves any number of Grok (xAI API key) and Gemini (AI Studio key)
  accounts beside Claude, through one provider-configurable Secure Vault
  implementation (`aiVaultAccounts.ts`) that replaces the Claude-only one. Each
  provider is its own collapsed group with a count summary, and all groups share
  one vault read. Named auth connections add **Gemini API** grants on the shared
  Google client with selectable `generative-language.retriever` /
  `cloud-platform` scopes and a read-only model list (`api.connections-named`
  1.3.0). xAI has no public third-party OAuth, so Grok uses API keys. See the
  README “AI accounts in Connections” section.

- 2026-12-06: **Connections now holds ChatGPT, Claude, Google and YouTube
  accounts.** Named auth connections add the ChatGPT account identity provider
  (approved Sign in with ChatGPT client, verified ID token, profile/email
  choices) and YouTube grants with selectable scopes plus channel,
  subscription and playlist reads (`api.connections-named` 1.2.0). A new
  collapsed **AI accounts** section saves any number of Claude Code and Claude
  API accounts in the Secure Vault and reuses ChatGPT plan sign-in. See the
  README “AI accounts in Connections” section.

- 2026-12-05: **Agents can use Thingtime with plain GET links, and ask you
  for access with a notification.** Every documented `/api/v1/<endpoint>`
  now also answers `GET /api/v1/<endpoint>-get?payload=<JSON>` with
  `payload.token` (a token with GET links on), `payload.method`,
  `payload.body` and `payload.query` (`api.get-layer` 1.0.0). Cookies are
  never used there, and sign-in, password, vault and other raw-credential
  families are refused. An agent can ask for a token with
  `/api/v1/user-request-token-get?payload={"user":"<username>"}`. You get a
  "please click here to approve or deny request" notification on every
  device, which opens an approval popup on the new `/agent-requests` page.
  The popup offers four rules (create new data, read and write everything,
  read and write only new data, selected things) or an existing token. The
  agent collects the token from its status link. Tokens can now be limited
  to reading only the things they created or were given (`sandboxReads`,
  `api.tokens` 1.2.0). Notifications are 1.10.0. See
  [agent GET requests](../docs/agent-get-requests.md) and the
  [PR note](../PRs/1598-claude-cool-johnson-oojc6n--add-get-api-layer-and-notification-approved-agent-token-requests.md).

- 2026-12-04: **Lopu replies no longer get lost or look stuck.** The reply
  stream opens with an `accepted` event the moment your message is saved
  (`api.lopu-chats-reply` 1.27.0), so a new chat is bound, your message kept
  and the composer released even while a high-effort model thinks for minutes
  or the reply is stopped before it starts. Previously that only happened on
  the model's first token, leaving new chats unbound, an empty Lopu bubble
  with a dead Retry / Continue in the new-chat view, and background task polls
  saying "Nothing yet". Recovered tasks that never named a chat are skipped.
  Claude replies get a larger output budget (64k on Console keys, 32k through
  Claude Code; thinking had been exhausting 16k before any text, ending as
  "could not complete this reply") and Console models that think by default
  stream a thinking summary; the waiting bubble reads Sending… until the
  message is saved. Background
  tasks also flush already-received output on their heartbeat. **Claude (AI)**
- 2026-12-02: **Who viewed your post, and private views.** Clicking the 👁
  count on your own post opens "Who viewed this 👀": each signed-in viewer
  and how many times they viewed it (Recent / Most views, paged), plus one
  total for anonymous viewers. Only the author can read it
  (`GET /api/v1/things/views`, `api.things-views` 1.1.0). Settings → Profile →
  Privacy gains **Private views** (off by default): report views
  anonymously, or not at all (`api.users-profile` 1.3.0, `api.auth-me`
  1.5.0). Choosing anonymous/don't-report also anonymises the views you
  already reported, using a new partial `postViews { userId }` index. Also
  fixes a duplicate-key retry that re-applied a whole view batch and so
  double-counted its successful rows. Real-API acceptance:
  `scripts/post-viewers-acceptance.mjs`. **Claude (AI)**
- 2026-12-02: Link previews in every Editor.js field. A new `linkPreview`
  block shows a rich card for any link (title, description, image, site,
  favicon) and a click-to-play player for YouTube (incl. Shorts), Vimeo,
  Dailymotion, Loom, Twitch, Streamable, TikTok, Instagram, X, Spotify,
  SoundCloud and Facebook videos. Typing or pasting a link into a post,
  comment, Builder text or rich-text field adds the preview automatically
  (once per link; deleting it is respected). Read views linkify bare URLs, add
  players for video links already written in older posts, and upgrade legacy
  `embed` blocks (fixing their `&amp;` links). Metadata comes from the new
  guarded `POST /api/v1/links/preview` (`api.links-preview` 1.0.0: public DNS
  only with a pinned socket, re-validated redirects, no credentials, head-only
  bounded reads, per-user fail-closed rate limit). Player URLs are always
  rebuilt from the link; CSP `frame-src` now lists exactly those player
  origins (`app/utils/linkPreview/embedOrigins.mjs`). Settings → Appearance →
  Link previews controls auto-add and inline players per browser. The Builder
  Rich editor modal now always edits a document, like the inline editor.
  **Claude (AI)**
- 2026-11-27: **API endpoints can run on Cloudflare too, from the same code.**
  - **Marking an endpoint:** add `cloudflare: { featureVersion, methods }` to its
    `apiDocs.ts` entry. Its docs gain a "Cloudflare deployment" note, and
    `cloudflare/api` (generated route list) serves it through the shared request
    pipeline `app/api/utils/http/routeExecution.ts`, which Nitro's dispatcher now
    calls too.
  - **MongoDB state:** moved behind `mongodb/runtimeState.ts`. Node keeps one
    process-wide state. Cloudflare runs requests in a fixed pool of Durable
    Object shards, each with its own client pool, so connections stay bounded by
    the shard count.
  - **Connection tracker:** its runtime id is now created on first use, because
    Workers refuse randomness at import.
  - **Routing and fallback:** the router sends a `worker` group's endpoints to
    Cloudflare only if the API Worker's manifest lists them, and replays a
    refused or failed GET on Vercel. Vercel-only deployments are unchanged.
  - **Endpoints:** `GET /api/v1/automation/switches` is served on Cloudflare.
    `auth/me`, `auth/account-hints` and `marketing/publications` are marked, but
    go to Vercel until the Worker has the JWT keys. The Cloudflare build reports
    each endpoint's own version.
  - **Safety:** the Worker runs with `NODE_ENV=production` and serves a route
    only if it never reads a session (`sessionFree`) or the JWT keys are set.
    Outside production mode the shared auth code would accept a public
    development secret.
  - **`discussionCursor`:** its development key is now created on first use, for
    the same reason as the tracker.

- 2026-11-27: **A Cloudflare router Worker sits in front of a test path on
  thingtime.com.** `cloudflare/router` sends each route group to Vercel or a
  future Cloudflare API Worker, chosen in a KV route table that
  `scripts/routes.mjs` switches in about 90 s with no deploy. Any router error
  passes the request straight through to Vercel. It is deployed to the
  thingtime.com Cloudflare account (Workers Paid) on `thingtime.com/__cf/*`
  only, so live traffic is unchanged. `/__cf/via/<path>` routes a real path
  through it. Phase 1 of `PLAN/cloudflare-workers-migration.md`.

- 2026-11-27: **The health check and `auth/me` stop doing heavy work on every
  call.** `health/nitro`'s storage readiness scans the whole `things`
  collection (~2.8 s) and was cached for 30 s, while the storage monitor calls it
  about 180 times a day. A `ready` result is now kept for 15 minutes; other
  states are still re-checked after 30 s. `auth/me` opened a MongoDB transaction
  on every call to make sure the hidden Debug folder exists. It now reads first
  and opens a transaction only to create the folder.

- 2026-11-27: **A database call no longer keeps a 2 GB server billed for a
  minute.** `attachDatabasePool` holds the Fluid instance open for the MongoDB
  pool's idle timeout + 100 ms after every connection checkout, and the home
  pool's timeout was 60 s. Any traffic more often than once a minute kept a 2 GB
  instance billed all day: 59.9 GB-hr on 26 Nov from ~9K invocations. Now 5 s
  (`HOME_POOL_MAX_IDLE_MS`), as Vercel's pooling guide suggests. Timing showed
  the API itself is fast: `teapot` 60–180 ms, a single settings read 60–360 ms
  even after 90 s idle. See
  [`PLAN/vercel-memory-and-ci-webhooks.md`](../PLAN/vercel-memory-and-ci-webhooks.md).

- 2026-11-26: **GitHub CI detail webhooks are skipped before any database
  work.** Job updates, workflow runs, deployments and PR label changes were about
  99% of ~42,000 GitHub deliveries a day, each holding a 2 GB function for
  0.7–2 s. They now return 200 `accepted:false` unless the new Admin →
  Automation switch **Live CI job, run and deployment updates**
  (`ci.webhookDetail`, off by default) is on; PR state changes, pushes, branch
  create/delete and Feature Stack runs are still recorded, and Reconcile on
  the CI dashboard reads current state from GitHub. `api.github-ci-webhook`
  1.1.0. Vercel Fluid functions cannot be smaller than 2 GB (a test deployment
  asking for 1024 and 512 MB still got the same ~2.2 GB instance), so cutting
  the seconds requests stay in flight is the memory lever. Plan:
  [`PLAN/vercel-memory-and-ci-webhooks.md`](../PLAN/vercel-memory-and-ci-webhooks.md).

- 2026-11-26: **The capabilities manifest is now kept at Vercel's edge, so
  the environment gateway's ownership check no longer costs a function call.**
  Before most API calls the server confirms it still owns the database by
  fetching `/.well-known/thingtime-capabilities.json` from its own alias, and
  trusts the answer for five seconds. Under light traffic that was nearly one
  extra invocation per API call (about 630 an hour on 26 November). The
  manifest now carries `Vercel-CDN-Cache-Control: max-age=3600`; Vercel keys
  that cache per deployment, so an alias move still returns the new owner at
  once, and browsers and Cloudflare still see `private, no-store`. Only an
  exact-host HTTPS GET is stored (forged forwarded host/scheme refused), and a
  storable conditional GET returns the full body so the edge can keep it.
  Client capability checks get the same saving. `api.environment-gateway`
  1.3.1. See `docs/environment-api-gateway.md`.
- 2026-11-25: **Automation switches — every automatic, repeating or scheduled
  feature now has an administrator on/off switch, and all of them start off.**
  Admin → Automation lists 25 switches (browser polling by feature, desktop
  folder sync, the Mac Thingtime Node, iPhone notification refresh, location
  history and diagnostics retries, Watch pairing checks, and each of the nine
  server scheduled jobs), each in its own collapsed section with the checkbox in
  its heading, plus "Turn everything off". State lives in the
  `automation-switches` settings singleton; `GET /api/v1/automation/switches`
  (public, CDN-cached five minutes) and `GET|POST /api/v1/admin/automation-switches`
  (`api.automation-switches` / `api.admin-automation-switches` 1.0.0). Browsers
  gate the shared activity manager and background-refresh hub on it (a view
  still loads once; nothing repeats or refreshes on return while off), scheduled
  jobs check their switch before the daily claim, and the native apps read the
  same endpoint at start, on return to the app and on Mac wake. Unknown,
  missing or unreadable switches count as off. Local-only timers (clocks,
  codes, local battery and node status) are not switched. **Claude (AI)**
- 2026-11-25: Stop two more automatic checks. The iOS app no longer polls
  notifications every 30 seconds; it refreshes when the web view loads, when a
  push arrives and when the user returns to the app. The footer's service
  status rows (Nitro, frontend, MongoDB, Vercel) probe their health endpoints
  only once the footer scrolls into view, instead of on every page load.
  **Claude (AI)**

- 2026-11-25: Cut automatic server traffic. Browsers now get the page shell
  straight from the CDN, and only link unfurlers and crawlers reach the social
  metadata function, which served about 45K page loads a day. Network polling
  pauses completely in hidden windows and after two minutes without
  interaction, then refreshes on the user's next interaction; on-screen clocks
  and codes keep running. Lopu checks background tasks every few seconds only
  while one is running, otherwise at most once a minute. See
  `NOTES/vercel-cost-reduction-2026-11-25.md`. **Claude (AI)**

- 2026-11-21: Added admin controls for scheduled jobs and Vercel deployment profiles. Eight jobs default to daily and the Sunday summary keeps its weekly cadence. A parallel profile can serve a test alias through the preview gateway without project environment variables. — Codex (AI)

- 2026-11-16: Fix Builder saves after clearing optional fields: local history
  omits undefined object properties, empty text/HTML blocks remain saveable,
  and text is no longer truncated at 2,000 characters. Preserve strict wire
  validation, access checks and safe rendering. **Codex (AI)**

- 2026-11-15: Bundle a macOS Sharing extension and scoped desktop handoff to the
  existing iOS share composer, with durable pending shares, account/endpoint
  fencing, native window dismissal and signed-package verification. Preserve
  literal incoming text and line breaks in the Post editor without changing
  normal Markdown editing. Route home-data-plane media uploads through the
  existing native transport while preserving custom data plane destinations.
  See [macOS sharing](../docs/macos-sharing.md). **Codex (AI)**

- 2026-11-15: Restore Opus 5.5 reasoning controls and preselect the saved AI
  waterfall matching its current context. Add optional Character usernames and
  private scheduled-run reporting with administrator audience controls and
  delivery readback. See [PR 1533](../PRs/1533-ai-waterfall-catalogue-platform-logs.md). **Codex (AI)**

- 2026-11-15: Check the current session in the background while its error screen
  is shown, then reload the same full URL after a valid session response.
  Preserve manual recovery, reject redirects/HTML/health-only responses and
  slow repeated reloads across bootstrap failures. **Codex (AI)**

- 2026-11-15: Repair iOS Photos share fallback and blank-composer recovery;
  retain Live Photo image/motion pairing for hold-to-play, show native video
  posters and recover stalled image previews. — Codex (AI)

- 2026-11-13: Save private Messenger message/request notifications in canonical
  bell/history with Character attribution, content-free previews, muted-history
  handling, retry deduplication and bounded post-commit delivery. **Codex (AI)**

- 2026-11-14: Forward explicit incumbent and original-artifact inputs to the protected preview controller for safe runtime credential refreshes.

- 2026-11-14: Initialize the PDF worker on the executed loading path so production tree shaking retains it. Build verification and a real-worker browser regression now cover emitted Vite chunks under production CSP. **Codex (AI)**

- 2026-11-14: Integrate private diagnostics with current production relational ACLs and gateway lifecycle/cache fixes; publish combined Things 1.68.0 above the production ACL/PDF contracts. **Codex (AI)**
- 2026-11-14: Integrate relational ACL changes with the media/PDF viewer; publish Things 1.67.0 for PDF blocks above the ACL contract and verify desktop/mobile rendering and compiled discovery. See [PR 1496](../PRs/1496-file-media-pdf-viewer-render-synced-file-media-and-open-pdfs.md). **Codex (AI)**
- 2026-11-14: Classify exact URL-bound Vercel SSO challenges in frontend and
  remote service health as authentication required, including custom preview
  aliases, without following redirects or forwarding credentials. **Codex (AI)**


- 2026-11-14: Show a closed, read-only effective `collMod` authority result in
  the ACL-validator admin Dry run, separate from installed readiness; incomplete
  or unauthenticated privilege data remains unknown. See
  [PR 1524 release notes](../PRs/1524-codex-acl-validator-privilege-diagnostic.md). — Codex (AI)

- 2026-11-14: Preserve bounded numeric MongoDB error codes and enumerated driver
  labels for ACL-validator provisioning failures; keep raw messages, causes,
  command contents and arbitrary names discarded. Combine incremental group
  membership add/remove, client batching and exact storage accounting; existing
  groups require accounting backfill before production writes. See
  [PR 1520 release notes](../PRs/1520-codex-acl-validator-command-diagnostics-and-group-membership-batches.md). — Codex (AI)

- 2026-11-14: Add authenticated home-only ACL-validator provisioning through the
  existing migration API, read-only inspection and safe stage/category failures;
  retain canonical strict/error validation and independent constraints. — Codex (AI)

- 2026-11-13: Preserve independent gateway leases for shared MongoDB connect/index
  initialization after its HTTP waiter cancels. Combine handover drains with
  request budgets, conditional discovery and origin-fenced platform protection;
  publish gateway contract 1.2.3 after main used 1.2.2 for protection handling. See [PR1462 validation](../PRs/1462-codex-mongodb-leader-handover-drain-retired-gateway-connections.md). **Codex (AI)**
- 2026-11-13: Enforce migrated ACL compatibility in MongoDB before relational
  writes. Preserve existing validators and reject stale legacy ACL overwrites;
  protect the migration timestamp against clock regression and old conversion
  races. See the provisioning and verification requirements in
  [PR #1497](../PRs/1497-codex-relational-acl-no-limits-store-growing-acls-and-collection-settings-relationally.md).
- 2026-11-13: Keep protected environment gateway discovery and relays on the configured origin with a server-only Vercel automation bypass; strip caller bypass headers and retain same-origin browser capability cookies. **Codex (AI)**


- 2026-11-12: Move selected app grants, registered origins/callbacks, encrypted
  endpoint/deployment settings, subspace definitions and learned algorithm
  weights into protected child Things. Remove associated total count caps and
  silent truncation; preserve transactional accounting, authorization, existing
  vault configuration and legacy read/migration contracts. Store audience and
  token grants as relational Things with paged management and resumable private
  reporting. Remove count ceilings for relational groups, social edges,
  memberships, reactions, and authored schemas/Components. See
  [relational access](../docs/relational-access.md) and
  [PR #1497](../PRs/1497-codex-relational-acl-no-limits-store-growing-acls-and-collection-settings-relationally.md).

- 2026-11-14: Verify the media/PDF viewer after integrating parent-path pins, gateway protection and bounded capability revalidation. Preserve both contracts and regression suites; see [PR 1496](../PRs/1496-file-media-pdf-viewer-render-synced-file-media-and-open-pdfs.md). **Codex (AI)**

- 2026-11-13: Keep protected environment gateway discovery and relays on the configured origin with a server-only Vercel automation bypass; strip caller bypass headers and retain same-origin browser capability cookies. **Codex (AI)**

- 2026-11-13: Restore synced-file thumbnails in Names/Previews and real media in detail/quick look. Add an in-app PDF reader with page, zoom, text and download controls using authorized exact-version ranges and self-hosted PDF.js assets. See [PR 1496 validation and boundaries](../PRs/1496-file-media-pdf-viewer-render-synced-file-media-and-open-pdfs.md). **Codex (AI)**
- 2026-11-13: Forward pinned, reviewed main release artifacts for retained-preview
  protection maintenance through the trusted manual controller path. Preserve
  exact-current-head ordinary builds and distinguish retained source/tree from
  the authorizing PR head. [Artifact runbook](../ops/preview-maintenance/README.md). **Codex (AI)**


- 2026-11-13: Add standard Pin/Unpin and Reorder pins controls to the Thing browser, with private parent-path placement and independent Things/Builder ordering. Preserve filtered pins and provide touch, keyboard and move-button reordering. See [PR 1494 validation and remaining acceptance](../PRs/1494-thing-browser-path-pins-add-parent-path-scoped-pins.md). **Codex (AI)**

- 2026-11-13: Keep protected environment gateway discovery and relays on the configured origin with a server-only Vercel automation bypass; strip caller bypass headers and retain same-origin browser capability cookies. **Codex (AI)**


- 2026-11-13: Initialize the shared Thingtime MCP result card with the standard
  MCP Apps bridge, advertise a fresh versioned UI resource, and preserve results
  with one inline error on host failures. Correlate bounded requests and prevent
  uncertain or stale Apply responses from retrying or changing a newer card.
  Keep historical resource callers and legacy hosts compatible, and supply
  complete demo review-page metadata so its confirmation controls render.
  **Codex (AI)**

- 2026-11-13: Tighten the Things folder tree, place selection beside the trailing
  actions, and reveal full names on hover, keyboard focus and touch hold. Extend
  the isolated browser acceptance runner with tree interaction checks and a
  normal-networking option for disposable local test accounts. **Codex (AI)**

- 2026-11-13: Extend the agent overview read adapter with task activity, open
  questions and reversible archive filtering. Preserve Builder controls and
  cached results during explicitly permitted filter changes while clearing
  them when the selected task or access context changes. Board layouts remain
  private saved Things; deployed page acceptance is a separate delivery check.

  **Codex (AI)**

- 2026-11-12: Move LiDAR to its own Things library with explicit device-only and
  cloud saves; collapse device sections by default, page location history ten
  at a time, and move secondary navigation into context menus. Device setup
  sits with its device and disappears after pairing. **Codex (AI)**

- 2026-11-12: Add the private, normally hidden `/things/debug` folder and editable
  device-event view, with safe native diagnostics, offline delivery, capture
  controls and snapshot-based history clearing. Restore discarded Photos
  metadata from acknowledged queues without re-uploading backed-up originals.
  See [PR #1498](../PRs/1498-codex-private-device-debug-20261112-add-private-device-diagnostics-and-recover-photos-metadata-checkpoints.md) and [private diagnostics](../docs/private-device-diagnostics.md). **Codex (AI)**

- 2026-11-12: Reuse prepared Photos originals across concurrent uploads to avoid repeated full-original export and hashing between parts; retain source validation and large-file support. See [PR #1491](../PRs/1491-codex-device-sync-app-start-start-saved-device-sync-across-app-routes.md).

- 2026-11-12: Start eligible device file-sync configs from the shared app
  lifecycle, show immediate sync-page feedback, and report acknowledged startup
  through Lopu without a Retry tap. Preserve explicit Pause, transfer settings,
  scoped authority and in-flight work across repeated navigation.
  [PR1491 validation](../PRs/1491-codex-device-sync-app-start-start-saved-device-sync-across-app-routes.md). **Codex (AI)**

- 2026-11-13: Keep protected environment gateway discovery and relays on the configured origin with a server-only Vercel automation bypass; strip caller bypass headers and retain same-origin browser capability cookies. **Codex (AI)**


- 2026-11-12: Admit canonical Webpage GET/POST resolution on protected SQLite
  homes with runtime-scoped capability 1.20.0. Preserve audience, owner/plane
  and inert-action boundaries. Add atomic composed Thing writes and guarded
  namespace/byte-budget foundations; generic Things and namespace HTTP remain
  unavailable pending full service acceptance. **Codex (AI)**

- 2026-11-12: Add canonical SQLite mutation hooks and delegated workspace writes,
  protected discovery and owner-library counts, plus typed PAT persistence and
  native token-management HTTP. Token responses are private/no-store; broader
  Things/Builder HTTP remains gated. See the [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-12: Reuse workspace authorization and trusted creation holds on SQLite,
  with local external-source audience reads and mutation-scoped permission
  snapshots. Preserve canonical accounting, receipt and private-data boundaries.
  Remove the workspace record ceiling with the compatible 1.2.0 contract; full
  native workspace/Things/resolve HTTP and iOS runtime acceptance remain pending.
  See [PR #1000's note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**
- 2026-11-12: Extend SQLite Builder services with transaction-checked collaborator
  writes, canonical dependency resolution and native catalog reads. Bind draft
  preview to the protected runtime's public database identity. Full native Things,
  resolve and catalog HTTP contracts remain gated; text search and broader audience
  adapters are unfinished. See
  [PR #1000's note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**
- 2026-11-12: Keep measured Photos background progress monotonic across concurrent
  originals and real iCloud preparation, refresh stale active status on native
  foreground reentry, retain historical indexing/discovery feedback, and show a
  closed session-ending cause/time without changing automatic backup or Pause.
  Physical-device scheduling remains an independent acceptance gate. **Codex (AI)**

- 2026-11-12: Persist pending Photos discovery incrementally through the approved
  sync-run authority, with durable native metadata retries, private owner reads,
  explicit partial counts and verified publication reconciliation. See
  [source-index contract](../docs/sync-source-index.md) and
  [PR1489 validation](../PRs/1489-codex-ios-photos-cloud-index-persist-incremental-photos-source-index.md). — **Codex (AI)**

- 2026-11-12: Extend native content services to saved Component/Schema/Webpage
  definitions and canonical schema provenance. Capture page Component history
  in the actual SQLite content transaction, preserving permission reads and
  cursor scopes. Generic Things HTTP remains gated. See
  [PR #1000's note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-12: Integrate main `762afab2` and `426fbef9` into the offline-workspace branch,
  retaining iOS folder-upload policy and multipart recovery alongside native
  database contracts. Give their combined Things contract a distinct 1.65
  version and align the file-route regression with the existing 1.13.1 contract.
  Combined runtime verification is recorded in
  [PR #1000's note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-12: Connect canonical Data/Folder services to scoped native persistence,
  including real audience/receipt reads, optimistic writes and child-preserving
  folder deletion. Keep full native Things HTTP unavailable pending broader
  contract support. Add Mongo folder-move/restart regression coverage.
  **Codex (AI)**

- 2026-11-12: Add shared Things and Timeline persistence adapters for native SQLite,
  preserving canonical mutation validation, atomic history/accounting, and Mongo
  behavior. Native author projection stays on its selected identity repository.
  Generic Things HTTP, saved-page capture and full native parity remain pending;
  see [the native runtime contract](../docs/native-web-bundles.md). **Codex (AI)**

- 2026-11-12: Add deletion-only SQLite retention accounting with rollback on
  reused refund credits, plus an opt-in iOS Keychain/private-pipe bootstrap.
  Desktop root-data acceptance is verified; iOS compiles but live protected
  retention remains unverified. Generic Things/Timeline and release acceptance
  remain open. See [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-12: Bootstrap the native app shell through canonical root data inside
  the protected SQLite account composition. Preserve public configuration,
  session and identity fences; advertise `api.root-data` 1.2.0 only when ready.
  The selected local data plane never falls back to hosted/Mongo authority.
  **Codex (AI)**

- 2026-11-12: Compose protected SQLite account APIs with canonical sessions,
  entitlements, rosters, notification history, durable rate limits and encrypted
  pending email. Fence all Mongo fallback and advertise actual runtime operation
  availability. Keep local MongoDB independent; full SQLite/iOS parity and
  external email delivery remain open. See the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-12: Add explicit SQLite vault/session-envelope and account-roster
  persistence plus hashed one-use verification tokens behind canonical account
  helpers; preserve Mongo token format/rollback compatibility and refuse
  cross-provider binding even when home labels match. Unmount closed popovers while
  preserving open-dialog update protection and Escape focus. Full native account
  HTTP and automatic-update acceptance remain separate gates. See the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-12: Add canonical SQLite account creation with atomic identity/initial
  ledger, provider-scoped tiers and caught-error/scope rollback. Preserve local
  MongoDB and hosted behavior. Add managed-local automatic-update acceptance
  tooling; preserve the exact iOS Simulator OS key required by spellchecking.
  Full SQLite HTTP activation remains unfinished. See the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-12: Add explicit first-launch device-home recovery with version, origin,
  cookie/profile and live-document fences. Verify helper-inclusive automatic
  native bundle replacement without discarding unsaved edits; isolate signed
  development helper authority from the stable app. iOS navigation and full
  SQLite account APIs remain open. [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**


- 2026-11-12: Connect canonical user identities to explicit native home repositories
  alongside sessions; preserve Mongo/legacy behavior, refuse unsupported fallback,
  share protected Things uniqueness with accounting and batch identity reads in one
  scan/transaction. Full SQLite registration remains unfinished. See
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-12: Remove anonymous-vault requests for account confirmation settings;
  retain normal account controls and independent device passphrase/locking.
  Extract canonical session persistence behind an explicit home repository,
  with real SQLite expiry/revocation/scope tests and unchanged default Mongo.
  Fix native update cleanup after BrowserWindow destruction; retain bounded
  HTTP lifetime diagnostics. Fresh canonical web build and real Mongo HTTP
  regression pass; native/iOS acceptance remains separately recorded in the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**


- 2026-11-12: Integrate main sync recovery and native authenticator intake while
  preserving anonymous/account vault controls and canonical storage adapters.
  Keep individually editable setup blocks and origin/owner/nonce checks; retain
  exact-source native acceptance boundaries. **Codex (AI)**

- 2026-11-12: Verify real embedded iOS SQLite/BSON collections and recovery after
  an ownership-verified process crash with retained WAL evidence. Harden the
  isolated probe's exact source freezing, dependency resolution, deadlines and
  cleanup receipts. Full API/app/device acceptance remains separate. **Codex (AI)**

- 2026-11-12: Connect canonical storage charging to an explicit native SQLite
  transaction capability, sharing ready-ledger and allowance policy with Mongo.
  Preserve existing Mongo mutations; reject unsupported native account states
  before writable callbacks. Real-file accounting passes; full API/provider
  activation remains open. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-12: Add optional native activation 1.3 checkpoint/cancellation reasons
  without changing authority or safety gates; preserve older 1.x receipts and
  cover actual browser DOM invalidation during persistence. Retain dispatched
  close ownership until an actual veto/closed outcome. **Codex (AI)**

- 2026-11-12: Expose native activation 1.2 eligibility diagnostics through the
  existing bridge, using the actual gate's allowlisted projection. Retain bounded
  task-development observations independently of renderer IPC; lifecycle errors
  fail closed and no shutdown permission changes. **Codex (AI)**

- 2026-11-12: Add a typed SQLite collection foundation with conditional writes,
  durable uniqueness and cross-collection rollback. Keep BSON identities and
  scalar types explicit; reject unsupported operations and custom executable
  hooks before mutation. MongoDB remains supported; canonical SQLite API and
  native profile integration are not yet enabled. **Codex (AI)**

- 2026-11-12: Preserve MagicInput text accepted before mount effects, escape initial
  values and honor genuine controlled resets while retaining caret-preserving
  echoes. Add actual-component browser coverage and explicit native update
  readiness checks; automatic process replacement remains unverified. **Codex (AI)**


- 2026-11-12: Verify bundled local MongoDB through Desktop’s actual middleware
  socket owner, including offline private CRUD, account isolation and API/database
  restart persistence. Retain MongoDB alongside the SQLite portability foundation.
  See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**


- 2026-11-11: Retain stream producers, timed-out work and detached queues through
  actual cleanup; keep accepted backup receipts attached across cancellation.
  Connect desktop bundle activation 1.1 to the loaded runtime's admission contract.
  Keep closed drawer default fields out of the live editor projection while
  retaining open/hidden drafts and Builder editability.
  Add a transactional BSON/SQLite storage primitive and real file-recovery tests;
  canonical API and iOS storage integration remain unfinished. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- **2026-11-12 — iOS automatic setup:** Native device pairing 1.2.0 queues
  same-scope status checks behind startup connection work, revalidates authority
  for each caller, and preserves scoped cancellation. Removed the ineffective
  client delay retry; added native race and durable automatic-enrollment tests.
  Recover only an unexecuted legacy setup whose saved version-1 policy changed
  solely to deletion-disabled Backup, preserving job identity, Pause, cadence
  and atomic previous-job evidence. [PR1488 details](../PRs/1488-codex-ios-enrollment-claim-diagnostics-recover-saved-ios-folder-backup-setup-safely.md).

- 2026-11-12: Label current sync attempt bytes separately from the most recent
  measured saved attempt in loaded activity history. Keep unknown bytes unknown,
  preserve zero and per-attempt receipts, and clear old history synchronously
  across account, device, origin or config changes. **Codex (AI)**

- 2026-11-12: When an exact saved automatic sync setup is already pending behind
  another device transfer, show its prior unknown failure and Recovery details
  without a redundant Retry control. Actionable access and approval failures,
  Pause, and unproven or idle recovery retain their normal controls. **Codex (AI)**

- 2026-11-12: Preserve a verified newer signed standalone macOS Passwords
  companion when installing an older nested companion, without stopping or
  rolling back the standalone app. Equal or older verified companions retain
  the quit-and-replace path. Unknown version or incompatible signing evidence
  stops installation before staging, so an unverified newer provider cannot be
  downgraded. Runtime native capability acceptance remains separate.
  **Codex (AI)**, reviewed by **Lopu (AI)** and corrected by **Codex (AI)**

- 2026-11-12: Expose Photos upload speed and hourly limits on device, folder
  and saved sync cards, with native aggregate enforcement and active policy-only
  saves. Queue concurrent cloud path checks instead of rejecting a five-item
  Photos batch when two checks are active. Clear stale authority holds after
  fresh authorization, wake saved work after late foreground identity verification,
  preserve short pacing deadlines, queue paced background
  tasks within signed URL lifetimes, checkpoint expected upload-limit waits,
  and report closed failure reasons and operations. Physical background
  acceptance remains a separate release gate. See [PR1481 evidence](../PRs/1481-codex-ios-photos-recovery-limits-fix-ios-sync-recovery-and-expose-scoped-upload-limits.md). **Codex (AI)**

- 2026-11-12: Give the macOS Passwords companion standard responder-chain Edit
  shortcuts so Command-V reaches focused web inputs. Keep credential delivery
  native, preserve identity/entitlements, and advance companion host/extension
  to 1.0.10/build 11. Menu contract tests pass; signed keyboard acceptance is
  separate. Keep the native destination header neutral after verified readiness
  while retaining initialization errors. **Codex (AI)**

- 2026-11-12: Reconcile native TOTP setup-link intake with the current password
  editor and account lifecycle. Keep one-use seeds transient, require editable
  review plus explicit Save, preserve current drafts and passkey behavior, and
  add native/browser security coverage. Signed-app and live-provider acceptance
  remain separate checks. [Review and acceptance notes](../PRs/PR-1479-native-authenticator-intake.md). **Codex (AI)**

- 2026-11-12: Retire only exact native source-changed file-batch members
  proven never canonically dispatched, preserving all marked or ambiguous
  original receipts. A lost journal reply is idempotent, and fresh sealed
  backup reconciliation must publish any replacement identity. A saved terminal
  local feed now drains its pending original receipts before completion even
  when a batch admission misses. A sealed local feed recovers superseded parent
  dependents through their original receipts, retiring only proven unpublished
  children before a fresh full scan; ambiguous publication stays retained.
  The native identity diagnostic remains value-free. See [PR 1478](../PRs/1478-codex-sync-source-identity-and-batch-recovery.md). **Codex (AI)**

- 2026-11-12: Show the current indexed-entry count during a resumed folder scan
  even when an older saved hierarchy remains visible; label its total as still
  being discovered and retain the saved tree separately. **Codex (AI)**

- 2026-11-11: Correct AppID compatibility to WebAuthn's documented same-site
  browser rule using one private-PSL-aware validator in the hook and provider;
  accept parent paths and same-host ports while preserving RP-bound signing,
  allowlists, verification and appid:false. Add closed rejection diagnostics.
  Adapter 0.5.1 / passwords 1.9.1; live AWS acceptance remains separate. **Codex (AI)**

- 2026-11-11: Recover an exact saved automatic folder intent after an idle
  strict scanner using the original job identity and a separately advertised
  worker contract (`api.devices-sync-control` 1.6.0). Defer one-way child hints
  whose parent has not arrived until a complete sealed inventory can order
  creation safely. Retain earlier receipts and strict refusal on incomplete
  or conflicting inventories. See [PR 1476](../PRs/1476-codex-sync-capability-refresh-saved-folder-recovery.md). **Codex (AI)**

- 2026-11-11: Continue an original file-batch recovery after a proven unpublished
  parent revision, retaining member order and receipt guards until a replacement
  parent is confirmed. See [PR 1476](../PRs/1476-codex-sync-capability-refresh-saved-folder-recovery.md). **Codex (AI)**

- 2026-11-11: Add private fixed-category native upload source guard and failure-code
  counts after a closed batch refusal, keeping file paths, content and raw errors
  out of diagnostics and preserving upload validation. See [PR 1476](../PRs/1476-codex-sync-capability-refresh-saved-folder-recovery.md). **Codex (AI)**

- 2026-11-11: Refresh a Mac folder-sync context's selected-origin capability
  manifest once when a saved operation encounters an incompatible cached
  version after deployment. Keep exact account/window fences and SemVer refusal;
  the refresh hint stays inside Electron and does not change the native or HTTP
  contract. **Codex (AI)**

- 2026-11-11: Add an in-process shutdown reservation foundation and retain detached
  reaction/session cleanup, error-log writes and task heartbeats through their
  actual completion. Full local-mode automatic updates remain disabled pending
  the remaining producer audit and installed acceptance. [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-11-11: Merge main AppID compatibility into PR #1000 with a distinct
  passwords 1.10 contract for the combined cancellation-receipt behavior. Verify
  actual hosted native-renderer artifacts and correct the iOS Fetch probe's
  sanitized runtime defaults. Retain partial automatic-update staging evidence;
  connected-host delivery and full native/iOS acceptance remain open.
  [Current foundations and remaining work](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-11: Add guarded desktop bundle activation with durable renderer checkpoints,
  native request/runtime shutdown reservations and close-veto recovery. Full local
  API background-work admission and installed automatic-restart acceptance remain
  open. Preserve genuine iOS Sharp/libvips and Nitro experiments separately from
  device storage/distribution acceptance. See [PR1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-11-11: Reconcile shared Archive/Restore and sync receipt recovery from
  main `eab815805` with anonymous/local workspaces. Separate the combined Things
  1.64/search 1.8 contracts from both older variants. Reconcile background folder
  membership after Restore without discarding cached paint; retain feature and native
  follow-up acceptance boundaries in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-11: Implement signed native web-release catalogue/exact-range delivery,
  streaming canonical ZIP/ZIP64 publication and resumable native download/staging
  after healthy Electron startup, activating on the next normal restart.
  Preserve live editors; production trust/publication and deployed delivery are
  unverified. Retain the actual iOS Node 24/bcrypt simulator proof and sharp
  import failure with a reusable probe lane; full offline API/storage remains
  open. Merge current main with combined Things 1.63 capability negotiation and
  preserve local password controls, fixing the narrow icon chooser without
  overwriting custom sizing. [Delivery boundaries](../docs/native-web-bundles.md).
  **Codex (AI)**

- 2026-11-11: Wire native bundle selection to real Nitro/React startup and
  fresh-process rollback. Preserve ordinary account-change password retirement;
  early failed-bundle recovery no longer needs an initialized page/provider.
  Verify the isolated installed app and retain failure receipts; release API
  delivery and iOS offline runtime remain open. [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-11: Add signed, content-addressed native web-release inventories,
  actual Electron runtime compatibility metadata and profile-owned launch-trial
  recovery primitives. Keep API delivery, startup activation and iOS runtime
  acceptance explicitly separate. [Native architecture](../docs/native-web-bundles.md).
  **Codex (AI)**

- 2026-11-11: Integrate main through `981036caaf` into the anonymous/local-first
  feature branch, preserving new archive, Builder and attachment behavior, plus explicit
  Anthropic Console mode across local and remote vaults. Record the
  distinction between existing desktop bundled Nitro, hosted render activation
  and the remaining native web-bundle update/iOS runtime work.
  [Integration and verification](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-11: Keep the shared authenticated menu controller outside the single-file
  embed dependency graph, preserving the unchanged bundle budget and first-open
  menu focus through lazy permission loading. See [PR 1463](../PRs/1463-things-app-archive-menu-20261111-shared-archive-actions.md). **Codex (AI)**

- 2026-11-11: Make Archive/Restore shared persisted Thing actions across Builder
  apps, posts, comments, messages and library menus. Preserve public audiences
  and provide protected metadata-only restoration; verify exact app-card paths
  and stale-menu races through isolated real API/Chrome checks. See
  [PR 1463](../PRs/1463-things-app-archive-menu-20261111-shared-archive-actions.md). **Codex (AI)**
- 2026-11-11: Recover saved folder-sync work after a legacy uncertain file
  publication or cancelled native scan. Fence the original upload identity
  through the accounted Files Timeline transaction (`api.files` 1.13.0), then
  require fresh sealed reconciliation before advancing. Release the native
  scanner lane on one-way failures, retain exact job enrollment, and remove
  the 256-sync-config account ceiling while paging remains bounded. Load the
  read-only root list during an active native task, defer expired early path
  observations to sealed indexing, and use Mac 1.22 exact source stamps to
  avoid hashing a captured upload twice while retaining byte-digest proof.
  [PR 1471 details](../PRs/1471-codex-sync-receipt-recovery.md). **Codex (AI)**
- 2026-11-11: Classify recognized Console billing, spend-limit, model-access and
  unsupported-parameter responses into fixed safe chat diagnostics. Unknown
  responses retain status-only messages; upstream text and credential/request
  echoes remain private. Reply capability 1.23.2; live rejection cause remains
  unverified until the authorized real-account retry. **Codex (AI)**
- 2026-11-11: Explain Facebook's exact New Pages Experience endpoint/account
  restriction with fixed safe copy while preserving confirmed grants and
  permission-denied diagnostics. Feed 2.0.2 / diagnostics 1.0.1. **Codex (AI)**

- 2026-11-11: Correct private S3 setup examples to permit exact-origin signed GET/HEAD downloads alongside PUT uploads, and add a browser regression for encrypted attachment CORS failure and successful byte-verified download. — Codex (AI)

- 2026-11-11: Consolidate the reviewed Connections, password editor, Facebook
  grant diagnostics and Claude effort corrections into one release; negotiate
  personal replies against the active same-origin API before sending. **Codex (AI)**

- 2026-11-11: Bind saved Component instance arguments explicitly to parent rows,
  preserve bindings through editable expansion, and keep nested Component
  Actions and field submissions on their own live surface. See [PR 1465 evidence](../PRs/1465-codex-component-row-argument-bindings-reusable-component-arguments.md). **Codex (AI)**

- 2026-11-11: Require both frontend and same-origin active API capabilities for
  named Google actions; keep newer previews unavailable against older shared
  handlers, and distinguish service projection 2.3 from Facebook metadata 2.2.
  **Codex (AI)**

- 2026-11-11: Add explicitly scoped Google service reads to named connections,
  with document IDs, opaque pagination, complete redacted JSON, editable action
  controls and compatible older-client projections. Real provider acceptance
  remains separate; see [PR 1464 evidence](../PRs/1464-codex-google-service-actions-current-add-scoped-google-service-actions-to-saved-authorizations.md). **Codex (AI)**
- 2026-11-11: Make password workspace controls, structured imported fields, source
  history and attachments individually editable with private transient values.
  Preserve current verification, branding, generator and passkey flows. See
  [PR 1468 evidence](../PRs/1468-codex-password-editor-current-editable-password-workspace.md). **Codex (AI)**
- 2026-11-11: Verify actual Facebook grants for default and named OAuth; expose
  requested/confirmed permissions separately and add exact-owner, read-only
  Connections access diagnostics for basic posts and optional engagement fields.
  Saved content and credentials remain untouched by inspection. **Codex (AI)**
- 2026-11-11: Normalize personal-provider chat effort against the resolved saved
  model catalog, preventing unsupported High effort on Claude Haiku 4.5 while
  preserving supported tuning, the selected key and BYO billing. Advertise reply
  PATCH 1.23.1 and require it for personal-provider chat clients. **Codex (AI)**

- 2026-11-11: Drain retired gateway MongoDB pools after admitted requests and
  background jobs finish, independently of static/follower traffic; expire
  request admission scopes and fence rollback until close completes. Attach
  idle-enabled MongoDB clients to Vercel's supported suspension helper and
  publish gateway contract 1.1.1. See [PR1462 validation](../PRs/1462-codex-mongodb-leader-handover-drain-retired-gateway-connections.md). **Codex (AI)**

- 2026-11-11: Stabilize editable Photos progress and expose upload speed/data
  settings. Add the explicit canonical background-file transfer contract,
  preserve automatic recovery after system interruption and saved-settings
  authority holds, retain Pause and authorization boundaries, and distinguish
  deferred work from a failed continued task. Simulator logic and physical
  background execution remain separate acceptance gates. See [PR 1466 evidence](../PRs/1466-codex-ios-photos-background-hardening-keep-photos-transfers-running.md). **Codex (AI)**

- 2026-11-11: Inspect exact TestFlight upload state and diagnostic codes when
  the build is still missing from Apple's normal build list. **Codex (AI)**

- 2026-11-11: Continue date-ordered iPhone Photos backup while an iCloud
  original downloads. Retain deferred originals across interruptions and show
  measured iCloud retrieval alongside the active upload stage.
  [Verification](../PRs/1451-codex-ios-photos-automatic-retry-resume-interrupted-iphone-photos-backups-and-stream-newest-first-batches.md). **Codex (AI)**

- 2026-11-11: Keep scoped file-sync reservations out of browser-session draft
  cleanup. A separate browser sign-out no longer interrupts a still-authorized
  native upload. Explicit cancellation and expiry still apply.
  [Verification](../PRs/1451-codex-ios-photos-automatic-retry-resume-interrupted-iphone-photos-backups-and-stream-newest-first-batches.md). **Codex (AI)**

- 2026-11-11: Keep unsaved profile image edits and uploads when Edit profile
  switches between the desktop dialog and mobile sheet. **Codex (AI)**

- 2026-11-10: Edit profile and subspace images in the shared picker with
  reversible framing, CSS and image attributes. Builder and image editing use
  the same standards-based property and attribute inspector. [Verification](../PRs/1447-codex-shared-image-editor-add-shared-image-presentation-and-standards-inspector.md). **Codex (AI)**

- 2026-11-10: Add task-level, status and project multi-selection to the Agent
  overview read adapter, with pagination-safe filtering and reusable editable
  Builder multiple-select controls. **Codex (AI)**

- 2026-11-10: Add authored page selection, cursor-backed keyed collections
  and bounded Action batches. Check exact owner-folder placement in opted-in
  Action reads. **Codex (AI)**

- 2026-11-10: Discover and upload iPhone Photos originals in newest-first
  batches, with live counts and capture times. An interrupted iOS background
  session leaves the saved backup eligible for automatic retry. **Codex (AI)**

- 2026-11-10: Let the existing Thingtime MCP request independent private
  reporting access through the host's OAuth prompt. Verify the owner before
  resuming reporting; code exchange and refresh preserve the consented scopes.
  **Codex (AI)**

- 2026-11-10: Group device folders and their sync configs in one editable
  management flow, prepare the first backup config on folder selection, and
  enroll saved configs for background recovery. Add measured per-config activity
  and same-account shared file content with reference-safe deletion and unique
  payload accounting. Historical consolidation and shared-data-plane activation
  retain explicit rollout gates. See [the contract and acceptance checklist](../docs/device-sync-configs.md).
  [PR 1449 validation and rollout notes](../PRs/1449-codex-device-sync-configs--unify-device-folder-sync-configs-and-share-identical-file-content.md).
  **Codex (AI)**

- 2026-11-10: Document the production attachment-writer fence and rollback
  boundary. A tested broad host rule also blocked Vercel Cron and was restored
  to monitoring; activation remains gated on compatible writers and a narrower
  retired-host fence. See [deployment notes](../VERCEL_DEPLOYMENTS.md).
  **Codex (AI)**

- 2026-11-10: Show editable iPhone Photos backup activity with indexed counts,
  preparation, iCloud retrieval, upload and recent steps. Back up now can
  request iOS continuation for the same native queue. **Codex (AI)**

- 2026-11-10 — Verify the final recovery renderer through a matching isolated
  provider snapshot and its deployed preview, retaining actual JSON/PNG files.
  Correct browser-fixture online state and capability expectations; explicitly
  sandbox the provider identity fixture. Production activation remains separate.
  [Acceptance evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-10 — Restore deleted account posts, ordinary linked children and
  retained attachments atomically through History. Preserve image validation,
  verify retained byte integrity and mint fresh receipts after attempted file
  deletion. Browser and separate Mac development checks passed; hosted rollout
  remains separate. Discover MJS workspace fixtures in the normal regression
  command. [Recovery evidence](../artifacts/anonymous-release-2026-11-09/recovery-follow-up/README.md).
  **Codex (AI)**

- 2026-11-10 — Keep the native page mounted when a site blocks refresh fails
  or recovers. The Settings vault retains its unlocked form, current draft
  and focus during the notice. [Browser evidence](../artifacts/anonymous-release-2026-11-09/acceptance/provider-vault.json).
  **Codex (AI)**

- 2026-11-10 — Keep the last verified offline shell available when a service
  worker update cannot finish downloading its replacement. Verify the cache
  before simulating a transport outage in Builder acceptance. **Codex (AI)**

- 2026-11-10 — Run hosted draft jobs as the renderer image's fixed non-root
  identity. Drop and check all five Linux capability sets before receiving
  draft bytes. The corrected restored snapshot passed real rendering,
  invalid-crop refusal and cleanup in Vercel.
  [Verification](../artifacts/anonymous-release-2026-11-09/final-main/README.md).
  **Codex (AI)**

- 2026-11-09: Reconcile PR #1000 with scheduled private webpage activation.
  Combine the versioned Things contracts, keep activation on the verified
  owning-account server route, and refuse activation and passive sources in
  no-login draft export. **Codex (AI)**

- 2026-11-09: Reconcile PR #1000 with main through `f36da5c032`, preserving
  workspace isolation around the new current-page Builder controls. Correct the
  incoming-share test context and align isolated Linux bcrypt with the compiled
  app. Native render/import/editing evidence and remaining host/release gates are
  tracked in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  **Codex (AI)**

- 2026-11-09: Add optional no-login rendering to the canonical hosted Thingtime
  MCP. Isolated snapshot activation remains off until the exact origin passes
  the [hosted render preflight](../docs/no-login-draft-preview.md#hosted-thingtime-mcp).
  Account tools keep their existing OAuth requirements. **Codex (AI)**

- 2026-11-09 — Add private webpage cutoff settings, ordered idempotent Action
  batches and passive data sources. Preserve existing form ownership, manual
  selection and cutoff rollover. [Verification](../PRs/1437-codex-routes-planning-preferences-support-scheduled-private-webpage-activation.md). **Codex (AI)**

- 2026-11-09: Use bcrypt's packaged native binding in Vercel builds and check
  its glibc requirements and password hash compatibility before release.
  **Codex (AI)**

- 2026-11-09: Authorize ChatGPT plan usage from Thingtime desktop while keeping
  the selected account API. Protect the grant on the device and save completed
  Lopu text turns through the account's transcript API. **Codex (AI)**

- 2026-11-09: Accept the installed iOS bridge's folder grant snapshot on Photos
  status, start, and background replies. Enabled backups can proceed after their
  first status check, and the card can show native progress. **Codex (AI)**

- 2026-11-08: Add per-Thing cloud and device storage choices, private device policies, verified managed copies, and safe iOS local release/open controls. Existing storage behavior is inherited until a choice changes. Bound LiDAR archive preparation memory with per-chunk autorelease pools, verified against an 11.36 GB archive. See [Thing storage](../docs/thing-storage.md) and [PR 1427 validation](../PRs/1427-codex-thing-storage-placement-add-per-thing-cloud-and-device-storage-choices.md). — Codex (AI)

- 2026-11-09: Add atomic create-or-reuse to saved server Actions, private page
  activation, independent map point sources, and optional per-point map fitting. [Builder Action contract](../docs/builder-browser-actions.md) · [PR 1430 validation](../PRs/1430-codex-routes-daily-activation-add-private-page-activation-and-map-sources.md). **Codex (AI)**

- 2026-11-08: Show referenced Thing metadata with canonical JSON hashing, human-readable JSON and verified attachment sizes, editable layouts and access-aware refresh. Preserve original LiDAR archives during recovery and refuse empty captures. [Contract](../docs/thing-metadata.md) · [PR 1425 validation](../PRs/1425-codex-thing-metadata-sizes-show-thing-metadata-sizes-and-preserve-original-lidar-scans.md). **Codex (AI)**

- 2026-11-08: Resume enabled iPhone Photos backup on launch and after temporary
  native interruptions. Keep saved policy and upload receipts while adding a
  five-minute retry, managed upload pacing and budgets, progress notifications
  and one native Photos engine for active and iOS-scheduled work. [Verification](../PRs/1424-codex-ios-photos-auto-sync-resume-and-continue-iphone-photos-backups-automatically.md). **Codex (AI)**

- 2026-11-08: Add the iOS LiDAR scanner drawer entry, origin-bound web action and
  [Verification](../PRs/1422-codex-ios-lidar-capture-add-native-ios-lidar-capture-and-private-thing-saving.md).
  durable private scan archive upload. Preserve available ARKit depth, imagery,
  calibration and geometry, with local recovery and retry identity. Physical
  LiDAR acceptance is tracked separately. See [scan workflow](../docs/native-lidar-scans.md). **Codex (AI)**

- 2026-11-08: Back up iOS Photos in capture-date order through one queue for
  local and iCloud originals, with companion resources kept together
  ([PR 1417 notes](../PRs/1417-ios-photo-newest-first-newest-first-photos-backup.md)). **Codex (AI)**

- 2026-11-07: Keep Wi-Fi-only Photos backups in a clear wait state, identify
  iCloud-only originals separately, and queue already prepared originals for
  iOS background processing. The original foreground sync publishes verified
  cloud-folder and Timeline receipts ([PR 1413 notes](../PRs/1413-ios-background-photo-sync-prepared-photos-uploads.md)). **Codex (AI)**

- 2026-11-07: Restore legacy iOS backup starts on hosts without native resource
  limits, while preserving explicitly saved device and connection policies. Add
  ordinary Photos consent and original-byte acceptance with storage-readiness
  checks ([PR 1408 notes](../PRs/1408-ios-photos-upload-recovery.md)). **Codex (AI)**

- **2026-11-07 — Codex (AI):** Add ordinary device root folder references and
  idempotent default backup destinations under Device / Files / Source, readable
  cloud paths and offline Show Folder navigation. Keep existing destinations,
  drafts and pause settings; expose collapsed-card transfer actions/errors and
  restore compact native Device setup navigation. Explicit Start confirms a
  pause-only CAS update for the selected connection before runner admission;
  uncertain saves and retained drafts never start transfers.

- 2026-11-07: Compose an editable account backup workspace with protected durable
  snapshot/review/restore jobs, independent immutable storage, exact-T inventory,
  retained file history/annotations and canonical ordinary graph creation.
  Verify real isolated HTTP/Chrome desktop/mobile, shared destination picker,
  Builder persistence and interruption recovery. Deployed Workflow/S3 and
  whole-account acceptance remain open. See
  [the scoped implementation note](../PRs/1405-codex-backup-resumable-verification-editable-snapshot-review-and-restore.md).
  **Codex (AI)**

- 2026-11-06: Exclude iOS-only Chat Activity sources from the macOS Widgets
  target while retaining shared Lopu voice and recording support. Add a
  source-selection regression that preserves iOS app and test coverage.
  **Codex (AI)**

- 2026-11-07: Two-way startup preparation negotiates one typed Mac policy and
  candidate/parent observation, retaining fresh authorization and strict legacy
  fallback. The canonical synthetic fixture uses the same observation adapter.
  [Validation and scope](../PRs/1406-codex-sync-compound-observation-guarded-native-startup-observations.md).


- 2026-11-07: Preserve the Node location entitlement through canonical signing
  and require its Boolean grant in final bundle verification. Keep OS consent
  and explicit collection opt-in separate from signing eligibility. **Codex (AI)**

- 2026-11-06: Add opt-in private device location history with Never retention,
  accounted expiry, native iOS/Mac collection and scoped locate messages/audio.
  Mapbox, marker artwork, filters and settings compose from private editable
  Things. Keep background scheduling, provider receipts and physical-device
  acceptance distinct. See [PR #1397 evidence](../PRs/1397-codex-device-location-history-private-device-location-and-alerts.md). **Codex (AI)**

- 2026-11-06: Reconnect bookmarked external volumes through stable volume/root
  proof, fresh Rust inventory generations and receipt-preserving reconciliation.
  Preserve staged downloads and private publication journals across remounts;
  verify cross-volume publication and portable links with disposable APFS images.
  Native Mac file access 1.20.0 / publication 1.3.0. **Codex (AI)**

- 2026-11-06: Register independent portable backup destinations through the
  existing encrypted administrator vault, exact environment/origin selection
  and AWS OIDC. Publish private read-only configuration discovery with explicit
  unverified-provider and unavailable-execution status; refuse primary attachment
  bucket reuse. Durable capture/restore and installed acceptance remain open.
  See [destination setup](../docs/backup-destinations.md). **Codex (AI)**

- 2026-11-06: Defer guarded streaming hints with missing journal ancestry before
  policy RPCs, retaining current connection checks before all protected reads.
  Add an explicit healthy canonical timing lane alongside fault/restart coverage.
  **Codex (AI)**

- 2026-11-06: Replace inactive device health warnings with muted last-seen labels
  across cards, lists and device controls. Negotiate native iOS background presence
  through pairing contract 1.1.0, retaining foreground support on older shells and
  withdrawing background approval on identity or Activity manager changes.
  Background App Refresh runs only when iOS schedules it; physical background
  delivery remains a separate native acceptance check. **Codex (AI)**
- 2026-11-06: Add reviewed account-file publication over ordinary restored folders, verified indexed offline bytes, canonical upload/Timeline audit records, mapped rename/move/branch history and atomic session/root/checkpoint/epoch recovery. Preserve source-loss and owner-edit boundaries; public restore/jobs/UI, provider and installed acceptance remain separate. **Codex (AI)**

- 2026-11-06: Revalidate detail-page Schema execution holds after normal refresh, preserve same-scope drafts during verification, clear revoked templates, and distinguish temporary capability-discovery failures from invalid authority. Add full real-backend route and quiet-control regressions. [PR 1390 evidence](../PRs/PR-1390-codex-schema-hold-refresh-refresh-schema-execution-holds-without-discarding-detail-page-drafts.md). **Codex (AI)**

- 2026-11-06: Keep saved mobile device connections alive across app routes and
  retry on foreground/network recovery, independently of file-sync jobs. Preserve
  account boundaries, explicit revoked-device repair and connection preferences.
  Physical iPhone acceptance remains separate from lifecycle regression checks.
  **Codex (AI)**

- 2026-11-06: Add reviewed atomic/resumable ordinary-graph creation primitives with canonical transaction receipts, private execution holds, containment/closure checks and edit-safe completion fencing. Held previews suppress source, pseudo/native and delayed callbacks across desktop/mobile surfaces. This is not whole-account restore delivery; see [PR 1387 scope and verification](../PRs/PR-1387-codex-account-restore-execution-resumable-ordinary-graph-creation.md). **Codex (AI)**

- 2026-11-06: Preserve owned backup content with paged source-reference evidence, explicit unresolved/unsupported/excluded-authority coverage, and streamed notification history. Verify pinned API capture, independent recovery, runtime alias differences and private dependency boundaries; whole-account readiness remains false. [PR1386 verification](../PRs/1386-codex-backup-reference-closure-preserve-backup-content-with-explicit-source-reference-coverage.md). **Codex (AI)**

- 2026-11-06: Add local-worker account restore admission and immutable paged review plans with explicit incomplete coverage, source-format limitations, per-page integrity/identity fences and disposable available-disk indexes. No account writer or full-backup completion is exposed. See [scope and verification](../PRs/1383-codex-account-restore-admission-add-durable-account-restore-review-planning.md). **Codex (AI)**

- 2026-11-06: Preserve confirmed backup stream counters through strict reconciliation and reload; retain repeated live revisions as cumulative activity while checkpointing only the final confirmed effect. Completion evidence migrates in bounded resumable pages and excludes unpublished intents.

- 2026-11-06: Exercise iOS inventory regressions through its supported backup mode and explicitly verify strict-watcher refusal; retain macOS strict coverage and all paging, policy, integrity and cancellation assertions. Full iOS runtime: 262 tests, zero failures, 10 existing opt-in skips. **Codex (AI)**

- 2026-11-06: Add an independently negotiated bounded Mac compound byte upload beneath the existing guarded single-file commit, preserving fresh identity checks, callback-time authority and shared resources. Larger/custom-policy sources retain their existing transport. [PR 1375 verification](../PRs/1375-native-compound-upload-reduce-mac-upload-latency.md).
- 2026-11-06: Keep private Swift fixtures out of the canonical Release bundle build; compile/check/copy the same explicit shipped-product set and refuse failed or missing binaries before staging. [PR 1375](../PRs/1375-native-compound-upload-reduce-mac-upload-latency.md).
- 2026-11-06: Resolve the iOS release Cargo executable through rustup and provision device plus both simulator targets before native tests. Cover Homebrew/custom toolchain paths and missing-executable refusal with an executable workflow regression. **Codex (AI)**

- 2026-11-06: Preserve complete authenticated shared content and Timeline copy/export/compare/checkout without arbitrary content ceilings. Retain authorization, rate admission, canonical depth, storage accounting and request/event/part controls. Negotiate combined Action 1.42 and Timeline 1.19.2; verify a full Unicode Data lifecycle with HTTP bodies over 7 MB and visible share controls above the keyboard. [Evidence and release boundaries](../PRs/1355-codex-share-composer-20261105-open-ios-shares-in-post-message-and-save-composers.md). **Codex (AI)**

- 2026-11-06: Add editable rich fields, context menus and map scale/group controls; keep Editor.js in Builder viewport documents, flush the latest form snapshot, and defer hidden rich editors until first visibility. [Implementation and acceptance](../PRs/1364-codex-builder-rich-text-context-menu-add-authored-rich-text-fields-context-menus-and-map-marker-controls.md). **Codex (AI)**

- 2026-11-06: Local attachment storage now signs exact-version native download ranges for 60 seconds, requiring the exact Range header and trusted HTTPS origin; whole-object replay and altered range authority are refused. — Codex (AI)


- 2026-11-06: Keep authored context menus open through same-record source refreshes; reconcile conditional controls and preserve focus, while command dismissal retains native form capture and closes on true slot/ownership changes. **Codex (AI)**


- 2026-11-06: Supply the real Node argument-vector shape in the parallel
  workspace bootstrap test VM after early password-agent CLI discovery was
  added. This repairs the release test fixture without changing app startup,
  credentials or development/stable profile separation.
  **Codex (AI)**

- 2026-11-06: Wait for macOS to reap killed development process groups when a
  zombie temporarily produces EPERM. Cleanup still requires ESRCH within the
  existing deadline and preserves permission refusals and failed-test evidence.
  **Codex (AI)**


- 2026-11-06: Correct the native upload-batch test peer to verify only requested
  upload receipts. Exercise admission expiry and completion of all 256 files
  across fresh bounded requests with retained operation IDs, receipt reuse and
  no duplicate PUTs. Production expiry, authorization and resource policy are
  unchanged; this is a test-only release follow-up.
  **Codex (AI)**

- 2026-11-06: Add disposable HTTPS attachment bytes with an ephemeral CA scoped to the exact canonical transfer-worker child; reject missing/wrong trust and preserve normal TLS, native authorization and two-way proof semantics. No OS trust or shipping launcher changes. Original full two-way before-seal proof passes at 5 MB/s and 15% CPU; first native server-received PUT 19.030s, synthetic scope only. [PR 1363 evidence](../PRs/1363-codex-native-sync-fixture-lanes-canonical-native-two-way-proof.md). **Codex (AI)**

- 2026-11-06: Compose the canonical desktop host/transfer worker in early sync acceptance, negotiate real capabilities and composite authorization, verify renderer/native resource parity, and record safe per-call/server-observed timings. Make the disposable Mac sync fixture multiplex native request IDs so polling can overlap inspect/read through the existing production lanes. Add cancellation/EOF transport regressions and safe queue/service/identity timing aggregates; retain all identity and exact-byte acceptance checks. **Codex (AI)**
- 2026-11-06: Observe before-seal receipts asynchronously without blocking the transfer consumer; retain per-operation readiness/claim and per-session native admission/HTTP provenance. The one instrumented synthetic two-way proof passes at 5 MB/s/15% CPU; rates, fresh authorization and shipping concurrency remain unchanged. [Qualified phase evidence](../PRs/1363-codex-native-sync-fixture-lanes-canonical-native-two-way-proof.md#instrumented-follow-up). **Codex (AI)**


- 2026-11-06: Keep Mac folder settings mounted independently of background
  sync runs, preserve focused unsaved connection drafts while automatic checks
  run, and retain scoped resource measurements with explicit historical labels
  until a fresh sample arrives. Background refresh uses one inline indicator;
  saving still waits for the active run to finish.
  **Codex (AI)**

- 2026-11-06: Move the Thingtime Node `@main` entry out of Swift's special
  `main.swift` file so the release workflow's clean `swift test` build compiles
  the executable as a test dependency. Supply the isolated Rust indexer to
  photo-original tests and preflight it in the release workflow. The signed app
  behavior is unchanged.
  **Codex (AI)**

- 2026-11-06: Return validated native inventory status with each bounded Rust
  page so large Mac scans avoid a second helper launch per page. The matched
  10,001-entry/79-page fixture read fell from 21.6 s to 11.4 s; full sync
  throughput and first-transfer timing remain separate acceptance. Show an
  allowlisted saved automatic-sync failure reason when available instead of
  claiming every attention state means settings changed. See
  [PR 1357](../PRs/1357-codex-optimize-native-scan-page-reduce-native-sync-paging-cost-and-clarify-automatic-attention.md).
  **Codex (AI)**
- 2026-11-06: Add reusable saved Editor.js fields/read views with awaited form
  capture and paired plain text, editable contextual menus with keyboard/touch
  access, and generic map visual scale/zoom adaptation and explicit association.
  Preserve original route ordinals, SDK transforms, member actions and private
  data boundaries; remove the fixed Action descriptor-count cap. **Codex (AI)**

- 2026-11-05: Replace the iOS share completion dead end with a prefilled post composer, normal message destination and Things folder saving. Add an editable contextual bottom toolbar, bounded native file reads and durable share recovery. Remove arbitrary shared-data input ceilings and read comment previews/counts in bounded batches; see [implementation and acceptance](../PRs/1355-codex-share-composer-20261105-open-ios-shares-in-post-message-and-save-composers.md). **Codex (AI)**


- 2026-11-05: Fix large/deep editable Webpage saves that passed validation but
  rolled back when Timeline discovery hit hidden block/nesting caps. Share
  cycle-safe iterative traversal across capture and comparison; preserve
  Component authorization, CAS and transactional revisions. Add disposable
  real-API and reused-node/cycle regressions. **Codex (AI)**

- 2026-11-05: Replace shared preview artwork with Editorial/Colour Blocks and
  three invitation themes; add an editable preview customiser with URL-carried
  theme/layout choices and anonymous content autofill. Details and acceptance:
  [PR 1287](../PRs/1287-invite-previews-profile-choice-shared-branded-social-previews.md).

- 2026-11-05: Add ACL-aware exact counts, authorized offset paging and ordered
  batch Thing reads; retain collection pages and prefetch adjacent pages, reveal
  selected list rows, and publish map pages progressively. Add complete-address
  batch geocoding with allowlisted match quality. Private app composition stays
  in saved Things. Diagnose interrupted dependency installers without stealing
  live locks. Prune impossible managed-kind query alternatives for explicit
  kinds while preserving mixed protected-kind and legacy compatibility checks.
  Deployment and real-account acceptance remain separate checks.
  See [PR 1351](../PRs/1351-codex-routes-home-performance-add-precise-collection-paging-and-progressive-maps.md).
  **Codex (AI)**

### Provider credential handoff

- 2026-11-09: Check credential handoff compatibility without reading provider input. Add scoped Connections OAuth client imports for Meta and other registered confidential clients while preserving other environment and origin entries. [Agent runbook](../docs/agent-credential-workflows.md). **Codex (AI)**

- 2026-11-04: Add Google web OAuth and generic provider file imports, a one-use approved agent handoff with status-only receipts, an editable import/approval UI, and cross-platform Node delivery. Document agent password, OAuth and passkey workflows with distinct live acceptance gates. [PR #1341 notes](../PRs/1341-credential-handoff-approved-provider-imports.md). **Codex (AI)**

- 2026-11-05: Reconcile latest main into the anonymous/local-first feature while preserving device partitions, independent queues, Builder provenance and Action authorization. Correct selected-origin renderer asset preflight and local CLI renderer configuration/deadlines; retain explicit acceptance gaps. [Integration record](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**


- 2026-10-28 — **Codex (AI):** Correct the global/site Builder acceptance fixture readiness race and strengthen page-observed API and composed-control hit checks. Lint/compilation pass; native acceptance remains incomplete, with the failed run and capacity refusals retained. [Evidence](../artifacts/anonymous-site-editable-2026-10-28/README.md).

- 2026-10-27 — **Codex (AI):** Prepared the opt-in native regression for individually editable nested global/site Builder blocks and documented its isolated run path. Lint and skipped discovery pass; native execution remains pending after a ten-minute headroom wait launched zero browsers. Recorded completed CI/preview checks for the preceding post-delete checkpoint. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-27: Keep pending local post deletions hidden from stale online conversation projections, preserving raw Thing shapes and account retirement. Portal the quote popup so its closed content cannot widen a hidden phone container, and keep the Repost menu positioned against the viewport through scrolling. Final native account/anonymous deletion, queue recovery and settled quote/control checks pass at 1440/390/320px. [PR 1000 detail](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-10-27: Retain exact offline notification queries/pages, add explicit event-preserving retries and scoped cross-tab refresh, and fence cached projections after access refusal or failed cache cleanup. Fix superseded pagination remaining busy, delayed URL updates replacing newer search input, and cold offline account history selecting the wrong source. Mobile floating shortcuts yield to filter controls. Native synthetic-account acceptance, full scrolling and control hit tests pass at 1440/390/320px; hosted head checks remain separate. [PR 1000 detail](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**


- 2026-10-27: Password queue status now distinguishes unread/failed queues from empty queues, preserves known rows through refresh errors, and retires prior account presentation. Fresh isolated API/native and actual-component fault checks pass; [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-27: Record instrumented native instruction paste, undo/redo and
  offline/reconnect acceptance through the normal Settings editor. Exact
  12,002-line paste passed in 2,194 ms without changing source or the performance
  gate; previous slow runs and installed-app acceptance remain separate.
  [PR #1000 evidence](../artifacts/anonymous-local-first-2026-10-27-paste-diagnostic-r2/README.md).
  **Codex (AI)**

- 2026-10-27: Scope explicit offline audio originals to the workspace identity,
  validate canonical bytes and fence playback/downloads across track and account
  transitions. Native correct-package playback, cold reload and removal pass;
  preserve exact archive/source evidence and prior failed fixture attempts.
  See the [PR 1000 checkpoint note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-27: Label retained account Search results as partial snapshots and keep
  previous-query provenance after failed refresh. Native People/Subspace/Thing
  offline, logout and desktop/mobile status checks pass. Separate normal post
  privacy/body editing passes completed-save reload and private reconnect without
  a product change. [PR 1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-10-27: Add durable account suite receipts and canonical identity adoption,
  with atomic server installation, frozen retries and explicit conflict recovery.
  Real isolated API and normal offline/reconnect/recovery UI acceptance pass,
  including old-ID lookup and reviewed settled-write recovery regressions.
  Mobile conflict rows and vault controls remain usable at 320px; sandboxed
  66 MiB vault cold reload/download passes. Large-note memory diagnosis remains
  separate. Capability tests distinguish the published suite-install version
  from existing clients' minimum requirements after the 1.7.0 addition.
  Native Component queue acceptance now verifies dependency ordering, unchanged
  lost-response retries and revision-checked updates through the normal worker.
  [PR 1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- 2026-10-27: Offline account suites reconcile canonical identities; saved Component dependencies and lost-response recovery pass native queue acceptance. Normal-composer posting/draft independence now also verifies the immediate editor snapshot, exact rich text and duplicate prevention. Isolated native checks additionally verify mail account-retirement privacy and offline account Home theme/algorithm recovery with private reconnect. Account-feed acceptance now covers partial visited-page membership, cold offline reload, cursor reconnect and logout isolation. Instruction/vault evidence distinguishes passing checks from unresolved performance and wider device/provider acceptance. [PR 1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- **Codex (AI), 2026-10-27:** Add known-length ZIP64 Blob export and refuse the
  observed Node Blob 4 GiB crash boundary before reads or inflation. Preserve
  canonical validation, checksums, cancellation and consumer limits. Record
  isolated large-file evidence and the still-open native paste diagnosis in
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-27 — Negotiate larger remote Thing bundles through metadata-only
  import/export and pinned original streams, preserving upload quotas, ownership,
  atomic binding and anonymous renderer limits. Add an isolated real-byte
  multipart/ZIP/copy fixture. Verification and remaining limits are in the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- **Codex (AI), 2026-10-27:** Separate local Blob archive capacity from existing buffered/account transfer budgets, with safe integer validation, real ZIP32 boundary checks and bounded manifest discovery. See [PR #1000 transfer notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#local-blob-archive-capacity--27-october-2026) for verification and remaining acceptance.

- **Codex (AI), 2026-10-26:** Replace account theme/algorithm creation count ceilings with canonical byte-quota admission and negotiated bounded owned-list pagination. Preserve empty cursor pages, identity fencing, legacy lists and versioned focus-token History. Extend isolated gateway acceptance beyond the old counts. See [PR #1000 capacity notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#owned-profile-creation-and-paged-lists--26-october-2026).

- 2026-10-26: Add negotiated theme/algorithm catalogue streams with one home
  snapshot, validated completion and atomic scoped device admission. Isolated
  Chromium and built owner/gateway HTTP checks pass; creation/write capacity,
  live snapshot races and full native UI remain open.
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**


- 2026-10-26: Reconcile PR 1000 with develop's environment gateway while retaining
  offline test coverage and safe notification links. Built acceptance verifies
  branch-local draft-preview bytes/CSP, social-card GET/HEAD, authenticated
  forwarding and independent disposable databases.
  [Integration evidence](../artifacts/anonymous-local-first-2026-10-26-develop-integration/README.md). — Codex (AI)
### 2026-11-05
- Accept canonical zero-byte file entries in the native sync cloud change feed
  without relaxing multipart fingerprint checks for nonempty files. The signed
  installed two-way download exposed the validator mismatch after PR #1352.
  — Codex (AI)
- Serve verified zero-byte attachment objects through the authenticated byte-cache route even when storage returns no stream (`api.attachment-content` 1.17.2). Extend the disposable Mac paged fixture with nested mixed-size files, explicit synthetic resource limits, and per-phase/native/HTTP timing while keeping installed sync state separate. [PR #1352 details](../PRs/1352-codex-sync-large-folder-performance-fix-empty-attachment-reads-and-validate-mixed-large-folder-sync.md). — Codex (AI)
- Add account-scoped connector confirmation controls in Settings → Connections,
  staged large mutation plans, paged signed review and single-use receipts.
- Let saved map elements compose their markers from ordinary editable child
  blocks and saved Components; preserve marker focus and expose authored detail
  reveal behavior. Private application definitions stay in saved Things.
- Make the private-app/framework boundary explicit in repository AI guidance.


- 2026-11-05: Add opt-in page-local query selection, editable upload blocks and map marker icons, labels, icon lists and attachment avatars. Numeric Thing summaries support automatic ordering across complete authorized lists. Private Routes authoring and deployed acceptance are tracked separately. — Codex (AI)

- 2026-11-04: Repair sync resource freshness and local-idle status, accept measured CPU scopes, and retain source-device observations across dashboard closure and app restarts. Add editable Live, recent-window and custom-range views with explicit sample coverage and gaps; remote history negotiates `api.devices-sync-control` 1.4.0. Details: [PR #1340](../PRs/1340-codex-device-sync-history-device-resource-history.md). — Codex (AI)
- 2026-11-04: Consolidate filesystem indexing and database code into the local `filesystem-indexer/` Rust workspace. Commander, native sync and iOS builds reference the same engine, with scoped inventories, cache reuse, paginated PhotoKit observations and cancellation coverage. Installed acceptance is tracked in the [PR #1327](../PRs/1327-codex-shared-rust-index-sync-share-one-rust-filesystem-engine.md). **Codex (AI)**
- 2026-11-04: Accept Codex's shared OAuth client with its issuer-bound loopback callback so the Thingtime MCP login reaches consent. **Codex (AI)**
- 2026-11-04: Keep password catalogs searchable through slow background refreshes with one inline loading indicator, cancellation and retry. Offer saved AWS root, console and portal logins on the verified AWS sign-in origin, bring opened password editors into view, and project only explicit login identifiers. Extension 0.4.3; password capability 1.8.0. Add the seamless loading policy to repository guidance. [PR #1338 notes](../PRs/1338-codex-password-loading-search.md). **Codex (AI)**
- 2026-11-04: Add an editable two-column device dashboard with CPU, RAM, disk capacity/activity and network gauges in the device page and quick view. Device links open the device page by default; file sync remains a separate section and destination. Native Mac measurements negotiate device contracts 1.14.0; missing data stays unavailable and legacy BSON snapshots retain readable, retry-compatible state. [PR #1330 notes](../PRs/1330-device-dashboard-gauges-device-resource-dashboard.md). **Codex (AI)**
- Save independently encrypted named auth connections for the same external account, select allowed operations, and use or reconnect an exact connection. **Codex (AI)**

- 2026-11-04: Give the password fields editor a distinct sibling React key so typing, focus refreshes and metadata reconciliation retain one editor. Extend the actual-manager browser regression to cover per-character changes, focus, Copy and duplicate-key warnings. — Codex (AI)

- 2026-11-03: Add explicit Copy controls to masked password drafts with safe clipboard feedback, keeping passkey signing fields excluded. Keep browser account choosers accessible inside website modals, explain stale-extension reload recovery, and normalize saved bare Website hosts consistently while retaining exact HTTPS-origin/session verification (`api.passwords` 1.6.1, extension 0.4.1). Synthetic desktop/mobile acceptance and release limits are recorded with the PR. — Codex (AI)

- 2026-11-03: Permit the exact built-in Thingtime and Dev Thingtime FedCM authorities in the shared application connection policy, keeping client selection and CSP origins together. Cover emitted Vercel headers and unchanged browser-extension identity forwarding; live browser acceptance remains pending. — Codex (AI)
- 2026-11-03: Connect the browser password workspace to existing Thingtime sign-ins, add an account popup and account switching, and clear stale previews and requests across identity changes. Discover password icons from saved Website fields in order through an authenticated, revision-bound PNG adapter with public-address checks; preserve custom icons and editable cards. See [release verification](../PRs/1315-codex-password-website-icons-extension-accounts.md), [extension accounts](../docs/browser-extension-accounts.md) and [password manager](../docs/password-manager.md). — Codex (AI)
- 2026-11-03: Add per-folder directional transfer summaries, shared device resource controls and lossless Mac symbolic-link sync/Timeline export with recoverable filesystem fallback. Source/fixture verification and installed/production acceptance are tracked separately in [PR #1216 notes](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md).

- 2026-11-03: Verify native file edits through Timeline version selection, lost-reply restore replay and a restarted Mac adapter back to independently hashed local/cloud bytes. Keep signed installed UI and automatic scheduling acceptance separate. [PR 1216 details](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-27: Install merged PR 1216 source `48925abc`; strict/deep signature and unchanged designated requirement passed. DJ DODA resumed across the update and window reopen; Home remained paused with its source grant absent. Full synthetic acceptance still awaits fresh native pairing confirmation. Exact-commit preview returned HTTP 200; CI remains mixed, not green. [PR 1216 details](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-26: Add an explicit isolated installed-sync fixture bootstrap: canonical admin registration, one supervised API restart preserving its private database/session, and private-only upload approval for an exact UI-registered non-admin account. Ordinary launches retain existing behavior; real installed transfer acceptance remains separate. **Codex (AI)**

- 2026-10-26: Replace expanded folder-sync panels and Home presets with generic,
  individually editable folder cards. Preserve drafts across disclosure changes
  while stopping hidden progress work. New Mac connections can retain their
  authorized absolute source hierarchy as private Folder Things; existing
  destinations stay unchanged. Native location metadata requires Mac 1.15.0
  and, remotely, sync-control 1.1.0. [PR 1216 details](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-26: Report terminal cloud-sync 403 failures with bounded operation and
  policy codes; add isolated-viewer refusal diagnostics with a single safe
  preflight recovery. Document upload approval as a fixture prerequisite.
  Native pairing, folder permissions and paused-state recovery passed; actual
  transfers remain unverified. [PR 1216 details](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-26: Align the native Mac pairing capability limit with the server's
  128-entry contract. Macs advertising 65 capabilities previously failed after
  native approval and server preparation. Add signed-claim and rejection
  regressions; installed acceptance remains in progress. [PR 1216 details](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-26: Add an opt-in native test viewer for the existing private sync
  acceptance browser, with masked transient credential entry and fixed
  origin/task/session/tab controls. [Acceptance runbook](../docs/installed-sync-acceptance.md).
  Correct Electron 43 entry detection so the viewer opens; its 11 focused tests
  and real disposable browser sign-in pass. Installed transfers remain a
  separate acceptance check. **Codex (AI)**

- 2026-10-25: Add a private browser/backend relay for signed-Mac sync acceptance,
  with exact loopback authority, lease fencing and bounded private diagnostics.
  Native folder selection now passes; end-to-end transfer acceptance remains
  tracked separately. [PR 1216 details](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-25: Preserve the negotiated remote sync-control capability in the Mac
  host and repair fresh-worktree dependencies before desktop resource staging.
  Added native-host regression coverage. Installed acceptance is recorded in
  [PR 1216](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

- 2026-10-23: Make owned-device folder sync settings available in web browsers,
  including offline edits, and relay live folder access, transfer/automation,
  conflict, recovery, progress and priority controls to the installed app.
  Private leased requests preserve device-owned execution and account boundaries.
  [Contract](../docs/browser-device-sync.md) and [PR 1216 validation](../PRs/1216-codex-browser-device-folder-sync-make-device-folder-sync-manageable-from-any-signed-in-browser.md). **Codex (AI)**

### Deployment request cost controls

- 2026-11-13: Repair only the built gateway acceptance harness for Nitro's MongoDB driver factory export and compatible gateway feature versions. Keep actual driver instrumentation, major-version refusal and transport assertions; runtime behavior is unchanged. **Codex (AI)**

- 2026-11-13: Preserve the Status footer's Branch target while identifying exact platform 401/403 responses as authentication required. Keep diagnostics anonymous, refuse redirects and bound response bodies/fallback by one deadline. No preview-access bypass is introduced. **Codex (AI)**

- 2026-11-13: Forward optional exact preview-retirement IDs and a typed dry-run
  flag to the already-merged protected controller. Preserve ordinary event
  defaults; keep policy/credential checks and deletion in the protected job.
  Add caller-contract coverage and dry-run-first rollout notes. Remove the
  obsolete standalone promotion runner already forbidden by that contract;
  promotion remains in the protected controller. **Codex (AI)**

- 2026-11-13: Add server-only automation support for protected preview gateways,
  conditional exact-origin capability discovery, bounded publication reads with
  visible degraded/retry state, and cancellable device polling/state retries.
  Preserve signed gateway admission, account isolation and committed-write
  reconciliation. Deployment-protection activation remains a separate live
  rollout gate; no hosting migration. See [PR 1502 validation](../PRs/1502-codex-vercel-cost-reduction-reduce-preview-request-costs.md)
  and the [cost-control checks](../TESTING.md#request-cost-controls-13-november-2026).
  **Codex (AI)**
- 2026-11-13: Keep PR preview environment-gateway discovery and signed relay working under Vercel deployment protection; reject spoofed or reflected bypass headers. Bump `api.environment-gateway` to 1.1.1. **Codex (AI)**

- 2026-10-26: Reconcile PR992 with develop `cd6f8b8ab`: retain Connections2, gateway1.1's proxy default, explicit dedicated policy and Vercel fail-closed admission. Preserve signed OAuth fixtures and a bounded ten-port compiled acceptance runner. Canonical gateway/Connections rollout remains separate. [PR992](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md). — Codex (AI)

- 2026-10-26: Integrate canonical gateway ownership, signed origin-preserving relays, Mongo admission/draining and durable index readiness into PR992. Keep all six Connections contracts at major2; test restored frontend callbacks, exact data-environment vault selection and rotating refresh isolation. Roll out a compatible canonical backend before follower-dependent actions; current major1 refusal is expected. [Details](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md#environment-gateway-integration--26-october-2026). — Codex (AI)

- 2026-10-26: Resolve Connections OAuth clients and callbacks from the encrypted server vault by exact origin and explicit data environment, bind pending/saved grants, and reject ambiguous configuration and refresh races. Old unbound grants require reconnect; real provider acceptance remains pending. [PR 992 details](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md). **Codex (AI)**

- 2026-10-23: Make service/account cards, credential forms and Connections tools individually editable in Builder; keep secrets in transient form state and out of request logs. Reconcile current develop, assign distinct capability versions for uncapped writes, and preserve saved-service pagination. Current provider configuration and validation evidence are recorded in [PR 992](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md); real-account acceptance remains open. **Codex (AI)**

- 2026-10-26: Integrate the reviewed environment gateway and dedicated connection policy into develop while preserving newer develop changes. Built sandboxed API acceptance and contract tests pass; canonical-owner activation remains pending. [PR #1224 details](../PRs/1224-codex-gateway-develop-integration-environment-gateways-and-dedicated-policy.md). **Codex (AI)**

- 2026-10-26: Add the server-only `THINGTIME_MONGODB_CONNECTION_MODE` override for `proxy` or opt-in `dedicated` MongoDB connections, with a branch-bundled default. Document the audited preview/develop database relationship, proposed gateway mapping and gradual pool draining; gateway activation remains pending. **Codex (AI)**

- 2026-10-26: Forward public social cards and generated docs through the local Vite proxy; verify root docs GET/POST through the actual Vite server as well as built Nitro. [Details](../PRs/1221-codex-environment-api-gateway-centralize-environment-api-gateways-and-index-readiness.md). **Codex (AI)**

- 2026-10-26: Add explicit per-environment API gateway ownership, signed origin-preserving forwarding, safe pool draining and bounded shared index-plan readiness. Branch frontends use the selected environment backend; live alias acceptance remains pending, and older preview deployments may age out naturally. [Details](../PRs/1221-codex-environment-api-gateway-centralize-environment-api-gateways-and-index-readiness.md). **Codex (AI)**
- 2026-10-26: Pin the two private instruction-transfer schemas to empty public
  projections and assert their protected CRUD classification. Repair the three
  schema assertions found by Web CI; all 277 schema checks pass locally.
  Verify private instruction legacy refusal through the authenticated browser
  path; the isolated protocol check passes without changing cookie security.
  [PR 1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-26: Make sealed instruction recovery linear in inventory and selected
  content instead of rescanning for every part; preserve exact-byte, owner and
  generation validation and refuse inflated counts before large allocations.
  Update the recording model-routing contract and verify instruction validation
  uses the provider's selected model. [PR 1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-26: Add resumable owner-fenced account instruction storage and versioned sealed backup recovery with bounded immutable transfers, transactional revision commit, retention cleanup and 96 KiB ordinary-inference working set. Inference metering boundary checks pass 9/9; isolated packaged-app instruction acceptance failed at 12,000-line paste/undo, with installed macOS acceptance still open. See [PR 1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#resumable-account-instruction-transfer--26-october-2026). — Codex (AI)

- 2026-10-26: Make disabled MCP card crops extractable with explicit result metadata, reject duplicate viewport dimensions before launch, and withhold artifacts after truncated worker output. Artifact extractor regressions now run in the default MCP suite. [PR 1000 evidence](../artifacts/anonymous-local-first-2026-10-26-mcp-options/README.md). **Codex (AI)**

- 2026-10-26: Prevent repeated instruction saves from stacking the same editor’s success notifications. Native clipboard/undo/save/reload now covers 12,002 hard lines; saved profile Actions pass through the normal offline Run button with retained history and responsive checks. [PR 1000 follow-up evidence](../artifacts/anonymous-local-first-2026-10-26-followup-final/README.md). **Codex (AI)**

- 2026-10-26: Integrate isolated native rendering into the existing Thingtime MCP, verify real agent artifacts and owned cleanup, correct read-only discovery metadata and the stale Nav acceptance assertion. The unified render tool passes from this Codex desktop chat; exported JSON round-trips through current transfer validation and PNG metadata/hashes match. Invalid JSON and a missing crop return zero artifacts. Cleanup inventory found no resources created by these calls since the source commit; three older volumes were preserved. Installed macOS-app, exact-head CI/preview, native-paste and broader local-first acceptance remain open. [Desktop-host evidence](../artifacts/anonymous-local-first-2026-10-26-desktop-mcp/README.md) and [PR 1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). **Codex (AI)**

- **2026-10-25 — Comment acceptance CI:** repair the harness to use selected-Character clients and cover independent draft/content failures. No production handler changed. Feed checks pass 96 with one existing skip; exact-head CI is separate. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- Shared Copy negotiates original-byte streaming for larger files, with exact receipts, final access checks, bounded progress/cancellation and atomic local import.

- **2026-10-25 — Anonymous/offline continuation:** connect shared copies and
  dedicated theme/algorithm browser Actions to device completion; add private
  deleted-design History recovery and a restricted render-only MCP launcher.
  Standalone file annotation/deletion Actions retain canonical responses and
  transactional library guards. Oversized account instructions stay local without
  repeated guaranteed refusals. Reconcile develop contracts and isolate workflow
  discovery from generated preview bundles. Update compatible MCP dependencies;
  the production dependency audit now reports zero findings. Local, host, CI and preview evidence remain separate in the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-25: Reconcile local-first and media storage contracts as Things 1.42.0
  and update 1.13.0. Preserve transfer title contracts and negotiate the combined
  versions before durable deletion receipts or atomic attachment edits. — Codex (AI)

- 2026-10-23: Keep account file annotation and folder placement syncing when upload
  completion safely normalizes the file MIME. Reconciliation uses the verified
  same-file receipt, preserves the original local MIME and retry identity, and
  still refuses later content or ownership changes. — Codex (AI)

- 2026-10-23: Add dedicated local theme/algorithm History restore, undo and merge;
  scoped device feeds; accurate inherited audience labels; and composer clearance
  for the floating assistant. Remove obsolete local editor/provider/import caps,
  retry theme reads on reconnect, and support local bulk Action copy/move/delete.
  Copy complete account files offline through the normal importer and recheck
  source availability in the commit transaction. Separate transfer files no longer
  share one aggregate admission budget. Support offline URL gallery attachments,
  drafts/templates and mixed transfers through the existing media journal, with
  idempotent link registration/deletion and bound-file annotations. Negotiate
  link 1.1.0 and deletion 1.8.0 contracts. Preserve protected writers and independent
  account queues. Fresh native JSON/PNG,
  isolated-browser evidence and remaining gates are in [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
  — Codex (AI)

- 2026-11-03: Give saved password card account/type subtitles the readable card foreground, preserving individually editable layouts and custom colors while upgrading the prior default subtitle color. — Codex (AI)

- 2026-11-03: Add the browser password workspace with account previews, explicit autofill, local QR scanning and exact popup return; shared timed/Never confirmation preferences and per-entry overrides; supported native verification reuse and tree/provider branding. OS-required verification remains enforced. [Release details](../PRs/1309-codex-password-verification-preferences-password-workspace.md). — Codex (AI).

- 2026-11-03: Group the admin MongoDB overview by deployment, separating observed in-use/idle connections from modeled monitoring and handshake overhead. Explain warm runtimes, pool retention and cumulative API-feature use through editable details; preserve custom layouts and unknown telemetry. See [connection inventory](../docs/mongodb-connections.md) and [PR 1307 verification](../PRs/1307-codex-mongodb-deployment-overview-explain-mongodb-connections-by-deployment-and-api-feature.md). **Codex (AI)**

- 2026-11-02: Reuse the official Thingtime tree across password manager, browser extension and native host/provider surfaces; preserve editable saved layouts, package extension 0.2.1 icons and native 1.0.7/build 8 resources, and cover actual excluded-registration return routing in isolated Chrome. Website-controlled passkey artwork remains independent. [Details](../PRs/codex-passkey-registration-save-tree-branding.md). **Codex (AI)**

- 2026-11-02: Explain site-declined duplicate passkey registrations with terminal native/browser recovery, preserve existing keys, expose safe native request counts, and recheck site exclusions before retained-key retries. Verify independent encrypted same-account record storage through disposable real API handlers.

- 2026-11-02: Add editable admin MongoDB connection-source cards, canonical-client pool telemetry, private expiring runtime snapshots, explicit freshness and optional database-reported totals. Keep incomplete attribution visible and reuse existing clients without polling other deployments. [PR 1300 verification](../PRs/1300-codex-mongodb-connection-inventory-admin-connection-attribution.md). **Codex (AI)**

- 2026-11-02: Expand the browser extension into a resizable, single-window workspace with Overview, Requests, Config and Help; persist opening size/text preferences and bind diagnostics to the toolbar-selected document with stale-read fencing.

- 2026-11-13: Keep PR preview environment-gateway discovery and signed relay working under Vercel deployment protection; reject spoofed or reflected bypass headers. Bump `api.environment-gateway` to 1.1.1. **Codex (AI)**

- 2026-10-30: Add retained, distinctly named Thingtime development app workspaces with independent dependencies, encrypted profiles, managed local replicas and process ownership. Development stays separate from the stable installed app; see [PR details](../PRs/codex-mongo-preview-cleanup-preview-retention.md#retained-development-app--30-october-2026). **Codex (AI)**

- 2026-10-30: Add individually editable, private saved Builder blocks for shared Admin preview-retention and PR-liveliness sections with revision-guarded saves, explicit capability negotiation and signed fresh controller policy reads. Preserve deployments on unavailable policy; product gateway rollout precedes controller rollout. Shared Builder overlay chrome keeps floating launch buttons off inspector inputs and restores them on close. Native capability discovery targets the selected API and immediate remounts discard aborted negotiations without weakening origin checks. Preserve the review-bot stored-policy error correction with admin capability 1.0.1. Supported lazy WASM initialization restores Nitro startup while retaining real engine asset URLs. [Details](../PRs/codex-mongo-preview-cleanup-preview-retention.md). **Codex (AI)**


- 2026-10-29: Restore Add for long custom emoji combinations, retain unfinished
  reaction-picker input after dismissal, and append nine recent choices to the
  quick reaction popup. Reuse shared validation and account-scoped reaction
  history with responsive wrapping and real API/browser regression coverage.
  [PR #1290 delivery notes](../PRs/1290-codex-emoji-picker-drafts-recents--fix-custom-emoji-add-drafts-and-recents.md).
  **Codex (AI)**

- 2026-10-29 — **Codex (AI)**: Add a transactional 100 MiB pending-accounting budget for trusted unlimited accounts, durable leased recovery, source-aware release health and structured storage incident logs. Add pre-merge, production alias and scheduled runtime checks through the protected controller. See [storage recovery](../docs/storage-recovery.md). Details: [PR #1289](../PRs/1289-storage-ledger-release-guard.md).

- 2026-10-29: Add invitation previews and optional recipient profile suggestions. Discover app-route preview defaults automatically from the real router, support optional route-local overrides, and infer supported anonymous saved-page copy/photos without per-page metadata registration. Share those projections through `api.social-previews` 1.1.0 and branded PNGs through `api.social-card` 1.3.0, preserving canonical ACLs, managed-photo version checks and exact Thingtime brand assets. Deployment/live acceptance remains separate; [PR 1287 details](../PRs/1287-invite-previews-profile-choice-shared-branded-social-previews.md). **Codex (AI)**

- 2026-10-29: Restore the original browser tab before explicit native passkey fallback starts WebAuthn; approval-page cancellation returns consistently while background opt-out/cancellation stays non-disruptive.

- 2026-10-29: Restore successful browser passkey approvals to the exact requesting tab/window before the site handles its response.

- 2026-10-29: Add privacy-safe browser passkey hook diagnostics and native empty-request site/count details to identify missed Thingtime routing without changing permissions or credential matching.

- 2026-10-29: Restore repeated child insertion in populated Builder parents,
  add above/below/left/right insertion, and replace overlapping nested title
  chips with a shared ancestor breadcrumb. Add an editable block-structure
  dialog whose page/parent/block views select the real inspector target.
  [Implementation and acceptance](../PRs/1284-codex-builder-nested-blocks-fix-nested-builder-insertion-and-add-block-structure-navigation.md).
  **Codex (AI)**
- 2026-11-13: Keep PR preview environment-gateway discovery and signed relay working under Vercel deployment protection; reject spoofed or reflected bypass headers. Bump `api.environment-gateway` to 1.1.1. **Codex (AI)**

- 2026-10-29: Identify Builder-authored Things through the existing schema array, open owned Builder Things in their editors, and add shared Open in Builder / Open live page menu actions while preserving view/share links and ordinary Thing navigation. [PR 1280 details](../PRs/1280-codex-builder-thing-navigation-open-builder-things-in-their-editors.md). — Codex (AI)
- 2026-10-29: Localize the native AutoFill host name as Thingtime while preserving its installed filename and identity; verify bundled localization rather than raw plist branding alone.

- 2026-10-29: Unify native and optional browser-provider display naming as Thingtime, verify matching branded bundles, and present native macOS passkey setup and discovery before optional browser interception.

- 2026-10-29: Recover native Password AutoFill linking for an enabled provider, preserve explicit disconnect and independent account links, explain local HTTPS requirements, and install matching standalone/nested companions.

- 2026-10-29: Restore shared Apple file publication and recovery on older host
  kernels while retaining path, symlink, identity and content protections.
  Cover the unsupported rename-flag retry and include FileSync changes in
  automatic iOS releases. [Release evidence](../PRs/1272-codex-ios-all-share-types-add-ios-share-destination.md).
  **Codex (AI)**

- 2026-10-29: Split the historical-file export test fixture into typed JSON
  sections so Xcode 26.2 can check it without exhausting expression inference.
  Preserve the fingerprint bytes and all five export regressions. **Codex (AI)**

- 2026-10-29: Type native upload progress expectations explicitly as 64-bit byte
  counts so the Xcode 26.2 TestFlight regression build compiles. The existing
  ordered-progress assertion remains intact. **Codex (AI)**

- 2026-10-29: Add the native iOS Thingtime share destination for source-provided
  text, links, media, documents, folders and custom types, with local atomic
  batches, cancellation and retry. Include the extension in TestFlight signing
  and archive verification, and add real system-sheet byte checks. Native
  installation is required; a web deployment cannot add the destination.
  [Verification and delivery boundaries](../PRs/1272-codex-ios-all-share-types-add-ios-share-destination.md).
  **Codex (AI)**

- 2026-10-28: Add private MCP task reporting with an independent delegation
  permission, distinct task Characters, saved workspace Actions, guarded retries
  and exact record readback. Existing Things connections require explicit
  reporting authorization. See [setup and acceptance](../docs/agent-reporting.md).
  [Validation and delivery boundaries](../PRs/1270-codex-mcp-private-reporting-private-agent-task-reporting.md).
  **Codex (AI)**

- 2026-10-28: Extend editable Mapbox viewports with cursor-paged favourite and route sources, numbered route stops, query selection and route-scoped transient geometry. Expose current runtime fields to ordinary page blocks so persistent maps can sit outside draft-resetting source panels. Saved app definitions remain private Things. **Codex (AI)**

- 2026-10-28: Restore saved Action buttons and row form submissions in expanded editable Builder collections. The live page uses the canonical delegated Action handler once per gesture; Builder edit mode remains inert. **Codex (AI)**

- 2026-10-28: Restore saved Action data in live collections after expanding Components into editable Builder blocks; collection controls remain inert while editing. **Codex (AI)**

- 2026-10-28: Resize saved Mapbox maps when their containing Builder layout changes, including the Thingtime drawer opening and closing. The canvas now follows the map region without reloading tiles or persisting route results. **Codex (AI)**

- 2026-10-28: Serve the saved Builder map's official Mapbox GL JS npm distribution and CSS as same-origin assets, and permit only Mapbox service and events connections in the strict application CSP. Add production CSP regression checks after live SDK loading was blocked. Provider-backed map rendering still needs deployed-origin acceptance. **Codex (AI)**

- 2026-10-28: Add owner-scoped Mapbox address lookup and route optimization plus an editable map viewport for saved Builder apps. Credentials stay in Vault; navigation results remain transient under provider terms. Live app acceptance pending. [Details](../PRs/1260-codex-thingtime-route-planner-support-editable-mapbox-route-planner-apps.md). **Codex (AI)**

- 2026-10-27: Native Password AutoFill now reports safe progress and recovery categories, retains registration identity across retries, fences stale requests and reads complete paginated catalogs. Display the macOS provider as Thingtime without changing credential-store identities; add isolated native build overrides, a shared editable Connect/Disconnect control backed by read-only device status, and automatic device verification after OS-picker selection. Real GitHub creation was user-confirmed; installed status controls and the final automatic-start provider remain separate acceptance. [Details](../PRs/1258-codex-native-passkey-repair-20261027-fix-native-passkey-recovery-and-thingtime-provider-naming.md). **Codex (AI)**

- 2026-10-27: Add Password manager navigation/settings and an opt-in Chromium
  passkey extension with editable website approval, fresh password verification,
  origin/RP fences and durable vault readback. Document fork-safe ZIP setup and
  real-data regression checks; Firefox, Safari, mobile and native-provider
  acceptance remain separate. **Codex (AI)**

- 2026-10-27: Add native desktop View menu zoom and focused-window Command/Control `+`/`=`/`-`/`0` shortcuts, sharing one zoom path while preserving text editing and preventing duplicate menu/renderer handling. Add focused and real Electron host regressions. [Validation and delivery](../PRs/1253-mac-dev-production-policy.md). **Codex (AI)**

- 2026-10-27: Update Mac development delivery guidance to retain a separate development app for testing and usage, and gate stable Thingtime installation on a newer version containing a Mac feature merged into `main`. **Codex (AI)**

- 2026-10-27: Admit the reviewed Darwin kernel-group verification fix and bounded trusted failure diagnostics for the native compile runner. Preserve default inert preflight, immutable pinning, network denial, and separate hosted/native acceptance gates. **Codex (AI)**

- 2026-10-27: Pin the native compile listener to the independently reviewed process-lifecycle repair: verified numeric identity drops, bounded watchdog readiness, separate denial-probe deadlines, and readable failure evidence. Hosted preflight and full native acceptance remain open. **Codex (AI)**

- 2026-10-27: Default the owner-gated native compile listener to an inert isolation preflight and require an explicit mode choice for candidate compilation. Keep immutable controller pinning and record hosted transport/denial/cleanup gates separately from native and installed-device acceptance. **Codex (AI)**

- 2026-10-26: Preserve explicit saved or embedded render Components when typed Posts and comments are created or edited. Honor the outer declaration in nested Post embeds, negotiate the additive write contracts, and cover real typed-Post repair/readback in feed and sidebar acceptance. Existing saved content still needs an explicit renderer assigned. **Codex (AI)**

- 2026-10-26: Add a contextual **➕ Add +** row to both drawer lists and support arbitrary-depth nested menus in the existing lower section. Preserve ancestor navigation, editable saved templates and existing links; expose parent selection and sibling ordering in drawer settings. **Codex (AI)**
- 2026-10-26: Let initial and foreground resource refreshes reach a local API
  even when the browser reports offline. Subspace embeds now get their first
  request without weakening network isolation; offline background polling stays
  paused. Regression and related suites pass 779 tests. [Verification](../PRs/1223-codex-gateway-dedicated-connections-route-dedicated-branches-through-the-environment-gateway.md). **Codex (AI)**
- 2026-10-26: Configure production, develop and shared preview gateway targets;
  verify their origin-scoped manifests and root-data routes while preserving
  existing aliases and credentials. Integrate the canonical Thing renderer
  from main for subspace embeds. Verify dedicated branch reads and rejection of
  incoming gateway relays; identify the exact-origin allowlist correction needed
  for ordinary PR aliases. [Rollout and verification](../PRs/1223-codex-gateway-dedicated-connections-route-dedicated-branches-through-the-environment-gateway.md). **Codex (AI)**
- 2026-10-26: Replace the legacy UUID hook's insecure random source with Web Crypto while preserving its mount-time lifecycle. The main delivery includes only the owned zero-baseline changes from PR 1228. **Codex (AI)**
- 2026-10-26: Render data Things through an explicit saved Component pointer or
  embedded Component definition, with an opt-in data inspector and independent
  Component access checks. Keep type aliases out of explicit renderer selection
  and document the authoring contract in global and repository AI guidance.
  Preserve native child controls inside transient Action layouts and prevent
  hidden content containers retaining horizontal scroll after data inspection.
  [Verification and limits](../PRs/1227-thing-render-components.md). **Codex (AI)**
- 2026-10-26 — **Codex (AI)**: Add editable password generation with configurable
  rules and source-linked presets, encrypted entry-icon metadata with upload/URL
  controls, and a native passkey setup guide. Password capability is 1.3.0;
  isolated generator, icon and HTTP checks cover the new boundaries.
  [PR #1231 details](../PRs/1231-codex-password-generator-passkeys-add-editable-password-generation-entry-icons-and-passkey-setup.md).


- 2026-10-26: Match custom drawer links and the final inline **➕ Add +** row to Thingtime navigation. Move menu layout editing into Settings and save the editable menu template as a private webpage Thing while retaining legacy device layouts. [Details](../PRs/1226-codex-drawer-renderable-row-match-the-final-add-drawer-row.md). **Codex (AI)**
- 2026-10-26: Align shared native selects with Thingtime surfaces and radii; replace the black focus outline with a contrasting pink border and soft pink-to-violet glow. Theme Studio can customize both glow colours, softness and strength, including no glow. Add isolated desktop/mobile, light/dark and theme-editor save/reload coverage. **Codex (AI)**

- 2026-10-26: Reconcile PR996 with develop `cd6f8b8abc94270980bac216da2412ffef8578b1`: preserve gateway 1.1.0 fail-closed deployment policy, password 1.2.1 compatibility, deterministic lease renewal and isolated proxy/dedicated acceptance. [PR996 evidence](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md). **Codex (AI)**

- 2026-10-26: Integrate the canonical environment gateway into PR996: signed per-operation forwarding, fail-closed Mongo admission, promotion/rollback draining, guarded warmup and durable index readiness/recovery. Preserve password contract 1.2.1 and reject incompatible gateway operations. [Runbook](../docs/environment-api-gateway.md). Deployed/native acceptance remains separate. — Codex (AI)

- 2026-10-26: Add independently editable nested properties for imported
  structured password fields, transient private labels and preserved custom
  Builder layouts. Keep unsupported or unsafe JSON intact and reject stale
  property bindings. [PR #996 details](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).
  **Codex (AI)**

- 2026-10-26: Recover exact-head PR #996 and #992 develop previews by adding an
  encrypted bootstrap scoped only to custom develop; preserve all 74 existing
  environment-variable metadata records and production settings. Verify live
  page/root-data/manifests without a shared gateway rollout or real-account
  credential creation. [Audit](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md#develop-preview-publication-recovery--26-october-2026).
  **Codex (AI)**

- 2026-10-26: Make native passkey interoperability a network-denied macOS gate
  for password tests and provider builds, with private temporary cleanup and real
  verifier tamper regressions. OS/provider ceremonies remain separate.
  [PR #996 details](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).
  **Codex (AI)**

- 2026-10-26: Remove QR upload byte/pixel rejection caps; scan large images in
  cancellable overlapping sections and stop screen sharing before decoding.
  See [PR #996](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).
  **Codex (AI)**

- 2026-10-26: Add native TOTP setup intake and a separate authenticated,
  memory-only editor handoff. The macOS password companion uses normal sign-in
  in an ephemeral web view; editable create/attach/cancel controls preserve
  drafts and require Save. The signed macOS companion appears in Set Up Codes
  In; live setup, fill and physical iPhone acceptance remain pending.
  [PR #996 details](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md). **Codex (AI)**

- 2026-10-26 — **Codex (AI)**: Add individually editable password-field Copy
  controls with masked copying, current-code TOTP handling, fixed feedback and
  scope cancellation. Passkey signing fields exclude Copy. Password suite:
  56 passes, zero skips; all 11 isolated browser groups passed at desktop/mobile
  sizes. Real clipboard, native and production acceptance remain open. [PR #996 evidence](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- 2026-10-25 — **Codex (AI)**: Restore iOS test-target compilation by gating the
  shared live Git oracle to macOS. Verify native password-core checks,
  destination-failure regression logic and the full simulator test build;
  signed-device acceptance remains open. [PR #996 evidence](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- 2026-10-23 — **Codex (AI)**: Make password-manager controls, repeated fields, transfer dialogs, attachments and imported source/history individually editable through saved block templates. Keep decrypted values in transient controls, cancel operations on Builder mode changes, and provide native unlock/retry feedback for failed destination changes. Cloud checks use synthetic data; installed Apple credential acceptance remains pending. [PR #996](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- 2026-10-18: Restore installed desktop password/mail requests by preserving Nitro request interfaces during the selected-origin handoff; add Passwords to sidebar and Commander navigation. See [PR #996 notes](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- **2026-10-18 · Native password provider:** repair Developer ID archive/export, verify the exact signer and bundle-specific AutoFill profiles, and wrap the setup instructions. Signed macOS installation now succeeds; the provider is enabled and connected; OS credential ceremonies require user verification. [PR #996 evidence](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md). — **Codex (AI)**
- 2026-10-26: Integrate the reviewed environment gateway and dedicated connection policy into develop while preserving newer develop changes. Built sandboxed API acceptance and contract tests pass; canonical-owner activation remains pending. [PR #1224 details](../PRs/1224-codex-gateway-develop-integration-environment-gateways-and-dedicated-policy.md). **Codex (AI)**

- 2026-10-26: Add the server-only `THINGTIME_MONGODB_CONNECTION_MODE` override for `proxy` or opt-in `dedicated` MongoDB connections, with a branch-bundled default. Document the audited preview/develop database relationship, proposed gateway mapping and gradual pool draining; publisher implementation, gateway activation and live acceptance remain pending. [PR 1223 details](../PRs/1223-codex-gateway-dedicated-connections-route-dedicated-branches-through-the-environment-gateway.md). **Codex (AI)**
- 2026-10-26: Eliminate existing TypeScript and ESLint errors, enforce a zero-error TypeScript baseline, and reject invalid compiler runs or baseline increases. Repair shared helper typing and behavior, complete unavailable MongoDB health responses, and emit parser-safe generated font data. [Static analysis audit](../docs/static-analysis-baselines.md); [validation and review boundary](../PRs/1228-codex-typescript-zero-baseline-fix-remaining-typescript-errors.md). **Codex (AI)**
- 2026-10-26: Open Things, files and devices with one click; retain modifier/checkbox selection and add hover/focus action controls across browsing layouts and the folder tree. Added isolated real-API browser acceptance with file-byte verification. [Details](../PRs/1230-codex-things-single-click-open-things-and-files-with-one-click.md). — Codex (AI)

- 2026-10-26: Forward public social cards and generated docs through the local Vite proxy; verify root docs GET/POST through the actual Vite server as well as built Nitro. [Details](../PRs/1221-codex-environment-api-gateway-centralize-environment-api-gateways-and-index-readiness.md). **Codex (AI)**

- 2026-10-26: Add explicit per-environment API gateway ownership, signed origin-preserving forwarding, safe pool draining and bounded shared index-plan readiness. Branch frontends use the selected environment backend; live alias acceptance remains pending, and older preview deployments may age out naturally. [Details](../PRs/1221-codex-environment-api-gateway-centralize-environment-api-gateways-and-index-readiness.md). **Codex (AI)**

- 2026-10-26: Add custom drawer links and attached Things, an Add + popup with
  emoji/title/tooltip fields, and drawer settings management. Compose the new
  controls from editable Builder blocks and reuse Commander search. Save, edit
  and remove await durable device storage; retain drafts on failure.
  [PR 1219 details](../PRs/1219-custom-drawer-items-links-and-commander-attachments.md). **Codex (AI)**

- 2026-10-23: Add reusable local-media processing and individually editable Builder intrinsic controls. Compressor Pages and Components are authored directly as saved Things; retain the legacy suite. [Details](../PRs/1164-general-media-compressor-local-images-and-immediate-file-controls.md). **Codex (AI)**

- 2026-10-23: Build Vercel production, custom environments and previews on GitHub
  Actions, upload only prebuilt output, and disable native source builds. Keep
  protected publisher credentials separate from product compilation.

- 2026-10-23: Limit PR 1164 to reusable local-media and editable Builder primitives. Author compressor Pages/Components directly as saved Things; retain the legacy suite and fix capability-compatible file-sync assertions.

### 2026-10-22 — General local compressor

[PR 1164 validation and release notes](../PRs/1164-general-media-compressor-local-images-and-immediate-file-controls.md)

- Add local image compression with bundled WASM codecs, transparency/animation safeguards and truthful size receipts alongside WebCodecs video compression.
- Show file selection on load, keep the selected file while settings change, and support individually editable Builder elements authored directly as saved Things.
- Version intrinsic media storage/resolve contracts and extend the isolated desktop/mobile browser regression; scope WebAssembly compilation permission to the network-disabled media worker.
- 2026-10-23: Make the existing sync change-storm regression observe its trailing
  read instead of racing a five-millisecond timer under CI load. **Codex (AI)**

- 2026-10-23: Preserve the GitHub Actions prebuilt-only deployment migration on develop so future promotions keep native Vercel source builds disabled. See [PR #1206](https://github.com/lopugit/thingtime/pull/1206). **Codex (AI)**

- 2026-10-22: Move device sync configuration off Things home into a dedicated
  device page; keep storage attachments and parent-linked records out of root,
  retain recovery/search access, and preserve private upload provenance before
  bytes are transferred. Add editable activity controls with durable teardown,
  quiet refresh, and measured Electron resource totals. Parent-path isolated
  acceptance passed; installed/deployed verification is pending. [Details](../PRs/1089-codex-device-activity-library-fix-device-sync-placement-generated-parent-paths-and-activity-controls.md). **Codex (AI)**

- 2026-10-22: Add a dedicated editable device sync overview, device double-click/keyboard navigation to saved cloud roots, and collapsed defaults in both device settings presentations. Real-account acceptance pending. [Details](../PRs/1088-codex-device-sync-browser-add-dedicated-device-sync-ui-and-browse-saved-device-files.md). **Codex (AI)**

- 2026-10-21: Add closed upload-batch failure counts to rotated local diagnostics and show negotiated folder-batch/reservation observations through the existing editable readiness status. No retry, authority, receipt or scheduling changes; historical member codes remain unknown. [Details](../PRs/1084-codex-sync-recovery-diagnostics-expose-closed-sync-recovery-diagnostics.md). **Codex (AI)**

- 2026-10-21: Add negotiated parent-first folder metadata batches, refresh immediate parent index stamps on child changes, and retain explicit new target intents when proven-unpublished parents are superseded. Original IDs, unknown-write recovery, canonical placement locks and fresh authority/source fences remain intact. Installed throughput remains unverified. [Details](../PRs/1083-codex-sync-folder-batches-batch-guarded-folder-metadata-before-dependent-uploads.md). **Codex (AI)**

- 2026-10-21: Add negotiated bounded small-file upload batches across durable preparation, original-ID reservations, native source validation and canonical per-file receipts, plus scan-only transient identity recovery. Controlled amplification reduction is verified; practical installed throughput remains unverified. See [PR 1081](../PRs/1081-codex-sync-small-file-batches-batch-independent-small-file-uploads.md). — Codex (AI)

- 2026-10-21: Replace fixed native identity completion spacing with a conservative FIFO burst/rolling budget while preserving every fresh auth/source fence and shared server cooldown. Controlled scheduling improves; installed throughput remains unverified. See [PR 1080](../PRs/1080-codex-sync-identity-budget-allow-bounded-bursts-of-fresh-native-identity-checks.md). — Codex (AI)

- 2026-10-21: Add bounded closed host phase timings and distinguish native identity admission from HTTP duration. Best-effort asynchronous diagnostics preserve all transfer/auth/source/receipt behavior; installed bottleneck evidence remains pending. See [PR 1079](../PRs/1079-codex-sync-phase-timing-measure-closed-native-sync-request-phases.md). — Codex (AI)

- 2026-10-21: Show supported upload-priority readiness through existing saved progress: trusted adapter gate, preference revision, legacy proof cursor and last checked candidate/blocker. Individually editable labels preserve custom progress layouts; scheduling/migration and installed Home cause remain unchanged/unverified. See [PR 1078](../PRs/1078-codex-sync-priority-readiness-show-saved-upload-priority-readiness.md). — Codex (AI)

- 2026-10-21: Expose exact completed-PUT payload samples through Mac upload 1.1.0 and share conservative fresh identity admission/cooldowns across native sync callers. Trackers recover per-direction coverage without counting retained offsets and label acknowledgment-based updates; installed speed accuracy and practical throughput remain unverified. See [PR 1077](../PRs/1077-codex-sync-payload-telemetry-measure-native-payload-speed-and-pace-fresh-identity-checks.md). — Codex (AI)

- 2026-10-21: Prepare eligible saved upload priorities ahead of ordinary durable index rows while preserving ancestry, reserved receipts and contiguous watermarks. Journal v13 migrates legacy normalized keys in independent bounded pages; ordinary uploads continue during migration. Installed priority acceptance and native live-speed telemetry remain incomplete. See [PR 1076](../PRs/1076-codex-sync-priority-preparation-prepare-saved-upload-priorities-before-ordinary-indexed-input.md). — Codex (AI)

- 2026-10-21: Remove redundant read-only native sync preparation guards, combine Mac context/roots/conditions and retain every mutation/source/receipt fence. Controlled streaming calls drop 184→72 HTTP and 40→13 native RPCs; installed throughput remains unverified. File-access 1.12.0 and closed identity timing/cooldown diagnostics support acceptance. See [PR 1075](../PRs/1075-codex-sync-operation-amplification-reduce-read-only-native-sync-preflight-overhead.md). — Codex (AI)

- 2026-10-21: Reduce repeated full-bundle verification and native streaming RPC overhead while retaining fresh child/parent authentication, bounded journal chunks and restart cursors. Mac file-access 1.11.1 fixes full response byte accounting; installed throughput acceptance remains pending. See [PR 1074](../PRs/1074-codex-sync-throughput-reduce-native-verification-and-feed-overhead.md). — Codex (AI)

- 2026-10-20: Create empty attachments with a conditional PUT before HEAD verification, preserving the object-only S3 role, immutable recovery and integrity checks. Upload-start/completion advertise compatible PATCH corrections; live saved-job acceptance remains open. See [PR 1073](../PRs/1073-codex-sync-empty-object-finalization-create-empty-objects-without-listbucket.md). — Codex (AI)

- 2026-10-20: Preserve exact native identity retry markers across Electron error serialization, resume only known native transport interruptions, and retain closed cloud status/code/proxy reasons in the sync UI. Persist redacted folder-request diagnostics beside signer logs. Installed automatic retry and sustained uploads remain pending; see [PR verification note](../PRs/1072-codex-sync-native-failure-recovery-preserve-native-sync-retries-across-electron-ipc.md). — Codex (AI)

- 2026-10-20: Add server-only attachment completion diagnostics with fixed stages and closed error class/code/status fields, preserving HTTP responses and finalization leases. No error messages, paths, IDs or provider request IDs are logged by this diagnostic. Continued upload recovery remains open; see [diagnostic verification](../PRs/1071-codex-attachment-finalization-diagnostics-log-safe-attachment-completion-stages.md). — Codex (AI)

- 2026-10-20: Resume exact nonempty file upload requests interrupted during finalization through the original fenced lease and object version. Back off only for three explicit retryable upload lease/settling codes; retain other conflicts with bounded, fixed diagnostics. `api.attachment-uploads` advances to 1.6.1. Installed upload-start 409 cause and recovery remain unverified. — Codex (AI)

- 2026-10-20: Keep transient cloud sync HTTP 408/429/5xx failures resumable with original operation receipts. Persist a bounded retry deadline across restarts and noisy wake events; keep permission, identity, integrity and explicit Stop behavior unchanged. Signed installed recovery remains pending. — Codex (AI)

- 2026-10-20: Preserve the final verified native roots in desktop upload receipts (fileUploadVersion 1.0.1), so production response parsers accept completed parts. Extend native/HTTP regression through the desktop host and real client parser/source adapter; installed cloud completion and downloaded-byte acceptance remain pending. — Codex (AI)

- 2026-10-20: Revalidate Mac upload sources with valid positive-length EOF reads instead of rejected zero-length requests. Verify the full part helper against actual native reads/stream framing and HTTP bytes, including source changes before/after PUT. Signed installed byte acceptance remains pending. — Codex (AI)

- 2026-10-20: Pin the desktop upload-signing POST Origin to the trusted local window, preserving the proxy's mutation fence. Add bounded, redacted signer phase/status diagnostics and a real loopback guard regression; signed installed byte acceptance remains pending. See [PR 1065](../PRs/1065-codex-desktop-sync-signer-origin-preserve-the-trusted-desktop-origin-when-signing-sync-upload-parts.md). — Codex (AI)

- 2026-10-20: Add the checksum-locked desktop part-upload adapter so bundled loopback origins use host uploads instead of browser S3 PUTs rejected by CORS. Keep source/version, scope, checksums, finalization and receipt checks; no browser security or bucket access changes. Signed installed byte acceptance remains pending; see [PR 1064](../PRs/1064-codex-desktop-sync-upload-transport-upload-mac-sync-parts-through-the-scoped-desktop-host.md). — Codex (AI)

- 2026-10-20: Give renderer index long-polls a separate queue so conditions and file reads continue; preserve independent native indexing when request authorization is canceled. Keep real authority loss fail-closed and add privacy-tested interruption/slow-request diagnostics. Installed payload acceptance remains open; see [PR 1063](../PRs/1063-codex-sync-indexer-recovery-preserve-streaming-indexing-when-identity-requests-are-canceled.md). — Codex (AI)

- 2026-10-20: Stream eligible one-way file transfers from the durable native index while traversal continues, retaining version receipts and revision-aware wake-ups. Show concurrent indexing/transfer progress and growing totals in editable blocks. Native concurrency, cloud changes and signed installed acceptance remain under verification. — Codex (AI)

- 2026-10-20: Bound file-sync startup cleanup to one page and drain obsolete journal data after successful transfer/checkpoint publication, preventing old preparation rows from delaying the first upload. Added backlog and interrupted-checkpoint regressions; installed acceptance pending. — Codex (AI)

- 2026-10-20: Initialize cached sync-screen lifetime guards before child reads,
  so upload priorities load automatically on first mount and StrictMode remount.
  Keep late work fenced after removal. Reuse bounded ignore-rule results during
  planning and skip a new conflict-review scan only when a complete, instance-bound
  initial-upload plan proves there can be no conflicts. Existing drafts and all
  transfer durability checks remain intact. Signed installed acceptance is
  pending. — Codex (AI)

- 2026-10-20: Add persistent device upload priorities with editable path ordering
  and file-tree Upload next controls. Preserve in-flight operations and receipts
  across priority changes/restarts, and keep parent-first uploads and safe Trash
  order. Regression checks retain `.git` objects and worktree metadata under
  dependency ignores. Skip redundant ancestor work for sealed first uploads to
  an empty destination, preserving excluded-parent protection and pinned-input
  migration checks. Installed priority and complete-backup acceptance remain
  pending. See [PR1059](../PRs/1059-codex-sync-upload-priorities-add-upload-priorities-and-accelerate-initial-backups.md). — Codex (AI)

- 2026-10-20: Read bounded inventory, plan and operation pages in bulk while
  preserving stored-key, ancestry, byte/count, scope and cancellation checks.
  Deduplicate sibling ancestor work and show the actual preparation phase and
  counts before uploads. Signed home-upload acceptance remains open; see
  [PR1058 verification](../PRs/1058-sync-inventory-page-reads-batch-file-sync-preparation.md). — Codex (AI)

- 2026-10-20: Batch bounded cloud-binding metadata and parent-operation reads
  before large file-sync uploads. Keep exact capture/account/path checks,
  active-run admission and revision-guarded commits while avoiding separate
  database transactions for every file lookup. — Codex (AI)

- 2026-10-20: Resume Mac backup imports from committed entry, skip and validation
  cursors after reconnect or app restart. Bind the retained import to its exact
  reviewed job and preserve it through cleanup until a durable plan owns it.
  Existing matching native captures can adopt their already imported prefix.
  Installed recovery and first payload acceptance remain pending. See
  [PR1056 verification](../PRs/1056-sync-import-resume-resume-mac-backup-imports.md). — Codex (AI)

- 2026-10-20: Preserve automatic file-sync admission when normal desktop Quit
  cancels an in-flight folder request before renderer shutdown. The host refuses
  new work and retains a fixed lifecycle wait through IPC; actual authority
  refusals remain terminal. Signed installed Quit/reopen resumed the saved
  five-minute job without Start or Retry; first payload acceptance remains open. — Codex (AI)

- 2026-10-20 — Codex (AI): Preserve redacted desktop verification retries through
  IPC and sealed inventory imports; keep the automatic interval on an explicit
  retry after attention, while retaining explicit Stop behavior.


- 2026-10-20: Add negotiated, byte-bounded Mac inventory batches to reduce the
  handoff after Commander indexing. Retain canonical journal pages and saved
  captures through transient import failures; installed throughput acceptance
  remains pending. — Codex (AI)

- PR1052 implementation, validation and coverage details: [Commander backup indexer](../PRs/1052-commander-backup-indexer-reuse-commander-rust-indexing.md).

- 2026-10-20: Reuse Commander’s Rust indexer for Mac backup traversal and parallel
  content fingerprints, preserving saved Git-ignore rules and the canonical
  inventory. Keep captures through transient identity verification failures while
  retaining authorization and revocation gates. Signed installed home-upload
  acceptance is pending. — Codex (AI)


- 2026-10-19: Keep resumed file-sync indexing distinct from missing folder access and paused transfer counters. Reduce native status polling to leave room for authenticated device traffic; every native request retains live authorization. Add redacted native interruption categories to distinguish storage, network and identity failures; full-home scan restart diagnosis remains open. — Codex (AI)

- 2026-10-19 · Codex (AI): Keep Stop available for unfinished one-time sync jobs, including attention after a failed scan. The editable automation panel now explains how to stop an earlier job before applying changed ignore rules; existing policy and operation-journal fences remain intact.

- 2026-10-19 — **Codex (AI)**: Add resumable Mac home-backup indexing, durable skipped-item coverage, Gitignore-style sync rules and automatic reconnect recovery. Supported files can be backed up without following links or reading live sockets; incomplete coverage stays explicit. Installed home-folder acceptance and link restoration remain pending. See [PR #1049 verification](../PRs/1049-home-backup-indexing-resumable-partial-captures.md).

- 2026-10-19 — **Codex (AI)**: Integrate the current-main file-sync contracts into PR #1047, preserve both reusable framework paths, and advance live-source creation negotiation to `api.things` 1.37.0 so prior 1.36.0 origins remain incompatible with that addition.

- 2026-10-19 — **Codex (AI)**: Add the reusable schema-parameterized agent work-graph read adapter (`api.agent-overview` 2.0.0) with ACL-checked paging, live streaming, and optional status classification. Dashboard pages and write flows are authored as saved Things; current Builder acceptance remains pending. [PR #1047 verification](../PRs/1047-agent-overview-builder-editable-live-agent-manager.md).

- 2026-10-19 — **Codex (AI)**: Document the adapter's breaking response shape,
  capability negotiation, unknown measurements, external authored-Thing fixture,
  and pending live acceptance in the fork-safe runbook and manual checklist.
  See [the adapter guide](../docs/agent-overview.md).
- 2026-10-19 — Connection-pressure mitigation: reuse the application MongoDB
  client for health checks, coalesce concurrent checks, and retire idle sockets.
  Production recovery pending; the observed alert does not establish causation.
  [PR #1048 details](../PRs/1048-subspace-production-acceptance-and-mongodb-health-pooling.md).
- 2026-10-19 — **Codex (AI)**: Prepare the current-main file-sync release with reviewed home exclusions, editable hierarchical progress and saved transfer-speed windows; preserve current account/runtime protections and installed AutoFill integration. Completed speed counters now say Complete. Validation and release gates: [PR #1046](../PRs/1046-codex-file-sync-release-recoverable-file-sync-home-backups-and-live-progress.md).

- Commander login verification and API contract details: [PR #1044](../PRs/1044-commander-login-callback-fix-commander-thingtime-login-callback-registration.md).

- 2026-10-19 — **Codex (AI)**: Check Commander OAuth capabilities and callback registration before browser login; recover an unregistered native callback through the explicitly registered loopback callback and bind PKCE attempts to their original server, app and redirect.

- 2026-10-19 — **Codex (AI)**: Integrate mobile file-sync contracts with main: preserve Character, password, runtime and streaming guards; version device and pairing-claim additions as 1.13/1.2 without collision; bind the selected runtime and legacy renderer port through the owned middleware socket while retaining origin history. Renderer port acceptance: 18/18 focused tests. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Added editable saved upload/download speed trackers, independent averaging windows and decimal bit/logical-entry units. Bounded per-run history excludes retained offsets and recovered confirmations; native adapters without byte telemetry remain explicit. Isolated Builder and transport checks pass; release and real home upload remain open. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Add a paused home-folder backup preset, native
  pre-traversal exclusions, and an editable two-step sync hierarchy with
  cumulative file/folder progress. Completed journal results remain readable
  without reviving write authority. Isolated UI/native verification and live
  release gates are tracked in [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-19: Added an independent S3 replica provider and resumable upload/download
  worker for the existing portable backup format, with private credential handoff,
  bounded progress and kill/resume/source-loss protocol checks. Fixed SDK mutation
  of caller credentials and fenced account changes during credential resolution.
  Live cloud and native backup UI acceptance remain open. See
  [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md). — Codex (AI)


- 2026-10-19 — **Codex (AI)**: Repair the iOS sync test host by retaining real
  scene-backed WebViews and diagnosing foreground/origin prerequisites. All 66
  selected iOS 27 simulator checks pass; physical-device rerun remains open.
  Production guards are unchanged. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-19 — **Codex (AI)**: Whole-tree restore now uses bounded private disk
  indexes and streamed CLI review output, removing the old 10,001-item/32-MiB
  memory limit while retaining v1 review hashes and recoverable receipts.
  See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-19 — **Codex (AI):** Selected-folder backups now consume bounded Files
  inventory pages and validate/order them with private SQLite scratch storage.
  Existing sealed plans and byte resume stay compatible; large whole-tree restore
  and cloud-scale acceptance remain open. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI):** Share app-owned file sync and durable recovery
  between Mac and capable iOS hosts. Files navigation keeps runs alive; foreground
  recovery preserves user Stop and fences hidden work at native lease expiry.
  Physical iOS lifecycle acceptance remains open. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-19 — **Codex (AI)**: iOS publication 1.2.0 adds saved-consent checks
  without prompting, per-folder publication capabilities and final device/grant
  revalidation. Added native and shared regressions; iOS durable execution remains
  open. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Mac connections gain editable automatic-sync
  interval/Start/Stop blocks, durable recurring admissions and composed window
  retention. Stop also fences completion races. Shared and isolated browser
  regressions cover scheduling, process restart and Builder save/reload;
  installed acceptance remains open. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Mac sync now persists explicit job admission,
  resumes unfinished work from the app shell with existing native consent, and
  retains Stop across relaunch. Isolated Chromium process-restart acceptance
  recovers an accepted write without replay; installed/reboot checks remain open.
  See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-19 — **Codex (AI)**: Move explicit Mac sync runs out of the Files
  screen, reconnect live progress/review on return, and keep an active window
  hidden on Close. Fix reattachment behind long scans and cancellation render
  errors; automatic relaunch scheduling and installed acceptance remain open.
  See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Mac sync can check exact saved folder approval
  without prompting, including after native restart; capable clients recheck
  before new writes. Whole-folder workers remain in progress. See
  [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Verified paged Mac sync and reply-loss recovery with 10,003 real native/cloud paths, full upload/download hashes and an unchanged repeat. Shared file-sync checks pass 291 tests; installed providers, persistent workers and million-file acceptance remain open. See [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — Seek the remaining retired sync metadata before each bounded cleanup page, avoiding repeated deleted-prefix traversal on large reruns; retain transaction rollback and active-baseline guards.

- 2026-10-19 — **Codex (AI)**: Stream Mac/iOS destination alias checks so wide folders can publish downloads and recover Trash. Gate the complete paged runner on patched native contracts; retain limits for older adapters. Add API-provisioned large-root acceptance. Details: [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#wide-native-destination-checks--2026-10-19).

- 2026-10-19: Add reproducible isolated Mac paged-sync/API acceptance, including saved conflict choices, native restart recovery and exact byte verification. Installed UI and scale remain open; see [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Mac/iOS conflict reviews now use durable paged
  choices and individual editable Builder blocks, with private account layouts
  and the selected desktop API transport. Isolated UI restart/save/reload,
  desktop/mobile scrolling and explicit review outcomes pass. Installed native
  acceptance remains open. [PR 1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Foreground conflict reviews now retain sealed choices across interrupted scans/imports and validate fresh conflicts in bounded pages before execution. Streaming retention hashes preserve existing Ignore receipts. The editable Builder adapter and installed acceptance remain open; Android stays deferred. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Add bounded durable conflict-review drafts, per-row
  revision checks, restart recovery, fresh-plan handoff and bounded cleanup.
  Twelve focused regressions and a Chromium process-restart fixture cover the
  storage contract; foreground/Builder integration and installed acceptance remain
  open. See [PR 1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: `api.files` 1.6.0 streams wide-folder path
  observations through bounded anonymous scratch storage, preserving late
  ambiguity/private-access checks and reclaiming storage after process death.
  Clients negotiate the new capability; regression and isolated handler coverage
  include >10,000 siblings, found/absent paths and logout refusal. Installed
  acceptance and the foreground combined-plan cap remain open. See
  [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19 — **Codex (AI)**: Mac/iOS cloud inventories stream bounded pages from
  one Mongo snapshot (`api.files` 1.5.0). Incomplete streams and invalid ancestry
  cannot publish checkpoints. Added isolated real-handler and browser checks;
  installed acceptance and the live 10,000-path cap remain open. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Reconcile the OAuth library with develop's
  create-only admin OpenAI import. Correct its mismatched capability manifests
  to 3.1.1 and require that version before import; add a regression for both
  discovery endpoints and compatibility boundaries. Keep the floating Lopu
  launcher clear of open credential forms while retaining navbar access. Focused
  tests and builds pass.
  [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Remove arbitrary saved-credential field,
  envelope, request-body and shared data-string caps; wrap long Secure Vault
  metadata on mobile and keep credential verification above navigation/floating
  controls. All 24 isolated browser/API checks pass. Negotiate `api.lopu-vault`
  1.4.0 and the affected data
  contracts before writes. Physical hosting/database capacity still applies.
  [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Reject invalid provider-token replacements
  before any metadata or credential changes, preserving intentional blank-field
  retention. Publish and negotiate `api.lopu-vault` 1.3.1. All 253 focused tests
  and 20 isolated browser/API check records pass; remaining storage-size limits
  and real-provider acceptance stay open.
  [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Keep saved AI account names full-width on
  mobile, with account controls on the next row. Validate independent account
  removal, logout and owner isolation with disposable vault-backed browser
  fixtures. Meta profile/logo and production callback validation are verified;
  real multi-provider acceptance remains separate.
  [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Fix saved-account response redaction so opaque
  credentials cannot corrupt JSON syntax or leave suffixes of overlapping
  tokens visible. Preserve typed data; publish `api.connections-request` 1.1.1
  on both manifests. Regression coverage and acceptance boundaries:
  [PR #992](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Preserve complete saved-account API results and
  support opaque Google pagination cursors. Separate credential redaction from
  bounded log summaries, retain ordinary key/value data, and reject cross-origin
  redirects for complete responses. Publish `api.connections-request` 1.1.0
  with cancellation and regression coverage.
  [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Integrate the OAuth account library with the
  released 1PUX importer and encrypted attachments. Revalidate shared vault
  recovery, local callback persistence and real Google profile reuse; retain
  explicit second-account, Meta and hosted OpenAI acceptance gates.
  Document persistent private QA database storage and the dev-worker readiness
  gate after rebuilding a disposable replica with missing data files.
  [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-16 — **Codex (AI)**: Reject malformed successful provider JSON instead
  of reporting an empty connection result; retain safe reconnect errors for
  non-JSON authorization refusals. [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-16 — **Codex (AI)**: Reconcile the OAuth account library with the
  released password vault and preserve shared encryption/session boundaries.
  Verify refresh of a genuinely expired Google grant and successful subsequent
  profile API reuse. Keep the existing local callback while adopting isolated
  worktree PM2 names. [PR #992 evidence](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md).

- 2026-10-18 — **Codex (AI)**: Mac/iOS foreground sync imports sealed native
  folder observations in bounded pages, retaining source/device/grant checks
  and complete checkpoint publication. Large-root cloud paging and installed
  acceptance remain open; Android is deferred. Details and validation:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#native-paged-folder-captures--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Mac session-lock checks now read session state
  without enumerating Bluetooth or other hardware. Explicit telemetry fixtures
  keep controller/recovery tests independent of the host's privacy permissions;
  the full native suite passes (160 passed, one opt-in hardware test skipped).
  Signed installed-app acceptance remains separate. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#mac-session-checks-and-test-isolation--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Mac/iOS foreground sync can verify a selected
  path without hashing the whole root for every operation. Native contracts
  negotiate exact observations and recheck owner/grant access before replying;
  explicit absence stays distinct from errors. Shared/native/browser checks pass;
  installed acceptance and stable large-root scan producers remain open. Android
  stays deferred. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#native-single-path-verification--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Bound foreground sync metadata growth with resumable
  journal cleanup. Preserve active transfers, current baselines, reader pins and
  retained conflict receipts; refuse identity reuse during partial deletion.
  Repeated desktop/iOS fixture runs maintain steady storage counts and cleanup
  survives a browser-process restart. Android remains deferred.
  [Details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#bounded-foreground-journal-cleanup--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Connect Mac/iOS foreground controls to paged sync
  recovery, durable conflict choices and checkpoint publication. Repeated Ignore
  reuses retained-version receipts; interrupted post-run scans restart with fresh
  generations. Shared approval checks and legacy recovery remain in place. Desktop
  and phone browser fixtures pass; installed acceptance, stable paged producers
  and worker integration remain open. Android stays deferred.
  [Details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#macios-foreground-paged-recovery--2026-10-18).

- 2026-10-18 — **Codex (AI)**: PR #1002 retains cloud metadata with paged
  inventories and prepares immutable cloud destinations/native Trash receipt
  links before execution. Indexed bindings reuse the existing guarded transport;
  interrupted preparation and lost publication replies resume with original IDs.
  Isolated Chromium verified 270 generated downloads across two process restarts.
  Live scan/lifecycle integration and installed Mac/iOS acceptance remain open;
  Android stays deferred. [Details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#paged-cloud-operation-bindings--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Add resumable paged sync checkpoint publication,
  exact inventory-instance retention and post-copy edit preservation. Bounded
  merges survive interruption between baseline copies and browser restarts;
  stale retries cannot replace newer checkpoints. The shared suite passes 208
  checks; the existing TypeScript baseline remains. Native/cloud adapter rollout
  is still open and Android deferred. See the
  [PR #1002 ledger](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#resumable-paged-checkpoint-handoff--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Added resumable paged sync operation storage and
  execution using shared ordering, receipt checks and root locks. Chromium
  verified 10,001 generated operations across two restarts, including a lost
  reply with no repeated accepted effect. Native/cloud paging and checkpoint
  integration remain open; the live scan cap is unchanged. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#durable-paged-operation-recovery--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Add resumable paged sync planning to the existing journal, with pinned inventory inputs, whole-union validation, shared conflict/deletion policy, bounded decisions and a Unicode cursor correction. Browser proof survives two process restarts; native/cloud execution integration and Android remain open/deferred. See the [PR #1002 ledger](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#resumable-paged-reconciliation--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Add durable paged inventory observations to the
  existing sync journal, with atomic retry/collision checks and restartable
  validation before reads. The 100,000-path storage regression passes; native
  scanning and planner integration remain open, with the live 10,000-path limit
  unchanged. Android stays deferred. [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Validate account profile snapshots against real
  signup/settings handlers on an isolated replica, concurrent updates,
  independent copies and current-writer restoration. Share the authorized
  account reader with inventory and use the existing exact-ID index. Enforce
  loopback-only OS network isolation for the fixture. Whole-account
  and product restore gates remain open. [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Retain approved account profile content and private
  preferences in independent snapshots, with exact profile-media checks and
  explicit credential/security exclusions. Offline recovery and refusal tests
  pass; live account API capture/restore remains open. [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Saved themes join independent account snapshots
  through the canonical Timeline format, with exact partial-token and chunked
  recovery after source loss. Preserve unfinished Android OS continuation in the
  PR as deferred work. Validation and remaining scope: [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-18 — **Codex (AI)**: Android retains bounded, verified native upload
  parts across uncertain replies and process restart, while rechecking current
  authorization/source and preserving canonical sync/Timeline identities.
  Added installed two-process recovery acceptance; background scheduling remains
  pending. [PR #1002 evidence](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Android native multipart uploads now use the
  existing sync identities, reviewed connection and Timeline handoff with bounded
  private part staging and no bulk bytes in the WebView. Foreground only;
  scheduling and durable native resume remain open. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Extend internal account snapshots to saved drafts,
  templates, deletion tombstones and large canonical Thing content, with exact
  owned-media checks, bounded chunk retention and independent offline recovery.
  Real Mongo source-loss proof covers 357 records; whole-account jobs/UI and
  remaining managed families are still pending. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#draft-and-large-content-snapshot-coverage--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Capture ready attachment bytes and validate file
  history references in account snapshots. Offline readers recover current,
  earlier and retained-conflict versions from the independent vault. Full account
  restore remains open; existing storage setup and evidence are documented in
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Retain canonical Timeline history, including large
  snapshots, in the existing portable backup chunks at the account inventory's
  database timestamp. Verified independent-copy reads after source and first-vault
  removal; full account restore remains in progress. Setup and evidence:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Add iOS 26+ continued-processing lifecycle for
  user-started file uploads, exact native acknowledgement and foreground Timeline
  handoff. Refused OS tasks retain foreground behavior. Simulator background
  acceptance was declined; physical-device completion remains unverified. Setup
  and checks: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: iOS upload 1.2 moves multipart orchestration
  and attachment completion into a native job with live configuration, pairing
  and network/power checks; the shared runner still verifies stored bytes and
  publishes canonical Timeline history. Foreground-only; background acceptance
  remains pending. See the [PR #1002 evidence ledger](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: iOS upload retries retain verified native parts
  across app-process exits under the original owner/grant/upload identity.
  Document cache bounds, source reauthorization, fresh-process tests and the
  remaining background-worker boundary in
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18: Add Mac photo backup source selection and read-only original-resource
  streaming through the existing sync/Timeline pipeline. Document native permission
  packaging and synthetic-provider versus installed-library acceptance in
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-18 — **Codex (AI)**: iOS uploads now send file-backed native multipart
  parts with pinned API identity, signed storage requests and final fingerprint
  verification. Installed photo backup verified 18.9 MB without bulk WebView
  reads. OS-dialog cancellation now settles pending device checks promptly.
  Setup, storage limits and evidence are recorded in
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: iOS foreground photo backup now reads local
  PhotoKit originals through shared, permission-checked Apple storage and the
  existing backup/Timeline pipeline. Photo sources remain read-only in native
  and shared recovery controls. Installed simulator acceptance verified original
  bytes, new-photo discovery and cloud retention after device deletion. Native
  setup, limits and remaining coverage are documented in
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Add Android original-photo backup through native
  photo permission and folder selection, with editable backup-only connections
  and cloud copies retained after device deletion. Verify 71 installed Android
  tests, original-byte download hashes and responsive access messaging. Large
  libraries, background transfer and Apple Photos remain open. See the
  [PR #1002 ledger](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Android offline folders can browse versions kept
  during replacement and restore an independent copy with native confirmation,
  preserving exact retry intent through reload. Schema migration, 67 installed
  Android tests and 390px/1280px controls verified. Local history remains outside
  independent backups. See the [PR #1002 ledger](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Verify installed Android planner deletion across
  a lost reply and WebView reload, original operation replay, reviewed tree
  restoration, exact bytes and Android Files visibility. Stream operator
  readiness prompts from the acceptance runner so folder selection does not
  race initial bridge checks. Earlier emulator timeouts and physical-device
  coverage remain open. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-18 — **Codex (AI)**: Add installed Android planner deletion/recovery
  acceptance with a lost committed reply, WebView reload and durable operation
  identity checks. Document the local emulator graphics recovery workflow and
  keep physical-device and whole-account backup coverage explicit.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add Android offline-folder recoverable deletion
  and reviewed restoration using the existing catalog and shared recovery UI.
  Atomic receipts survive lost replies without overwriting later edits; separate
  deletion consent and grant checks protect every commit. Generic providers and
  independent device-loss backups remain outside this checkpoint.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Wire approved Mac/iOS foreground deletions to
  recoverable native Trash with child-receipt parent stamps. Add paged device
  recovery, separate native restore consent and restart-safe restore intents.
  Android, regrant recovery and whole-account backup coverage remain open.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Fresh cloud path observations now protect native
  downloads from moved ancestors and replaced path identities. Files 1.4.0
  distinguishes explicit absence from unavailable roots and failed reads; new
  runs retain their cloud root. Local deletion propagation remains gated.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Add Apple native recoverable Trash primitives,
  separate deletion consent, immutable receipt recovery and exclusive restore.
  Verify process interruptions and real Mac/API restart/revocation, plus iOS
  simulator bridges. Automatic local deletion, Android support and recovery UI
  remain pending. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Add an internal paged account inventory using one
  MongoDB snapshot and canonical Timeline metadata. Refuse unsupported managed
  families, expired snapshots and incomplete plans. Verify concurrent mutations
  on a disposable replica and keep the new owner/ID index out of the full legacy
  index plan. Whole-account backup UI and managed-family export remain pending.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Mac folder access checks the selected server's
  identity capability before native dispatch and explains an unsupported server
  without suggesting broken pairing. Native IPC errors are replaced with bounded
  user guidance. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add Mac History Save As with bounded, verified
  retained-version downloads and native destination selection. Fix Electron's
  middleware build serving HTML for startup assets and account-bound proxy
  requests failing Node’s Request copy constructor; extend restart acceptance
  to verify packaged JS/CSS. Native fixture coverage and remaining installed
  acceptance are recorded in [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Add reviewed full selected-tree restore to portable
  backups, with empty-folder preservation, durable range recovery and protection
  for existing/user-edited output. Process-exit and real API/CLI restore pass;
  native/account-wide restoration remains unfinished. [PR #1002 evidence](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#reviewed-backup-tree-restore--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Connect selected cloud-folder capture/resume to the
  portable backup vault, preserving empty folders and exact retained bytes after
  live Trash. Real API/CLI and 17 MiB acceptance pass; whole-account snapshots and
  native/cloud job controls remain unfinished. [PR #1002 evidence](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#cloud-folder-backup-worker--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Add portable backup manifests, independently retained
  chunks, resumable copy and offline verification/restore tooling. Source-loss
  and real API range acceptance pass; complete account snapshots and product
  controls remain unfinished. [PR #1002 evidence](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#portable-backup-foundation--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Add “Save versions and ignore” to file conflict
  review, with muted content-ID guidance and durable Timeline capture that keeps
  both live files unchanged. Lost-response/source-loss recovery passes real
  storage checks; installed capture and whole backups remain open.
  [PR #1002 evidence](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#durable-conflict-capture--2026-10-17).

- 2026-10-17: Files API 1.3 retains alternate uploaded versions in Timeline without
  publishing them over the live file. Exact replay, concurrent publication and
  restore pass real storage acceptance. Conflict capture UI and whole backups
  remain unfinished. [PR #1002 evidence](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#alternate-version-retention--2026-10-17).


- 2026-10-17 — **Codex (AI)**: Verified iOS History save/cancel and restore with
  independently checked retained bytes after sharing native range transport.
  Installed acceptance now observes real replies across WebView reloads; isolated
  simulator/PM2 recovery and remaining snapshot scope are recorded in
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: iOS cloud downloads now transfer bounded binary
  ranges directly into native staging, sharing authenticated transport with
  History export and cancelling active work after session changes. Installed
  simulator download/replacement/repeat checks passed with zero base64 appends.
  Details and remaining scope: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17: Android native access 1.4 streams verified upload ranges through acknowledged binary WebView frames, preserving older-host compatibility and scoped source checks. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add iOS History exports through Files with verified ranges, temporary destination access, exclusive collision naming and saved-byte readback. Installed simulator checks also verify restore cancellation and retained versions. See [PR #1002 iOS acceptance](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#ios-historical-file-exports--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Add Android History Save As with verified exact-version ranges, system destination selection, provider readback and cancellation fences. See [PR #1002 export acceptance](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md#android-historical-file-exports--2026-10-17).


- 2026-10-17 — **Codex (AI)**: File History restore controls now survive React
  StrictMode effect replay; retained revisions show their filenames and remain
  visible in Files/search filters. Added opt-in installed Android History
  acceptance alongside the shared browser regression. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Add retained file versions to Timeline with
  content IDs, authorized downloads, reviewed restores that retain current names
  and folders, and durable exact-operation retry. Conflicts link to home History.
  Real byte/API and browser checks pass after managed dev-stack readiness.
  Validation and remaining native scope are recorded in the
  [PR #1002 note](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add paginated file conflict review to shared sync
  controls. Explicit version choices recheck both folders and settings before
  entering the existing recoverable transfer journal; stale reviews preserve both
  copies. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Android staging 1.1 negotiates bounded binary
  WebView download frames with one durable checkpoint per range, retaining
  identity, native-grant, replay and cancellation checks. Older WebViews keep
  the chunk path. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).
- 2026-10-17 — **Codex (AI)**: Verify renewed Android native consent after saved
  sync settings change. Cancel and approved retry preserve complete cloud
  inventories, native identities and byte hashes; the installed two-way/Files
  sequence, 26 JVM checks, build and lint pass. Document process-scoped live
  acceptance prompts. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Fixed iOS foreground sync failing with WebKit's
  `Window.fetch` receiver error after native approval. The mobile transport now
  calls through Window, and the editor fixture enforces that constraint.
  Installed simulator acceptance verified mixed uploads/downloads with full
  byte hashes. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Mac staging 1.1 streams downloaded ranges through
  binary Electron/helper input and bounded XPC pulls, retaining flushed range
  checkpoints and explicit publication approval. Real upload/download acceptance
  recovered a lost staging reply across native restart without replay. Mobile
  streaming and installed acceptance remain open. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Mac file access 1.2 streams bounded upload-source
  ranges across acknowledged XPC frames and binary Electron IPC, preserving
  live authorization, source-version checks and cancellation. Verified real
  multipart upload/recovery and isolated XPC/Electron transport; download/mobile
  streaming and installed acceptance remain open. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Start sync HTTP deadlines after native authorization, fixing unsent upload timeouts during valid cooldowns. Preserve per-mutation authorization, caller cancellation, captured bodies and network limits. A real 62-second preflight and all 105 shared checks pass; streaming and installed acceptance remain open. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Verify real Mac adapter/cloud sync across lost replies, native restart and independent edits. Fix a reproduced native identity 429 by honoring one bounded Retry-After while rechecking cancellation and the exact credential; identity stays uncached. Real acceptance and 23 focused native tests pass; signed installed acceptance and streaming throughput remain open. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Preserve Desktop sync journals and editor drafts across app restarts with one durable loopback origin per profile and an owned Nitro middleware socket. Occupied ports and invalid address records stop startup without changing stored state. Four isolated Electron launches verify IDs, receipt recovery, completion baseline, drafts and collision recovery; signed native transfer acceptance remains open. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Connect the Mac folder adapter to the shared Things/Settings sync controls. Electron independently checks the current account, paired device and selected server; the desktop proxy pins owner/home/origin before forwarding bounded sync requests. Add native network/power conditions and isolated Chromium/renderer regression checks. Signed installed transfers, restart persistence and streaming remain release gates. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Add the Mac local folder adapter with paired
  identity checks and native consent, plus private identity and owner-only device
  disconnect APIs. Verify real loopback pairing/revocation and preserve history
  and files; document native test-host and pending Electron/installed boundaries.
  [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Share the Apple native folder reader, grant store
  and recoverable publication core between iOS and macOS builds. Preserve iOS
  storage identity, add platform-specific bookmark handling and verify actual
  process-exit recovery on both platforms. Mac host integration remains pending.
  [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Enable approved two-way foreground folder sync
  through the shared runner and native adapters. Installed Android acceptance
  verifies mixed uploads/downloads, independent replacements, repeated convergence
  and Files visibility; shared recovery/conflict tests and fork-safe runbooks
  cover the new mode. Background and full cross-device delivery remain pending.
  [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Android foreground cloud downloads now negotiate
  offline-folder capabilities and exact-connection native consent, preserving
  generic SAF read-only behavior. Pinned sync reads bypass the media cache and
  HTTP errors retain their status. Added installed-app byte/consent acceptance
  and fork-safe runbooks. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add native Android offline-folder creation and
  explicit read-only Android Files exposure, with stable document IDs, bounded
  indexed listings and private catalog migration. Verify the installed picker,
  nested file bytes and OS permission gate; document reproducible acceptance.
  Android cloud download integration remains pending. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add the Android offline-folder publication
  backend with verified immutable bytes, atomic conditional entry/receipt
  transactions and retained replacements. Verify three real process-exit
  recovery scenarios and shared native receipt compatibility; document
  fork-safe checks. Android Files and download UI integration remain pending.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add Android native write approval with exact
  folder re-selection, account/configuration binding and shared OS grant
  cleanup. Verify cancellation, real Files write permission, retry and
  re-selection invalidation in the installed Android app; document the SAF
  publication limit and fork-safe acceptance steps. Android downloads remain
  disabled pending safe publication. Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Add Android private resumable download staging
  using the shared mobile contract, bounded verified chunks and durable progress.
  Verify real process-exit recovery and native response compatibility; document
  the reproducible emulator checks. Android selected-folder publication and
  background synchronization remain in progress. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Verified installed iOS cloud downloads, retained
  replacement bytes and real process-exit recovery; added opt-in fixture/runbook
  tooling. Serialize mobile pairing checks so polling cannot interrupt transfer
  setup, and distinguish cancelled native approval from unavailable folders.
  Details: [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Add approved foreground iOS downloads to the
  existing sync connection controls, with native scoped consent, verified
  same-volume publication, retained displaced files and durable receipt recovery.
  Unsupported providers and uncertain local races remain pending safely;
  Android/Mac publication and full installed-app acceptance remain open. See
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: iOS can receive resumable file chunks into
  private native staging, with durable acknowledgements, immutable operation
  checks and full fingerprint verification. Simulator byte/WebKit bridge tests
  pass and the rebuilt app is installed. Publication into selected folders and
  download controls remain pending. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Attachment-content 1.14.0 provides bounded,
  exact-version downloads beyond the browser cache limit. Download operations
  reuse the durable sync executor with verified staging and native receipt
  recovery; a real 17 MiB range/hash acceptance passes. Native destination
  publishers and download controls remain pending. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Android foreground uploads use bounded scoped
  chunk proofs to avoid rehashing whole files per read, with full native
  verification before file publication and on ready-upload retries. Byte-count,
  same-stamp mutation and real provider-descriptor tests pass; optional system
  picker/upload acceptance is documented separately. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Mobile connections can start, stop and retry
  foreground upload/backup runs with native connectivity/charging checks,
  retained progress and recoverable completion baselines. Real local API/storage
  acceptance covers lost replies and checkpoint failure followed by a local edit;
  native background/download/Photos work remains pending. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Nested cloud uploads now create ordinary folders
  through the canonical Things/Timeline writer, pin parent IDs before transfers
  and recover lost creation replies without duplicate trees. Real local byte
  acceptance covers folder and multipart/file-commit interruptions. Native workers
  and directory deletion remain open. [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Added complete private cloud folder inventories
  through Files 1.1.0, with snapshot consistency, bounded reads and fail-closed
  path/account checks. Real local API/storage acceptance covers nested folders,
  exact file fingerprints and ambiguous-name refusal. Native sync workers remain
  pending. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Mobile device cards now create/edit private sync
  connections with complete local drafts, fixed-ID lost-response recovery,
  stale-edit comparison and fresh folder checks. Desktop/mobile browser and
  real API recovery checks pass; native transfer workers remain pending.
  [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Persist editable file-sync connections through
  ordinary private-by-default Things, with bounded direction, pause, network,
  charging and exclusion preferences. Configured planning checks local approval
  and protects excluded descendants from ancestor deletion. Real API guarded
  edit/readback acceptance passes; native workers and connection UI remain open.
  [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Android now shares the mobile folder-access
  controls with native read-only tree grants, encrypted scoped references and
  verified provider scans/reads. Native/provider and installed bridge tests pass;
  system-picker acceptance and persistent transfers remain pending.
  [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Added iOS Files folder selection, private native
  grants, bounded verified scans/reads and responsive access controls. Native
  tests and browser fixture checks cover source bytes, isolation and failures;
  persistent transfers and signed-in picker acceptance remain pending.
  [PR #1002 notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17: Connected prepared sync runs to real cloud upload/replacement and
  Trash, with pinned durable destinations, exact retry identities, byte checks
  and account/database guards. Real interruption and lost-response acceptance
  passed; native workers and production sync UI remain pending. See [PR #1002
  notes](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Stable cloud file revisions use canonical
  attachments, quota accounting and Timeline in one guarded transaction.
  Exact retry receipts, retained versions, Trash/restore and folder integration
  passed real local API acceptance. Native workers and product controls remain
  in progress. [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Mobile sync content integrity: expose authorized,
  exact-version multipart fingerprints through attachment-content 1.13.0 and
  compare them with bounded local hashing. Real local multipart upload/download,
  replay and deletion checks pass. Native sync workers and conditional file
  replacement remain in progress. [PR #1002 details](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: Added the Android native shell and device pairing
  through the shared Things controls, with Keystore-encrypted recovery and
  origin/account fencing. Debug build, lint, protocol and real API/emulator
  acceptance passed; fork setup and native inset checks are documented. File
  and Photos workers remain pending. [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-17 — **Codex (AI)**: iOS now advertises native device pairing, with
  Things/Settings controls, account/origin-scoped Keychain recovery and bounded
  foreground presence. Verified real local API pairing/readback and simulator
  installation; Android and file/Photos workers remain pending. Details:
  [PR #1002](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).


- 2026-10-17 — **Codex (AI)**: Added iOS/Android device descriptor contracts
  and safe projections, plus file-sync reconciliation, conditional execution
  and a durable browser operation journal. Native pairing, folder/photo
  workers and product integration remain in progress; see the
  [acceptance ledger](../docs/mobile-file-sync.md) and
  [PR #1002 verification note](../PRs/1002-codex-mobile-file-sync-add-native-mobile-pairing-and-recoverable-file-sync-core.md).

- 2026-10-19: Keep page-block failure notices and Retry below the fixed navigation, without duplicating content clearance. Native forced-failure/recovery at 1440/390/320px and 36 repeated views pass; narrow composer/floating-assistant overlap remains tracked. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)


- 2026-10-19: Bound the repeated-navigation native fixture's V8 heap after two renderer OOM reproductions; 36 views now pass through normal GC with zero crashes/OOM. Record per-navigation memory and uniquely paired failure artifacts. Product code and security boundaries are unchanged. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)


- 2026-10-19: Describe inherited audiences honestly and retain matching subspace context in owned offline projections. Native parent/comment/nested-reply and guest/foreign refusal checks pass at 1440/390/320px; intermittent earlier blank navigation remains tracked. See the [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-19: Verify native account-theme offline History, canonical version downloads and independent content/History retry in both failure directions on the isolated packaged app. Protected version changes remain open. See [PR 1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Account file downloads use canonical export plans independently of paired-device capabilities and their 32 MiB cap. Native 70 MiB offline save, private reconnect, clean-context download and retained offline reuse pass with exact hashes; existing authorization and transfer bounds remain. See [PR 1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Bound native ZIP Blob-handle creation and verify the anonymous 70 MiB file/copy/offline/import/export flow in isolated Chromium, including cancellation and invalid input. Update the progress plan and distinguish remaining account/transport coverage. See [PR 1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Preserve Character workspace selection through Things, nested posts and History; use the selected actor for quick comments and scoped local image previews. Anonymous comments remain local. Native desktop/mobile checks, isolation and draft-failure coverage are recorded in [PR 1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Route delegated Character content through the existing local worker, preserve post/History context across reload, and keep draft completion independent. Fence remote profile requests after an offline transition and tighten sync-notice spacing. Validation and remaining work: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Separate delegated Character History caches and command queues by principal while preserving canonical records and direct-account keys. Keep older authored versions in their proven workspace; full Character UI integration remains open. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Resolve delegated/session-selected Characters in private theme and
  algorithm sync, with repeated authorization and negotiated actor contracts.
  Native isolated account/API checks pass; full offline Character work remains
  open. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Include delegated Character drafts/files in the selected account's
  device-storage total, with one validated readonly snapshot and unchanged
  owner/origin/database isolation. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- 2026-10-19: Save delegated Character drafts in separate device partitions, retain minimal offline selector labels, and reuse canonical draft sync/review independently of posting. Native acceptance and the remaining local-first matrix are tracked in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)


- **2026-10-19 — Character callback isolation:** bind delegated API and explicit
  Character submission callbacks to their originating workspace. Retired
  callbacks now refuse before HTTP instead of acquiring the next session.
  Offline delegated workspaces remain pending; see [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)

- **2026-10-19 — No-login draft host:** preserve the canonical sandbox/no-store
  headers in packaged Nitro builds and visibly disable unavailable JSON export.
  Fresh isolated MCP/native captures and normal private importer round-trip are
  recorded in [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-19: Agent Tasks reads locally created tasks, todos and progress offline through explicit owner-scoped structured search. Search 1.4.0 preserves server access fences; account device results remain explicitly partial. Native no-login create/edit/cold-reload/export and real isolated API scope checks pass. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md). — Codex (AI)


- 2026-10-19: Enable anonymous/offline Builder media uploads through workspace ownership, expose global/site block selection, preserve text while the editor loads, and fix narrow inspector controls/toolbar clearance. Native offline upload/export/cross-tab/reset checks pass in the bounded isolated fixture. See [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#native-globalsite-builder-and-local-media--2026-10-19). — Codex (AI)


- 2026-10-19: Integrate editable Builder blocks with offline local saves, negotiate their contract only at remote transmission, and defer anonymous Timeline storage until use. Native individual-block edit/style/reorder/duplicate/delete, offline reload and canonical export pass in the isolated full app. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#editable-builder-integration-and-offline-native-acceptance--2026-10-19).

- 2026-10-19 — **Codex (AI)**: Retry initial personal-instruction account reads
  independently of local edits. Added isolated native acceptance for anonymous
  Mail settings, saved readers and competing-tab proxy edits, with offline
  desktop/mobile evidence. Provider and signed-in sync checks remain open; see
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-19 — **Codex (AI)**: Personal Lopu instructions save in anonymous and
  offline device workspaces. Account synchronization runs independently with
  reviewed conflicts and lost-reply recovery; admin base edits remain protected.
  Capability 1.1.0 removes personal checklist product caps while retaining the
  current HTTP boundary. Verification and remaining native account checks are in
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-19 — **Codex (AI)**: Forward the explicitly configured Chromium cache path through the MCP example/test client. Verified current native draft screenshots and canonical private import/re-export in a network-isolated runtime; target-host and wider offline acceptance remain open. See [PR #1000 checkpoints](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18: Reconcile Characters and browser tasks with local workspaces; fence delegated requests and media, preserve offline owner comments and independent drafts. Local regression/build checks pass; native and individual-block acceptance remain open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).
- 2026-10-19: Give the editable Mac menu inventory Action an explicit 8 MiB browser response budget so real icon-bearing device snapshots load instead of failing at the 64 KiB default.

- 2026-10-19 — **Codex (AI)**: Installed ChatGPT-plan acceptance passed fresh text, same-chat follow-up, a read-only Things tool roundtrip and saved model/conversation/Builder layout persistence; retain local execution placement and idempotent settings updates. [PR #1034 evidence](../PRs/1034-chatgpt-plan-usage-local-runtime-and-encrypted-connection-moves.md).

- 2026-10-19 — **Codex (AI)**: Desktop connection, local runtime and session recovery now use editable Builder documents with offline persistence, private account webpage adapters, revision/origin fences and transient native controls. Focused persistence/SSR tests, isolated desktop/mobile fixtures and installed account-owned Builder edit-save-reload checks pass.

- 2026-10-18 — Integrate Characters and CPU telemetry main updates; fence ChatGPT credential management to the current session identity so request overrides cannot survive a later Character switch. Publish the compatible `api.ai-chatgpt-plan` 1.1.1 correction.

- 2026-10-18 — Integrate the merged agent-browser manager with ChatGPT runtime packaging, isolated proxy guards and supervised desktop restart. Both MongoDB and browser resources remain required in new builds. [PR #1034 validation](../PRs/1034-chatgpt-plan-usage-local-runtime-and-encrypted-connection-moves.md).

- 2026-10-18 — Replace public desktop database connection-string hashes with keyed identifiers while preserving pre-upgrade renderer sessions through an encrypted migration alias.

- 2026-10-18 — Desktop builds now include pinned MongoDB Community Server, source and notices for optional local execution; fresh profiles need no separate database install, while existing selections/data are preserved. Session recovery and installed acceptance remain in progress in [PR #1034](../PRs/1034-chatgpt-plan-usage-local-runtime-and-encrypted-connection-moves.md).

- 2026-10-18 — **Codex (AI)**: Add ChatGPT plan consent and Lopu execution, optional Electron local API/authenticated MongoDB setup, encrypted connection moves between self-hosted runtimes, and isolated endpoint sessions with pinned streaming proxy requests. [Scope and validation](../PRs/1034-chatgpt-plan-usage-local-runtime-and-encrypted-connection-moves.md).

- 2026-10-19 — **Codex (AI)**: Add individually editable bound Builder elements, list templates and conditions; migrate Mac menu bar composition, default its pagination to Show all, and include scoped icon thumbnails. Acceptance and deployment tracking: [PR 1042](../PRs/1042-menu-bar-editable-blocks.md).
- 2026-10-18 — **Codex (AI)**: Add supported Character coordination preflight using the canonical origin-scoped manifest, distinguish Cloudflare discovery refusal from account/capability failures, and cover failure/retry behavior through real HTTP. See [the runbook](../docs/characters.md#agent-coordination).


- 2026-10-18 — **Codex (AI)**: Convert Mac menu bar process CPU counters with the host Mach timebase. Apple Silicon readings now agree with macOS CPU seconds; regression coverage compares the collector conversion with independent `getrusage` readings.
- 2026-10-18 — **Codex (AI)**: Add privately owned Characters with independent logins, inherited tier entitlements, session identity selection and Post as controls for posts/comments. Preserve principal account switching and independent private-subspace membership; add isolated real-API/browser acceptance. Capture early editor input during initialization. See [PR 1039 verification](../PRs/1039-characters-private-proxy-accounts.md).

- 2026-10-18 — **Codex (AI)**: Give installed Device scripts pages a centered, padded Builder container. Remove fixture-provided layout so browser acceptance catches missing page spacing.

- 2026-10-18 — **Codex (AI)**: Add editable agent tasks, todos and progress,
  a Mac browser manager with task claims/live viewing, verified Chrome/Chromium
  copies, device/task network controls and a private full-app container runtime.
  Isolated authentication/database configuration refuses production fallback.
  Packaged-container builds replace Mac-native libraries with verified Linux
  dependencies and fail installation on binary/version mismatches.
  Setup is documented in [the agent browser runbook](../docs/agent-browsers.md);
  verification and fixes are recorded in [PR #1033](../PRs/1033-agent-browser-space-isolated-agent-browsers-and-task-management.md).

- 2026-10-18 — **Codex (AI)**: Restore the existing password-title search, pagination and api.passwords 1.2.0 contract accidentally removed by the menu-bar merge. Preserve all menu-bar and script functionality.

- 2026-10-18 — **Codex (AI)**: Fix installed desktop browser Actions through the
  selected account endpoint while retaining actor, database and origin checks;
  correct paired-device Builder links to Things. [PR 1031 notes](../PRs/1031-mac-menu-bar-paired-device-builder-tools.md).

- 2026-10-18 — **Codex (AI)**: Add editable Mac menu bar and Device scripts
  Builder suites, private menu telemetry, freshly approved paired-Mac Bash
  commands, bounded result reads and explicit private-Thing/recipe saving.
  Negotiate versioned device capabilities and include collection styles with
  full inline search/pagination. Add isolated desktop/mobile acceptance tooling.
  [Details and verification](../PRs/1031-mac-menu-bar-paired-device-builder-tools.md).

- 2026-10-18 — **Codex (AI)**: Make the macOS lease-heartbeat failure test wait
  for renewal cancellation instead of a fixed 35 ms delay, resolving the
  unsigned-source test failure that blocked the Gmail desktop release.

- 2026-10-18 — **Codex (AI)**: Commander launcher Settings gear, stable process ordering, typed filters and sampled averaging windows, a resizable Processes pop-out with Keep above, and Settings maximize/restore. [PR #1030](../PRs/1030-commander-window-controls-settings-and-process-monitor.md).

- **Codex (AI), 2026-10-18:** Remove device-only theme and algorithm item counts from saves, imports, hydration, reviewed copies and home migration. Preserve canonical validation, private sync intent and browser-quota rollback. Remote capacity and native acceptance remain open. See the [capacity checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#device-catalogue-capacity-checkpoint--2026-10-18).

- **Codex (AI), 2026-10-18:** Verify the installed browser-manager connection and isolated default through its supported app controls and CLI. Update the local-first progress plan; native claim and artifact acceptance remain open. See the [recovery checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#installed-manager-connection-recovery--2026-10-18).

- **Codex (AI), 2026-10-18:** Retain account theme edits, imports, moves, titles
  and deletions in canonical device History atomically with local content and
  sync intent. Home History can read/export these versions with a custom database
  selected. Reuse independent History sync/export; native/API acceptance remains open. See the [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-theme-device-history--2026-10-18).

- **Codex (AI), 2026-10-18:** Save/remove cloud-backed mail settings locally with
  encrypted, independently retried account sync; preserve newer edits and show
  reviewed conflicts. Native/API acceptance stays open. See the
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#independent-mail-settings-saves--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Open anonymous/offline Mail through the existing
  encrypted store, separate device work from cloud refresh, and fence account
  mail by API origin, verified authority and operation lifetime. Remove silent
  device message truncation. Native browser/provider acceptance remains open;
  see the [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Integrate current main into the local-workspace
  branch, preserving device-only password search, media sandbox/offline assets
  and fail-closed local APIs. Combine password search and durable file receipts
  under capability 1.3.0. Local regressions, builds and isolated server checks
  pass; native acceptance remains pending. [PR #1000 integration](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#current-main-integration-and-local-password-search--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Stream authorized owned originals into scoped Blob storage and export with capability 1.16.0, removing retention preparation caps while preserving private authorization, atomic quota/refusal handling and cancellation. Large-file fixtures, manifest smoke and builds pass; native acceptance remains pending. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#owned-original-streaming-retention--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Keep local/account export files as native Blobs
  through canonical collection and ZIP downloads; preserve prepared anonymous
  scope fences and cancel stalled file streams. A 66 MiB import/export/import
  fixture verifies exact bytes with bounded reads. Native browser acceptance and
  remaining retention/capacity work stay open. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#blob-export-collectors--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Read selected ZIP transfers as Blob chunks, remove
  the smaller local import buffer ceilings, and assemble ZIP downloads without a
  whole-archive JS buffer. Preserve checksum/entry validation and atomic account
  upload intent. Native browser acceptance remains pending.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#blob-zip-transfer-checkpoint--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Keep native local files as Blob handles with bounded
  hashing, atomic post/draft snapshot checks and independent account multipart
  upload. Remove local-only copy and preview buffer ceilings while preserving
  paired-device limits. Unit/build checks pass; isolated Chrome sandbox startup
  blocks current native acceptance. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#native-file-blob-checkpoint--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Remove total password-refresh and retained-workspace
  discovery cutoffs. Fence older password pulls across tabs, preserve partial
  refreshes and cancel key traversal on identity change. Local regression evidence
  and remaining native checks are tracked in [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Remove fixed IndexedDB workspace/record budgets;
  use browser quota errors with atomic rollback, preserve refusal-marker cleanup
  and show stored usage without a fixed quota meter. Larger encrypted streams and
  failure paths have local tests; buffered adapters and connected-Chrome acceptance
  remain open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18: Align device password entry/file-metadata codec and encrypted-record capacity with the canonical account writer; preserve exact large values through export, sync and conflict copies. Aggregate workspace policy and connected-Chrome acceptance remain open. See [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Activate encrypted device-backed account password
  attachments with independent sync, visible unavailable files, complete-backup
  checks and stale-pull fencing. Native offline/reconnect/retention and regression
  tests passed locally; connected-Chrome recheck, full-suite coverage and
  current-head CI/deployment remain open. Added the HTML progress tracker. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Preserve canonical password-file deletion receipts
  and independent encrypted files/source archives through entry conflict review.
  Local API checks cover real upload/download, replay and owner isolation;
  account file UI activation and native acceptance remain open. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Added encrypted account password-file queue and
  retention groundwork with parent ordering, renewable cross-tab claims and
  whole-transfer identity fences. Account UI activation, delete replay and native
  acceptance remain pending; see [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Integrate main's complete password imports and Gmail
  changes into the local-first branch. Anonymous password attachments and normal
  1PUX backups now use encrypted device storage through a shared archive backend;
  clean offline browser round-trip verifies identical bytes at desktop/390/320px
  without account API calls. Account attachment sync and full-suite acceptance
  remain open. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI):** Preserve algorithm library display titles through
  local Rename, canonical transfer and conditional account sync; negotiate
  `api.algorithms-sync` 1.3.0 and retain protected profile boundaries. Verification
  is tracked in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI):** Route native account algorithm editing, selection
  and transfers through independent local queues; isolate training features and
  sessions by source workspace, add conflict review, and keep Vercel Analytics
  out of local/offline shells. Browser acceptance and wider coverage remain
  tracked in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Added protected account algorithm import/export
  and library placement adapters, immutable folder retries and owned-home-folder
  validation (`api.algorithms-sync` 1.2.0). Native account editor/feed activation
  remains pending. Details: [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-algorithm-library-transfer--2026-10-18).

- 2026-10-18 — **Codex (AI)**: Added independent conditional account algorithm selection and exact home receipts, with atomic device intent and pending-profile retention. Verified 67 isolated real API checks; native account editor/feed activation remains pending. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Prepared account algorithm device storage and
  conditional sync queues using the shared local writer, current authority
  checks, immutable retries and reviewed conflicts. Native facade, selection
  and editor activation remain pending. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-algorithm-device-queue--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Added conditional private algorithm profile
  synchronization through the existing protected writer, canonical Timeline
  receipts and atomic deletion/active-selection cleanup. Disposable real-API
  checks cover retries, conflicts and exact canonical transfer round-trip.
  Account offline editor and queue integration remain pending. Details:
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#conditional-algorithm-profile-synchronization--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Retained owned account Actions can execute
  offline through the native interpreters and queue their ordinary content
  changes for independent sync. Preserve operation leases, distinguish device
  run history from server receipts, and remove it with its owning Action.
  See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Native schema-backed Thing details now resolve
  locally for anonymous/offline workspaces, with scoped preview caches and
  recoverable dependency errors. Shared-schema authorization is preserved.
  See the [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#local-schema-detail-checkpoint--2026-10-18).


- 2026-10-18 — **Codex (AI)**: Add native local Home library browsing, mixed
  import/export and scoped caches/cut intent. Keep account-bound links and
  selected-plane remote authority separate. Cross-plane detail/editor routing
  and automatic consolidation remain pending. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Theme Studio can review retained device variants
  offline, preserve their original sync requests and recover one private home
  copy with canonical download. Native home library routing and automatic
  consolidation remain pending. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-18 — **Codex (AI)**: Add atomic local home storage, lossless theme
  migration primitives and an explicit home destination in the normal local API.
  Selected-database remote admission remains independent; native migration UI
  activation is still pending. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-18 — **Codex (AI)**: Preserve immutable home theme/selection receipt
  identity across selected-plane changes. The additive themes-sync 1.5.0 context
  retains current session/origin/plane checks and canonical home ownership.
  Legacy retries keep their original context while later edits finish locally.
  Real isolated API replay/refusal checks pass; home-cache migration remains open.
  Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-18 — **Codex (AI)**: Theme library display titles now rename offline
  for anonymous and retained account workspaces, sync independently, and survive
  canonical import/export. Removed the duplicate network preflight from the
  Rename UI while retaining remote adapter negotiation. Native desktop/mobile
  and isolated API round-trip checks pass locally; full rollout remains open.
  [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Theme library moves/deletes now finish offline
  through the dedicated theme adapter, with independent receipt-ordered folder
  sync. Anonymous folder deletion preserves children; active selection clears on
  deletion. Device discovery pauses offline and requires authenticated identity.
  Verified locally with workspace, device and native browser checks; broader
  rollout remains open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Account theme import and private copies now finish
  offline through the canonical importer, with independent conditional folder
  and theme synchronization. Native offline/reconnect and atomic placement API
  fixtures pass locally; see [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Account themes download canonical portable JSON offline, including pending edits and retained folder placement. Catalogue capability 1.2.0 keeps placement explicit without weakening protected writers. Real local browser/API evidence and the unfinished import/History work are recorded in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Theme saves flush native device persistence before completion; anonymous themes retain and export canonical History. Phone History exports stay reachable above floating controls. Local browser evidence and remaining scope are in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17: Account Theme Studio saves and selection now finish on-device with
  independent remote sync, exact conflict review and private copies. Local native
  offline/reconnect checks passed at desktop/390/320px; wider rollout remains
  incomplete. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17: Add conditional home-plane theme sync prerequisites, durable retry receipts, transactional theme quota and selected-theme deletion cleanup. Extend provider account-switch acceptance. Local API checks only; full local-first rollout remains gated by [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Account provider Settings now saves in the
  encrypted device workspace independently of account sync, with atomic
  environment conflict review and explicit fresh selected-value retention.
  Scoped reveal 1.3.0 binds retention to the current account and data plane.
  This is a local-first rollout increment; the full matrix remains open. See
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Add conditional account-provider writes and
  encrypted device retry queues using canonical Thing mutations and retained
  Timeline receipts. Local API verification covers retries after deletion,
  concurrent writes and identity fences. Account Settings integration remains
  unfinished. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#conditional-account-provider-writes--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Vault environment membership is now checked in
  shared content transactions, preventing generic edits/deletes from leaving
  orphaned entries that stop metadata sync. The disposable API regression passes;
  account write sync remains in progress. Integrated latest main into the feature
  branch and retained both test inventories. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Account Vault groundwork adds bounded, value-free metadata snapshots and exact-version selected reveals with encrypted device retention and stale-response protection. The loopback API fixture verifies existing authorization boundaries; account Settings/write sync remains in progress. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Secure Vault environments, secrets and provider
  connections can be authored anonymously and offline through the existing
  Settings forms and an encrypted device vault. Fix deletion notifications
  leaking entry names and reject malformed replacement provider tokens.
  Account provider sync remains unfinished. [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#anonymous-provider-and-environment-authoring--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Account passwords now save to encrypted device
  storage before independent, identity-bound sync, using a shared device-key
  lifecycle with backward-compatible envelopes. Offline unlock/export,
  immutable retries and reviewed conflict copies pass local browser checks;
  anonymous credentials remain isolated. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-encrypted-device-passwords-and-independent-sync--2026-10-17).


- 2026-10-17 — **Codex (AI)**: Anonymous encrypted device passwords reuse the
  canonical vault envelopes and normal editor/transfer UI, with independent
  passphrase unlock, idle locking and transactional conflict/cancellation guards.
  Local offline desktop/phone, two-tab and transfer checks pass; account Vault
  sync remains unfinished. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#encrypted-anonymous-password-manager--2026-10-17).


- 2026-10-17 — **Codex (AI)**: Integrate current main into the local-first
  feature branch; preserve Settings cards and upstream AI/Lopu changes. Verify
  offline storage/card access and anonymous/account History at desktop and phone
  widths, with 1,287 automated checks passing. Full rollout remains open.
  [PR #1000 integration evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#upstream-integration-and-offline-settings-acceptance--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Name device-authored History drafts offline and
  export anonymous draft content through the normal version reader. Shared
  naming keeps draft provenance and waits for account admission before syncing
  (`api.timeline` 1.20.0). Fixed anonymous capability checks returning rejected
  promises; native anonymous/account desktop and phone flows pass locally.
  [PR #1000 evidence and limits](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#device-draft-names-and-anonymous-version-export--2026-10-17).

- 2026-10-17 — **Codex (AI)**: History notes can be removed before their first
  sync; durable private removal identities and scoped cache revisions stop late
  retries and reads from restoring deleted notes (`api.timeline` 1.19.0).
  Verified locally through real replica races and offline native desktop/phone
  flows. Disposable integration database guards are configurable; full local
  feature acceptance remains open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#pending-history-note-removal--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Saved account History version names queue durably offline; note controls complete after local saving and sync independently. Preserve exact retries, conflict review, accepted export metadata and offline transport gating. Native desktop/mobile checks and remaining scope are in the [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#offline-account-history-names-and-notes--2026-10-17).


- 2026-10-17 — **Codex (AI)**: Ordinary account Things recover from retained History offline. Reconcile deletion intent without losing recovered content to delayed sync replies; verify native private recovery and reconnect at desktop/mobile widths. Attachment-bound/protected recovery and full-suite acceptance remain open. See the [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#offline-recovery-of-ordinary-account-things--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Restore and undo retained ordinary account Things
  offline through native History using shared comparison and atomic writers.
  Preserve conflict review, independent component copies, retry identity and
  genuine server receipts. Native cold-reload/restore/undo/reconnect checks pass
  at desktop/390/320px. Deleted-account recovery and broader rollout gates remain
  open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Export retained account History through the normal
  button while offline, including unacknowledged device versions with null
  receipts and explicit partial note/name context. Shared archive validation,
  cancellation and identity fences protect downloads. Native cold-reload exports
  pass at 1440/390/320px; remaining offline History controls and full rollout gates
  stay open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Retain each ordinary account edit and its canonical
  device History atomically, including local deletion and reviewed replacement.
  Reuse Timeline sync for private client drafts and preserve authoritative device
  versions through cache clearing. 640 focused checks and two native offline/
  reconnect/account-switch cases pass locally; broader acceptance remains open.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-device-history-capture-and-sync--2026-10-17).


- 2026-10-17 — **Codex (AI)**: Offline parent deletion now holds bound-media
  cleanup until the canonical parent version check accepts deletion. Reviewed
  account restoration preserves local image bytes; same-origin opt-in cascade
  receipts negotiate `api.things` 1.34.0. Three disposable native cases verify
  normal deletion, a newer remote edit, and cold-offline recovery. Full-rollout,
  current-head CI and deployed acceptance remain open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Open existing History from owned anonymous and
  offline account Thing menus; retire old menu callbacks and History modals when
  workspace identity changes. Cold-browser checks cover anonymous recorded data,
  private account cache reads, native account switches and 1440/390/320px version
  interaction. 969 focused checks pass; account-local Timeline capture/sync remains
  unfinished. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Restore Save as template for owned offline account
  posts with scoped retry/retirement guards. Delete bound post/comment media through
  the existing local file cleanup transaction and settle uncertain writes before
  remote parent deletion. Two clean-browser cases verify independent template bytes,
  offline deletion, private reconnect and 1440/390/320px rendering; 521 focused
  checks pass. Full local-first acceptance remains open. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Scope rich composer recovery to the current workspace,
  keep template copies independent, and prepare canonical draft identities before
  editing. Added native account/anonymous offline and pending-operation checks.
  Full rollout gates remain open. [PR #1000 detail](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Added explicit read-only recovery of account-only
  older plain comment drafts/templates. Fresh review and changed-source checks
  preserve originals while independent copies survive offline reload; anonymous
  editing makes no account-draft requests. Local phone and account-switch acceptance
  passes. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Added native cross-tab account-switch regression
  coverage for delayed draft recovery reads/copies and an uncertain private-comment
  response, including original-queue acknowledgment and exactly-once server readback.
  Local acceptance only; broader workspace gates remain open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Scope plain comment/reply drafts and offer reviewed
  earlier-device recovery without replacing current text or removing the source.
  Compact multiline fields preserve recovered line breaks and IME behavior.
  Local native checks verify posting through device draft-write failure and
  exactly-once verified reconnect. Full rollout gates stay open. Details:
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Scope the legacy native editor tree through the
  shared workspace storage boundary, retain old device bytes and offer reviewed
  account recovery into an independent item. Offline browser checks cover native
  recovery, draft-independent persistence and reachable narrow-phone controls.
  Full-suite and identity-transition gates remain open. Details:
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Generic Thing drafts now retain their captured
  workspace identity and recover the latest scoped device copy after a cold
  offline reload. Corrupt recovery stays intact with a visible error. Native
  anonymous editing/picker checks cover desktop and narrow phones; the held-draft
  posting regression still passes. Full-suite acceptance remains open. Details:
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Wire native account drafts to scoped local storage
  and independent private sync, bounded summary discovery and reviewed conflicts.
  Real local browser checks cover offline recovery, responsive picker, posting
  through draft 503s, private media reconnect and retirement. Legacy recovery and
  remaining full-suite gates stay open. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Add the account-local draft queue foundation over
  existing canonical local drafts, with immutable retries, separate editor/server
  revisions and atomic private media handling. Fence copying after account read
  refusals. Native client/worker activation remains pending; no account draft
  completion or deployment is claimed. [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Retained account files now fence known access
  refusals before fresh offline reads/exports and reject stale reauthorization,
  while preserving device edits. Dedicated/keyed export plans retain identity
  and refusal checks through final encoding. Cold native acceptance covers a
  real fixture 404, withdrawn preview and failed offline Download. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Complete retained account post/reply bindings now
  export offline through native Download menus, including pending text edits and
  deliberate file removals. Reuse the shared portable dialog across persisted
  Thing menus; verify fresh anonymous import, exact originals and responsive
  keyboard/touch controls. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Invalidate retained account export closures and
  prepared downloads after known read refusals or file cancellation. Cached
  Components now share the definitive-refusal cleanup used by posts; session and
  transient failures preserve offline content. Cross-tab native Download checks
  pass locally at desktop/mobile widths. Full acceptance remains open in
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17: Normal account ZIP imports now admit post/comment file bindings
  atomically on device, preserving order and independent receipt-dependent sync.
  Added canonical round-trip/refusal checks and extended native browser coverage.
  Full acceptance remains open in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Restore offline comment parent/root navigation
  for anonymous and account workspaces, including generic Thing discussions.
  Preserve actual authors, pending device edits and authorized root context;
  hide refused/deleted ancestor links. Three native browser fixtures pass.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Retain existing owned post/comment originals on a
  fresh device for native offline editing/removal, with atomic bounded admission,
  verified private reconnect and durable existing-ID deletion receipts. Correct
  inherited-audience comment PATCH payloads without relaxing server policy.
  Local fresh-context browser evidence passes; full local-first acceptance remains
  open. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Native post/comment media removal now commits
  offline and retries verified account cleanup with durable cancellation receipts.
  Delete 1.6.0 fences target/purpose/version; local bytes survive ambiguous replies
  and conflicts. Local browser evidence and remaining merge gates are in
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-post-and-comment-file-removal--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Account post/comment media now stages device bytes
  before upload and binds submitted content through confirmed file receipts.
  Attachment order/additions share the normal conditional post transaction;
  `api.things-update` 1.11.0 exposes the guarantee. Local verification and remaining
  merge gates are in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Account post/comment/reply authorship commits locally
  with independent verified-account sync, stable retries and refusal cleanup.
  Native offline private post and nested reply checks pass; bound media/draft sync
  remain open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Retain account discussion/comment reads offline
  with partial coverage, canonical comment-only kinds and atomic refusal cleanup
  across display caches. Native retained-file comments and schema-free Data
  previews use local paths. Local production-client checks pass; authoring/sync
  remains open. See [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-discussion-reads-and-cross-cache-refusal--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Native imported-file metadata editing now uses
  scoped local record eligibility rather than upload ID syntax. Anonymous offline
  edit/reload/export and zero remote writes verified in the production-client
  browser fixture; see [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#anonymous-imported-file-metadata--2026-10-17).

- 2026-10-17 — **Codex (AI)**: Standalone recording ZIPs now import, play,
  edit and export locally, then sync privately after verified login. Retention
  preserves annotations and purpose; native library deletion uses durable file
  queues without waiting for unsynced metadata. Production-client anonymous and
  account regressions cover cold offline playback and lost deletion responses.
  Full-suite acceptance remains open; see the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Normal account standalone-file ZIP imports now
  finish on-device with atomic bytes/content/queue intent. Independent changes
  sync separately; media references wait for real private upload IDs. Preserve
  canonical re-export byte targets when Components precede standalone files.
  Production-client offline import/reload/export/reconnect and 1440/390/320px
  checks pass. Document same-origin local storage for preview testing. Full
  managed/media acceptance remains open. [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-17 — **Codex (AI)**: Normal account Download now exports saved file
  bytes and offline annotations as canonical ZIPs without waiting for sync.
  Production-client cold offline Download → anonymous Import → native preview
  and retained-file exports pass. Full account imports/media coverage remains
  open. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-17 — **Codex (AI)**: Retain opened owned standalone files with bounded,
  version-checked bytes and native offline metadata editing/download. Reuse
  conditional sync and durable deletion receipts without duplicate uploads.
  Production-build cold reload and 1440/390/320px checks pass locally; the full
  local-first rollout remains incomplete. Details in
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Add durable deletion receipts for existing owned
  standalone files without their original upload request ID, retaining version,
  scope and authentication fences. Local storage/browser and capability checks
  pass; existing-file offline retention remains in progress. Details in
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Account Files picker, local folder moves,
  discovery and native previews now use scoped device persistence independently
  of upload. Preserve stable local IDs after sync, revoke retired media URLs and
  refuse shared-context/recovery-byte access. See the ongoing
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Queue completed account-file deletion locally,
  retaining recovery bytes through offline use and lost replies. Add native
  version review, full-quota restoration, durable delete 1.3.0 replay fences,
  ready-only moderation stamps and coalesced sync wake-ups. Ordinary account
  picker/list/media wiring remains pending. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#completed-account-file-deletion--2026-10-16).

- 2026-10-16 — **Codex (AI)**: Make queued file cancellation durable across
  offline use, lost responses and delayed upload starts. Reuse private,
  quota-accounted attachment receipts and the existing cleanup lifecycle; add
  native Cancel upload with retained bytes until confirmation. Real local
  browser/database and built API checks pass; completed-file deletion and normal
  account file UI integration remain pending. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#durable-upload-cancellation--2026-10-16).

- 2026-10-16 — **Codex (AI)**: Add conditional attachment deletion to the existing
  cleanup lifecycle. Stale/racing edits are protected, deferred cleanup remains
  retryable and billed, and built API discovery advertises delete 1.2.0. Real
  local database/browser and built-server checks pass; durable upload cancellation
  and local deletion wiring remain pending. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#conditional-attachment-deletion--2026-10-16).

- 2026-10-16 — **Codex (AI)**: Persist account file annotations and folder choices
  locally with an independent conditional sync queue, folder dependencies and
  native conflict comparison. Verified offline edits, lost replies and responsive
  review in the real local app; corrected the Vite fixture to reuse app-loaded
  modules. Normal account file picker/media/deletion integration remains pending.
  See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#durable-account-file-details--2026-10-16).

- 2026-10-16 — **Codex (AI)**: Add conditional file annotation and single-item
  placement to the existing APIs and account transport. Real local replica tests
  verify concurrent/stale writes, private bytes and canonical fixture cleanup;
  built Nitro discovery/docs/auth smoke passes. Native account file reconciliation
  remains pending. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#conditional-account-file-metadata--2026-10-16).

- 2026-10-16 — **Codex (AI)**: Add the durable account file upload foundation:
  atomic device bytes/intent, scoped multipart recovery, permission-preserving
  retries, and native sync status. Local browser verification covers offline
  admission and lost completion without duplicate byte uploads; ordinary account
  file/post UI wiring remains pending. See [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#durable-account-file-upload-adapter--2026-10-16).


- 2026-10-16 — **Codex (AI)**: Account post bookmarks/reactions now complete
  locally for read-only retained posts; native Saved/permalink recovery works
  offline and across tabs, with conditional independent sync, scope isolation,
  known-refusal eviction and stale-read fencing. Local clean-browser checks
  cover private sharing, logout, revocation and 1440/390/320px layouts. Full
  local-first acceptance remains open; see the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Cached account bookmarks and reactions complete
  locally and synchronize independently using conditional membership writes,
  immutable retries and native conflict review. Generic and legacy interaction
  mutations invalidate revisions atomically. Local replica/browser checks cover
  offline reload, cross-tab changes, lost responses and 320px review layout;
  full local-first acceptance remains open. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md#account-bookmark-and-reaction-synchronization--2026-10-16).

- 2026-10-16 — **Codex (AI)**: Anonymous Component Library now retains bookmarks
  and reactions to bundled definitions offline without creating owned copies.
  Verified reload, cross-tab changes, save ordering and 1440/390/320px layouts.
  Account interaction sync remains outstanding;
  [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Visited account Component/Schema catalogues now
  retain owned definitions atomically for offline editing; scoped tab changes
  refresh device catalogues and native Component previews. Verified multi-page
  retention, offline schema data creation, cross-tab edits and responsive bounds.
  [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Builder definition and Component source controls
  recover unfinished fields offline in isolated anonymous/account workspaces.
  Content saves no longer await draft/Timeline queues; private ordinary copies
  reuse canonical local transfer. Verified stale/malformed recovery, stalled
  drafts, native saves and 1440/390/320px layouts. Full matrix remains open;
  [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Normal account Downloads now export saved device
  edits offline through the canonical transfer pipeline, with complete scoped
  export snapshots, dependency/alias guards and explicit missing-content errors.
  Verified normal-dialog download, importer round-trip and cold offline reload;
  [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Ordinary account imports now create editable local
  private copies and queue sync atomically, reusing canonical copy preparation
  and stable retry identities. Verified native offline import/edit/reload and
  a real server export/import round-trip. Managed/file imports and the wider
  matrix remain open. Details: [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Ordinary account deletion and Builder reset now
  finish locally while offline and sync through conditional canonical deletes.
  Conflict review restores the account version immediately or deletes the
  reviewed version; folder/linked-child ordering and stale-read tombstones
  protect pending work. Local browser evidence and remaining merge gates:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous/offline Builder global and site pages reuse
  canonical route definitions, native rendering and scoped draft recovery;
  bounded caches refresh across tabs without sharing content. Save/reset complete
  independently of account drafts. Local offline/account/import browser evidence
  and remaining gates are in the [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Device component catalogue, native argument
  editing and independent version drafts now work offline. Saved copies open
  their exact local IDs; content creation completes independently of draft
  requests. Local browser coverage includes 1440/390/320px and stalled account
  drafts. Full local-first acceptance remains open. Details:
  [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Schema catalogue, authoring, copying and data
  forms now work in anonymous/offline workspaces. Schema and Thing creation
  complete independently of draft saves; recovery stays scoped, malformed
  snapshots are preserved, and account data waits for its schema to sync.
  Local offline, stalled-draft and responsive evidence is recorded in the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: The native Search page now filters saved device
  Things anonymously and offline using the shared canonical field grammar.
  Source-scoped caches/cursors keep online and device results separate; anonymous
  public search omits credentials. Local server comparison and responsive/cold
  offline checks are documented in the [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Lopu messages now save to scoped device history
  without login or network. Account messages queue the existing idempotent
  recorder after verified reconnect; failures retain local text. The normal nav
  and notifications page expose searchable offline history. Clean anonymous
  offline reload and disposable account reconnect checks pass locally.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Account folder moves now commit locally with sync
  intent and reconnect through conditional account writes. Pending placement
  wins over stale folder lists. Promise-based offline refusals also prevent an
  optional archive probe from crashing cold account folders. Native offline
  move/reload/reconnect passes locally at desktop/phone widths.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Settings → Things now exposes scoped device
  workspace usage and an explicit browser storage-protection request without
  login. Missing accounting retains last-known values with an error; identity
  changes retire reads. Offline reload, other-tab writes and native responsive
  failure/recovery checks pass locally.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous Timeline is discoverable through the
  normal Things library and search, using a protected read projection over
  canonical local history. Cold offline rename no longer requests a server
  capability manifest. Native offline navigation/reload is verified at
  1440/390/320px; intermittent startup failures remain a merge gate.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Page + related History resolves anonymous local
  composition offline through canonical references, bounded membership and the
  shared cursor contract. Includes race/scope regression coverage, native
  offline browser checks and cleanup for the disposable account API fixture.
  Preserves the review-bot cache-error fallback, verified with the combined build.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Restored local components now open in native detail
  pages and support local discussions, reactions and browser Actions. Routing
  uses scoped storage and local author projections, preserves deleted identities,
  and keeps public reads/account authority separate. See the local verification
  in [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Local History now downloads saved-version archives
  offline through the shared account resolver, retaining original content, names
  and notes with bounded output and cancelled-editor download protection. Native
  offline download and restored-page portable round-trip verified locally. See
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous History now restores, undoes and merges
  ordinary content offline through the shared account planner and atomic local
  writer, preserving independent recorded components and retry/CAS guarantees.
  Offline native UI and real local account API regressions passed. Full rollout
  remains unmerged; [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous variations now review and save merges
  offline using the canonical account comparison and recorded-component rules.
  Native preview, conflict choices, cold reload and account API parity passed
  locally. Current-content restore and the full local-first matrix remain open.
  [PR #1000 evidence](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous variations now create, checkout and
  save offline through History and the native Builder, sharing canonical branch
  and ancestry rules with account Timeline. Conflict/retry/rollback and clean
  offline desktop/phone checks passed; account API regression passed locally.
  The full local-first matrix still blocks merge. See the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous saved versions can be named, renamed
  and cleared offline through the existing Versions tab and a mutation planner
  shared with account Timeline. Canonical replay/concurrency, native offline UI
  and real local API regression checks passed. Full local-first rollout remains
  unmerged; see the [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Anonymous History owner notes now save/remove
  offline with canonical relational records, atomic limits, safe deletion
  retries and device-only status. Clean-browser reload/refusal/viewport checks
  passed; full local-first rollout remains unmerged. See the
  [PR #1000 note](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Anonymous ordinary content now retains canonical
  local Timeline versions and recorded native page previews, verified through
  offline import/rename/reload at desktop and phone widths. History uses isolated
  browser authority and never claims account sync. The full local-first matrix
  remains incomplete; see [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Things library text search now reads local content
  first, including anonymous/offline folders, with bounded pagination, visible
  errors and Retry. Account refresh preserves pending edits and scope isolation.
  Clean production-browser checks cover anonymous 61-row paging, account outage
  recovery, cold reload and mouse selection at 1440/390/320px. Full local-first
  completion remains open. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Local Component/Action/Data details now load native
  discussions and support owner rename without remote capability calls. Comments,
  nested replies, search and renamed titles survive a cold offline reload;
  anonymous public reads omit credentials. Local browser evidence covers
  desktop, 390px and 320px. Cloud History/handoff retain real authentication.
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Web Platform Components now run the real compiled
  sandbox renderer after a cold offline reload. Build-produced srcdoc and an exact
  CSP script hash retain opaque-origin isolation and existing network restrictions;
  embed/draft bundles keep standalone behavior. Production-CSP browser checks cover
  native DOM, workers, form events, errors, Stop and isolation probes. The broader
  local-first matrix remains unfinished. [PR #1000 details](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).


- 2026-10-16 — **Codex (AI)**: Bundled suites install atomically in anonymous
  workspaces using the shared canonical install plan. Browser Actions can use
  bounded local Things/data-Action adapters without HTTP. Offline gallery/edit/
  save/reload and JSON round-trip pass locally; isolated Web Platform execution
  offline remains unfinished. Vite preview preserves the existing runtime CSP.
  [PR #1000 checkpoint and verification](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous page Components and Collections now run
  local source Actions and refresh after native controls, including cold offline
  reload. Source caches and local form state use complete workspace identity;
  shared authorization and inert previews are preserved. Local 1440/390/320px
  acceptance and 446 checks passed. Full local-first rollout remains incomplete;
  see [PR #1000](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous Actions reuse the canonical bounded
  executor against device storage, with local authoring/editing, scoped nested
  data operations and protected execution details. Offline browser JSON
  round-trip and desktop/mobile checks pass; the live server regression remains
  100/100. Suite/request adapters and full rollout acceptance remain unfinished.
  [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Native local reactions, Saved and poll voting now
  work offline through scoped relational Things and shared validators. Saved is
  discoverable without login and caches are separated by workspace. Local browser
  desktop/phone checks pass; account sync and full-suite completion remain gated.
  [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Continue anonymous local-workspace rollout with
  native composer file/post saves, relational comments/replies and independent
  draft/template media copies. Posting does not wait for draft saving. Fixed
  restored-image editor URLs and missing comments after reload; verified offline
  desktop/mobile locally. Full-suite merge remains gated. [PR #1000 notes](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous Files supports normal picker saves,
  exact-byte downloads and copy/move offline. Native media resolves scoped local
  bytes with bounded, revoked object URLs; stable workspace API callbacks prevent
  repeated Thing-page loads. Local browser/test evidence and remaining rollout
  gaps: [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous Things ZIP import/export/copy/delete
  now keeps real file bytes and metadata atomically on the device, with canonical
  validation, dependency remapping and bounded quotas. Offline browser round-trip
  retained exact bytes after original deletion; uploads/media rendering/account
  sync remain unfinished. [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous algorithm profiles save, branch, train
  and transfer locally using canonical profile validation and ranking maths.
  Public feed pages rank on the device; training no longer bypasses the workspace
  facade through a beacon, and identity changes retire queued session events.
  Offline browser and transfer evidence, plus remaining account-sync and global
  ranking limits, are in the
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Anonymous Theme Studio saves, applies, deletes
  and round-trips named themes offline through canonical transfer validation.
  Root-session refusals retire outstanding workspace operations; browser storage
  opening now fails within a bound and permits retry. Local browser evidence and
  remaining account-sync/history gaps are in the
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md).

- 2026-10-16 — **Codex (AI)**: Local workspace rollout in progress: atomic
  account-scoped Thing writes, immutable retries, native Builder pending-page
  resolution, explicit conflict review and offline account cold startup with
  separately confirmed remote authority. Local disposable-fixture outage,
  reload/edit/reconnect and desktop/320px/390px checks passed; other feature
  families and full integration remain incomplete. See
  [PR #1000 checkpoint](../PRs/1000-codex-anonymous-local-first--support-anonymous-and-offline-local-workspaces.md)
  and [coverage matrix](../docs/local-workspaces.md). No rollout merge or
  deployment is implied by this checkpoint.

- 2026-10-18: Password title search now filters the whole private vault before pagination (`api.passwords` 1.2.0), cancels stale searches, and distinguishes no matches from request failure. Added HTTP pagination/owner-isolation and capability regressions.
- 2026-10-18 — **Codex (AI)**: Document the reusable video compressor as a
  Builder use case, including editable definitions, local encoding, saved
  presets and verified output. Record the completed media workflow separately
  from the still-paused standards catalogue backlog.


- 2026-10-18: Fix incident cleanup to recognize the automatic logout history entry, bound to the revoked test session; retain strict content and actor checks. Production dry-run caught this mismatch before any deletion.


- 2026-10-18 — **Codex (AI)**: Remove implicit production API forwarding from
  Vite and Nitro; missing local database/signing settings now fail closed before
  handlers or DB warmup. Restrict fixture destinations and redirects, add an OS
  isolated server smoke, and provide guarded admin cleanup for the accidental
  catalog acceptance account, with atomic identity/activity checks and dry-run.
  Details: [PR #1025](../PRs/1025-local-fallback-safety-prevent-production-test-data.md).


- Claude catalogue/workflow persistence validation: [PR #1016 notes](../PRs/1016-claude-catalog-workflow-keyless-claude-model-sync.md).

- 2026-10-18: Add a create-only admin import of the configured OpenAI key into the shared AI credential vault without exposing the value.
- 2026-10-18 — **Codex (AI)**: Add reusable local video pipelines and a Builder
  media-tools suite with editable saved layouts/settings, WebCodecs encoding,
  cancellation, progress, previews and downloads. Secure-host workers preserve
  the opaque preview sandbox and deny network access. Lopu now receives shared
  framework-discovery guidance. Suite installation requires capability 1.4.0;
  browser acceptance verifies real MP4/WebM outputs and responsive layout.
  [PR 1024 validation](../PRs/1024-media-pipeline-reusable-local-video-compression.md).

- 2026-10-17 — **Codex (AI)**: Stream complete 1PUX imports, preserve source data and rich fields, and add encrypted password attachments and file-inclusive backups. Remove arbitrary import/editor caps and document fork-safe storage setup. [PR #1015 validation](../PRs/1015-codex-password-import-fix-preserve-complete-1pux-imports-and-encrypted-password-attachments.md).


- 2026-10-17 — **Codex (AI)**: Add Gmail connection through Google OAuth, encrypted
  refresh authorization and Gmail API sync/actions with independent device/cloud
  message storage, labels, Trash, encrypted draft autosave and explicit sending.
  Durable receipts prevent replaying uncertain sends. Consent uses the system
  browser on iOS and desktop; setup is
  exact-origin vault configuration with documented Google verification requirements.
  Document isolated native build caches after concurrent signing-stage collisions.
  [PR #1014 details](../PRs/1014-codex-gmail-oauth-google-login-and-gmail-actions.md).

- 2026-10-17: Add explicit browser mail relay without cloud persistence, bundled desktop direct mail sync, and an iOS Mail shortcut. Preserve transport choice and credential origin boundaries; document native build and relay setup. [PR #1013 details](../PRs/1013-codex-mail-native-relay-native-desktop-mail-sync-and-browser-api-relay.md).

- 2026-10-17 — **Codex (AI)**: Prepare incoming mail PR #1009 for the authorized main promotion, preserving the current Settings sections and rerunning the mail/settings checks after integration.

- 2026-10-17 — **Codex (AI)**: Add private incoming-mail accounts, read-only IMAP/POP3 adapters, `/mail` and `/email`, combined and proxy inboxes, independent cloud/local sync, encrypted offline records and a paired loopback connector. Include its exact origin in the shared CSP. Setup is in README; [PR #1009 notes](../PRs/1009-codex-mail-provider-incoming-mail-accounts-proxy-inboxes-cloud-local-sync.md) record verification and remaining acceptance.

- 2026-10-17: Split admin System settings into AI Providers, Lopu, Platform,
  and Access & limits. Shared settings cards start collapsed, show descriptions
  and status summaries, preserve drafts, and open for legacy deep links. Labels
  and controls wrap without squeezing helper text into a narrow column. Details:
  [PR #1008](../PRs/1008-codex-settings-cards-split-system-settings-into-focused-tabs-and-collapsible-cards.md). — **Codex (AI)**

- 2026-10-17 — **Codex (AI)**: Fix Astra replies rejected by Chat Completions tool/reasoning compatibility. The shared model registry now routes GPT-6 Astra native tools through Responses, publishes its supported reasoning levels and pricing, and preserves provider-default or selected reasoning across tool hops. Both API manifests advertise reply 1.19.3 and catalogue 1.5.1.

- 2026-10-17: Add automatic native-main TestFlight publishing, version allocation, pre-upload widget/signature checks and exact-build processing verification. Add production-only GitHub OIDC delivery and create-only Apple credential migration through the shared admin vault; see [PR #1006 validation and rollout](../PRs/1006-codex-ios-testflight-vault--automatic-ios-testflight-publishing.md).

- 2026-10-17 — **Codex (AI)**: Support a separate Anthropic Models API credential for catalogue discovery when Claude OAuth cannot list models. Keep replies on Claude Code OAuth and show redacted HTTP failure reasons in admin sync reports.

- 2026-10-17 — **Codex (AI)**: Daily provider model inventory sync, bounded
  model-not-available recovery and admin manual refresh. Retired models leave
  Lopu/shared selectors; per-provider allow-all and auto-allow-new checkboxes
  preserve individual choices. Includes Fable 5.1, transactional publication,
  complete-list validation and fork-safe cron setup in README.
  Details: [PR #1004](../PRs/1004-codex-provider-model-sync--sync-available-provider-models-and-admin-allow-controls.md).


- 2026-10-16 — **Codex (AI)**: Raise Lopu model/settings popup positioners above the floating window and mobile scrim; bound long popup bodies to the viewport so their controls remain scrollable.

- 2026-10-16 — **Codex (AI)**: Keep fresh Lopu chats ready to send while unrelated background tasks run; scope busy checks and Stop to the selected conversation.

- 2026-10-16 — **Codex (AI)**: Post creation, editing, rich comments and plain
  comments/replies no longer await account draft sync or cleanup. Completed
  drafts retire locally immediately; late saves cannot overwrite the next
  composer, and uncertain post retries keep their frozen identity. Verified
  private post/reload and mobile comment/reply against a disposable local API
  account with draft requests blocked; no production account data changed.
  Details: [PR #999](../PRs/999-codex-independent-post-draft-saving--fix-posting-blocked-by-draft-saving-failures.md).

- 2026-10-15 — **Codex (AI)**: Native Password AutoFill explicitly uses the
  data-protection Keychain so macOS enforces the shared access group and
  device-only accessibility. Missing signing-group configuration fails closed.
  See [PR #996](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- 2026-10-15 — **Codex (AI)**: Add isolated no-login native draft previews and the stdio MCP `thingtime_render_and_export` tool, reusing canonical transfers, schema validation and native renderers. Return bounded JSON/PNG artifacts with diagnostics, rejecting transparent CSS Color 4 text and zero-size fonts; keep Actions, account data, assets and publishing unavailable. Local clean-browser and disposable importer verification: [PR #998 evidence](../PRs/998-codex-anonymous-render-export--no-login-native-draft-rendering.md).

- 2026-10-15 — **Codex (AI)**: Deliver the web password vault separately from native Apple provisioning; reject internal Action principals at the vault boundary even with a bearer header. [Web release #997](../PRs/997-codex-password-manager-web--encrypted-web-password-manager.md); native providers remain in #996.

- 2026-10-15 — **Codex (AI)**: Password-manager preview QA confirms encrypted HTTPS/native persistence and responsive layout; cancel pending QR scans on editor closure and refresh native credential catalogs after edits. Native identity updates are ordered through logout; iOS background sync preserves active connections for the same owner. Native signing remains gated by the Apple agreement/profiles. [PR #996 details](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- 2026-10-15 — **Codex (AI)**: Add a private password library using reusable
  Thing field mods, account/session encryption and server-assisted recovery,
  TOTP QR imports and capture cleanup, and 1Password/Chrome/Apple import/export.
  Reject internal Action principals at the vault boundary even when they carry
  an Authorization header.
  Keep native providers in a separate release so Apple provisioning does not
  block the web vault or existing native packaging. Correct managed worktree
  port identity and prune non-target image binaries from Vercel functions.
  [Setup and security model](../docs/password-manager.md); [PR #997 validation](../PRs/997-codex-password-manager-web--encrypted-web-password-manager.md).

- **Account credential encryption**: integrated stable per-user keys, exact-password and live-session wrappers, server-assisted background/recovery access, guarded legacy migration and password-reset preservation. Local API acceptance verifies two saved accounts survive recovery while old sessions and reset replay fail. Google client creation and a real account API request are verified; remaining provider acceptance is tracked in [PR #992](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md). — Codex (AI), 2026-10-14

- **Third-party account library**: grouped service/subservice cards, multiple owner-private encrypted OAuth accounts, Google readonly subservices, new-tab sign-in with env-pinned callbacks, one-use session-bound state, safe server-side reuse, refresh serialization, and owner-scoped caches. Facebook identity and posts have separate grants; ChatGPT hosted identity is gated by an approved OpenAI client. OpenAI API and Claude Code OAuth cards reuse Secure Vault. Fork setup and manual QA are documented in README/TESTING. Password/session encryption and real-provider acceptance remain pending; see [draft PR #992](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md). — Codex (AI), 2026-10-13

- **Credential encryption preparation**: tested password/session key-wrapping primitives now preserve a stable data key across rotations and reject altered owner, record, purpose, session and expiry metadata. Runtime credentials still use the existing server-key vault; login/recovery and migration remain open in [PR #992](../PRs/992-service-account-library-add-multi-account-third-party-service-library.md). — Codex (AI), 2026-10-13
- 2026-10-15 — **Codex (AI)**: Add a private password library using Thing field
  mods, account/session encryption with approved server-assisted recovery,
  TOTP QR imports, 1Password/Chrome/Apple transfer and shared Apple credential
  provider targets. Restrict desktop credential forwarding to the selected
  HTTPS account endpoint; distinguish managed worktree names to prevent PM2
  collisions. Prune non-target image binaries from server packages so local
  cross-platform installs fit Vercel function limits. Setup: [password manager](../docs/password-manager.md).
  Validation and remaining native gates: [PR #996](../PRs/996-codex-password-manager--encrypted-password-manager-and-apple-credential-providers.md).

- 2026-10-13 — **Claude (AI)**: Unified Timeline named versions, undo this
  change, compare with now and version export (`api.timeline` 1.18.0): new
  `timeline-version-name` relational records behind the `name-version`
  command (one protected unbilled record per event, every name/rename/clear a
  metered effect event in the version's branch, page and entry reads carry
  `names`), `mode: 'undo'` on preview/apply-version through the existing merge
  engine (committed as a restore labelled `Undid change`, no new operation
  value), a client-only compare-with-now view over the existing recovery
  preview, GET `export=1` with its own `timeline.export` limit, and the opt-in
  `test:timeline:versions` HTTP suite. Details in
  [docs/unified-timeline.md](../docs/unified-timeline.md#named-versions-undo-compare-with-now-and-export--2026-10-13).
  PR note: [PRs/993-…](../PRs/993-claude-history-browser-integration--unified-timeline-named-versions-undo-compare-export.md) (PR #993).
- 2026-10-13 — **Claude (AI)**: Unified Timeline contextual messages. Owner
  notes, Lopu explanations and derived system lines on every recorded change:
  new `timeline-note` relational records, `add-note` / `explain-change` /
  `remove-note` Timeline commands (`api.timeline` 1.17.0, page and entry reads
  now carry `notes`), a `timeline.explain` rate limit, IndexedDB note cache and
  offline queue, Changes / Message / Versions tabs in the History detail panel,
  message bubbles in List / Cards / Frames with a Messages toggle. Details in
  [docs/unified-timeline.md](../docs/unified-timeline.md#contextual-notes-and-lopu-explanations--2026-10-13)
  and the PR note
  [PRs/991-…](../PRs/991-claude-history-browser-integration--unified-timeline-contextual-messages.md)
  (PR #991).
- 2026-10-13 — **Codex (AI)**: The Mac node now collects bounded battery and
  adapter measurements, with detailed publishing negotiated through device
  state 1.10.0. The device drawer shows battery status in Quick controls,
  detailed readings under system hardware, and an expandable full Things page
  shared with the drawer. Device right-click menus open that page. The local
  Electron build now installs its separately locked MCP helper before building
  in a fresh worktree and preserves an available installed app signing identity.
  The shared device page uses context-free layout wrappers so expanding it does
  not trip the app recovery screen. The installed app footer now identifies its
  bundled branch and full commit instead of the selected server's deployment.
  Follow-up: installed-app QA found the selected production server's older
  device-state contract left every detailed row empty. The paired local Mac
  now uses a narrow signed Node battery read in both device views, with an
  adapter registry fallback and live-value acceptance checks in the project
  guidance. The broad local snapshot remains blocked by XPC policy. The
  installed signed app now shows real cycles, capacity, voltage and adapter
  values matching the Mac's IOKit reading in both device views. The Electron
  dev command now runs an isolated unsigned app beside the installed app,
  blocks Node service access, and cleans its profile and staged bundles on exit.
  Details: [PR #990](../PRs/990-codex-mac-battery-monitor-add-detailed-mac-battery-telemetry-and-full-device-things-page.md).

- 2026-09-30 — **Codex (AI)**: Unacknowledged server Action completions can now
  survive locally and synchronize through the shared Timeline outbox without
  rerunning the Action. Canonical events/relationships stay identical locally
  and remotely; proofs bind exact content, account and database. Local storage
  failures remain explicit. Timeline 1.16.0 / Actions 1.37.0; configured signing
  keys are required for recovery. Replica quota/tamper/idempotence and headed
  desktop/mobile reload/reconnect checks passed; fork setup is in README.
  Details: [PR #988](../PRs/988-codex-timeline-outcome-recovery-recover-action-completion-history-without-rerunning-actions.md).

- 2026-09-30 — **Codex (AI)**: Server Actions now save accepted-run and redacted
  outcome activity in canonical Timeline, including read-only runs. History
  survives Action deletion; quota failures distinguish refused execution from
  incomplete completion recording. Fable's four looks and the Action inspector
  use this shared activity with captured names and no replay/restore controls.
  Timeline 1.15.0 / Actions 1.36.0; no new collection, index or secret. Details:
  [PR #987](../PRs/987-codex-timeline-action-outcomes-record-server-action-outcomes-in-shared-timeline-history.md).

- 2026-09-30 — **Codex (AI)**: History can recover deleted ordinary Things at
  their original links as new private versions, with recorded component copies,
  reviewed folder placement and all prior history retained. Canonical Published
  branch heads survive deletion; stale/concurrent requests and failed copies
  refuse atomically. Timeline 1.14.0; no new collection/index/secret. Desktop and
  mobile recovery use the shared Fable History details. Details and limits:
  [PR #985](../PRs/985-codex-timeline-deleted-recovery-recover-deleted-things-privately-from-timeline-history.md).

- 2026-09-30 — **Codex (AI)**: Fable's Page + related scope now combines a saved
  page's owned Component, Action, Data and Schema histories in the shared browser.
  Current membership is authorized and bounded; shared authors' histories remain
  private, changed references reset paging, and cached canonical events survive
  failed refreshes. Timeline 1.13.0; no schema/index migration. Details in the
  [PR #984](../PRs/984-codex-timeline-related-history-show-a-page-and-its-related-things-in-one-timeline-history.md).


- 2026-09-29 — **Codex (AI)**: History browser and recorded component restore
  validation details: [PR #983](../PRs/983-codex-timeline-published-components-bring-timeline-designs-to-life-and-restore-recorded-components.md).

- 2026-09-29: Integrate the working History browser from Fable 5.1's PR #947:
  shared List/Cards/Line/Frames, recorded cards and property changes, URL filters,
  desktop details/mobile sheet, read-only comparisons and friendly variation
  controls over the existing Timeline core. Search/density are explicitly
  limited to loaded history. [Design mapping and remaining work](../docs/timeline-design-integration.md).


- 2026-09-29 — **Codex (AI)**: Published Timeline restore/merge now reviews
  recorded component definitions and creates private copies for the page in the
  same transaction as its content, history and storage accounting. Shared pages
  stay unchanged; stale component previews refuse, known absence stays explicit,
  and merges follow stable block identities after copying. Desktop/390px review
  and guarded API rollback/concurrency checks cover the flow. See
  [the implementation and remaining work](../docs/unified-timeline.md#published-component-restore-and-merge--2026-09-29).

- 2026-09-28 — **Codex (AI)**: Named-branch merges preserve recorded component
  definitions, combine independent changes and ask for overlapping choices.
  Inert previews show current/incoming/result versions; offline save/reload
  preserves selected captures and reconnect advances once. Added bounded private
  Timeline 1.11.0 comparison and mobile long-title wrapping. Full unit/build,
  focused HTTP/Timeline and desktop/mobile checks passed; TypeScript baseline
  unchanged. [PR #979](../PRs/979-timeline-component-merge-preserve-recorded-components-when-merging-timeline-branches.md).

- 2026-09-28 — **Codex (AI)**: Page versions capture readable component definitions
  as atomic linked Timeline records, using the same local/remote schema. History
  and visual branches preview recorded definitions, preserve offline drafts,
  and offer an explicit current-component preview. Added bounded private API
  reads, insertion/preview regressions and desktop/mobile acceptance. Timeline
  capability 1.10.0; nested runtime dependencies and dependency-aware merges
  remain open. [PR #978](../PRs/978-timeline-component-snapshots-preserve-recorded-component-definitions-in-timeline-page-versions.md).

- 2026-09-28 — **Codex (AI)**: Named page branches open in the visual Builder,
  sharing durable draft events and revision-checked saves with the field editor.
  Offline recovery, one-click inline saves, stale-push preservation and scoped
  current-component previews keep published content unchanged. Validated on
  desktop/390px, disposable HTTP, full unit/build and baseline TypeScript checks.
  [PR #977](../PRs/977-timeline-visual-branches-edit-named-timeline-branches-in-the-visual-builder.md).

- 2026-09-28 — **Codex (AI)**: Direct private named-branch lookup for cold
  editors, with account/database fences and canonical cache adoption that
  preserves queued pushes. Timeline 1.9.0; existing schemas and indexes.
  [PR #976](../PRs/976-timeline-branch-lookup-resolve-named-timeline-branches-directly-with-scoped-reads.md).

- 2026-09-28 — **Codex (AI)**: Named Timeline branches can open their exact
  historical content in the shared field editor. Device-first drafts survive
  reload, resume offline, and push through the existing revision-fenced queue;
  stale or divergent edits stay in History. Published Things are unchanged.
  Added private bounded checkout in `api.timeline` 1.8.0, API regressions and
  desktop/mobile acceptance. Visual Builder branch switching remains open.
  Details: [PR #975](../PRs/975-timeline-branch-checkout-edit-named-timeline-branches-with-durable-offline-drafts.md).

- 2026-09-28 — **Codex (AI)**: Named Timeline branches can review and merge a
  selected version with explicit conflict choices. Merges use the existing
  canonical local/remote event and branch queues, survive offline reload and
  retries, and preserve the version after a stale push. Published Things stay
  unchanged. Shared version reconstruction retains folder moves through later
  drafts. Added real API and desktop/mobile offline acceptance; `api.timeline`
  advances to 1.7.0. Direct branch checkout/editing remains in progress.
  Details: [PR #974](../PRs/974-timeline-branch-merge-review-and-merge-versions-into-named-timeline-branches.md).

- 2026-09-28 — **Codex (AI)**: Fixed a Timeline null-connection crash on
  signed-out pages and sign-out transitions. Require a viewer and connection
  before checking account/database identity; preserve same-viewer cached
  history and all scope fences. Added a regression and desktop/mobile
  sign-in/sign-out acceptance.

- 2026-09-28 — **Codex (AI)**: History can open its Thing in the home database
  through an explicit selection change. Links pin account/database identity;
  Thing-page caches and cross-tab invalidation keep same-id records separate.
  Root data shares Timeline's canonical database key, and negotiated optional
  API preconditions refuse stale-source reads/writes before handlers run.
  MongoDB endpoint capability 1.1.0; no Timeline record-format change.
  Fallback deployments forward the same source precondition as root identity;
  the upstream enforces it without breaking ordinary Thing reads/writes.
  [PR #972 details](../PRs/972-timeline-thing-navigation-open-history-things-in-their-matching-database.md).

- 2026-09-28 — **Codex (AI)**: Home history is accessible while a custom database
  stays selected. Saved themes expose History; Timeline offers Home account and
  Selected database views. Shared connection leases prevent duplicate home
  uploads and keep each database's pending edits/cache separate. Explicit scoped
  API routing covers branches and restore with existing account/source fences;
  Timeline 1.6.0. Opening Timeline also closes the History modal.
  [PR #971 details](../PRs/971-timeline-home-scope-keep-home-history-accessible-across-database-selections.md).

- 2026-09-27 — **Codex (AI)**: Lopu continuations recover completed tool results
  from their exact private background transcript, so a checkpoint after an
  Action preserves its output without rerunning it. Account, chat, deployment,
  retention and completion checks remain required. Expired task outputs stop
  repeated polling. Reply capability 1.19.2.
  [PR #969 details](../PRs/969-lopu-checkpoint-tool-results-preserve-completed-tool-results-when-lopu-resumes.md).

- 2026-09-27 — **Codex (AI)**: Saved theme creation, token/visibility updates
  and deletion now record approved token versions in shared History. Content,
  head and storage commit together in the home database, including under a
  custom data-source selection. Identical saves add no event; deleting at the
  storage ceiling retains the prior version. Timeline 1.5.0 and themes/delete
  1.1.0; dedicated restore, selection history and legacy coverage remain open.
  [PR #970 details](../PRs/970-timeline-theme-history-record-saved-theme-changes-in-shared-history.md).

- 2026-09-27 — **Codex (AI)**: Timeline quota acceptance uses synthetic accounts
  and the normal admin API on a guarded disposable replica. At the exact limit,
  reads, folder organization and deletion retain history; refused edits/restores
  leave content, events and accounting untouched. Below-usage downgrades remain
  refused. Storage errors now explain that retained history uses space instead
  of promising deletion will free it. Fork-safe test setup is in README.

- 2026-09-27 — **Codex (AI)**: Things display-name edits for themes, algorithms,
  emoji and chat archives now appear in shared History. Strict title-only
  snapshots preserve protected payloads; content, quota and history commit
  together. Stale/refused writes and unchanged titles add no successful event.
  The Thing permalink updates immediately after Rename, and optimistic views
  preserve protected source names. Temporary refresh failures keep the matching
  cached Thing with a retry control; access refusals clear it.
  Timeline 1.4.0 / Things 1.33.2. Dedicated
  content writers and protected restoration remain in progress. See
  [PR #966 details](../PRs/966-timeline-library-history-record-library-renames-in-shared-history-and-refresh-thing-views.md).

- **2026-09-27 · Codex (AI):** Added 41 reusable native traversal programs and bounded synchronous callback definitions saved as Component data. Verified 116 native cases, edited-filter save/reload/reuse, private API round-trips, responsive layout and production output; Actions contract is 1.35.0. See [PR #962 details](../PRs/962-web-standards-traversal-reusable-native-traversal-and-editable-callback-programs.md).

- 2026-09-27 — **Codex (AI)**: Folder deletion records each child move before
  removing the folder; shared transactional ancestor checks prevent deleted
  destinations and concurrent cycles. Compact placement history restores exact
  saved content, and the open Thing refreshes after restore/merge. Protected
  library moves retain folder metadata only. Timeline 1.3.0 / Things 1.33.1;
  [PR #965 implementation and acceptance](../PRs/965-timeline-folder-history-record-folder-moves-and-restore-their-exact-thing-history.md).

- 2026-09-27 — **Codex (AI)**: Private account autosave for post/comment, Thing,
  definition and schema editors; shared draft/template picker, reusable post
  templates with independent media, revision-safe recovery and scoped local
  workspaces. Preserve original definition versions during recovery so stale
  drafts cannot overwrite newer saved content; retain recovered text in History.
  Preserve raw JSON schema input through account recovery and parse only for
  validation/publication, including schemas copied from the platform catalog.
  Verified full unit, production output, real API/media and browser recovery
  flows against current main. See [PR #957 details](../PRs/957-codex-account-drafts-autosave-account-drafts-and-add-reusable-post-templates.md).

- 2026-09-27 — **Codex (AI)**: Lopu Mac/browser dictation waits five seconds
  before sending the current message draft. Settings → Lopu → Voice transcription
  and the voice gear share a custom 1–120 second delay. Chat settings adds
  **Hear me out**: keep listening and ask “Send now?” every ten seconds of silence,
  with no automatic send. Manual Stop retains the draft; stale timers and rejected
  sends cannot lose text. Removed the Mac dictation capture's fixed 1.5-second cutoff.
  See [PR #961 details](../PRs/961-codex-voice-silence-settings--configurable-dictation-silence-and-hear-me-out.md).

- 2026-09-27 — **Codex (AI)**: Canonical Thing changes from server Actions and
  Lopu tools now retain trusted origin and group nested writes through the
  existing relational Timeline operation links. Concurrent calls stay isolated;
  partial failures record only committed edits, and browser preparation claims
  no execution. Shared local/remote record schemas remain unchanged. Complete
  Action outcomes and ordinary browser execution receipts remain in progress.
  [PR #959 details](../PRs/959-timeline-mutation-coverage-preserve-action-and-ai-provenance-in-thing-history.md).

- 2026-09-27 — **Codex (AI)**: Reviewed PR #954 against current main, preserved Lopu Ask/Full permissions with prompt settings, validated all 100 public schema definitions, and fixed concurrent attachment-save rollback deleting a completed file. Full unit suite, 902 API checks, real-byte acceptance, settings isolation/concurrency, production web build and iOS simulator build pass; no added TypeScript diagnostics. [QA details](../PRs/954-post-schemas-attachments-make-all-schemas-copyable-fix-uploads-and-add-lopu-prompt-settings.md).


- 2026-09-27 — **Codex (AI)**: Add 30 reusable XPath query, expression, namespace and result programs, with owned document isolation and synchronous work limits. Negotiate Actions 1.34.0; validate saved edits and native browser behavior. See [PR #958 details](../PRs/958-web-standards-xpath-reusable-native-xpath-query-and-result-programs.md).

- 2026-09-27 — **Codex (AI)**: Unified Timeline work in progress: shared local/API
  event and relationship records, durable draft recovery, private relational event/link Things and transactional
  ordinary Thing history. Shared History now previews restores and three-way
  merges with explicit conflict choices and idempotent, version-fenced commits.
  Named branches now use separate branch/Thing head records, durable local
  commands, private exact-version reads, and transactional forward-only pushes.
  Concurrent/deferred pushes preserve versions and show per-branch outcomes.
  Large versions retain separate snapshot parts, so history cannot strand later
  edits or deletion; the real API grow/shrink/restore/delete regression passes.
  IndexedDB upgrades pending work to atomic relationship records; server ancestry
  uses exact parent links and existing shared indexes. Lopu preserves missing/dirty page context instead of treating it as an empty
  page. Disposable replica-set and browser evidence, limits and outstanding
  delivery gates: [PR #956 notes](../PRs/956-unified-timeline-add-relational-timeline-history-and-durable-branch-synchronization.md) and [implementation contract](../docs/unified-timeline.md).

- 2026-09-27 — **Codex (AI)**: Add 53 reusable ARIA object programs with native nullable reflection, owned element relationships and frozen-list identity; negotiate Actions 1.33.0. Make animation stages grow to keep both tiles visible. Validate production output and retain the managed loopback dev stack; see [PR #955 details](../PRs/955-web-standards-aria-reusable-native-aria-object-programs.md).

- 2026-09-27 — **Codex (AI)**: Lopu can execute saved browser and server Actions
  from chat. Per-chat **Ask before running** and **Full access** controls gate
  mutations, persist safely across chat/account changes, and retain existing
  Action, account and storage boundaries. The internal host shares canonical
  data routes with Nitro and works in durable workflows. See
  [execution contract](../docs/lopu-action-access.md) and
  [PR #953 validation](../PRs/953-codex-lopu-workspace-actions--allow-lopu-actions-with-per-chat-access.md).

- 2026-09-27 — **Codex (AI)**: Follow-up to the live Lopu Action run: large
  Thing reads now offer lossless, authorized JSON Pointer pages instead of
  repeating a truncated summary. Workspace select errors report their exact
  allowed values, so Lopu can correct categories without trial writes. See
  [PR #960 validation](../PRs/960-lopu-action-observation-lossless-inspection-and-actionable-category-errors.md).

- 2026-09-27 — **Codex (AI)**: Lopu can inspect Action contracts and check
  candidate inputs without execution. Invalid inputs fail before confirmation;
  partial failures retain their run identity and recovery guidance. Newly
  authored workspace Actions expose canonical choices, numeric bounds and
  reference hints. Existing installed apps and their data are preserved. See
  [PR #964 validation](../PRs/964-lopu-action-guidance-inspect-action-contracts-and-recover-from-errors.md).

- 2026-09-27 — **Codex (AI)**: Lopu now recognizes JSON-labelled tool fences,
  repairs printed tool requests with bounded corrective hops, and restores
  lossless read pages across checkpoints with fresh access/revision checks.
  Private message metadata stores only read locators; Action failure recovery
  details now reach the next model hop. Reply capability is 1.19.1. See
  [PR #967 validation](../PRs/967-lopu-stall-recovery-fix-tool-call-stalls-and-preserve-read-context.md).



- 2026-09-27 — **Codex (AI)**: Mac/browser Lopu dictation now writes directly into the editable
  message field. Stop keeps partial words, recording again appends, and explicit
  Send uses the ordinary composer with late-result and rejected-send protection.
  See [PR #952](../PRs/952-codex-voice-composer-draft--keep-voice-transcription-in-the-editable-message-draft.md) for behavior and validation.

- 2026-09-27 — **Codex (AI)**: Web Standards adds 111 editable native animation
  programs with saved keyframes/timing, playback promises and callbacks, scoped
  receivers and cleanup. Both manifests/client negotiate actions-run 1.32.0.
  Browser validation includes native interpolation, keyframe copying and ignored
  option detection. See the [animation guide](../docs/web-standards-builder.md#native-web-animation-programs) and [PR #951 details](../PRs/951-web-standards-animations-reusable-web-animations-programs.md).
- 2026-09-27 — **Codex (AI)**: Publish all built-in schemas as copyable public
  Schema Things, preserve nested/JSON fields and render templates in forks,
  fix real Builder file commits, and let Lopu save chat attachments as durable
  private files for Thing properties. Add visible shared Lopu guidance,
  private tickable custom instructions, admin base-prompt editing, and shared
  prompt composition across chat, voice, musings and recording analysis.
  Includes isolated local upload/schema acceptance and native voice support.
  [PR #954 details](../PRs/954-post-schemas-attachments-make-all-schemas-copyable-fix-uploads-and-add-lopu-prompt-settings.md).

- 2026-09-27 — **Codex (AI)**: Add 40 reusable live/static range programs with
  editable boundaries, native document edits and bounded contextual fragments.
  Check owned endpoints and concrete native getters; negotiate actions-run 1.31.0.
  See [PR #950](../PRs/950-codex-web-standards-ranges--add-reusable-live-and-static-range-programs.md).


- 2026-09-27 — **Codex (AI)**: Add 81 reusable observer programs with database-authored callbacks, native records, scoped targets and synchronous mutation batches. Disconnect on completion/Stop, preserve unsupported results in callbacks, and negotiate actions-run 1.30.0. See [PR #949](../PRs/949-codex-web-standards-observers--add-reusable-observer-programs-and-database-authored-callbacks.md).
- 2026-09-27 — **Codex (AI)**: Recover from the Mac speech recognizer's observed
  empty-input retry during silence. Keep listening without a false service
  error, while preserving errors from failed captures that contain speech and
  from unrelated service failures.
- 2026-09-27 — **Codex (AI)**: Clear stale microphone/recognition errors when
  retrying Lopu voice input. Capture errors no longer linger as conversation
  history after permission is granted and a voice message sends successfully.

- 2026-09-27 — **Codex (AI)**: Add 149 reusable layout/Geometry programs with scoped browser metrics, hit tests, native scroll completion, quad/range measurements and removable media-query listeners. Preserve native mixin accessors and private Component save/reuse. See [PR #944](../PRs/944-codex-web-standards-layout--add-reusable-layout-and-geometry-standards-programs.md).

- 2026-09-27: Fix Mac Lopu voice input reporting `Microphone unavailable (network)`
  by routing standard desktop transcription through a signed Apple Speech helper.
  Preserve the existing chat/model flow, stop capture at lifecycle boundaries,
  and show actionable microphone/speech permission errors. See [PR #945 notes](../PRs/945-codex-mac-voice-input--fix-mac-lopu-voice-input-with-native-speech-recognition.md).


- 2026-09-27 — **Codex (AI)**: Add 102 reusable CSSOM programs, bounded native stylesheet/declaration receivers, scoped adoption and cancellable async replacement. Fix sample CSS masking adopted widths; verify private save/reload/reuse and native browser behavior. See [PR #943](../PRs/943-codex-web-standards-cssom--add-reusable-cssom-programs-and-native-stylesheet-editing.md).

- 2026-09-27: Add reusable CSS Typed OM programs for 249 catalogue entries, with native unit/math/transform/style-map receivers, bounded CSS factories and actions-run 1.27.0 negotiation. See [PR #942](../PRs/942-codex-web-standards-typed-css--add-reusable-css-typed-om-programs-and-native-style-maps.md) for native/API validation and delivery evidence.


- 2026-09-27 — **Codex (AI)**: Reusable CSS function comparisons cover 180
  catalogue entries (137 newly interactive), including maths, colour, transforms,
  shapes, grids, easing, counters and anchors. Scoped CSS probes distinguish
  syntax acceptance from native computed results and compare a control sample.
  Edited programs retain the existing private Component/Action save path;
  actions-run 1.26.0 advertises the additive contract. Details:
  [PR #940](../PRs/940-codex-web-standards-css-functions--add-reusable-css-function-comparisons.md).

- 2026-09-27 — **Codex (AI)**: Added 192 reusable SVG filter programs with visible
  original/filtered drawings, typed native values and private Component saving.
  Shared filter/PNG budgets preserve the existing isolated runtime; literal SVG
  booleans and non-element DOM ownership stay correct. Actions-run is 1.25.0.
  Validation and deployment: [PR #939](../PRs/939-codex-web-standards-svg-filters-add-reusable-svg-filter-programs.md).

- 2026-09-27 — **Codex (AI)**: Added 311 reusable SVG programs with native geometry,
  units, text, transforms, typed lists and primitive IDL constants. Namespaced
  documents and surface receivers keep bounded local resources; native probes
  report ignored bounding-box options as unsupported. Actions-run advances to
  1.24.0; private save/reload, browser boundaries and deployment checks recorded
  in [PR #938](../PRs/938-codex-web-standards-svg-add-reusable-native-svg-programs.md).

- 2026-09-27 — **Codex (AI)**: Added 145 reusable Canvas programs with native
  surface receivers, drawing, fonts, pixels, paths and typed settings. Fixed
  detached-context font no-ops by using the actual isolated surface. Bounded
  bitmap/path work and blocked runtime-document access; actions-run is 1.23.0.
  Details: [PR #936](../PRs/936-codex-web-standards-canvas-add-reusable-native-canvas-programs.md).


- 2026-09-27 — **Codex (AI)**: Web Standards Builder adds 95 reusable native media
  programs (89 newly interactive entries), local audio/video clips, editable
  playback settings, native media events and property/range/error results.
  Playback promises retain rejection and fence stale completions; initial mute
  uses the native setter. Both manifests/client require actions-run 1.22.0.
  Local validation includes restarting a crashed Nitro worker through the
  checkout's PM2 lifecycle command while preserving the disposable API scope.
  Details: [PR #935](../PRs/935-codex-web-standards-media-add-reusable-native-audio-and-video-programs.md).


### 2026-09-27 — Reusable live HTML event programs

- Add 107 editable HTML/GlobalEventHandlers examples with native listener options,
  IDL handler properties, propagation/cancellation controls and bounded event traces.
  Interactive coverage reaches 3,184 entries; the full catalogue remains incomplete.
- Report cancellation after native dispatch, clean up failed/exhausted bindings,
  and preserve ordinary private Component save/reopen behavior. Existing sandbox
  restrictions remain unchanged. Catalogue/client contract: 1.21.0.
  Details: [PR #934](../PRs/934-codex-web-standards-html-events-add-reusable-live-html-event-programs-and-native-handler-bindings.md).


- 2026-09-27 — **Codex (AI)**: Added 132 reusable Web IDL dictionary, field,
  enum and callback programs for events, files, fetch metadata, decoding,
  geometry and stream lifecycles. Interactive coverage reaches 3,077 entries.
  Saved callbacks and inputs use the existing isolated runtime; native errors
  and unsupported features stay visible. Catalogue/client contract: 1.20.0.
  Details: [PR #933](../PRs/933-codex-web-standards-webidl-options-add-reusable-web-idl-options-and-callback-programs.md).

- 2026-09-27 — **Codex (AI)**: Added reusable native destructuring patterns
  across declarations, assignments, parameters, catches and loops. Twenty new
  examples bring coverage to 2,945; Parameter Lists now demonstrates patterns.
  Getter-order differences remain visible. API/client negotiation advances to
  `api.actions-run` 1.19.0; runtime sandbox permissions are unchanged. Details:
  [PR #932](../PRs/932-codex-web-standards-binding-patterns--add-reusable-binding-patterns-and-javascript-examples.md).

- 2026-09-27 — **Codex (AI)**: Added 66 reusable constructor-signature
  programs, taking interactive coverage to 2,925 entries. Editable native
  call/new behavior, typed-array overloads, Promise order, Proxy invariants and
  saved defaults use existing Component language nodes. The catalogue contract
  is `api.actions-run` 1.18.0; runtime permissions are unchanged. Details:
  [PR #931](../PRs/931-codex-web-standards-constructor-programs-add-reusable-javascript-constructor-signature-programs.md).

- 2026-09-27 — **Codex (AI)**: Saved collection sources load cursor pages through viewer-authorized Actions, with older-result search, deduplication, retry and bounded accumulation. Copies preserve the source Action dependency; existing collection styling and editable row templates are retained. Details: [PR #929](../PRs/929-codex-builder-paged-collections-load-editable-collections-from-paged-action-sources.md).

- 2026-09-27 — **Codex (AI)**: Added 67 reusable TypedArray, iterator and
  generator intrinsic examples, taking worked coverage to 2,859 entries.
  Native byte conversions, callback traces, cleanup and protocol errors remain
  editable Component program data. Missing-throw behavior reports differences
  from ECMA-262 2026 without replacing native results. The catalogue contract
  is `api.actions-run` 1.17.0; runtime permissions remain unchanged. Details:
  [PR #928](../PRs/928-codex-web-standards-intrinsic-receivers-reusable-typed-array-and-iterator-examples.md).

- 2026-09-27: Added editable `tt-menu` controls with bounded native popovers, keyboard navigation and scoped dialog hosting. See [PR note](../PRs/925-codex-builder-menu-controls-editable-native-menus.md).
- 2026-09-27 — **Codex (AI)**: Reusable ECMAScript receiver and prototype
  programs fill 136 missing built-in examples and improve 22 existing ones.
  Editable binary data, iterator consumption, weak identity, promises, function
  receivers and local prototype extensions use existing Thingtime language
  nodes. The catalogue reaches 2,792 interactive entries; API/client catalogue
  negotiation advances to `api.actions-run` 1.16.0. Details:
  [PR #924](../PRs/924-codex-web-standards-js-receivers-add-reusable-ecmascript-receiver-and-prototype-examples.md).

- 2026-09-27 — **Codex (AI)**: Live Components expose scoped pending Action
  state for authored saving labels and disabled forms, plus current page identity
  for reusable page controls. Dialog close content
  and its accessible label can use the same sanitized, editable markup as
  the rest of the app.

- 2026-09-27 — **Codex (AI)**: Saved Component links keep their page and view
  mode inside Builder. Local Back controls can return through nested links
  within the same app, with an explicit fallback for direct entry.

- 2026-09-27 — **Codex (AI)**: Reusable live form programs add native reset,
  requestSubmit/submitter and user-edited validity examples. Shared DOM bindings
  resolve native methods despite named form controls, preserve immediate errors,
  and expose bounded event receipts. Form events explicitly opt in while runtime
  CSP keeps the origin opaque and denies submission navigation. Catalogue and
  client capability contract advance to `api.actions-run` 1.15.0. Details:
  [PR #919](../PRs/919-codex-web-standards-live-form-actions-add-reusable-live-form-events-and-validation-contexts.md).

- 2026-09-27 — **Codex (AI)**: Editable media forms can reset automatically
  after a successful receipt matches their generated operation id. Failed and
  sibling saves preserve drafts and retry identities. Attachment controls add
  configurable helper text, linked-URL visibility and local upload readiness.
  Nested discussions also isolate clicks from authored ancestor Actions.

- 2026-09-27 — **Codex (AI)**: Web standards adds 212 reusable HTML form
  examples with typed control state, text selection, validity and live
  option/radio collections. Native overload dispatch and detached collection
  allocation limits are covered by real-browser regressions. Reset remains
  requires-context after a native detached-document no-op was reproduced.
  The catalogue Action contract advances to 1.14.0. Validation includes private
  API round trips, browser execution and a full Vercel build. Details:
  [PR #914](../PRs/914-codex-web-standards-form-receivers-add-reusable-html-form-state-and-selection-examples.md).

- 2026-09-27 — **Codex (AI)**: Saved Builder Components can embed the standard
  Thing discussion with `tt-discussion`, retaining rich comments, replies,
  reactions, media and collection controls. Previews stay inert; target reads
  and writes keep the current viewer's permissions. Accepted comments refresh
  source-bound page blocks for related galleries and record revisions.

- 2026-09-27 — **Codex (AI)**: DOM receiver inspection and projection now use
  captured browser accessors, so named form controls cannot hide descendants
  from allocation/depth limits. Added reusable browser regressions and rejected
  shallow clones that would create a second receiver Document. Details:
  [PR #909](../PRs/909-codex-web-standards-dom-receivers-add-reusable-dom-receivers-to-web-standards-programs.md).

- 2026-09-26 — **Codex (AI)**: Web standards adds 158 editable detached-DOM
  examples through reusable program operations: native document/element/text
  receivers, node collections, attributes and class tokens. Run-local handles,
  native member policies and shared execution/allocation limits preserve the
  isolated runtime. Private API round trips and browser mutation/refusal checks
  cover the new path. Full platform demo coverage remains unfinished; these
  examples do not provide a live window/layout context. Details:
  [PR #909](../PRs/909-codex-web-standards-dom-receivers-add-reusable-dom-receivers-to-web-standards-programs.md).

- 2026-09-26 — **Codex (AI)**: Web standards edited draft saving. The authored
  save Action keeps the full program and current input defaults in a private
  reusable Component. Added bounded JSON Action inputs and preserved literal
  program data across Component rendering. Invalid drafts cannot save an older
  snapshot; resolved defaults and nested calls obey input byte limits. Details:
  [PR #908](../PRs/908-codex-web-standards-save-drafts-save-edited-web-standards-examples-as-reusable-components.md).

- 2026-09-24 — **Codex (AI)**: Web standards language programs. Added reusable
  class/function/generator, template and control-flow nodes with 28 authored
  recipes (25 additional interactive entries). Interface inspection now reads
  descriptors without invoking getters. Runtime HTML versions its compiler URL
  by content digest; both assets use no-store to prevent stale compiler reuse.
  Template encoding explicitly escapes backslashes before delimiters, with
  adversarial plain/tagged literal regressions.
  Details: [PR #903](../PRs/903-codex-web-standards-language-programs-add-reusable-javascript-language-definitions.md).

- 2026-09-24 — **Codex (AI)**: Add 120 interactive Web API entries for event and
  abort lifecycles, streams, native controllers, BYOB reads, queue strategies,
  streaming text encoding and compression. Editable Component programs share
  reusable expression builders and show observed delivery, backpressure,
  cancellation and closure. Browser support remains independently reported;
  no runtime permission or account access is added. See the
  [PR #902 validation note](../PRs/902-codex-web-standards-events-streams-add-reusable-event-and-stream-lifecycle-demos.md).

- 2026-09-23 — **Codex (AI)**: Complete saved planner date, filter and move bindings with reusable change/drag controls. Split the planner controls and days into editable Components, group daily visits once, preserve the original page-size choices and cancel delayed field changes when their binding changes. Local fixture requests now time out and negotiate Action protocol 1.11. See [PR #899 implementation and validation notes](../PRs/899-codex-builder-portable-app-programs-compose-editable-planner-and-themed-collections.md).

- 2026-09-23 — **Codex (AI)**: Add inherited Component theme tokens, instance-scoped CSS rules, deferred editable collection rows and configurable dialog/selection behavior. Builder app authoring uses the original HQ styles and saved relationship calculations. Copying preserves row Actions, media and dialog completion references. Index/group expressions negotiate Action protocol 1.11; production HQ data migration remains a separate reviewed operation.

- 2026-09-23 — **Codex (AI)**: Normalize Builder app record titles once and use shared field descriptors so each saved Action fits the existing signed mutation preview. Preserve reference permissions, archived labels, zero values, and empty text.

- 2026-09-23 — **Codex (AI)**: Add 248 reusable Web API member demos for URLs,
  collections, blobs/files, fetch objects and bodies, encoding, exceptions and
  geometry. All 272 runnable Web API recipes pass the Chrome runtime audit;
  missing browser/context support remains explicit. Definitions retain their
  full program and only the inputs they use. See
  [PR #901 validation and scope](../PRs/901-codex-web-standards-worker-api-add-reusable-web-api-member-demos-and-receiver-fixtures.md).

- 2026-09-23 — **Codex (AI)**: Expand the reusable Web standards catalogue to
  576 runnable JavaScript examples, including language control flow and
  well-known symbol members. Builder fields adopt asynchronous defaults while
  preserving visitor edits. Isolated workers get a bounded startup phase before
  their unchanged two-second execution limit; regression checks cover delayed
  startup, cancellation and filter reloads. See
  [PR #900 validation and delivery notes](../PRs/900-codex-web-standards-syntax-and-controls-expand-standards-language-demos-and-preserve-builder-filter-values.md).

- 2026-09-23 — **Codex (AI)**: Added authored declarative JavaScript fixtures
  for Intl, Object/Reflect, collections, promises, buffers and byte encodings.
  The shared isolated worker reports unavailable features before execution,
  without invoking getters during support detection. A local browser audit now
  checks catalogue recipe execution separately from definition validation. See
  [PR #898 validation notes](../PRs/898-codex-web-standards-runtime-coverage-fix-javascript-standards-fixtures-and-browser-availability-reporting.md).

- 2026-09-23 — **Codex (AI)**: Added the reusable Web standards Builder suite,
  a sourced standards inventory and editable isolated HTML/CSS/JavaScript demo
  programs. Inspection/context-dependent entries retain explicit coverage gaps.
  Shared query-form controls now collect their declared fields; development and
  Vercel builds include the sandboxed runtime. See the
  [PR #897 validation and coverage notes](../PRs/897-codex-web-standards-builder-add-reusable-web-standards-builder-catalogue-and-isolated-demos.md).


- 2026-09-23 — **Codex (AI)**: Ordinary shared Builder pages can expose an
  editable copy through the reusable `$install` control. Copying pins the
  account and preserves connected-record permissions. Revoked source access
  clears previously rendered data while transient failures retain it.
  Verified with separate local team accounts, private 50-Thing copies and
  membership revocation; production app migration remains in progress.
  [PR #896 details](../PRs/896-codex-builder-shared-app-copies--editable-shared-app-copies-with-live-access-checks.md).

- 2026-09-23 — **Codex (AI)**: Add saved, editable linked-record histories,
  child-form defaults, duplication, visit totals/status controls, discussions
  and image selection to the opt-in Builder composition. Copies use relative
  page links and stable save receipts. Existing records and access rules remain
  authoritative; production page migration is tracked separately.
  [PR #895 details](../PRs/895-codex-builder-linked-workflows--editable-linked-records-and-copy-safe-app-flows.md).

- 2026-09-23 — **Codex (AI)**: Editable planner/address workflows and record-bound source state. Validation and remaining migration scope: [PR #894](../PRs/894-codex-builder-app-workflows--editable-planner-address-and-record-workflows.md).

- 2026-09-23: Fence Builder source results, cached bindings and action receipts across record navigation and viewer/page/sharing changes so stale controls cannot target the previous record.

- 2026-09-23 — **Codex (AI)**: Editable app flows add day/week planner filters, readable record references, category-specific equipment choices, role-gated forms, grouped media and a saved address-search Action. Reusable local draft fallbacks, atomic patches and configurable select state preserve typed values through refreshes and reset on navigation. Local fixture validation only; live app migration remains separate.

- 2026-09-23 — **Codex (AI)**: Builder Components retain saved source bindings;
  reusable form, searchable selection, map and attachment primitives support
  record screens authored as editable Things. Browser Actions add bounded
  `each` and configurable expression budgets (protocol 1.9), and populated
  textareas reopen without a renderer crash. The local composition fixture
  exercises the existing record API without migrating live records or ACLs.
  Details: [PR #893](../PRs/893-codex-editable-builder-app--reusable-record-controls.md).


- 2026-09-23 — **Codex (AI)**: Saved browser Actions can collect cursor-backed
  GET lists with configurable response fields, deduplication and explicit
  budgets. Every page retains account/capability checks; incomplete lists
  fail visibly. Versioned client preparation protects older clients from
  silently truncating lists. The full-program composer includes a paginated
  request preset. See [browser Action documentation](../docs/builder-browser-actions.md).


- 2026-09-23 — **Codex (AI)**: Add saved browser Action request flows with
  endpoint allowlists, semantic capability negotiation, account fencing,
  shared execution limits and session traces. Add nested Fields/Source editing
  for saved Builder definitions and a full Action authoring mode with stale
  edit protection. Existing native workspaces are not yet converted. See
  [PR #890 acceptance notes](../PRs/890-codex-editable-service-components--editable-builder-definitions-and-browser-actions.md).

- 2026-09-22 — **Codex (AI)**: Hide empty user placeholders reconstructed from
  background reply output after reload, and retain an already-saved terminal
  reply instead of appending an empty duplicate. Preserve attachment-only
  messages, active output and manual Retry; stopped tasks remain stopped.

- 2026-09-22 — **Codex (AI)**: Include the pinned Claude runtime in Vercel
  Workflow execution packaging and check the worker bundle independently of the
  main server. Align each Claude-consuming function’s CPU architecture with
  its packaged executable. Reply capability 1.14.2 records the correction for a
  production failure before provider invocation. The follow-up PR records
  deployed acceptance and final release evidence; see the
  [follow-up note](../PRs/883-codex-lopu-workflow-claude-runtime-fix-claude-workflow-runtime-and-stop-recovery-display.md).
- 2026-09-22 — **Claude (AI)**: The five demo apps adopt PR #870's native
  controls — confirmation dialogs (`tt-dialog`) on every destructive control,
  a focus-timer countdown (`tt-countdown`) with `$ui` length pickers, a `$ui`
  "Hide unseen" toggle on the Thingmon dex — and return tidy results for the
  runtime's inline result panel. [PR #886 note](../PRs/886-claude-builder-demos-native-controls--demo-apps-adopt-native-controls.md).
- 2026-09-22 — **Codex (AI)**: Route native-tool GPT-5.6 Sol chat replies through
  Responses while retaining the selected reasoning effort and speed. The reply
  contract advances to 1.14.1 after authenticated preview QA exposed a rejected
  Chat Completions combination. Live repaired-path acceptance remains pending;
  details are in the [PR 867 note](../PRs/867-codex-thingtime-continuity-ux-seamless-lopu-and-things-controls.md).

- 2026-09-22 — **Codex (AI)**: Commit keyboard adjustments on the remote
  brightness and volume sliders. Arrow and range-navigation keys now send the
  displayed value, with duplicate pointer/keyboard completion suppressed.

- 2026-09-22 — **Codex (AI)**: Keep remote device telemetry flowing when a
  macOS application has a blank display name. The native heartbeat now uses
  its bundle identifier as the name and skips blank identifiers before paging,
  preventing HTTP 400 responses that hide brightness and file capabilities.

- 2026-09-21 — **Claude (AI)**: Five creative builder demo app suites on the
  📱 Apps tab — ✅ Done & Dusted (todo), 🔮 Thingmon (creature collector with
  60 generated original pixel-art species and a new `thingmon` domain pack),
  📸 Snapquest (photo hunt with real uploads), 📖 Branchwood (choose-your-own-
  adventure), 🌱 Pixel Garden (time-based growth on an interval source).
  Adds `schemas/appSuites/kit.ts`, `BehaviourSuite.content` (generic seeding
  of app content), `scripts/generate-thingmon-sprites.mjs` and the live
  verifier `scripts/verify-demo-apps.mjs` (151 checks). Details, gotchas
  (rolldown + JSON initialisers, nested `$item` lambdas) and the manual
  checklist: `PRs/864-claude-thingtime-builder-demos-2e2672--creative-demo-app-suites.md`
  and `TESTING.md`.

- **2026-09-21 · Codex (AI):** Seamless Lopu continuation with browser/server
  management, one aggregate iOS chat Live Activity, Builder settings and unified
  Commander navigation. Things now share post discussions, attach existing
  Things, recognize legacy folders, preserve scalar previews and expose broader
  management/rename controls. Shared discussions preserve paginated search and
  filters with authorized rich comment batches (Things 1.27.0). Generic Thing
  reads also protect device-command inputs and expiring file results. Action-run delivery defaults off; unlisted social
  previews retain context without indexing. Fix Nitro shell asset registration
  and writable Graphify working copies. Pre-merge review also hardens abandoned
  server task cancellation, workflow admission recovery and persisted local
  retry limits. See the [delivery note](../PRs/867-codex-thingtime-continuity-ux-seamless-lopu-and-things-controls.md)
  for validation and device/deployment limits.

- 2026-09-21 — **Codex (AI)**: Restore native display brightness on Apple
  Silicon Macs and refresh paired capabilities on heartbeat. Add a shared
  Things file browser in full-page, docked and pop-up layouts, with protected
  Thingtime files and bounded remote copy/cut/paste. Preserve originals on
  failed transfers and keep file bytes out of device history/events. Verified
  real brightness round-trip, repeated native/web tests, a full web build and
  desktop/mobile browser states. [QA and rollout](../PRs/878-codex-remote-device-files-fix-brightness-and-shared-file-browser.md).

- 2026-09-21 — **Codex (AI)**: Add 40 Mapbox, Google Maps/Places and larger-platform examples (540 total), isolated browser SDK loading with transient key controls, bounded Places POST searches and generated builder pages. `api.library-request` advances to 1.2.0; setup and verification guidance cover separate browser/server keys. [PR #880 details](../PRs/880-codex-library-maps-platforms-maps-and-major-platform-examples.md).

- 2026-09-21 — **Codex (AI)**: Added shared franchise list controls with search, relevant filters, result counts, 5/10/15/20 page sizes and infinite scrolling across records, histories, comments, media and planner days. Removed the eight-visit dashboard cutoff; paged planner moves retain the full day order. Details: [PR #879](../PRs/879-codex-franchise-list-controls-paginate-and-filter-franchise-lists.md).

- 2026-09-21 — **Codex (AI):** Require native app changes, including Thingtime
  Mac, Thingtime Recovery and Commander, to be rebuilt, verified, reinstalled
  and launched on the development machine before handoff, with installed-build
  and smoke-check evidence in the completion report.

- 2026-09-21 — **Codex (AI)**: Production franchise follow-up: restore saved
  comment attachments in workspace galleries, clear committed upload batches,
  and show safe Google Places setup or gateway error guidance. Contracts:
  api.things 1.24.0 and api.builder-workspaces 1.0.1.
  [PR #876 details](../PRs/876-codex-franchise-production-polish-media-galleries-and-places-errors.md).

- 2026-09-21: Added an integration builder index, 42 service pages and 500 individual example pages with reusable component blocks, private editing, and an idempotent admin setup action. Long account names now truncate in the mobile header, with a compact search trigger. Retired a stale Connections lookup that could block seeding at the MongoDB index limit. [PR #875 notes](../PRs/875-codex-library-builder-pages-integration-builder-pages.md).
- **2026-09-20 · Claude (AI):** Developer-experience follow-ups. Filesystem
  stand-in for the private S3 bucket (`THINGTIME_LOCAL_ATTACHMENT_STORAGE_DIR`,
  `localAttachmentStorage.ts`, dev-only `GET|PUT /api/v1/attachments/local-object`
  with HMAC-signed URLs, refused on Vercel) so uploads, previews, downloads,
  archives and moderation fetches run locally; `remix/scripts/seed-fixture.mjs`
  (`create`/`resume`/`cleanup`/`list`) seeds a user, folder and post with N
  stored files through the real API; `docs/feature-map/` per-domain maps linked
  from `AI_ALL.md`; `nitro.config.ts` duplicate `serverAssets` merged (the
  `shell` mount was silently dropped), `registry.ts` schema fields completed and
  the typecheck baseline ratcheted down; Graphify snapshot files are now
  read-only on activation so stale hooks cannot mutate committed snapshots;
  `npm run worktree-bootstrap` + `post-checkout` auto-bootstrap for linked
  worktrees (deps, env copy, derived-port `.claude/launch.json`, relative
  `core.hooksPath`). Validation: `test:attachments`, `test:api-capabilities`,
  `test:graphify-cas`, seed → archive → cleanup against the local stand-in.
  Details: [PR #863 note](../PRs/863-claude-dx-local-storage-fixtures-feature-maps--developer-experience-follow-ups.md).

- **2026-09-21 · Claude (AI):** Once-over review fixes for download-all
  archives and the local attachment stand-in. Archive: the 280 s deadline is a
  timer that aborts stalled upstream reads and now covers planning too (504 on
  overrun); `manifest=1`/HEAD probes authorize without presigning on their own
  `attachments.archiveManifest` window; bound rows past the cap return 413
  instead of a shorter ZIP; the traversal budget counts only visible Things;
  blocked linked media is withheld from `links.txt`; the `skipped` count is
  owner/admin-only and 404s carry one message; `sharedRoot` resolves a
  composition-only media root; long names keep their extension; client toasts,
  folder-pill caching and hook placement tightened (`api.attachment-archive`
  1.0.1). Stand-in: signing-secret retry, `PrivateS3ConfigError` on Vercel,
  foreign version ids as absent objects, honoured abort signals, one pipeline
  per completion, 400 for cancelled part PUTs, optional
  `THINGTIME_LOCAL_ATTACHMENT_STORAGE_ORIGIN`, ETag/304
  (`api.attachment-local-object` 1.0.1). Scripts: install lock in
  `ensure-dependencies.js`, `.worktreeinclude`-driven env copy and an attach
  entry in `.claude/launch.json`, seed-fixture cleanup/validation/realpath
  fixes, ratchet hard-fail on duplicate declarations. Details:
  [PR #865 note](../PRs/865-claude-dx-once-over-fixes--archive-and-local-storage-review-fixes.md).

- 2026-09-21 — **Codex (AI)**: Allow the franchise Google Maps SDK and map-service
  hosts in production/dev CSP while retaining the inline-script and eval bans;
  use raster map rendering and verify the explicit host policy.

- 2026-09-21 — **Codex (AI)**: Added an admin catalog importer on `/components`
  with whole-file schema validation, capability negotiation, bounded paced
  batches, cancellation and real publication counts. Functional demo runtime
  PR #870 is production-live; all 322 built-in demos and 18 suites are seeded.

- 2026-09-21 — **Codex (AI)**: Keep mobile sign-in hints above the floating
  assistant and DevKit buttons, with bounded scrolling for short viewports.
  Verified while testing the remote integration catalogue preview.

- 2026-09-21 — **Codex (AI)**: Enable 500 remote integration examples across 42
  libraries/services with searchable `/library` pages, editable demos, source,
  provider account/key entry and private reusable Things. The catalogue extends
  the previously delivered isolated runtime with capability 1.1.0. [Acceptance notes](../PRs/869-codex-third-party-catalogue-500-remote-integration-examples.md).

- 2026-09-21: Make demo forms run real Actions, preserve confirmation through
  composed pages, show results inline, and support bounded local component
  controls. Site forms and requests save private Things; template copying
  installs their dependencies. Added responsive browser regression coverage.
  [Validation notes](../PRs/870-codex-functional-thingtime-demos-functional-demo-controls.md).
- 2026-09-21 — **Codex (AI)**: Add the curated remote integration runtime, opaque
  preview documents, cancellable workers, credential-safe read-only provider
  requests, capability negotiation and reusable Component Thing rendering.
  Build and dev workflows generate the isolated runner. The catalogue ships
  separately after this backing infrastructure. [Validation notes](../PRs/866-codex-third-party-runtime-isolated-remote-integration-runtime.md).

- **2026-09-21 · Codex (AI):** Add a native builder service workspace for franchise
  operations: folder-backed customer/property/job/visit/equipment records, live
  role and customer access, direct record context menus, day/week planning,
  time and resource logs, per-record comments/media and Google Maps via the
  owner's Vault. Add environment selection for new Vault secrets and metadata-only
  environment moves for existing secrets/providers. Document fork setup and
  local role, scheduling, media and responsive regression checks.
  [Validation notes](../PRs/871-codex-jims-franchise-builder-franchise-workspaces-and-vault-environments.md).

- **2026-09-20 · Claude (AI):** Download all attachments. New
  `GET /api/v1/attachments/archive?id=<post|comment|page|folder|media>` streams
  one stored (uncompressed) ZIP of every file the caller may already read —
  posts/comments archive their gallery in stored order, folders walk nested
  folders and post galleries with each child re-judged on its own ACL, linked
  media lands in `links.txt`, and `manifest=1` returns the file list/bytes as
  JSON. Every file is signed through the existing content-endpoint gates; bounds
  are 500 files / 2 GiB / 1000 Things / 280 s. UI: a `Download all · N files`
  pill under multi-file post galleries, a folder-down button in the lightbox,
  a **Files** section (`Download all files`, `Share download link`) in the
  post/media ⋯ menus and the /things item menu, a `/media/:id` gallery button
  and a current-folder pill on /things. The share link is the canonical
  endpoint URL (no secret key): it downloads directly in browsers, `wget` and
  `curl` for whoever can view the Thing. Capability `api.attachment-archive`
  1.0.0 on both manifests; rate key `attachments.archive`. Validation:
  `test:attachments`, `test:api-capabilities`, lint, browser checks. Details:
  [PR note](../PRs/download-all-attachments-archive.md).

- **2026-09-19 · Codex (AI):** Make unlisted posts, pages and inherited media
  open through their canonical URLs, including fresh anonymous gallery visitors.
  Copy/share controls omit legacy secret keys; saved discoveries remain bound
  to the account or anonymous browser identity. Private/group-only access and
  moderation remain enforced. Removing the link audience revokes URL access.
  Details: [PR #860](../PRs/860-codex-plain-link-sharing-canonical-unlisted-urls.md).

- **2026-09-19 · Codex (AI):** Keep inherited secret-link context through nested
  comment/media galleries, standalone share menus and parent navigation. Show
  the resolved parent audience beside privacy icons; enforce intermediate
  moderation gates and negotiate the additive audience read contract.
  Details: [PR #857](../PRs/857-codex-inherited-media-audience-preserve-inherited-media-sharing.md).

- **2026-09-18 · Codex (AI):** Preserve the mounted page and unsaved UI state when
  a background session read temporarily fails. Recover initial session failures
  on return/reconnect, and invalidate same-origin tabs on account changes.
  Navigation and permission failures continue to fail closed.

- 2026-09-18 — Remove the post attachment count cap and add Retry all. Images and videos share ordered layouts, a popup player and shareable media links. Profiles include permitted direct/group audiences and previously collected secret posts, with account/browser discovery revoked by link rotation. [PR #852 validation](../PRs/852-codex-media-gallery-profile-access-unify-post-media-and-collect-secret-posts.md). Local validation uses worktree ports 18420–18422; Tailscale/Funnel is unavailable because the installed CLI target is missing. — Codex (AI)

- 2026-09-18 — Fix Copy to my Things for image-only posts and nested comment
  galleries. Copies preserve attachment order/purpose and reply parents, validate
  inspected media, and negotiate `api.things-fork` 1.5.0. Verified with local
  replica-set API tests and desktop/mobile Chrome. [PR #851 validation notes](../PRs/851-codex-copy-nested-things-fix-copying-nested-comments-and-attachment-galleries.md). — **Codex (AI)**

- 2026-09-18 — Floating builder controls follow Lopu split panes and pinned
  navigation drawers. Narrow panes use a wrapped bar and keyboard-accessible
  mode menu; preview popovers stay inside the available pane. — Codex (AI)

- **2026-09-18 · Codex (AI):** Fix Enter and the normal send arrow to auto-queue during Lopu replies, remove the separate Queue button, and allow draft attachment editing while replying. Keep Stop visible with a floating send arrow for typed drafts and a compact Send now menu. Remove accepted messages from the queue immediately without releasing the reply lock.

- **2026-09-18 · Codex (AI):** Fix native uploads in embedded Builder components, preserve explicit empty form fields, validate before saving, guard pending uploads and inherit component sources. Add `/docs/builder` sections shared with Lopu and a capability-scoped Google geocoding adapter using owned Vault credentials. Local isolated validation uses ports 14870–14872; no live Google/storage credentials were used. [PR #853 validation and setup](../PRs/853-codex-builder-sdk-uploads-forms-fix-builder-uploads-and-form-saves-document-sdk-and-add-scoped-lookups.md).

- **2026-09-18 · Codex (AI):** Add Lopu message queues with drag/arrow ordering, default grouped sends, pause/resume and stable retries; add immediately saved notes consumed at safe provider boundaries. Queues restore paused after reload. Publish background-task 1.2.0 and chat-reply 1.13.0 capabilities. [PR #846 validation notes](../PRs/846-codex-lopu-message-queue-add-lopu-message-queues-and-send-now-notes.md).

- 2026-09-18: Add reversible account-saved Lopu chat archiving with Chats/Archived views and Restore in the shared page/window list. Preserve transcripts and running replies; guard rollback across account changes and negotiate archive API capabilities. — Codex (AI)

- **2026-09-17 — Lopu context and docking (Codex):** Show and toggle current-page context, attach recent Thingtime pages, persist minimise-to-bubble, resize every edge/corner, and dock on all four sides with split or overlay behavior. Split navigation adapts to the remaining page width. Reply capability 1.12 adds validated page references without granting permissions. [PR #844 validation notes](../PRs/844-codex-lopu-context-docking-add-page-context-and-flexible-docking-to-lopu.md).

- 2026-09-17 — Shared seamless builder on `/builder` and `/p`: live inline text
  editing with pink block controls, Builder/Edit/Layout/View/Visit/Deploy, one
  floating navigation/preview/mode bar, overlay inspector, real
  responsive device previews and natural-height Container previews without an
  iframe. Dedicated live output
  fills the available space; `/t/` hides Thingtime chrome except its tiny credit
  link. Local PM2 validation uses worktree ports 11060–11062; Tailscale is
  unavailable because its installed CLI target is missing.
  [PR 843 notes](../PRs/843-codex-seamless-live-builder-add-seamless-live-builder-modes-responsive-previews-and-standalone-pages.md). — Codex (AI)
- 2026-09-17: Lopu removes the 24-tool, 12-hop and four-minute task limits, renews background worker leases, and automatically continues saved hosting checkpoints and token-truncated replies without a fixed continuation cap, preserving chat/model selection and completed-work receipts. Stop, account switches, confirmations, unsaved replies, and ambiguous interruptions prevent automatic continuation. [PR #842 validation and rollout notes](../PRs/842-codex-lopu-auto-continue-remove-lopu-task-caps.md).
- **2026-09-17 — Social previews and Schema.org foundation (Codex):** align server titles, canonical URLs, image alt metadata and safe JSON-LD with anonymous public previews; revise the branded image cache URL, make fallback image URLs absolute and mark private/unavailable pages noindex. [PR #841 validation, investigation and broader SEO TODO](../PRs/841-social-schema-crawler-fix.md).
- 2026-09-17: Lopu collapses submitted attachments optimistically, clears them on server acceptance despite uploader handle changes, restores rejected drafts, and keeps typing enabled during uploads. Expand supports native new-tab/window links. See [PR #838](../PRs/838-lopu-expand-link-optimistic-composer.md).
- 2026-09-17: Floating Lopu chat and voice now share the full conversation list with the Lopu page, with collapsible wide-window navigation and a narrow list view that preserves the composer. — Codex (AI)

- 2026-09-16 — **Codex (AI):** Fix image uploads hitting the legacy 30/hour start limit: default to 60/minute, upgrade only the exact persisted legacy policy, preserve custom rules, and honor bounded Retry-After retries without changing upload identity. Show the actual wait on persistent throttling; add policy, cancellation, route and capability regressions.

- 2026-09-16: Enable attachment paste/drop directly in Lopu and Messenger message fields; clear Lopu media on server acceptance instead of reply completion. Added synthetic browser regression coverage. — Codex (AI)
- 2026-09-16 — **Codex (AI):** Default link previews now use the branding
  press-kit wordmark on white. All SPA routes receive crawler-visible defaults
  (including invites), using shared public page titles or the new default
  `Thingtime - Your Home for Everything` (also used for browser tabs), while
  preserving custom public-content previews and excluding query/fragment secrets.

- 2026-09-16 — **Codex (AI)** — Add native image/file uploads to authored
  components; forward authorized image/PDF/text bytes into Lopu provider calls,
  including Claude OAuth tool hops; add a capability-negotiated browser HTTP
  SDK and confirmed API tool; keep the mobile composer above the visual
  keyboard viewport with independently scrolling attachments and long text.
  [Validation and limits](../PRs/816-codex-lopu-attachments-sdk-mobile-fix-lopu-uploads-provider-attachments-http-and-mobile-keyboard.md).
- 2026-09-16 — Fix desktop hover drawer scrolling and place its preview below the top bar, with viewport-safe bounds and fixed header/footer. Local validation: `http://localhost:18640` (HMR 18641, Nitro 18642; `TT_WEB_PORT`/`TT_HMR_PORT`/`TT_API_PORT` overrides for the hover-drawer worktree). Tailscale/Funnel unavailable: the installed launcher points to a missing Tailscale app. **Codex (AI)**
- 2026-09-16 — Messenger spaces show only their own direct/group conversations. Add an account-specific **Show Lopu chats** checkbox, off by default, while preserving explicit conversation links. **Codex (AI)**
- 2026-09-16 — Restore held-row drawer reordering after navigation rows became
  real links. Prevent native anchor/image dragging only while a reorder is
  armed, preserving normal navigation and browser link shortcuts. **Codex (AI)**

- 2026-09-16 — Lopu conversation lists/messages, Messenger, credits and shared session data now refresh quietly in the background and on returning to a tab or reconnecting. Shared polling avoids duplicate requests, keeps hidden-tab traffic low, and fences stale reads against local edits and account changes. [Details and validation](../PRs/818-codex-background-ui-refresh-keep-lopu-and-messenger-current.md). — Codex (AI)
- 2026-09-16 — Use PNG for HEIC/HEIF conversions and invite thumbnails, including server normalization. PNG preserves decoded pixels without JPEG recompression; invite photos retain their 128px crop. Version invite/signup capabilities for bounded PNG payloads. **Codex (AI)**

- 2026-09-16 — Accept HEIC/HEIF photos throughout the shared media uploader and
  convert them locally to JPEG for previews, moderation and storage. Invite
  photos now use the same profile-media control and queue with a bounded
  pre-account thumbnail transport. Includes conversion/retry regression checks.
  — Codex (AI)

- 2026-09-16 — Background chat, voice transcript replies, musings and AI
  completions: SharedWorker observation, idempotent Nitro/Vercel execution,
  private task overview, static rings, Stop and Retry / Continue. Keeps partial
  output, handles complete tool JSON missing its closing fence, and preserves
  token-limit recovery. Fixes proxy origin checks and reserves a 300-second
  Vercel budget. [Details and validation](../PRs/814-codex-lopu-background-tasks-keep-lopu-ai-tasks-running-in-the-background-with-recovery-controls.md). **Codex (AI)**
- 2026-09-16: Added eight feed perspectives, the opt-in public algorithm directory and creation/sharing flows, plus validated Thing coordinates and radius-based Local/search queries. Verified the Vercel build and responsive screens. See [PR #813](../PRs/813-feed-algorithm-community-defaults-discovery-geographic-queries.md).


- 2026-09-16: Lopu tool cards now expose safe Open anchors for read pages, search/list results, related components and URLs, retained in new saved receipts. Verified desktop/390px layouts and production build; older receipts keep their available Thing link.

- 2026-09-15 — **Codex (AI)** — System now manages shared platform credentials,
  integration secrets and Vercel environment variables with verified reveals.
  Claude chat, voice, recordings and moderation use the shared Claude OAuth
  runtime; explicit chat selections preserve model/effort/speed and never
  silently switch providers. Packages the pinned runtime for Vercel.
  [Validation and rollout notes](../PRs/811-claude-oauth-only-shared-system-vault.md).
- 2026-09-15 — AI workflow model order preserves configured entries without appending or requiring a default fallback; adds save/load regression coverage and capability negotiation. — **Codex (AI)**

- 2026-09-15 — **Codex (AI)** — Moderation now resolves a dedicated encrypted
  `OpenAI Moderation` admin-vault credential per deployment environment for
  images, invitation avatars and text, ahead of the legacy server key. Rotation
  is immediate; vault failures remain closed. No new env variable or index.

- 2026-09-15 — **Codex (AI)** — Added the shared AI policy requiring minimal Vercel bootstrap variables and environment-scoped application configuration in the Thingtime vault, with centralized resolution, isolation and verified migration/rollback.

- 2026-09-14 — **Codex (AI)** — Added protected admin-searchable error-log Things in `/things?logs=1`, bounded seven-day retention using shared Thing indexes, request correlation, redacted shared/API error capture and richer moderation provider diagnostics. [PR 799 details](../PRs/799-admin-error-log-things-searchable-admin-error-log-things.md).

- 2026-09-14 · Codex: Subspace icon/banner settings now reuse upload-first media fields with **Use URL instead**, previews and retry; added purpose-bound, quota-accounted branding attachments and the repo-wide media-input rule. Desktop/mobile URL saves and production build verified; upload storage remains subject to existing approval. See [PR #805 details](../PRs/805-subspace-image-upload-upload-first-subspace-branding.md).
- Give the notifications bell a 36px click target and reserve desktop search
  space between navigation controls so Commander cannot intercept bell clicks
  when the drawer narrows the header. — Codex (AI), 2026-09-14

- 2026-09-14 — Dropping files onto a post composer opens Photos and queues the files through the existing uploader without deselecting other modes, including Poll. Collapsed prompts and rich comments use the same flow. — Codex (AI)

- 2026-09-14 — Allow `thingtime` as a subspace slug and let owners rename URLs in Mod tools → Settings, preserving posts and memberships with atomic uniqueness checks and capability negotiation. **Codex (AI)**

- Add a public support page with the existing GoFundMe contribution link and
  editable paid-setup/sponsorship email enquiries. Replace unsupported landing
  totals, reward promises and the unavailable Indiegogo link; add a funding
  launch plan and fork-safe support setup notes. — Codex (AI), 2026-09-14

- Recover committed text/link posts when the server omits an empty media layout;
  bound stalled publish/readback requests and preserve the same retry UUID. Use
  same-tab authority sign-in on foreign previews and keep login forms unobscured.
  Retry brief moderation throttles once and preserve invite drafts on review
  failure; auth-invites contract 1.0.1. [PR #796 evidence](../PRs/796-codex-mobile-auth-post-recovery-mobile-signin-and-invite-review.md). — Codex (AI), 2026-09-13

- 2026-09-14 — Give Thingtime Recovery its own app section, isolate product build
  lists, and show build/release dates on all Recovery build views. Cache release
  dates for offline use and stamp new native bundles before signing. — Codex (AI)

- Add Settings → Account in the shared page and popup for account switching,
  storage, invitations, credits and plans. Preserve old credits/invite bookmarks
  and keep profile editing and assistant preferences in their existing tabs.
  — Codex (AI), 2026-09-13

- Add personal signup invitations with editable avatar, display name and username,
  password-only redemption, and credits reserved from the inviter's balance.
  Signup transfers the gift atomically once; cancellation and hourly expiry
  return unused gifts. Add capability negotiation, moderated thumbnails and
  concurrency/rollback coverage. [PR #790 details](../PRs/790-codex-gift-credit-invites-signup-invitations.md). — Codex (AI), 2026-09-13

- 2026-09-13 — Reconciled marketing publishing PR #638 with main, preserving both marketing and run-chat capability regressions. Verified 85 marketing, 56 capability and 16 navigation tests, plus the anonymous admin boundary and unpublished marketing gate in the PR preview at desktop/mobile sizes. — Codex (AI)

- 2026-09-13 — Correct transcript reads for Watch attachments and comments with
  inherited privacy. Resolve only their exact, still-private owned parent;
  reject shared/rebound/deleted children. Recordings capability 1.7.1.
  Regression includes production-shaped inherited ACLs. **Codex (AI)**

- 2026-09-13 — Show saved recording transcripts as subtle, expandable quotes
  beneath the shared audio player and recording activity. Owner-scoped batched
  reads resolve existing relational comments without inference, copied parent
  data or migrations; recordings capability 1.7.0. **Codex (AI)**

- 2026-09-12 — Add native Things paste, clipboard capture in Import, and bounded
  multi-file selection/drop with serial private imports and stop-on-error behavior.
  Pasted content opens ready for confirmation with the file picker collapsed.
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Connect authorized external HTTPS chat avatars to portable ZIP
  files with fresh private import bindings; negotiate export 1.14.0. Unsafe or
  unreadable images still fail explicitly. Live provider acceptance remains
  pending. [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Add the internal bounded external-avatar downloader prerequisite:
  pinned public DNS, credential-free HTTPS and image/size validation. Not yet
  enabled in chat export. [PR 764](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI)

- 2026-09-12 — Verified the private AI archive-format API/ZIP round trip on the
  PR preview, including fresh copy IDs, preserved presentation and denied anonymous
  reads; cleaned both fixtures. Source-adapter and browser acceptance remain
  separate. [Evidence and harness caveat](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI)

- 2026-09-12 — Correct the second capability suite's stale archive contract
  assertions after the AI transfer addition; 53 capability tests pass. Live
  round-trip limits are recorded in [PR 764](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI)

- 2026-09-12 — Private AI-chat archives preserve assistant avatar presets,
  inert tool receipts and explicit message/segment order through transfer and
  re-export. Capability negotiation prevents older servers from silently
  dropping presentation. [PR #764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI)

- 2026-09-12 — **Codex (AI):** Add an opt-in real recording ZIP regression proving fresh private recording import, exact-byte independence after source deletion, re-export and cleanup. [PR #764 evidence](../PRs/764-thing-transfer-clipboard.md).

- 2026-09-12 — Added and passed real nine-kind library ZIP/import regression:
  folders, schemas/data, components/pages, actions, posts, themes and algorithms,
  including fresh references on a second copy and verified cleanup. See
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Added and passed opt-in real live-chat image ZIP/import acceptance
  on preview `3e29ad283`: fresh media binding, byte independence after source
  deletion, anonymous denial and verified cleanup. Updated current transfer
  acceptance gaps in [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Include shared emoji dependencies from membership-authorized
  live chat history, without widening standalone owner-only emoji export or
  importing source account/community authority. Export capability 1.12.0;
  real multi-user media acceptance remains pending.
  [PR #764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Reconcile the transfer branch with current develop, preserving
  newer archive capability requirements alongside the incoming marketing and
  social-preview features. [PR #764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Verify ordinary live Messenger history through real dev export,
  ZIP import and Chrome clipboard/download/file-picker controls. Preserve edits,
  threads and deletion markers; verify source messages and copied-archive cleanup.
  Media and AI history acceptance remain separate. [PR #764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Add private-archive transfer controls to Messenger details,
  omit Cut for live chats, and keep nested transfer menus accessible inside
  drawers. Desktop/mobile rendered smoke covers the entry point and dialogs.
  [PR #764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Fix live-chat archive conversion of the canonical ISO edit and
  deletion timestamps after a real self-only chat export exposed a 422. Keep
  deleted text redacted and require export capability 1.11.1. [PR #764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Connect ordinary live-chat export to private archive conversion
  with membership-gated snapshots, canonical managed media reads, bounded
  preparation and export capability 1.11.0. AI/external-avatar/shared-emoji
  completion and live round-trip proof remain pending. [PR #764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12 — Bound portable export metadata preparation to 30 seconds, with
  cancellation and a recoverable retry message shared by Copy and Download.
  Large file downloads retain their separate lifecycle. See [PR #764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12: Bound private archive reads to 15 seconds with a recoverable Retry
  state and account-safe cancellation. Verify the stalled-read path in Chrome
  and real folder context-menu clipboard/ZIP behavior; see
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Add an opt-in real browser ZIP/media round-trip acceptance phase,
  including duplicate-name uploads, annotation/byte checks and source-deletion
  independence. Live execution remains pending; see
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Bound the archive-emoji binary acceptance wait to 30 seconds for
  asynchronous moderation, retaining strict safe-image assertions. Live
  confirmation remains pending the ordinary upload rate limit.
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Save real headed-Chrome transfer acceptance for OS clipboard
  Copy/Cut, Paste copy/move, downloaded JSON/ZIP file-chooser imports and verified
  cleanup. Passed on the PR preview; stored-emoji acceptance remains unresolved.
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Correct historical emoji reads to use persisted attachment purpose
  `emoji`, not its upload alias. A real ZIP test exposed the mismatch; expand
  regression coverage for remapped reactions and source-emoji deletion. Things
  1.16.1 negotiates the correction. [PR 764](../PRs/764-thing-transfer-clipboard.md).
  — **Codex (AI)**

- 2026-09-12: Render safe personal custom emoji images in private chat archives
  through an owner-only snapshot projection and Things 1.16.0 negotiation.
  Unavailable/moderated images retain readable placeholders. See
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Verify real archive avatar/message-image ZIP round trips and
  independent copies after source deletion on the deployed PR preview. Extend
  the dev-fenced binary regression test; see [PR 764](../PRs/764-thing-transfer-clipboard.md).
  — **Codex (AI)**

- 2026-09-12: Render imported chat media with the shared gallery, NSFW reveal
  and lightbox; preserve moderation for historical avatars. Desktop/mobile
  fixture checks pass; real media acceptance remains separate. See
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Prepare owner-only archive gallery metadata with canonical
  moderation flags and bounded batched reads; inline rendering remains pending.
  See [PR 764](../PRs/764-thing-transfer-clipboard.md). — **Codex (AI)**

- 2026-09-12: Surface owner-only archive roots in Things and add a read-only
  historical chat page with account-change clearing, reply links, transfer and
  dedicated deletion. Include archives in owner folder exports; Things is now
  feature 1.14.0 and export 1.10.0. Desktop/mobile fictional-browser checks pass;
  inline media rendering remains unfinished. See
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12: Add first-party owner-only archive root moves through the guarded
  managed placement writer, preserving historical records and accounting.
  Bulk contract/client minimum is 1.4.0. See
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12: Add owner-only whole-history archive re-export to portable transfer
  plans, including required media and custom emojis; optional traversal cannot
  silently truncate chats. Export contract/client minimum is 1.9.0. See
  [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI)

- 2026-09-12: Fix shared custom reaction parsing for canonical 70-character
  stored-emoji IDs, preserving archive remapping/readback and Messenger emoji
  projections without widening feed reactions or ownership rules. Clients
  negotiate the corrected contracts. Live image rendering remains unverified.
  — **Codex (AI)**

- 2026-09-12: Add an opt-in, dev-fenced archive HTTP lifecycle acceptance test
  with capability/identity checks and exact-root cleanup. Both tests pass live
  against the dev fixture with zero skips; the imported test archive was removed
  and verified absent. Media and rendered UI remain unverified. — **Codex (AI)**

- 2026-09-12: Add bounded owner-only chat archive snapshot reads with explicit
  history projection, private responses and api.things 1.13.0 negotiation.
  Archive rendering, listing and re-export remain unfinished. — **Codex (AI)**

- 2026-09-12: Route first-party owner archive deletion through whole-history
  cleanup with transactional preview timestamps and sanitized retryable errors.
  Negotiate api.things 1.12.0; archive browsing/export remain unfinished.
  — **Codex (AI)**

- 2026-09-12: Connect private chat archive groups to the transfer importer,
  protect their records from generic CRUD, and negotiate import contract 1.9.0.
  Archive UI/export and public owner deletion remain unfinished. See
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — **Codex (AI)**

- Integrate develop sign-in recovery with transfer intent; revoke Cut authority
  synchronously during pending identity changes and reject stale generations.
  See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Preserve earlier dependencies and linked resources when transfer rollback
  cannot finish; report retained IDs for recovery. Import contract/client
  requirement is now 1.8.1. See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Added retryable internal Messenger archive deletion/compensation: keep history
  until object cleanup succeeds, then refund/remove the archive atomically.
  HTTP/UI integration is still pending. See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Added the internal quota-accounted Messenger archive writer with atomic file
  binding, fresh identity/reference remapping and folder-deletion fencing.
  Endpoint and chat UI integration remain unfinished. See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Added Messenger archive contract groundwork following the requested importer
  identity replacement and archived-participant model. Runtime import/export and
  chat UI integration are not enabled yet. See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Verified real post/emoji image ZIP round trips and concurrent upload claims on
  PR 764's dev preview, including byte/annotation equality and confirmed cleanup.
  Hardened the opt-in fixture guard and corrected its archive/cleanup checks.
  Broader UI/type acceptance remains open. See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Connected custom emoji export/import, including legacy inline images, fresh
  personal copies, image annotations, dedicated rollback and folder placement.
  Desktop/mobile import-dialog checks passed with simulated uploads; real storage
  acceptance remains pending. See [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Added internal custom-emoji import writer groundwork: fresh-upload checks in
  the binding transaction, server-owned attempt identity and a personal-library
  adapter. Transfer endpoints are not enabled for emojis yet; see
  [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- Added custom-emoji transfer-envelope groundwork and tests for stored images,
  names, source-scope exclusion and upload limits. The adapter is not enabled
  yet; see [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-12

- 2026-09-12 (Codex): Shorten download-format labels to avoid mobile clipping; keep byte inclusion guidance below the selector. Real browser ZIP/JSON round-trip evidence is recorded on PR 764.

- 2026-09-12 (Codex): Export 1.7.1 skips storage verification for excluded file bytes after live attachment authorization. Links remain independently selectable. See [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).

- 2026-09-12 (Codex): Retain theme/algorithm folders during transfer, enable their owned-library Cut controls and dedicated folder moves, and negotiate export/import 1.7.0, bulk 1.2.0 and own-library 1.10.0. See [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).

- 2026-09-11 (Codex): Preserve Cut intent across SPA navigation, revoke on account/root changes, and fence stale async completions. See [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).

- 2026-09-11 (Codex): Fix durable recording export/download being rejected as expired drafts; preserve owner-only access and advertise attachment-content 1.6.4 / export 1.6.1. See [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).

- Codex — recording Cut/paste uses dedicated folder placement (bulk 1.1.0);
  export/import 1.6.0 retains included recording folders and supports a selected
  destination. Verification and remaining acceptance: [PR 764](../PRs/764-thing-transfer-clipboard.md).

- Connected standalone recordings to portable export/import 1.5.0, with collision-safe byte entries, per-file upload purpose, private independent copies and attachment-lifecycle rollback. Approved-upload round-trip acceptance remains pending; see [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI), 2026-09-11

- Added private-approved `recording-import` upload intents, purpose-separated replay checks and upload lifecycle capability negotiation (1.3.0). Portable recording adapters remain in progress. — Codex (AI), 2026-09-11

- Added server-only recording-import draft lifecycle groundwork, preserving immutable upload purpose, normal expiry cleanup and transactional storage accounting. Recording transfer adapters are not enabled yet; see [PR 764](../PRs/764-thing-transfer-clipboard.md). — Codex (AI), 2026-09-11

- Feed-algorithm transfer preserves private weights and training statistics via
  owner-only reads and dedicated quota-accounted imports, with fresh unshared
  copies and no active-selection change. Settings exposes Copy/Download/Import
  with a private-interest warning; transfer contracts advance to 1.4.0. See
  [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md). — Codex (AI), 2026-09-11

- Portable transfers now support saved themes through dedicated owner/public
  readers and private theme writers, including legacy reads and rollback.
  Theme Studio exposes Copy/Download/Import and identifies the My themes
  destination. Transfer capabilities advance to 1.3.0. See
  [PR 764 notes](../../PRs/764-thing-transfer-clipboard.md). — Codex (AI), 2026-09-11

- Preserve stored-file titles, multiline descriptions and display filenames
  in transfer plans, ZIP/clipboard bundles and imported copies. Fence import
  annotation writes transactionally to fresh unbound post drafts; negotiate
  import/export 1.2.0 without accepting server-derived moderation/type stamps.
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-11

- Preserve linked galleries and their mixed file/link order in portable JSON/ZIP
  transfers. Recreate private URL records through normal link and annotation
  writers, without fetching external bytes; reject flagged link exports and
  clean new drafts on failure. Import/export negotiate contract 1.1.0.
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-11

- Add portable JSON/ZIP Download and reviewed file import to nested Thingtime
  value menus. Copy/Cut use typed envelopes, preserve numeric strings, and
  refuse lossy values; repair top-level and direct-path deletion for Cut.
  Keep transfer dialogs above stacked success notifications on mobile.
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-11

- Add shared Transfer controls to Builder, component-family pages, Thing
  details and public webpages. Keep transfer menus/dialogs above the Builder
  inspector and require saving dirty Builder drafts before export. Verify
  desktop/mobile clipboard and download behavior across all four surfaces.
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-11

- Preserve split-template component media during import and repeated transfers;
  negotiate import contract 1.0.1 and retain ordinary upload approval gates.
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-11

- Add authorized exports and real clipboard Copy/Cut/Paste plus JSON/ZIP
  Download in Things. Verify browser download/import round trips, same-session
  moves, responsive dialogs and a full build. Broader surfaces and file/gallery
  acceptance remain in progress: [PR 764 notes](../PRs/764-thing-transfer-clipboard.md).
  — Codex (AI), 2026-09-11

- Add the private Thing import API and JSON/ZIP picker with destination choice,
  validated uploads and fresh reference IDs; verify real local imports and
  responsive dialog states. Export/clipboard delivery remains in progress:
  [PR 764 notes](../PRs/764-thing-transfer-clipboard.md). — Codex (AI), 2026-09-11

- Promote the native Apple widget suite, browser OAuth scopes, saved endpoints, per-widget routing, automatic signed Widgets releases and Recovery support from PRs #727 and #774. — Codex (AI), 2026-09-12
- 2026-09-12: Add a main-only signed/notarized Thingtime Widgets release workflow and a dedicated Widgets product, cache and installer path in Thingtime Recovery.
- Bound root session reads to two attempts with timeout/cancellation, provide
  recoverable retry/reload controls, and hide/reset account-owned UI across
  sign-in changes without falling back to another account's root data.
  — Codex (AI), 2026-09-12

- Refresh root AI guidance from two months of PR history and current source:
  preserve existing repo topics and the full global reference snapshot, add
  recurring regression/verification rules, and correct stale hook/typecheck
  advice. Keep canonical instruction symlinks unchanged. See the
  [PR #768](../PRs/768-codex-thingtime-ai-guidance-20260911-refresh-ai-guidance-from-pr-history.md)
  and its linked review/inventory.
  — Codex (AI), 2026-09-11

- Replace the Mac Widgets webview with native navigation and browser PKCE sign-in, app-only Keychain credentials, and revocable connections. Expand OAuth consent and route enforcement for account Things, actions, and Lopu; preserve selected-only legacy grants and granular read/write choices. See [PR #727 notes](../PRs/727-apple-widget-suite.md). — Codex (AI), 2026-09-11

- 2026-09-10: Add shared iOS/Mac WidgetKit actions, dashboards, Thing rendering, recent Things, and iOS Control Centre buttons. Add opt-in bounded content sync, native launch routes, Mac companion signing/install runbook, and widget acceptance checks. See [PR #727 notes](../PRs/727-apple-widget-suite.md) and [Apple widget setup](../apple/README.md). — Codex (AI), 2026-09-10

- Unify Thing, post, recording and message action-menu rendering and inherited
  base verbs. Dispatch recording handoffs through the versioned Things action
  API, retaining the legacy adapter and protected writers. Fix stale open
  submenus and scrollbar-edge clipping. Details:
  [PR 767](../PRs/767-unified-thing-menus-native-links-search-history.md).
  — Codex (AI), 2026-09-11

- Make drawer and Thing-menu destinations native anchors, preserving browser
  new-tab modifiers, and persist Things search/view/filter/sort/group rules in
  URL history, including rapid input and folder navigation. — Codex (AI), 2026-09-11

- Verify real shared-file and linked-gallery copies on the exact PR preview,
  including private copies surviving source revocation/deletion and cleanup
  of all disposable test content. Record the separate post-login root-data
  network failure and acceptance boundaries in
  [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-11

- Add confirmed Send to Lopu to private recording Things in desktop and phone menus, with capability, account-switch and processor-consent guards and a link to recording activity. Keep phone content inset. Details: [PR 761](../PRs/761-lopu-saved-recording-handoff.md). — Codex (AI), 2026-09-10

- Allow explicitly selected private saved audio Things through the recording queue and confirmed Send to Lopu flow, with source-state revalidation and transactional attachment fences. Keep automatic discovery Watch-only, preserve relational transcripts and negotiate the new 1.5 recording controls. — Codex (AI), 2026-09-10

- Add an explicitly opted-in, loopback-only recording-delivery smoke with synthetic audio, real HTTP upload/pairing/completion paths, duplicate/privacy checks, and disposable-account cleanup. Document its upload-approval prerequisites and separate synthetic broker proof from real provider/Watch acceptance. — Codex (AI), 2026-09-10

- Give historical Lopu tool summaries their own full-width row on phones,
  preserving compact desktop rows and non-interactive approval history.
  — Codex (AI), 2026-09-10

- Show earlier Lopu confirmation requests as "Approval requested" after reload,
  not failed executions. Historical receipts never restore approval grants or
  claim that later actions succeeded. — Codex (AI), 2026-09-10

- Preserve split-fragment media templates in private copies using bounded
  root-render bindings after interpolation. Keep labels and action inputs
  unchanged, compose bindings on re-fork, and align shared media discovery.
  Negotiate fork 1.4.0 and attachment-content 1.6.3. Real storage acceptance
  remains tracked in [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-10

- Reconcile the shared-copy follow-up with develop's personal-recording
  contracts, preserving fork 1.3.3 and device-pairing 1.1.0 assertions.
  Acceptance boundaries remain listed in [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-10

- Preserve linked gallery records and annotations in shared-content copies
  without fetching external bytes or changing download redirect protections.
  Negotiate fork 1.3.3 and check late revocation/metadata changes; live acceptance
  remains tracked in [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-10

- Include relational post-purpose galleries when copying shared content,
  preserving copied home targets and order with one bounded discovery query.
  Negotiate fork 1.3.2; live storage acceptance remains pending in
  [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-10

- Correct shared-app file copies whose templates interpolate stored attachment
  IDs, including defaults, nested lists, branch selectors and page-instance overrides. Preserve
  template behavior and non-argument text; enforce recipient upload approval
  inside the copy service and negotiate fork 1.3.1. Split partial
  IDs and real-storage acceptance remain tracked in [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-10

- Connect shared app forks to exact-version file copying, retarget authored
  media and bind newly owned files transactionally. Add revocation/cleanup
  coverage and negotiate the additive fork 1.3.0 contract. Live storage and
  browser-copy acceptance remain pending. See [PR #755](../PRs/755-shared-composition-file-copies.md).
  — Codex (AI), 2026-09-10

- Prepare the internal exact-version file-copy path for shared app forks.
  Reuse attachment authorization, quota reservation, multipart finalization,
  moderation and deferred cleanup. Fork-route/media rewriting integration and
  live object-store acceptance remain pending; no new HTTP capability is exposed.
  — Codex (AI), 2026-09-10

- Verify real macOS Keychain recording state storage and add explicit,
  confirmed recovery cleanup for expired unfinished pairing; completed local
  pairings remain protected and server revocation stays separate. See
  [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Make identical in-flight recording completion retries recoverable without
  repeating inference or reporting a lease conflict; publish personal broker
  1.0.1 and reconcile the latest develop sync. See
  [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Verify synthetic WAV/M4A local transcription and native Claude OAuth
  note/todo extraction with an opt-in runtime smoke. Real paired-account and
  Watch delivery remain pending; details in
  [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Add recording-settings Mac pairing with expiring masked secrets, explicit
  copy/reveal and account-switch guards; publish pairing 1.1.0. Reconcile
  develop's sharing boundaries and both manifest suites. Build and API smoke
  pass; signed-in visual and real audio acceptance remain outstanding.
  Details: [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Add an interactive Mac recording worker with hidden pairing input,
  origin-bound Keychain storage, interrupted-claim recovery and bounded
  foreground polling. Real local lost-receipt recovery passes; pairing UI,
  native Keychain and audio acceptance remain pending.
  Details: [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Register personal recording HTTP operations and owned-device settings,
  origin-scoped capability negotiation, account-tier limits, private errors and
  processor-change fences. Real local signup/pairing/selection smoke passes;
  audio, deployed worker and visual acceptance remain pending.
  Details: [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Add the unexposed personal recording broker, transactional device/consent
  fences and crash-safe completion receipts; personal jobs cannot enter the
  cloud-provider queue. HTTP/selection integration and live acceptance remain
  pending. Details: [PR 754](../PRs/754-lopu-personal-recording-worker.md).
  — Codex (AI), 2026-09-10

- Add the personal recording worker's outbound transport and bounded result
  contract: origin-scoped negotiation, credential-safe audio retrieval,
  heartbeat cancellation, grounded text results and idempotent submission
  retries. Server pairing/queue integration is still pending; no new endpoint
  or automatic processing is enabled by this foundation. — Codex (AI), 2026-09-10

- Include the origin-scoped capability-manifest suite in the standard API
  capability CI command and reconcile its assertions after combining saved
  action sharing and Lopu reply updates. — Codex (AI), 2026-09-10

- Promote shared component audience boundaries to main and reconcile the
  newly enabled origin-manifest assertions with the sharing patch versions.
  See [PR #756](../PRs/756-promote-public-component-boundaries-main.md).
  — Codex (AI), 2026-09-10

- Preserve an independently readable foreign component's authored dependency
  audience when embedded in a shared page. Revalidate each boundary, keep
  cross-author page arguments from borrowing private authority, and preserve
  independent copies and read-only execution. See [PR #753](../PRs/753-codex-shared-public-component-boundaries.md).
  — Codex (AI), 2026-09-10

- Include the origin-scoped capability-manifest suite in the standard API
  capability CI command and reconcile its assertions after combining saved
  action sharing and Lopu reply updates. — Codex (AI), 2026-09-10

- Clarify Lopu's two-step comment tool: an unapproved call opens the real
  approval card without posting; a verified follow-up posts the exact comment.
  Publish reply capability 1.6.2 without weakening the write guard.
  — Codex (AI), 2026-09-10

- Bypass the browser HTTP cache when negotiating capabilities, bound checks
  to 20 seconds and let failures retry without a page reload. Successful
  concurrent checks still share a request; incompatible contracts fail closed.
  — Codex (AI), 2026-09-10

- Preserve bounded, sanitized action receipts in Lopu conversation history so
  subsequent replies can distinguish past successes from failures. Publish
  reply capability 1.6.1; historical results grant no new action permissions.
  See [PR #731 follow-ups](../PRs/731-lopu-unified-scheduled-chats.md).
  — Codex (AI), 2026-09-10

- Keep uploaded file cards in Lopu's live user-message rows instead of hiding
  them until reload; snapshot selected public metadata locally while sending
  only attachment IDs to the server. — Codex (AI), 2026-09-10

- Layer Lopu's Thing picker above the fixed navigation using the shared modal
  stack, keeping its title and Close button accessible on phones.
  — Codex (AI), 2026-09-10

- Resolve shared controls from saved component arguments and every persisted
  page instance; preserve argument templates when copying and rebind only the
  executable actions. Guard argument-only collaborator edits against private
  dependency injection. See [PR #747](../PRs/747-codex-shared-saved-action-contexts.md).
  — Codex (AI), 2026-09-10

- Preserve Lopu's mounted composer across text/voice route changes. Signed-in
  development testing found that separate route wrappers discarded unsent
  drafts; both modes now export the same component identity, guarded by a
  route-module regression test. — Codex (AI), 2026-09-10

- Keep long Thing-picker labels within the dialog and wrap the composer
  toolbar so its settings and Send controls remain reachable on narrow phones.
  — Codex (AI), 2026-09-10

- Publish native build 31 for unified Lopu conversation recovery. All 51 native
  CI tests and signed iPhone/Watch verification pass; Apple confirms VALID and
  internal TestFlight availability. Physical-device acceptance remains separate.
  See [PR #731](../PRs/731-lopu-unified-scheduled-chats.md).
  — Codex (AI), 2026-09-10

- Add a loopback-only real HTTP acceptance smoke for linked Lopu chats,
  scheduled Things and relational comments, including account boundaries,
  pause/resume and owned-fixture cleanup. No provider or scheduler delivery is
  claimed by this smoke. — Codex (AI), 2026-09-10

- Pin the scheduled-task run schema projection in the builtin seeding
  regression gate; retain all five owner-editable run fields.
  See [PR #731](../PRs/731-lopu-unified-scheduled-chats.md).
  — Codex (AI), 2026-09-10

- Add native direct-voice transcript recovery and bounded shared-chat context
  behind bridge 1.3.0; reconcile transcription-only chat saves and expose native
  retry state without storing credentials. Simulator/provider/device gates are
  tracked in [PR 731](../PRs/731-lopu-unified-scheduled-chats.md).
  — Codex (AI), 2026-09-10

- Reconcile PR 731 with develop's authored/nested media inheritance without
  downgrading Lopu discussions or notification-test capabilities; retain both
  Things read and write compatibility coverage. — Codex (AI), 2026-09-10

- Persist direct web voice transcripts into their Lopu conversation with
  account-fenced recovery/retry; seed recent chat context when starting voice,
  isolate message caches by account, and discard late account-switch fetches.
  Live local API retries pass; native and real-provider acceptance remain
  pending. See [PR 731](../PRs/731-lopu-unified-scheduled-chats.md).
  — Codex (AI), 2026-09-10

- Add relational discussions to Thing details/previews and confirmation-bound
  Lopu comment tools; unify the text/voice page composer, add chat attachment
  selection, and introduce searchable scheduled tasks with separate run Things
  and Lopu-message notifications. Browser and end-to-end release checks remain
  separate from focused tests; see the [feature validation notes](../PRs/731-lopu-unified-scheduled-chats.md) before deployment.
  — Codex (AI), 2026-09-10

- Use cryptographic UUIDs for voice-session and transcript request identities,
  with regression coverage that refuses an insecure fallback. Reconcile the
  conditional-media write fix without downgrading Lopu capabilities; the
  combined Things contract is 1.8.2 (legacy 1.7.2).
  See [PR #731](../PRs/731-lopu-unified-scheduled-chats.md).
  — Codex (AI), 2026-09-10

- Promote shared-page recovery from PR 740 without unrelated develop changes.
  Temporary resolver failures offer Retry and retain same-viewer content;
  viewer, target and link-key changes isolate drafts and stale responses.
  See [validation and scope](../PRs/740-codex-shared-page-load-recovery.md).
  — Codex (AI), 2026-09-10

- Distinguish temporary shared-page resolve failures from unavailable pages.
  Offer Retry, retain same-viewer content on a failed refresh, and reset drafts
  before rendering under another viewer, target or link key. Keep optional site
  decoration resolves nullable. See [PR 740 validation and scope](../PRs/740-codex-shared-page-load-recovery.md).
  — Codex (AI), 2026-09-10

- Follow stored conditional media-property alternatives through shared root
  inheritance, including argument-backed src/poster/href and style records.
  Exclude condition metadata and bound discovery across all property visits;
  shared writers cannot smuggle unreadable uploads into inactive branches.
  Advance content capability to 1.6.1 and patch both Things write contracts.
  — Codex (AI), 2026-09-10

- Prepare the focused main promotion of shared HTML/contained media, stored
  component arguments and page-block overrides from PRs #730, #733 and #734.
  Preserve main's prior sharing/startup release and APNs/recording fixes;
  the application source matches #734, with separate main CI and preview
  validation required before release.
  [Main promotion #735](../PRs/735-codex-promote-shared-argument-media-main-promote-shared-html-and-component-argument-media-inheritance-to-main.md).
  — Codex (AI), 2026-09-10

- Include containing page-block argument overrides in same-author shared media
  inheritance, matching defaults → savedArgs → block args render precedence.
  Compare the same resolved dependencies before/after shared edits, reusing
  query results within validation; guessed private media remains forbidden.
  Advertise attachment-content 1.6.0 with patched Things write contracts.
  Foreign templates retain independent authority; full conditional coverage
  and independent protected-upload fork copies remain follow-ups.
  — Codex (AI), 2026-09-10

- Resolve stored component defaults and saved arguments in shared media
  positions with the canonical template resolver and one expansion budget.
  Preserve unknown runtime tokens and reject truncated candidate values;
  apply identical discovery to non-owner write validation. Publish
  attachment-content 1.5.0 and patch Things write contracts. Page-block
  argument overrides, full conditional-state coverage and independent
  protected-upload copies remain follow-ups. — Codex (AI), 2026-09-10

- Extend shared-root media inheritance to authored rich/raw HTML rendering
  positions and uploads bound directly to contained same-author Things.
  Share the browser tag/depth/node policy with bounded server discovery;
  retain foreign-owner, managed-purpose, revocation and non-owner writer
  guards. Advertise attachment-content 1.4.0 and patch the Things write
  contracts. Stored component arguments and independent protected-upload
  copies remain separate follow-up work.
  [PR 730 validation and scope](../PRs/730-codex-shared-nested-media-inheritance-inherit-shared-root-access-for-authored-html-and-contained-media.md).
  — Codex (AI), 2026-09-10

- Promote the shared CSS-media and early-startup recovery increment from
  develop PR #719, including the reviewed single media-grant predicate and
  unresolved-template preservation. Develop merge `5839533` is verified in
  signed-out Safari; the main promotion requires its own CI and deployment
  receipts. [Main promotion](../PRs/728-codex-promote-shared-media-boot-main-promote-shared-media-context-and-startup-recovery-to-main.md).
  — Codex (AI), 2026-09-10

- Fix APNs rejection of notification tests and long reminder IDs by hashing the collapse header to Apple’s 64-byte limit; expose the safe BadCollapseId diagnostic. — Codex (AI), 2026-09-10

- 2026-09-10: Recover older iPhone Lopu recordings into private Things with durable import receipts; fix notification bell toggling and refresh, reconnect native push from Settings, report APNs outcomes, and keep single/bulk push delivery alive through Vercel responses. Details: [PR 726](../PRs/726-ios-push-recording-import.md).

- Update the connections preview with released shared-index readers, writers and migrations while retaining relational external-post sources and private-subspace fences. Make stubbed outbound redirect tests independent of machine DNS. — Codex (AI), 2026-09-09

- Refresh the custom-audience promotion preview with released main's shared-index readers. Resolve equivalent ACL merge blocks and duplicate viewer fields, composer state, and modal rendering; retain main's unified audience controls and drawer layering. Database migration activation remains separate. — Codex (AI), 2026-09-09

- Refresh the standing promotion preview with released main's shared-index readers and poll writer before database index retirement; preserve the feature branch and keep migration activation separate. — Codex (AI), 2026-09-09

- Save new iOS Lopu voice recordings as owner-private playable audio Things,
  retaining on-device recovery files and an account-bound retry outbox.
  Completed recordings survive draft cleanup; upload/complete contracts are
  1.2.0 and native delivery is build 29.
  [Release and validation notes](../PRs/722-ios-voice-recording-things-save-ios-lopu-recordings-to-private-things.md).
  — Codex (AI), 2026-09-09

- Recover initial static-module download failures before the application entry
  can install its listeners. Preserve the shared URL, retry automatically at
  most once and provide an accessible manual fallback when recovery fails or
  session storage is unavailable. Keep existing rendered content untouched.
  Add desktop/mobile native-browser regressions and diagnostic bundled-client
  sharing coverage. [Validation and rollout](../PRs/719-codex-shared-render-media-context.md).
  — Codex (AI), 2026-09-09

- Shared CSS media now carries the root audience through page/block backgrounds,
  HTML styles and Chakra responsive/pseudo styles. A shared parser recognizes
  literal URL/image-set references without granting quoted text or external
  URLs; shared writers cannot insert unreadable private CSS media. Linked text
  downloads use the same context. Publish attachment-content 1.3.0 and require it
  before shared media renders. Rich HTML/argument dependency discovery and
  independent protected-upload copying remain separate follow-ups.
  Cover escaped CSS function identifiers (including hex-terminating whitespace)
  with a bounded argument scanner shared by discovery and rendering.
  Preserve recording-Thing support when integrating develop; publish the
  combined Things feature 1.7.1 / contract 1.6.1 without a version downgrade.
  [PR #719 validation and remaining browser gate](../PRs/719-codex-shared-render-media-context.md).
  — Codex (AI), 2026-09-09

- 2026-09-09: Reconcile Watch/Lopu automation with current develop and main: preserve durable notification history, verified vault controls, shared Settings tabs and iPhone voice recovery. Combine notification contracts as list 1.6.0/settings 1.5.0 and remove the obsolete history-trimming call from the reminder transaction. — Codex (AI)

- 2026-09-09: Recover expired Watch upload drafts without dropping local audio or falsely disconnecting the account; add explicit Send to Lopu handoffs, owner-private Thing/notification/reminder tools, and notification Settings test/pause controls. Compatible capability updates, isolated safety tests and iPhone/Watch + Vercel builds pass; hosted/browser/physical delivery gates remain separate. See [PR #665 notes](../PRs/665-codex-watch-lopu-recording-automation-private-transcripts-todos-reminders.md). — Codex (AI)

- 2026-09-09: Provision a distinct sensitive admin-vault key for the hosted develop custom environment in Vercel and document activation and credential-store boundaries. Production External integrations contains no saved policies; server OpenAI/Anthropic credentials already include develop. Saved Claude Code CI credentials still require an authenticated transfer or secure re-entry; no token values were exposed or rotated. — Codex (AI)

- 2026-09-09: Tie shared AI completions and recording-automation mutations to the protected account subscription: Free/current configured limits, Plus 5x, Pro/PAYG unlimited product request rates. Preserve account windows across tier/device changes and fail closed on entitlement outages. Live index cutover separately completed: production 47, develop 48 including Watch scheduler. Personal Claude Code synthetic text completion passed; cloud recording bridge remains pending. — Codex (AI)

- 2026-09-09: Bring the Watch preview onto the released staged index migrations and poll writer. Remove its competing startup-only poll-index retirement while preserving the recording scheduler index. Retire obsolete deployment URLs only after exact project, live alias and active-head checks; production/develop migration activation remains pending. — Codex (AI)

- 2026-09-08: Restore four-slot MongoDB index headroom by moving poll point reads/writes to protected Binary unique keys; validate/backfill legacy votes before retiring the home lookup index. A disposable MongoDB test proves 60 indexes, indexed lookups and duplicate protection. Poll contract/client minimum is 1.0.1. — Codex (AI)

- 2026-09-08: Reconcile PR #665 with released Desktop Node ownership and subspace notifications. Preserve both notification families, opt-in email defaults, and relational delete cascades; publish compatible notification list/settings contracts 1.4.0/1.3.0. — Codex (AI)

- 2026-09-08 — **Codex (AI):** Add a bounded local speech-to-text and personal Claude Code adapter; synthetic audio produced validated grounded todos without sending audio to Claude. Cloud job pairing remains pending. See [PR #665 notes](../PRs/665-codex-watch-lopu-recording-automation-private-transcripts-todos-reminders.md).

- 2026-09-08: Add the shared owner-scoped text AI endpoint and origin-negotiated client with explicit multi-endpoint credential waterfall, redacted routing traces and shared recording retry policy. Personal Claude Code runtime and local transcription integration remain release gates. See [PR #665](../PRs/665-codex-watch-lopu-recording-automation-private-transcripts-todos-reminders.md). — Codex (AI)

- 2026-09-07: Add explicit account-owned AI credential waterfalls for Watch recording transcription and analysis, including Claude API analysis, bounded failover, renewed consent checks, redacted connection choices and capability 1.1.0. Existing accounts keep their original provider selection. See [PR #665](../PRs/665-codex-watch-lopu-recording-automation-private-transcripts-todos-reminders.md). — Codex (AI)

- 2026-09-07: Use provider-neutral recording consent and status wording. Report safe, actionable recording failure categories for source/format, storage download, provider credentials/quota, transcription, analysis and saving. Live preview acceptance surfaced an immediate retry previously hidden behind one generic message. — Codex (AI)
- 2026-09-07: Bring recording automation up to date with the released Lopu/Builder/rich-text work and the verified production storage-ledger repair. See the [PR #665 verification note](../PRs/665-codex-watch-lopu-recording-automation-private-transcripts-todos-reminders.md). — Codex (AI)

- 2026-09-06: Integrate recording automation with the merged Watch foundation;
  send daily reminders through its native push channel after durable commit,
  preserving a bounded title and safe recordings link. — Codex (AI)

- 2026-09-06: Add opt-in private Watch recording transcription, relational
  transcript comments, grounded notes/todos, durable retry checkpoints and
  daily local-time reminders. Add account settings/activity at
  `/lopu/recordings`, explicit capability contracts and fork-safe scheduler /
  provider setup. Browser checks cover persisted settings and mobile layout;
  live audio and native push acceptance remain release gates. See the
  [PR #665 verification note](../PRs/665-codex-watch-lopu-recording-automation-private-transcripts-todos-reminders.md). — Codex (AI)
- Keep Commander's display-name prefix tier reachable for queries that span a space ("the lopu"), which previously matched no single split word and let a matching Thing title outrank the person. — Lopu (AI), 2026-09-09
- Prepare the focused main promotion of shared Data/schema controls after
  exact-head CI and logged-out Safari verification on PR #714. Preserve the
  separate unresolved initial-load and protected-media-copy limitations in the
  [delivery note](../PRs/714-codex-shared-schema-action-inheritance.md).
  — Codex (AI), 2026-09-09

- Include schema-template actions in shared-root dependency resolution and
  private copies. Data Thing detail controls use root-authorized read-only
  execution unless both the data and its schema are owned by the viewer;
  list/grid previews remain inert. Add API, copy, revocation and responsive
  browser regressions. Shared searches resolve included schema definitions
  without borrowing the author or visitor's private inventory (action contract
  1.2.1). Validation and remaining scope:
  [PR #714](../PRs/714-codex-shared-schema-action-inheritance.md).
  — Codex (AI), 2026-09-09

- 2026-09-09: Deliver native Lopu voice and its signed Live Activity extension
  in iOS build 27; older general bridges now show an update instruction.
  Repair iOS Lopu voice startup/stop races, preserve partial speech
  and local audio/transcript files, save ordinary voice turns in the selected
  chat, and surface separate Speech Recognition and Live Activity failures.
  Native voice now checks the selected origin's semantic API capabilities.
  [Release evidence and device checklist](../PRs/715-ios-lopu-voice-recovery-deliver-lopu-voice-recording-and-live-activities.md).

- Include schema-template actions in shared-root dependency resolution and
  private copies. Data Thing detail controls use root-authorized read-only
  execution unless both the data and its schema are owned by the viewer;
  list/grid previews remain inert. Add API, copy, revocation and responsive
  browser regressions. Shared searches resolve included schema definitions
  without borrowing the author or visitor's private inventory (action contract
  1.2.1). Validation and remaining scope:
  [PR #714](../PRs/714-codex-shared-schema-action-inheritance.md).
  — Codex (AI), 2026-09-09

- 2026-09-09: Shared pages resolve author-owned embedded components through the
  root audience, including anonymous link readers and custom groups; preserve
  standalone privacy and prevent shared editors adding unrelated private
  dependencies. Shared sources/controls now use a root-authorized read-only
  action mode, including child actions and explicit data dependencies. Added
  private independent composition copies with rewritten component/action
  references. Restore canonical hidden-key/group authorization for page/post
  media and forward shared keys only to first-party attachment content URLs.
  Extend private copying to ordinary standalone content, preserving extended
  content and independently copied schema definitions. Restore shared Data
  Thing rendering through root-authorized private schema reads, preserving
  standalone ACLs and refusing app-token namespace escapes.
  Carry the root context through explicitly embedded private media, persistent
  cache validation and audio downloads; retain independent foreign/profile
  access and prevent shared writers injecting private media references.
  Live target deployment and broader inheritance remain under
  active validation; see [PR #707](../PRs/707-shared-root-inheritance-read-only-app-use.md). — **Codex (AI)**

- Add fresh-password or user-verified passkey Show controls for CI, admin integration and personal Secure Vault credentials. Keep normal reads redacted, bind passkey challenges to a single session/item/origin, and clear displayed values after 30 seconds or leaving the tab. [PR #710 security and verification notes](../PRs/710-vault-verified-reveal-verified-vault-credentials.md). — Codex (AI), 2026-09-09

- Notification-history validation and rollout boundaries: [PR #705 notes](../PRs/705-codex-system-notification-history-save-system-events-and-retain-user-history.md).

- Save notification history independently of delivery preferences, retain records without the former 10,000-item trim, log all action runs and successful sign-ins, and persist shared Lopu messages with account-fenced retry deduplication and credential redaction. History uses stable pagination and preserves bounded full message text. — Codex (AI), 2026-09-09
- Share tabbed settings between the popup and dedicated page, with Profile as the default and category deep links. Keep Mac node recovery in Things settings and let healthy nodes hide the Things-page panel until a problem occurs. [PR 709 details](../PRs/709-codex-shared-settings-tabs-unify-settings-views.md). — Codex (AI), 2026-09-09

- Route both permission-settings actions through the shared Open App Locations flow, so Finder always shows the combined app shortcuts. — Codex (AI), 2026-09-09

- Keep App Locations working when a neighbouring app in Applications cannot be read, stop the bundle scan once every known app is found, and report a failed Node restart only when one was actually attempted. — Lopu, 2026-09-09

- Add Desktop permission recovery guidance, App Locations shortcuts to current installed apps, and a one-shot Node restart choice after returning from recovery. — Codex (AI), 2026-09-09

- Refresh the clipboard-attachment preview with released main's shared-index readers and poll writer, preserving its bounded paste queue and attachment permissions. Database migration activation remains separate. — Codex (AI), 2026-09-09

- Refresh the Commander intent-ranking preview with released main's shared-index readers and poll writer before database index retirement; retain its ranking changes without promoting them to production. — Codex (AI), 2026-09-09

- Refresh the saved Feature Stack workflow promotion preview with released main's shared-index readers and poll writer. The feature is already integrated upstream; keep the preview branch and database activation separate. — Codex (AI), 2026-09-09

- 2026-09-09: Refresh the notification-history preview with released main's staged shared-index readers and poll identity writer, preserving feature changes. Preview replacement and live production/develop index activation remain pending. — Codex (AI)

- Repair a poll writer found during the index audit: stamp the shared protected vote identity (no new index), preserve legacy lookup compatibility and unbilled engagement policy. Native regression reproduces 16 duplicate rows before the fix and checks concurrent votes, toggles, private access and cascade cleanup. — Codex (AI), 2026-09-08

- Extend [Thing index consolidation](../PRs/692-thing-index-consolidation-shared-plan-audit.md) to a 47-index candidate: canonical legacy/feed/search/embed readers, eight exact retirements, one shared updated-order index, and two-stage cache-drained migrations. Native MongoDB verifies 60 → 47 with bounded sampled plans and preserved ACL/CAS behavior. Production/develop rollout remains pending. — Codex (AI), 2026-09-08

- Prepare five relationship lookup families to share the existing protected unique-key index (54-index intended home plan). Keep legacy/custom reads until an explicit leased migration validates keys and activates the layout; cold requests do not backfill. Preserve identity and attachment permission guards. Native/live rollout remains pending; see [PR #692](../PRs/692-thing-index-consolidation-shared-plan-audit.md). — Codex (AI), 2026-09-08

- Fix index-usage statistics in the admin workbench by keeping MongoDB's metadata-only `$indexStats` stage first, while retaining protected-field and join safeguards. See [PR #692](../PRs/692-thing-index-consolidation-shared-plan-audit.md). — Codex (AI), 2026-09-08

- Begin [Thing index consolidation](../PRs/692-thing-index-consolidation-shared-plan-audit.md): inventory the executable plan, retire the unused emoji lookup while retaining protected uniqueness, and repair relationship-key backfills to preserve partial keys and terminate on duplicate batches. Production/develop migrations and the broader reduction remain in progress. — Codex (AI), 2026-09-08
- 2026-09-07: Desktop privacy status now refreshes while visible and on return from System Settings, exposes Check access, distinguishes unknown/stale results from macOS denial, and explains recovery for grants tied to an older signing identity.

- Add Desktop Node start/stop/restart controls with serialized lifecycle operations and a native Node About panel showing installed build metadata. — Codex (AI), 2026-09-07

- Desktop recovers its bundled node after plist rewrites, records the owning Desktop build, and starts or refreshes the node on launch when auto-start is enabled. — Codex (AI), 2026-09-07

- 2026-09-06: **Subspaces 🪐 round 2** — everything a subreddit needs to run:
  ownership transfer + owner-only delete (posts are released as plain posts;
  members/modlog/reports cascade), join requests for private subspaces and
  posting-approval requests for restricted ones (Requests mod tab), per-member
  user flairs with `authorFlair` on every post/comment projection, removal
  reasons + Chakra modals for remove/ban/report/transfer/delete (no browser
  prompts), post/comment reports with a Reports mod queue and `reportCount`,
  six `subspace-*` notification types (mod-team actor on the punitive pair),
  `GET /api/v1/things/feed?scope=subspaces`, directory sorts (new / members /
  active, rate-limited `subspaces.list`), an Explore "Popular subspaces" strip
  and a Search "Subspaces" section, per-card comment sort (top / new / old),
  guest nudges and a 375px layout pass. Live walk `remix/scripts/verify-subspaces.mjs`
  sections A–T: 486 passed. See the [PR note](../PRs/subspaces-communities-and-updown-votes.md). — Claude (AI)

- 2026-09-05: **Subspaces 🪐 + up/down votes 🔼** — Reddit-style communities as
  things: `subspace` (slug, branding, rules, flairs, access), relational
  `subspace-member` (role/approval/ban) and `subspace-modlog` docs, posts
  gaining `title`/`subspaceId`/`flairId` with a server-side posting gate and a
  root `subspaceMod` state (remove/approve/pin/lock/nsfw/spoiler, redaction for
  non-mods, feed fences incl. private subspaces), `/api/v1/subspaces*` (list/
  create, get, update, join, leave, members, moderate, modlog, feed with
  hot/new/top/rising/controversial), and `updown` — a separate focused vote kind
  (`POST /api/v1/things/updown`, one of up/down per user per post or comment,
  aggregated as `votes`) beside the untouched native emoji reactions. UI: `/s`,
  `/s/:slug`, `/s/:slug/mod`, the ▲ score ▼ pill on every post/comment card,
  subspace/title/flair in the composer, mod menu on cards, drawer entry,
  Settings → Subspaces. One new partial index (`things_subspace_posts`);
  contracts `api.things`, `api.things-feed`, `api.things-comment`,
  `api.things-user` bumped to 1.2.0. Live walk: `remix/scripts/verify-subspaces.mjs`.
  See the [PR note](../PRs/subspaces-communities-and-updown-votes.md). — Claude (AI)

- 2026-09-06: Lopu verified access + credits (client): a `tt-lopu-account-<uid>`
  store slice + `useLopuAccount` (refreshed on mount, after every `done` and
  slowly on focus), the invite-only locked state on `/lopu`, the floating
  window / sheet and voice mode (composer + mic disabled, navbar 🦄 and the
  drawer entry still open it), the composer's balance chip (amber under the
  admin threshold, red at zero with the top-up action, "your provider" for
  BYO), per-turn footer credits, 403/402 reply refusals as Lopu bubbles with
  the matching action, Settings → Lopu "Credits & usage" (balance, month,
  lifetime, cursor history, request form, Buy credits), the user settings
  modal mirror and Admin → Lopu accounts (verified toggle, balances, pending
  requests, add credits, `Thingtime.LopuAccess` editor). Design note:
  [`PRs/lopu-verified-credits-design.md`](../PRs/lopu-verified-credits-design.md). — Claude (AI)

- Fix production storage-ledger validation to accept the catalog's optional speed-test quota without coercion, subscription rewrites, or allowance resets; retain legacy snapshots and fail closed on malformed quotas. — Codex (AI), 2026-09-06

- 2026-09-06: Add bounded, value-free admin dry-run diagnostics for malformed protected storage ledgers; preserve fail-closed validation and all subscription allowances.

- 2026-09-06: Include #612's final detail-page review follow-up in the main
  release: reject inherited/unknown `from` parameters and keep the Back link
  functional. This completes the source revision beyond the initial #668 merge.

- 2026-09-06: Let rich-text style controls initialize in embedded browsers that
  omit `crypto.randomUUID`; use independent local registry IDs as a fallback.

- 2026-09-06: Combined Lopu, Builder and rich-text release validation is recorded
  in [PR #668 notes](../PRs/668-codex-lopu-builder-main-release-integrate-assistant-builder-rich-text.md).

- 2026-09-06: Integration browser checks fixed signed-out Watch approval
  rendering and Lopu composer clipping. Keep textarea padding inside its card;
  verify mobile/desktop nested previews and whole-code clipboard paste. — Codex (AI)

- 2026-09-06: Integrate component catalog #291, Builder suites #578 and live
  detail pages #612, Lopu assistant #592, and rich-text controls #635 alongside
  the Watch release. Preserve shared text/node expansion budgets and all
  account-cache logout cleanup; keep ActivityKit out of the Watch target while
  embedding both Watch and Lopu widget. Validation uses worktree ports
  17890/17891/17892 with automatic restart disabled. — Codex (AI)

- Make rich-text history controls small, muted absolute overlays near the bottom-right, without adding padding or changing content dimensions. Keep selected-text formatting above the line, reserving temporary space instead of falling below into the native iOS menu. — Codex (AI), 2026-09-06

- 2026-09-06: Share editor presentation across posts, replies, Thing fields, tiers and builder; reserve field history space and avoid neighbouring controls. See [PR #635 notes](../PRs/635-editor-rich-text-controls-complete-editorjs-rich-text-styling.md).

- 2026-09-05: Coordinate builder labels, history and selection controls using
  measured free space; adapt to narrow blocks, viewport/inspector edges and
  scrolling containers. Keep history reachable across hover gaps and fix
  builder frames intercepting Changes-dialog clicks. [PR #635 verification](../PRs/635-editor-rich-text-controls-complete-editorjs-rich-text-styling.md). — Codex (AI)

- 2026-09-05: Share full selected-text/block styling across Editor.js and builder
  editors: colour wheel, alpha, HEX/RGB(A)/HSL(A), highlights, decorations and
  custom font sizes/units. Preserve styles through builder HTML round trips and
  saved rendering; position the selection toolbar above text within the visual
  viewport. Add live previews with Save/Cancel, conversion style preferences,
  branching Undo/Redo and a Changes timeline, larger resizable panels, and
  floating controls that preserve the document width. [PR #635 verification](../PRs/635-editor-rich-text-controls-complete-editorjs-rich-text-styling.md). — Codex (AI)

- 2026-09-06: Fix the global Watch approval banner crashing signed-out first
  paint when both account IDs were absent; add account/expiry/dismissal
  regression coverage to the notification suite. — Codex (AI)

- 2026-09-06: Watch-to-main integration [PR #667](https://github.com/lopugit/thingtime/pull/667)
  passes native compilation, web build and focused tests. Align the Nitro health
  smoke with its documented migration-required response without calling a
  degraded deployment ready. — Codex (AI)

- Validation and rollout notes for account-tier speed-test allowances: [PR #664](../PRs/664-speed-test-tier-allowances-account-tier-speed-test-allowances-and-feature-comparison.md).

- 2026-09-06: Tie Commander speed-test allowances to protected account-tier
  quotas (Free 4/hour, Plus 20/hour, Pro/PAYG unlimited), add the live account
  feature comparison and admin quota controls, and preserve readings after a
  rejected retry. Versioned API capabilities prevent old-server fallback. — Codex (AI)

### 2026-09-05 — Native passkey entitlement — Codex (AI)

- Backport the production passkey cancellation, challenge replay and settings fixes to the Watch preview used by TestFlight. Build 25 adds `webcredentials:thingtime.com` while preserving the embedded Watch app and production push entitlements. Native credential acceptance still requires a real device. Details: [PR #656](../PRs/656-codex-passkey-ios-release-restore-native-passkeys-with-watch-companion.md).
- The web repair is released in PRs #641 and #651; the native build retains the existing PR #596 preview origin so Watch pairing continues using its compatible API.

### 2026-09-05 — Watch code-entry and pairing recovery — Codex (AI)

- Added four-digit, five-minute codes, `/pair/1234` links, and a phone/computer
  `/watch/pair` form. Paired-iPhone account handoff (default) and username targeting
  show a prefilled **Approve Watch** card in matching signed-in sessions; delivery
  never approves automatically. Older complete approval links still work.
  `api.watch-pairing` is now 1.2.0. Watch build 24 displays the
  exact address and retry/new-code controls without opening a watchOS web sheet.
- The approval PIN has evenly spaced squares backed by one accessible native
  input, preserving whole-code paste, autofill, selection and legacy-code support.
  Keep 1Password's saved-password badge off the final square without turning off
  native one-time-code autofill; fixture passwords are generated directly at runtime.
- Split claim-poll and human-code rate limits, recover from transient network
  errors, reserve unique active PINs, and reject unsupported origins before pairing. Added full HTTP flow
  coverage through direct notification sync; details in
  [PR #596](../PRs/596-codex-watch-app--add-native-apple-watch-notifications.md).

### 2026-09-05 — Direct Apple Watch accounts, sync, and private Things — Codex (AI)

- Replaced the Watch's iPhone-relay session dependency with direct HTTPS device
  pairing, capability negotiation, notification sync, read receipts, push
  registration, and idempotent private attachment Thing creation.
- Added on-Watch production/development account pairing, account switching,
  username/avatar identity, live connection health, last-check/last-reply
  timestamps, and a manual **Check & refresh** action.
- Added configurable **Add private Thing** favourites with **Record** enabled by
  default, retained Thingtime recordings, and direct retryable uploads.
- Apple Watches now appear in `/things` as devices with sync/battery/error
  health, a created-Thing count, and an owner-only recent-Things list.

### 2026-09-04 — Visible Watch account and live connection checks — Codex (AI)

- The Apple Watch connection card now shows the authenticated Thingtime
  username, live checking/connected/error state, last check and reply times,
  and an always-visible **Check & refresh** action.
- Notification pages now include a minimal viewer username projection for
  native account confirmation; the `api.notifications-list` capability is
  versioned at 1.2.0 for this additive response contract.

### 2026-09-04 — Watch origin migration and visible build diagnostics — Codex (AI)

- TestFlight builds now migrate a legacy persisted production selection to the
  build's configured Thingtime origin unless the user explicitly chose another
  destination, preventing the Watch from silently using an older API contract.
- The Watch connection UI now shows its own build, the paired iPhone build, and
  the active Thingtime origin, warns when companion builds differ, and reports
  the actual notification-history capability version when an origin is stale.

### 2026-09-04 — Resilient Watch pairing and saved-recording chooser — Codex (AI)

- Added acknowledged Watch-to-iPhone authentication refreshes with visible
  connection state, bounded automatic retries, durable unreachable-phone
  fallback, response timeouts, and manual retry actions across pairing,
  notification history, and attachment transfer screens.
- Added a dedicated **Choose saved recording** screen for Thingtime recordings
  retained on the Watch, and made Apple-recorder completion tolerate delayed
  file finalization so a successfully saved `.m4a` is not falsely rejected.

### 2026-09-04 — Apple-native Watch recordings and upload-later library — Codex (AI)

- Replaced the custom Watch recording controls with Apple's native high-quality
  recorder, retained saved `.m4a` recordings in Thingtime's on-watch library,
  added manual re-upload and swipe-to-delete actions, and added a persistent
  **Upload after saving** preference. Existing Apple Voice Memos remain isolated
  by watchOS and are directed to the synced iPhone Thingtime upload path.

### 2026-09-04 — Apple Watch notification history and offline archives — Codex (AI)

- Added stable opaque notification cursors, 10-at-a-time Watch inbox/history
  paging, one-date and inclusive date-range selection, and full-period offline
  archive downloads to the paired Watch. Historical transfers remain bounded
  by Thingtime's retained latest 500 notifications and fail closed when the
  selected origin lacks the `api.notifications-list` 1.1 capability.

### 2026-09-04 — Apple Watch private attachment Things — Codex (AI)

- Added an authenticated **Add private Thing** Watch flow for selecting up to
  five Photos-library screenshots/images or recording an audio clip. Files use
  a durable Watch-to-iPhone queue, capability-gated checksummed multipart upload,
  and owner-only Thing creation without copying the iPhone session to watchOS.

### 2026-09-04 — Watch-enabled TestFlight release path — Codex (AI)

- Added target-specific App Store profile mapping for the iPhone and embedded
  Watch apps, bumped the native build to `16`, and added an encrypted
  `macos-15`/Xcode 26.2 TestFlight workflow for release builds when a developer
  machine is running an incompatible beta macOS host. Apple accepted the
  signed iPhone app with its companion under `Watch/`; build 16 is valid and
  in internal beta testing.

### 2026-09-03 — Native Apple Watch notification companion — Codex (AI)

- Added a native watchOS 10 SwiftUI companion that pairs through the signed-in
  iPhone app, mirrors the notification inbox and unread count, marks rows read,
  and registers for watch alerts without copying a Thingtime credential.
- Added protected iPhone/watch APNs device registration, a versioned
  `api.notifications-devices` capability contract, token-based APNs delivery,
  invalid-token cleanup, configuration docs, and focused contract tests.
- 2026-09-05: Reconcile PR #592 with current develop, preserving Lopu widget support and passkey entitlements, both capability suites, all private logout caches, and both unit-test lists. Verify its exact-SHA preview and make preview delivery visible above collapsed PR comments. — Codex (AI)

- 2026-09-05: Fix Commander's emoji permission feedback widening the picker beyond its window, stop failed pastes changing ranking or the clipboard, and provide explicit Accessibility recovery for stale signing grants. [Investigation](../PRs/662-codex-commander-emoji-paste-recovery-picker-overflow.md). — Codex (AI)
- 2026-09-05: Align Lopu notifications with the desktop content area as the drawer opens, closes, or resizes; keep mobile messages readable. — Codex (AI)

- 2026-09-05: Add bounded persistent media caching with access revalidation,
  responsive low-resolution image previews, and cache controls in Settings.
  Preserve restorable non-secret AWS S3 and SES customizations under
  `configurations/`, with live observations separated from templates. See the
  [PR #650 note](../PRs/650-codex-persistent-media-cache-responsive-previews-and-aws-configurations.md).
  Main promotion: [PR #654](../PRs/654-codex-persistent-media-cache-main-production-promotion.md), explicitly authorized by the owner. — Codex (AI)

- 2026-09-05: Promote PR #611 notification history and placement settings to main, including drawer-relative toast alignment. — Codex (AI)

### 2026-09-05 — Re-land hidden 🕵️ links, the PAT GET bridge and custom audiences 🎭 — Claude (AI)

- PRs #413 and #431 merged into their stacked base branches a minute after that base (#411)
  had merged into develop, so the feature stack never reached develop or main. PR #613
  re-lands `origin/claude/hidden-links-get-bridge` on current develop; conflict
  resolutions and the 149-check `verify-pat-tokens.mjs` run are recorded in
  `PRs/613-claude-hidden-links-custom-audiences-reland--re-land-hidden-links-get-bridge-custom-audiences.md`.
- `scripts/verify-pat-tokens.mjs` now reads search/feed `posts` keyed by thing id
  (develop's shape) as well as the older array form.
- GET bridge `op=update` / `op=delete` now honour `expectedUpdatedAt`, the
  optimistic-concurrency guard `PATCH`/`DELETE /api/v1/things` already anchor into
  the write filter. The bridge was dropping it silently, so a caller asking for a
  compare-and-swap got an unguarded write and a 200 — which this branch makes
  reachable in earnest, since a custom audience can grant `tt:user/<name>/write`
  to other people and give one thing concurrent writers. — Lopu (AI)
- "Copy hidden link 🕵️" now appears for a custom audience 🎭 that picked the
  "+ secret link" baseline. The server mints, projects and honours `linkKey`
  off `acl.includes('tt:hidden')`, but `visibilityFromAcl` reports `custom`
  whenever `tt:custom` rides along, so the post menu's `visibility === 'hidden'`
  gate never fired for those things — the key existed and the owner already held
  it in their own payload, with no UI to reach it. The menu now derives the link
  from `post.linkKey`, which is already owner-only and hidden-only, and a new
  `hiddenLinkContract.test.ts` pins the derivation. — Lopu (AI)

### 2026-09-04 — Rich public link previews — Codex (AI)

- Shared public pages now publish route-aware Open Graph/Twitter metadata and
  colourful 1200×630 Thingtime PNG cards. Posts carry author/excerpt/context;
  image posts safely render up to four stored images as a collage; text,
  marketplace, structured Thingtime, poll, share, comment, reply, standalone
  image/video/audio/file, profile, Thing, published page, feed and public
  catalogue/docs variants each have their own preview treatment.
- Cards ship their own copy of Liberation Sans (SIL OFL 1.1, metric-compatible
  with Arial) embedded in the server bundle. The deployed Vercel Node runtime
  has no fonts installed, so the renderer previously drew every card's artwork
  and not one glyph; CI and dev machines have system fonts and looked fine. —
  Lopu (AI)
- Details in the PR note
  (`PRs/607-codex-rich-link-previews--rich-route-aware-thingtime-link-previews.md`).

- 2026-09-05: Correct Commander archive architecture and UI resource verification after Apple's successful notarization; add real macOS lipo and Vite output regression checks. [Release notes](../../PRs/648-commander-cloud-releases-publish-installable-signed-commander-builds-with-recovery-provenance.md).
- 2026-09-05: Repair passkey request cancellation across login, account switching and settings; isolate concurrent challenges and reject saved-cookie replay; add native Apple domain association support and account-scoped settings caches. Verified a signed iOS Release build and configured the matching public Apple application ID in Vercel; production code rollout and device acceptance remain pending. See `PRs/641-passkey-reliability-fix-passkey-cancellation-concurrent-challenges-and-native-app-association.md` for validation and rollout requirements.

- 2026-09-05: Repair native Commander speed tests with proxy-safe exact-byte
  validation, upload v2 chunks below Vercel's request limit, explicit capability
  negotiation, single-flight execution, and retained/labelled partial results.
  Latency refreshes no longer erase throughput readings. See the
  [main release note](../PRs/657-codex-commander-main-fixes-search-and-network-repairs.md). — Codex (AI)

- 2026-09-05: Keep native Commander search catalogues complete, reuse fresh saved
  indexes, improve matching app-name ranking, and add the pin menu's new-window
  default toggle. See the [PR #652 verification note](../PRs/652-codex-commander-app-name-ranking-complete-search-catalogues-and-pin-toggle.md). — Codex (AI)

- 2026-09-05: Repair Commander GitHub release packaging, preserve build/commit metadata in Recovery, and keep build-only checks from stopping the installed Commander app.

- 2026-09-05: Fix the signed Electron builder's certificate selector: give
  electron-builder the unprefixed name while preserving the exact Developer ID
  identity for native code signing. — Codex (AI)

- 2026-09-05: Add Recovery release cards, readable cached build IDs, and an app
  selector with isolated Commander recovery. Pass cloud build numbers into
  Electron and reuse the approved CI Apple API key for macOS notarization.
  Remove the confirmed damaged legacy downloads. — Codex (AI)

- 2026-09-05: Repair Recovery catalogue refresh and architecture selection,
  malformed archive handling, background verification, damaged app replacement,
  rollback preservation, installer failure notices, and cold cloud packaging.
  Share the protected main/PR release builder and correct its caller-event gate
  so desktop and Recovery publish together. Withdraw damaged legacy archives
  from installation while keeping their history visible. See the
  [PR #627 engineering note](../PRs/627-codex-recovery-release-sync-github-catalogue-and-installer.md). — Codex (AI)

- 2026-09-05: Publish Graphify lock ownership atomically and remove only the
  releasing owner's record. Concurrent queries retain their snapshot lock
  through completion; regression tests cover stale cleanup, writer death,
  contention, malformed ownership, and timeout cleanup. — Codex (AI)

### 2026-09-04 — Lopu direct voice + reconciled provider models (PR #592) — Claude (AI)

- Reconciles the concurrent Codex "per-chat models" / "direct voice" commits
  with the wave-2 assistant: the unified architecture stays, their
  capability is ported. Details in the PR note
  (`PRs/592-claude-lopu-ai-chatbot-358029--lopu-ai-assistant.md` §6) and
  `TESTING.md` ("Lopu voice + personal Secure Vault").
- **Direct voice** (opt-in, `settings.lopu.directVoice` + `directVoiceModel`,
  mirrored in Settings → Lopu 🦄): when the chat's Secure Vault provider's
  kind lists a realtime model (xAI Grok Voice), the mic streams 24 kHz PCM
  straight to the provider's realtime WebSocket (`lopuVoiceRealtime.ts`) on
  a five-minute credential from the new `POST /api/v1/lopu/voice/session`
  (`api.lopu-voice-session` 1.0.0: session-only, 403 for guests, JSON-only,
  the `lopu.voiceReply` bucket; the stored key never leaves the server, a
  minted secret that echoes it is refused); the gear's switch explains in one
  line when a provider cannot do it and the standard path runs. The iOS
  controller's provider-audio mode (`inputMode`, `model`, `effort`, `speed`
  on `lopu-voice-start`; `lopu-voice-realtime-user` /
  `lopu-voice-realtime-assistant-start` back) is wired into `useLopuVoice`.
- **Provider models**: templates gain per-kind catalogs (`models[]` with
  efforts, speeds, `audioInput: 'realtime'`) and four more kinds (Mistral,
  DeepSeek, Groq, Cohere); a connection's `model` is optional again (the
  Secure Vault form offers the catalog or a custom id) and a row without one
  runs on its kind's first catalog model — one rule (`resolveVaultTurnModel`:
  own → kind default → requested) for the chat client config, the voice turn
  and `GET /api/v1/ai/models` (`vaultProviders[].model`, plus
  `realtimeModels`; `api.ai-models` 1.3.0). The voice turn accepts optional
  `model` / `effort` / `speed` mapped onto each vendor's fields
  (`api.lopu-voice-reply` 1.1.0, `api.lopu-vault` 1.1.0).
- Coverage: `voice.test.ts` rewritten against the shared client (per-kind
  request bodies, the model rule, the credential exchange, the session),
  `vaultProviders` / `lopuProviderCore` / `useLopuSettings` unit tests, three
  `apiTests` session entries, `verify-lopu.mjs` §A + §K session walls.

### 2026-09-04 — Lopu wave 2 hardening: server-verified confirmations, JSON fences, deterministic provider choice (PR #592) — Claude (AI)

- Adversarial-review fixes; details in the PR note
  (`PRs/592-claude-lopu-ai-chatbot-358029--lopu-ai-assistant.md` §0, §1.3,
  §2.3, §2.4 "Confirmations", §2.6) and `TESTING.md` ("Lopu AI assistant").
- **Destructive tools wait for the user** (was: gated by a model-asserted
  `confirmed` flag that prompt injection through tool results / page blocks
  could set): `delete_thing`, `update_thing` with `replaceCrystal`, and
  `run_action` on a program that deletes things now stop with a `confirm`
  event carrying a server-signed grant (purpose JWT bound to user + chat +
  action key, 15 min) and `tool_result.needsConfirmation`; the tool card's
  Confirm sends the grant back once as `confirmations: [{ key, token }]`,
  the route verifies it (400 otherwise) and the executor spends it once per
  turn. The stable prompt gains the "Untrusted content" rule and the page
  blocks arrive fenced. The "Confirm deletes" preference is renamed to what it
  gates (deleting a conversation from the list).
- `/api/v1/lopu/chats/reply` (1.2.0), `/voice/reply` and `/vault` (1.0.1)
  apply the JSON-only CSRF fence (415) before reading the body or spending a
  bucket; voice/vault refuse a temporary session (403); the chat write buckets
  (create/update 1.1.1, delete 1.0.1) fail closed. Capability pins updated.
- The client states `providerId` explicitly (`null` included) whenever it
  knows the chat's settings, so a refused `/update` or a de-listed provider can
  never route a turn behind the picker's back; the window's header chip reads
  the per-chat store settings and lists "Your providers".
- A chat whose stored effort/speed is `null` inherits the admin defaults
  (was: the provider's own default); `'vault'` rows persist `providerLabel`;
  a first turn that fails to persist discards the chat it just created; the
  bubble link guard rejects `/\host` (browsers read `\` as `/`), NAT64
  `64:ff9b::/96` is blocked, the vault's "custom endpoint" template starts
  blank, persisted message bubbles are memoised.
- Coverage: `chatTools`/`confirmations`/`chatPrompt`/`chat.streaming`/
  `lopuTurnCore`/`lopuChatStore`/`userVaultCore`/`lopuChats` unit tests,
  6 new `apiTests` lopu entries, `verify-lopu.mjs` §A fences + §H2
  confirmations (delete_thing + a deleting `run_action` through the scripted
  provider's new `purge` script).

### 2026-09-04 — Lopu wave 2: voice in the chat page, your own providers, design pass, navbar 🦄 (PR #592) — Claude (AI)

- Grouped summary; details in the PR note
  (`PRs/592-claude-lopu-ai-chatbot-358029--lopu-ai-assistant.md`, §1.3 own
  providers, §3.2 surfaces, §6 voice + Secure Vault — the Codex voice note is
  folded in there) and the checklist in `TESTING.md` ("Lopu AI assistant").
- **Voice unified into the Lopu page**: `/lopu` | `/lopu/voice` is a
  route-driven Chat | Voice switch on one `LopuPage`; `useLopuVoice`
  (`LopuVoiceControls.tsx`) owns SpeechRecognition / the iOS bridge /
  speechSynthesis and the feedback-loop guard, every final utterance is a
  normal chat turn (tools included, the chat's model or provider), Transcribe
  mode keeps `/api/v1/lopu/voice/reply` and its quotes render inside the
  conversation list; settings `spokenReplies` / `transcribe` / `providerId`
  are mirrored in Settings → Lopu 🦄 and the user-settings modal.
- **Your own providers**: `GET /api/v1/ai/models` returns redacted
  `vaultProviders` + `vault.configured` for a session; chats carry
  `lopu.providerId` (create / update / list) and `POST /api/v1/lopu/chats/reply`
  runs a pinned turn on the caller's Secure Vault connection (Anthropic path
  or the OpenAI-compatible path with native tools / the fenced `tt-tool`
  protocol) through the shared SSRF fence in `lopu/vaultProviderClient.ts`,
  which `voice.ts` now delegates to; meta `provider: "vault"` +
  `providerLabel`; the server keys are never a fallback. Capability bumps
  `ai-models` 1.2.0, `admin-ai-models` / `settings-lopu-chat-defaults` /
  `lopu-chats` / `lopu-chats-update` / `lopu-chats-reply` 1.1.0 are now
  published through `contractVersion` (what `/api/v1/capabilities` reads)
  as well as `featureVersion`, pinned in both manifest tests.
- **Design pass** (`lopuTheme.ts` tokens only, light + dark): one calm
  neutral surface with a single restrained rainbow (ring, caret, send/mic),
  18px bubbles, 760px centred column, 272px conversations sidebar, mobile
  full-screen with the composer above the safe area, compact floating window,
  markdown code copy button, aria-live streaming bubble, model picker grouped
  Claude / OpenAI / Your providers with unavailable reasons and a "Manage your
  providers" footer.
- **Navbar 🦄** (`LopuNavButton`, beside ⌘K, hidden on `/lopu*`) toggles the
  restyled floating window (avatar/status header, mic, model chip, open-full,
  minimise, close; launcher ring; mobile sheet); Drawer → Lopu gains Voice and
  Secure Vault (`/settings#secure-vault`) children.
- Integration pass fixes: the site "Edit page" pill hides on `/lopu/*`
  (`SiteBlocksHost`), the conversations sidebar clears it, the effort control
  wraps for OpenAI's seven tiers (labels for `none` / `minimal` / `ultra`),
  the picker opens on the current choice, persisted rows show the catalog
  label, previews strip markdown, and voice transcript rows sit inside the
  conversation list (`LopuChatView` `trailing`).
- Live verification: `node scripts/verify-lopu.mjs <base>` (147 checks incl. the
  vault-unconfigured path; the BYO turn needs `THINGTIME_USER_VAULT_KEY` and
  `THINGTIME_LOPU_PROVIDER_DEV_REWRITES`, README "Lopu AI assistant").

### 2026-09-05 — Marketing suite locked behind an admin publish gate — Claude (AI)

- Grouped summary; details in the PR note (`PRs/638-claude-marketing-pages-admin-guard--marketing-publish-gate.md`).
- Everything under `/marketing` (hub, category indexes, the 1,600+ generated
  pages, their sections, the social-image suite and each feature's image set)
  is now admin-only until an admin publishes it, one key at a time
  (`remix/app/marketing/publishingCore.ts` + `publishing.ts`; model in
  `docs/marketing-suite.md` → Publishing). Nothing cascades: an index lists
  whatever is published beneath it; sections can be hidden inside a published
  page.
- Visitors get a `noindex` "Not published yet" card (never a redirect); every
  in-suite link, crumb, count, footer link, drawer entry and search result
  follows the viewer's visibility. Unknown state fails closed.
- State is one `settings` singleton (`marketing-publications`), read by
  `GET /api/v1/marketing/publications` and written by the admin-only
  `GET|POST /api/v1/admin/marketing/publications` (≤ 2,000 catalog-validated
  changes per atomic write, fail-closed rate limit); both documented and
  published through `/api/v1/capabilities` at 1.0.0.
- Controls: an admin bar under the sub-nav on every marketing page (publish
  this surface, bulk over its children, 👁️ View as visitor, Manage all →),
  🌐/🔒 chips on cards and social menu rows, hide/show frames on page sections,
  and a new `/admin/marketing` tab for whole-suite sweeps.
- Tests: `test:marketing` now also covers the publishing core, the store and
  the API route folders; `test:api-capabilities` pins the two new contracts.

- 2026-09-03: Keep `/api/v1/capabilities` aligned with the protected admin preview dispatcher by publishing `api.admin-ci-previews` 2.0.0 from the canonical endpoint contract.

### 2026-09-03 — Lopu AI assistant: streamed chat, tools, live builder patches (PR #592) — Claude (AI)

- Grouped summary; the normative design lives in
  `PRs/592-claude-lopu-ai-chatbot-358029--lopu-ai-assistant.md` and the checklist in `TESTING.md`
  ("Lopu AI assistant").
- **`ai-model` catalog** (protected, control-plane Things seeded from
  `AI_WORKFLOW_BASE_MODELS`): `GET /api/v1/ai/models`, admin toggle/seed at
  `POST /api/v1/admin/ai/models`, stored chat defaults at
  `GET|POST /api/v1/settings/lopu-chat-defaults`.
- **Verified provider keys** (2026-09-04): `GET /api/v1/ai/models` probes each
  configured key once per process (`GET /v1/models`, 5 s cap, no retries,
  cached 10 min / 2 min after a failure — `api/utils/ai/providerProbe.ts`)
  and reports `providers.<p>.{configured, verified, checkedAt, reason?}` +
  `models[].verified`; a rejected key (401/403) hides its models instead of
  routing chats into the canned fallback, an unreachable provider leaves them
  offered. `POST /api/v1/admin/ai/models { probe: true }` forces a re-check
  (Admin → Lopu models → Provider keys → "Re-check keys"). README documents
  the probe beside the key env vars; feature versions `ai-models` 1.2.0,
  `admin-ai-models` 1.1.0, `settings-lopu-chat-defaults` 1.1.0.
- **Lopu conversations in Messenger** (`externalSource.access === 'lopu'`
  discriminator, one owner member): `GET|POST /api/v1/lopu/chats`,
  `/update`, `/delete`, and the NDJSON turn `POST /api/v1/lopu/chats/reply`
  (fail-closed `lopu.chat` 40/10 min); list entries carry the chat's own
  `lopu` model settings.
- **Provider loop** (`api/utils/lopu/chat.ts`): Claude tool loop with
  cache-controlled system prompt + eager input streaming, OpenAI native
  tools or the fenced `tt-tool` text protocol (`LOPU_OPENAI_TOOLS=text`) for
  endpoints without function calling, a plain-completion rung for endpoints
  that refuse `stream: true` (replayed as chunks; envelopes and bare
  tool-call JSON normalised), a deterministic scripted provider
  (`LOPU_CHAT_PROVIDER=test`), and honest canned fallbacks; 20 viewer-scoped
  tools; isomorphic patch-op grammar (`pageOps.ts`) + tolerant partial JSON.
- **Client**: `/lopu` page, floating launcher + draggable/dockable window
  (mobile bottom sheet), Messenger pane, Drawer entry with a streaming badge,
  Settings/admin surfaces; live builder patches paint block by block while
  the reply streams (`lopuBuildBridge.ts`), with Undo.
- Env: `LOPU_CHAT_PROVIDER`, `LOPU_OPENAI_TOOLS`, `LOPU_CLAUDE_MODEL`,
  `LOPU_OPENAI_MODEL` (README "Lopu AI assistant"). Live verification:
  `node scripts/verify-lopu.mjs <base>` (99 checks).

### 2026-09-03 — Lopu voice, Live Activities + personal Secure Vault — Codex (AI)

- Added continuous Lopu voice chat on web and iOS with persistent in-session
  settings, optional text-only replies, provider-per-chat selection, and a
  feedback-loop guard that pauses listening while Lopu answers.
- Added Transcribe mode: every final utterance becomes a timestamped, numbered,
  owner-private Thing page and streams back into chat as a linked quote.
- Added iOS background audio and a Live Activity / Dynamic Island surface for
  listening, thinking, transcribing, and speaking while the device is locked.
- Added a user-facing AES-256-GCM Secure Vault for environment-grouped
  password/key-value records and write-only BYO provider tokens, with built-in
  OpenAI/Codex, Anthropic/Claude, Gemini, Grok, and OpenRouter templates plus a
  server-allowlisted compatible endpoint path.
- 2026-09-03: Keep `/api/v1/capabilities` aligned with the protected admin preview dispatcher by publishing `api.admin-ci-previews` 2.0.0 from the canonical endpoint contract.
- Follow-ups (reconciled into the wave-2 assistant above — see the
  2026-09-04 "direct voice + reconciled provider models" entry): provider
  templates gained per-kind model catalogs with reasoning / speed options
  and Mistral, DeepSeek, Groq and Cohere kinds; ordinary `/lopu` text
  conversations use the same owner-scoped Secure Vault connections; and a
  direct provider-audio mode streams PCM microphone and response audio to
  xAI Grok Voice on a server-minted five-minute ephemeral credential, on the
  web and on iOS (background audio session + Live Activity).

### 2026-09-03 — Generated marketing suite: 1,600+ pages, animated walkthroughs, social image suite — Claude (AI)

- Grouped summary; details in the PR note (`PRs/610-claude-marketing-suite--generated-marketing-suite.md`).
- **`/marketing`** is a catalog-generated marketing site: feature landing
  pages, how-to guides, animated cursor walkthroughs over mock screens,
  fair competitor comparisons and alternatives, audience pages, use cases,
  concept explainers, starter templates, twelve "style editions" per lead
  feature, FAQ pages and getting-started checklists — 1,635 pages from one
  data set (`remix/app/marketing/`), every slug validated, every link
  resolved, hero-first and CTA-last, deterministic per slug.
- **`/marketing/social-media`** is a menu-navigable image suite: every
  feature × twelve viral trend styles × ten platform formats renders as a
  self-contained SVG and downloads as PNG at the exact platform size, with
  per-platform captions and hashtags (10,680 images).
- Routes are lazy (`marketing`, `marketing/social-media`,
  `marketing/:category`, `marketing/*`); the root title effect defers to
  `useMarketingSeo` under `/marketing`; the drawer gains a Marketing hub.
- Tests: `npm run test:marketing` (catalog validation, walkthrough target
  coverage, SVG rendering, copy determinism, mock-screen coverage, player
  engine); manual checklist in `TESTING.md` ("Marketing suite"); design
  notes in `docs/marketing-suite.md`.

### 2026-09-02 — Lopu toast position setting + `/notifications` history page — Claude (AI)

- Grouped summary; details in the PR note (`PRs/611-claude-lopu-toast-position-notifications-history--lopu-toast-position-notifications-history.md`).
- **Lopu messages move to the bottom-left** by default. Settings →
  Appearance (page + drawer modal) gains a "Lopu messages 🦄" dropdown for
  any of Chakra's six corners; the preference lives at
  `settings.lopu.position` (cross-tab, undo-exempt) and is mirrored into the
  synchronous `tt-lopu-position` cache that `useLopu` reads at fire time, so
  none of the ~86 callers subscribe to settings state. `--toast-z-index`
  (10260) lifts toasts above the drawer and modals.
- **`/notifications`**: every notification the viewer has received, newest
  first, with the filter grammar in the URL — category chips
  (social / engagement / feed / system), a type dropdown, unread-only,
  debounced search, and a from/to day window — plus per-row mark-read on
  click, "Mark all read", cursor "Load older", and a flash-free cached first
  page. Linked from the bell ("See all →"), Settings → Notifications
  ("History 📜"), and the drawer's Account group.
- **System notifications**: new `action-run` type (category `system`, actor
  `thingtime` / "Lopu", headline + `href` + `outcome`) emitted by the action
  executor for every explicit run and any failed delegated run; push on by
  default, email opt-in. `NOTIFICATION_TYPE_CATEGORY` in the registry maps
  every type to a family (coverage-tested).
- `GET /api/v1/notifications` → contract 1.1.0: optional `category`, `types`,
  `unread`, `q`, `since`, `until`, `withTotal` (→ `total`); rows now carry
  `category`, `title`, `href`, `outcome`. `/api/v1/notifications/settings` →
  1.1.0 (accepts `action-run`). Per-recipient tail raised from 500 to 10,000.
  Query resolution lives in `api/utils/notifications/listQuery.ts`
  (`npm run test:notifications`).

### 2026-09-03 — Multi-environment PR preview links — Codex (AI)

- Admin-selected Develop and Production/Main preview settings now dispatch only
  their bounded full policy to the protected `github-actions` controller; the
  product backend no longer creates, aliases, deletes, or comments on Vercel
  deployments. GitHub Actions maintains one PR comment, posted before build
  launch with every
  selected environment's expected persistent URL and estimated ready time, then
  updated with each immutable snapshot URL and final status. READY receipts move
  only the matching alias to the verified current deployment, while
  disable/close cleanup remains bounded to Thingtime-owned preview resources.
  Each exact-SHA environment build runs without deployment credentials and only
  its validated prebuilt artifact reaches the protected publisher.
  See the [PR #597 engineering note](../PRs/597-codex-preview-pr-environment-links-publish-multi-environment-preview-links-on-prs.md).

### 2026-09-03 — Storage migration readiness and API sweep correction — Codex (AI)

- Detailed diagnosis, migration receipts, and validation:
  [`PRs/601-codex-fix-image-upload-migrations--storage-migration-readiness.md`](../PRs/601-codex-fix-image-upload-migrations--storage-migration-readiness.md).
- Nitro health now reports `degraded` and names
  `backfill-user-storage-accounting` whenever current user ledgers are absent,
  malformed, non-ready, or behind `USER_STORAGE_ACCOUNTING_VERSION`, making
  the same fail-closed condition that blocks image uploads visible to deploy
  monitoring before users encounter it.
- Corrected the email-config API docs and live test contract: sanitized email
  diagnostics remain available in local development and Vercel previews, while
  production's intentional 403 environment gate is now documented and tested.

### 2026-09-03 — Host-native Thingtime login bootstrap — Codex (AI)

- `@Thingtime login` is now callable before authentication and returns its
  OAuth challenge as a successful MCP tool response, allowing the invoking
  ChatGPT/Codex task to own PKCE, browser launch, callback, and subsequent
  authenticated requests without a separate CLI transport.
- Account and data tools remain OAuth-only and continue to fail closed at the
  HTTP authorization boundary.
### 2026-09-03 — Every card opens a dedicated live page — Claude (AI)

- Grouped summary; details in `PRs/578-builder-demo-library-app-suites-pokeworld-starsalign.md`
  ("Round 3 — dedicated live pages").
- **One live-render path**: `useThingSource` + `LiveTemplate`
  (`remix/app/components/Builder/liveComponent.tsx`) render a component thing
  live everywhere (builder pages, `/components/:key`, `/thing/:id`, the demo
  library); `useBlockSource` delegates to it. Source bindings gain
  `refresh: "interval"` (5s–1h).
- **Confirm gate**: `useTtActionClicks` accepts an optional `confirm`;
  `useActionRunConfirm` (`ActionRunConfirm.tsx`) names the action + inputs
  before a catalog-surface control runs (per-action, per-page-session skip).
- **New pages**: `/builder/demos/:slug` (demo / suite / app detail with
  preview + live panes, app pages as tabs, install) and `/schemas/:key`
  (field tree, render preview, inline create-a-thing, "your things with this
  shape"). `/components/:key` and `/thing/:id` gain live panes with the
  ownership/curation trust ladder; `/thing/:id` renders webpages inline.
- **Cards → pages**: components, demo library, schemas, `/things` tiles and
  `/actions` cards are real links to their dedicated page; previews stay
  inert; card buttons keep working in place.

### 2026-09-02 — App suites: Pokeworld + StarsAlign on Thingtime — Claude (AI)

- Grouped summary; details in `PRs/578-builder-demo-library-app-suites-pokeworld-starsalign.md`.
- **Apps are installable suites**: multi-page behaviour suites with `app`
  metadata (`remix/app/schemas/appSuites/`), seeded as public system copies,
  installed idempotently by `POST /api/v1/webpages/suites/install`; pages
  resolve by key (`/p/pokeworld`, `/p/starsalign`) with the viewer's twin ahead
  of the seed. Seeding also writes 418 school entries + 386 species as public
  data things.
- **Page runtime**: source-bound component blocks, form-field gathering on
  ttAction clicks, `last`/`viewer`/`query` template scope, `ttEach`/`ttIf`
  ops/`ttFormat`, uncontrolled form fields, `$refresh`/`$install`.
- **Action grammar v2**: `compute`, `things.delete`, `each`, `fail`, `when`,
  `{ ttExpr }` expressions + `astro.*`/`pokeworld.*` packs, filtered/public
  `things.search`, `$viewer`; caps raised (40 steps, depth 16, 100 ops,
  templates 2000 nodes / 48KB / depth 48, `actions.run` 240/min).
- Local dev: `scripts/verify-app-suites.mjs` (52 live checks). The shared local
  Mongo can sit at the 64-index cap; run e2e against a private replica set.

### 2026-09-02 — CI telemetry satellite + things index storage reclaim (PR #583) — Claude (AI)

- Grouped summary; details in the PR note
  (`PRs/583-claude-thingtime-mongodb-index-storage-dffe19--ci-control-satellite-index-storage.md`)
  and the audit report (`docs/architecture/mongodb-index-storage-audit.md`).
- **Production audit**: `things_v2` was 1.82 M docs / 3.15 GB of index at the
  64-index cap, 99.75 % of it `ci-*` webhook telemetry with no retention.
- **New `ciControl` satellite collection** (`ciControl_v1`) for every `ci-*`
  Thing, six-index plan, TTL retention on root `expiresAt`
  (`THINGTIME_CI_{EVENT,JOB,ACTIVITY}_RETENTION_DAYS`, defaults 14/30/90,
  `0` = forever); the repository row records events only on real transitions.
- **`things` index plan**: seven dead/moved indexes retired at boot, `kind_*`
  and the sandbox TTL made partial, cap-safe swaps, leftover rebuild twins
  pruned.
- **Admin migrations** `relocate-ci-control-telemetry` and
  `rebuild-things-indexes`; `/migrations` shows a per-collection storage
  census (`api.admin-migrations` 1.1.0); `ciControl` queryable in the
  workbench (`api.mongodb-raw-results` 1.1.0).
- **Deployment note**: after deploying, run the two migrations from
  `/migrations` (dry run, then confirm) to move existing rows and reclaim the
  index files; boot alone only frees the retired indexes.

### 2026-09-02 — App suites: Pokeworld + StarsAlign on Thingtime — Claude (AI)

- Grouped summary; details in `PRs/578-builder-demo-library-app-suites-pokeworld-starsalign.md`.
- **Apps are installable suites**: multi-page behaviour suites with `app`
  metadata (`remix/app/schemas/appSuites/`), seeded as public system copies,
  installed idempotently by `POST /api/v1/webpages/suites/install`; pages
  resolve by key (`/p/pokeworld`, `/p/starsalign`) with the viewer's twin ahead
  of the seed. Seeding also writes 418 school entries + 386 species as public
  data things.
- **Page runtime**: source-bound component blocks, form-field gathering on
  ttAction clicks, `last`/`viewer`/`query` template scope, `ttEach`/`ttIf`
  ops/`ttFormat`, uncontrolled form fields, `$refresh`/`$install`.
- **Action grammar v2**: `compute`, `things.delete`, `each`, `fail`, `when`,
  `{ ttExpr }` expressions + `astro.*`/`pokeworld.*` packs, filtered/public
  `things.search`, `$viewer`; caps raised (40 steps, depth 16, 100 ops,
  templates 2000 nodes / 48KB / depth 48, `actions.run` 240/min).
- Local dev: `scripts/verify-app-suites.mjs` (52 live checks). The shared local
  Mongo can sit at the 64-index cap; run e2e against a private replica set.

### 2026-09-01 — Builder round 8: saved-media lifecycle + 17-finding review batch — Claude (AI)

- Grouped summary; details in the PR note (`PRs/485-…`, round 8).
- **Saved pages own their media now**: webpage saves bind the owner's
  referenced builder uploads to the page thing (`webpageAttachments.ts`,
  wired into things create + PATCH), so the draft reaper stops eating media
  off saved pages and a public `/p/` page serves its images anonymously via
  acl inherit. A live-preview E2E caught TWO buried blockers: the id capture
  truncated real 68-char attachment ids (`{8,64}` → `{8,128}`), and the
  content endpoint's target authorization only recognized post targets —
  `attachmentAccess.ts` now accepts exactly-`['webpage']` targets alongside
  exactly-`['post']`, still failing closed otherwise. Verified end-to-end on
  the preview: drop-upload → public save → bind stamped → anonymous 200.
- **Adversarial review batch (49 agents, 16 confirmed findings fixed)**:
  edit/view WYSIWYG parity (root gaps, placeholder leaks, edit-only border
  radius), inspector typography actually reaching text, rendered-seam drag
  convention (downward off-by-one), acl-preserving public toggle +
  `expectedUpdatedAt` concurrency on saves, foreign-page fork fallback,
  touch access to the full block menu (⋯ chip) + 28px coarse hit bands,
  authored-html `data-tt-*`/`on*` scrubbing, per-account view caches, and
  a confirm before discarding unsaved edits.
- **Mobile edit mode**: the drawer starts closed under 768px (selecting a
  block still opens it) and the 🌐 hint text hides on phones.

### 2026-09-01 — Builder round 6: true-WYSIWYG canvas, inline Editor.js, wrap-with-block — Claude (AI)

- Grouped summary; details in the PR note (`PRs/485-…`, round 6).
- **Rendered rich-text typography**: Chakra's reset made sanitised
  h1-h6/lists/quotes/tables render as plain body text — `RichHtmlView` +
  `richHtmlStyles.ts` restore a real document scale (heading sizes match the
  Editor.js editing scale) and memoise the parse.
- **Inline Editor.js**: selected text blocks edit in place with the FULL
  Editor.js block editor; the modal stays as the "advanced" surface (drawer
  button + new right-click menu, shared `RichTextModal`). The old
  contentEditable inline editor was retired.
- **Block context menu + wrap-with-block**: right-click any frame (or the
  chip's ⊞) for Advanced editor / Wrap with block (searchable drill-down;
  containers are the only block kind with a children slot) / Duplicate /
  move / delete. New pure ops `wrapBlock` + `duplicateBlock` (tested).
- **True-WYSIWYG edit canvas**: insert affordances became absolute overlay
  edge strips — edit-mode geometry is pixel-identical to view mode
  (measured across the mode toggle). The 🌐 Global label floats in the nav
  breathing band; the region separator is a zero-height overlay; the
  trailing add affordance is a spacious dashed well.
- **Input UX**: numeric clamps commit on blur/Enter (typing "300" no longer
  snaps to the minimum at "3"); sides/corners inputs stop trimming per
  keystroke.

### 2026-08-31 — Builder round 5: media drop/paste everywhere, Figma-parity controls, resizable drawer — Claude (AI)

- Grouped summary; details in the PR note (`PRs/485-…`, round 5).
- **Media lands anywhere**: dropping a file ONTO any block frame uploads it
  (media blocks swap their src in place, containers take it inside, others
  get it inserted after); window-level edit-mode guards stop the browser
  from opening dropped files — unhandled drops append to the page;
  ⌘/Ctrl+V of clipboard files uploads at the selected block (text paste is
  never hijacked). Media inspector gains ⬆️ Upload file + URL input.
- **Figma-parity inspector controls** (`FigmaControls.tsx` + pure
  `figmaControlValues.ts`, node-tested): padding/margin with uniform ▢ /
  linked-axes ⬍⬌ / independent-sides ⛶ modes, per-corner radius, border
  (style/width/color) and shadow (X/Y/blur/spread/color) composers,
  segmented text-align — all writing css shorthands into the bounded
  per-block css record. Min width/height fields added.
- **Alignment actually visible**: aligned blocks shrink to fit-content and
  use justify-self in grid cells (align-self alone was invisible on
  100%-wide blocks and wrong-axis in grids).
- **Editor.js rich editing**: 📝 Rich editor modal on text blocks — full
  Editor.js block vocabulary, converted doc↔html (`editorJsHtml.ts`);
  rendered html still passes only through the sanitising allowlist
  renderer. Component blocks: double-click any rendered text to edit the
  matching arg in an inline popover.
- **Drawer**: drag-resizable via the left edge (persisted width shared with
  the canvas padding); paired fields wrap instead of crushing selects
  ("imag/e" cutoff fixed); placeholders muted; inline editor no longer
  draws a second outline inside the selected frame.

### 2026-08-31 — Builder round 4: Figma-layer styling, WYSIWYG, layout fixes — Claude (AI)

- Grouped summary; full detail in the PR note
  (`PRs/485-thingtime-design-system-01d6ee-design-system-builder.md`, PR #485
  round 4).
- **Layout/selection fixes**: nested blocks are clickable (innermost frame
  wins the capture-phase click, ancestors no longer steal selection); grid
  containers place children in cells correctly (insert zones no longer occupy
  grid cells — side-by-side blocks work; trailing add-tile cell instead); row
  children share the line via flex sizing; global strip gets breathing room
  below the nav and the edit canvas paints the surface wash (no white body
  bar between regions).
- **Figma-layer styling**: every block carries a bounded `css` record edited
  through inspector Layout/Appearance/Typography panels + a raw Custom CSS
  editor; text blocks gain tag overrides + rich `html`; new `media` and
  `html` block types; OS file drops upload via the attachments API into
  media blocks. Server gate: `sanitizeWebpageBlock` bounds css keys/values
  and blocks `expression()`/`@import`/`javascript:`/non-https `url()`;
  coverage in `app/schemas/webpageBlockGate.test.ts`.
- **Inline WYSIWYG**: selected text blocks edit in place (contentEditable,
  Enter/Shift+Enter soft breaks, rich paste, floating B/I/U/S/link toolbar);
  rendered rich text passes only through the sanitising allowlist renderer
  (`htmlToNode` + `HtmlThingRenderer`, which gained the pure formatting tags
  b/i/u/s/mark/sub/sup).
- **Stale-chunk self-heal**: after each preview alias flip, already-open tabs
  died on "Failed to fetch dynamically imported module" (old HTML → replaced
  hashed chunks). `entry.client` (vite:preloadError) and `lazyRoute` now
  recover with one session-guarded hard reload.
- **Component catalog seeded**: the 2800-component catalog
  (lopugit/thingtime-components) now lives in the dev DB behind
  `*.previews.dev.thingtime.com` via `POST /api/v1/admin/components/seed`
  (census 2800) — the builder's component search returns real results.

### 2026-08-30 — Design system alignment + block-based site builder — Claude (AI)

- Grouped summary; full detail in the PR note
  (`PRs/485-thingtime-design-system-01d6ee-design-system-builder.md`, PR #485).
- **Design system**: new shared `PageShell`/`PageHeader` primitives
  (`remix/app/components/Layout/PageShell.tsx`) extracted from the canonical
  hand-copied idiom; every off-system page aligned (status, mongodb-status,
  tests, vercel, crypto, migrations, apps, raw, ode, reset-password,
  catch-all shell, admin dashboard + TierManager/IntegrationManager/
  ModerationTab/AdminPanel/CIControlDashboard) plus a token nit sweep.
  `/docs/design-system` gains foundations/page-scaffold/brutal-button/
  builder-blocks entries; `/design-system` redirects there.
- **Builder**: new `webpage` thing kind (bounded block tree, sanitized in the
  registry write gate), `GET /api/v1/webpages/resolve`, admin
  `POST /api/v1/admin/webpages/seed` (26 site docs + site-global), `/builder`
  canvas (hover boundaries, inline + add-block menu with Mongo-backed
  component search, drag/drop, right-side inspector drawer), `/p/:id`
  published pages, and site-wide ✏️ edit mode with viewer-owned
  personalisation forks + memoised global blocks.
- **Round 3 (limitless builder)**: builder mode is full-bleed on every page
  (dual-region 🌐 global + page editing, one drawer, collapsible), touch UX is
  Squarespace-grade (44px zones, dropwells, bottom-sheet insert menu, chrome
  unselectable), and built-in pages decompose into PIXEL-IDENTICAL native
  sections via the new registry (`components/Builder/nativeSections.tsx`):
  status, home landing, welcome, ode, mongodb-status so far — the route, the
  seed table, and the builder all share one section list.
- **Catalog eviction**: the components-db catalog + pipeline moved to the
  public repo <https://github.com/lopugit/thingtime-components> (2800
  components); this repo ships only the runtime — components live in MongoDB
  and the frontend fetches them via `/api/v1/components/browse`.
- Local runbook: seed site pages with an admin session via
  `POST /api/v1/admin/webpages/seed`; smoke with
  `node remix/scripts/verify-webpages.mjs http://127.0.0.1:<nitro-port>`.

### 2026-09-01 — ChatGPT OAuth production credential vault

- Production ChatGPT connector credentials now use a dedicated sensitive Vercel
  encryption key, allowing the OAuth connection screen to create and retain
  independently encrypted multi-account credentials. — Codex (AI), 2026-09-01
### 2026-09-01 — Self-draining moderation safety sweep

- A successful full moderation sweep batch now immediately starts a durable
  continuation run. Each run remains bounded to 25 text posts and 10
  attachments; only failures stop that surface's chain, leaving the hourly
  Vercel Cron as the safe retry path. — Codex (AI), 2026-09-01

### 2026-09-01 — Production search server-bundle repair

- `/api/v1/things/search` now statically bundles its emoji-name metadata
  instead of leaving an untraced runtime JSON lookup in the Vercel function.
  The Vercel output verifier now fails the build if this missing-dependency
  class returns, and the `api.things-search` capability advances to `1.1.1`.
  — Codex (AI), 2026-09-01

### 2026-08-31 — Bounded Graphify snapshot retention

- Graphify now retains one active portable snapshot by default after successful
  update, extract, cluster, and ensure runs, with fail-closed retention
  overrides and an explicit prune command. The semantic content-addressed cache
  remains reusable, while older snapshots stay recoverable from Git history.
  — Codex (AI), 2026-08-31

### Fixed

- **Consolidated uniqueness lookups no longer collection-scan `things`.** The
  post-consolidation helpers queried `$or: [{uniqueKeys}, {crystal.<field>}]`,
  but the five `crystal.*Key` indexes had just been dropped and MongoDB only
  unions an `$or` when *every* branch is indexed — so each lookup degraded to a
  full scan (measured on a live MongoDB 8 replica set: 50,001 docs examined vs
  1), once per synced live event, message segment, command and approval. The
  fallback arm could never match anyway: all five key families are introduced
  by this branch, so no row predates the root stamp. Lookups are now a single
  indexed `uniqueKeys` predicate, and the key rides `$setOnInsert` rather than
  `$addToSet`, which an equality filter makes illegal on upsert.
  — Lopu, 2026-08-28
- **The device bootstrap stopped resurrecting `crystal.deviceUniqueKeys`.**
  `newDeviceThing` deliberately no longer writes that mirror, so every device
  row created since the last cold start re-matched the legacy backfill and had
  it written back — an unaccounted `raw` write that bypasses the storage ledger,
  on a filter that never converged. The backfill is now scoped to rows that
  predate the root `uniqueKeys` stamp. — Lopu, 2026-08-28

### 2026-08-25 — Action Thing v1 security review: private minting, trust boundary, delegated resolution

- Multi-agent defensive security review of the Action Thing surface (report:
  SECURITY-REPORTS/2026-08-25-action-thing-v1-security-review.md). Three
  findings, all fixed: action-created things now mint PRIVATE
  (`acl: [ACL_OWNER]`) instead of inheriting createThing's public standalone
  default; the /things PreviewModal passes `untrusted` for components the
  viewer does not own, so foreign markup renders inert; and a ttAction click
  (`source: 'component'`) resolves only actions the invoker owns, closing an
  id-path hijack the actionKey branch was already hardened against. The
  inspector also stopped asserting absolute negatives for composing actions.
  Battery 73/73 (+8 security regressions), test:actions 27/27,
  test:schemas 82/82. Verified live: a foreign component renders but does not
  fire, an owned one still does, and onboard-customer's invoice is private.

### 2026-08-25 — Action Thing v1: builder, ttAction closure, Used-by, v2 design

- "⚡ New action" builder on /actions with LIVE-DERIVED capabilities
  (declaration always covers behavior — one unscoped step unscopes the
  capability), ttAction component-render bindings (data-tt-action /
  data-tt-action-inputs, the only allowlisted data-* attributes; /things
  PreviewModal is the interactive surface), the Used-by back-reference
  panel on the inspector, seven Lopu-review fixes across review rounds, unit
  suites test:actions (23) + actionGrammar (15), and the v2
  external-capabilities design (PRs/action-thing-v2-external-capabilities.md).
  Details: PRs/387-*.md. CI green; batteries 65/65 + 30/30. A functional
  multi-review pass (correctness / UX-consistency / docs-accuracy) then
  landed: optimistic cached paint on /actions/:key, ActionChip overflow
  guards at 375px, family-consistent pink CTAs, design-doc reconciliation
  with the shipped grammar/executor, input-default/type congruence
  (save-time refusal + type-aware builder coercion), the ⚡ kind renderer
  wired into /things tiles, inspector state reset on cross-action
  navigation, and latest-revision resolution for duplicate actionKeys
  (executor + inspector agree; test:actions 25, test:schemas 82).

### 2026-08-24 — Action Thing v1 (declarative, capability-bounded programs)

- New `action` + protected `action-run` kinds, executor
  (`api/utils/actions/execute.ts`), `POST /api/v1/actions/run` +
  `GET /api/v1/actions/runs`, /actions browse + inspector UI, ⚡ kind renderer
  and Actions filter on /things, drawer entry, and the Customer/Invoice demo
  seed (`scripts/seed-demo-app.mjs`). Verified by
  `scripts/verify-actions.mjs` (52 live checks) + browser click-through.
  Details: `PRs/action-thing-v1-design.md` and PR #387 (stacked on the
  Components runtime split, PR #382).

### Changed

- **PR previews now show their exact source identity in the footer.** Protected
  prebuilt deployments carry the PR branch and complete 40-character head SHA
  into the runtime, where the footer links both values to the matching GitHub
  tree and commit. — Codex (AI), 2026-09-05

- **Saved Feature Stacks now have Pause, Stop, and Restart controls.** Pause
  and Stop cancel only the exact linked GitHub Actions run while retaining the
  stack definition and historical run links; Restart safely cancels active
  compute before creating a fresh immutable run. Late webhook and progress
  receipts cannot overwrite a deliberate paused or stopped state.
- **Feature Stack progress no longer disappears under a busy CI event feed.**
  The saved-stack endpoint returns a bounded per-dispatch event stream, so
  immediate, phase-change, and 10-minute Lopu heartbeats remain chronological
  and visible while unrelated repository automation is active.
  Details: [PR #550](../PRs/550-codex-feature-stack-lifecycle-main-feature-stack-run-controls.md).
  — Codex (AI), 2026-09-01

- **Reusable Feature Stacks no longer fail because an older selected PR has
  already completed.** Each run now omits merged, closed, and draft entries at
  admission time, keeps every remaining live source in the saved order, and
  rejects only when no compatible live source remains. The protected target
  worker now stays active through branch protection until its generated stack
  PR has actually merged. — Codex (AI), 2026-09-01

- **Feature pushes no longer spend Vercel Build CPU.** Root Vercel Git policy
  now disables automatic deployments with the recursive `**` branch glob for
  every branch except exact `main` and `develop`; eligible PR previews are
  compiled on GitHub and uploaded as validated prebuilt bundles targeting the
  `develop` Custom Environment without the production-only `--skip-domain`
  flag, while native production and stable-development builds remain intact.
  — Codex (AI), 2026-09-01

- **Editor.js block controls now stay at the active line's right edge on
  mobile.** The + and settings buttons no longer drop underneath post text,
  and the editor reserves enough inline space to prevent overlap with long or
  right-aligned blocks. — Codex (AI), 2026-09-01

- **Running Feature Stacks now report durable Lopu progress into their own CI
  console.** The protected controller sends an immediate signed snapshot,
  phase transitions, ten-minute heartbeats, and a terminal update. Thingtime
  binds each event to the exact stored stack/run, renders it chronologically,
  links back to the precise Actions run, and refreshes progress plus the
  viewer-local finish estimate without exposing workflow credentials.
  — Codex (AI), 2026-09-01

- **Feature Stack runs now expose their exact GitHub Actions history and stop
  reporting a finished controller as live.** Every new dispatch carries a
  durable run identity, signed workflow events attach the exact run URL, the
  activity stream is sorted chronologically, and a controller that exits before
  publishing a target PR is labelled Needs attention instead of receiving an
  ever-moving ETA. The protected Lopu worker also tolerates its expected skipped
  sibling dependencies, so admitted target merges actually start.
  — Codex (AI), 2026-09-01

- **Published posts and rich comments now retain their native Editor.js
  document across the browser API boundary.** The request allowlist includes
  `richText` alongside the canonical plain-text fallback, so headings no
  longer reappear as literal Markdown such as `## Posts` after posting or
  reloading. — Codex (AI), 2026-09-01

- **Posting now flushes the live Editor.js document before freezing a post
  payload.** Tapping Post immediately after changing a heading, colour,
  alignment, size, whitespace, or line break can no longer publish the older
  plain-text snapshot while the composer still shows the newer rich styling.
  — Codex (AI), 2026-08-31

- **Post media editing now has one visual source of truth.** Auto and Rows show
  final-view previews, Rows uses add/remove and per-row image-count controls,
  Grid previews expose the clickable 1×1 span badge, and the single Media &
  files panel owns reorder, metadata, and delete actions in create and edit.
  Attachments are now default searchable level-one Things (including display
  filename/title/description), while Reaction schema searches resolve human
  emoji names such as “heart” to stored emoji and render the matching parent
  posts. — Codex (AI), 2026-08-31

- **[Admin CI refreshes now fail softly and recover without a request
  storm.](../PRs/513-codex-fix-admin-ci-sort-memory-admin-ci-refresh-resilience.md)**
  The protected snapshot route turns MongoDB blocking-sort memory failures into
  a retryable, private 503 with stable route/error-code telemetry, while the UI
  keeps its cached state, deduplicates overlapping pollers, and exponentially
  backs off automatic retries up to five minutes. — Codex (AI), 2026-08-31

- **Passkeys and the Admin CI snapshot now recover from the two mobile failure
  modes seen in production.** Registration and login options require the same
  on-device user verification enforced by the WebAuthn verifier, so a valid
  iCloud Keychain or 1Password ceremony is no longer rejected after the
  authenticator returns. CI entities are read per repository through a stable
  compound sort index instead of a growing in-memory sort, and a saved Feature
  Stack keeps its PR-number placeholders visible until a temporarily missing
  live snapshot can rehydrate them. Unlimited Feature Stack selection no longer
  makes the same request fetch unlimited run, deployment, preview, and dispatch
  history; activity stays bounded while the dashboard totals remain exact.
  Running Feature Stacks now also respect an
  admin's collapsed-card choice instead of immediately forcing themselves open.
  — Codex (AI), 2026-08-31

- **[Admins can now opt a trusted PR into Develop and Production/Main previews
  independently.](../PRs/505-codex-feature-stack-merge-status-filters-admin-ci-feature-stacks-and-pr-previews.md)**
  Each switch builds the exact live same-repository SHA with
  its selected Vercel environment, production access requires an explicit
  warning acknowledgement, signed PR/Vercel events refresh later commits and
  status, and immutable preview URLs never take over a stable custom domain.
  Marker-scoped cleanup cannot delete ordinary develop or production
  deployments. — Codex (AI), 2026-08-31

- **Feature Stack selection and monitoring now stay focused during large merge
  batches.** Exact clean, conflicting, draft, merged, closed, and unknown PR
  filters replace the broad status buckets; independently scrolling selected
  and available-PR panes stop row additions from moving the page; compatible
  sources and targets are safely retained when another selected branch family
  has no match; and the active stack shows a live progress feed with workflow,
  target, and local-time ETA updates. Every Admin tab now has a bookmarkable
  subroute, CI Control's long cards remember their collapsed state, and its
  compute settings identify the one Lopu repository manager separately from
  supporting build pipelines. — Codex (AI), 2026-08-31
- **Post text now keeps its real rich-text presentation after saving.** Feed,
  profile, repost, comment, and permalink cards render the bounded native
  Editor.js document—including inline marks, block style tunes, repeated
  whitespace, and hard line breaks—while retaining a canonical plain-text
  fallback for search, moderation, notifications, and older clients. — Codex
  (AI), 2026-08-31

- **Moving preview and production aliases now self-heal stale client chunks.**
  Vite preload failures and React Router lazy imports share a one-reload
  session guard, recognise Chromium, Safari, and Firefox dynamic-import errors,
  and clear the guard only after ten healthy seconds so a broken network or
  deployment cannot create a reload loop. — Codex (AI), 2026-08-31

- **Vercel now serves Thingtime's origin-scoped API capability manifest from
  Nitro instead of the SPA shell.** The generic
  `/.well-known/thingtime-capabilities.json` route joins OAuth and ChatGPT
  discovery ahead of the filesystem and `index.html` fallbacks, and the built
  output verifier locks in that ordering. — Codex (AI), 2026-08-31
- **The new Limitless MCP Lab turns the live connector contract into an
  interactive use-case gallery.** `/docs/mcp` discovers the public MCP methods
  in parallel, keeps the current release contract on first paint, demonstrates
  five composable workflows, and drives the exact shipped review App with
  synthetic non-mutating previews so confirmation and recovery behavior can be
  explored safely. Its production route grants that sandboxed App only the
  exact SHA-256 script hash it needs, preserving the strict global CSP without
  `unsafe-inline` or `unsafe-eval`. — Codex (AI), 2026-08-30
- **[Thingtime’s ChatGPT/Codex MCP surface is now composable and preview-first.](../PRs/482-codex-limitless-mcp-make-thingtime-mcp-limitless-composable-and-safe.md)**
  Thirty-one bounded tools add exact batch reads, schema intelligence,
  relationship/thread traversal, change polling, signed multi-Thing previews,
  optimistic concurrency, encrypted history/undo, durable Capability workflow
  runs, MCP prompts/resources, and an interactive result/diff review UI while
  continuing to reject arbitrary routes, queries, and code. — Codex (AI),
  2026-08-30
- **Desktop AI and device idempotency now share Thingtime's protected
  uniqueness namespace.** Five one-off crystal-path unique indexes were
  consolidated into the existing Binary root `uniqueKeys` index, restoring
  five MongoDB slots (57/64 in the complete home plan), keeping domain hashes
  out of the wildcard text index's uniqueness mechanism, and preserving
  compatibility through a home-only backfill. The migration no longer rewrites
  or drops indexes in user-owned custom data endpoints. — Codex (AI), 2026-08-28
- **Lopu's model-waterfall streaming retries now have behavioral SSE coverage.**
  A dedicated provider-double suite proves that a reasoning-starved decorated
  Claude or OpenAI stream retries bare on the same model, never retries after
  visible text, reads the durable waterfall once, emits no blank provider
  metadata, and reaches the canned library only after both providers genuinely
  starve. — Codex (AI), 2026-08-27
- **Web search now exposes its real relevance signal and keeps post context
  inline.** Ranked Thing results carry the query-relative Mongo text score and
  show it as subdued metadata in both Standard and Data views; unselected
  Commander Enter defaults to the full-search row without stealing setter
  commands, and `/thing/:id` renders a post-shaped Thing with its interactive
  post card above the raw data. — Codex (AI), 2026-08-27
- **Thingtime’s ChatGPT deployment runbook now follows the supported workspace
  app path.** It documents Admin/Owner Developer Mode, Apps → Create, OAuth
  tool scanning, draft testing from the tools menu/@mentions, publication,
  frozen tool snapshots, Enterprise/Edu refresh controls, Business
  recreate-and-republish release requirements, role/action controls, and the
  current web-only plus plan-level write limits. — Codex (AI), 2026-08-26

- **Explicit data-authority identity for clients and peer federation**:
  deployments now publish a safe `production`, `development`, or named
  `custom` database/authentication environment through root data and
  `api.capabilities` `1.1.0`. Electron rejects selected endpoints that cannot
  prove this identity, account recovery uses its configured authority rather
  than Vercel tier/branch inference, and signed peer gossip is scoped to the
  matching federation id. No MongoDB host, database name, connection string,
  account, or secret is exposed. — Codex (AI), 2026-08-24

### Added

- **Feature Stacks are now reusable, unlimited control-plane workflows.** Admin
  CI Control can save and edit multiple stacks, run a one-feature stack, select
  any number of live features and targets, see per-target PR progress, and use
  a default-on branch router that keeps `github-actions`, `main`, and `develop`
  sources in compatible lanes. The protected controller receives a v2 immutable
  plan and filters it to one target-specific source manifest before Lopu merges.
  PR statuses now use a Vercel-style multi-select; System model-order entries
  edit in place; and the encrypted credential waterfall accepts built-in or
  custom AI platform labels while GitHub keeps using the single stable router
  secret. [Detailed PR #498 notes](../PRs/498-codex-feature-stack-saved-workflows--saved-multi-target-feature-stacks.md).
  — Codex (AI), 2026-08-31

- **Admin CI Control now owns Lopu’s ordered Claude account vault.** Admins can
  add, name, rotate, enable, remove, and reorder up to eight write-only Claude
  Code OAuth tokens. Thingtime encrypts values with AES-256-GCM, exposes only
  redacted metadata to browsers, and delivers the ordered enabled bundle to a
  fresh replay-protected HMAC-authenticated controller run. Lopu masks the
  bundle, keeps it only for that run, and walks the array on classified account
  capacity/credential failures, removing the need for one GitHub secret name
  per Claude account. — Codex (AI), 2026-08-31

- **Admin CI Control now batches features as a verified multi-target Feature
  Stack.** Admins can preserve an ordered 2–20 PR selection, choose one or two
  live target branches, and dispatch once. The server snapshots exact live
  same-repository heads; the protected Lopu controller sequentially combines
  them per target, restricts AI edits to Git-reported conflicts, verifies merge
  topology and bytes, and opens branch-protected auto-merge PRs. The new
  origin-scoped API capability manifest advertises the additive dispatch
  contract as `api.admin-ci-dispatch` 1.1.0. Detailed validation notes:
  [PR #487 (`develop`)](../PRs/487-codex-feature-stack-merge-control-add-verified-multi-target-feature-stacks.md)
  and [PR #489 (`main` promotion)](../PRs/489-codex-feature-stack-main-add-verified-multi-target-feature-stacks.md).
  — Codex (AI), 2026-08-30

- **Thingtime’s MCP initialization now supplies connector-wide interaction
  instructions.** ChatGPT receives the account-selection, token-safety, and
  confirmed-mutation contract before tools are called; the additive MCP feature
  advances to `1.1.0`. — Codex (AI), 2026-08-26
- **Thingtime ChatGPT/Codex MCP connector.** A public OAuth 2.1 + S256 PKCE
  streamable-HTTP MCP gateway now connects multiple named, allowlisted
  Thingtime API endpoints through encrypted, scoped and revocable PATs. The
  bridge token cannot act as a Thingtime account session; tools are restricted
  to account management plus Things reads and explicitly confirmed writes.
  Protected-resource/auth-server discovery, an origin-scoped capability
  manifest, API docs, and the distributable plugin package live together so
  clients can negotiate the contract rather than route-probing. — Codex (AI),
  2026-08-25
- **Admin external integrations**: `/admin` now exposes a dedicated
  **External integrations** tab for a write-only AES-256-GCM secret vault,
  saved HTTPS endpoint policies, and a bounded redacted audit trail. The
  provider proxy enforces selected read / create-only / write permissions;
  Vercel create-only environment writes check for an existing value before
  POST and never use PATCH/upsert. Setup: `README.md` “Admin integration vault
  and policy proxy”. — Codex (AI), 2026-08-24

### Security

- **ChatGPT connections now survive secure refreshes without splitting account
  state.** The optional `offline_access` scope issues one-time rotating refresh
  credentials alongside the 30-day MCP bridge token. Every access and refresh
  credential references one encrypted, origin-bound connection session, so an
  account switch or final disconnect applies consistently across renewals; a
  final disconnect revokes the connection and all of its bridge credentials.
  The OAuth and connections capability features advance to `1.1.0`. — Codex
  (AI), 2026-08-26
- **ChatGPT tool annotations now match their actual effects.** Public-content
  writes are marked as open-world actions, only irreversible writes retain the
  destructive hint, and the MCP semantic feature advances to `1.0.2` for
  review-safe metadata scanning. — Codex (AI), 2026-08-26
- **ChatGPT now discovers OAuth before invoking protected tools.** The MCP
  catalog publishes standard per-tool OAuth metadata while returning no account
  data, protected calls emit the model-readable OAuth challenge ChatGPT uses to
  link an account, and bridge sessions are bound to the exact MCP origin that
  issued them. — Codex (AI), 2026-08-26
- **Passkey app links join the relationship-uniqueness family.** `passkey-app-link`
  shipped in #323 with its own kind-blind `crystal.linkKey` unique index —
  authored while #320/#325/#326 were retiring exactly that pattern. A
  free-form data crystal could take the slot (blocking a passkey's linked-app
  record) or, worse, hold a DUPLICATE of it, which fails the whole boot-time
  index battery on E11000 and takes registration/login down with it. Dedupe
  now rides the server-only root `uniqueKeys` namespace
  (`linkKey:<passkeyId>:<appKey>`, stamped through the shared
  `relationshipUniqueKeys` helper), the per-login upsert matches on that same
  stamped value (served by the existing `uniqueKeys` index, with a crystal-path
  fallback until legacy rows are backfilled), and the unique index is retired
  outright — no replacement lookup index needed, one less index on the busiest
  collection. The existing `backfill-relationship-unique-keys` migration is
  map-driven, so re-running it stamps legacy rows. Regression-pinned in
  `verify-passkeys.mjs` (47 checks). — Claude (AI), 2026-08-25

### Changed

- **Graphify output is now conflict-free and content-addressed**: a repository
  wrapper fingerprints the source tree without generated output, serializes
  writers, validates Graphify's atomic graph/manifest/report set, and publishes
  immutable snapshots whose identical artifacts deduplicate and whose valid
  variants coexist. Mutable semantic-cache entries are also promoted into
  immutable input-key/content-hash variants. Ignored root symlinks preserve ordinary query compatibility;
  committed hooks select/build snapshots without committing or pushing, and
  Lopu can regenerate a post-merge snapshot instead of line-merging generated
  JSON. [PR #436 details](../PRs/436-codex-graphify-snapshot-routing--make-graphify-output-conflict-free.md).
  — Codex (AI), 2026-08-27
- **ChatGPT OAuth client registration now accepts the stable Client ID Metadata
  Document.** The connector permits ChatGPT's current `oauth/client.json`
  client identifier, while retaining the previous fixed identifier for existing
  developer-mode connections. — Codex (AI), 2026-08-26
- **The develop Lopu listener exposes the complete maintenance contract**:
  manual recovery now includes the protected controller's bounded
  `backfill-codeql` operation alongside PR management, promotions, branch sync,
  and the wildcard-all build. The caller contract and operational checklist
  pin this menu so product-branch listeners cannot silently drift behind the
  single `github-actions` implementation. — Codex (AI), 2026-08-26
- **The wildcard `all`-branch workflow is folded into the one public Lopu
  manager**: product branches no longer retain a separate all-branch listener.
  Develop/main pushes, the full PR lifecycle including draft and close, the
  hourly backstop, and manual `build-all` recovery all route through **Lopu PR
  manager** to the protected reusable doctor. — Codex (AI), 2026-08-25
- **The last duplicate public PR-maintenance Actions are retired on develop**:
  promotion, main/develop synchronization, merge cascades, and rebase-stack
  repository events all enter through the one visible Lopu PR manager. The
  protected rebase engine remains implementation-only on `github-actions`;
  develop no longer carries a second rebase listener that could duplicate
  detection or cancellation ownership. — Codex (AI), 2026-08-25
- **Lopu CodeQL target events now use the metadata-only handoff they describe**:
  the default-branch listener sends PR number and exact head SHA through the
  protected handoff, while only the separate unprivileged dispatch invokes the
  analyzer. This prevents duplicate target-context base scans and the red
  cancelled analyzer checks they could leave behind. — Codex (AI), 2026-08-25
- **Lopu now receives every PR-head lifecycle update from the default branch**:
  `pull_request_target` includes synchronize, ready-for-review, and edited
  events, so old PR branches and non-default targets no longer depend on
  carrying a current push listener themselves. The develop caller is also
  aligned with the current principal-manager contract for comments, failed
  checks, promotion/maintenance inputs, and the separately fenced CodeQL
  disposition permission. The protected controller still deduplicates
  immutable snapshots and admits at most one model-backed Lopu worker per
  repository. — Codex (AI), 2026-08-25
- **CodeQL keeps normal PR checks while covering arbitrary targets**: the thin
  listener now calls separate protected workflows for unprivileged analysis
  and the metadata-only `pull_request_target` handoff. Ordinary PR tokens no
  longer fail workflow validation by inheriting the handoff's
  `actions: write` request; normal PRs retain their branch-protection contexts,
  while older target branches still receive exact-ref analysis through the
  trusted dispatch hop. — Codex (AI), 2026-08-25
- **Lopu CodeQL now covers every PR target and branch**: an unfiltered PR
  listener, all-branch push listener, scheduled backstop, and protected reusable
  implementation replace default-branch-only scanning. A metadata-only
  default-branch target event also dispatches exact-ref analysis for PRs whose
  target predates the listener, without checking out code or exposing AI
  credentials in the privileged run. Targets that already carry a listener
  keep the normal PR check as owner; older targets use their merge ref, with a
  head-ref fallback when the merge ref is missing or its parents are stale.
  Live-state fences and existing two-language snapshots reject stale or
  duplicate work, and Lopu accepts immutable head or merge-ref findings only
  after revalidating both the reviewed head and base revisions. The README
  documents the ordered default-setup-to-advanced-setup activation and its two
  repository variables, one of which prevents expected pre-activation upload
  failures.
  — Codex (AI), 2026-08-25
- **Signed Desktop PR releases now use the protected `github-actions` control
  plane**: this branch contains only a `pull_request_target`/manual listener;
  the owner-and-label gate, immutable PR-SHA checkout, unsigned verification,
  signing, notarization, and prerelease publishing remain in the reusable
  implementation. — Codex (AI), 2026-08-24
- **Paired-Mac display mode selections now persist**: resolution and refresh
  changes use Core Graphics' permanent display-configuration transaction rather
  than an app-lifetime mode setter, matching the existing layout and mirroring
  persistence. The desktop endpoint probe now requires the matching `api.devices`
  `^1.6.0` contract before activating controls. The closed command shape, fresh
  approval boundary, and advertised-mode validation are unchanged. — Codex (AI),
  2026-08-24

### Added

- **Account birthday as private state with an exact `profile.birthday` scope**:
  the birthday is a plain `YYYY-MM-DD` calendar date stored in the user thing's
  secure blob (`meta.birthday`), editable from Settings, and excluded from
  `PublicProfile` — other users and the public profile projection never see it.
  Apps receive it from `/api/v1/oauth/userinfo` only under the literal
  `profile.birthday` scope: it is marked `exact`, so a plain `profile` grant —
  including every legacy token — never silently covers it.
  `/api/v1/oauth/scopes` is now CORS-open so platforms can feature-detect the
  scope before opening the popup. Details in
  [`PRs/180-claude-user-birthday-scope--account-birthday-private-field-exact-scope.md`](../PRs/180-claude-user-birthday-scope--account-birthday-private-field-exact-scope.md).
  — Claude (AI), 2026-08-24
- **Unlimited AI workflow model waterfall**: Admin → System's model order now
  accepts any number of unique entries from a 33-model Claude + OpenAI
  catalog, each with a per-entry reasoning-effort tier and normal/fast mode
  (composed ids `<model>[:<effort>][:fast]`; reads drop unknown entries
  instead of collapsing; direct Anthropic/OpenAI features resolve their own
  provider's first entry). Lopu musings budget for the reasoning those entries
  now pay for — the OpenAI call uses `max_completion_tokens` (the deprecated
  `max_tokens` is rejected by o-series/GPT-5) and a provider that streams no
  text falls through instead of rendering a blank musing. The github-actions
  control plane still fail-closes to `["default"]` for non-legacy entries until
  its closed grammar is widened
  (see [PR #388 note](../PRs/388-claude-fallback-model-selection-0281b1--unlimited-ai-model-waterfall-claude-openai-catalog.md)).
  — Claude (AI), 2026-08-24
- **Commander GitHub release control plane**: main-branch Commander changes
  now route to a native macOS release workflow that publishes a versioned app
  archive and checksum; its base version is intentionally bumped in a reviewed
  Commander change while GitHub run metadata supplies each unique build number.
  — Codex (AI), 2026-08-23

- **Explicit UNSIGNED desktop-release fallback**: the owner-approved PR release
  worker now publishes an ad-hoc-only Electron and Recovery pair when all six
  Developer ID/notarization secrets are absent. Their SemVer, asset names,
  GitHub title, and notes all say UNSIGNED; a partial secret configuration
  stops the build. Recovery visibly separates them from verified releases and,
  after acknowledgement, can cache, launch, or atomically install one while
  warning that macOS may require Privacy & Security → Open Anyway. — Codex
  (AI), 2026-08-24

- **Admin deployment peer explorer**: **Dev → Deployment peers** now presents
  locally known signed mesh leases in grid, card, and list views, with a
  property-aware search selector and deliberate cursor paging. The browser
  uses a separate private admin projection; HMAC material, private keys,
  request signatures, and gossip cursors remain inaccessible to clients. —
  Codex (AI), 2026-08-24

- **Independent native rollback launcher for Thingtime Desktop**: the signed
  `Thingtime Recovery.app` now has its own SwiftUI version browser, a separately
  signed installer helper, its own companion release ZIP, and a self-update
  path. It shares the durable desktop cache at
  `~/Library/Application Support/com.thingtime.desktop/release-cache` while
  keeping recovery-launcher copies separate. It caches only verified bundle
  identifiers and same-team signatures, closes a running desktop before an
  atomic install, preserves the replaced bundle, and rejects a stale or
  malformed GitHub asset without changing the installed app. Its companion
  asset is supplied by the dedicated protected-release control plane. — Codex
  (AI), 2026-08-24

- **Signed Desktop PR releases and recovery-first version switching**: an
  owner-approved, same-repository PR carrying the `desktop-release` label can
  now publish a Developer ID-signed, notarized GitHub prerelease whose SemVer
  identifies its PR, normalized branch, and exact commit. Desktop Settings now
  fetches/searches the GitHub release catalog, caches only verified signed
  macOS ZIP bundles, lets a person launch or atomically install a cached
  version, and preserves the current production app as a fallback before every
  switch. The cache is bounded to twelve explicit recovery bundles, never
  silently installs, and remains revealable in Finder if a later UI is broken.
  — Codex (AI), 2026-08-24
- **Desktop recovery updater hardening**: GitHub release discovery now follows
  every API Link page instead of stopping at a fixed history cap, rejects
  redirect hops outside GitHub release storage, repairs stale cache metadata
  before applying its twelve-bundle limit, and removes a partial cache copy on
  failed verification. Recovery launches now hand off after the current app
  exits, preventing two cached/installed versions from sharing one local
  profile at once; cached recovery choices remain visible and usable if GitHub
  is offline. — Codex (AI), 2026-08-24

- **Approval-gated remote pointer and keyboard controls for paired Macs**:
  the desktop node now accepts a closed, capability-gated set of screen-relative
  pointer moves/clicks/scrolls, bounded text entry, and allowlisted keyboard
  shortcuts. Every command needs a fresh approval and macOS Accessibility
  permission; the node does not request Input Monitoring, Full Disk Access,
  root, clipboard, keylogging, event taps, shell execution, or arbitrary
  scripting. Quartz enqueueing stays journalled as `needs-review` rather than
  pretending that a target app accepted the input. The paired-device contract
  is now `1.8.0`; live screen pixels remain intentionally unimplemented until a
  privacy-preserving peer-to-peer transport is selected. — Codex (AI),
  2026-08-24

- **Consented media app and Chrome YouTube volume controls for paired Macs**:
  Apple Music and Spotify now expose their own bounded 0–100% volume settings
  alongside fixed playback controls. Chrome can set the active direct
  YouTube/YouTube Music audio/video element volume through one fixed Apple
  Event after the Mac user grants Automation and enables Chrome’s **Allow
  JavaScript from Apple Events** setting. These commands always require fresh
  approval, reject scripts, URLs, selectors, browser/profile data and unknown
  input, and do not collect media metadata or page data. Cross-origin embeds
  and generic browser media remain intentionally unavailable. Paired-device
  API contracts are now `1.7.0`. — Codex (AI), 2026-08-24

- **User-reviewed global availability policy proposals for paired Macs**:
  AirDrop and camera availability now have separate capability-gated commands
  that accept only a boolean and always require a fresh approval. Each command
  writes one fixed local configuration profile and opens macOS’s profile-review
  flow; macOS installation remains a separate local choice. The profiles never
  create MDM enrollment, carry arbitrary payload content, or alter per-app
  camera TCC grants. Paired-device API contracts are now `1.5.0`. — Codex (AI), 2026-08-24

- **Approval-gated persistent idle timers for paired Macs**: the node now
  reads and can set the documented IOKit display-idle, system-sleep, and
  disk-spindown timers from Never (0) through 180 minutes. Every change
  requires a fresh approval and verifies the observed value after macOS
  applies it; no power profile, arbitrary `pmset` key, or shell input is
  accepted. Paired-device API contracts are now `1.4.0`. — Codex (AI), 2026-08-24

- **Scoped Spotify playback controls for paired Macs**: the node now reports
  only whether Spotify is installed/running and accepts only fixed play,
  pause, previous, and next actions. Each command requires a fresh approval
  and macOS Automation consent, accepts no script, app, queue, track, library,
  or history input, and remains `needs-review` until the next observation.
  Paired-device API contracts are now `1.3.0`. — Codex (AI), 2026-08-24

- **Advanced paired-computer display, hardware, and lifecycle controls**:
  paired Macs now advertise capability-gated per-display
  mode/resolution/refresh, brightness, layout, mirroring and read-only HDR;
  default printer, preferred camera, paired Bluetooth device, existing VPN,
  and keep-awake controls; plus always-fresh-approved restart, shutdown, and
  logout. The device drawer groups the new controls in **Displays & system
  hardware**. Terminal lifecycle effects reconcile as `needs-review` after
  reconnect; no arbitrary scripts or shell input is accepted. Details:
  `PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md`.
  — Codex (AI), 2026-08-24

- **Scoped Apple Music and power-status controls for paired Macs**: the node
  now reports Low Power Mode and whether Apple Music is installed/running.
  Apple Music exposes only fixed play, pause, previous, and next actions;
  each needs a fresh approval plus macOS Automation consent, accepts no script,
  app, queue, track, library, or history input, and remains `needs-review`
  until the next observation. HDR and Low Power Mode remain read-only; Focus,
  AirDrop, Bluetooth radio power, camera privacy, and global media playback
  remain absent because macOS provides no supported scoped setter. Paired-device
  API contracts are now `1.2.0`. Details:
  `PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md`.
  — Codex (AI), 2026-08-24

- **Categorized safe machine controls in the paired-computer drawer**: everyday
  volume, mute, brightness, and application focus controls remain immediately
  available; advanced Audio & routing, Network & connectivity, Power,
  permissions, and diagnostics begin collapsed per computer. Audio routes use
  menus, each running app has a contextual More menu, and the Applications
  heading provides a separate global-actions menu. Wi-Fi permits only a
  saved/open SSID (never a password); Force quit always creates an explicit
  approval because it can discard unsaved work; and Sleep uses the existing
  approval policy. — Codex (AI), 2026-08-23

- **/branding redesigned as a full brand-resources page**: full-width
  Meta-style sections per logo variant with whitespace-trimmed previews and a
  minimalist custom exporter (PNG/SVG, any width, per-side pixel padding,
  optional background); pre-generated PNG ladders (10px → 10000px) + SVGs
  committed under `remix/public/branding/generated/` via the new
  `npm run branding-assets` (zero-dep deterministic PNG encoder), lazy-loaded
  for Google-image indexing; generated press-kit suite (OG cards, banners,
  wallpapers, tiles, confetti pattern); palette + usage sections; Asset
  library JSON dump removed. Details:
  `PRs/129-claude-todo08-branding-svg-png-s1--branding-brand-resources-redesign.md`.
  — Claude (AI), 2026-08-22
- **`all` branch AI build doctor**: the Build all branch workflow now runs the
  union build after every input-changed rebuild and, when textually-clean
  merges collide semantically (duplicate helpers declared by two PRs), repairs
  the branch with up to three guarded, edit-files-only Claude rounds — the
  conflict resolver's action pin, model waterfall, and credential-scan
  posture — committing replayable fixups on `all` itself and re-verifying the
  build mechanically. Live-fired locally against the real 64-PR union: four
  collision layers healed to a green build, and the fixups replayed cleanly
  onto the next rebuild. — Claude (AI), 2026-08-19
- **`all` wildcard branch automation**: new **Build all branch** control-plane
  workflow — thin listener `.github/workflows/all-branch.yml` on product
  branches, implementation plus `build-all-branch.mjs` builder on the
  protected `github-actions` branch — that deterministically rebuilds the
  generated `all` branch: `develop` + `main` + every open non-fork PR (stacked
  branch → branch PRs included, `no-all` label opts out) merged newest-wins
  with theirs-biased auto-resolution, force-pushed only when the resulting
  tree actually changes, with an `ALL_BRANCH.md` manifest on the branch
  recording every merge and skip. See README “Branch automation: the `all`
  wildcard branch”. — Claude (AI), 2026-08-18

### Performance

- **Collection→things migration batches each phase per page (PR #69 review, c16)**:
  `collectionToThingsMigration.run` processed legacy docs one-by-one with 3-4
  sequential Mongo round trips each (upsert claim, twin re-read, fresh legacy
  read, optional replace, delete) plus a growing `$nin` page filter — migrating
  ~50k accounts cost ~150-200k serial round trips inside a single admin request
  (timeout territory). The CLAIM phase of each ~200-doc page is now batched: one
  unordered `bulkWrite` of `$setOnInsert` upserts (deterministic-shareId specs)
  classified via `upsertedIds`, one `shareId` `$in` re-read for the genuine
  check, a batched `findExistingMany` lookup for the uuid-shareId waitlist path,
  and one legacy `_id` `$in` fresh read — those steps drop from O(docs) to
  O(pages). The CONSUME phase's *mutations* deliberately stay per-doc: a
  conversion receipt may only certify a delete that verifiably landed, so each
  survivor still costs its own lease re-assert, exact-snapshot `deleteOne`, and
  receipt write (plus a CAS `replaceOne` on the repair path). Net effect is
  roughly halved round trips — about 3 per migrated doc instead of 6-7 — not a
  per-page constant; batching the guarded delete would require a different
  receipt protocol and is left as follow-up. Every guard is preserved verbatim: the updatedAt data-loss guard
  still leaves a raced legacy doc for the next run, and collisions /
  foreign-held ids / malformed docs still fall back to per-doc skip.
  Validated with a dry-run + real run against seeded legacy users (3 pages), the
  race-guard rebuild path, foreign-collision skip, waitlist dedup, and idempotent
  re-runs — Claude (AI), 2026-07-18.
  Follow-up: the batched BUILD phase now runs each `spec.toThing` through
  `conversionBuildOutcomes`, restoring the per-doc `try/catch` the per-doc loop
  had. A legacy `users` row whose `emailVerificationRequiredBy` is truthy but
  unparseable makes `buildUserSecure` raise `RangeError: Invalid time value`
  rather than returning `{ ok: false }`; in a bare page loop that escapes `run()`
  before the row reaches `skippedIds`, so every re-run re-reads the same page and
  aborts identically — one corrupt document wedges the whole migration instead of
  costing it a single skip. Pinned by a regression test — Lopu (AI), 2026-08-29.
  Follow-up: the consume phase's conversion-receipt LOOKUP is now batched too. It
  had been grouped with the mutations that must stay per-doc, but it is a pure
  read keyed only on `(collection, source._id)` — the same key for a page-query
  snapshot and its re-read — so one `key: { $in: [...] }` query against the
  unique `settings.key` index resolves a whole page. The freshness comparison
  (`conversionReceiptCovers`) stays per-document, run against the exact snapshot
  being judged, and receipts are only ever upserted, so a page-old snapshot can
  miss a receipt a concurrent runner just wrote but can never invent one — a miss
  falls through to the stricter semantic-equality path. Measured against a
  throwaway mongod with server-side profiling: receipt reads drop 250 → 2 over a
  250-doc/2-page `users-to-things` run, with every other operation count and the
  full report identical — Lopu (AI), 2026-08-30.
  [PR #74 details](../PRs/74-claude-batch-collection-things-migration--batch-collection-to-things-migration-per-page.md).

### Fixed

- **Lopu is the sole wildcard-union listener**: the legacy public **Build all
  branch** workflow is retired from the product branch. PR lifecycle, branch
  push, manual, and hourly union-build signals now enter the default-branch
  **Lopu PR manager**, whose protected maintenance namespace preserves the
  active build and coalesces only obsolete not-yet-started snapshots. The
  listener contract now rejects any reintroduction of the competing workflow.
  — Codex (AI), 2026-08-27
- **CI Control repository maintenance now dispatches the unified Lopu
  workflow**: existing rebase, feature-promotion, standing-promotion, and sync
  operation keys translate to typed `Lopu PR manager` inputs instead of naming
  retired workflow files. Rebase cascade and promotion dry-run/lookback values
  remain intact for GitHub-hosted and Vercel-routed runs. The last product
  rebase listener is removed; exact stack workers enter Lopu and then invoke
  the protected `workflow_call`-only engine. — Codex (AI), 2026-08-25
- **The default-branch all-builder listener no longer cancels its protected
  worker before the durable queue starts**: `main` now matches `develop` by
  leaving concurrency ownership entirely to the `github-actions`
  implementation. Bursty PR/push events therefore remain queued instead of
  cancelling an in-flight all-branch rebuild at the caller boundary. — Codex
  (AI), 2026-08-25
- **Lopu is the only automatic promotion and branch-sync entrypoint**: the
  three product-branch workflows that separately promoted develop, promoted
  features, and synchronized main into develop are removed. Their protected
  implementations are non-cancelling reusable jobs inside **Lopu PR manager**;
  develop pushes, main pushes, the six-hour backstop, and explicit
  `maintenance_operation` recovery now all enter through that one workflow.
  — Codex (AI), 2026-08-25
- **One automatic Lopu owns merge, stale-branch, rebase, and stack work**: the
  legacy rebase listener is now an internal `repository_dispatch` handoff only,
  so a branch push cannot spawn a competing standalone rebase run that gets
  cancelled when the unified manager starts its embedded rebase lane. Manual
  recovery also goes through **Lopu PR manager**. — Codex (AI), 2026-08-25
- **Lopu's default-branch listener can start every repository-manager lane**:
  the thin reusable-workflow caller now grants the maximum `security-events`
  permission required by its isolated CodeQL reader/writer jobs. GitHub no
  longer rejects `check_run`, comment, push, or scheduled Lopu runs before any
  job is created, while the model review job remains read-only and alert
  dispositions stay in the separately fenced writer. — Codex (AI), 2026-08-25
- **CodeQL promotion remains valid when release-listener work overlaps**: the
  main promotion now keeps one Electron release-listener contract block rather
  than combining two independently valid additions into duplicate JavaScript
  declarations. — Codex (AI), 2026-08-25
- **Commander launch and verification remain responsive when Launch Services stalls**:
  application launches now submit asynchronously instead of blocking the native UI
  thread, and the signed build verifier terminates only its own stuck launch helper
  after the installed Commander host is confirmed running. — Codex (AI), 2026-08-25
- **Build all branch listener can dispatch its control-plane worker**: the
  reusable workflow's push handoff requires `actions: write`; the main listener
  now grants that inherited permission instead of failing at workflow startup.
  — Codex (AI), 2026-08-24
- **PR #299 Messenger membership durability**: unordered batched member writes
  now treat duplicate-key failures as benign only when the Mongo driver reports
  no accompanying write-concern failure. The check covers the current driver's
  concern-only and result-level error shapes and fails closed when the result
  cannot be inspected. — Codex (AI), 2026-08-24

- **Signed-release MCP gate handles closed local connector pipes**: the JSONL
  transport now treats a child-process `EPIPE` as an unavailable connector and
  fails pending work closed, rather than allowing Node to throw an unhandled
  stream error during teardown. — Codex (AI), 2026-08-24

- **Signed-release native gate no longer relies on wall-clock scheduling**:
  the long-running lease-heartbeat test now waits for its three intended
  renewals before completing dispatch, then verifies renewal stops. This keeps
  the behavior under test intact while eliminating macOS runner timing flakes.
  — Codex (AI), 2026-08-24

- **Signed-release native checks now build across macOS SDK overlays**: printer
  identifiers and names are converted through the Core Foundation Get-rule
  bridge, rather than force-cast from one SDK-specific declaration. The
  release gate now works whether Core Printing imports these values as Swift,
  Core Foundation, or unmanaged Core Foundation strings. — Codex (AI),
  2026-08-24

- **Deployment peer discovery is bounded and gossip-based**: authenticated
  first-party deployments now maintain one relational, TTL-reaped peer lease
  per origin. `/api/v1/peers` streams cursor-paginated NDJSON instead of an
  all-peers array; a self-signed sync announces to production then probes a
  capped breadth-first peer set. HMAC binds method, path, timestamp, and raw
  body; each peer identity and streamed result has an Ed25519 public signature
  which is pinned to its origin. Anonymous, expired, tampered,
  non-first-party, key-rotated, and unbounded requests fail closed. — Codex
  (AI), 2026-08-24
  The production bootstrap advances its bounded traversal with a five-minute
  `CRON_SECRET`-protected Vercel schedule; other deployments can use the
  documented scheduler endpoint. — Codex (AI), 2026-08-24

- **Every API operation now advertises a compatibility contract**:
  `/api/v1/capabilities` is generated from the canonical API-doc registry and
  active runtime route map. It publishes a semantic `api.<endpoint-id>`
  contract for each documented operation plus discoverable `route.*` entries
  for every executable route. Desktop clients negotiate their required range
  before using a selected deployment,
  while older deployments retain the narrow devices-route fallback during the
  rollout. — Codex (AI), 2026-08-23

- **Desktop API endpoint compatibility is now explicit and fail-safe**: the
  packaged app validates both the selected deployment's computers route and
  its own bundled loopback proxy target on startup, endpoint changes, and a
  non-blocking Settings retry. A preview that is still deploying now stays
  visibly selected but is marked incompatible rather than looking like a
  production fallback; Thingtime desktop will not reconfigure or restart its
  managed node against that endpoint until both checks pass. — Codex (AI),
  2026-08-23

- **Per-computer device-drawer layout and browser navigation alignment**: each
  paired machine now remembers its own collapsed/expanded details sections and
  last chosen panel width locally, without storing device state or content. The
  browser nav now shares the drawer trigger's 52px/36px control grid, and the
  Commander search button remains available in ordinary web browsers as well
  as Electron. — Codex (AI), 2026-08-23

- **Paired-computer actions now default to Always allow**: the paired-account
  badge uses a soft green success treatment, and each account/computer drawer
  now offers a durable **Always allow / Ask every time / Deny** preference.
  Existing pairs read as Always allow without a migration. The server enforces
  the selected mode before creating a command, while pairing, capability,
  freshness, locked-session, and macOS privacy checks remain fail-closed in
  every mode. — Codex (AI), 2026-08-23

- **Device drawer drag now changes its visible width**: resize handling now uses
  one window-level pointer stream, preventing Chromium's compatibility
  `mousedown` from replacing the active pointer id. The desktop drawer width
  also explicitly outranks Chakra's inline `width: 100%`, so the rendered panel
  edge moves with the accessible splitter value. The same slim edge is now
  draggable on mobile instead of forcing a fixed full-width panel, with a
  mobile-safe 280px minimum; the oversized dotted grip has been removed while
  its generous invisible hit target remains. — Codex (AI), 2026-08-23
- **Storage-accounting migrations retain protected attachment fields**: the
  pending census and real whole-account backfill now read the complete stored
  attachment object envelope before calculating canonical bytes, preventing
  legitimate preview uploads from stopping migration with
  `InvalidAttachmentStorageEnvelopeError`. — Codex (AI), 2026-08-23

- **Interactive, resizable device details drawer**: the close control and panel
  surface are now explicit Electron `no-drag` regions, so the 44px X remains
  clickable even where the native title-bar drag band crosses the drawer.
  Desktop users now get an always-visible grip and a generous 24px hit area
  wholly inside the drawer's left edge, which can be dragged between bounded
  viewport-safe widths (or adjusted with arrow keys). Node, observed state,
  applications, connectors, screen, approvals, and command activity can each
  be collapsed independently. Mobile keeps the existing full-width drawer. —
  Codex (AI), 2026-08-22

- **Paired-node optimistic status, clickable device drawers, offline deep-link
  reloads, and launch restart**: background node checks now preserve the last
  paired badge and all known-good controls, adding only a tiny green activity
  indicator while each real action owns its own pending state. Chakra drawer
  portal stacking now keeps device and chat panels above their dimming overlay.
  Nitro bundles the React index shell as a server asset so Cmd+R on `/things`
  remains local and returns the app instead of a build-placeholder 503.
  Electron desktop settings default **Auto-start node on Thingtime launch** on;
  app launch revives only a previously approved managed LaunchAgent and never
  silently installs a never-enabled node. — Codex (AI), 2026-08-22

- **Desktop pairing response reconciliation and Thingtime Node identity**: the
  manually signed helper now stores its encrypted pairing vault in the
  traditional macOS login Keychain instead of requesting the provisioning-only
  Data Protection Keychain access group that failed with
  `errSecMissingEntitlement`. Local Keychain failures are definitive and
  actionable rather than being mislabeled as an unconfirmed server response.
  The signed node now retries an ambiguous prepare/complete response up to three
  times inside the original locally approved operation, replaying only the
  exact key-bound signed claim so a committed response loss does not surface as
  a false failure or require another confirmation. If every bounded attempt is
  still uncertain, `/things` immediately refreshes into the durable **Resume
  pairing** state with actionable copy. The embedded node helper now declares a
  distinct RGBA macOS app icon that makes the four Thingtime canopy/trunk
  squares smaller and more widely spaced, joined through pixel relays to a
  central pink/red mesh square. — Codex
  (AI), 2026-08-22

- **Electron now always renders its packaged Thingtime build**: API/deployment
  selection no longer replaces the desktop window with `thingtime.com` or a
  preview website. The bundled loopback UI remains authoritative and proxies
  only account/API traffic to the selected origin; that normalized API URL and
  label now survive relaunches, reinstalls, and build-profile ID changes. Local
  Vite and packaged Nitro use the same validated HTTPS/loopback fallback target,
  while an unavailable API can no longer prevent the offline interface from
  starting. — Codex (AI), 2026-08-22

- **Multi-account desktop pairing and native menu polish**: one Mac now retains
  up to 32 independently scoped Thingtime account credentials and runs an
  isolated command/live-sync loop for each, while an account can continue to
  pair any number of computers. Pair links remain single-use; endpoint drift is
  rejected with an actionable origin-specific error instead of a generic toast.
  Fresh installs default to the pink four-square menu-bar artwork, the full
  wordmark is a tightly cropped 86x16 raster (eliminating SVG join seams), and
  the native menu consistently says Thingtime with separate Restart and real
  Quit commands. The Electron titlebar now restores drawer/history controls on
  first paint and places notifications immediately after the account control.
  — Codex (AI), 2026-08-22

- **Electron titlebar, notification, and drawer interaction boundaries**: the
  draggable region now stops at the 52px desktop titlebar instead of extending
  through the inactive Commander over Lopu notifications. Notification text is
  selectable and its close control has a 28px target; Electron places Back and
  Forward between the drawer and home controls and moves the account to the end
  of the left icon row, followed by notifications. Hovered/pinned drawers remain below those controls, use
  an even 10px hover-surface gutter, and no longer add excess top menu padding.
  — Codex (AI), 2026-08-22

- **Desktop node endpoint, permissions, relaunch, and identity follow-up**:
  Electron now stores a local list of named API origins, seeds the build's PR
  preview, probes `/api/v1/devices` before switching, and moves the renderer,
  LaunchAgent, Keychain, and journals to the same deployment scope. Explicit
  native permission requests refresh TCC preflight, the KeepAlive helper
  suppresses duplicate LaunchServices relaunches, and pairing confirmations
  allow normal human response time. The menu bar is an image-only selectable
  Thingtime tree/wordmark (including pink and private custom artwork), while
  the Electron bundle uses adaptive light/dark Icon Composer artwork. — Codex
  (AI), 2026-08-21

- **Third-party connections: a viral external post could grow without bound,
  and leaked who else was reading it** (PR #295). A synced `external-post`
  carried its source membership as an embedded root `sourceIds` array plus, for
  personal-timeline providers, one `tt:extacct/<accountId>` ACL entry per
  sourcing account. Because personal providers give each user their own
  external account, "per source" meant *per user*: a post that surfaced in
  10k home timelines accumulated 10k array elements and 10k ACL entries on one
  document — monotonic growth toward Mongo's 16 MB cap on exactly the hottest
  documents, a whole-document rewrite on every sync, and a privacy leak, since
  `toPublicPosts` projects `acl` verbatim, so every reader received the
  external-account ids of everyone else who sourced the post. Membership is now
  relational per FUNDAMENTALS §3: one `external-post-source` thing per (post,
  sourcing account), a canonical root-`targetId` child of the post,
  `uniqueKeys`-deduped, with the post's publish time denormalized onto the row
  so the connections feed pages membership directly on the existing
  `(thingtime, parentId, createdAt, shareId)` index (the sourcing account is
  the row's root `parentId` — the Things index budget is at its ceiling, so
  connections adds no index of its own). The post's own
  ACL is now a CONSTANT — `tt:all` for public providers, `tt:extsourced` for
  personal ones — resolved live against the reader's links, so it names no
  account, discloses nothing, and never grows. Unlinking still revokes
  instantly (links, not materialized grants, are the authorization truth), and
  retiring an account's last link now drains its membership rows instead of
  leaving dead index entries. Legacy rows keep resolving through the
  compatibility path; the admin `relational-external-post-sources` migration
  converts them (drilled end-to-end: 20/20, including that a legacy post stays
  visible to its member both before and after, and that a re-run is a no-op).
  `verify:connections` is now 94/94. — Claude (AI), 2026-08-21

- **Media layout selections now reach the Things API**: the shared client API
  transport preserves `mediaLayout` for post creation and rich comments, so a
  Rows/Grid preview no longer silently reopens as Auto after save. — Codex
  (AI), 2026-08-21

- **Develop staging domain kept on the protected branch during PR previews**:
  `dev.thingtime.com` remains bound exclusively to the literal `develop` Git
  branch (`gitBranch: develop`, with no custom-environment binding). The
  `develop` Vercel Custom Environment is reserved for isolated PR deployments
  and owns no stable domain, so a controller-created preview cannot advance the
  signed-in staging origin. — Codex (AI), 2026-08-21

- **Stable develop alias advances only to an exact native develop build**: the
  protected controller fences the current GitHub `develop` SHA, Vercel project,
  repository, custom environment, native non-PR Git source, READY state, and
  post-assignment domain binding before moving `dev.thingtime.com`. Merged PRs
  wait boundedly for their build, while scheduled reconciliation provides an
  idempotent recovery path. — Codex (AI), 2026-08-21

- **PR #321 legacy detected-type backfill preserves media annotations**:
  re-detecting a pre-#319 opaque attachment now changes only its server-owned
  type fields and retains #312's owner-authored title/description exactly;
  malformed annotation metadata fails closed instead of being erased. — Codex
  (AI), 2026-08-21
- **PR #312 media integration hardening**: attachment annotation now preserves
  server-owned magic-byte `detectedContentType`, Auto layout removes the
  optional `mediaLayout` key, and media-card permalinks consistently use
  `/media/:id`. Internal repost/quote controls stay hidden on media Things
  until attachment-target shares have a non-empty renderer. Gallery layout
  numbers and span keys are now strict rather than coercible/prototype-shaped,
  annotation accepts only its documented request fields, and media cards label
  their audience as inherited instead of incorrectly falling back to Public.
  — Codex (AI), 2026-08-21
- **Build-all push handoff permission boundary**: the thin product-branch
  listener now grants `actions: write`, allowing the protected reusable
  workflow's push-only handoff to dispatch its supported-event worker instead
  of being rejected by GitHub before any job starts. The caller contract pins
  the required grant. — Codex (AI), 2026-08-21
- **Desktop mesh node and connector stay alive independently of Electron**:
  LaunchAgent generation now emits valid property-list `<key>` fields and
  registration no longer performs an unconditional immediate kickstart. The
  connector reads its long-lived pipe incrementally through `AsyncBytes`, with
  a generation guard preventing stale canceled readers from tearing down a
  replacement process; pending approvals also survive reload through only
  their privacy-safe opaque/redacted projection. The final installed-app proof
  replaced the old managed node once, kept the launchd node and connector alive
  for more than two minutes and after Electron Cmd+Q, and reported one launchd
  run with no exit. — Codex (AI), 2026-08-19
- **CSP blocked attachment uploads on header-serving deployments**: the
  application Content-Security-Policy's `connect-src` never allowed the
  private S3 bucket origin, so on any surface that serves the CSP header
  (`pr-*.previews.dev.thingtime.com`, `dev.thingtime.com`, staging — and
  production once the policy ships) the composer's direct-to-S3 part PUT was
  killed by the browser and every upload failed with "The file could not
  reach storage. Check your connection and retry." (`*.vercel.app` previews
  carry no CSP header, which is why uploads kept working there.) `csp.mjs`
  now derives the exact bucket origin from
  `THINGTIME_PRIVATE_S3_BUCKET`/`_REGION` at build time, with a regional
  `*.s3.<region>.amazonaws.com` wildcard fallback when the env is absent.
  Verified via S3 preflight (bucket CORS already allowed the preview origins
  — only the page policy blocked the connection). — Claude (AI), 2026-08-19
- **Cross-tab persisted Thingtime state (PR #92)**: same-origin tabs now share
  each successfully applied path-level write through one
  `BroadcastChannel('thingtime')`, reusing the active safe Thingtime codec and
  existing mutation queue. Remote writes skip the local undo timeline and
  cannot echo; root `timemachine` metadata stays tab-local while ordinary paths
  restored by undo/redo still converge. The debounced latest-revision
  LocalForage autosave remains the only persistence path. This prevents a stale
  open tab's next full-tree save from silently reverting newer drawer,
  Commander, Content, or preference changes made elsewhere. See the
  [PR #92 implementation note](../PRs/92-claude-cross-tab-thingtime-sync-s4--cross-tab-sync-for-persisted-thingtime-state.md).
  — Claude (AI), 2026-08-20
- **Cross-tab sync excludes view chrome (PR #92 review)**: writes that describe
  what is open and focused in the current viewport — `settings.drawer.open` and
  `settings.commander.<id>.commanderActive` — now pass `{ tabLocal: true }` to
  `setThingtime`, which suppresses only the broadcast. Because `commanderId` is
  a literal shared by every tab, broadcasting them let one tab toggle another's
  palette and drawer; closing the palette in one tab ran the peer's toggle
  effect, which clears its input under the default `clearCommanderOnToggle`,
  destroying a query being typed there. All of it is still persisted, so a
  reload restores it as before, and drawer width/direction/ordering and the
  Commander's own preferences keep syncing. — Lopu (AI), 2026-08-30
- **Cross-tab sync also excludes the drawer's selected section (PR #92 review)**:
  `settings.drawer.selectedItem` now passes `{ tabLocal: true }` too. It is not a
  preference — `DrawerContent` writes it from the current tab's `pathname`, so
  two tabs on two routes hold two legitimately correct selections. Broadcasting
  it swapped a peer's drawer to a section that peer was not on, and nothing there
  restored it: the pathname-sync effect re-runs only on
  `pathname`/`open`/`variant`/`loading` — none of which a remote write touches —
  and returns early while that peer's drawer is closed. Still persisted, so each
  tab's reload restores the section it last chose. The call-site guard test now
  covers `open` and `selectedItem` together. — Lopu (AI), 2026-08-30
- **Cross-tab sync excludes the editor's open-config handoff (PR #92 review)**:
  both `settings.editor.openConfig` writes — the drawer's set and `EditorSplit`'s
  consuming clear — now pass `{ tabLocal: true }`. An earlier note called this key
  harmless because it is only read on mount; that was wrong. `openedConfigRef` is
  a per-mount latch and the effect re-runs on the value, so a tab already on
  `/editor` that had not yet consumed an intent would apply a *remote* config over
  its own open windows. The key is a handoff to the writing tab's next navigation
  (when the editor is already mounted the drawer uses the tab-local events bus
  instead). Clearing had to be suppressed too, or consuming one tab's intent would
  erase an intent another tab had not navigated to yet. — Lopu (AI), 2026-08-30
- **Cross-tab sync excludes the DevKit form prefills (PR #92 review)**: both
  `devKit.registerPrefill` and `devKit.loginPrefill` now pass `{ tabLocal: true }`.
  A prefill fills the form in front of *that* DevKit, and `root.tsx` renders
  DevKit for every session (not dev-only). `Login`/`Register` consume it from an
  effect keyed on `_ts` — a fresh `Date.now()` per click, so it always re-fires —
  meaning one click replaced the username/email/password a peer tab had typed
  into its own form and called `setPasswordVisible(true)` there. Still persisted,
  so the same DevKit still prefills after a reload. — Lopu (AI), 2026-08-30
- **A broadcast failure can no longer discard a local write (PR #92 review)**:
  `flushSetThingtimeQueue` published inside the callback whose return value *is*
  the new state, and `drainThingtimeMutationQueue` drops any update whose apply
  throws — so a throw on the publish path would have silently rolled back a write
  that had already applied. The channel catches internally today, so this was not
  a live defect; the publish is now contained in its own `try` so that stays true
  independently of the transport. Sync is best-effort, the local write is not.
  — Lopu (AI), 2026-08-30
- **The composer's spent-draft clear is tab-local too (PR #92 review)**: the
  post-submit `setThingtime('tmp.<draftSessionId>', {})` was the one half of the
  `tmp` branch still on the wire — its sibling seed had already been made
  `tabLocal`. `draftSessionId` is minted per mount, so the key names the writing
  tab's own composer session and no peer owns one: it could not destroy a peer
  draft, but it did land a foreign `s<hex>` branch in every other tab, which that
  tab then persisted in its next full-tree autosave and displayed under `tt.tmp`
  in the tree editor until its own next composer mount pruned it. Local clear and
  persistence are unchanged; only the broadcast is suppressed. The composer guard
  test now asserts the seed and the clear together so the pair cannot drift again.
  — Lopu (AI), 2026-08-30
- **iOS build 14 TestFlight delivery**: rebuilt the production native shell
  with the drawer and media-capture fixes, verified the signed IPA metadata and
  privacy descriptions, and published build 14 for internal TestFlight testing.
  — Codex (AI), 2026-08-18

### Performance

- **PR #299 performance audit — findings, notes and fixes**: full ten-dimension
  audit of the codebase with every finding adversarially verified against the
  real source (74 raw → 63 confirmed, 11 refuted); see
  `PRs/299-claude-thingtime-performance-optimization-55ea95-performance-audit-findings-notes-and-fixes.md`
  for the complete record. Landed this round: route-level code splitting plus
  removal of the never-rendered FontAwesome solid set, taking the entry chunk
  from 1,165 KB to 168 KB gzipped (−86%); `resolveSessionUser` now resolves
  session, user and subscription concurrently, turning three sequential Mongo
  round trips into one on every authenticated request; `useRecentReactions`
  shares a single fetch across all consumers (8 → 1 identical requests per page,
  ~40 → 1 on a 20-post feed); chat-member writes batch into one `insertMany`
  (50 → 1 round trips per add); `toPublicPosts` overlaps attachment and profile
  resolution; and the notifications bell no longer polls hidden tabs.
  — Claude (AI), 2026-08-18
- **PR #299 performance audit, round two**: content-hashed `/assets/` now ship
  `immutable` caching (index.html's ~80 eagerly-referenced chunks stopped costing
  a conditional GET per repeat visit, restoring the zero-network disk-cache
  path); the comment permalink's ancestor ACL checks share one batched lookup
  (was n + n(n-1)/2 sequential round trips at nesting depth n); search result
  pages use the same batched walk; a partial index backs the unread-notification
  badge so the count no longer fetches every notification a user ever received;
  `buildSummaryContext` resolves in 3 dependency stages instead of 6 serial ones;
  the messenger access gate resolves chat and membership together; and the
  `/api/docs` render cache is LRU-bounded (it was keyed by the caller-controlled
  Host header). — Claude (AI), 2026-08-18
- **PR #299 performance audit, round three**: `resolveRelated`'s child reads are
  projected (dropping each comment's `extended` sidecar, up to 512KB per doc)
  and the reply aggregate projects before `$group`, removing a 100MB
  `$group`-cap failure mode on large threads; a `{kind, createdAt, shareId}`
  index gives the dual-era post match a sortable v1 branch, so the feed stops
  fetching every visible post and sorting in memory; a sparse `shareOfId` index
  turns the live share-count aggregation from a full collection scan into an
  indexed lookup on every feed page, post read and reaction toggle; chat member
  existence checks batch into two queries; and the feed's post row is memoized
  so `PostCard`'s `React.memo` actually hits. — Claude (AI), 2026-08-18
- **PR #299 independent review**: every push was re-reviewed by a second
  session (verification record in the PR note's "Review record" section);
  no invalid changes found. One hardening landed from review:
  `insertChatMembers` rethrows bulk write-concern failures instead of
  swallowing them with the benign duplicate-key races, matching the old
  per-id `insertOne` semantics. The `readAt: null` partial-index spec was
  confirmed against the production cluster's MongoDB 8.0.1.
  — Claude (AI), 2026-08-18
- **PR #299 follow-up review**: `resolveRelated`'s narrow child projection now
  retains `crystal.mediaLayout`, so rich comments keep their selected Rows/Grid
  layout across feed, profile, and permalink reloads instead of silently
  falling back to masonry. A focused projection-contract regression test covers
  every direct-comment and eagerly shipped reply-level use of that field.
  — Codex (AI), 2026-08-24

### Added

- **Open Graph / Twitter cards for shared links**: the Nitro page catch-all
  (`server/routes/[...].ts`) now injects per-request social meta into the SPA
  shell's new `tt-social-meta` head block (`remix/index.html`), built by
  `app/api/utils/meta/socialMeta.ts` — `/post/:id` gets author + text/poll
  tags with the first image attachment (public `tt:all` posts only; private or
  missing posts fail closed to the generic site block), `/profile/:username`
  gets displayName/bio/avatar tags, and every other page gets site defaults
  with request-derived absolute URLs. Deployment wiring:
  `scripts/patch-vercel-output.mjs` routes the two permalink patterns to the
  Nitro `__server` function (everything else stays on the static shell),
  `scripts/verify-vercel-output.mjs` asserts that routing, and
  `nitro.config.ts` gained an explicit `assets:shell` server-assets mount
  because nitro 3's default `assets:server` mount no longer resolves to
  `server/assets`. Note: the shell handler always answers 200 — h3 2.x treats
  a 404 middleware Response as "unhandled" and would fall through to the raw
  source template. Verification recipe lives in `TESTING.md` ("Social meta /
  link unfurls"). — Claude (AI), 2026-08-19

- **Login with Thingtime anywhere (federated hints + SSO handoff + FedCM).**
  Three layers, all powered by the browser's own sessions — never a central
  session store. (1) _Federated hint resolution_: `/api/v1/auth/account-hints`
  now reports foreign-database origins as `unresolved`, and the client fans
  out to each origin's new `/account-hints/resolve` (CORS restricted to the
  Thingtime family, credentialed, read-only) so every environment vouches
  only for its own sessions. (2) _Cross-origin session handoff_: a signed-in
  surface mints a 2-minute, aud-bound, single-use code
  (`POST /api/v1/auth/sso-handoff`) that a Thingtime deployment OUTSIDE the
  cookie family (immutable `*.vercel.app` previews) redeems at its own
  `POST /api/v1/auth/sso-session` for a first-class session — replay revokes
  the session (theft signal), different-environment redemption fails closed;
  the `/authorize?self=1` popup ("Continue to <host>?") and a
  "Sign in with Thingtime 🌈" card on foreign origins drive it. (3) _FedCM
  identity provider_: `/.well-known/web-identity` + config/accounts/
  client-metadata/assertion endpoints let Chromium render its native
  "Continue as…" sheet on any domain from the switcher roster
  (`Sec-Fetch-Dest: webidentity` enforced, roster ownership re-checked,
  assertion mints handoff codes for Thingtime-self or baseline app tokens for
  registered clients). E2E: `remix/scripts/verify-federated-login.mjs` — 31
  checks against two stacks on separate mongods, including the full
  FedCM→assertion→session loop. — Claude (AI), 2026-08-19

- **Passkeys (WebAuthn) + cross-deployment auto-login.** Full passkey support:
  password-confirmed registration (`POST /api/v1/auth/passkeys/register-options`
  → `/register`), usernameless discoverable login (`/login-options` → `/login`,
  bypasses email-OTP by design, sessions carry `meta.method: "passkey"`), and a
  Settings → Security manager (nicknames, descriptions, provider names derived
  from authenticator AAGUIDs, created/last-used dates, linked apps, revoke +
  delete, both password-confirmed). rpID is `thingtime.com` for every
  `*.thingtime.com` deployment so one passkey works on production, dev, and
  previews; conditional-UI autofill (`autocomplete="username webauthn"` +
  `mediation: conditional`) surfaces the native iCloud Keychain / 1Password
  popups on the login form. Credentials are protected `passkey` things (secure
  blob + uniqueKeys, HOME collection — a `tt_mongo` override can never capture
  or plant credentials); usage records are `passkey-app-link` child things.
  Auto-login: every sign-in writes a `{rosterId, origin}` pointer into the
  `Domain=.thingtime.com` `tt_hints` cookie; `GET /api/v1/auth/account-hints`
  resolves pointers live (same roster/session chokepoints as the switcher) so
  signed-out visitors get a "Continue as…" popup listing accounts with live
  sessions on other deployments — picking one still requires that account's
  password or passkey. E2E-verified by `remix/scripts/verify-passkeys.mjs`, a
  software WebAuthn authenticator (P-256 + CBOR) driving the real API (44
  checks). — Claude (AI), 2026-08-19

- **Admin AI-moderation settings + free omni text moderation (2026-08-19,
  Claude (AI))**: `/admin` → Moderation gains an "AI moderation settings"
  card choosing the provider per surface — media uploads (default / tiered /
  free openai-only / claude / off) and post/comment text (default / free
  openai / off) — stored under `Thingtime.ModerationSettings` and overriding
  the env default. New text pipeline: post/comment/share `crystal.text` is
  screened by the free omni endpoint on create and on edit; block-worthy
  categories quarantine the thing (hidden from feeds/threads/search via
  `canView` + thread loading), other flags queue an advisory `moderationFlag`
  with a bounded excerpt; admin review (clear / nsfw / block) covers text rows
  and its stamps are final for the pipeline. A new hourly cron
  (`GET /api/v1/moderation/sweep`, `CRON_SECRET` bearer, vercel.json minute 29) retries text moderation lost to mid-flight process deaths or provider
  outages and drains off-era backlog for free, plus the standard attachment
  sweep; the admin sweep button runs both batches and the tab shows the text
  backlog count. Post creation adds a hybrid sync gate: the free omni screen
  races `TT_TEXT_SCREEN_BUDGET_MS` (default 600ms, `0` disables) before the
  insert so flagged posts are born stamped (blocked content never renders,
  even briefly), while timeouts/outages produce owner-private pending posts
  for the async pipeline — moderation can never break posting; a per-instance circuit breaker
  (3 failures → open, 60s cooldown) skips the omni call during confirmed
  outages. Fail-closed (owner decision 2026-08-19): when no sync verdict is
  obtainable while the surface is on, posts are born PENDING — owner-private
  until the async queue / hourly cron screens and releases them (creation
  notifications fire at release); `TT_TEXT_SCREEN_BUDGET_MS=0` becomes
  async-release mode, and the off sweep releases stranded pending docs. Screening now covers ALL omni-judgeable post content in one
  combined free request: prose + listing text + tags + legacy external image
  URLs (`crystal.images`, cap 8), closing the unmoderated URL-photos gap.
- **`all` branch AI build doctor**: the Build all branch workflow now runs the
  union build after every input-changed rebuild and, when textually-clean
  merges collide semantically (duplicate helpers declared by two PRs), repairs
  the branch with up to three guarded, edit-files-only Claude rounds — the
  conflict resolver's action pin, model waterfall, and credential-scan
  posture — committing replayable fixups on `all` itself and re-verifying the
  build mechanically. Live-fired locally against the real 64-PR union: four
  collision layers healed to a green build, and the fixups replayed cleanly
  onto the next rebuild. — Claude (AI), 2026-08-19
- **`all` wildcard branch automation**: new **Build all branch** control-plane
  workflow — thin listener `.github/workflows/all-branch.yml` on product
  branches, implementation plus `build-all-branch.mjs` builder on the
  protected `github-actions` branch — that deterministically rebuilds the
  generated `all` branch: `develop` + `main` + every open non-fork PR (stacked
  branch → branch PRs included, `no-all` label opts out) merged newest-wins
  with theirs-biased auto-resolution, force-pushed only when the resulting
  tree actually changes, with an `ALL_BRANCH.md` manifest on the branch
  recording every merge and skip. See README “Branch automation: the `all`
  wildcard branch”. — Claude (AI), 2026-08-18
- **Free omni-moderation first-pass gate (2026-08-19, Claude (AI))**: the
  moderation pipeline gains a tiered `openai+claude` provider — OpenAI's free
  `omni-moderation-latest` endpoint screens every image first; clean images
  stamp `clear` at $0 and only flagged/borderline images escalate to the paid
  Claude vision call (fail-safes: omni outage → straight to Claude; Claude
  outage → omni-flagged images stamp `nsfw`/blur instead of pending). New env:
  `OPENAI_API_KEY` reused for the screen, optional
  `TT_MODERATION_ESCALATION_SCORE` (default 0.2);
  `THINGTIME_MODERATION_PROVIDER` accepts `openai+claude` (alias `tiered`) and
  standalone `openai`, and the unset default picks the tiered pipeline when
  both API keys are present. Cost basis: `docs/ai-api-cost-analysis.md`
  (PR #308 note has details).

- **Connections: real SSO account linking + virtual YouTube subscriptions.**
  OAuth begin/callback endpoints (state = short-lived signed JWT bound to the
  starting session; token responses sealed in the external-account secure
  BinData blob, refreshed near expiry) with config-gated SSO providers:
  Facebook (`FACEBOOK_APP_ID/SECRET`), Instagram (`INSTAGRAM_APP_ID/SECRET`),
  TikTok (`TIKTOK_CLIENT_KEY/SECRET`), and YouTube account via Google
  (`GOOGLE_CLIENT_ID/SECRET` — syncs your real subscriptions). Plus the
  Thingtime-managed **virtual YouTube subscription list** (ytsubber-style):
  per-user multi-channel list with add/remove + channel name search
  (`YOUTUBE_API_KEY`/`GOOGLE_API_KEY`; ids/URLs/@handles keyless via RSS),
  merged uploads feed. External posts now carry a root `sourceIds` array (one
  video through many sources stays ONE post with unified comments) and the
  feed deepens on scroll (`deepen=1`, per-account depth cap). Redirect origin
  pin: `CONNECTIONS_OAUTH_REDIRECT_BASE`. `verify:connections` now 64 checks.
  — Claude (AI), 2026-08-18

- **Third-party app connections** (`/connections`, `/connections/feed`, API
  family `/api/v1/connections/*`): link external accounts (Reddit, YouTube,
  Mastodon, Bluesky, Lemmy, Hacker News, GitHub, generic RSS/Atom, and a
  deterministic demo personal-algorithm provider) to a Thingtime account —
  one external account is linkable from MULTIPLE Thingtime accounts
  (deterministic shared `external-account` things). Feeds sync idempotently
  into `external-post` things (reserved `ext-` shareId namespace, CI-style
  not-older upserts, per-account cooldown), so native Thingtime comments and
  reactions attach by `targetId` and `/post/:id` permalinks resolve with the
  third-party author. AI feed filters ("warn for sad news" → veil + Show
  button, or hide) classify feeds server-side via the shared Lopu provider
  waterfall (`generateAiCompletion` in `musing.ts`) with cached per-revision
  verdicts and a deterministic keyword fallback when no AI key is set.
  E2E: `pnpm --dir remix run verify:connections` (45 checks; +2 live with
  `TT_VERIFY_LIVE=1`). — Claude (AI), 2026-08-17

### Security

- **Crystal namespace reopened after structural uniqueness migration**: once
  phase 1 has replaced every relationship crystal-path unique index and the
  relationship `uniqueKeys` backfill has converged, free-form data may again
  use `followKey`, `friendKey`, `memberKey`, `dmKey`, `inviteCode`,
  `emojiKey`, and `voteKey`. Those values enter no platform unique index;
  system dedupe remains exclusively in protected server-owned `uniqueKeys`.
  — Codex (AI), 2026-08-21

- **Relationship uniqueness is structural across all reserved key families**:
  follow, friend, member, DM, invite, emoji, and vote dedupe now rides the
  protected root `uniqueKeys` namespace. Boot-time index convergence replaces
  every kind-blind crystal-path unique index with a non-unique lookup, and the
  idempotent backfill stamps legacy relationship docs while only reporting
  suspicious free-form data. The vote family is migrated as security
  substrate without shipping the deferred polls product; boot convergence also
  removes the superseded `crystal.follow` marker index that no current writer
  uses. — Codex (AI), 2026-08-21

- **Moderation reconciliation and pending-media quarantine**: replayed the
  NSFW/TOS pipeline onto the singular public/private/all upload-permission
  model with no legacy one-boolean gate dependency. Attachment completion now
  atomically records `pending`; pending and blocked media are absent from
  public projections/content routes while owner/admin evidence access and
  bounded sweep recovery remain available. Generic Things writes cannot forge
  root moderation state or moderation-flag control Things, and deterministic
  flag-id collisions leave ordinary user Things untouched for operator
  review. — Codex (AI), 2026-08-21

- **Relationship uniqueness is structural across all reserved key families**:
  follow, friend, member, DM, invite, emoji, and vote dedupe now rides the
  protected root `uniqueKeys` namespace. Boot-time index convergence replaces
  every kind-blind crystal-path unique index with a non-unique lookup, and the
  idempotent backfill stamps legacy relationship docs while only reporting
  suspicious free-form data. The vote family is migrated as security
  substrate without shipping the deferred polls product; boot convergence also
  removes the superseded `crystal.follow` marker index that no current writer
  uses. — Codex (AI), 2026-08-21

- **Canonical scoped-upload UX reconciliation**: every attachment picker now
  reads the existing public/private approval booleans directly and shows a
  purpose-specific approval card when its scope is withheld. The obsolete
  one-boolean upload alias is not retained. Revoking a scope disables new file
  starts without hiding finish, retry, or cleanup controls for a draft already
  in progress. — Codex (AI), 2026-08-21

- **Upload approval now has public / private / all scopes**: the
  signup-permissions gate is split into two independent tri-state flags —
  `meta.publicUploads` (post/comment/custom-emoji attachments) and the new
  `meta.privateUploads` (message attachments + own profile media) — both
  stamped `false` at registration and both privileged meta keys. The upload
  start gate is purpose-aware (`403 public_uploads_not_approved` /
  `private_uploads_not_approved`), `POST /api/v1/admin/users/public-uploads`
  accepts `scope: 'public' | 'private' | 'all'` (default `public`, wire-
  compatible), and the /admin Users tab's control becomes an Approve menu with
  per-scope and enable/withhold-all actions plus per-scope pending flags.
  Grandfathering and the admin bypass are unchanged. — Claude (AI), 2026-08-18

- **New signups no longer receive public upload permissions**: accounts created
  from this change forward start with `meta.publicUploads: false`, and verifying
  the email address no longer grants uploads. `POST /api/v1/attachments/uploads`
  fails closed with `403 public_uploads_not_approved` until an administrator
  enables the account, so no upload is reserved and no MPU is opened. Once a new
  account verifies its email, an `admin.new_user` notification carrying the
  account details goes to `THINGTIME_ADMIN_NOTIFICATION_EMAIL` (default
  `admin@thingtime.com`), and the **/admin → Users** tab gained an Uploads
  column, a pending-approval banner, and a per-user Enable/Withhold toggle
  backed by `POST /api/v1/admin/users/public-uploads`. The flag is tri-state:
  accounts predating the change have no flag and keep uploading, so no data
  migration is required, and administrators bypass the gate entirely.
  — Claude (AI), 2026-08-18

### Added

- **NSFW/TOS media moderation pipeline**: uploaded images are analyzed
  asynchronously after `complete` (provider-pluggable: Claude API vision via
  `THINGTIME_MODERATION_PROVIDER=claude`, deterministic `test` provider, or
  `off`), stamping a protected `moderation` root field on the attachment
  thing. NSFW media renders behind a heavy blur + red wash with a centered
  NSFW badge and "Show Anyway" reveal; TOS/illegal verdicts quarantine the
  media (dropped from public payloads, content route 404s for non-admins)
  and log a `moderationFlag` thing. New `/admin` → Moderation tab reviews
  flags (Clear/NSFW/Block overrides, audit-stamped) and runs a bounded
  analysis sweep via `GET/POST /api/v1/admin/moderation`. See the
  [PR #308 implementation notes](../PRs/308-claude-nsfw-tos-media-moderation--nsfw-tos-media-moderation-pipeline.md).
  — Claude (AI), 2026-08-18

- **Components library (/components) + 2800-component catalog**: new
  first-class `component` thing kind (arg-templated render trees drawn through
  the sanitising allowlist renderers), a /components browse page with a live
  args tester, a hidden per-card Schema expander, and "Save version" (stores
  the tester snapshot as a user-owned component thing). The platform catalog —
  2800 components styled after Ant Design, Bootstrap, MUI, shadcn/ui,
  Untitled UI, daisyUI, React Flow, and the Thingtime house style — lives in
  its own public repo
  [lopugit/thingtime-components](https://github.com/lopugit/thingtime-components)
  as a `components-db/` folder database (deterministic generator under
  `scripts/components-db/`) and seeds into the dev DB as system things via the
  admin `POST /api/v1/admin/components/seed` endpoint (idempotent,
  self-healing, `component-` shareId prefix reserved). Drawer: Schemas moved
  out of Search into its own top-level item, Components added beside it.
  Verification: `remix/scripts/verify-components.mjs` (30 checks) + the new
  Components checklist in `TESTING.md`. Follow-up in the same PR: component
  families — the library renditions of one functional component share a
  crystal `familyKey` and collapse into ONE card with a designs
  click-through (server `group=family` aggregation + `family=` roster
  fetch, client-side collapse for text search), and every family gets its
  own deep-linked page at `/components/<key>` with a `/docs` twin the
  cards' Docs buttons open. The catalog kept growing meanwhile
  (tranche 2: 70 archetypes / 350 families / 2800 components seeded, every
  one tagged "Made by Fable 5 Ultracode" and surfaced as tag chips on cards
  and detail pages). — Claude (AI), 2026-08-17

### Fixed

- **PR #99 final security reconciliation**: the current Thingtime serializer
  now treats persisted state strictly as data—functions are omitted on write,
  every legacy function tag is removed without compilation, code-defined
  defaults refill runtime behavior, and graph-aware repair preserves circular
  aliases. Explicit Date tags and data-first legacy handling stop repeated
  hydration from changing ordinary text. The strict app CSP now loads preview
  freshness from external `/tt-preview-freshness.js`, while active Commander
  assignments parse data literals without `eval`. Registration preserves the
  existing shared limiter (10 per 15 minutes) and adds only the shared 16 KiB
  streaming body cap. — Codex (AI), 2026-08-18
- **Posts, Messenger, and persistent device mirrors share the exact account
  quota**: every user-owned Messenger row—including chats, messages,
  communities, memberships, follows, and imported AI history—now carries the
  canonical content-byte stamp and changes the subscription ledger in the same
  Mongo transaction as its write. Persistent protected device mirror rows use
  the same accounted-Thing admission path. Attachments remain separately
  metered by their protected object-backed Things, while transient command and
  event delivery is count/byte bounded and TTL-expiring. Storage accounting v2
  forces the idempotent whole-account backfill to recount legacy posts and
  Messenger content; identical AI re-imports add zero bytes, and quota failures
  roll back related container/membership, send, delete, invite, and section
  mutations rather than leaving partial or unmetered rows. See the
  [PR #68 implementation notes](../PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md).
  — Codex (AI), 2026-08-19
- **Native iOS drawer and media capture**: the iOS WebView now uses the same
  fixed drawer trigger as mobile web, so opening the drawer keeps its close
  control inside the panel instead of translating it with the top nav. The
  generated app Info.plist now declares camera, microphone, and photo-library
  purpose strings so WebKit's Take Photo or Video flow requests permission
  instead of terminating the app. — Codex (AI), 2026-08-17
- **Develop preview exact-SHA rebuilds**: repository-root Vercel ignore logic
  now lets the controller build an already-previewed commit in the isolated
  `develop` Custom Environment instead of canceling it as a duplicate, while
  the thin `github-actions` control plane remains excluded before every other
  rule. — Codex (AI), 2026-08-17
- **Manual develop-preview recovery reaches its controller**: the thin `main`
  listener now converts `workflow_dispatch`'s string PR number to the numeric
  input required by the protected reusable workflow. Manual recovery no longer
  fails before GitHub can create a controller job, and the caller contract now
  locks that typed boundary. — Codex (AI), 2026-08-17
- **Vercel status in custom environments**: deployment status now checks
  Vercel's system environment and custom target independently, so the
  Preview-backed `develop` target keeps `/api/v1/vercel/status`, `/status`, and
  the footer status enabled without a dashboard override. The API and root-data
  paths now share one tested feature gate. — Codex (AI), 2026-08-17
- **Accurate attachment quota recovery**: upload preparation now preserves
  bounded storage failure codes through the API and distinguishes a full
  account tier from missing environment configuration, temporary private
  storage outages, and storage-accounting reconciliation. Every shared media
  picker uses the current account allowance as a safe fallback and tells users
  to delete stored media or upgrade their tier instead of incorrectly claiming
  that uploads are unavailable in the environment. File-row errors now span
  the available width on narrow screens instead of being squeezed between the
  preview and action controls. Unexpected server, ledger, proxy, and provider
  detail remains hidden. See the
  [PR #237 implementation notes](../PRs/237-codex-conversation-media-attachments--add-media-attachments-across-conversations.md).
  — Codex (AI), 2026-08-11

### Added

- **Thingtime desktop mesh nodes and live AI sessions**: a signed, persistent
  macOS node now pairs to a user account, mirrors bounded device/app/permission
  state into protected `/things` device views, leases an exact allowlist of
  idempotent commands, and keeps remote mutations behind lock, capability, and
  approval gates. Messenger distinguishes imported history from live sessions:
  the native Codex app-server connector lists/reads/creates chats, queues or
  steers messages, interrupts turns, forwards safe visible deltas, and brokers
  approvals; semantic Accessibility connectors for ChatGPT and Claude expose
  only already-visible user/assistant chat content and require one-time approval
  for mutation. Completed visible messages become quota-accounted relational
  Messenger rows while transient stream/control events expire separately.
  Electron embeds the same-team signed node and bounded runtime; local paths,
  credentials, cookies, hidden reasoning, and tool arguments/results never
  enter Thingtime. A gated view-only ScreenCaptureKit primitive is included,
  but the UI remains explicitly unavailable until a real peer media transport
  is installed. The current delivery checkpoint proves the byte-identical local
  Apple Development package/install and that its launchd node plus connector
  survive Electron Cmd+Q; authenticated pairing and TCC-protected real-operation
  acceptance remain open. The stale protected workflow still requires its
  Developer ID/notarization patch before production. See the
  [PR #68 implementation notes](../PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md).
  — Codex (AI), 2026-08-19
- **Native iOS per-branch deployment history**: the Vercel deployments API now
  preserves its existing latest-per-branch response while optionally returning
  a bounded newest-first history for each branch. The native Web destination
  drawer presents that history as a second disclosure level, marks the most
  recent ready deployment as `Last successful` when a newer build is queued,
  and keeps every specific deployment URL directly selectable. Signed iOS
  build 15 targets the matching branch preview and is available to internal
  TestFlight testers. — Codex (AI), 2026-08-18
- **ChatGPT and Claude desktop history in Messenger**: the Electron app now
  discovers local ChatGPT Work/Codex sessions plus the main and Thingtime
  Claude desktop profiles, accepts official ChatGPT/Claude JSON or ZIP exports,
  and streams bounded normalized batches through a narrow preload bridge into
  the authenticated Messenger API. Projects map to Spaces, conversations to
  chats/channels, and provider messages to read-only relational rows with
  owner-scoped idempotency keys, native source badges, progress UI, and no
  credential, cookie, hidden-reasoning, tool-traffic, or raw-path exposure.
  Users can react, thread, and reply inside Thingtime without posting back to
  the provider. See the
  [PR #68 implementation notes](../PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md).
  — Codex (AI), 2026-08-17
- **Recoverable first-session Things space**: a fresh browser can land on
  `/things` and immediately receive the real Things UI through a rate-limited
  temporary user Thing, bounded subscription, normal browser session, and
  account-switcher roster entry. The pre-paint bootstrap is idempotent,
  preserves existing signed-in users, retains ordinary ACL/quota enforcement,
  and leaves login/register reachable so the browser can add another account
  without discarding its temporary space. Temporary sessions now retain the
  standard logged-out `Login` navigation while every visible identity surface
  presents `Anonymous` and `Login to claim`, never the generated guest handle
  or placeholder email. — Codex (AI), 2026-08-12
- **Per-automation GitHub/Vercel compute routing**: Admin → CI Control can now
  keep each supported automation on GitHub-hosted runners or move its expensive
  work to an ephemeral Vercel Sandbox with one toggle. A signed, idempotent
  provider route starts a durable Vercel Workflow, registers a uniquely labelled
  self-hosted runner, dispatches the exact protected `github-actions` workflow,
  projects its status history, and removes the runner/Sandbox afterward. Native
  trigger routing fails over to GitHub compute when the external path is not
  configured or is unavailable; Docker-backed Web CI and native Electron builds
  remain explicitly GitHub-only. Fork-safe App permissions, secrets, bootstrap,
  first-Reconcile behavior, and regression checks are documented in
  README/TESTING. — Codex (AI), 2026-08-10
- **Conversation media, file attachments, and S3 custom reactions**: rich
  comments and replies now use the same gallery-style linked-media and private
  upload UI as posts, while DMs, groups, requests, community channels, inline
  replies, and Slack-style threads can send image, video, audio, or generic
  files—including attachment-only messages. Stable owner-scoped request ids,
  atomic purpose/target binding, exact lost-response reconciliation, inherited
  comment ACLs, current-chat membership checks, nested cascade cleanup, and
  exact-version deletion keep storage private and tier accounting fail-closed.
  Custom reaction emoji now bind quota-accounted GIF/PNG/JPEG/WebP uploads
  instead of accepting new inline base64 payloads; legacy emoji remain
  read-compatible. See the
  [PR #237 implementation notes](../PRs/237-codex-conversation-media-attachments--add-media-attachments-across-conversations.md).
  — Codex (AI), 2026-08-10
- **Gallery-style post and profile media**: post photo links now use responsive
  preview tiles with stable multi-line URL add, deduplication, credential-free
  http(s) validation, and no-referrer previews, while private image/video/file
  uploads use a Facebook-like `🏞️ Add Media` tile without removing the
  quota-saving URL option. Avatar and banner editors in both Profile and
  Settings can now upload safe raster images through the same private,
  checksummed S3 pipeline or retain an external URL. Profile attachment purpose
  and slot are server-owned; ready media binds to the exact owner/user slot in
  the profile transaction, renders through the stable same-origin content
  route, and old bytes remain billed until exact-version cleanup. Ordinary PR
  Previews now explain that private storage is unavailable there without
  exposing provider errors; the develop Custom Environment remains the secure
  positive upload target. See the
  [PR #232 implementation notes](../PRs/232-codex-media-gallery-profile-attachments--add-media-galleries-and-managed-profile-attachments.md).
  — Codex (AI), 2026-08-09
- **Isolated develop S3 attachment environment**: `dev.thingtime.com` now maps
  to a branch-tracked Vercel Custom Environment named `develop`, with its own
  private bucket, exact-subject OIDC role, dev-origin-only CORS, Sensitive S3
  variables, and cleanup secret. Generic feature previews receive no attachment
  configuration and their shared Preview OIDC identity cannot assume the
  develop role. Because Vercel Cron runs Production only, a one-purpose AWS
  EventBridge API Destination is configured to invoke develop cleanup hourly;
  its first successful invocation and the positive upload/delete smoke wait for
  this PR's routes to be deployed to `develop`. Production bucket configuration,
  variables, and objects remain unchanged; its role gained the required
  `s3:PutObjectTagging` action used by Thingtime's tagged multipart start. —
  Codex (AI), 2026-08-09
- **Private S3 post attachments with exact tier accounting**: posts can upload
  images, video, audio, and generic files directly through checksummed multipart
  S3 uploads without exposing AWS credentials or public objects. Protected
  relational attachment Things reserve verified object bytes against the same
  transactional account storage ledger as Mongo content, stable authorized
  content routes replace persisted presigned URLs, and unsafe active content is
  forced to download. S3 VersionIds keep sniff/tag/read/delete pinned to the
  exact verified object version before quota refund, stable client request ids
  make ambiguous upload starts idempotent, and an hourly bounded cron safely
  retries expired or crash-interrupted cleanup behind a lifecycle-backed,
  two-pass multipart settlement fence. Production uses an exact-subject Vercel
  OIDC role and server-only `THINGTIME_PRIVATE_*` configuration; comments and
  messenger/thread surfaces remain intentionally unchanged in this post-only
  scope. See the
  [PR #201 implementation notes](../PRs/201-codex-s3-post-attachments--add-private-s3-post-attachments-with-tier-accounting.md).
  — Codex (AI), 2026-08-09
- **One GitHub Actions control plane + Admin CI dashboard**: executable CI,
  promotion, sync, release, rebase, and AI conflict-resolution behavior now
  lives on the protected `github-actions` branch. `main`/`develop` retain only
  GitHub-required trigger/input/permission callers pinned to that branch, with
  a regression contract that rejects runner steps or local Actions scripts.
  Admin → CI Control renders cached feature/branch/PR/run/deployment/preview
  topology, signed GitHub/Vercel webhook freshness, relational status history,
  GitHub App reconciliation, and allowlisted audited dispatch controls across
  desktop and mobile. All current projections and append-only events are
  protected, system-owned, non-billable Things. Fork-safe App/webhook setup and
  failure-preserving verification are documented in README/TESTING. Reconcile
  pagination covers repositories with more than 100 branches, and administrator
  dispatches can enter only through the reviewed `develop`/`main` listeners. —
  Codex (AI), 2026-08-09

### Fixed

- **Repository-root Vercel builds preserve the app's pnpm pin and function
  aliases**: the root package now declares pnpm 10.12.1 to match Remix, so
  Corepack cannot select Vercel's newer global pnpm before entering the nested
  workspace. Output promotion preserves Nitro's relative function symlinks,
  keeping route aliases inside the root artifact instead of pointing back into
  `remix/.vercel/output`. The deployment contract covers both invariants. —
  Codex (AI), 2026-08-17
- **Vercel builds now start at the repository root without deploying the thin
  CI branch**: root `vercel.json` installs only the Remix workspace, a tested
  wrapper preserves the existing Vite/Nitro verification before staging the
  Build Output API artifact at root `.vercel/output`, and the attachment-cleanup
  and weekly-summary crons now live in that same root config. Both config and the
  ignored-build decision exclude `github-actions`. The matching control-plane
  config disables Git deployments for that branch and its descendants. Setup
  and live verification steps are recorded in README, TESTING, and
  VERCEL_DEPLOYMENTS. — Codex (AI), 2026-08-17
- **Root bootstrap no longer exposes server secrets**: browser-visible loader
  configuration is now built from an explicit status-origin allowlist instead
  of every `THINGTIME_*` variable, and `/api/root-data` is private, no-store,
  and cookie-varying. Regression coverage seeds representative CI, webhook, and
  email HMAC values and proves none cross the server/client boundary. — Codex
  (AI), 2026-08-17

- **Thin Web CI promotion no longer blocks on topology contracts**: the stale
  product-branch copy of the develop-preview controller was removed, the two
  workflow/topology contract commands were removed from the required unit-test
  aggregate, and the thin Web CI listener now delegates PR-warning permission
  to the protected non-blocking advisory job. Real product unit tests, build,
  typecheck diagnostics, API tests, and security checks remain unchanged.
  — Codex (AI), 2026-08-17

- **Mobile Safari Feed controls receive their click and focus events**: the
  global Commander no longer changes Thingtime state from a document-level
  `touchend` before Safari can synthesize the touched control's click. Its
  click-away behavior now waits for `click` / `focusin` and is a no-op while
  Commander is already closed. Editor.js also restores contenteditable focus
  synchronously on a genuine touch release, so the Feed composer opens, accepts
  typing, and leaves adjacent buttons and native inputs interactive in retained
  account sessions. — Codex (AI), 2026-08-15

- **A legacy Lopu browser snapshot is repaired before Feed becomes
  interactive**: Thingtime hydration now reports and removes invalid saved
  functions, commits the repaired snapshot before completing the first load,
  and never persists the provider's live root `set` / `get` React closures.
  Nested user data with those names is preserved. This removes the one-load
  poisoned-state window that could make “What's on your mind?” and adjacent
  inputs appear inert until another tab or reload. — Codex (AI), 2026-08-15

- **Legacy Thingtime function state no longer disables interactive editors**:
  persisted anonymous, arrow, named, method, and scoped functions now revive
  only after Flatted has reconstructed their complete object graph. The parser
  also removes the old saved no-op recovery function so current defaults can
  repair poisoned browser state instead of carrying it into Feed composer and
  other input sessions. — Codex (AI), 2026-08-15

- **Safari-restored Vercel previews now force a real HTML navigation before the
  app can remain inert**: an inline Vite preview freshness bootstrap runs before
  the React application graph, refreshes every preview restored from Safari's
  back/forward page cache, and permits one guarded recovery after a same-build
  asset runtime error. Generated Vercel routes now return the SPA HTML shell
  with `private, no-store` browser headers while leaving versioned assets on the
  filesystem path. — Codex (AI), 2026-08-14

- **Commander History now links searches to the commands they launched**:
  each local search session renders its term plus replayable, de-duplicated
  commands, ordered with the newest executed command first and its search term
  next as a separate full-width top-level result. The compact History view
  keeps the newest eight sessions while Show More expands up to 50 retained sessions, including
  migrated string-only history from earlier builds. The complete legacy
  Raycast extension also moved under `Commander/extensions/raycast/`, keeping
  its image tools and real Open Commander command in Commander's extension tree. See the
  [PR #263 engineering note](../PRs/263-codex-commander-cross-platform--add-cross-platform-commander-launcher.md).
  — Codex (AI), 2026-08-17
- **Commander now ships ready for Thingtime sign-in and paints only its
  rounded launcher surface**: its public production client ID is built in,
  legacy blank settings migrate automatically, and the native WebKit canvas is
  transparent and compositor-masked behind the intentional card and shadow.
  Its windows are draggable, Option-modified physical keys now record as real
  global shortcuts, and a built-in Raycast-shaped Commander extension now
  separates whole-app Close Commander, Close Commander Window, and Open
  Commander lifecycle commands. Every floating-window reopen starts with an
  empty query while device-local recent searches remain first in a persistent
  History section, and the existing Raycast extension can relaunch Commander
  through its own no-view Open Commander command. Command-A now selects the
  complete focused launcher query even though the accessory host has no
  conventional Edit menu. Local verification can also explicitly request
  ad-hoc signing when the configured development key is locked, while
  release/default builds still require the stable Apple Development identity.
  See the
  [PR #263 engineering note](../PRs/263-codex-commander-cross-platform--add-cross-platform-commander-launcher.md).
  — Codex (AI), 2026-08-14

- **Stale Vercel preview tabs recover their interactions after a redeploy**:
  preview-only startup logic compares the loaded hashed Vite entry asset with
  the branch alias's current HTML on load, foreground, and focus, then reloads
  only when the alias has moved. A tab holding the pre-fix Things bundle can no
  longer remain visually rendered but inert after the repaired deployment is
  available; production-domain behavior is unchanged. — Codex (AI), 2026-08-13

- **Things kind grouping no longer crashes populated spaces**: Group by Kind
  now reads section icons from the canonical Thing icon registry instead of a
  removed local binding, with a populated-group runtime regression test in the
  required unit suite. — Codex (AI), 2026-08-12

- **Hosted development isolation docs now match the shared Preview runtime**:
  the runbook records verified `dev.thingtime.com` DNS/ownership/HTTPS and the
  distinct development-versus-Production Atlas/JWT/S3 planes while clarifying
  that generic Preview intentionally shares development MongoDB, JWT, cron,
  and private-S3 configuration. It also documents URI-authoritative MongoDB
  usernames and the live health checks for the canonical `thingtime` database
  without storing credentials. The runbook now records the restored
  branch-scoped `dev.thingtime.com` binding and explains how to verify the
  healthy Cloudflare-to-Vercel ACME delegation in the authoritative DNS
  referral instead of mistaking empty recursive short output for a missing
  record. It separates that corrected live domain state from the #188
  default-branch listener promotion, which merged on 2026-08-17 and put the
  thin listener on `main`. — Codex (AI), 2026-08-12

- **The Thingtime AI preference now reaches the remaining Claude runtime**:
  Lopu musings resolve their Anthropic model from the current Admin waterfall
  on every Claude attempt, just like conflict resolution, rebase repair, and
  semantic Graphify. Named Admin choices override the old environment model;
  the explicit `default` sentinel safely delegates to `LOPU_CLAUDE_MODEL`, and
  the independent OpenAI fallback retains its provider-valid model. Focused
  tests prevent warm runtimes from pinning an earlier Admin choice. — Codex
  (AI), 2026-08-12

- **iOS Vercel destination history is usable at full length**: the native Web
  destination drawer now keeps its controls pinned above a lazy vertical list,
  shows scroll indicators when content exceeds the viewport, and reserves the
  swipe-to-close gesture for predominantly horizontal drags so vertical row
  scrolling remains responsive. TestFlight build 13 includes the fix. — Codex
  (AI), 2026-08-10
- **Develop PR preview DNS publication now tests the live path**: externally
  managed wildcard DNS can remain labelled `misconfigured` by Vercel while the
  required Cloudflare CNAME, delegated ACME validation, and wildcard TLS are
  healthy. The executable controller and reusable workflow now live on the
  protected `github-actions` control plane behind a thin product-branch
  listener. The controller verifies the actual probe CNAME against Vercel's
  recommended target, verifies the assigned alias over HTTPS, and no
  longer claims generic Preview is credential-free when it intentionally uses
  the shared development runtime. The runbook also records the controller's
  team-scoped token boundary accurately. See the
  [PR #233 engineering note](../PRs/233-codex-fix-develop-preview-dns-gate.md)
  and paired [control-plane PR #239](https://github.com/lopugit/thingtime/pull/239).
  — Codex (AI), 2026-08-10
- **Vercel's universal image now boots and tears down GitHub runners reliably**:
  ephemeral CI setup runs GitHub's version-matched dependency installer,
  provides the conventional `/dev/fd` link required by Bash process
  substitution, and establishes a provisional cleanup handle immediately after
  Sandbox creation. ICU or later bootstrap failures can no longer strand an
  offline runner/Sandbox, and the same exact cleanup is preserved after a
  registered job succeeds or fails. Three live canaries proved registration,
  App-authored protected-workflow re-entry, GitHub fallback, successful Vercel
  execution, and final resource deletion. — Codex (AI), 2026-08-10
- **Vercel CI readiness now fails closed across UI, API, and routing**: Admin →
  CI Control no longer reports a runner ready merely because the page is hosted
  by Vercel. One server-derived capability now requires the GitHub App id,
  installation id and private key, provider-router secret, and Vercel runtime
  identity; the badge names incomplete setup, the dropdown stays disabled, and
  direct policy writes receive an authored 409 while existing automation keeps
  its safe GitHub fallback. Focused tests also cover runner identity, job
  completion/failure summaries, and configuration drift. — Codex (AI),
  2026-08-10
- **Develop-preview automation no longer breaks product-branch CI**: the
  develop-preview listener now delegates to the protected `github-actions`
  implementation, and the thin workflow-caller contract rejects every local
  Actions script on product branches. — Codex (AI), 2026-08-10
- **Required Web CI checks no longer strand non-Remix pull requests**: the
  stable product-branch listener is now path-filter-free and grants only the
  read access needed by the protected classifier, which always starts and
  classifies the complete changed-file list. The control plane assigns both
  existing `control-plane /` check names to either the real build/API jobs or
  lightweight no-op companions, without changing their ruleset identity; the
  historical build label stays stable even though typecheck growth is
  warning-only. Incomplete or unavailable changed-file listings safely run the
  full suite instead of stranding the required names. See the
  [PR #222 engineering note](../PRs/222-codex-typecheck-ratchet-warning-main-ci-make-typecheck-ratchet-warning-only.md).
  — Codex (AI), 2026-08-10
- **Proxied private-media mutations preserve same-origin protection**:
  attachment and avatar/banner writes now compare browser origins with the
  trusted forwarded public host and protocol, so local and reverse-proxied
  requests no longer fail against the internal Nitro origin while mismatched
  and explicitly cross-site requests still fail closed. Invalid external
  profile-image URLs also expose their error state to assistive technology. —
  Codex (AI), 2026-08-10
- **Attachment parent refresh preserves deployment and workflow boundaries**:
  the hourly attachment cleanup and weekly notification digest each appear
  exactly once in `vercel.json`, with an automated uniqueness contract that
  prevents duplicate-cron deployment rejection. Product branches also retain
  only the secret-free develop-preview listener; the privileged controller
  implementation remains owned by the protected default-branch control plane.
  See the
  [PR #201 implementation notes](../PRs/201-codex-s3-post-attachments--add-private-s3-post-attachments-with-tier-accounting.md).
  — Codex (AI), 2026-08-10
- **Worktree lint and formatting dependencies now self-heal completely**:
  validation startup probes detect incomplete transitive pnpm links even when
  every direct package looks installed, retry once with a forced relink, and
  verify ESLint plus the now-direct Prettier CLI before reporting the checkout
  ready. — Codex (AI), 2026-08-10
- **Creation-time promotion conflicts are resolved automatically**: when a
  selected `develop` feature cannot be replayed cleanly onto its promotion base,
  the protected per-feature promoter first positively proves its historical
  patch is still effective at the current `develop` tip, then reserves the
  deterministic branch and hands the immutable source/base plan to a bot-only
  worker on the fixed `github-actions` control plane. The thin `develop`
  listener grants the Actions permission needed for that dispatch without
  restoring executable workflow behavior to product branches. The
  secret-bearing provider router stays on GitHub-hosted compute and accepts only
  authenticated, validated downstream runner metadata; promotion-plan handoffs
  bypass external provider routing until that boundary supports the same
  immutable plan envelope. The worker re-derives live authority, resolves only
  mechanically proven conflict paths, treats `graphify-out/**` as derived
  target-side output, publishes with an exact lease, opens the promotion PR, and
  resumes dependent stack members automatically. The result
  is labelled for review and receives evidence naming the resolver run,
  immutable SHAs, and AI-edited paths; unchanged failed snapshots pause
  visibly instead of requiring undocumented manual cherry-picks or repeatedly
  spending model budget. Bot attestations, exact leases, durable stale-snapshot
  retirement, and idempotent checkpoint/metadata recovery make retries
  converge across API ambiguity, worker crashes, base movement, or duplicate
  comments. A recoverable historical patch that current `develop` classifies as
  removed or ambiguous now blocks visibly before any reservation, branch,
  immutable promotion plan, AI worker, or promotion PR is created. Only later
  members of its dependent promotion group wait; unrelated groups continue
  independently. A later run can proceed only after freshly proving the patch
  effective and creating a new verified plan; no blocked state is upgraded in
  place. Missing objects, unreadable patches, operational Git failures, and
  worker classification mismatches likewise stop before publication. See the
  [PR #213 engineering note](../PRs/213-codex-auto-resolve-promotion-conflicts-automatically-resolve-promotion-creation-conflicts.md).
  Conflict-free and AI-resolved verified-source promotions that touch
  `.github/**` still share the same bot-authored `[skip ci]` content commit and
  `GITHUB_TOKEN` review checkpoint, so promoted workflow changes cannot execute
  merely from the branch push that creates their review PR. Removed or ambiguous
  historical patches never reach that gate because no branch or PR is created.
  — Codex (AI), 2026-08-10
- **Generic Vercel Preview now mirrors the shared development runtime**: all 26
  variables currently assigned to `develop` also target Preview, while the six
  existing Preview-only filesystem/CI/webhook settings remain. The development
  S3 role now trusts the generic `environment:preview` OIDC subject and the
  development bucket permits Thingtime's generated Vercel Preview origins;
  production MongoDB/JWT/S3 and the production S3 role remain excluded. The
  trusted controller is retained for stable `*.previews.dev.thingtime.com`
  aliases, exact-SHA status, and cleanup. See the
  [PR #212 engineering note](../PRs/212-codex-develop-pr-previews-add-secure-develop-target-pr-previews.md).
  — Codex (AI), 2026-08-10
- **Develop and production preview hostnames are now separated**: the trusted
  `develop` controller uses `*.previews.dev.thingtime.com`, with its protected
  GitHub variable, detached Vercel wildcard, DNS/ACME delegation, TLS, and S3
  CORS aligned to that origin. `*.previews.thingtime.com` is reserved for a
  separate future production-preview controller, while ordinary Vercel
  previews retain the development role but never the production role. See the
  [PR #212 engineering note](../PRs/212-codex-develop-pr-previews-add-secure-develop-target-pr-previews.md).
  — Codex (AI), 2026-08-10
- **Develop-preview activation runbook now matches the live control plane**:
  documents the no-bypass `main` ruleset, automatic no-reviewer cleanup,
  installed team-scoped 90-day Vercel token and exact-bucket CORS-probe
  secret, narrowed develop/production runtime scope, and authoritative/public
  resolver verification of the wildcard CNAME. The narrow ACME NS delegation,
  exact-bucket CORS, `main` merge, and end-to-end gates remain. Independent
  CODEOWNER approval is recorded as optional future hardening once a second
  trusted collaborator exists. See the
  [PR #212 engineering note](../PRs/212-codex-develop-pr-previews-add-secure-develop-target-pr-previews.md).
  — Codex (AI), 2026-08-10
- **Every live AI conflict/rebase path now follows the current Thingtime Admin
  model order**: merge resolution, all rebase rounds, and their semantic
  Graphify refreshes share the validated primary model instead of letting the
  refresh silently fall back to Sonnet. The public setting endpoint now reads
  the home-DB singleton on every request (retaining last-known-good only for a
  real database outage), so a successful Admin reorder is visible immediately
  across warm serverless instances. Source contracts cover the delegated
  product-branch callers and inventory every control-plane AI workflow/action,
  rejecting new unbound runtimes or obsolete hard-coded models. The deleted
  legacy GitHub workflow registration was also disabled.
  — Codex (AI), 2026-08-10
- **PR conflict resolver model selection follows Thingtime Admin**: the
  protected `github-actions` resolver controller loads the public, allowlisted
  model waterfall instead of hardcoding Opus 4.8, safely falling back to the
  Claude default if the setting is unavailable or malformed. The change was
  authored on PR #54, but that branch's `.github/workflows/` snapshot has since
  been collapsed back to the trigger-only listener, so the live implementation
  is on `github-actions` only. — Codex (AI), 2026-08-10
- **The complete Actions control plane is ready for atomic promotion to
  `main`**: the mutually dependent workflow fixes from source PRs #192, #193,
  #194, #190, #199, #206, #207, and #208 are replayed together so the default
  branch never runs an obsolete intermediate resolver, rebaser, or feature
  promoter revision. The seven action workflow/script files exactly match the
  current `develop` versions. See the
  [PR #210 engineering note](../PRs/210-promote-actions-control-plane-rollup.md).
  — Codex (AI), 2026-08-09
- **Promotion self-test and empty-pick handling are runner-safe**: the
  per-feature promoter's orphaned-history fixture now configures its own Git
  author identity instead of depending on runner account defaults. Failed
  cherry-picks are classified from sequencer and index state rather than broad
  error-message words, so an operational failure such as `empty ident name`
  is aborted and reported instead of being mistaken for an empty patch and
  silently skipped. A genuine already-applied cherry-pick still advances the
  sequencer safely. See the
  [PR #207 engineering note](../PRs/207-codex-fix-promoter-empty-pick-detection-distinguish-empty-promotion-cherry-picks-safely.md).
  — Codex (AI), 2026-08-09
- **Automatic rebasing is now restricted to genuine PR stacks**: the stack
  detector still identifies a member only when its base targets another open
  PR head or another open PR targets its head, but automatic scans no longer
  override that topology for standalone PRs whose combined diff merges cleanly
  while individual commits are not replayable. Those standalone branches are
  left untouched instead of being force-rebased or ping-ponging after a merge
  resolver update. Shared topology and ownership expressions are rechecked at
  detection, worker validation, post-replay validation, pre-push validation,
  and failure cleanup; an inline truth-table regression guard covers
  standalone, stack, opt-out, and explicit exact-PR retry cases. — Codex (AI),
  2026-08-09
- **Per-feature promotion survives rewritten historical merge commits and
  isolated failures**: the `develop` → `main` promoter now verifies every
  source merge object, fetches unreachable historical merges by exact SHA,
  distinguishes a normal non-ancestor result from a Git inspection error, and
  requires original ancestry or both patch-equivalent history and current-tip
  effect verification before an old change may be promoted. Later reverts and
  removed aggregate ranges are classified instead of being mistaken for
  current source; PR #213 visibly blocks removed or ambiguous recoverable cases
  before any reservation, branch, worker, or promotion PR, while unrecoverable
  authority still fails closed. It records structured per-PR blocks instead of
  aborting the batch. A failed standalone feature no longer prevents later
  independent promotions; a failed stack member still defers only its
  dependent members. Group-local
  exceptions are contained through the remaining groups before failing the
  run, the partial summary is always published, reused promotion branches are
  freshly fetched and checked against an exactly reconstructed source tree and
  expected PR base before stacking, every external OPEN link is validated back
  to `main`, every genuinely earlier CLOSED predecessor is checked, and
  `MAX_NEW_PRS` applies to branch reuse too. A local-Git regression test
  reproduces the force-rewritten-history failure before proving full-parent
  recovery. Promotion-marker lookup also scans up to 1,000 PRs so older records
  remain idempotent as the repository grows. See the
  [PR #206 engineering note](../PRs/206-codex-harden-feature-promoter-keep-feature-promotion-running-across-historical-git-failures.md).
  — Codex (AI), 2026-08-09
- **Conflict resolution now uses a fixed `develop` control plane**: every
  external event and human manual run is detector-only, then dispatches each
  selected PR number to the resolver workflow revision on `develop`; only a
  validated bot-originated internal handoff on that ref may load the model or
  resolve. Manual selection now accepts an exact PR number or a PR base/head,
  fails visibly when nothing open matches, reports when no merge worker is
  needed, and carries explicit retry intent through the trusted hop. Direct
  stack cascades use the same per-PR Actions dispatch instead of loading
  secret-bearing resolver YAML from the repository default branch. This closes
  the recurring `develop`-target/default-`main` workflow split once promoted;
  the older workflow already on `main` remains a one-time bootstrap limitation
  until this revision reaches it. See the
  [PR #190 repair note](../PRs/190-claude-github-action-pr-promotion-c65173-per-feature-develop-main-promotion-prs-with-stacks.md).
  — Codex (AI), 2026-08-09
- **Conflict resolver no longer mistakes promotion PRs for giant stacks**:
  `no-ai-rebase` PRs now break stack-topology edges, so the standing
  `develop` → `main` promotion PR cannot divert every feature PR targeting
  `develop` away from merge-based conflict resolution. The rebase detector's
  bottom-up ordering also loads repository-wide JSON from `RUNNER_TEMP`
  instead of command-line `--argjson` values, preventing the observed
  `jq: Argument list too long` detector crash as the open-PR graph grows. —
  Codex (AI), 2026-08-09
- **Password-confirmed reveal for protected Thing diagnostics**: new migration
  diagnostics use a backward-compatible v2 secure envelope that keeps a bounded
  set of MongoDB ObjectIds supplied by explicitly authored server-side error
  context behind numbered redaction
  references. The ordinary diagnostic response exposes descriptors only;
  credentials, tokens, URLs, private keys, query identifiers, and ambiguous
  24-hex values remain irreversible. `/thing/:id` now offers a reusable Reveal
  modal that verifies the current password on every lookup, keeps only one value
  transiently in memory, and clears it on hide, account/Thing change, navigation,
  or tab backgrounding. The closed-codec reveal endpoint rejects arbitrary
  secure fields and cross-origin/non-JSON browser posts, returns private no-store
  responses, and has a non-configurable fail-closed five-request/15-minute
  confirmation ceiling. Existing v1 diagnostics remain readable without reveal values. — Codex
  (AI), 2026-08-09
- **Builtin schemas no longer block whole-account storage accounting**:
  reserved system-owned `schema-*` Things are now seeded with the server-owned
  `storageClass: "control"` stamp, existing genuine seeds missing that stamp
  surface as pending and self-repair, and the account-storage orchestrator runs
  the schema seed prerequisite before scanning billable content. Community and
  user-authored schemas remain billable. — Codex (AI), 2026-08-09
- **Conflict detection waits out GitHub and says so when it stands aside**:
  the merge resolver's detector polled mergeability for only ~80 seconds
  after a base push, but GitHub's verdicts can take ~6 minutes to settle —
  observed on PR #190, where the develop push that created the conflict ran
  detection while the PR still read UNKNOWN, so nothing was handed off, no
  comment appeared, and the conflict sat silent until the scheduled sweep.
  Detection now re-queries until every scanned PR has a verdict or a time
  budget runs out (`MERGEABLE_POLL_SECONDS`, default 500s, with
  `MERGEABLE_POLL_INTERVAL` between re-queries; detect timeout raised to 15
  minutes), and the detect job now upserts a status comment on any PR it must
  leave alone — conflicting fork PRs it cannot push to, and PRs whose
  mergeability never settled — so detector silence always means "nothing
  needed doing", never "nobody looked". Conflicts that are handed off keep
  announcing themselves through the existing "Auto-resolve running" comment;
  the rebase workflow already polls its verdicts round-robin and is
  unchanged. Also restored the "AI PR and stack rebase conflict resolution"
  changelog bullet's opening line, dropped by the AI resolution of a previous
  merge. — Claude (AI), 2026-08-08
- **Contextual reaction/migration errors + storage migration upsert repair**:
  Lopu can no longer render a lone 🌧️ when Nitro replaces an unhandled server
  exception with boolean `error: true`; fetch failures now become typed,
  action-aware errors, one-shot toasts reject non-string runtime values, and
  failed reaction writes distinguish known rejection from an ambiguous
  network/5xx outcome (refetching server truth instead of blindly reversing a
  possibly committed toggle). Reaction and migration routes preserve authored
  failures and turn unknown exceptions into safe class/code summaries without
  leaking stacks or database details publicly. Failed real admin migrations now
  capture a bounded, secret-scrubbed diagnostic after releasing their lease,
  store it as an expiring owner-only, non-billable control Thing, and link the
  Lopu toast to its readable `/thing/:id` view; failed dry runs never create a
  diagnostic Thing and show the full redacted detail in a long-lived scrollable
  toast. If diagnostic persistence is unavailable, real runs use that same
  private inline fallback without masking the original status or outcome.
  Structured login/account-switcher failure
  fields remain intact, malformed successful mutation responses are reconciled
  as commit-unknown, server-marked reaction rejections roll back without a
  redundant read, and late reaction truth merges only reaction fields so it
  cannot overwrite newer comments or shares. Migration invariants now use a
  closed operator-safe message catalogue with private record ids confined to
  server logs. The three storage backfills are unblocked:
  their shared app-counter ensure path no longer puts `$expr` in an upsert
  predicate (MongoDB code 224); it upserts by the deterministic reserved
  `shareId` and still validates the complete protected envelope before trusting
  either a new or existing ledger. — Codex (AI), 2026-08-08
- **Conflict detection waits out GitHub and says so when it stands aside**:
  the merge resolver's detector polled mergeability for only ~80 seconds
  after a base push, but GitHub's verdicts can take ~6 minutes to settle —
  observed on PR #190, where the develop push that created the conflict ran
  detection while the PR still read UNKNOWN, so nothing was handed off, no
  comment appeared, and the conflict sat silent until the scheduled sweep.
  Detection now re-queries until every scanned PR has a verdict or a time
  budget runs out (`MERGEABLE_POLL_SECONDS`, default 500s, with
  `MERGEABLE_POLL_INTERVAL` between re-queries; detect timeout raised to 15
  minutes), and the detect job now upserts a status comment on any PR it must
  leave alone — conflicting fork PRs it cannot push to, and PRs whose
  mergeability never settled — so detector silence always means "nothing
  needed doing", never "nobody looked". Conflicts that are handed off keep
  announcing themselves through the existing "Auto-resolve running" comment;
  the rebase workflow already polls its verdicts round-robin and is
  unchanged. Also restored the "AI PR and stack rebase conflict resolution"
  changelog bullet's opening line, dropped by the AI resolution of a previous
  merge. — Claude (AI), 2026-08-08

- **`withMongoTransaction` ReferenceError + Web CI transaction support**: the
  AI-resolved merge that landed on main via PR #158 left `withMongoTransaction`
  calling the removed `getClientCached()`, 500-ing every transactional write
  (registration's subscription-ledger seed, service-account creation,
  verification emails — Web CI's API suite red on main). The transaction client
  now mirrors the collection getters: `withMongoTransaction` follows the ACTIVE
  data plane (like `getCollection`) and the new `withHomeMongoTransaction` is
  pinned home (like `getHomeCollection`) for the protected home-plane callers
  (themes, algorithms, apps, registration). Web CI's `mongo:7` service is
  replaced by a docker-run **single-node replica set** (standalone mongod
  rejects transactions with IllegalOperation, and there is deliberately no
  non-transactional fallback), so the transactional paths are now genuinely
  exercised in CI — local runbook note: transactional flows need an
  RS-enabled local mongod too (`mongod --replSet …` + one-time
  `rs.initiate(...)` with an explicit `127.0.0.1` member host). The two strict
  `[401]` auth-guard API tests now send truly anonymous requests (new
  `anonymous` test flag honored by both the /tests page and the headless
  runner) instead of inheriting the suite's shared session cookie. Full suite:
  307/307 against a local single-node RS. Both auto-resolver workflows also
  now post an upserted "resolution/rebase running, expected finish ~time"
  PR comment before starting, so reviewers who catch the conflict window
  aren't left guessing. — Claude (AI), 2026-08-08
- **Mixed-plane transactions resolved — ledgers have one true plane**: user
  subscription/billing objects (`subscriptions.ts`, `userStorage.ts`,
  `tierCatalogStore.ts`) are now HOME-pinned like users/sessions, and account
  storage meters HOME-hosted bytes only — active-plane writers (`things.ts`
  create/update/delete, `appData.ts` set/delete) skip account accounting and
  content stamps when a data-plane endpoint override is live (bytes on a
  user's own MongoDB are not Thingtime storage; app ledgers still
  self-account on the active plane). Registration/service-account creation
  now succeed with an override active: identity + ledger land home, verified
  live (register + posts with/without `x-tt-mongo-url` against two dbs on
  one RS mongod — home ledger read exactly the home post's bytes; the
  override post carried no stamps and moved no ledger). Local runbook:
  boot now probes transaction support and prints the exact single-node-RS
  conversion + `rs.initiate` commands when the connected mongod is
  standalone (`warnIfTransactionsUnsupported`), `/api/v1/mongodb/status`
  reports `replicaSet`, and the brew `mongod.conf` replica-set stanza is
  staged locally (takes effect on the next sudo mongod restart +
  one-time initiate). — Claude (AI), 2026-08-08

### Security

- **Service-account provisioning is now rate limited and input-capped**
  (TODO #7 / `claude-todo/09` A3, the last open item of the three): the public
  `POST /api/v1/auth/service-account` route previously accepted unlimited
  anonymous requests, each minting a non-expiring bearer token + a 5 GiB
  storage-allowance account. It now enforces the shared Mongo-backed limiter
  fail-closed per IP (`auth.serviceAccount`, default 10 / 15 min,
  admin-editable), caps the request body at 16 KiB via `readJsonBody`, and
  whitelists provisioning fields instead of spreading the raw body (privileged
  meta is already stripped at the `createUserAccount` chokepoint —
  defense-in-depth). API docs and `/tests` coverage updated; the sibling
  raw-results/populate lockdowns from the same TODO shipped earlier —
  Claude (AI), 2026-07-21.

### Added

- **Installed-app Login with Thingtime via loopback + S256 PKCE**: native
  desktop clients can now reuse the existing consent screen without exposing an
  app token to a WebView or custom URL scheme. The first-party page issues a
  signed five-minute `oauth-code` session to an exact registered
  `127.0.0.1`/`[::1]` callback; `/api/v1/oauth/token` atomically consumes it
  with the original verifier and returns the existing 30-day, revocable,
  namespace-fenced app token. OAuth codes are explicitly barred from all
  full-account auth paths, and loopback validation, PKCE, callback construction,
  API docs, and manual replay/mismatch checks are covered. See the
  [PR #263 engineering note](../PRs/263-codex-commander-cross-platform--add-cross-platform-commander-launcher.md).
  — Codex (AI), 2026-08-12

- **Trusted `develop`-target PR deployment controller**: same-repository,
  trusted-author PRs targeting `develop` can now be deployed through a
  secret-free `pull_request_target` dispatcher and provenance-checked
  default-branch `repository_dispatch` controller to the exact Vercel `develop`
  Custom Environment. Neither GitHub job executes PR-head code, the detector
  never receives the Vercel token, and generic Preview access was not broadened
  when the controller was introduced (it was deliberately broadened later as
  recorded above); the approved Vercel build intentionally receives the shared
  develop runtime configuration. An explicit trusted-actor plus live write/admin permission
  gate protects the dedicated GitHub Environment secret. Each PR gets a
  marker-updated status comment, transient GitHub Deployment, and dedicated
  alias under `*.previews.dev.thingtime.com`; SHA revalidation, marker-scoped
  supersession/close cleanup, six-hour reconciliation, and bounded manual
  recovery prevent stale builds from retaining aliases or shared develop
  credentials. The fork-safe runbook keeps
  `dev.thingtime.com` bound to the literal `develop` branch, stores the exact
  Custom Environment ID only in a private GitHub variable, documents minimal
  wildcard S3 CORS/DNS, and calls out that eligible PRs intentionally share the
  same development data plane rather than receiving isolated sandboxes. — Codex
  (AI), 2026-08-09. [Detailed PR #212 runbook](../PRs/212-codex-develop-pr-previews-add-secure-develop-target-pr-previews.md).
- **Promotion PR rebase protection (`no-ai-rebase`)**: the promotion workflow
  now creates the standing develop → main PR with — and re-applies on every
  develop push — the `no-ai-rebase` label (env `PROMOTION_PR_LABELS`, creating
  the repo label if missing; the AI workflows honored it but nothing had ever
  created it). The AI rebase workflow skips labeled PRs, so develop — an
  integration branch whose history IS its merge commits — is never flattened
  again (the 2026-08-08 develop rebase destroyed merge-subject and SHA↔PR
  attribution, the changelog's primary signals). The merge-based conflict
  resolver explicitly keeps ownership of `no-ai-rebase` PRs and levels
  develop with main via history-preserving merge commits, the repo's house
  style. Label state is read via REST (search-backed listings lag) and stray
  removals self-heal on the next develop push. — Claude (AI), 2026-08-08
- **Promotion PR changelog**: the **Promote develop to main** workflow now
  maintains an at-a-glance changelog on the standing promotion PR. A new
  `.github/scripts/promotion-pr-changelog.mjs` resolves the first-parent spine
  of `main..develop` to the merged develop-based PRs it carries (merge/squash
  subjects, then content matching against recently merged PRs — merge SHA, PR
  title, and the PRs' own commit subjects, which survives AI rebases of
  develop — then the commit-association API), rewrites a marker-delimited
  section of the PR description with a PR table (title, author, source branch,
  merge date), `no-promote` label warnings re-verified via REST, and collapsed
  direct commits, and posts short delta comments when PRs enter or leave the
  promotion window. State is derived from the PR body itself; re-runs on the
  same develop SHA are byte-identical no-ops. Supports `DRY_RUN=1` and
  `--self-test`. — Claude (AI), 2026-08-08

- **Per-feature develop → main promotion PRs (with stacks)**: a new **Promote
  features to main** workflow (`promote-features-to-main.yml`) joins the
  standing all-or-nothing **Promote develop to main** omnibus PR (#186) as a
  granular release train. It scans PRs merged into `develop`, cherry-picks
  each unshipped one onto its own `promote/pr-<n>-<slug>` branch cut from
  `main`, and opens a per-feature promotion PR for release review; PRs sharing
  a feature group (`Promotion-Group:` body line, `stack:`/`group:`/`feature:`
  label, `feature/<key>/...` branch, or `feat(<key>):` title scope) become a
  stacked chain in merge order, with automatic retargeting as earlier members
  merge. The two trains coexist: merge individual promotion PRs for granular
  review, or merge the omnibus PR when everything on develop is mergeable —
  promotion PRs whose diff becomes empty afterwards are closed automatically
  as redundant (branches deleted once nothing stacks on them). `no-promote`
  skips a source PR; closing a promotion PR rejects that change for `main`
  permanently; cherry-pick conflicts stop the affected group and the job
  summary prints exact manual-promotion commands. Runs on pushes to `develop`,
  a 6-hourly schedule, and manual dispatch with a dry-run mode.
  — Claude (AI), 2026-08-08

- **AI PR and stack rebase conflict resolution**: a separate **Rebase PRs and
  stacks (AI)** workflow evaluates every same-repository PR regardless of base
  branch. Standalone PRs that merge cleanly but cannot rebase and stack members
  needing a history update are rebase-owned, while standalone merge conflicts
  remain disjointly owned by **Resolve PR conflicts (AI)**. It replays standalone heads onto
  their bases and stacks root-to-leaf with bounded, file-only Claude conflict
  rounds and trusted Git verification. Push/open/reopen triggers plus a
  scheduled all-PR backstop feed the trusted dispatch path, while manual
  dispatch can target one PR or scan the repository. The merge resolver now
  has its own staggered all-PR backstop and exact live-ref snapshot, pre-push
  revalidation, lease, publication classification, and `ai-merge-paused`
  retry-loop guard. Global merge scans use true GraphQL pagination, while
  rebase verdicts poll round-robin and stack traversal supports 64 levels.
  Both pause labels are bound to strict bot-authored owner/ref/SHA/topology
  snapshots; queued retries re-prove ownership before deleting a specific stale
  hold, publication requires pauses to be absent, and post-push cleanup
  preserves newer-snapshot holds. `ai-rebase-in-progress` is the only hard
  mutex.
  Claude sees only regular conflict-file copies in a
  repo-less scratch directory; the real checkout, Git state, exact trusted
  action, and credentials remain outside its workspace. Exact force-with-lease
  prevents concurrent work from being overwritten; fork, default, and
  protected branches are refused; `no-ai-rebase` opts out; and failures add
  `ai-rebase-paused` instead of retrying forever. Parent barriers preserve
  root-to-leaf ordering, orphaned run locks recover after 90 minutes, and web
  rewrites explicitly dispatch Web CI for the new SHA. The existing merge
  resolver now routes stack members deterministically, pins its runner actions,
  and avoids checkout's spurious `/dev/null` Git-config annotation. See the
  [PR #183 implementation notes](../PRs/183-codex-ai-rebase-stack-resolver--add-automatic-ai-rebase-support-for-pr-stacks.md).
  — Codex (AI), 2026-08-08

- **Stable Vercel domain for the `develop` branch**: the Thingtime project now
  assigns `dev.thingtime.com` to `develop` as a branch-specific Preview
  domain, matching the existing staging pattern while preserving the
  branch-scoped Preview secrets already used by develop deployments. The
  deployment runbook now records the required Cloudflare DNS-only CNAME and
  ownership-verification flow. This original assignment was superseded on
  2026-08-09 by the isolated `develop` Custom Environment recorded above. —
  Codex (AI), 2026-08-07

- **Typed queries across every admin workspace**: Users, Apps, Tiers, rate
  limits, and the administrator roster now share an all-field free-text,
  filter, and deterministic-sort interface. It handles nested/list fields,
  created-day ranges, tiers and immutable versions, quotas/usage/counts,
  lifecycle state, pricing/discounts/inclusion text, and booleans. User/app
  APIs use private, no-store 200-row keyset pages, and the UI drains the full
  directory before applying computed/nested filters instead of silently
  filtering only the newest page. User/app rows now expose created time, while
  hidden rate-limit edits remain intact. — Codex (AI),
  2026-08-05

- **Versioned subscription-tier admin + customer cards**: `/admin` now has a
  Tiers workspace with separate Live, Draft / not live, and Archived sections.
  Admins can create tiers and immutable revisions; edit names, taglines,
  banners, four renewal prices, six annualized computed-or-custom savings,
  Editor.js inclusions, metering, and quota defaults; then publish/archive with
  confirmation while preserving every historical revision. The public
  `/api/v1/tiers`, admin `/api/v1/admin/tiers`, subscription editor, and app
  storage manager all use exact tier version ids. Each revision freezes its
  pricing/discounts, and assignments freeze the tier name, version, metering,
  and quota snapshot so later catalog changes cannot move existing customers.
  Includes standalone-Mongo-safe
  publish recovery, protected `subscription-*` ids, default-tier safeguards,
  dynamic customer cards, schemas/indexes/docs/tests, and legacy v1 pinning. —
  Codex (AI), 2026-08-05

- **App-owner storage subscriptions + app-user sub-tiers**: `/apps/manage`
  lets a registering owner or linked co-manager inspect measured whole-app
  usage, switch the aggregate plan (Free 5 GiB, Plus 25 GiB, Pro 100 GiB,
  metered PAYG), change the inherited per-user cap (50 MiB by default), and
  assign/reset one or up to 200 selected app users to custom caps. App tier +
  aggregate allowance/usage now live atomically on the app Thing; protected
  relational `app-storage` Things hold user usage and optional overrides, with
  guarded writes enforcing both ceilings and clamping every user cap to the
  whole-app total. Includes owner/co-manager API, privacy-gated usernames,
  responsive manager UI, schema/index/migration updates, API/embed docs, and a
  30-check local-only live suite. This supersedes the earlier app→end-user-tier
  fallback from the stacked admin-manager change. — Codex (AI), 2026-08-05

- **Per-channel notification toggles + SES notification emails**: Settings →
  Notifications is now a per-type × per-channel switch matrix — Push (the
  bell/in-app channel, stored as the original flat pref keys so existing prefs
  keep working) and Email (new nested `email`/`masters` keys in the same
  secure-blob pref object), each with a master switch. Activity notifications
  (friend requests/accepts, new followers, comments, replies, reactions,
  shares; posts-from-followed/friends email opt-in) now also send SES emails on
  the new `notification` email stream — fire-and-forget from the same emits,
  verified addresses only, ≤10/recipient/hour throttle, manage +
  one-click-unsubscribe links in every footer (HMAC-tokened
  `GET /api/v1/notifications/email/unsubscribe`). A weekly summary digest
  (email-only type, Vercel cron `remix/vercel.json` →
  `GET /api/v1/notifications/email/weekly-summary` with `CRON_SECRET` bearer or
  admin session, six-day idempotency lookback, dry-run mode) recaps followers,
  requests, comments, replies, reactions, shares, post views and posts. New
  env: `THINGTIME_EMAIL_NOTIFICATIONS_FROM`, `THINGTIME_EMAIL_UNSUB_SECRET`
  (optional), `CRON_SECRET`, `APP_URL` (email links) — see README “Notification
  emails”. — Claude (AI), 2026-08-03

- **Followers + friends, notifications, and public post view stats**: one-way
  follows and approval-based friendships (`follow`/`friend` protected things,
  `/api/v1/users/{follow,friend,relationships,connections}`) with the
  `tt:userFriends` acl circle now resolving against the real friend graph;
  server-minted in-app notifications (nav bell 🔔 + popover, capped post
  fan-out, per-type switches in Settings → Notifications stored in the user
  secure blob, read-time pref filtering); and anti-bot post view telemetry
  (`postViews` collection, unique-viewer dedup per salted identity,
  dwell/ratio/position capture via `useViewTracking` on feed/profile/permalink,
  public 👁 viewCount + impressions/avg-read-time on every post). Detailed
  notes in
  [`PRs/172-followers-friends-notifications-views-4fcfcf-followers-friends-notifications-views.md`](../PRs/172-followers-friends-notifications-views-4fcfcf-followers-friends-notifications-views.md).
  — Claude (AI), 2026-08-03

- **CI conflict-resolver graphify refresh now does LLM semantic extraction**:
  after an auto-resolved merge, `resolve-pr-conflicts.yml` runs
  `graphify extract` + `cluster-only` with whichever Claude credential the
  repo has (`ANTHROPIC_API_KEY` → claude API backend, else
  `CLAUDE_CODE_OAUTH_TOKEN` → claude-cli backend, sonnet), so content new to
  the merge is semantically indexed in CI instead of waiting for a local run.
  Unchanged content is served from the tracked content-addressed semantic
  cache (new CI-paid blobs are committed back), and the step falls back to
  the old AST-only `graphify update` when no credential exists or extraction
  fails. Staged refresh outputs get the same best-effort secret scan as
  resolved files. — Claude (AI), 2026-08-03

- **Thingtime Messenger** (`/messages`): a full chat platform inside the app —
  Slack-style **Spaces** (communities with channels, sidebar sections, topics,
  invites, threads) and FB-style **Chats** (DMs, groups, nicknames, message
  requests bucketed follower/unknown) behind one mode toggle. Everything is a
  thing: nine new dedicated-endpoint kinds (`chat`, `chat-member`,
  `chat-message`, `chat-section`, `community`, `community-member`,
  `community-invite`, `custom-emoji`, `follow`) with membership enforced in
  `api/utils/messenger/` and the generic `/api/v1/things` paths refusing them.
  Reactions reuse the post reaction store + unique index and add a
  `custom:<emoji id>` token namespace for uploaded gif/webp emojis (≤512KB
  data URIs, the avatar pattern). Read receipts are per-member forward-only
  high-water marks with a parity privacy setting (off = neither share nor
  see); unread counts skip system messages and muted chats; new-message Lopu
  toasts + nav badge ride a visibility-aware poll (4s open chat / 15s list /
  25s global). 23 new documented endpoints (docs registry = Nitro
  registration), 6 new rate-limit buckets, 7 new partial/thread indexes, and
  `scripts/verify-messenger.mjs` (100 live-API checks, including 14
  regressions locked in from the pre-merge adversarial multi-agent review —
  community-gated channel adds, a generic-DELETE wall for messenger kinds,
  community-leave channel revocation, ex-owner role reset, sealed DM member
  verbs, request-walled group invites, receipt-free pending reads, and
  cursor/limit fixes). Detailed note:
  [PR #174](../PRs/174-thingtime-messenger-platform-thingtime-messenger-spaces-chats.md).
  — Claude (AI), 2026-08-03

- **/admin dashboard + subscription tiers + ownership links** (stacked on the
  PAT × app-namespace tree): admin-gated `/admin` page (Users / Apps / System
  tabs) managing every user and app — subscription tiers (free/plus/pro/payg;
  payg = metered, no hard caps) with per-field admin overrides (`null` =
  unlimited), quota enforcement wired through the tiers (whole-app storage,
  app registration, and PAT mint caps), platform-level app suspension
  (`crystal.revokedAt` checked at
  the `resolveAppToken` choke point + live-session sweep), and many-to-many
  ownership links (`account-link` things): owned accounts appear in the
  switcher's "Owned accounts" and are assumable without credentials
  (`POST /api/v1/auth/accounts/assume`), app links grant co-management. New
  protected kinds `subscription` + `account-link`; 7 new documented endpoints;
  guard smoke tests; `test:subscriptions` unit suite; live suite
  `scripts/verify-admin-subscriptions.mjs` (38 checks, needs
  `TT_VERIFY_ADMIN_USER`/`TT_VERIFY_ADMIN_PASS` of an env-admin). See the
  detailed PR note in `PRs/`. — Claude (AI), 2026-08-02

### Performance

- **PostCard's `React.memo` actually bails now** (TODO #12): `PostList` passed
  a fresh per-card arrow for `onChanged`, so every engagement event / scroll
  re-render repainted every card in the column. `PostCard`'s contract is now
  `onChanged(id, next)` and `PostList` passes the consumers'
  `useCallback`-stable `handlePostChanged` straight through (Feed and
  ProfilePage reach PostCard through `PostList`, so they were already stable).
  Live-verified: reactions, comments, and both consumers behave identically
  — Claude (AI), 2026-07-21.

  Every other `PostCard` consumer was migrated to the two-argument contract in
  the same change: `routes/thing.tsx`, `routes/post.tsx`, `routes/media.tsx`
  and `components/Search/SearchPage.tsx` each took `(change)` only, so after
  the signature change they bound `change` to the post **id string** and wrote
  it into state in place of the post — `/thing/:id`, `/post/:id`, `/media/:id`
  and search results would have blanked out on any react/comment/share/delete.
  The three route handlers now take `(id, change)` and ignore changes addressed
  to a different post; SearchPage drops its per-card wrapper and passes the
  already-stable `updateResultPost` straight through, which extends the memo
  win to search — Lopu, 2026-08-28.

  Six `onChanged` call sites *inside* `PostCardImpl` were still on the old
  one-argument contract and were fixed in the same pass: `handleEditSave`'s
  optimistic text write and its failure revert (L1180/L1185),
  `handleVisibilityChange`'s optimistic flip, server reconcile and revert
  (L1199/L1203/L1208), and the full-composer edit's `onPosted` (L1566). Each
  passed the change into the `id` slot, so every consumer compared an id string
  against a function/post object, matched nothing and dropped the update: on
  feed, profile, search and the three routes, **editing a post's text or
  changing its privacy showed a success toast while the card kept rendering
  stale content** until the next refetch. Now all 17 card-level calls address
  `post.id` — Lopu, 2026-08-28.

  Correction to an earlier note in this entry: the stale handlers were *not*
  invisible to the type checker. Parameter bivariance does not apply here —
  neither `string` nor `PostChange` is assignable to the other, so `tsc` rejects
  the swap even with `"strict": false` (verified against the repo's exact
  compiler flags). CI genuinely saw all six: the run for the superseded head
  `4f44384` logged
  `PostCard.tsx(1180|1185|1199|1203|1208|1566): error TS2554: Expected 2
  arguments, but got 1` and summarised `Typecheck ratchet WARNING: 144 tsc
  errors vs baseline 143 (+1). This check is non-blocking.` The gap is that the
  ratchet is deliberately advisory (`ci: make typecheck ratchet warning-only`),
  so a real regression annotates and still goes green — worth revisiting as its
  own change, not silently here — Lopu, 2026-08-28.

  Those six are fixed as of `c8cbab7`, whose CI run reports `Typecheck ratchet:
  138 errors, DOWN from baseline 143 🎉`; base `261072a` measures the same 138
  with a byte-identical error set, so this change is exactly type-neutral. That
  comparison also sharpens the point above: the superseded head's true
  regression was **+6**, not the +1 the ratchet printed — develop had
  independently dropped 5 errors and the stale 143 baseline netted the two off.
  The confirmed number is now locked in
  (`node scripts/typecheck-ratchet.mjs --update-baseline`, 143 → 138), so that
  masking headroom is gone; a ratchet that diffed error *identities* instead of
  totals would close the remaining gap and stays worth doing as its own change,
  not here — Lopu, 2026-08-28.

  Both halves of the fix are now pinned by `test:feed-contract`
  (`app/components/Feed/postCardChangeContract.test.ts`): every post-level
  `onChanged?.()` call must address `post.id` (and every comment-level
  `onChanged()` call `comment.id`), and no PostCard consumer may bind
  `onChanged` to an inline closure. tsc covers the arity but not which id a call
  addresses — a wrong id compiles, matches no post in any consumer and silently
  drops the update — and nothing at all caught a consumer re-introducing the
  per-card arrow, which is the original TODO #12 regression. Verified by
  mutation: reverting the prop to one argument, mis-addressing a call site, and
  restoring PostList's closure each fail the suite — Lopu, 2026-08-28.

  That guard had a gap in the one place this change actually regressed. Both
  call-site checks read the id out of `onChanged(<id>, …)`, so they only ever
  saw calls that *have* a second argument: a site reverting to the old
  one-argument shape stopped being counted rather than failing, and the
  remaining sites still all said `post.id`. That is precisely the shape of the
  six regressions above, and the only thing that catches it — tsc's TS2554 — is
  reported by the deliberately non-blocking ratchet, so it ships green. Each
  test now also counts raw `onChanged` call sites and asserts every one is
  addressed. Verified by mutation on top of the existing cases: dropping the id
  from a post-level call (17 sites, 16 addressed) and from a comment-level one
  (5 sites, 3 addressed) each failed, where both passed before
  — Lopu, 2026-08-28.

### Fixed

- **PR #99 persisted-state, CSP, and registration-body hardening**: persisted
  Thingtime functions are no longer serialized or revived with `eval`; Dates
  use explicit tags so ordinary date-like strings retain their type; Vite and
  Vercel now share a CSP without `unsafe-eval`; and public registration caps
  request bodies at 16 KiB while continuing to use the IP-based
  `auth.register` limiter already merged in PR #167. The pre-paint theme and
  environment title boot moved to a same-origin external script so they still
  run under the policy; generated design prototypes retain their required
  runtime compiler and unpkg access through a path-scoped compatibility policy
  that never applies to the app shell. See the
  [PR #99 implementation note](../PRs/99-claude-eval-csp-hardening--persisted-state-csp-register-body-cap.md).
  This consolidates the useful work from closed PRs #94, #96, #98, #103, and
  #106 plus stacked PR #102; open cross-tab PR #92 remains a separate feature.
  — Claude (AI) + Codex (AI), 2026-08-08

- **Sync main→develop fallback PR is now PAT-authored**: the **Sync main into
  develop** workflow's "Open (or reuse) the sync PR" step used `GITHUB_TOKEN`,
  which failed outright while the repo blocked Actions-created PRs — and even
  with that setting enabled, a `GITHUB_TOKEN`-created PR triggers no workflows
  (GitHub anti-recursion), so the sync PR would sit with no Web CI/CodeQL
  checks. The step now uses the same
  `SYNC_BRANCHES_PAT || CONFLICT_RESOLVER_PAT` chain as the checkout/push path
  and fails loudly when neither secret exists instead of degrading to a
  checkless PR. — Claude (AI), 2026-08-08
- **PRs that make themselves conflicted now get rescanned**: a push to a PR's
  head branch can create a conflict (the resolver deliberately ignores
  `synchronize` to avoid self-loops), and with no follow-up push to the base,
  the PR sat unresolved indefinitely — observed on the resolver's own PR #173.
  Every branch push already spawns a detect run; it now also scans the open PR
  _from_ the pushed branch, and the handoff dispatches under each conflicting
  PR's base branch instead of the pushed ref. Self-terminating: the resolver's
  own resolution push finds its PR mergeable and no-ops.
  — Claude (AI), 2026-08-06

- **Born-conflicting PRs now actually trigger the conflict resolver**: GitHub
  creates no `pull_request` workflow run for a PR that opens CONFLICTING (no
  merge ref exists), so the resolver's `pull_request: [opened, reopened]`
  trigger was a silent no-op for exactly the case it was added for (verified
  empirically on a canary PR). Replaced with `pull_request_target` routed
  through the existing detect→handoff→dispatch hop — API-only in the target
  context, no PR code checkout, resolve job excluded for that event.
  — Claude (AI), 2026-08-03

- **Multi-emoji reaction tokens render in full on the react button**: the
  merged reaction control truncated every token to its first grapheme, so a
  🤣🤣🙌💀💦 reaction looked like 🤣; posts and comments now show the whole
  token. — Claude (AI), 2026-08-03
- **Mobile nav controls no longer sit under the commander pill**: the
  nav-right section (bell, username) stacks above the absolutely-positioned
  search pill and the pill reserves room for the bell, so those controls are
  tappable on phones. — Claude (AI), 2026-08-03

- **Index bootstrap recovery after PRs #159/#161**: failed boot-time
  `ensureIndexes()` work no longer caches a rejected promise for 60 seconds.
  The next explicit bootstrap caller retries immediately, while hot request
  paths remain isolated from the index battery; rate-limit and index-warmup
  diagnostics/checklists now describe their independent failure paths.
  — Codex (AI), 2026-07-30
- **Fresh worktrees now bootstrap complete pnpm dependency links**: Codex
  worktree carryover no longer copies large, partial `node_modules` symlink
  trees that can leave ESLint/Vite wrappers without their packages. A shared
  dependency check now repairs links from pnpm's store and runs automatically
  before Remix dev, build, and lint commands. — Codex (AI), 2026-07-30

- **PR #69 final-review hardening round**: a multi-agent review of the unified
  /search + profile/feed branch surfaced a batch of merge-blocking issues, all
  fixed here — Claude (AI), 2026-07-17:

  - **Advanced filters no longer 400 + wipe results on numeric values**: the
    query builder's default `contains` operator coerced `4`/`true`/`null` to
    real types, which the server rejects for text-only operators, clearing the
    visible feed. `contains`/`startsWith`/`endsWith` now keep the raw string.
  - **Composer no longer destroys a user's `tmp` things**: seeding the thingtime
    draft replaced the whole `tmp` store branch; it now prunes only prior
    composer sessions and preserves any user-authored `tmp` keys.
  - **Untrusted schema render can't paint a full-viewport overlay**: the Chakra
    thing renderer allowed arbitrary `position` CSS, enabling a clickjacking /
    phishing overlay on the schema-browse page. Out-of-flow positioning
    (`fixed`/`absolute`/`sticky`) is now stripped at every nesting level.
  - **`/api/v1/email/config` is dev/preview-only**: the endpoint exposed SES
    region, sender identities, and the test-recipient email with no auth; it now
    gates on `shouldShowDevVerificationLink()` like its sibling `test-otp`.
  - **Collection→things migration no longer drops writes that raced an earlier
    pass**: the delete guard compared fresh legacy data only to the batch
    snapshot, so a retry deleted newer legacy writes while the thing kept stale
    data. It now reconciles against what the destination twin actually reflects
    and preserves the destination's shareId when rebuilding.
  - **Data-crystal keys reject prototype accessors**: `__proto__` matched the key
    grammar and was silently dropped by `out[key] = …` (a contract violation);
    it now fails loudly, consistent with the render-tree sanitizer.
  - **/search and feed Advanced filters agree on relevance-without-text**:
    `/search` sent `sort=relevance` with an empty query (server 400); it now
    drops to server-pick like the feed panel does.
  - **Re-clicking Search with an unchanged Advanced draft refetches** instead of
    silently no-op'ing on React's identical-state bail-out.
  - **`/verify-email` renders real copy for crafted `state` params** (own-property
    lookup instead of a prototype-chain hit that blanked the card).
  - **Password-reset confirm is now IP-throttled** (`auth.passwordResetConfirm`),
    and a few PR-introduced `tsc` errors (schema browse cursors, migration
    fail-reason narrowing) were cleared.

- **/search no longer hijacks navigation or searches uninvited**: a search
  resolving after the user already left the page used to replace-navigate
  them back to `/search` (the post-search `?q=` URL sync); it now only syncs
  the URL while the page is still mounted. Entering `/search` also no longer
  auto-fires a search — only explicit deep links (`?q=` from Commander,
  `?schema=` from /schemas) auto-run; plain visits paint last-cached results
  without a refetch, and a fresh visit shows an invite empty state instead of
  "Nothing matched". The input's rainbow ring also renders at full strength
  from the first frame (new `Rainbow` `instant` prop) instead of fading in
  over ten seconds. Review hardening: the URL sync also respects pending
  departures to loader-bearing routes and Back within /search (location-key +
  navigation-idle guards), Commander re-running a cache-restored query fires
  a real search (echo guard now tracks the last synced q, not live input),
  failed/aborted searches keep the invite state and can't poison Load more
  pagination, and a dead `?schema=` link strips itself without firing an
  unrequested fallback search. — Claude (AI), 2026-07-16

### Changed

- **One exact logical-byte accounting model across Thingtime**: account usage
  now comes only from the protected subscription ledger and is enforced on
  every supported customer-content writer in the same Mongo transaction as
  the content. App data moves the account, whole-app, and per-app-user scope
  counters from one canonical UTF-8 JSON measurement without double-counting
  the account total. Legacy user usage values are ignored and removed during
  the idempotent storage migration; explicit legacy allowances become real
  overrides. APIs and UI now expose a canonical `storage` projection with
  `ready`, `reconciling`, or `unavailable` status, preserve flat fields only as
  derived compatibility aliases, show exact byte counts, and never present an
  unavailable ledger as zero. Protected envelopes, transactional
  reconciliation, full-source compare-and-swap migration, global lease
  fencing, app lifecycle guards, and focused race/malformed-ledger tests close
  the previously independent and bypassable counter paths. See PR #170's
  detailed note in `PRs/`. — Codex (AI), 2026-08-07

- **PR conflict-resolution models are now an admin-managed waterfall**:
  the resolver hard-defaults to Claude Code's `default` model, then reads the
  public `Thingtime.PRConflictAutoResolverModelWaterfall` setting and applies
  its strictly allowlisted order through Claude Code's native model fallback
  chain at max effort. Admins can add, remove, and drag Fable 5, Opus 5, and
  the required default fallback in Settings; anonymous callers can read the
  public projection, while every write is re-authorized server-side. Invalid,
  empty, or unavailable remote config fails safely back to `default`.
  — Codex (AI), 2026-08-07

- **App-data now has real allowances at both scopes**: every registered app
  stores a server-owned 5 GiB aggregate allowance/usage counter plus a 50 MiB
  per-app-user allowance. Namespace writes reserve both guarded ledgers,
  deletes refund both, `/api/v1/app-data/usage` reports used/allowance/remaining
  for each, and `/api/v1/apps` exposes the developer's aggregate status without
  allowing `/apps/update` to raise it. The idempotent
  `backfill-app-storage-allowances` migration write-fences legacy apps,
  reconciles user ledgers, and initializes aggregate usage last. — Codex (AI),
  2026-08-02

- **Repository AI guidance now has one canonical source**: unique rules from
  the former root `AGENTS.md`, `CLAUDE.md`, and `CODEX.md` now live in
  `AI_ALL.md`; the standard Codex and Claude filenames are relative symlinks to
  it so every checkout and tool reads the same policy. — Codex (AI), 2026-07-30

- **Feed things render natively** (`ThingView`): thingtime posts mount the real
  Thingtime component — right-click context menu, collapse, and view⇄edit
  toggling — over a sandboxed store, defaulting to view mode. Things resolving a
  kind renderer (a `render:` prop, explicit kind, or structural match — first
  that adapts wins) or an Editor.js `rich-text` value render through that
  renderer by default, with a corner icon flipping back to the Thingtime tree.
  Untrusted feed/search data is fenced: an explicit safe-kind allowlist, every
  `href`/`src`/`url()` sink scheme-guarded (`safeUrl`/`safeCssUrl`), the chakra
  path + `window.meta` writes disabled, Cmd+Z contained so it can't corrupt the
  viewer's real tree, and large things bounded (collapse + scroll box). Detail
  in `PRs/69-…`. — Claude (AI), 2026-07-15
- **Everything is a thing, for real now**: users, themes, feed algorithms, and
  waitlist entries are stored in the `things` collection as protected system
  kinds (`user`/`theme`/`feed-algorithm`/`waitlist`, plus seeded `schema`
  things for every builtin kind). Public payloads live in `crystal`; secrets
  (emails, password hashes) are BinData under the root `secure` field so the
  search text index can never tokenize them; uniqueness rides BinData
  `uniqueKeys` (PII hashed). Reads are dual-era (things first, frozen legacy
  collections as fallback) and admin migrations under `/api/v1/admin/migrations`
  convert each legacy collection idempotently. Legacy ids are preserved as
  thing shareIds so sessions, rosters, ownerId joins, share links, and active
  theme/algorithm pointers keep working unchanged. FUNDAMENTALS §3 rewritten.
  Details in TODO/claude-todo/22-everything-is-a-thing-collections.md.
  — Claude (AI), 2026-07-12

### Added

- **Public sign-up rate limit (`auth.register`)**: POST /api/v1/auth/register is
  now throttled per IP (default 10 per 15 minutes, admin-tunable like every
  rule) before any work runs. Registration was the one unauthenticated mutating
  auth route with no limiter — each attempt burns a bcrypt hash, a success
  emails an arbitrary address, and since PR #162 a broken-index state re-runs
  the ensureIndexes battery per attempt; blocked requests now 429 before
  reaching any of that. — Claude (AI), 2026-07-30

- **Atomic service-account quotas**: `GET|POST /api/v1/things/quota` stores one
  private deterministic `data` Thing per service owner + key and atomically
  reserves daily work, grants rolling-window permits, releases unused slots,
  and resets daily usage without cancelling in-flight identities. The route
  accepts only live service-purpose credentials, pins policy on first reserve,
  uses server time, scopes every mutation by owner, and fails closed when
  storage is unavailable. Official API docs, auth smoke coverage, and focused
  policy/rollover/idempotency tests ship with it. — Codex (AI), 2026-07-19

- Added the standalone consent-first Thingtime MCP foundation under `MCP/`:
  MCP desktop hosts can explicitly stage their current chat, user-approved
  ChatGPT/Claude exports and a portable app manifest normalize into one schema,
  allowlisted local attachments are copied into private staging, credential-like
  metadata is redacted, and relational `ai-chat`/`ai-chat-message` ThingtimeDB
  records can be previewed without writing to the platform. Details in
  [`PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md`](../PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md).
  — _Codex (AI), 2026-07-13_

- Extensible data: every `things` doc now carries a schema-free top-level
  `extended` property — any JSON up to 512KB, stored and returned exactly as
  given, never validated, structured-searchable, or interpreted;
  replace-on-write (`null` clears), threaded through create/upsert/patch and
  both public projections, with one reserved key (`tt:textLanguage`, the text
  index's language override). Crystals are now optionally schema-less too:
  omitting `thingtime` on create defaults to `["data"]`, so a bare
  `{ crystal: {…} }` behaves like an extended-style field bag while staying
  /search-able. — Claude (AI), 2026-07-12
- Ported the stranded PR #52/#35 email + auth work onto the unified data
  model: the owned email layer (`api/utils/email/` — outbox `email_messages`
  rows for every send, suppression/unsubscribe checks, SES or console
  delivery, `GET /api/v1/email/config`, dev/preview `POST /api/v1/email/test-otp`),
  password reset (`POST /api/v1/auth/password-reset` + `/confirm` — probe-proof
  neutral responses, single-use 1h tokens, revoke-all-sessions on rotation,
  per-IP `auth.passwordReset` rate limit, `/reset-password` page), and opt-in
  email 2FA (`GET/POST /api/v1/auth/two-factor`, two-step
  `POST /api/v1/login { challenge, code }` with hashed attempt-capped OTPs in
  `authOtps`, per-IP `auth.login` rate limit, Settings → Security toggle, login
  form code step). Also ports the `/verify-email` landing page the emailed
  verification links point at. — Claude (AI), 2026-07-12
- `/search` page + `POST/GET /api/v1/things/search`: a Commander-style search
  over every visible thing — whitelisted MongoDB operator grammar (nested
  all/any groups, bounded primitives only, escaped-literal text ops), ranked
  text search via a weighted wildcard text index, new free-form `data` and
  user-authored `schema` crystal schemas, search-by-schema prefill, a pinned
  Commander "Search things" row, and a `things.search` rate-limit window.
  Details in
  [PRs/63](../PRs/63-claude-search-page-mongodb-query-154eb4--search-page-query-builder-ranked-text-search-by-schema.md).
  — Claude (AI), 2026-07-12
- Replaced the unfinished `/raw` MongoDB dump with an admin-only no-code Query
  Workbench: nested filters, typed BSON values, projections, sorting, bounded
  find/count/distinct/index/stats tools, read-only aggregation pipelines,
  execution plans, cancellation, request previews, and JSON/table/CSV results.
  Server-side allowlists, complexity/time/response caps, protected-field probe
  prevention and redaction, blocked write/server-JavaScript stages, and
  fail-closed rate limiting keep the tool read-only and bounded. Details in
  [`PRs/64-codex-mongodb-query-builder--add-no-code-mongodb-query-workbench.md`](../PRs/64-codex-mongodb-query-builder--add-no-code-mongodb-query-workbench.md).
  — _Codex (AI), 2026-07-12_

- Unified the data model so posts, comments, reactions, and shares are all one
  root **Thing** shape: sub-schemas apply through the `thingtime` array of
  schema ids, payloads live under `crystal`, and every doc in every collection
  now stores its root-level `schemaVersion`. Added `GET /api/v1/things`
  (read/list), `POST /api/v1/things/update`, `GET /api/v1/schemas`, a `/schemas`
  browser page with an admin Database-migrations panel, and admin-only
  schema-version migration endpoints (`/api/v1/admin/migrations*`) gated by the
  admin role (`meta.admin` flag or the `ADMIN_USERNAMES` allowlist); the
  previously unauthenticated `mongodb/raw-results` dump is now admin-only. Legacy wire shapes stay
  byte-compatible and reads merge v1 embedded data until the idempotent
  `things-v1-to-v2` migration runs. Round 2: the stored visibility enum became
  a generic `acl` permission array (tt: grants plus "-"-prefixed exclusions,
  most-specific entry wins — e.g. `["tt:all","-tt:user/somebody"]`), with the
  legacy names still accepted and derived, and `/api/v1/things` grew the full
  verb set (GET read/list, POST create, PUT upsert, PATCH merge, DELETE).
  Merged origin/main (multi-emoji reactions, relational comments, meta.admin
  role system, account switcher) and reconciled onto the unified model; a
  post-merge adversarial security review then fixed 5 issues (a listThings acl
  leak of private shares, a reaction-cap DoS bypass on the generic endpoint,
  missing rate limits on /things, and migration id-squat data loss).
  Details in
  [`PRs/59-claude-unified-thing-crystal-schemas--everything-is-a-thing.md`](../PRs/59-claude-unified-thing-crystal-schemas--everything-is-a-thing.md).
  — _Claude (AI), 2026-07-10_
- Added the Thingtime Embed SDK: a verified single-file minified IIFE with
  JSON-only Shadow DOM mounts, shared get/set/subscription and undo/redo state,
  a responsive injected popup, a first-party full-editor/save bridge, public
  cross-origin reads, version-safe `kind: 'embed'` persistence, and an
  interactive safety-canary demo. See the
  [embed guide](../docs/THINGTIME_EMBED.md) and
  [PR 57 notes](../PRs/57-codex-thingtime-embed-sdk--share-thingtime-through-a-single-file-embed-sdk.md).
  — _Codex (AI), 2026-07-10_

- Added `docs/email-owned-architecture.md`, a phased plan for owning
  Thingtime email end-to-end with a self-hosted SMTP path, Mongo-backed queues
  and events, stream separation, sender-reputation warm-up, bounce/complaint
  handling, one-click unsubscribe, abuse contacts, security controls, and
  compliance requirements. — _Codex (AI), 2026-07-10_
- Updated the Electron release workflow trigger so merges that modify
  `.github/workflows/electron-release.yml` also spawn the release workflow,
  covering workflow-only release pipeline fixes. — _Codex (AI), 2026-07-08_
- Updated the Electron release workflow to run on Node 24 so the Remix/Nitro
  bundle build matches the app's declared `node: 24.x` engine during
  post-merge GitHub Releases. — _Codex (AI), 2026-07-08_
- Added a main-branch GitHub Actions release workflow for the Electron app. On
  pushes to `main` that change `electron/**`, it builds the macOS bundle,
  creates an `electron-v<base>+build.<run-number>` tag, generates GitHub release
  notes, and uploads the bundle assets while leaving the source base version
  unchanged. Electron packaged builds now store that CI metadata so update
  checks can compare build-metadata releases correctly. Details in
  [`PRs/42-codex-electron-remix-app--add-electron-desktop-app-shell.md`](../PRs/42-codex-electron-remix-app--add-electron-desktop-app-shell.md).
  — _Codex (AI), 2026-07-08_
- Added Codex-style Electron macOS window chrome: the native titlebar is hidden,
  traffic lights sit over the web surface, and the top nav/drawer reserve the
  titlebar control area so the app feels flush with the window edge. — _Codex
  (AI), 2026-07-08_
- Added Electron update-check/download settings with a per-install auto-check
  toggle at `thingtime.settings.electron.${sessionHash}AutoUpdateEnabled`, plus
  a GitHub release resolver that fetches the latest `Electron App Release`
  macOS bundle asset into `~/Downloads` and a local installer that registers
  `~/Applications/Thingtime.app` for Spotlight/Raycast discovery. — _Codex
  (AI), 2026-07-08_
- Added an Electron desktop URL switcher that stores the selected destination
  at `thingtime.settings.electron.${sessionHash}URL`, auto-loads that saved URL
  on launch, and adds desktop menu fallbacks for bundled/prod loading. —
  _Codex (AI), 2026-07-08_
- Added a root `electron/` desktop package that rebuilds the `remix/` Vite
  client and Nitro server with the Node server preset, stages the output for
  Electron, and packages an app shell that starts the bundled Nitro server on
  loopback before opening the desktop window. — _Codex (AI), 2026-07-08_
- 📰 **Feed, feed algorithms, profiles + settings**: new Facebook-style `/feed`
  page rendering public things by type (text / image / marketplace posts with
  reactions, comments, shares), an algorithm dropdown backed by per-user
  doomscroll-trained feed algorithms (create/branch/switch/save-session, new
  `feedAlgorithms` collection + `/api/v1/algorithms` family, active pick in
  `users.meta.activeFeedAlgorithmId`), minimalist filters (post type / circles /
  date), a full profile page (banner, bio, avatar, user posts feed, public view
  at `/profile/:username`, new `/api/v1/users/profile`) and a dedicated
  `/settings` page. Feed posts live in the `things` collection as `kind:'post'`
  docs behind the new `/api/v1/things` family (feed/user/react/comment/share/
  delete); seeding creates demo users, posts, reactions, comments and two demo
  algorithms through the same utils the routes use (FUNDAMENTALS §2). New API
  routes registered in `nitro.config.ts` + `server/routes/api/[...].ts`; API
  tests added under `things`/`algorithms`/`profile` groups. Full detail (data
  model, ranking maths, 20 adversarially-verified review fixes) in
  [`PRs/40-claude-feed-algorithms-profile-516506--feed-personal-algorithms-profiles-settings.md`](../PRs/40-claude-feed-algorithms-profile-516506--feed-personal-algorithms-profiles-settings.md).
  — Claude (AI), 2026-07-08

- Added compact one-line docs crumbs under each `/docs/api` endpoint title.
  The group crumb links/copies `/docs/api/:group#:docId`, while the endpoint
  crumb links/copies `/docs/api/:group/:docId`. — _Codex (AI), 2026-07-08_
- Added dedicated `/docs/api/:group` category pages and
  `/docs/api/:group/:docId` endpoint pages, while keeping the global
  `/docs/api#api-*` deeplinks. Endpoint copy-link buttons now copy a URL for
  the current view: global hash link, category hash link, or dedicated endpoint
  page. — _Codex (AI), 2026-07-08_
- Added grouped endpoint navigation to the `/docs/api` drawer: each API route
  now has its own deep-linkable submenu item under a group heading, and the API
  reference body/side index mirror those grouped sections. — _Codex (AI),
  2026-07-08_
- Updated `/docs/api` so platform examples use a tabbed code view, and all API
  docs snippets share the homepage developer-block styling with dark panels,
  line numbers, lightweight syntax colouring, and copy controls. — _Codex
  (AI), 2026-07-08_
- Added zero-env API fallback for fresh local/sandbox development: when local
  MongoDB/auth env is absent, Vite and Nitro forward same-origin API requests to
  `https://thingtime.com` with the same method, path, query, cookies, headers,
  and payload, rewriting upstream auth cookies for local HTTP. — _Codex (AI),
  2026-07-08_
- Added API self-documentation: every registered Thingtime API endpoint now has
  a matching `-docs` JSON route that responds to GET or POST, and `/docs/api`
  documents endpoint behavior, steps, payload/response examples, and curl,
  wget, Node.js, Python, and Ruby examples from the shared docs registry. —
  _Codex (AI), 2026-07-08_
- 🌈 **2026 design refactor**: adopted the Claude Design mockups
  (`docs/design/claude-design-mockup-v1` product UI + `claude-design-mockup-v2-fable`
  landing) across the whole app. New runtime theming system — every design token
  is a `--tt-*` CSS custom property (`app/theme/tokens.ts`, `ThemeHost`), with
  presets (Thingtime/Fable/Prism/Midnight), a Theming section in the settings
  modal, and a full Theme Studio at `/themes` (edit colours/fonts/general feel,
  save + share themes by link). New API: `/api/v1/themes` (+`/shared`, `/active`,
  `/delete`) and `/api/v1/waitlist`, with `themes`/`waitlist` collections and
  browser API tests. The front page is rebuilt to match the v2-fable landing
  (hero + waitlist, live `Content` demo card, use cases, ecosystem, dark
  developers section, back-the-launch, FAQ, confetti). Fonts (Space Grotesk /
  Hanken Grotesk / JetBrains Mono) now load from `index.html`, with a pre-paint
  theme snapshot script to avoid theme flash. Design token spec lives in
  [`docs/design/DESIGN_LANGUAGE.md`](../docs/design/DESIGN_LANGUAGE.md); PR
  details in
  [`PRs/32-claude-vigilant-moser--design-refactor-theming.md`](../PRs/32-claude-vigilant-moser--design-refactor-theming.md).
  — _Claude (AI), 2026-07-07_
- Dev runbook: local dev ports resolve through the shared
  `remix/scripts/worktree-ports.cjs` module (worktree-derived defaults;
  `TT_WEB_PORT`, `TT_HMR_PORT`, `TT_API_PORT` overrides) so secondary
  checkouts/worktrees run beside the canonical 9999/10000 pair. Originally
  shipped on this branch as `THINGTIME_VITE_PORT`/`THINGTIME_VITE_HMR_PORT`/
  `THINGTIME_API_PROXY_TARGET`; unified with main's system on merge.
  — _Claude (AI), 2026-07-07_
- Added `thingtime.settings.visual.bottomPadding`, which drives the native iOS
  footer bottom padding and the derived DevKit floating trigger bottom offset.
  Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-07_
- Added a committed `.githooks/post-commit` workflow that auto-commits
  `remix/.env.auto` after ordinary commits when that generated file changes,
  plus a root `install-git-hooks` script for `core.hooksPath` setup. — _Codex
  (AI), 2026-07-06_
- Added native iOS destination-drawer URL context menus: touch and hold any
  Thingtime/Vercel URL row to copy the URL, open it externally in the browser,
  or share it. Bumped the native build number to `7` for TestFlight. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-06_
- Updated the iOS TestFlight lane and runbook so App Store Connect individual
  API keys can leave `ASC_ISSUER_ID` blank, documented the supported-Xcode
  retry for App Store Connect `90534` upload rejections, and bumped/uploaded
  native build `3`. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-05_
- Added an iOS web destination drawer that opens from the left edge, fetches
  Vercel deployment options from `/api/v1/vercel/deployments`, and lets native
  builds switch the WebKit view between Thingtime.com, the configured build URL,
  and returned deployment URLs. — _Codex (AI), 2026-07-05_
- Added a drawer-based nav system (Claude-desktop style): edge-flush resizable
  drawer driven by `thingtime.settings.drawer.*` (open direction, top-level
  item limit with a faint “More” reveal, dynamic grouped second-level menu,
  click-and-hold drag reordering persisted to `userDrawerOrdering`, search
  button honouring `searchClosesDrawer`, sticky avatar opening a desktop
  centred settings modal / mobile slide-up sheet). Desktop hovers the trigger
  for a popup preview and pins to a split view; mobile shifts (never resizes)
  the page. Replaces the dead `ProfileDrawer`. Details in
  [`PRs/28-codex-service-account-api--drawer-based-nav-revamp.md`](../PRs/28-codex-service-account-api--drawer-based-nav-revamp.md).
  — _Claude (AI), 2026-07-05_
- Added the local Tailscale/Funnel hostname to Vite's allowed hosts and
  documented the Thingtime `:9999` local/Tailscale dev URLs. — _Codex (AI),
  2026-07-04_
- Added a `/tests` frontend API test harness with group filters, individual
  route checks, safe all-runs, optional mutating checks, and coverage for the
  current API route map. — _Codex (AI), 2026-07-04_
- Added a self-service service-account provisioning API that creates
  service-owned users, returns non-expiring bearer tokens, requires email
  verification within seven days, and grants a default 5 GiB storage allowance
  for backend integrations. — _Codex (AI), 2026-07-04_

### Changed

- Branch awareness no longer depends on a committed env file: `remix/.env.auto`
  is now untracked/gitignored and generated locally by
  `remix/scripts/pre-dev.sh`; the `.githooks/post-commit` auto-commit hook and
  the unreferenced legacy `remix/vercel.sh` are removed. Vercel deployments
  read the `VERCEL_GIT_COMMIT_REF` system env var (already preferred by
  `root-data.server.ts` at runtime), so previews stay branch-aware while
  `.env.auto` merge conflicts become structurally impossible. `pre-dev.sh` now
  warns instead of failing the Vercel build when the ref is missing. Existing
  checkouts with a locally modified `.env.auto` may hit a one-time
  modify/delete conflict when pulling this change — resolve by keeping the
  local file untracked (`git rm --cached remix/.env.auto`). Also routed
  `graphify-out/graph.json` through the graphify union merge driver via
  `.gitattributes`. — _Claude (AI), 2026-07-08_
- Moved PR-specific notes from `remix/PRs/` to the repo-root `PRs/`
  directory and updated changelog/runbook links to the new convention. —
  _Codex (AI), 2026-07-07_

### Fixed

- Login and registration now return standalone users to the last page they
  visited before entering auth, including query strings and hashes. The
  session-scoped destination is consumed only after success, auth/API/external
  targets are rejected, direct auth visits keep the existing `/` and
  `/welcome` fallbacks, and embedded account switching remains in place.
  Details in
  [`PRs/64-codex-mongodb-query-builder--add-no-code-mongodb-query-workbench.md`](../PRs/64-codex-mongodb-query-builder--add-no-code-mongodb-query-workbench.md).
  — _Codex (AI), 2026-07-12_

- Fixed Editor.js autosave echoes remounting the active editor and stealing
  focus after the asynchronous save/parent echo. Changed parent values now
  reach the pending-echo reconciliation path before skipped intermediate
  signatures are retired, so ordinary local echoes preserve the Editor.js
  instance while genuine external replacements still refresh it. Added focused
  coverage for the changed-signature echo case. Details in
  [`PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md`](../PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md).
  — _Codex (AI), 2026-07-11_
- Fixed Editor.js persistence and duplicate toolbox entries. The List-v2
  Checklist alias is hidden while the compatible legacy Checklist tool remains,
  Editor.js snapshots are emitted in change order, and Thingtime now serializes
  only the latest revision after a 350ms idle window (with a 2s maximum wait)
  instead of serializing the whole object during every keystroke. Edit/history
  events remain immediate, LocalForage writes cannot overlap, lifecycle flushes
  cover background/navigation, and pre-hydration placeholder state is never
  persisted. Removed per-keystroke full-object logging, React-state queue churn,
  and unbounded debug snapshots from the same hot path. Details in
  [`PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md`](../PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md).
  — _Codex (AI), 2026-07-11_
- Fixed Editor.js multiline tool textboxes treating empty internal lines as
  block boundaries. Quote, warning, image-caption, and embed-caption fields now
  keep Backspace/Delete and arrow-key editing inside the active textbox at
  internal line boundaries, while genuine field boundaries, native inputs, and
  ordinary paragraph, heading, list, and checklist block navigation remain
  unchanged. Dynamically added Editor.js fields receive the same guard. Details
  in [`PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md`](../PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md).
  — _Codex (AI), 2026-07-11_
- Fixed Editor.js chrome being clipped by the Thingtime atomic-value scroll
  wrapper. Rich-text values now keep floating toolboxes visible, wide editors
  reserve an in-card gutter for both the `+` and six-dot controls, and narrow
  editors retain Editor.js's mobile bottom-sheet layout. Header blocks now use
  an explicit H1-H6 scale in edit mode and semantic heading elements with the
  same scale in view mode, while validated Style Tune sizes still override the
  defaults. Details in
  [`PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md`](../PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md).
  — _Codex (AI), 2026-07-11_
- Fixed the Thingtime value editor jumping between its inline string control
  and Editor.js after Enter/focus/save. Primitive strings now stay plain;
  Editor.js is a persistent `rich-text` block datatype with content-preserving
  String ↔ Editor.js context-menu conversions and native-payload detection.
  Rich-text view rendering now uses the same allowlist sanitizer during SSR
  and hydration, with bounded detection/rendering and safe URL protocols for
  hostile or oversized stored documents.
  Details in
  [`PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md`](../PRs/53-claude-nested-data-viewer-concepts-1ebbbe--nested-data-viewer-concepts-kind-renderers.md).
  — _Codex (AI), 2026-07-10_
- Fixed Electron release packaging on GitHub Actions by giving the Electron
  package explicit repository metadata, preventing electron-builder from
  crashing after producing macOS assets when it cannot infer the GitHub repo
  from the runner checkout. — _Codex (AI), 2026-07-09_
- Aligned the Electron desktop titlebar and drawer with the Codex-style macOS
  layout: compact drawer/home/search controls now sit in the titlebar, the
  titlebar stays at the compact Electron height, the control row no longer
  shifts when the drawer opens, the drawer starts directly with menu items,
  inactive commander search no longer occupies titlebar space, and the topbar
  drag region covers the inner nav layers. Details in
  [`PRs/42-codex-electron-remix-app--add-electron-desktop-app-shell.md`](../PRs/42-codex-electron-remix-app--add-electron-desktop-app-shell.md).
  — _Codex (AI), 2026-07-08_
- Inset the Electron titlebar drawer trigger and home affordance past the
  macOS traffic-light controls, and restored top-strip window dragging by
  keeping only real interactive controls marked as no-drag. Details in
  [`PRs/42-codex-electron-remix-app--add-electron-desktop-app-shell.md`](../PRs/42-codex-electron-remix-app--add-electron-desktop-app-shell.md).
  — _Codex (AI), 2026-07-08_
- Tightened the native iOS WebView footer bottom padding so the account footer
  no longer leaves a large blank tail at full scroll, and re-clamped the DevKit
  floating trigger against native safe-area values so saved positions stay fully
  visible above the home indicator. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-06_
- Fixed the iOS WebKit bottom-scroll nav disappearance by rendering the fixed
  web chrome outside the scrollable `Main` layout container, disabling native
  WKWebView rubber-band bounce, removing the native bottom content inset that
  created a fake scroll range, and giving the native web footer real CSS bottom
  padding above the home indicator. Bumped the native build number to `9` for
  TestFlight. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-06_
- Fixed the remaining iOS WebKit bottom-scroll nav overlap by keeping the
  native `WKWebView` below the top safe area instead of full-screening it
  behind the status bar, while preserving the bottom safe-area/footer inset.
  Bumped the native build number to `8` for TestFlight. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-06_
- Kept the iOS WebKit nav below the native status area at the bottom scroll
  limit by offsetting the fixed nav layer with the native safe-area top value
  instead of padding inside a `top: 0` layer, and hardened the native safe-area
  resolver against full-screen `WKWebView` inset edge cases. Bumped the native
  build number to `6` for TestFlight. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-06_
- Tightened the iOS WebKit safe-area follow-up: the native shell now pushes
  stable safe-area CSS variables into every loaded page, reserves a larger
  bottom scroll inset for the footer, and bumps the native build number to `5`
  for the next TestFlight build. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-06_
- Fixed iOS WebKit/mobile drawer polish from TestFlight: the native
  left-edge swipe recognizer no longer blocks taps on the web drawer icon, the
  collapsed drawer trigger has an edge-to-edge hit target, footer scrolling gets
  bottom safe-area breathing room, and WKWebView overscroll now uses the page's
  white background instead of showing black. Bumped the native build number to
  `4` for the follow-up TestFlight build. Details in
  [`PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md`](../PRs/30-codex-ios-deployment-url-picker--add-ios-web-destination-picker.md).
  — _Codex (AI), 2026-07-05_
- Made the compact footer environment selector text flush-left with the footer
  column and vertically centered by replacing the native select with a custom
  menu button. — _Codex (AI), 2026-07-03_
- Made the footer environment selector default to `Current Tab` per browser
  origin, added a current branch deployment option, and reset status rows to
  checking immediately when the target environment changes. — _Codex (AI),
  2026-07-03_
- Aligned the compact footer environment selector with the status rows, restored
  browser scroll position after reloads via React Router scroll restoration, and
  loaded ignored local env files into the Nitro/Vite dev launcher so localhost
  MongoDB status checks can see configured credentials. — _Codex (AI),
  2026-07-03_

### PR #26 - Environment-Aware Footer Status Checks

Detailed PR notes:
[PRs/26-codex-migrate-remix-to-nitro--add-environment-aware-footer-status-checks.md](../PRs/26-codex-migrate-remix-to-nitro--add-environment-aware-footer-status-checks.md)

### Added

- Added `/docs` and `/docs/design` browser routes with a Shopify-style docs
  layout, mockup navigation, and full-screen previews for the PR #25 design
  bundles. — _Codex (AI), 2026-07-03_
- Added an environment-aware footer status selector for this tab, local,
  development, staging, and production targets, with compact Nitro API,
  frontend, Vercel, and MongoDB checks. — _Codex (AI), 2026-07-02_

### PR #24 - Nitro React Router Migration

Detailed PR notes:
[PRs/24-codex-migrate-remix-to-nitro--migrate-remix-app-to-nitro-and-react-router.md](../PRs/24-codex-migrate-remix-to-nitro--migrate-remix-app-to-nitro-and-react-router.md)

### Changed

- Migrated the app runtime from Remix to a Nitro server plus React Router
  non-framework Vite client, with PM2 running Vite on port 9999 and Nitro on
  port 10000. — _Codex (AI), 2026-07-02_
- Added Vercel output verification for the Nitro build so deployments must
  include the generated Vite shell before the build is accepted. — _Codex (AI),
  2026-07-02_
- Added a Vercel project config override so preview deployments use the Nitro
  build command instead of the previous Remix builder preset. — _Codex (AI),
  2026-07-02_
- Added exact pnpm release-age exceptions for the locked `rolldown@1.1.4`
  packages pulled by Vite 8.1.2 so Vercel preview installs can keep the latest
  Vite stack without disabling the broader supply-chain policy. — _Codex (AI),
  2026-07-02_
- Approved pnpm dependency build scripts for `bcrypt` and `core-js` so strict
  Vercel installs can complete while keeping unlisted lifecycle scripts blocked.
  — _Codex (AI), 2026-07-02_
- Pinned the web package manager to `pnpm@10.12.1` so Vercel Corepack uses the
  pnpm version that understands the migration's workspace policy settings. —
  _Codex (AI), 2026-07-02_
- Patched the Vercel build output so `/` and non-API app paths route to the
  static Vite `index.html` shell before Nitro's server fallback, and made the
  verifier assert that order. — _Codex (AI), 2026-07-02_
- Added root Vercel deployment notes with project, production alias, preview
  pattern, and the verified PR #24 preview URL. — _Codex (AI), 2026-07-02_

### PR #16 - Auth And Lopu Hardening

Detailed PR notes:
[PRs/16-resolve-main-into-thingtime-dev-branch.md](../PRs/16-resolve-main-into-thingtime-dev-branch.md)

### Fixed

- Ignored canceled Vercel deployments when selecting the footer deployment
  status so skip-rule cancellations do not mask the latest live deployment
  state. — _Codex (AI), 2026-06-24_
- Hardened JWT auth so deployed runtimes fail closed without `JWT_SECRET`, and
  live session checks now require the session `userId` to match the JWT `sub`.
  — _Codex (AI), 2026-06-23_
- Limited raw dev email-verification links to local development and Vercel
  preview environments only. — _Codex (AI), 2026-06-23_

### Changed

- Exposed the Vercel footer deployment status and `/vercel` dashboard in
  production deployments as well as local development and previews. —
  _Codex (AI), 2026-06-24_
- Added a native iOS agent runbook documenting the Apple Developer environment,
  App Store Connect API-key validation, signing, Xcode SDK, and TestFlight
  upload flow. — _Codex (AI), 2026-06-24_
- Bumped the native iOS build number to 2 for the next TestFlight upload. —
  _Codex (AI), 2026-06-24_
- Disabled iOS export symbol packaging for the initial webview shell TestFlight
  build to avoid the local Xcode beta `rsync --extended-attributes` packaging
  failure. — _Codex (AI), 2026-06-24_
- Added an optional iOS `PROVISIONING_PROFILE_SPECIFIER` export fallback so
  TestFlight uploads can use an installed App Store profile when Xcode automatic
  export cannot create or find one. — _Codex (AI), 2026-06-24_
- Added iOS Fastlane distribution-certificate and App Store profile syncing
  before TestFlight builds so fresh local keychains can recover signing assets
  from the App Store Connect API key. — _Codex (AI), 2026-06-24_
- Added an ignored `iOS/.env` TestFlight workflow and
  `iOS/scripts/testflight-beta.sh` so native uploads can target preview web URLs
  without committing branch-specific build values. — _Codex (AI), 2026-06-24_
- Added a build-time iOS `THINGTIME_WEB_URL` override so TestFlight builds can
  point the native webview at a Vercel branch deployment while production still
  defaults to `https://thingtime.com`. — _Codex (AI), 2026-06-24_
- Added iOS webview safe-area support with `viewport-fit=cover`, full-bleed
  native WKWebView rendering, and status-bar-aware Remix nav padding. —
  _Codex (AI), 2026-06-24_
- Added shared AGENTS/CLAUDE PR-review instructions prioritizing code quality,
  performance, potential bugs, crashes, and security issues. — _Codex (AI),
  2026-06-23_
- Changed `/vercel` to scan paged Vercel deployments for latest unique branch
  deployments, added deployment timestamps plus compact filter/sort/branch-cap
  controls and total branch counts, linked the footer status to `/vercel`, and
  stopped idle ready-state footer polling. — _Codex (AI), 2026-06-23_
- Added shared AGENTS/CLAUDE instructions requiring mirrored instruction-file
  updates and parent env-file seeding for `.test-branches` branch clones. —
  _Codex (AI), 2026-06-23_
- Added shared AGENTS/CLAUDE instructions requiring live browser verification
  for layout and alignment changes. — _Codex (AI), 2026-06-23_
- Added a centered `/vercel` deployment URL dashboard backed by
  `/api/v1/vercel/deployments`, and constrained both `/crypto` and `/vercel`
  to viewport-safe centered page widths. — _Codex (AI), 2026-06-23_
- Added shared AGENTS/CLAUDE runbook instructions so Codex and Claude both read
  both files and avoid duplicating long agent rules. — _Codex (AI),
  2026-06-23_
- Added `/crypto` plus `/api/v1/crypto` key-generation and verification tools,
  including format selectors for PEM, escaped PEM, base64 PEM, base64url PEM,
  JWK JSON, and message encodings. — _Codex (AI), 2026-06-23_
- Added a Remix `ensure-bcrypt` install/dev/build hook that repairs missing
  `bcrypt_lib.node` native bindings before local Vite startup. — _Codex (AI),
  2026-06-23_
- Added ES256 JWT signing with a public JWKS endpoint at `/api/v1/auth/jwks`
  for external verification, while keeping `JWT_SECRET` as a legacy HS256
  migration fallback for existing sessions. — _Codex (AI), 2026-06-23_
- Added a Mongo-backed rolling 10-per-hour IP quota for AI-backed Lopu musings;
  over-limit or rate-limit-storage failures now stream the built-in fallback
  library instead of calling weather or AI providers. — _Codex (AI), 2026-06-23_

### PR #13 - Remix Hydration, Vercel Status, And Deployment Hygiene

Detailed PR notes:
[PRs/13-codex-fix-hydration-mongodb-thingtime-defaults--codex-fix-hydration-and-footer-status-updates.md](../PRs/13-codex-fix-hydration-mongodb-thingtime-defaults--codex-fix-hydration-and-footer-status-updates.md)

### Added

- Added shared Chakra/Emotion SSR style context so critical Emotion CSS is
  rendered as part of the Remix document tree. — _Codex (AI), 2026-06-22_
- Added a Vercel deployment footer status indicator with tokenless fallback and
  optional Vercel API-backed build phase/progress links. — _Codex (AI),
  2026-06-22_
- Added local development and deployment runbook notes for PM2-managed Remix
  restarts, Vercel duplicate-SHA deploy skipping, and PR-specific change notes.
  — _Codex (AI), 2026-06-22_

### Changed

- Limited Vercel deployment status UI and status routes to local development
  and Vercel preview environments, marked successful API-backed status as
  configured, and hardened Vercel branch-name source rewriting for slash
  branches. — _Codex (AI), 2026-06-23_
- Minified the Vercel footer status copy by deduping ready/STAGED wording,
  shortening last-ready ages to `s`/`m`/`h` units, and showing active build
  percentages without brackets. — _Codex (AI), 2026-06-23_
- Replaced the Vercel footer progress bar with a tiny pale-track meter that
  hides after ready builds and marks failed builds at their failure point. —
  _Codex (AI), 2026-06-23_
- Added tiny lucide refresh buttons to the Vercel and MongoDB footer status
  indicators so users can recheck each service without opening the status
  links. — _Codex (AI), 2026-06-23_
- Improved footer health indicators so Vercel and MongoDB unavailable states
  render visible neutral grey status dots instead of appearing blank, including
  MongoDB's checking state. — _Codex (AI), 2026-06-22_
- Made Vercel status resolution derive the project name from Vercel's repo slug
  when only `VERCEL_API_TOKEN` is configured, derive dashboard links from
  Vercel project/deployment API data when available, retry without `teamId` on
  `403`, parse the dashboard owner from preview hosts as a final fallback, and
  stop mixing tokenless phase text into API error labels. — _Codex (AI),
  2026-06-22_
- Added Vercel footer polling plus last-ready deployment metadata so active
  builds can refresh progress and ready deployments can show when the last
  successful build completed. — _Codex (AI), 2026-06-22_
- Completed proper Chakra/Emotion document hydration wiring around
  `hydrateRoot(document, ...)`, server-collected Emotion style chunks, and a
  one-shot client Emotion sheet handoff before first paint. — _Codex (AI),
  2026-06-22_
- Removed the manual Emotion style clone/restore loop and made Vercel Analytics
  client-only after mount to avoid initial hydration/document mismatches. —
  _Codex (AI), 2026-06-22_
- Replaced invalid Remix loader typing and tightened root loader env/branch data
  so preview footers prefer Vercel's current git branch metadata. —
  _Codex (AI), 2026-06-22_

### Fixed

| #   | Problem                                                                                                         | Fix                                                                                                                             | Author     | Date       |
| --- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------- |
| 6   | Vercel and MongoDB footer refresh icons rendered but did not trigger a recheck.                                 | Wired the shared refresh button to call its callback, prevent link bubbling, and show a small loading spin.                     | Codex (AI) | 2026-06-23 |
| 1   | Emotion hydration caused `insertBefore` crashes, flash-of-unstyled content, boxed icons, and update-depth risk. | Hydrate the Remix document with server-rendered Emotion style tags in the React tree and perform the Emotion handoff pre-paint. | Codex (AI) | 2026-06-22 |
| 2   | Vercel serverless wrapped Emotion CJS modules differently than local default imports expected.                  | Resolve `@emotion/cache` and `@emotion/server/create-instance` across direct, default, named, and nested default export shapes. | Codex (AI) | 2026-06-22 |
| 3   | Vercel previews could show `git/unknown`, and repeated branch-head deployments could rebuild unchanged SHAs.    | Prefer Vercel git env vars for branch display and document/test an Ignored Build Step duplicate-SHA guard.                      | Codex (AI) | 2026-06-22 |
| 4   | Local dev-server and PR validation workflow details were scattered across chat.                                 | Document PM2-managed Remix restarts, PR-specific notes, and verification in project docs.                                       | Codex (AI) | 2026-06-22 |
| 5   | `smarts.merge(..., { clone: true })` behavior was at risk during PR cleanup.                                    | Verified the clone path still deep-clones nested values without mutating the source object.                                     | Codex (AI) | 2026-06-22 |

### Verified

- Targeted Remix ESLint checks, production build, compiled SSR bundle import,
  local browser smoke checks, Vercel status endpoint checks, duplicate-SHA
  ignored-build testing, and `graphify update .` all ran during PR validation.
  — _Codex (AI), 2026-06-22_

---

- 2026-10-30: Refresh Commander indexes in the background with responsive search and measured totals/age. Recover real-root watcher starvation, complete full indexing under the saved 512 MiB policy, and retain measured counts during pending updates. Signed installed count/freshness and health checks passed; physical Cmd+E remains unverified. [Details](../PRs/1282-codex-commander-background-index-keep-commander-indexes-fresh-without-interrupting-search.md). **Codex (AI)**


<!--

- 2026-09-16: Account invites default to Never expire, offer an expiry dropdown and owner-only show/copy links, with explicit replacement for older hash-only links. Worktree validation uses localhost:17360; Funnel unavailable because the installed Tailscale CLI target is missing.

- 2026-11-11: Add narrow browser assertion AppID compatibility with truthful
  appid:false results, unchanged RP/allowlist verification, same-origin capability
  negotiation and native fallback for unsupported authorization. Adapter 0.5.0,
  passwords API 1.9.0; no AppID fetching or legacy key retargeting. **Codex (AI)**

- 2026-12-12: GitHub Actions PR checks use the `thingtime-github-actions` prefix. The controller labels jobs that invoke a model `thingtime-github-actions-ai`.

## [1.0.0] - YYYY-MM-DD
Move entries up from [Unreleased] when cutting a tagged release.
-->
