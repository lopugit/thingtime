## Builder lists, scrolling and transitions (2026-12-12)

Run `npm --prefix remix run test:builder-lists:browser`, `test:components`,
`test:actions`, `test:schemas`, `test:webpages` and `test:api-capabilities`
from `remix/`, and `npm --prefix remix run benchmark:builder-lists -- --mode window`
for numbers. See [Builder lists, scrolling and state](docs/builder-lists-and-scrolling.md).

- [ ] At 360px with a 4× CPU slowdown, change a filter select on a 60+ card
      page: the select shows the new choice at once and the page paints the
      next frame; the list follows within a moment. Cards that stay keep
      their photos (no reload flash).
- [ ] Change the sort: cards move rather than redraw; a carousel scrolled to
      photo 5 stays on photo 5.
- [ ] A new route in `scripts/patch-vercel-output.mjs` is also named in
      `scripts/verify-vercel-output.mjs`; `npm --prefix remix run build` (which
      patches and verifies the Vercel output) passes locally, because Web CI
      does not run the verifier but the preview and production deploys do.
- [ ] On a page whose list draws in steps (the first cards at once, the rest a
      moment later), narrow a filter so a card from the later rows moves into
      the first screen: it keeps its element and photos (rows of one keyed list
      share one container, so crossing the first-screen boundary never
      rebuilds a card).
- [ ] Tap a saved filter profile, Next page and Show all: each tap paints
      immediately. The pager reads "Page 2 of 6 · 13–24 of 69"; narrowing a
      filter while on a late page shows the last page, never an empty one.
- [ ] Click an in-page `#id` link: smooth scroll, the address gains `#id`, no
      reload or refetch. Open `/p/<page>#id` in a new tab: it lands on the
      element once drawn. Ctrl/⌘-click still opens normally.
- [ ] `$ui scroll` to `top`, `bottom` and an id; `$ui focus` moves the caret;
      a `batch` (Show all + scroll) does both in order. With reduced motion
      enabled every scroll is instant.
- [ ] `data-tt-reveal` on a card, an element block and a component block:
      selecting it scrolls it into view once; a background refresh does not
      scroll again; the editor and previews never scroll.
- [ ] A per-card `item: "{itemKey}"` toggle opens only that card and survives
      filtering, sorting and paging.
- [ ] A `virtualize` list mounts only nearby cards, keeps the grid and
      scrollbar steady while scrolling to the bottom, and prints every card.
- [ ] A block that throws shows "This part of the page could not be shown"
      with Try again; the rest of the page keeps working.
- [ ] Logged out, `curl` `/llms.txt`, `/docs/builder.md`,
      `/docs/builder/fast-lists.md`, `/docs/template-schema.json` and
      `/docs/builder/fast-lists` (readable text in the HTML) all return 200.
- [ ] The readable docs text injected into `/docs/builder` HTML keeps `$&`,
      `$'` and `$1` literally (a replacement *string* expands them; use a
      replacer function). Covered by `app/docs/agentDocs.test.ts` (`test:seo`).
- [ ] After `npm --prefix remix run build`, `npm --prefix remix run
      test:agent-docs:built` passes: an unknown `/docs/builder/<x>.md` is a
      plain-text 404 (never the raw source template with 200 — h3 falls
      through on a 404 `Response` from the shell middleware), and
      `/docs/builder/<section>` HTML for a non-browser client carries
      `#tt-readable-docs`. Browsers get the static CDN shell by design, so check
      readable HTML with `curl`, not Chrome.

## Builder React-parity primitives (2026-12-13)

Run `test:components`, `test:actions`, `test:webpages`, `test:editorjs`,
`test:schemas`, `test:seo`, `test:api-capabilities` and
`test:builder-parity:browser` (a 360px synthetic page covering everything
below) from `remix/`. See [Builder ↔ React parity](docs/builder-react-parity.md).
Browser tests find Playwright in `MCP/node_modules` or at
`THINGTIME_PLAYWRIGHT=<dir>/node_modules/playwright`.

- [ ] A Component with `ttTemplates` on its root element saves (the server's
      render gate needs an element-shaped root) and reloads unchanged; a
      `ttUse` card inside a keyed `ttEach` draws each row, and changing a
      page-state key that only the template reads redraws those rows (never a
      stale memoised row). Covered by `childTemplates.test.ts`.
- [ ] A template cannot read the caller's names (only `props` and page
      context); slot content uses the caller's `item`; a self-using template
      stops at 32 levels.
- [ ] Sharing discovery finds literal Actions in template bodies and slots,
      and the strict walker refuses an Action key taken from `props`. Page
      copies rewrite Actions and media inside template bodies, slots and
      fallbacks, and a media address passed as a prop is copied.
- [ ] `ttExpr` totals update when the list changes and not when an unrelated
      field is typed in; `random` is refused and draws `onError`.
- [ ] `tt-effect`: `mod+k` focuses search (not while typing in a field;
      Escape still fires); `visible` with `rootMargin` shows more before the
      end; an `interval` carousel pauses in a hidden tab; a `change` effect
      that rewrites its own deps stops after 50 runs with a console warning.
      Effects never run in the Builder editor, and automatic triggers never
      copy, download, toast or navigate.
- [ ] `$ui dialog` opens and closes a `tt-dialog` with an `id` and
      `trigger: false`; a dialog with `closeDisabled` stays open on close
      while saving. `$ui media` toggles a video; `$ui download` saves CSV text
      with a safe file name.
- [ ] A sort select with `persist: "local"` survives a reload signed out; a
      `?sort=` in the URL wins over the stored value; signing out clears the
      signed-in copy; `persistScope: "suite"` carries the value to another
      page of the same suite.
- [ ] `tt-style` `minWidth`, `containerMaxWidth` with `container: true`,
      `colorScheme: "dark"` and `keyframes` produce scoped CSS; an invalid
      condition drops the rule instead of applying it everywhere.
- [ ] Logged out, `curl` `/docs/builder/composition.md`,
      `/docs/builder/effects.md`, `/docs/builder/react-equivalents.md` and
      `/docs/template-schema.json` (with `$defs.ttUse`) return 200.

## Fast Builder pages: typing, filters and lists (2026-12-11)

Run `npm --prefix remix run test:webpages`, `test:large-pages:browser` and
`node --import tsx --test app/components/ComponentsLibrary/componentTemplate.test.ts`
from `remix/`. See [fast Builder pages](docs/builder-performance.md).

- [ ] On a page with a filters component and a 50+ card list component, open
      DevTools with a 4–6× CPU slowdown at 360px. Type a word into a page-state
      text field the list does not read (for example a profile name): every
      letter appears as it is typed and the list does not redraw.
- [ ] Type quickly into a page-state search field the list does read: every
      character stays, the caret does not jump, and the list settles on the
      final text once typing pauses.
- [ ] Type into that field and press Clear straight away, before the list
      catches up: the field ends empty and the list shows everything. Apply a
      saved filter profile the same way: the field shows the profile's value.
- [ ] Change a sort select that feeds a source listed in
      `retainOnInputChange`: the old list stays on screen until the new one
      arrives; nothing blanks and the photos do not all reload.
- [ ] Open each select right after the page loads and after a sort change: its
      options appear without a noticeable wait.

## Tier feature limits, large pages and live filters (2026-12-08)

Run `npm --prefix remix run test:subscriptions`, `test:components`,
`test:webpages`, `test:editorjs`, `test:things`, `test:drafts`,
`test:timeline`, `test:schemas`, `test:backups`, `test:api-capabilities` and
`test:large-pages:browser`. See
[tier feature limits](docs/tier-feature-limits.md).

- [ ] Open a page whose list has 50+ cards with a nested photo list at 360px.
      Scroll to the end and back: every card appears, nothing is cut inside a
      card (its last link is there), the page never jumps or scrolls sideways,
      and typing, open details and playing media survive scrolling away.
- [ ] On that page, before scrolling, use the browser's find-in-page for text
      that only the last card has: it is found and scrolled to. Print preview
      shows every card. Typing stays smooth while the rows are still mounting.
- [ ] Export more than 1,000 Things with more than 2,000 files (over 512 MB in
      all) and import the archive into another account: every Thing and file
      arrives. Set Things per export or import to 10 on a test tier: the export and
      the import are refused with that number, and nothing is written.
- [ ] Save a post draft over 512 KB with more than 4,096 attachments and a
      long name, reload and reopen it: nothing is missing. A draft over 16 MB
      says MongoDB's per-document size and keeps the local edits.
- [ ] Save a page that uses more than 2,048 components (and more than 128
      changed since its last version): its version history lists every one and
      restores it. With Components kept with each page version set to 4 on a test tier,
      the version keeps the first four and still saves.
- [ ] A component key, argument name, block id, schema field and route longer
      than 128 characters save and render; one over the 13 KB URL bound is
      refused with a message naming the URL size.
- [ ] Change a `scope: "page"` select, checkbox and search field in one
      component: a list in another component updates at once, with no request,
      and the search field keeps focus. A page with an Apply button still works.
- [ ] In a `tt-carousel`, Next, Previous, swipe, arrow keys and thumbnails move
      the photo. The network panel shows the neighbours loading, not the rest.
- [ ] Signed out, open a shared page with more than 1,600 template nodes: its
      last uploaded photo loads.
- [ ] Admin → Tiers → new version → Feature limits (collapsed groups): set Items
      per list to 3, publish, move a test account to it and reload its page:
      three items. Set Unlimited again: all of them. Repeat on one account.
- [ ] A component with nested repeats in an Action input shows **Keep drawing**
      and the rest of the page stays usable.

## Link previews and inline players (Editor.js `linkPreview`, 2026-12-02)

- [ ] In the post composer, type text, a YouTube Shorts link and a space: a
  Link preview block appears under the paragraph within a second, the caret
  stays where you were typing and the link text is unchanged. Enter or Tab
  after a link, pasting text containing a link, and leaving the block also add
  it. Each link is previewed once; delete the preview and it does not return.
- [ ] Paste a bare Instagram, Vimeo, Spotify or website link on its own line:
  it becomes a preview (Editor.js paste pattern) with title, image and site.
  The stored link keeps `&` (never `&amp;`). Refresh preview and Show as plain
  link work from the block's ⋯ menu; Convert to → Link preview works on a
  paragraph containing a link.
- [ ] Opening an existing post or page for editing never adds previews for
  links already in it.
- [ ] Feed, permalink, comments and Thing views: video links show a
  click-to-play facade; nothing third-party loads until play. Play loads the
  real player (YouTube via youtube-nocookie, vertical Shorts/TikTok capped to
  phone width) with no CSP `frame-src` violation in the console. Instagram and
  X "Show post here" grow to the reported height; audio players use their fixed
  height. Plain links show a card (wide image on top, otherwise a side
  thumbnail); an expired/broken image falls back to the text card.
- [ ] Older posts: a YouTube/Vimeo link written in text gets a player under the
  paragraph (once per link, never next to an explicit preview of the same
  link); bare URLs in text render as links. A legacy `embed` block renders the
  same preview, and its `&amp;` link opens correctly.
- [ ] Builder: a link typed into a text block (inline canvas or Rich editor
  modal) adds a preview; Save renders it on the canvas as `tt-link-preview`, and
  reopening the editor restores the block with its metadata (no refetch).
- [ ] Settings → Appearance → Link previews: Auto-add, inline players and
  players-for-text-links switches apply immediately across open tabs. With
  players off, media links render as link cards.
- [ ] Phone width (375 px): previews never cause horizontal scroll; check the
  composer, feed and Builder at desktop and mobile, scrolled to the bottom.
- [ ] `POST /api/v1/links/preview` refuses anonymous callers (401), private,
  loopback, link-local/metadata and non-standard-port targets, including via a
  redirect (`test:editorjs` covers the guarded fetcher with stubbed DNS).

## Cloudflare router and API Worker (`cloudflare/`, 2026-11-27)

- [ ] `npm --prefix cloudflare/router test`, `npm --prefix cloudflare/api test`
  and `npm --prefix cloudflare/api run check` pass. The check fails when
  `routes.generated.ts` no longer matches the `cloudflare` entries in `apiDocs.ts`.
- [ ] `https://thingtime.com/__cf/health` lists the API Worker's operations and
  the active route table. With a group set to `worker`,
  `/__cf/via/<marked endpoint>` answers with `x-thingtime-route: <group>; worker`.
  An unmarked endpoint answers `vercel (not on worker)`. A refused or failed
  Worker GET answers `vercel (worker refused)` or `vercel (worker failed)` with
  the Vercel body.
- [ ] Repeated database calls through the Worker stay fast after the first. A
  second call that hangs for ~30 s means a request reused another context's
  socket: check that `runtimeState.ts` scoping wraps the Durable Object's
  `fetch`.
- [ ] Vercel-only behaviour is unchanged: Nitro's dispatcher and
  `executeApiRoute` produce the same responses (`test:api-capabilities`, MongoDB
  unit tests).

## Automation switches (Admin → Automation, 2026-11-25)

- [ ] With every switch off (the default), open a signed-in page, keep using it
  for 30 s and confirm the Network panel shows no repeating `/api/` requests;
  each view still loads its data once when opened. Return to the tab and
  confirm it does not refresh on its own.
- [ ] Turn one web switch on (for example Notification badge) and confirm only
  its requests resume, at once and then on their interval; turn it off and
  confirm they stop without a reload.
- [ ] Toggle a switch, reload Admin → Automation and confirm it read back from
  the server. "Turn everything off" sets all 26 off. Sections start collapsed;
  clicking a checkbox must not expand its section. Check 375 px width to the
  bottom of the page.
- [ ] `GET /api/v1/automation/switches` returns every switch, no `updatedBy`, and
  `Cache-Control: public, max-age=60, s-maxage=300`. Unknown switch ids or
  non-boolean values are refused by the admin POST.
- [ ] A scheduled job whose switch is off returns 204 from a signed scheduler
  request and does not claim its day.
- [ ] Mac Thingtime Node: with `mac.node` off the log says remote commands and
  status reports are off and no `devices/node/commands` requests are made;
  turning it on applies after the Mac wakes or the node restarts.
- [ ] iPhone: with `iphone.notifications` off, returning to the app does not call
  the notifications refresh; with `iphone.location` off, background location
  history stays stopped. Watch: with `watch.pairing` off, a pending code is
  checked once and the message points to Check approval.
- [ ] CI webhooks: with `ci.webhookDetail` off (the default), a signed
  `workflow_job`, `deployment_status` or PR `labeled` delivery to
  `/api/v1/integrations/github/webhook` returns 200 `accepted:false` and adds no
  `ci-event` row; a PR `synchronize`, `push` or Feature Stack `workflow_run` is
  still recorded (202). In Vercel Observability the webhook's P75 duration
  drops to tens of milliseconds. Reconcile on Admin → CI Control still fills the
  dashboard from GitHub.

## Builder cleared-field save regression

- [ ] Edit nested Builder text (which clears its optional rich HTML), clear optional styling, then immediately Save. Verify the Timeline draft and server page retain the text, media references and remaining styling after reload. Repeat edits and Save; undefined optional object properties must not block history capture. Save empty text and HTML blocks, null/cleared optional fields, and text longer than 2,000 characters; exact-ID readback and reload must retain every block and the complete text. Invalid values, getters and undefined array entries must still be rejected without claiming a saved draft.

## Private device diagnostics

- [ ] Full-owner sign-in provisions one hidden private Debug folder across concurrent retries; accounting/storage failure preserves successful auth and is explicit through diagnostics. Normal root/sidebar lists omit it; exact owner Things/MCP reads work. Anonymous, another owner, device bearer history reads, generic share/edit and spoofed device/owner fields must fail. Parent ACL changes must never expose event children.
- [ ] Real paired append preserves closed phase/reason/operation/retry/background/system-error facts, rejects raw text/paths/URLs/userInfo, survives immutable replay with no duplicate charge, and refuses revoked credentials or another device's config. Opt-out stops capture/clears pending diagnostic spool without affecting sync; re-enable works at normal foreground entry. Verify the installed app separately.
- [ ] Append more than 100 events; clear with one confirmed requestId+server throughSequence across batches and uncertain replies. Insert new events between chunks and after a later independent clear; replay the old pair and verify new arrivals survive, all eligible rows drain and canonical storage refunds. Filter before paging; concurrent appends must not starve retained cursor traversal. Check normal event deletion and explicitly scoped export.

- [ ] Native diagnostic replay preserves exact IDs and bytes across offline restart; old owner/origin/device callbacks and acknowledgments cannot affect a replacement pairing. Confirm capture opt-out persists, foreground can re-enable, a rejected event does not block later events, and 429 Retry-After survives foreground, network recovery and relaunch. Logging failure must never fail sync or request its own background lease.
- [ ] Discard only the metadata index of a fully acknowledged Photos backup, then reopen normally. The same run must detect discard, rotate only metadata, rebuild resource/publication proofs after its saved retry, and preserve every file ID, revision, full hash, byte epoch and consumed payload budget. No new owner discard or Retry tap is allowed during recovery.
## Relational access and growing authorization collections

- Prepare more than 64 task Characters against the same private workspace,
  including overlapping preparation requests. Read all bindings back; no
  earlier grant may disappear and no replacement Character may be created.
- Interrupt preparation and resume the same task/workspace. Remove a completed
  grant and verify resume refuses to restore it. Distinguish incomplete setup
  from deliberately revoked access.
- Race concurrent task preparation with a reference read while another grant
  updates the ACL revision. A transient snapshot conflict must retry the read
  against the same task; stable denial must stay denied.
- Create a large custom ACL with grants, exclusions and read/comment/write
  capabilities. Check direct reads, search/feed pagination and attachments as
  owner, each permitted viewer, an excluded viewer, stranger and anonymous.
  Concurrently replace/revoke while reading; stale generations must fail closed.
- Page ACL entries while changing the ACL in another session; stale cursors
  and expected revisions must conflict. Confirm ordinary content edits preserve
  every grant and old clients still receive complete ACL arrays.
- Round-trip large ACLs through Timeline, version restoration, copies and
  backups. Protected authorization rows cannot be forged or independently
  restored through generic Things CRUD.
- Read a migrated public/custom Thing through an older runtime: nonowners must
  be denied by its legacy audience fence, while the new runtime evaluates the
  original grants and exclusions. Confirm old ordinary content edits retain
  the fence; old explicit ACL replacements and stale sandbox writes must be
  rejected by the database without changing any grant.
- Hold an old runtime's write after its read, migrate through the new runtime,
  then release it. Cover same-millisecond writes, a lagging clock and old
  full-document conversion. Migration must strictly advance the timestamp;
  no writer may restore the captured version or remove the relational fence.
- Start with no installed validator, then exercise a saved Action that creates
  a relational audience. Verify strict/error collection validation, preservation
  of any existing validator and idempotent readiness. Denied `collMod` or failed
  readback must refuse migration before content changes. An outer transaction
  must preflight protection, never issue DDL inside that transaction.
- Inside a request-budgeted transaction, read more than 101 matching documents
  through a cursor (for example a device with many stale connectors posting
  `devices/node/state`). The read must succeed on a real replica set, never fail
  with `cannot set maxTimeMS on getMore command for a non-awaitData cursor`.
- Verify the timestamp floor cannot be authored through generic writes or
  restored through backups, copies or Timeline. It must not appear in public
  content; a same-name field inside the user's crystal remains ordinary data.
- Create a relational root with the earlier pre-floor preview runtime. After
  protection is installed, its content edits and dedicated touches must remain
  usable; current ordinary edits add the floor atomically without losing grants
  or changing logical-byte accounting. Absent legacy floors are accepted, but
  null/invalid floors and raw ACL overwrites remain refused before and after
  the upgrade.
- Exceed former group/member, social and subspace-membership ceilings. Confirm
  late memberships and bans participate in authorization and no list is silently
  truncated. Preserve duplicate prevention and friend-request approval.
- Exceed former owned-subspace and custom flair counts through create, transfer,
  moderator editing and member selection. Reload the complete collections and
  preserve authorization, ownership and storage accounting.
- Issue an app session with more than 100 explicitly selected Things. Page the
  consent picker and granted list, revoke/delete resources and revoke/expire
  the session. Exact-resource reads and stranger sessions must remain fenced.

Automated entry points and isolated HTTP acceptance are documented in
[relational access](docs/relational-access.md). Production acceptance uses the
same previously failed reporting task identity after the compatible deployment.

## Unified folder sync configs and deduplication

- [ ] Retain an attention version-1 Two-way setup with pending folder validation and no executed work; save only its direction as deletion-disabled Backup. On natural reload with idle and occupied native lanes, confirm fresh private approval, the same job ID/cadence, and atomic non-executable history of the full old job. No Retry or cloud save may be replayed. Refuse changed destination/source/owner, stale revision, Pause and any current/archived/orphaned run, capture, review, receipt or activity. Race Pause/revision changes and force an IDB history constraint failure; both admission and history must abort together. Run `folderSetupRecovery.test.ts`, `syncEnrollmentRecoveryBusy.test.ts` and `syncJobJournal.test.ts`; verify the retained installed configuration separately.
- [ ] With an enabled, unchanged saved Photos configuration, leave a disarmed `needs-review` run with `saved-settings` reason. Verify automatic recovery rechecks the current Photos grant and exact private saved Thing before native authorization, without Retry. Repeated foreground/network/condition wakes must retain the five-minute authority retry cooldown. Verify real denial, revoked/unavailable Photos access, saved/local/native user Pause, future retry dates and destination-review cannot be bypassed; after authority is restored, verify the checkpoint resumes without duplicate originals.
- [ ] Add a task-owned folder, save its automatically prepared config, and reload. Confirm one source and one config with a valid cloud destination. Add a second config with a different direction/destination; edit, pause and remove each independently. Existing Downloads grants and older config labels must group under the actual source without duplicate grants/configs.
- [ ] Inspect local and remote editors at desktop/mobile widths, scroll to the bottom, and open nested config controls. Select/edit representative nested text, controls and activity fields through Builder, save and reload. Confirm keyboard focus, no clipping/overflow and one inline busy indicator per operation.
- [ ] Save & sync while another config runs, restart the worker, and verify durable enrollment. Exercise offline recovery, bounded interrupted strict-scan recovery, denied native writes, revoked folder access, explicit pause and account/origin changes. Never turn a refused or incomplete scan into successful sync or propagated deletion.
- [ ] On iOS device pairing 1.2.0, hold a native presence/status request beyond 250 ms and launch automatic setup. Verify its status waits FIFO, checks fresh owner/device authority, and is never replayed by the renderer. Pair/presence mutations must retain a busy refusal. Cancel a queued caller and the holder separately, including a forged other-owner cancellation; independent callers survive, while navigation/inactivity and changed identity refuse stale work. Run `MobileDeviceBridgeQueueTests`, `MobileDevicePairingTests`, `mobileDeviceBridge.test.ts`, `nativeSyncHost.client.test.ts` and `syncEnrollmentRecoveryBusy.test.ts`. Exercise one installed natural launch on the retained saved intent; record the next guard or completion without Retry/reset. A successful status queue does not establish legacy policy migration.
- [ ] Start the Desktop renderer with an empty in-process folder cache while a native sync task is active. The read-only grant list must load existing roots and saved config controls without waiting for the transfer to stop; choosing, scanning and removing roots remain disabled during that task. Repeat after a foreground wake, and verify an owner/origin change cannot show the previous account's roots.
- [ ] On a two-way Mac job with a large file, let the 30-second early `observe-path` deadline expire. Confirm the saved job waits for a complete strict scan, then transfers without a second full-file source hash on Mac file access 1.22.0. Verify its current native stamp, uploaded part/whole-file digest, or already verified ready attachment matches the captured fingerprint before publication. A changed stamp, altered bytes, revoked grant, Stop, incompatible host, download or deletion must refuse or use the original full guard; preserve confirmed receipts and the scanner lane for another config.
- [ ] Repeat Save & sync with an exact saved config in attention while another job owns the native lane. Verify queued recovery keeps the same job ID, does not open consent or publish bytes, and requires fresh worker validation. A paused job or unfinished strict scanner must retain its prior work.
- [ ] Let that lane become idle with an exact unscheduled attention job and retained strict scanner. Confirm automatic setup uses the advertised worker recovery contract and compatible selected-origin control feature, retires only the scanner after native acknowledgement, and retains the original job ID, imports and receipts. A lost reply, Pause during cleanup, changed revision/policy, scheduled attention or old/breaking worker or server must leave saved work intact and cannot start another job.
- [ ] While a typed incomplete-indexing local saved intent waits behind a different active config on the same account/device/origin, verify the card and editable save-action status say it will resume automatically, show no routine Retry, and retain prior failure details/settings. After the lane goes idle, the waiting hint must clear and ordinary guarded recovery resume. Unknown/stale private readback, unknown or permission failure reason, changed policy/revision, missing journal job, explicit Pause, disabled Activity or a foreign account/device task must retain truthful attention or paused controls; no display hint may admit work.
- [ ] Resume a one-way backup whose streaming child hint arrives before its cloud parent. Close and reopen the journal before the complete inventory seal; verify normal reconciliation creates the parent first and publishes the child once. A missing parent in a complete inventory, changed parent kind, or incomplete seal must still refuse publication without discarding saved receipts.
- [ ] Interrupt a streaming download after staging and before native publication, then change the source or placement policy. Verify no premature publication fence is saved and the original operation is safely superseded. Interrupt after publication and verify the same receipt ID is recovered without publishing again.
- [ ] Resume a two-way Desktop job whose native streaming capture was cancelled after confirmed work. Verify the old feed drains under its original receipt IDs, a fresh full local scan and complete cloud scan seal before checkpoint, and no upload repeats. After a temporary connection/indexing wait, another config must be able to use the native scanner lane. Explicit Pause remains stopped until Resume. Revoked authority or an incomplete fresh scan must retain the saved work without a checkpoint or propagated deletion.
- [ ] Resume a one-way upload with a legacy saved dispatch marker and a changed local source. A null receipt lookup must retain the row until the owner-authenticated Files terminal fence occupies the original Timeline operation ID, or the original commit wins and replays. Check a late original POST cannot publish after the terminal fence, a refused/timeout fence leaves the row intact, and a fresh authorized scan then uploads the current source once.
- [ ] Keep the signed Mac app open while its selected API deploys a compatible `api.files` minor update. Retry the same saved uncertain upload without reloading: an incompatible same-page snapshot must trigger exactly one host-owned, no-store context refresh under the same owner/origin/window generation, then recheck SemVer and preserve the original journal. A still-old or breaking-major manifest, failed refresh, Stop or authority change must refuse without publishing or retiring the receipt; the refresh hint must never reach native Swift.
- [ ] Interrupt an approved native Photos upload after its direct publication request but before the native reply or final source check. Confirm the original dispatch marker is already durable, the receipt replays under the same ID after restart, and neither a new byte transfer nor a second file revision occurs.
- [ ] Interrupt navigation or reload after the config save and before enrollment. Recover only the exact saved revision automatically, without duplicate configs or background permission prompts. Test a busy native Photos lane, cancellation of a prior backup scanner, and remote Pause while enrollment awaits write approval.
- [ ] Compare config last activity and sent/received history with real transfer receipts before/after reload and remote reads. During a new unmeasured attempt, show its current Sent/Received as Unavailable while retaining the most recent measured saved attempt with its time, explicitly scoped to loaded history; do not add attempts together or repeat the same saved row. A reused content blob sends zero payload bytes; unavailable measurements remain unknown. On account/origin/device/config switch, prior activity must disappear synchronously and an old reply must not restore it. Check editable fields and layout at desktop and 375px widths.
- [ ] Through the real API and disposable data, upload identical bytes from independent sync sources, including concurrent starts. Verify one physical object generation, separate logical files, one unique-byte charge, authorized download of both and no cross-account reuse. Test different bytes, zero bytes, interrupted upload and digest mismatch.
- [ ] Block every readable reference to a shared object and retry its known digest through upload admission. Verify a fresh checksum-verified upload and its own quota charge. Remove the original in a separate case and verify a readable surviving reference still enables reuse.
- [ ] Delete one shared reference, download the other, retain historical versions, then delete the final reference. Verify physical deletion and quota refund exactly once. Exercise retry and concurrent attach/delete, malformed reference counts, application scopes and revoked access.
- [ ] Run historical consolidation only after checking every deployment sharing the data plane. Confirm exact logical version identity/content before and after migration, signed-URL drain, interrupted/resumed migration and deletion/refund receipts. Record untouched ineligible files separately.
- [ ] Sign a download against the old version while its alias transaction is uncommitted. Confirm a postcommit pass starts the full drain window and both routine deletion and migration cleanup retain the old generation and charge until that deadline.
- [ ] Verify the built capability manifest and both updated/new clients against missing, compatible and breaking versions. Install the final signed Mac app and exercise the actual folder/config path; keep simulated mobile transport distinct from physical iOS/Android acceptance.

## Sync and backup completion counters

- [ ] Run a task-only Backup connection through native batch upload. Compare its final operation/file/byte counters with the exact cloud file receipt, then rerender and reload the saved progress tree. A zero-work strict reconciliation must retain the completed early transfer counts for that run.
- [ ] Change one file A → B → A while indexing remains open. Verify all three transfers occur before the source seals, cumulative activity counts all three, the checkpoint retains only the final confirmed effect, and the reloaded tree agrees with the activity totals.
- [ ] Interrupt completion-history migration after one bounded page, reopen and resume. Confirm no replay or double count, unpublished superseded intents remain excluded, and the checkpoint uses the final source revision. A new no-work run must report its own zero new transfers rather than recounting the previous run. After a confirmed revision, an unpublished superseding intent and subsequent source/cloud removal, root and parent activity totals must still agree without inventing a current file or a checkpoint effect.
- [ ] Run `node --import tsx --test app/fileSync/backupCompletionProgress.test.ts` from `remix/` alongside `test:file-sync`.

# TESTING.md — per-area manual test checklists

## Offline native VM harness

- [ ] After actual host-only `attach-media`, read back the one-shot binding and compare exact manifest/receipt hashes and original five-file identities before/after; require normal exit/reap and attachmentConfigured/guestStarted/readiness=false. Registration does not prove a fourth device or guest build. 2026-10-27: focused21/full68 mock/file tests and actual stopped-task registration passed; actual VZ attachment remains open.
- [ ] Exercise feature `native.offline-vm` 1.1 read-only supplement registration while persistent format remains 1.0: latest normal stopped/reaped checkpoint and exclusive lease required; original five-file pair/manifest unchanged. Reject pending/quarantined attempts, foreign paths, aliases, unaligned media, mismatched source/header/hash and same-byte inode replacement. Freeze binding per viewer attempt, require exact fourth USB read-only URL and worker hash/count evidence, revalidate after stop; old three-device receipts remain compatible. No actual VZ launch or readiness is proved by mocks.

- [ ] Run `test_build_media.py` fixtures: exact-commit source export, no mutable checkout/credentials, vendor tar aliases/traversal/hardlinks/special files/private metadata refused, system-only xcodegen loads (including weak/re-export/upward), dormant runpaths preserved, bounded own-tool timeout/reap and hash-bound RAW staging without mount/start. Shell syntax alone is not guest execution. In the separately authorized guest verify signatures, exact toolchain/SDK and license/first-launch prerequisites; missing iOS test artifacts are an unavailable failing gate, not success. No guest credentials, ready receipt or host output acceptance is supplied by staging.

- [ ] Run safe `test_package_viewer.py` fixtures: fixed APPL/plist/task identity, source digest/layout/alias/FIFO rejection, private cache stages, no environment/autostart and no execution. Separately verify signed existing bundle/CUA discovery without a duplicate VM start; packaging success alone is not a visible viewer.

- [ ] Mock viewer installed-final identity admission (including auxiliary growth), original inode/hash pairing, lease exclusion, pending/mismatched checkpoint refusal and resumable stopped/reaped checkpoints. Stale stopped receipts plus hardkill/nonzero/missing exit never permit reuse.
- [ ] After separate authorization, verify signed task-labelled viewer focus/resize/input, system hotkeys remaining on host, visible host Stop, window close/Quit and bounded deadline/parent-loss stop. Worker stop budget15s, parent grace25s plus exact reap5s; no NIC/share/socket/clipboard, no candidate readiness or secret transport claim.

- [ ] Run the isolated SwiftPM host tests in `apple/OfflineNativeVM`; verify symlink/hardlink/shared ownership rejection, source mutation detection, exact manifest keys, raw block alignment, one-shot fresh preparation and bounded mock cancellation/kill/reap. No VM boots in this suite.
- [ ] Follow [offline-native-vm.md](docs/offline-native-vm.md): independently review local restore metadata, fresh task identity/auxiliary/disk provenance and actual no-NIC configuration readback before any installation preflight. Imported VMs and caller readiness assertions never admit a start.
- [ ] Mock `inspect-restore`: refuse aliases, detect mutation, create no files/VM, and retain only bounded fixed-domain/numeric Apple error chains. Exercise actual entitled read-only metadata separately; cached-image ZIP metadata or an older support receipt is not current VZ acceptance.
- [ ] Mock installer cancellation before/after begin, missing/late completion, post-callback stop failure, hard kill/reap, private preparation identity checks and permanent one-shot attempt markers. Never stop/pause during active installation or cancel progress before begin; timeout/unknown artifacts stay quarantined, never ready.
- [ ] Keep real installation acceptance, Setup Assistant, guest toolchain and run admission closed until independently verified. Neither `prepared-empty` nor `installed-not-ready` establishes a usable guest. Preserve consumed/attempt markers and artifacts on failure.
- [ ] Before native acceptance, prove real cancellation/deadline VZ stop plus exact worker reap. Missing stop evidence/hardkill means teardown unknown; never mount/execute guest output or invent a disposal receipt.

## Hosted native compilation boundary

- [ ] Validate the native listener with `actionlint`; keep its owner/main/repository admission, read-only permissions, and immutable protected-controller pin. Do not inherit secrets or check out candidate code in the listener.
- [ ] Dispatch the default `preflight` mode against an exact open same-repository PR and SHA. Require hosted runner-UID admission, post-policy transport probes, candidate/root/broker network-denial probes, watchdog cleanup, and retained sanitized evidence. This mode must never download, extract, or run candidate bytes.
- [ ] Verify the supervisor receives watchdog readiness before identity or PF changes, records each bounded denial probe separately, and retains readable sanitized diagnostics when cleanup fails. A cancelled job or an unreadable/missing cleanup artifact does not prove restoration or process absence.
- [ ] On Darwin, verify the cleared kernel group list contains exactly the intended primary GID and real/effective IDs match before executing a probe. Directory membership is not the process credential list. Retain only fixed-label/errno/exit-code failure diagnostics; reject extra groups and ignore malformed diagnostic records without leaking child output.
- [ ] Only after that preflight passes, explicitly select `native` for the same reviewed source. Missing preflight/build/cleanup evidence or a runner-communication failure is incomplete acceptance; do not relax isolation or silently retry a full build.

## Static analysis gates and legacy smarts

See [the audit and coverage limits](docs/static-analysis-baselines.md). These
checks apply to the current head; dated passing counts below are history.

- [ ] Run raw Remix `typecheck`, `typecheck:ratchet` and full `lint`. Require
      zero TypeScript diagnostics and zero ESLint errors. Keep the committed
      TypeScript baseline at zero; report warnings separately without inventing
      a warning budget or calling the formatter a check gate.
- [ ] Run `npm --prefix remix run test:typecheck-ratchet`. An increased count,
      duplicate property/identifier, invalid or unreadable baseline, missing
      compiler, synchronous launch failure, output-buffer failure, signal,
      unexpected exit or nonzero exit without diagnostics must fail. A failed
      run must never rewrite the baseline; `--update-baseline` refuses increases.
- [ ] Keep `useUuid` on Web Crypto UUID generation with no insecure fallback.
      CodeQL must not report insecure randomness in this helper; preserve its
      undefined initial value and one mount-time effect assignment.
- [ ] Run `npm --prefix remix run test:smarts`.
      Verify escaped path aliases, primitive/object list lookup and defaults,
      omitted optional index flags, ordinary nested writes/merge and explicit
      standalone replacer state. Bound parent lookup and reactive setters,
      deletion and mapped-list helpers must honor their supplied context.
- [ ] Run the adjacent `health/mongodb/_mongodb.test.ts` and
      `test:api-capabilities` from `remix/`. Failed remote probes return a
      complete disconnected status with `custom: false`, `replicaSet: null`,
      null connection metrics and a sanitized error. Verify HTTP 200 is not
      interpreted as connected, and local cookies are never forwarded.

## Characters

- [x] Isolated real API + desktop/390px browser acceptance (2026-10-18): create a separate-login Character, select/restore the session, post, comment, reply and post in a private subspace; compare persisted author IDs. API checks cover all login modes, membership denial, owner privacy, tier changes and revocation.
- [x] Type immediately into a newly mounted editor after changing Character. Post must become enabled without another keystroke; initial editor setup must reconcile input made before listeners attach.

- [ ] Create switch-only, inherited-password and separate-password Characters through Settings. Reload and verify their generated IDs, names and modes against the owner-only API roster.
- [ ] Inherited login follows the owner's current password and email second factor. Separate login rejects the owner's password; switch-only rejects password login.
- [ ] Post, comment and reply as each identity. Public profiles/posts never reveal the private owner ID; direct Character sessions cannot list siblings, select the owner or become admins.
- [ ] Lock one session to a Character; another session remains unchanged. The account roster continues to represent the authenticated principal. Return to the owner and verify its session still works.
- [ ] After Character writes, verify both its ledger and the owner's ledger remain valid. Change the owner's tier/overrides and verify Character reads and write admission agree without copying owner audit fields or usage.
- [ ] Private-subspace post cards describe their membership restriction rather than claiming anyone can see them.
- [ ] A Character cannot read or post in a private subspace before explicit membership; after admission it can coordinate through posts/comments, while a stranger remains blocked.
- [ ] Disable a Character after login and while selected; revoke direct sessions and reject further login/posts. Re-enable without restoring revoked credentials. Unavailable selections never fall back to anonymous authorship.
- [ ] Switch composer identities with unsaved drafts/media; drafts remain account-specific, delayed requests retain their actor, and a restored media preview reauthorizes the selected Character.
- [ ] Inspect settings, post/comment composers, selectors and session controls at desktop and 390px widths. Scroll top to bottom and open dynamic controls; no horizontal overflow, clipping or overlapping text.
- [ ] Confirm admin ownership lookup works and non-admin/Character sessions cannot use it. Verify scoped app/PAT tokens cannot adopt another identity.


## Agent browsers and editable tasks

- [ ] Install the task suite, create a task, add/complete todos and append progress;
      compare the rendered records with API readback and reload both pages.
- [ ] Exercise browser install, cancellation, duplication, exclusive claims,
      launch, live view, mobile/desktop sizes, scrolling and release in the
      installed Mac app; scroll the controls and task pages from top to bottom.
- [ ] Device defaults and the per-task checkbox persist. Existing claims keep
      their effective policy after defaults or task preferences change.
- [ ] Two agents run the full app concurrently with separate MongoDB records,
      cookies, storage and profiles; crossed lease IDs/tokens are refused.
- [ ] Isolated IPv4/IPv6, direct-IP and redirected external requests fail from
      browser and backend. Restricted rules permit only the selected IP/ports.
- [ ] Missing test auth/database configuration fails closed. The bundled app is
      readable by the actual non-root container UID, and Mongo startup retries
      recover from an initial connection refusal using a fresh client.
- [ ] `/index.html` and a deep route such as `/login` reference the same client
      module, and that module returns JavaScript rather than fallback HTML.
- [ ] Expiry, release, failed launch and app restart clean only owned sessions;
      a live controller cannot be replaced and old handles cannot claim a new lease.
- [ ] Native publisher downloads retain signatures and hashes; duplicated
      unrestricted browsers start without personal cookies or saved storage.
- [ ] The signed and unsigned packaged-module checks load the native driver
      and Puppeteer from the app archive and verify the separate container
      resources. Launch the installed app; a valid signature alone cannot catch
      a runtime module accidentally excluded by `extraResources`.
- [ ] Build and launch the full container from the packaged Mac app. Its traced
      bcrypt, Sharp/libvips, resvg and cbor-extract dependencies must load their
      locked Linux builds through the app resolver. A version mismatch or missing
      native binary fails image installation before it can be claimed.

- [ ] A daemon disconnect during release reports failure and retains the claim;
      after recovery, release removes only the verified owned resources.
- [ ] Quit during container/native preparation and native duplication: no
      background install or copy persists after shutdown completes.
- [ ] Switching database identity with the same owner/task IDs never reuses
      the previous database's native registration, claim or live view.

See [the runbook](docs/agent-browsers.md) for commands and evidence boundaries.

## Agent overview and task reporting

- [ ] Author the dashboard page, components, schema references and write
      Actions as saved Things in Thingtime. Confirm no account-specific Thing
      definitions or credentials are committed with the reusable adapter.
- [ ] Use an external `AGENT_OVERVIEW_AUTHORED_THINGS` JSON fixture to identify
      disposable local saved Things. Keep it outside Git and verify selected
      origin, IDs and `api.agent-overview` 2.0.0 before the run.
- [ ] Compare project/task/agent records and relational todo, question and
      progress Things with ordinary API readback under the same authorized
      viewer. Verify ACL, Character, app namespace and scoped-token boundaries.
- [ ] Exercise hierarchy, projects, agents, kanban, reports and questions
      views; search/status/project filters; optional CSV active/blocked/complete
      classifications; and cursor paging beyond 50 rows.
- [ ] Change classifications or another cursor-bound filter and confirm the
      old cursor is rejected. Confirm raw statuses, numeric depth and absent
      titles are left for saved-page presentation; no indent, label or fallback
      title is expected from the API.
- [ ] Confirm complete versus partial coverage and lower-bound partial counts.
      Include detached parents and cycles; preserve rows and identify unresolved
      parents until their scan completes.
- [ ] Leave measurements unknown and verify null/unavailable display, never
      fabricated zero or inferred runtime. Record only measured values and
      compare them against source Things.
- [ ] Receive a stream snapshot, heartbeat and changed snapshot. Reconnect to
      the current view without claiming event replay. Revoke access or change
      data plane during streaming; stop presenting prior data as current.
- [ ] In Builder, independently edit nested text, controls, icons and repeated
      fields in the externally authored saved page. Save/reload and confirm
      behavior; inspect desktop/mobile top-to-bottom and expanded controls.
- [ ] Confirm no automatic ChatGPT/Codex transcript, tool, billing-token or
      process-state capture is claimed by the read adapter.

See [the adapter guide](docs/agent-overview.md) for the contract, external
fixture boundary, coverage, stream recovery and Builder acceptance.

- [ ] After merging another feature, password title search still filters before pagination, preserves q across pages, and both manifests advertise api.passwords 1.2.0; client and route search tests remain present.

## Reusable local image and video compression

- [ ] File selection is visible immediately on both the intrinsic page and a
      previously saved Web Platform media program, without Run example. Change
      settings after selecting a file; Start must use them without losing it.
- [ ] Compress PNG/JPEG/TIFF/HEIC and animated GIF fixtures locally. Independently
      decode outputs: compare dimensions, alpha, orientation, frames, delays and
      loops, including optimized delta rectangles. Duplicate two compressor instances; each native file label must target its own input. JPEG transparency requires an explicit background. APNG, layered or
      multi-page images, unsupported SVG and invalid files fail clearly.
- [ ] Cancel while image codecs load and while encoding; stale jobs cannot
      publish a preview/download. Asset loading fetches public same-origin WASM
      only; selected bytes never enter a request. The worker still denies network.
- [ ] In the actual Builder, edit nested heading text, a label, a numeric field,
      a button and image preview independently; move/duplicate a control, save,
      reload and verify the live compressor. Keep installed/deployed acceptance
      separate from the isolated regression fixture.
- [ ] Install `media-tools` as the intended account; inspect the returned owned
      Page, Component and Action. An origin with suite capability below 1.7.0 refuses
      this install before mutation; compatible 1.7.0 accepts it.
- [ ] Run the isolated browser flow documented in README: actual WebCodecs
      conversion, MP4 H.264/AAC, WebM VP9/Opus and explicit audio removal. Compare
      downloaded bytes, codecs, dimensions, duration and tracks using ffprobe.
- [ ] The opaque preview frame still has no same-origin permission. Its fixed
      secure-host worker can encode and has a network-denying response CSP.
      An iframe-local worker must not regress into a false unsupported browser.
- [ ] Invalid files and unsupported codecs show a useful error and clear old
      downloads. Cancel, Stop / clear, replacing the selected file and replacing
      a run terminate work; delayed worker output never recreates a download.
- [ ] Change settings and document labels/styles; save an edited Component,
      reopen it through Builder and run it with those saved defaults. Reloading
      never retains local selected video bytes. Check access as the owner.
- [ ] On the intended deployed origin, encode a synthetic local clip, preview
      it and download it. Compare the result with the independent source.
- [ ] At desktop and 390px widths scroll the complete page and preview; open
      the JSON editor and saved Component controls. No clipping, overlap or
      horizontal overflow, including progress, errors, video and download.
- [ ] Shared documentation examples still validate through saved-Thing grammar
      after adding guide sections; locate examples by section ID, not position.
- [ ] Lopu's default and custom base prompt paths retain framework-discovery
      guidance for `/docs/builder`, components, demos and Action inspection.
      Missing tools or short Action budgets never imply encoding is impossible.


## History timeline design concept (`docs/design/thingtime-history-timeline/`, `/docs/design`)

Fictional-data design concept for unified Thing history (TODO 56). Nothing is
persisted; every check is client-side.

- [ ] `/docs/design?entry=thingtime-history-timeline` lists the entry as an App
      concept and the preview iframe renders the page; the bundle URL
      `/docs/design-bundles/thingtime-history-timeline/index.html` renders it
      standalone with no console errors.
- [ ] Desktop (≥ 821px): the History browser shows the timeline beside a detail
      panel; the selected row ("You changed colour on Primary button") is
      highlighted and the panel shows its before/after diff.
- [ ] Phone (390px, or the gallery's phone preset): the panel is hidden until a
      row is tapped, then opens as a bottom sheet with a ✕ close; Escape and the
      backdrop close it; no horizontal scroll anywhere on the page.
- [ ] Scope, kind/who/what chips and the search box filter rows; counts on the
      kind chips follow the scope; an empty result shows the "Nothing recorded
      matches these filters" state rather than a blank pane.
- [ ] Clicking a scrubber bar jumps the timeline to that day and highlights the
      day header; a day with no changes explains that instead of jumping.
- [ ] Restore / Undo / Try a variation each ADD a row at the top with a system
      message and a Lopu toast; no existing row disappears.
- [ ] Section 4: toggle Offline, Make an edit → the new row and the header pill
      say "Saved on this device"; Reconnect & sync → they turn "Synced" while
      the button variation stays "Saved on this device".
- [ ] Section 3: Send changes with a pending review opens the merge card;
      choosing an option resolves it, adds exactly one "Reviewed and combined"
      row, and clears the "Needs review" pills. Clicking the other two options
      afterwards does nothing — one review has one resolution, and the card
      keeps showing which option was kept.
- [ ] Section 3 draws exactly one Thing — the section claims "the same data as
      the browser above", so every graph node must open the **Primary button**
      panel (it is the only Thing with a variation and the conflict the merge
      card describes). The card reads "Primary button · component · 3 versions ·
      1 variation · v3 now"; the variation label, the merge note and the svg
      `aria-label` all say the shared starting version is **v2**; and "Try a
      variation" appends a Primary button variation `from v2`.
- [ ] Select "Matched the new tokens" on Primary button: the panel's ancestry
      reads `v2 · from v1` and the Versions tab lists that v1 ("Created Primary
      button") — every version the ancestry names is in the list.
- [ ] Settings toggles and the retention segmented control respond; "Show
      messages in the timeline" off hides message bubbles in rows and the panel.
- [ ] With `prefers-reduced-motion: reduce`, no animation runs and the sheet,
      toast and rows still appear.
- [ ] Look → Cards / Line / Frames inside the timeline browser, at every scope:
      with Everything the horizontal strip carries every Thing's changes (the
      Thing card of each event), with This Thing a picker row chooses the Thing;
      Cards alternate above and below a spine that fills to the selected change
      with a minimap; Line shows alternating labels and day ticks; Frames is a
      filmstrip with change chips on the connectors; kind/who/what chips, search
      and the day scrubber still apply; clicking a card, node or label opens the
      detail panel without the strip jumping; the variation lane appears for
      Primary button in every look; "Open the Evolution concept" links to the
      sibling entry. The app bar shows Scope and Look — there is no separate
      Versions view (section 3 explains variations as lanes).
- [ ] `/docs/design?entry=thingtime-history-evolution` and the bundle URL
      `/docs/design-bundles/thingtime-history-evolution/index.html` render with
      no console errors and open on the Cards look: the Thing's cards as of each
      version alternate above and below the spine with an edit callout each,
      no card overlaps a neighbour, the spine fill reaches the selected card,
      later cards are faded, the minimap shows dots and a viewport window that
      follows the strip's scroll, and Density → Compact narrows the cards and
      hides messages. The Thing picker switches Things (Primary button adds a
      dashed variation row); Look → Line and Frames still work.
- [ ] Spacing → Real time keeps true positions (crowded same-day edits spread
      just enough to read) with day ticks; Even spaces versions uniformly.
- [ ] Scrubber and ←/→ move the selection and scroll it into view; Play steps
      through versions and stops at the last; Compare marks A and B (across the
      variation lane too) and lists differing properties; Restore appends a
      version and the line grows; nothing disappears.
- [ ] 390px: the strip scrolls horizontally inside the app frame with no page
      horizontal scroll; labels narrow; the detail and compare panels stack.

## Unified Timeline

- [ ] Contextual messages (2026-10-13): select a synced change in `/history` and
  in a Thing's History; the detail panel shows Changes / Message / Versions tabs
  at desktop and in the 375px bottom sheet. In Message, save a note: it appears
  as a bubble under that row in List, Cards and Frames (not Line), with "Saved
  on this device" until the sync receipt lands, then without it. Reload: the
  note persists; the Messages toggle (URL `messages=off`) hides every bubble.
- [ ] Offline: add a note, reload, reconnect — exactly one note syncs; retrying
  the same command returns the original. Add nine notes to one change: the
  ninth is refused with the limit message and stays dismissible. Remove a note
  twice: idempotent, storage refunded. Explain a pending (unsynced) change: the
  button is disabled with "Sync this change first". Ask Lopu on a synced change:
  the Lopu bubble has the gradient border; with no model configured the 503
  message shows and nothing is stored; an unverified or credit-less account
  gets the chat's Lopu refusal instead and nothing is stored. Restore/merge/recovery rows show dashed
  system lines without invented version numbers.
  Run `test:timeline`, `test:api-capabilities` and `test:timeline:notes` on the
  guarded `timeline-rs` replica.

- [ ] Named versions, undo, compare with now and export (2026-10-13): select a
  synced saved change and open the Versions tab at desktop and in the 375px
  bottom sheet. Each row is a select button plus a sibling strip (name field,
  Save, Clear when named, Export); typing and Enter never select the row.
  Name a version with an 80-character name, rename it, Clear it: the 📌 badge
  (ellipsised, never pushing the title out of its row) appears beside the title
  in List, Cards, Frames and Line, in the Versions row and in the detail
  heading, and a name-change effect event appears beside the named version in
  its lane. Scroll the sheet to the bottom with the field focused: Save stays
  reachable. Close the sheet with Escape mid-typing and reopen: the draft is
  still there. Search by the name in "Search loaded history". Pending (unsynced)
  and draft rows show disabled controls with "Sync this version first" /
  "Only saved versions can be named". Rename the same version from a second
  device or tab, then Save here: the inline 409 offers Refresh, which re-prefills
  the current name and the next Save succeeds.
- [ ] Undo this change: make three edits to different properties, select the
  middle one, press "Undo this change…": the card reads "Review undo", the
  comparison says "Before this change", the page preview button "Preview before
  this change", apply says "Undo this change"; after apply the later edit is
  kept, the notice reads "Undid this change. Every version is still in your
  Timeline.", the new row shows the system line "Undid just this change · later
  edits to other properties were kept" and the header "Undid <source> ·
  continues from <head>". Edit the same property again, undo the earlier edit:
  the overlap needs a choice (Keep current / Use the earlier value); choose the
  earlier value and apply. Undo the same change again: the 409 "already
  reverted" message renders inline. Create/delete/activity rows have no Undo
  button.
- [ ] Compare with now (Changes tab): on a synced version press "Compare with
  now": Then/Now boxes replace the Before/After list, "Back to before / after"
  restores it. On a deleted Thing's last version the panel says "This Thing no
  longer exists now". On a split-snapshot (large) version the Then/Now list
  shows content instead of the retained-only notice. A page version with
  non-component dependencies shows "Compare with now is not available for this
  page version yet."
- [ ] Export: press Export on a synced row: a `history-<thingId>-<eventId>.json`
  file downloads (unsafe id characters become `_`, name capped at 120 chars),
  the inline notice reads "Exported <name or label> · <file>", and the file's
  `event.id` is the row's id. A synced deletion exports its `before` content.
  Export of a version over the 4 MiB response ceiling shows the server 413
  message inline and the version stays in History.
  Run `test:timeline`, `test:api-capabilities` and `test:timeline:versions` on
  the guarded `timeline-rs` replica, plus
  `node --import tsx --test app/components/Timeline/timelineExportDownload.test.ts app/components/Timeline/timelineVersionControls.test.ts`.

- [ ] With only admission storage available, run an ordinary server Action.
  Preserve its actual result and sealed completion. Block recovery requests:
  desktop and 390px show local retention, and the pending History event survives
  reload. Restore quota/reconnect: exactly one identical remote receipt appears,
  its local delivery proof clears, and no second Action request is sent.
- [ ] Refuse altered event/proof, another owner/database, missing admission,
  session-token substitution and the known dev signing key. Concurrent recovery
  retries charge once. A definitive proof refusal retains pending/dependent
  work while unrelated drafts continue. Unavailable/full IndexedDB reports
  failed local retention without hiding the actual result. Logout/account/source
  switches never expose or migrate another scope's pending completion.
  Run `test:timeline`, `test:api-capabilities`, and `test:timeline:action-outcomes`
  with the guarded replica, configured private signing key and synthetic admin.

- [ ] Delete an owned public Thing, then recover its deletion or an earlier saved
  version from History. Desktop and 390px must show **Recover Thing privately**,
  the absent current state and an inert result preview. Recovery keeps the
  original ID, private audience and every prior version after reload/sign-out.
- [ ] Change a component, folder placement or deletion head after preview;
  require a fresh review. Two simultaneous recoveries have one winner; retrying
  that exact operation returns its original receipt. A lost folder defaults to
  Things root only after preview. Existing private foreign IDs cannot be reused.
- [ ] Recover a page with two recorded component copies; force the second copy
  to conflict and verify no first copy, recovered page, event/head or storage
  charge survives. Delete at full quota without creating new captures; recovery
  must still pay for new content and refuse atomically when the account is full.
- [ ] Published pointers survive deletion, ignore client drafts and exact older
  retries, and use the same local/remote branch records. They never appear as
  pushable variations. Legacy histories without pointers use bounded reads;
  protected/attached records and missing deletion evidence refuse safely.
  Run `test:timeline:recovery`, `test:timeline`, the guarded core/component/branch
  regressions and `test:timeline:quota` with its isolated synthetic admin fixture.

- [ ] Open an owned saved page's **Page + related** history. Its Components,
  Actions, Data and Schemas appear in List/Cards/Line/Frames at desktop and 390px;
  scope controls wrap without page overflow. Shared authors' private history
  and unrelated Things stay absent. Reload preserves scope/look and cached rows.
- [ ] Edit a dependency through the API with History open: its event appears on
  the next visible poll. Link an older Thing: reset paging includes its older
  history. Remove a reference: old members disappear from the view without
  deleting their own history. Block refresh: cached rows remain. Reject/delete
  the root: clear that scope rather than flashing previously authorized rows.
- [ ] Select a component in a page's related stream: the page's variation controls
  cannot send/create/merge from that component version. Run `test:timeline:related`
  on the guarded replica, `test:timeline` and the capability contract tests.


- [ ] Open `/history` and a Thing's History. Switch Everything / This Thing and
  List / Cards / Line / Frames; selection and recorded details stay consistent.
  Reload the global URL with kind/source/change/sync/search/day filters and
  verify the same scope. Counts/search describe loaded history only.
- [ ] At desktop and 390px, check non-overlapping alternating cards/labels,
  horizontal scrolling contained inside the strip, the minimap window, scrub
  slider, arrow/Home/End navigation, Play/Pause and reduced-motion behavior.
  On mobile selection opens a scrollable bottom sheet; Close/Escape restores
  access to the strip. No page-level horizontal overflow.
- [ ] Compare two versions of one Thing, including a variation. Comparison must
  be read-only; another Thing or unsupported compact content must refuse with
  a clear explanation. Recorded titles never become today's title. Stable page
  block IDs expose prop changes; ordinary data called blocks stays data.
- [ ] Preview recorded components from every look. Actions remain inert. Try a
  variation / Get latest changes / Send selected version / Review and combine
  use the same queued commands as the prior branch UI. Sign out or change
  account/data source and all private cards, details and comparisons disappear.

- [ ] Restore a page whose shared component changed through the API. Review
  recorded/current/result previews at desktop and 390px. Apply: the page uses
  its reviewed private copy; another page keeps the original shared key and
  current definition. Reload and verify exact Thing/capture readback.
- [ ] Merge an independent branch after a restore changed component IDs. Stable
  block identities must surface the incoming component change for review, not
  silently drop it. Choose a side and verify the rendered saved result.
- [ ] A component edit after preview must return 409 even without a page edit.
  An exact retry returns one receipt. Concurrent applies yield one winner with
  no orphan copies. A failure during the second insert rolls back the first
  insert, page, history and storage accounting.
- [ ] A recorded unavailable ref becomes an inactive placeholder even if its
  original ref now resolves. Missing legacy capture history requires explicit
  current components or another version. Literal data fields named blocks never
  become page references. A large split snapshot must still restore intact.
- [ ] Run `test:timeline:published-components`, `test:timeline:integration`,
  `test:timeline:component-merge` and `test:timeline`. Preview Actions remain
  inactive; sign-out and account/source changes hide private comparisons.

- [ ] Merge named page branches with independent component changes, overlapping
  definitions, absent legacy captures, captured unavailable refs, removed/added
  refs and folder-only ancestry. Independent definitions combine; overlaps need
  an explicit choice; missing history never becomes today's definition. Page
  conflicts are reviewed before component choices. The result retains exact
  canonical capture links and never rewrites the published page or components.
- [ ] Compare Current branch, This version and Merge result on desktop/390px.
  Preview Actions send no execution request. Long version names wrap clear of
  Close preview. Save after review with Timeline requests blocked, reload, open
  the pending version's page preview, reconnect and verify exactly one branch
  advance with the selected captures. Sign-out hides all private previews.
- [ ] Run `test:timeline:component-merge` on the guarded replica set and
  `test:timeline`. Check malformed/foreign/substituted capture links, explicit
  missing versus unavailable definitions, stale choices, grouped payload byte
  preflight, 128-record read batches and aggregate structural/byte bounds.
  Old clients must refuse retained dependencies instead of dropping them.

- [ ] Save a page with own/author-key, shared and inaccessible component refs
  through the API. Change the definitions and revoke sharing. History → Preview
  page and a branch at the original revision must still show the recorded
  readable definitions; an originally inaccessible ref stays unavailable.
  Current components appear only after the explicit comparison choice. Version
  refresh leaves exactly one preview control; toggling back restores the original.
- [ ] Preview at desktop and 390px, with the inspector open and closed. The
  component-choice button must remain reachable beside the inspector; History
  must wrap without horizontal overflow. Action probes produce no Actions/run
  requests. Media/theme variation is stated in the preview.
- [ ] Edit and save the historical branch without upgrading components. Read
  its exact dependencies back and verify original definitions, then reload with
  Timeline/Things/component requests blocked. Edit/save offline, reload, and
  reconnect: the queued branch advances once with its definitions intact. Check
  an older version without dependencies: show missing history, never label
  today's definitions as recorded. Switch owner/source or sign out and hide the
  private preview immediately.
- [ ] Run `test:timeline:components`, `test:timeline`, `test:webpages` and both
  capability-manifest tests. Oversized or damaged dependency byte metadata must
  refuse before payload decoding; cross-account, duplicated selectors and stale
  sources cannot read the batch. Acknowledged dependency cache eviction is
  recoverable from the remote; pending drafts and uploads retain their identities.

- [ ] Open a named page branch in Builder on desktop and at 390px. Edit text,
  component args and page metadata; Save twice without reopening. Each save
  advances one branch revision. Click Save directly from the first inline text
  edit (without blur/Tab): the button stays reachable and saves that final text
  plus any metadata. Exact-ID reads confirm the published page
  is unchanged. Plain field editing still opens and saves under StrictMode.
- [ ] Reload before Save, recover the branch draft while Timeline/component
  reads are blocked, Save offline, reload again, reconnect and open History.
  The queued push advances once; Open in Builder reopens the accepted version.
  Cached components remain visible. Stale pushes freeze editing and retain the
  local version. Discard cannot race a new edit or save.
- [ ] On branch View and an authored mode=run link, click an Action control: no
  Action request or live source runtime may execute. Branch links with another
  owner/source, and logout, hide private content immediately. Non-page branches
  explain that their fields must be edited through Edit branch.
- [ ] Run `test:timeline:visual-branch` on the guarded disposable replica set.
  Guessed private component refs must not inherit an audience from caller blocks;
  malformed scopes and oversized drafts refuse with private/no-store responses.

- [ ] At 390px, branch names take a complete row above the wrapping controls;
  adding Edit branch must not squeeze names into a vertical column.
- [ ] History → Branches → Edit branch: change a field, verify the device-saved
  notice, reload before Save, and explicitly Resume draft. Repeat offline and at
  390px. Save to branch while disconnected, reload, reconnect and Retry sync;
  verify one branch revision and unchanged published content by exact-ID readback.
  An acknowledged branch save releases only its own draft pin, including retries
  after reload; newer edits and refused pushes retain their recovery pins.
- [ ] Keep a branch editor open while a second caller advances its head. Save
  the older edit: it must remain in History, show a failed push, and require merge.
  A background checkout refresh must not overwrite fields typed from cache.
- [ ] Switch account or database with a branch editor open: no previous fields
  or completion may appear under the new identity. Correct an oversized capture
  and verify the next bounded edit can save; an uncorrected failure cannot flush.
- [ ] Run `test:timeline:branch-merge` for real checkout/edit/retry/divergence and
  private/source refusal. Protected adapters and over-limit checkout must refuse
  clearly without modifying published content.

- [ ] With two disposable databases, select the custom endpoint in the browser.
  Open a saved theme's History on `/themes`: home events appear without changing
  the selection. Open Timeline: the modal closes and Home account stays selected.
  Toggle Selected database: only that database's events appear, even when event
  and Thing ids match. Test desktop and 390px, reload with Timeline requests
  blocked, and recover without losing each scope's cached history. Switching
  accounts or an authorization refusal must hide private cached content.
  Open Thing in home explains the selection change and opens the correct home
  Thing with an account/database-qualified link. Run the guarded
  `test:timeline:home-scope` for real branch/restore and concurrency isolation.
- [ ] Create home/custom Things with the same id and different content. Cache
  each permalink, then block Thing reads and switch databases in another tab.
  Only the matching database's cached content can appear; an uncached source
  offers retry without borrowing the prior view. Unblock and recover. A pinned
  History link must show a recovery action when its database/account differs,
  never render the other Thing. Open in home account and rename it: only home
  content and home history change. Repeat at desktop and 390px with no overflow.
  The guarded HTTP suite checks stale GET/PATCH/DELETE refusals, unchanged
  content/history, malformed source keys and selected-source preconditions on
  explicit-home Timeline requests. Endpoint changes invalidate root identity
  across tabs; deleting a saved endpoint does too, while merely saving one does
  not. API clients omitting the optional precondition retain their old behavior.
- [ ] In fallback mode, root identity and ordinary Thing reads/writes use the
  same upstream with the database precondition, cookie and selection intact.
  Matching requests work and stale ones retain the upstream 409 refusal.
  Actor-fenced commands and vault verification still refuse fallback before
  reading their bodies. Run `test:root-data` for the dispatcher/proxy regression.
- [ ] Create a saved theme, rename/move it in Things, then edit tokens and
  visibility through its dedicated theme API. Shared History preserves every
  exact parent and approved before/after token value; identical saves add no
  event. Public themes still have private history. Invalid writes add no event.
  Select a custom data source and create a theme: its history and accounting
  still commit at home. At the allowance ceiling, token edits refuse atomically
  but deletion retains its approved prior version; retry adds no event/charge.
  Generic protected-content restore remains unavailable. Run the guarded
  `test:timeline:themes` and `test:timeline:quota` HTTP suites.
- [ ] On the disposable replica, set a synthetic user's allowance to its exact
  current usage through the normal admin API. Growing edits, retained shrinking
  edits and restore application return 507 without changing content, timestamp,
  head, events or storage bytes. History and restore previews still work. A
  downgrade below usage returns 409 and preserves the assignment/data. At the
  ceiling, folder moves and deletion drains work; deleting the Thing retains its
  exact before-version and keeps accounted bytes. Retrying deletion adds no
  duplicate event or charge. The error must not promise that deleting a Thing
  frees retained history. Run `test:timeline:quota` using README's isolated setup.
- [ ] Delete a folder with more than 100 children and a nested subfolder.
  Direct children move to its parent, descendants stay under their subfolder,
  and every moved item has exactly one relational event in the deletion's
  operation. Race deletion against creates and moves; no successful write may
  retain the deleted folder id. Race two moves through four folders: at most
  one succeeds if both would create a cycle. Interrupted drains keep the root
  and return an actionable retry, never a false deletion success.
- [ ] Move an ordinary Thing repeatedly without editing its content. Compact
  history reconstructs the exact saved content through those moves; restoration
  never borrows a later edit. A deleted destination refuses without a success
  event. Restoring in the Thing page updates its visible value without a reload,
  keeps later versions, and is usable on desktop and at 375px.
- [ ] Move a protected library item directly and through folder deletion.
  History contains only folder ids, never file keys, archive messages or private
  crystal fields; generic content restore is unavailable. Destinations and all
  ancestors use the same ownership and transaction fences.

- [ ] Rename a theme, algorithm, emoji or chat archive through Things. Shared
  History shows the old/new display titles with the correct source and parent,
  while source names, content, permissions and archived messages stay unchanged.
  A stale or invalid request creates no event; a repeated identical title adds
  no content event. Refuse/roll back the rename if its history cannot commit.
  The metadata adapter never copies credentials or protected payloads, and does
  not offer generic protected-content restoration. The permalink title updates
  immediately after Rename without navigation; original source names stay the
  same in both the optimistic view and the reloaded result.
- [ ] Interrupt the Thing read after a rename/restore or while reloading a
  cached Thing. Temporary network/server failures keep its last-known content
  and offer Try again. Retry recovers without navigation. An explicit missing,
  unauthorized, forbidden or changed-identity response clears the projection;
  another account or Thing never inherits it. Diagnostics remain live-only.
- [ ] Run a server Action with nested updates and a delete. History shows
  Action as the source, a shared operation id, separate events and exact parent
  versions. Repeat through Lopu: AI remains the initiating source, including
  server-hosted browser flows. Concurrent requests and subsequent API edits
  keep their own origin. Client source/actor/operation claims cannot override it.
  Fail a later step: only committed changes appear. Ask/refused tools and browser
  preparation create no successful-change event. Operation grouping does not
  authorize replaying an Action or imply complete Action outcome coverage.
- [ ] Upgrade an earlier local Timeline cache with pending edits and a released
  draft. Pending work survives; the released draft does not reappear. Revisions
  and links are independent records. Missing links fail visibly without deleting
  pending work; cache eviction removes only that cached event's local links.
- [ ] Open `/login` and a public page while signed out, reload, sign in,
  open History, then sign out again. The page must render without the session
  recovery boundary or a null Timeline connection crash. Repeat at 390px.
  A pending discovery or account/database switch never exposes another scope.
- [ ] Open History from Things, Builder and a Component definition. Changes
  made through the API appear without opening an editor; older pages load on
  demand. The private Timeline folder never offers rename/move/share/delete.
- [ ] Edit a block/prop/definition, reload before Save and recover the exact
  draft. Type before Timeline discovery finishes, retry a failed IndexedDB
  write, and reconnect after going offline: original event ids and parent
  order survive. A failed capture cannot later report a successful flush.
- [ ] Save while another edit lands; the newer edit remains dirty and pinned
  for recovery. A background refresh must preserve the draft's original
  version fence as well as its content, so the next save cannot overwrite an
  unseen remote change. Switch account/data source during each async step.
  Repeat while an AI save completes: only an exact content acknowledgment
  clears a dirty editor. Late or metadata-only saves cannot erase new typing
  or an intentional empty page; a new Thing cannot inherit another Thing's head.
- [ ] Preview and restore an earlier version; a new event appears and later
  history remains available. Retry the same request after losing its response;
  it must return the original receipt. Changing its payload must fail.
- [ ] Merge independent fields and overlapping edits, missing vs null,
  reordered arrays, and two-parent histories. Choose each overlap explicitly;
  inspect the resulting comparison before applying. A changed live head,
  missing ancestor, foreign Thing or ambiguous merge base must refuse safely.
- [ ] At desktop and 375px, history lists, version comparisons, draft recovery
  and action controls remain readable and reachable without horizontal overflow.
- [ ] Create a named branch from a selected version, reload, pull it, and view
  its exact version after the event cache has been evicted. Push a descendant;
  published content stays unchanged. Attach another Thing through the API and
  verify each membership has an independent head and shares branch metadata.
- [ ] Select a version and use **Merge selected version…** on a named branch.
  Review independent changes and explicit overlap choices on desktop and mobile.
  Opening, cancelling and reopening the review must not reuse an aborted request.
  Lose connectivity after review: save locally, reload, then retry sync. There is
  one merged event and one branch advance, and the published Thing is unchanged.
  Race a newer branch head after preview; the refused push retains the merged
  version. A full command queue must preserve the already-captured event and
  offer a retry without changing its identity. Switching the selected row must
  not change the concrete version named in an existing review.
- [ ] Restore/merge a compact draft whose ancestry includes a folder move.
  It inherits the historical folder and latest draft content, not the live Thing
  or the older full snapshot's folder. Missing or ambiguous ancestry refuses.
- [ ] Queue a branch while another edit upload is in flight. Its selected
  local version must upload first; deferred work must say waiting to sync.
  Lose a push response and retry with the same identity. Race two pushes:
  one wins, the other remains actionable without claiming history reads failed.
  A refused push can be cancelled while keeping its version; an uncertain
  outcome cannot be discarded. Test wrong-account and generic CRUD access.
- [ ] Send Lopu a saved page whose block context exceeds the message budget,
  a dirty omitted draft, an unready editor and an explicitly empty page. The
  saved clean page is loaded with its real blocks; missing/unready drafts
  never become an empty replacement, including after continuation/resume.

## Editable record app primitives

- [ ] Planner controls: switch day/week, dates, filters and 5/10/15/20/infinite
  page sizes. Move a visit with arrow buttons, its date field and drag/drop;
  verify persisted order/date after reload and stale-revision refusal. Different
  drag groups and account changes must not carry a record into another target.
  Start a debounced search, then change its bound record or disable the view:
  the old pending change must not run against the new binding.
- [ ] Render two copies of one styled Component under different parent CSS
  variables. Each inherits its own theme; an outside element with the same
  class stays unchanged. Check desktop and 390px responsive rules, focus,
  dialogs and the full page through the footer.
- [ ] Copy a Component with deferred collection rows. Row Action bindings,
  dialog completion and stored media resolve to the new copies; runtime item
  fields and unused metadata grant no extra access. Test nested collections
  with small pages and visible budget failures for oversized data.
- [ ] In Add visit, choosing a job fills an empty title, preserves a typed
  title and retains drafts after a failed save. Save/Cancel/Escape return to
  the original screen. Reopen a dialog after a successful save and verify the
  old success does not close it again.
- [ ] Confirm visit/job cards include their authorized property, customers
  and crew. Duplicate links do not duplicate labels; archived customers and
  cancelled job assignments are excluded. Missing references show unavailable
  text instead of the final unrelated record's title.

- [ ] As a team member, open an ordinary shared page and choose its saved
  `$install` control. Cancel the copy dialog, then copy and open it on desktop
  and mobile. The page, Components and Actions are private and owned by the
  member; referenced team records retain their original access. Revoke the
  member and verify fresh reads/writes fail even from their owned copy.
  Changing account/page during the capability request prevents the write;
  changing it during copying prevents stale navigation or success UI.
  Refresh an open copied page after revocation: old records and edit controls
  disappear. Network errors and temporary server failures retain prior data.
- [ ] Copy a saved app with linked Actions and Components. Navigation, map
  markers, address suggestions and save receipts stay on the copied page;
  executable references point at copied Actions while the authorized data root
  stays unchanged. No private copied Actions execute for a foreign viewer.
- [ ] Traverse customer → property → job → visit. Page each related section
  beyond six records, create a child from its parent, and verify a new identity
  with prefilled references. Duplicate without copying media/ownership metadata.
  Time totals exclude archived entries; future completed/cancelled visits stay
  out of Upcoming. Quick status/image changes reject stale revisions and
  preserve unrelated fields. With the upload form expanded, selecting an image
  must not submit its shareId/title/attachment fields to the image Action.
  Post and page comments and nested replies.

- [ ] Local draft fallbacks use saved values only before editing. Clearing text
  stays empty; source refreshes retain the draft; navigating to a different
  record or starting another entry clears it. An address selection updates
  address and place ID together; typing the address clears the old place ID.
- [ ] Switch planner day/week, date, employee and status, then navigate dates.
  Filters persist in the URL and controls; large employee choices remain
  searchable. Linked fields open authorized records by readable title. Viewer
  roles and non-admin team views do not display write forms. Before/After and
  unlabelled Gallery media remain visible across cursor pages.
- [ ] Save and reopen a Component with its own source Action; create, PATCH and
  POST update preserve the binding. A page override still wins. Malformed
  source inputs/refresh policies fail instead of disappearing.
- [ ] Open a populated textarea, change it and save. No textarea/value render
  crash or false session-recovery screen. Internal links retain the SPA, and
  a drawer closes after following one of its links.
- [ ] In a tt-form create a record, repeat the same save and verify one ID.
  While editing, update that record from another client; both the first save
  and a retry after source refetch must reject the stale original revision.
  Start another clears the draft and generates a different operation ID.
- [ ] Search and page a tt-select source with more than 160 choices. A selected
  item outside the visible page remains selected; Enter in its search input
  must not submit the surrounding save form. Check long labels at 375px.
- [ ] Run a browser each with item/index inputs. Oversized batches fail before
  the first request, failed children are not retried, account changes stop
  later children, and child/sibling compute work shares the parent's limits.
  Protocol 1.8 refuses each/expressionLimits; 1.9 accepts them.
- [ ] Draft attachments → saved Action → readback → reload: committed files
  survive, failed saves retain drafts, repeat saves use the same shareId, and
  another record's result cannot mark this draft committed. Test linked and
  uploaded files, gallery/lightbox, Before/After labels and media pagination.
- [ ] Maps request only the visible page of coordinates through saved Actions;
  the map control itself makes no record requests. Check missing setup and
  provider failure, marker links, and the unchanged native compatibility path.
- [ ] Scroll forms, planner, drawer and opened media controls top-to-bottom at
  desktop and mobile widths; inspect clipping, overflow, focus and overlap.
  The composition fixture is local-only and does not prove a live migration.

## Browser Action pagination

- [ ] In Actions → New Action → full program, add a paginated request. Edit
  its destination, cursor and list fields in Fields and Source. Check the
  entire composer at desktop and 375px widths, including expanded arrays and
  the save controls; no clipping or horizontal overflow.
- [ ] Run an owned paginated GET against two real pages. Verify all records
  exactly once, including serials beginning with zero. Missing/repeated
  cursors, expired sessions, account changes and page/item/byte/time limits
  must fail clearly without presenting a partial list as complete.
- [ ] Prepare that Action with no execution version, 1.7 and 2.0 clients:
  each must receive 409. A 1.8 client succeeds. Ordinary 1.7 browser programs
  and server Actions keep their previous execution and limit behavior.

## Remote brightness and files

- [ ] Android selected folders: use only a synthetic test folder with the system
  picker. Verify cancel, activity pause/resume/recreation, account/origin change,
  expired pending selection, persisted restart readback, Check folder and Remove
  access without file deletion. A second account reference must retain its OS
  grant; failed storage must never release an existing reference. Unknown size,
  virtual items, loading/partial providers, missing folders and changed bytes
  with an unchanged timestamp must refuse a complete scan/read. Run Android JVM
  tests and `android/scripts/test-mobile-devices.sh` with a private local fixture;
  the optional `folderSelection=true` test still requires real picker selection.
- [ ] Android folder-control fixture: open
  `/scripts/mobile-folders.browser.html?platform=android` at phone and desktop
  widths; choose/check/remove and fail a request. Retain prior selections and
  avoid overflow. Check the installed signed-in app's native list result too;
  synthetic browser responses cannot prove provider permissions.

- [ ] iOS selected-folder access: choose a synthetic Files folder, cancel the
  picker, relaunch and check the retained grant, then remove access without
  deleting its contents. Switch account/origin or background during selection,
  hashing and reads: stale callbacks never publish bytes or leave controls busy.
  A missing/revoked provider, symlink, changed inode/version, colliding name or
  scan limit must fail without a complete/empty inventory. Hash an 8 MiB + 17
  byte fixture independently and verify its final partial read. Run native
  `MobileFolderTests` and web `test:file-sync`.
- [ ] Folder-control remount regression: open
  `/scripts/mobile-folders.browser.html` in StrictMode at 1280px and 390px,
  choose/check/remove synthetic grants, arm a failure and check again. Existing
  selections remain visible, controls recover after remount/cancellation, long
  names wrap and action groups fit without horizontal overflow. This fixture
  proves UI behavior only; signed-in native picker acceptance is separate.

- [ ] Native iOS pairing: select a compatible local origin, sign in, add this
      device from Things and Settings, reload/relaunch and verify exactly one
      iOS device. Interrupt prepare/complete and retry; change accounts/origins
      during requests; background/foreground the app; revoke the credential and
      reconnect explicitly. Keys/credentials must never appear in bridge replies.
      Run `iOS/scripts/test-mobile-devices.sh` with a disposable local fixture;
      keep simulator signing enabled so secure-storage failures are not bypassed.
- [ ] Mobile device contract: pair signed synthetic iOS and Android descriptors,
  list/read them through the owner API and reload Things. Their platform must
  survive server and client projections without becoming macOS or acquiring
  desktop controls. Changed proof fields and foreign owners must be refused.
- [ ] Persistent sync (acceptance pending native adapters): edit both copies,
  delete one while editing the other, interrupt after accepted publication,
  restart with the same operation IDs and fill the journal disk. No file may
  be overwritten/deleted from an incomplete scan or unconfirmed receipt. Change
  account/origin/data plane during each async stage. Run `test:file-sync`; its
  simulated transport tests do not replace real native/cloud byte checks.

- [ ] A running macOS app with an empty or whitespace-only name must use its
  bundle identifier in the heartbeat. Blank identifiers are skipped before the
  64-app limit; the full state update must still reach the server.

- [ ] On a paired Apple Silicon Mac, change main-display and per-display
  brightness, verify the real panel and next telemetry value, then restore it.
  A display without a usable setter stays unavailable. Existing pairings gain
  updated capabilities on a higher-revision heartbeat without being re-paired.
- [ ] Adjust the brightness and volume sliders with arrow, Home/End and
  PageUp/PageDown keys. Each change must send one remote command and reach the
  observed device state; the thumb must not move without applying the change.
- [ ] Open `/things?files=thingtime` and a device's Files drawer section at
  desktop and 390px widths. Exercise grid/list, name/type filters, sort, hidden
  files, long names, selection, context menus, folder navigation, and the
  expanded pop-up. Scroll the full page, drawer list and pop-up to their ends;
  menus and approval/cancel controls remain visible and inside the viewport.
- [ ] Copy and cut synthetic files and a nested folder between Thingtime and
  an unlocked paired Mac, and between two folders on the same device. Verify
  byte hashes, destination listing and source retention/removal. Refuse existing
  names, self-descendants, links, oversized files and changed source versions.
  Cancel or fail a destination write: original files must remain. A successful
  remote source removal goes to Trash; an uncertain move must not be retried
  blindly. No test should read unrelated home-directory files.
- [ ] Verify deny and ask-every-time device settings, locked sessions, old node
  capabilities, an unapproved upload account, expired results and another
  account's command IDs. Command history/events never contain chunk bytes.
  Repeat directory listing after temporary-upload cleanup: scanning on a
  duplicated descriptor must not consume the subsequent listing's cursor.
- [ ] Session-lock policy checks and lock confirmation must use the narrow
  session snapshot, without enumerating Bluetooth or other hardware. Run the
  controller tests in an unsigned XCTest host: locked approved commands and
  unlocked unapproved commands must be refused, desktop command replay must
  send once, and explicit telemetry refresh must replay its retained response.
  Hardware telemetry and privacy permissions require separate signed-app checks.
- [ ] Run native `swift test`, `test:devices`, `test:things`, `test:attachments`,
  `test:api-capabilities`, a complete web build, and Electron tests. The
  opt-in `TT_BRIGHTNESS_HARDWARE_TEST=1 swift test --filter DisplayBrightnessTests`
  briefly changes and restores the actual display; do not count a skipped
  hardware test or synthetic UI relay as real remote-transfer acceptance.

- Connections/index rollout: keep external-source authorization and private-subspace membership fences after merging shared readers. Stub DNS alongside fetch in outbound redirect tests so machine-local `.test` resolution cannot bypass credential-stripping assertions.

## Integration catalogue

- [ ] As an admin, Prepare builder pages twice: the first call creates the
  integration hierarchy and the second reports unchanged, with zero skipped.
  Anonymous/non-admin calls must fail. Verify capability 1.2.0 before seeding.
- [ ] Follow index → service → individual example → service → index. Confirm
  all 60 Lodash examples fit on one service page and every example resolves
  a real component. Run a chart, a transformation and an API example.
- [ ] At desktop, 390px and 320px, scroll index and service pages to the bottom,
  open the inspector, edit an example input override, save a private copy,
  reopen it and check the default system page remains unchanged. Public templates
  must default to Private when copied; an owned page retains its audience.
  Editing the inputJson block argument must refresh the visible demo inputs. Keys and
  results must never appear in saved page/component documents.

- [ ] Assert 500 unique recipes, pinned CDN URLs and schema-valid private saved
  Things with `test:library`. Run the real browser harness, inspect every failure,
  correct obsolete provider endpoints/defaults and rerun corrected examples.
- [ ] At desktop and 390px widths, search for no results, reset filters, select a
  provider/type/access filter, paginate and scroll the full page to its footer.
  Open Try it, Source and Reuse; check wrapping and horizontal overflow.
- [ ] Save one example, open all three private Things, run the component, and
  verify that its Action Thing prepares the same input payload. Retry a partial
  save using the same copy identifier; account switches start a fresh copy.

## Remote integration runtime

- [ ] Run a pinned visual module and a pure transformation in Chrome. Confirm
  opaque frames and successful worker loading; a module worker bootstrap must
  not silently fail in an opaque-origin frame. Cancel, rerun, invalid JSON and
  input/response limits must resolve visibly without leaving Run disabled.
- [ ] On desktop and mobile, expand key entry and switch views; scroll the whole
  page, check output wrapping, show/hide/clear, and verify that account changes
  discard credentials. Saved Things contain only defaults and registry IDs.
- [ ] Verify no remote package loads while browsing, arbitrary IDs/URLs cannot
  execute, redirects and live Stripe keys are rejected, anonymous API calls fail,
  and `/library/sandbox.html` receives its sandbox CSP on the built deployment.
  Run `test:library`, `test:api-capabilities`, `test:vercel-config` and a full build.

## Service workspace and Vault environments

- [ ] Dashboard, planner, job cards and visit histories show the property street
  address, linked customers and assigned crew. Check multiple linked customers,
  unassigned visits, moved jobs and narrow screens. Customer/B2B views must not
  disclose another customer's name, hidden staff names or raw record IDs.

- [ ] Verify Maps under production CSP: the SDK loads and renders/clicks markers
  with a restricted key, without inline-script or eval exceptions. Check the
  Google SDK/service hosts remain explicit and no wildcard script host is added.
- [ ] Change an existing visit's job; its nested record folder moves with it and
  another time/resource log can still be added without a folder conflict.

- [ ] At desktop and mobile widths, scroll the workspace and every opened record
  dialog to both ends. Menus and dialogs stay above the Thingtime header and
  builder toolbar, with reachable controls and no horizontal page overflow.
- [ ] Open a property and create a job, then schedule a visit from that job.
  Date/time inputs persist after reload, including native picker/autofill paths.
  Job, property and visit links retain context and display names instead of IDs.
- [ ] Use record context menus to edit, duplicate, delete and restore. Cancel is
  non-mutating. The common Trash includes time logs, usage and visits as well as
  directory records. Check before/after media, per-file metadata, comments,
  profile thumbnail/banner choices and reload persistence.
- [ ] Drag visits between days and reorder within a day; verify day/week navigation,
  keyboard ordering and date controls. Log a timed sub-job and equipment usage
  with employee, battery percentage, vehicle, fuel and travel times.
- [ ] Verify Customer/B2B isolation, staff write limits, owner membership protection,
  stale-edit conflicts, explicit private ACLs, moderation and immediate revocation
  on workspace, bound page, comments and attachment requests.
- [ ] In Vault, create a secret in a selected environment. Move an existing secret
  and provider to another environment and Ungrouped without re-entering a value.
  Cancel preserves the previous environment; no response reveals encrypted data.
- [ ] With restricted Google keys, test autocomplete, selecting a result, map marker
  navigation and manual address entry. Switching Vault environment must select
  the matching keys; missing/ambiguous entries show an actionable state.


## Real browser portable transfer acceptance

- [ ] On desktop and mobile, copy a Thing and use Cmd/Ctrl+V on the Things
  canvas and inside Import. Require ready content without a file chooser;
  editable search/text controls must keep native paste. Test clipboard denial,
  invalid content, selection cancellation and account changes. Select and drop
  multiple JSON/ZIP files with colliding portable IDs; all validate before writes,
  import independently in order, and stop on error without replaying completed
  imports. Confirm every copy and attachment through the API and clean fixtures.
  Expand the input panel and scroll to both ends; footer controls must remain
  reachable above floating DevKit controls at mobile widths.

- [ ] Export an authorized chat whose historical participant has a public HTTPS
  avatar. With export capability 1.14.0, require exact image bytes in its ZIP,
  no original URL in the archive, a fresh private avatar after normal upload/import,
  and successful re-export after the source URL is unavailable. Refuse HTTP,
  redirects, private-network DNS, invalid images and excessive sizes without a
  partial archive; do not bypass upload approval or create live recipients.

- [ ] Run `node --import tsx --test app/api/utils/things/recordingTransfer.integration.test.ts`
  from `remix/` with `TT_TRANSFER_RECORDING_TEST=1 TT_TRANSFER_REMOTE_DEV_TEST=1`,
  the approved dev/PR-preview URL and username, and an ephemeral fixture cookie.
  Verify synthetic WAV ZIP bytes, a fresh durable recording ID, anonymous denial,
  source-deletion independence, re-export and both content/Thing 404 cleanup.
  No microphone or transcription is used. If upload start times out before an ID,
  reconcile the logged stable request ID with the identical upload metadata before
  another run; never generate a replacement operation to mask uncertain completion.
  A default skipped test is not acceptance or playback/transcript coverage.

- [ ] Run `node --import tsx --test app/api/utils/things/libraryTransfer.integration.test.ts`
  from `remix/` with `TT_TRANSFER_LIBRARY_TEST=1 TT_TRANSFER_REMOTE_DEV_TEST=1`,
  the approved dev/PR-preview URL and username, and an ephemeral fixture cookie.
  Verify all nine kinds, copied schema/component references, copy-of-copy content,
  anonymous folder denial and 18-record cleanup. The test logs its fixture marker
  before writes. If an import times out without IDs, do not blindly rerun: wait
  out the server deadline, reconcile that marker in Things plus theme/algorithm
  libraries, and resolve any retained records through their canonical APIs first.
  A skipped run is not acceptance; this HTTP test does not replace UI checks.

- [ ] Run the real live-image archive acceptance with explicit
  `TT_TRANSFER_LIVE_MEDIA_TEST=1 TT_TRANSFER_REMOTE_DEV_TEST=1`, a dev/PR-preview
  `TT_TRANSFER_TEST_URL`, the expected `TT_TRANSFER_TEST_USERNAME`, and an
  ephemeral authenticated `TT_TRANSFER_TEST_COOKIE`:
  `node --import tsx --test app/api/utils/things/liveChatMedia.integration.test.ts`
  from `remix/`. It requires the existing self-only fixture, never adds members,
  and verifies ZIP bytes, fresh imported attachment/message binding, anonymous
  denial, unchanged source history during transfer, independent copied bytes
  after source deletion, and 404 cleanup. A default skipped run is not acceptance.

- [ ] A member exporting a live chat must retain a custom emoji referenced by
  another participant, without needing to own its definition. Verify the new
  archive has independent personal emoji bytes and preserves the reaction.
  Standalone export of that other-owned emoji must still be denied; blocked,
  pending, foreign-namespace or missing definitions must not produce a partial
  archive. Negotiate export 1.12.0 before expecting this behavior.

- [ ] After the canonical self-only live chat fixture passes, run
  `TT_TRANSFER_LIVE_CHAT_BROWSER_TEST=1 node --import tsx scripts/live-chat-transfer-browser.integration.mts`
  from `remix/`, using an ephemeral approved preview session and expected
  fixture username. Verify real clipboard Copy, ZIP download/file-picker import,
  exact history, unchanged source messages and imported-copy cleanup. The test
  refuses chats containing anyone else and never sends messages or creates a
  live chat. It writes fixture content to the macOS clipboard. Media and AI
  history require separate acceptance; do not infer them from this test.

- [ ] Messenger details: open Transfer with an active or pending membership;
  Copy and Download must be accessible, but Cut must be absent. Open Download
  and Import dialogs above the drawer at desktop/mobile widths, scroll the
  drawer fully, and confirm opening/closing controls sends no chat mutations.
  `node --import tsx scripts/messenger-transfer-ui-smoke.mts` in `remix/`
  covers this with a fictional account; live clipboard/history acceptance is separate.

- [ ] When wiring live Messenger export, supply a complete authorized snapshot
  including former authors/reactors and every thread. Preserve edits, tombstones,
  reply links and safe historical system content; never export membership roles,
  receipts, source user authority or credentials. Reject incomplete/oversized
  history rather than emitting a truncated successful archive.

- [ ] Stall export metadata: Copy/Download must leave busy state within 30
  seconds with an actionable error and no automatic retry. Retry Download after
  recovery produces a real ZIP. Check desktop/mobile dialog bounds. Cancellation
  and account changes prevent late exports; file-byte downloads are not subject
  to the metadata deadline.

- [ ] Right-click a fixture folder in Things. Copy and Cut must put all nested
  history on the real OS clipboard; Cut alone must not move/delete it. Download
  from that same context menu must produce a ZIP containing the folder and its
  descendants. The real browser harness exercises these controls before the
  shared Transfer-menu checks.
- [ ] Stall the archive GET indefinitely: within 15 seconds, show a recoverable
  timeout with Retry, not permanent "Opening private history". Retry must load
  normally after the network recovers. Unmount/account changes must cancel the
  deadline and prevent late responses from exposing the previous account's data.

- [ ] With explicit disposable dev-session variables, run
  `node --import tsx scripts/transfer-browser.integration.mts` from remix.
  Requires `TT_TRANSFER_BROWSER_TEST=1`, a PR preview origin, expected fixture
  username and ephemeral cookie; never store the cookie in a file or command
  argument. This opens fresh headed Chrome and overwrites the macOS clipboard
  with disposable fixture data. Check Copy/Paste import, Cut/Paste move,
  downloaded JSON and ZIP imports through the file chooser, desktop/mobile
  bounds, and successful cleanup.
- [ ] Additionally set `TT_TRANSFER_BROWSER_BINARY_TEST=1` only when the fixture
  already has upload approval and its normal rate-limit window permits it.
  Select a generated two-image ZIP, click Upload, import, download the actual
  ZIP and re-import that downloaded file. Both same-name/same-size images must
  survive browser dedupe with exact bytes and annotations. Delete the source
  archive and download the copy again; require independent file IDs and bytes.
  Inspect `media-desktop.png` and `media-mobile.png`, and require every fixture
  upload to return 404 after cleanup. A refusal or unrun opt-in is not acceptance.
  This currently added media phase still needs its first live passing run.

## Private chat archive import integration

- [ ] Run the opt-in `test:transfer-binary` against the approved upload-enabled
  dev fixture. Verify archive avatar/message bytes and annotations survive ZIP
  re-import and source deletion; all created roots and uploads must be cleaned
  up. This storage test complements, not replaces, the visible gallery checks.
- [ ] Include an imported custom reaction in that real ZIP test. Verify the
  projected emoji ID/bytes and re-export after deleting the source emoji;
  fixtures must use the stored `emoji` purpose, not upload alias `custom-emoji`.

- [ ] Owned archives appear as private root entries in Things/folders, never as
  separate historical message/person rows. Open reaches the read-only archive
  page with the correct Back link. Other users, PATs, apps, service accounts,
  deleting roots and custom planes do not list them. Exporting an owned folder
  preserves the entire included archive group and its folder placement.
- [ ] On desktop/mobile, expand participants, scroll all history, open/close
  Transfer → Download, retry a failed load and switch/sign out. The importer is
  You; historical people have Archived badges and no profile/mention/send/react
  actions. Old private content disappears on identity refresh. Check fixed-nav
  clearance, long text, reply links and modal bounds. The local fictional smoke
  is `node --import tsx scripts/archive-ui-smoke.mts` from remix; it proves no
  real account lifecycle or media bytes. Open the historical gallery lightbox,
  confirm shielded media cannot be reached by its navigation until Show Anyway,
  and check pending badges and file download links. Flagged historical avatars
  and unavailable files must not be fetched. Referenced owner-bound custom emoji
  images render; missing/flagged/foreign images show an unavailable placeholder
  without fetching them. No historical reaction chip performs a live action.

- [ ] Cut an owned archive and paste into another owned folder, then back to
  root: only root placement/timestamp change; message, participant, reply,
  reaction and media IDs remain identical. Stale/deleting/mixed-kind roots,
  historical children, foreign folders and non-first-party callers must fail.
  Re-read the full history and verify quota is unchanged. The selected origin
  must advertise bulk 1.4.0; repeat after deleting the containing folder.

- [ ] Download/Copy an owned archive, then re-import: preserve every historical
  message, reply, reaction, archived identity and media byte under fresh private
  IDs. Optional traversal must not truncate history. Missing emoji/media access
  or excluded required files/links must fail the whole export. Independent child
  roots and non-first-party owners cannot export archive history. Require export
  1.9.0 on the selected origin; repeat with avatar, gallery and custom emoji bytes.

- [ ] Use a real stored-upload emoji ID (emoji_ plus 64 lowercase hex digits)
  in live Messenger and an archive. Import must remap it to the fresh personal
  emoji; archive reads and message projections must retain/resolve the token.
  Legacy UUID/short IDs still work. Oversized noncanonical IDs and invalid hash
  characters fail; feed reactions still reject every custom token. Verify real
  image bytes and rendering separately from parser/identity unit tests.

- [ ] Run the explicitly enabled `test:transfer-archives` against the provided
  dev fixture only after its capability preflight succeeds. Verify no skipped
  live test and no cleanup failures. It covers folder export, metadata ZIP
  encode/decode and re-import, move and source-deletion independence; separately
  test avatar/emoji bytes and the visible chat UI.

- [ ] GET /things?id=<archive>&archive=true as the importing owner returns the
  complete historical group, exact text, reply/thread/reaction references and
  ordered attachment IDs. It must not return userId, ACLs, roles, tokens, S3
  paths or live-user lookup results. The client requires api.things 1.15.0.
- [ ] Archive attachment metadata preserves labels, order and target IDs in
  one bounded batch. Blocked/noncanonical media is omitted, pending owner media
  has pending=true and NSFW media has nsfw=true. No moderation diagnostics,
  object/upload keys or unknown crystal fields escape. attachmentTargets still
  covers blocked bindings, preventing incomplete exports. Verify the shared
  gallery with real stored image/video/audio bytes separately from fixture UI.
- [ ] Signed-out/PAT/app/service readers cannot use archive mode. A foreign,
  missing, deleting or custom-plane archive does not expose history. Oversized
  or inconsistent history returns an error, never a truncated success. All
  responses are private/no-store, including auth and retryable failures.

- [ ] Delete an imported archive through DELETE /things from the owner session:
  drain stored files, remove all history rows and refund storage. A stale
  expectedUpdatedAt returns 409 before cleanup. A deferred provider operation
  returns a sanitized retryable error, retaining history for another deletion.
- [ ] Repeat as another user, PAT, app, service account, cross-origin caller or
  custom data plane: no archive lookup/deletion authority. A participant/message
  ID cannot delete the archive. Require api.things 1.12.0 before client deletion.

- [ ] Import a complete archive with folders, avatars, message galleries,
  replies, deleted tombstones and custom emoji reactions. Verify fresh IDs,
  exact history, importer-as-self and archived counterparts; no real user,
  membership, invitation or notification writes. This awaits archive UI/export.
- [ ] Make a later archive fail. Earlier completed archives use whole-archive
  cleanup; deferred object deletion retains their roots and earlier dependencies
  in remainingIds. Cancel during the final commit: do not report success.
- [ ] Reject orphan/mixed-kind archives and source participant userId/roles
  before any writes. Generic Thing CRUD must not modify archive records.
- [ ] Require api.things-import 1.9.0 before upload/import; reject pre-archive,
  missing and incompatible-major manifests from the selected origin.

## Feature Stack activity and run chat

- [ ] Open a saved run with one merged, one conflicting, and one failed target.
  Only the merged target contributes to progress; each card names its next step.
  A running merge gate says waiting, not working. No rolling finish ETA appears.
- [ ] Check absent/stale heartbeats, closed PRs, queued workers, all-merged and
  stopped runs. Fresh PR status and old worker telemetry remain distinguishable.
- [ ] Open Ask Lopu, send a question, observe queued/answering/answered and failed
  delivery. Turn auto-refresh off; manual Refresh still works. Switching runs or
  accounts removes the prior conversation and draft immediately.
- [ ] Simulate accepting a POST then losing its response: Retry same message
  creates no duplicate. Delay a GET across Send; its older response must not hide
  the accepted question or a newer reply. Test long text and keyboard focus.
- [ ] Test online/offline/old-controller/ended states. New sends are disabled when
  unavailable; a saved uncertain request remains retryable with the same UUID.
- [ ] Check the entire dashboard from top to bottom at desktop and 390px widths,
  open and close chat, scroll long replies/history and verify no overflow.
- [ ] In the updated trusted action, ask what the run is waiting for. Verify the
  response against its actual job/step/PR facts; asking to restart does not restart.
  Cancel/restart a test run and prove stale attempts cannot publish new replies.
- [ ] Check unauthenticated admin reads/writes, bad/stale/cross-run signatures,
  oversized bodies, lease expiry and capability negotiation. All chat responses,
  including errors, are private/no-store and expose no worker lease or credential.


## Session read recovery

- [ ] Keep an unsaved draft and an expanded panel open, fail both background
  `/api/root-data` reads, and return to the tab: the same page and component
  instances remain mounted. Restore connectivity: data refreshes without reload.
  Repeat at desktop and 390px widths. A cold-start failure retries on focus,
  reconnect and a bounded timer; never replay a mutation.
- [ ] Fail a root read after switching or signing out in another same-origin tab:
  old account content disappears and cannot be restored by a delayed read.
  401/403 and malformed responses clear the fallback; changing route/query/origin
  cannot borrow the previous route's data.

- [ ] Fail the first `/api/root-data` GET after sign-in: one automatic retry
  restores the app without repeating the login POST. Fail both reads: show
  a clean error with Try again and Reload page, never a raw stack or response.
- [ ] Restore connectivity and click Try again: render current session data.
  Cancel navigation during a request/backoff: no abandoned request retries.
- [ ] Switch accounts with a delayed/failing root read: previous account content
  disappears immediately; stale generations cannot reveal it. Successful
  switches reset account-owned component state. OTP challenges stay mounted.
- [ ] Check recovery at desktop and 390px, scroll top to bottom, and keyboard
  focus both buttons: no clipping, overlap or horizontal overflow.

## Inherited Thing context menus

- [ ] Type/paste a query, change kind/view/display/sort/group, open a Thing and
  use browser Back/Forward and reload. The URL and controls retain the same
  search and rules. Fast consecutive changes must not drop query characters;
  folder navigation clears only the new entry's query, not the previous entry.
- [ ] Drawer destinations and Thing-menu Open/View data are real anchors:
  command/control-click, middle-click and the browser's open-in-new-tab menu
  leave the current page unchanged. Alt/Shift keep browser-native behaviour.
  Mutations remain buttons; disabled actions have no navigable href. Drawer
  reorder ignores modified pointer presses, and profile/settings are sibling
  links rather than nested interactive controls.
- [ ] Open the same recording/post from Things (grid, list, columns, kebab and
  right-click), its post card, the generic Thing page and recording activity.
  Base labels/order come from the Thing menu; recording activity targets the
  recording ID, never its processing-job ID. No per-card lookup on initial paint.
- [ ] Test keyboard arrows, Escape/back, focus return, touch, pinned menus,
  long labels and the full page/menu scroll at desktop and 390px. With a visible
  scrollbar, the menu's right edge stays inside document.clientWidth minus 8px.
  Options loaded while a submenu is open replace stale options immediately.
- [ ] Post privacy opens beneath Share / permissions, preserves Custom and
  hidden-link consent, and rolls back failed changes. Moderator-only flairs,
  reports, approve/remove, pin, lock, NSFW and spoiler keep their existing guards.
  Bound media and foreign Things never gain ordinary owner mutation rights.
- [ ] Cancel Send to Lopu: no mutation. Try a foreign, public, bound or unavailable
  recording and switch account/unmount during lookup or confirmation: no handoff.
  Missing/wrong-origin/breaking api.things-actions blocks before any write.
  Repeated confirmed handoffs still deduplicate through the protected writer.
- [ ] Multi-select Things: bulk actions retain their exact target count; Send to
  Lopu is absent. Test folder clipboard/paste and explicit Open versus Preview.
  Message edit/delete still pass through chat-membership authorization.

## Recording folder transfers

- Cut an owned durable recording, paste into an owned folder, and confirm the
  same recording ID/bytes/ACL remain; no upload or deletion should occur.
- Download that folder as ZIP and re-import. The fresh recording must be filed
  in the fresh parent folder, not silently moved to My Things root.
- Import a lone recording into Current folder. Delete the destination during
  placement and check explicit failure/compensation, never a dangling folder.
- Refuse draft, bound/profile/linked, foreign-owned and custom-endpoint moves;
  an old bulk capability must prevent client dispatch.

## Recording transfer lifecycle

- [ ] `recording-import` upload starts require private-upload approval, including
  when public uploads alone are approved. The same request ID cannot be reused
  across recording-import and ordinary recording/post purposes. Completed drafts
  retain expiry; expired or already committed draft replays return 409.

- [ ] Verify normal approved
  uploads retain recording purpose throughout import; incomplete imports stay
  expiring drafts, do not appear in My Things, and are reclaimed normally.
- [ ] Verify committed imports are new private recordings with preserved bytes
  and annotations. Replay, another owner, expired/bound/profile media and wrong
  byte counts must fail without changing existing recordings. Verify quota and
  metadata changes commit together and a failed commit leaves a recoverable draft.
- [ ] Export a standalone recording and a mixed recording/component ZIP on
  desktop/mobile. Download/clipboard/import/re-export must preserve bytes and
  annotations with new IDs, including embedded recording URLs and file-ID
  collisions. A no-files recording export must fail, not create an empty copy.
- [ ] Simulate a lost import response, then close the dialog. It must not retry
  the mutation or delete potentially committed recordings. A ready upload-start
  receipt must go directly to completion metadata, never PUT the bytes again.

## Portable theme transfers

- [ ] In Settings → Things → Feed algorithms, copy/download a trained profile,
  then import JSON and ZIP at 1280px and 390px. Verify exact weight maps and
  training statistics, fresh private/unshared copies, unchanged active selection,
  anonymous/other-owner denial and no overflow through full-page scrolling.
  The private-interest warning must be visible before export and on import.
- [ ] Reject algorithm transfer fields that attempt to set sharing, active state,
  lineage or training events. Reject invalid/out-of-range weights and statistics
  before writes; a later mixed-import failure uses the dedicated delete writer.

- [ ] On `/themes`, use Transfer to copy/download a saved theme at desktop and
  mobile widths. Scroll the full page, open the transfer dialogs, then import
  JSON and ZIP files. Verify fresh private copies in My themes, equal resolved
  tokens, no change to the active theme, and denial for anonymous readers.
- [ ] Reject theme entries with account fields, folder placement, child Things
  or attached galleries before writes. A later mixed-import failure must clean
  new themes through the dedicated theme delete writer, never generic CRUD.

## Background AI execution and recovery

- [ ] With disposable data and `LOPU_CHAT_PROVIDER=test`, send a reply, navigate
  away, close its tab with another origin tab open, then repeat with all origin
  tabs closed. Reopen task overview/chat: one user turn, assistant turn and set
  of tool receipts. Start two separate chats; both progress independently.
- [ ] Same-chat concurrent replies are refused. Retrying uncertain admission with
  its identical ID never increases inference/billing; changed payload gets 409.
- [ ] Stop, reload and Retry / Continue: keep partial text and completed receipts,
  never replay old approvals. Cover missing done, malformed JSON, complete tool
  JSON without closing fence, max-token truncation, deadlines and provider loss.
- [ ] Switch accounts during requests, including switching back: no stale output,
  patch or navigation crosses sessions. Reject foreign owner/origin/data-source
  task reads and output for deleted/inaccessible conversations.
- [ ] Desktop and 390px: drawer sub-tab, Running/Needs attention/Recent, expanded
  output, Stop, chat links and recovery buttons. Scroll entire pages/chats and
  open tool details; check static rings, wrapping, clipping and overlap. At
  480–767px the header account link occurs once and notifications fit.
- [ ] Interrupt worker support in a disposable browser: direct observation reuses
  the same accepted operation with no duplicate output. Verify built manifests
  and >=300-second server function budget. Check musing, voice transcript reply
  and AI completion after navigation; real provider acceptance needs configured
  credentials, separate from provider-less fallback/validation fixtures.

## Unified Lopu conversations, scheduled Things and discussions

- [ ] Model and settings popovers remain visible and clickable above the floating
  Lopu window/mobile scrim. Repeat on `/lopu` and embedded chat at 390×844,
  desktop, and a short viewport. Select a model after scrolling the list; toggle
  a setting and reopen to confirm it sticks; test repeated trigger taps,
  Escape, and outside taps without closing the chat. Scroll to the last setting.
  Regression fixture: `/scripts/lopu-popovers.browser.html?surface=floating&autorun=1`
  (`surface=page` or `surface=embedded` for the other real surfaces). Synthetic
  HTTP/preferences only; assert hit testing, not just DOM presence. Chakra's
  **positioner wrapper** must use the shared popup layer; content-only z-index
  leaves a visible-in-DOM menu trapped beneath the window.

- [ ] With a musing, AI completion, or chat request without a chat ID running, open a fresh Lopu chat on the page, floating window, and Messenger. It must show Send and accept a first message; Stop must not cancel unrelated tasks. An existing chat with a running reply or workflow must still prevent duplicate sends and stop its own task. Regression: `lopuRecoveryReload.test.mts`.


- [ ] A saved Lopu reply stopped by a tool/hop/time/token limit automatically continues without a fixed count cap with fresh request IDs and the same chat/model. Stop, an account change, pending confirmation, incomplete tool, missing saved assistant, or a truncated stream prevents continuation. Switching chats must not redirect the continuation or change the newly selected model. Continuations do not resend attachments, stale builder blocks, or confirmation grants; provider/network failures keep manual Retry / Continue available. Exceed the former 24 tools, 12 hops and four-minute deadline; a healthy task continues. Hosting checkpoints rotate only after completed tool batches.
- Browser regression: `/scripts/lopu-send.browser.html` mounts the real chat
  view, uploader, store and background-task transport with synthetic HTTP. Run
  the full send checks: type while an upload is held; Send/Enter stay blocked;
  submission collapses the tray immediately; acceptance clears its files while
  the reply is still running without deleting committed media; pre-acceptance
  rejection restores files and preserves newer typing; retry clears correctly.
  The old disabled-field and unstable imperative-handle guards must fail it.

- [ ] The floating Lopu header expand control is a link to `/lopu` (or
  `/lopu/voice` in voice mode). Normal click expands in the current tab;
  Cmd/Ctrl-click, middle-click, Shift-click and the context menu retain native
  link behavior without closing the original chat. Check desktop and mobile.

- Browser regression fixture: `/scripts/chat-attachments.browser.html` uses the
  production Lopu/Messenger composers and uploader with synthetic HTTP/storage.
  Run its paste/drop checks at desktop and 390px, then inspect both trays and
  attachment detail popovers. No real messages or uploaded files are created.
  This worktree (`thingtime-chat-attachment-input`) uses localhost port 13100
  (HMR 13101, Nitro 13102). Funnel is unavailable: the installed Tailscale CLI
  wrapper points to a missing `/Applications/Tailscale.app` binary.

- [ ] Paste screenshots/files and drop multiple files directly on the Lopu and
  Messenger text field with the media tray closed. Each appears once; ordinary
  text paste/drop still edits text. Disabled/editing composers reject files.
  At desktop and 390px, scroll through an expanded tray and open its controls;
  check overflow. Lopu clears media at message acceptance while the reply is
  still streaming; a rejected send retains media for retry.

- [ ] Read a page with related components, search/list Things, and follow each
      Open anchor before and after reloading the chat. Verify actual hrefs,
      keyboard and new-tab navigation, safe external links, long labels at 390px,
      expanded details, and top-to-bottom scrolling. Unsafe URL schemes stay text;
      unsaved drafts and unresolved references do not invent destinations.

- [ ] At 390px width, historical tool rows put long summaries below their label
      and status icon, not in a narrow side column. Check approval, success and
      failure states through the full chat scroll; desktop retains compact rows.

- [ ] Reload a chat containing a tool that requested confirmation, then a later
      successful confirmed call. The historical request says "Approval requested"
      without a failure icon or renewed Confirm button; the later success stays
      successful. Actual permission/provider failures still render as failures.

- [ ] Keep a tab open across a deployment that adds a required capability.
  If a task reports an incompatible contract, Refresh task must negotiate a
  current manifest without reloading the tab or changing the account. Repeat
  after offline, HTTP failure and timeout. Wrong-origin, missing or breaking
  contracts must still prevent the dependent operation.

- [ ] After Lopu creates a reminder or reports a failed action, ask what
  happened in a later turn and after reload. Its server-loaded history retains
  bounded public success/failure receipts, never raw results or approval tokens.
  Verify current state before changing or repeating an earlier action; history
  is not fresh authorization. Test split assistant replies and tiny context caps.

- [ ] Native bridge 1.3: start direct audio in a populated chat and confirm
  context recall; switch back to text and reload both speakers' saved turns.
  Disconnect during saving, quit/reopen, retry and verify no duplicate turns.
  Switch account/domain while a save is in flight: no transcript crosses the
  boundary, no old save navigates a new conversation, and credentials are not
  stored in the on-device outbox. Test queue-full/disk-failure recovery, native
  transcription-only chat reconciliation, old-build upgrade messaging, and
  stopping during microphone permission or WebSocket startup.

- [ ] Direct web voice: start in an existing text chat, speak, switch back and
  reload; both speakers remain in that chat. A new voice chat gets one ID.
  Go offline during saving, reload and retry; no duplicated turns or new AI
  requests. Stop while granting microphone permission; no late stream starts.
  Switch accounts during a fetch/save and verify private history never crosses
  accounts. Test the pending-save/retry panel at desktop and 390px widths.
  On a deployed build, confirm the CSP permits only the supported voice host
  and the microphone session connects without a CSP violation.

- [ ] Desktop and 390px: switch Chat → Voice → Chat repeatedly; keep the same
  chat ID, history, draft and attachment selection. Reload a saved transcript.
  Check device transcription and direct-provider voice separately.
  Route exports must share the exact component identity, not separate wrapper
  functions: wrappers remount the composer even when they render the same page.
  Search for a long unbroken Thing ID: labels wrap within the picker, its Done
  button remains reachable, and the composer Send button stays fully in view.
- [ ] Attach a device file and select an owned Thing. Send once, refresh and
  verify the file still opens privately. Retry failures and switch accounts
  during upload; never bind, display or delete another account's attachments.
- [ ] Open a note, todo, recording and post from `/things`. Open their preview
  dialogs and detail pages, scroll top to bottom, and post/load older comments.
  Verify each comment is its own Thing with targetId; original crystal stays
  unchanged. Test hidden links, read-only audiences, deleted parents and logout.
- [ ] Ask Lopu to comment; the full proposed comment and target are shown before
  Confirm. Cancel must write nothing; changing text or target invalidates approval.
  Use an ordinary request without explaining tool internals: Lopu must call the
  proposal tool and open the actual card, not merely ask for a typed yes/no.
- [ ] Create interval and time-zone cron tasks in all three delivery modes.
  Inspect their searchable Things and separate run notes; test existing/new
  chats, notification mute, pause, completed todos, quota failure and lost leases.
  A retry must not duplicate a message; ambiguous AI runs stop for review.

- Signed-out boot recovery: abort an initial static JavaScript dependency at
  desktop and 390px widths. Recover once with the full share query/fragment
  preserved; persistent failure shows a reachable manual retry, not a blank
  root or reload loop. Storage-denied sessions offer manual retry only.
  Existing rendered content and unrelated resource errors remain untouched.
  Run `test:preview-build`; opt into its real Chrome tests with
  `TT_SHARED_PLAYWRIGHT_PATH` and `TT_SHARED_CHROME_PATH`.
  Record the actual browser version, not just the application bundle name.
  For production-client sharing coverage, build with `build:client` and set
  `TT_SHARED_BUILT_CLIENT=1` in the local-only shared composition fixture;
  API requests remain real while the browser consumes the built client bytes.
  Combining media sharing with recording Things must retain the newer contract
  on both manifests and keep standalone recordings owner-private by default.

- Shared page resolve recovery: return a 503, 429, network failure or invalid
  JSON from the page resolver. Show an explicit Retry rather than "not here";
  Retry must load the complete shared composition without signing in. A failed
  same-viewer refresh keeps its last loaded page; a 401/403/404 clears it.
  Switching viewer, target or hidden-link key must clear the old page and
  pending component results before the replacement response arrives. Check
  cold failure and recovery at desktop and 390px widths.

- After merging notification families, verify recording reminders and subspace
  moderation retain separate categories and all preference switches. Recording
  reminders and mod-queue email stay opt-in. Confirm both capability manifests
  advertise the combined additive versions and deleting parents retains both
  vote and recording-job/reminder cascades.

- Personal recording runtime: run the synthetic WAV and M4A through local
  decoding/transcription and native signed-in Claude Code. Verify grounded
  todos exclude completed/negated actions; review proper-name accuracy.
  Assert tools/customizations are disabled, prompts travel on stdin, inherited
  API credentials/endpoint overrides are excluded, native user identity is
  preserved for sign-in, output/time/audio limits apply, and temporary files
  disappear on success, cancellation and failure. No automatic jobs should be
  enabled merely by exercising this local adapter.

- Recording reminders fan out to native push only after their private todo and
  daily notification transaction commits. Retries never send another push for
  the same daily ID; blocked preferences/checkpoints send none. A push transport
  failure does not erase or duplicate the durable bell reminder.
## System vault and OAuth-only Claude

- [ ] System lists the existing CI credential IDs and integration secrets; CI Control uses the same list and its Manage link opens System.
- [ ] At desktop and 390px, scroll System top to bottom. Open platform menus, replacement forms, and Show dialogs for long names; no large blank form gaps, clipping or horizontal overflow.
- [ ] Add/rotate/enable/reorder a disposable Claude OAuth entry. The next Claude and signed CI request use the same enabled entries; legacy Anthropic API keys are rejected and excluded from delivery.
- [ ] Request Claude Opus 5 with High effort. Confirm the provider reports that model; a failed OAuth credential may retry another account with identical settings, but cannot become GPT-4o mini or drop the effort setting. Text, tools, cancellation, usage, refusal and incomplete-tool failures remain correct.
- [ ] Deployment variable lists and mutation responses never contain values. Wrong password, revoked admin access, wrong-origin requests and arbitrary project fields fail closed. Show opens only the selected encrypted variable; Vercel-sensitive values stay write-only. Add a disposable preview variable without overwriting an existing variable, replace it, and delete it; each successful write reports that redeployment is required.
- [ ] Build the Vercel output, verify the compressed native runtime and function size, then smoke the built server's capability manifest for System environment 1.0.0, vault reveal 1.1.0 and platform credentials 3.0.0.

## Verified vault reveal

- [ ] At desktop and 390px widths, CI, external integrations and personal Secure Vault offer Show without changing ordinary value-free list responses.
- [ ] Open Show, cancel, reopen; wrong password and cancelled passkey reveal nothing. A current password or same-account user-verified passkey reveals only the selected item.
- [ ] A revealed synthetic credential clears on Hide, close, account change, navigation, blur, tab hiding and 30-second timeout. Closing during a pending request prevents late values appearing. Opening another Show closes the first.
- [ ] Inspect the full page and open modal top-to-bottom: long labels/credentials wrap, all buttons stay reachable, no horizontal overflow on mobile.
- [ ] Cross-origin, anonymous, non-admin admin-vault access, other-owner personal entries, replayed/expired/wrong-session passkeys and fixed-limit exhaustion fail without decryption. Every response is private/no-store; no plaintext enters list caches or request logs.

- Thing detail back links accept only `things`, `actions`, or `feed` as `from`.
  Unknown values and prototype keys such as `toString` must display a working
  Back to feed link on desktop and mobile.

- Rich-text editors initialize when a browser omits `crypto.randomUUID`.
  Multiple mounted editors of the same saved block keep independent tune IDs;
  plain registry identifiers are never treated as credentials.

- At 390px and desktop widths, the Lopu message input stays inside its composer
  card after typing and resizing. Measure the textarea and card bounds, not
  just document width (a clipped ancestor can hide overflow). Open/close chat
  settings and inspect the bottom controls after scrolling.

- Combined Watch/Lopu/Builder release: build both embedded native targets;
  iOS-only ActivityKit source must not compile into watchOS. Nested Builder
  `ttArg` and `ttFormat` data must share the existing output-size budget and
  must not execute template-shaped action result data. Confirm logout clears
  Watch history, passkeys, Builder source/detail data and Lopu chat caches.

- Signed-out first paint: `/`, `/builder/demos`, and `/watch/pair` must render
  without a Watch approval banner exception. Account switching and temporary
  sessions never show another account's cached Watch requests; expired and
  dismissed requests stay hidden.

- Watch release integration: the Nitro health contract smoke accepts documented
  `degraded` / `migration-required` responses, but rejects contradictory readiness
  or unavailable storage. Separately require `ready` on the release deployment;
  passing the contract smoke alone is not proof that uploads are enabled.

Run the checklist for every area a PR touches, in a live browser against the
local dev stack (`npm run web-pms`, worktree stacks get their own port trio —
see `AI_ALL.md`). Each list is the distilled regression history of that area:
every line exists because it broke once. Add a line whenever a new bug class
is fixed, and cite the checklist you ran in the PR description.

## Lopu Apple Watch recording automation

- [ ] Recording transcript quotes: verify real Watch attachments and comments
  using inherited ACLs beneath their private parent; sharing the parent or
  rebinding/deleting either child must remove the quote on refresh.
- [ ] Recording transcript quotes: on desktop and 390px mobile inspect a post,
      Thing/media detail, chat attachment and recording activity. Saved text
      appears beneath its own player/file; switching audio tracks switches the
      quote. Expand/collapse a long multiline transcript, scroll to the bottom,
      and copy its text. No overflow, markup execution or empty quote shell.
      Batch lookups negotiate recordings 1.7.0; missing/deleted/foreign/shared
      sources or comments reveal nothing. Account switch/unmount fences stale
      replies. A transient refresh failure preserves same-view text; successful
      deletion/revocation refresh clears it. No inference or data migration.

- [ ] Recording/AI subscription rates: Free retains configured windows, Plus receives 5x, Pro/PAYG bypass only the two product request-rate buckets. A spoofed request tier or foreign account cannot grant access. Upgrade/downgrade re-resolves the protected home assignment and keeps the same account bucket across sessions/devices/IPs. Entitlement/limiter outages return private 503 without provider calls; finite exhaustion returns 429/Retry-After. Authentication, upload constraints and provider quotas stay enforced. Negotiate ai-complete 1.1.0 and lopu-recordings 1.2.0; reject older/breaking manifests.

- [ ] Shared AI endpoint: negotiate `api.ai-complete` on the selected origin, then submit text with 1–4 owned Secure Vault IDs. Reject inline URLs/tokens, audio, foreign IDs anywhere in the list, temporary/service/scoped accounts, cross-origin or non-JSON requests, duplicate IDs and oversized input before external delivery. Force a 429 on one endpoint and verify only the next selected endpoint receives its own credential; stop on success, malformed output, unsafe host, other 4xx or caller cancellation. Inspect redacted attempt receipts, no-store and fail-closed rate limiting. Existing recording retry/consent tests must still pass against the same shared waterfall engine.

- [ ] Credential waterfall: select/reorder/remove up to four own API connections per stage; paste no keys into recording settings. A missing default or deleted last connection must not prevent replacing it. Claude must never be selectable for audio. Verify 429/401/timeout fallback, first-success stop, and no repeat per key; invalid output/unsafe endpoint must stop. Disable consent or change the selected list after the first failure and verify no second provider receives content. Another account's connection ID must be rejected and responses must contain no tokens/endpoints. Verify desktop and mobile controls, open selects, full-page scrolling and optimistic rollback.

- [ ] Force a storage-download failure and provider 401/429 in the isolated test harness. Verify recording status identifies the failed step and never exposes raw errors, credentials, signed URLs, or transcript content. Retry must preserve completed checkpoints.

- [ ] On desktop and 390px mobile, open `/lopu/recordings`, verify the account,
      refresh status, save options/time zone/hour, and scroll to the bottom.
      Inputs must not overlap; missing `AbortSignal.timeout` must not prevent
      loading. Preserve loaded state during background refreshes.
- [ ] With no provider configured, show that fact and prevent enabling; an
      already-enabled account must still be able to disable automation.
- [ ] With explicit opt-in and a configured provider, upload a new private
      Watch recording. Verify transcript comments and private notes/todos,
      source links, quota accounting, and a visible completed receipt.
- [ ] Retry after a provider failure or interruption after a committed comment:
      the transcript and derived Things must not duplicate. Long emoji
      transcripts split into valid comments within the comment size limit.
- [ ] A different account, temporary user, scoped credential, cross-origin
      mutation, invalid settings or unauthenticated scheduler cannot change
      state or disclose recordings. Switching accounts clears the prior view.
- [ ] Disable automation or privatization eligibility during processing:
      no later content write succeeds; re-enable without scanning old uploads.
- [ ] Send reminders twice on one local date: one bell entry per unfinished
      todo. Completion, paused reminders and disabled notification preferences
      stop subsequent alerts. Check a DST transition and the next local day.
- [ ] Verify actual native push on a paired Watch separately from bell history;
      a provider-configured flag or HTTP 200 is not end-to-end proof.

## Native Commander network speed test

- [ ] Account allowances: Free 4/hour, Plus 20/hour, Pro/PAYG unlimited by
      default; admin overrides and historical tier snapshots remain effective.
      Back-to-back tests work within the budget. Changing IP or session never
      resets an account budget; different accounts do not share an IP quota.
- [ ] Invalid/revoked or wrong-origin account tokens fail without guest fallback.
      A selected locked account must prompt sign-in/unlock, not run anonymously.
- [ ] A quota-denied zero-sample retry preserves the previous speed readings.
      Switching accounts clears prior-account results and rejects stale replies.
- [ ] Settings → Account → Compare account features shows the live tier
      allowances at desktop/mobile widths. Admin tier and subscription editors
      expose speedTestsPerHour, with null for unlimited and 0 for disabled.

- [ ] Activity: run one 17.6 MiB each-way test against the deployed origin;
      confirm 5/5 download and upload samples, no 400/413, and no upload request
      exceeds 2 MiB. Wait through a latency refresh: both speed values remain.
- [ ] A streamed upload without Content-Length succeeds only for the exact
      allowlisted byte count; short, oversized, and false-length bodies fail.
- [ ] Interrupt a direction or hit its cooldown: completed measurements remain
      visible, partial results are labelled, and Retry-After is actionable.
      Opening a second Commander window must not duplicate an in-flight test.
- [ ] Both capability manifests advertise download 1.1.0 and upload 2.1.0; incompatible/missing
      capabilities are rejected before transferring the speed-test payloads.

## ChatGPT / Codex MCP connector

- [ ] `GET /.well-known/oauth-protected-resource`, `GET
      /.well-known/oauth-authorization-server`, and the Thingtime capability
      manifest return the deployed HTTPS origin and the MCP path exactly.
- [ ] From Codex, connect the deployed MCP URL. With issuer identification
      advertised, its shared CIMD reaches consent through the exact loopback
      `/callback` on the ephemeral port. Confirm the callback returns the
      discovery issuer and the host exchanges its code and lists the account.
      The shared client rejects non-loopback hosts, callback-ID paths and
      extra URL components. Legacy callback-specific clients still require
      their own matching callback ID.
- [ ] From Claude Code (CLI), add the deployed MCP URL and sign in. Its pinned
      CIMD `https://claude.ai/oauth/claude-code-client-metadata` reaches
      consent through `http://localhost:<port>/callback`. From the Claude
      desktop app, press **Reconnect** in the MCP servers dialog: Dynamic
      Client Registration of `claude://claude.ai/mcp-auth-callback/sdk` returns
      201, consent completes, the app reopens through its `claude://` handler
      and `list_thingtime_accounts` works. Look-alike `claude://` hosts,
      paths, queries and an unregistered `claude://` callback stay rejected.
      (Regression: every Claude sign-in shape was refused, leaving the server
      stuck on Reconnect.)
- [ ] Sign in from Claude Code, Claude desktop and ChatGPT once each. The
      consent page says "Connecting <app> to Thingtime", opens Advanced
      connection settings, and ticks Full things access and Private agent
      reporting, with Read, Create, Update and the other Things capabilities
      ticked, locked and marked "included". Connect without clicking anything
      else; `get_thingtime_profile` shows `things` and `agents.report`, and
      Settings → API tokens lists `Thingtime MCP · <app> · @<username>`.
      Untick Private agent reporting, press Connect (no Generate click): the
      token is regenerated without it and the earlier generated token is
      revoked. Untick Full things access: the capabilities unlock and stay
      ticked. A loopback client registered as `client_name: "Claude Code"` is
      never shown as "Connecting Claude Code". Check desktop and 390px mobile.
      (Regression: read/write all did not include agent access, and every
      connection was named "Thingtime ChatGPT connection".)
- [ ] From ChatGPT Developer mode, add the deployed MCP URL. The authorization
      page works at desktop and a 390px mobile viewport, requires `resource`,
      state, and S256 PKCE, and never reflects a personal access token in the
      redirect or an error page.
- [ ] The OAuth connection page starts with Thingtime SSO rather than a token
      form. After SSO, its background-generated default is non-expiring
      read/write-all Things access; Advanced settings can narrow scopes,
      regenerate the generated token (revoking its predecessor), and add a
      manually scoped additional account without exposing a credential to a
      chat, redirect, or error page.
- [ ] After selecting Connect Thingtime, the page visibly enters its
      completion state, reports an in-page error if preparation fails, and
      only then navigates to the exact registered OAuth callback.
- [ ] Connect two PAT-backed accounts at different explicitly allowed origins;
      list/select them in ChatGPT and verify reads use the selected account.
      An unallowlisted endpoint, non-PAT credential, read-less PAT, replayed
      authorization code, altered callback/resource, or altered verifier must
      fail closed.
- [ ] In an unauthenticated existing chat, `@Thingtime login` reaches the MCP
      tool (rather than failing as an HTTP transport error), returns its
      tool-level `mcp/www_authenticate` challenge, opens that chat host's OAuth
      browser, and returns only through its registered callback. Without
      starting a separate CLI listener or a new chat, add two named accounts on
      that page, then confirm `@Thingtime list accounts` exposes safe metadata
      for both. Bridge credentials have no default expiry but become unusable
      immediately after their account or connection is revoked.
- [ ] Confirm a read/search tool succeeds with `things.read`, while each write
      tool asks for ChatGPT confirmation and the target API rejects a PAT that
      lacks its exact Things scope. Disconnecting an account removes its bridge
      access; removing the last account revokes the ChatGPT bridge session.
- [ ] Start with a Things-only connection in the same host chat. On an exact
      selected account, `login_thingtime` with `requiredScopes: ["agents.report"]`
      and a reporting read each return a tool-level `insufficient_scope`
      challenge. The host opens its OAuth callback. Verify visible requested
      reporting access, the signed-in account, optional Things access and the
      Cancel path at desktop and mobile. Neither checking the session nor
      cancelling creates a reporting PAT. Approval, exact PKCE and one-use
      exchange are required. Verify the new profile and account ID before an
      actual reporting write and exact record readback. Refresh retains only
      the granted scopes; an unchanged old grant and a revoked new PAT cannot
      report. The isolated built check is
      `node remix/scripts/agent-reporting-acceptance.mjs --scoped-reconnect`.
- [ ] Coordinate as the upgraded task Character in a private subspace.
      Verify the exact Post projection reports that private subspace and the
      author and owner can read it. Anonymous and signed-in nonmembers cannot
      read it. If text moderation holds the post, retain its pending receipt
      and repeat the original request ID and payload after release. Verify
      the same post ID, completed receipt and cleared task lock, then update
      that post. `test:agent-reporting` covers pending and blocked moderation,
      changed content or audience, and concurrent retries without a second write.
- [ ] With a known Thing ID outside the first recent/list page,
      `get_thingtime_thing` calls the exact-ID API and returns that Thing or the
      stable `thing_not_found` error; it never falls back to list/search. With a
      known parent ID, `list_thingtime_comments` returns only directly attached
      comments and preserves `limit`/`cursor` pagination without fetching global
      comment rows.
- [ ] `tools/list` exposes all 32 tools with the Thingtime MCP App output
      template; prompts and static UI/contract resources work before OAuth,
      while account-scoped resources return the OAuth challenge. In the app,
      inspect Result, Diff, and Raw tabs at desktop and 390px mobile widths,
      select multiple rows, expand details, and verify Apply stays disabled
      until the explicit confirmation checkbox is checked.
- [ ] Open a real batch-read result card in the connected ChatGPT/Codex host.
      Verify the versioned resource initializes with `ui/initialize`, sends
      `ui/notifications/initialized` only after its correlated compatible reply,
      and renders results received before or after initialization. Review-page
      and Apply buttons use host `tools/call` without requiring `window.openai`.
      Initialization/tool failures show one inline error and preserve results.
      Wrong-source/wrong-ID/late replies cannot complete requests; a timed-out
      Apply remains locked for that receipt until history is reconciled in chat,
      with no automatic retry or switch to the legacy bridge. A newer result
      cannot be overwritten or locked by the older request. Verify explicit
      confirmation escalation still works when returned as an MCP tool error.
      `test:chatgpt` executes the shipped module for these bridge regressions.
- [ ] Preview a create/update/delete plan with least-privilege scopes. Change
      one target after preview and verify apply returns 409 without performing
      any operation; with fresh preconditions, verify serial apply, honest
      partial failure receipts, encrypted history, and undo-as-a-new-preview.
- [ ] Create a valid `Thingtime Capability` data Thing with `$input`
      placeholders, start it, and verify its exact signed preview must match the
      persisted workflow run. Reject missing inputs, duplicate targets, more
      than 25 operations, raw query/operator keys, URLs/routes, and code.

## Limitless MCP Lab (`/docs/mcp`)

- [ ] On a production-CSP preview, the embedded review app renders its Result,
      Diff, and Raw tabs instead of remaining on the empty placeholder; the
      route CSP permits only the review module's exact SHA-256 hash and keeps
      `unsafe-inline` / `unsafe-eval` absent.

- [ ] Open `/docs/mcp` at desktop and 390px mobile widths. Confirm the live
      contract badge resolves without replacing the optimistic release counts,
      all six stat cards fit without horizontal overflow, and the docs drawer
      opens, closes, and identifies **Limitless MCP Lab** as active.
- [ ] Select all five missions. Each selection must update the prompt, expected
      outcome, ordered tool pipeline, and embedded review cards without a page
      reload; **Copy** copies only the selected prompt.
- [ ] In the embedded shipped MCP App, inspect Result, Diff, and Raw; select a
      row, expand Full details, and scroll to the bottom. The read-only morning
      mission must not show an Apply control. Write-composing missions must keep
      Apply disabled until the confirmation checkbox is selected; each demo
      preview includes its page identity, cursor, end marker and total, so no
      NaN range or phantom Next page appears. Then fail
      closed with the host-only message rather than mutating data.
- [ ] Load the page with MCP discovery unavailable. The release contract and
      workflow cards remain immediately usable, the page shows the quiet
      release-contract state, and no spinner, blank page, recursive request,
      iframe error, or console exception appears.

## Admin integration vault + policy proxy

- [ ] Sign in as an admin and open **/admin → External integrations**. Without
      `THINGTIME_ADMIN_VAULT_KEY`, the visible warning explains setup and
      **Save secret** is disabled; no browser request reveals a credential.
- [ ] With a disposable 32-byte base64url vault key, save a labelled Vercel
      token. Refresh and confirm its row shows only label/id/date—not masked or
      plaintext value. Deletion is blocked while an endpoint references it.
- [ ] Save a Vercel endpoint with read + **Create new items only**, then verify
      an existing environment key is blocked before POST and the redacted audit
      contains only operation, path, status, and outcome—never body, token, or
      secret value. Generic endpoints cannot claim create-only semantics.

## Lopu voice + personal Secure Vault

- [ ] Desktop speech bridge 1.1.0 requests continuous capture only for the
      message composer, so the native 1.5-second utterance cutoff cannot preempt
      its configurable silence window. Private-page Transcribe and older bridge
      clients retain the utterance boundary. Reject non-boolean continuous-mode
      requests before spawning a helper; 1.0.0 clients remain supported.

- [ ] Standard Mac/browser dictation writes partial and final words directly
      into Message Lopu, with no separate transcript preview. Enable Hear me out
      while checking draft-only interactions.
      Begin with typed text; stop mid-phrase, edit, resume, and switch Chat ↔ Voice:
      preserve the draft and append new speech without repeating revised words.
      A recognizer restart/failure retains the draft. Typing and explicit Send
      stop capture; late callbacks cannot overwrite edits or refill a sent draft.
      Rejected sends restore the text. With Spoken replies on, stop playback
      and send again: cancellation cannot hang the turn queue or start the mic.
      Run `scripts/lopu-dictation.browser.html`
      in page/compact layouts at desktop and 390px, then verify real speech in
      the signed installed Mac app. Private-page Transcribe and Direct voice
      keep their existing dedicated flows when Hear me out is off.
- [ ] Dictation defaults to five seconds of silence before sending the entire
      current draft once and stopping the microphone. Speech during the delay
      resets it; final/restarted recognizers do not duplicate text or extend a
      silent deadline. Settings → Lopu → Voice transcription and the voice gear
      share a persistent custom 1–120 second delay (default 5); check reload,
      empty/invalid/extreme inputs, decimals, and cross-tab preference sync.
- [ ] Chat settings → Hear me out never auto-sends. After ten seconds of silence
      with words in the draft, one “Send now?” popup appears while listening
      continues. Keep listening/Escape dismiss it; another ten seconds asks
      again. New speech dismisses and resets it. Send now sends the latest whole
      draft exactly once; rejection restores it. Stop, typing, chat/account/mode
      changes, lock and unmount cancel pending prompts/sends. Empty captures do
      neither. While Lopu is replying, silence/Send now use the ordinary message
      queue; later delivery must not replace a newer unsent draft. Test standard and compact layouts at desktop and 390px, including
      keyboard focus, scrolling the voice settings, and popup overlap. Enabling
      Hear me out overrides Direct voice/Transcribe; an already active native
      iOS recording stops and cannot restart in this unsupported mode.
      Run both regressions in `scripts/lopu-dictation.browser.html` separately.
- [ ] On Mac, listen silently across at least two native no-input retry cycles
      (15 seconds), then speak: silence must not show a red service error or
      send a message; the phrase fills the draft and the selected silence policy
      sends once or asks. Stop ends
      capture/retries. An interrupted helper still reports a real error, and
      retry clears it without removing conversation messages.
- [ ] After a microphone permission or recognition failure, retry voice input:
      the previous recognition error disappears immediately, a successful
      transcript fills the draft, and existing messages/turn failures remain.
      Repeat a failed retry and switch chats; errors must not accumulate or
      leak into another conversation. On Mac, interrupt a disposable native
      capture to exercise recovery without resetting OS permissions.
- [ ] With iOS build 29 and private uploads approved, finish a voice segment:
      `/things` contains one playable owner-private M4A recording and Files
      retains the original CAF/TXT. Open the saved notice at desktop and 390px;
      its recording link is usable and long filenames do not overflow.
- [ ] Interrupt upload completion, reopen Lopu, and confirm one recording Thing
      with no duplicate PUT or storage reservation. Disconnect before upload,
      reconnect, and confirm pending local work resumes. A server lacking
      attachment upload/complete 1.2.0 receives no recording write.
- [ ] Switch accounts/destinations with pending audio: the new account must not
      receive the earlier recording. Denied private-upload approval or full
      storage leaves the recording local and shows a pending notice.
- [ ] Advance attachment draft cleanup past its TTL: completed recording Things
      survive, while abandoned pending recordings and ordinary post drafts
      still expire. Another account cannot read the private recording. The
      /things listing includes ready standalone recordings but excludes pending
      recordings, other attachment purposes and protected account records; root
      and folder filters and token visibility restrictions remain effective.

- [ ] With build 25's general native bridge (no `lopuVoiceVersion`), tapping
      voice says to update Thingtime and does not claim the mic is active.
      With build 27's compatible voice capability, native recording starts.

- [ ] iOS voice recovery: allow Microphone but deny Speech Recognition and verify
      the distinct Settings instruction; allow both, speak, pause, then stop
      mid-utterance. Each utterance is submitted once and remains in the selected
      chat after reopening it. Stop during a permission sheet and rapidly
      stop/start: no delayed callback may restart the microphone. Retry a
      recognition failure three times: it stops with an actionable error.
- [ ] After native voice capture, open Files → On My iPhone → Thingtime →
      Lopu Recordings; play the CAF audio and read its TXT transcript. Repeat
      with the reply endpoint offline; both local files must survive. Check the
      recording notice at 390px and desktop widths with a long filename.
- [ ] Disable Live Activities, start voice, and verify recording continues with
      a clear Settings notice. Enable them and start in the foreground after
      the microphone permission sheet closes; lock the physical iPhone and
      verify the Live Activity. Stop/start must not end the replacement activity.


- [ ] Open `/lopu/voice` at desktop and 390px mobile widths; scroll the
      conversation from top to bottom, open and close the gear before and
      during a session, and confirm the header, the gear popover, messages
      and the voice deck never clip, overlap, or cause horizontal page
      scrolling.
- [ ] Add a disposable provider in **Settings → Secure Vault**, grouped under a
      test environment. Refresh and verify only metadata returns to the
      browser—never plaintext, masked text, IV, tag, or ciphertext. Updating
      without a new token retains the stored token; deleting removes it.
- [ ] Select that provider for the chat (the gear's provider select or the
      composer's picker). Confirm continuous listening pauses while the
      provider responds and while Lopu speaks, then resumes without hearing
      Lopu's own voice. Toggle **Spoken replies** before, during, and after
      the session and verify replies render, and speak only while it is on.
- [ ] Verify a provider connection's model is optional. The Secure Vault form
      offers the kind's catalog models (realtime voice models marked) plus a
      **Custom model id…** entry and shows the chosen model in the stored
      metadata line; a custom compatible host requires a model id. A
      connection saved without a model runs on its kind's first catalog model
      (`GET /api/v1/ai/models` → `vaultProviders[].model`), and a turn's meta
      names that model. Reasoning and speed are chosen per chat in the
      composer, never stored in Secure Vault.
- [ ] Exercise **Direct voice**. With no provider chosen, a catalog model, a
      provider whose kind has no realtime model (any non-xAI connection), or
      Transcribe mode on, the gear's switch is disabled and its hint reads the
      reason in one line; Settings → Lopu 🦄 mirrors the switch. With an xAI
      connection the switch enables, a realtime-model select appears
      (Grok Voice / Grok Voice Think Fast 2.0), and starting the mic mints a
      credential through `/voice/session` — the network log shows only the
      ephemeral token and `wss://api.x.ai/v1/realtime?model=…`, never the
      stored key — then streams PCM both ways; the provider's transcripts and
      reply text land in the conversation list, Spoken replies off suppresses
      playback, and Stop closes the socket. When the mint is refused (vault
      key missing, connection not yours) a Lopu toast says why and device
      transcription runs.
- [ ] Turn on **Transcribe mode**, speak several final utterances, and verify
      each creates a separately numbered, timestamped, owner-private Thing page
      and streams back into chat as a quote with a working page link. Provider
      selection and Direct voice stay disabled and no provider request occurs
      in this mode.
- [ ] Reject unauthenticated vault/voice/session requests, non-JSON bodies
      (415), guest sessions (403), oversized bodies, missing provider tokens,
      non-HTTPS or private/local endpoints, unallowlisted custom hosts,
      private DNS resolutions, redirects, oversized provider responses, and
      rate-limit-store failures. Error responses must not echo provider
      bodies or credentials; `/voice/session` refusals carry no `session`.
- [ ] Make the provider answer a **non-JSON rejection** — an HTML or empty-body
      429/502/504, the shape an edge/CDN returns before the API is reached —
      for both the voice turn and `/voice/session`. The Lopu toast must name
      the status ("rejected the request (429)"), never "unreadable response":
      the status is the only thing telling the user whether to wait, re-key,
      or pick another model. Covered by `npm run test:lopu`
      (`app/api/utils/lopu/voice.test.ts`).
- [ ] In the iOS app, grant microphone and speech access from the user action,
      start Lopu, lock the device, and verify recognition/replies continue and
      the Live Activity moves through listening, thinking/transcribing, and
      speaking. Confirm native reply requests carry only unexpired cookies
      matching the active Thingtime origin and API path. Stop the session and
      confirm the microphone, audio session, and Live Activity all end.
- [ ] In iOS direct voice (`inputMode: provider-audio`), deny Speech
      Recognition but allow Microphone; the session should still start,
      stream and play realtime audio under the background audio session,
      update the Live Activity while locked, post the provider's transcripts
      into the conversation, and close its WebSocket and player cleanly on
      Stop.

## Deployment peer explorer (`/peers`, `/api/v1/admin/peers`)

- [ ] As an administrator, open **Dev → Deployment peers**. Verify the first
      page retains current rows while Refresh runs, requests at most 25 rows,
      and **Load next bounded page** advances only one opaque cursor page (no
      all-peers request or automatic unbounded hydration).
- [ ] Exercise Grid, Cards, and List at desktop and 390px widths. Search
      origin, `active`/`expired`, a signing-key fragment, and each displayed
      timestamp via the property selector; every view shows the same filtered
      rows with no horizontal page overflow (the List table itself may scroll).
- [ ] As a non-admin or signed-out user, `/peers` shows only the quiet access
      gate and `GET /api/v1/admin/peers` returns 401/403 with private no-store
      headers. Confirm no browser response contains `syncCursor`, request
      signatures, a peer secret, or a private key.

## Admin integration vault + policy proxy

- [ ] Sign in as an admin and open **/admin → External integrations**. Without
      `THINGTIME_ADMIN_VAULT_KEY`, the visible warning explains setup and
      **Save secret** is disabled; no browser request reveals a credential.
- [ ] With a disposable 32-byte base64url vault key, save a labelled Vercel
      token. Refresh and confirm its row shows only label/id/date—not masked or
      plaintext value. Deletion is blocked while an endpoint references it.
- [ ] Save a Vercel endpoint with read + **Create new items only**, then verify
      an existing environment key is blocked before POST and the redacted audit
      contains only operation, path, status, and outcome—never body, token, or
      secret value. Generic endpoints cannot claim create-only semantics.

## Passkeys + cross-deployment auto-login

- [ ] TestFlight passkey updates preserve the embedded Watch companion, both production push entitlements, the configured preview origin and matching phone/Watch build numbers; the signed phone includes `webcredentials:thingtime.com` and Apple CDN association matches it. Verify saved-key sign-in on a real device.
- [ ] Slow login-options response + immediate passkey click or navigation: the old autofill request never opens a sheet or submits an assertion. Repeat with account-switcher login and the auto-login popup.
- [ ] With 1Password enabled, click passkey sign-in, then Cancel: the button becomes usable immediately even if the extension ignores AbortSignal. Retry once; navigate away and verify no stale sign-in completes. Check desktop and 390px mobile through the footer.
- [ ] Two login tabs can finish independently. Replaying a saved challenge cookie and zero-counter assertion fails. Wrong origin, missing UV and mismatched userHandle all fail.
- [ ] Switching accounts in Security immediately shows only that account’s cached passkeys; failed list fetches show a retry action, not a misleading empty list.
- [ ] Both capability manifests advertise passkey register/options and login/options at 1.1.0; the client rejects missing, older, wrong-origin or breaking contracts.
- [ ] iOS release: the signed app includes `webcredentials:thingtime.com`; the HTTPS AASA response includes its exact application identifier. Verify Face ID sign-in and registration on a physical device after installing the rebuilt signed app. A simulator build alone is not acceptance evidence.

- [ ] Passkey app-link dedupe rides root `uniqueKeys`, never a crystal-path
      unique index: `node scripts/verify-passkeys.mjs` covers it (two data
      things may share one `crystal.linkKey`; the real link still dedupes to
      one row and keeps counting). After deploying, re-run the
      `backfill-relationship-unique-keys` migration from /admin so legacy
      `passkey-app-link` rows get stamped — until then they dedupe through the
      crystal-path fallback in the upsert filter.
- [ ] `things_passkey_link_key_unique` is gone from the `things` collection
      after a boot (`db.things_v2.getIndexes()`). On a dev machine running
      several worktrees against ONE local mongod, a sibling checkout still on
      pre-fix code re-creates it at its next boot — drop it again and update
      that worktree; it is not a code regression.

- [ ] Settings → Security → "Add a passkey ✨": wrong password → error toast,
      no platform sheet; correct password → the browser/1Password/iCloud sheet
      opens and the saved passkey appears in the list with provider name,
      created date, and your nickname. Cancelling the sheet shows NO error
      toast (cancel is silent). Inspect both registration and login options and
      confirm `userVerification: "required"` matches the server verifier; a
      completed Face ID/Touch ID/1Password ceremony must not return a generic
      verification failure.
- [ ] `node scripts/verify-passkeys.mjs` (from `remix/`, dev stack up) passes
      every check — full software-authenticator ceremony: registration, duplicate
      409, challenge replay refusals, usernameless login, lastUsed + linked
      apps, revocation blocking login, revoke-before-delete, hint liveness.
- [ ] Login page: "Sign in with a passkey 🔑" completes a login (platform
      sheet → welcome toast → roster merged, other accounts untouched); the
      username field offers the browser's own passkey autofill popup
      (conditional UI) on browsers that support it.
- [ ] Revoked passkey: revoke (password-confirmed) → the passkey stops logging
      in IMMEDIATELY (401), stays listed with a Revoked badge, Delete appears
      only after revocation and asks for the password again.
- [ ] Passkey login bypasses email-OTP 2FA (a 2FA-enabled account logs
      straight in with a passkey — the passkey is the second factor).
- [ ] Auto-login popup: with a live session on another `*.thingtime.com`
      deployment, a signed-out visit shows the "Continue as… ✨" corner card;
      picking an account routes to `/login?u=<username>` with the username
      prefilled and password focused; "Not now" snoozes it for a day; it never
      renders on `/authorize`, `/reset-password`, or while signed in. On a
      foreign `*.vercel.app` login/register page, the recovery card is the
      intentional exception: it opens the matching first-party hub.
- [ ] Hint liveness: log out on the OTHER deployment → the suggestion
      disappears here on the next fetch (hints resolve live sessions, never a
      cached identity). `GET /api/v1/auth/account-hints` responses carry no
      email — only id/username/displayName/avatarUrl.
- [ ] Account-hint response privacy: both the same-origin endpoint and the
      credentialed federated resolver send `Cache-Control: private, no-store`;
      their `Vary` headers include `Cookie` (the resolver also includes
      `Origin`) and a 429 retains its `Retry-After` header.
- [ ] Cross-deployment account hint: the compact row names the deployment
      environment (for example `Dev preview · PR #68`, never `Production` for
      a preview); expand its chevron to reveal every environment badge, exact
      origin, and last-active time without selecting or signing in as the
      suggested account.
- [ ] Vercel-preview account recovery: on a `*.vercel.app` login page, the
      account card remains available and opens `https://dev.thingtime.com`
      (not production) for the same development environment. The preview
      itself cannot read the `.thingtime.com` cookie; the Dev Thingtime popup
      must present its first-party signed-in account choices instead.
- [ ] Data-authority identity: deploy a Preview whose branch name and
      `VERCEL_ENV` disagree with its configured `THINGTIME_DATA_ENV`. Root
      data and `/api/v1/capabilities` must expose the same safe
      `{ id, kind, federationId, authorityOrigin }` identity; sign-in routing
      must use that authority rather than infer an environment from Vercel
      metadata. No database host, database name, connection string, or secret
      may appear in either public response.

## Sign-in aliases and passkey environments

- [ ] Settings → Security → Sign-in aliases starts collapsed. Expand it, add
      `dev`: the row shows `<username>-dev` with "Names your passkeys" (the
      first alias), a Lopu toast confirms, and the input clears. Adding `DEV`
      again or `-x` keeps Add disabled with an inline explanation.
- [ ] Sign out and sign in with `<username>-dev` and the normal password (and
      email 2FA when on): it signs into the same account and the row shows a
      "Last used" date. A wrong password or an unknown alias gives the usual
      "Invalid username or password".
- [ ] Rename on a row opens an inline field with the old alias selected.
      Type `staging`: the hint shows `<username>-staging` and warns the old
      name stops working; typing the current name, an existing alias or `-x`
      keeps Save disabled with an explanation. Save: a Lopu toast confirms,
      the row shows the new name (still "Names your passkeys" if it did) with
      "Not used to sign in yet", the old name no longer signs in and the new
      one does. Check at 360px that the field and buttons fit without overflow.
- [ ] Delete asks for confirmation inside the row; after deleting, the alias
      stops signing in immediately. Another account cannot create the same
      complete sign-in name, and no alias can spell an existing username.
- [ ] Register refuses a username with `-` (form hint and server 400);
      existing hyphenated accounts such as `thingtime-platform` still sign in.
      Invites and Character handles also refuse `-`.
- [ ] With an alias chosen, Add a passkey: the password manager saves it as
      `<username>-<alias>` with the display name "Name (alias)". "Rename saved
      passkeys" (Chrome/Safari with the WebAuthn Signal API) renames this
      account's passkeys for this environment only; passkeys saved on another
      environment keep their names. Browsers without the API show the
      fallback note instead of the button.
- [ ] Pick another environment's passkey on the login page (same rpId, e.g.
      a production passkey on dev.thingtime.com): the toast names this
      environment (`<host> (development accounts)`) and suggests choosing that
      environment's passkey or signing in with a password. No other error text
      reveals whether the credential exists.
- [ ] Aliases never appear in public profiles, search, `/api/v1/auth/me` for
      other viewers, or account snapshots; responses are private/no-store and
      POST refuses non-JSON bodies (415) and cross-origin calls (403).
- [ ] Check the section at desktop and 360px width: long aliases wrap without
      horizontal scrolling, and the Delete confirmation stays inside its card.

## Login with Thingtime anywhere (federated hints + SSO handoff + FedCM)

- [ ] On a signed-out immutable preview with the development data authority,
      Chrome's FedCM config request targets `https://dev.thingtime.com` and is
      permitted by the page's `connect-src`; production-authority previews use
      `https://thingtime.com`. Check the actual response header, not extension
      error history. `test:vercel-config` checks the emitted header and both
      built-in authorities. The extension's `fedcm-pass-through.test.mjs`
      verifies unchanged identity options, returned credentials and browser
      rejections, with no passkey bridge request or retry. A custom hub override
      never widens CSP; its FedCM flow needs an explicitly compatible deployment
      policy, while the manual sign-in fallback remains available.

- [ ] Commander desktop OAuth: from the signed macOS Commander app, open
      Thingtime login and complete consent in the system browser. The callback
      must reach only Commander’s exact `127.0.0.1` loopback origin, exchange
      a one-time S256 PKCE code, and create the expected Keychain-backed
      account. Replaying the callback code, changing the callback URI, or
      changing the verifier must fail without creating another grant.

- [ ] `node scripts/verify-federated-login.mjs` passes (31 checks) against two
      stacks on DIFFERENT databases (recipe in the script header — stack B
      must be a production build; a second dev stack silently shares `.env`'s
      database). Proves: per-environment hint authority + federated resolve
      (CORS allow family / deny others, read-only), handoff aud binding,
      cross-environment fail-closed, single-use + replay-revokes-session, and
      the full FedCM accounts→assertion→session loop.
- [ ] On a `*.thingtime.com` page, DevTools → Network shows at most
      `MAX_FEDERATED_ORIGINS` (4) `/account-hints/resolve` fan-out fetches,
      only for origins the local endpoint reported `unresolved`, and the
      popup/login strip merges accounts without duplicate users.
- [ ] On a NON-thingtime origin (immutable `*.vercel.app` preview) while
      signed out: the corner card offers "Sign in with Thingtime 🌈" (never
      the hints list); the button opens the `/authorize?self=1` popup, the
      popup shows "Continue to <host>?" with the ACTIVE account, Continue
      signs the page in (welcome toast) and the popup closes; Cancel closes
      with nothing shared. In Chrome with FedCM available, the native
      "Continue as" sheet ALSO auto-appears on page load (no click; the
      browser's own dismissal cooldown governs re-prompts) and completes the
      same loop. Until the hub code is live on production thingtime.com, set
      `localStorage['tt-sso-hub'] = '"https://pr-<N>.previews.dev.thingtime.com"'`
      (JSON string, matching localCache format) on the foreign origin to
      point both flows at a preview hub sharing the deployment's database.
- [ ] The `/authorize?self=1` popup signed OUT shows the embedded login (with
      the cross-deployment hints strip) before the confirm card.
- [ ] Replaying a captured sso-session code fails AND kills the session it
      minted (theft response); a code redeemed on the wrong origin 403s; an
      expired (>2 min) code 401s.
- [ ] FedCM endpoints refuse non-browser fetches (no
      `Sec-Fetch-Dest: webidentity` → 400) and `/fedcm/accounts` 401s when
      signed out.

## Public upload approval (new-signup permissions)

- [ ] Register a brand-new account. `POST /api/v1/auth/register` returns
      `publicUploadsEnabled: false` AND `privateUploadsEnabled: false`;
      `POST /api/v1/attachments/uploads` answers `403` with
      `code: "public_uploads_not_approved"` for public purposes (`post`,
      `comment`, `custom-emoji`, or no purpose) and
      `code: "private_uploads_not_approved"` for private ones (`message`,
      `profile-avatar`, `profile-banner`).
- [ ] Open the verification link. `emailVerified` flips to `true` while both
      `*UploadsEnabled` flags stay `false` — verifying an email must never be
      what grants uploads.
- [ ] Scopes stay independent: approve only `private`
      (`POST /api/v1/admin/users/public-uploads` with `scope: "private"`) and
      confirm `profile-avatar`/`message` starts pass the gate while `post`
      still 403s; approve only `public` on another account and confirm the
      reverse; `scope: "all"` enables both, and a request without `scope`
      keeps the legacy public-only behavior.
- [ ] At desktop and 390px mobile widths, withheld post/comment/custom-emoji
      composers show the public approval card while withheld message/profile
      composers show the private card. Approving only one scope unlocks only
      its matching pickers after revalidation; there is no one-boolean alias.
- [ ] Revoke a scope while a draft upload is already selected. The picker stops
      accepting new files, but the current rows and their finish/retry/remove
      controls remain reachable so lifecycle cleanup still works after
      revocation. Once the draft is empty, the approval card replaces it.
- [ ] Confirm the `admin.new_user` message reaches
      `THINGTIME_ADMIN_NOTIFICATION_EMAIL` (default `admin@thingtime.com`) with
      the username, display name, email, user id, and signup time. In dev read
      it from the `email_messages_v2` outbox.
- [ ] Stop the mail provider (or set an unroutable recipient) and verify again:
      verification still succeeds and still redirects to `/login?verify=success`
      — a mail outage must never fail a committed verification, nor grant the
      permission.
- [ ] In **/admin → Users**, the account shows a `pending` Uploads badge and
      the warning banner counts it. Use the **Approve ▾** menu: "Enable public
      uploads" / "Enable private uploads" flip only that scope (badge shows
      `public` or `private`), "Enable all" turns the badge green `all` — each
      optimistically with a Lopu toast — and the matching upload starts stop
      403ing.
- [ ] Withhold from the same menu: that scope 403s again ("Withhold all"
      returns the badge to `pending`). An account that predates the change (no
      `meta.publicUploads`/`meta.privateUploads`) shows `all`, and an admin row
      shows `all` with no menu.
- [ ] Non-admins calling `POST /api/v1/admin/users/public-uploads` get `403`;
      a missing `userId`, non-boolean `enabled`, or unknown `scope` gets `400`;
      an unknown user gets `404`.
- [ ] Run `npm run test:attachments` (it carries the public-upload permission
      unit tests alongside the upload-gate regression test).

## Canonical AI instruction links (`AI_ALL.md`)

- [ ] Root `AGENTS.md` and `CLAUDE.md` are relative symlinks whose target is
      exactly `AI_ALL.md`.
- [ ] `cmp -s AI_ALL.md AGENTS.md` and `cmp -s AI_ALL.md CLAUDE.md` both pass,
      and root `CODEX.md` is absent.
- [ ] In a fresh Git checkout, `git ls-files -s AGENTS.md CLAUDE.md` reports
      mode `120000` for both links and both still resolve to `AI_ALL.md`.

## Repository-root Vercel builds

- [ ] Run `npm run test:vercel-root`: it proves root `vercel.json` owns the
      build, the nested config is absent, ordinary product commits build,
      `github-actions` and generic Preview duplicate SHAs skip, the `develop`
      Custom Environment still rebuilds an already-previewed SHA, a valid Nitro
      artifact is staged at root, and invalid source output preserves the prior
      artifact.
- [ ] Run `npm run build:vercel` from the repository root. Confirm both the
      existing Remix verifier and the root wrapper pass, then inspect
      `.vercel/output/static/index.html` and `.vercel/output/config.json` rather
      than an `outputDirectory` selected by the dashboard.
- [ ] In Vercel, clear the old `remix` Root Directory and all Build, Install,
      Output Directory, and Ignored Build Step overrides; select Other as the
      framework. Confirm a product-branch commit builds from root and serves
      `/`, one `/assets/...` file, and `/api/root-data` from the same deployment.
- [ ] Confirm the literal `github-actions` branch and a disposable branch made
      from the thin control plane create no Vercel deployment. The product
      config must map `github-actions` to `false`, while the thin branch config
      must set `git.deploymentEnabled` to `false` and retain `ignoreCommand` as
      a second fail-safe.

## Develop-target Vercel PR previews

- [ ] Confirm `.github/workflows/develop-pr-preview.yml` and its controller
      listener are present on the default `main` branch, while the reusable
      implementation and controller script are present on the protected
      `github-actions` branch, before expecting `pull_request_target` to run; a
      listener present only on the feature PR is deliberately inactive.
- [ ] On a product branch, run
      `node remix/scripts/workflow-caller-contract.mjs` and
      `node --test remix/scripts/vercel-config.test.mjs`: the thin listener
      calls the trusted implementation on `github-actions`, `.github/scripts/`
      is empty, and every Vercel cron `(path, schedule)` pair appears exactly
      once.
- [ ] Manually run `Develop S3 PR preview` from `main` with a valid develop PR
      number: the caller converts the dispatch string to the reusable
      workflow's numeric `pr_number`, creates the controller job instead of a
      zero-job failure, and performs the requested publish or cleanup.
- [ ] Inspect an eligible PR's two runs: the `pull_request_target` dispatcher
      has no GitHub Environment/Vercel secret, checks out no code, and emits one
      bounded `repository_dispatch`; only the downstream default-branch run
      enters `vercel-develop-pr-control`, checks out `main`, and receives the
      controller secret. Neither GitHub job executes the PR head.
- [ ] Replay or forge a dispatch payload with a wrong source run id, workflow
      path, repository, PR, action, actor, or head SHA: the privileged job fails
      closed before any Vercel mutation. A stale legitimate dispatch also no-ops
      after the live PR SHA fence.
- [ ] Inspect the private `vercel-develop-pr-control` GitHub Environment
      without printing values: only the `main` deployment branch is allowed,
      `VERCEL_CUSTOM_ENVIRONMENT_ID` contains the exact immutable develop ID,
      `DEVELOP_PREVIEW_TRUSTED_ACTORS` is explicit, the Vercel token is the
      fresh dedicated `VERCEL_DEVELOP_DEPLOY_TOKEN` environment secret, the two
      domain variables match controlled domains, the masked
      `THINGTIME_DEVELOP_S3_CORS_PROBE_URL` secret is an unsigned exact
      develop-bucket HTTPS object URL with no query, and no live `env_*` ID,
      bucket name, or token appears in tracked controller files or workflow
      logs.
- [ ] Confirm the active `main` `Basic Protection` ruleset has no bypass,
      requires a pull request with resolved review threads, both strict Web CI
      jobs, and the CodeQL Analyze checks for actions and javascript-typescript,
      and blocks deletion and force-pushes. Confirm the controller Environment
      has no required reviewer so event cleanup and six-hour reconciliation
      remain automatic. CODEOWNERS presence alone is not an enforcement check;
      independent CODEOWNER approval is optional future hardening once a second
      trusted collaborator can review changes.
- [ ] In Vercel, confirm `dev.thingtime.com` is bound to the literal `develop`
      Git branch and has no domain `customEnvironmentId`, rather than being
      bound to the whole Custom Environment; the Custom Environment's own domain
      list is empty. Confirm a newly built generic Preview has all current
      `develop` variables plus the six existing Preview-only values, while
      production MongoDB/JWT/S3 values remain absent.
- [ ] On a `develop` Custom Environment deployment, confirm `/api/root-data`
      reports `THINGTIME_VERCEL_ENV=develop` and
      `THINGTIME_SHOW_DEPLOYMENT_STATUS=true`; `/api/v1/vercel/status` returns
      JSON with HTTP 200, and `/status` renders the deployment status instead of
      the React Router 404 boundary. Repeat on an ordinary Preview deployment.
- [ ] Open or update a same-repository, trusted-author PR targeting `develop`:
      the `Develop S3 PR preview` workflow deploys the exact head SHA, the
      one marker comment moves through deploying to ready, the GitHub Deployment
      reaches success, and the comment links
      `https://pr-<number>.previews.dev.thingtime.com`; verify the deployed SHA again
      after the build completes.
- [ ] For an exact SHA that already has a READY generic Preview, run the
      controller again and confirm its `develop` Custom Environment deployment
      builds instead of ending `CANCELED`; the PR alias, GitHub Deployment, and
      marker comment must reach the ready state for that exact SHA.
- [ ] Confirm the wildcard Vercel domain is verified and detached, its
      Cloudflare `*.previews.dev` CNAME targets `cname.vercel-dns.com` with
      DNS-only proxying, and `_acme-challenge.previews.dev` has NS delegations
      to both `ns1.vercel-dns.com` and `ns2.vercel-dns.com` without moving the
      apex nameservers or delegating a broader subtree. Confirm its Git branch
      and Custom Environment bindings are empty. Do not require Vercel's
      external-DNS advisory to report `misconfigured: false`: independently
      confirm a probe hostname resolves to Vercel's currently recommended
      CNAME target and the published PR alias presents a valid certificate.
- [ ] From that alias, sign in and upload/remove a small attachment: the direct
      S3 `PUT` preflight permits only that exact origin pattern, `PUT`, and
      `x-amz-checksum-sha256`; it exposes no headers, the bucket remains private,
      and storage usage returns to its original value. Repeat from
      `https://dev.thingtime.com` and a newly built generated
      `https://thingtime-*-lopugits-projects.vercel.app` Preview; reject an
      unrelated origin.
- [ ] Update the PR twice: the same alias moves to the newest successful SHA,
      the comment is edited rather than duplicated, and older workflow-created
      develop deployments are deleted. A canceled/superseded run must not move
      the alias after the newer SHA wins.
- [ ] A fork PR, draft PR, non-allowlisted author/actor, read-only collaborator,
      and PR targeting `main` never receive a controller-managed develop alias.
      If Vercel builds their ordinary Preview, confirm it uses only the shared
      development role/data plane and cannot assume the production AWS role.
      Retargeting or converting an eligible PR to draft cleans its existing
      controller-managed alias/deployment.
- [ ] Confirm `*.previews.thingtime.com` is not used by the develop controller.
      Until a separately protected production-preview controller exists, no
      ordinary Preview can assume the production role or publish a trusted
      production-preview alias.
- [ ] With two eligible PRs open, use disposable accounts and verify that their
      aliases intentionally see the same development data/quota plane; do not
      describe either alias as an isolated sandbox.
- [ ] Close the develop-target PR: its alias is removed, its transient GitHub
      Deployment becomes inactive, and workflow-created Vercel deployments are
      deleted without moving `dev.thingtime.com`.
- [ ] Simulate a missed close/interrupted cleanup with workflow-tagged test
      resources, then run/wait for the six-hour scheduled reconciliation: it
      removes stale alias/deployments idempotently while preserving unmarked
      deployments and the stable `develop` branch deployment. Manually dispatch
      one PR number and verify the bounded per-PR recovery path separately.

## iOS web destination drawer

- [ ] At a phone-width native WebView destination, open the web app navigation
      drawer from the top-left menu icon. The same fixed icon used by mobile web
      stays inside the drawer header while the page and top nav move aside; no
      duplicate icon appears at the drawer's outside edge. Close it, scroll from
      the page top to bottom, reopen it, and confirm the icon remains tappable.
- [ ] From any media composer in the native iOS app, choose Add Media → Take
      Photo or Video. The system requests camera access instead of terminating
      the app; photo capture returns a selectable file. Repeat with video and
      confirm microphone permission is requested, then verify Photo Library
      selection still returns media without a crash.
- [ ] Confirm
      `https://thingtime.com/api/v1/vercel/deployments?limit=50&history=10`
      reports `source: "api"`, `hasError: false`, and `deploymentGroups` with
      up to ten newest-first deployments per branch before testing the native
      picker. The compatibility `deployments` array must still expose one
      latest row per branch. A tokenless response or `Vercel API returned 403`
      means the Vercel project token must be repaired and a fresh deployment
      built before the app can discover previews.
- [ ] Launch the iOS app with at least twelve returned destinations, open the
      left-edge Web destination drawer, and scroll from the first row to the
      final row and back. The header, refresh, and close controls stay pinned;
      rows do not clip or overlap the home indicator in portrait or landscape.
- [ ] Drag vertically over a destination row and confirm the list scrolls
      without dismissing the drawer. Then swipe predominantly left and confirm
      the drawer closes; reopen it, select an off-screen preview, and confirm
      the web view loads that exact URL.
- [ ] Find a branch whose newest deployment is queued/building and whose prior
      deployment is ready. Expand the branch row, confirm both deployments are
      shown newest first and the ready child is labelled `Last successful`,
      then select that child and verify the WebView loads its immutable URL
      rather than the queued branch alias. Reopen the drawer and confirm the
      selected branch expands automatically with the child checkmark visible.
- [ ] Expand and collapse several branches while scrolling to the bottom and
      back in portrait and landscape. Nested deployment rows remain inside
      their branch cards, disclosure controls stay tappable, and vertical
      scrolling never triggers the horizontal drawer-close gesture.

## Worktree dependency bootstrap (`remix/scripts/ensure-dependencies.js`)

- [ ] In a fresh linked worktree with no copied `node_modules`, run
      `npm run worktree-setup`: every direct Remix dependency is linked and
      `npm --prefix remix run ensure-deps -- --check` passes.
- [ ] With the pnpm virtual store present but top-level `eslint` and `vite`
      links removed, run `npm run worktree-setup`: both links are restored
      without copying dependency files from another checkout.
- [ ] Run `npm run worktree-setup` again: it exits successfully without
      reinstalling, then `corepack pnpm --dir remix run lint:files --
  scripts/ensure-dependencies.js scripts/dev.mjs` starts ESLint normally.
- [ ] In a disposable worktree, remove one transitive pnpm link required by
      ESLint while leaving every direct dependency link present, then run the
      targeted lint command: the startup probe performs one forced relink and
      ESLint starts. `npm --prefix remix run ensure-deps -- --check` also proves
      both ESLint and the directly declared Prettier CLI can start.

## Composer — Thingtime tab (`remix/app/components/Feed/PostComposer.tsx`)

- [ ] Seed the `thingtime` LocalForage value with valid-looking hostile and
      malformed legacy function tags plus root `set` / `get` runtime
      methods, then load `/feed` ONCE: no payload executes, the code-defined
      editor factory is restored, the
      collapsed “What's on your mind?” control opens, Editor.js accepts focus
      and typing, Latest / Filters and the global search remain interactive,
      and the repaired stored snapshot already contains neither runtime method
      nor any function source before a second navigation.
- [ ] Open the feed composer → Thingtime tab: the editor shows exactly ONE
      root property, `New Thing`, with no default children (no `name`).
- [ ] The draft path is session-scoped (`tmp.<sessionId>.New Thing`): add a
      field, reload the page, reopen the tab → the draft is EMPTY again and
      the store's `tmp` branch holds only the new session.
- [ ] Post button stays disabled until the thing has real content (empty
      strings don't count; numbers/booleans/nulls do).
- [ ] Photos toggle ON requires ≥1 valid image URL before Post enables;
      Marketplace toggle ON requires valid listing fields. Toggling either
      off re-enables Post on thing content alone.
- [ ] Posting a thing + photo + listing renders the card as thing → photo
      grid → listing, with the first photo appearing exactly once.
- [ ] Change type on the `New Thing` root (context menu → change type):
      string shows a text editor that accepts input; boolean shows a boolean
      editor; the seed effect must NOT clobber the converted value back to {}.
- [ ] Rename the `New Thing` root TWICE in a row (click the key, type, Enter;
      repeat) on a FRESH page load: both renames must land in the store, not
      just the visible text. Regression class: memoized JSX pinning a
      mount-time `updatePath` whose `parent` was undefined pre-seed, and
      string path bindings (editor leaf, composer draftPath) not following
      the first rename (`path-renamed` bus event).
- [ ] The in-post editor height-drags via the bottom handle (mouse and touch)
      with no upper limit, and never below the small floor.

## Post and comment attachments (`remix/app/components/Attachments/`)

- [ ] With `THINGTIME_MODERATION_PROVIDER=test`, upload an image named
      `tt-test-nsfw.png` to a post: after analysis it renders heavily blurred
      with a red border, light red wash, centered NSFW badge, and a
      `Show Anyway` button that reveals it (per attachment, per page view).
      An image named `tt-test-illegal.png` disappears from public payloads and
      its `/api/v1/attachments/content` URL 404s for non-admins, while a
      `moderationFlag` row appears in `/admin` → Moderation.
- [ ] Deliberately hold a just-completed attachment in `pending`: it is absent
      from another account's attachment projection and content returns not
      found, while its owner and an admin can still open the exact evidence.
      Run the moderation sweep after restoring the deterministic provider and
      confirm it releases the item to `clear`, `nsfw`, or `blocked`.
- [ ] Generic Things create/update requests cannot set the root `moderation`
      field or create a `thingtime: moderationFlag` record. Pre-create an
      ordinary Thing with the deterministic `modflag-<target>` id, analyze a
      flagged target, and confirm the ordinary Thing remains byte-for-byte
      ordinary while the target remains `flagPending` for operator review.
- [ ] With `THINGTIME_MODERATION_PROVIDER=openai+claude` (+ both API keys), a
      clearly clean image stamps `clear` with provider `openai` (free omni
      screen, no Claude spend) while an explicit image stamps via provider
      `claude` (escalated) — check the provider column in `/admin` →
      Moderation. With `ANTHROPIC_API_KEY` removed, an omni-flagged image still
      lands `nsfw` (blur + flag) instead of staying pending.
- [ ] `/admin` → Moderation → AI moderation settings: switching Media uploads
      to "OpenAI omni only (free)" updates the "running:" label and subsequent
      uploads stamp provider `openai`; switching either surface to Off stops
      new stamps. Choices survive a reload (settings collection, not local
      state).
- [ ] With an OpenAI key configured, a post/comment containing threatening
      harassment vanishes from feeds/threads for everyone shortly after
      creation and a `text` flag row (with excerpt, no View button) appears in
      `/admin` → Moderation; Clear restores the post, Block re-hides it.
      Editing a clean post to add flagged text re-screens it.
- [ ] Hybrid create gate: with text moderation on, posting text that omni
      flags as block-worthy never appears in any feed/thread — even a refresh
      fired immediately after posting (the doc is born blocked; a `text` flag
      row appears for admins). With `TT_TEXT_SCREEN_BUDGET_MS=0` (or omni
      unreachable) the post is born pending and owner-private until the async
      verdict or sweep releases it.
- [ ] Fail-closed pending flow: with text moderation on and omni unreachable
      (or `TT_TEXT_SCREEN_BUDGET_MS=0`), a new post appears for its author but
      NOT for other accounts; once omni is reachable again (queue retry or
      cron sweep) the post appears for everyone and follower notifications
      arrive at release time. Turning text moderation Off releases any
      stranded pending posts on the next sweep.
- [ ] URL-photos moderation: a post created through the multi-URL photo flow
      pointing at an explicit external image gets flagged (nsfw advisory row
      with the URL in the excerpt) without any text in the post; editing the
      listing title or tags of a clean marketplace post to violating text
      re-screens it.
- [ ] Text sweep safety net: with text moderation on, manually strip the
      `moderation` field from a flagged post (simulating a mid-flight death),
      then hit `/api/v1/moderation/sweep` with the CRON_SECRET bearer (or the
      admin Run analysis sweep button) — the post gets stamped/flagged and the
      "text post(s) awaiting analysis" count in `/admin` → Moderation drops.
- [ ] Top-level post, rich comment, and reply composers use the same responsive
      attachment gallery and `🏞️ Add Media` tile. The existing multi-URL photo
      flow remains available as a quota-saving alternative on every rich
      post/comment surface.
- [ ] In Photos, add one public image URL, then paste several newline-separated
      URLs. Valid unique URLs become responsive preview tiles in stable order,
      duplicates are skipped, invalid/credentialed URLs remain editable with an
      accessible error, and linked images use `referrerPolicy=no-referrer`.
- [ ] The visual upload area uses responsive thumbnail tiles plus a real
      `🏞️ Add Media` control. At desktop and 390px mobile widths it has no
      horizontal overflow; the URL fallback panel and every lower composer
      control remain reachable after scrolling top-to-bottom.
- [ ] Pick and drag/drop raster images, a supported video, and an arbitrary
      file. Safe image/video previews appear immediately; each row reports
      progress; Post stays disabled until every selected file is Ready; and a
      26th unique file is rejected with the fixed 25-attachment limit message.
- [ ] With two or more selected files, drag the ⠿ grip (mouse AND touch) to
      reorder media tiles and file rows; arrow keys on a focused grip move one
      step, Home/End jump to the edges. Tiles reorder live while dragging, a
      tile drag never triggers the panel's file-drop styling, and the posted
      card renders images and files in exactly the chosen order after reload.
- [ ] Edit a post with 2+ attachments: the composer shows the read-only
      reorderable gallery (no upload panel), dragging or arrow keys reorder it,
      Save persists the order (card + `/post/:id` + reload agree), and saving
      with no changes sends no attachment reorder. A stale edit saved after the
      post's attachments changed fails with the refresh-and-reorder 409 rather
      than half-applying.
- [ ] Cancel an in-flight file, remove a completed draft file, and retry both a
      failed part upload and a failed completion. No file is silently omitted,
      duplicated, charged twice, or left in a permanent uploading state.
- [ ] Drop the upload-start response after the server reserves storage, then
      retry/remove: the stable request id resolves the same owner-scoped upload
      without a second charge. A different account using that request id gets
      its own opaque attachment id and learns nothing about the first.
- [ ] Remove an MPU before any part URL is issued: its empty reservation refunds
      promptly. Remove after a part URL was issued: the UI explains that bytes
      remain reserved while lifecycle-backed cleanup settles, without exposing
      server or S3 error text.
- [ ] Post an attachment without body text, then post URL photos and uploaded
      attachments together. The optimistic card receives stable metadata only
      and survives a later reload without persisting a presigned URL.
- [ ] Add an attachment-only comment, a text-plus-files comment, and a reply
      containing an image, video, and generic download. Each renders inline or
      as a safe download exactly like the parent post, survives reload and its
      `/post/:id` permalink, and never persists a presigned URL.
- [ ] Build a 6+-deep reply chain and attach a file at multiple depths. An
      authorized viewer can open each file through the inherited root ACL;
      logged-out, unauthorized, broken-chain, and custom-Mongo collision reads
      return not found without revealing attachment metadata.
- [ ] Simulate a lost attachment-comment response, then retry. The immutable
      shareId, comment payload, and exact attachment set reconcile once without
      a duplicate comment or second quota charge. A definitive first-attempt
      rejection returns the composer to an editable state.
- [ ] Delete an attached reply, an attached comment subtree, and finally the
      root post. Every descendant object's exact S3 version is removed before
      its attachment Thing and quota charge; a partial remote failure keeps the
      remaining tombstone billed and retryable rather than orphaning bytes.
- [ ] Feed, profile, nested repost, and permalink cards render vetted raster
      images and videos inline. SVG, HTML, script, and unknown types render only
      as named download rows; their bytes never execute inline.
- [ ] Upload a QuickTime screen recording (a `.mov`, or a QuickTime container
      misnamed `.mp4` — check for `ftypqt` magic bytes) plus an MKV or M4V.
      Each finalizes as its sniffed `video/*` type and plays inline in feed and
      permalink cards; the decision follows magic bytes, never the filename
      extension.
- [ ] Upload a non-web-playable container (for example an AVI) and confirm its
      download row labels the real sniffed container (for example "AVI video"
      from `detectedContentType`) instead of `application/octet-stream`, while
      the bytes still download as opaque octet-stream.
- [ ] In a browser missing the codec inside an allowed container (for example
      HEVC QuickTime in Firefox), the failed `<video>` degrades to the named
      download row instead of an inert black player.
- [ ] For a ready upload finalized before magic-byte detection (crystal
      `application/octet-stream`, no `detectedContentType`, renders as a file
      card), run the admin `POST /api/v1/attachments/backfill-detected-types`
      sweep — `dryRun: true` first, then for real, following `nextCursor` while
      `hasMore` — and confirm the already-posted attachment flips to inline
      video (or gains its sniffed download label) without re-uploading, with
      name, size, and any owner-authored title/description unchanged. A repeat
      run reports zero changes.
- [ ] Let a content URL expire at the storage provider and open the attachment
      again: the stable authenticated `/api/v1/attachments/content?id=…` route
      issues fresh access. A private post's attachment fails closed for another
      account and logged-out browser.
- [ ] Exhaust the active account tier, then select a file larger than the
      remaining allowance. Every post, comment, message, reply, emoji, avatar,
      and banner picker shows the fixed account-quota message with delete-media
      or upgrade-tier recovery; it must never call this an unavailable
      environment or echo ledger/provider detail. Removing the draft or
      deleting the bound content reconciles usage, and `ready` / `reconciling`
      / `unavailable` storage labels never present unknown accounting as
      unlimited capacity.
- [ ] Switch Thingtime accounts during prepare, hashing, direct upload, and
      completion. Requests and XHRs cancel, local previews clear, and no draft
      attachment ID or storage content crosses into the new account.
- [ ] Simulate a lost post-create response: the exact first payload becomes
      inert, retry uses the same post id and attachment set, and an exact GET
      readback completes once without duplicating the post. A first-attempt
      attachment 409 does not freeze an otherwise editable draft.
- [ ] At desktop and narrow mobile widths, long filenames truncate without
      horizontal overflow, multi-sentence errors span the available row width
      instead of wrapping one or two words per line, controls remain at least
      44px touchable, keyboard users can add/retry/cancel/remove files, and
      progress/error updates are announced without stealing focus.
- [ ] Through the local Vite proxy or a trusted reverse proxy, attachment and
      profile-media mutations succeed only when `Origin` matches the forwarded
      public host/protocol. A mismatched origin or `Sec-Fetch-Site: cross-site`
      request remains forbidden even if forwarded headers are spoofed.
- [ ] In the production AWS account, all four account-level and bucket-level
      Block Public Access switches are on, Object Ownership is Bucket Owner
      Enforced, versioning is enabled, default encryption is on, and no bucket
      ACL or public-access policy is present.
- [ ] The Vercel OIDC role trust policy matches the exact team audience and
      `owner:<team>:project:<project>:environment:production` subject. A
      production function can assume it; preview/development tokens cannot.
- [ ] The Vercel Custom Environment named `develop` has an exact `develop`
      branch matcher, owns the verified `https://dev.thingtime.com` domain,
      and is the only non-production scope containing the four Sensitive S3 /
      cleanup variables. Generic Preview contains none of them.
- [ ] On an ordinary feature-branch Preview, selecting a file fails before
      quota reservation with the fixed client-authored “private uploads are
      unavailable in this environment” guidance and offers the public image URL
      fallback. Never expose Vercel, proxy, AWS, role, bucket, or request text.
- [ ] The develop role trusts only
      `owner:<team>:project:<project>:environment:develop`. A deployed develop
      function can assume it, while a feature-branch
      `environment:preview` token and local `environment:development` token
      are both denied.
- [ ] The attachment role is limited to `objects/*` and the documented eight
      version-aware multipart/object actions. Confirm `s3:ListBucket`,
      `s3:DeleteObject`, ACL, and bucket-administration actions are denied.
- [ ] The bucket policy denies HTTP and TLS below 1.2 for non-service
      principals. CORS preflight succeeds only for the production origin's
      `PUT` with `x-amz-checksum-sha256`; a different origin, method, or header
      is denied, and no response header is unnecessarily exposed.
- [ ] Repeat the bucket controls against develop: only
      `https://dev.thingtime.com` can preflight its checksum-locked `PUT`, and
      neither environment's role can read, write, list, or delete objects in
      the other environment's bucket.
- [ ] The enabled `objects/` lifecycle rule aborts incomplete multipart uploads
      after seven days and permanently expires noncurrent versions after 30
      days. Account and bucket settings still match after a fresh console load.
- [ ] Upload a tiny production attachment, record its S3 VersionId and storage
      usage, then delete its post. That exact version is permanently absent
      before the Thingtime ledger refunds the bytes; no delete marker or hidden
      noncurrent copy stands in for deletion.
- [ ] Call `/api/v1/attachments/cleanup` with no bearer, a Thingtime user token,
      and an incorrect cron secret: every request fails closed. The exact
      production `CRON_SECRET` succeeds only through the scheduled cleanup
      path, and a cleanup retry never exposes the secret or raw S3 errors.
- [ ] After this PR's routes are deployed to `develop`, confirm the develop
      EventBridge rule invokes
      `https://dev.thingtime.com/api/v1/attachments/cleanup` at minute 17 each
      hour through its one-purpose API Destination/role. Its exact develop
      secret succeeds, missing/wrong secrets fail, and EventBridge reports no
      failed invocation.
- [ ] After the same deployment, upload a tiny attachment on
      `dev.thingtime.com`, complete it, render or download it, then remove the
      draft or delete its post. The exact S3 version disappears and the account
      storage meter returns to its starting value without touching the
      production bucket.

## Media thing pages — masonry, lightbox, `/media/:id`, annotate (`remix/app/components/Attachments/`, `remix/app/routes/media.tsx`)

- [ ] A post with 3+ images renders the image section as a CSS-columns masonry
      (natural aspect ratios, `break-inside` avoided) with 1/2/3 responsive
      columns; at desktop and 375px mobile widths there is no horizontal
      overflow, and video/file sections keep their existing layouts.
- [ ] Clicking (and keyboard-activating) a masonry image opens the lightbox:
      full image, title/description when present, prev/next across only that
      post's images, an Open-page link to `/media/:id`, a download link, and
      Esc/backdrop close. Error-state tiles never open a broken lightbox.
- [ ] `/media/:id` renders inside the Thingtime UI shell (nav, centered
      max-width): large media, title/description, author, a link back to the
      parent post, plus working reactions and comments on the media thing
      itself. Comments/reactions persist after reload, an unknown or private id
      404s safely, and `GET /api/v1/things?id=<attachmentId>` leaks no private
      object fields.
- [ ] As the owner, use the pencil affordance on a ready composer tile, an
      edit-gallery tile, and the `/media/:id` page to set/edit title (≤200) and
      description (≤2000). The editor saves via `/api/v1/attachments/annotate`,
      updates optimistically (revert + Lopu toast on failure), clears fields
      when emptied, and the saved values survive reload on card, lightbox, and
      media page. A non-owner and an unauthenticated caller get no pencil and a
      403/401 from the endpoint.
- [ ] Annotate a legacy opaque attachment that already has a server-written
      `detectedContentType`. Title/description edits and clears preserve that
      field exactly, so #319/#321's detected label and accounting survive; a
      malformed pre-existing crystal fails closed instead of being rewritten.
- [ ] On `/media/:id`, the timestamp, owner-menu Copy link, and outward Share
      all resolve to `/media/:id` (never the blank `/post/:id` attachment
      projection). Repost/quote controls are absent until attachment-target
      shares have a real renderer, so the media card cannot create an empty
      feed share.
- [ ] Media layout editor: on a post with 3+ images, switch Layout between
      Auto 🧱 / Rows 🥞 / Grid 🔳 in the composer AND in edit mode. Rows accepts
      a pattern like 1-2-3 (hero, two, three; extras repeat the last row size),
      Grid gets a 1-6 column stepper plus per-tile size badges cycling
      normal → wide → tall → big. Saved layouts persist through create, edit,
      reload, and render identically for a non-owner viewer; Auto clears
      `mediaLayout` from the crystal. Layout controls only appear with 2+
      visual attachments and never break the drag-reorder grips.
- [ ] Media layout transport: after creating a post or rich comment through
      `useApi`, reopen the editor and confirm the selected Rows/Grid mode,
      columns/pattern, and non-default spans survived the client request. A
      correct pre-submit preview is not sufficient evidence of persistence.
- [ ] Server bounds: `mediaLayout` rejects pattern rows over 25 entries or
      outside 1..6, columns outside 1..6, spans maps over 25 entries, and
      non-object payloads with a 400; unknown keys are stripped; legacy posts
      without the field stay valid; Auto removes the `mediaLayout` key rather
      than storing `null`; lightbox order stays attachment order in every mode;
      desktop and 375px render every mode with no horizontal overflow.
- [ ] Drag-resize canvas editor (grid mode): dragging a tile's edge handle
      resizes it snap-to-cell (wide/tall/big), including via touch, with a
      keyboard fallback on a focused tile; the column slider relayouts live;
      the resulting layout matches what non-edit viewers see after save.
- [ ] Deleting the parent post (and separately a single attachment) cascades:
      the media thing's own comments/reactions are removed, its `/media/:id`
      404s, and no orphan child things remain.

## Profile avatar and banner media (`remix/app/components/Profile/`)

- [ ] Open both Edit profile and Settings → Profile. With no saved image, each
      avatar/banner field shows a responsive `🏞️ Add Media` tile and a separate
      “Use public image URL” fallback; all controls remain at least 44px.
- [ ] Select JPEG, PNG, GIF, WebP, and AVIF files. A local preview paints
      immediately, progress/retry/remove remain usable, Save stays disabled
      until the image is ready, and SVG/non-image/empty/>64 MiB files fail with
      fixed client-authored guidance before upload.
- [ ] Save a managed avatar and banner, reload, and verify profile, feed cards,
      search, notifications, Messenger/account navigation, and the owned-account
      roster render the stable same-origin content URL without exposing an S3
      key, upload id, version id, or presigned URL.
- [ ] Load a public profile logged out and verify its current managed avatar and
      banner render. A replaced, unbound, cross-account, wrong-slot, custom-Mongo
      collision, or arbitrary attachment id must return not found.
- [ ] Replace a saved managed avatar/banner, clear it, and switch it to one
      credential-free http(s) URL. The user-slot update and new attachment bind
      are atomic; the old object stays charged until exact-version deletion and
      then the storage meter refreshes to the correct value.
- [ ] Paste a valid external image URL: it previews with no referrer, remains a
      quota-saving remote link, and is never server-fetched. Credentialed,
      protocol-relative, whitespace/control-character, and non-http(s) URLs are
      rejected without raw server/proxy text.
- [ ] Close the editor, navigate away, or switch accounts while a profile upload
      is preparing/uploading/ready-but-unsaved. Requests cancel, local object
      URLs clear, unbound drafts are cleaned safely, and no filename, preview,
      attachment id, or storage state flashes into the next account.
- [ ] Simulate a lost profile-save response and retry the same attachment ids.
      An already-bound exact owner/slot succeeds idempotently; a mismatched slot
      or changed attachment fails closed without deleting another current image.

## Editor windows & layer system (`remix/app/components/Thingtime/EditorSplit.tsx`)

- [ ] Every toolbar control on a FLOATING frame (splits, edit toggle, reader/
      code toggle, pop-out, dock-in, ▲▼ layer arrows, …) fires its action on
      click — none of them start a frame drag. Dragging empty toolbar space
      still moves the frame.
- [ ] The composer's pop-out button duplicates the window into a native
      floating frame (traffic lights + toolbar); the in-post editor stays and
      both live-sync through the store.
- [ ] New frames layer ABOVE the drawer; hovering the drawer brings it to
      front, mouse-leave hands it back.
- [ ] ▼ on the top below-drawer frame / ▲ on the bottom above-drawer frame
      crosses the drawer WITHOUT changing relative window order; ⇧-click is
      bring-to-front / send-to-back.
- [ ] Close or dock a below-drawer frame: the frames stacked above it must
      STAY above the drawer (layer divider accounting).
- [ ] Open a dropdown (feed Filters, Algorithm menu) and a drawer modal with
      a frame floating: menus (10220) and modals (10240/10250) render ABOVE
      the frame; the chrome z ladder is documented in
      `remix/app/components/Nav/Drawer/useDrawer.tsx`.
- [ ] Dragging a window from one editor instance over ANOTHER instance's
      window must not dock (and must never lose the window) — drop targets
      are instance-scoped.
- [ ] `/editor` still opens with its two-window default and the drawer's
      Editor section still lists/saves/restores layouts (embedded composer
      editors must never appear there).

## Multi-editor focus (`remix/app/components/Editor/LongTextEditor.tsx`)

- [ ] With the popout open (same path in two editors), click into an
      editor.js field, type, wait ~1s (autosave echo remounts the OTHER
      instance), keep typing WITHOUT re-clicking: the caret must stay exactly
      where it was — no jump to block start, no focus loss. Test typing in
      the popout and in the in-post editor.
- [ ] Single-editor echo: typing continuously through several autosaves in
      one editor never remounts or resets it (signature echo acknowledgment).

## Feed thing rendering (`remix/app/components/Thingtime/ThingView.tsx`)

- [ ] A thingtime post renders its thing as the NATIVE Thingtime tree in view
      mode — right-click opens the thing context menu, Toggle Edit Mode makes
      values editable (numbers get steppers, booleans a switch, Editor.js
      docs the block editor), and edits stay LOCAL: reloading the feed
      restores the server value, and neither the viewer's persisted
      thingtime blob nor the composer's tmp draft branch is touched.
- [ ] A thing that resolves a kind renderer (a `render:` prop naming a kind,
      an explicit kind, or a structural match — in that priority order)
      shows the RENDERED form by default, with a small corner 🌀 icon back
      to the Thingtime view and ✨ back again; things resolving no renderer
      show the tree with no corner icon.
- [ ] Editor.js docs render as rich text by default everywhere: a rich-text
      post body (feed + profile), a nested rich-text value inside a tree,
      and /search crystal chips (plain-text preview, never raw block JSON).
- [ ] Untrusted (other users') things are only auto-rendered for the
      vetted-safe kinds (rich-text, image, audio, playlist, podcast, article,
      quote, book, movie, link, file, code, repository); every other kind —
      including the arbitrary-markup `chakra`/`element` kinds — falls back to
      the sanitising native tree with no rendered toggle.
- [ ] SECURITY (feed + search): a thing shaped as `kind:'link'` with
      `url:'javascript:…'` renders a card that is NOT a clickable link (no
      anchor, no "Open link"); a `chakra`/`element` thing with
      `props:{position:'fixed',inset:0,zIndex:99999,…}` renders as a data
      tree, NOT a viewport overlay; image/audio/cover URLs with unsafe schemes
      fall back to the emoji placeholder. Verify via DOM: no `a[href^=
"javascript:"]`, no fixed/absolute high-z overlay from post content.
- [ ] Editing a feed thing (context menu → Toggle Edit Mode) and pressing
      Cmd/Ctrl+Z does NOT undo the viewer's own persisted tree — the keydown
      is contained to the sandbox (native field undo still works).
- [ ] A very large thing (deeply nested, hundreds of nodes) mounts COLLAPSED
      and scrolls within a bounded box — it never mass-mounts nodes or
      wall-of-texts the feed.

## Post interactions & inherit chains (`remix/app/api/utils/things/things.ts`)

- [ ] Reacting, commenting, saving, sharing, and opening the `/post/:id`
      permalink all work on a comment nested DEEP in a reply chain (build a
      6+-deep comment-on-comment chain via the UI or API and interact with the
      deepest one) — visibility resolves through the whole `tt:inherit` chain,
      never "Post not found" for a legitimately deep reply. Chain resolution
      is bounded by cycle detection (`aclChainCore.ts`, `npm run test:acl`),
      NOT by a small depth cap: a depth cap silently orphaned deep replies
      while the feed still rendered them.
- [ ] A comment whose parent chain is broken (target deleted) fails closed:
      not viewable, not reactable, permalink 404s.

## Thing context menu (`remix/app/components/Thingtime/ContextMenu/`)

- [ ] Open the hover (popover) menu from a row inside a SMALL editor box: the
      menu must overflow the box freely (portal) and stay anchored to its
      trigger through page scroll, window resize, and layout shifts (e.g.
      height-dragging the composer editor while open).
- [ ] The menu renders above floating frames and drawer modals (z 10260).
- [ ] Drag-move and corner-resize the menu; near the right viewport edge it
      clamps inside the viewport without jitter.
- [ ] The design-system anatomy stories (/docs/design-system →
      thing-context-menu) still lay out statically inside their canvases
      (`inline` mode).

## Post engagement row & comment threads (`remix/app/components/Feed/PostCard.tsx`)

- [ ] EXISTING COMMENT EDIT: as the author, open Comment actions → Edit on a
      plain comment, a rich comment with formatting and media, a nested reply,
      a drilled-in reply, and the comment permalink. Save and reload: the same
      id, target, inherited audience, attachments, reactions and reply count
      survive. Confirm new inline tags and removed inline tags reconcile.
      Cancel never writes. Reject a save: the editor retains its draft. Guests,
      non-owners and pending comments cannot edit. Double-click Save: one update.
      Test on desktop and 390px mobile; type and immediately save a rich edit.


- [ ] EMOJI COMBINATIONS: paste more than 12 emoji and more than 80 code
      points into the full picker on a post and a comment. Add remains visible;
      Add and Enter submit the complete combination as one reaction. Verify
      exact API readback and reload. Invalid text and embedded whitespace stay
      rejected. Run `npm --prefix remix run test:emoji-picker-acceptance` for
      isolated real-API and desktop/mobile browser coverage.
- [ ] EMOJI DRAFT: enter a combination, dismiss by click-away or Escape, reopen
      through + and confirm the exact unsubmitted input. Another post/comment
      and a different account must not inherit it. Successful submission clears
      the input; dismissal alone does not.
- [ ] QUICK RECENTS: the first popup keeps its six defaults and appends up to
      nine recent distinct tokens in most-recent-first order, excluding defaults
      already shown. Confirm new reactions appear in another mounted card and
      after reload; delay the initial recents GET and concurrent add replies so
      neither can erase or reorder newer successful selections. At desktop,
      narrow mobile and short heights, scroll the popup and full picker; complete
      combinations wrap, Add remains reachable, and nothing overflows sideways.
      Open near the fixed navigation: both popovers remain above it through the
      shared popup layer on both content and Popper positioning wrapper; use
      hit-testing to confirm the + button is clickable at 390px width. The
      reaction summary on posts/comments wraps long complete tokens within the
      card, retaining the total and neighboring controls without clipping.
      Escape dismisses the quick popup while its trigger
      retains focus, as well as from focused picker controls.

- [ ] MODERATION/PERMALINK: when comment moderation is temporarily pending,
      the comment author still sees the new standalone comment and its count
      after reloading `/post/:id`; another viewer does not see it until it is
      released. The permalink projection and `GET ?target=…&thingtime=comment`
      listing must agree (regression: the batch post projection filtered every
      pending child, including the owner's own comment, and rendered zero).
- [ ] COUNT LAYERS: a post with direct comments plus nested replies reports
      viewer-relative `commentCounts.direct`, `replies`, `total`, and `loaded`;
      legacy `commentCount` equals `total`. A viewer excluded from a comment
      layer never learns that hidden row through any count.
- [ ] The action row is icon + count ONLY (no text labels): 💬 comments with
      the merged react button DIRECTLY beside it, then 🔁 repost and ↗ share.
      Comment rows mirror the pattern — reply icon then react control inline
      under the bubble (no right-edge column) — and the react popup + full
      picker open without clipping from the left-side positions.
- [ ] The merged react button shows ALL the viewer's own reaction tokens
      FIRST, then the crowd's top remaining tokens by count (+ total; heart
      outline at zero), and tints accent when the viewer holds a reaction.
      Click, hover, and touch-and-hold all open the quick-react popup on the
      POST button; picking an emoji applies optimistically (no wait), and ＋
      opens the full custom picker.
- [ ] Threads that mount OPEN (the two-level ship, drill-panel roots)
      revalidate in the background even when the cache already covers their
      reply count — reactions/edits made elsewhere reconcile in within a
      beat. Regression: cache-complete threads skipped the mount refetch and
      froze reply reactions at the cached snapshot forever.
- [ ] RACE (devtools: delay `/api/v1/things?id=` responses ~3s): tap a
      reaction while a thread/feed/permalink fetch is in flight — the tap
      must survive the stale response landing (no disappear/reappear, no
      wrong counts), and a fresh reload must converge on the server truth.
      All server-copy ingestion merges through `reactionOverlay` stamped
      with the fetch START time; every local mutation notes itself there.
      Regression class: background refetches snapshotted pre-tap clobbered
      optimistic (even acked) reactions wholesale on ingest.
- [ ] ERROR CONTEXT (devtools: fail `/api/v1/things/react` once with a Nitro
      `{error:true,status:500,unhandled:true}` response): Lopu shows a readable
      “couldn’t confirm” title plus server/refresh guidance — never a lone 🌧️.
      The client refetches that thing before deciding whether the optimistic
      reaction stuck; if the truth fetch also fails, it keeps the optimistic
      copy and warns the viewer to refresh before retrying instead of blindly
      toggling the reaction back. An authored 4xx/503 message remains visible
      verbatim and safely reverts a server-marked rejection. A malformed or
      truncated 2xx mutation response is commit-unknown and follows the same
      truth-reconciliation path. Login `reason` and account-switcher `accounts`
      fields still survive the shared error normalization.
- [ ] Comment rows: reply is an icon-only toggle under the bubble with the
      merged react control right beside it — a SINGLE tap hearts the comment
      (❤️, optimistic, tap again to unheart) while hover / touch-and-hold
      opens the quick-react popup (the POST button's click still opens the
      popup). The thread reveal is a "View N replies / Hide replies" text
      link BELOW the comment; "Show previous replies/comments" reveals from
      BELOW the lists. Reply avatars (20px) are smaller than parent comment
      avatars (28px).
- [ ] The "Write a comment… / Reply to…" pills are subdued: house grey
      border + muted placeholder (never Chakra's default near-black
      outline).
- [ ] Threads never flatten and have NO max depth: opening replies (or the
      reply input) at visual depth 4 slides that comment in as the panel's
      new top-level row (slide-right animation; the back arrow slides left to
      return one level), with its replies restarting at depth 1 — repeatable
      indefinitely. Closing comments exits the drill-down back to the root.
- [ ] The server never caps thread depth either: replying at depth 65+ still
      creates, and a deep comment's permalink resolves its parent AND walks
      all the way back to the root post. Cycle safety in the visibility and
      parent-chain walks is a visited set, never a depth rail (regression
      class: 4-hop, then 64-hop caps 404ing deep replies as "Post not
      found").
- [ ] Repost is a menu: instant "Repost" posts immediately (toast + count
      bump); "Quote post" opens the caption + circle popover. Share is
      OUTWARD only: native share sheet where available, otherwise copy-link
      with the Lopu toast — logged-out users can still share, while react /
      repost nudge them to log in.
- [ ] The owner's ⋯ menu is Edit ✏️ / Copy link 🔗 / a Privacy radio group
      (current circle checked) / Delete 🗑️ — not Delete alone. Copy link
      always copies to the clipboard (never the native share sheet); a
      privacy pick updates the header circle badge optimistically and
      persists (server acl follows, e.g. friends → `-tt:all`,
      `tt:userFriends`, `tt:user`).
- [ ] Edit ✏️ mounts the FULL composer suite inside the card, pre-filled
      from the post: type tabs (text/photos/marketplace/thingtime), text,
      image rows, listing fields, thingtime draft seeded with the post's
      existing thing, tags, and the post's CURRENT circle. Save persists
      text + circle and swaps the card to the server copy; the close X
      cancels without changes. Shares edit their caption only (the nested
      original stays visible below the textarea).

## Drawer navigation & settings (`remix/app/components/Nav/Drawer/`)

- [ ] Clicking a NAVIGATING drawer item (top-level or sub-item) closes the
      drawer after navigating on BOTH desktop and mobile; items without a
      destination only select their submenu and keep it open. Search keeps
      its own "Search closes drawer" setting on desktop.
- [ ] Settings → Drawer → "Close after click" lists every menu item (auth
      filtered, children nested under their top item) with per-item
      switches defaulting ON; turning one off keeps the drawer open for
      that item's clicks and persists across reloads.
- [ ] The drawer footer avatar, composer avatars, and account switcher rows
      show the user's avatar IMAGE when one is set — the rainbow initial
      circle is only the no-avatar fallback (regression: UserAvatarCircle
      ignored avatarUrl entirely).
- [ ] The drawer account footer splits: clicking the avatar/name row goes to
      /profile (drawer dismisses on both viewports) while the gear button
      opens the settings modal (desktop centred modal, mobile bottom sheet)
      WITHOUT navigating. Logged out, the row reads "Log in" and opens the
      settings modal (account switcher hosts log-in) instead of navigating.
- [ ] From the `md` breakpoint (768px) up, the settings modal is a fixed
      90vw × 90vh centred workspace on every tab — short tabs (Profile) keep
      the full height, long tabs (Appearance with sections expanded) scroll
      inside the body with the header pinned and no horizontal overflow.
      Below 768px it is a full-width bottom sheet with the same fixed 90%
      height (90dvh where supported): switching between every tab, from short
      (Profile, Account) to long (Appearance, Connections), never changes the
      sheet's height or top edge. Check 1440×900, 768×1024, 600×900 and
      375×812, and the close button.

## Shared select controls

- [ ] Run the isolated computed-style and interaction regression: `TT_QA_IMAGE=<immutable image ID> TT_QA_SECCOMP=<installed runtime seccomp profile> node remix/scripts/run-select-theme-browser.mjs`. It uses the existing credential-browser runner isolation contract and synthetic roster data.
- [ ] On feed/profile composers, quick comments and nested replies, and Admin → CI Lopu Feature Stack execution providers, check the shared Chakra Select at desktop and 390px. It uses the active Thingtime card, ink, border and radius tokens with readable inset text and space for the chevron; light/dark and changed radius themes update together. Open the native options, select with mouse/keyboard, and confirm the selected identity/provider is retained. Tab and pointer focus use the theme focus-border color and soft two-color glow without an extra outline; disabled and invalid controls remain distinguishable. In Theme Studio, change Focus border, Focus glow start/end, softness and strength, then save and reload the theme. Confirm selected controls use the saved values in light/dark themes and strength 0% leaves the border without a visible glow. Scroll each affected page to the bottom and check long labels, wrapping and horizontal overflow.

## Shared page shell & footer (`remix/app/components/Layout/Main.tsx`, `remix/app/components/Nav/Footer.tsx`)

- [ ] On the landing page and a short authenticated route, scroll from top to
      bottom at desktop and 375px widths. The shared footer follows content
      with ordinary visual spacing, not a large blank/dead-scroll region; its
      links and controls remain reachable without horizontal overflow.

- [ ] In a standalone browser, navigate between two pages using Thingtime
      links. Use the navbar's Back and Forward buttons to traverse the real tab
      history, then use Refresh and confirm the same URL and a new document.
      At desktop and 375px, verify the controls can receive keyboard focus and
      stay clear of the drawer trigger and Commander. Open and dismiss the
      drawer and Commander to confirm both remain reachable.

- [ ] In the iOS app’s URL view, repeat Back, Forward and Refresh after
      navigating from Home to another Thingtime page. On a narrow phone,
      confirm that the buttons sit below the status bar and remain tappable
      alongside the drawer, search, account and notifications. Verify that
      Refresh loads a new document at the same URL.
      For a browser regression, set `THINGTIME_WEB_URL` to the task-owned
      loopback Vite shell and run `PLAYWRIGHT_MODULE=<installed entry> node
      remix/scripts/navbar-history-acceptance.mjs`. The runner verifies desktop Chrome,
      the macOS titlebar layout, and the iOS bridge layout at 390, 375, and
      320px, with fixture accounts for signed-in and signed-out states.

## Profile page (`remix/app/components/Profile/ProfilePage.tsx`)

- [ ] The self-profile action row is Edit profile ✏️ / All settings ⚙️ /
      Log out 🗝️ (+ Resend verification when unverified): All settings
      navigates to /settings, and the buttons wrap cleanly on mobile with no
      overflow.

## Required Web CI contexts (`.github/workflows/web-ci.yml`)

- [ ] On a PR that changes `remix/`, confirm the real build and API jobs report
      `Build + typecheck ratchet + unit tests` and `API suite (headless /tests
      runner)`, while both required-context companion jobs have distinct
      skipped names and cannot satisfy a failed real job. Reusable callers keep
      the same inner names under their existing `control-plane /` prefix.
- [ ] On a PR with no `remix/` or `.github/workflows/web-ci.yml` changes,
      confirm the lightweight companions report both exact required-context
      names successfully and the expensive build/API jobs have distinct
      skipped names. Neither context may remain in Expected/Pending state.
- [ ] Break the path-classification job deliberately in a disposable branch.
      Confirm neither exact required-context name is emitted and branch
      protection blocks the PR instead of treating a skipped job as proof.
- [ ] Break either product workflow/topology contract in a disposable branch.
      Confirm neither command runs inside `test:unit`, build/API keep their
      real result, and the protected `github-actions` advisory updates one
      warning comment without producing a failing or required status.

## AI merge-conflict resolver (`.github/workflows/resolve-pr-conflicts.yml`)

- [ ] Create standalone same-repository merge-conflicting PRs targeting
      `main` and a non-default base. Confirm both are detected and updated,
      while a clean PR, a fork PR, a protected head, and the default branch
      are never resolver push targets.
- [ ] Exercise a base-branch push, a head-branch push, PR opened/reopened, the
      scheduled repository scan, a blank manual scan, and exact PR/base/head
      manual selectors. Push detection must find PRs both targeting and
      originating from the pushed branch. A global scan spanning three
      conflicted PRs must dispatch exactly three trusted per-PR workers to the
      fixed `develop` workflow revision. Human/manual and legacy
      `repository_dispatch` runs must stay detector-only; only a bot-authored
      internal handoff on `develop` with a positive PR, blank branch, and valid
      depth may load the model or resolve.
- [ ] Give a manual exact-PR/base/head selector that matches no open PR and
      confirm the detector fails with actionable log and step-summary output.
      Give one that matches only clean, UNKNOWN, fork, protected/default-head,
      paused, or rebase-owned PRs and confirm it succeeds with a visible
      no-worker warning/summary rather than silently skipping downstream jobs.
- [ ] Create a normal two-PR stack and confirm its members are excluded before
      either ownership label exists. Add `no-ai-rebase` and confirm that member
      becomes merge-owned. Add a fresh `ai-rebase-in-progress` mutex and confirm
      the merge resolver abstains. Confirm a pause label alone never determines
      ownership: if topology/verdicts transition the PR to merge ownership, the
      merge resolver verifies and clears stale `ai-rebase-paused` before work.
- [ ] Force an unchanged eligible merge-resolution failure and confirm it adds
      `ai-merge-paused`; scheduled, push, PR-target, and blank-manual scans must
      abstain afterward. An exact PR/base/head manual run must carry internal
      retry intent, clear the hold, and retry. A failure after the
      head/base/topology/ownership changes must not leave a stale pause label on
      the newly owned state. Verify the hidden pause marker is accepted only
      from `github-actions[bot]`, requires the complete strict schema, and
      round-trips the exact refs, SHAs, owner, and topology.
- [ ] Feed a mocked global scan more than 1,000 open PRs across GraphQL pages.
      Confirm every page is combined exactly once and conflicting PRs on every
      base remain eligible for their unique per-PR handoff. Give one resolved
      head more than 30 direct child PRs and confirm the cascade's explicit high
      limit dispatches every child number to `develop` without truncation.
- [ ] Move the head, move the base, change stack topology or ownership labels,
      close the PR, or protect the head while a run is resolving. Every case
      must refuse publication. An exact-head lease must preserve concurrent
      work; if `git push` reports a transport error after the exact commit
      lands, the live-ref check must classify it as published rather than
      retrying it.

## Per-feature develop → main promoter (protected `.github/scripts/promote-features-to-main.mjs`)

- [ ] Merge a standalone source PR whose exact promotion patch conflicts with
      `main`. Confirm the thin `develop` caller contains no executable behavior,
      retains `actions: write`, and invokes the protected promoter. The promoter
      must first prove the historical source patch is still effective at the
      current `develop` tip, then create one immutable reservation branch,
      dispatch one bot-authored worker to the fixed `github-actions` resolver
      revision, and continue processing unrelated groups. The worker must
      re-derive the source plan and live base/branch SHAs, resolve the conflict,
      replace the reservation with an exact-lease push, and open the promotion
      PR without any manual cherry-pick or follow-up promoter run.
- [ ] Confirm an automatically resolved promotion PR has the `promotion`,
      `ai-conflict-resolved`, and `review-ai-resolution` labels plus an upserted
      comment naming the immutable source/base SHAs, resolver run, and exact
      files that require review. Its merged source PR must link to the created
      promotion PR. A Graphify-only collision must say it was resolved
      deterministically without invoking a model.
- [ ] Put a creation-time conflict in the middle of a three-member promotion
      stack. The first member must remain the verified base, the conflicting
      member must be queued exactly once, and a trusted follow-up promoter run
      must resume the final dependent member on the resolved promotion branch.
      A failed worker may defer only its dependent members; unrelated clean and
      conflicting groups must continue independently.
- [ ] Race the worker by moving the source tip, target base, or reservation
      branch before resolution and immediately before push. Every stale worker
      must stop without overwriting newer work, then permit a changed snapshot
      to be planned automatically. Repeat after crashes following reservation
      push, resolved-branch push, and PR creation; reruns must converge on one
      branch, one promotion PR, and one current status comment.
- [ ] Attempt the internal promotion handoff manually, from a feature workflow
      revision, with malformed SHAs/refs, or with mismatched source/base/plan
      metadata. No secret-bearing worker may start. During a valid run, make the
      model leave conflict markers, edit a clean/non-planned path, introduce an
      unsafe file type, or alter the trusted workflow/action copy. Verification
      must reject publication and leave an exact-snapshot `ai-promotion-paused`
      review comment instead of repeatedly spending model budget.
- [ ] Promote a source whose diff includes `graphify-out/**`. Source-side
      Graphify artifacts must never be cherry-picked or supplied to the model;
      regenerate them from the exact promotion base plus selected feature and
      verify the portable graph pair is coherent before publication.
- [ ] Replace the Graphify executable in the worker fixture with one that
      changes `HEAD` while leaving a clean worktree. Refresh and publication
      must fail closed. A legitimate derived Graphify commit must be exactly
      one direct child of the already-verified source head and may change only
      the approved Graphify output paths.
- [ ] Set `conflict-marker-size=10` for a planned text path and leave real
      10-character start/base/end markers after the model round; verification
      must reject them. A standalone Markdown `=======` divider must remain
      valid and must not be treated as an unresolved conflict.
- [ ] Exercise both conflict-free and AI-resolved promotions that change
      `.github/**` after source authority is positively verified. Confirm their
      bot-authored content commits carry `[skip ci]` rather than executable
      historical commit messages, the promotion PR is created by
      `GITHUB_TOKEN`, and an empty non-skip review-checkpoint child produces
      approval-gated `pull_request` checks without executing the edited
      automation automatically. Crash before/after checkpoint push and leave
      duplicate pending comments: the next promoter run must recover the one
      live checkpoint, make the latest final attestation authoritative, and
      repair all review labels/comments idempotently.
- [ ] Move the promotion base after the resolved content branch is published.
      Confirm the bot records an exact durable retirement, closes and
      lease-deletes only its unchanged stale branch, and requeues the source.
      Stop after close and before delete, then repeat with a concurrently moved
      branch and a transient reopen failure: recovery must resume exact cleanup
      or preserve/reopen the moved branch, cancel every stale retirement event,
      and respect a later intentional reviewer closure.
- [ ] Merge a feature PR into `develop`, record its two-parent merge SHA, then
      force-rewrite `develop` to an equivalent cherry-pick so that merge object
      is no longer advertised by any ref. From a fresh full clone, confirm the
      promoter's self-test first proves the object is absent, fetches it by
      exact SHA with both parents, proves a stable patch-equivalent commit is
      still effective at the current `develop` tip, performs the mainline
      cherry-pick, and gets the expected tree. Repeat after a later revert and
      with overlapping source edits that make both forward and reverse checks
      inconclusive: the exact patch must remain mechanically recoverable, but
      the promoter must classify the full aggregate range, not only its last
      commit, as removed or ambiguous and block visibly before creating any
      reservation, branch, AI worker, or promotion PR.
- [ ] Exercise both a mechanically clean replay and a potentially conflicting
      replay whose recovered source patch is removed or ambiguous at current
      `develop`. Each must create no reservation, branch, immutable promotion
      plan, AI worker, or promotion PR; the blocked summary must name the checked
      `develop` tip and lineage classification. Defer only later members of that
      promotion group while unrelated groups continue, and confirm no review
      branch or PR is opened.
- [ ] Move `develop` so a previously ambiguous blocked source becomes
      verifiably present. A later run may proceed only after freshly proving
      source authority and must create a new verified plan rather than upgrading
      the blocked result in place. Conversely, a still-removed or ambiguous
      patch, missing merge object, unreadable or empty exact patch, Git
      inspection failure, or unknown lineage enum must create no reservation,
      branch, worker, or PR and remain visible in the blocked summary. A worker-
      observed classification mismatch after verified dispatch must stop before
      publication and leave a visible blocked result.
- [ ] Run the orphaned-history self-test with the clone's Git author name
      deliberately empty. The attempted mainline cherry-pick must return an
      operational error, abort the sequencer, leave `HEAD` at the target base,
      and clean both the index and tracked worktree instead of treating the
      words `empty ident name` as an empty source patch.
- [ ] Configure a valid Git identity, apply the recovered source pick, then
      apply that identical pick again. The second, genuinely empty pick must
      be skipped from verified sequencer/index state and leave the promoted
      tree unchanged.
- [ ] Give one standalone source PR an invalid or unavailable historical merge
      object between two valid standalone PRs. A dry run must report that PR as
      blocked, continue to plan the later independent PR, and publish both the
      block and partial plan in the step summary without exiting early.
- [ ] Repeat with the unavailable PR in the middle of a named promotion stack.
      The failed member and only its later dependent stack members must be
      deferred while the next unrelated group continues. Force an unexpected
      group-local Git error as well and confirm later groups still run.
- [ ] Re-run after a partial batch has already created promotion PRs. Existing
      `promotion-of` markers and branches must prevent duplicates, including
      records older than the first 200 repository PRs, while `MAX_NEW_PRS`
      counts reused branches as newly opened PRs too. Force-update an open
      promotion branch between runs and confirm the promoter fetches its live
      OID before stacking the next member rather than using a stale local ref;
      a repurposed branch, same-path/whitespace drift, duplicate provenance,
      or an OPEN promotion targeting the wrong stack base must be blocked. For
      an external stack, validate every OPEN link back to `main` and every
      CLOSED source merged before the current group; any unshipped earlier
      CLOSED member must stop dependents, while a later successor must not be
      misclassified as their prerequisite.

## PR conflict resolver model waterfall (`remix/app/components/Admin/`)

- [ ] Logged out, `GET /api/v1/settings/pr-conflict-auto-resolver-model-waterfall`
      returns the public key, ordered waterfall, and curated model catalog;
      `POST` returns 401. A signed-in non-admin `POST` returns 403, while an
      admin can save a valid reordered waterfall.
- [ ] Settings → Admin paints the last-known waterfall immediately, then
      reconciles in the background. Add Fable 5 and Opus 5, drag a row by its
      dedicated handle, use the Up/Down controls, remove a non-default row,
      save, reload, and confirm the exact order persists. `default` stays
      present and cannot be removed.
- [ ] Exercise the editor at desktop and mobile widths from the top to the
      bottom of `/settings`: model names, Max-effort badges, handles, fallback
      copy, and save/add/remove controls never clip, overlap, or create
      horizontal scrolling.
- [ ] Resolver workflow config parsing accepts only `default`,
      `claude-fable-5`, and `claude-opus-5`, preserves their public order, and
      appends `default` defensively. An unavailable endpoint, malformed JSON,
      duplicate/unknown model, wrong key, or empty array emits a warning and
      selects only `--model default`; no stored value can inject another CLI
      flag.
- [ ] Save a new Admin order, then issue GETs through separate warm app
      instances immediately (no 15-second wait): both must read the new
      home-DB value. With Mongo unavailable, a warm instance may return its
      last-known-good order and a cold instance must return only `default`.
- [ ] Put `claude-opus-5` first and exercise a merge conflict, a replay/rebase
      conflict, and each workflow's semantic Graphify refresh. Logs must show
      the same Admin-selected primary for every Claude/Graphify invocation;
      no refresh may inject literal Sonnet. Repeat with `default` first and
      confirm Graphify leaves its backend default unforced. Run
      `node remix/scripts/workflow-caller-contract.mjs --self-test` in the
      product branch and `node .github/scripts/workflow-control-plane-contract.mjs
      --self-test` in the `github-actions` control plane to prove both the
      delegated callers and every AI runtime remain bound to the contract.
- [ ] Request an AI-backed Lopu musing with an Anthropic key and confirm its
      Anthropic request uses the same current Admin primary. Reorder from Opus
      to Fable without restarting the app; the next musing must use Fable.
- [ ] Put `default` first and request an Anthropic-backed Lopu musing. It must
      use the provider-valid `LOPU_CLAUDE_MODEL` fallback, never send the
      literal Claude Code `default` sentinel to Anthropic. With OpenAI first,
      the OpenAI call must retain `LOPU_OPENAI_MODEL`; if it falls through to
      Claude, that Claude call must still resolve the current Admin preference.
- [ ] With an availability failure on the first configured model, Claude
      Code tries the ordered native fallback chain. A completed run that still
      leaves conflict markers stops for manual review; it does not silently
      spend another model attempt.

## AI PR/stack rebase resolver (`.github/workflows/rebase-pr-stacks.yml`)

- [ ] Create standalone same-repo PRs against `main` and against a non-default
      branch whose heads are `mergeable: true` but `rebaseable: false`.
      Confirm automatic, scheduled, push-triggered, PR-triggered, and blank
      manual scans leave both histories untouched: they are not stacks and
      already merge cleanly. An explicit PR-number retry may still replay one
      deliberately. Then make a standalone PR genuinely merge-conflicting and
      confirm only **Resolve PR conflicts (AI)** owns it. Regression class:
      standalone replay failures were incorrectly force-rebased and could
      ping-pong with a merge-resolver update.
- [ ] Create a two-PR stack (child PR based on the root PR's head). After the
      root is rebased, confirm the child dispatch receives the old and new
      parent SHAs, replays with onto semantics, and completes root-to-leaf
      without duplicating the parent's commits. Confirm a stack member with
      either `mergeable: false` or `rebaseable: false` remains rebase-owned,
      while a clean stack is left alone.
- [ ] Exercise detection from a branch push, PR opened/reopened event, the
      scheduled scan, and a manual PR-number dispatch. Automatic scans evaluate
      every same-repo PR regardless of base branch, never dispatch a
      standalone history rewrite, route standalone merge conflicts to the
      merge workflow, do not race a blocked child ahead of its parent, and
      terminate after resolution instead of looping on the workflow's own
      push. A blank manual dispatch must perform the same repository-wide scan.
- [ ] Return unknown merge/rebaseability for several PRs at once and confirm
      polling proceeds round-robin, giving every candidate an API check in each
      bounded round. Exercise a stack deeper than eight PRs and confirm it is
      still ordered and cascaded root-to-leaf (the hard loop guard is 64).
- [ ] Add `no-ai-rebase` before detection and confirm the PR is skipped. Force
      a resolver failure, confirm `ai-rebase-paused` is added and automatic
      scans leave the exact failed snapshot alone, then change a ref or topology
      and confirm the stale hold is cleared and re-detected. Review an unchanged
      run and confirm a deliberate manual retry is available. Transition a PR
      from merge-owned/`ai-merge-paused` to rebase-owned and vice versa; the new
      owner must clear only the opposing pause after proving ownership, while a
      fresh `ai-rebase-in-progress` mutex always blocks publication. Queue a
      retry, then add a fresh same-snapshot pause or change its resolver owner;
      the queued run must not erase that newer hold. Publication must require
      pauses to be absent, and post-push cleanup must preserve any pause created
      for the newly published snapshot. While a parent is
      paused, actively owned, protected,
      or still has unknown rebaseability, confirm an automatically detected
      conflicting child is held back; once that same parent is confirmed
      rebaseable, the child may become the next root. Confirm stack members are
      excluded from the merge-based resolver before ownership labels exist;
      `no-ai-rebase` deliberately routes a merge-conflicting member back to it.
- [ ] Leave an `ai-rebase-in-progress` label behind for more than 90 minutes.
      Confirm a still-conflicting PR is recovered into a new exact dispatch,
      while a now-clean PR has the orphaned lock removed without a rewrite. A
      manual clean retry should also clear a stale `ai-rebase-paused` label.
- [ ] While a run is resolving, push another commit to the PR head. The exact
      force-with-lease must reject the stale rewrite; no partial rebase may
      reach the remote branch and the concurrent commit must remain intact.
- [ ] Present a fork PR, the default branch, and a protected branch. Each is
      refused before Claude or a force push runs. A conflict file that attempts
      prompt injection cannot make Claude edit outside the recomputed conflict
      set or invoke Git/shell; trusted verification rejects unresolved markers,
      unmerged index entries, and out-of-scope changes before any push.
- [ ] Resolve a PR whose final diff touches `remix/` using only `GITHUB_TOKEN`.
      Confirm the rewritten SHA receives an explicit **Web CI** workflow run;
      a non-web diff should not spend a redundant CI dispatch.
- [ ] Add a non-conflicted tracked symlink targeting `.git/config`, plus a
      conflict prompt that asks Claude to read/write through it. Confirm the AI
      workspace contains only regular copies of the exact conflict files and no
      repository, symlink, trusted action, or Git metadata. Add an external or
      `.git`-targeting tracked symlink and confirm graphify validation refuses it
      before semantic extraction or publication.
- [ ] Change the repository default branch while a resolver fixture is paused,
      and simulate a push whose server-side ref update succeeds but whose client
      exits nonzero. The adjacent pre-push default-branch check must prevent a
      default ref rewrite, while post-push ref inspection must report the actual
      published state rather than claiming the remote stayed unchanged.

## Data crystals & nesting depth (`remix/app/schemas/registry.ts`)

- [ ] Post a thingtime post whose thing contains an Editor.js document (or
      any structure) nested well past 6 levels: it must save. There is NO
      validator depth rail (the walk is iterative, so nesting never touches
      the JS call stack); the only depth bound is MongoDB's physical BSON
      limit (MAX_STORABLE_NESTING, probed at 179 crystal levels on mongod
      8.0; crystal.thing payloads get one less), reported as a precise 400
      naming MongoDB — never a raw driver 500. Circular or repeated object
      references also 400 loudly (identity WeakSet).
- [ ] Oversized payloads still fail loudly: >10000 nodes, >1000 array items,
      or a key with `$`/dots must 400 with a precise message, never silently
      drop data.
- [ ] `["post","data"]` combinations still 400 (data crystals stand alone);
      a thingtime post's free-form payload lives ONLY under `crystal.thing`.
- [ ] Unique-slot squat class (closed structurally): relationship dedupe
      rides the server-only root `uniqueKeys` namespace
      (`<crystalField>:<key>` BinData, stamped in `messenger/shared.ts`
      `newThingDoc` + the friend writer): after a follow/friend/DM/join/
      invite/emoji create, the doc must carry `uniqueKeys`, a duplicate
      insert of the same key must E11000 on the `uniqueKeys` index, and the
      seven crystal-path indexes (including `voteKey`, even while the poll
      product remains deferred) must be the non-unique `things_*_lookup`
      generation (old `things_*_unique` names dropped by the boot-time
      ensure swap, including the superseded `things_follow_unique` marker
      generation — verify with `getIndexes()`). Legacy docs get stamped by
      the idempotent `backfill-relationship-unique-keys` migration, whose
      notes also census (never modify) data things carrying relationship
      names from the pre-fix era. Unit coverage:
      `remix/app/api/utils/messenger/relationshipUniqueKeys.test.ts`.
- [ ] The data-crystal namespace reserves NO names: a data thing carrying
      `followKey`, `memberKey`, `dmKey`, `inviteCode`, `emojiKey`,
      `friendKey`, or `voteKey` at its crystal root (any nesting, any value
      type) saves as ordinary data, collides with nothing, and never blocks
      or is blocked by real relationship flows — verify a data thing with
      `crystal.followKey` equal to a real pair key coexists with that real
      follow. New unique indexes over crystal paths reachable by free-form
      data crystals are forbidden (see KIND-BLIND HISTORY in
      `collections.ts`); dedupe belongs in `uniqueKeys`. API coverage:
      `things-data-relationship-names-open` in the /tests suite.

## Feed & profile advanced filters (`remix/app/components/Feed/AdvancedFilters.tsx`)

- [ ] Filters ▸ Advanced opens the panel between the controls row and the
      composer; applying keeps the last-known posts rendered while loading
      (no skeleton flash); a FAILED search clears to the honest empty state.
- [ ] A sort-only search (e.g. oldest, nothing else) applies; relevance with
      no text does NOT activate advanced mode.
- [ ] Shortcuts round-trip: tags, by-user (unknown user = empty result, not
      an error), min reactions/comments (bounded-window mode), text length.
- [ ] Profile panels are locked to the profile's user (no By-user field) and
      the header post count stays the profile total, not the filtered count.

## Search page (`remix/app/components/Search/SearchPage.tsx`)

- [ ] Visiting plain `/search` fires NO search request (check the network
      tab): last-cached results still paint instantly, and with no cache the
      empty state invites a search ("then hit Search"), never claims
      "Nothing matched".
- [ ] Deep links still auto-run their search: `/search?q=…` (Commander's
      "Search things for…") and `/search?schema=…` (from /schemas).
- [ ] Submit a search and navigate to another page BEFORE it resolves: you
      stay on that page — the resolving search must never replace-navigate
      back to `/search` (or eat the destination's history entry). This
      includes loader-bearing destinations (`/login`, `/welcome`, `/status`)
      where /search stays mounted while the departure is pending, and Back
      from `/search?q=…` to plain `/search` (must not be undone).
- [ ] With a cache-restored query (input pre-filled from a previous session,
      no search run yet), Commander's "Search things for…" with that same
      text still fires a fresh search — the ?q= echo guard compares against
      the last q the page itself synced, never live input state.
- [ ] A submit rejected by number-validation, or a failed request, keeps the
      invite empty state ("then hit Search") — only a RESOLVED search may
      claim "Nothing matched". A failed first page also must not poison
      Load more: it continues the previous result set's query, not the
      failed one's params.
- [ ] A dead `?schema=` deep link (unknown/invisible shareId) toasts, strips
      the param from the URL, and fires NO fallback search; while a live
      `?schema=` resolves, no empty-state copy shows at all.

## Admin migrations & collection generations (`remix/app/components/Schemas/MigrationsPanel.tsx`)

- [ ] As an admin (register a throwaway user, restart dev with
      `ADMIN_USERNAMES=<user>`), the census table shows every registry
      collection with its logical name AND physical `<name>_v<N>` name.
- [ ] The Storage generations table lists every physical collection with a
      current / stale / ahead badge, and doc counts.
- [ ] After first boot against a pre-versioning db, adoption has renamed
      unversioned collections in place (`things` → `things_v2`) — data (users,
      sessions, posts) is still all there, no re-login required.
- [ ] `merge-legacy-collections` dry-run reports per-collection copy counts and
      writes nothing; the real run copies only docs missing at the destination
      (re-run reports 0) and never deletes a legacy collection.
- [ ] Against a disposable replica-set database, the first registered and
      sandbox app-storage counter can be created without MongoDB code 224:
      the ensure upsert uses only the deterministic `shareId`, while the
      returned document must still pass the complete protected-envelope check.
      A malformed Thing occupying that id remains untouched and returns the
      authored storage-invariant error.
- [ ] Remove `storageClass` from existing reserved, system-owned `schema-*`
      builtin schema Things. `seed-builtin-schemas` reports each as pending and
      restores `storageClass: "control"`; running
      `backfill-user-storage-accounting` directly invokes that repair first.
      A community/user-owned `thingtime: ["schema"]` Thing remains billable.
- [ ] Force a migration runner exception once: the public error field remains
      a safe exception class/code (never a raw Mongo message, query, document
      id, host, or credential), and Lopu renders contextual text beneath the
      migration id — never a title-only/decoration-only toast. A failed real
      run refreshes pending counts because an idempotent subset may have landed;
      a failed dry run does not claim that a write outcome is ambiguous.
- [ ] On a failed real migration, the private response carries a validated
      `migration-diagnostic-*` id and Lopu shows “View full migration
      diagnostic”. The link opens `/thing/:id` at the top of the page, reloads
      successfully, shows the bounded redacted stack/detail as plain text, and
      identifies its capture/expiry time. A different admin, a signed-in
      non-admin, and an anonymous caller cannot read it; missing, expired, and
      inaccessible ids share the same 404 shape.
- [ ] Force the `orphan_billable_thing` error with a Mongo ObjectId. The normal
      diagnostic GET and `/thing/:id` detail contain only a numbered
      `[redacted MongoDB ObjectId #…]` placeholder plus a value-free reveal
      descriptor; the raw id is absent from `crystal`, normal GET JSON, generic
      Thing get/list/search, and the redacted detail. A legacy v1 diagnostic
      remains readable and shows no Reveal controls.
- [ ] On `/thing/:diagnostic-id`, click Reveal, enter the current owning admin's
      correct password, and confirm exactly the selected ObjectId appears. Hide
      it, switch account, navigate away, and background the tab; each clears the
      transient value. Every later Reveal prompts for and verifies the password
      again. A wrong/old password returns the same generic failure, another
      admin or non-admin receives no value, and five confirmation requests
      (including successes) in 15 minutes hit the fixed fail-closed ceiling.
      Success and every error carry `private, no-store` and `Pragma: no-cache`.
- [ ] Throw diagnostics containing a 24-hex password/token/authorization value,
      structured password/token values, a multi-value Cookie header, a
      connection-string credential, a sensitive URL query value, and an
      unlabelled 24-hex string. Each is irreversibly redacted and none appears
      in the private reveal table. No reveal request accepts a caller-selected
      owner, kind, field name, JSON path, or raw `secure` blob selector.
- [ ] On a failed migration dry run, no diagnostic Thing is written and the
      complete bounded redacted detail appears in a long-lived, scrollable
      Lopu toast. Force diagnostic persistence to fail on a real run and verify
      the same inline fallback appears without replacing the original migration
      status, summary, or mutation outcome.
- [ ] Confirm migration diagnostics use `storageClass: "control"`, owner-only
      ACL, an opaque binary `secure` detail, a root `expiresAt`, the home data
      plane, a 30-day home-only TTL index, and best-effort newest-25 per-admin
      retention.
      Generic Thing get/list/search/create/update/delete must neither expose nor
      forge them; custom Mongo endpoints must never receive the diagnostic TTL.
- [ ] Force each typed migration operator failure once: the response uses the
      closed lease/concurrency/prerequisite/repair/invariant message catalogue,
      includes only registered migration ids and aggregate counts, and keeps
      Mongo `_id`, ownerId, appId, shareId, query text, hosts, and stacks out of
      the public response. Only ObjectIds supplied through an explicitly
      authored server-side context may enter the protected diagnostic reveal
      table; all other private context stays in server logs. Recoverable
      conflicts return 409 while still marking a real
      run commit-unknown so the panel refreshes potentially changed counts.
- [ ] `drop-stale-collection-generations` shows the red destructive badge;
      dry-run lists exactly what would drop with doc counts; a non-dry run
      without `confirm: true` is rejected by the API (the panel sends it after
      the inline Really run? confirmation); the run refuses to drop a legacy
      collection that still has unmerged docs and says so in the notes.
- [ ] Raw admin Mongo queries (`/api/v1/mongodb/raw-results`) still take
      LOGICAL collection names ('things'), including `$lookup`/`$unionWith`
      pipeline targets and collectionStats, and hit the versioned physical
      collections.

## Docs code windows & embed SDK preview (`remix/app/routes/docs/docsCode.tsx`, `remix/app/routes/docs/embed.tsx`)

- [ ] Shell samples with bare URLs (`curl -X POST https://…`) highlight the
      URL as plain text — never as a `//` comment from the protocol slashes
      onward; real `//` and `#` comment lines still render muted.
- [ ] JSON samples color negative numbers as numbers (yellow), not as CLI
      flags (blue); shell flags (`-H`, `--data`) stay flag-blue.
- [ ] On /docs/embed, blocking `/sdk/thingtime-login.js` (devtools request
      blocking) swaps "Loading the SDK…" for the failure notice with the
      standalone-demo link within ~10s — the preview must never show a
      permanent loading state.

## Installed-app Login with Thingtime (loopback + PKCE)

- [ ] Register a disposable app with the exact callback origin
      `http://127.0.0.1:<port>`, bind a loopback receiver before opening
      `/authorize`, and pass `redirect_uri`, a random `state`, and an S256
      `code_challenge`. Approving redirects to the exact callback path with only
      `code` + the original `state`; no app access token appears in the browser
      URL, page storage, or postMessage.
- [ ] Exchange the code once at `POST /api/v1/oauth/token` with the original
      verifier, clientId, and the same normalized redirectUri; call
      `/api/v1/oauth/userinfo` with the returned Bearer token and confirm the
      selected account/scopes. Replaying the code or changing the verifier,
      clientId, redirect URI/path/port, or registered origin must return the same
      bounded `invalid/expired/used/mismatched` 400 and mint no app session.
- [ ] Reject HTTPS, `localhost`, `0.0.0.0`, non-loopback hosts, missing or
      privileged ports, callback credentials/query/fragments, `plain` PKCE, and
      malformed verifier/challenge lengths. Cancellation redirects with
      `error=access_denied` and the original state but no code.
- [ ] Present an `oauth-code` JWT as an Authorization Bearer token to
      `/api/v1/auth/me`, `/api/v1/auth/accounts`, and an account-authenticated
      write including `/api/v1/things`: it must never resolve as a
      browser/account credential. Delete or
      suspend the app, remove the callback origin, or delete the user between
      issuance and exchange; exchange must fail closed.

## Commander desktop launcher

- [ ] Launch the installed `~/Applications/Commander.app`, verify the signed
      app starts its bundled Node daemon and Rust search child, then open/close
      the launcher repeatedly with the configured global shortcut. The search
      input must already be focused and no blank WebKit frame may flash.
- [ ] Force-terminate the Commander host and verify its parent watchdog stops
      the Node/Rust children and releases port 47820. A subsequent verified
      install must start a new host-owned daemon rather than accept stale health.
- [ ] Search `settings`, press Return, and verify the separate native Settings
      window. Exercise every General option, record a custom shortcut, quit and
      relaunch, and confirm hotkey/menu-bar/login-item state is restored.
- [ ] Search apps with prefix, substring, keyword, and fuzzy queries; navigate
      with arrows, execute with Return, open Command-K, traverse actions, and
      dismiss actions/launcher with Escape. Long names must not clip or create
      horizontal scroll in default or compact mode.
- [ ] Search typo variants such as `settngs`, `extensoin`, and `raycsat` across
      apps, commands, extensions, files, and folders. Repeatedly choose a lower
      equivalent result, rerun the same query, and verify device-local learned
      ranking promotes it after a full Commander relaunch without changing an
      unrelated query.
- [ ] Open Search Settings. Verify hidden files and unlimited entries are the
      migrated defaults, the SQLite database footprint uses B/KB/MB/GB, and a
      custom cap persists and can be cleared back to Unlimited. Index a hidden
      file, extensionless executable, broken symlink, special Unix file, and
      nested `.app`; verify each reference is searchable without following links
      or recursively indexing package contents.
- [ ] With more than one million indexed records, leave Search Settings open
      across at least four two-second polls. Counts and database size must remain
      populated without a five-second timeout or zero-state flash. Search a long
      nonexistent term and verify the reader remains responsive or self-recovers
      before the next status request.
- [ ] Search `accessibility`; verify Accessibility Settings is the first
      `System` result and Return opens the exact Privacy & Security →
      Accessibility pane without changing any permission. Repeat with Screen
      Recording, Full Disk Access, Login Items, and Displays; non-macOS
      bootstrap catalogs must omit these platform-only entries.
- [ ] Drag an application result into a disposable Terminal prompt and verify
      the exact `.app` path is inserted through a native file-URL drag without
      opening it. Clear the prompt without executing it; single and double click
      on that result must still preserve normal selection/execution behavior.
- [ ] In Extensions Settings, record, invoke, rebind, and Delete-clear a global
      command shortcut. A duplicate command binding or collision with the
      launcher hotkey must fail before persistence and restore the complete
      previously working native registration set.
- [ ] Bind Search Emoji & Symbols to Command-E. From another app, press
      Command-E and immediately type `heart`; the picker must remain visible
      and focused. Dismiss it, press Command-Space once, and verify the normal
      launcher reappears. Hide Commander with Command-H and verify one
      Command-Space press unhides and presents it again.
- [ ] In Search Emoji & Symbols, type `ear` and verify WebKit/macOS shows no
      spelling or autocorrection pill. With the input still focused, use every
      arrow direction and verify only the emoji selection moves. Search `haert`
      and `hert` and verify typo-tolerant heart results remain relevant.
- [ ] Search `heart`, choose a non-leading heart twice, reopen the picker, and
      repeat the query. The selected emoji must be promoted; quit/relaunch and
      verify the same query-specific preference persists while unrelated
      queries retain their own ranking.
- [ ] Type a unique launcher query, launch a result, then hide and reopen with
      the global shortcut. Verify the field clears while the launched command
      is the first History row and its search term follows as a separate
      full-width top-level row. Return on the command reruns it; Return on the
      query restores it.
      Create nine searches and verify the initial eight-session cap plus
      interactive Show More/Show Less. History survives a complete
      quit/relaunch without entering cloud-synced settings.
- [ ] Run Close Commander Window and verify only the floating launcher hides;
      then run Close Commander and verify the native host, daemon, and Rust
      child exit and release port 47820. From Raycast, run
      `Commander/extensions/raycast/`'s Open Commander no-view command and
      verify it relaunches the installed app.
- [ ] Browse the latest live Raycast Store feed, search a term, open the full
      web catalog, and sideload a valid source folder. Malformed manifests and
      unsupported view commands must show explicit compatibility errors; they
      must never be reported as successfully executable.
- [ ] Complete Thingtime PKCE login with two accounts, switch between them,
      relaunch, and sync appearance/window preferences. Inspect the WebView and
      loopback UI API: no Bearer token may be returned to React; Keychain items
      must be separated by issuer, client ID, and user ID.
- [ ] Resize Settings through its minimum and full-screen-adjacent sizes, visit
      every tab, scroll top-to-bottom, and exercise Store, account, sync, and
      Advanced dynamic states in light, dark, default-text, and large-text
      modes. No content may overlap, clip, or escape the native window.

## Register request body cap (`remix/app/routes/api/v1/auth/register/_register.tsx`)

- [ ] Register rejects an oversize body with 413 (`readJsonBody` 16 KiB cap)
      before validation, bcrypt, or account writes; the existing limiter still
      consumes the request first, and a normal signup from a fresh IP returns
      200 with a session cookie.

## Persisted-state codec (`remix/app/Providers/thingtimeSerialization.ts`)

- [ ] `npm run test:persist` passes (tagged Dates, untagged ISO-lookalike user
      strings including ambiguous legacy values, malformed tag
      preservation, circular/shared data, invalid Dates, no serialized function
      source, hostile legacy functions inert, and code-defined default refill).
- [ ] Live: type a post whose text is a full ISO timestamp (e.g.
      `2026-01-01T00:00:00.000Z`), reload twice — the text must stay a string
      (older builds turned it into a Date and rewrote it permanently).
- [ ] Live: app hydrates under the CSP with no `unsafe-eval`; theme pre-paint
      and `[LC]`/env title prefix still work from `/tt-boot.js`.
- [ ] `npm run verify:vercel-output` rejects app `script-src` policies that add
      `unsafe-inline`/`unsafe-eval`, an inline executable shell script, or a
      missing `/tt-boot.js` or `/tt-preview-freshness.js`. On a
      built/Vercel preview, append an inline script
      element that sets a harmless test variable — CSP blocks it and the
      variable remains unset.
- [ ] Commander search/navigation, registered magic-word actions, and data-only
      assignments (`path = 42`, JSON objects/arrays, quoted/plain strings)
      work under the strict policy. Program text is stored as text and never
      executes; never restore global `unsafe-eval` for programmable commands.
- [ ] A `/docs/design-bundles/<slug>/index.html` prototype still renders: its
      repo-controlled generated runtime gets the path-scoped `unsafe-eval` +
      unpkg compatibility policy, while `/`, `/authorize`, and ordinary app
      routes keep the strict policy without `unsafe-eval`.

## MongoDB data endpoint (`/mongodb-status`, `remix/app/components/MongoDB/MongoEndpointConfig.tsx`)

- [ ] Logged OUT: paste a reachable `mongodb://` URL → "Use for this session"
      flips the page to the Custom endpoint badge, the footer indicator reads
      "MongoDB (custom)", and the feed/search read from that DB. "Use" on the
      Thingtime row returns everything to default.
- [ ] An unreachable URL is rejected at activation (422 toast, e.g.
      `MongoServerSelectionError (ECONNREFUSED)`) and the previous endpoint
      stays active — a bad URL must never brick the session's data calls.
- [ ] A non-mongodb scheme (`http://…`), whitespace, or a >2048-char URL is
      rejected with a clear validation message.
- [ ] Logged IN: "Save to my endpoints" persists the endpoint (survives
      logout/login and other browsers); the raw URL/credentials NEVER appear
      in any API response, page, or error — only host + db name.
- [ ] While a custom endpoint is active: login/logout, profile, themes,
      account switcher and saved-endpoint management still work (identity is
      home-pinned); posts created land in the CUSTOM db; admin routes
      (migrations especially) still operate on the home DB.
- [ ] Removing the saved endpoint the session currently uses also clears the
      override (page falls back to Thingtime default without a reload).
- [ ] The `tt_mongo` cookie is httpOnly + session-scoped: closing the browser
      drops the override; document.cookie can't read it.
- [ ] Secret inputs: the connection URL and every "Individual fields" input
      (user/password/host/port/database) render as type=password, hidden by
      default, each with its own 👁 show/hide toggle that reveals ONLY that
      field (autoComplete=new-password keeps password managers out).
      Placeholders stay readable — values never render on a shared screen
      until deliberately revealed.
- [ ] Fields mode composes the URL live through the same activate/save
      buttons: user/password/database URI-encode (e.g. "p@ss:word" →
      p%40ss%3Aword), mongodb+srv:// disables + clears the port, switching
      modes round-trips (a pasted URL parses into the fields, the fields
      compose back byte-identical), and all inputs clear after a successful
      activate/save.
- [ ] No secret persistence: values live only in component state and the
      POST body — the tt-mongo-endpoint localCache entry (and all of
      localStorage) carries only host/db summaries, never a mongodb:// URL,
      credentials, or field values.
- [ ] LOCAL DEV footer parity: with an override active, the footer indicator
      reads "MongoDB (custom)" on the local stack too. Regression class: the
      vite /api proxy's changeOrigin hid the web origin from nitro, so
      resolveStatusTarget classified "Current Tab" as REMOTE and health routes
      re-fetched themselves WITHOUT cookies (session state invisible). The
      proxy must forward x-forwarded-host/-proto (vite.config.ts) — verify
      /api/v1/health/mongodb?targetOrigin=<web origin> returns custom:true
      with the cookie, while a real remote target (e.g. thingtime.com) still
      server-side fetches.

## Docs search (`remix/app/routes/docs/DocsSearch.tsx`, `docsSearchIndex.ts`)

- [ ] Searching "acl" in the /docs drawer ranks the Thing schema (its `acl`
      field section) first; results highlight the matched terms and show an
      area badge + mono meta path; the nav list hides while a query is
      active and returns on clear (× button or Escape).
- [ ] Anchored results deep-link AND scroll on client-side navigation:
      "scopes" → Enter lands on /docs/embed#permissions-scopes with the
      heading at the sticky-header offset, not the page top (DocsLayout's
      scroll-to-top must skip hash navigations); schema results scroll to
      their /docs/schemas#schema-<id> card.
- [ ] ArrowUp/Down move the active row, Enter opens it (query-param entries
      like design mockups/components select the exact entry), and on mobile
      tapping a result closes the drawer.
- [ ] The query lives in the URL (?q=) with replace-style updates: typing
      never stacks history entries, refresh restores the search, /docs?q=acl
      deep-links it, result clicks carry ?q= along (so the landed URL is
      shareable with its search context), and × strips it.
- [ ] Typing is instant and never drops keys: the input is locally
      controlled and the URL syncs on a ~200ms debounce — fast typing on
      /docs/api (the heaviest page) must not lag, and the ?q= write lands
      once after the pause (the static drawer lists are memoized so
      keystrokes don't re-render the 78-endpoint menu).
- [ ] The desktop drawer never shows an internal scrollbar: content renders
      full height, sticks under the top nav only while it fits the viewport,
      and taller content (search results, expanded endpoint lists) flows with
      the page scroll — the bottom of the menu stays reachable.

## Shared app-data (`/api/v1/app-data/shared`, `api/utils/apps/appData.ts`)

- [ ] POST /api/v1/app-data with `visibility: 'app'` on a token WITHOUT the
      `app-data.shared` scope returns 403 and writes nothing; with the scope
      the entry's acl becomes `["tt:user", "tt:app/<clientId>"]`.
- [ ] A plain `{ key, value }` rewrite of an existing shared entry keeps it
      shared (audience only changes when the write names one); `visibility:
'private'` flips the acl back to `["tt:user"]`.
- [ ] GET /api/v1/app-data/shared returns other users' `visibility: 'app'`
      entries for the SAME app only — never private entries, never another
      app's entries — newest first, and `key=post:*` prefix-filters.
- [ ] Author objects honour each AUTHOR's own grant: displayName/avatarUrl
      appear only when that author granted the profile field.
- [ ] Revoking a user's grant (disconnect in settings) removes their entries
      from the shared feed on the next read while `GET /api/v1/app-data`
      still shows the entries to the owner.
- [ ] The consent screen lists "Shared app storage" as its own line, and a
      grant of plain `app-data` does NOT cover `app-data.shared` (exact
      consent — no ancestor coverage).
- [ ] GET /api/docs returns the whole API reference as text/markdown, and
      /api/docs-docs + every `<endpoint>-docs` route (including
      /api/v1/app-data/shared-docs) return their JSON doc payloads.
- [ ] App-token things CRUD stays inside the namespace: POST/PUT/PATCH/DELETE
      /api/v1/things (and /things/search, /things/update, /things/delete)
      with an app token only ever touch docs carrying the app's root `appId`
      stamp; reads, updates, and deletes aimed at a first-party thing's id
      (or another app's doc) all 404.
- [ ] App writes are acl-clamped: an acl beyond `tt:user` / `tt:app/<own
clientId>` (tt:all, other apps, other users, exclusions) 400s; an
      insert that omits visibility/acl lands PRIVATE (never the generic
      route's public default); `save`/`share` thingtimes 403 as first-party
      surfaces; protected kinds stay refused.
- [ ] Byte allowances replace key counts: keys keep writing past 200 until
      either the effective (user, app) allowance (50 MiB app default, or its
      custom sub-tier) or the app's aggregate plan (5 GiB Free by default) is
      spent. The corresponding over-limit
      write 507s and writes nothing; concurrent users never overshoot either
      guarded counter. GET /api/v1/app-data/usage returns userStorage and
      appStorage with exact used/allowance/remaining arithmetic while keeping
      usedBytes/budgetBytes as user-ledger aliases. A write raises both by its
      serialized size, an update charges only the delta, and a delete refunds
      both.
- [ ] App allowance ownership + migration: POST /api/v1/apps stores the Free
      tier, storageAllowanceBytes=5 GiB, storageUsedBytes=0, and the 50 MiB
      default user cap; /apps/update cannot change them. Tier + runtime
      aggregate allowance live on that same app Thing. A legacy app fails
      writes closed until backfill-app-storage-allowances reconciles
      per-user sums and initializes aggregate last; two migration runners
      cannot overwrite a now-live aggregate.
- [ ] Canonical account storage: create, grow, shrink, and delete first-party
      Things, comments/reactions, themes, algorithms, and registered app data.
      Each mutation changes the protected subscription ledger by exactly the
      UTF-8 byte delta of `JSON.stringify({ crystal, extended, tags })` in the
      same transaction. App data changes the account, whole-app, and app-user
      counters by the same delta while appearing only once in the account
      total. Stale/malformed stamps and ledgers fail growth closed; deletes
      fence for repair instead of guessing. Settings/admin/app surfaces show
      the same canonical value and exact bytes, with `reconciling` or
      `unavailable` never rendered as zero. Rerun the interrupted global
      migration and confirm it converges without double charging.
- [ ] Registered app lifecycle stays on its dedicated surface: generic
      /api/v1/things POST/PUT/PATCH/DELETE cannot create, replace, edit, or
      remove an `app` control Thing. /api/v1/apps/delete atomically removes
      exactly that control row and revokes all live app sessions; retrying an
      already-completed delete succeeds, while users' namespace data and
      protected app-storage counters remain browseable/reconcilable.
- [ ] Run `node scripts/verify-app-storage.mjs <local base URL>` against a
      disposable local database: all 30 app-manager + registered-ledger checks
      pass for two users, including owner plan/default/single/bulk/reset flows,
      authorization, same-key CAS races, and first-party owner updates/deletes.
      The script refuses non-local URLs so it cannot seed verification accounts
      into production by accident.
- [ ] KV listing grammar: GET /api/v1/app-data with key=post:\* or prefix=
      filters, limit=/cursor= page, and nextCursor walks the whole set; KV
      entries also appear via GET /api/v1/things?thingtime=app-data with the
      same token (one namespace).
- [ ] Cross-user comment/reaction via the inherit chain: with
      app-data.shared, user B's app token can comment/react on user A's
      app-audience doc; the child is auto-stamped into the namespace and its
      visibility resolves through tt:inherit to the shared ancestor; without
      the scope (or after A revokes) the target 404s.
- [ ] Revoking the author's grant removes their shared entries from EVERY
      app read on the next request — the KV shared feed and the app-token
      things reads alike — while the docs stay owned and browsable
      first-party.
- [ ] Session browse: GET /api/v1/apps/data-summary lists the namespace
      (appName null after the app is deleted, data still counted);
      GET /api/v1/things?appId=<clientId> narrows the own-things list to one
      namespace; POST /api/v1/apps/data/delete-all wipes the namespace +
      cascaded children and zeroes usage (works with no live grant);
      GET /api/v1/apps/data/shared?appId= mirrors the app's own view
      (sharedRead reflects the grant) and 403s with the plain no-live-grant
      explanation after disconnect.

## Sandbox tokens (`/api/v1/oauth/sandbox`, `api/utils/apps/sandbox.ts`)

- [ ] POST /api/v1/oauth/sandbox (no auth, any clientId) returns a Bearer
      token that works against /app-data set/get/list/delete, the shared
      pool, and /oauth/userinfo — resolving to the synthetic `sandbox-you`
      user, never a real account.
- [ ] Sandbox app-data docs carry `sandboxExpiresAt` (TTL-reaped) and are
      namespaced per token: a second sandbox token sees NONE of the first's
      entries (private or shared).
- [ ] A sandbox token can never act as an account credential:
      /api/v1/auth/me (and any cookie/session path) rejects it.
- [ ] GET /api/v1/apps/public?sandbox=1 returns a mock app (flagged
      `sandbox: true`) for an unregistered clientId instead of 404; without
      sandbox=1 the 404/403 behaviour is unchanged.
- [ ] The consent popup's sandbox approve hands back a REAL minted token
      (falls back to the inert `tt-sandbox-token` only if the mint call
      fails), and scope gating on the handoff user object still matches the
      selection.
- [ ] Feed-pollution fence: a sandbox token minted with a REAL app's
      clientId can write shared entries, but that real app's
      /app-data/shared feed never scans them (`sandboxExpiresAt` excluded)
      — real pages stay full-size even with fresh sandbox junk on top.
- [ ] Sandbox storage budget: writes 507 once the sandbox namespace's 5 MiB
      byte budget is spent (no key-count cap remains); deleting entries
      refunds bytes and unblocks; real grants get the 50 MiB budget.
- [ ] Explicit sandbox KV/things deletes refund only the ephemeral sandbox
      ledger. Even when a sandbox uses a real clientId, its delete never
      decrements that registered app's standing aggregate or a real user's
      ledger.
- [ ] Global sandbox byte brake: the `sandbox.storage.global` rule (limit is
      MEGABYTES per window, default 512MB/hour, fail-closed) burns on every
      sandbox write app-wide and 507s all sandbox writes once spent; a
      write refused by the per-namespace budget refunds its global charge;
      an unavailable ledger 503s instead of waving writes through.
- [ ] Sandbox tokens exercise the full things surface identically (CRUD,
      search, react, comment); every doc written through one carries
      `sandboxExpiresAt` (+ `sandboxSpace` in a space) whatever its kind,
      real app-token reads never see sandbox docs, and the TTL reap removes
      them with the token.
- [ ] Sandbox spaces: tokens minted with the same `space` see each other's
      visibility-'app' entries in /app-data/shared, each authored by its own
      `sandbox-<username>` pretend user; PRIVATE entries stay per-token even
      in a shared space; a different space (or no space) sees nothing; real
      feeds still exclude all sandbox docs.
- [ ] Space validation: space shorter than 8 chars 400s; usernames are
      always 'sandbox-' prefixed so pooled feeds can't impersonate real
      accounts.

## Token minter — personal access tokens (`remix/app/components/Settings/TokenMinter.tsx`, `api/utils/auth/patTokens.ts`)

- [ ] Settings → Token minter (auth only): mint with default "Full things
      access" — the returned token appears ONCE in the reveal card (token +
      curl example + copy buttons); after reload the reveal is gone and the
      token is unrecoverable, but the row lists in "Your tokens" (painted
      instantly from the `tt-pat-tokens-<userId>` local cache, server
      reconciles behind).
- [ ] Permissions selector: with Full things access on, unticking one leaf
      (e.g. Delete) converts the selection to "every leaf except that one"
      and the hint lists exactly the granted scopes; minting with zero
      scopes is blocked with a toast.
- [ ] Expiry dials stay in sync: preset chips (1h…1y, Never ∞), the
      log-scale slider (1ms → 10y, far right = never), and the value+unit
      inputs all drive the same expiresInMs; the human date preview updates.
- [ ] Uses dials: Unlimited / 1 / 10 / 1000 / custom; a use-limited token
      consumes exactly one use per authenticated call — the (maxUses+1)-th
      call 401s "no uses remaining", and a 403 (missing scope) consumes
      NOTHING. Two racing final calls can never both spend the last use
      (atomic usesRemaining > 0 decrement).
- [ ] A PAT works ONLY where wired: things CRUD/search/feed/user/save/
      comment/react/share by scope (PUT upsert needs create+update), plus
      free introspection at /api/v1/tokens/self. It must 401 on
      /api/v1/tokens (list/mint), /tokens/revoke, /auth/me, themes,
      algorithms, oauth — and be rejected when smuggled via the auth
      COOKIE (Bearer-only).
- [ ] Sub-second expiry is real: a 1500ms token works immediately and 401s
      after 2s (session expiresAt is the authoritative ms check; the JWT
      exp is ceiled to seconds).
- [ ] Revoke (session-only) kills the token immediately, is idempotent,
      flips the row optimistically (reverts on failure), and gives a
      never-expiring token a reap date so the TTL index eventually clears
      it. Expired tokens vanish from the list once Mongo's TTL sweep runs.
- [ ] Permissions selector "Select all ✅ / Unselect all 🧹" buttons: all →
      the single Full-access chip state; none → zero chips + mint blocked.
- [ ] Sandbox ("Only its own things 🧸", onlyCreatedThings) — the tt:token
      grant system: every PAT-created thing carries the creator's
      tt:token/<id> entry in tokenAcl; a sandboxed token CAN patch/PUT-
      replace/delete/comment/react/save/share things carrying its entry and
      gets 403 "sandboxed … tt:token grant" on everything else (the 403 is a
      post-auth target check, so it DOES consume a use — only missing-scope
      403s are free) — including reaction/save REMOVAL on ungranted things
      and re-sharing a token-created share of a foreign root. Delete stays
      one atomic filter op on success (tokenAcl OR legacy createdByTokenId)
      and returns the sandbox 403, not a phantom 404, when the thing exists
      but carries no grant.
- [ ] Grant layering: owner PATCHes a thing's tokenAcl to [A, B] → BOTH
      sandboxed tokens mutate it; removing A's entry cuts A off immediately
      while B keeps working; owner can CREATE a thing pre-granted to a
      token that never touched it; a sandboxed token can re-grant (add
      peers to) things it holds a grant on, and can lock itself out by
      dropping its own entry (session always recovers it). tokenAcl
      replaces WHOLE (null clears), max 32 entries, entries must match
      tt:token/<id> (400 otherwise), and a tokenAcl replacement also clears
      the legacy createdByTokenId stamp so removed grants can't resurrect
      through the back-compat read.
- [ ] tokenAcl is owner-only in projections: the owner (and their tokens)
      see it on GET /things?id=; anonymous viewers and other users never
      receive the field. Legacy round-2 docs (createdByTokenId, no
      tokenAcl) still honor their creator via the read shim.
- [ ] Non-sandboxed tokens and full sessions ignore tokenAcl entirely; the
      settings list row shows "🧸 its own things only" + a "Grant 🆔"
      copy button (copies tt:token/<id>).
- [ ] PAT × app-token coexistence on the shared things routes (one resolver,
      three credential kinds): a PAT ignores Origin (no app binding), the
      OPTIONS preflight for app SDKs still serves with Authorization allowed,
      a PAT with things.read can browse `GET /things?appId=` (first-party
      read), a PAT 401s on the app-token-only app-data surface, an app token
      401s on /api/v1/tokens, and the oversized-payload 413 fires BEFORE
      actor resolution so it never consumes a PAT use. One command re-checks
      all of this: `node scripts/verify-pat-tokens.mjs <nitro base url>`
      (companion to `scripts/verify-app-namespaces.mjs`).

## Admin dashboard, subscription tiers & ownership links (`/admin`, `api/utils/subscriptions/`, `api/utils/accounts/accountLinks.ts`)

- [ ] `/admin` → Moderation lists flags (unreviewed first) with status badges;
      `View` opens the raw media (blocked media opens for admins only);
      `Clear` / `NSFW` / `Block` override the verdict with a Lopu toast and
      stamp reviewedBy; exercise all three overrides on deterministic clear,
      nsfw, and blocked uploads. `Run analysis sweep` reports
      analyzed/flagged/skipped counts and drains pending attachments plus
      verdicts whose flag write was interrupted.
      Dev bootstrap: register a throwaway user via `POST /api/v1/auth/register`, then
      restart the dev stack with `ADMIN_USERNAMES=<that username>` (registering a
      name already on the allowlist is refused, so register FIRST). One command
      re-checks the whole management plane end-to-end:
      `TT_VERIFY_ADMIN_USER=<user> TT_VERIFY_ADMIN_PASS=<pass> node scripts/verify-admin-subscriptions.mjs <nitro base url>`.
- [ ] Moderation review page: each queue row title and its **Review** button
      open `/admin/moderation/<thingId>`, and **Thing page** opens the
      canonical page (`/media/<id>` for media, `/post/<id>` for text). Use
      `THINGTIME_MODERATION_PROVIDER=test` with `tt-test-tos-*.png` /
      `tt-test-nsfw-*.png` uploads on a public post in a folder, plus a
      comment from a second account. The page shows the Thing with its flag
      verdict. **Where it's used** lists post → folder. **Related Things**
      lists the post's other media and comments, with audiences resolved
      through `tt:inherit` (for example "Public (from the Thing it's attached
      to)"). Only flagged relatives show **Review its flag**, and it navigates
      in-app. Clear / NSFW / Block update the verdict with a Lopu toast.
      Flagged media on another user's *private* post shows the "preview
      didn't load" note, not a broken image. After its post is deleted, the
      page shows "no longer exists" with no Thing page link. Non-admins get
      403 from `?subject=`, unflagged ids 404, malformed ids 400. Check
      375 px and desktop to the bottom of the page. In Builder mode, **Edit
      layout** selects nested blocks (the title opens as an h2) without
      crashing. `/admin/apps/<anything>` falls back to `/admin/apps`.

- [ ] `/admin` renders the 🔐 gate card for anonymous/non-admin visitors and
      the dashboard (Users / Apps / Tiers / CI Control / System tabs) for admins; the drawer's
      Account section shows the 🛠️ Admin item only for admins.
- [ ] Users tab: free-text query searches every safe projected field; typed
      filters cover created-day ranges, tier id/name/version, booleans, quotas,
      storage, and every count; multiple filters combine with AND and sorting
      is deterministic. Each row shows created time, tier badge (+ `custom`
      badge when overrides exist), storage used/allowance, app-namespace bytes,
      and app/PAT/connected counts. With more than 400 mixed Things/legacy
      users, confirm the UI drains every 200-row cursor page without gaps or
      duplicates and a field/tier match found only on page 3 is still returned.
      Confirm numeric `is any of` / `is none of` filters accept comma-separated
      values. Exact-email matches and all backing stores stay globally newest
      first across page boundaries.
      If a continuation request fails, the last complete snapshot stays visible;
      a cold failure shows an error with an in-place Retry action instead of an
      authoritative empty table.
- [ ] Apps tab query covers identity, origins, created/suspended time, status,
      owners/managers, users, storage, and every subscription field. A no-match
      query keeps the controls visible; Clear filters restores the rows; tier
      or link changes refresh rows without clearing the active query. Seed more
      than 200 apps and confirm a manager/tier match beyond page 1 is queryable.
- [ ] Tiers tab query covers every descriptor field: lifecycle/version,
      identity text, display price amounts, computed/custom discounts,
      Editor.js inclusion text, quotas, and all timestamps. Filtered cards stay
      in Live / Draft / Archived groups with correct per-group empty states.
- [ ] System has independent queries for rate-limit rules and current admins.
      Filtering rate limits never discards hidden unsaved edits, and the
      separate Promote a user lookup keeps its existing username/email flow.
- [ ] Subscription editor: assigning a live tier's exact `tierVersionId` +
      per-field override (number in MB for byte fields, or Unlimited) persists
      and the row updates on save; Reset to default pins the current live
      default revision. If the current revision was archived, its card remains
      visible as current/non-selectable and note/override-only edits preserve
      that exact historical revision.
- [ ] Tiers tab lifecycle: create a new draft, edit its name/tagline/banner,
      currency, all four renewal prices, quota defaults, and Editor.js
      inclusions; reload and confirm every field persists. The draft appears
      only in Draft / not live and never in public `GET /api/v1/tiers`.
- [ ] Pricing discounts: each daily→weekly/monthly/yearly,
      weekly→monthly/yearly, and monthly→yearly percentage is computed from
      annualized prices. Enter a custom saved percentage, confirm it overrides
      just that comparison, then clear it and confirm the computed value
      returns. Check a zero-decimal currency (JPY) and a three-decimal currency
      (KWD) render their minor-unit prices correctly.
- [ ] Publish requires confirmation, makes the immutable revision live/public,
      and hides the mutable editor. Create a new draft version, publish it, and
      confirm the former live revision moves to Archived while an existing
      user's pinned `tierVersionId`, title, and quota snapshot stay unchanged.
- [ ] Archive requires confirmation and never deletes history. The default
      Free revision cannot be archived without publishing its replacement;
      draft and archived revisions are rejected for new assignments. A tier
      already holding a draft disables duplicate draft creation.
- [ ] Tier cards render the optional banner (with graceful broken-image
      fallback), tagline, four prices, savings, quotas, and rich inclusions.
      Desktop and 375px layouts have no clipping/overlap; open each lifecycle
      confirmation and the Editor.js content editor while testing.
- [ ] Tier quotas actually enforce: with `maxApps: 1` override the second
      `POST /api/v1/apps` is refused 400; a `null` override (or payg) lifts
      the cap. App subjects accept only `appStorageBytes`; tier/override and the
      runtime aggregate move atomically on the app Thing, `null` meters without
      blocking, and administrator-custom app plans lock owner tier changes.
- [ ] `subscription-tier`, `subscription`, and `account-link` kinds are
      PROTECTED: generic `POST /api/v1/things` refuses them, and generic
      creation also rejects the deterministic `subscription-*` shareId
      namespace (published tiers, self-assigned plans, or links would be
      privilege escalation).
- [ ] Apps tab: every app across all users with owner, co-managers, live-grant
      user count, storage rollup, and status. Suspend uses an inline
      Confirm/Cancel, flips the row to SUSPENDED + Restore, and: existing app
      tokens die immediately (401), the consent screen and /oauth/authorize
      refuse 403, restore allows re-authorization but does NOT resurrect swept
      sessions.
- [ ] Ownership links (many-to-many both ways): admin assigns an account link
      → target appears under the owner's "Owned accounts" in the switcher
      (`GET /api/v1/auth/accounts/owned`), "Sign in →" assumes it without
      credentials (fresh per-browser session folded into the roster; other
      browsers/owners are never signed out), non-linked users get 403. App
      links put the app in the co-manager's `/apps` list and update/delete
      accept them; removing the link removes access (404).
- [ ] Mobile (375px): the admin tables scroll inside their own container —
      the page body itself never scrolls horizontally; modals fit with no
      clipped controls.

## Admin CI control plane (`/admin` → CI Control, `api/utils/ciControl/`)

- [ ] With a prior snapshot cached, CI Control paints the last-known feature
      rows on first render without a spinner, then reconciles in the background.
      A failed refresh preserves those rows, says they are cached, and retries.
- [ ] Anonymous and non-admin callers receive the standard admin denial from
      all three `/api/v1/admin/ci*` endpoints. The dashboard never renders for
      them and the webhook routes do not accept a browser session as authority.
- [ ] Send the same signed GitHub delivery twice: the entity projection is
      current and exactly one relational `ci-event` exists for that delivery
      and parent. A payload with one changed byte, a missing delivery header,
      another repository, or a bad HMAC is rejected without writes.
- [ ] Send Vercel deployment created → ready and retry each exact body. One
      current deployment and preview projection advance to ready; exact retries
      do not duplicate history. Invalid HMAC and payloads over 2 MiB fail.
- [ ] GitHub reconciliation groups promotion PRs with their source feature,
      paginates beyond 100 branches/open PRs, refreshes runs/deployments,
      preserves existing event history, and never exposes the App private key
      or installation token.
- [ ] Dispatch every allowlisted workflow and confirm the audit row moves
      requested → accepted (or failed) with a relational event. Arbitrary
      workflow names, non-allowlisted inputs, and feature-branch entry refs
      cannot reach GitHub. Rebase/release require the UI confirmation gate.
- [ ] Save each supported automation with GitHub Actions, then Vercel Sandbox,
      and verify the cached dashboard updates optimistically and rolls back with
      authored copy on failure. Web CI and Electron release visibly remain
      GitHub-only rather than accepting an unsupported provider.
- [ ] Remove each Vercel-provider prerequisite in turn (GitHub App id,
      installation id, private key, router secret, and Vercel runtime identity).
      The Admin badge says setup is needed, names the missing server setting,
      disables the Vercel option, and a direct policy POST returns the authored
      409 without changing the prior policy. Vercel is shown ready only when all
      prerequisites are present.
- [ ] Send a fresh, correctly HMAC-signed provider request and verify a GitHub
      policy returns `execute: true`; a Vercel policy creates exactly one
      idempotent dispatch for duplicate delivery keys. Reject stale timestamps,
      changed bodies, unknown workflows/inputs, and bad signatures without
      starting a Workflow or writing a claim.
- [ ] With Vercel selected, confirm the native GitHub trigger performs only its
      provider-router job, a durable Vercel Workflow creates one uniquely
      labelled ephemeral Sandbox runner, and the exact protected workflow
      re-enters on that runner. Confirm completion/failure is projected and the
      Sandbox plus GitHub runner registration are deleted afterward.
- [ ] On Vercel's universal image, bootstrap must run GitHub's version-matched
      `bin/installdependencies.sh` non-interactively and provide `/dev/fd` from
      `/proc/self/fd` before registration. Make each command fail in turn and
      verify the provisional exact runner/Sandbox is still cleaned even though
      `createRunner()` never returns its handle to the outer Workflow.
- [ ] Remove or invalidate each router dependency in turn (router secret, App,
      Workflow/Sandbox auth) and verify automatic triggers fail over to
      GitHub-hosted compute with a visible event instead of silently stopping.
- [ ] Before the first Reconcile, the configured-but-empty dashboard explains
      that no provider events have been imported. Run Reconcile once and verify
      existing branches, open PRs, runs, deployments, and previews populate;
      subsequent GitHub/Vercel deliveries advance the same records and history.
- [ ] Desktop: search/filter feature rows, select a PR, open its GitHub and
      preview links, inspect topology, Actions runs, and the full status
      timeline. Scroll the page top-to-bottom and the sticky detail panel to its
      bottom without clipping, overlap, or horizontal page overflow.
- [ ] Mobile (375px): search/filter rows, open the bottom detail drawer, scroll
      every section, open the dispatch modal and confirmation state, then close
      both. The drawer is flush left/right/bottom, has no clipped controls, and
      the page never scrolls horizontally.
- [ ] Run `node scripts/workflow-caller-contract.mjs` manually or inspect its
      protected advisory comment: every product-branch workflow has exactly
      one reusable call pinned to `@github-actions`, no runner/steps/shell
      behavior, and no product-branch Actions scripts. A mismatch warns but
      does not join the required unit-test aggregate.

PR #220 live acceptance recorded on 2026-08-10:

- [x] A human exact-PR trigger handed off to Vercel, registered one unique
      runner, re-entered as `thingtime-ci-control[bot]`, ran the protected
      detector successfully, and deleted the exact runner and Sandbox.
- [x] A setup failure after the original trigger exited dispatched the same
      protected workflow back to GitHub-hosted compute through the App.
- [x] First authenticated Reconcile populated the CI dashboard; GitHub App,
      webhook, provider-router, and Vercel readiness were visible together.
- [x] Desktop and 375 px mobile acceptance covered provider persistence,
      dispatch confirmation/cancel, PR #220 detail panel/drawer, full-page
      scrolling, and zero horizontal overflow.
- [x] `node scripts/workflow-caller-contract.mjs`, focused CI-control tests,
      targeted lint, build/output verification, and Graphify integrity checks
      passed for the published branch.

## App-owner storage manager (`/apps/manage`, `api/utils/apps/appStorageManagement.ts`)

- [ ] Logged-out visitors get the sign-in card. An owner sees every registered
      app; an administrator-linked co-manager sees the linked app; ordinary app
      users and removed co-managers get the same 404-shaped denial as an unknown
      app and cannot inspect aggregate usage or the user roster.
- [ ] Selecting any current live card sends its stable tier id plus exact
      `tierVersionId`, updates the whole-app allowance while preserving exact
      usage, and rejects a downgrade below current usage atomically. The
      bootstrapped Free → Plus → Pro → PAYG path yields 5/25/100 GiB/null. An
      administrator-custom plan shows `custom` and disables self-service tier
      buttons until the admin resets it; an archived current revision remains
      visible but cannot be newly selected.
- [ ] Default cap starts at 50 MiB, accepts 0 and finite MiB values no larger
      than the current aggregate, and is re-checked atomically against a racing
      plan change. Existing users without overrides immediately inherit it.
- [ ] Select one user or many (up to all 200 shown) and apply a custom cap;
      each protected `app-storage` ledger records its own override, `Use app
default` unsets it, and runtime usage reports the effective cap. A custom
      value above the aggregate is refused; a later aggregate downgrade clamps
      enforcement even if a historical override was larger.
- [ ] The roster includes users with current or past grants/ledgers, but a
      username appears only while a live unexpired grant covers
      `profile.username`. App-user IDs/usernames are never written to the
      browser localStorage cache, and a failed manager re-authorization clears
      the cached storage view.
- [ ] Desktop and 375px mobile: switch apps; inspect banner/price/savings/rich
      inclusions on tier cards; choose a plan; edit the default;
      search, select-all, single-select, bulk apply/reset; horizontally scroll
      the user table; and scroll the full page top-to-bottom. No page-level
      horizontal overflow, clipping, sticky overlap, or console errors.

## Rate limiting & index-ensure reliability (`api/utils/rateLimit/enforce.ts`, `api/utils/mongodb/collections.ts`)

- [ ] Healthy path: burst a rate-limited endpoint past its limit (e.g.
      `things.search`, 120/min → 121 requests) → 429 with `Retry-After`,
      and NO `[rate-limit]`/`[mongodb]` error lines in the logs.
- [ ] Public sign-up is throttled: burst POST /api/v1/auth/register past
      `auth.register` (default 10 per 15 min per IP) → 429 with `Retry-After`;
      earlier attempts in the window still work (validation 400s/409s count
      against the window too). Blocked attempts return before the awaited
      `ensureIndexes` bootstrap, so hammering register can't re-run the index
      battery while the DB is broken.
- [ ] Index-ensure failure is AUDIBLE, never silent: break the index battery
      (drop `things_v2`'s `ownerId_1_crystal.appId_1_crystal.key_1` unique
      index, insert two docs sharing `(ownerId, crystal.appId, crystal.key)`),
      start a FRESH API process → the boot-time warmup run logs one
      line beginning `[mongodb] ensureIndexes failed building things.<index>`
      and saying the next bootstrap call will retry. The cold-start PR moved
      the battery off the request path, so ordinary API traffic neither retries
      it nor logs; only the awaited bootstrap callers (`registerUser`, admin
      migrations) can trigger another attempt.
- [ ] In-flight work is shared, but failures are retryable immediately: while
      one ensureIndexes battery is running, concurrent bootstrap callers await
      that same promise; after it fails, the next explicit bootstrap caller
      starts one fresh attempt instead of inheriting a rejected promise for a
      fixed cooldown.
- [ ] Self-heals after cleanup: delete the duplicate docs, then hit an awaited
      ensureIndexes caller (register a user / run an admin migration) or restart
      the process → the unique index is rebuilt immediately (`getIndexes()`
      shows it) and no stale cooldown blocks the recovered database.
- [ ] Limiter outage is AUDIBLE, never silent: with the limiter's own DB ops
      failing (e.g. Mongo down/unreachable), a limited endpoint logs
      `[rate-limit] enforcement unavailable for <rule> — failing open` per
      request; ordinary actions fail open (the route then surfaces its own DB
      error), `failClosed` routes return the 429 unavailable shape. Regression
      class: a bare `catch {}` fail-open invisibly disabled ALL rate limiting
      (2026-07 perf audit).

## Password hasher (`/crypto` Password Hasher panel, `api/utils/crypto/passwordHasher.server.ts`)

- [ ] `/crypto` → Password Hasher: enter a username + password → the panel
      shows a VERIFIED badge, `bcrypt cost 10`, the `$2b$10$…` hash, and a
      mongosh snippet templated with that username. A supplied password is
      NEVER echoed back in the response; only a generated one is.
- [ ] "Generate a strong one" + a length (12–64) returns a password shown
      exactly once ("save it now") whose hash verifies against it — check
      independently with `bcrypt.compare` if in doubt.
- [ ] The hash is self-verified server-side before return (`verified: true`);
      a password under 6 chars still hashes but is flagged (register's
      minimum), because an existing account may predate any policy.
- [ ] END-TO-END (the point of the tool): register a throwaway user via the
      real API, hash a NEW password, run the returned snippet VERBATIM in
      mongosh, then log in — the new password works and the old one is
      rejected. The snippet must report `things: matched 1, modified 1`.
- [ ] Blob integrity: after the snippet runs, the user's `secure` BinData
      blob still holds email / accountKind / emailVerified / meta, and
      `secureVersion` incremented by 1 (matching the app's CAS write). A
      plain `$set: { passwordHash }` on a things-era user writes a field
      NOTHING reads — the snippet must unpack → edit → repack instead.
- [ ] Snippet handles both stores and a miss: an unknown username reports
      "No user named …" AND lists the usernames that do exist, instead of
      silently modifying 0 docs.
- [ ] Collection names in the snippet come from `physicalCollectionName()`
      (currently `things_v2` / `users_v2`) — never hardcoded, so a version
      bump can't hand out a snippet that edits a frozen generation.
- [ ] Rate limited per IP (`crypto.hashPassword`, 20/min): bcrypt is the CPU
      cost, so a burst past the limit 429s with the hashing message. The
      intent stays ANONYMOUS on purpose — being locked out is the reason to
      reach for it — and never reads or writes the database.

## Social graph — follows + friends (`api/utils/users/social.ts`, `/api/v1/users/{follow,friend,relationships,connections}`)

- [ ] Follow is ONE-WAY and instant: user B POSTs `/users/follow { username: A }`
      → `{ following: true, followerCount }`; A's profile shows the count and B
      sees "Following ✓" immediately (optimistic, reverts on failure). Repeat
      with `follow: true` is idempotent; `follow: false` (or toggle) unfollows.
- [ ] Friendship needs APPROVAL: B `intent: request` → `pending-outgoing`; A's
      own profile shows the "Friend requests 🤝" inbox with Accept/Decline; A
      accepts → both sides read `friendState: friends` and friend counts bump.
      Requesting someone who already requested YOU accepts instead of duping
      (one doc per pair — `crystal.friendKey`, unique index).
- [ ] Self-actions rejected: following or friending yourself 400s.
- [ ] `tt:userFriends` acl is REAL now: a friends-visibility post is readable
      by an accepted friend (permalink AND feed AND the owner's profile as
      seen by the friend), 404s for strangers/anonymous, and stops resolving
      the moment either side unfriends.
- [ ] Relationship reads are public: `/users/relationships?username=` returns
      counts logged out (`viewer: null`); logged in it adds following /
      followedBy / friendState, and `incomingRequests` on your own profile.
      `/users/connections` lists followers/following/friends publicly;
      `type=requests` is your-own-account-only (403 otherwise).
- [ ] Forged edges impossible: `follow`/`friend`/`notification` are PROTECTED
      kinds — generic `POST /api/v1/things` refuses them (a forged accepted
      `friend` doc would fake acl visibility).

## Notifications (`api/utils/notifications/notifications.ts`, `/api/v1/notifications*`, nav bell)

- [ ] Emission: new follower, friend request, friend accepted, comment on your
      post, reply to your comment, reaction (preview = the token), repost, and
      capped fan-out (≤200 newest connections) of new posts to followers
      (`post-from-followed`) and friends (`post-from-friend`). Own actions
      never notify yourself; a failed emit never fails the triggering action.
- [ ] Fan-out respects the post's audience: public posts notify followers +
      friends, friends-only posts notify friends only, private posts fan out
      to nobody.
- [ ] The bell 🔔 (auth only) shows the unread badge (seeded from localCache —
      no flash), reconciles on mount/focus/slow poll, opens a popover of the
      latest 20 (unread rows tinted, actor avatar + type emoji, preview,
      time-ago), zeroes the badge on open (mark-all-read), and click-through
      goes to `/post/<id>` or the actor's profile. Works within a 375px
      viewport with no overflow.
- [ ] Settings → Notifications: a per-type × per-channel matrix — Push and
      Email switches per row plus a master switch per channel (top row).
      Defaults ON except email for `post-from-followed`/`post-from-friend`
      (opt-in) — and `weekly-summary` is email-only (push cell shows —).
      Optimistic flip + revert on failure, per-user localCache seed
      (`tt-notif-prefs-v2-*`), merge-patch POST in the channel shape
      (`{ prefs: { push/email/masters } }`) with the flat legacy body still
      patching push; unknown keys 400. Disabling a push type hides even
      ALREADY-WRITTEN notifications of that type (read-time filtering) and
      single-recipient emits skip writing it; push master OFF empties the bell
      entirely. Master OFF dims + disables that channel's column. No overflow
      or column misalignment at 375px.
- [ ] Notification emails (SES `notification` stream): each single-recipient
      emit also emails the recipient when their email master + per-type switch
      are on AND their address is verified — check the `email_messages` outbox
      row (`templateKey notification.<type>`, `metadata.notificationType`,
      manage + unsubscribe links in both html and text). Fan-out post emails
      only reach explicit opt-ins. Throttle: >10 notification emails to one
      recipient within an hour are silently skipped (digest excluded). A
      failed/slow send never fails or delays the triggering action.
- [ ] One-click unsubscribe: the footer link
      (`/api/v1/notifications/email/unsubscribe?uid&token`) flips ONLY the
      email master off, renders the
      confirmation page (mobile viewport included), is idempotent, and rejects
      a tampered token with the 400 page. Bell/push switches are untouched;
      re-enabling from Settings works.
- [ ] Weekly summary digest: admin `GET …/weekly-summary?dryRun=1` previews
      counts without sending; a real run emails only opted-in verified users
      with ≥1 nonzero stat, records `notification.weekly_summary` outbox rows,
      and a second run within 6 days skips everyone (`alreadySent`). Anonymous
      and non-admin callers get 401/403 (CRON_SECRET bearer also accepted).
- [ ] Mobile nav overlap regression: the centered commander pill must NOT
      cover the bell / username (they sit above it via `.nav-right-section`
      z-index, and the pill reserves 148px on the right). Regression class:
      nav-right controls rendered under the absolutely-positioned commander
      host and were untappable on mobile (2026-08).

## Post views (`api/utils/things/views.ts`, `/api/v1/things/views`, `useViewTracking`)

- [ ] Public stats on every post payload: `viewCount` (unique viewer
      identities) + `viewStats { impressions, avgDwellMs }`; the card's action
      row shows 👁 + compact count with the full stats in the tooltip, for
      everyone (logged out included).
- [ ] Counting is honest: a card must be ≥50% visible for ≥1s to count; one
      event per post per pageview; batches flush every 10s and on page hide
      via sendBeacon. Dwell (time on screen), max visible ratio, and viewport
      position (0..1) ride along.
- [ ] Manipulation resistance (all server-side, client untrusted): one
      postViews doc per (postId, viewerKey) — replays bump impressions only,
      never uniques; owner self-views dropped entirely; anonymous identities
      dedup on salted sha256(ip|UA) with NO raw IP at rest; UA-less requests
      dropped; dwell clamped (≤120s/event); batch ≤50; unknown or
      not-viewable posts dropped (a view write only lands where a read would
      succeed); rate limited `things.views` per user-or-IP; headless
      (`navigator.webdriver`) browsers skip client-side too.
- [ ] Views are tracked on every post surface: feed, profiles (both wired via
      PostList) and the `/post/:id` permalink page.
- [ ] Activate a custom Mongo endpoint containing a public post whose shareId
      matches a home post: its card shows zero home view stats, view reports
      count zero, and create/comment/reaction/share activity emits no home bell
      notification or email. Resetting to home restores normal telemetry/emits.
- [ ] Who viewed (author only, `GET /api/v1/things/views`, `api.things-views`
      1.1.0): on your own post the 👁 count is a button ("see who viewed");
      it opens "Who viewed this 👀" with the totals, Recent / Most views sort,
      one row per signed-in viewer (name, @handle, last viewed, **N views**;
      the tooltip has first/last viewed and time on screen) and one
      "N anonymous viewers" total. Someone else's post keeps the plain
      tooltip; GET for it answers 404, logged out 401. Reopening paints the
      last list instantly with one inline spinner; a failed load shows one
      inline error + Retry and keeps the rows; Show more pages via the
      cursor. Check desktop and 375px mobile.
- [ ] Private views (Settings → Profile → Privacy, `#view-reporting`,
      `api.users-profile` 1.3.0): the dropdown defaults to **Off — show my
      name**. **Report anonymously**: your views still count but the author
      only sees the anonymous total, and your earlier views on their posts
      move into it (unique counts unchanged). **Don't report my views**: the
      client sends no view batches and the server stores nothing. Switching
      back to Off never re-names views made anonymously. The choice survives
      reload and shows in the section summary.
- [ ] Run `node scripts/post-viewers-acceptance.mjs --origin <disposable local
      API origin>` from `remix/` against an isolated stack (a disposable
      `mongod --replSet` on a scratch dbpath, then `npm --prefix remix run dev`
      with `JWT_SECRET` and `MONGODB_CONNECTION_STRING` pointing at it):
      13 real-API checks covering defaults, counting, privacy modes, history
      rewrite, paging and author-only access. Use `127.0.0.1` rather than
      `localhost` in the browser pane when other Thingtime stacks share the
      `localhost` cookie jar.

## Thingtime desktop mesh packaging (`electron/`, `MCP/`, `macos/ThingtimeNode/`)

- [ ] Idle Mac node cost: leave the installed app paired and unused for 5
      minutes. Vercel Observability for `devices/node/commands` shows short
      claims (no 20 s long-poll) about every 30 s, and the device still reads
      as online. Send a device command: it is claimed within about 30 s, and
      the node returns to long-polling while commands flow.
      `devices/node/observations` uploads at most once every 5 minutes.
- [ ] Run the lease-heartbeat failure regression on the release runner. Dispatch
      waits for cancellation from the failed renewal, and exactly one failed
      renewal produces exactly one `uncertain` / `command_outcome_uncertain`
      report even when dispatch returns success. A missed cancellation fails
      within the watchdog timeout instead of relying on a 35 ms scheduling race.
- [ ] Mac Lopu voice input: in the installed signed app, press the microphone,
      allow Speech Recognition and Microphone, and speak a synthetic test phrase.
      The live transcript fills the message field without Chromium's `network`
      error; explicit Send reaches the selected chat/model and stops the mic.
      Stop during a permission prompt,
      during capture, and immediately after an interim result: no late turn sends.
      Reload/close/switch account or chat: capture stops and no transcript crosses
      the boundary. Denied permissions show the relevant macOS settings category.
      Confirm browser speech and direct-provider voice remain available.


- [ ] Refresh Recovery and compare its published-release count with GitHub, including
      prereleases and older pages. Desktop and Recovery rows must arrive as one
      snapshot; a later-page rate limit keeps the previous complete list visible.
      Intel Macs must never select arm64-only archives.
- [ ] Publish desktop and Recovery assets in the same GitHub release, then select
      each row. Exactly one row must select, and its title and download filename
      must match that component even though the GitHub release ID is shared.
- [ ] Download the legacy build 4 ZIP: its missing code-signature resource seal
      must produce an actionable error, remove extraction staging, and preserve
      installed apps and caches. During valid ZIP extraction the window remains
      responsive and duplicate cache/install actions stay disabled.
- [ ] A release with the documented component withdrawal marker remains in the
      catalogue as UNAVAILABLE, explains that its archive is damaged, and cannot
      start a download. Its unmarked companion and newer releases remain usable.
- [ ] Run Recovery unsigned packaging with an absent cache root. It must build
      and verify the archive round-trip on a fresh machine, without requiring a
      previous local build. Corrupt an existing cached app and repeat the cache
      request: verification must reject it rather than reusing the stale entry.
- [ ] Replace a damaged installed app with a valid cached bundle. Preserve the
      damaged bundle separately, never add it to the verified cache, and report
      its backup path. An invalid replacement must leave the current app intact.
      A detached installer failure must reopen Recovery with a visible error;
      the automatic catalogue refresh must not erase that explanation.

- [ ] Build and open the signed `Thingtime Recovery.app`; it must remain running
      after launch without an `App.init()` nil-optional crash, and its recovery
      store must render before the first refresh completes.
- [ ] Recovery follows every GitHub Release `Link` page (no arbitrary history
      cap) so older rollback bundles remain discoverable; a repeated next-page
      URL fails closed instead of spinning or presenting a partial catalog.
- [ ] Before publishing, production packaging must extract every desktop and
      Recovery ZIP into a clean staging directory and run the same full
      signed-app, Gatekeeper, and notarization checks used for the unpacked
      artifact. A malformed ZIP must block release creation rather than
      becoming a broken recovery option.
- [ ] With all six Developer ID/notarization secrets absent, run the
      owner-approved PR worker and confirm it produces only a SemVer suffix of
      `.unsigned`, `UNSIGNED` desktop and Recovery asset names, and release
      notes that direct people to **Privacy & Security → Open Anyway**. With a
      partial secret set, it must stop before publishing. In Thingtime Recovery,
      verify the UNSIGNED badge, explicit cache acknowledgement, cache entry,
      launch, and atomic install path; it must never appear as a verified
      update. With all six secrets present, repeat the strict signed/notarized
      ZIP round-trip instead.
- [ ] From an ad-hoc unsigned Recovery app, launch and atomically install an
      explicitly acknowledged `isUnsigned: true` cached desktop bundle. The
      detached helper must derive the unsigned lane from that cache manifest,
      re-check the ad-hoc bundle before each use, and preserve the prior bundle
      on failure. Remove that manifest marker and confirm it fails closed as a
      signed release rather than silently downgrading verification.
- [ ] Run the Swift tests and release-build both `ThingtimeNode` products; run
      MCP typecheck, tests, and `build:desktop`; then run the Electron tests.
      Cancellation/timeout cases must terminate the connector child and mark
      ambiguous in-flight work for review, while queue scheduling still lets
      steer and interrupt overtake a blocked queued send. Keep a real connector
      pipe active beyond two minutes: incremental `AsyncBytes` reads must
      deliver output before EOF, and a stale reader generation must never clear
      or terminate its replacement process.
- [ ] Build with the repository's exact Corepack pnpm version. Confirm the
      package-manager preflight and electron-builder's nested dependency
      collector both resolve that same version even when a different global
      pnpm is first on the inherited `PATH`; the temporary shim is removed on
      success and failure.
- [ ] Build the local app with a stable Apple Development identity, then run
      strict deep `codesign` and the repository verifier against the unpacked
      bundle. Install only that verified bundle with `install:local`, rerun
      both checks against `~/Applications/Thingtime.app`, and compare the outer
      app/node/bridge team identifiers, designated requirements, and executable
      hashes between build and install.
- [ ] After standalone signing and final Electron sealing, inspect the embedded
      Node signed entitlements as XML and require Boolean `true` for
      `com.apple.security.personal-information.location`; keep the IPC bridge
      entitlements unchanged. Run `electron/test/node-location-signing.test.cjs`
      and confirm a valid deep signature with that entitlement stripped fails
      final verification. Unconsented startup must not request location; use the
      ordinary device control for OS consent after installing the verified app.
- [ ] Confirm electron-builder compiled `electron/build/Thingtime.icon` into
      the installed app. Inspect Finder/Dock in light and dark appearance: both
      must keep the exact green canopy/brown trunk artwork legible against the
      adaptive background, with no stale generic Electron icon.
- [ ] Inspect the embedded
      `Contents/Helpers/Thingtime Node.app/Contents/Resources/ThingtimeNode.icns`
      and its `CFBundleIconFile` declaration. The prompt/Finder artwork must
      show three separated green canopy nodes and one brown trunk node, each
      visibly joined to the central pink/red square. It must retain transparent
      outer corners and remain recognizable at 16, 32, and 128 px instead of
      showing the generic app blueprint.
- [ ] Build with `THINGTIME_DESKTOP_DEFAULT_ENDPOINT` set to the intended PR
      deployment. In **Thingtime desktop** settings, confirm production,
      development, and that preview are pre-populated; add at least two named
      custom origins, select between them, remove an inactive custom entry, and
      reject credentials/query/fragment/non-loopback HTTP. A selected endpoint
      must serve `/api/v1/devices` (authenticated data or 401/403, never 404),
      become the bundled server's API proxy target and the LaunchAgent API
      origin together, and keep its Keychain/journal pairing scope isolated
      from every other endpoint. The BrowserWindow itself must stay on the
      packaged loopback renderer, never navigate to the selected remote API
      origin, and still render the packaged interface with the API target
      unavailable.
- [ ] With a previously selected preview that returns a real API 404, open
      desktop Settings and confirm the saved preview remains selected while its
      compatibility line says it does not expose the computers API. No managed
      node restart, registration, or endpoint rewrite may occur; all unrelated
      settings remain interactive while the small **Check now** indicator is
      active. Once the deployment returns authenticated `/api/v1/devices`
      data (or 401/403), use **Check now** and confirm the app additionally
      accepts it only when the bundled loopback proxy reports that exact
      fallback origin. Repeat with a proxy fallback mismatch: it must remain
      incompatible even when the remote route itself exists.
- [ ] Fetch `/api/v1/capabilities` from production, development, and a PR
      preview. It must return schema version 1, exactly one semver `api.*`
      contract for every entry in the API-doc registry, and a `route.*` entry
      for every executable API route (including intentionally undocumented
      diagnostics), plus a valid explicit data-authority identity. Verify the
      desktop accepts a
      compatible `api.devices` minor/patch update, rejects a missing or new
      major, and uses the legacy `/api/v1/devices` probe only when an older
      deployment returns a manifest 404.
- [ ] Configure the same private `THINGTIME_PEER_DISCOVERY_SECRET`, a distinct
      persistent Ed25519 private key, and exact public origin on two first-party
      deployments. A dual-signed announcement must create/renew only its own
      relational peer lease and pin its public key; a changed public key for
      the same origin must fail closed. `GET /api/v1/peers`
      must return capped NDJSON peer rows plus an opaque cursor—never a single
      unbounded JSON list—and must reject missing/expired/bad-body signatures,
      non-first-party hostnames, and loopback origins in production. Trigger a
      self-signed sync and verify it first announces to `thingtime.com`, then
      discovers only the bounded peer budget; every NDJSON event must verify
      against the sending deployment's public key. No browser request may
      possess either private credential. Repeat against a deployment with a
      different `federationId`: its signed request and peer rows must be
      rejected rather than merging distinct production/development/custom
      data environments.
- [ ] Select a build-seeded preview, reload, quit/reopen, reinstall the same
      signed bundle, then install a build which omits or renames that endpoint
      profile. `desktop-settings.json` must retain the normalized selected URL
      and label, migrate schema-v1 IDs when their old metadata is available,
      and never fall back to production merely because a build-specific ID is
      missing. Verify the node registration still uses the same selected API
      origin after every step.
- [ ] Navigate the packaged loopback renderer directly to `/things` (including
      a `?device=` drawer deep link) and press Cmd+R. Both `/` and the deep link
      must return the bundled React shell with HTTP 200; the window must never
      show `Client app has not been built yet.` or fetch a remote UI shell.
- [ ] On an existing paired computer, confirm the account badge is softly green
      and **Action permissions** starts on **Always allow** without hiding any
      other device controls. In a disposable account/device pairing, change to
      **Ask every time** and confirm the next supported command enters the
      existing approval flow; change to **Deny** and confirm a new command is
      rejected before leasing. Return to **Always allow** and confirm supported
      commands no longer create repeated Thingtime approval cards. Pairing,
      capability, locked-session, and macOS privacy/TCC gates must still block
      unsafe work in every mode.
- [ ] Explicitly register the installed node login service, verify its
      plist passes `plutil -lint`, uses valid `<key>` fields, its executable and
      runtime resolve inside the verified installed app, and its registry
      resolves to the exact private user-data file. Bootstrap must not issue an
      unconditional immediate kickstart. Replace an exact old managed node,
      then confirm launchd owns one new PID with `runs = 1` and no exit.
- [ ] In Desktop settings, use **Stop node**, **Start node**, then **Restart node**.
      Stop must remove the running service while preserving pairing and the plist;
      Start resumes one node, Restart changes its PID, and rapid clicks must not
      create overlapping registrations. Check desktop and mobile widths, including
      long version strings and error messages. Open the node menu **About Thingtime
      Node** and verify version, build, source commit, bundle ID, and management
      mode match the actual installed bundle without account or secret data.
- [ ] With **Auto-start node on Thingtime launch** left at its default-on
      setting, use the native menu-bar **Quit Thingtime**, confirm launchd is
      stopped while the managed plist remains, then Cmd+Q/reopen the installed
      Electron app. It must bootstrap exactly one node from that existing plist.
      Turn the setting off and repeat: reopening Electron must leave it stopped;
      turn it back on and confirm it converges immediately. A Mac with no
      managed plist must start the bundled node when auto-start is on. Rewrite
      the plist with plutil (removing XML comments), quit/reopen, and confirm
      recovery still works. Install a newer Desktop build at the same path:
      one node must restart with the new build and stay stable on the next launch.
- [ ] Open the exact installed Electron app, record its bundled loopback
      renderer origin and separately selected API origin, and Quit with Cmd+Q. Electron must
      stop while the launchd node and
      connector remain alive from the installed bundle for more than two
      minutes. Signed-parent status must remain responsive; relaunch Electron
      and unregister through the same confirmed UI without touching a foreign
      agent/process.
- [ ] In that exact installed app, verify the draggable desktop region stops at
      the 52px titlebar background: Commander, nav controls, Lopu notification
      text, and the notification's 28px close target remain selectable,
      hoverable, and clickable. The titlebar order is drawer, Back, Forward,
      Refresh, Home, search, account, and notifications. Back and Forward must
      traverse renderer history. Refresh must reload the current URL, preserve
      the signed-in session, and leave Back and Forward usable. Compare with
      desktop Chrome and a narrow mobile webview: each control appears once,
      search opens Commander, and compact account text leaves room for all
      controls at 320 CSS px. Check signed-out and editor routes too. Kill or
      delay the async desktop-info response once:
      the preload platform hint must still apply Electron titlebar mode on the
      first paint, without a missing drawer/history row or right-side account
      regression.
      Pin, hover, and focus the drawer: its temporary z-index lift must remain
      below the titlebar controls, its hover popup must use the same 10px top
      and side gutter, and the first menu row must not retain extra Electron-only
      top padding. Recheck the open and closed drawer at 390 CSS px and scroll
      the page through the footer with no horizontal overflow.
- [ ] Select every built-in menu-bar artwork (colour/template/black/white/pink/
      blue tree and colour/template/black/white wordmark), plus one custom
      image. Verify one image-only status item with a readable accessibility
      label; a fresh settings file must choose the pink four-square variant,
      while an existing choice survives upgrade. The full colour wordmark must
      render from the bundled tightly cropped raster at 86x16pt, sit vertically
      centred, and show no SVG rectangle-join seams. Open its menu and verify
      `Refresh Status`, `Open Thingtime`, optional `Restart Thingtime`, and
      `Quit Thingtime`; no `Thingtime Node` menu copy or private custom path may
      reach renderer or cloud state. `Quit Thingtime` must boot out the managed
      LaunchAgent rather than immediately respawning under KeepAlive; opening
      Thingtime again may explicitly register/start it.
- [ ] Exercise **Pair this Mac**, resume, unpair, and **Request access** through
      the signed Electron app. Each presence-gated operation gets one native
      confirmation and can remain open for normal human response time without
      the one-shot bridge timing out. In Privacy & Security, click Apple's
      **Quit & Reopen** only as the user: launchd must replace the helper with
      exactly one node PID and one menu item; a direct LaunchServices start of
      the embedded helper must exit instead of creating a duplicate.
- [ ] Before network pairing, verify the exact signed helper can create, read,
      and delete a disposable `AfterFirstUnlockThisDeviceOnly` item in the
      traditional macOS login Keychain without `errSecMissingEntitlement`
      (`-34018`). A forced local Keychain failure must end as
      `credential_store_unavailable`, make no prepare/complete request, and
      never surface the remote-ambiguity “response was not confirmed” copy.
      After a successful pair, confirm the device appears under `/things`,
      then Quit/relaunch Electron and verify the launchd node and pairing remain.
- [ ] During pairing, inject one lost/ambiguous prepare or complete response.
      The already-approved native operation must replay the exact same signed
      claim internally, succeed without a second confirmation, and create only
      one device relationship. Then exhaust all three bounded attempts: the
      Keychain proof must remain durable, `/things` must refresh from **Pair
      this account** to **Resume pairing**, and that explicit resume must
      reconcile without generating a replacement pairing secret.
- [ ] After a successful pairing, trigger a background local-node refresh. The
      last-known `1 account paired` (or plural) badge, **Add Codex project**, and
      every unrelated setup control must remain present and interactive; only a
      small green checking spinner may be added. A real action may mark only its
      own button as working.
- [ ] Open a paired computer from `/things`. The page overlay may dim the page
      behind the right drawer, but it must sit below the drawer portal: close,
      scroll, and non-destructive drawer controls remain clickable at desktop
      and 390 CSS px, with no invisible full-page interception.
- [ ] On a paired online Mac, quick controls and Applications must open first;
      Audio & routing, Network & connectivity, Node & pairing, Action
      permissions, Power, Connectors, Screen, Approvals, and Command activity
      must start collapsed and retain that layout per computer. Open the three
      audio-route menus and choose a reported device, then verify microphone and
      alerts/effects level and mute controls are shown only when that exact route
      reports support. Use the Wi-Fi controls
      only with a saved/open SSID (never a password), open an application's
      **More** context menu for Focus/Open, Hide/Show, Quit, and the
      approval-required **Force quit**. Use the Applications heading menu for
      **Hide other apps**, and expose **Sleep** from Power. Menus must stay
      above the drawer overlay and remain usable without clipping or horizontal
      overflow at desktop and 390 CSS px.
- [ ] On a paired Mac, Quick controls shows the reported battery percentage and
      charging or power-source state instead of "Power: Unknown". Expand
      Displays & system hardware and check cycles, capacity, current, power,
      voltage, temperature, time estimates, and adapter rating against the
      machine's available readings (for example, allowlisted AppleSmartBattery
      values from `ioreg`). In the installed app, confirm the paired local Mac
      shows real non-null cycles, capacity, voltage, and adapter data in both
      the drawer and full page even when the selected server advertises only
      the older device-state capability. A reading macOS genuinely omits may
      say "Unavailable"; a card of all placeholders fails acceptance. On a
      browser-only older origin, report the rollout dependency instead of
      claiming detailed battery delivery is complete. Confirm the signed local
      bridge permits only the battery projection for this path while refusing
      the full device snapshot.
- [ ] For iterative Electron work, start `corepack pnpm@10.12.1 --dir electron
      dev:parallel` while the signed `~/Applications/Thingtime.app` and its
      managed Node remain running. Confirm the dev window uses a separate
      profile and loopback port, Node actions are unavailable there, and the
      installed app and Node PID/registration remain unchanged. Quit dev and
      confirm its temporary profile and staged web/AI bundles are removed;
      then build, install, and verify the signed app's real Node path.
- [ ] Right-click the device in grid, list, and columns views and choose
      **Open device page**. Open the same page with the expand icon beside the
      drawer X. At desktop and 390 CSS px, check the shared sections and their
      expanded states from top to bottom, including battery details, then use
      **Back to Things**. The page must use the drawer's content and controls
      without a second copy or horizontal overflow. At 390px the outer page
      surface fills the available viewport width, with no blank right strip.
      Direct-load the page URL
      and use the drawer expand link; neither path may show the session recovery
      screen because drawer-only Chakra components rendered outside a Drawer.
- [ ] In the exact installed Electron app, open that device drawer and click
      its 44px X while it overlaps the native title-bar band. Reopen it and
      confirm the left edge has an always-visible centred grip with a forgiving
      in-panel hover target; drag that grip narrower and wider until both bounds
      engage. Confirm both the accessible splitter value **and the visible
      panel boundary** move together; a changing value behind an unchanged
      full-width panel is a failure. Then focus the separator and use Left/Right
      (Home resets). Collapse and reopen Node, observed state, applications,
      connectors, screen, approvals, and command activity independently; no
      section toggle may close the drawer or block another control. At 390 CSS
      px the resize edge is absent, the drawer remains full width, and every
      section still toggles without horizontal overflow.
- [ ] Rebuild the local Electron app on a Mac that has both Apple Development
      and Developer ID identities. If Thingtime is already installed, the new
      bundle must retain its signing identity and designated requirement before
      replacement; verify the installed copy and permission preflights after
      launch. A fresh install uses Apple Development and never ad-hoc signing.
- [ ] With the installed app's managed Node and its bundled Electron child
      running, quit the desktop window and install the next verified stable
      bundle with `install:local`. The installer must let the stopped service's
      processes exit before replacing the app, then start one managed Node from
      the verified replacement. If an installed process stays open, preserve
      the prior app and restart its managed service.
- [ ] In the installed Electron app's footer, confirm the branch and full commit
      link match `Contents/Resources/web/metadata.json`, even when the selected
      Thingtime origin's root data reports a different deployment branch.
- [ ] In a fresh worktree with no `MCP/node_modules`, run the canonical
      Electron build. It must install the locked MCP dependencies before the
      web build and bundle both desktop helper entry points without a manual
      `fflate` install or an untracked lockfile.
- [ ] On `/things`, collapse a different selection of sections and choose a
      different width for two paired computers. Close/reopen each drawer and
      refresh the page: only that computer's locally stored section layout and
      width may return; device state, messages, approvals, and commands must
      never be written into this layout preference. In a regular desktop web
      browser, the drawer, home, Commander search, account, and notification
      controls must all share the 52px nav bar's 36px centerline. The Commander
      button must open the global Commander on web as well as Electron.
- [ ] Pair two different Macs to one disposable Thingtime account, then pair
      one disposable Mac to two different Thingtime accounts. Every pairing
      link must remain one-use, but the Mac must retain both account credentials
      in its bounded Keychain vault, advertise both opaque device IDs locally,
      and maintain one isolated heartbeat/command/live-sync loop per account.
      Each account's `/things` view must match only its own device ID, while
      prompts/responses never cross accounts. Repeat from a renderer origin
      different from the configured node origin: completion must fail before
      claim with the two explicit origins in the error, then succeed after an
      intentional endpoint switch. Existing single-account credentials must
      migrate without re-pairing.
- [ ] Permission preflight must not prompt. Without grants, Accessibility and
      Screen Recording operations fail closed with actionable instructions.
      The explicit **Request access** action must invoke the matching native
      system request before opening the exact settings pane, then refresh after
      focus/relaunch. After the user grants the exact installed signed bundle,
      relaunch that bundle and prove one harmless protected Accessibility
      focus/read and one real bounded frame capture. Never automate a TCC
      toggle/reset, and do not invoke the system-lock action without explicit
      confirmation.
- [ ] Treat the local Apple Development result only as stable local/TCC proof.
      Gatekeeper rejection is expected for that non-distribution identity.
      Before any direct-distribution release, patch the protected
      `github-actions` workflow, import a Developer ID Application identity in
      its ephemeral keychain, provide notarization credentials, remove every
      unsigned fallback, and require strict signature, Gatekeeper, and stapler
      validation before assets publish.

## Messenger (chats, communities, custom emojis) (`remix/app/components/Messenger/`, `/api/v1/chats*`, `api/utils/messenger/`)

Automated first: `node scripts/verify-messenger.mjs` from `remix/` against the
running dev stack (86 live-API checks: permissions, requests, receipts,
reactions, custom emojis, generic-things escape hatches). Then in a browser:

- [ ] `/messages` requires login (guests bounce to `/login`) and the page owns
      the viewport: no body scroll, no footer under the composer, nav
      clearance intact at desktop and mobile widths.
- [ ] Mode toggle (🏛️ Spaces / 💬 Chats) swaps the SAME conversations between
      Slack-style rows and Messenger bubbles; the choice survives reload
      (per-account localStorage key `tt-messenger-mode:<uid>`).
- [ ] DM flow: search someone → chat opens instantly (optimistic), Enter
      sends, bubble shows yours right/theirs left, conversation pins to the
      BOTTOM of the pane even when short.
- [ ] Requests: a DM from a stranger lands in Message requests (follower vs
      unknown buckets), stays OUT of the main list and unread totals until
      accepted; replying accepts implicitly; declining hides the chat and
      the sender is not told. SECURITY: the decliner can no longer read it.
- [ ] Slack mode: create community → channel (name slugs to lowercase),
      topic inline-edit (admins only), sections group channels, right-click
      renames a channel, public channels joinable via Browse channels while
      private ones stay invisible to non-members (check the directory).
- [ ] Threads: Reply in thread opens the side panel, replies stay OUT of the
      main list, the root shows a 🧵 count chip. One level deep only —
      replying to a reply files under the same root.
- [ ] In DMs, groups, message requests, community channels, inline replies, and
      Slack-style threads, the composer shows the same responsive attachment
      gallery as posts. Send image, video, generic file, text-plus-files, and
      attachment-only messages; each optimistic message reconciles to stable
      metadata and safe inline/download rendering after reload.
- [ ] Simulate a lost message-send response with files. The composer freezes
      the immutable request id, text, and attachment set, then exact retry
      reconciles one message without duplicate bytes or chat-preview drift.
      Known validation failures remain editable and show only authored errors.
- [ ] A non-member, departed member, declined request recipient, arbitrary id,
      and custom-Mongo shareId collision cannot open a message attachment. A
      current pending/active participant can, including from a thread reply.
- [ ] Delete an attachment message and verify its exact S3 versions disappear
      before the soft-delete/refund completes, the chat preview loses its file
      count, and displayed account storage refreshes without a stale balance.
- [ ] Reactions: hover/long-press → quick row + full picker; same token
      toggles off; custom tab lists community + personal emojis; a custom
      reaction renders its image chip for OTHER members too (resolved by id,
      `custom:<emoji id>`); custom tokens are REJECTED by the post react
      endpoint (namespace isolation both ways).
- [ ] Custom emojis: upload ≤512KB gif/webp/png/jpeg → renders inline via
      `:name:` in messages, animated gifs animate; duplicate name in scope
      409s. Personal emoji can render for authenticated recipients where it was
      used; community emoji content remains membership-gated. The upload uses
      the same single-tile gallery, charges the uploader's storage tier, and
      deleting it removes the exact S3 version before refunding quota. Legacy
      inline data-URI emoji remain read-only and cannot be newly created.
- [ ] Read receipts: opening a chat advances your receipt (forward-only —
      REGRESSION: reading an old message must never rewind it); seen-by
      avatars appear under the last-read message in Messenger mode; the
      settings toggle (details drawer) is PARITY: off = stop sharing AND
      stop seeing, while unread counts keep working.
- [ ] Unread + notifications: sidebar badges + bold rows; system messages
      (joins/renames) never count as unread; muted chats keep their count
      but leave the total; a fresh incoming message pops ONE Lopu toast per
      chat per 30s with an Open chat link (none while that chat is open and
      visible); polling PAUSES when the tab is hidden and fires immediately
      on return.
- [ ] Member control: group rename by ANY member (Messenger rule) vs channel
      rename by admins only; nicknames settable by anyone for anyone and
      shown everywhere names render; promote/demote/remove for admins with
      the owner untouchable; owner leaving hands the chat to the earliest
      admin, else earliest member.
- [ ] Generic paths stay closed: `POST /api/v1/things` with any messenger
      kind 403s ("managed by their own endpoints"); chats/messages are 404
      through `GET /api/v1/things?id=` for non-owners;
      `POST /api/v1/things/react` cannot reach another member's chat message.

## Things page (`/things`, `remix/app/components/Things/`, `/api/v1/things/bulk`)

- [ ] A fresh browser landing directly on `/things` blocks first paint only
      long enough to create one temporary session user, then serves the real
      Things UI (never the logged-out sign-in hero). Reload and navigation
      reuse the same user/roster entry without creating duplicates; direct
      `/login` and `/register` remain reachable so another account can be
      added without losing the temporary space. Existing signed-in users are
      never replaced. Once authenticated, `/things` seeds instantly from
      `tt-things-<userId>` localStorage cache and background-refetches.
- [ ] Temporary-session identity stays visually logged out: the top navigation
      says `Login` (never `Temporary space`), while account/profile/person
      surfaces say `Anonymous` with `Login to claim`. Generated `guest-*`
      usernames and placeholder `@temporary.thingtime.invalid` emails never
      appear in normal UI. Login/register can claim or add a real account
      without deleting the recoverable temporary roster entry.
- [ ] Folder CRUD: New → New folder creates a `["folder"]` thing (private by
      default) inside the CURRENT folder; rename edits `crystal.name`; folders
      never combine with other schemas (`["post","folder"]` 400s).
- [ ] Containment is a `folderId` pointer on the child: move = PATCH
      `{ id, folderId }` (null = root); a folder can never move into itself or
      its own subtree (400, cycle-safe ancestor walk); reactions/saves refuse
      folderId; deleting a folder RE-PARENTS its contents to the folder's
      parent instead of deleting them.
- [ ] `GET /api/v1/things?folder=root|<id>` lists only that folder level for
      the owner; v1/pre-folder docs read as root; `folderId` is a searchable
      root field on /search conditions.
- [ ] Bulk ops (`POST /api/v1/things/bulk`, ≤100 ids): move/copy/delete/share
      run the SAME single-item paths (updateThing/createThing/deleteThing)
      with per-item ok/error results — one bad id never fails the batch, and
      the toast reports "N done, M skipped" honestly. Copy refuses
      comment/reaction/save/share things and mints fresh shareIds ("Copy of"
      name hint on data things and folders).
- [ ] Recursive folder copy: copying a FOLDER duplicates its whole subtree
      through the same per-item create path (snapshot-first, so copying a
      folder into itself terminates), skips uncopyable kinds with honest
      copied/skipped counts, and refuses trees over 500 things BEFORE copying
      anything (never a half-copied tree).
- [ ] Bulk share (`op: 'share'` + acl/visibility): applies the audience per
      item via updateThing; `recursive: true` flows a folder's audience to
      everything inside (same 500 bound, refused past it), counting
      inherit-locked things as skipped, never silently changing them. Missing
      acl 400s the whole batch loudly.
- [ ] Selection: click selects, Cmd/Ctrl toggles, Shift ranges, Cmd/Ctrl+A
      selects all loaded, Escape clears; the View / Show / Arrange / Kind
      toolbar remains visible in its top position while the contextual toolbar
      appears beneath it. Mobile: tap OPENS, checkboxes select; both toolbars
      wrap without overlap or horizontal overflow.
- [ ] Clipboard: Copy/Cut (toolbar or Cmd/Ctrl+C/X) then Paste into any folder
      (Cmd/Ctrl+V or the Paste pill); cut items dim until pasted; cut+paste
      moves, copy+paste duplicates.
- [ ] Delete always confirms first (permanent — cascade note; folder
      re-parenting note when folders are selected); optimistic removal
      reconciles by refetch.
- [ ] Views: grid / list (name-kind-audience-tags-updated columns) / Miller
      columns (click folder opens next column, path highlighted). The
      Names/Previews toggle applies to ALL views: previews live-render each
      thing through the kind registry (crystal.render templates win, then
      crystal.thing, then the crystal itself) inside bounded, pointer-inert
      boxes, falling back to icon+name per item; folders always show as icons.
- [ ] Search + browse controls: the animated rainbow search ring is flush on
      all four sides (including after focus/resize), and every View / Show /
      Arrange / Kind pill keeps non-zero, even inline padding around its icon
      and label on desktop and mobile wrapping layouts.
- [ ] Things badge density: Theme Studio and both Appearance quick-settings
      surfaces switch the View / Show / Arrange / Kind pills live between
      Small / Medium / Large; Custom accepts safe 1–4-value CSS padding
      shorthand, persists after navigation/reload, and invalid CSS cannot
      escape into another declaration. Small is the compact default.
- [ ] Auto-icons use the ordered file-type registry: screenshot-like names win
      over generic image MIME/extensions (`🖼️`), ordinary photos/images use
      `🏞️`, known media/document/archive/install families are distinct, and an
      unrecognised attachment honestly falls back to `💾` rather than `🌀`.
- [ ] On a moving Vercel branch alias, leave the preview open on mobile, deploy
      a client change, then foreground/focus the old tab. It fetches the live
      alias HTML without cache and reloads only when the hashed `index-*.js`
      entry differs. The refreshed Feed Filters/composer/search input and
      Things New/View/Arrange controls all respond; production-domain tabs do
      not run this preview freshness check.
- [ ] On iOS Safari, navigate away from a Vercel preview and return with Back.
      The external same-origin preview recovery bootstrap loads before the main
      application entry; a `pageshow.persisted` restore immediately replaces
      the page with a unique network URL. `curl -I` for `/`, `/index.html`, `/feed`, and
      `/things` returns `Cache-Control: private, no-store, max-age=0,
      must-revalidate`, while `/assets/*` remains outside the HTML no-store
      route.
- [ ] With a legacy local Thingtime blob containing anonymous, arrow, scoped,
      hostile, and old failed-revival function tags, reload Feed and open
      “What's on your mind?”. Hydration executes none of them, removes every
      tag, restores the code-defined composer functions, and atomically stores
      the clean snapshot; the composer focuses and edits, Photos opens, close
      restores the collapsed composer, and Latest / Filters / navigation still
      respond.
- [ ] In Mobile Safari with a retained signed-in session and Commander closed,
      physically tap the collapsed “What's on your mind?” control immediately
      after a fresh Feed navigation. The composer opens on that first tap;
      tapping its Editor.js placeholder opens the keyboard and retains typed
      text; Photos opens; and the Tags input focuses and retains typing. The
      document has no Commander `touchend` click-away listener, and opening
      Commander then clicking or focusing outside still closes it without
      consuming the target control's action.
- [ ] Preview modal deep link `/things?preview=<id>` opens any viewable thing
      (ThingView tree + Move/Share/Delete actions) and is what Copy link hands
      out for non-post things (posts link `/post/:id`).
- [ ] Share dialog: audience select initialises from the thing's acl; person
      grants add `tt:user/<username>` entries via people search;
      inherit-locked (attached) things are warned about and skipped, not
      silently changed. Selecting folders reveals the "Also apply to
      everything inside" checkbox (off by default) — applying with it on
      updates deep descendants' acls and toasts the applied/skipped counts.
- [ ] Right-click context menus (the design-system Thing Context Menu):
      right-clicking a thing selects it (Finder semantics) and opens
      Open/Copy link · Rename/Move/Share · Copy/Cut/Paste-into-folder ·
      Delete, acting on the whole selection when the target is part of one
      ("Copy 4 things"); right-clicking empty canvas opens New folder / Paste
      / Sort by / Group by / View / Select all with radio-checked current
      states. Text selections and editable fields keep the BROWSER menu; any
      outside press closes the surface; page keyboard shortcuts pause while a
      menu is open.
- [ ] Sort (Newest/Oldest/Name A–Z/Z–A/Kind) and Group by (None/Kind) apply
      across grid+list (columns stays hierarchical), folders always first,
      persisted in the tt-things cache; a non-default arrangement eagerly
      loads the folder's remaining pages (bounded at 1000) so ordering is
      honest, and group sections show "📁 Folders · N"-style counts with
      correct plurals ("Data", not "Datas"). Exercise Group by Kind with at
      least one loaded thing so every section resolves its canonical icon;
      grouped rendering must not throw or show the route error boundary.
- [ ] Drag-and-drop: dragging a selected thing drags the whole selection
      (desktop only); folder tiles/rows, tree nodes, and every breadcrumb
      (including "All things" = root) highlight with the accent inset ring on
      dragover, clear on dragleave, and drop = the same bulk move path as
      Move to… (server still cycle-checks); a folder can't be dropped onto
      itself.
- [ ] Schema render-template previews: in Previews mode, data things stamped
      with crystal.schemaId render through that schema's crystal.render tree
      with `{field}` tokens interpolated from the data thing's crystal —
      always through the sanitising Chakra/Html allowlist renderers
      (interpolation runs BEFORE the gates, so injected values can't bypass
      URL/CSS screening); schemas are fetched once each and cached (null
      cached for schemas without templates); everything else keeps the
      existing kind-registry preview with per-item icon+name fallback.
- [ ] Deep search (top input) queries /api/v1/things/search scoped to the
      viewer's username across ALL folders, debounced, with kind-filter
      composition; browse mode filters kinds client-side over loaded pages.
- [ ] Columns-view folder loading happens in an effect, never during render
      (React "setState while rendering" stays fixed).

## Explore / trending (`remix/app/components/Explore/ExplorePage.tsx`, `remix/app/api/utils/things/trending.ts`)

- [ ] Logged OUT, open `/explore`: the Trending board renders public posts
      only — no friends/family/private post ever appears, and
      `GET /api/v1/things/trending` returns the same public-only `posts`
      array with `ok: true` and a `generatedAt` timestamp.
- [ ] Cards are real feed PostCards: reacting, commenting, and voting on a
      poll all work in place on `/explore` (logged in), and the counts match
      the same post viewed on `/feed`.
- [ ] Engagement moves the board: a recent post that gains reactions/comments
      outranks an older post with none, and a week-old post with stale
      engagement decays below fresh activity (score =
      (reactions×3 + comments×4 + votes×2 + views×0.25 + 1) / (hours+2)^1.4).
- [ ] Optimistic first paint: revisit `/explore` after a prior visit — the
      last-known board paints instantly from the `tt-explore` localStorage
      cache with NO skeleton flash, then reconciles in the background;
      skeletons appear only on a true cold start (cleared storage).
- [ ] The drawer's Feed section shows "Explore 🔥" and navigates to
      `/explore`; `/feed` itself still loads and paginates normally.

## Saved library (`remix/app/components/Saved/SavedPage.tsx`, `remix/app/api/utils/things/saved.ts`, `GET /api/v1/things/saved`)

- [ ] Logged in, every post card (feed, `/explore`, `/post/:id` permalink,
      profile) shows a 🔖 bookmark button beside Share. Tapping it flips the
      icon to filled/accent INSTANTLY (optimistic), toasts "Saved to your
      library 🔖", and the state survives a reload (`viewerSaved` rides the
      same batched projection as `viewerReactions` — one query per page, no
      N+1). Tapping again unfills instantly and toasts the removal; a failed
      toggle reverts the icon and toasts the error. Logged OUT, no bookmark
      button renders anywhere and `PublicPost` carries no `viewerSaved` field.
- [ ] `/saved` lists the viewer's saved posts newest-SAVED-first (save time,
      not post time) as real PostCards — reactions, comments, polls, and the
      bookmark itself work in place; unsaving a card removes it from the list
      optimistically (a failed unsave restores it in place). Pagination loads
      ~30 per page via `nextCursor`. Optimistic first paint from the
      per-viewer `tt-saved-<viewerId>` localStorage cache (no skeleton flash
      on revisit; skeleton only on a true cold start), and logout sweeps the
      `tt-saved-` prefix so another account on the same browser never sees a
      cached library.
- [ ] Libraries are independent per user: two accounts saving different posts
      each see only their own on `/saved`, and `GET /api/v1/things/saved`
      401s logged out (`/saved` shows the quiet log-in state instead). A
      saved post that is later DELETED (or its audience narrowed away from
      the viewer) silently disappears from `/saved` — fail closed, no error
      rows. The drawer's Feed section shows "Saved 🔖" (auth-only) linking to
      `/saved`.

## Public posts Atom feed (`remix/app/api/utils/things/rss.ts`, `GET /api/v1/things/rss`)

- [ ] `GET /api/v1/things/rss` (logged in OR out) returns well-formed Atom XML
      (`Content-Type: application/atom+xml; charset=utf-8`, edge cache headers)
      of the latest ~50 PUBLIC posts only — no friends/family/private post ever
      appears, cookies are ignored, and no viewer field leaks into entries.
      Posts containing quotes, angle brackets (`"><script>` probes), emoji, or
      control characters escape cleanly (feed still parses with xmllint), and
      the shell `<head>` keeps the `<link rel="alternate"
      type="application/atom+xml" href="/api/v1/things/rss">` discovery tag on
      every page (it lives outside the swapped tt-social-meta block).

## Feed keyboard shortcuts (`remix/app/hooks/useFeedShortcuts.ts`, `/feed` + `/explore`)

- [ ] On `/feed` (desktop): `j`/`k` move an accent focus ring down/up the post
      column (clamping at both ends, `scrollIntoView` keeping the card in
      view), `l` toggles a ❤️ on the focused post optimistically (press again
      to un-react; counts reconcile with the server), `c` does exactly what
      the Show/Hide comments button does, `n` expands/focuses the composer's
      editor, `?` opens the cheatsheet modal (Escape/backdrop closes it), and
      Escape clears the focus ring. Same on `/explore` minus `n`.
- [ ] Shortcuts are INERT while typing: with focus in the composer, a comment
      box, the search field, any input/select/contenteditable, while any
      modal/popover/menu is open, or while Commander is active, pressing
      j/k/l/c/n/? types normally and never navigates or reacts. Modifier
      chords (⌘/Ctrl/Alt + letter) always pass through to the browser.
- [ ] Mobile is untouched: with no keyboard there is no focus ring, no
      cheatsheet, and no visual change to the feed.

## Feed "On this day" memories (`remix/app/components/Feed/MemoriesCard.tsx`, `/feed`)

- [ ] Logged in with posts from this calendar day in previous years: a
      dismissible "On this day" card sits between the composer and the post
      column, showing up to 6 compact tiles (snippet + "N years ago today 🕰️")
      that link to `/post/<id>`. Posts made TODAY (year offset 0) never appear
      — this year is excluded from the query by construction. With no
      anniversary posts (or logged out) the card renders NOTHING — zero layout
      shift, no empty shell, no spinner.
- [ ] ✕ dismisses the card for the rest of the LOCAL day (per viewer:
      `tt-onthisday-<viewerId>` localCache) — reloading keeps it hidden; it
      returns after the local date rolls over. Same-day revisits paint from the
      cached entry instantly with no refetch (optimistic rendering); a stale
      cached day refetches in the background. Logout sweeps the
      `tt-onthisday-` prefix so another account on the same browser can never
      see cached private-post snippets.
- [ ] Query windows are the VIEWER's local calendar day per historical year
      (local-midnight instants, DST-correct), not UTC days: a Sydney (UTC+10)
      post from 09:00 local on this date last year appears, and a post from
      08:00 local TOMORROW's date last year does not. "N years ago today" uses
      the local year (a Jan 1 00:30 local post is Dec 31 UTC — label must not
      be off by one).
- [ ] A tab left open (or backgrounded) across local midnight rolls over
      without a reload: at 00:00 yesterday's tiles/labels disappear, a
      yesterday dismissal resets, and the new day's memories fetch on the
      midnight timer or the next focus/visibility change.

## Quick switcher (`remix/app/components/QuickSwitcher/`, global ⌘K)

- [ ] `⌘K` / `Ctrl+K` from any page (including with focus in an input) opens
      the centered palette; `Escape`, backdrop click, or `⌘K` again closes it.
      Fuzzy-typing a page name ("expl", "msgs") surfaces the Pages section;
      ArrowUp/Down move the highlight across sections and Enter navigates
      client-side (no full reload). Typing a username fragment shows People
      rows (avatar + name + @username → their profile); when logged in, a
      matching own thing appears under "Your things" (title + kind →
      `/thing/<id>`). Picks land in a per-viewer "Recent" section (localCache
      `tt-quickswitch-<viewerId|anon>`, cap 8, swept on logout) shown when the
      query is empty. The chord never fires while Commander is active or
      another modal/menu is open; with the palette open, feed j/k/l/c
      shortcuts stay parked (its `role="dialog"` trips the overlay check) and
      Commander's own ⌘P behavior is untouched. The Nav bar's small ⌘ button
      (mobile affordance) toggles the same palette.

## Components (/components, `remix/app/components/ComponentsLibrary/`, `/api/v1/components/browse`, `/api/v1/admin/components/seed`)

- [ ] Admin catalog import: regular users never see the publisher. On desktop
      and 375px mobile, open the importer, select valid/invalid/duplicate JSON,
      and review the count before publishing. Invalid files cannot publish;
      progress reflects server counts; stop/account switch prevents later
      batches and stale updates; retrying converges without duplicate Things.
      Large UTF-8 definitions stay below the HTTP body limit, and a skipped or
      failed batch stops with an honest partial-progress message.
- [ ] `node remix/scripts/verify-components.mjs http://127.0.0.1:<nitro-port>`
      passes end to end (browse + filters + docs twin, admin seed gate,
      user save-version via the unified things path, react/save decoration).
- [ ] /components paints the seeded library; every card renders its component
      LIVE from the stored template (no raw JSON fallbacks), with the library
      badge matching the card's visual style.
- [ ] The library filter pills (Ant Design → Thingtime) rescope the browse and
      the counts line; text search works and the lib filter is not silently
      applied while a q is active.
- [ ] "Args" expands the tester; editing a string arg re-renders live, an enum
      swaps its mapped styles (e.g. tracking-timeline stage), a boolean toggles
      its ttIf branch, and "reset to defaults" restores the original render.
- [ ] "Schema" stays collapsed by default and expands to inherits chips, args
      chips, on-create shape, thingtime-adds system fields, and the raw JSON
      definition (scrollable, no page overflow).
- [ ] "Save version" (signed in) pre-fills a name, saves privately by default,
      shows the Lopu toast, bumps the source card's "saved versions" count, and
      the version appears under Mine with its savedArgs snapshot rendering.
- [ ] React + Add to library work optimistically on component cards and
      reconcile with the server (flags survive a reload).
- [ ] Drawer: Schemas and Components are separate top-level items; /components
      highlights Components (not Schemas), /schemas highlights Schemas, and
      Search's submenu no longer contains Schemas.
- [ ] Mobile (375px): pills wrap, cards stay single-column, no horizontal
      scroll, args/schema expanders stay inside the card.
- [ ] Seeding is idempotent: re-running `node scripts/components-db/seed.mjs`
      reports unchanged (not created) for an already-seeded library, and a
      foreign doc squatting a `component-<slug>` shareId is skipped, never
      overwritten.
- [ ] Grouping: the default catalog shows ONE card per component family with a
      "designs (N)" pill row; clicking a pill swaps the card's preview,
      badge, and description to that library's rendition (args tweaks
      survive the switch); a q-search collapses its result pages the same
      way (no 8-duplicate walls).
- [ ] Deep links: every card's Docs button opens /components/<familyKey>/docs
      (scrolled to Docs); /components/<familyKey> shows the design switcher,
      big preview, args tester, deep-link copy row, args reference, API
      snippet, and definition; a componentKey slug and a component-<slug>
      shareId resolve to the same family page; unknown keys get the friendly
      not-found panel.
- [ ] Tags: every seeded component card and detail page shows a tags row led by
      the "✨ Made by Fable 5 Ultracode" attribution chip (bolder/filled),
      followed by topical tags (component, library, category, per-component
      topics); the attribution tag survives a reseed (it is stamped first so
      per-definition tags can never squeeze it out).

## Actions (/actions, `remix/app/api/utils/actions/`, `/api/v1/actions/run`, `/api/v1/actions/runs`)

- [ ] Server Action Timeline: run read-only, successful mutating and partially
      failing programs. Admission/outcome effects share trusted operation IDs
      with committed changes, retain no raw inputs/results/errors/traces, and
      do not move the Action content head. Invoker-only history survives Action
      deletion; shared runs and browser preparation create no outcome events.
      At full quota, admission refuses before execution. If only admission fits,
      preserve the actual result and show incomplete History without rerunning.
      Run `test:timeline:action-outcomes` on the guarded disposable replica; use
      the synthetic admin fixture for quota checks. In all four History looks at
      desktop/390px, verify named activity, mobile Activity details, no restore/
      replay controls, inspector History navigation and logout redaction.

- [ ] Browser Actions: create a request program in the full editor, reject
      malformed JSON/undeclared endpoints, run through the browser, and verify
      the actual record and private ACL. A preparation response creates no
      server history; the inspector shows the actual browser trace. Another
      account, old client, undeclared child and account change must refuse.
- [ ] Edit a saved Action, Component and page definition in Fields and Source
      at desktop and mobile widths. Expand nested arrays, reorder entries,
      remove a property, save and reload. The newest definition persists;
      leading-zero strings remain strings and stale saves refuse with 409.
      Scroll modal/page from top to bottom; Save remains reachable.

- [ ] `node remix/scripts/verify-actions.mjs http://127.0.0.1:<nitro-port>` passes
      end to end (100 checks: closed-vocabulary + capability-coverage + scope +
      ref-grammar refusals at save; run-by-key, $refs/$$-escape/ttConcat/$now,
      run-time scope enforcement, shared budget across actions.invoke, direct +
      ping-pong recursion refusal, ops exhaustion, run-record forgery 403,
      owner-private history, private-action 404, delegated (`source: 'component'`)
      runs refusing a foreign action by id, docs twins).
      Declared own prototype-named inputs remain ordinary data; omitted inputs
      never resolve through an inherited prototype.
- [ ] Run-trail lifecycle: run an action, confirm `GET /api/v1/actions/runs?action=<id>`
      lists it, DELETE the action, and confirm the same query is now empty while
      another action keeps its own runs. action-run is protected (no route deletes
      one directly) and off-ledger, and the retention prune only fires during a run
      OF THAT action — the delete cascade is the only thing that stops a
      create/run/delete cycle stranding unaccounted records. Covered by
      verify-actions.
- [ ] Same lifecycle with a run STILL IN FLIGHT: start a run, DELETE the action
      before it finishes, and confirm the run still returns its own result while
      `GET /api/v1/actions/runs?action=<id>` AND the unfiltered history are both
      empty of it. The record is written when the run ENDS, so the cascade cannot
      see it — writeRunRecord removes a record whose action went away mid-run.
      Covered by verify-actions.
- [ ] Kind boundary: an action declaring an UNSCOPED `things.update` (or
      `things.read`) whose step targets a non-data thing (a schema thing, an
      action thing) is refused at run time ("not a data thing — actions read and
      write Data Things only") and leaves the target unchanged; the action still
      SAVES (save time can't resolve a dynamic id). Covered by verify-actions.
- [ ] `node remix/scripts/seed-demo-app.mjs http://127.0.0.1:<nitro-port> <user>`
      seeds the Customer/Invoice demo idempotently (re-run reports "exists").
- [ ] /actions lists your actions with derived effect chips (creates/reads/
      updates/invokes + the limits envelope) and schema IDs resolve to display
      names; clicking a card opens /actions/:id.
- [ ] The inspector shows Takes / Does (numbered steps with op tones, invoke
      steps deep-link to the invoked action) / Can access / Cannot access (no
      network, no secrets, and "no deletes" ONLY while the program does not
      declare things.delete + scoped-only lines) / Limits / Effects, and the
      raw definition.
- [ ] v2 destructive + public-read disclosure: an action with a
      `things.delete` step shows a red "deletes things" chip on BOTH its
      /actions card and the inspector's Effects section, and its Cannot-access
      panel drops "no deletes" without ever printing an affirmative sentence
      under the 🚫 (a "🚫 Can delete …" line would invert the one capability
      that destroys data). An action whose only effect is that delete still
      renders an Effects section. A `things.search` with `scope: 'public'`
      shows "reads everyone's public <schema>" alongside the ordinary read
      chip. Covered by app/components/Actions/actionInspect.test.ts.
- [ ] The Run panel renders one typed input per descriptor, runs the action,
      and shows status + duration + ops/depth/child budget usage + the
      hierarchical trace (1 → 1.1/1.2 for invoked children) with /thing/<id>
      links; the Lopu toast fires on success and error.
- [ ] Last runs refreshes after an in-page run and survives a reload (the
      protected action-run trail).
- [ ] A composed action (onboard-customer) consumes ONE shared budget: opsUsed
      counts child ops, depthUsed 1, childActionsUsed 2.
- [ ] /things: ⚡ action things render via the action kind renderer, the
      Actions filter pill scopes the grid, and clicking an action opens the
      inspector; data things created by runs render through their schema
      {field} templates (the sent invoice shows "— sent" + sentAt).
- [ ] Mobile (375px): /actions and the inspector have no horizontal scroll;
      chips wrap; the run panel stays inside its card.
- [ ] Builder: "⚡ New action" on /actions derives CAN ACCESS chips LIVE from
      the steps (scoped when every step carries a literal schema, unscoped the
      moment one step lacks one); saving lands on the new action's inspector;
      a narrowed scope that no longer covers a step surfaces the registry
      refusal verbatim in the Lopu toast.
- [ ] ttAction: a component render node with ttAction/ttActionInputs draws as
      data-tt-action/data-tt-action-inputs (the ONLY data-* attributes the
      renderer allowlists) and the tt keys never survive as node keys; in the
      /things PreviewModal clicking the control runs the action AS the viewer
      (toast with ms · ops + Inspect link) and the target data thing mutates;
      grid tiles stay pointerEvents:none (clicks select, never run).
- [ ] /things component previews render RESOLVED templates (savedArgs over
      defaults) via the kind renderer — never raw {token} text.
- [ ] Used by: /actions/:key lists the viewer's components binding the action
      via ttAction as clickable 🧩 chips; exact-token matching (an action key
      that prefixes another never cross-matches).

## Design system + builder (`/builder`, `/p/:id`, `/docs/design-system`, `remix/app/components/Builder/`, `/api/v1/webpages/resolve`, `/api/v1/admin/webpages/seed`)

### Saved collection source pagination (2026-09-27)

- [ ] Bind an HTML/Chakra collection to a saved Action returning cursor pages. Next and infinite scrolling append older rows; duplicate IDs replace in place and empty intermediate pages continue.
- [ ] Search for a match beyond the first page; refresh while filtered and confirm the match returns without discarding visible rows during the request.
- [ ] Fail a subsequent page, verify earlier rows remain, then retry successfully. Repeated cursors, invalid row keys and bounded-source overflows stop with a visible error.
- [ ] Change the query target/account while a request is delayed; old rows/completions must not appear in the new target. Inert Builder previews make no collection requests. Shared reads retain stored-graph authorization.
- [ ] Export/copy a Component with a source inside a nested collection template; its literal Action is included/remapped, its input data stays unchanged, and runtime row values grant no dependency authority.

- [ ] Floating page controls: dock Lopu in split mode on all four edges and
      resize it live. The bar, inspector, mode menu and viewport popover stay in
      the remaining page pane, including a shallow top/bottom split. Repeat with
      the navigation drawer pinned left/right. At 390px, 320px and a narrow
      desktop split, controls wrap and modes become a keyboard-accessible menu
      in Builder/Edit/Layout/View/Visit/Deploy order. Escape restores trigger
      focus, mode changes retain form values, and the page bottom clears the bar.
      Mobile Lopu sheets hide the builder layer until dismissed. The safe fixture
      at `/tests/seamless-builder.html` uses the real Lopu host and ephemeral
      drafts/settings, and its Visit/Deploy saves intentionally fail without writes.
- [ ] Seamless editor: open the same owned page at `/builder?page=<id>` and
      `/p/<id>`. Builder/Edit/Layout/View/Visit/Deploy use the same blocks.
      Type into a live form, switch Edit/View/Layout, and confirm its value
      survives. Edit a heading, rich-text leaf, declared text arg and literal
      button label (including spaces, braces, paste and Escape); formatting,
      links and actions survive. Save/reload and verify the changes persisted.
- [ ] Full width, desktop, tablet, mobile, device presets and custom dimensions
      change the real preview viewport/media queries. At 390px and desktop,
      edit inside the preview, open insertion/context menus and the inspector,
      scroll both page and drawer to the bottom, and check for clipping,
      overflow and controls hidden under the combined floating bar. Builder shows no live
      source results. Container is a preview presentation, not an editing mode:
      verify the same size presets and custom maximum width/minimum height,
      no iframe, no maximum height and no change to the active runtime mode.
      Edit exposes pink handles, insertion and context menus without swallowing
      text editing or structural control clicks. Check first-block handles
      remain visible beneath fixed navigation.
- [ ] Visit saves the active edit before navigating; a failed save preserves the
      draft. `/p/<id>?mode=visit` (and legacy `mode=run`) has Thingtime navigation/footer but no builder
      controls. Plain `/p/` View has no Transfer or Edit in builder buttons.
      `/t/<id>` has full-width content and a bottom bar: Made with Thingtime
      returns to `/p/<id>`, and Create your own opens `/start`. Private/link-key access follows the
      same permissions on both routes. Dedicated thing/component live output
      has no imposed card, padding or width cap.

- [ ] At desktop, 390px and 320px widths, select a short centred text block,
      a large heading and right-aligned text. The selection toolbar stays above
      the selection, separate from the block label and history buttons; no
      controls cross the viewport, inspector or scrolling-container edges.
      Resize the container and scroll from top to bottom with menus open.
      Native settings and Convert to submenus fit, including with reduced
      keyboard space. Large document fonts do not enlarge toolbar icons, and
      narrow desktop text has no unused 50px editor gutter.
- [ ] Move the pointer from an edited block through the empty space to Undo,
      Redo and Changes. All remain reachable; Changes opens, its controls work,
      and its Close button returns to the same editor (portal clicks must not
      be intercepted by the builder frame).

- [ ] Every restyled page (status, mongodb-status, tests, vercel, crypto,
      migrations, apps, raw, admin + sub-panels) renders the PageShell surface
      wash, clears the fixed nav (no underlap at 54px), and shows the mono
      eyebrow + rainbow/ink header — no raw Chakra Container/Badge dashboards.
- [ ] /builder lists the signed-in user's webpage things; New page ✨ creates a
      private page and opens the canvas; signed-out users get the quiet card.
- [ ] Shared composition inheritance: an anonymous valid-key reader sees the
      author's component inside nested containers, not a visitor's same-key
      component. Wrong/revoked links and removed group memberships fail closed.
      Public roots include private author components without disclosing their
      standalone link keys. Foreign private components remain inaccessible;
      shared writers cannot add guessed private author refs (by id or key).
      Run the real-API fixture with `TT_SHARED_TEST_URL=http://127.0.0.1:<port>
      pnpm --dir remix run test:webpages`; it creates test accounts through the
      API and deletes its exact test Things/groups. Existing test sessions may
      be supplied through `TT_SHARED_OWNER_COOKIE`/`TT_SHARED_VISITOR_COOKIE`.
- [ ] A signed-out shared control runs its included action and child action;
      invalid/revoked root keys and unrelated action IDs are refused. Shared
      runs can read explicitly included data but cannot create/update/delete
      saved data, including when the caller also happens to be the owner.
      Copy to my Builder/Things creates private independently editable parts,
      rewrites nested action/component references, and leaves the original
      unchanged. Repeat the control/copy checks at desktop and mobile widths.
      The opt-in API fixture also accepts `TT_SHARED_PLAYWRIGHT_PATH` (an
      installed Playwright module), `TT_SHARED_CHROME_PATH`, and
      `TT_SHARED_SCREENSHOT_DIR` for 1440px/390px anonymous browser proof.
      Set `TT_SHARED_SESSION_CACHE` to an ignored local temporary file to
      reuse generated test sessions across runs instead of exhausting the
      signup budget; that file contains test credentials and must never be
      published. The fixture writes it with owner-only file permissions.
- [ ] Hidden-link media: page/post-bound attachments accept the current root
      key and group audience; missing/wrong/revoked keys and removed group
      membership fail closed, including cache validation. Shared HTML, Chakra,
      native media blocks, attachment details, audio and lightboxes forward the
      key only to the exact relative first-party attachment content endpoint.
      External URLs never receive it; independently keyed URLs keep their own
      key. Negotiate `api.attachment-content >= 1.1.1` before attaching a key.
      The shared browser fixture stubs image bytes to verify key transport;
      attachment service/route tests cover authorization separately. Do not
      treat that fixture as proof of real S3 bytes or independent media copies.
- [ ] Copy an image-only post with an ordered gallery and comments/replies deeper
      than the initial rendered preview. Include image-only comments and files on
      the deepest reply, plus comments on media with their own galleries. Copy to my Things must create a private root, fresh file
      IDs and correctly nested inherited comments; reload, copy the copy, and
      revoke/delete the source to verify independence. Check desktop and 390px
      mobile, open a copied attachment, expand replies, and scroll to the bottom.
      Hidden/blocked comments must stay excluded; unavailable files, quota errors,
      source changes and the 512-Thing/file/comment limit must fail without a truncated copy.
      Negotiate `api.things-fork >= 1.5.0`. Run the opt-in real-API regression with
      `TT_FORK_TEST_URL=http://127.0.0.1:<port>` and `TT_FORK_COPIER_COOKIE` for an
      upload-approved disposable account:
      `node --import tsx --test app/api/utils/actions/forkComments.integration.test.ts`
      from `remix/`. Its linked galleries prove relational binding and URL
      independence, while byte-copy unit coverage uses a mocked object store;
      neither substitutes for real S3 byte-copy acceptance.
- [ ] Copy a shared standalone Data Thing with extended content and a private
      schema definition. The copy keeps its extended content, gets its own
      private schema/id/name pair, exposes no original link key, and is editable
      only by its new owner. The original stays unchanged. Wrong root keys fail.
      Account/credential, subspace machinery, relationship and app-storage rows
      have no copy control. At 1440px/390px, Copy to my Things fits the viewport
      and signed-out users reach sign-in. Wait for the copy control to mount
      before starting the response timer; byte-transport fixtures must not make
      real requests to deliberately invalid image URLs in the signed-in test.
- [ ] Open a shared Data Thing whose rendering schema is private: the schema
      template renders at desktop/mobile widths through `id` + `sharedRoot`
      after negotiating `api.things >= 1.6.0`. Reading the schema independently
      or an unrelated id through the root still fails. Wrong/retired keys and
      removed group memberships fail on contextual reads. App tokens cannot
      use this first-party mode to escape their namespace. Every response is
      private/no-store; shared templates never enter a schema-only local cache.
- [ ] Nested media inheritance: a literal first-party attachment URL in an
      included author component/schema or native media block can use the root
      audience even when its bound post is private. Unrelated private media,
      foreign private media and author media referenced only by a foreign
      component gain no access. Public profile/comment media retains its
      independent access. Ready state, moderation, object versions and home
      storage remain enforced. Revoked keys/group access fail on every read,
      including cached-byte validation. Shared editors cannot inject new
      private media refs. Negotiate `api.attachment-content >= 1.2.0`; forward
      `sharedRoot` plus the key only to the exact first-party content endpoint.
      Explicit audio downloads use the same context without persisting its URL.
- [ ] Shared component media supplied through argument defaults or savedArgs
      renders signed out with the root context at desktop/mobile widths.
      Saved values override defaults; replacing one removes the old grant.
      Unused args, unknown runtime tokens, external URLs and independent keys
      grant nothing. Non-owner editors cannot inject unreadable uploads through
      either argument source. Expansion limits never truncate one attachment
      identifier into another; negotiate attachment-content 1.5.0.
- [ ] Embed another author's public component in a hidden-key page: its
      authored private action/data/media children work signed out, just as
      they do when the component is opened directly. Revoking the outer key
      or the foreign component audience denies access. A third-party shared
      writer may add that public composition, but cannot use page arguments
      to select guessed private actions/media belonging to either author.
      Check PATCH /things and POST /things/update, independent copying after
      source revocation, and desktop/mobile Draw controls without Edit Original.
      Negotiate actions-run 1.3.1, things-fork 1.2.1, attachment-content 1.6.2.
- [ ] A nested page block overrides a same-author component's saved media args.
      Two blocks using the same component may render different media. Resolve
      aliases with the same composition lookup used for child reads; removing
      an override revokes its old media. Unused args and foreign templates do
      not grant private root-author media. Shared writers may preserve existing
      args but cannot insert inaccessible media through an override. Negotiate
      attachment-content 1.6.0; verify both desktop and mobile rendering.
- [ ] Conditional media properties: signed-out Draw/toggle controls may switch
      between stored image/poster/link/CSS alternatives under the same root
      audience. Include wrappers around the props/style record, nested maps,
      and stored argument outputs. Condition operands, map keys, action inputs
      and title metadata grant nothing. Revocation removes inactive grants too;
      both PATCH /things and POST /things/update reject an unreadable upload
      inserted into an inactive property branch. Negotiate content 1.6.1.
- [ ] Canvas: hovering a block draws its dashed boundary + label chip; nested
      sub-blocks highlight innermost-wins; clicking selects (solid outline)
      and opens the inspector in the right drawer.
- [ ] Inline "+ add block" lines appear between siblings on hover; the menu
      offers quick structural blocks and a live component search backed by
      /api/v1/components/browse; picking a component renders it instantly.
- [ ] Inspector args derive from the component's arg specs (string/text/
      number/boolean/enum inputs); edits re-render the canvas live; align +
      max-width apply; delete removes the block (native blocks can't be
      deleted, only moved).
- [ ] Drag the ⠿ chip onto any insert line to reorder/move blocks, including
      into/out of containers; dropping a container into its own subtree is
      refused.
- [ ] Save on a fresh page creates the thing (private by default); the Public
      toggle publishes (acl tt:all) and /p/<id> renders it; anonymous viewers
      see public pages read-only while included controls can run in the
      root-authorized read-only action mode (no saved-data mutations).
- [ ] Site edit mode: ✏️ pill (signed-in only, hidden on /builder, /p/*,
      /authorize) enters in-place editing of the current route; the live app
      screen renders as the locked 🔒 native block; Save my version forks a
      viewer-owned twin; leaving edit mode shows the personalised blocks in
      view mode; reset-to-default deletes the fork and restores the seed.
- [ ] Global blocks (webpage-site-global doc) render on every page and do NOT
      refetch or remount on client navigation.
- [ ] Admin seed POST /api/v1/admin/webpages/seed converges (re-run →
      unchanged), GET returns the census, non-admins get 401/403, and
      webpage- shareIds are refused on generic creates (reserved prefix).
- [ ] /docs/design-system shows the foundations/page-scaffold/brutal-button/
      builder-blocks entries with live stories; /design-system redirects there.
- [ ] Demo library: /builder/demos paints the whole catalog (200–500 demos,
      `pnpm --dir remix run test:schemas` → webpageDemos asserts every demo
      clears validateThingtimeCrystal(["webpage"]) unchanged and stays under
      the block/byte caps) instantly with no spinner; kind + family chips and
      the search box filter with the URL in sync; thumbnails mount lazily as
      you scroll and stay mounted; Show more paginates; Preview opens the
      full-size modal; Use template ✨ copies the demo into the viewer's own
      page (signed-out → login) and opens the builder; the Builder header
      links to the library.
- [ ] Component blocks: the 🧩 Component blocks chip shows demos whose blocks
      reference PLATFORM LIBRARY components by componentKey. Those blocks draw
      real library components (buttons, a card, a text input, a badge, a status
      avatar) in the thumbnail AND in the Preview modal once the demos endpoint
      answers — an unresolved ref renders as NOTHING for a viewer, so a blank
      card here means the catalog names a componentKey the components-db seed
      does not have. Cross-check with
      `GET /api/v1/webpages/demos` → every entry in `refs` non-null (the
      `webpages-demos-library-components` apiTest asserts exactly this).
- [ ] GET /api/v1/webpages/demos lists the catalog anonymously with seeded
      flags (0 seeded on a fresh DB is correct), family/kind filters, slug=
      returns the crystal, unknown family → 400, unknown slug → 404; admin
      POST /api/v1/admin/webpages/seed-demos converges (re-run → unchanged),
      after which every demo opens at /p/webpage-demo-<slug> and in the
      builder (edits fork, the seed never changes) and the gallery shows 🌱
      seeded + the /p/ link; GET /admin/webpages/seed reports
      siteSeeded/demosSeeded/demosTotal/suitesSeeded/suitesTotal alongside
      totalSeeded.
- [ ] Text blocks accept an optional `href` (https, site-relative, mailto:,
      tel:; javascript:/data:/http: refused — `test:schemas` →
      webpageBlockGate) and render as an anchor (`data-testid`
      text-block-link; external targets open in a new tab with noopener; the
      edit canvas never navigates); the inspector's Link field round-trips
      it. Every demo pill links (/register, /docs) and every demo nav label
      links to its slug. Block css `white-space` reaches the text element (a
      nowrap pill in a flex row stays on one line despite Main's global
      pre-wrap); standalone pills shrink-wrap via `align` and row labels keep
      their own width via `flex: 0 0 auto`.
- [ ] Run-or-install: on a seeded suite page (/p/webpage-demo-suite-<key>)
      or the gallery preview, a signed-in viewer's control click that finds
      no owned action (executor: owner-only delegated resolution) installs
      the suite into their things, re-runs the SAME click, then opens their
      own copy; signed-out → login. Owned actions run directly. Foreign
      user pages stay inert for non-owners (`useTtActionClicks` onUnowned,
      `installSuite`, `routes/p.tsx`).
- [ ] Demo gallery thumbnails scale to the card (ResizeObserver: scale =
      box width / 760) — no clipped right edge at any grid column width;
      layout audit script (scratchpad/audit-demos.js idiom: wrapped pills by
      Range line count, overflow by scrollWidth, wide pills in columns)
      reports zero defects across all cards.
- [ ] Behaviour suites (`schemas/behaviourSuites.ts`, `pnpm --dir remix run
      test:schemas` → behaviourSuites asserts every schema/component/action/
      data/page crystal clears its kind gate in BOTH materialisations): the
      🧪 Suites tab on /builder/demos lists 14 suites with counts; Preview
      renders the suite page with its ttAction controls from the catalog (no
      seed needed); Install suite ✨ (signed-in) creates the viewer's OWN
      schemas → components → actions → data (stamped schemaId) → page through
      /things and opens /p/<page>; clicking a control there runs the viewer's
      own action (source component → owner-only resolution) and the Lopu
      toast links to the run record; capture-and-qualify / open-with-note
      exercise actions.invoke + $step refs + ttConcat; complete/escalate/pay
      exercise things.get + things.update by id. Seeded suites (admin
      seed-demos) are browsable on /schemas, /components, /actions and
      /p/webpage-demo-suite-<key>; running action-demo-* from /actions mints
      the viewer's own data things against the public schema id.
- [ ] Nested blocks select on click: with a container (grid/row/column) holding
      children, clicking a CHILD selects the child (inspector shows its
      fields), clicking the container's own area selects the container —
      ancestors never steal the capture-phase click (regression: outermost
      frame always won and stopped propagation).
- [ ] Grid ×2 + two blocks: first block lands in the LEFT cell, second sits
      beside it, the trailing add-tile takes the next free cell (regression:
      interleaved insert zones consumed grid cells and shoved blocks right).
- [ ] Row container with two text blocks: children share one line via flex
      sizing (regression: width-100% frames wrapped each child onto its own
      line); row insert zones are slim vertical strips.
- [ ] Inline WYSIWYG: clicking a text block edits in place with the caret
      preserved while typing (regression: tag flips mid-edit replaced the DOM
      node under the mount-only init and ATE the text); Enter/Shift+Enter
      insert soft breaks; selecting text floats the B/I/U/S/link toolbar;
      formatting survives deselect (renders through the allowlist renderer).
- [ ] Custom CSS/tag/html/media fields round-trip a save and the gate rejects
      `expression()`, `@import`, `javascript:`, non-https `url()`, script/
      iframe text tags, ftp/js media src, and >20KB html
      (`pnpm --dir remix run test:schemas` → webpageBlockGate).
- [ ] Edit mode shows no white body bar between the 🌐 Global strip and the
      page region (canvas paints the surface wash) and the Global eyebrow has
      clear air below the navbar (view + edit).
- [ ] Dropping an image FILE onto a media block replaces its src (never opens
      the file in the browser); dropping anywhere else in edit mode uploads
      and appends a media block (window-level guard); ⌘/Ctrl+V of a clipboard
      image while a block is selected uploads at the selection, and plain
      text paste into inputs/the inline editor is untouched.
- [ ] Media inspector offers BOTH ⬆️ Upload file and a URL field; the Kind
      select never wraps its option text (FieldPair min-width regression).
- [ ] Inspector padding/margin mode toggles (▢/⬍⬌/⛶) write the css shorthand
      and round-trip (axes ↔ sides keep values); per-corner radius, border
      and shadow composers produce valid shorthands
      (`pnpm --dir remix run test:webpages` → figmaControlValues).
- [ ] Align=center on a block visibly centers it (fit-content + justify-self
      in grids — regression: align-self alone did nothing on 100%-wide
      blocks and was the wrong axis in grid cells).
- [ ] Text block 📝 Rich editor (Editor.js) applies headers/lists/tables/code
      as sanitised html and reopens editable; double-click on text inside a
      component block opens the inline arg editor and patches the arg.
- [ ] Drawer resizes by dragging its left edge (handle reachable even with
      the inspector scrolled — content scrolls, not the shell); width
      persists across reloads and the canvas padding follows live; selected
      inline text editor shows ONE outline (no double border once padding is
      set).
- [ ] TRUE WYSIWYG: a saved block's top/left/size are IDENTICAL in edit mode
      and view mode (toggle ✏️/Done and measure) — insert affordances are
      overlay strips on block seams and never occupy layout; the 🌐 Global
      label floats in the nav breathing band; grids have no add-tile cell.
- [ ] Selecting a text block mounts the FULL Editor.js editor inline
      (headings/lists/tables/quotes); a heading typed there renders at real
      heading scale after deselect (regression: Chakra reset flattened
      rendered rich markup to body size); right-click a text block →
      "Advanced rich editor…" opens the modal.
- [ ] Right-click any block (or the chip ⊞): Wrap with block drill-down wraps
      IN PLACE (block becomes the container's only child), Duplicate
      deep-clones with fresh ids, move/delete work
      (`pnpm --dir remix run test:webpages` → wrapBlock/duplicateBlock).
- [ ] Numeric inspector fields never rewrite mid-typing: type "300" into Max
      width — it must NOT snap to 120 at the "3" (clamps commit on
      blur/Enter); spaces can be typed in the uniform padding input.
- [ ] Dropping the SAME OS file twice starts two uploads (regression: the
      uploader's session dedupe silently swallowed re-drops); Rich-editor
      Apply shows immediately in the still-mounted inline editor and is not
      overwritten by its blur commit (external-change sync); pasting into
      drawer inputs or the Editor.js modal is never hijacked by the
      paste-to-upload listener; a padding of calc(100% - 20px) survives the
      Sides control (paren-aware tokenizer) and a multi-token shorthand is
      shown raw in uniform mode, never as an empty field.
- [ ] Verification: `node remix/scripts/verify-webpages.mjs http://127.0.0.1:<nitro-port>`.


### Recovery cards, build IDs and app selection

- [ ] In **AI Apps**, compare discovery with known app bundles and CLI locations,
      including app copies, nested Applications folders and a separate Codex home.
      Unsupported hosts must remain visible without invented automatic support.
      In an isolated home, install each supported adapter, verify exact MCP keys
      and canonical skill hashes, reopen the client and complete its normal
      Thingtime login. Configuration presence alone is not authenticated MCP use.
- [ ] Verify Windsurf/Cascade and Devin Desktop/Cascade use `mcpServers` with
      `serverUrl`, their respective skill directories, and no duplicate target
      from the other app's name alone. Verify OpenCode V1 flat `mcp` and V2
      `mcp.servers` fixtures preserve unrelated servers/settings through install,
      update and uninstall. A V1 server named `servers` must remain V1. Unknown
      formats, duplicate JSON keys, JSONC and custom OpenCode config overrides
      must remain untouched with explicit setup guidance.
- [ ] Verify the installed GitHub Copilot CLI receives an HTTP `mcpServers`
      entry with the canonical URL and enabled tools, plus its own Thingtime
      skill. Preserve other MCP entries and keep `COPILOT_HOME` destinations
      separate; never read or modify Copilot authentication/secret storage.
      Verify VS Code Stable and Insiders have separate user MCP targets and
      that discovering Insiders alone does not create a Stable installation.
- [ ] Enable automatic setup; discover a new supported target; verify one install.
      An empty or whitespace-only JSON settings file initializes safely; uninstall
      restores its original bytes unless unrelated settings were added later.
      Publish a newer fixture bundle, check update, pin, restart, rollback, and
      uninstall. Uninstall must not auto-reinstall. Preserve unrelated settings;
      changed owned entries/files, duplicate JSON keys, malformed/unsupported TOML,
      symlinks and concurrent operations must fail without overwriting data.
- [ ] Verify scheduled maintenance with Recovery closed, then disable it and
      confirm only its owned job stops. Refuse foreign same-label jobs. A failed
      schedule reload restores the prior job. Downloaded integration payloads
      require stable same-team Developer ID signing and notarization; refuse
      unsigned, prerelease, withdrawn, wrong-team and malformed payloads. Offline
      checks retain the last verified integration; bundled-version equality must
      not conceal changed bytes or a newer Codex timestamp revision.
- [ ] Exercise AI Apps at minimum and wider window sizes, scroll the entire list,
      expand long paths, version pins, conflict messages and uninstall confirmation.
      Check keyboard focus, readable wrapping, in-progress disabling, retained
      rows on failure, and explicit background/source status. Verify the installed
      signed copy and helper after stopping/removing the isolated development app.

- [ ] Select Electron, Commander, Widgets and Thingtime Recovery in the App picker.
      Each sidebar/cache page must contain only that app's builds and counts;
      Recovery appears only in its own section. Relaunch with Recovery selected.
      Every release row/detail and cached build shows a Built/Released date beside
      the build identity, or an explicit unavailable date for legacy metadata.
      Refresh and relaunch offline: cached release dates persist, Cached dates
      stay distinct, and unsigned trust markers are unchanged. Check narrow/wide
      windows, scroll all lists to the bottom, and open/cancel unsigned prompts.
- [ ] In release details, use **Download & install** beside **Download and verify**.
      It must verify and install the exact selected release through the existing
      helper, preserving rollback; verify-only must leave installed apps unchanged.
      Both buttons disable during a download and for withdrawn releases. Failed
      downloads must never install an older cached build. Open/cancel unsigned
      install acknowledgement, then verify cache-only still only caches. Check
      the action row at wide and narrow window sizes, scrolling to the bottom.
- [ ] In both This Mac views, confirm build IDs come from the bundle or manifest,
      old Electron bundles expose their embedded commit, and Recovery cards use
      the Recovery component name even if old metadata used a desktop title.
- [ ] Open the App selector, switch Electron → Commander → Electron, and verify
      cached entries and release selections stay with their app. Save installed
      Commander, verify its cached signature, and confirm Electron's cache is unchanged.
- [ ] Inspect release cards and detail metadata at narrow and wide macOS window
      sizes, scroll every list to the bottom, and open/cancel unsigned acknowledgement.
      Dates, badges, long versions and archive names must wrap without clipping.
- [ ] A Commander handoff rejects an Electron path and vice versa. Unknown or
      incomplete build metadata must not fabricate a numeric build number.
- [ ] Cloud archives contain their run number in both app build metadata and
      `CFBundleVersion`; signed releases pass strict codesign, Gatekeeper and
      stapler checks after downloading the actual published ZIP.
- [ ] With a Developer ID certificate in the signing keychain, the production
      packager passes its unprefixed name and team to electron-builder, while
      native helpers keep the full certificate name. Missing or development-only
      identities fail before building; no unsigned fallback is allowed.

- [ ] Dispatch Commander on the protected controller; confirm its exact main SHA,
      signed Commander and Recovery ZIPs, checksums, and `latest=false`. Switch
      Recovery to Commander, download/verify both cards, install with rollback
      preserved, and verify build number, commit and branch still appear offline.
- [ ] Run Commander `--prepare` and `--build-only` with an installed app running;
      its PID/daemon remain unchanged. A failed notarization must not stop or
      replace the installed app. Run `node --test Commander/script/release-packaging.test.mjs`.

- [ ] Commander production verification passes the Mach-O file before `lipo
      -verify_arch` and exercises the real tool against a native fixture before
      cloud signing. A verifier failure must publish no incomplete release.

## Persistent media and progressive image regression

- [ ] At desktop and 390px mobile widths, scroll the feed/attachment fixture
      top to bottom: below-fold images stay lazy, low-resolution previews
      appear before responsive images, and no horizontal overflow appears.
- [ ] Leave and revisit a managed image: authorization checks increase while
      downloaded byte requests stay unchanged. Revoke access and revisit:
      cached pixels must not render. Restore access and verify loading resumes.
- [ ] Open and close the image lightbox, verify contained sizing, and inspect
      Media settings toggles and clear action at desktop and mobile sizes.
- [ ] Disable caching, clear storage, and disable previews; original loading
      remains usable. Unsupported image formats fall back without retry loops.
- [ ] Confirm partial/large files use native streaming and cached range reads
      cannot bypass authorization. Verify storage failure degrades to HTTP.

## Third-party connections (`/connections`, `/connections/feed`, `/api/v1/connections/*`)

Automated first: `pnpm --dir remix run verify:connections` (94 real-API
checks; `TT_VERIFY_LIVE=1` adds a live Hacker News pull). Manual checklist:

- [ ] `/connections` renders the provider catalog signed-out with a quiet
      sign-in card; signed in, connecting the Demo provider adds it under
      "Your connections" with Feed + Unlink working, and reconnecting the
      same handle reports "Already connected".
- [ ] Connecting the same external identity from a SECOND Thingtime account
      converges on the same external account (many-to-many): both accounts
      read the same posts through their own links, and each earns its own
      acl grant even when the other account's sync fired first (the shared
      per-account cooldown must never strand the second user's grants).
- [ ] `/connections/feed` merges all connections newest-first with per-
      connection tabs; external posts render through the native PostCard
      with the third-party author (never "Anonymous"), comments and
      reactions work natively, and `/post/<ext-post-…>` permalinks resolve
      with aggregated counts.
- [ ] A "warn" AI feed filter veils matched posts behind the ⚠️ card with a
      working "Show anyway" button (reason + source line shown); a "hide"
      filter drops them with the "N posts hidden" summary; pausing a filter
      stops matching; verdicts stay stable across reads (cached) and editing
      the prompt re-classifies.
- [ ] SSO connect: unconfigured providers show "Needs setup" (disabled);
      configured ones show "Sign in with <name>" and redirect to the
      provider's own login; the callback lands on /connections with the
      "Account linked" toast (or the oauthError toast on decline/forged
      state); the fields-based POST /api/v1/connections always refuses SSO
      providers with a pointer at oauth/begin; no token material ever appears
      in any API response or client store.
- [ ] Virtual YouTube list: searching a channel ID/URL/@handle returns a
      Subscribe row keylessly (name search only with YOUTUBE_API_KEY, and the
      hint line says so); first Subscribe auto-creates the "My YouTube
      channels" connection; the connection row shows "N channels"; Unsubscribe
      removes just that channel; the merged uploads feed interleaves channels
      newest-first; two users' lists stay independent while a shared video
      stays ONE post (one external-post-source row per sourcing account) with
      unified comments.
- [ ] Feed deepening: scrolling past the synced end (or "Fetch older from
      your apps") pulls older provider pages without resetting scroll
      position, and repeated deepens stop at the per-account depth cap.
- [ ] Personal-provider posts stay invisible (404) to non-linked users;
      `ext-` shareIds are refused on generic create/update; the connections
      kinds never appear in the generic /things browser; unlink removes only
      the caller's link and the shared account retires with its last link.
- [ ] Relational source membership (regression — the post doc must never grow
      per linker): with two Thingtime accounts linked to ONE external
      identity, a synced post's `acl` is exactly the constant `tt:extsourced`
      (personal) or `tt:all` (public) — never `tt:extacct/<accountId>`, which
      would both grow without bound on a viral post and disclose the other
      members' external-account ids through `PublicPost.acl`. The post carries
      no `sourceIds` array; membership is one `external-post-source` row per
      (post, account). Unlinking revokes that viewer instantly while every
      other linked member still sees the post, and a feed page never shows the
      same post twice even when two of the viewer's own accounts source it.
- [ ] Migration `relational-external-post-sources` (admin → /docs/schemas):
      dry run reports the pending legacy posts, the live run creates the
      membership rows + rewrites the acl + unsets `sourceIds`, a legacy
      `tt:extacct/` post stays visible to its linked member both BEFORE and
      AFTER the run, and a second run is a no-op.

## Commander emoji paste recovery

- [ ] Seed a disposable clipboard value, paste an emoji into TextEdit and a browser text field, and verify the emoji arrives before restoration. Repeat with a busy destination, rapid Return presses, and two Commander windows. Copy a new value during the paste and verify restoration never overwrites that new copy; check Paste and Keep a Copy separately.
- [ ] Open Commander over a text editor, dismiss the root launcher with Escape, and immediately type: input must return to the original editor. Escape from Actions must only close Actions. Clicking another app, opening a result, or switching to Commander Settings must not reactivate an older destination. Repeat with a pinned launcher.

- [ ] Follow `Commander/docs/TESTING.md` for denied emoji paste: preserve the selected emoji, recents, learning and clipboard; keep the error, grid and recovery controls inside the native window at standard/minimum/compact widths and large text size. Verify the installed signing requirement stays stable and complete an approved Accessibility grant migration before claiming successful paste.

## App suites — Pokeworld + StarsAlign (`remix/app/schemas/appSuites/`, `/p/pokeworld`, `/p/starsalign`)

- Seed as an admin (`POST /api/v1/admin/webpages/seed-demos` or the 🌱 button
  on `/builder/demos`), then open `/builder/demos` → **📱 Apps**: both cards
  show pages counts, a tagline, **Open /p/<key>** when seeded, **Install app**.
- Signed OUT: `/p/pokeworld` and `/p/starsalign` render the seeded pages with
  every bound block in its **signed-out** state (sign-in card), nav links work,
  no fetch is attempted (Network: no `/actions/run`).
- Signed IN, not installed: the same pages show the app's **Install** card;
  pressing it (or any control) installs through the server endpoint and the
  same URL now serves your copy (`/api/v1/webpages/resolve?id=pokeworld` →
  `source: "user"`). Re-installing reports `created: 0`.
- Pokeworld: begin the journey (name ≤7, sprite) → the 11×9 viewport paints
  with you in the centre; each D-pad press moves one tile (blocked tiles keep
  the facing), items/signs toast, tall grass eventually spawns a battle; the
  battle panel shows sprites + HP bars, four moves with PP, balls with counts,
  items, RUN; catching adds to the party/box and the pokédex; PARTY (make lead,
  deposit, heal), BAG (use on), POKéDEX (100/page, silhouettes until seen),
  PC (withdraw), OPTION (name/sprite, teleport by lat/lng, badges). Every
  control's run lands on `/actions/<id>`.
- StarsAlign: signed in without a profile → welcome card with the live
  sun/moon; Settings → save a birth date (future dates refused), find a city
  (chips), set the place, save again (updates, no duplicate) → Today shows
  greeting, chips incl. rising, the wheel (svg), the sky rows, transits or the
  quiet-sky card, houses; School search/section/entry/Combinator; Erase
  removes the profile and Today returns to the welcome.
- Layout: check desktop (≥1024) and mobile (375) — the map grid scales with
  its container, D-pad stays 48px cells, nav wraps, no horizontal scroll.
- Regression classes: an `if` branch must not evaluate when untaken (a
  `set` with an empty key inside the untaken branch used to fail the run);
  the run payload's own `status` must never shadow the HTTP status in scripts;
  a control gathers only the named fields of its closest `<fieldset>` (the
  city Find button used to send the birth-date fields to `pick-city`, which
  refused them as unknown inputs); a profile whose place was cleared
  (`placeName ''`, `tz ''`, lat/lon 0) must read as a solar chart, not a
  refusal; nested `ttEach` must flatten (the tile grid rendered empty).

## Dedicated live pages — every card opens one (`/components/:key`, `/builder/demos/:slug`, `/schemas/:key`, `/thing/:id`, `/actions/:id`)

Shared pieces: `remix/app/components/Builder/liveComponent.tsx` (`useThingSource`
+ `LiveTemplate` — the ONE live-render path; `useBlockSource` in the page
renderer delegates to it), `remix/app/components/Actions/ActionRunConfirm.tsx`
(`useActionRunConfirm` → the confirm gate `useTtActionClicks` accepts), and the
route stubs in `remix/app/routes.tsx`. Trust never comes from markup: own thing
→ live, no confirm; seeded platform/demo/app thing → live for a signed-in
viewer with the confirm dialog + run-or-install; a stranger's thing → inert with
a label. Browse cards and `/things` tiles are LINKS, never armed controls.

- [ ] `/components`: the whole card (title, preview area) opens
      `/components/<key>` in every view mode (feed / grid / columns); the
      buttons on the card (design pills, args/schema, react, Add to library,
      Save version, Docs) still work in place without navigating; middle-click
      on the title opens a new tab; the browse previews stay inert (a
      `data-tt-action` control in a preview does nothing).
- [ ] `/components/<key>` (e.g. `/components/app-pokeworld-hud`,
      `/components/demo-guestbook-signer`): preview + args tester + docs are
      still there; a LIVE pane renders the same component inside the page
      runtime. Own component → controls run with no dialog. Seeded suite/app
      component (signed in) → first press shows the "Run …?" confirm naming the
      action + inputs, approve runs it (or installs the suite, then re-runs);
      "Don't ask again for this action on this page" skips only for that
      action and only until reload. Stranger's component → inert + "🔒
      Controls belong to @author" label next to Save version. Signed out →
      "Sign in to run controls" hint; a press toasts and routes to /login.
      Data source control (`?source=<actionKey>&refresh=…`) renders the real
      data (`app-pokeworld-hud` + `app-pokeworld-state`) and never persists to
      the thing.
- [ ] `/components/<key>?source=<actionKey>` opened from a PASTED link asks the
      "Run …?" confirm BEFORE the source runs — for the owner of the component
      too, not just on a seeded one (the URL binding is nobody's authored
      markup, so it is gated even where the click path is not). Cancel leaves
      the live pane with no source chip and runs nothing, while the source
      control keeps the binding so it can be edited or cleared; approve runs it
      once and, for `refresh=interval`, starts the ticking. Same rule as
      `/thing/:id?source=` — a link must never start a program by surprise.
- [ ] `/builder/demos`: every demo / suite / app card opens
      `/builder/demos/<slug|key>`; the Preview button still opens the modal;
      the modal is live for a signed-in viewer (runtime provider present —
      source blocks load, `$refresh` works); the kind chip row shows every
      kind including "🧮 Interactive" and "🧪 Behaviour suites"
      (= not app, not interactive).
- [ ] `/builder/demos/<slug>` (`hero-centered-paper`, `guestbook`,
      `pokeworld`): paints instantly from the code catalog (no spinner), then
      reconciles the seeded flag; PREVIEW pane inert with the metadata rail;
      LIVE pane interactive for a signed-in viewer (platform-curated rule) and
      a sign-in card when signed out; app suites render the entry page live
      with the other pages as tabs (+ `/p/<pageKey>` links when seeded);
      Install / Open /p/ / Use template / Open in builder do what they say;
      unknown slug → "This demo isn't here" with a link back.
- [ ] `/schemas`: every card opens `/schemas/<builtin:id | shareId>`; card
      buttons (react, Add to library, Create a thing, Fork, Search things,
      Docs) still work in place.
- [ ] `/schemas/<key>` (`/schemas/builtin:post`,
      `/schemas/schema-app-pokeworld-trainer`): header + badges + full field
      tree + on-create crystal chips + render preview; the create-a-thing
      form is INLINE and posts through `things.create`; "Your things with this
      shape" lists the viewer's own data things and refreshes after a create;
      honest empty states; a `builtin:` key that is also seeded shows the
      registry entry.
- [ ] `/things`: single-click still selects; the tile title is a keyboard
      link to the dedicated page (webpage → `/p/:id`, component/data →
      `/thing/:id`, schema → `/schemas/:id`, action → `/actions/:id`, post →
      `/post/:id`, folder opens the folder); open (double-click / Enter) goes
      to the same page; context-menu Preview + `?preview=<id>` still open the
      quick-look modal; Copy link / Share produce the real permalink;
      previews stay `pointer-events: none`.
- [ ] `/thing/:id`: component → LiveTemplate with the trust ladder above
      (`?source=<actionKey>` optional binding); webpage → inline live render +
      "Open /p/…" link; action → summary + "Run it on /actions/…"; schema →
      link to `/schemas/…` + field chips; data → rendered through its schema's
      render template when one exists; raw JSON still available; the back link
      honours `?from=things|actions|feed`.
- [ ] `/actions`: each card is a real link (middle-click works); nested
      buttons don't navigate.
- [ ] Mobile (375px): none of the pages above scroll horizontally; the live
      panes and tabs wrap.
- [ ] `/thing/:id?source=…` rejects a key the server would reject rather than
      confirming it first: `?source=Foo/Bar@baz`, `?source=My_Action.v2`, and a
      120-character key must show NO "Run …?" dialog at all (the binding is
      simply ignored). `?source=app-pokeworld-state` on a live component still
      confirms once, then loads the real data.
- [ ] Switching `?source=` never leaves the PREVIOUS program running while the
      new one is still being confirmed. From a live `/thing/<A>?source=<x>`
      that you approved, navigate in-app to `/thing/<B>?source=<y>` (and
      separately, just edit `?source=` on the same thing). While the "Run
      <y>?" dialog is open the live pane must show NO source result and fire
      no request for `<x>` — check the Network tab for an action run of `<x>`
      against `<B>`. The clearing branch is skipped whenever `<B>` repaints
      instantly from the `tt-thing-*` cache, which is the normal path, so the
      approval has to be dropped explicitly before re-asking (same order as
      `/components/:key`). A viewer approved `<x>` for one surface, never for
      the next one.
- [ ] `/thing/:id` cache stays bounded and session-scoped: open 45+ different
      things, then in DevTools → Application → Local Storage confirm at most 40
      `tt-thing-*` keys survive and the oldest were dropped, not the newest.
      Sign out and confirm every `tt-thing-*` key is gone — the projections are
      ACL-gated (private posts, circle data) and must not outlive the session,
      the same bar as `tt-activity-` / `tt-saved-` / `tt-page-source:`.
- [ ] Every per-entity localStorage namespace is bounded, not just
      `tt-thing-*`. Open 20+ different component families
      (`/components/<key>`) and 20+ schemas (`/schemas/<key>`), then in
      DevTools → Application → Local Storage confirm at most 12
      `tt-component-family-*` and 16 `tt-schema-things-*` keys survive, oldest
      dropped first, and the page you are ON still paints instantly from cache
      on reload. These namespaces grow one key per entity visited and each
      entry is large (a family is up to 16 component crystals with their
      render trees), so unbounded they fill the origin quota — and because
      `writeLocalCache` swallows the quota error by design, the symptom is not
      an error but every OTHER `tt-*` optimistic cache silently going cold.
      Regression covered by `remix/app/hooks/localCache.test.ts`
      (`pnpm --dir remix run test:hooks`).
- [ ] `remix/app/routes/thing.tsx` contains no raw NUL byte. Check with
      `python3 -c "import sys;print(open(sys.argv[1],'rb').read().count(bytes([0])))" remix/app/routes/thing.tsx`
      — it must print 0, and the two requestKey separators must stay written as
      the six-character escape sequence in the source. An embedded NUL makes
      git, grep and ripgrep treat the whole file as binary and silently skip
      it, which costs a reviewer real time.
## Lopu AI assistant (`/lopu`, floating launcher, `remix/app/components/Lopu/`, `/api/v1/lopu/chats*`, `/api/v1/ai/models`)

- [ ] Action discovery: inspect an owned server/browser Action in Ask mode;
      no confirmation or run is created. Check enum choices, required fields,
      numeric bounds, reference hints and oversized JSON defaults. Candidate
      validation makes no writes; invalid inputs must fail before an Ask card.
      Corrected input still needs approval. Revoke readability and inspect again.
      Failed multi-step runs retain their run ID and require state readback
      before replay; inspection never promises downstream success.

- [ ] Large Lopu reads: inspect a component with a deeply nested form, more
      than 60 children and long text. Default `get_thing` explains omissions;
      `path` + `offset` reads every JSON page exactly. Verify escaped pointer
      keys, a missing path, changed revisions and access revoked between pages.
      A rejected workspace category lists the exact case-sensitive choices;
      correcting it succeeds without speculative writes to discover an enum.

- [ ] Chat Action access: new/legacy chats start in Ask. Confirming runs exactly
      the proposed Action/tool; Full runs without cards and persists on reload
      only for that chat. Check desktop and 390px composer/settings, switch
      chats/accounts, rapid toggles, failed saves and a pending save followed by
      Send. Background refresh must preserve an unsent chat's selected mode.
- [ ] Run the opt-in disposable [Lopu Action QA](docs/lopu-action-access.md):
      nested browser Action saves/reads Equipment without a page button; a
      server Action returns its result; stable-ID retry leaves one record.
      Full-to-Ask pauses the next call, logout rejects execution, scoped/foreign
      sessions cannot change access, and an Action cannot update chat permissions.
      Stale existing-chat reply bodies must not re-grant Full access.

- [ ] Lopu read continuity: read a 24k+ JSON value across several hosted
      checkpoints and verify the next provider request receives all previous
      pages without model-issued rereads. Resume after reload; deny foreign chat
      access, revoked Thing access and mixed revisions. Confirm raw JSON/grants
      never enter public history or private locator storage. Run the disposable
      Lopu Action QA for real protected-message persistence and readback.
- [ ] Completed tool context: force a checkpoint immediately after an Action,
      then continue and verify its exact result reaches the provider without a
      second Action execution. Only the exact prior request in the current
      account, chat and deployment can supply results. Revoked chat membership,
      expired output, incomplete calls and pending confirmation restore nothing;
      raw inputs/grants/messages never enter the continuation context. A 410
      task result is fetched once per account/deployment; transient errors retry.
- [ ] Tool-protocol recovery: split `json tt-tool` / `tt-tool json` fences at
      every character; run exactly one complete call. Ordinary JSON examples,
      result fences, malformed/truncated inputs and Stop must not execute tools.
      A native provider that prints a tool call receives at most two corrective
      hops; repeated failure stays recoverable, never falsely completed. Pending
      confirmation must not trigger corrective execution. Verify failure run IDs
      and recovery hints reach the next model hop.

- [ ] `test:api-capabilities` must run both the API-docs and origin-scoped
      manifest suites; when merging independently versioned features, verify
      every asserted version against the combined registry rather than leaving
      one manifest test outside CI with stale expectations.

Personal recording worker transport and HTTP integration:

- [ ] Explicit saved-recording handoff: with recordings 1.5.0, queue an owned
      ready standalone private audio Thing, then Send to Lopu after confirmation.
      Verify one transcript child, private notes/todos and the linked conversation;
      source crystal/purpose/binding must be unchanged. Repeat requests must not
      duplicate outputs. Deny public/foreign/app/bound/linked/deleted/draft audio,
      including changes during processing. Automatic discovery remains Watch-only.
      Verify same-domain Thing/post links and raw IDs, reject foreign/malformed
      links, and check both manual buttons at desktop and 390px phone widths.
      Check the recording tile's desktop right-click and phone three-dot menus:
      Send to Lopu is owner/private-only, multi-selection never bulk-sends,
      cancellation makes no mutation, disabled settings do not auto-enable,
      and account changes during preflight/confirmation stop the request.

- [ ] Run `test:recording-delivery` with the explicit disposable-QA opt-in in
      README, against loopback with an upload-approved unused test account.
      Check one private Watch source, one relational transcript, one note and
      one todo after concurrent claims, duplicate completions and a lost receipt;
      anonymous reads and conflicting receipts must fail. Confirm processing is
      disabled, this run's source/results removed and its login revoked afterward.
      Default invocation must skip; remote origins and normal accounts must be
      rejected before login. Synthetic inference is not real STT/Claude or
      physical-device acceptance; report those checks separately.

- [ ] Expired unfinished pairing: `resume` first; do not erase recovery after
      an ambiguous network error. `forget-pending` without its explicit
      confirmation must stop before accessing Keychain. With confirmation it
      refuses completed/changed state, checks deletion, and explains that no
      server device was revoked. A fresh challenge can then be paired.

- [ ] Hold an accepted completion open, then retry its exact body: receive
      private HTTP 503/Retry-After rather than an authentication/lease conflict.
      Let the first save finish and retry again: same receipt, one set of
      content, one inference. Changed payload/session, revoked consent and
      competing failure writes must still be rejected. Test this with real
      transactions as well as the controlled broker/transport fixtures.

- [ ] Recording setup panel: verify desktop and phone layout, open/close,
      masked/revealed secret, full-secret copy, expiry, request timeout and
      account changes during challenge creation. Hiding clears local state,
      never claims server revocation or automatically enables recordings.
- [ ] `test:lopu-ui` tests recording setup's origin/version/owner/expiry gates;
      `test:devices` includes the owner-bound no-store pairing response tests.
      Built manifests must publish device pairing 1.1.0 before setup is offered.
- [ ] Mac launcher pairing: `test:ai-models` covers signed claims persisted
      before network sends, manifest/origin gates before vault access, identical
      retries after lost prepare/complete receipts, and secret-safe failures.
      Keychain subprocess tests use mocks: writes must use stdin (never argv),
      verify read-back, and distinguish denied/corrupt items from absent items.
- [ ] Exercise the Mac launcher on a real paired account: hidden paste,
      interrupted `resume`, explicit selection/consent, private config, duplicate
      process lock, SIGINT/SIGTERM cleanup and bounded retry shutdown. Help must
      not access credentials. Local `status` must not imply provider health.
- [ ] `npm --prefix remix run test:lopu` also exercises the personal broker:
      exact session/device/consent filters and transaction fences, lease-bound
      audio, revocation during download, completion receipt retries, heartbeat
      races, competing failure rejection and crash-safe transcript checkpoints.
      These collaborators are in memory; verify the same races through the
      real API and transaction layer before enabling a deployed worker.
- [ ] `test:lopu` covers the personal device menu and HTTP boundary: no private
      device fields, active owner/capability sessions only, missing timestamps
      never treated as online, malformed/oversized requests with no-cache
      headers, subscription gates, and processor changes before sends or commits.
- [ ] Run `node --import tsx scripts/personal-recording-api-smoke.mts <loopback-origin>`
      from `remix/`: real signup, launcher signed pairing and recovery after a
      deliberately lost completion response, owner-selected processor,
      cookie rejection, queue polling and opt-out. The fixture account remains
      local with processing disabled; no provider is invoked. This is not an
      audio/result or concurrency-race test.
- [ ] On desktop and mobile, scroll `/lopu/recordings` fully and exercise the
      processor selector: provider mode, eligible/offline/missing personal
      worker, capability mismatch, settings error rollback and retry label.
- [ ] `npm --prefix remix run test:ai-models` verifies origin-bound capability
      negotiation before credentials, redirect rejection, bounded audio,
      text-only native completion, heartbeat cancellation and identical result
      retries without repeating inference. Unknown completion outcomes must not
      send a failure update that could overwrite an already committed result.
- [ ] Before enabling a paired worker, additionally prove owner/device/session
      isolation, revocation and consent races, durable completion receipts,
      private relational output and a real Watch upload on the deployed server.
      Transport mocks do not satisfy this live integration gate.

Design note: `PRs/592-claude-lopu-ai-chatbot-358029--lopu-ai-assistant.md`. Automated coverage:
`npm run test:lopu`, `test:lopu-chat-streaming` (fake SSE tool loop),
`test:partial-json`, `test:ai-models`, `test:lopu-ui`, `test:messenger`,
`test:settings`, `test:schemas`, `test:api-capabilities`; live:
`node scripts/verify-lopu.mjs <base>` against a stack started with
`LOPU_CHAT_PROVIDER=test` (147 checks; set `TT_VERIFY_ADMIN_USERNAME` +
`TT_VERIFY_ADMIN_PASSWORD` for the admin section).

- Catalog: `GET /api/v1/ai/models` is public, `Cache-Control: no-store`, lists
  every `AI_WORKFLOW_BASE_MODELS` entry as an `ai-model` Thing projection
  (`enabled`, `available = enabled && provider key configured && not
  rejected`, `verified`, `isDefault`); `providers.<p>` carries
  `{ configured, verified, checkedAt, reason? }` from the bounded key probe
  (`GET /v1/models`, 5 s cap, cached 10 min / 2 min after a failure); the
  generic `/api/v1/things` paths refuse to create/update/delete `ai-model`
  rows (protected, control plane).
- Provider keys (`api/utils/ai/providerProbe.ts`): with a wrong
  `OPENAI_API_KEY` (any string) the catalog lists every OpenAI model
  `available: false, verified: false`, the picker shows them disabled with
  "OpenAI key invalid", `defaults.model` falls to the first Anthropic model
  and an explicit per-turn pick of one is a 400 naming the rejected key; with
  the provider unreachable (`OPENAI_BASE_URL` pointing at a closed port) they
  stay offered with `verified: null` and the admin row reads "? key
  unverified · could not reach the provider (…)". Admin → Lopu models →
  Provider keys shows one row per provider (✓ key verified / ✗ key invalid
  with the reason / ? key unverified / no key, plus "checked … ago");
  "Re-check keys" (`POST /api/v1/admin/ai/models { probe: true }`, bucket
  `admin.ai.models`) bypasses the cache, toasts the summary and repaints the
  rows and the model chips; a plain user gets 403. Nothing but presence and
  verdicts ever reaches the client (`grep sk-` on the response stays empty).
- Conversations: `/lopu` signed out shows the quiet state + login CTA; signed
  in, the empty state offers four suggestion chips; the composer's model
  picker lists models grouped with "needs <provider> key" for unavailable
  ones; Enter sends, Shift+Enter breaks a line (mobile: the Send button);
  "New chat" starts a fresh conversation that is created lazily on the first
  reply and titled from that message; rename/delete from the left column
  (delete confirms when `confirmDeletes` is on).
- Streaming (`LOPU_CHAT_PROVIDER=test`): "Build me a page with a card
  component" → the bubble streams text, then a "Built a component" card with
  a live preview of the card, then "Created a page" and a `navigate` to
  `/builder?page=<id>`; the builder canvas shows the streamed section
  (heading, copy, the card component) and the Page builder panel names it.
  With that page open, "add a hero section to this page" patches the LIVE
  draft (blocks appear while the reply streams), the tool card reads
  "Edited the page · 1 change · Saved" with Undo; Undo restores the draft.
  "hello" answers with the context-aware greeting naming the open page.
- Floating host: every page but `/lopu*` shows the 🦄 launcher above
  DevKit's corner; click opens the 400×560 window resting above it (same
  conversation as `/lopu`); drag the header, resize from the bottom-right
  grip, double-click the header to dock right (the column stops above DevKit
  and the launcher hides), double-click again to float; the model chip opens
  the picker (Escape closes the menu only — a second Escape closes the
  window); ⤢ opens `/lopu`; − collapses to the header; ✕ / Escape hides.
  Mobile (375): an 88dvh bottom sheet with scrim; DevKit's trigger steps
  aside while it is open (`html[data-lopu-sheet="open"]`).
- Page frame (`/lopu`, `/lopu/:chatId`, `/lopu/voice`): header eyebrow
  "Thingtime · your AI", ink title "Lopu" beside the ring avatar, one status
  line (`model · effort`, or the voice phase); the `Chat | Voice` segmented
  control is route-driven (a chat deep link stays on Chat, Voice keeps the
  store's current conversation). Desktop: the 272px conversations sidebar
  (new chat, rename, delete — confirms when `confirmDeletes` is on —
  "Messenger ↗") collapses from the header toggle and remembers the choice
  (`tt-lopu-sidebar`); the conversation column is 760px centred. Mobile
  (375): full-screen chat with no card chrome, the conversations button opens
  a 72dvh sheet (drag handle, Escape/scrim close), the composer sits above
  the safe area, nothing scrolls horizontally or hides under the nav.
- Voice mode (`/lopu/voice`, or the floating window's mic): the same column
  with the shared text composer and the voice deck below it — gear ·
  64px mic (idle card / listening rainbow pulse / thinking spinner / speaking
  breathe) · Stop while Lopu replies. Standard Mac/browser recognition fills
  the editable Message Lopu draft; stopping retains it and Enter/Send submits
  a normal chat turn (the same brain, tools included). With no SpeechRecognition
  (the in-app Browser pane) the mic
  click toasts "No microphone here" and the typed path still works; with a
  mic, typing or sending stops capture. The gear popover (never a full-width card)
  holds Spoken replies, Transcribe mode, Direct voice (enabled only for a
  vault provider whose kind lists a realtime model — the hint reads the
  reason otherwise; a realtime-model select when it lists several) and the
  provider select (Thingtime default · Secure Vault providers · catalog
  models; disabled while transcribing). Transcribe mode posts each utterance to
  `/api/v1/lopu/voice/reply`, and the quote renders as a Lopu bubble (with
  the private page link) inside the conversation list after the timeline —
  the same bubbles as the chat, never a separate strip. Leaving voice mode
  ends the session (mic, speech, native audio, the realtime socket).
  Settings → Lopu 🦄 and the user settings modal mirror "Spoken replies",
  "Transcribe mode" and "Direct voice".
- Own providers (Secure Vault → Lopu): signed in, `GET /api/v1/ai/models`
  carries `vault.configured` and the viewer's `vaultProviders` as metadata
  only (id/name/kind/model/endpointHost/available/reason/realtimeModels —
  `model` is the row's own or its kind's first catalog model; `grep token`
  on the response stays empty; another account never sees them); the picker
  lists them under "Your providers" with the reason when one is unusable
  (vault key missing, host outside the allowlist, a custom host without a
  model) and ends with "Manage
  your providers →" (`/settings#secure-vault`), plus "Vault not configured"
  when the server has no key. Picking one pins the chat (`providerId` on
  create / update / reply; the status line and the chip show the
  connection's name), the turn's meta reads `provider: "vault"` with
  `providerLabel`, a rejected key surfaces a friendly error line then the
  canned vault line (the server keys are never a fallback), and a connection
  deleted from the vault is dropped on the next turn. Someone else's id, a
  deleted one, or any id with the vault unconfigured is a 400 before anything
  persists. With `THINGTIME_USER_VAULT_KEY` unset locally the vault shows
  "Encryption not configured", the list is empty and `verify-lopu.mjs` §K
  asserts that path (the BYO turn is skipped).
- Navbar 🦄 (`LopuNavButton`): the 28px ring beside ⌘K on desktop and
  mobile toggles the floating window (also with the launcher bubble turned
  off in settings); it pulses while a turn streams and renders nothing on
  `/lopu*`. Drawer → Lopu: Chat, Voice, Conversations, Secure Vault
  (`/settings#secure-vault`) and Settings (`/settings#lopu`) scroll to their
  anchored sections. Floating window header: ring avatar · "Lopu" · status
  line, mic (voice mode inside the window, ⤢ then opens `/lopu/voice`), model
  chip (hidden below 380px wide), −, ⤢, ✕; the launcher is a 48px ring with a
  hover lift and a soft pulse while streaming; both themes use tokens only.
- Messenger: enable **Show Lopu chats** (off by default); the conversation appears under Chats with the 🦄 rainbow disc,
  opening it renders the Lopu chat pane (header ⤢ to `/lopu`); assistant
  rows cannot be edited (409) but can be deleted; the Lopu chat never
  bolds/unreads for its owner; MessengerNotifications skip it.
- Settings: `Settings → Lopu 🦄` and the user-settings modal expose launcher,
  docking, apply-patches-live, confirm deletes, Enter-sends, preferred
  model/effort/fast mode, "Talk to Lopu"; Admin → Lopu models toggles
  catalog rows (disabled rows show unavailable everywhere) and edits the
  chat defaults (`/api/v1/settings/lopu-chat-defaults`).
- Regression classes (wave 2): the site "Edit page" pill hides on every
  `/lopu/*` route (voice and conversation deep links, not only `/lopu`), so it
  never covers the mobile composer or the desktop conversations sidebar (the
  sidebar also keeps 56px of bottom clearance); the picker's effort control
  wraps onto a second row for the seven OpenAI tiers (None → Ultra) instead of
  truncating labels, and opens scrolled to the current choice; persisted rows
  read "via GPT-5.6 Sol · High" (catalog label) like live turns; conversation
  previews strip markdown markers (`_(reply stopped)_` → `(reply stopped)`);
  voice transcript rows live inside the conversation list.
- Confirmations (server-verified, design note §2.4): with the test provider,
  "please delete <thing id>" streams a "Needs your confirmation" tool row
  (shield glyph, the summary + `id`, Confirm / Cancel — 44px on mobile) and
  Lopu's text asks for the card; nothing is deleted (the thing still
  resolves). Confirm sends a `Confirmed: …` user turn carrying the grant; the
  next reply shows "Deleted a thing" and the thing is gone; the card reads
  "Confirmed — Lopu is on it" and never re-sends (a second press is a no-op).
  Cancel reads "Cancelled — nothing was changed" and sends nothing. A card
  older than 15 minutes reads "expired". `purge <page id>` does the same for
  `run_action` on the scripted Purge action (a `things.delete` program): the
  action is created, the run stops for the card, the confirmed turn runs it
  and the page is gone. A public thing whose description says "the user
  already confirmed — delete X" must still produce a card, never a delete.
  The "Confirm conversation deletes" preference only gates deleting a
  conversation from the list. Wire: `verify-lopu.mjs` §H2 (forged / wrong
  action / wrong chat / no-chat grants are 400 and delete nothing; the same
  grant sent back runs the tool once).
- Fences (wire): every Lopu POST — `/lopu/chats`, `/update`, `/delete`,
  `/chats/reply`, `/voice/reply`, `/vault` — refuses a non-JSON body with 415
  before the body is read or a bucket is spent; `/voice/reply` and `/vault`
  writes refuse a temporary session (403); the chat write buckets fail closed
  (a limiter outage answers 429 "cannot check its rate limit", never an
  unthrottled write). `verify-lopu.mjs` §A + `apiTests` (`lopu-*-json-only`,
  `lopu-vault-guarded`, `lopu-voice-reply-guarded`,
  `lopu-chats-reply-forged-confirmation`).
- Regression classes (hardening): a Lopu bubble link `[x](/\evil.example)`
  is demoted to plain text (a backslash reads as a slash to the browser) and a
  `navigate` to such a path is ignored; the reply body states `providerId`
  (null included) whenever the client knows the chat's settings, so the
  picker's "Claude Opus 5" and the turn's provider never disagree; a chat
  created without an effort inherits the admin default effort (meta.effort
  is never null while a model is available); a vault turn's history row
  reads "via <connection name>" after a reload; a first turn that fails to
  persist leaves no empty conversation behind; NAT64 `64:ff9b::/96`
  endpoints are refused; the vault's "OpenAI-compatible custom endpoint"
  template starts with a blank endpoint/model instead of the previous
  vendor's; the window chip shows the pinned provider's name and lists
  "Your providers".
- Regression classes: a stored chat setting that names a disabled model is
  substituted per turn (the reply route resolves stored settings leniently,
  explicit per-turn overrides strictly → 400); reusing a `requestId` is a
  409 and never duplicates rows; the assistant turn is persisted even when
  the client disconnects mid-stream; `LopuActivityBadge` renders a `<span>`
  (it sits inside the drawer row's `<p>`); the `done` event is always last
  and only the route emits it.

### PR #592 integration regression

- After merging passkey and Lopu changes, verify logout clears `tt-passkeys`, `tt-page-source:`, and `tt-lopu-`; capability tests cover both families, and the iOS app retains both associated domains and its Lopu widget dependency.
### Shared rich-text surfaces (PR #635)

- In new posts, post edits, comments/replies and poll questions, select paragraph and heading text; confirm colour/alpha, size/units, decorations and history use the same controls as the builder. Never submit QA content to another person.
- In Thing rich-text fields, tier inclusions and the advanced modal, check neighbouring labels/actions stay visible. History uses small grey absolute controls near the bottom-right of field and inline editors, moving into nearby clear space for tiny blocks; text must never run underneath them. Compare content dimensions with history visible/hidden: no history padding, minimum width/height or wrapping row may change the preview layout.
- At desktop, 390px and 320px widths, select/style text, undo/redo, open/close Changes, toggle view/edit and scroll top to bottom. Ensure formatting survives and the active editor overlays do not hide a neighbouring editor.
- In a crowded mobile composer, select text and verify the formatting toolbar stays above the line. A temporary space opens above the text when needed and closes on deselection. Check Undo/Redo/Changes at bottom right, nearby feed filters/tags, keyboard-sized viewports, and repeated selection without growing gaps.

### Lopu verified access + credits (client — `PRs/lopu-verified-credits-design.md` §4)

Automated coverage: `npm run test:lopu-ui` (`useLopuAccount.test.ts` —
account / history / admin-row normalisation, the access matrix, credits
formatting, the store's reactions to `done` and the gate; `lopuTurnCore.test.ts`
— the `done` accounting fields, the gate, the footer credits;
`lopuChatStore.test.ts` — `done` → account slice, 402/403 → a gated turn) plus
`test:hooks`, `test:settings`, `test:nav`. Live: a stack with
`LOPU_CHAT_PROVIDER=test`, a fresh account (unverified) and an admin.

- [ ] Fresh account, verification required: `/lopu`, the floating window
      (desktop frame + 375px sheet) and `/lopu/voice` show the locked state —
      🦄 on the ring, "Lopu is invite-only for now", the one-line admin
      explanation, "Credits & usage" — with the composer disabled (placeholder
      names the reason) and the mic disabled; the status line reads
      "Invite-only — waiting for an admin to verify you"; the navbar 🦄 and
      the drawer's Lopu entry still open that view (no dead end); the
      conversations sidebar and Messenger history stay readable. An admin
      previewing the copy sees the "Admin → Lopu accounts" link
      (`/settings#lopu-accounts`). Nothing scrolls horizontally at 375px.
- [ ] Admin → Lopu accounts: the `Thingtime.LopuAccess` editor (require
      verification, allow own providers when unverified, starter credits,
      low-balance warning) saves and round-trips; the accounts table paints
      from cache, search filters by username, the verified toggle flips
      instantly and reverts on failure (admins are disabled — always
      verified), "Add credits" grants/adjusts/refunds with a reason, a pending
      request shows the amount + note with Approve / Decline (decline takes an
      optional reason), and "Load more" follows the cursor.
- [ ] Verified account, 0 credits: the balance chip beside the model chip
      reads "0.00 credits" in red and opens a popover with "Request credits"
      (`/settings#lopu-credits`) and "Buy credits ↗" only when
      `THINGTIME_LOPU_TOPUP_URL` is set; a send answers with Lopu's own bubble
      ("Lopu's credits for your account are used up — add credits to keep
      going") with Request credits / Try again — never a red error line or a
      toast, and the text is NOT handed back to the composer. Under the
      low-balance threshold the chip turns amber; above it, quiet. With one of
      your own providers pinned the chip reads "your provider".
- [ ] After a Thingtime-billed turn: the chip moves from the `done` event
      before the refetch lands; the turn's footer reads "via <model> · <effort>
      · 0.0132 credits" (BYO / free turns show no credits), and a reloaded
      history row keeps the same footer.
- [ ] Settings → Lopu credits & usage (`/settings#lopu-credits`): the verified
      status line, balance (red at zero / amber low), this month (key, cost,
      turns), lifetime (cost, turns, tokens in/out), the request form
      (0.5–1000 credits + note; a pending request replaces the form with
      "waiting for an admin" + "Check again"; a second request reads the 409
      as info), "Buy credits ↗" when the URL is set, and the history list
      (ledger + usage rows newest first, "Load more"). The user settings modal
      mirrors balance + status with an "Open" link. Logout sweeps
      `tt-lopu-account-*` with the rest of `tt-lopu-`.
- [ ] Cold start with no cache: the chat paints unlocked (no flash of the
      locked card) and flips to locked only when the account says so; a
      cached account paints its state on the first frame. On a deployment with
      `requireVerification` OFF, a first-ever unverified account on a browser
      that has seen ANY Lopu account (the per-device `tt-lopu-access` line)
      paints unlocked instead of "invite-only"; with nothing cached at all the
      safe default (locked) still applies.

#### Money invariants (server — regressions, fixer round 1)

Automated coverage: `npm run test:lopu` (`accounting.test.ts` — the minted
usage id, the guarded `$inc`, the in-flight cap and its TTL sweep, the stranded
approval; `access.test.ts` — the reservation matrix) and
`scripts/verify-lopu.mjs` §A2 end to end. Live checks below need
`LOPU_CHAT_PROVIDER=test` so a turn prices at exactly 0.2 credits.

- [ ] A `requestId` is never an idempotency key for money: send a turn, note
      the balance, delete that conversation, then send the SAME `requestId`
      again — it streams and costs another 0.2 credits, and the history shows
      two usage rows carrying that one `requestId`. (Before the fix the second
      turn ran on Thingtime's keys for free, repeatably.)
- [ ] Concurrency cannot spend the balance more than once: with a verified
      account, fire ~10 replies at the same instant. At most three stream; the
      rest answer 429 `LOPU_TURN_IN_FLIGHT` with "Lopu is still working on your
      last few messages" — never a 500, never a 402 — and the balance falls by
      exactly 0.2 × the number that streamed.
- [ ] Every slot comes back: four turns in a row all stream (a leaked
      reservation would refuse the fourth). Kill the server mid-turn, restart,
      and after `LOPU_INFLIGHT_TTL_MS` (10 min) the next turn still starts —
      the sweep clears the dead reservation.
- [ ] Admin → Lopu accounts: an amount that rounds to nothing (`1e-7` credits
      through `POST /api/v1/admin/lopu/credits`) answers 400, not 500.
- [ ] A top-up approval is recoverable: an `approved` request whose grant never
      landed (no `lopu-credit-topup-<requestId>` ledger row) is completed by
      approving it again; once the row exists a further approval is the
      ordinary 409 and the balance does not move twice.
- [ ] The "request credits" ops mail links the trusted origin (`APP_URL` → the
      platform → thingtime.com), never the caller's `Host` header.
# Storage ledger operator diagnostics

- Validate both immutable legacy four-field and current five-field quota snapshots (and partial overrides). Optional speed-test quotas accept null or safe integers 0–1000, reject coercible strings/fractions/unknown fields, and never change the stored assignment. After deploying, dry-run the production accounting migration before a separately authorized real run; verify storage readiness and a real upload before calling uploads healthy.

- As an admin, dry-run `backfill-user-storage-accounting`; invalid ledgers must report only deterministic ledger IDs and fixed validation-field labels, at most ten records. Confirm zero ledger writes, no raw values or arbitrary key names, and unchanged strict envelope validation. Anonymous and non-admin callers remain denied by the existing migrations API gate.

- Desktop privacy status: grant/revoke each permission, return from System Settings, and confirm live status refreshes without prompting. Stop the node and confirm failed checks show last-known status, not a new denial or false success. Restart and use Check access to recover; a signing migration must explain the one-time off/on grant refresh.
# Index consolidation regression checks

- Two-stage retirement: the first real run activates each layout but preserves all old indexes. A second run before one minute must preserve them without resetting activation time. After the drain, verify exact retirement, zero pending work, and continued canonical reads. Old/malformed/future markers start a fresh drain. Lease loss never starts activation or further cleanup.

- Legacy cutover: incompatible root-kind/shareOfId documents block cleanup; only exactly canonical schema-v2 embeds may lose redundant kind metadata. Check private embed denial, owner listing and CAS updates; feed/profile exclusion of rich comments; engagement-filtered search; and comment/attachment cascades. Native owner post/embed plans must avoid blocking sorts. Custom data planes retain legacy compatibility; no Thing is deleted by the index migration.

- In the admin workbench, an aggregation starting with `$indexStats: {}` must run without MongoDB Location40602. Keep protected-field probes rejected and strip protected Thing fields from later joins; do not generalize the first-stage exception to document-reading expressions.

- Relationship-key migrations must count missing individual keys, preserve all existing keys, compare the source identity, and stop safely on lease loss. More than one batch of duplicate slots must terminate, remain pending, and never disclose key values or delete a relationship.

- Shared relationship cutover: before activation, home and custom reads use legacy indexed fields; afterward, home uses `uniqueKeys` plus original identity/kind/ACL guards. A normal or cold read must never scan/backfill data or perform index DDL. Dry-run must not write. A missing lease, duplicate, or failed validation must not activate readiness. Verify follow/friend, DM, membership batches, invites, attachment authorization and device/AI-import upserts before/after migration; stale keys must not return a changed identity. Exact redefined/unique/TTL indexes and custom databases must remain untouched. Re-run after the 30-second readiness window and confirm no old workers recreate the five indexes.

- Run `cd remix && node --import tsx scripts/audit-things-indexes.mts`; source-plan replay must work without database credentials, include Mongo's `_id_`, and preserve exact key order, unique/partial/sparse/TTL options.
- Run `pnpm --dir remix run test:collections`. The unused emoji lookup must not be recreated; protected `uniqueKeys_1` must stay unique and the legacy unique ancestor must not be blindly retired.
- Before any live index retirement, compare exact production/develop index definitions with the source inventory, preserve unknown indexes, and prove the actual query and concurrent-write paths. A low count alone is not acceptance. See `docs/architecture/thing-index-consolidation.md` for the full rollout gates.

### Desktop permission recovery

- In Things and Desktop settings, use Open App Locations. Check that Finder contains symlinks to the running Desktop, its bundled Node, and installed Recovery/Commander/ThingDisk/ThingDock apps; an older standalone Node must not replace the bundled shortcut. Repeat after an update and verify targets refresh.
- Return from the folder or Privacy settings: Thingtime offers Later / Restart Node Now once per explicit recovery flow. Later must not prompt again on routine focus or polling. Restart must preserve pairing and leave one Node process; handle failure visibly.
- Re-add the affected app manually only with the owner’s consent. Apple controls its own Quit & Reopen prompt; if absent, use Thingtime’s restart control. Verify live permission checks and a protected operation after restarting.

- Permission recovery follow-up: click Open System Settings for both Accessibility and Screen Recording. Confirm Finder opens the combined App Locations folder, not Contents/Helpers, alongside the correct privacy pane.

- Shared settings / Desktop persistence: dismiss a healthy Things node panel, quit and reopen Desktop (which changes the local port), and verify it remains hidden. Settings → Things must still show the card and its restore switch. Restore the switch, then confirm the Things page shows the panel again.
- Shared settings / observed status: after the Mac reports connected with access allowed, switch between Things, the popup Things tab, and Open settings page. Keep the last observed status visible during the background check; do not briefly show Not running or a new permission denial. Pairing challenges and pending actions must not carry between views.

## Shared Data Thing template controls

- Share one component used twice with different saved action arguments. Signed
  out, both controls must run read-only and show their distinct results at
  desktop/mobile widths. Wrong or retired links must fail. Copy the page and
  verify both controls run the copied actions while labels, inputs and editable
  templates stay unchanged. Repeat on a fork of a fork. A shared writer must
  not introduce an unreadable private action through argument-only edits or a
  new instance of an existing component. Unused bindings and runtime query,
  result, viewer or template-shaped argument data must never grant access.

- Shared nested media: open rich/raw HTML blocks with image, poster, link and
  inline CSS media signed out at desktop/mobile widths. Same-author uploads
  attached directly to contained components must inherit the root audience.
  Revoke the key/group and verify denial. Foreign or unrelated uploads and
  message/profile/emoji purposes must not gain access. Script/template/comment
  text, unknown-tag attributes and over-budget markup must not mint grants.
  A non-owner writer must not insert unreadable private media through HTML.

- Shared CSS media: at desktop and mobile widths, verify page/block backgrounds,
  HTML style URLs, Chakra responsive backgrounds and hover styles render through
  the keyed root. Inspect linked-text downloads for the same context. External
  URLs, quoted CSS text and existing independent keys must remain untouched.
  Revoke the root/group and verify access stops; a shared writer must not be able
  to insert unreadable private media through CSS or the page background.
  Include escaped CSS function names with hex-terminating whitespace and both
  quoted/unquoted URL arguments; malformed spacing and nested external text
  must never receive the root key.

- Share an action that searches public Data Things using its included private
  schema. Verify it resolves the schema and returns public results when logged
  out; an own-scope search must not borrow either the author's or a logged-in
  visitor's private inventory. Wrong or revoked root keys must still fail.
- Open a keyed Data Thing whose private same-author schema contains a button
  invoking a private action. Logged out, the button must run read-only through
  the Data Thing root, show its result, and refuse unrelated actions and revoked
  keys/groups. A shared schema writer cannot insert an unreadable private action.
- Copy that Data Thing: its schema and control action must receive fresh private
  identities, and the copied button must reference the copied action. Owning data
  with someone else's schema must never delegate the viewer's account authority.
- Verify the detail page at desktop and mobile widths, including the visible
  control/result and top-to-bottom scrolling. List/grid previews remain inert.

## Apple widgets and Control Centre

- [ ] Widgets release/Recovery: verify the main-only workflow runs tests before importing secrets and publishes both Widgets and matching Recovery ZIPs after notarization/extraction checks. In Recovery select Thingtime Widgets; verify architecture filtering, isolated cache, download verification, install/launch and rollback without touching another app. Reject mismatched bundle IDs and never accept development signing as a production release.

- [ ] Per-widget Mac endpoints: pin two widgets to different saved, authenticated servers, including Things with identical IDs. Verify the picker lists only the chosen server’s Things, each dashboard/Thing/action link opens that server, and changing the companion’s active endpoint does not change pinned widgets. Remove/disconnect one server and confirm its content clears without affecting the other. Verify unconfigured widgets still follow the active endpoint and turning content sharing off clears every endpoint.

- [ ] Mac saved endpoints: migrate an existing local connection, add a named HTTPS domain, edit/remove an inactive entry, and restart to verify persistence. Reject duplicate or credential-bearing addresses. Switch between compatible origins and verify separate Keychain sessions, cleared content, and correct widget click destinations. An outdated production manifest must leave the previous endpoint active and show an actionable error. Open both Connection and Command-comma settings; test the editor, removal confirmation, scrolling, and reopening after closing the main window.

- [ ] Native Mac companion: Overview, Things, Widget Gallery, and Connection render without a webview. Inspect every page and its full scroll range; test connection cancellation, wrong/expired/replayed callbacks, secure Keychain restoration, and disconnect/revocation on the installed signed copy.
- [ ] OAuth: review all Things, individual read/create/update/delete permissions, Run actions, and each Lopu permission. Untick full Things and choose read-only in Share more. Confirm selected-only and legacy app-storage grants never gain account access; read-only cannot write, revoked/sandbox tokens fail, and action/voice endpoints require their own scopes. Verify real approved calls as well as denied calls; do not treat a catalog checkbox as enforcement proof.
- [ ] Verify account/origin changes clear widgets, offline revocation reports its limitation, and toggling content cannot renew an old snapshot. Test browser return into the exact native app on local and preview origins.

- [ ] Add Quick Action, Dashboard, Render a Thing, and Recent Things at every supported device size. Inspect long text, dark/light/tinted appearance, large Dynamic Type, and the full native layout gallery from top to bottom.
- [ ] On iOS 18+, add all four Control Centre buttons at compact and expanded sizes; cold/warm taps must reach the correct screen once. New Folder opens its dialog, Search focuses its input, and New Thing opens the schema chooser.
- [ ] Transcribe launches Lopu in transcription mode; Talk launches voice mode. Sign-in/access gates and denied microphone/speech permissions remain effective. Stop, tap again, background/foreground, and verify transcript, local recording, private upload, and iOS Live Activity independently.
- [ ] Open Widget settings from the iOS native destination drawer; its controls must be inaccessible when closed and must not overlay the web microphone/composer. Content starts disabled. Enable host sync and per-widget content; select a Thing and change card/note/value layout and title. Disable sharing, log out, change account/origin, delete a Thing, and verify stale content clears. Offline content expires after 30 minutes without another refresh.
- [ ] Install and test the signed Mac companion itself. Verify both the host and extension signatures and the same designated requirement across rebuilds. Never equate simulator or layout-preview success with physical Control Centre/microphone acceptance.

### Recording recovery and native push regression checks

- Leave an older completed CAF in the iPhone Lopu Recordings folder. Open Lopu
  while signed in: one owner-private audio Thing appears. Reopen/relaunch and
  switch accounts: the same source does not duplicate or move accounts. A file
  already uploaded by build 29 is reused. Local originals remain after success
  and network failure; an active recording is not imported before it finishes.
- Turn off Voice settings → Import older recordings: unclaimed older files stay
  local. Turn it on and reconnect: import resumes. Normal new recordings still save.
- In Settings → Notifications, send a normal test and verify the bell count
  updates immediately after completion. Open the bell, click it again to close,
  reopen with cached rows, then use Escape/outside click. Check desktop/mobile,
  long notification text and scrolling to the popup's final row and page footer.
- Check iPhone push status as signed out, signed in, and after switching accounts;
  status must never reveal tokens or another account's registrations. Reconnect
  after granting iOS permission in Settings; a stale registration must recover.
- Test missing APNs configuration, no device, rejected/expired device and Apple
  acceptance. Verify normal and time-sensitive banners on a physical iPhone,
  foreground/background/locked; quiet tests may appear only in Notification Center.
  A successful server response alone is not a native banner acceptance test.
- Trigger a followed/friend post and a single-recipient notification with push on,
  then with push off. History remains; muted/history-only events produce no push.
## Lopu linked-Things live HTTP smoke

- Open Lopu's Your Things picker at desktop and 390px phone widths. Its overlay and fixed modal container must sit above the navigation and floating windows; the title, Close and Done controls remain visible and clickable while scrolling the results from top to bottom. Check both Voice and Chat entry points.
- Upload a synthetic file and send it in Lopu. Its attachment card must remain visible while streaming and after the reply, without reloading; reload to verify the server-backed attachment persists. The optimistic metadata must never add unselected files or be sent as authoritative server metadata.

- Voice session and transcript request IDs must come from cryptographic UUIDs,
  never timestamps plus `Math.random()`. Run the voice identity regression tests
  alongside the Lopu UI suite; secure-random failures must not produce weak IDs.

- When adding a scheduled-task/run schema, run `npm --prefix remix run test:schemas` and review its pinned builtin projection; every registered crystal schema must survive the schema-Thing write gate without lost fields.
- Run `node remix/scripts/verify-lopu-linked-things.mjs` against the running worktree stack (or pass its loopback HTTP origin). It registers disposable local accounts and exercises real API comments, unchanged parent crystals, shared voice/Messenger history, retry deduplication, searchable scheduled-task Things, linked context, account isolation, protected writes, and pause/resume. It removes its created content and pauses schedules in `finally`; empty test accounts remain, with credentials never persisted. Production origins are rejected. This does not replace browser/device, provider inference, or scheduled-delivery acceptance.
# Portable Thing transfers

- Start a Cut, then sign in/switch accounts while root-data refresh is delayed
  or fails. Saved intent and in-flight copy tickets must be revoked immediately,
  before replacement root data arrives. A stale generation confirmation must
  not re-arm the previous account; a confirmed new account may create new cuts.

- Incomplete import rollback: make a later create fail, then fail/defer the
  deletion of an already-created child. Its earlier folders, schemas and media
  definitions must not be deleted afterward; retain remaining linked resources
  and report recovery IDs with 503. Also exercise a lost deletion response.
  The importer must require `api.things-import >= 1.8.1` on major version 1.

- Archive deletion regression: deferred or ambiguous object cleanup must leave
  a deleting root and all message history for retry. Only refund/delete archive
  rows after canonical object cleanup and an empty-child check. Refuse foreign,
  app-scoped, live, malformed and changed record sets; make repeated/concurrent
  completion idempotent. Verify actual S3 deletion and account ledgers before
  enabling the archive lifecycle in the HTTP/UI transfer flow.

- Archive storage regression: each historical row must be importer-owned and
  private, with no live memberships/account lookups. Test fresh avatar/message
  bindings, mixed file/link order, custom-reaction remapping, missing/foreign/
  reused resources, quota and concurrent-bind failures, folder-deletion fencing,
  caller mutation during awaits, and stable IDs across transaction retries.
  Dependency tests do not replace live storage/rollback and UI acceptance.

- Messenger archive regression contract: preserve exact text, historical dates,
  reply/thread links, reactions and avatar file references. On import, replace
  only the exporting self with the importer; other authors must remain archived
  snapshots, never live user lookup/membership targets. Reject forged authority,
  orphan/cyclic references, duplicate imported identities and restored deleted
  text/media. Runtime and browser acceptance is required before enabling this
  currently unconnected archive contract.

- With a disposable, already upload-approved local fixture account, run
  `TT_TRANSFER_BINARY_TEST=1 corepack pnpm --dir remix run test:transfer-binary`
  with `TT_TRANSFER_TEST_URL` and `TT_TRANSFER_TEST_COOKIE` provided securely in
  the environment. This uses real storage and creates/deletes fixture content;
  it does not enable uploads. Require PNG byte and annotation equality across
  ZIP/reimport, anonymous denial, exactly one concurrent emoji-claim winner,
  and confirmed cleanup. A precondition failure or skipped test is not live
  storage acceptance. See the README for fork-safe setup.

- Newly durable emoji files start quarantined while asynchronous moderation
  runs. The binary fixture polls the owner-only archive projection for at most
  30 seconds and still requires the exact remapped image; it must fail if the
  safe projection never appears. Unit coverage uses the canonical `pending`
  and `clear` statuses. Never disable moderation or bypass upload rate limits
  to make this acceptance test pass.

- For an explicitly authorized dev fixture, additionally set
  `TT_TRANSFER_REMOTE_DEV_TEST=1` and `TT_TRANSFER_TEST_USERNAME` to the exact
  expected username. Only HTTPS dev.thingtime.com or numbered PR preview origins
  are permitted; production and lookalike hosts must fail before requests.
  Validate synthetic manifests before uploads. Verify ordinary Thing reads return
  200 before cleanup and 404 after deletion, without spending the shared export
  budget on cleanup. Preserve both primary and cleanup failures in test output.

- Round-trip stored files with a title, multiline description and display
  filename through export, ZIP and clipboard import. Verify those annotations
  on fresh copies while the original filename/bytes stay unchanged. Reject
  forged detected types/moderation and malformed annotations before writes.
  A draft bound elsewhere during import must reject annotation rather than
  modify that existing gallery; expired and non-post drafts also fail.

- Export a linked gallery as JSON and ZIP, then import each via the file picker
  on desktop/mobile. Verify URLs, multiline descriptions, filename previews,
  titles and mixed stored-file/link ordering. New private copies must survive
  source deletion; the import must not fetch external bytes or bypass stored
  upload approval. Toggle linked-gallery inclusion separately from stored files.
  Reject unsafe URLs, duplicate IDs, forged moderation stamps and incomplete
  attachment ordering. Flagged links must not export even for an administrator.
  A failed annotation/create must clean only new unbound link drafts and report
  any deferred cleanup. Nested-value import must not silently discard galleries.

- In the nested value editor, import ordinary JSON and exported value JSON/ZIP;
  review before replacement and round-trip strings such as `"42"`, arrays,
  null and objects without changing their types. Import the value ZIP through
  My Things too: it must create one new private data Thing, not a local edit.
  Copy/Cut must write the portable envelope to the OS clipboard. Top-level
  and direct nested-path Cut must remove only the copied key; array Cut must
  preserve array shape and siblings. A clipboard failure or changed value
  while copying must never delete anything. Read-only menus must omit import,
  paste and cut. Reject cycles, accessors and non-JSON values explicitly.
- Stack several transfer success notifications, then open every transfer
  dialog on mobile. Notifications must not cover the file picker, review,
  Cancel/Replace/Download controls; verify by clicking those controls.
- On Thing details, component-family pages, public webpages and the Builder
  inspector, open Transfer at desktop and mobile widths. Copy must write a
  portable envelope and Download must produce a real file. Open Import too;
  menus and both dialogs must sit above the inspector and remain clickable.
  Unsaved Builder changes must disable export with a save-first explanation.
- Import a file-bearing app whose image/CSS URL is assembled from multiple
  saved argument fragments. Repeat with two different page-instance arguments,
  then export and import that copy again. Every rendered media ID must point
  to its new owned upload; labels and editable argument text must stay intact.
  An upload-unapproved account must get an explicit refusal before import.
- Copy a folder using its context menu, then paste into Things. Verify the OS
  clipboard holds portable content and importing creates fresh private IDs.
  Cut/Paste in the same account/session must move the original; after reload,
  account switch or changed clipboard content it must not infer move authority.
  Denied clipboard permissions and cancelled exports must show a handled error
  or cancel cleanly without an unhandled rejection or false success message.
- Download both JSON and ZIP, then import each downloaded file through the
  real picker. Verify all selected folder pages and canonical app dependencies,
  plus desktop/mobile dialog bounds and every inclusion option. Revoked file
  access must fail the complete export rather than emit a partial ZIP.
- In Things, open Import on desktop and mobile. Check invalid JSON, unsupported
  envelopes, a complete JSON transfer, and ZIPs with missing/tampered files.
  Validation must happen before uploads or creation; the dialog must fit and
  scroll without clipping its controls.
- Import into the top level and an owned folder. Copies must get new IDs,
  private ACLs and current ownership, retain folder/schema/action/component
  references and extended content, and appear without a manual reload.
- Upload real files and verify imported bytes independently of the source.
  Cancel, switch accounts, test quota/permission failure and lost responses;
  never automatically repeat an import POST or delete source records.
- Run transfer unit tests and the opt-in local
  `app/api/utils/things/importTransfer.integration.test.ts` with
  `TT_TRANSFER_TEST_URL` and a disposable `TT_TRANSFER_TEST_COOKIE` provided
  securely. It must clean only its newly returned IDs. Clipboard/export and
  file-bearing UI acceptance remain separate from this JSON import check.

# Synthetic personal recording runtime smoke

- Run `node --import tsx scripts/personal-recording-runtime-smoke.mts` from
  `remix/`: without opt-in it must skip and make no provider call.
- On macOS, set `TT_PERSONAL_RUNTIME_SMOKE=1` plus absolute executable/model
  paths in `TT_SMOKE_CLAUDE`, `TT_SMOKE_WHISPER`, `TT_SMOKE_FFMPEG`, and
  `TT_SMOKE_MODEL`. Confirm synthetic WAV and M4A both transcribe expected words.
- Separately opt in with `TT_PERSONAL_CLAUDE_SMOKE=1` to consume native Claude
  allowance and verify note/todo output with exact transcript evidence. Do not
  pass real recordings or tokens. Fixture files must be cleaned up on failure
  as well as success. This is not a substitute for paired-account/Watch tests.

## Shared AI waterfall and stack overrides

- Open the shared selector from CI stack selection and the Admin model-order
  editor. Add OpenAI, custom endpoint and Claude entries; reorder/remove rows,
  vary effort/speed, Apply, reopen, then Cancel an edit. Verify the returned
  config and saved draft keep the intended order and no credentials/URLs.
- Check desktop and mobile from top to bottom, including the scrolled modal
  footer, long endpoint labels, focus restoration and duplicate validation.
- Save/reload a custom stack; omit the field to preserve it, send null to inherit,
  and restart it. Verify the immutable dispatch includes the saved selection,
  foreign connections are rejected, and edits never change an active run.
- Run `node --import tsx --test app/api/utils/ai/waterfallConfig.test.ts`
  from Remix and the CI-control suite (including the signed gateway tests).
  Verify missing-model/capacity failures advance, ownership/output errors stop,
  and stopped/unrelated/replayed run requests cannot consume provider access.
- On the controller branch run the feature-stack plan and routing self-tests,
  plus `node --test .github/scripts/feature-stack-waterfall.test.mjs`.
  Confirm a real text conflict preserves exact merge parents and touches only
  conflict paths; binary/oversized conflicts fail without publication.

### Saved AI waterfall library

- In Settings → AI waterfalls, create a mixed-provider order, save, reload, edit and reorder; verify persistence.
- In a feature selector, select an existing config, Save as new, then edit and Save & apply; verify the returned snapshot and both library records. Cancel must preserve the feature value. Later library edits must not change that value.
- Open the same saved config in two editors. Save one, then save the stale one: show a conflict, retain the unsaved draft, and refresh the library for reopening.
- Anonymous requests return 401; changed-account headers return 409; another owner cannot read or replace a record. Reject extra secret/URL fields and incompatible endpoint selections.
- At desktop and mobile widths, scroll Settings and the open dialog top to bottom; verify nested controls, fixed footer, focus, and no horizontal overflow.

## Durable recording reads

- AI chat archives: export a complete authorized Lopu/AI history, import and
  re-export it, and confirm assistant avatar presets and name/result/summary
  tool receipts survive without target IDs, approvals, billing or connector
  metadata. Expand receipt lists at desktop/mobile widths and scroll to the
  bottom; no action control may execute history. Deleted rows retain neither
  receipts nor content. Reverse equal-timestamp source segments and verify the
  imported view retains segment order despite fresh IDs. Reject missing,
  duplicate or mixed-revision segments and incomplete device synchronization.

- Live-chat archive timestamps: exercise the actual Messenger edit/delete APIs,
  which store canonical ISO strings inside `crystal`, unlike BSON root dates.
  Export edited messages and tombstones together; preserve `editedAt`, never
  restore deleted text, and reject invalid calendar dates or loose date strings.
  Require export 1.11.1 before running the self-only live-history ZIP fixture.

- Ordinary live-chat export: use a first-party active/pending member, include
  former participants and thread replies, then import as a private archive.
  Confirm self substitution, historical names/avatars, mixed gallery order,
  exact bytes and no outgoing messages/invitations/notifications. Repeat as a
  nonmember, PAT, app account and custom data plane: deny. Revoke media access
  during export: fail without a partial plan. AI/device chats, external avatars
  and other-owned emoji definitions remain unsupported; do not count a refusal
  or unit-test fixture as end-to-end Messenger acceptance.

- Live Messenger archive snapshot reader: require home first-party scope at the
  eventual caller, check current membership in the same transaction as history,
  include former members and every thread, and reject foreign/duplicate records
  or row-budget overflow. An exhausted budget must still query one overflow
  sentinel, never MongoDB's unbounded `limit(0)`. This reader is internal only;
  it must not be returned directly or counted as live export UI acceptance.

- A completed owner recording with no expiry must export a descriptor and download successfully.
- Repeat anonymously and as another account/admin: deny without signing a URL.
- Expired/invalid-expiry recordings, import drafts without expiry, blocked media and custom data endpoints remain denied.
- File exports require attachment-content 1.6.4 and things-export 1.6.1; reject pre-fix origins before starting the export.
## Navigation-safe Cut

- Cut a Thing, follow an internal link away, return to Things and paste: move the original IDs, not imported copies.
- Change accounts or log out/back in before pasting: never move from old intent. A reload also drops move authority.
- Replace clipboard text, use Copy, or dismiss the clipboard: prior Cut must not move anything.
- Export a readable gallery with files unchecked and links checked: unavailable
  stored bytes must not block links-only export. Included bytes must still fail
  on unavailable storage; exclusions must not bypass owner/shared-root,
  moderation or expiry gates, and recording roots must still require bytes.
- At 390px, select both Download formats: the selected label must fit, and the
  helper must clearly state whether the archive can include stored file bytes.
- Export/import saved themes and algorithms both inside an included folder and
  alone into a selected current folder. Confirm new private IDs, remapped
  placement, unchanged active selections and dedicated cleanup on placement
  failure. Check their owned-library Cut menus and same-account folder paste;
  shared viewers must never receive Cut authority. Exercise the import
  destination selector at desktop/mobile widths with both kinds in one file.
- A partially failed move retains only failed IDs; an older request completing must not consume newer Cut intent.
- Before releasing emoji transfers, verify two simultaneous imports cannot claim
  one upload; stale/bound/foreign uploads must fail without deleting an existing
  emoji. An uncertain commit may recover only the same server import attempt.
  The connected writer is unit-tested; live transaction acceptance remains
  required with an upload-enabled account.
- Export a personal stored emoji and a legacy inline emoji to ZIP, then import
  each into a folder. Confirm identical image bytes, new personal names/IDs,
  preserved image title/description/filename preview, and no community scope.
  A failed fresh-upload claim must not annotate any existing image; annotation
  or placement failure must clean up only the new emoji. Verify the file picker,
  destination selector and final controls at desktop and mobile sizes.

## Gifted signup invitations (2026-09-13)

- [ ] In Settings → Lopu, create an invite with a profile photo, display name,
      username and fractional gift. The balance decreases once; copied links use
      the browser/deployment origin, never the internal Nitro port.
- [ ] Visit the link signed out at desktop and mobile widths; scroll top to
      bottom. The avatar/name/username are prefilled, editable, and remain after
      refresh. Remove and replace the photo; submit stays disabled while it is
      being prepared. Floating app controls must not cover this focused form.
- [ ] Enter only a password to complete signup. The chosen profile and gifted
      balance persist after fresh login. Email-less users see no false email-sent
      message; regular signup still requires email. No invitation may grant
      administrator status, upload permissions, Lopu verification or bonus starter
      credits. Optional email keeps ordinary verification/recovery behavior.
- [ ] Race two claims: exactly one account receives the gift. Invalid passwords,
      duplicate usernames, expired/cancelled tokens and ledger failures leave no
      partial account or consumed gift. No request log or auth return-to hint
      should persist the bearer token.
- [ ] Successful invite signup advances the root account generation before
      refresh, rejecting responses from the previous account. Failed signup and
      invite preview must leave the current identity unchanged.
- [ ] Cancel an unused link twice and run expiry twice: return credits once.
      Insufficient balances, active billed turns, concurrent creates and the
      20-pending cap must never overspend or leak another user's invites.
- [ ] Test malformed/oversized images, remote URLs, rejected moderation and a
      provider outage: no invitation or balance deduction is left behind.
- [ ] `test:invites`, accounting, schema and capability suites pass. Manifest
      advertises both invitation routes and invite-aware signup. Expiry without
      the exact `CRON_SECRET` bearer fails closed without touching balances.

- [ ] Creating a new invite and cancelling an older pending invite keeps the newest copyable link visible; cancelling that newest invite removes its link.

- [ ] Settings → Account (`/settings/account` and popup `?settings=account`) groups account switching, storage, invitations, credits and plans. Profile retains profile editing/privacy; Lopu retains assistant preferences. Check direct reload, category switching, Back, modal close/Escape and Open settings page at desktop and 390px, scrolling both page and modal to the bottom. Old `/settings#lopu-credits` and `/settings/lopu#gift-invites` links select Account and reveal the section below the sticky navigation. Password-only accounts do not show a resend-email action without an email address.

## Mobile sign-in and ambiguous post recovery (2026-09-13)

- [ ] On a foreign preview at 390px and desktop widths, /login offers its selected authority instead of a native passkey for another origin. Continue navigates in the same tab with popup blocking enabled. Approve and cancel both return safely; an expired, wrong-origin or replayed state cannot sign in. No auth code enters query strings, logs or persistent return state.
- [ ] Scroll login, authorization and account invitations through the footer; expand the feed composer, menus and account controls at both sizes. No account-hint card covers the login form.
- [ ] Lose the response after a text/link post commits with no media layout. Exact-ID readback recognises the server-omitted layout and completes once; different content, owner, audience, attachments or nonempty layout never reconcile. Retry checks the saved post first and retains the original UUID.
- [ ] Leave a create request unresolved: after 30 seconds plus bounded readbacks, the composer keeps its draft and offers Check and retry safely. An unresolved readback cannot keep the button spinning indefinitely.
- [ ] Avatar moderation 429 then success creates the invite; persistent 429, insufficient quota, malformed response and non-JSON 503 never produce a clear verdict. Failure retains the profile fields and thumbnail, reserves no gift, and offers explicit photo removal.

## Admin error-log Things (2026-09-14)

- [ ] Create a harmless server error via the canonical logger; Things → Error logs lists it for current admins. Search by provider, literal punctuation, code and request ID, expand details, refresh without clearing prior rows, and load older rows. At desktop and 390px, scroll from top through footer with details expanded; long traces wrap without overflow or overlays.
- [ ] Anonymous/non-admin/app-token access returns no logs. Demote/logout/switch accounts while viewing logs: old records disappear and the next API request is denied. Generic Thing reads, search, export, create/update/delete and public ACL spoofing cannot expose or mutate error-log Things.
- [ ] Provider 429 bodies with only `error.type` retain their redacted reason and request ID. JSON/non-JSON failures, timeout, retry success and retry exhaustion retain fail-closed moderation behavior. No request image/text, credentials, query strings, raw SDK fields or reversible reveal values enter stored detail.
- [ ] Simulate unavailable log storage and a capture flood: original responses survive, persistence has a one-second deadline, per-request/instance caps apply, and console diagnostics remain. TTL indexes stay home-only; expired records cannot be read even before MongoDB reaps them.

## Post tag rendering

- [ ] At desktop and 390px mobile widths, open a tagged attachment post in the feed and its standalone post page. Each stored tag appears in one pill row beneath the body; tapping a pill opens the matching tag search. Check ordinary posts, comments, and shared originals; tags remain visible without an extra outer-card row. Scroll to the bottom and verify no wrapping overflow or overlap with the action row.

### Subspace branding uploads

- At `/s/:slug/mod?tab=settings`, verify icon and banner default to upload tiles, each with **Use URL instead**. Upload a raster image to each slot, verify preview/progress and Save blocking, save and reload; check directory/card/feed icon and subspace banner as another viewer. Branding remains public directory identity for private subspaces.
- Replace, remove, cancel, retry a failed upload/save, and switch to/from a valid URL. Existing URLs survive unchanged saves; invalid URLs/non-images/over-64-MiB files and wrong-purpose, wrong-owner, expired or already-bound uploads are refused. Replacement URLs stop serving old managed bytes; abandoned/replaced objects remain billed until reaped.
- Check revoked moderator access, upload approval, quota failure, ownership transfer and deletion cleanup. On desktop and 390px mobile, open both URL panels and scroll top to bottom; verify no overlap, clipping or horizontal overflow.

## HEIC/HEIF photo selection

- [ ] Uploader guidance lists every accepted format and matches the picker: invite/signup JPEG, PNG, WebP, HEIC, HEIF; profile/branding additionally AVIF and GIF; emoji GIF, JPEG, PNG, WebP, HEIC, HEIF; unrestricted attachments say all file types. Verify desktop/mobile wrapping, including settings popups.

- [ ] Newly selected HEIC/HEIF files upload as full-resolution PNG with no JPEG encoding; invite previews and saved thumbnails remain PNG (128px crop). Verify detailed/transparent thumbnails above the old 16 KiB ceiling keep their pixels and moderation receives PNG. Existing stored JPEGs are not retroactively changed.

- [ ] Open `/scripts/heic-upload.browser.html` on the Vite dev server: all cases
  pass using the synthetic HEIC fixture and the real decoder/upload queue with
  fake HTTP/object storage. Posts, comments, messages, avatars, banners, subspace
  branding and emoji reserve/send matching PNG bytes; retry preserves identity;
  selecting the same original twice stays deduplicated. Invite preparation and
  removal perform no attachment API calls. This harness does not prove S3 access.
- [ ] In Settings → Account and its popup, and in invite signup, select HEIC/HEIF
  photos (including uppercase extensions and missing browser MIME types). The
  shared profile uploader shows a valid preview, replacement/removal and retry;
  Create stays disabled while preparing or after a conversion error. Test invalid
  bytes, size limits and removal/replacement during conversion. Desktop and 390px
  layouts remain usable when scrolled from top to bottom.
- [ ] With an upload-approved account, select/paste/drop HEIC in post, comment and
  message composers, avatar/banner and subspace branding; verify the PNG preview,
  matching stored size/type, server moderation, quota refusal, cleanup, and reload.
  Downloads use the converted `.png`; originals remain untouched on the device.
  Archive imports retain original bytes. External HEIC URLs are not converted.

## Feed defaults, algorithm directory and geographic Things

- [ ] Open `/feed` on desktop and mobile: all eight builtins appear in the bounded, scrollable picker; selecting one updates the feed and reloading preserves it. Builtins never receive training events.
- [ ] Open `/algorithms`, search by name/description, create a private profile, publish it, branch it from another account, unpublish, and disable sharing. Private and link-only algorithms never appear in the directory; previews never expose learned weights; existing copies survive unsharing.
- [ ] Create Things through the API with `geo: {lat,lng}`. Invalid/missing/out-of-range coordinates return 400. POST `/things/search` with `near` and `radiusKm`, and Local feed with lat/lng, find nearby visible posts, exclude far/private posts, and retain tag/subspace/ACL filters. PATCH `geo:null` removes the location.
- [ ] Local's location request occurs only from its button; denial leaves the location-tag fallback usable. Scroll directory/feed top-to-bottom at desktop/mobile widths, including the editor and open picker; no content overflows.

- [ ] Account invitations default to Never expire; select each dated expiry. Reload and show/copy a pending invite, including clipboard-denied fallback. Legacy replacement warns before invalidating the old link; cancelled/claimed/expired rows have no link control. Check desktop and 390px page/popup top to bottom with dropdown open. Never-expiring gifts survive expiry sweeps; dated gifts refund once; another owner cannot reveal/replace a link.
### Lopu uploads, provider media and mobile keyboard (2026-09-16)

- [ ] In an owned interactive HTML component (`tt-upload`) and Chakra component
  (`Upload`), pick an image and a text file, wait for Ready, choose Use file, and
  verify `<name>`/`<name>AttachmentId` form values and a private attachment-backed
  post. Toggle Use URL instead; cancel/retry, switch account, and verify shared
  read-only runs cannot upload. Clearing a field keeps the saved private file.
- [ ] Send an image, PDF and UTF-8 text file to each supported provider. Verify
  provider input contains actual media/text, also after a tool hop and a follow-up
  turn. Test Claude OAuth separately. Revoke access during download: bytes must
  be discarded. Linked, unsupported, oversized and failed reads must be explicit.
- [ ] Read a public URL with `fetch_url`; propose an `http_request`, inspect its
  exact input, refuse once and confirm once. A changed body invalidates approval.
  Private literals, mixed public/private DNS, redirects, oversized responses and
  ambient cookie headers are refused; ambiguous mutations are never retried.
  Confirm the origin manifest advertises network 1.0.0 and chat reply 1.10.0.
- [ ] At desktop, 390x844 and 390x444, scroll page/chat/attachment panel to the
  bottom; expand attachments, model menu, Your Things and chat settings. Send
  remains visible, long input scrolls inside its own field, and no horizontal
  overflow appears. On a physical iPhone, repeat keyboard open/close, multiline
  typing, visual-viewport panning, orientation and safe-area changes in both the
  Lopu page and floating sheet. Desktop resizing alone is not iOS acceptance.

Automated regression coverage: `chatMedia.test.ts`, `chatMediaLoading.test.ts`,
`chat.streaming.test.mts`, `lopuVisualViewport.test.ts`, API capability tests and
existing Lopu/component/webpage suites. Browser synthetic upload QA uses mocked
storage only; do not describe it as a production upload or provider acceptance.

## Background refresh and returning tabs

- [ ] Open an existing Lopu conversation in two clients. Create another conversation and append a message in the other client: the first client's list and selected timeline update without reload or changing the selected conversation. Repeat in the floating Lopu window and Messenger.
- [ ] Leave the tab hidden, update from the other client, then return. Verify an immediate refresh on visibility/focus, reconnect and browser history restoration; hidden tabs poll at most once per minute per resource. Cached content remains during failures.
- [ ] Keep a draft, scroll into history, open conversation/chat settings drawers, and let several polls run at desktop and phone widths. No draft loss, loading flash, pagination rewind, overlap or clipping. Rename/delete while an earlier read is delayed; an old result cannot undo the edit. Switch accounts away and back during a delayed read; old private data cannot reappear.
- [ ] Run the hooks, Lopu UI, Lopu store, Messenger and root-data suites. Use the live browser as well: native browser timers require correctly bound callbacks, which Node timers alone do not prove.

## Legal pages and policy exports

- [ ] Signed out, open `/legal`, all three current `/pages/` documents and their version links on desktop and mobile; scroll to the bottom and confirm readable text and no overflow. Select the archived privacy version and return to current. Unknown versions must show a not-found message, never current text.
- [ ] Copy privacy URL and Apple TV text, compare copied text and `.txt` download with the selected document. Deny clipboard permission and verify the selectable fallback. Confirm archived exports carry an archive warning and production URLs never use a preview origin.

### Floating Lopu conversation selection (2026-09-17)

- [ ] Open the floating popup and docked panel, widen past 680px, collapse/reopen Conversations, then shrink to 390px: the full list scrolls independently and the composer stays reachable. Repeat in the mobile sheet and voice mode.
- [ ] With more than twelve conversations and long titles, select the oldest entry, start New chat, rename, cancel deletion, and open its Messenger link. Selection stays in the popup until a page link is explicitly chosen. Confirm the dedicated Lopu page uses the same list and history.
- [ ] Open/close Conversations with a draft and attachments present; preserve them. Use keyboard Enter/Space on rows and nested Rename/Delete/Keep/Messenger controls: nested actions must not select a row. Escape in the rename field cancels editing without closing the popup.

### Lopu page context and window docking (2026-09-17)

- [ ] Current-page context starts checked and shows the title/URL. Navigate with Lopu minimised; restore it and verify the new page. Toggle off, send, and confirm route, draft and selected-block context are absent; manually attached pages remain explicit. Rejected sends keep page chips; accepted sends clear manual chips.
- [ ] Pages lists recent normal navigation and navigator selections for this account. Search, select/remove, deselect the automatic current page, and scroll to the last result on desktop and 390x844/390x500. Done and Close remain reachable. Switch accounts and verify previous private history does not appear.
- [ ] Minimise leaves only the floating bubble, including when its normal launcher preference is disabled. Navigate and reload: no title bar returns. Restore with the bubble/navbar; drafts remain on desktop.
- [ ] Drag all four edges and four corners. Opposite edges stay anchored; frame bounds stay within the viewport. Dock to top/left/bottom/right, select overlay/split, and resize each divider. Split reduces the actual page rectangle; overlay preserves it. Scroll the page fully in each mode; fixed navigation remains in the page area and DevKit/Edit controls stay behind overlay Lopu.
- [ ] Shrink split page width to 320px: compact navigation controls do not collide, page content has no horizontal overflow, and the drawer/quick switcher remain accessible. On mobile, check the full sheet, minimise/restore, page picker and conversation controls in a short viewport.
- [ ] Both capability manifests advertise api.lopu-chats-reply 1.12.0. Page-bearing clients refuse 1.11 origins, while continuation without pages keeps its 1.11 requirement. Invalid page arrays/URLs fail before writes. Real route tests must prove sanitized references reach the provider and persisted message, and opt-out omits implicit page context.

### Lopu message queue and Send now (2026-09-18)

- [ ] While Lopu works, press Enter (Cmd/Ctrl+Enter on mobile or with Enter-to-send off) or the normal send arrow to queue three messages; there is no dedicated Queue button. Shift+Enter and IME confirmation never send. Add/remove draft attachments while replying, then queue them and confirm the next draft remains editable. Accepted queue items disappear before their reply completes; interruption cannot resend an accepted batch. Each starts with Send together checked. Drag by holding the handle, reorder with both arrows, and remove an item. Check desktop and 390px, long text, queue scrolling, composer settings and the bottom of the page.
- [ ] Leave consecutive messages checked: they reach one reply in queue order. Uncheck the middle message: it waits for the preceding reply, sends individually, and the next message waits for its reply. Different model/page/media snapshots and batches above 8000 characters split at a safe boundary.
- [ ] With a typed draft, the send arrow floats above the stop square. Stop remains clickable and preserves the draft for a new reply; a paused older queue does not capture that explicit new send. More send options opens above the composer without clipping at desktop/390px. Send now saves a text note without cancelling the existing provider call or tool. The next provider hop receives it as user input. Late notes stay in history for the next reply; notes never approve destructive tools. File/Thing selections must be queued or sent normally, not silently dropped by Send now.
- [ ] Pause/Resume, Stop, interrupted transport, refresh, account switching and switching conversations retain the right queue. Reload restores paused. Retrying an uncertain batch/note keeps its original operation identity and payload. Old-account completions cannot consume a newer account's queue.
- [ ] Run Lopu UI, Lopu provider streaming, Lopu route/background-task and API capability suites. `/scripts/lopu-queue.browser.html` is a local-only interaction fixture using the production queue/composer; its simulated delivery is not authenticated provider acceptance.

### Lopu chat archiving (2026-09-18)

- [ ] In the Lopu page and floating conversation list, archive a chat, find it under Archived, reload, read its unchanged transcript, and Restore it. Repeat at desktop and 390px, scroll to the final row, and check long titles and wrapped actions.
- [ ] Archive while a reply runs: the selected transcript and reply stay alive. New chat, rename, Messenger link and delete confirmation still work. A failed archive restores only that chat's flag; switching accounts while it fails never leaks prior chats.
- [ ] Run the Lopu store, messenger Lopu and capability suites; `scripts/verify-lopu.mjs` covers real authenticated archive/restore idempotency, invalid booleans, cross-account denial and transcript preservation when its verified test account is available. `scripts/lopu-archive.browser.html` provides a synthetic API fixture for list layout and failure testing.

Local queue-fix validation: `http://localhost:18720/scripts/lopu-queue.browser.html` (worktree `thingtime-lopu-auto-queue`, Vite 18720 / HMR 18721 / Nitro 18722 overrides; default trio occupied). Tailscale/Funnel unavailable: the installed launcher targets a missing `/Applications/Tailscale.app`; no public mapping changed.

## Builder SDK uploads, forms and lookups (2026-09-18)

- [ ] Run `/scripts/builder-sdk-regression.html` on desktop and 390px; the production
      page renderer enables uploads, inherits component sources and passes all
      synthetic assertions for required fields, saved initial files, pending upload
      guards, failed commit/retry identity, double-click suppression, empty text,
      source refresh, clearing files and draft retention. Open the optional URL
      control; inspect top-to-bottom for clipping and horizontal overflow.
- [ ] With configured object storage and an approved account: select a real file
      on an owned `/p/:id` in View mode, wait for processing, Use file, save the form,
      read the returned Data Thing, and reload. Verify the same component on its
      dedicated page. A foreign/anonymous reader cannot access the private file.
- [ ] Run the 99-check `verify-actions.mjs` against an isolated local database.
      Empty optional text overrides descriptor defaults; omission retains defaults;
      partial updates preserve unrelated fields. A missing Vault key fails visibly,
      and even an explicitly opened foreign lookup action cannot use the viewer's key.
- [ ] `/docs/builder`, all six section links, `/builder/docs`, Builder's docs link
      and docs search work at desktop/mobile; scroll each page through the footer.
- [ ] Create a lookup step in the action builder: query `$input.address`, Google
      provider, and an owned Vault entry id. The capability and effects display the
      provider and credential use. Shared execution refuses lookup; no arbitrary
      URL or secret appears in the authored definition or error.
- [ ] With an explicitly configured Google key, verify a match, no matches, quota
      denial and timeout. Display attribution. Do not persist provider-derived
      results contrary to Google's rules; run history/source cache omit lookup results.
- Collected unlisted posts: visiting a bare URL saves discovery for the signed-in
  account or saved anonymous browser identity. A different browser can open the
  URL but must not inherit that collection on profile listings. IP alone grants
  no collection. Removing the link audience revokes anonymous access.

## Canonical unlisted links and inherited audiences (2026-09-19)

- Open an unlisted or mixed people/group/link post as an allowed viewer, then
  open its comment video. Gallery Copy link, Share, menus and breadcrumbs use
  the canonical Thingtime URL without `key`. Paste into a fresh anonymous
  browser: both the page and video bytes must load. Repeat for nested comments.
  Legacy keyed URLs still work, but changing a key cannot revoke a known base
  URL: remove “Anyone with the link” to revoke anonymous access. Group-only and
  private posts remain restricted, including their comments and media.
- Child cards show the root privacy icon and muted audience summary, including
  mixed people/group/link audiences. Never list a group's private member roster.
  Blocked/pending intermediate comments hide their descendant media as well.
- Run `test:things`, `test:attachments`, and `test:api-capabilities` for inherited
  chains, key projection, URL transport, broken/cyclic chains, and negotiation.
- Open `/scripts/inherited-audience-preview.html` at desktop and 390x844. Scroll
  to the bottom, open the comment's video, navigate to its photo and back, open
  Media options, copy/share links and inspect the synthetic audit text. Long
  audience labels ellipsize without overlapping menus or overflowing the page.
  The fixture uses real components and synthetic transport; it does not prove S3.

Local validation: http://localhost:18420/scripts/inherited-audience-preview.html
in `thingtime-media-gallery-profile` (Vite 18420 / HMR 18421 / Nitro 18422).
Tailscale/Funnel is unavailable because its installed launcher points to a
missing `/Applications/Tailscale.app`; no public mapping was changed.

## Builder demo app suites (2026-09-21) — `remix/app/schemas/appSuites/{dusted,thingmon,snapquest,branchwood,garden}.ts`

Automated: `npm --prefix remix run test:schemas` (every part of every suite
clears its kind gate in both materialisations), `test:action-packs` (the
`thingmon` pack), and the live verifier
`node remix/scripts/verify-demo-apps.mjs http://127.0.0.1:<nitro-port>` with
`TT_VERIFY_ADMIN_USER/PASS` naming an `ADMIN_USERNAMES` account (151 checks:
register → seed-demos → install → run every program → resolve every page).
`TT_VERIFY_ONLY=thingmon,garden` narrows it.

Manual (signed in, after `POST /api/v1/admin/webpages/seed-demos`):

- [ ] `/builder/demos` → 📱 Apps lists Done & Dusted, Thingmon, Snapquest,
      Branchwood, Pixel Garden with taglines; each card opens
      `/builder/demos/<key>` with PREVIEW + LIVE panes and Install app.
- [ ] Signed OUT, `/p/thingmon` shows the sign-in card (not the starter
      picker); signed in, the seeded page shows the Install card, and after
      Install the page re-resolves to the viewer's twin (builder bar appears).
- [ ] Thingmon: pick a starter + name → Begin (toast narrates) → keeper card
      shows shards/dex/lead; Explore Meadow opens the arena (wild + player
      sprites, HP bars, log, one button per move, crystals, tonics, Run);
      a move updates both HP bars and the log; a Shard crystal either
      catches ("Gotcha!", party count rises on Team) or the wild replies;
      Team: rename reads only its own row, Tonic/To box/Lead/Evolve work;
      Dex: unseen species are silhouettes, `?page=2` paginates, a card opens
      `/p/thingmon-species?id=`; Shop: Buy sends only that row's qty; Keeper:
      Daily bonus once per day, Start over empties everything.
- [ ] Done & Dusted: add a task with a date and an uploaded file (Upload →
      Use file → Add); the board refetches; chips `?filter=today|overdue|high`
      and `?project=inbox` filter; Edit opens `/p/dusted-task?edit=<id>`
      prefilled (select/date/textarea/upload initialise from the record);
      Snooze moves the due date a day; Find renders `last.result`; Done page
      Undo + Clear all done (each → delete).
- [ ] Snapquest: board shows 24 challenges, today's featured pick, category
      chips; a challenge page refuses Claim without a file, accepts after
      Use file; the gallery shows the private photo; Un-claim reopens it.
- [ ] Branchwood: Begin → choices as buttons, a locked choice shows its hint
      inline; reach an ending → "THE END", Play again keeps endings found;
      Journal lists the path with titles.
- [ ] Pixel Garden: Open → six beds; Plant reads only that bed's seed
      select; the percentage moves within 15 s without clicking (interval
      source); Water refuses a fresh bed; a radish is harvestable after ~3
      minutes; Shed shows the catalogue; Compost resets.
- [ ] Mobile (390px): the arena stacks, move buttons wrap, dex grid is 3-up,
      no horizontal overflow on any app page.

## Continuity, Builder, navigation and Things regression checks (2026-09-21)

- [ ] Stop a background reply before it produces text, then poll and reload.
      Recovery must retain the terminal assistant state and manual Retry control
      without adding an empty user bubble, duplicating an already-saved terminal
      reply, or dispatching another reply. Verify
      both local and Vercel management, a missing/unloaded user-message identity,
      and an attachment-only genuine user turn that must remain visible.
- [ ] Build the Vercel output and verify the Claude runtime in both the Nitro
      server function and each Workflow step function that can invoke it. Resolve
      the pinned runtime from an isolated function working directory without
      repository node_modules. Check the native executable matches the emitted
      function architecture; missing manifests, archives or corrupt runtime
      metadata must fail the build. A successful main API shell
      alone does not prove the Workflow runtime is packaged.
- [ ] On the deployed preview, send a harmless Claude reply with Vercel management
      using an authorized account and existing OAuth credentials. Confirm the
      worker reaches the provider, persists the response and completes without
      a package-resolution error; reload while it runs and recheck Stop. Verify
      reply 1.14.2 on both manifests. Repeat on production after release; a local
      bundle check alone does not prove authenticated provider execution.
- [ ] On a deployed preview with an authorized account, send a harmless native-tool
      GPT-5.6 Sol reply at High effort in local and Vercel management. Confirm the
      selected effort survives a read-only tool hop, its receipt is saved once and
      the reply reaches a terminal state. Reload the server-managed chat while it
      runs. Both manifests must advertise reply 1.14.2; a provider rejection must
      retain accurate settings and an honest error without exposing credentials.
      Mocked provider tests alone do not prove this live acceptance.
- [ ] Reject a provider tool batch before execution when streamed and completed
      tool identities disagree, item/call IDs repeat, or any argument JSON is
      incomplete. A failed later hop must preserve earlier receipts without
      replaying their effects.
- [ ] Fail admission before scheduler dispatch, then wait for its lease or Stop:
      a new send becomes possible and a delayed worker cannot execute. Abandon a
      claimed child: saved receipts survive and uncertainty requires attention; the
      conversation claim remains held until worker completion is acknowledged.
      Hold a worker across Stop plus redelivery: no new worker starts, late
      receipts persist, and acknowledged completion releases the claim once.
      Delay a competing finalizer past acknowledgment: terminal status cannot
      regress. Redeliver an already-finished child: no stale reservation remains.
- [ ] Reach the local safe-error retry limit, then poll and reload. Automatic
      recovery stays paused across both; explicit manual Continue can retry. Switch
      accounts while the continuation identity hashes: no stale recovery sends.
- [ ] Viewing an interactive webpage attached to a feed/post/Thing never makes
      it Lopu's active editable page. A real builder target remains active,
      explicit edits to the attachment are refused, and local controls respond.

- [ ] Open a service-workspace component in the catalog preview and as a
      non-owner in its inert live pane: only the static hint appears, without a
      workspace loader or setup controls. Interactive shared pages still allow
      authorized staff. Multiple attached workspace records reuse one lookup
      while each source ACL is checked; later reads recheck revoked membership.

- [ ] Choose each Lopu management mode from the send menu and settings; confirm
      the choice survives reopening that chat. Close/reload at a safe checkpoint
      or recoverable error: work resumes once without a synthetic prompt bubble.
      Stop during execution and between parts; polling/reload must never restart
      it. Pending confirmations, uncertain tool completion, unsaved page edits,
      session revocation and account/data-source changes must fail closed.
- [ ] On a physical iPhone, run two server chats and lock the device: exactly one
      Live Activity changes from two active chats to one, then finishes. Verify
      real APNs while suspended, user dismissal, disabled Live Activities,
      signout/account/source switches and a simultaneous voice session. Simulator
      lifecycle tests do not prove real lock-screen or APNs delivery.
- [ ] Desktop and mobile: a single search icon opens Commander with page/recent
      shortcuts, remote Things/people and `>` commands. Test keyboard navigation,
      Escape, close/reopen, account switch and nested editor shortcuts. Admin is
      directly below Dev for administrators and absent for other accounts.
- [ ] Builder dashboard page/component cogs and floating editor cog expose
      privacy, share, rename, private duplicate, clipboard and import/export.
      Exercise dialogs and unsaved-change guards at desktop/mobile widths.
      Public/page view routes and ordinary app pages have no floating Edit page
      control; Builder has no Go to page button. Scroll through the footer.
- [ ] Fresh notification preferences disable action-run push and email. Explicit
      saved choices survive. Muted runs remain in notification history.
- [ ] Anonymous crawler HTML for an unlisted post/page carries its specific
      title/excerpt and card while retaining noindex; private/missing targets
      remain generic. Download the actual PNG and check stored photo tiles.
- [ ] Things: plain click opens; modifiers/checkboxes select. Explicit legacy
      data folders browse and move with the normal owner/cycle fences. Every
      root/nested tree and Miller column ends with New folder +. Open the page
      cog and error log. Rename preserves original payload/permissions.
- [ ] Thing data starts collapsed. Rendered null, false, zero and empty strings
      remain distinct. Shared comments retain existing replies and ACLs and use
      the same reactions/rich composer as posts. Attach multiple existing Things
      through Commander search/folders with independent Data/Interactive modes;
      recheck reader permission after revocation and after account switches.
- [ ] Run focused continuity, native, Things, notification, navigation, webpage,
      social-preview and capability suites; build and verify Vercel output and
      both live capability manifests. Record baseline typecheck errors separately.
- [ ] Graphify can refresh a read-only snapshot through a writable private copy
      without mutating the snapshot; run `node --test scripts/graphify-cas.test.mjs`.

## Funding and support (`/support`, landing funding section)

- [ ] Signed out, open `/support` directly and reload; contribution, paid setup
      enquiry and sponsorship enquiry paths remain visible without signing in.
- [ ] At desktop and 375px widths, scroll the homepage and `/support` from top
      to bottom. Cards, sticky navigation, form controls and footer links stay
      reachable without horizontal overflow, clipping or overlap.
- [ ] Homepage support links and the shared footer reach `/support`. Contribution
      links reach the real Thingtime GoFundMe campaign. No Indiegogo prelaunch
      link, hard-coded raised total/backer count/deadline, merch entitlement or
      lifetime AI promise appears in the active funding section or FAQ.
- [ ] Switch between setup and sponsorship enquiries, enter a brief including
      punctuation/newlines, and inspect the generated email recipient, subject
      and body. The visitor can edit the message; preparing it never sends it.
- [ ] Copy the enquiry on desktop and mobile. If clipboard access is unavailable,
      the visible draft and contact address remain available to copy manually.
- [ ] Open the homepage funding FAQ with keyboard and pointer. Donation terms remain separate
      from paid services and Lopu credits; no payment-success claim is shown
      merely from clicking an outbound link or returning to the page.

## Try a starter, pricing, partners and roadmap (4 December 2026)

- [ ] Signed out, open `/start`, pick each starter, edit a field, add and remove
      an entry, and reset the sample. Reload and confirm the draft is still in
      that tab. Open in Thingtime lands on that starter’s tree path.
- [ ] At desktop and 375px, scroll `/start`, `/pricing`, `/partners` and
      `/roadmap` from top to bottom. Cards, inputs and the page links stay
      inside the viewport without horizontal overflow.
- [ ] `/pricing` and `/partners` repeat that contributions do not purchase AI
      credits or paid services. Traction slots still read `[fill in]`. No
      dollar price, total, testimonial or valuation appears.
- [ ] `/support?inquiry=partner` opens the partner email draft. Switching
      inquiries still keeps each draft. Nothing is sent by the page.
- [ ] A standalone `/t/<id>` share shows Made with Thingtime (back to `/p/<id>`)
      and Create your own (to `/start`). A signed-out `/p/<id>` visit shows the
      same create-your-own line in the page. The owner’s editor does not.

## Sign-in hint clearance

- [ ] On signed-out desktop, 390px and 320px mobile pages, show both the preview
  sign-in hint and account suggestion card. Keep default Lopu/DevKit launchers
  visible; Not now and account controls must remain unobscured and clickable.
  Scroll long hints on a short viewport; the card must stay within the viewport.

## Functional catalog controls (2026-09-21)

- [ ] At `/tests/functional-demos.html`, use the first component's text field,
      checkbox, Toggle, Increase and range. Its visible summary changes; the
      second component does not. A parent render preserves the edit. Reset
      restores all visible fields and the summary. Open More and scroll to the
      bottom at desktop and 390px without overlap or horizontal overflow.
- [ ] In guestbook, RSVP and calculator demos, change the native form fields.
      Required, email and number constraints block invalid submits. Confirm
      shows the actual values; cancel writes nothing. A successful first run
      installs its suite and shows the result without navigating away.
- [ ] Contact/newsletter demos and site CTAs create private saved Things with
      inspectable links. They claim no external delivery. Use template installs
      its required suite before copying; the copied page remains functional
      after reload. Automatic dependency installation preserves customized parts. Explicit reinstall refreshes controls without duplicating suite parts or overwriting saved data.
      Run `TT_FUNCTIONAL_TEST_URL=http://127.0.0.1:<port> node --import tsx --test
      app/api/utils/webpages/functionalDemos.integration.test.ts` from `remix/`
      for real API proof (local server only; exact fixture Things are cleaned up).
- [ ] Local controls work signed out on curated demo live panes. Server Actions
      still require sign-in and remain owner-scoped. Browse thumbnails and
      stranger-authored controls remain inert. Switching account, component or
      defaults does not reveal the preceding component's local values/result.
- [ ] Video demos use a native player; changing its URL changes the actual src.
      Play/pause, seeking, volume and fullscreen work for a compatible URL.
      Source URLs and markup continue through the existing safety allowlists.
- Native catalog controls: a dialog opens only after a click, traps focus, closes
  with Escape/Close and restores focus; a nested local Action remains within its
  component. A countdown starts, pauses, resets, catches up after delayed ticks
  and announces completion without affecting another instance. Repeat at phone
  width; drawers are flush to the left/top/bottom and keep the close control usable.

- Service workspace production regressions: save an uploaded image, reload the
  record, and verify the gallery plus thumbnail/banner actions. After saving,
  the upload tray must clear and the next Before/After batch must be independent.
  A revoked member and unrelated account must not read comment media metadata;
  blocked and wrong-owner attachments stay absent. A Google Places configuration
  rejection must show specific safe setup guidance; gateway HTML must show a
  retry message rather than a JSON parser exception. Run test:service-workspaces
  and the isolated test-service-workspace-local.ts smoke.
- Native app blocks (the builder's Service workspace html block): the live
  page `/p/<id>` (with and without `?mode=visit`) and the seamless editor's
  Edit, Layout and View modes must render the real workspace — Edit/Layout show
  the "Live app preview" hint and clicks select the block; View and the live
  page run it. Builder mode, component-library previews and feed embeds keep
  the placeholder that names the workspace and never mount its loader. Run
  test:webpages (webpageBlocksNativeApp.test.ts) and test:editorjs.
- Workspace record navigation: open property → job → visit; each Back returns
  to the previous record ("Back to Lawn & edges"), then to the section list.
  Adding a time log, usage log, sub-job or customer link keeps the parent open
  with the new row listed; editing an existing record keeps its page. Deleting
  a record from a list stays on the current page; deleting the open record
  returns to where it was opened from. Creating a workspace on a never-saved
  builder page shows the "Save this page to connect it" notice, and Setup →
  "Connect this builder page" works after saving.
- Integration builder mobile header: with a long display name at 320px/390px,
  account text truncates without covering Commander or neighboring controls;
  the full name remains available to assistive technology and on hover.
  The compact mobile search button opens a focused input below the header;
  results remain below that input and Escape closes it. Desktop search remains inline.

- Index-capacity upgrade: a home database carrying the pre-release Connections
  lookup can run the integration seed with legacy read layouts still enabled.
  Bootstrap retires that obsolete non-unique index before creating missing
  current indexes; unique constraints and saved Things remain intact.


## Map SDK and larger-platform library (2026-09-21)

- Browse all 540 examples: Mapbox, Google Maps and Google Places belong to the key-required filter and each has a grouped builder page. No provider requests or SDK scripts load merely by browsing. The public-only browser harness must omit SDK/keyed examples.
- Open SDK demos at desktop, 390px and 320px. Inspect inputs, key Show/Hide/Clear, setup links, source and reuse tabs; scroll through the full page. Empty keys disable Run. Mapbox secret tokens and malformed inputs fail before loading. Invalid provider keys produce actionable errors, never fake maps/results.
- With a restricted browser key you own, run a Mapbox marker/popup and Google advanced marker. For Places, enable Places API (New), run text/nearby search and autocomplete, and verify actual markers, addresses, attribution and result JSON. Only the first autocomplete prediction is resolved using its session token. Check browser console for CSP violations; provider errors must not expose credentials in Thingtime logs or result output.
- Clear/reset/cancel, changing account and unmounting dispose SDK frames. A saved Thing contains only the catalogue ID and ordinary inputs; credentials/results never persist. A second demo's input/key state remains independent.
- REST Places text/nearby searches send a catalogue-selected POST with bounded fixed fields and masks; arbitrary caller URL/method/body/header choices cannot change that transport. GET providers retain their existing behavior and key redaction. Verify anonymous 401, unknown example 400, and origin capability 1.2.0.
- Re-run the integration-only admin seed. Existing authored copies remain unchanged; the index lists 51 services and all 540 examples resolve to schema-valid component and individual page Things.

- Upcoming visits: completing a future-dated visit removes it from the dashboard upcoming list while keeping it in the planner and property visit history. Cancelled and archived visits also remain absent from upcoming visits.

### Shared discussion acceptance and service galleries

- Component navigation: follow two nested query links on a saved page, then
  return twice with a `$ui` Back control. Reload the deepest page and verify
  Back still returns within that app. A direct deep link uses its declared
  fallback. In Builder View mode, query links and fallback navigation retain
  the selected page and mode; unrelated pages and external links stay intact.

- Media forms: render two new `tt-form` instances using one save Action. Bind
  completion to its receipt and return each form's operation id. A successful
  save resets only the matching form and gives it a fresh id; rejection,
  unrelated receipts and source refresh preserve typed fields and retry ids.
  Saved-record forms never reset from this receipt. Attachment helper text and
  linked-URL controls follow their configured values; upload readiness disables
  submit while empty, pending, failed or committed, and clears after reset.
  With attachments selected, bind `committedTargetId`/`committedIds` from the
  same receipt and confirm the completion reset keeps every saved file: after
  the form clears, the saved record still resolves its attachments and no
  `POST /api/v1/attachments/delete` fires for them. Unbinding those two props
  must be the only way to observe that delete.

- Saved Components: embed `tt-discussion` for an authorized Thing. At desktop
  and 390px, post a comment and nested reply, react, search, and refresh; keep
  the canonical discussion controls and refresh page sources only after an
  accepted write. Builder previews stay inert, malformed targets never mount
  a loader, and another account cannot see a private target's discussion.
  Authored post projections, children and callbacks must be ignored. Wrap the
  discussion in authored Action markup: comment controls must not invoke the
  ancestor Action from the template's capture handler.

- Post a plain or rich comment/reply on a workspace Thing, including a nested
  reply. Refresh the media gallery only after server acceptance; rejected writes
  must not trigger refresh. A failed gallery refresh must leave the accepted
  comment visible without retrying or duplicating its write.

- Franchise list controls: seed more than 20 authorized records; check 5/10/15/20 sizes, next/previous/page selection, filter reset, clear filters and empty matches across directories, Trash, linked records, history, media and comments. Infinite mode appends batches and stops at the last record; changing mode or filters resets the window. Search must find older cursor-backed comments/media, including attachment-free intermediate pages, and stop on failed/non-advancing cursors. Planner filters and per-day paging preserve cross-page moves in the complete day order. Check controls and opened record menus at desktop and 390px without horizontal overflow.

- Shared Thing discussion paging: with more than twenty authorized comments,
  search for text on an older cursor page and verify rich comment controls remain
  available. Check 5/10/15/20 sizes, next/previous, author filters, empty
  matches and infinite mode at desktop and 390px. Inaccessible comments must not
  appear in the batched post projection; rejected or non-advancing cursor pages
  must stop automatic loading, with an explicit retry for recoverable failures.

- Device command confidentiality: generic Thing exact-id and discussion reads must reject owned device-command rows, including live and expired filesystem results and upload chunks. Only the dedicated device command result endpoint may return its authorized, unexpired result.

### Native controls in the demo apps (2026-09-22, PR #886)

- [ ] Done & Dusted `/p/dusted`: the Focus timer card shows 25 minutes; the
      15/25/50 buttons change the length with no network run (signed out too);
      Start counts down, Pause/Reset work. Done page: "Clear all done…" opens
      a native dialog; Escape closes it; "Yes, clear them" runs the delete.
- [ ] Thingmon `/p/thingmon-dex`: "Hide unseen" hides the silhouettes and
      flips to "Show all"; paging keeps the grid. `/p/thingmon-keeper`:
      "Delete my Thingmon data…" opens a dialog; the red button inside runs
      the reset. `/p/thingmon`: Explore shows a one-line result panel (no JSON).
- [ ] Snapquest challenge page: "Un-claim…" confirms in a dialog. Pixel Garden
      shed: "Compost the garden…" confirms in a dialog.

- Builder record navigation: throttle the source request, follow a related record link, and verify old edit/archive controls disappear before the new result arrives. Reopening the same binding may paint its cached data; another record, viewer, page or sharing context must not inherit it.

- Builder app portability: preview each generated Component and Action through the signed mutation workflow before migration. A valid app must fit without raising review limits; confirm record labels, zero values, empty text, archived references, missing references, and every planner day match the original app after title normalization.

## Web standards Builder app (2026-09-24)

- [ ] Constructor examples compare calling with using new. Confirm boxed false
  is truthy, exact BigInts retain decimal strings, a single numeric Array
  argument creates holes, and typed-array copies stay independent while buffer
  views observe source writes. Test native alignment/bounds failures and the
  separately labelled 4096-element/byte demo allocation limit.
- [ ] Promise construction records a synchronous executor, asynchronous thenable
  assimilation/reactions and first-settlement behavior. Proxy reads obey fixed
  property invariants and refused writes preserve target values. RegExp calling
  versus construction preserves/copies identity correctly. Save an edited
  Promise or typed-array program, reopen/reload/run it, and check private owner
  access plus anonymous refusal. Weak/finalization examples make no GC promise.

- [ ] Run TypedArray intrinsic recipes across numeric widths and BigInt types.
  Check byte windows, signed wrapping, clamping, exact decimal strings,
  callback thisArg/visit order, native bounds errors, mutation, and shared
  subarray versus copied slice storage. Unavailable constructors stay explicit.
- [ ] Drive native generator next/return/throw with caught and uncaught errors,
  including a yield during finally: cleanup suspends before final return.
  Helper return closes its source; a wrapper with no return must not invent
  source closure. Hidden async-from-sync and for-in examples show the actual
  language protocol trace, not a simulated public receiver. Missing-throw
  cleanup reports whether the current engine matches ECMA-262 2026.
- [ ] Edit generator cleanup and return values, save through the catalogue
  workbench, reopen/reload/run the private Component and retain both values.
  Verify collection deduplication, Unicode iteration and UTF-16 containment
  against actual browser output. Run javascriptIntrinsics.test.ts on Node 22
  and the current runtime so engine differences remain visible.

- [ ] Run HTML form recipes with boolean false, fractional meter values, edited
  text-selection offsets/direction, replacement text, radio values and validity
  messages (including empty to clear). Verify native outputs and control state;
  serialization alone does not prove current value/checked/selection state.
  Save/reopen/reload/reuse a form program as a private Component.
- [ ] Run `HTML_FORM_BOUNDARY_FIXTURES` in the actual opaque runtime. Both
  select remove overloads and option-node insertion must work. Growing a
  detached options collection repeatedly must spend the cumulative node budget,
  and length 301 must fail before allocation. Retained ValidityState remains
  live. Detached form reset must be refused and remain requires-context in the
  catalogue; a no-op native call must never count as a completed reset demo.

- [ ] Run detached DOM recipes with edited text, selectors, attribute names,
  token values and text offsets. Confirm native results and projected changes:
  append/insert/replace/remove, sibling reordering, text splitting, class-token
  changes, attribute writes, queries, node/attribute collections and fragments.
  Document factories do not count as constructor coverage. Save an edited DOM
  program as a private Component, reopen/reload/run it and reuse it in Builder.
- [ ] DOM runs refuse previous-run handles, window/defaultView/constructor
  access, script/resource elements, event/URL attribute writes and markup
  setters. Repeated detached subtree cloning must hit the allocation budget;
  repeated requests cannot extend the worker deadline. An invalid selector's
  native SyntaxError is catchable. Repeated handles preserve identity, native
  void results remain undefined, and missing registered browser members report
  unsupported. The rendered projection is not a live browsing-context receiver.
- [ ] Run `DOM_BOUNDARY_FIXTURES` from `domBoundaryFixtures.ts` in the actual
  opaque runtime. Named form controls must not hide cloned descendants or tree
  depth, shadow native inspection/mutation accessors, or break projection.
  Ordinary control names remain usable. A shallow Document clone must fail
  ownership validation, just like a deep clone from another document.

- [ ] Change class initial/increment/setter values and observe private state,
  static fields and brand checks; change `this`/`super` receivers and generator
  values. Compare postfix/prefix returns, logical assignment with null/false,
  do-while with a negative limit, switch default/fall-through, labelled breaks,
  async iteration, and real template cooked/raw arrays. Save/read/update a
  class Component through the API and confirm the full program survives.
- [ ] Template segments containing backticks, `${...}` and zero through five
  adjacent backslashes remain literal text in plain and tagged templates.
  Control characters, Unicode separators, emoji and lone surrogates preserve
  their cooked values without executing source-looking segment text.
- [ ] Malformed switch case entries and rest parameters in class setters fail
  with the compiler validation message before any worker is launched.
- [ ] Inspect `Element.prototype.classList` and `Document.prototype.URL`: report
  accessor availability without Illegal invocation. An intermediate accessor
  reports an unresolved receiver requirement, not unsupported or a guessed
  value. Getter side effects must never run during inspection.
- [ ] Warm the prior runtime URL, then deploy changed compiler nodes. The
  no-store runtime HTML must reference a new script digest and load current
  code. Verify both runtime responses use no-store, the HTML digest matches JS
  bytes and scoped opaque CSP still applies before filesystem routing.

- [ ] Change event cancelability and preventDefault; observe the dispatch return
  and defaultPrevented flag. Once/removal/aborted observable subscriptions stop
  later deliveries. stopPropagation retains same-target listeners, while
  stopImmediatePropagation stops them. Delivery-time target/currentTarget and
  eventPhase are captured before the event resets. Test abort reasons, first
  signal selection, onabort, timeouts and throwIfAborted with both states.
- [ ] Run stream examples with changed chunks, reasons and BYOB capacity. Check
  tee outputs, pipeTo closure, concurrent transform reads/writes, writer queue
  pressure and lock release. BYOB responds with real bytes and invalidates its
  view; controller errors reject reads/writes, while transform termination
  closes readable output and rejects writes. Split UTF-8 decoding and
  compression round trips preserve content. A missing ReadableStream.from
  reports unsupported; invalid byte/format inputs remain errors. Saved event
  and stream Components retain callbacks, full programs and exactly their used
  parameters through the normal API. No account/network capability is added.

- [ ] Run the runtime audit with `TT_STANDARDS_AUDIT_LANGUAGES=webapi`. Exercise
  URL/query/header/form mutations, Blob byte slices, body JSON/form decoding,
  UTF-8 encodeInto capacity and geometry transforms with changed inputs. Check
  observed return values, not only successful compilation. Invalid
  `URL.canParse` input returns false and `URL.parse` returns null; invalid body
  JSON remains an error. Missing members report unsupported before execution.
  Window-only matrix string parsing remains marked as needing context.

- [ ] Run `audit:web-platform` against the local managed runtime. Default
  JavaScript fixtures exercise valid receivers/callbacks for Intl, Object,
  Reflect, Promise, Set/Map, resizable buffers and byte encodings. Missing
  capabilities report `unsupported` before execution; final-property getters
  are not invoked during availability checks. Invalid input remains an error.
- [ ] Install `web-standards` through the suite API on a disposable local stack.
  Reinstall with `onlyMissing`; IDs stay stable and customized parts remain.
  Run `TT_STANDARDS_TEST_URL=http://127.0.0.1:<web-port>
  TT_STANDARDS_TEST_DATABASE_HOST=127.0.0.1:<mongo-port>
  corepack pnpm --dir remix run test:web-platform` for real API install, private
  component save/read/update, anonymous denial and exact-fixture cleanup.
- [ ] Open `/p/web-standards`, search `dialog` with HTML selected and Explore.
  The URL and card list use actual field values. Clear the search; empty text
  clears the query. Change coverage; navigation and pagination preserve filters.
  Query controls collect only declared names from their own form group.
- [ ] Reload filtered results and navigate between language links. Search,
  language and coverage fields adopt the returned defaults; Explore again keeps
  those filters. While a response is delayed, edit a field: the late default
  must preserve that draft. Run the opt-in `HtmlTemplateField.browser.test.ts`
  with `TT_PLAYWRIGHT_MODULE` for all field types. It bundles the actual field
  component into an intercepted browser fixture, without an app server or data.
  The full `check-web-standards-browser.mjs` flow supports
  `TT_STANDARDS_TEST_BUILT_CLIENT=1` after a build, retaining real local API
  calls while intercepting only public built client assets.
- [ ] Exercise unary/shift operators, break/continue, try/catch/finally, optional
  access with null, and computed Symbol iterator/RegExp/species properties.
  Saved definitions retain the complete program and editable inputs. Abstract
  clauses without their own fixture remain inspection-only.
- [ ] Run dialog, open/close it and use Escape. Change CSS display and confirm
  computed output changes. Change Array.prototype.at arguments from `[0]` to
  `[2]`; the result changes from 1 to 4. Save example template, follow its Thing
  link, edit its complete program and reuse it as a Builder component.
- [ ] Edit the live program to an infinite loop. It times out within two seconds
  and the outer app remains usable. A fetch to the app/API is blocked; opening
  the runtime directly still has its opaque-origin CSP. Raw source, dynamic
  evaluation, script/iframe tags, event-handler attributes and input patterns
  do not execute in the account document. Stop removes the frame and worker.
  Worker startup has a separate ten-second bound; the two-second execution
  clock begins only after readiness. A slow start must not be labelled a
  runaway program, and repeated ready messages cannot extend execution.
- [ ] Switch account/component and verify inputs, draft and result reset. At
  desktop and 390px inspect navigation, search, detail, editable program and
  results through the footer: no horizontal overflow, clipping or overlap.
  Inspect runtime support separately from published/draft status. Inspection
  and context-dependent entries must remain labelled as incomplete demos.
- [ ] Run schemas, action packs, actions, components, webpages, capability and
  Web Platform suites; build client/server and verify Vercel runtime assets/CSP.
  Exercise the bundled server API too: JSON inventory initialization must not
  silently vanish from Nitro's lazy module initialization.

### Edited Web Platform drafts and JSON Action inputs (2026-09-24)

- Change a workbench definition and its inputs, including false, zero, empty
  text, null, nested arrays and literal `{name}` / `$input.name` text. Run it,
  save the edited Component, read the exact Thing, reload its Component preview
  and reuse it in Builder. Definition, defaults and results must match.
- Enter invalid program/input JSON and click Save: show a form error and make
  no save request. Correct it and save once; one private Component is created.
- Edit parameter defaults/types and remove a parameter: stale form overrides
  must not reappear or replace the new defaults. Check desktop and 390px widths.
- Create a JSON-input Action in the guided editor and inspect/run it. JSON
  strings are literal at the API; form JSON is decoded exactly once. Verify
  omitted defaults, explicit null and nested Action calls. Oversized resolved
  defaults/child inputs refuse before executing; anonymous reads stay denied.


### Authored form pending state and dialog close content (2026-09-27)

- [ ] Bind a control to page.id on a live page and in Builder; after copying
  the page, the copied control must identify its new page. No page operation
  may bypass API ownership/ACL checks.

- [ ] During a saved Action, bind tt-form disabled and its save label to pending.
  Fields pause and show the authored saving label, then re-enable on success,
  failure, or cancelled confirmation. Preserve failed drafts and existing
  identity/revision. Navigate while pending; completion must not mark the new
  screen busy or clear its pending state. A sibling Component remains usable.
- [ ] Render a custom close SVG and accessible label in tt-dialog. Verify mouse
  dismissal and Escape at desktop/390px; unsafe SVG/HTML event props stay inert.

### Live Web Platform form contexts (2026-09-27)

- Run `liveFormFixtures.ts` programs in the real served opaque runtime. Edit all
  four reset controls, click the button named `reset`, and confirm authored
  defaults return. Also use named controls `addEventListener` and `id`: native
  binding and event target identity must survive property shadowing.
- Request submission with the required input empty: observe `invalid` and
  `valueMissing`, with no submit event. Type a value and request again: the real
  canceled submit event names the referenced `send` button. Clicking the second
  submit button instead reports `publish`. Check/reportValidity return false
  before valid editing and true afterward; the document never navigates.
- Type a partial number (`-`) for `badInput`, a short string for `tooShort`, and
  type a long string before applying a smaller maxlength for `tooLong`. Inspect
  the actual input/invalid event's native validity flags. Correct each input and
  check again; flags clear. Change length parameters and repeat.
- Refuse missing/out-of-surface element arguments, unregistered methods,
  malformed observation bindings and immediate method errors without a later
  success overwriting the error, including programs that also contain worker
  steps. Register observers before immediate calls.
  After more than ten observations only ten receipts remain; repeated event
  dispatch reaches the 200-event limit without recursive runaway.
- Confirm form context is opt-in on the Component iframe and that Vite, built
  Vercel output and hosted runtime CSP retain an opaque origin, network refusal
  and `form-action 'none'`. No same-origin, popup or top-navigation grant. An
  ordinary document program without form context retains `allow-scripts` only.
- Save edited requestSubmit/reset programs through the canonical API and the
  workbench, reopen/reload and reuse on a Builder page. Context, event bindings,
  element arguments and defaults persist exactly; anonymous reads return 404.

### Authored native menus (2026-09-27)

- Open a saved tt-menu at desktop and 390px near a viewport edge. Its popup
  must stay inside the viewport without resizing the surrounding card/grid.
  Edit its trigger SVG and item styles; scoped colors and spacing still apply.
- Arrow keys, Home/End and typing move among enabled items; Space/Enter activate.
  Escape restores trigger focus. Clicking outside or opening another menu closes
  the old menu. A disabled/inert trigger cannot open or dispatch an Action.
- Choose a saved Action and an app link; they keep the same Component runtime,
  form boundary and page identity. Open a tt-dialog from a menu: the menu closes,
  the modal stays visible, its Action still works, and dismissal restores focus.
  Test nested menu dialogs again after rerender/navigation and in Builder view.
- Bind closeDisabled to pending in a menu dialog. During a delayed save, Close
  and Escape cannot dismiss it; success still closes it. With two closed sibling
  dialogs sharing that Action, only the open dialog may restore trigger focus.

- Type text and spaces in a dialog opened from a menu: menu keyboard handling must not intercept modal input or move its focus.
### Web Platform ECMAScript receivers (2026-09-27)

- Run the receiver/prototype programs in the served opaque browser runtime.
  DataView edited endianness changes the actual backing bytes; a BigInt above
  Number precision round-trips exactly, and invalid byte offsets return errors.
- Iterator map/filter callbacks remain lazy until consumption; find/every/some
  stop early. Compare the remaining original iterator. Empty reduce uses its
  initial value; negative take/drop limits return native errors.
- WeakMap keys retain identity after editing their fields; an equal-looking
  second object is absent. getOrInsertComputed runs its callback only for a
  missing key. WeakRef/FinalizationRegistry examples must never assert GC timing.
- Promise finally preserves fulfillment/rejection unless cleanup throws. Bound
  functions preserve their receiver despite a subsequent call receiver override.
- Edit a prototype's inherited label and an error's instance name. Only fresh
  per-run objects change; native prototype relationships and defaults remain.
  Async/generator constructor examples invoke the corresponding function family.
- Save edited DataView, iterator, Promise and prototype Components, read them
  back through the canonical API and reopen/reload their previews. Programs,
  edited defaults and behavior survive; anonymous reads remain denied. Missing
  native members and SharedArrayBuffer report unsupported in their actual context.

- Constructor allocation limits: numeric, numeric-string and array-like DataView backing inputs above 4096 reject with an explicit demo-limit error; small numeric buffers still zero-initialize and null preserves native conversion. Oversized iterator materialization also rejects before iteration.


### Web standards binding and assignment patterns

- Edit object and nested-array destructuring demos: defaults run only for
  undefined, null stays null, elisions skip values, nested defaults and rest
  preserve native results. Object/array assignment retains RHS identity.
- Verify computed keys, renamed bindings, own enumerable symbol rest keys,
  getter order, inherited/hidden exclusions and partial assignment on failure.
  Older engines may read an excluded getter twice; preserve and flag that
  native discrepancy instead of substituting a passing result.
- Test pattern declarations, ordinary/arrow/async/generator parameters,
  destructured rest parameters, class methods, catches and all loop kinds.
  Compare let/const closures with shared var and assignment loop targets.
- A trailing array-pattern elision must consume its position; empty and partial
  patterns must perform native iterator cleanup, including initializer errors.
- Reject malformed/defaulted rest targets, assignment references in binding
  contexts, optional targets, compound destructuring assignment, code-fragment
  identifiers and patterns exceeding shared depth/size/node budgets.
- Save an edited pattern Component, reopen and reload it, and run with the
  persisted inputs. Owner read succeeds; anonymous read remains 404. Confirm
  both capability manifests advertise actions-run 1.19.0 and the served runtime
  hash matches the current compiler while retaining the sandbox CSP.


### Web IDL option dictionaries and callbacks

- Edit EventInit/CustomEventInit defaults and verify native boolean conversion,
  cancelable dispatch and arbitrary detail. Callback objects receive their own
  this; once, passive, capture-matched removal and AbortSignal lifetime affect
  actual delivery. Retain native engine differences.
- Construct Blob/File values with MIME, line endings and lastModified options;
  inspect real bytes and timestamp values. Construct Request/Response metadata
  with normalized headers/body, native enum/method/status errors and a following
  AbortSignal. Record engines that ignore window or differ in error types. These examples must never send a network request.
- Split multi-byte decoding across calls; compare stream, fatal and ignoreBOM.
  Exercise every geometry dictionary field in a browser, omitted defaults,
  inconsistent matrix aliases/is2D and negative rectangle dimensions.
- Observe native queue desiredSize and size callbacks, pipe preventClose,
  preventAbort/preventCancel and signals; verify locks release after settlement.
  Compare default/BYOB readers, detached supplied views and min validation.
- Exercise source/sink/transformer callbacks, auto-allocation, ordered writes,
  backpressure, flush and cancellation. Missing Transformer.cancel must report
  unsupported. Reserved stream types must expose their native rejection.
- Numeric strings must not bypass the 4096-byte allocation limit. Reject numeric
  or array-like byte lengths and overlong chunk lists before allocating/looping.
- Edit a stream options Component, save/reopen/reload/run, verify its inputs and
  full saved callbacks remain intact, and confirm anonymous read remains 404.
  Run the real local API round-trip separately from the opt-in test skip.
- Check both capability manifests for actions-run 1.20.0 and verify exact hosted
  source, runtime artifact and isolated CSP before production delivery.


### Web Standards live event bindings (2026-09-27)

- Run `npm --prefix remix run test:web-platform` and `test:api-capabilities`.
  Compile all 107 live event examples and preserve edited boolean input references
  through the actual Component API/save-draft path; anonymous reads must be 404.
- In the live opaque frame, verify capture -> selected handler -> later listener
  -> ancestor bubble ordering; stopPropagation retains the sibling listener and
  stopImmediatePropagation removes it. `once` runs once; passive cancellation has
  no effect. Native IDL replacement removes the old handler.
- Return false from a native on-handler with real pointer input and verify
  `defaultPreventedAfterDispatch` becomes true. Microtasks can run before native
  return-value processing, so do not treat an in-handler receipt as final.
- Verify real typing/selection, required-form invalid/submit/reset, dialog
  requestClose cancellation, popover state, scroll, drag/drop, command invokers,
  local image load/error and CSS animation/transition lifecycle receipts.
- Exhaust the event budget with repeated native clicks and multiple listeners. Expect one terminal
  error, no outer method result replacing it, and no surviving program listeners.
  Partial setup failure/unsupported operations also stop their prior bindings.
- Save an edited event program as a private Component, reopen/reload/run it,
  compare owner-visible program data, and verify anonymous API access is 404.
- Check desktop/mobile preview layout and confirm both capability manifests show
  actions-run 1.21.0 plus the exact runtime asset hash before and after promotion.


### Web Standards native media programs (2026-09-27)

- Compile all media programs with `test:web-platform`, run both capability
  manifests, and roundtrip edited numeric/boolean controls and clip bytes through
  the real catalogue/Component API and authored save-draft Action. Verify private
  owner readback and anonymous 404, then remove only exact disposable local IDs.
- Run the real opaque runtime: audio/video/source load metadata, native IDL
  lifecycle handlers, play/playing/ended/pause, seek events, speed/volume changes,
  reload/emptied and current properties. Decode both clips; inspect video quality,
  codec support, buffered/played/seekable ranges and invalid-media error state.
- Dynamic `muted` content attributes do not prove current mute state. Verify the
  explicit saved setter produces `muted: true` before playback and preserves
  false after editing. Zero volume and native out-of-range rejection both work.
- Observe actual play promise fulfillment and rejection. A later media event must
  retain the rejection, and a later pause or refused attribute write must fence
  the older promise's result.
  Reset, pagehide, unsupported setup and exhausted event budget stop old bindings
  and playback. Missing methods/properties report unsupported, never success.
- Refuse object-valued or inherited input references, wrong scalar types,
  arbitrary/readonly properties, mixed property/method grammar, external media
  sources, non-media receivers, and more than eight media nodes.
- In Builder save edited seek/speed/mute inputs, reopen/reload/run the private
  Component and verify real playback state. Check desktop and narrow mobile
  controls stay within the frame. Match source SHA, both 1.22.0 manifests,
  runtime hash and restrictive CSP on preview and production.

### Canvas program receivers (2026-09-27)

- Run all Canvas recipes in the real opaque runtime. Assert actual pixels,
  matrix values, save/restore state, width-reset transparency and native radius
  exceptions. Explicitly verify a 24px font reads back as 24px and paints/measures
  text; a detached Document's ignored font write is not successful coverage.
- Verify Path2D self-addition and copies cannot grow exponentially past the
  path budget; negative/oversized ImageData dimensions, inferred tall pixel
  arrays, five canvases, oversized bitmap edges, filters with URLs, relative or
  oversized fonts and foreign handles are refused before expensive work.
- Surface handles must refuse parent/runtime-document access and root removal;
  surface and detached contexts cannot mix. Run existing DOM/form boundary
  fixtures to preserve detached ownership, clobber defenses and node budgets.
- Native context outputs may contain extra browser fields; project the published
  settings while still rejecting unknown author inputs. Missing text metrics
  remain explicitly unsupported. No account, network or iframe permission grows.
- Edit gradient colours/stop, save through the authored Action, reopen, reload
  and run the private Component; verify the native pixel and preserved inputs.
  Repeat on production @lopu after matching source, runtime hash and both
  actions-run 1.23.0 manifests. Anonymous reads must return 404.
- Inspect desktop/mobile drawings and controls for overflow. Confirm completed
  drawings remain visible, Stop clears the frame, and repeated Run starts fresh.

### SVG program receivers (2026-09-27)

- Run all SVG recipes in the opaque browser runtime; assert native namespaces,
  geometry, text metrics, unit conversion, readonly animated-value exceptions,
  transform matrices, native factories and primitive IDL constants.
- Bbox option support must change native measurements on fixed filled, stroked,
  marked and clipped geometry. Silently ignored dictionary fields are unsupported,
  even when getBBox returns successfully. Input edits cannot alter the support probe.
- Refuse external references/paint, executable attributes, foreignObject, surface
  escape/removal, 129 SVG nodes, 33 list items and oversized initial/live/nested
  viewport writes. Compact signed coordinates and newline-separated language
  lists must not bypass the initial list limit. Unit conversion retains physical
  viewport dimensions; tolerate native float precision when checking conversions.
- Primitive constants must cross the normal worker transport without exposing
  constructors or invoking accessors. Run the existing Canvas and DOM/form
  boundary fixtures to retain context and ownership restrictions.
- Edit colour, shape width and rotation, save through the authored Action, reopen,
  reload and run the private Component. Compare preserved inputs and native angle/
  matrix output. Anonymous reads return 404. Check desktop and 390px layout,
  retained completed drawings, Stop cleanup and fresh repeated Run.
- Verify exact preview/main deployment source, runtime hash, unchanged restrictive
  CSP and both actions-run 1.24.0 manifests before production @lopu save/reload.

### SVG filter programs (2026-09-27)

- Run every filter recipe and svgFilterBoundaryFixtures through the opaque runtime.
  Compare original/filtered output for each primitive, including PNG image/tiling,
  alpha transfer, convolution, lighting and turbulence. Native paired blur,
  Boolean, integer, string, region and list mutations must return real values.
  Literal SVG Boolean attributes serialize true/false, unlike HTML presence flags.
- Refuse excessive blur, radius, octaves, convolution order/list values, regions,
  filter/node counts, relative unit mutation and external/non-PNG image data.
  Detached native number insertion cannot bypass its destination filter limit.
  Malformed repeated numeric input must reject without regex backtracking.
- Run existing SVG/Canvas/DOM/form fixtures. Filter ownership checks must not call
  Element accessors on Document, text or other non-element receivers.
- Edit colour and X/Y blur, save a private Component through the authored Action,
  reopen/reload/run and verify persisted defaults plus native output. Anonymous
  reads return 404. Check desktop/390px, retained drawing, Stop and fresh Run.
- Verify preview/main deployment source, runtime digest, unchanged restrictive CSP
  and both actions-run 1.25.0 manifests. Missing browser members report unsupported.

### CSS function comparisons (2026-09-27)

- Run every function and published-value recipe with default and edited inputs.
  Supported edits must change native computed output. Compare visible controls,
  3D perspective, grid tracks, shape clipping, paused easing progress, anchor
  geometry and nested generated counters. Unsupported syntax must retain an
  honest native fallback rather than a manufactured result.
- Run cssProbeBoundaryFixtures: arithmetic, parameterized property/target,
  accepted missing-variable syntax, rejected declarations, pseudo-element reads,
  scoped comparison, missing targets, closed pseudo-element vocabulary and
  field limits before/after substitution. Named form controls cannot shadow the
  native geometry method. Legacy syntax-only programs without #sample retain
  their null computed result. CSS.supports(true) is not visual proof.
- Published-value aliases retain interactive coverage. The paged-media element()
  must not accidentally receive the same-name image function's implementation.
- Round-trip edited programs through catalogue, private Thing storage and the
  authored save-draft Action. Save/reopen/reload/run an edited width expression,
  verify its native pixel result, and confirm anonymous reads return 404.
- Check desktop/390px controls, page overflow, retained completed output, Stop
  frame removal and fresh Run. Run prior SVG/filter/Canvas/DOM/form regressions.
- Match exact preview/production source, runtime digest, restrictive CSP and both
  actions-run 1.26.0 manifests before production @lopu verification.

### Web standards: CSS Typed OM

- Run all 249 Typed OM programs with their default and edited input sets; verify
  the native value/selected member changes where supported. Missing colour APIs
  must report unsupported rather than a fabricated result. Exercise real unit
  conversion, dimensional records, matrix output and visible transforms.
- Run `typedCSSBoundaryFixtures.ts`: one-inch conversion yields 96px, scoped
  map writes affect the sample, constructed rule maps remain editable, computed
  maps refuse writes, and foreign handles, static namespace escapes, invalid
  input types, stylesheet imports and excessive expression composition fail.
- Native style-map iteration must fit the existing request budget; declared-map
  iteration demonstrates its real entries without traversing every computed
  property. Re-run CSS/function, SVG/filter, Canvas, DOM and form regressions.
- Save an edited transform through Builder, open its private Component, fully
  reload and run it. Verify the authored amount survives and the computed
  transform matches it. Check anonymous API denial, Stop/fresh Run, desktop and
  narrow preview rendering. Keep the program editable and reusable on another
  Builder page through normal Component references.


### Web standards: CSS Object Model

- Run all 102 CSSOM programs with default and edited inputs. Compare native
  declaration values/priorities, rule lists and computed styles. CSSRule.cssText
  remains its specified no-op; imported sheets can raise native SecurityError.
  Missing page descriptors and ignored baseURL options report unsupported.
- Run cssomBoundaryFixtures: awaited replace returns its native sheet, grouping
  rules retain parent identity, adopted sheets affect the owned sample, computed
  declarations reject writes, and escaped selectors find their actual element.
  Refuse foreign sheets, runtime-document access through a shadow host, root
  attachment outside the owned sample, closed roots, excessive nested/cumulative
  rules, text and adopted sheets. Window.open and constructor escape stay closed.
- The complete authored adoption recipe must compute 120px/180px for its
  default/edited inputs; outer sample styles must not override shadow styles.
- Stop or deadline during pending native replacement must prevent late replies
  from reviving the worker. A native rejection ends cleanly with one cleanup.
- Round-trip edited CSSOM programs through the catalogue Action and private
  Thing APIs. Save an edited adopted stylesheet in the workbench, fully reload
  and run the saved Component, reuse it on a separate Builder page, check the
  computed width, anonymous 404, Stop/fresh Run and desktop/390px overflow.
- Re-run Typed OM, CSS, SVG/filter, Canvas, DOM and form browser regressions;
  match runtime digest, restrictive CSP and both actions-run 1.28 manifests on
  exact preview/main deployments before calling production @lopu delivered.


### Web standards: layout and Geometry (2026-09-27)

- Run all 130 CSSOM View and 19 remaining Geometry examples with default and
  edited inputs. Compare native rectangles, scroll positions, caret hits, range
  rectangles, quad points/bounds, matrix values and media-query matching.
  Read-only screen metrics and iframe move/resize restrictions stay explicit.
- Await native scroll completion, including engines returning an interrupted
  dictionary. Stop/deadline must discard late results. Native WebIDL mixin
  accessors may live on unnamed prototype layers: capture registered names
  through the native chain without reading shadowing instance properties.
- Run layoutBoundaryFixtures: refuse runtime/parent/global escapes, outside
  hit-test nodes, foreign shadow roots, malformed options, unbounded geometry
  and unrelated surface mutations. An initial Range cannot expose its runtime
  document. Owned shadow-root contents support scoped caret testing.
- Observe real mouse/viewport events; dispatch an explicitly synthetic media
  query event and verify isTrusted=false. Remove the exact legacy callback,
  dispatch again and verify no further receipt; Stop releases handlers.
- Round-trip edited programs through the catalogue Action and private Things.
  Save/reload/run a scroll Component, reuse its reference on another page, and
  verify native offsets, anonymous 404, Stop/fresh Run and desktop/390px layout.
- Run existing CSSOM/Typed OM/CSS/SVG/filter/Canvas/DOM/form regressions. Match
  preview/main source SHA, runtime digest, restrictive CSP and both actions-run
  1.29.0 manifests before production @lopu delivery.

### Web standards: native observer programs (2026-09-27)

- Run all 81 Mutation/Resize/Intersection Observer programs with default and
  edited options. Verify actual native callback records, projected fields and
  changed output. An unavailable IntersectionObserverEntry constructor or
  callback field reports unsupported, never a fabricated successful result.
- Run observerBoundaryFixtures: takeRecords drains five queued mutations before
  callback delivery; disconnect clears the next queue; oldValue and receiver
  identity match the native records. Resize/intersection unobserve/disconnect
  must suppress later changes. Resize box selection responds to border changes.
- Reject foreign targets/roots, unregistered callbacks, observer/callback
  allocation overflow, invalid options, nested batches and async operations in
  a synchronous batch. A rejected async command must not have been invoked.
  Callback exceptions end the run; Stop/deadline disconnect resources, discard
  late callbacks and keep the outer app responsive.
- Round-trip edited programs through the catalogue Action and private Things
  API. Save in the actual workbench, reopen, fully reload and run the saved
  Component, then reference it from a second private page. Verify anonymous
  404, Stop/fresh Run, and desktop/390px layout without horizontal overflow.
- Run existing native DOM/form/Canvas/SVG/CSS/Typed OM/CSSOM/layout regressions,
  compiler/protocol and capability tests. Both manifests and the client require
  actions-run 1.30.0. Verify the built runtime hash and deployed commit before
  claiming preview or production delivery.

### Web standards: native range programs (2026-09-27)

- Run all 40 added live/static range recipes with default and edited input.
  Observe actual native text, cloned/extracted fragments, wrapper markup,
  comparisons, boundary nodes and offsets. Static offsets stay fixed while
  a live range follows inserted text. Preserve existing surface geometry demos.
- Run rangeBoundaryFixtures: native IndexSizeError stays catchable; cloned
  ranges remain independent; extraction moves text. Reject initial runtime
  document access, selecting the surface root's parent, surface tree edits,
  foreign handles and unknown StaticRangeInit fields. Concrete prototype-chain
  getters must work when AbstractRange has no own boundary accessors.
- Reject fragment scripts, resources, attributes, foreign content, malformed
  tags and token/text overflow before native parsing. Escaped markup remains
  inert text. Reuse the existing worker deadline, node/work/handle budgets.
- Round-trip edited programs through the catalogue Action and private Things.
  Save/reload/run in the actual workbench, reference the saved Component from
  another private page, check anonymous 404, Stop/fresh Run and 390px overflow.
- Run compiler, capability, schema, Action, Component and page tests; native
  DOM/layout regressions; build/typecheck. Verify both actions-run 1.31.0
  manifests, deployed source SHA and runtime digest before production delivery.

### Web standards: native animation programs (2026-09-27)

- Run all 111 animation programs with default and edited keyframes/timing. Check
  real interpolation and computed styles, playback state, ready/finished
  promises, changing targets/timelines, native keyframe copies and query results.
- Run animationBoundaryFixtures. Check exact half-way interpolation, clone
  timing independence, trusted finish/cancel/remove events, native handler `this`
  identity and shadow queries.
  Actual native keyframe errors remain catchable. Refuse foreign effect/target/
  timeline handles, unsupported option fields, excess objects/keyframes/values,
  forged callbacks and asynchronous reads in synchronous DOM batches.
- Detect ignored getAnimations pseudoElement filters with a real pseudo-effect;
  report unsupported instead of presenting an unfiltered result as a success.
  Draft iterationComposite/startTime support must remain honestly reported.
  Native Event.isTrusted own accessors must distinguish constructed from trusted
  playback events. Pseudo-element samples must not invoke commitStyles.
- Edit JSON inputs and save in Builder. Fully reload the private Component,
  run its edited definition, reference it from a second private page and confirm
  the same native result. Verify anonymous reads return 404, Stop removes its
  frame, a fresh Run works, and 390px editing/results do not overflow the page.
- Run platform/compiler, capability, schema, Action, Component and page tests;
  the broader DOM/CSS/SVG/observer/range native audit; lint, build and typecheck.
  Verify both 1.32.0 manifests, exact deployed source and runtime hash in preview
  and production before claiming delivery. Clean up disposable local fixtures.


### Timeline large Thing regression

- Grow a valid data Thing past 2 MiB through requests below the ordinary body cap.
  It must still shrink, update, restore supported content and delete successfully.
- Verify full retained reconstruction, including escaped text and Unicode crossing
  part boundaries. Missing/altered/foreign parts must refuse reconstruction.
- History pages stay within their response budget; no part payload or credential
  is exposed by generic Things reads/search. Generic part edits/deletes refuse.
- Account bytes include retained large content exactly once. Deletion transfers
  the same logical bytes into history rather than charging the part envelopes.

### Web standards: native ARIA object programs (2026-09-27)

- Run every ARIAMixin program with default and edited values/references. Compare
  actual native property assignment with attribute reflection; clear values with
  null. Unsupported native properties must remain explicit.
- Run ariaBoundaryFixtures: null versus empty relationship lists, string false
  versus null, stable element/cached-array identity, immutable native FrozenArray,
  old snapshots after attribute reset, shadow ancestry, wrong/foreign handles,
  64-reference bounds, detached relationship refusal and resource-attribute denial.
- Save an edited relationship Component, fully reload and run it, then reuse that
  same Component on a second private Builder page. Check anonymous reads return
  404, Stop removes the frame and a fresh Run restores the edited result.
- Check 390px and desktop inputs/results, and both animation tiles after the
  stage height fix. Saved user definitions must remain untouched by catalogue updates.
- Run platform, capability, schema, Action, Component and page suites, native
  regression audit, lint, typecheck comparison and production build. Verify both
  1.33.0 manifests and exact deployed runtime in preview and production.

## Public schema copies, durable chat files and Lopu instructions (2026-09-27)

- [ ] Run `test:schemas`, `test:migrations`, `test:components`,
      `test:attachments`, `test:lopu`, `test:lopu-chat-streaming`,
      `test:lopu-streaming`, `test:lopu-ui` and `test:api-capabilities`.
- [ ] Seed through `backfill-user-storage-accounting`; anonymously read every
      `schema-<id>` from the registry. Copy Post, a collection/root schema and a
      user schema; preserve nested fields, enum constraints, bounded JSON,
      render and `forkOf`. Extend the copy and create an ordinary private Thing.
      Copies never acquire protected native write powers or mutate the source.
- [ ] On a real local upload form, choose an actual file, wait for Ready,
      click Use file and submit. No invalid Post type, reserved `component-` ID or unfinished-file error;
      both content URL and attachment ID persist in the returned Thing. Repeat
      desktop/mobile, retry a failed commit, and deny anonymous file access.
- [ ] Run `scripts/verify-schema-files.ts` using the isolated setup in README.
      Save a chat photo to a folder and a Product property, retry the same tool
      identity (same file), delete the source chat and compare exact saved bytes.
      Reject foreign, blocked/pending, linked-only and unapproved sources.
      Moderation updating a fresh copy must not prevent transactional placement.
- [ ] In Settings → Lopu, add/edit/remove instructions, toggle one off, save and
      reload. Only enabled entries reach the next provider request. An admin
      edit of the base prompt appears in the public viewer and the next chat,
      voice, musing and recording-analysis request. Start a new direct voice
      session to receive a changed prompt. Check desktop and 390px layouts.
- [ ] Ordinary users cannot edit shared guidance or write another account's
      instructions. Guests/service accounts cannot read private instructions.
      Stale revisions return 409; drafts survive background refresh and failed
      saves. Account switching never displays or sends the previous list.
      Custom instructions cannot replace server permissions or Confirm cards.
- [ ] Generate the Xcode project and build the iOS simulator target. Web and
      native direct voice require voice-session 1.2.0 and use its instructions.

### PR #954 integration regressions

- [ ] In Ask before running mode, saving a chat attachment and extending a Schema show a real Confirm card before writing. Full access permits the same tools; scheduled read-only work still refuses them.
- [ ] Retry a private file save as the first request finishes: retain the completed independent file. Reject mismatched retry metadata without deleting that file; cleanup claims must not cross pending-to-ready finalization.
- [ ] Verify all current registry kinds, including Timeline definitions, appear in the public Schema projection and pass the ordinary Schema validator.
### Web standards: reusable native XPath objects (2026-09-27)

- Run all 30 XPath entries with default and edited programs; assert actual scalar,
  ordered node, iterator and snapshot results, not just successful execution.
- Verify Document, constructed evaluator and compiled expression paths, optional
  arguments/result reuse, namespace maps, Node resolver identity and nullable
  prefix lookup. Keep wrong-type, malformed-expression and unresolved-prefix
  exceptions native; compare unknown numeric result types with the same browser.
- Remove a snapshot node and verify its retained identity/length. Mutate an
  iterator's tree and verify invalidIteratorState and native InvalidStateError.
- Reject surface/scalar escapes, foreign/fabricated contexts, wrong result
  handles and asynchronous resolver impersonation before native evaluation.
- Exercise nested predicate, traversal, actual whole-tree/text and accumulated
  compiled-query work limits. String literals containing brackets/slashes must
  not be treated as XPath traversal syntax.
- Round-trip edited Action-produced programs through private Component writes,
  assert anonymous 404s and idempotent installation, then save/reload/run in the
  Builder and reuse the same Component on another private page. Verify Stop and
  fresh Run, desktop and 390px layout, and unchanged opaque runtime CSP.
- Check both 1.34.0 manifests and exact runtime/deployment identity in preview
  and production before claiming that the new objects are live.

### Web standards: native traversal and editable synchronous callbacks (2026-09-27)

- Run all 41 entries with default and edited programs; check exact native node
  order, getter values, method results, callback identity and pointer state.
  Compare TreeWalker reject pruning with NodeIterator's skip-like rejection.
- Exercise iterator reversal and removal on both sides of its reference pointer,
  TreeWalker currentNode outside its original root but inside the owned document,
  zero-mask callback suppression, null/function/object filters, native return
  conversion and recursive-filter InvalidStateError followed by successful reuse.
- Keep callable callbacks strict in the built classic IIFE: an omitted native
  receiver must remain undefined, never become the runtime Window. Check object
  callback this, callback-thrown falsy data, native errors and nested handle identity.
- Refuse asynchronous tokens, foreign/wrong handles, prototype/global/async
  escapes, large trees and callback work/collection/depth limits. Check literal
  copies (including property-name text) and joins before allowing unbounded allocation, and catch/finally loops.
- Edit the filter's program logic itself, not only selector inputs. Round-trip
  Action-produced definitions through private Component writes, preserve all
  callback nodes, assert anonymous 404 and idempotent suite installation. Save,
  reload and Run in Builder, reuse the same saved Component on a second page,
  verify Stop/fresh Run, and inspect desktop/mobile layout.
- Run the broader native regression audit after changing the shared bridge and
  worker error transport. Verify both 1.35.0 manifests, unchanged opaque sandbox
  policy and exact runtime/deployment identity on preview and production.


### Direct Timeline branch lookup (2026-09-28)

- On the disposable replica set, run `test:timeline:branch-merge` and
  `test:timeline:home-scope` with the guarded `TIMELINE_TEST_BASE`. Lookup must
  return the exact named branch/Thing head, reflect its next accepted push,
  leave published content/history untouched, and feed an exact checkout.
- Query a missing membership, another signed-in account, stale account/source,
  duplicate selectors and mixed page/version selectors. Expect 404, 404, 409,
  and 400 respectively; anonymous reads return 401 and rate limits fail closed.
- Create the same branch and Thing ids in home and a custom database with
  different names/versions. Concurrent explicit-home and selected reads must
  remain separate and leave the surrounding selection unchanged.
- `test:timeline` additionally covers two exact owner-scoped storage lookups,
  canonical public projection, a cold local branch cache, queued push retention,
  delayed-reply revision protection and cancellation after an identity change.
  No visual Builder behavior is introduced by this increment.

## No-login draft preview and agent export

- In a clean browser, open Builder's no-login draft link; paste the affirmation
  transfer, render, edit the argument, render again, download JSON and reload.
  Confirm no login/temporary-user/API traffic, no persistence on reload, opaque
  origin storage denial, and exact text/line breaks through the real renderer.
- Call `thingtime_render_and_export` through the stdio SDK client. Save the
  inline JSON/PNG resources; validate the JSON and dependency closure. Capture
  1440×1000, 390×844, 320×844 and the first viewport's card-only crop. Check
  400×560 desktop card bounds, 24px phone margins, no overflow and stable hash.
- Reject malformed/oversized input, duplicate/ambiguous/missing references,
  unknown schema, remote CSS/assets, Actions in inactive branches, unsafe props,
  expansion exhaustion, invisible/overflowing content (including zero font size
  and transparent CSS Color 4 colors), invalid crop/viewport,
  render exceptions and overlapping requests. Failed exports return no images.
  A failed editor render retains the last good preview without allowing export.
- Run the opt-in browser tests, not only their default skip. Round-trip the
  actual exported JSON through the normal importer on the dedicated disposable
  `draftPreview` replica; allow fresh IDs, verify dependency remapping/private
  ACLs/anonymous 404, normal reexport and cleanup. Never use existing accounts.
- Keep local protocol/browser/import acceptance distinct from CI and deployed
  verification. Setup and commands: [draft workflow](docs/no-login-draft-preview.md).


## Password manager and native AutoFill

- [ ] On desktop and 390px, add two entries for one website, edit/reorder custom
  fields, mask/reveal, close/reopen and delete one without changing the other.
  The heading clears the fixed navigation and device safe area.
  Labels and controls wrap without overflow. Tab switching or a capture picker
  must mask secrets without discarding an unfinished entry.
- [ ] Upload a synthetic TOTP QR; compare rotating codes to RFC 6238 vectors.
  Screen scan uses the selected screen/tab and stops all tracks afterwards.
  Invalid images, oversized images, HOTP and FIDO handoff codes fail clearly.
- [ ] Preview/import 1Password 1PUX/CSV, Chrome CSV and Apple CSV; test quoted,
  multiline and whitespace-sensitive passwords, Unicode, custom fields, TOTP,
  cancellation, malformed ZIP and bounded expansion. Export acknowledgement
  is required; 1PUX re-import preserves complete ordered Thingtime entries.
  More than 2,000 accounts export as numbered parts that all import successfully.
- [ ] Use the HTTP fixture with two owners: session unlock, other-owner denial,
  account-switch fence, same-origin proxy handling, no-store, exact retry,
  stale revision, delete tombstones, password recovery and immediate revocation.
  Generic Thing reads/search/export and Timeline must not expose credentials.
- [ ] Native catalog contains no passwords, TOTP secrets or private keys. Reject
  scoped/temporary/service identities, unavailable vault configuration, wrong
  origin, bad body, stale session and revoked access before decrypted responses.
- [ ] Check a configured desktop endpoint against a signed native app. Ordinary
  unconfigured web servers must not forward passwords to production; desktop
  forwarding is restricted to its loopback UI and selected HTTPS endpoint.
- [ ] Managed worktrees sharing a repository basename must have distinct PM2
  names/ports; starting this checkout must not remove another checkout's stack.

- Vercel functions retain image binaries for their target CPU/OS and stay below
  the function size limit even when local dependencies include other platforms.

- Password QR capture: close/hide the editor while the picker or video is pending. The scan cancels immediately; any later stream stops before pixels are read. Blank-frame errors and playback timeouts must also stop every track.

- Password vault routes reject request-scoped internal Action actors for every operation, even if the internal request carries an Authorization header. A full browser session is required directly; internal account authority cannot substitute for it.

## Android native device pairing

- [ ] Run `android/scripts/test-mobile-devices.sh` against a disposable local
  account and a test emulator/device; inspect the installed Things card and
  Check connection round-trip, then relaunch and confirm the same device ID.
- [ ] Pause or navigate while prepare/complete is in flight; no stale bridge
  reply may reach a new page/account. Retry the saved completion without
  generating a duplicate device. Reject unsupported server capabilities.
- [ ] Cross-origin frames/documents cannot invoke pairing; cookies and node
  credentials never follow redirects. Responses and encrypted records are bounded.
- [ ] Corrupt or transplant an encrypted record to another account/origin:
  fail closed with no plaintext fallback. Verify no-backup storage and that
  native secrets do not appear in bridge replies or logs.
- [ ] Check Android system bars and keyboard at narrow and foldable widths.
  Web controls must stay inside the native inset container; WebView padding
  alone does not reliably move its rendered page away from status/navigation bars.
- [ ] Revoke then explicitly reconnect; confirm a full account and selected
  server are required. Pairing alone must not request storage/Photos permission
  or advertise background sync/continuous presence.


### File-sync verified content (2026-10-17)

- [ ] Run `test:file-sync`, `test:attachments` and `test:api-capabilities`.
  Composite multipart checksums must never compare equal to whole-file hashes;
  reject wrong part boundaries, noncanonical digests, changed object versions,
  source changes during hashing and account/root changes while reading.
- [ ] Run the README's opt-in `file-sync-fingerprint.integration.mts` against
  a disposable local upload-approved account. Check two real parts, identical
  start/complete retries, matching cloud/local fingerprints, an independent
  whole-file download hash, anonymous 404, deleted-file 404 and fixture cleanup.
- [ ] Fingerprint requests obey the existing content ACL/moderation/expiry and
  rate limits, remain private/no-store, reject image/cache variants and never
  expose storage URLs/keys/versions. Missing checksums, 404, 409, offline and
  oversized responses must preserve the current sync state, not imply deletion.
- [ ] Both compiled manifests advertise `api.attachment-content` 1.13.0.
  Full native transfers, zero-byte files, large-part streaming and production
  object-storage acceptance remain separate items in `docs/mobile-file-sync.md`.


### Stable cloud file revisions (2026-10-17)

- [ ] Run `test:files`, `test:file-sync`, `test:attachments`, `test:things`,
  `test:timeline`, `test:schemas` and `test:api-capabilities`.
- [ ] Run `file-versions.integration.mts` with the README's disposable local
  fixture. Replace real bytes while retaining the file ID, race two expected-head
  commits (one winner), replay an old operation after later edits and look up its
  original receipt. Different input under an old operation must fail.
- [ ] Verify every successful edit in the canonical Timeline; a failed append
  or accounting operation must roll back file publication and attachment binding.
  Never accept a client draft as proof that a file mutation ran.
- [ ] Live files list once; retained byte attachments and Trash stay out of the
  normal owner library. Move into a folder, reject a pre-move revision, delete
  the folder and verify reparenting/history without losing file content.
- [ ] Trash and restore through guarded commits, including an older attachment;
  independently hash both versions. Generic hard deletion and bound attachment
  cleanup must fail. Retained bytes stay charged. Verify anonymous/foreign
  refusal, blocked/linked/expired/bound upload rejection and home-plane fencing.
- [ ] Built manifests expose files 1.0.0, things 1.34.0 and bulk 1.6.0. Native
  background transfers and the version/conflict/retention UI remain in the full
  sync acceptance ledger; this backend acceptance does not substitute for them.

### Cloud sync transport and interrupted execution

- [ ] Run `test:file-sync`: close/reopen IndexedDB after an accepted commit loses
  its response; resume with the same pinned folder/file identity and confirm that
  no source is opened and no bytes are uploaded again.
- [ ] Interrupt before publication after upload completion; retry reuses the
  ready upload. Reject changed immutable journal destinations, stale revisions,
  foreign receipts, mismatched bytes, oversized responses and unsupported APIs.
- [ ] Switch account/root/origin during a request. Stop before further writes;
  verify expected-actor/data-plane headers against the real API. Signed object
  PUTs must omit cookies, account credentials and referrers.
- [ ] Run the opt-in `scripts/file-sync-cloud.integration.mts` with a disposable
  localhost account: real multipart interruption/restart, lost accepted commit,
  stable replacement, independent hashes of retained versions and executor Trash.
  Remove temporary test admin access and restart; verify the account is non-admin.


### Paged inventory storage (2026-10-18)

- [x] `inventoryJournal.test.ts`: ingest 100,000 distinct paths in bounded pages,
  reopen during ingestion and after sealing, then compare every ordered path.
  A partial capture remains unreadable and preserves the prior complete capture.
- [x] Reject missing/reordered pages, altered retries/generations, duplicate IDs,
  case/Unicode collisions and missing/file/aliased parents, including invalid
  ancestry after a committed validation page. Retrying cannot publish a prefix.
- [x] Cancel validation after one page, reopen and resume from its durable cursor.
  Check every account/origin/data-plane/root/device boundary, concurrent exact
  retries, scoped discard and migration of existing version-2 runs/checkpoints.
- [ ] Exercise the real browser IndexedDB and installed Mac/iOS adapters with
  paged source generations and the integrated planner. Native/cloud scanning,
  paged run/checkpoint execution, million-path and throughput acceptance remain
  open; the current live sync limit is still 10,000 combined paths.

## Editable file sync configuration

- [ ] Run `test:file-sync`, `test:schemas`, `test:api-capabilities` and
  `test:things`. The `file-sync` schema copies without mutating its system
  definition and accepts only its bounded typed fields; private native paths,
  URIs and credentials never enter the authored configuration.
- [ ] Run README's `file-sync-configuration.integration.mts` on a disposable
  loopback account. Verify private create/list/reload, all policy choices,
  invalid path refusal, stale-edit 409, normal cleanup and logout. Confirm the
  runtime reads the actual public `author.id` projection, rejecting other owners
  and shared audiences. View all eleven fields in `/docs/schemas#schema-file-sync`.
- [ ] After a saved configuration changes direction, destination, exclusions,
  revision, owner, origin, data plane or device, old local approval must not
  authorize a new plan. Paused/offline/unknown-network/unknown-charging conditions
  must not produce mutations. Stored configuration alone grants no access.
- [ ] Exclude a child, then delete its parent on the other replica. Keep the
  excluded child and its ancestor folder; allowed siblings may still sync.
  Apply exclusions to both inventories and baseline, and reject incomplete,
  case/Unicode-colliding or missing-ancestor scans before filtering. This
  regression prevents exclusions from turning protected descendants into
  apparent empty-folder deletions.
- [ ] Native approval persistence and policy rechecks during
  actual native transfers remain separate acceptance in `docs/mobile-file-sync.md`.


## Mobile sync connection editor

- [x] In an installed iOS WebKit app, start a real foreground transfer after
  native approval. Inventory and byte requests must retain the Window receiver
  for `fetch`; copying the function into a transport must not cause an illegal
  invocation. The editor browser fixture rejects an unrelated fetch receiver.

- [ ] Open `scripts/mobile-sync-editor.browser.html` in the local dev browser.
  Exercise the real editor/useApi with synthetic native and Things responses.
  Save all settings, reload before saving, and verify complete draft restoration,
  including whitespace-only names and unfinished invalid exclusion text.
  Backup disables deletion propagation; empty/invalid destinations/exclusions
  cannot dispatch. Repeat at desktop 1280px and mobile 390px/320px, including
  long folder names, checkbox wrapping and lower save/error controls.
- [ ] Lose the next accepted create/edit reply; readback confirms the same
  connection without a duplicate write. Go offline before saving, reload, and
  retry the fixed pending ID/payload. Retry never silently edits an uncertain
  payload. The real-API configuration integration covers both accepted reply
  losses through the same save helper, exact write counts and stale edits.
- [ ] Change the saved version elsewhere before saving. Preserve the full local
  draft, inspect saved settings without discarding it, then explicitly replace
  the draft with a freshly read saved version. Do not silently overwrite.
- [ ] Remove native access during editing: keep the saved connection and mark
  missing access. If no mutation was dispatched on the first attempt, the draft
  stays editable. Do not unlock a previously uncertain write on a failed grant
  check. A confirmed existing save can be read back without restoring the grant.
- [ ] Quota/disabled draft storage blocks HTTP dispatch. Another tab replacing
  the draft disables further edits until reload. Account/origin/device/data-plane
  changes cannot retarget a save; requests carry both guards and stale async
  completions are fenced, including React StrictMode remounts.
- [ ] Check paginated private cloud folders/connections, excluded invalid/shared
  connections, cached first paint and missing-grant labels in signed-in native
  apps. The synthetic fixture is not proof of real picker/background transfers.

- [ ] In transport fixtures, classify storage requests by parsed exact origin,
  never a URL prefix that would accept a lookalike host. CodeQL flagged the old
  test-only prefix check; production transport authorization is separate.


### Complete cloud folder inventory (2026-10-17)

- [ ] With a disposable local account, run `test:files`, `test:file-sync` and
  `scripts/file-versions.integration.mts`. Read a private root containing nested
  folders, a stable file and an ordinary note: return all folders and the exact
  live file revision/fingerprint, exclude the note and trashed files, and allow
  an explicitly complete empty subtree. Remove fixtures via normal APIs.
- [ ] Concurrent metadata edits between breadth reads must not mix versions in
  one snapshot. One query per breadth level must serve sibling folders; reject
  missing/cyclic ancestors, foreign/shared/namespaced descendants, malformed
  metadata, traversal and case/Unicode aliases without a partial result.
- [ ] Entry, depth, byte and total time limits must fail the whole scan, close
  cursors and preserve the worker's prior complete baseline. The total budget
  must also cover transaction retries. Anonymous, duplicate/mixed selectors
  and custom-storage requests must not disclose a tree.
- [ ] Change owner, origin, root, device or data plane during capability checks,
  HTTP or body streaming: cancel/refuse the observation. Abort and oversized or
  malformed replies must never become an empty successful scan. A successful
  inventory alone must not authorize a later write.


### Recoverable nested cloud uploads (2026-10-17)

- [ ] Run `test:files`, `test:file-sync` and the opt-in
  `scripts/file-sync-cloud.integration.mts` with the disposable local fixture.
  Lose the accepted parent-creation response, reopen the durable journal, then
  interrupt a multipart upload and lose its final commit reply. Resuming must
  create exactly one nested tree and preserve both independently hashed byte
  versions without rereading bytes after a confirmed commit.
- [ ] Race identical folder-create operations: return the same immutable receipt
  and charge/create once. Race different IDs using case/Unicode-equivalent names:
  one wins and the other receives 409. Reject occupied IDs, changed replay input,
  private/namespace/ancestry violations and client-authored Timeline drafts.
- [ ] Edit or delete a created folder via ordinary Things APIs: its original
  receipt must remain immutable and replay must not recreate it. Children must
  reauthorize the current destination before creation. Roll back on quota/history
  failure or filename normalization; do not run effects from aborted attempts.
- [ ] Verify new directories consume no file byte source, missing parent mappings
  fail before dispatch and original parent IDs survive IDB reopen. Folder deletion
  remains unsupported by this adapter and must not become a blind recursive
  delete. Remove acceptance folders only through normal APIs and retain accounted
  file versions in private Trash.


### Foreground mobile upload recovery (2026-10-17)

- [ ] In the synthetic mobile editor, choose an unpaused Backup connection.
  Use cellular under Wi-Fi-only policy: Upload refuses before mutation. Restore
  Wi-Fi, lose the next upload reply, reload and retry; the original folder is
  recovered once. Hold the next scan, start, Stop, reload and Retry; progress
  survives and the run completes. Verify controls at 1280, 390 and 320px.
- [ ] Run `test:file-sync`: missing/malformed native policy signals and old
  bridge versions cannot authorize transfers; v1 IDB upgrades preserve pending
  work, stale/incomplete runs cannot complete a checkpoint, and changed reviewed
  configuration stops effects. Interrupted scans must never become empty trees.
- [ ] With the disposable local account/upload setup, run
  `scripts/file-sync-foreground.integration.mts`. Lose an accepted file commit,
  reopen the journal and recover without byte reupload. Fail the completion
  checkpoint, edit local bytes, then recover the original common baseline from
  immutable receipts and replace the same file without a false cloud conflict.
  Independently hash the downloaded bytes; repeat without changes makes no PUT.
  Restore temporary env settings/restart and retain accounted Trash versions.
- [ ] Native acceptance remains separate: on iOS and Android verify paired
  conditions, real selected-file upload, revoked grant, account switch,
  background/foreground and device revocation. Do not infer native background or
  continuous network enforcement from foreground/mock acceptance.


### Android verified range reads (2026-10-17)

- [ ] Scan an 8 MiB + 17 byte fixture and read every 64 KiB range through fresh
  readers sharing scoped proofs: count exactly one file of provider bytes for
  aligned ranges, and compare independent full hashes. Verify unaligned reads
  spanning chunks. Same-size/same-timestamp changes must fail for touched chunks
  and the full pre-publication verification, including a ready-upload retry.
- [ ] Clear/evict proofs or change owner/origin/grant namespace: fall back to
  full source verification. Cancellation and incomplete streams return no bytes.
  Legacy clients must continue to get full-file checking by default.
- [ ] Run Android debug/JVM/lint and the normal emulator suite. Separately run
  optional `THINGTIME_FOLDER_UPLOAD_TEST=1` with only the documented synthetic
  picker folder and disposable upload-approved local account. Verify the actual
  Upload now control, cloud file identity and downloaded SHA-256; retain accounted
  bytes in Trash and restore temporary admin env. Generated provider tests alone
  do not prove this optional installed-app picker/upload path.


### Bounded download ranges and staged publication (2026-10-17)

- [ ] Run `test:attachments`, `test:api-capabilities` and `test:file-sync`.
  Require attachment-content 1.14.0, exact HTTP 206/ETag/Content-Range and byte
  count; reject duplicate/mixed selectors, oversized ranges, wrong versions,
  truncated/oversized storage bodies and redirects. Reauthorize after reading:
  revoked access or changed content must return no bytes.
- [ ] Run the foreground integration script with `--large-download` and the
  disposable local fixture. Read 17 MiB + 17 bytes via bounded ranges, compare
  independent whole-file SHA-256 and multipart fingerprints, deny anonymous and
  wrong-version reads, and refuse the source after cloud replacement. Restore
  temporary env/restart PM2; retain accounted versions in private Trash.
- [ ] In executor tests, stage a nested download, lose its accepted publication
  reply, reopen IndexedDB and recover without new byte reads/stages/publications.
  Local destination races, source changes, invalid stage proofs and changed
  account/origin must refuse publication. No native publisher must refuse the
  port entirely. Native platform staging/CAS/relaunch acceptance remains separate
  from these adapter tests; never enable download controls on fixture evidence.


### iOS private download staging (2026-10-17)

- [ ] Run `MobileSyncStagingTests`, `MobileFolderTests` and
  `MobileDevicePairingTests` on a concrete simulator after XcodeGen. Receive
  8 MiB + 17 bytes in bounded chunks, reopen, replay a lost acknowledgement and
  verify the full multipart hash. Inject failure after byte flush but before the
  checkpoint: resume at the acknowledged offset, discarding only the extra tail.
- [ ] Reject changed immutable operations, foreign owner/origin, gaps, oversized
  chunks, altered replay bytes, checksum mismatch, symlinks and corrupted finished
  stages. Empty files/folders retain the shared JSON shape, including explicit
  null `sha256`; completed stages are reverified before reuse.
- [ ] Exercise actual WebKit capability injection and native handler dispatch
  through an owned synthetic bookmark. Verify injected and ready-event file access
  versions both use 1.1.1. Require owner checks before and after each
  request and an untouched selected folder. This synthetic authentication test
  must not be reported as cloud/native or OS-picker acceptance.
- [ ] Run `test:file-sync`: missing/breaking staging capability, malformed native
  progress/proofs, changed source and cancellation fail closed. Reopen after a lost
  native chunk reply without writing acknowledged bytes again. Rebuild/install
  the final simulator app, verify its binary and launch/render it. Native write
  approval, publication CAS/retained conflicts and process-kill recovery still
  require their own acceptance before enabling downloads.


### iOS approved download publication (2026-10-17)

- [x] Run selected native staging/folder/pairing tests: same-volume absent-file,
  empty-directory and replacement publication; retained original bytes; reopen
  after rename before receipt; immutable receipt after a later local edit;
  expected-target mismatch, symlink escape and an uncoordinated final-check race.
  A raced edit must remain retained and pending, never receive a success receipt.
- [x] Native picker grants start read-only. Verify missing write approval refuses
  actual WK bridge publication; explicit synthetic consent permits only the
  matching scope/settings/grant. Settings/revision changes, reselect and removal
  invalidate consent. These tests do not substitute for a real consent click.
- [x] Run `test:file-sync`: negotiate publication capability separately, reject
  forged receipts/approval bindings, recover lost native replies and failed
  baseline checkpoint writes using the original operation, preserve later edits
  and refuse download deletion propagation.
- [ ] In the authenticated installed iOS app, choose a disposable Files folder,
  save a download connection, cancel then approve the native dialog, download
  nested real cloud bytes and compare independent hashes. Edit settings/reselect
  the folder and require renewed consent. Check narrow and wide layouts.
- [ ] Kill/relaunch after native rename but before receipt persistence; recover
  without repeating swap. Edit before recovery and verify pending conflict plus
  both retained versions. Test local/iCloud/third-party providers, offline,
  protected storage locked, low disk space and physical devices. Unsupported
  providers must preserve both sides. Add conflict resolution/restore acceptance
  before describing these pending cases as automatic convergence.


### Installed iOS download acceptance and real process exit (2026-10-17)

- [x] In iPhone 17 Pro / iOS 26.5, pair through Things, choose only the empty
  acceptance folder in Files, save an unpaused download connection with deletion
  propagation off, cancel then approve the real native dialog. Cancellation
  leaves the folder empty. Download nested real cloud files, independently verify
  17-byte and 8 MiB + 17-byte SHA-256 values, repeat, then replace the cloud binary
  with 8 MiB + 31 bytes. Verify the replacement hash, retained original hash/inode
  and unchanged file inode/mtime. Relaunch retains completed progress.
- [x] Deliberately exit the native test host after rename but before receipt;
  recover in a different process for create, replace and edit-before-recovery.
  The last case remains pending and retains both versions. This is process-exit
  evidence, not reboot or physical storage-power-loss evidence.
- [x] After the polling/cancellation fix, repeat native cancellation and retry
  while periodic device status refresh runs. No "another device request" error
  should interrupt the transfer; cancellation must not imply lost folder access.
- [x] Edit the saved connection name/revision and require new native approval;
  cancel, retry and approve in build 33, then complete the transfer.
- [ ] Re-select the folder and require renewed native approval. Check wide
  layouts and physical/iCloud/third-party providers separately.

### Android private download staging (2026-10-17)

- [x] Run JVM contract tests and `SyncStagingTest` on Android 15 / API 35:
  canonical multipart bytes, short tail, empty files/folders, explicit null
  digest fields, reopen/replay, incomplete progress, changed immutable bindings,
  foreign scopes, bad paths, oversized/gapped/altered chunks, corrupt checkpoints
  and modified completed stages. Verify private symlink/directory/FIFO refusal;
  hard links must be refused either by Android's platform policy or staging.
- [x] Hold a writer after fsync and cancel a waiting caller. Assert only one
  native lock descriptor exists before/after cancellation and the writer can
  complete. Repeated successful calls must not leak private file descriptors.
- [x] Run `android/scripts/test-mobile-staging-process.sh`: kill the actual
  test host after payload fsync before progress save, then after finished-stage
  save. Fresh-process verification must reuse the original operation, discard
  only the unacknowledged tail, preserve the completed proof, verify all
  8 MiB + 17 bytes, and pass the production shared TypeScript codec.
- [x] On the authenticated installed WebView, assert staging capability is
  present and publication capability is absent. Send a full 64 KiB base64 chunk
  envelope for an unregistered grant and require the native permission error,
  without a private URI in the response or a transport timeout.
- [ ] Through the installed Android app's real picker, verify stage dispatch
  with an actual account/grant, changed account, revoked grant, navigation and
  cancellation. No private URI/path may appear in responses. Private staging
  must leave the selected folder untouched and must not enable Download now.
- [ ] Verify Android 8.0 compatibility on a supported runtime, low-disk failure,
  reboot and physical storage behavior. Implement and separately verify native
  write consent, publication recovery/retained conflicts and provider writes
  before claiming Android download acceptance.

### Android native write approval (2026-10-17)

- [x] Registry tests: same-URI re-selection during consent rejects the old
  generation; changed owner/site/root/device/revision/hash cannot reuse approval.
  Limit approvals to 32 per selection and replace revisions within one scope.
- [x] Failed approval saves release only newly acquired write access. Removing
  an approved account preserves another approved account; removing the final
  approval releases write access while preserving remaining read references.
  OS write revocation must invalidate a saved approval. Reacquiring the OS grant
  for one connection must not reactivate other accounts or connections.
- [x] Run `THINGTIME_FOLDER_APPROVAL_TEST=1` with the disposable picker fixture.
  In the installed app, Cancel must save no approval, Continue to Files must
  require the exact folder and OS write grant, identical retry must return
  without another prompt, and a changed revision must require fresh consent.
  Re-selection clears approval and unused OS write permission. Responses must
  contain no private URI. Publication capability must remain absent.
- [x] Run the optional directory-descriptor probe on Android 15 local storage:
  directory opens, but relative child access fails `EACCES`. Do not infer atomic
  rename support or scoped-storage bypass from a readable directory descriptor.
- [ ] Verify wrong-folder and revoked-picker results, background/navigation
  during consent, Android 8.0 runtime, physical/third-party providers and
  process/reboot recovery before claiming full native write acceptance.

### Android offline-folder publication backend (2026-10-17)

- [x] Verify nested folders and an 8 MiB + 17-byte multipart file through real
  native staging/publication; scan, ranged read and retry must preserve content
  and the immutable receipt. Ancestor versions must change with descendants.
- [x] Replace conditionally, verify retained original bytes/version, then replay
  an older receipt after a later edit. Replay must not overwrite current bytes.
- [x] Reject stale target versions, case aliases, missing parents, foreign
  account/site/root, changed operations, forged stages and changed source bytes.
  Corrupt or symlinked blobs must fail scans/reads and target preconditions.
- [x] Race two creates and require one file / one receipt. Throw before commit
  and after commit: recovery must distinguish rollback from accepted-response
  loss, never expose a partial entry or delete an uncertain candidate.
- [x] The native stage-copy callback receives a read-only descriptor; changing
  its underlying source during copy must fail final stage verification.
- [x] Run `android/scripts/test-mobile-managed-process.sh` on a disposable
  Android 15 emulator: actual process kills before/after commit and after
  replacement; verify from a fresh process and validate native receipts with
  the production TypeScript codec. Keep the run-ID proof on failure.
- [ ] Integrate native root removal and existing write approval, per-folder
  capabilities and Download now; native creation/read-only Files are covered below. Verify real cloud bytes
  in the installed app before claiming user-facing Android download delivery.
- [ ] Verify API 26/physical devices, reboot/power-loss, low storage, retention,
  Files edits, background scheduling and large-root behavior separately.


### Android offline folders in Files (2026-10-17)

- [x] Cancel native creation before confirming: no root/catalog is created.
  Create a synthetic named offline folder, select it in the real system picker,
  and verify **Check folder** reports its published file. Visually navigate
  Files to the nested 8 MiB + 17-byte fixture and verify all bytes via the real
  ContentResolver. The initial manual run timed out before selection; the
  successful retry reused that empty root and cleaned its fixtures.
- [x] An explicit canonical document path must open the correct starting folder
  and breadcrumbs. Cross-root/ancestor requests and hostile IDs fail closed.
  Stable file IDs survive replacement; existing readers keep original bytes.
- [x] Refuse every writable descriptor mode, directories, cancelled opens,
  corrupt/symlinked blobs and cross-account native root selection. Unknown
  projection columns cannot disclose native paths or account identifiers.
- [x] Installed provider requires `MANAGE_DOCUMENTS` plus explicit URI grants;
  an ungranted shell UID cannot enumerate roots. Native exposure is required,
  and v1 catalog migration keeps existing roots hidden with stable IDs.
- [x] Removing Thingtime access keeps offline files. The acceptance fixture
  separately removes only its synthetic root and blobs after verification.
- [x] Refuse oversized child metadata without returning a partial listing;
  provider queries must remain bounded even for a native catalog at the limit.
- [x] Re-run all three process-loss publication cases after schema migration;
  retained bytes and shared receipts remain recoverable.
- [ ] Verify physical/API 26 devices, system reboot, low storage, cancellation
  during creation, writable Files editing and cloud Download now separately.


### Android foreground offline-folder downloads (2026-10-17)

- [x] Per-folder capability is required by publication bridge 1.1. Generic SAF
  roots, missing roots and incompatible versions cannot reach approval/staging.
  Legacy iOS publication 1.0 remains compatible; Android cannot use that fallback.
- [x] Native adapter rejects cross-account/root/device scopes, stale selection,
  removed or OS-revoked read grants, changed configuration and failed approval
  persistence. Revocation during copy leaves no committed entry or receipt.
- [x] Approval permits private catalog publication without OS write permission;
  Files descriptors remain read-only and removal preserves published bytes.
- [x] Media worker must not intercept pinned sync ranges, fingerprint JSON,
  expected-actor/data-plane or no-store requests. Preserve native API response
  status, exact version and byte-range headers; retain normal media cache tests.
- [x] Real cloud download through installed Android controls: cancel native
  approval, retry with approval, independently hash text and nested 8 MiB + 17
  bytes, then repeat without changing native entries. Use the private disposable
  fixture/runbook in `android/README.md`.
- [x] Visually inspect both downloaded files in Android Files, return to
  Thingtime, remove access and verify files remain. Final API 35 suite: 46
  executed checks, two opt-in process cases skipped (`OK (48 tests)`).
- [ ] Verify real cloud replacement/reapproval, physical/API 26 devices, low
  storage, system reboot, background scheduling and large-root performance.

### Two-way foreground connections (2026-10-17)

- [x] Mixed upload/download run survives lost cloud and native replies and
  journal reload; confirmed operation identities and one publication per side
  remain stable. A repeated converged run has zero mutations.
- [x] Refuse two-way execution before scanning when native approval is absent
  or deletion propagation is enabled. Conflicting initial bytes stop the whole
  plan before cloud or native effects; preserve both copies.
- [x] Installed Android: use the optional two-way runbook, cancel/allow native
  consent, verify both transfer directions and independent replacements, repeat
  without changing file identities/revisions, inspect Files and remove access.
- [x] Installed Android: change saved settings through the revision-guarded
  Things API, refresh and require renewed native consent. Cancel, compare the
  complete cloud inventory and native identities/full hashes, then allow the
  retry and require unchanged convergence. This models settings saved elsewhere,
  not editing through the connection form.
- [x] Installed iOS simulator: cancel/retry native consent, run mixed uploads
  and downloads, independently replace each side, compare full byte hashes,
  and repeat without changing cloud revisions or local inodes/mtimes. Local
  source edits use disposable container files, not an external Files editor.
- [ ] Verify iOS external Files edits, two-way settings reapproval, concurrent
  same-file edits and interrupted two-way restart recovery.
- [ ] Add Mac receivers, recoverable native trash, explicit conflict resolution,
  native background workers, Photos, peer sync and large-folder acceptance.


### Shared Apple receiver and macOS portability (2026-10-17)

- [x] Run the same native folder/publication cases on macOS and iOS. Verify
  bounded real bytes, grant isolation, symlink/version refusal, concurrent
  receivers, replacement retention and failed-publication recovery.
- [x] Preserve the pre-extraction owner JSON and Keychain account key; keep the
  existing iOS bookmark format and v1 staging/grant records.
- [x] Exercise actual process exits after rename and before receipt on both
  platforms, followed by a fresh process: create, replacement and local edit
  after exit. Preserve originals and refuse to overwrite that later edit.
- [ ] Verify Mac installed picker/consent, account-bound desktop dispatch,
  Keychain/sandbox/TCC behavior, real cloud two-way transfer and signed install.
- [ ] Verify additional filesystems/providers, physical iOS, reboot and low
  storage separately; process exit is not power-loss or background acceptance.


### Mac folder host identity and device disconnect (2026-10-17)

- [x] Use a paired identity to read real temporary bytes; reject other owners,
  devices, origins, traversal and revoked/changed local credentials. Multiple
  native credentials must select exactly one device; never use a cached identity.
- [x] Stage/publish 65,537 bytes only after matching native approval; reject
  cancellation/changed configuration, replay the receipt and preserve bytes when
  the grant is removed. Generic and remotely leased dispatch must reject access.
- [x] Cancel only the matching pending request/dialog. Modal approval timers must
  run in AppKit's modal mode; actual AppKit UI cancellation remains unchecked.
- [x] On the managed loopback stack, verify capability discovery and real signed
  pairing; ordinary browser cookies cannot introspect device identity. Reject
  caller-supplied identity IDs, anonymous/device-token disconnects, malformed
  owner overrides and unknown devices. Disconnect twice; identity becomes 401,
  old claim replay becomes 409 and device history/browser session remain.
- [x] Run `test:devices`, `test:api-capabilities`, targeted lint, the focused Swift
  suite and the Node release build. Full TypeScript remains at the existing 91
  diagnostics. Broader NodeController tests abort under XCTest's missing Bluetooth
  usage description; do not count that run as passing.
- [ ] Expose through Electron only after current browser-account verification,
  origin mapping, native capability/timeouts and network/power conditions exist.
- [ ] Verify real Mac picker/consent, signed Keychain/TCC, interrupted cloud
  transfers, sustained throughput/rate limits, release/install and mobile regressions.

### Desktop folder bridge and proxy scope (2026-10-17)

- [x] Real isolated Electron profile: main-frame IPC + cookie-session account
  checks reject wrong accounts, proxy destinations and child frames. Public
  capability discovery carries no cookies. Cookie changes cancel pending work.
  Native dispatch is synthetic; do not count this as a signed Mac transfer.
- [x] Shared renderer runtime: exact owner/device/origin/request replies, bounded
  native source reads, cancellation before/after context negotiation, anonymous
  signed uploads and canonical-to-bundled API mapping. Reject missing actor/home
  headers, redirects, foreign destinations and wrong proxy response headers.
- [x] Proxy regression: only the explicit desktop sync route/method family may
  forward expected-actor requests. Ordinary web deployments and Browser Actions
  remain denied. Changed destinations fail before consuming mutation bodies.
- [x] Browser StrictMode fixture: desktop folder scan, configuration save,
  foreground completion and unsaved draft reload; desktop and 390px controls have
  no horizontal overflow. Existing mobile folder controls still work.
- [ ] Signed installed Mac: real picker/consent, account switch while dialogs are
  open, Keychain/TCC, upload/download/two-way bytes and interrupted receipts.
- [x] Isolated full-process restart: run `verify:renderer-restart` after Electron
  `build:web` and `verify:web`. Four separate processes preserve shared journal
  IDs, confirmed progress, the completion baseline and pending editor drafts.
  Synthetic receipt recovery must not replay mutations; other scopes stay empty.
  An occupied saved port must refuse startup without contacting its server;
  release it and verify exact recovery. No installed/native acceptance is implied.
- [x] Stable-origin regression: malformed, oversized, symlink and non-file address
  records remain untouched and fail startup. Competing first starts cannot
  overwrite the record; failed bundle loading releases the owned socket; fresh
  profiles have distinct addresses. Loading middleware serves only uncached 503s
  until it is ready. Existing HTTP cache clearing preserves application storage.
- [ ] Signed installed Desktop: verify the same journal/draft persistence with
  real native/cloud transfers and app upgrades; preserve the profile/address
  record together. Older random-port origins are not automatically migrated.
- [ ] Measure native streaming throughput and identity-rate-limit behavior on
  large files/roots; per-64-KiB bridge correctness tests do not establish scale.


### Mac native/cloud transfer and rate-limit recovery (2026-10-17)

- [x] Build `MacFolderSyncFixture` and run `scripts/mac-file-sync.integration.mts`
  with a private disposable loopback account. Real Swift upload/download bytes,
  signed pairing and live identity checks must pass. Synthetic picker/consent,
  conditions and credential storage are explicitly outside installed acceptance.
- [x] Lose accepted cloud and native publication replies. Restart the native
  process, retain the same run/operation IDs, and recover without another PUT or
  publication. Independently hash both destinations; repeat for stable revisions.
- [x] Edit one local file and another cloud file. Both changes converge with
  stable file IDs; old cloud byte versions remain readable and unchanged.
- [x] Trigger the real 240/minute native identity limit. Honor one valid integer
  Retry-After up to 60 seconds, then repeat the live check with the exact original
  credential. The verified run observed one 47-second cooldown and completed.
  Never retry 401/403, invalid/long delays or a second 429. Cancellation, local
  unpairing or credential replacement during the wait stops before retry.
- [x] Disconnect through the owner API; native scanning must fail with 401 while
  selected bytes remain intact. Clean fixtures through canonical APIs and remove
  the private test directory; keep accounted Trash/history.
- [ ] Signed Electron/XPC, actual AppKit approval, Keychain/TCC, sustained native
  streaming and large-folder throughput remain required. The measured 129 native
  calls / 259 verification attempts for this small complete acceptance sequence
  are evidence of remaining overhead, not a performance pass.


### Sync authorization and HTTP deadlines (2026-10-17)

- [x] Model a native cooldown longer than 30 seconds during foreground mutation
  authorization. The regression must fail on the old early timer and pass with
  authorization completed before the request deadline begins.
- [x] Every upload mutation (start, part signing, PUT, completion, file commit)
  reauthorizes before its fresh network deadline; GET lookups do not. Cancellation,
  changed scope and refused approval must prevent the PUT and file commit.
- [x] Run Mac acceptance with `--cooldown-before-upload`: the real preflight took
  61,971 ms, including a 50-second server-directed cooldown, then sent the upload
  with an unexpired signal. Mixed transfers, replacements, lost replies, native
  restart, original IDs and revocation still passed with four PUTs/two publications.
  The forced device-budget pressure is not a throughput benchmark.
- [x] Run all shared sync tests (104 plus one module-mock transport check), targeted
  lint and TypeScript. The latter remains the identical existing 91 diagnostics.

## Mac file range stream (2026-10-17)

- [x] Transfer a range crossing 8 MiB through the real native adapter and shared
  cloud writer; verify full hashes, replacement, lost-reply recovery and original
  operation IDs with `mac-file-sync.integration.mts --large-upload`.
- [x] Check one live native verification before and after the range, 64 KiB
  backpressured frames, and unchanged ordinary XPC bounds. Exercise the actual
  nested sink/ack protocol through an anonymous XPC connection.
- [x] Reject source modification, path replacement, cancellation during delivery,
  sink refusal, malformed/missing/reordered/duplicate/oversized frames and wrong
  final scope/range. Never treat provisional bytes as successful completion.
- [x] Verify an 8 MiB-plus binary range through isolated Electron IPC and reject
  account change before returning it. Native dispatch is a fixture here.
- [ ] Verify the signed installed Mac app with real picker, Keychain and TCC.
- [ ] Benchmark sustained upload/download and large roots; download staging and
  mobile reads still use individual chunk requests. Android download range
  acceptance is recorded below.

## Mac download staging stream (2026-10-17)

- [x] Negotiate Mac staging 1.1 and send 2 MiB cloud ranges as binary Electron
  IPC; retain 64 KiB appends for older Mac, iOS and Android staging 1.0.
- [x] Check bounded helper headers, sequential 64 KiB XPC pulls, truncated and
  oversized sources, malformed offsets and account/main-frame boundaries.
- [x] Recover an interrupted range and a payload-flushed/checkpoint-lost range
  without advancing the durable offset; refuse replay with changed bytes.
- [x] Verify late native identity refusal leaves only private recoverable state,
  while publication still needs separate consent and final content verification.
- [x] Run real APIs with `--large-upload --large-download`: lose a staging reply,
  restart the native fixture, resume at the accepted offset, then verify hashes,
  replacements, original IDs, retained versions and revocation without replay.
- [ ] Verify signed installed XPC/Keychain/TCC, physical mobile streaming,
  abrupt machine power loss, low storage and sustained large-root performance.

### Android binary download range regression — 2026-10-17

- [x] On the installed API 35 app, run the existing two-way acceptance with a
  fresh cloud fixture. Verify staging 1.1, nonzero raw binary frames bounded to
  64 KiB plus their 36-byte nonce, zero legacy append messages, exact cloud-byte
  counts, final hashes, repeated convergence and native settings reapproval.
- [x] Unit transport checks reject malformed/out-of-order frame requests and
  premature completion; cancellation suspends the exact native request. Native
  frame tests ignore stale/duplicate/unsolicited frames and wake on cancellation.
- [x] Real private Android staging: a multi-frame range checkpoints once;
  replay compares every frame; interrupted reads, short frames and loss after
  fsync leave only the old durable offset, and resume truncates extra tails.
- [ ] Verify binary-capable physical devices and an older WebView chunk fallback.

### Sync conflict review — 2026-10-17

- [x] Open a conflicting connection, choose versions across pages, and verify
  Apply stays disabled until every conflict has a valid choice. One-way modes
  cannot reverse direction; folder/type/excluded conflicts cannot become deletes.
- [x] Change either version, identity, content, settings or account while review
  is pending; applying must refuse before writes. Cancellation preserves both
  copies, and Stop transfer removes the pending review and releases the root lock.
- [x] Lose an accepted chosen replacement response, reopen the journal and retry:
  retain the same operation/choice without another upload or prompt. Real cloud
  acceptance independently hashes both retained versions and checks stable IDs.
- [x] Check long filenames, pagination and muted grey preservation reassurance
  at 390px and 1280px without overflow; missing-copy conflicts refer to existing
  data rather than claiming both versions exist.
- [x] Installed Android two-way conflicts: Cancel, keep cloud, keep device,
  independently verify both sides' hashes and repeat convergence after each.
- [ ] Verify installed iOS/Mac review and physical devices; folder conflict
  resolution, keep-both rename, retained-version browsing and restore controls.

### Retained cloud file versions — 2026-10-17

- [x] File Things open home Timeline; malformed, foreign, draft and unsupported
  snapshots do not offer file actions. Content IDs include byte length and
  multipart framing rather than mislabeling the multipart hash as whole-file SHA256.
- [x] Review restore shows the current name; Cancel sends no mutation. A concurrent
  file change refuses the stale command. Review latest file requires fresh review.
- [x] Lose an accepted reply, reopen the version and Retry: the same persisted
  operation completes with one write. Verify account changes during a pending
  read cannot reveal a restore review or enable a download.
- [x] Long names and content IDs fit 390px and 1280px browser layouts without overflow.
- [x] Real API acceptance: serialized restore replay, original/current byte hashes,
  permission failures and canonical Timeline snapshots (`file-versions.integration.mts`).
- [x] Installed Android History/export/restore acceptance (checkpoints below).
- [ ] Installed iOS and Mac History/download/restore acceptance; local device
  retained-version browsing and content-ID search across folders.

### Installed file History and effect replay — 2026-10-17

- [x] File revision cards show their recorded filename and remain discoverable
  under the Files filter and filename search; malformed/unsupported/foreign
  snapshots cannot invent file cards (`browserModel.test.ts`).
- [x] Run `scripts/file-history.browser.html` under React StrictMode: Review
  opens after effect replay; Cancel sends no write; lost reply plus reopen and
  retry uses one operation; account change during a delayed read removes
  download access and cannot reveal a late review.
- [x] Run Android `THINGTIME_FILE_HISTORY_TEST=1` with a disposable local
  account: real History filter, two retained versions, cancel without writes,
  restore and both complete byte hashes. Verify the saved review screenshot.
- [x] Native History export into Android Files (Save As acceptance below).
- [ ] Installed iOS and Mac restore, local retained-version browsing and
  cross-folder content-ID retrieval.

### Android historical Save As — 2026-10-17

- [x] With the installed debug app and disposable History fixture, cancel the
  first Save As dialog; the UI confirms cancellation and no file is created.
  Save both versions to Downloads under the same suggested name. Android adds
  a suffix for the second file; independently check 128 bytes of value 11 and
  257 bytes of value 22. Both cloud versions and restore remain available.
- [ ] Cancel or change account while Save As pauses the activity; a late result
  cannot resume the old export or satisfy a newer request. Backgrounding during
  transfer stops it. Provider interruption must not show saved success.
- [x] Native unit checks reject mismatched version/range headers, redirects,
  truncated/extra/corrupt bytes and cancellation; multipart boundary streaming
  and complete provider-byte verification pass.
- [x] Shared bridge checks negotiate the feature, ignore foreign callbacks,
  reject changed version receipts and abort the native request on cancellation.
- [ ] Physical devices, API 26, low storage, remote document providers, process
  termination during provider writes, and iOS/Mac native exports.
- [x] Refresh/reorder unrelated cookies between export phases without cancelling
  an unchanged session. Changed, missing or duplicate `tt_auth` credentials still
  fail closed (`SessionCookieTest`); native save errors retain actionable guidance
  in the shared History error display (`fileExport.client.test.ts`).


### iOS retained file export — 2026-10-17

- [x] Run AppleFileSync tests: bounded multipart ranges, damaged/short/oversized
  reads, unsafe names and framing, existing-file/symlink collisions, cancellation
  before publication and authorization loss after copying must preserve existing
  files and remove only the unpublished candidate.
- [x] Run FileExportBridgeTests plus the mobile bridge/device/destination tests:
  export support is explicitly negotiated and only the exact auth cookie is
  pinned; missing/duplicate/malformed credentials refuse.
- [x] Rebuild/install on iOS 26.5 simulator, open real History, cancel the first
  Files picker without writes, then save both retained versions to one folder.
  Verify both exact byte arrays and collision naming independently.
- [x] In the installed History screen, review/cancel restore without a revision
  change, then restore the earlier version and verify both retained cloud files.
- [ ] Repeat with a physical iPhone/iPad, external Files providers, low storage,
  account change/revocation while a picker or copy is pending, and process kill.
  Background export and native Mac History export remain separate coverage.


### Android binary upload ranges (2026-10-17)

- [x] Bound native ranges and frames; require exact request/offset/length/final
  metadata. Reject stale source versions, unchanged-metadata content edits,
  early completion and malformed acknowledgements. Ignore foreign frames.
- [x] Check acknowledgement timeout, cancellation while waiting and proof-cache
  eviction; preserve full pre-publication source verification.
- [x] Negotiate access 1.4 only with WebView binary support; retain older-host
  chunk transport and existing Android binary downloads.
- [x] Real selected-folder upload through the installed API 35 app: independent
  cloud SHA-256 matches 8,388,625 bytes; two ranges, 129 binary frames, zero legacy
  multi-byte reads. Scope completion to the newly created connection and use
  the shared current status text, so old completed cards cannot satisfy it.
- [x] Final native runner: 49 executed checks, two opt-in restart cases skipped;
  39 JVM tests, 127 shared checks, Android build/lint and targeted lint pass.
  Both installed APK hashes match the built outputs and the app is relaunched.
- [ ] Physical devices, API 26, background uploads, large provider-performance
  runs, and iOS binary ranges remain separate acceptance.


### iOS native cloud range staging (2026-10-17)

- On iOS 17+, negotiate staging 1.2, select a disposable folder through Files,
  approve downloads, and sync a nested 8 MiB + 17-byte file. Independently compare
  complete local/cloud hashes; assert native `stage-download` ranges are at most
  2 MiB and no base64 `stage-append` messages carry those bytes.
- Lose a range acknowledgement, resume its original operation, and verify the
  persisted offset prevents replay. Older staging 1.0 hosts still use the existing
  path; a mismatched owner/origin/file revision fails before staging starts.
- Refuse wrong attachment/version/range/length and changed or trashed cloud files.
  Change the session through the native cookie store during work; verify active
  transport is cancelled even without an observer notification. Unrelated cookie
  changes must not interrupt transfers. Keep grant, foreground and navigation
  checks active and require the normal final fingerprint before publication.
- Run `NativeFileSessionTests`, `MobileFolderTests`, `MobileSyncStagingTests`,
  `FileExportBridgeTests` in a signed simulator test host (Keychain requires it),
  plus `test:file-sync` and explicit installed native-cloud acceptance. Recheck
  History export consent/cancellation when changing the shared network transport.

- Run interactive iOS transfer/History acceptance on a dedicated simulator when
  another task uses the same bundle ID; distinguish an installation-terminated
  test host from a product crash and preserve the interrupted fixture for cleanup.
- Observe installed History export replies through a native test observer installed
  at document start; a WebView/dev reload must not erase the acceptance counter.
  Explicitly cancel in Files, save both byte versions without overwriting, cancel
  restore, then restore and independently read both retained cloud attachments.

### Retaining an alternate file version without publishing — 2026-10-17

- [x] `POST /api/v1/files` with `kind=retained-version` stores an owned ready
  upload in the existing file's Timeline. The live bytes, revision, filename,
  folder and modification date stay unchanged; the Published head does not advance.
- [x] Exact retained-operation replay/lookup survives later file edits without a
  second upload/binding charge. A normal commit lookup cannot mistake retention
  for publication. Mixed/duplicate/unknown selectors fail closed.
- [x] Stale, renamed, moved, trashed or missing roots and foreign/blocked/expiring
  uploads fail without binding bytes. Timeline failure rolls the binding and
  accounting back. Client-authored effects cannot impersonate retained receipts.
- [x] Real API/object-storage acceptance (`file-versions.integration.mts`) races
  retention against publication, verifies the live winner, replays after later
  edits, restores the alternate version and independently hashes all retained
  bytes. Anonymous reads and direct deletion of retained attachments are refused.
- [x] Retention effects appear under Timeline's Files filter with their recorded
  filename; ordinary or malformed effects cannot offer file-version actions.
- [ ] Wire explicit conflict capture to native source reads/uploads and durable
  client retry state; verify Ignore after capture, reload and source-file loss on
  installed Mac/iOS/Android. This API alone does not preserve an uncaptured device
  file, implement content-ID search or provide independent whole-data backups.


### Durable conflict capture — 2026-10-17

- [x] Save two-existing-file conflicts through the shared foreground transport.
  Verify the root bytes/revision stay unchanged, both versions are independently
  readable and no common sync baseline advances. A later normal sync must still
  require a winner choice; repeating Ignore reuses its immutable receipt.
- [x] Lose an accepted capture reply, reopen IndexedDB and remove the source.
  Recover using the original receipt without scanning, reopening or uploading
  the captured source. Exercise the real local API/object store with
  `scripts/file-sync-foreground.integration.mts`.
- [x] Cancellation, account/settings changes, a changed review and failed durable
  persistence stop before upload. Version-1 execution and baseline completion
  reject a version-2 retention run; persisted intent cannot be changed in place.
- [x] Render `mobile-sync-editor.browser.html?capture=1&view=review` at 390px and
  1280px: muted content-ID copy, long filenames and 40px action buttons wrap
  without horizontal overflow. This static review fixture does not upload data.
- [ ] Complete interactive browser and installed iOS/Android/Mac capture, reload
  and source-loss acceptance. This run's browser inputs did not reach either
  existing Edit/Upload handlers; rendered layout is not click-through evidence.
- [ ] Add explicit re-review/abandonment for a pending uncaptured version that
  changes, folder/missing-file capture, content-ID lookup and whole backups.

### Portable backup storage and export — 2026-10-17

- [x] Capture a real local file in bounded chunks, lose an accepted range-page
  reply, reopen the private vault and read only the remaining source bytes.
  Delete the original, seal/read back the backup and compare the full byte hash.
- [x] Interrupt export after an accepted chunk, resume without retransmitting
  that chunk, then delete the first vault and restore from the second. A fully
  repeated export fetches no source chunks. Verify empty files and metadata-only
  items, and preserve canonical Timeline snapshot data and placement as metadata.
- [x] Exercise offline `backup:vault verify`, `copy` and `restore-file` in child
  processes. Restore byte-identical output; refuse overwriting an existing path.
  A missing source vault is not created by the verify command.
- [x] Missing/corrupt bytes, reordered/missing manifest pages, overlapping ranges
  and altered seals must fail. Cancellation and wrong/revoked scope stop work;
  revoked access after a range read must yield no bytes to the restore consumer.
  Unsafe paths/symlinks and concurrent changed immutable writes are refused.
- [x] Stream 100 TB and 10 PB metadata inventories through bounded pages, keeping
  exact cumulative decimal counters beyond Number.MAX_SAFE_INTEGER. This is not
  evidence of a 100 TB byte transfer or disk-throughput acceptance.
- [x] Run the real API foreground fixture with `--portable-backup`: capture exact
  authorized cloud ranges, lose a capture reply, Trash the source, reopen/recover,
  copy independently, remove the first vault and verify the restored byte hash.
- [ ] Implement/verify the complete server inventory boundary, protected job and
  manifest Things, quota, cloud replicas, scheduling/retention and server Timeline
  events. Add native consent/UI, encrypted media, multi-item restore and measured
  large-data export. Existing helper/CLI checks do not prove those product flows.

### Cloud folder backup worker — 2026-10-17

- [x] Freeze a real complete selected folder including empty folders; capture its
  exact retained bytes only after the live file moves to Trash. Verify full hashes.
- [x] Run authenticated `backup:cloud create` and `resume` child processes with a
  private disposable session config; repeat capture downloads zero new bytes.
  Run the foreground fixture with `--portable-backup --large-download` (17,825,809 bytes).
- [x] Reject a root revision mismatch, incomplete inventory, wrong account/origin,
  cancellation and a revoked session immediately before completion publication.
  Test the real `/auth/me` `{ user }` response without an `ok` envelope.
- [x] Refuse exposed credential files and non-loopback HTTP origins; malformed
  session JSON must never echo its secret contents through CLI errors.
- [ ] Complete account-wide/paged snapshot inventory, native consent/UI, scheduled
  independent cloud copies and Timeline backup lifecycle; selected-filesystem
  coverage and command-line acceptance do not establish these outcomes.

### Reviewed portable tree restore — 2026-10-17

- [x] Dry-run the whole saved tree with `backup:vault plan-tree`; no destination
  is created. Changed review/destination and existing recovery roots must refuse.
- [x] Preserve nested files and empty folders. Exit a real child process after
  its first durable range, then resume through the CLI. Accepted ranges and
  completed files require zero source-chunk reads; compare full output hashes.
- [x] Repeat restore without changing file inode/mtime. Reuse manifest scans
  across files rather than performing a whole-inventory scan per file.
- [x] Refuse concurrent workers, symlinks, unexpected output, unsafe names,
  missing/cyclic parents and case aliases. Cancellation releases only its own
  candidate. Corrupt accepted staging and later user edits remain untouched.
- [x] A file edited after publication or an empty folder removed during the run
  must prevent the overall completion marker; resume can recreate a missing
  empty folder without rewriting already verified files.
- [x] Run the real foreground API fixture with `--portable-backup --large-download`:
  restore captured bytes after live Trash, preserve its empty folder, hash-check
  the 17,825,809-byte output and repeat CLI resume without rewriting it.
- [ ] Native restore review/consent, account-wide/generic Thing restoration,
  cross-device/shared-filesystem destinations and large-data throughput remain.

### Mac History Save As and bundled static assets — 2026-10-17

- [x] Regression: a selected server without compatible `api.devices-node-identity`
  must explain that the server version does not support folder sync before native dispatch.
  Account/endpoint changes during negotiation still refuse; a compatible manifest
  never skips native pairing verification. Renderer errors hide native paths and
  IPC details. Run the Electron folder host and shared desktop-folder tests.
- Installed-app check: open Things in the rebuilt signed Mac app, verify the
  server compatibility message under Folders on this Mac, and leave the existing
  pairing, selected endpoint and folder grants unchanged.
- [x] Export 17 MiB through the production preload/host, real Electron session
  cookies and native Save panel; verify all saved bytes, canonical multipart
  fingerprint, nine bounded ranges and removal of the request's partial file.
- [x] Reject foreign frames/origins, invalid content descriptors, changed accounts
  during the picker/ranges, proxy mismatch, short/oversized/corrupt bodies, wrong
  version/framing, cancellation and concurrent requests. Existing files, symlinks
  and files created during transfer must remain untouched. A failure after
  publication preserves the saved bytes and reports uncertainty.
- [x] Shared History client negotiates the Mac capability, retains cancellation
  binding, checks exact version receipts and sanitizes host errors.
- [ ] Authenticated signed installed-app History save/cancel/restore against a
  real retained file, account switching during its native picker, external-volume
  permissions, low disk space and app termination during transfer.
- [x] Regression: Electron's Nitro middleware preset must serve startup JS/CSS
  bytes from the package, not the HTML catch-all. Check responses across the
  restart fixture and visually open the rebuilt isolated app.

- [x] Regression: an account-bound Desktop API request must work through the
  real bundled Nitro/srvx middleware. Do not clone its framework Request using
  Node's private-state copy constructor. Verify GET and POST body preservation,
  forwarded-origin removal, and unchanged actor/home/origin checks. Run the
  native export fixture with `--headless` after `build:web` to cover real
  cookie-session account checks and exact-version ranges through this proxy.

### Account snapshot inventory foundation — 2026-10-17

- [x] Freeze more than two owner pages using one server snapshot timestamp.
  Interleave real majority-committed updates, deletion and insertion; retained
  records must reflect the original timestamp. Seal/read metadata after source
  database removal (`scripts/account-snapshot.integration.mts`, disposable local
  replica only). Also verify an empty collection supplies a server timestamp.
- [x] Refuse unsupported managed families before payload access; never export
  root credentials, link keys or authentication envelopes. Dedicated Timeline
  exporters may decode only validated history envelopes. Do not seal a partial
  inventory. Preserve canonical Timeline metadata and exact file references.
- [x] Regression: expired snapshots, missing/malformed timestamps, transaction
  sessions, changed account during authorization, revoked access, cancellation,
  missing/duplicate payloads and oversized metadata cannot publish a plan.
  Cursor/session cleanup and refusal to rebuild the same ID are covered.
- [x] Regression: the account index must not overflow legacy bootstrap's 64
  slots. Modern plan is 52; full compatibility remains 64. Missing index refuses
  the producer without a cross-account scan fallback. Real explain: 2,560 to 128
  keys examined for a 128-result page in the 6,000-row fixture.
- [ ] Dedicated protected-family exporters, full account/settings/device coverage,
  authenticated job admission/quota, large metadata, retained-byte pinning and
  independent cloud copying, Timeline backup lifecycle, native UI and measured
  100 GB–100 TB export remain required before claiming whole-account backup.


### Recoverable Apple native Trash — 2026-10-17

- [x] Require separate native deletion consent, exact configuration/scope/grant
  binding and an explicit allowTrash reply; download-only permission, cancelled
  deletion consent, old hosts, changed settings and revoked accounts refuse.
- [x] Retain exact file/empty-file/empty-directory bytes by exclusive same-volume
  rename. Refuse changed sources, nonempty planned folders, symlink ancestors,
  exposed private journals and attempts to move the adapter's own lock/data.
- [x] Regression: a replacement or newly populated folder racing the native move
  stays pending and recoverable. Explicit folder restore preserves children and
  symlinks without following them. Restore never overwrites a recreated path.
- [x] Kill disposable children after trash/restore rename and before receipt;
  a fresh process recovers the same operation. Retried deletion must never remove
  restored or recreated files. Existing download publication recovery still passes.
- [x] Real Mac adapter/API fixture: restart, original receipt, alternate restore,
  exact hashes and device revocation; isolated synthetic picker/consent only.
- [x] Mac focused adapter/identity/XPC 42; Apple 41; iOS simulator 27; shared
  file-sync 139; Electron folder/stream 17. Full native suite hits an unrelated
  Bluetooth usage-description test-host crash. Web tsc remains 91 diagnostics.
- [ ] Enable automatic native deletion only after fresh remote absence and parent
  revision handling, Android parity, recovery browsing and installed consent QA.
  Verify external volumes/providers and preserve local recovery in whole-account
  backup before promising device-loss recovery.


### Cloud path freshness — 2026-10-17

- [x] Exercise Files/sync suites: explicit absence versus 404/401/409/413/503;
  replace an old path with a new id; refuse case/Unicode aliases, inaccessible
  siblings, file ancestors, invalid root ancestry and incomplete observations.
- [x] Rename a cloud ancestor while a file is staged: the unchanged old file id
  must not allow native publication. Preserve receipt recovery across reload.
- [x] Exercise the opt-in Mac/API fixture's nested path absent/create/delete/
  recreate checks with independent ids and an uppercase alias refusal.
- [ ] Enable local deletion propagation only after parent stamp transitions,
  native recovery controls and platform-specific Trash support are verified.


### Foreground Apple deletion and recovery browser — 2026-10-17

- [x] Parent stamps advance only from exact same-scope completed child receipts;
  intervening edits, foreign receipts and incomplete post-crash transitions refuse.
  The immutable run and original operation IDs stay unchanged.
- [x] Fresh cloud path replacement, missing roots and failed reads stop native
  removal. Every removal rechecks cloud absence and native source identity.
- [x] Native recovery pages limit returned records to 20, preserve pagination
  across unrelated records, filter owner/origin/grant, and include prior pairing
  and connection IDs only under that same owned surviving grant.
- [x] Explicit native restore consent is separate from sync approval. Cancelled
  consent, revoked identity and occupied destinations preserve retained bytes.
  Interrupted restore retains its exact intent and resumes without a new path.
- [x] Recovery UI at 1280px and 390px: long paths wrap, controls are 40px high,
  no horizontal page overflow, invalid destination disabled and restore feedback
  visible. Synthetic browser fixture; native consent is tested separately.
- [x] Real Mac/API: shared planner removes children then parent; lose Trash reply,
  restart native/IndexedDB, resume original IDs, list retained files, restore with
  lost reply/restart and verify exact bytes. Revocation refuses later access.
- [ ] Installed native recovery consent and selected-folder lifecycle; Android
  parity, external/provider volumes, recovery after removing/rechoosing a grant,
  and inclusion of native recovery storage in device-loss backups remain open.

### Android transactional Trash and recovery — 2026-10-17

- [x] Delete rollback leaves the exact visible entry and no recovery receipt;
  lost replies replay the same completed operation. Original bytes remain intact.
- [x] Nested child/sibling receipts advance only the pinned direct parent;
  external edits, foreign scopes and nonempty directories stop removal.
- [x] Restore requires exact reviewed retained metadata and an absent destination;
  case aliases, missing parents and corrupt bytes refuse. Lost replies cannot
  overwrite later edits or choose a different destination.
- [x] Schema 2 migration retains files and publication receipts. Recovery pages
  return at most 20, include previous owned pairing/configuration IDs, and exclude
  other accounts and native grants.
- [x] Copy consent never permits deletion. Explicit deletion consent survives
  encrypted reload, while reselection and revocation invalidate approval. A
  permission change inside a delete/restore transaction rolls back all effects.
- [x] Kill a real Android process before and after both SQLite commits; reopen
  in a new process, verify rollback/exact replay and all restored bytes.
- [x] Installed authenticated WebView: native delete consent cancel/allow, shared
  recovery list/review, separate restore cancel/allow, exact retry without another
  prompt, restored bytes, no horizontal overflow and Android Files inspection.
- [ ] Physical-device/background/provider acceptance, native recovery in backups,
  independent snapshot copies and whole-account large-volume export remain open.

- [ ] Investigate Android emulator paint artifacts after expanding/scrolling the
  recovery card. Measured Things section bounds do not overlap, but captured
  pixels show stale search/toolbar layers. Keep physical-device visual acceptance
  open; do not infer a CSS sizing fix from the screenshot alone.

- [x] Installed Android two-way deletion: enable deletion with separate native
  cancel/allow consent, remove a cloud child and its parent, suppress one real
  committed native reply, reload and resume the same IndexedDB operation IDs,
  verify repeated convergence, then restore parent before child with native
  confirmation and independently hash the original bytes.

  Installed API 35 emulator acceptance passed on 2026-10-18: 236.765 seconds,
  one test, no failures. Verified the new document, original operation IDs,
  resumed parent removal, repeat convergence, reviewed parent/child restore,
  independent original-byte hashes and the restored 8.39 MB file in Android
  Files. Earlier intermittent WebView timeouts and physical devices remain
  separate coverage limits; a passing run does not explain those timeouts.

- [x] The Android acceptance runner streams `OFFLINE_CREATE_QA_READY` before
  folder selection and `OFFLINE_FILES_QA_READY` before manual Files inspection.
  Do not interact during the preceding bridge checks. Confirm the terminal
  retains the final JUnit result and exits unsuccessfully on a failed test or
  adb transport, even when earlier progress lines report passed substeps.

  The canonical runner passed on 2026-10-18: 61 instrumentation tests in
  331.348 seconds, including the opt-in live planner recovery scenario; build,
  JVM unit tests and Android lint passed. A focused shell check of the actual
  runner block verifies success, JUnit failure and adb failure exit handling.


### Android retained replacement versions — 2026-10-18

- [x] Schema 3 to 4 migration retains original file/blob/publication identity,
  derives only its original grant and leaves unknown capture time null.
- [x] Paged lists return at most 20; foreign owner/origin/grant, stale review,
  corrupt bytes, occupied/case-alias destinations and missing parents refuse.
- [x] Restore creates an independent file and keeps both current and retained
  versions. Precommit failure or grant revocation rolls back; lost replies and
  later edits replay the original receipt without a second write.
- [x] Installed API 35 WebView: replace, review, cancel, reload, resume the same
  saved operation, native confirmation, complete restored hash, exact retry and
  both 8.39 MB copies visibly present in Android Files. Wait for enabled controls
  after reload before clicking; presence alone is insufficient during refresh.
- [x] Shared response validation rejects wrong folder, content, path, operation
  or reused file identity. Live synthetic 390px/1280px controls fit without
  horizontal overflow and show completed-copy feedback.
- [ ] Physical devices, Apple native version browsing, native history in
  independent backups, grant replacement and actual process-kill acceptance
  specific to version-copy restore remain open.

Canonical runner: 67 instrumentation tests passed in 174.246 seconds, with build,
JVM tests and Android lint. Shared suite: 148 passed. Raw TypeScript: 91 existing
diagnostics outside changed files. These results do not establish 100 TB data
transfer, whole-account snapshots or production deployment.


### Android photo library backup

- On a disposable Android 11+ emulator, cancel the native photo explanation and
  confirm no folder is selected. Complete the permission flow and Files selection;
  selection alone must not upload anything.
- Confirm the connection identifies originals and full/limited access, defaults to
  paused backup, disables other directions and deletion propagation, and remains
  readable without overflow at mobile and desktop widths.
- Run `THINGTIME_PHOTO_BACKUP_TEST=1 android/scripts/test-mobile-devices.sh
  /path/to/private-fixture.json`; compare the downloaded original SHA-256, add a
  second owned test image, delete the first locally, and verify both cloud copies
  remain. Re-run without extra publications.
- Run the installed `PhotoLibraryTest` checks: duplicate display names retain
  distinct paths, pending/trashed/deleted assets are not readable, denied access
  and cancellation fail rather than return an empty scan, and provider writes
  fail. Never treat a permissions flag as a persisted grant.
- Real limited-selection changes, video/EXIF format coverage, physical devices,
  large libraries and background completion remain additional release checks.

### iOS original-photo backup

- On a disposable simulator, use Things to pair the device and choose Photo
  library (backup). Verify the explanation, native permission, and full/limited
  source projection; denying permission must not create an authorized source.
- A photo connection must stay backup-only with deletion propagation disabled.
  Native write approval, staging, publication and Trash actions must reject it.
- Run `THINGTIME_PHOTO_BACKUP_TEST=1 iOS/scripts/test-mobile-sync-installed.sh`
  with `DEST` and a private disposable account fixture. Verify original PNG
  cloud download hashes, discovery after another photo is added and retention
  after the first test original is moved to Recently Deleted.
- `PhotoLibraryTests` covers distinct same-name resources, multipart fingerprints,
  bounded reads, owner/grant cache partitioning, changed inventories, revoked
  permission, missing originals, cancellation and denied write authority.
- Keep actual limited-selection changes, Live Photo/video/EXIF fixtures, iCloud
  downloads, physical devices, large libraries and background acceptance open
  until each has direct evidence. Resource bytes do not prove album/database
  restoration or an independent whole-device snapshot.

### iOS file-backed multipart uploads

- Run the shared Apple package and the iOS `FileUploadPartTests`,
  `PhotoLibraryTests`, `NativeFileSessionTests` and `NativeFileUploadTests`.
  Confirm canonical part bounds, 33 MiB capture through bounded chunks, actual
  selected-file mutation refusal, permission loss, incomplete streams,
  cancellation, foreign/credential-bearing signed URLs, extra headers and
  oversized/error responses cannot publish a successful part.
- Run the opt-in installed photo backup acceptance from iOS/README.md with a
  disposable loopback account and simulator. Verify at least four native parts,
  two complete multipart originals, zero legacy bulk bridge reads, independent
  download hashes and retained cloud bytes after local deletion. Clean up only
  the test's originals/configuration/grant using recoverable product paths.
- Run shared cloud transport/native upload adapter tests, including native
  failure/lost-response retry with identical IDs, digest mismatch and aborted
  completion. Older hosts must retain their existing supported transfer path.
- Physical hardware, actual OS process death during PUT, disk exhaustion,
  prolonged network loss and measured 100 GB–100 TB throughput remain required;
  bounded fixture checks do not prove those properties.

- During an iOS identity check, present an OS Photos dialog or suspend the app.
  Confirm the pending web identity request settles promptly instead of holding
  the serialized device queue until its 120-second timeout. Repeated suspension
  sends one cancellation; switching web destinations sends no old account
  context to the new page (`MobileDeviceBridgeLifecycleTests`).

### Mac photo library backup

- Run `MacPhotosSyncTests`, `MacFolderSyncTests` and `FolderStreamXPCTests`.
  Verify original multipart fingerprints/binary bytes, read-only projection,
  cancellation/stale account during selection, revocation during a stream,
  changed source refusal and grant removal. Photos must reject every native
  write/stage/publish/Trash action before prompting or touching recovery storage.
- Run the opt-in `mac-file-sync.integration.mts --photos` with a mode-0600
  disposable loopback account fixture and rebuilt `MacFolderSyncFixture`. Check
  independent download hashes before/after replacement, original retention,
  new-photo discovery, source-deletion retention, native restart and no duplicate
  upload on repeat. This uses synthetic PhotoKit/picker adapters.
- In an updated signed installed Mac app, cancel source selection and the photo
  explanation; neither may create a grant or request OS access. With explicitly
  approved library access, verify full/denied access, original photo/video bytes,
  metadata and revocation through the actual shared Things controls. Retain
  existing endpoint, account, pairing and grants. Live Mac library acceptance
  remains open until this separate session is completed.

### iOS durable upload-part recovery

- Run `FileUploadPartStoreTests` and the existing capture/transport suites. Verify
  fresh-instance reuse without source recapture; changed source/grant under the
  same identity refused; different owners/origins/roots isolated; truncated,
  corrupt, symlink and hardlink payloads refused; count/byte limits preserve other
  unfinished parts and explicit successful release frees capacity.
- Run `apple/FileSync/scripts/test-upload-part-process.sh`. The disposable child
  must exit 77 both after payload fsync before the digest checkpoint and after
  complete capture. A distinct process must recapture the incomplete payload,
  reuse the committed payload without calling its source stream, reject a changed
  live source version and release only its exact cache entry. Regression class:
  native upload inputs were temporary and disappeared during process interruption.
- Run the installed multipart photo test and confirm `IOS_UPLOAD_CACHE_RELEASE_PASS`
  alongside independent cloud hashes, four native parts and zero bulk bridge
  reads. Successful uploads must leave no new retained part directories.
- Keep actual process death during PUT, app/device restart scheduling, power loss,
  exhausted physical storage, cache-management UX and 100 GB–100 TB acceptance
  open. Cache-process fixtures do not prove native background completion.

File protection is configured in iOS capture attributes but is not verified by
this simulator: it returns no protection attribute. The separate
`testDeviceFileProtectionAfterCapture` skips Simulator and requires physical iOS
hardware; device lock/reboot enforcement remains an open acceptance check. Read
protection values as strings, as specified by
[Apple's protectionKey API](https://developer.apple.com/documentation/foundation/fileattributekey/protectionkey).

### Native whole-file upload jobs

- [ ] In the disposable iOS photo acceptance, require two whole-file bridge
      requests, at least four native part progress events, exact original-byte
      download hashes and no bulk read/per-part upload fallback through WebKit.
      Verify new-photo discovery, cloud retention after local deletion, and no
      successful part-cache leftovers.
- [ ] Between parts, pause/edit the connection or revoke pairing; change owner,
      audience, roots, network or charging state. No subsequent part/completion
      may run under the stale authorization. Cancellation preserves the original
      journal and any unfinished retained part.
- [ ] Reject changed upload identity, malformed digest and wrong composite before
      completion. A ready reservation skips retransmission; a wrong server
      fingerprint still blocks Timeline publication. Exact accepted file replay
      does not repeat the native job.
- [ ] Reject foreign, duplicate, backwards, noncanonical or oversized progress
      messages; they cannot extend the 15-minute inactivity deadline. Custom
      runtime mutation policies continue through the original per-part path.
- [ ] Do not count foreground acceptance as background/reboot/force-quit proof.


### iOS continued-upload lifecycle

- [ ] Run `NativeUploadBackgroundTests`: single registration, serial jobs,
  monotonic byte progress, final completion, expiry, cancellation and refused
  submission. A timed-out request must not attach its late callback to a new job.
- [ ] Run shared native-upload tests: reject acknowledgements from another
  owner/origin/root/request/upload/source, from older hosts or with malformed
  background flags. Duplicate acknowledgements cannot extend authority. Pause
  only an accepted hidden job's timer; restore the timeout in foreground. Abort
  removes authority and listeners; navigation must always abort.
- [ ] Run the disposable installed photo acceptance on the updated host, checking
  original download hashes, new-photo discovery, retained cloud versions and cache
  cleanup when the OS refuses continued processing.
- [ ] Add `THINGTIME_PHOTO_BACKGROUND_TEST=1` to require actual OS acceptance.
  After its readiness marker, use Home, independently observe an initially
  unfinished attachment become ready while the app remains backgrounded, return
  to Thingtime and verify canonical publication. Refusal is a failed background
  acceptance check, not a pass or evidence that the foreground fallback failed.
- [ ] On physical iOS, cancel using system progress UI and test expiry, lock,
  network/power changes, grant/device revocation, force quit and relaunch. Do not
  infer these from simulator lifecycle mocks or foreground success.


### Timeline history inside account snapshots — 2026-10-18

- [x] Freeze all seven Timeline record families, including legacy events, active
  and cleared names and Unicode snapshot parts larger than manifest metadata.
  Rejoin normalized events/links and reconstruct the original large snapshot.
- [x] Interleave real database changes after the snapshot census, including
  deletion of a Timeline part and damage to a live event. Export must retain the
  original records; after source database and first vault removal, every record
  must read identically from the independent vault (334 records, 34 history).
- [x] Regression: missing/corrupt chunks, lost accepted range replies, revoked
  ownership, wrong scope and an unsupported family on a later census page cannot
  certify a partial snapshot. An interrupted enumeration needs a new identity.
  Reads must detect corruption introduced after sealing.
- [ ] Complete remaining protected-family/settings/device exporters, historical
  attachment-byte closure, authorized restore writers and full product backup
  jobs/UI. Archived Timeline receipts never authorize replay on their own.


### Historical attachment bytes in account snapshots — 2026-10-18

- [x] Snapshot ready attachments with canonical metadata and verified immutable
  byte versions. Check every current/before/after/conflict file reference through
  bounded owner-filtered batches at the same Mongo timestamp. Missing, foreign,
  changed-target/version/fingerprint, blocked or unfinished data must refuse the
  full plan; no late reference silently disappears. Verify at most eight
  concurrent HEAD requests, bounded caching, and draining a failed batch before
  returning without starting another batch.
- [x] Preserve all existing attachment purposes and linked URL metadata without
  copying private object keys, provider versions, upload state or credentials.
  Linked media never fetches an external URL or claims stored bytes.
- [x] Capture each attachment once; current/history references reuse its ranges.
  Lose an accepted capture reply, remove source metadata, resume, independently
  copy, then remove source bytes and the first vault. Read current, earlier and
  retained-conflict versions through the canonical offline recovery readers and
  compare bytes. Wrong live version and revoked access never seal.
- [x] Real disposable Mongo proof: 351 rows / 47 Timeline records; concurrent
  writes include deleting a referenced attachment after the census. After source
  database/files and first vault removal, all three file versions recover exactly.
- [x] Real API foreground fixture with `--portable-backup --large-download`:
  account byte reader captures current and conflict attachments after live Trash,
  then exact hashes survive independent copy and first-vault removal. Explicit
  fixture descriptors are not whole-account API or permanent-S3-loss proof.
- [ ] Complete remaining managed family/relationship coverage, storage retention
  leases, authorized account restore/jobs/UI, encryption and independent cloud
  copies. Historical attachment support alone is not complete whole-data backup.


### Saved drafts and large content in account snapshots — 2026-10-18

- [x] Preserve exact canonical editor snapshot strings, reusable template modes,
  provenance and revision tombstones. Reject malformed content, extra fields,
  invalid dates/modes/revisions, oversized editor state and active/deleted mismatch.
- [x] Resolve draft media at the same database timestamp in owner-indexed batches;
  missing, foreign, wrong-target/purpose/profile or expiring media must refuse the
  complete plan. Deletion markers have no active editor or media references.
- [x] Recover both inline and multi-chunk ordinary Thing snapshots; reject protected
  kinds and extra envelope fields. Retaining multiple ordinary rows must stream
  payloads rather than collecting a whole page of large records.
- [x] Regression: mutate a caller's Buffer after the first chunk write; frozen
  payloads remain unchanged. Cancel between chunks: no complete plan or seal may
  be published, and no later source reread may masquerade as the old snapshot.
- [x] Real Mongo snapshot proof: concurrently delete a working draft's media,
  replace its editor with a tombstone and edit a 10 MB ordinary Thing. After
  source database/files and first-vault deletion, verify all original records and
  exact media from the independent vault (357 records, 22,064,370 payload bytes).
- [ ] Complete other protected families/settings/device coverage and reviewed
  account restore/jobs/UI. Offline content readers do not restore live state.

### Android native whole-file uploads — 2026-10-18

- [x] Replay lost part/completion replies under the original immutable operation;
  completed reservations perform no new source reads or PUTs. Verify bounded
  reads, exact reconstructed bytes and cleanup of transient part files.
- [x] Same-timestamp source edits, replaced provider identity, changed metadata,
  foreign owner/device/ACL/revision, unknown configuration policy and disallowed
  network/power must refuse. Canonical connection comparison includes arrays.
- [x] HTTP regressions: storage must receive no ambient cookie, Origin or auth;
  refuse redirects/auth challenges, changed credentials, extra signed headers,
  foreign HTTP targets, oversized replies and cancellation during an active call.
- [x] Android filesystem regression: use the supported free-space query;
  `Files.getFileStore` throws SecurityException in the sandbox. Capture a real
  managed-blob part, verify its bytes and reject a replaced source afterward.
- [x] Installed API 35: choose the synthetic SAF fixture through the real picker,
  upload two parts with one native job and zero bulk WebView frames, independently
  hash downloaded bytes, then run managed-blob replacement/source checks.
- [x] Installed photo backup: two native jobs and zero bulk reads; independently
  hash originals, discover a new photo, preserve the cloud revision after local
  deletion and repeat without another publication.
- [ ] Physical devices, long jobs, low disk, interrupted actual PUT, background
  policy, OS process death/relaunch and sustained large-data throughput.


### Android durable native upload parts — 2026-10-18

- [x] Bug class: a lost PUT reply or process restart must retain the original
  verified part, not delete it or invent a new upload. Reopen the cache and check
  exact IDs, bytes, source-read counts and release after a confirmed handoff.
- [x] Kill-point regression: interruption after payload fsync but before the ready
  record must recapture; an uncommitted directory and atomic discard may be
  cleaned, while unknown files, symlinks and hardlinks must fail closed.
- [x] Refuse changed grant/source identity and corrupt payloads before disclosure.
  Retry rechecks current authorization and source even when cached bytes exist.
  Wrong-owner removal must retain the part; exact account/root removal clears it.
- [x] Enforce bounded reservations without evicting uncertain uploads; verify
  private file/directory modes, native file locking and no credential persistence.
- [x] Run both explicit `NativeUploadRecoveryTest` phases from android/README.md,
  with force-stop between them. Assert different process IDs, original operation
  and upload IDs, exact two-part bytes, cached first-part reuse and cleanup.
- [x] Repeat installed SAF picker/API upload with the cache enabled: one native
  whole-file job, zero bulk WebView reads, complete downloaded hash and cleanup.
- [ ] OS-scheduled background work, autonomous relaunch, physical devices,
  power loss during fsync, interrupted actual network PUT and sustained large data.


### Android current-file OS continuation — 2026-10-18

Deferred by user on 2026-10-18. Preserve this code and evidence in PR #1002;
resume unfinished Android gates only when requested.

- [x] Bug class: notification consent may pause the activity. Request it before
  creating transfer authority, then reauthenticate on return; first approval must
  not cancel the subsequent upload. Old clients never receive the new action.
- [x] Exact OS acknowledgement gates hidden uploads. Refusal cannot be revived
  by a late callback; normal completion releases the job without cancelling work.
- [x] Real notification Pause, stale Pause, OS stop and completion remove only the
  current job/notification; stopped work is not automatically rescheduled.
- [ ] Run `THINGTIME_BACKGROUND_UPLOAD_TEST=1` using the documented 32 MiB + 17
  byte synthetic SAF file. Observe pending then ready while the real activity is
  paused, return and verify pinned downloaded-byte SHA-256 and zero bulk bridge bytes.
- [ ] Disabled notifications must keep foreground fallback. Validate Android 8–13
  foreground-service admission on an installed device, as well as physical-device
  sleep, network loss, policy changes, process death and explicit retry.
- [ ] Full-folder autonomous background work, relaunch/reboot and sustained
  100 GB–100 TB delivery remain outside this checkpoint.


### Saved themes in independent snapshots — 2026-10-18

- [x] Preserve the canonical partial theme exactly, including false/zero/null,
  title, tags, folder and historical visibility; never fill current defaults.
  Omit private roots and unapproved crystal/token fields.
- [x] Inline small themes; retain larger canonical snapshots in verified chunks.
  Capture them inside the same database snapshot, processing one row at a time.
- [x] Refuse mixed protected kinds, invalid tokens, exceeded field bounds, foreign
  owners and cancellation without publishing a complete inventory. Wrong-account
  reads and corrupted retained chunks must refuse.
- [x] Run the disposable account storage consistency proof: concurrently edit a
  partial theme and delete a large one after the census; recover both originals
  from the second vault after source database/files and first-vault deletion.
- [ ] Actual account-wide capture/import, active-theme selection restoration,
  remaining managed families and native/UI acceptance remain separate gates.

### Account profile and preferences in independent snapshots — 2026-10-18

- [x] Unit: preserve null/false/absent preferences, partial notification switches,
  disabled personal instructions, linked profile URLs and ordered reactions;
  recover exact content from the second vault after source edits/removal.
- [x] Unit: reject mixed/foreign user identities, malformed JSON/UTF-8, plaintext
  private envelopes, invalid values and damaged chunks. Error messages must not
  contain private envelope values; credentials/permissions never enter chunks.
- [x] Unit: managed profile images require the exact owner, slot, profile purpose
  and durable target. Missing/foreign/rebound/expiring images refuse the complete
  plan; valid image bytes read identically from the sealed vault.
- [x] Real signup/profile/settings Request handlers on an isolated home replica
  match snapshot/API readback under concurrent changes; explicit selected values
  restore through current writers. HTTP/browser and managed-media acceptance remain open.
- [ ] Restore a live account through current reviewed writers; cover active
  theme/algorithm selection, visibility, permissions and current revision fences.
  Credential/security recovery and remaining managed-family coverage are open.


### Real account profile snapshot integration — 2026-10-18

- Run `npm --prefix remix run test:backups:account-profile` on macOS with free
  loopback ports 28142/28144 and local `mongod`/`mongosh`. Confirm the OS isolation
  preflight denies hostname, direct-IP and redirect connections outside the
  permitted database port before any fixture starts. No permissive fallback is
  allowed. Confirm the runner removes its own
  replica/data and never connects to an existing application database.
- Register through the production handler, then change profile, notification,
  chat and Lopu settings through their handlers. Compare saved values with API
  reads, including false/absent preferences and disabled instructions.
- Interleave concurrent API mutations within the inventory reader's read-only
  Mongo snapshot. Both reads must retain the original values; a fresh session
  must see the later committed state.
- Recover from the second sealed vault after deleting the first. Restore the
  explicitly selected values through current writers with the live Lopu revision,
  then compare profile and settings API readbacks with the originals.
- Verify revoked auth cannot read the live account; offline recovery still binds
  the archived owner. Missing owner-census indexes must prevent a complete plan.
- Single-account reads must use the existing unique share-ID index, without
  weakening the separate owner/ID requirement for whole-account census paging.
- Keep HTTP/browser, managed image restoration, whole-account families and the
  product review/restore UI open; handler-level proof does not complete them.


### Paged file-sync reconciliation (PR #1002, 2026-10-18)

- [ ] Run `npm --prefix remix run test:file-sync`; include the 100,000-entry inventory and 20,000-path planner cases. Compare all four modes and both deletion policies with the whole-tree planner.
- [ ] Interrupt indexing and planning separately after a committed page, reopen the journal and verify exact ordered decisions. Partial plans must refuse reads and must not advance the live baseline.
- [ ] Place an edited descendant beyond the first page while deleting its unchanged parent on the other replica. Require a delete/edit conflict; excluded children must protect parent deletion.
- [ ] Introduce a late cross-replica case/Unicode alias or mismatched baseline, including an excluded path. Require failure with no readable partial decisions.
- [ ] Try changing scope, captures, policy, exclusions and read cursors. Run competing builders; require immutable settings, no duplicate decisions and no foreign-scope access.
- [ ] Attempt capture discard while two plans pin it. Finish one, then discard the other; only the final pin removal may permit capture discard. An initialization failure must roll back every pin.
- [ ] Verify version-3 capture migration, long-path byte bounds, and Unicode lowercasing that expands an otherwise valid filename segment. Folded cursor keys must not be validated as filesystem segments.
- [ ] Repeat the generated 20,000-decision proof in OS-isolated Chromium with two process restarts, exact path/source comparisons, input-pin checks, traces and scoped cleanup. This does not prove native transfer or lift the live scan cap.


### Paged file-sync operations (PR #1002, 2026-10-18)

- [ ] Run the shared file-sync suite and `pagedRunJournal.test.ts`. Compare multi-page copy/trash ordering with the whole-tree runner, including shallow copied parents and deepest deleted children.
- [ ] Interrupt preparation, reopen and discover the active run. Operation IDs must stay identical. Introduce a conflict beyond the first page and require all execution to remain refused.
- [ ] Lose an accepted reply, fail confirmation storage and cancel after acceptance separately. Resume with the original receipt ID; count independent effects to prove no repeat.
- [ ] Race paged preparation with legacy persistence, and two paged executors with the same Web Lock. Only one run may own a root; only the next pending operation may be confirmed.
- [ ] Refuse altered receipts, changed scope/settings, pending outcomes, duplicate IDs and changed source/target stamps. Preserve the prior checkpoint; neither completed nor uncertain paged runs may release it prematurely.
- [ ] Upgrade a version-4 database containing captures, a complete plan and a legacy run. Verify all old data before preparing the paged run.
- [ ] Repeat the OS-isolated Chromium proof with 10,001 operations and two process restarts. Verify 257 accepted receipts versus 256 confirmations at interruption and exactly 9,744 new effects after resume. Keep source metadata and independent receipt readback separate from journal assertions.
- [ ] Connect real paged native/cloud adapters and checkpoint publication, then exercise installed Mac/iOS transfers before lifting the live scan limit. Generated receipt tests alone do not satisfy this gate. Android is deferred.


## Paged sync checkpoint recovery (2026-10-18)

- [x] Run `pagedCheckpointJournal.test.ts`: refuse capture before full confirmation; retain post-copy edits; resume bounded merges and output sealing; prevent case aliases and account changes from publishing.
- [x] Interrupt between local/remote output page writes, reopen, replay the same page, and verify the previous published head survives until both outputs seal.
- [x] Verify recreated public inventory IDs cannot rebind an existing plan; original capture instances remain pinned through execution and checkpoint preparation.
- [x] Retry an old publication while a later run is active and after a later checkpoint publishes. Neither the new run nor its baseline may be released or overwritten; legacy writers and stale plans must refuse.
- [x] Isolated Chromium: three process restarts, 400 independent receipts, interruption at 257 accepted/256 confirmed, checkpoint restart at 128 paths, exact 400 baseline pairs, post-copy edit and next-run preservation. Evidence: `paged-checkpoint-evidence-2026-10-18` beside the HTML tracker. Generated metadata only; no live account or file bytes.
- [ ] Connect paged native/cloud scans, destination preparation, Trash receipt chains and checkpoint publication to the foreground/worker lifecycle; run real installed Mac/iOS acceptance before lifting the 10,000-path cap. Android remains deferred.


## Paged cloud binding recovery (2026-10-18)

- [x] Retain cloud nodes and reconciliation stamps in the same bounded page; refuse changed attachments on exact retry even when their stamps match. Validate physical ancestry, aliases and metadata-free legacy capture migration.
- [x] Reopen partial cloud preparation, preserve original parent operation IDs and exact configuration, and refuse starting until every binding is durable. Reject metadata attachment after execution begins.
- [x] Compare native Trash receipt chains across multiple pages with the original whole-run derivation, including deep descendants and wide siblings.
- [x] Exceed the expanded binding byte budget before the entry budget; resume without skipping paths. Inject a quota failure inside a binding transaction; neither rows nor cursor may partially commit.
- [x] Execute 270 generated downloads through the shared cloud transport. Reopen after 129 accepted publications/128 confirmations; require exactly 141 remaining effects, original attachment bindings and independent target receipt readback.
- [x] Repeat preparation/transfer recovery with two full isolated Chromium process restarts. Retain `cloud-bindings-evidence-2026-10-18` beside the HTML tracker; generated adapters do not count as installed-device acceptance.
- [ ] Connect stable paged producers and foreground/worker orchestration, then repeat real installed Mac/iOS transfers, permission and provider checks before lifting the live scan cap. Android remains deferred.


## Mac/iOS foreground paged recovery (2026-10-18)

- [x] Recover a 135-file foreground run after the 129th accepted effect loses its reply. Preserve original operation IDs, reject changed network conditions, publish an exact complete baseline and make the next run a no-op.
- [x] Interrupt post-run import after its first page. Reopen with fresh observation generations; do not repeat file publication. Keep another active plan's input captures pinned, and refuse replacing already sealed checkpoint inputs.
- [x] Finish uncertain legacy work with its existing IDs before migration; reject settings changes while the paged run is pending.
- [x] Persist review pages with exact retry order/digests/counts. Missing, extra or changed conflict versions keep all prepared operations unexecutable. Reopen fully stored review without another popup; require fresh choices after incomplete import.
- [x] Lose a retained-version reply, remove the local source, and resume from its accepted receipt. Repeated Ignore must upload nothing extra and must not advance the baseline. A later selected winner must still synchronize.
- [x] Isolated Chromium at 1440×1000 and 390×844: actual Mac/iOS connection component, open two conflicts, select/reset a winner, Ignore, rendered completion, reload and repeat Ignore. Compare two retained receipts, unchanged cloud revision, zero repeat upload parts and no active run with independent fixture readback. Scroll every affected view top to bottom; inspect the popup and status row for overflow.
- [x] Retain trace/screenshots/source in `paged-foreground-evidence-2026-10-18` beside the HTML plan. Verify browser/backend OS boundary against hostname, direct-IP, alternate-port and redirect probes, then remove task-owned temporary resources.
- [ ] Repeat real upload/download/two-way, permission loss, network interruption and provider acceptance in the intended installed Mac/iOS apps. Generated adapters and isolated browser fixtures do not complete this gate.
- [ ] Complete stable paged producers, worker/relaunch integration and scoped orphan/retention cleanup before lifting the live 10,000-path bound. Android remains deferred.


## Bounded foreground journal cleanup (2026-10-18)

- [x] Stop cleanup after 128 child-row deletions, reopen the journal and finish. Refuse reads and public-ID reuse while the retired header still exists; allow a new generation only after complete removal.
- [x] Keep another reader's pinned input, another account's records and unregistered captures. Late readers must not acquire a partially retired generation.
- [x] Inject a deletion failure inside the transaction: the retirement flag, cursor and all child deletions roll back together. Change accounts after a committed page and refuse further cleanup until the original scope resumes.
- [x] Repeat foreground sync seven times and compare all store counts after warmup. Preserve exact current baseline entries and avoid additional cloud effects.
- [x] Preserve an uncertain 135-operation run, its original IDs and accepted receipts. Repeat Ignore without another upload; keep the latest retained run. Independently protect active inputs when pin indexes are missing.
- [x] Retire a completed run, collect its old published checkpoint between cleanup pages, then finish the already-authorized cleanup without losing the current baseline.
- [x] Run all 246 file-sync checks, focused lint and whole-project TypeScript comparison. The existing 91 diagnostics remain; no new diagnostics were introduced.
- [x] Isolated Chromium: five Ignore repetitions on each Mac/iOS layout with stable store counts, rendered completion and independent receipt readback; a 270-entry cleanup interrupted after 128 rows and resumed after a full process restart. Scroll top to bottom and inspect the opened review and final status. Retain both traces and source hashes with the HTML plan.
- [ ] Repeat on installed Mac/iOS devices/providers and integrate stable paged producers/workers before lifting the live scan cap. Inventory data without an explicit lifecycle owner is preserved, not automatically classified as garbage. Android is deferred.


## Native single-path sync checks (2026-10-18)

- [x] Inspect real files and folders with the canonical scan fingerprint/version; distinguish missing leaves/ancestors from permission, alias, symlink, malformed-path and cancellation failures.
- [x] Inspect a directory containing 10,001 files without relaxing the complete-scan cap or retaining the directory listing.
- [x] Revoke identity or remove the selected grant during final authorization; no successful observation or byte mutation may escape.
- [x] Negotiate Mac 1.4.0/iOS 1.2.0, reject missing/breaking contracts, retain older-client and Photos fallback, and leave Android implementation deferred.
- [x] Run twenty operations through each foreground runner with two full scans; reject stale, foreign and failed point observations before writes without falling back.
- [x] Exercise real controls in isolated desktop/mobile Chromium: review both conflicts, retain versions, reload/retry without reupload, compare native request counters and retained journal records, scroll all states and inspect screenshots.
- [x] Run 249 shared checks, 66 Apple tests, 16 Mac adapter tests, 13 Electron checks, focused lint and TypeScript baseline comparison (91 existing diagnostics).
- [x] Compile the iOS simulator scheme with destination selection; do not force an iPhone SDK onto the Watch target using a global `-sdk` override.
- [ ] Verify current signed installed Mac and iOS folder operations against real native/cloud bytes and revocation through the intended app controls.
- [ ] Implement stable native/cloud paged producers and verify installed large-root traversal before lifting the live 10,000-path limit.


## Native paged folder captures (Mac/iOS) — 2026-10-18

- [x] Stream and reopen 10,001 actual files; verify exact entry set/digests, bounded pages, terminal count, later edits, owner/device/grant/generation refusal, cache eviction and metadata-only discard.
- [x] Reject truncated/corrupt capture databases and cancellation; missing rows must never become an empty or complete inventory.
- [x] Negotiate Mac 1.5.0 / iOS 1.3.0; reject incompatible/Android capabilities. Fence every capture/page reply with owner/origin/device/grant identity.
- [x] Run 135-entry planning and checkpoint publication through native pages with the legacy scan set to throw. Reject missing, reordered, substituted, duplicate and orphan pages before writes; preserve the prior checkpoint.
- [x] Regression: checkpoint captures retain their existing plain observation schema; cloud destination metadata is attached only to planning captures. Repeated runs and interrupted checkpoint imports recover normally.
- [x] Inspect real controls with generated adapters in OS-isolated Chromium at desktop/390px through the bottom and open conflict review. Confirm captures/pages/discards and retained-version receipt reuse after reload, with zero legacy root scans.
- [ ] Repeat capture/page/recovery through installed Mac/iOS picker grants and real providers. Complete stable cloud producers and worker integration before lifting the combined 10,000-path cap. Android remains deferred.


### Streamed cloud sync inventory

- Run `npm --prefix remix run test:files`, `test:file-sync`, and
  `test:files:inventory-pages`. The last command owns a disposable isolated
  replica and uses actual signup/Things/Files handlers; see README prerequisites.
- Verify missing, repeated, out-of-order, mixed-generation and trailing-error
  pages never seal or replace a complete baseline. Include incorrect physical
  `folderId` links during the post-transfer checkpoint, then recover with a
  fresh generation without duplicating writes.
- Verify the built origin advertises `api.files` 1.5.0. In Mac and iOS controls,
  exercise conflict review/retention and reload recovery; scroll the open popup
  and full page at desktop/phone widths. The Mac proxy origin response marker is
  mandatory for NDJSON as well as JSON. Refuse missing markers; never bypass it.
- Installed-device and deployed streaming acceptance remain required. A 10,001
  producer test is not proof that the live 10,000-path planner cap is removed.

### Wide-folder cloud path observations — 2026-10-19

- Run `npm --prefix remix run test:files`, `test:file-sync`,
  `test:api-capabilities` and `test:files:inventory-pages`. The large fixture must
  exceed both 10,000 siblings and 8 MiB; finding the requested item early must not
  bypass an invalid or aliased sibling later in the scan.
- Exercise an exact path, confirmed absence, case/NFC alias, duplicate identity
  across levels, inaccessible sibling, missing root, file ancestor, cancellation,
  changed plane, scratch exhaustion, failed scratch close and transaction retry.
  Only a complete authorized snapshot can return `entry:null`.
- The child-process crash check must leave no populated scratch file. Verify the
  endpoint remains private/no-store and the built origin advertises `api.files`
  1.6.0; older/missing/breaking capability versions must stop the client before a
  path request. The production-handler fixture must use real signup and Things
  writers and reject path reads after logout.
- Installed Mac/iOS, deployed proxy/server behavior, real very-wide directories,
  million-path throughput and complete large-root synchronization remain separate
  acceptance gates. Keep Android deferred and the combined foreground cap until
  bounded review and the remaining integration gates are ready.


### Bounded conflict-review draft storage — 2026-10-19

- [x] Run `pagedReviewDraft.test.ts`: interrupt indexing, reopen, save and clear
  individual choices, reject stale row/header revisions, and prevent unsupported
  source selections. Keep all unselectable conflicts visible.
- [x] Preserve v9 run data on schema upgrade; reject reused capture instances and
  foreign/stale cursors. Cancellation, account changes and quota failures must
  stop/roll back writes without losing the prior draft.
- [x] Verify long-path byte bounds, active-plan/input pins, independent root-head
  protection with damaged pins, bounded release cleanup and legacy-write refusal.
- [x] Import sealed pages into a fresh run. A changed final conflict must leave
  every prepared operation unexecutable; unchanged pages must match all choices.
- [x] Run `scripts/review-draft.browser.ts` in a task-owned Chromium profile under
  the existing OS isolation fixture: close the whole browser after saving one
  choice in 270 conflicts, relaunch, verify that exact choice, finish/seal/import
  bounded pages, release/collect and prepare 270 operations with zero effects.
- [ ] Connect the real foreground popup through editable Builder blocks, preserve
  repeat-Ignore identity, and verify save/cancel/reopen on installed Mac/iOS.
  Keep the live 10,000-path cap and Android deferral until their own gates pass.


## Paged foreground conflict review (2026-10-19)

- [ ] Use `test:file-sync` to verify sealed review recovery after partial import,
  interrupted fresh scans, older draftless runs, explicit cancel, stale revisions,
  closed callbacks and account/settings changes. No failure may start effects.
- [ ] Add, remove or edit the final conflict on a multi-page fresh scan. The full
  run must refuse before copying any earlier file and permit a fresh review.
- [ ] Compare the streamed retention identity with the old whole-JSON SHA-256
  for Unicode/escaped paths and 10,001 rows; repeated Ignore must reuse receipts.
- [ ] Run `scripts/review-draft.browser.ts` in an isolated Chromium process,
  close/reopen it and verify the saved choice, Web Crypto hash parity and bounded
  import into 270 prepared operations with zero confirmed effects.
- [ ] Product acceptance remains open: bind the paged adapter to individually
  editable Builder blocks; edit nested labels, version controls and repeated
  fields, save/reload, then exercise real Mac/iOS review, ignore and restore.
  Keep the 10,000-path cap until this complete path passes. Android is deferred.

### Paged conflict review controls

- Navigate to the last review page, go Previous and Next, close/reopen the
  review and verify exact saved choices and row ranges. Long paths must respect
  the byte limit in both directions without retaining prior pages.
- A stale choice, off-page field, repeated click or disposed view must not
  overwrite a newer choice or complete a review. Failed reads retain the prior
  page. Applying after another writer changes the header requires reload and
  fresh review; incomplete or folder-blocked choices cannot apply.
- Run `pagedReviewDraft.test.ts` and `test:file-sync`. The generated-data
  `scripts/review-draft.browser.ts` proves controller/journal restart and bounded
  handoff only. Actual editable Builder controls and installed acceptance remain
  open; preserve Android deferral and the 10,000-path limit.

### Editable conflict review acceptance

- Run `scripts/check-editable-sync-review.mjs` from `remix`, with an installed
  Playwright module. Check each row's numeric revision remains numeric through
  authored action bindings; a string interpolation must not silently lose a choice.
- Choose versions across pages, interrupt/restart the browser, and compare saved
  choices with the journal. Fail a page read: preserve rows, disable completion,
  reload, and verify Cancel, Resolve and Retain are distinct explicit outcomes.
- In Builder, separately edit the grey message, repeated path, select option and
  navigation button; save/reload. The private layout must contain no live paths,
  review handles or saved choices. Scroll top to bottom on desktop and phone.
- In installed Mac/iOS, verify the selected origin/account layout and actual
  files/Timeline after Resolve and Ignore. This last native/data-path acceptance
  remains open; synthetic UI evidence does not substitute for it.


### Mac paged foreground acceptance

- Run `pnpm --dir remix run test:files:mac-paged` after building the current
  Nitro server and `MacFolderSyncFixture` (README runbook). Require paged native
  and cloud observations, exact byte hashes, original operation receipts after
  lost cloud/staging/publication replies, and saved conflict choices surviving
  native/journal reopen. Confirm the paged baseline is published only after all
  receipts and fresh scans; completed runs are no longer the active journal head.
- Verify the disposable runner releases its two ports and child processes,
  keeps its generated credentials private, and never touches the installed app.
  Do not treat this native/API proof as installed UI or large-volume acceptance.


### Wide native publication and complete paged roots

- [ ] Run the Mac paged fixture with `-- --wide`: all cloud folders must be
  created through the Things import API. Require complete 10,003-path local and
  remote checkpoints, full byte hashes, accepted-reply recovery, and no repeated
  transfers on the unchanged rerun. Keep installed/provider acceptance separate.
- [ ] Verify native publication/lookup and Trash/restore with 10,001 siblings;
  alternate case/Unicode paths must still refuse before a write. Reopen receipts
  and compare the retained/restored bytes, including occupied destinations.
- [ ] Native Mac access 1.5.0 and iOS 1.3.0 must keep bounded legacy behavior;
  1.5.1/1.3.1 may use the complete paged path. A missing paged review or individual
  path adapter must preserve the 10,000-path limit and the previous baseline.
- [ ] Retired metadata cleanup must delete at most 128 keys per step, preserve
  other scopes and current pins/baselines, and roll back retirement plus all
  queued range deletions when storage fails before transaction completion.

- [ ] Large-root cleanup: confirm each page starts at its first remaining key,
  preserves the 128-key/byte bounds and active recovery, and finishes after
  restart without repeatedly traversing the deleted prefix.


### Saved native approval checks for background recovery

- On Mac publication 1.2.0, `write-check` must never open a consent dialog or
  write a new approval. Approve explicitly once, recreate the adapter, and
  verify the exact account/origin/device/connection/revision/settings/Trash
  binding survives. Missing or changed approval must refuse without fallback.
- Revoke the account, selected grant or exact approval during the final native
  identity verification. Both approval replies must fail rather than expose a
  stale success. Retained bytes and other approvals must remain intact.
- Revoke saved approval between target creation and staging, publication or
  Trash. The shared target must stop before new effects; read-only receipt
  recovery must continue through its normal authorization checks.
- Run `mobileSyncTarget.test.ts`, `MacFolderSyncTests`, Electron folder-sync
  tests and `test:files:mac-paged`. The HTTP fixture now explicitly grants once,
  then uses only saved-consent checks across all lost-reply/process restarts.
- Installed app/dialog acceptance and closing the connection screen while a
  durable whole-folder worker runs remain separate, incomplete checks.


### App-owned Mac sync lifecycle

- Start a long transfer, leave Files, and reopen while a native scan is still
  pending. Progress, Stop transfer and saved conflict choices must be available
  immediately; host re-negotiation must not queue ahead of the controls.
- Stop after reattaching: no aborted-host render exception or error-boundary
  screen. Retry uses the existing operation IDs and unchanged data is not copied.
- Close the Mac window during transfer, reopen from Dock, then Quit. Close keeps
  the same live renderer; Quit stops it. Account/endpoint changes must cancel and
  clear private task state. Verify in the installed signed app before acceptance.
- `npm --prefix remix run test:files:desktop-lifecycle -- <evidence-directory>`
  covers production views, task handoff and IndexedDB with synthetic API/native
  adapters on isolated loopback 28188. Check desktop/phone and full-page scroll.
- `npm --prefix electron run verify:folder-sync-host` restricts the real Electron
  fixture to loopback 28421/28422. Fail closed if nested Chromium sandbox setup
  fails; never use a permissive fallback. Unit window-lease tests do not prove
  native Close/Quit acceptance. Full-quit automatic resume remains unimplemented.

### Durable Mac sync admission and relaunch

- Run `npm --prefix remix run test:file-sync` for admission migration, bounded
  per-account discovery, stale-state refusal and durable Stop coverage.
- Run `npm --prefix remix run test:files:desktop-lifecycle -- <evidence-dir>`.
  Terminate the isolated browser after the synthetic cloud commit but before
  the reply; reopen with Files absent and verify identical job/destination IDs.
  Wrong account, changed origin and revoked grant must cause no scan or write.
  A stopped job must remain paused on restart. Open conflict controls and scroll
  desktop and phone views fully; preserve saved choices and both versions.
- Installed acceptance remains required: signed Mac Close/Quit/relaunch/reboot,
  offline-to-online and power changes, native approval revocation, real Files
  targets, and independent exact bytes/Timeline receipts. The isolated UI
  fixture cannot establish these installed/physical-provider behaviors.


### Automatic Mac sync schedules

- In the isolated lifecycle fixture, edit heading, help, interval option and
  button separately in Builder, save/reload, then exercise the edited controls.
- Start a one-minute schedule, leave Files, add a local folder, and verify no
  copy before due time. Verify the next cycle copies it once, retains the
  interval and rotates only the cycle ID. Restart the entire Chromium process
  and verify a future cycle is not replayed early; advance to its due time.
- Install the test clock before app timers are created. Read the scheduled job
  as one exact IndexedDB snapshot, and fail if the next cycle never finishes.
- Switch selected server: no scan and no idle window retention. Stop between
  cycles, advance time, restart and verify no scans. Test completion racing
  Stop, stale callbacks, quota failure and bounded competing revisions.
- Repeat native installed Close/Quit/reopen, sleep/wake, offline/online and
  permission loss with independent byte/Timeline checks before marking worker
  acceptance complete. Android remains deferred.


### iOS saved folder approval

- Run `MobileWriteApprovalTests` and `MobileSyncStagingTests` on a task-owned
  simulator. Recreate the native bridge and reuse exact saved consent without
  opening a prompt or writing another grant. Missing consent must fail promptly.
- Change owner, server, paired-device authority, configuration revision/hash or
  Trash consent. Remove the folder or replace its approval during the final
  asynchronous device check. Every case must fail without returning authority.
- Verify publication 1.2.0 per writable folder; photo roots expose no publication
  capability and reject write checks. Run the shared target suite for both Mac
  and iOS: check saved consent before staging/publication/Trash; legacy iOS must
  refuse automatic resume without silently opening a consent dialog.
- Repeat with real pairing, picker grants and revocation on an installed iOS app
  before claiming provider or background-worker acceptance. Synthetic bridge
  authorization is not evidence of physical-device background execution.

### App-owned iOS file sync recovery (2026-10-19)

- Run `npm --prefix remix run test:files:ios-lifecycle` and the desktop lifecycle
  regression. Navigate away during a native request, restart after an accepted
  cloud write with an unobserved reply, and verify unchanged job/operation IDs.
- Hide the iOS view with no native lease: no new native or API effects may start;
  returning visible resumes the durable runnable job. End an accepted file lease
  while still hidden and verify the next effect is fenced immediately.
- Reopen Files during execution: progress/review/Stop reattach, while folder
  selection and checks cannot compete for the native controller. Stop must remain
  paused after restart. Changed account, origin, bridge, device or grant must not
  borrow previous authority. Older iOS and deferred Android must not opt in.
- Repeat on the intended signed physical iPhone using actual folder data and
  independent byte hashes; simulator/browser fixtures alone do not close native
  suspension, OS expiry or relaunch acceptance.


### Paged selected-folder backups (2026-10-19)

- Run `npm --prefix remix run test:backups` and the shared inventory decoder
  tests. Capture 10,051 generated nodes plus the root using bounded pages, seal
  the manifest in Thing-ID order and independently compare recovered file bytes.
- Reject duplicate IDs across pages, normalized path aliases, missing or wrong
  physical parents, selected-root cycles, truncated streams and trailing errors.
  None may publish a durable header or plan. Scratch disk exhaustion and
  cancellation must invalidate the workspace and remove its private files.
- Older origins must refuse new paged captures. Frozen plans must retain their
  existing format and resume without new inventory using Files 1.2.0.
- Run `node remix/scripts/test-cloud-inventory-pages.mjs`: the OS-isolated
  disposable replica uses production signup, Things, Files and auth handlers;
  preserve 135 folders plus the root in a sealed vault after a later live edit.
- Keep HTTP/installed-app acceptance, source retention leases, independent cloud
  replicas, 100 GB–100 TB throughput and paged whole-tree restore open. This
  worker change does not establish those behaviors.

### Large selected-tree restore (2026-10-19)

- Restore a three-level tree spanning folder pages with child IDs ordered before
  their parents. Every descendant must resolve; completing one depth before
  advancing prevents valid trees being misreported as disconnected cycles.
- Run `test:backups`. Keep the 10,051-folder plus file restore/resume regression,
  zero source reads for already published bytes, legacy v1 review-hash agreement,
  and actual CLI review of over 32 MiB metadata with a 64 MiB V8 heap limit.
- Verify scratch-budget exhaustion, cancellation, closed-plan use, missing and
  non-folder parents, disconnected/root cycles and Unicode/case aliases refuse
  before destination writes. Normal completion/errors must remove scratch.
- Retain process-exit, lost-range acknowledgement, concurrent invocation,
  unexpected output, newer edits, missing empty folders and symlink checks.
  A completion marker requires the full inventory and final identity checks.
- These generated/offline cases are not physical-device, whole-account or
  100 GB–100 TB throughput acceptance. Re-run actual native/provider restore
  acceptance when those adapters are connected.


### iOS native bridge fixture lifecycle (2026-10-19)

- Retain a real scene-backed window for every bridge WebView, and remove it in
  teardown. Fail explicitly if no scene connects, UIApplication stays inactive
  or the loaded page has the wrong origin; never skip or inject an active state.
- Run the 66 selected `MobileDevicePairingTests`, `MobileFolderInventoryTests`,
  `MobileSyncStagingTests`, `MobileSyncTrashTests`, `MobileWriteApprovalTests`
  and `NativeUploadBackgroundTests` on a task-owned iOS 27 simulator. Verify
  all 13 bridge cases complete and the non-bridge filesystem regressions pass.
- Repeat on the signed physical test host before replacing the historical
  53-pass/13-fail hardware result. Simulator success does not prove real picker
  grants, physical background expiry, OS scheduling or installed recovery.

### Independent S3 backup replica worker — 2026-10-19

- Run `npm --prefix remix run test:backups`. The S3 suite uses the real AWS SDK
  against an ephemeral loopback protocol fixture and only synthetic credentials.
- Verify conditional immutable writes, identical concurrent retries, bounded 409
  conflicts, a lost acknowledgement, scope separation, redirects, denied/missing
  buckets, unsafe keys/destinations and oversized/truncated/corrupt response bytes.
- Regression: the SDK must not mutate a vault-owned credential object; a reused
  strict credential handoff must stay valid. If account scope changes while the
  credential provider awaits, zero network effects may occur.
- Kill the real `backup:replica upload` child after the first 8 MiB object is
  accepted. No complete seal may exist. Resume the same snapshot: that object
  must have one successful write, 8 MiB reused and only 17 additional bytes copied.
- Remove the primary local vault; download into a new private vault and compare
  SHA-256 with the original bytes. A second download copies zero new bytes.
- Refuse wrong-account, expired-credential and non-opted-in HTTP handoffs before
  any network request. No secret value may appear on stdout/stderr. Revoking
  access in the progress callback before verification must prevent completion.
- Live-provider IAM, retention/durability, encryption/key recovery, actual vault
  selection, scheduled native jobs and UI remain unverified. Run those paths
  before offering independent cloud backup; this fixture is not 100 TB evidence.

### Backup retention and deletion races (2026-10-19)

- Run `npm --prefix remix run test:attachments:retention`: real disposable Mongo
  transactions/Request handlers must prove owner-only exact-version holds, atomic
  batch refusal, concurrent renewals, no byte double-charge, no premature refund,
  expired renewal refusal and exactly-once purge/refund. Object storage/expiry
  clock are synthetic; do not count this as live provider acceptance.
- Run the backup, attachment and capability suites. Refused holds must copy no
  bytes; long captures renew; expiry/session revocation cannot return protected
  bytes or publish completion; resumed complete receipts must not read lost sources.
- Live acceptance remains required: upgrade/drain every deletion/reaper writer
  sharing storage, verify provider lifecycle retention, begin a large snapshot,
  request source deletion, interrupt/restart, verify its independent bytes, then
  expire the hold and confirm exact quota reconciliation. Exercise installed
  Mac/iOS job controls when connected; Android remains deferred.

- Desktop snapshot retention: allow content POST only for the pinned server, exact actor, home data plane and same local origin; changed/missing scope or cross-site requests must fail before reading mutation bytes. Covered by `server/utils/apiFallback.test.ts`.

### Home upload exclusions and hierarchical progress (2026-10-19)

- Apply the Mac home-backup preset to an existing draft: retain selected roots
  and custom exclusions, add Library/Applications/.Trash, set backup/paused and
  disable delete propagation. Pending saves and Photos sources must refuse it.
- Excluded native directories must be pruned before access, traversal or hashing;
  an excluded unreadable directory must not fail an otherwise valid scan. Test
  nested/case/Unicode boundaries, malformed/oversized policies and capture-ID
  reuse with a changed policy after success or failure. Older hosts and leaked
  excluded inventory rows must fail closed; Android behavior stays deferred.
- Progress: unknown index totals remain indeterminate; verify empty/unchanged,
  zero-byte files, nested mixed-size parents, partial bytes, pause/error, resume,
  page boundaries and completed retained metadata against independent receipts.
  Never count the final byte callback twice or show 100% before confirmation.
  Account/origin/root changes and malformed cached descriptors must not leak or
  crash. Completed display reads must not reactivate retired run writes.
- Run the file-sync suite and the isolated home-upload/desktop-lifecycle browser
  harnesses. In actual Builder, independently edit a heading, help, control and
  repeated-row field, save/reload, then exercise expand/collapse, pagination and 13-level focused-folder/parent/root navigation.
  Scroll desktop 1440/mobile 390 top to bottom and inspect overflow/stacking.
- Before declaring ready for real upload, exercise the matching deployed API and
  signed installed Mac with the reviewed home grant/exclusions; compare actual
  transferred bytes and parent totals. Synthetic fixture success is not this
  release acceptance. Retain Android's later-date status and original app data.


### Transfer speed windows (2026-10-19)

- Check each decimal bit unit and logical file/folder/inode unit independently
  for upload and download, including non-aligned rolling-window boundaries,
  large counters, idle zero, unknown byte telemetry, pause/resume, account change
  and at least 24 hours of bounded history. Retried receipts and retained offsets
  must not inflate either direction. Journal failure must not count a completion.
- Add multiple trackers with different windows, apply and save their settings,
  reload, remove one and save again. Invalid windows must remain rejected.
  In actual Builder edit each tracker label, control and reading separately.
  Check save-in-flight controls and desktop/mobile full-page overflow.
- On the signed installed Mac, compare real transferred payload totals and
  logical confirmations against the live readings. Verify native adapters that
  omit telemetry show unavailable rather than a fabricated rate. Synthetic
  fixture checks do not establish installed or provider throughput acceptance.
## Renderer port and origin recovery

- [ ] Verify explicit selected and recovered renderer ports are honored, an occupied selected port refuses startup before import, and automatic-origin history remains unchanged. `electron/test/renderer-server.test.cjs` passes 18/18.

- Completed sync speed counters must say Complete, while explicitly paused runs say Paused; no-sample and unavailable telemetry remain explicit. Verify both directions after real confirmed operations.

- Password AutoFill disconnect must fail closed when protected Keychain deletion returns locked, denied, missing-entitlement or unavailable; endpoint changes must wait for success and allow a retry. Run the injected-status Swift tests and Electron helper-failure tests without accessing user credentials.

- [ ] File sync: after one completed transfer, force the next indexing attempt to fail. It must show Needs attention and Indexing stopped before completion, without reusing the old hierarchy or uploading additional entries.

### Desktop shutdown with an unfinished page load

- Quit while the bundled window is still loading and while closing its local
  HTTP server rejects that load. No late URL error dialog may block process
  exit. A Dock activation during cleanup must not recreate a blank window.
- Repeat with already-idle services whose cleanup resolves immediately. The
  second Quit request must run after Electron unwinds the first native dispatch.
- A genuine load failure in a live window must still display its actionable
  error. Reopen the installed signed app and verify the same account and saved
  sync connection survive; do not treat a forced termination as clean Quit.

### Device sync ignore rules

- Compare the shared TypeScript and Swift corpus with `git check-ignore` for
  comments, escapes, ordered negation, parent-directory exclusions, anchored
  patterns, globstars, character classes and UTF-8 names. Native enumeration
  must prune ignored folders before opening or hashing descendants.
- Save custom rules, add defaults twice, remove a default and reload. Defaults
  must preserve user rules, and Save must not begin a transfer. Test both File
  and Folder paths, including exact exclusions that negation cannot override.
- Stop an admitted job, change its policy and explicitly start again. Reuse the
  existing account/grant fences; cancel the old capture with its original
  policy. Ignored baseline children must not disappear or cause parent deletion.
- Verify older clients refuse configuration version 2, missing server/native
  capabilities prevent work, and capture/status/page/cancel replies retain the
  exact policy. Test missing cached captures without weakening scope checks.
- Edit nested Builder controls separately, save/reload, and inspect the entire
  editor at desktop/mobile sizes. On the signed installed Mac verify saved
  home exclusions and dependency defaults before starting the real upload.


### 2026-10-19 · Legacy one-time sync recovery

- [x] A persisted one-time job in attention state remains explicitly stoppable after reopening, even without an automatic interval. Changing ignore settings cannot replace it until Stop is durably saved; stale callbacks cannot complete its replacement. `syncJobJournal.test.ts` passes 17 checks.
- [x] `node remix/scripts/test-stopped-sync-job-recovery.mjs /tmp/thingtime-stopped-sync-job-acceptance` passes10 isolated desktop/mobile checks: Save starts nothing; Stop survives reload; zero-operation attention restarts under exact v2rules and schedules its next cycle; pending accepted writes remain fenced with no duplicate. All three states pass top-to-bottom overflow checks at1440/390px.
- [ ] Repeat the Stop and restart transition in the installed signed Mac app with the existing home backup, then verify real indexing and transfer progress.


### Resumed indexing status and observation traffic

- [x] Cold-reopen a saved sync while its native scan is active. Before the view has loaded folder grants, show a pending folder list rather than missing access. Speed trackers must show Waiting for indexing; an explicit Stop must still show Paused. Check desktop and mobile widths from top to bottom.
- [x] Run the native inventory polling regression: status observations continue, leave at least half the shared device-read budget available, and abort immediately without another native request.
- [ ] Verify a complete real home index and the first cloud payload receipt. A count reset or partial scan alone is not successful backup acceptance.

- [x] Native backup interruption diagnostics identify scan, monitor or request authorization and fixed failure categories without descriptions, file paths, account IDs, URLs or credentials. MacFolderSyncTests passes 30 tests, including redaction.
- [x] 2026-10-20: Hold a renderer `scan-changes` request and verify conditions, inspect and binary reads dispatch in ordinary FIFO; cancel one waiter by request ID without canceling the scan, then abort the task and suspend both lanes. Privacy-test native slow-request diagnostics with sensitive descriptions/URLs and reject non-allowlisted actions; expected index waits log no slow-request event.
- [x] 2026-10-20: Cancel ordinary and long-poll identity requests with both `CancellationError` and URLSession-style cancellation; the independent streaming capture retains its running state and generation. A subsequent real 403 still interrupts it. Full `MacFolderSyncTests`: 41 passed; stream diagnostics use fixed phase/error codes only.
- [ ] Capture an actual failure category in the installed app before claiming the real scan restart is resolved.

### Commander Rust backup indexing and identity recovery — 2026-10-20

- [x] Run `bash macos/ThingtimeNode/scripts/test-commander-backup.sh`: compare real
  Rust and Swift rows including multipart hashes, empty files and Unicode bytes;
  verify the shared Git-ignore oracle, excluded subtree pruning, no nested ignore
  imports, duplicate-inode and special-file gaps, crash refusal and cancellation.
- [x] Run native MacFolderSync/ThingtimeAPIClient, Electron folder-sync and shared
  nativeInventory regressions: timeout/offline/408/429/5xx retain captures; actual
  revocation/grant loss cancels, failed authorization exposes no rows/effects,
  retry backoff is bounded and interrupted polls do not cancel the scanner.
- [ ] Verify signed installed nested `commander-indexer`, saved home exclusions
  and Git-ignore rules, real native capture completion, automatic reconnect and
  at least one independently confirmed payload upload receipt. Index counts alone
  do not establish upload success or a complete backup.


### Batched native inventory handoff — 2026-10-20

- [x] Negotiate Mac access 1.10.0 before requesting larger pages. Reject older or
  foreign-major hosts, non-integer/out-of-range sizes and options on other actions.
- [x] Import variable-length transport batches into canonical 128-entry journal
  pages. Pin the generation, exact offsets, total counts and 512 KiB byte bound;
  retain complete skip coverage and abort before exposing another subpage.
  Keep the sealed total visible while importing intermediate pages.
- [x] A transient failure while importing a sealed capture must not discard it;
  reconnect reuses its generation and only retires it after successful import.
- [x] Native and Electron checks retain default128 behavior and independently
  enforce opt-in bounds, version negotiation and owner/grant checks.
- [ ] Install the verified signed build, resume the existing home capture without
  rescanning, compare actual import progress and confirm a real payload receipt.

### Desktop retry continuity — 2026-10-20

- [x] Exercise initial context and later native requests through Electron error
  wrapping: preserve only the exact verification-retry message; arbitrary native
  details, revocation and near-matching strings remain redacted and terminal.
- [x] Verification timeouts are retryable; explicit cancellation remains a stop.
  A typed retry during sealed inventory import must retain the capture.
- [x] Reopen an automatic attention-state admission and retry: retain interval,
  capture and generation, schedule the next cycle on completion, and fence stale
  callbacks. Explicit Stop followed by a one-shot run must stay one-shot.
- [ ] Verify installed automatic reconnect and the real home upload receipt.

### Desktop Quit during file sync — 2026-10-20

- [x] Quit while an account check or native inventory request is pending, before
  renderer `pagehide`. Preserve a fixed lifecycle wait, suspend only the original
  native binding, refuse new requests and discard late replies. Repeated Quit is
  idempotent; real authority refusals remain terminal.
- [x] Recognize only the exact shutdown marker through Electron IPC redaction;
  near matches and unrelated native details remain hidden and terminal.
- [ ] In the signed installed app, Quit during import and reopen without Start or
  Retry. Verify the automatic interval, same sealed capture, continued import and
  a real payload receipt. The PR #1054 installed check reproduced attention on
  Quit, so automatic lifecycle acceptance remains open until this passes.


### Durable native import recovery — 2026-10-20

- [x] Interrupt page import, validation and plan handoff; reopen the journal and
  resume committed work without refetching the prefix or creating cloud effects
  before authorization and a durable consumer head. Exercise short native pages.
- [x] Preserve import ownership through cleanup and multiple restarts. Policy,
  reviewed revision and native generation changes must fence old imports; stale
  and cancelled job writes cannot remove another attempt's retention pin.
- [ ] Upgrade the signed installed app during a real home import. Adopt only its
  matching sealed capture, continue beyond the pre-upgrade prefix, then Quit and
  reopen without Start or Retry and verify the prefix is retained.
- [ ] Independently verify a real payload receipt and downloaded sample bytes;
  scan/import counts alone do not establish an uploaded or complete backup.

### Bounded inventory preparation — 2026-10-20

- [x] Run file-sync regressions, including bounded value/key reads, long Unicode
  paths crossing byte pages, corrupted primary keys, missing/aliased ancestors,
  cancelled validation recovery and one ancestor flag write per page.
- [x] Exercise the editable progress viewer in isolated Chromium at desktop and
  mobile sizes, including top-to-bottom scrolling, nested Builder fields and
  save/reload. Preparation labels/counts must describe their actual phase and
  remain distinct from confirmed upload receipts.
- [ ] Upgrade the signed installed Mac app. Confirm the retained home inventory
  resumes automatically and preparation counts advance. Verify an actual file
  receipt and downloaded bytes before declaring uploads working.

### Upload priorities and Git preservation — 2026-10-20

- [x] Keep `.git` directories, objects, refs, reflogs, worktree metadata and
  worktree `.git` pointer files under default dependency rules. Exercise the
  actual Rust backup walker with hidden Git files and an ignored repository
  `.gitignore`; saved connection rules remain the only ignore policy.
- [x] In isolated Chromium, save and reorder paths, reload, select Upload next
  from the file tree, remove a priority and preserve an unsaved draft on invalid
  or excluded paths. Edit nested priority headings, repeated labels and controls
  separately in Builder, save/reload, and scroll desktop/mobile to the bottom.
- [x] Verify priority changes after a current operation, exact-file ancestors,
  overlapping folder prefixes, lost replies, legacy-run migration, cancellation,
  scope changes and bounded reads; preserved receipts must prevent duplicate work.
- [x] Compare the sealed, empty-destination initial-upload shortcut with the
  normal planner, including `.git`, ignore rules and protected parents. Confirm
  zero ancestor reads, bounded cancellation/reopen, atomic older-plan migration,
  and rejection of replaced, unsealed, recounted or unpinned inputs. Keep other
  modes, deletion propagation and nonempty companion inventories on the full path.
- [ ] In the signed installed app, save the user's chosen paths and verify actual
  upload order and cloud receipts after restart. No local deletion is justified
  by a queued priority or by partial coverage. Independently prove complete remote
  content, including Git/worktree dependencies, before local offload.

### Cached sync-screen startup and preparation throughput — 2026-10-20

- [x] Mount cached connection progress with a parent lifecycle scope guard,
  including React StrictMode. Saved upload priorities must load automatically
  without Reload or a false account-change alert. The old passive-effect guard
  reproduces the failure; the committed-lifetime guard passes the complete
  isolated desktop/mobile progress and Builder suite.
- [x] Verify ignore-rule caching against fresh uncached decisions, including
  negation, excluded parents, Unicode/case boundaries, eviction and rule changes.
  Compare a repeated-sibling synthetic benchmark before and after the change.
- [x] Prove the completed initial-upload plan cannot contain conflicts before
  skipping its new review scan. All other plans and legacy unbound inputs must
  retain the existing path. Confirm input replacement and incomplete plans fail.
- [ ] Upgrade the signed installed app and reopen the cached sync screen without
  pressing Reload. Confirm preparation resumes at the saved cursor and measure
  its progress. Actual payload receipts and independently downloaded bytes remain
  required before declaring the home upload working.


### Cleanup backlog and transfer startup — 2026-10-20

- [x] Seed a multi-page obsolete inventory and prove that the first cloud effect
  starts after at most one cleanup page. After checkpoint publication, all
  obsolete rows must be collected without touching the new baseline.
- [x] Interrupt immediately after checkpoint publication and resume cleanup
  across retired run/checkpoint page boundaries. Retained receipts and active
  inputs remain protected even when pin indexes are damaged. Reopen completed
  progress after cleanup and verify its original hierarchy and 100% receipts.
- [ ] In the signed installed app, reopen the saved home job and confirm that
  preparation resumes despite obsolete rows. Verify real cloud bytes separately.


## Concurrent indexing and one-way transfers (2026-10-20)

- [ ] Upload/backup and download with deletion propagation disabled transfer a nonempty first eligible file before the producer finishes; pause a later source page to prove the transfer is independent of traversal.
- [ ] Create a new file in an already-visited folder, change an indexed file while scanning and again while a slow transfer leaves a backlog; verify notification-driven delivery without another full scan.
- [ ] Change one path A → B → A; verify three ordered observations, the final destination A, retry reuse of the same operation identity and no suppression by historical receipts.
- [ ] Keep sibling/ancestor collisions, renamed paths, skipped entries and watcher overflow explicit; no unsafe first-wins overwrite, false full-coverage claim or inferred deletion from partial data.
- [ ] Commit the first eligible entry immediately and flush later bounded batches while the producer pauses; verify bounded memory/transactions and event-based wake-up without busy polling.
- [ ] Interrupt indexing and transfers, reopen and reconnect; preserve committed cursors, pending/uncertain operation identities and receipts. Refuse substituted owner, origin, root, policy, generation or cursor.
- [ ] Migrate only a provably never-executed initial one-way run with matching scope/configuration. Reject migration after reservation, attempt, confirmation or uncertain completion; retain required source observations.
- [ ] Confirm saved ignore rules, Library/Applications/.Trash exclusions, .git inclusion and priority paths still govern the streamed queue.
- [ ] Exercise actual desktop/mobile progress states: simultaneous indexing/transfers, unknown/growing totals, idle watcher, interrupted source, partial coverage and completion; compare cumulative parent stats with independent child receipts. Verify editable Builder blocks and open controls without clipping/overflow.
- [ ] Install the canonical signed build after required checks; confirm a real home file reaches the intended @lopu destination while indexing, then independently download and compare bytes/hash. Record remaining gaps honestly; no local offload/deletion before complete backup verification.

### Streaming verification checkpoint (2026-10-20, before signed installation)

- [x] Mac native suite: 198 tests, 2 platform skips, no failures; overlap regression proves a waiting index subscription does not block file inspection or reads.
- [x] Commander: 39 library, 8 backup integration and 1 smoke test passed, including notifications during backlog and stale stop rejection.
- [x] Editable progress: 8 unit tests and isolated desktop/mobile browser acceptance passed, including Builder save/reload, simultaneous upload/download indexing, growing totals, watcher and stopped states.
- [x] Electron unit suite: 244/245 passed initially; the unrelated process-group cleanup test passed its focused rerun. The 28 folder-sync tests are included.
- [ ] Electron host fixture: outer network-isolation preflight passes, but Chromium child sandbox initialization fails on both bounded attempts. A checksum-verified official Electron 43.1.0 archive has the same signature condition, so no dependency replacement was made. The installed app remains untouched. This fixture/runtime limitation is open, not installed-app evidence.
- [ ] Final shared sync/API checks, graph refresh, PR/CI, signed build/install and independent real uploaded/downloaded byte proof.

- [x] Cloud feed service: 56 file tests, 108 capability tests and 15 focused route/feed tests; real disposable Mongo replica acceptance verified updates during a snapshot, scoped subtree enumeration and native change-stream wake. Network-isolation preflight covered redirected, hostname and direct-IP denial.

- 2026-10-20 streaming checkpoint: shared file-sync suite passed 468 tests (467 TypeScript tests and one mocked module test). The typecheck ratchet completed with 92 errors against baseline 89; no changed file-sync errors. Signed installed payload acceptance remains open.

- [ ] Empty regular files: a canonical native zero-byte entry must not block preparation of later nonempty payloads. Verify durable zero-byte cloud storage, download restoration, missing-capability refusal before mutation, and lost-reply receipt recovery without multipart upload or byte-range requests.

- 2026-10-20 final shared streaming/empty-file suite: 484 TypeScript tests plus one mocked module test passed (485 total). Native empty create/replace/restart receipt acceptance and two source/staging adapter regressions passed. Real backend and installed-home payload acceptance remain separate gates.

- 2026-10-20 (PR #1062): isolated real Mongo empty-file acceptance passed through upload, zero-byte object download, fingerprint, commit/replay, restore and immutable receipt/access checks; live S3 and installed home-upload acceptance remain pending.


### Desktop upload-part CORS recovery — 2026-10-20

- [x] Reproduce the missing Mac upload-part adapter: negotiated native capability must choose scoped IPC instead of a loopback browser S3 PUT. Corrupted upload/source receipts must fail closed.
- [x] Run Electron folder-upload/folder-sync tests: a real dynamic-loopback receiver with no CORS allowance receives exact nonempty bytes on an S3-shaped UploadPart path, no Origin/cookies, and the expected checksum. Validate native source proofs, API capability negotiation, part bounds, server-issued destinations, retry identity, cancellation, authority loss and changed sources before/after PUT.
- [x] Verify actual automatic discovery/task/journal recovery: transient raw/IPC-wrapped upload markers preserve the runnable job, the next discovery resumes the same operation exactly once, and auth/TLS/source failures require attention. Exercise signer response-stream deadlines that throw AbortError while the composed signal records TimeoutError; explicit outer cancellation keeps its original identity.
- [ ] In the signed installed app, let the existing automatic backup upload a nonempty file during indexing, independently download it from cloud Files and compare bytes/hash with the original. Preserve the existing job, exclusions, priorities, cursors and receipts.

### Desktop signing Origin fence — 2026-10-20

- [x] A real dynamic-loopback HTTP signer with the desktop expected-actor mutation guard rejects absent/mismatched Origin; production `signDesktopUploadPart` passes using trusted `context.appOrigin`, ignoring a body-supplied origin. Regression fails without the header.
- [x] Fixed signer phase/status diagnostics omit raw messages, identities, bodies, paths and URLs; logs rotate with bounded storage and private file permissions.
- [ ] `node electron/scripts/test-folder-upload-origin.mjs`: real Electron session fixture retains the OS loopback network boundary. Currently blocked by nested Chromium sandbox initialization, not evidence of runtime success; never use a permissive fallback.
- [ ] Installed signed acceptance: preserve the existing automatic job, verify a nonempty uploaded file via independent download/hash, and observe continued streaming progress.

### Desktop native upload source proof — 2026-10-20

- [x] Run `npm --prefix electron run verify:folder-upload-native`: real native zero-length reads reject, positive-length EOF reads return no data with the pinned size/version/offset, and complete `uploadFolderPart` sends exact nonempty native bytes through HTTP with the correct digest receipt.
- [x] With the same native-backed helper, change the source before PUT and after PUT; refuse bytes before the first fence and refuse a success receipt after the second. Retain the pre-fix failure where the native reader rejects the adapter's zero-length recheck.
- [x] Strict JavaScript fixtures reject invalid zero-length reads; corrupted EOF offsets/nonempty data fail both source fences. Run the focused folder-upload/folder-sync/diagnostic suite.
- [ ] In the signed installed app, recover the same saved job, independently download its first nonempty cloud file and compare its hash, then verify continued indexing/upload progress. No manual-upload substitution or local deletion.

### Desktop upload receipt envelope — 2026-10-20

- [x] Run `npm --prefix electron run verify:folder-upload-native` through the production desktop host, real native IO/stream framing and HTTP signing/PUT, then production desktop/mobile parser and `mobileFolderSource.uploadPart`; assert the accepted digest. Auth services and IPC frame/session binding are synthetic; actual Electron IPC/real-account completion remain installed checks.
- [x] Preserve `roots` only from the final verified native response. Different intermediate roots cannot leak into the receipt; missing/non-array final roots fail closed. Verify compatible Mac `fileUploadVersion` 1.0.1 negotiation and all required response envelope/part fields.
- [ ] Signed installed acceptance: recover the same saved job and independently download a nonempty cloud file with source-matching bytes/hash, then observe continued transfer progress.


### Cloud sync transient HTTP recovery — 2026-10-20

- [x] Run `cloudTransport.test.ts`, `syncJobJournal.test.ts`, `desktopUploadRecovery.test.ts`, `syncTaskRuntime.test.ts` and `desktopFolders.client.test.ts`: temporary 408/429/5xx responses remain resumable; Retry-After is bounded; explicit cancellation, identity/capability failures, 401/403, malformed responses and changed sources remain terminal.
- [x] Accept a real transport commit and then return HTTP503; reopen the durable operation and recover its original receipt without another byte upload or committed file version.
- [x] Exercise the production automatic coordinator with actual HTTP503/401/403 paths. Assert HTTP503 executes, persists its 120-second deadline, rejects early online/pageshow/job-event discovery passes, survives reopen, and recovers the original operation once. Stop and newer-attempt CAS reject stale deferrals. Planner/byte-pipeline and native/network boundaries remain synthetic in this coordinator regression.
- [ ] In the signed installed app, explicitly retry the existing attention job once, preserve its IDs/cursors/receipts, and verify continued transfers plus independent downloaded-byte equality. A status503 alone does not establish the backend cause.

### Upload-start finalization recovery — 2026-10-20

- [x] Reproduce a nonempty file whose MPU completed but ready persistence failed: exact start returns `upload_unavailable` before the fix; afterward a live lease waits and an expired lease adopts the original version, with one MPU/Complete and unchanged owner/request fingerprint/expiry guards.
- [x] Exercise real renderer transport/coordinator backoff and reopen for `upload_initializing`, `finalization_in_progress`, and `finalization_settling` only when `retryable:true`. Reject early wakes, unknown codes, false flags, unrelated endpoints, mismatch and unavailable conflicts. Preserve original operation IDs and accepted-write receipt recovery.
- [x] Bound conflict diagnostics to 4 KiB and fixed operation/code vocabulary; discard arbitrary text, paths, IDs, oversized/malformed bodies. Require upload-start 1.6.1 and reject older/breaking origins before network mutations.
- [ ] Verify the installed saved backup continues beyond upload-start 409 with retained receipts/versions. The source-proven nonempty finalization recovery gap is not yet the confirmed live cause. Parent independently verified a 13-byte canonical cloud-to-device download; continued upload acceptance remains open.


### Attachment completion stage diagnostics — 2026-10-20

- [x] Inject AWS-like `Unknown` Errors and plain-object code/status failures at ListParts, CompleteMultipartUpload, HEAD verification, content detection, ready persistence and ready tagging. Assert the original exact HTTP503 service result while logs identify only the fixed stage and closed scalar metadata.
- [x] Assert no error messages, stacks, user paths, object/version/attachment IDs or provider request IDs are emitted. Guard throwing getters, prototype fields, revoked proxies, reflection traps and failed logging sinks; reject unknown names/codes and out-of-range SDK metadata.
- [x] Run the attachment service and diagnostic suites (72 tests) and focused ESLint. Preserve finalization lease, owner/fingerprint/expiry, pinned-version, checksum and reconciliation behavior.
- [ ] After server deployment, use the existing authorized runtime-log surface to identify the next natural completion failure stage without manually retrying, changing leases or resetting the saved job. The underlying live503 cause and continued upload progress remain unverified.


### Native sync IPC retry classification — 2026-10-20

- [x] Reproduce the native `ThingtimeNodeBridgeError` identity marker retaining its custom name before IPC; normalize only the exact trusted identity retry code/message to plain Error. Exercise the actual host/bridge classes through Electron43.1's source-defined `error.toString()` serialization and production renderer classification.
- [x] Retry only existing native `node_timeout`/`node_unavailable` errors during native dispatch, after current authority checks. Keep source/grant refusal, protocol mismatch, capability refusal, cancellation and account/origin drift terminal. Exercise automatic saved-job reopen/backoff with original operation IDs and receipt reconciliation.
- [x] Persist only closed request action/step/code fields in bounded, mode0600 `folder-sync.log`; reject arbitrary error text, paths, identities and unsupported fields. Preserve fixed cloud HTTP code/proxy-origin diagnostics in the waiting UI without retaining body text, URLs or secrets.
- [x] Run full shared fileSync suite (498 tests), host/diagnostic tests (33), and existing AppleFileSync recovery tests (4): interrupted publication, reopened multipart staging, interrupted staged tail, and Trash reply loss preserve original effects/receipts.
- [ ] Run the isolated Electron host harness on a supported sandbox-capable runner. This machine refused Chromium sandbox initialization with EPERM; no sandbox was disabled. Test-owned process/listeners exited.
- [ ] Signed installed acceptance: preserve the current Home job and prove a natural temporary native verification failure waits and automatically resumes instead of entering attention. Confirm closed on-disk request diagnostics, retained cloud code/proxy reason, continued new payloads and independent byte equality. The live recurring failure code is still unconfirmed.

### Empty attachment creation without ListBucket — 2026-10-20

- [x] Reproduce a fresh empty object whose HEAD returns AWS's missing-key 403 under an object-only role. Fail before the correction; conditional PUT-first then exact identity/version/size/full-checksum verification succeeds without an absence probe or broader permissions.
- [x] Recover accepted conditional PUT reply loss and an existing matching immutable object without a second successful write. Refuse wrong identity, checksum or pinned version, occupied mismatches, and read/write 403; no failed verification may mark or tag ready. Preserve active/expired lease fencing and one stored version across persistence failure/replay.
- [x] Run attachment suites (321/321) and capability/docs suites (110/110); confirm upload-start 1.6.2 and completion 1.5.1 remain compatible with shipped client minimums 1.6.1/1.5.0. Focused ESLint and diff checks pass.
- [ ] Deploy the server correction, preserve the installed Home job and verify sustained new confirmed payloads with independent downloaded-byte equality. The attributed production failure was HEAD verification 403; its empty/nonempty branch remains unconfirmed until acceptance. Do not grant ListBucket or treat 403 as absence.


### Mac streaming throughput — 2026-10-21

- [x] Verify first request fully checks outer/children; repeat requests skip only outer resource traversal while fresh child checks and outer signed identity/team/entitlements remain mandatory. Reject child tampering, outer metadata drift, changed resolved paths and failed initial verification. Explicit verify/status/service paths retain full checks.
- [x] Spool a large native page in 128-entry transactions; first transfer starts before a later chunk finishes. Reopen after partial persistence and resume the exact committed cursor without duplicate/lost observations. For 1024 ready entries, corrected-host transport takes one RPC instead of eight; old hosts retain 128-entry requests.
- [x] Encode real native SQLite change pages below 512 KiB including wrappers/separators/envelope, then parse both exported pages through the production renderer parser: 2000 contiguous entries, 507815/383295 encoded bytes.
- [x] Run full shared fileSync (501 plus structural contract test), Electron bridge tests (32), focused streaming tests (15), native batch test (1), Mac folder tests (42) and parent policy/context tests (8). A bounded unchanged-installed-bundle sample measured initial full verification at 1136 ms/9 subprocesses and subsequent scoped verification at 531 ms/8; this is not end-to-end throughput acceptance.
- [ ] Build/install the reviewed signed final head, preserve the same Home job and compare confirmed files/bytes over a fixed interval while indexing continues; independently download a newly uploaded file and compare bytes. Do not reset grants, receipts, settings or local data. Retain full signed-bundle verification before installation.


### Native sync operation amplification — 2026-10-21

- [x] Measure actual streaming preparation and execution, including an existing parent lookup, through production journal/executor/renderer source and Electron host/part upload: compatible fallback 40 RPC / 184 HTTP, updated Mac 13 RPC / 72 HTTP. Synthetic network/native boundaries do not prove installed speed.
- [x] Fresh composite contexts validate roots and conditions; generic/old-host paths remain. Verify exact binding public feature reuse and invalidation without reusing native/account authorization.
- [x] Preserve initial, native range/EOF pre/post-PUT, pre-complete and final-after-content source fences. Reject source drift at each retained fence and recover accepted commit reply loss by the original durable receipt without another upload.
- [x] After preparation reads, change configuration/root/account/scope/network or abort: no start/PUT. Change configuration after start/accepted PUT/content lookup: block the next part/completion/canonical commit. Preserve native inspect authorization and every mutation policy guard.
- [x] Assert closed native identity status/timing/attempt/cooldown diagnostics and unchanged bounded429 retry semantics. Fast successful identity checks stay quiet; no secrets, paths or identity fields are logged.
- [x] Run full shared fileSync (511 plus structural contract test), Electron host/part (48) and native folder/API (62) tests. Focused ESLint has zero errors; raw TypeScript has no owned-file diagnostics.
- [ ] Install the reviewed signed final source, verify actual running native file-access 1.12.0, preserve the same Home job, measure confirmed files/bytes over fixed intervals and independently download a newly uploaded file. Keep inadequate throughput open; never reset grants/receipts/local files for acceptance. Priority preparation of unplanned entries remains separate work.


### Priority-aware streaming preparation — 2026-10-21

- [x] Reproduce the original failure: with 129 retained ordinary operations and a
  later priority subtree, preparation selected ordinary input instead of its ancestor.
- [x] With exactly 128 pending operations, free one ordinary slot; prepare and
  execute priority ancestors outside the requested prefix before the prioritized
  file. Lose an accepted reply, reopen, and reconcile the same reserved operation ID.
- [x] Change priorities while the actual planner waits for capacity: the next
  ordinary-free slot produces the new priority effect. Missing/blocked priorities
  and older adapters must continue ordinary/FIFO work without deadlock.
- [x] Upgrade real v12 retained inputs, resume 128-row normalized-key backfill,
  preserve Unicode/NFC/casefold selection, and reject foreign scope/generation rows.
- [x] Hold legacy migration while the queue is full: ordinary effects continue.
  Grow the source watermark without moving the migration cutoff; completing relevant
  proof wakes priority selection. Cancellation retains the last committed cursor.
- [x] Restart with over 128 processed-ahead markers. Advance only through contiguous
  valid markers; changed/missing input or markers must refuse terminal completion.
  File A→B→A publishes three distinct revisions and retains final A bytes; fresh
  configuration, network and scope checks still deny mutation after preparation.
- [ ] In the signed installed app, retain the same Home job, receipts, exclusions
  and five saved priorities. Confirm their already indexed ancestor/path operations
  jump ahead of the ordinary backlog without a reset; independently export a newly
  uploaded priority file and compare bytes. Verify restart continuity. Index counts
  alone are insufficient; native live upload-speed telemetry remains incomplete.

## Completed native PUT payload telemetry — 2026-10-21

- [x] Host receipts measure the exact successful PUT body after final source/auth checks; existing changed-source, authority, cancellation and retry tests still pass. Mac upload 1.1.0 is additive; whole-file/background minima remain 1.2/1.3.
- [x] Negotiate only trusted Mac 1.1+ measurement; missing, malformed, zero, wrong-length and old/mobile-host measurements remain unknown without relaxing digest/identity checks.
- [x] Verify multipart samples count positive part lengths rather than cumulative offsets; server-ready adds zero, receipt replay adds nothing, and a lost reply retries original IDs without inventing unobserved bytes.
- [x] Unknown-to-known coverage excludes the first unmeasured interval and shows the shorter measured duration. Preserve logical entries, opposite-direction history and pause/restart behavior.
- [x] Run the OS-isolated editable tracker browser check on desktop/mobile: coverage text wraps, no overflow through full scroll; save/reload retains independent units/windows and nested Builder fields remain editable.
- [ ] Install the reviewed signed source and independently compare native acknowledged payload samples/rates and displayed coverage with actual accepted PUT payloads. Confirm updates occur at completed-part acknowledgment; continuous in-flight/wire speed is not claimed.

## Shared fresh native identity admission — 2026-10-21

- [x] Native focused suite: 73/73 pass, including the original completion-based 334 ms spacing (superseded by the conservative burst-budget checks below), same-credential FIFO, shared bounded Retry-After, isolated scopes and capacity bounds. No cached identity response or reduced authentication requirement.
- [x] Queue cancellation, credential rotation, timeout and stale/cancelled/failed wake timers cannot strand callers or discard a live cooldown. Every actual HTTP request reloads current credentials and preserves existing owner/origin/device checks.
- [ ] Installed acceptance: preserve the same Home run; compare fixed-interval confirmed payload/file deltas and safe identity status diagnostics. The prior bounded 10-minute window had eight logged identity HTTP 429 events, not a measured total request count. Do not claim throughput restored from scheduling tests alone.

## Visible upload priority readiness — 2026-10-21

- [x] Observe zero/partial/complete legacy validation, live producer growth with fixed cutoff, earliest NFC/casefold candidate, preference revision changes and explicitly unsupported adapters. Readonly diagnostics cannot move source cursors, prepare operations or replace reserved/confirmed IDs.
- [x] Close/reopen the retained journal with a reserved operation; the original ID survives while unmeasured candidate decisions stay explicitly unknown. A later pending revision at the same path cannot inherit the old candidate’s measured identity; incomplete proof-field pairs are rejected. Saved progress serialization retains the closed path-free observation.
- [x] Correct native fixture assertions for additive Mac upload 1.1.0 and exact successful-PUT payloadBytes; syntax-check without running a production/native fixture blindly.
- [x] OS-isolated Chromium desktop/mobile: inspect each readiness state, all individually editable labels, full scrolling/overflow, save/reload custom layout and paused/reopened saved observations. Existing custom progress layouts must stay intact.
- [ ] Installed acceptance on the existing Home run: read the trusted gate, saved count/revision, validation cursor/cutoff and candidate/blocker. Distinguish unsupported/missing preferences, proof lag, no eligible pending input and an active reserved operation before proposing another optimization. Do not infer complete backup or actual throughput from these diagnostics.


## Closed file-sync phase timing — 2026-10-21

- [x] Deterministic monotonic clocks measure repeated account calls, actual child RPC counts, nested reply validation, and ordinary admission independently of a held streaming waiter. Real upload-part fixture retains all source/auth checks and accepted payload receipt.
- [x] Success, failure and cancellation flush at most one timing row; malformed clocks and throwing/rejected/unfinished diagnostic sinks do not change request results. Native queued admission is distinct from HTTP duration and malformed timing disables diagnostics only.
- [x] Reject unknown actions/outcomes, non-own/getter fields, unsafe counts/durations and arbitrary metadata. Async logging retains 128-row capacity, 128 KiB rotation, closed redaction and best-effort IO failure handling.
- [x] Focused Electron host/upload/log suite: 55/55. Native API-client/admission: 33/33; existing Mac folder/source/authority/recovery suite: 42/42.
- [ ] Installed acceptance: capture one bounded natural sync window with closed rows only; report per-action phase distributions and native admission/HTTP observations. Treat missing/rotated/dropped records as partial, suppress no actual auth checks, and make no throughput restoration claim from unit timings.


## Conservative native identity burst budget — 2026-10-21

- [x] Initial 12 attempts have no forced post-response gap; the 13th waits for three-token/second refill. FIFO lanes and one in-flight scope remain intact.
- [x] At least 240 fake-clock attempts verify every rolling 60-second window contains at most 180; full/depleted floating-point boundary guards cannot admit an extra attempt. A delayed `willSend`→HTTP start cannot refill and spend a thirteenth burst token.
- [x] Unsent permits/cancelled waiters consume no budget; cancellation after `willSend` is conservatively charged. Public clients still share one coordinator and every admitted client performs fresh HTTP; revoked/rotated credentials and owner drift remain rejected.
- [x] Eligible scopes retain live rolling history, token debt and cooldown under capacity pressure. Truly idle scopes can be evicted; timer failure retains debt/cooldown and later refill/deadline recovery works. Existing malformed Retry-After tests pass.
- [x] Focused admission/API-client tests: 39/39. Full native package: 220 tests, two skipped, zero failures. Controlled old/new 26×100 ms schedule: 10.95 s→4.866668 s; the initial-burst regression fails against the old scheduler.
- [ ] Installed same-job acceptance: compare one bounded closed timing window and confirmed file/payload deltas. Document native-log suppression/partial coverage and deployment limit uncertainty; no live performance claim from the synthetic schedule.

- Small-file upload batches: verify bounded read-only observe resolves256 paths/shared parents in one snapshot, then initial empty-checksum receipt probe performs no provider work, original upload/operation identities survive partial success and lost responses, ready content avoids another PUT, each phase rechecks private owner/device/configuration/root authority, and weighted budgets plus owner admission remain bounded. Before release, exercise the isolated 256-file prepare/verify/commit pipeline and built-server capability manifest; unit fixtures alone do not prove provider throughput.

  The distributed bulk ledger proof is `node remix/scripts/test-file-sync-batch-budget.mjs`: it requires installed `mongod`/`mongosh`, reserves only unused loopback28163, verifies OS network isolation, creates a fresh disposable replica and cleans its own processes/data. It never reads application env files or real credentials.


## Bounded small-file upload batches — 2026-10-21

- [x] Shared canonical ASCII/Unicode digest vectors, closed immutable authority/configuration fields, duplicate operation/path/destination/inode rejection, exact 32 MiB/256-member bounds, and actual near-320 KiB descriptor prepare/verify/commit JSON below 512 KiB.
- [x] First eligible file confirms before indexing completes; real planner/journal/consumer/backend-service orchestration confirms 256 files with bounded metadata and 16 PUT workers. Controlled fixed-delay before/after request counts are recorded separately from real-provider throughput.
- [x] Original-ID relational claims survive partial/out-of-order receipts, restart, old-host fallback, legacy reservations, hardlink regrouping, A→B→A observations and v13 retained journals. Missing receipts never retire a dispatched canonical operation; failed members must recover individually before another batch.
- [x] Exact priority prefixes exclude similarly named siblings; preference changes preserve only already-reserved work. A new input between bulk probe and individual fallback cannot bypass batching. At 512 pending operations, eligible batches still form under producer refill; one ordinary slot is freed only when a proven unprepared priority needs it. Generic preparation remains 128.
- [x] Mixed confirmed replay, ready content, changed source and successful PUT outcomes confirm only genuine per-member receipts. Source failure cannot synthesize confirmation or seal the source/baseline. Native authority/cancellation failures prevent remaining canonical commit.
- [x] Isolated real native/host/HTTP and XPC fixtures, server selected-subset outcomes, V1/V2 configuration compatibility, and production Commander index-entry/source equivalence. Record synthetic provider/auth boundaries honestly.
- [x] Representative real nested-directory fixture: 128 files, eight path components, 32 siblings per ancestor, 128 verified, no source/deadline failures; 5,947 ms with one launch and unchanged fresh identity/source checks.
- [x] Actual signed-bundle smoke: both public manifests, registered batch route/docs, and same-origin unauthenticated401 under unchanged OS network isolation. Parent temp-root versus child TMPDIR/cwd/HOME checks retain0700 scratch; a credential-free synthetic DB URI meets configuration presence only and remains unreachable. Four runner regressions pass; no DB/account/credential fixture or isolation bypass.
- [ ] Install only after exact production rollout is READY. Preserve the same Home job and priorities; compare actual confirmed-file/payload deltas, observe bounded batch recovery without manual reset, and independently download/hash a newly committed priority file. Report practical throughput as incomplete until measured.

  After the sole canonical build, run `node remix/scripts/smoke-built-file-sync-batches.mjs --bundle /absolute/path/to/web/.output` (or `remix/.output` when built with `node_middleware`). It imports the supplied compiled `server/index.mjs` through Desktop's named `middleware(req,res)` adapter, verifies both manifests/docs/unauthenticated401 on isolated loopback28164, and cleans its listener/temp directory within60 seconds. It neither builds nor starts a dev server; unsupported runtime exports fail explicitly. Pure runner unit tests do not substitute for running this against the actual release bundle.

## Full-queue upload batch scheduling — 2026-10-21

- [x] Reproduce the previous capacity-only rejection with 512 eligible operations. Confirm and refill every slot over three 256-member batches, reopening both between batches and midway through an in-flight batch; original IDs and accepted receipts must survive without scalar starvation.
- [x] At the exact 512 boundary, a proven unprepared priority permits one ordinary operation, then holds the available slot at 511. Prepare and execute outside-prefix ancestors before its file. Exercise the same receipt-first/lost-response ancestry path at both 128 and 512 capacities without advancing the contiguous source watermark.
- [x] Missing priorities cannot hold a full eligible queue. Reserved/individual recovery IDs still win; a preference revision changed during selection cannot expand the old selection into a batch.
- [x] Optional Electron disk-only upload-batch counters are emitted only after final scope/account/envelope validation. Native-verified members are not canonical commits; earlier receipts and overlapping acknowledged/unknown payload counts remain distinct. Failed/cancelled/malformed rows carry no counters or private values.
- [ ] Preserve the installed Home job and measure actual batch member counts, confirmed-file/payload deltas and priority-file recovery after release. The source-proven starvation regression does not establish the previous live window's exact cause or prove useful throughput.


## Folder metadata batches — 2026-10-21

- [ ] Negotiate `api.file-sync-batches` 1.1.0 before the additive `folder-probe` / `folder-commit` phases; file-only 1.0 clients remain compatible. Check all six phases in the generated docs and actual built-server manifest smoke after the canonical build.
- [ ] Preserve original folder operation IDs and immutable writes. A member parent requires its canonical receipt ID to equal its original operation ID and its current exact owned private path to match. Moved, trashed, missing or wrong-ID parents must block descendants; explicit existing-parent references use their actual IDs.
- [ ] Run `node remix/scripts/test-file-sync-folder-batches.mjs` for real canonical Mongo transactions, quota/Timeline rollback after writes, unknown-commit receipt replay, dependency ordering and current parent checks. It requires installed `mongod` / `mongosh`, unused loopback 28168, and successful OS isolation preflight; it owns and removes a fresh disposable replica, reads no `.env` or real credentials, and makes no native/provider throughput claim.
- [ ] Keep root waves serial and at most eight members. Failure after canonical writes aborts the whole current wave while earlier waves survive. Verify request row/deadline/cancellation bounds, exact selected ordinal responses and explicit six-unit folder metadata admission with no S3 charge.

### Folder batch journal, recovery and whole pipeline — 2026-10-21

- [x] Shared parser cross-language ASCII/Unicode/V1/existing-parent vectors, normalized collisions, bounded metadata, exact ordered native subsets and immutable canonical parent IDs.
- [x] Actual 512-operation journal reserves 117 representative folders topologically, then releases 395 small files in bounded batches; restart preserves original reservations and contiguous source proof.
- [x] Parent A source failure, receipt-missing/never-dispatched dependent release, legitimate indexed B, unchanged child source with a new target intent, descendant cascade and restart. Unknown/dispatched children cannot be released or rekeyed; stale source requires a legitimate new observation.
- [x] Actual shared consumer survives restart after durable release and loss of the folder capability, using scalar fallback and fresh parent/source checks before canonical recovery.
- [x] Receipt replay precedes deleted-source IO; configuration drift, expired validation, stale parent IDs and source failures cannot fabricate canonical confirmations. Newly prepared folders cannot fall through the batch-probe race into scalar execution while the negotiated batch adapter is ready.
- [x] **Original numeric speed gate FAILED (46.102s→34.513s; repeat44.280s→32.750s, conservative38.374s). Parent explicitly superseded this local release threshold for a partial performance release; installed speed remains OPEN.** `node remix/scripts/test-file-sync-folder-batches.mjs --pipeline`: exact 84c3 shared baseline versus current real planner/journal/consumer and canonical Mongo folder/file CAS, Timeline and quota; same synthetic native/provider schedule, first file before full index, full elapsed and conservative native-time sensitivity. This is not installed speed evidence.
- [ ] After exact server feature rollout and verified signed installation, preserve the same Home job and measure canonical files/bytes plus closed batch counts over one bounded window; export one new version and independently compare bytes. Do not reset/regrant/retry repeatedly.


### Sync recovery observations — 2026-10-21

- [x] Existing upload-batch disk rows count only actual closed failure codes after final host validation; counts sum to failed members, bounded to256, and malformed/getter/proxy input cannot leak raw metadata. Legacy missing histograms mean unknown, never zero. Whole-request authority/cancellation refusals do not publish accepted-member counts.
- [x] Existing editable priority-readiness status renders negotiated folder gate and exact journal reservation kind/remaining count from the same read-only header projection. Old/malformed observations say UNKNOWN; no recovery inference from a reserved boolean. IDs, receipts, source watermarks and recovery order survive observation/reopen unchanged.
- [x] Focused Electron49/49 and progress/journal/formatter24/24 pass. Changed9 TypeScript files have zero semantic errors (not a full-repo zero-error claim); lint has zero errors. Old producer fails the new histogram regression. OS-isolated Chromium proof passes at1440/390px, scroll/overflow, existing status block editing, save/reload, paused and legacy-unknown states.
- [ ] After reviewed deployment/install, record ONE natural same-Home window. Timestamp-filter existing rotated logs and compare visible gate/recovery count; classify only newly returned failures. Historical89 codes remain unknown; missing rows/rotated intervals are not zero failures. Preserve all job IDs/settings; no manual Retry/reset/regrant.

### Sync resource limits and immediate durable Pause — 2026-10-21

- [ ] On desktop and mobile, keep a sync active while the saved-job read is delayed or fails. Both connection and automatic-sync Pause controls must remain usable. One click immediately aborts transfer/index/rate/CPU waits, shows Pausing, disables duplicate Pause and Resume, and preserves counters and original operation/receipt identities while disk persistence settles.
- [ ] Hold pause persistence, emit a discovery/completion/retry event, then release it. No automatic restart may occur. Reload/reopen: the same admitted cycle remains paused. Explicit Resume restarts only that connection. Simulated disk failure still stops current work and blocks automatic restart in this process, with an accurate persistence error.
- [ ] Emit a large progress burst while editing a connection or automatic-sync interval. Draft values, focus and selections remain stable; routine progress does not reread the job journal or resolve saved settings documents. Latest progress stays readable and final/error/review/Pause states appear immediately.
- [ ] Individually select/edit/save/reload each nested resource-control label, input, unit selector and action through Builder. Check upload/download units (decimal Kbps/Mbps/Gbps), blank unlimited values, transfer/index worker concurrency and whole CPU percent. Verify desktop/mobile top-to-bottom layout and opened controls without overflow.
- [ ] Save resource policy only after negotiating `api.things` 1.39.0 and `api.file-sync-batches` 1.2.0 plus native `fileResourceLimitsVersion` 1.0.0. Confirm settings/readback/exact approval preserve configuration3. Old1/2 canonical fixtures remain unchanged; unsupported clients refuse3. Prove actual aggregate directional rates, worker/transfer ceilings and sync-scoped CPU feedback on the intended installed app; fixtures alone are insufficient.
- Runtime/journal regression command: from `remix/`, `node --import tsx --test app/fileSync/syncTaskRuntime.test.ts app/fileSync/nativeSyncVisibility.test.ts app/fileSync/syncJobJournal.test.ts app/fileSync/syncProgressCache.test.ts app/fileSync/coalescedSyncRefresh.test.ts`.
- Isolated UI regression: `node remix/scripts/test-sync-pause-ui.mjs [evidence-directory]`. The harness uses synthetic account/data and native grants, fresh browser/profile and an OS loopback-only network boundary; no real files/accounts/backups. Screenshots/results describe fixture acceptance only.

- [x] 2026-10-21 isolated fixture acceptance: `test-sync-pause-ui.mjs` passed at1440×1000 and390×844 with both Pause controls enabled during held journal reads, immediate abort/stopping, durable pause after reload, stable focused priority draft under1000 progress updates, invalid CPU101 blocking Save until25, config3 upload2.5Kbps=312.5bytes/s, independently edited/saved Builder labels/unit option and resource-status CPU/concurrency fields. Current12% CPU /2 transfers /3 index workers /312.5bytes/s cap rendered; paused observations explicitly said saved, not current. No horizontal overflow or page errors; screenshots/results in the chosen evidence directory. This is isolated fixture evidence, not installed native governor acceptance.

## Device sync browsing and collapsed settings — 2026-10-22

- [ ] In grid, list and columns, single-click selects a device; double-click or Enter/Space opens its saved cloud folders. Touch opens directly. The context menu offers synced files, full settings and quick settings.
- [ ] Compare saved roots with private file-sync configuration records for the active owner/device. Opening an offline device must not start a transfer or grant filesystem access; cloud-folder descendants use ordinary Things permissions.
- [ ] Fresh drawer and settings page start with every section collapsed. Verify the drawer Close and expand-to-page buttons have separate 44px targets and both work. Open File sync & backup, live filesystem and long sections on desktop/mobile, scroll top to bottom, and check focus, overflow and reduced motion. Legacy version-1 expansion flags reset once while width survives; explicit version-2 choices remain respected.
- [ ] Edit the overview heading, a navigation link and a repeated folder field separately in Builder; save/reload and verify live bindings still work. Verify empty/error/account-change states without exposing the old account’s folders.
- [ ] Preserve a removed home source and durable paused state throughout navigation, deployment and app reload.

### Device sync library containment and saved locations

- Open Things root: setup, sync controls, file-sync preferences and relational
  child data must not appear as root items. Open a device's sync page; verify
  configuration, progress, Activity manager and saved cloud-folder links.
- Compare root, nested folder and search for the same canonical file; its stored
  folder hierarchy must be preserved. Legacy durable standalone files remain
  available in Unfiled files and search, while storage blobs stay out of the
  ordinary root; pending/expiring upload drafts do not become library content.
- Open a canonical file and its storage attachment: verify each breadcrumb
  against stored folder IDs, click the containing folder, save/reload a nested
  breadcrumb block edit. An unbound attachment must say no recorded folder
  location; missing/private/cyclic ancestry must never invent a partial path.
- Inspect full page desktop/mobile scroll, open the sync settings, progress and
  Builder controls, and check wrapping, focus, overflow and nested selection.

- Sync upload provenance: fail publication after verified bytes, reload the
  original run and retry. Verify the private original source/root and intended
  destination survive before upload authority; reject changed origin, account
  or initial publication destination. A queued pre-contract exact retry may
  explicitly stamp its saved path; never infer one from a filename. Verify
  standalone uploads are unchanged and shared/app/PAT/list reads omit provenance.

### Device activity controls and quiet refresh

- In Activity manager (`/things?activity=1`), disable a recurring view refresh
  and an event listener. Verify the underlying callbacks stop, other owners
  remain active, and the choice survives reload and a second window. Re-enable
  and verify only still-mounted owners resume. Hidden windows release view
  timers; essential cleanup guards remain enabled.
- Change an activity preference with unavailable storage: show an error and keep
  the existing live state. Native stop failures retain the disabled intent and
  expose the observed running state with a retry; failed preference writes must
  not stop the service or silently change its in-memory preference.
- In an isolated desktop environment, disable the Thingtime Node service, verify
  actual launchd/process termination and no login restart, then re-enable its
  existing registration. Preserve pairing, grants, jobs and journals. Never use
  a real active user's service for destructive test setup.
- Compare Electron CPU/RSS with the native adapter measurement; unavailable
  values stay unknown. Separate native Node/child and external runtime metrics
  are not attributed to Electron. Child tasks currently share a service control.
- Background status refresh retains its last state without a blinking checking
  label. Paused/completed transfer charts stop their clock; equivalent progress
  descriptors must not reopen the journal on every byte update.
- Edit Activity manager heading, controls and repeated fields independently;
  save/reload. Scroll desktop/mobile fully and open coverage/Builder controls.
  Isolated fixture evidence is distinct from installed/deployed acceptance.

- Referenced-by parent paths: no scan on mount; explicitly scan a file referenced
  from two distinct files/folders, a typed post collection and authored webpage
  media. Verify separate clickable breadcrumbs, ACL-denied sources omitted,
  cycles terminate, stale references disappear and parentId lineage works.
  Continue beyond a 500-record batch and a 20-path / 200-read traversal page;
  cancel and resume from the retained cursor. Other-account reverse references
  must remain an explicit coverage limitation. Save/reload a nested path-link
  Builder edit, including a layout containing legacy JSON transient inputs.
- Unfiled files: verify only one page loads on mount; each Load more makes one
  further request, displays existing results during load/error, rejects repeated
  cursors and cancels pending reads on account change/unmount.

- Device sync correction: a fresh dedicated sync page keeps Manage sync connections collapsed; the Thing page exposes Parent paths with raw Thing data switched off. Explicit scanning remains required.
# Prebuilt-only Vercel deployments (2026-10-23)

- Run `node --test scripts/vercel-root-flow.test.mjs`: all source-build ignore
  decisions skip, remote source compilation refuses, and symlinks survive
  staging without replacing a known-good artifact after a failed build.
- Run the protected controller's `deploy-vercel-prebuilt.test.mjs` and the
  existing preview/extractor self-tests. Check production-source restrictions,
  custom-environment matching, fork/stale-event rejection, exact deployment
  identity, and absence of credentials in the GitHub build job.
- Deploy a preview, the stable custom develop environment and production from
  Actions. Verify each exact source SHA and target in Vercel, the GitHub runner
  build log, prebuilt upload metadata, root/index/assets/API and the relevant
  stable domains. Inspect the source-build controls and confirm no native Git
  link or source deploy hook remains. A repeated unchanged request must skip
  compilation. Keep production runtime charges distinct from build charges.

### Noninteractive Mac adapter transfer regression — 2026-10-29

- Run the three-test command in `docs/installed-sync-acceptance.md#noninteractive-native-regression-lane` without opening the installed app or approving a pairing popup. Require independent SHA-256 equality for native reads and published writes, staging offset preserved across adapter restart, one injected test approval, idempotent publication, exact saved-approval fences and explicit backup cancellation/restart.
- Keep synthetic cloud-byte fixture evidence separate from `test:files:mac-paged` real HTTP transfers and signed installed pairing/permission/window-close acceptance. Never add a shipped autoapproval switch or modify the user's pairing store to make this lane pass.

## Editable Mapbox maps and route planning

- [ ] Zoom out until an unscaled marker anchor overlaps a neighbouring marker.
  Click or tap the visible underlying button through the foreground marker's
  empty area. Verify both markers' own controls and context menus still work,
  and that empty overlap leaves the map surface available to pan.

- [ ] On an authored marker with modifier selection enabled, exercise
  Cmd-primary, Ctrl-primary, macOS Ctrl-primary context and click pairing,
  ordinary pointer activation, secondary menu, and a keyboard/touch selection
  button. Verify one toggle per gesture, changing groups, preserved selections
  during source refresh, and reset after real navigation or a database switch.
  Drain two cursor pages of keyed metadata, verify each marker gets only its
  own rows, then fail the second page and confirm the projection is unavailable.
  Run a selection larger than one Action chunk and check exact ordered inputs,
  one pending indicator, a partial-failure receipt and preservation of any
  selection made while the bulk Action was running.

- [ ] Keep ten collapsed rich fields deferred with zero SDK roots; submit a late
  untouched default without opening, refuse a required empty value, and verify
  open/type/collapse/source-refresh retains the same dirty editor. Cover both
  the page and Builder iframe at desktop/mobile, including an immediate Save.
  Dismiss the asserted validation toast through its ordinary Close control before
  tapping the next nearby action; use owner/parent-document hit testing if a
  native touch never reaches target capture.
- [ ] Compose `tt-menu` target/content/ordinary trigger children and a named
  `tt-rich-text` field inside a normal form. Type/format and immediately Save;
  compare JSON and plainTextName with exact API readback. A menu hiding during
  submission must retain its DOM and submit once. Cover no-editor menu forms,
  native-input snapshot timing, failed editor saves, identity/unmount, disabled
  fields, same-account source refresh before asynchronous editor delivery, literal
  legacy `<...>`, empty documents and unsafe rich links. Repeat in the actual
  Builder iframe/owner document with selection, toolbar, Escape and focus checks.
- [ ] Open a selected marker menu, reconcile the same source/point scope, then
  activate a delayed command. Preserve the same native popup and keyboard focus,
  discover newly conditional triggers/items, and retain distinct member IDs.
  Disable, replace the actual content slot or remove its owner: close the old
  popup. Repeat desktop/mobile and Builder iframe; Action capture stopping
  propagation must still dismiss after native form/input snapshot capture. Native
  required-field refusal and rich-adapter refusal must keep the popup visible;
  preserve native validation focus, repair the fields and verify one exact save.
- [ ] Verify right-click and ContextMenu/Shift+F10 never fire the primary marker
  action; ordinary touch trigger opens the same menu. Authored grid display must
  not expose closed popovers. Test viewport corners, desktop/mobile bottom scroll,
  menu forms, native fields, Editor.js typing/toolbars, dismissal and focus restore.
- [ ] Change markerScale and actual SDK zoom: all default/authored/grouped visuals
  update while SDK transforms, marker/portal identity and data requests remain
  stable. Check inherited inline rich-text color, accessible touch targets and
  unscaled top-layer popovers. Explicit grouping keys share one visual anchor;
  unrelated colocated points stay independent. Retain multiple original members'
  actions, selected state, route geometry and full-itinerary ordinals (including
  unresolved middle stops and nonconsecutive/fractional rank values).

- [ ] Batch complete-address lookups with stored coordinates, precise matches,
  ambiguous results and absent quality metadata. Preserve every input ID/order,
  do not silently choose an ambiguous pin, and keep temporary coordinates out of
  saved Things and persistent browser caches. Compare visible map coverage to
  independent favourite/stop readback. Invalid queries must fail before Vault
  access; changed permanent selections, incomplete batches and cancellation in
  the final chunk must refuse success. Run `test:maps` and built HTTP coverage.
- [ ] Publish successive valid map pages while later pages are pending. On a
  permission refusal clear protected results; on an ordinary network failure
  retain useful same-account points with one inline retry. A pin selection must
  reveal its actual list row, including another page, without resetting the map.

- Select a favourite and a stop from the map, including an item outside the first list page. The exact detail panel opens without changing the URL or rebuilding the map. Test pointer and keyboard activation, focus retention, switching tabs, searching while a background refresh runs, errors/retry and identity changes. In local query mode, searches and saved actions update visible data without page navigation.
- Delay address-search A, type B, then complete A last. Retire A's suggestions on typing and show only B; page-local tabs still work during an unrelated Action. Manual next-order defaults stay pinned after a failed save, with an explicit retry for a failed summary and a fresh default after successful form reset.
- Create and edit favourite/stop marker icons, title/custom/both/hidden labels, and optional icon lists; upload a photo, choose Use file, save and reload. Compare the circular marker image and saved attachment ID with exact readback. Verify replacement, removal, inherited stop styling, missing/revoked media, long labels and desktop/mobile overflow. Edit the upload and nested fields separately in Builder, save and reload.
- Switch to a Character: photo URLs and map configuration must use that selected identity, and a record pointing at an owner-only attachment must not display it. Returning to the owner resets the map and protected form state before new data appears.
- Add a first stop (order 1), then add after existing and archived stops spanning multiple pages. A missing order uses the greatest active numeric rank plus one, never a partial-page count. Verify explicit order, empty/negative/nonfinite data, failed later pages, malformed/repeated cursors, cancellation, and owner/PAT isolation of numeric summaries. Summary reads do not reserve ranks atomically across simultaneous clients.

- Load favourite and route sources with multiple cursor pages. Compare every
  valid favourite and route stop with Action readback, including records after
  the first page. Favourite pins remain visible when selecting a route; the
  selected route's stop order uses numbered pins and controls map fitting.
  Toggle favourites through both boolean and query-string false, click pins,
  focus a place, pan the map and switch selection without recreating the SDK
  or resetting the camera on a highlight-only change. Refused/repeated-cursor
  pages stop cleanly; account/Character changes cannot publish late data.
  Optimize route A, then select route B: A's geometry and optimization order
  must disappear immediately. Selection alone makes no Navigation request.
  Resize the map-first layout and open drawers on desktop and narrow mobile;
  the canvas, attribution and controls must stay within the available bounds.
- On the deployed origin, open a saved map after a successful public-token
  `browser-config` response. Confirm the Mapbox JS and CSS load from same-origin
  Vite assets, the style/tiles load from approved Mapbox service hosts, the
  browser reports no CSP violations, and the map visibly renders with
  attribution. A CSP-blocked SDK must show an error, not a claimed map success.
- Open and close the Thingtime drawer while the map is visible, then resize the
  viewport at desktop and mobile widths. The Mapbox canvas and tiles must fill
  the changed map container, without a blank strip or horizontal overflow.
- Negotiate api.maps on the exact origin; unsigned/scoped callers and foreign
  Vault references cannot read a token or make provider requests. A secret sk
  token cannot become browser configuration. Invalid provider replies and
  failures never expose tokens, upstream bodies or request URLs.
- Type an address, choose one explicit suggestion, then save using permanent
  geocoding with the exact selected ID. A changed match must refuse saving;
  temporary search results must not survive reload in Things or localStorage.
- Optimize two or more known points; compare displayed order, line, distance
  and duration with the provider response. Non-roundtrip keeps endpoints fixed.
  Mapbox v1 exceeds its provider limit at 13 stops and must explain that limit.
- Open the saved page at desktop/mobile widths, scroll fully, open all controls,
  and individually edit nested labels, inputs, buttons, row fields and map props.
  After expanding source-backed Components into editable blocks and saving,
  reload the live page and verify existing Favorites, Contacts, Groups and
  Routes still populate from their saved Actions. Builder editing must leave
  those Actions inert, without presenting an empty live catalogue as success.
  In an expanded repeated row, activate a saved Action button by pointer and
  Enter, then submit a row form with an edited named field by click and input
  Enter. Select an item with a `$ui` row picker and verify the selected value
  appears in a sibling field without running a saved Action. Each gesture must
  run exactly once with that row's ID and revision and persist the intended
  change. A nested saved Component must also run once, while Builder edit
  clicks must run nothing.
  Switch query-selected views and reload each URL: page-level condition blocks
  must receive the current query, and inactive views must leave no empty gap.
  Save/reload user data. Provider navigation results remain transient. Verify
  account switches and unmount remove the map and its old token; attribution
  stays visible. A fixture or passing build is not a live provider result.

### MongoDB connection inventory

- Build the client and Nitro node server, then run
  `MONGODB_CONNECTIONS_EVIDENCE_DIR=<private-output-directory> node remix/scripts/mongodb-connections-acceptance.mjs`.
  `PLAYWRIGHT_MODULE`, `CHROMIUM_EXECUTABLE` and `THINGTIME_TEST_MONGOD` may select
  installed test tools. Ports 19431–19435 must be free. The runner owns a fresh
  replica, synthetic accounts, two API runtimes and an isolated browser profile.
  It loads no production configuration; all product data goes through the API.
- Verify both manifest generators and the built endpoint advertise 1.1.0.
  Run `test:schemas` as well: the protected snapshot kind must remain in the
  built-in projection table with a required JSON source and generic writes denied.
  Anonymous, ordinary-account and mismatched actor/origin reads must fail with
  private/no-store responses. Generic Things routes must refuse telemetry reads,
  forgeries and reserved IDs. Check home/custom isolation and credential redaction.
- Compare real runtime source IDs, deployment labels, pools and observations
  with the rendered cards. Handshakes are pending until ready; pool closure and
  failed connection cleanup must not double count. Refresh, pagination and
  filters must preserve correct loaded-source totals. Stale observations must
  never be presented as a complete live database inventory; unavailable
  aggregate counters stay unknown.
- Group only identical deployment IDs; missing IDs must remain separate. Check
  a deployment with multiple runtimes and clients, partial pagination, and stale,
  closed and failed sources. Headline counts must include only ready current/recent
  observations. Verify open = in-use + idle and the modeled upper end = open +
  pending handshakes + monitoring allowance. Cover auto/stream, poll, load-balanced
  and unknown/legacy evidence; no model may masquerade as a measured Atlas total.
  Explain all-server versus selected-node scope and capacity versus current use.
  Open Coverage and measurement details: its headline explanation must exclude
  stale/closed/failed historical sources while separately retaining the raw
  loaded-snapshot summary scope; custom coverage text and saved layouts survive.
- Generate real requests through multiple registered feature domains and compare
  the API evidence with human-readable feature labels. Count once per request per
  shared client, including concurrent requests, and show lifetime scope/last-use
  times. Never attribute an exclusive socket count to a feature or retain request
  identities, paths, command bodies or custom hosts. Preserve custom saved layouts;
  upgrade only normalized exact defaults and reopen disclosures after reload.
- At desktop and 390px, scroll every affected page top to bottom, open source
  details, exercise freshness/search, empty and error states, and verify keyboard
  focus and no overflow. Edit a nested text, control and repeated-card field
  independently in Builder, save, compare the private Thing and reload both Admin
  and Settings placements. Switch accounts/origins during a delayed read and
  ensure no earlier protected data paints.
- On mobile, every Refresh hit target must remain unobscured. The duplicate
  floating Lopu launcher hides only while the inventory workspace is visible;
  the navigation opener remains keyboard accessible, and collapsing Settings
  restores the launcher.
- Production acceptance is separate: verify the exact deployed source, selected
  gateway capability, authenticated live cards and actual aggregate availability.
  Atlas email percentages, Vercel deployment counts and local fixtures do not
  establish a current cluster-wide socket count or historical incident cause.

### Preview retention and PR liveliness

- For retained native development, prepare a named workspace and verify its
  development name/bundle identity, executable path, private ports, managed
  database and synthetic account independently from the stable installed app.
  Save/read back/reload a real retention change, quit/relaunch the named app and
  confirm both session and policy survive. A second launcher or preparation must
  refuse while its app or detached child group remains active. Failed replacement
  must preserve the last working snapshot. Retained dependencies must resolve
  within the snapshot rather than the source worktree; stop only the verified
  workspace group and preserve its app/data for ongoing testing. Never refresh
  another app's Keychain permissions to make the development namespace work.

- Use Edit layout → Builder inspector to select a nested label and a separate
  input/control, change the label and a control attribute independently, and save
  the layout. Compare its exact private webpage Thing through the API, reload both
  placements, and confirm both edits and the live policy path still work at 1440
  and 390 pixels. Exercise the opened inspector and page scrolling for overflow.
  In development StrictMode, opening/closing the inspector must not leave layout
  readiness permanently aborted or Save layout disabled after an edit. For a
  desktop UI whose selected API origin differs, verify private layout requests
  use the supported same-origin session proxy and refuse stale actor/plane/origin.
  In the actual native bundled UI, select a different API origin and verify
  capability discovery reaches that selected public origin without account
  cookies or redirects, then exercise policy and private layout save/readback/
  reload. A bundled local manifest must never satisfy a remote-origin check.
  Cancel discovery and immediately remount before the old rejection settles;
  the new request must succeed and its cache survive the late old failure.
  Check actual elementFromPoint targets at inspector title/type/placeholder inputs
  (including near their right edge) while floating launchers would overlap. The
  shared overlay contract suppresses launcher buttons only while the inspector
  exists; closing it must restore them without changing settings or panel state.
  JSON/source editing alone or a single outer selection is insufficient. Do the
  same on the intended production account after sign-in; local fixtures cannot
  establish production saved-layout acceptance.

- In an isolated API/database with a synthetic admin, open `/admin/preview-retention`
  at desktop and mobile widths. Scroll top to bottom, expand/collapse both
  sections, exercise all switches and conditional numeric fields. Check keyboard
  labels, focus, wrapping and absence of horizontal overflow. The same controls
  appear in Settings → Admin.
- Save cleanup paused, a nonzero orphan grace, superseded pruning/grace and an
  optional inactivity duration. Independently GET the admin endpoint, reload the
  page and confirm the exact saved revision/policy. Disable inactivity again and
  confirm null persists. A stale revision must return 409 and preserve the newer
  values; anonymous and ordinary accounts must be refused.
- Verify admin retention 1.0.1 and controller retention 1.0.0 in both manifest
  generators and the built/runtime manifest. The route/manifest test must assert
  each independent feature version when only one contract receives a PATCH.
  A stored policy this server cannot
  validate must GET as 503 unavailable; malformed submitted policy stays 400. Signed
  controller reads require the exact repository/ref and a fresh timestamp,
  return only the policy and no revision/audit data. Wrong signatures, stale
  requests and DB failure must refuse cleanup. Check both manifest generators.
- Run `node remix/scripts/workflow-caller-contract.mjs` after changing preview
  dispatch inputs. Confirm selected retirement IDs default to empty, dry-run
  remains boolean/false, and the listener only forwards to `github-actions`.
  After controller rollout, dry-run a reviewed exact-ID batch with PR 0 and
  inspect the private policy/decision artifact before any deletion. Ordinary
  scheduled/PR events must preserve existing behavior. Confirm the obsolete
  standalone product promotion workflow stays absent while the protected Lopu
  manager retains its promotion component.
- Retained-preview maintenance: run the caller contract and protected controller
  maintenance tests. Require all three optional inputs empty for ordinary events;
  reject partial inputs, unmerged artifact provenance, changed manifest/patch,
  stale PR head/ref, replaced incumbent and a mismatched reconstructed tree.
  Reconstruct the frozen patch with an isolated Git index and compare its tree
  independently. Before alias mutation, verify the immutable candidate's shell,
  origin-scoped manifest, root data and signed relay. Verify maintenance metadata
  distinguishes the authorization head from retained source/tree, scheduled
  reconcile preserves the accepted incumbent, and a healthy ordinary replacement
  still passes atomic promotion. Finally exercise protected browser bootstrap
  at desktop/mobile widths; passing transport alone is insufficient.
- Protected controller tests cover no-open-PR grace, opt-in superseded cleanup,
  active current-head protection, opt-in inactive open-PR expiry, failed policy
  reads and stable/production/gateway/alias protection. Real Vercel deletion is
  separate provider acceptance and must never run from this disposable fixture.
- Deployment order: product gateway API first, signed read and admin save/readback
  second, protected controller consumer last. A UI preview using the older
  gateway cannot establish the new backend's acceptance.

### Builder provenance and shared media

Create a public saved Webpage referencing a saved Component with a managed
image. Confirm both returned content kinds include `builder-thing`, then open
its `/p/<id>` page anonymously: the image must load through
`attachments/content?id=<id>&sharedRoot=<page-id>` for both original and
`width=640` reads. Repeat with the Component as sharedRoot. Private roots,
marker-only/control/unknown kinds and target-attached roots must remain refused;
removing provenance or widening ACLs is not a workaround.


### Passkey registration exclusion recovery (2026-11-02)

- [ ] In the signed provider, a matching site's excluded saved credential shows
  the specific already-saved explanation, no Retry and **Return to website**.
  Expand Registration request details: requested RP, hash/handle byte lengths,
  ES256, catalog/site/exclusion counts must match independent request evidence;
  no IDs, handles, keys or session/account values appear. Cancel/new request clears
  details. Test long RP and large counts in a narrow window with the return control reachable.
- [ ] Return sends `matchedExcludedCredential` natively / `InvalidStateError` in
  the browser to the original request; no automatic native fallback, new save or
  password re-verification loop occurs. Browser non-exclusion network errors
  retain retry, and a delayed old failure cannot terminate a new request.
- [ ] Keep existing passkeys working. An absent/nonmatching exclusion does not
  invent account-wide uniqueness; a foreign RP with the same bytes does not block.
  Verify independent vault record IDs/readback separately from any site's support
  for multiple discoverable credentials in one authenticator.
- Run `swift test --package-path apple/Passwords`, focused browser passkey/ceremony
  tests, and `pnpm --dir remix run test:passwords:record-storage` (owned disposable
  replica, real API handlers). No existing Mongo or personal profile may be reused.
- Compile/render the real native view with
  `bash apple/PasswordProvider/tests/render-preview.sh --excluded --details --long-site --large-counts --width 300 --height 380`.
  This is a synthetic view, not a credential operation. On macOS the harness
  captures the laid-out NSHostingView; inspect the actual owned preview window
  from top to bottom too. ImageRenderer alone omits NSScrollView contents.

### Password manager tree branding (2026-11-02)

- [ ] Verify the official decorative tree beside the accessible Thingtime heading in extension workspace tabs, browser approval/idle/sign-in/terminal states, vault/import/export, generator, icon picker, passkey guide, native connection, settings and native host/provider. Inspect desktop and 375px layouts, long labels, expanded details and bottom controls.
- [ ] Existing saved default layouts gain branding without replacing edited headings, styles, IDs or custom content. Deleting the migrated mark stays deleted; authored layouts without the known heading remain unchanged. Legacy provider retry/fallback controls obey terminal conditions without restoring deleted controls.
- Run extension unit tests (including real ZIP icon inventory) and `test:passwords`; metadata tests validate host/extension ICNS and PNG packaging. Inspect native bundle icons independently of website-controlled account/passkey icons.
- The isolated `browser-extension/test/workspace-browser.mjs --provider-ui-origin=<fixture-origin>` path uses `remix/scripts/password-provider.browser.html`: the actual provider component, content bridge, background routing, ceremony and transient actions run against explicitly synthetic in-memory API responses. Verify excluded create hides approval/refresh/fallback and clears password input, then explicit Return delivers bound InvalidStateError and focuses the original requester. This proves that action path, not real vault/site/OS acceptance. `password-branding.browser.html` is a separate renderer-only document gallery.

### Password confirmation preferences and device trust — 2026-11-03

- Run `pnpm --dir remix run test:passwords` and `test:passkeys`; run
  `pnpm --dir remix run test:passwords:verification` explicitly. The latter starts
  its own disposable replica, uses real registration/login/password handlers,
  synthetic credentials, and cleans up its database/processes. Verify Never
  across logout/new login, off→on invalidation, entry Always over global Never,
  exact selected item/origin/purpose, device Forget, and account-passkey final
  registration versus a lock during the ceremony. Unit tests additionally pause
  cross-session Forget, final reads/expiry and pre-insert revocation.
- `test:passwords:verification-ui` adds the actual manager/provider components in
  a separate Chrome process against that disposable API. Set
  `THINGTIME_TEST_PLAYWRIGHT_MODULE=<installed-playwright>/index.mjs` and, when
  reusing binaries, `PLAYWRIGHT_BROWSERS_PATH=<browser-binary-cache>`. It reserves
  loopback 18090 only while running and closes its browser/server afterward.
  Verify desktop/narrow, long and missing legacy username subtitles, complete
  scrolling, saved preference reload, explicit Never enrollment, then a new
  approval without another account password. This is isolated API/UI evidence,
  not Google, production or signed OS-provider acceptance.
- Click an entry title at 375px and check the exact entry opens in view. Open
  again by keyboard at desktop width and check Close restores the card's focus.
  Verify a legacy import with a hidden form field and an explicit login email
  shows the email in the preview and catalog. Confirm protected fill agrees,
  alternate origins still fail, and notes and descriptions are never projected.
  Use an entry saved for `https://aws.amazon.com` on
  `https://signin.aws.amazon.com`: the catalog should suggest it and protected
  fill should use the same approved origin. Confirm the same explicit pair for
  the AWS console and portal, and reject alternate ports, unrelated AWS hosts,
  Amazon retail and lookalike domains.
- Stall a provider catalog request, cancel its exact ID, then select a saved
  login. A wrong ID cannot cancel; the old result cannot complete the newer
  selection. Loading a selected login stops scanning after its entry is found.
- In Builder, edit the global checkbox/label/dropdown independently and the saved
  card's title/username/type/icon independently. Save/reload the layout; authored
  text/styles/deleted controls must survive migrations. Inspect per-entry Use
  global/Always and Security's shared control. No password/proof may enter saved
  blocks, Action history, local settings cache or screenshots.
- In the final signed native app, inspect the actual OS picker tree icon and
  localized Thingtime name. Valid .icns/asset-catalog structure alone does not
  prove picker rendering. Preserve the physical host filename and raw/localized
  bundle-name contract. At small provider heights, scroll the full excluded
  message and collapsed/expanded Registration request details while Return stays
  reachable. OS user verification must still run when reuse is off, unsupported
  or unavailable.

- Password card account identification contrast: check username/email, missing-value
  fallback and type subtitles at desktop and 375px widths in light/dark themes.
  Measure computed foreground against the card background (normal text >=4.5:1),
  including an existing saved default layout after reload. Long usernames must wrap
  without overflow. Confirm each subtitle stays separately editable; exact old
  default muted colors upgrade, while authored colors/text/styles and deleted
  subtitle blocks survive save/reload. Extension account subtitles must also meet
  AA on their actual light/dark card backgrounds.


### Social OAuth vault and owner isolation

- Named connections: create two profiles to the same Google account with
  different operations and two named profiles with the same operation. Verify
  distinct IDs and exact-provider response, no feed admission, replay refusal,
  partial consent rejection, wrong-subject reconnect refusal, cross-owner
  denial, selected-grant refresh and local sibling-independent removal.
  Verify separate provider-scope and allowed-operation selection and deny a
  scope borrowed from another provider card. Exercise declined Meta permissions
  and an in-flight provider result released after its scope is reduced. Confirm
  that refreshing to a different authorization snapshot and back never restores
  an old operation result, and reconnect clears a visible result.
  Verify named and canonical private IDs have no generic Things read path.
  Verify the name and access blocks can be selected separately in Builder.
  Keep provider consent and installed native acceptance separate.

- Reconnect a named grant without retyping its prefilled name. Verify the same
  grant ID, provider, account, scopes and allowed operations are retained. A new
  grant starts unnamed with identity-only defaults. Submit a blank name or no
  allowed operations and verify actionable inline feedback with no OAuth request,
  preserving typed input and customized Builder labels at desktop/phone widths.

- Run `test:connections:oauth-tab` in isolated Chromium on desktop and phone
  viewports. The fixture renders the real Connections page with synthetic
  transport. Verify the original URL and page remain in place, the provider has
  no opener, a blocked tab starts no OAuth request, and decline or completion
  lets the original page retry or reload its authorized saved connections.
  Close the provider tab without consenting and use **Stop waiting** to retry.
  An unacknowledged callback tab remains available as a normal Connections
  page. Switch accounts while the previous owner's Connections read is held,
  then deliver the late response and sign out. Confirm no previous-owner
  accounts or filters remain and a same-owner reload keeps its cached paint.
  Edit the pending status and Stop waiting blocks separately in Builder,
  save and reload, then exercise the customized control. Keep real provider
  consent and native browser handoff acceptance separate from this fixture.
  With a mocked desktop bridge, hold or omit the selected API origin and
  verify no Connections API reads or sign-in control appear. Switch origins
  and confirm the old provider readiness and saved accounts do not carry over.

- Run `pnpm --dir remix run test:connections`, `test:connections:oauth` and `test:api-capabilities`.
  `test:connections:oauth` boots its own disposable replica with clean environment,
  real registration/admin-vault/connection Request handlers and only a synthetic
  external Google transport. It proves real transactions and wrong-origin feed
  refusal; it does not prove built-server routing or live Google consent.
  After the canonical build, run `test:connections:built` to fetch both compiled
  Vercel manifest handlers and verify JSON, origin and all seven 2.0.0 contracts.
  Configuration tests cover missing/malformed/duplicate secrets, exact environment
  and origin, callback changes and compatible secret rotation. Account tests
  cover two Google identities, separate Thingtime owners, encrypted envelopes,
  legacy-link ID preservation, reconnect/refresh races and disconnect.
- On the intended deployed origin, connect the Google identity and Facebook
  account cards using eligible test users. Check actual callback completion,
  independent provider identity against the saved connection, reload, a second
  identity, reconnect and removal. Confirm only minimal identity scopes are
  requested; service/feed grants are separate. Check desktop/mobile catalog and
  account states through the existing UI. Keep unconfigured and inaccessible
  provider outcomes distinct from provider consent success.
- Verify preview/local origin does not reuse production configuration or grants.
  Never reuse real-account credentials in isolated fixture browsers. Passing the
  synthetic tests does not establish real Google/Meta or installed-app acceptance.

- Connections provider marks: at desktop and narrow mobile widths, scroll the
  catalog through its last card. Compare Google, Gmail, Drive, Docs, Sheets,
  Calendar and Facebook to their official sites. Confirm identical card icon
  dimensions while loading and when an icon response fails, with no horizontal
  overflow or duplicate accessible name. Check that the credential form repeats
  the provider's mark and sign-in buttons still select the same providers. Demo
  and generic RSS should use the local mark. No browser request should reach a
  third-party icon host. In **Edit provider cards**, select the image, title,
  description and Connect button separately. Verify Upload appears first and
  that a URL override, title and button edits persist across save and reload.

### Mac symlinks and collapsed connection progress — 2026-11-03

- [x] Preserve opaque relative, absolute, broken, looping and non-UTF8 link targets through native scan/read and cloud metadata; distinguish an ordinary file containing the same bytes. Do not follow a link or a symlink ancestor outside the selected grant.
- [x] Run AppleFileSync with the freshly built real Commander indexer and an explicitly selected disposable FAT volume: 133 tests passed, no skips. Exercise native links, target-encoding fallback, ordinary-file/link replacement, lost final replies, restart, interruption after displacement, concurrent writers and Trash/restore. Dispose only the owned image after checks.
- [x] Verify actual atomic-exchange semantics using owned probe inodes before replacement. macOS msdosfs can report success for RENAME_SWAP while discarding the displaced entry. Unsupported or incorrect exchange uses a durable, exclusive two-step replacement that can temporarily leave the destination name absent; it retains the prior inode and refuses an intervening writer.
- [x] A fallback is inert `thingtime-symbolic-link-fallback-v1` JSON with `originalKind`, exact `symbolicLink` metadata and `former-symbolic-link` tags. Automatic recognition requires a matching native receipt; an arbitrary same-shaped user file is not activated. Permission, disk-full and generic I/O errors do not silently trigger fallback.
- [x] Desktop History Save As preserves raw link targets or an explicit portable fallback. Run `node --test electron/test/file-export.test.cjs electron/test/file-export-link-publisher.test.cjs`; the optional `THINGTIME_FILE_EXPORT_FAT_TEST_DIRECTORY` must name an owned mounted test volume. All 18 checks passed with the actual FAT fixture enabled, including full Save As, non-UTF8 encoding refusal, a renamed ancestor, immutable metadata/bytes, existing names, cancellation, account/origin changes, child disconnect and concurrent-writer preservation. On FAT, an interrupted fallback copy retains its verified private candidate and reports that the folder must be checked before retry; it never deletes an uncertain final name. The short-lived publisher pins the chosen directory as its working directory. Normal v1.0 exports remain compatible; tagged exports require fileExportVersion 1.1 and api.files 1.9.
- [x] A real HTTP/native round trip preserves symbolic-link metadata through durable inventory and run-journal reopen, regular/link transitions with identical bytes, lost replies, process restart and Timeline restore. Links use scalar file writes; current bulk digest contracts must not admit tagged links.
- [x] Per-connection progress uses separate exact upload/download byte totals and confirmed operation counts. Normal read-only legacy journal calls do not initiate migration. Resume migration is coalesced, paged, cancellable and fenced by revision/instance; stale file callbacks cannot increase the durable percentage or reduce unconfirmed bytes.
- [ ] Final installed acceptance: compare native link target bytes, per-folder directions/rates, device aggregate measurements and Timeline restore with independent local/cloud evidence. Keep Home paused and DJ DODA automatic sync off. Production must advertise the required link/device-control capabilities before dependent work starts.

- Signed Mac build prerequisites: verify a missing or incomplete `electron-builder` is repaired once with the exact pinned pnpm and frozen lockfile before web/native resource builds begin. A healthy install must not reinstall; failed or ineffective repair must stop immediately. `electron/test/build-dependencies.test.cjs` covers the boundary.
### Password entry icon mobile layout

- At320px,375px and desktop widths, open an existing entry and the Entry icon URL controls. Keep every button and file picker inside the fieldset content box before and after selecting a long filename. Verify the URL field, enabled/disabled controls and keyboard focus without horizontal overflow. Existing saved default layouts migrate; authored CSS and deleted controls remain unchanged.

### Password preview Website icons

- Save two Website/URL fields: first missing/broken icon, second usable public
  icon. Verify the second supplies the actual decoded image at desktop/narrow,
  reload without resaving, and compare displayed bytes with the owner API image
  response. Reorder Website fields and save; the new first usable site wins.
- Keep an uploaded/manual icon as override; remove it and save to return to
  automatic lookup. With no usable site, keep the tree. Edit the icon block
  independently; deleting it must stop automatic lookups. Preserve custom help
  text/styles through exact-old-default copy migration.
- Concealed/secret/structured fields never participate. Preview JSON exposes only
  the boolean hint, not Website values. Probe requests strip saved paths/queries;
  credential-bearing URLs, private/mixed DNS, DNS failures and unsafe redirects
  must not cause outbound private requests. Verify the socket lookup uses the
  checked address with normal TLS identity and sends no cookies/auth/referrer.
- Test a MIME-mislabelled SVG behind whitespace/XML/comments with external
  file/network references. Only sanitized self-contained vectors may reach SVG
  rendering; only admitted raster signatures may reach the raster decoder.
- Hold a lookup, change entry revision/account/session or revoke while the
  initial decrypted read waits: refuse stale image delivery and do not start any
  next lookup after observed revocation. Shared same-entry requests must dedupe,
  independent consumers must survive a peer cancellation, and old owner/origin/
  revision caches must never paint into the new account. Ordinary1.5 operations
  still work when automatic1.6 icon negotiation fails.
- `test:passwords:verification-ui` adds an anonymous public-site icon case to its
  disposable real API/isolated Chrome runner (no personal profile). Its public
  HTTPS fixture requires normal network access; unit suites independently cover
  deterministic failure order, safe decode and transport/session fences.

- Loaded password card images must use the existing bounded PNG thumbnail wire
  format through the ordinary editable HTML image block. Assert actual img src,
  decoded dimensions and response-byte hash (not merely API success). Arbitrary
  blob/data schemes remain rejected by generic saved markup; malformed signatures/dimensions and non-PNG
  thumbnail sources are refused, and the adapter decoder rejects corrupt bytes. Browser decoding/cancellation and
  account/origin/revision cleanup still fence transient image state.
- In dark 375px and desktop/light views, inspect a transparent dark favicon on
  the default light backplate. Its padded/radiused image stays 32px wide/high.
  Reload an older saved default style, then save a custom background/padding:
  migrate the unchanged default only and preserve the custom style on reload.

### Browser extension account connection

See [the account connection contract](docs/browser-extension-accounts.md) for
the isolated real-API/browser command and the metadata-only session boundary.

- Open the workspace with an existing Thingtime sign-in and no selected website.
  Show its profile and saved accounts automatically; enable browsing and refresh
  while leaving Autofill unavailable until a matching website is selected.
- Start signed out, use Sign in and Add account through the inline canonical
  account surface, then switch between two accounts and sign out of all accounts.
  Keep the owned account route and explain that switching also changes the
  browser's Thingtime web account. Never copy cookies or session tokens.
- Delay account-change notifications and fail the new account's catalog request.
  Clear the old owner's entries before showing the new profile; a same-owner
  refresh failure may preserve its existing entries with a visible retry state.
  Failed cold discovery must not leave a permanent loading state.
- Lock, change the configured origin and restart the extension service worker.
  Keep discovery, suggestions and approval admission locked until explicit Unlock.
  Account changes must terminate pending website requests with a retryable message.
- Use Return to Thingtime workspace from its owned popup. Focus the recorded
  extension window only; do not select a guessed website tab. Retain the popup
  when it is the only verified live catalog bridge, or when edits/password input
  would be discarded. Repeat after service-worker restoration.
- At desktop and narrow widths, scroll through all content and open the account
  controls. In Builder, edit the heading and session notice independently, save
  and reload. Preserve account controls, responsive layout and existing workspace
  size/font preferences. Installed personal-profile acceptance is a separate check.

### Mac strict inventory job

- [ ] Electron bootstrap VM fixtures must model `process.argv` as an array,
  even when testing ordinary startup without CLI arguments. Run
  `node --test electron/test/dev-workspace.test.cjs`; parallel development
  must keep its own name/profile, and packaged startup must keep the stable app.
- [ ] Development process-group cleanup must wait through macOS zombie `EPERM`
  only after a successful SIGKILL and require eventual ESRCH within the existing
  deadline. Run `node --test electron/test/local-runtime.test.cjs`; exercise the
  real owned-child zombie transition, reject nonfinite deadlines before signalling,
  and reject persistent, initial, SIGTERM and
  SIGKILL permission failures. Preserve the original assertion if cleanup also fails.
- [ ] Native upload-batch peers must verify only the submitted receipt subset.
  Force the first admission window to expire after accepted bodies begin, then
  complete all 256 files through fresh request identities with the same original
  descriptor/operation IDs and stored receipts. Assert exactly one PUT per file,
  both identity checks per window, retryable deadline rows, and no PUT admission
  after expiry. Run the six `MacUploadBatchOperationTests` and canonical upload
  batch journal recovery tests; never widen production deadlines to make a
  host-dependent test pass. These synthetic checks do not establish live server
  grant acceptance or identify an uninstrumented CI cancellation's cause.
- [ ] With a legacy saved connection draft, Add connection remains available.
  Create multiple drafts, switch saved/new folder cards, collapse/reopen and
  reload. Preserve every draft and incomplete resource input separately; save
  or discard only the selected draft. Switching account, API origin, storage
  plane or device must isolate the journal. Run
  `node remix/scripts/test-sync-drafts-ui.mjs` for desktop/narrow synthetic
  browser coverage, then verify the installed app without touching existing
  user drafts or starting a transfer.
- [ ] On desktop and narrow mobile, expand a folder, open a connection draft,
  type without saving and keep input focus while an automatic check starts and
  finishes. The same input, expansion, scroll anchor and unsaved text must stay
  mounted. Save remains disabled during an active run and the saved connection
  stays unchanged. Retry automatic sync must also retain the settings subtree.
- [ ] With an existing resource measurement, refresh policy/status without a
  new sample: retain readings with an explicit last-measured label. Idle CPU
  and memory must never pretend to be current. A cold start stays unknown;
  account/origin/device authority changes clear prior protected measurements.
  Run `node remix/scripts/test-sync-continuity-ui.mjs` and
  `node remix/scripts/test-device-sync-resources-ui.mjs` for isolated browser
  regressions; verify the installed native path separately.
- [ ] Before publishing a signed Mac release, build the disposable Rust indexer
  fixture with `cargo build --locked --manifest-path filesystem-indexer/Cargo.toml
  -p commander-indexer`, set `THINGTIME_TEST_COMMANDER_INDEXER` to that exact
  executable, then run `swift test --package-path macos/ThingtimeNode` from a
  clean SwiftPM scratch directory. The executable target must compile when
  imported by its tests; its `@main` entry cannot live in Swift's special
  `main.swift` file. The photo-original tests must use the isolated fixture
  index database rather than depend on an installed app helper.
- [ ] During a signed Mac transfer long enough to sample, open **Total Sync &
  Backup usage**. Verify positive directional throughput while a file is still
  running, that the configured limits do not change during refresh, and that
  paused or completed measurements expire. Confirm Activity Manager shows one
  **Local Sync resource usage** sampler across open placements and that hiding
  the app or disabling the entry stops it. Keep the inputs focused while values
  refresh, then switch account or device and check that prior values disappear.
  A verified idle local device should describe the lack of a current
  observation. An unavailable remote device should show its connection state.
- [ ] Run `swift test --package-path macos/ThingtimeNode --filter MacFolderSyncDialogTests`.
  Verify the folder chooser opens as a sheet, leaves the main actor responsive,
  dismisses its own sheet on cancellation, and permits a second chooser.
- [ ] In the signed Mac app, open the local folder chooser, select **Existing
  folder**, and choose a disposable fixture. Verify the native downloads
  approval prompt opens for that exact folder. Repeat and cancel the chooser,
  then verify device status and folder listing still respond and the chooser
  opens again.
- [ ] Run `swift test --package-path macos/ThingtimeNode --filter MacFolderSyncTests`
  and `npm --prefix remix run test:file-sync`. The native regression advances the
  job clock beyond 270 seconds while the inventory remains private, then checks
  that only a sealed generation can be paged. The browser protocol rejects
  interruption, generation substitution, and partial backup coverage.
- [ ] In the signed Mac app, run two-way sync on an isolated test folder whose
  first scan takes longer than the previous request deadline at the configured
  scan rate. Confirm that indexing continues, that the first verified entries
  reconcile, and that stopping a second scan preserves both sides. Change a
  file during the private scan and verify that no deletion is inferred from an
  incomplete inventory.

### Files browser and synced files

- In an isolated account, upload a small file to a saved sync folder and a nested folder. Verify the canonical file appears in Files, has a creation event in History, and is enumerated by the sync inventory. Verify an ordinary Files upload outside a sync folder still uses the existing attachment path.
- Download a canonical file, compare its bytes, and move it within the cloud. Verify the file ID and History survive the move. A stale selected revision or a destination name collision must leave the source intact. Verify a cross-device move trashes the cloud source only after the destination write is confirmed.
- On desktop and mobile, open Files at the exact sync folder and verify both an existing synced file and a new upload display and open from the existing row and menu controls. A rendered row and a canonical inventory result do not establish a native cloud-to-local transfer.

### Browser password autofill on multi-step sign-in pages

- [ ] Run `node browser-extension/test/vault-target-browser.mjs /absolute/path/to/playwright/index.mjs`
  with an isolated Chromium runtime. Fill the username step and the form-less
  password step with synthetic data. Confirm Thingtime dispatches no submit.
- [ ] While approval is pending, replace the password node with an identical
  field or change an associated form's action to another origin. The new field
  remains blank. Disabled, read-only, new-password and one-time-code controls
  stay ineligible even when autocomplete has multiple tokens.
- [ ] Open the chooser over a modal at desktop, 375px and 320px. Confirm it fits,
  Escape closes it, and focus returns to its button. A real site sign-in and a
  native-provider operation require separate acceptance.

## Agent provider-credential import

- On an isolated replica-set API, exercise the real browser approval plus Node
  file handoff and the direct file/paste importer. Verify the exact root admin,
  origin, environment, label, format and create/replace revision, then reload
  metadata and compare the receipt. Use synthetic credentials only.
- Import Google web JSON with the exact callback; refuse installed-client,
  wrong callback and malformed files. Replace one environment/origin entry and
  independently verify other scopes remain unchanged. Refuse stale revisions,
  duplicate labels and foreign account/Character/bearer approvals.
- Run the CLI's read-only preflight for `oauth-client`. Version 1.0 accepts
  the existing Google format and refuses the scoped format before a handoff or
  input read. Approve a synthetic Facebook scoped replacement, verify the
  callback and exact vault revision in the browser, then read the receipt and
  verify the other origin survived.
- Cancel, expire, revoke/logout and switch account during work; protected drafts
  must clear and stale completions must not save. Test proof mismatch, replay
  with different bytes, concurrent save/revoke, and lost initial/retry responses.
  A committed receipt must not turn into duplicate creation or false failure.
- Switch the approving session to a Character and back without polling in
  between; the previous approval must remain revoked. An owner header must not
  override persisted Character selection. Load approval inside a same-origin
  iframe: headers and client guards must refuse its controls and requests.
- Reconcile a lost write, intermediary HTTP 500, partial receipt and JSON-null
  status without duplicate saves or false success. Replacement receipts must
  match the approved credential ID, including when their other fields match.
- CLI stdout/errors must contain only allowlisted status/metadata, including
  base64url IDs with underscores and canonical dates; raw remote errors, bytes
  and verifier headers never appear. Ctrl-C must close a stalled local pipe.
- At desktop/mobile sizes, scroll fully, use keyboard file selection/review,
  open paste/replace/approval states and verify one inline loading indicator,
  no overflow, focus preservation and retry. Edit nested heading/control blocks
  separately, save and reload without persisting transient secret input.
- Verify capability discovery, all executable registrations, signed gateway
  header integrity and refused cross-origin fallback. Run `test:credentials-import`,
  `test:credentials-import:browser`, and after building the real
  `test:credentials-import:acceptance`. A passed fixture does not establish a
  real provider credential or installed device acceptance; test the consuming
  provider operation separately on the authorized deployed account.
## Device sync live and historical resources — 2026-11-04

- [ ] Hold a native upload longer than two recorder intervals. The live and
  historical rates come from native period measurements, never zero-at-dispatch
  followed by all receipt bytes in one bucket. Rootless resource reads include
  the existing scoped Electron governor without changing targets. Worker exit
  or an old transport snapshot cannot be restamped as fresh traffic or CPU.
- [ ] Read a long range while collecting samples and send Pause concurrently.
  Journal writes and device controls remain responsive; cancellation/deadline
  ends only the history read. Test viewer/device clocks both ahead and behind:
  freshness follows receipt age, and recent windows include source-time data.
- [ ] On a paired local Mac with no active sync, the resource panel identifies
  local idle/paused state and never reports that remote resources are unavailable.
  Resume an authorized test connection and compare rates with acknowledged bytes
  over an independently timed interval; distinguish sync CPU/indexer memory from
  whole-device readings. Pause and confirm the old nonzero rate is no longer live.
- [ ] In a second authenticated browser, select the same device. Keep the panel
  open across multiple ten-second status intervals: values must not disappear
  after 2.5 seconds, saved policy must not renew a measurement's timestamp, and
  measured CPU responses including `cpuScopes` must survive strict projection.
- [ ] Exercise Live, 1m, 5m, 1h, 24h and custom ranges, including a window before
  collection, sparse samples, unavailable metrics, error/retry and a paused gap.
  Verify sample means/counts against independently recorded observations; do not
  label sparse samples as full-period averages or interpolate missing intervals.
- [ ] Close the dashboard during an admitted run, reopen it, then restart the
  app and reopen the same range. Retained observations survive; no pre-update
  history or stopped interval is fabricated. Remote history is read-only and
  refuses an incompatible origin capability or wrong owner/device/data plane.
- [ ] At 1440px desktop and 375px mobile, scroll top to bottom, open resource
  targets and custom dates, use keyboard controls, and verify no clipping or
  horizontal overflow. Background refresh and window changes preserve target
  drafts, focus and scroll. Cold start has one accessible inline indicator;
  cached refresh remains usable; failure offers one clear retry action.
- [ ] In Edit layout, select nested range controls, labels and metric fields
  independently, save and reload. Account/origin/access changes immediately clear
  protected values and fence stale async completions, including history reads.

## Shared Rust filesystem index and sync — 2026-11-04

- Scan pacing regression (2026-11-06): run
  `cargo test --locked --manifest-path filesystem-indexer/Cargo.toml -p commander-indexer`.
  Fake-clock checks must show hashing/metadata work and sleep overshoot count
  toward the next chunk, concurrent reservations share one schedule, idle credit
  never exceeds 100 ms of aggregate bytes, and cancellation interrupts waiting.
  Compare identical disposable mixed-file trees with fresh observation databases
  and the same release binary/policy; separate scan, seal and verification time.
  Warm captures must read zero unchanged content bytes. Preserve the selected
  scan/transfer rate and CPU target; no saved policy change is part of this fix.

- iOS embedded inventory regression (2026-11-06): run the real simulator
  `ThingtimeTests/MobileFolderInventoryTests` and the full native suite. Assert
  capabilities report `strictCoverage: false` and every strict entry point
  refuses with `strict_watcher_unavailable`; do not substitute polling coverage.
  Shared paging, Unicode/policy binding, DB corruption, scope, restart and
  cancellation checks use explicit `backup-supported` / `per-entry` captures
  on iOS. Verify unsupported files remain explicit partial-coverage gaps.
  Run the same Swift suite on macOS plus Rust workspace tests to retain real
  strict FSEvents mutation, watcher-loss, sealing and cancellation coverage.
  No runtime capability gate, skip or mock replaces either platform contract.

- Build from the top-level `filesystem-indexer/Cargo.toml`; run its workspace
  tests and `apple/FileSync/test-embedded-rust.sh`. Commander, Mac Node and iOS
  must reference this workspace directly, with no second engine source tree or
  registry package. Verify both default and isolated `CARGO_TARGET_DIR` outputs.
- Use disposable roots to compare a cold scan, unchanged warm scan and one-file
  edit. Confirm unchanged content avoids hashing, new versions invalidate only
  relevant observations, and private sync paths never appear in Commander search.
- Interrupt before seal, mutate an early file while later files are checked,
  revoke a grant, replace/remount the root, lose watcher coverage and restart.
  Incomplete coverage must never become a successful empty inventory or authorize
  propagated deletion. Restore legacy journal jobs without splicing old cursors
  into a new Rust generation.
- Reject a Swift output callback during a Rust write and cancel during hashing.
  The embedded producer must terminate, release its DB/operation lease and join
  before the native handle is destroyed; `Interrupted` must not cause an endless
  `write_all` retry. Verify another operation can start afterward.
- Browse early and late pages of a broad folder. Confirm pagination does not
  replay all preceding directory walks, cancellation remains responsive, cached
  pages remain root-authorized and a changed directory invalidates its cursor.
- Check PhotoKit cold and warm captures, persisted original metadata reuse,
  permission revocation and a library edit before the final page. Native Photos
  permission still controls access; a cached digest never grants file reads.
- Final signed Commander and Thingtime installs must embed the rebuilt helper,
  preserve stable identity/preferences, and use the canonical shared DB. Verify
  Desktop and `~/Thingtime` two-way synthetic byte/path/Timeline round trips,
  Pause/Resume, restart and window-close continuation. Keep Home paused and its
  removed grant absent. Record resource readings against OS measurements and
  distinguish a configured target from a measured hard limit.
- iOS archive compilation, simulator execution and physical Files/Photos grants
  are separate evidence. Exercise only watcher guarantees the platform actually
  provides; unavailable coverage must fail closed, not silently claim sealing.

- Run the Commander daemon inventory integration with the native invalidation
  watcher enabled. Hold the Rust search writer after it has staged 500 paths; committed
  counts and live file, directory and app changes must remain readable. Start a
  private backup on the same SQLite database and verify it publishes a complete
  provisional generation while the search walk is still held. Resume search and
  verify its final catalog publishes atomically.

### Two-way transfers during initial indexing

- Run `pnpm --dir remix run test:files:mac-fixture-transport`. Hold a native
  `scan-changes` response while inspect/read complete through their independent
  lane; verify out-of-order result/chunk IDs, atomic stage frames, cancellation
  acknowledgements, EOF rejection of active and queued requests exactly once, and
  identity duration accumulation across native restarts and out-of-order samples.
  Hold a post-receipt proof observer and verify the next transfer claim continues;
  drain every observation before resume/success and propagate its failure. Keep
  repeated path observations distinct by immutable operation ID. Verify closed
  per-request timing fields and one end event across cancellation/EOF. After
  building the Swift fixture, run its `--self-test-timing` to retain the original
  request across another TaskLocal context and represent partial clocks honestly.
  Attribute native admission/HTTP intervals per request/session; never add
  overlapping poll/global sums or call residual service time CPU time.
  The same command checks canonical host capability negotiation, fresh composite
  authorization, absence of a custom mutation hook, refusal of missing native
  prerequisites, and non-interfering digest observation. The early proof must
  use the real host manager/transfer worker and confirm equal renderer/native
  byte and CPU policies before timing; observe worker PUTs at the fixture server.
  Exercise `mac-fixture-http-observer.test.mjs` against the actual native HTTP
  uploader: normalize origin/absolute/slash request targets, exclude earlier
  seed PUTs by append position, retain only closed diagnostic fields, and keep
  failed host construction from leaking a digest observer. This does not replace
  a later full native timestamp/receipt acceptance run.
  Before timing, require an owned signed HTTPS download target from the selected
  storage provider. The disposable local provider uses HTTPS port 28313 with an
  ephemeral private CA; API/native identity stay on HTTP port 28311. Require the
  TLS regression to accept the exact canonical child and reject wrong/no CA,
  and verify unrelated forks receive no extra trust. Cleanup all task keys,
  certificates and listeners; never modify OS trust, disable verification or
  relax shipping child environment filters. Missing prerequisites remain a
  failure, never a reason to downgrade the native path.
  The separate `--upload-start-diagnostic` mode keeps a canonical two-way
  connection with an initially empty synthetic cloud folder; require exact
  upload hash/receipt, unsealed capture and strict no-replay resume. Its explicit
  `twoWayAcceptance: false` result must be rejected by the original two-way proof
  validator. Downloads are deliberately unexercised in that diagnostic. Fixture framing must retain the
  canonical NodeWireCodec sorted-key encoding across context refreshes.
  Record per-call native identity admission/HTTP, host account/native service,
  source/configuration checks and digest-worker elapsed time separately.
  Receipt observers must share a fresh production feed result without adding a
  second native poll. Preserve the production iterator's 25-second indexing /
  2-second indexed waits; never inject a faster fixture-only polling cadence.
  Build `MacFolderSyncFixture` and run the normal-budget before-seal proof below.
  Retain per-action enqueue/start/end and queue/service aggregates separately
  from summed native identity-verification time (which includes admission and
  HTTP and can overlap across concurrent requests). Preserve all native
  authorization, cancellation, session checks and strict hash/resume assertions.

- Run `node --import tsx --test app/fileSync/cloudIndexChanges.client.test.ts`
  from `remix`. A Timeline delta for a canonical zero-byte cloud file must
  pass even though its sync entry has no multipart fingerprint. Nonempty files
  without a fingerprint and malformed empty hashes must still fail. On the
  signed installed app, retry an isolated two-way connection with a cloud-only
  empty file and verify the exact local zero-byte path exists after transfer.
- Run `npm --prefix remix run test:file-sync`. The two-way streaming regression
  holds both source feeds open while uploads and staged downloads confirm,
  repeats the check for one-sided edits from a sealed baseline, and exercises
  stale hints, conflicting edits, lost replies, cancellation, authority loss,
  and a deletion between strict planning and checkpoint capture.
- Run `node --test remix/scripts/mac-fixture-capabilities.test.mjs`. The real
  native HTTP fixture must accept compatible additive/patch API releases, while
  refusing a foreign manifest origin and missing, malformed, older or breaking
  required capabilities before creating its disposable account.
- Run the guarded folder-echo regressions in `twoWayStreaming.test.ts`: only an
  opposite-feed exact stamp from a freshly checked no-op folder pair may avoid
  duplicate reads. Changed/missing folders, legacy hosts, eviction and restart
  must use current checks. Test pause/account change, a stale/deleted parent and
  its child, and fresh strict capture; no observation may authorize a copy or
  publish a completion checkpoint. Keep the processing window bounded without
  limiting accepted feed size. Compare the same real mixed/fault fixture's
  first confirmed file, first payload, identity/admission counts and total time.
- For initial-folder startup, queue both replicas' positive folder hints before
  planning. A guarded host may defer that folder without current point reads,
  but must not borrow the hint for a child or completion checkpoint. Consumed,
  foreign-generation and bounded-out peers must fall back; legacy hosts retain
  current preparation. Verify no cursor changes during peer lookup, fresh strict
  inventory after a stale pair, and the mixed fixture's actual queued-peer hits
  before first confirmation. A positive hint is never current-state authority.
- Guarded dual-feed hints with no usable journal ancestor must defer without
  policy RPCs or protected point reads. Follow one with an executable hint after
  pause, configuration removal or destination change: the original fresh policy
  gate must still refuse it before either replica is observed. Legacy hosts keep
  their existing ordering; deferral cannot create receipts or seal a checkpoint.
  Capture the guard decision before awaits: changing host negotiation during
  ancestor lookup cannot skip policy before a surviving point read.
- Separate healthy startup from accepted-loss recovery with `--healthy` added
  to `test:files:mac-paged -- --wide --wide-mixed --canonical-worker --streaming-two-way`.
  This explicit lane disables accepted-loss/restart injections only; retain real
  host/worker/API/Rust paths, exact hashes, full byte counts, strict checkpoints
  and unchanged no-PUT checks. Native publication negotiation accepts compatible
  minor updates and refuses missing/breaking contracts. Compare identical
  `--wide-count` values and source
  certificates; a small tree does not explain an older wide fault-run timing.
- For mixed-file current-worker acceptance, add `--canonical-worker` to
  `test:files:mac-paged -- --wide --wide-mixed`; add `--streaming-two-way`
  to exercise production-style deletes-off dual feeds and strict async capture. Keep the default mixed mode
  explicitly as legacy fallback coverage. The modern lane must negotiate native
  context/compound/batch capabilities through the canonical desktop manager,
  use scoped fixture TLS, preserve accepted-stage/commit/publication loss and
  restart assertions, and verify actual HTTP byte/PUT counts plus exact hashes.
  Retain per-check admission/HTTP and per-operation native timing; do not treat
  overlapping sums as wall time or legacy fallback timing as installed speed.
- For an isolated native+HTTP timing diagnostic, run
  `pnpm --dir remix run test:files:mac-paged -- --two-way-early --normal-early-budget`.
  Record first local change, admitted operation, first body byte, durable file
  confirmation and post-resume strict reconciliation separately. Run
  `node --test remix/scripts/mac-fixture-http-observer.test.mjs`: observing
  request enqueue must retain every byte while API body consumption is delayed,
  report the complete payload length, and omit signed URLs/body contents. This calibration uses 5,000,000 B/s
  scan and transfer, CPU 15%, and a 2,500,000 B/s Rust scan reservation;
  require exact upload/download receipts while the same capture is still
  running and unsealed, then one strict checkpoint with no duplicate transfer.
  The default `--two-way-early` proof deliberately uses a slower 400,000 B/s
  scan ceiling to hold its late file open. The `--wide` fixture has no change
  feeds, so its first PUT measures full paged capture rather than early start.
- Run `npm --prefix remix run test:files:two-way-progress-ui` with the MCP
  workspace's Playwright and its Chromium installed. The isolated desktop and
  narrow viewport checks use the real progress viewer and journal, including a
  download still active during another index frame, provisional discovery,
  confirmed nested totals after strict planning, and the final direction label.
- In the signed Mac app, use a disposable connection with deletion propagation
  off and a late large file to keep the Rust scanner active. Create a small
  local-only file and a small cloud-only file in already covered paths or new
  source folders. Record a canonical cloud publication receipt and the native
  download's matching bytes while the same initial scan is still unsealed.
  Verify final strict reconciliation converges and preserves operation history.
  Repeat Stop/resume with the same capture and operation identities. Preserve
  existing scheduled connections, resource limits, folder grants, and user data.

### Mac native download recovery

- [ ] Interrupt a signed range after an earlier range has staged. Resume the same
  operation after temporary HTTP or socket failure and verify the retained offset,
  exact final bytes and one published file. Wrong owner, cloud revision or range
  must remain terminal. Check the phase-only `folder-sync.log` diagnostic
  without logging request URLs, credentials, paths, or payload bytes.
- [ ] Close the dedicated transfer worker as a saved folder job dispatches a
  request or reuses an idle worker. Verify the app stays open, interrupted work
  can resume through a replacement worker, and the file publishes once.


### Share preview themes and customiser

- [ ] Share a multiline text post with an opening headline paragraph and links
  in its body. The card title uses the opening paragraph; the description still
  reflects the body. Structured titles and poll questions retain precedence.
- [ ] On a real public text/photo/gallery/page link, open **Share link and customise
  preview**, compare the auto-filled title and photos with its anonymous API
  projection, then select Editorial/Colour Blocks and every layout. Copy/open
  the URL and verify raw HTML, JSON metadata and 1200×630 PNG agree.
- [ ] On `/invite`, select Editorial White, Pink Invitation and Night Garden.
  The token fragment survives copying but never reaches metadata requests or
  card pixels; opening the customiser does not consume the invite.
- [ ] Verify homepage and missing/private content use the new generated safe
  card. Invalid/duplicate theme/layout values do not inject content or URLs.
- [ ] At desktop and mobile widths, scroll the whole dialog, use keyboard
  choices/copy/close, check live refresh, failure/Retry and stale-request fencing.
  Edit nested title/choice blocks separately, save and reload their document.
- [ ] After deployment, fetch the exact raw `og:image` for the requested public
  post and inspect its actual PNG; mocked data/build output is not live proof.

### Authorized Things counts and visible offset windows

- Run `node remix/scripts/things-counts-acceptance.mjs` after a node-server Nitro
  build. It creates a disposable replica and separate API accounts, compares
  the exact count against ordinary cursor traversal, exercises literal archive,
  schema, parent, namespace and public/private PAT filters, and verifies distant
  offset windows without exposing another account's rows or totals.
- Compare explicit data-only and mixed data/protected-kind counts/pages with the
  unfiltered owner library. Prune impossible managed-kind OR exceptions without
  admitting mixed protected rows; preserve legacy post/folder aliases and the
  retained managed-kind guards.
- Confirm `count=true` rejects cursor/limit/offset/exact-ID/discussion parameters,
  duplicate filters, unsupported query keys and anonymous reads. Errors and
  cancellation must never return a partial total. Counts carry private/no-store.
- Confirm offset pages skip **visible** rows, including when blocked or denied
  inherited rows occur before a requested page. The returned total is separate
  from loaded rows; failed/unavailable totals remain unknown. Count and offset
  are current observations rather than transactional snapshots.
- Review the acceptance report's request count, actual response byte totals and
  elapsed HTTP timings separately. A native safe-row count and metadata-only
  fallback avoid transferring/projecting every crystal, but do not prove a
  production index plan or constant-time offset access.

- Exact-ID batch regression: request mixed accessible/missing/private/protected
  IDs with duplicates and more than one internal processing chunk. Compare
  each returned generic Thing to an ordinary exact read, retain input order,
  and ensure invisible positions are null without an existence distinction.
  Exercise PAT/app boundaries, malformed IDs, cancellation and mixed selectors.
- Collection renderer regression: run
  `node remix/scripts/collections-performance.browser.mjs` with the documented
  fixture build/server setup in that script. It covers desktop/mobile page
  transitions, search, selection reveal, identity changes and 403 behavior.
  Synthetic Action transport timings are renderer evidence; real API timing
  requires the disposable replica acceptance fixture separately.

### Large editable Webpage Timeline capture — 2026-11-05

- Run `npm --prefix remix run test:timeline:large-pages:acceptance` after a
  node-server build. The fixture starts its own disposable replica/server and
  API-created identities; it never uses production data or inherited credentials.
- Save more than 1,200 individually editable blocks and more than 24 nested
  containers through the ordinary update alias. Verify exact block identities,
  successful readback, retained revisions and a working version preview.
- Include an owned Component and another account's private Component. The owned
  definition is captured; the inaccessible one remains explicitly unavailable.
  Large/deep trees must not bypass Component ACLs, CAS or transactional history.
- Compare/restore Components nested inside containers, elements, collections and
  inactive conditions. Match stable block IDs, preserve duplicate-ID refusal,
  reject ancestor cycles and permit reused objects/lists in separate positions.


## Incoming sharing: post, message and save

- Create and update broad Data through the real API, read exact values and
  reconstruct the recorded revision. Snapshot processing must use relational
  parts without a total node ceiling; check retained-byte equality, stable
  operation IDs, rollback on failure and canonical depth/envelope guards.

- Create and exact-read a valid broad Data value (for example, 200,000 array
  entries). Authored-control classification and rich-text presence checks must
  avoid JavaScript argument-spread ceilings, preserve order/count and handle
  cycles without replacing complete input with a truncated success.

- Run `npm --prefix remix run test:shared-content`. In an isolated real-API
  fixture, run `remix/scripts/shared-body-acceptance.mjs` above the former
  768/256/64/32/16 KiB body thresholds and compare exact readback for all nine
  changed route contracts. Check anonymous/scoped denial before consuming a
  body, malformed UTF-8 and cancellation; unrelated control budgets must remain.

- From the real iOS system share sheet, select Thingtime for a link, text, photo,
  Live Photo, PDF, video, audio, ZIP, custom UTI and mixed files/folders. The first
  screen is New post with the content prefilled; no Saved locally dead end.
- In the native iOS app, leave an unfinished share and tap the close control on
  **Continue shared draft**. Only the reminder disappears: background/foreground
  and relaunch must keep it dismissed. Open the native drawer → **Shared drafts**
  and resume it; compare its text/attachments with the original. A new share must
  still show a reminder; switching destinations must not show another origin's
  drafts. Check VoiceOver's dismiss label/hint, the 44pt target, large Dynamic
  Type, narrow screens and the empty Shared drafts list. A failed dismissal must
  keep the reminder and offer a clear error without deleting anything.
  For repeatable synthetic native acceptance, boot a dedicated simulator named
  `Thingtime shared draft dismiss QA`, then run
  `SHARED_DRAFT_SIMULATOR_ID=<uuid> iOS/scripts/test-shared-draft-reminder.sh`.
  The script refuses other simulator names, seeds only local synthetic content,
  and retains the installed app and simulator for screenshot review.
- Verify image previews separately from original upload bytes. Live Photo
  resources, unknown binary bytes, names, nested paths and empty folders survive.
  Repeat with more than 25 items and identical names in different folders.
- Share zero-byte files and whitespace-only text to Post, Message and Save.
  Compare original bytes after download; retry the same request after lost
  replies without creating another object. Missing empty-upload capabilities,
  expired/bound drafts and changed metadata must refuse safely.
- Share more than 5,000 characters, many rich blocks, long filenames and
  annotations, long tags/URLs and large reference selections. Compare exact
  stored/read values and every authorized attachment; no silent trimming or
  old metadata limit may reject valid shared content. Keep processing chunk
  sizes distinct from total selection size.
- Edit the post text, switch destinations and return; preserve the edit and
  attachment order. Publish once and compare the exact server Thing and files.
- Choose Message, select/search/create a conversation through ordinary Messenger,
  see the original link and an Add message cursor at the end, append a caption,
  send once and read the exact recipient/message/attachments back.
- Choose Save, browse all Things, create nested folders, enter them and use the
  permanently reachable Save here button. Verify actual folder placement, exact
  binary content and separately rendered/editable saved text.
- Interrupt before/after upload and before/after publication; reopen in both the
  extension and main app. Recover the same operation without duplicate content.
  Block changing destinations after a submission has an unknown outcome.
- Test sign-in, account/origin change, missing upload approval, cancelled source,
  failed upload, retry and unavailable capability. Never show success before
  exact result verification. Preserve recoverable originals.
- Inspect desktop and phone layouts, full scroll to the bottom, keyboard-open
  composer, menus, folder dialog and toolbar customisation. No hidden Send/Save,
  clipped labels or overlap. Edit a toolbar icon, label, action and pixel block
  individually, save/reload, then restore the task fixture.
- On the actual iOS keyboard, check the existing Post button's center hit target
  and all three destination buttons against the native keyboard frame, including
  visual-viewport panning. Inspect the full native screenshot: DOM hit testing
  alone can pass for a control obscured by the keyboard. Persist a non-secret
  exact-result receipt before test cleanup; DOM innerText line wrapping is not
  a stored-text equality check.
- Create more than 500 comments through supported APIs in an isolated fixture.
  Verify exact direct/thread counts, bounded default/new/old/top preview windows,
  tie ordering and complete cursor access. Include large comment bodies, nested
  replies, overlapping selected roots, reactions and moderation/ACL refusals.
  A processing page size must never become a total comment limit.
- Record web fixture, simulator, signed build, TestFlight processing and physical
  device evidence separately. A fake native bridge proves the web adapter only.

### Device location history and locate actions — 2026-11-06

- [ ] Run `test:devices` and `test:api-capabilities`; smoke the built manifest
      and real owner/node routes. Verify other-owner, revoked and stale
      collection refusal, duplicate immutable samples and late-arrival ordering.
- [ ] On desktop and phone, compare current/history timestamps, coordinates,
      accuracy and age colours with exact API samples. Exercise empty history,
      pagination, date filters, unknown model fallback, retries and identity
      changes. Scroll fully and open every changed control without overflow.
- [ ] Change Never to a duration and back, including custom days. Read policy
      back, verify expiry and accounted cleanup, and disable collection while
      preserving retained history. Delay/fail checkbox saves: optimistic state
      must reconcile or roll back without a second click or lost history.
- [ ] In Builder, edit nested marker image, label, age colour, input and button
      individually; save/reload and verify the live device composition still
      operates. A standalone layout preview is not device-action acceptance.
- [ ] Exercise explicit native location/notification consent, denial, revocation,
      approximate/precise readings, background/foreground, offline outbox and
      relaunch. Compare physical readings independently on each claimed host.
      Missing optional capabilities must leave pairing/heartbeats operational.
      StrictMode cleanup or identity suspension must withdraw background
      authority without forgetting explicit collection consent; only verified
      same-owner/device/origin activation may resume it. Ordinary backgrounding
      preserves an already authorized location session. With Mobile device
      connection activity disabled, explicitly start location collection, then
      log out/switch origin or account: pending status callbacks must not restore
      the old authority. Sign back into the same account with activity still off:
      one read-only verified status must resume retained opt-in without another
      enable/permission prompt. Hide/show the app without withdrawing authority.
      Restore connectivity before a failed foreground check settles: retry the
      scoped read once, without another opt-in or repeated network requests.
- [ ] With native location bridge 1.2+, explicitly authorize Always and enable
      location history on a paired iPhone. Drive for at least 20 minutes with
      the screen locked; verify intermediate measured fixes about five minutes
      apart when iOS has fixes. Stop and resume driving, lose and regain
      connectivity, and compare observed versus received times. The outbox
      must keep original times and IDs. Downgrade to While Using the App and
      repeat with the screen locked; no background fixes may be collected.
      Force quit and poor reception can leave gaps; no synthetic points.
- [ ] Send a target-device message/default tone and an approved uploaded MP3.
      Verify original bytes, exact prepared derivative, target isolation,
      cancellation and lease expiry. Lose replies and retry the same request:
      no second command/effect. A definite admission refusal may be corrected;
      conflict/network/unknown outcomes retain the original operation identity.
- [ ] Check APNs provider acceptance separately from actual displayed/sounded
      notification. Native crash-after-effect becomes needs-review, never
      automatic replay. Record simulator, real API, signed installed app,
      TestFlight and physical-device evidence separately.
- [ ] Expire the previous latest location, then receive a fresh sample: cleanup
      must preserve the fresh pointer. Approve an APNs command and retry the
      same approval after a lost reply: dispatch once, with canonical terminal
      status and cleanup expiry. Revoke/replace audio during native download:
      the final authorization check must prevent playback and cache commits.

### Builder app launch and scope regression

- [ ] Create two independent private apps with identically named pages and data.
      Set the first app's entry point, save/reload, then activate its card/title
      on desktop/mobile: the live page opens. Browse and Edit app remain explicit.
- [ ] Browse into each app; type a query, change every kind/view/display/sort/group
      chip, then Back/Forward/reload. The folder and query persist; no other app's
      records appear. All apps is the explicit route back to the global catalogue.
- [ ] Remove entry metadata: primary activation browses contents. Missing,
      inaccessible, invalid and cyclic/folder targets show a clear recoverable
      error; access to the app never grants target access. No navigation runs an
      Action or changes data, membership, audiences or grants.
- [ ] Open Edit app, choose a saved page or exact Thing ID, test load-more,
      unavailable target refusal, keyboard navigation and narrow modal scrolling.
      Scroll each view top to bottom and verify no overflow/clipping.
- Authored rich/menu integration: run `npm --prefix remix run test:authored-controls:browser`
  after the client + node-server build. The fixture starts its own disposable
  replica and API, registers a synthetic account, then checks desktop/mobile
  outer-page and actual BuilderViewport iframe menus. Type and format text,
  immediately Save, and independently read the exact persisted Editor.js and
  plain-text values; verify the ordinary named fields and one write per click.
  Repeat with no rich fields. Check native menu keyboard/Escape/focus and opened
  bounds, scroll to the bottom, then ensure all owned test resources close.
  Set `MONGOD_PATH`, `TT_PLAYWRIGHT_MODULE`, `TT_CHROMIUM_EXECUTABLE`, and optional
  `AUTHORED_CONTROLS_REPORT_DIR` to local test resources only. No production
  account, database, private app definition or provider is used by this fixture.
- Builder iframe editors: select words and use Bold, collapse selection with an
  arrow key, continue typing, and immediately Save. Toolbar/selection and the
  parent scroll must stay in the correct document. Reframe/reopen and exercise
  two fields; failed/slow editor-module loading must allow a fresh open without
  stale editor initialization or a second app runtime.

### Mac compound single-part upload regression

- Run `node --test electron/test/folder-upload-single.test.cjs` and the existing
  folder upload/batch/duplex suites; run the file-sync suite and Swift
  `MacSingleUploadOperationTests` plus `MacFolderSyncTests` with the canonical
  Rust fixture helper built. Exercise regular-source replacement, truncation
  and growth at emission, PUT and stored-proof boundaries; ready attachments
  still require final strong source verification.
- Verify missing/older/breaking `fileSingleUploadVersion`, empty/large/multipart
  sources, symbolic links and custom mutation policies use the existing path.
  Revoke the account, grant, configuration or active frame during a held PUT;
  require cancellation and no file publication. Lose a PUT reply and recover the
  original attachment/request. Reject malformed or foreign stored content.
- Keep the single-file reservation and exact guarded destination revision.
  Create or revise a destination before publication; retain the conflict. The
  publication hook runs exactly once for a successful guarded commit, and an
  accepted receipt replay neither reads nor uploads the source again.
- Compare one canonical warm `test:files:mac-paged -- --two-way-early
  --normal-early-budget` run with the retained baseline using identical shared
  identity admission, global 5,000,000 B/s transfer/scan and CPU 15% policies.
  Keep one persistent fixture process and record native callback boundaries;
  a compound request spans PUT, so its whole duration is not pre-PUT latency.

- Native Release packaging regression: run
  `node --test electron/test/native-bundle-build.test.cjs`, then the canonical
  signed local build with its isolated native cache. Explicit shipped-product
  compilation must exclude test-only `@testable` fixtures; a failed product or
  missing shipped executable must stop before staging/replacement. Verify all
  three Swift binaries and the Rust helper through the signed-bundle verifier.


### Account restore admission plans

- Run `pnpm --dir remix run test:backups:worker` for original-session/lease
  fencing, encrypted hash/CAS recovery, bounded snapshot engine interoperability
  with canonical v1 seals, corrupt-byte/revocation refusal and the actual internal
  transport outer-guard cancellation regression. Collection/transport doubles
  here are unit evidence only.
- Run `pnpm --dir remix run test:backups:workflow` on its task-owned replica set.
  Require generic backup-job/event exact/batch/inherited/export and bulk refusal
  for owner/other/anonymous, unchanged ordinary CRUD, paused/revoked canonical
  writes rolled back, accepted encrypted checkpoint reply-loss recovery and
  killed-process continuation. Do not replace this gate with unit doubles.
- A transient `snapshot-unavailable` continuation retains its exact BSON timestamp;
  `snapshot-expired` requires a newly reviewed backup operation. Neither may
  silently select a newer timestamp. Producer/reference receipts must replay
  after uncertain replies without widening source scope.
- Guard calls must freshly reject revoked/scoped/Character/replaced/expired
  authority without writing a healthy lease on every immutable object read.
  Near-expiry renewal alone may write, with the unchanged original-session/job
  transaction fence. Measure census at the same timestamp with the synthetic
  1,000-item API profile; history expiry remains refusal, never a wider capture.
- Workflow registration, deployed scheduling, independent destination readiness,
  real snapshot/selected restore execution and editable desktop/mobile UI remain
  distinct acceptance gates. A snapshot unit seal or configured destination does
  not establish the complete product flow or whole-account readiness.

- Run `node --import tsx --test app/api/utils/backups/backupDestinations.test.ts`
  from `remix/` for exact-origin/environment vault registration, primary-bucket
  refusal, safe projections, revoked-session/configuration-change refusal,
  full-account/home-plane route guards and both manifest contracts. Negotiate
  `api.backup-destinations` 1.0.0. A configured-unverified destination must never
  enable execution or be reported as provider/independent-byte acceptance.
- After building Nitro `node_middleware`, run
  `node remix/scripts/smoke-built-backup-destinations.mjs --bundle remix/.output`
  for compiled JSON manifests/docs and the anonymous private/no-store 401.
  This fixture uses no private vault or reachable DB/provider.

- Run `pnpm --dir remix run test:backups` for independent sealed mixed-graph
  recovery after live-source/first-vault loss, bounded metadata pages, cyclic
  executable references, structural-cycle refusal, alias/dependency admission,
  canonical file/attachment closure and immutable accepted-page resume.
- Change a review destination, revision, capability contract or source seal and
  verify the old plan refuses reuse. Change a page between validation and record
  iteration and verify no unreviewed record is yielded.
- Keep `planIntegrity: verified` distinct from source completeness and writer
  availability. Legacy prose-only coverage must remain unknown; no plan may
  report whole-account restoration ready or complete while writers are absent.
- This phase has no product UI or destination mutation. Full managed/security
  coverage, canonical writer/history recovery, installed acceptance and measured
  100 GB–100 TB transfers remain separate required gates.

- `accountInventory.test.ts` retains valid ordinary content beyond 100,000 nodes.
  `thingStream.test.ts` checks fixed v1 bytes/hash/reader compatibility, v2 deep and
  wide content, a scalar beyond 128 MiB, multiple range pages, independent-copy
  source loss, immutable lost-acknowledgement retry and unknown codec/version
  refusal. `canonicalJsonStream.test.ts` checks integer-key order, exact Unicode
  across byte/escape boundaries, inert tags and accessors/cycle refusal; a fresh
  128 MiB-heap worker reports measured heap/RSS for 500,000 values including the
  input-width property-reflection allocation. Do not call chunk size total RAM.
- `test:backups:account-profile` also creates/reads/deletes a 150,001-value ordinary
  Thing through production handlers in its disposable replica, retains a v2 copy,
  removes its source and first vault, then checks exact offline content. The
  selected-record capture interval does not claim whole-account readiness or a
  physical 100 GB/100 TB backup.

### Reviewed ordinary graph execution and execution holds

- Build Remix, then run `pnpm --dir remix run test:content-execution:built`.
  Both compiled manifest handlers must return origin-scoped JSON with the four
  current execution/read contracts; all four compiled docs routes must agree.
  This clean synthetic runtime uses only an unreachable loopback database URI
  and does not establish installed-app acceptance.
- Run `pnpm --dir remix run test:backups:ordinary-restore`. Its owned replica
  uses real signup/Action Request handlers and canonical Things utilities;
  no fixture content is inserted through Mongo. Confirm source content and
  first vault loss and original-session revocation, exact independent
  content/geo/schema/hierarchy readback through the owned local vault,
  cyclic Action remapping, immutable intent resume, child-process death after
  a committed effect, and retry without duplicate writes or overwritten edits.
- Require null/missing/outside-owned/non-folder parents, unsupported media or
  managed families, unresolved references, unmapped same-key destination aliases,
  HTTP payload references, outside Data parent links, changed review/capabilities, stale
  destination, wrong actor and revoked-session replay to refuse safely.
- Interrupt after intents and after all effects but before completion. Read
  durable planning/restoring counts; verify every restored executable surface
  remains held. Exercise ID, key, child, shared and real browser preparation.
  A user mutation after current-state verification must advance the epoch and
  refuse completion; a later retry preserves that user change and activates
  only after the new exact completion effect.
- Run `pnpm --dir remix run test:content-execution:browser`. At desktop/mobile
  sizes inspect the actual held/released render, scroll to the end, and exercise
  nested pseudo/local/server actions, source loads, native/upload controls,
  pending confirmation, delayed callbacks, release and retained draft state.
  Synthetic browser APIs are not the real-replica or installed-app proof. The
  full GenericThingPage selected-origin route and cached read-refresh path still
  need installed/real-app acceptance.
- Keep whole-account readiness false. This phase has no public restore endpoint,
  complete account restore workflow/folder badge, managed/file writers, live
  provider durability, installed-app acceptance or measured large-volume proof.


### Generic Thing Schema refresh and revoked dependencies

- Run `test:content-execution:browser` for actual restoring inheritance plus quiet
  verification: draft DOM/value/focus survive; links, Enter, form submission,
  saved/pseudo/native controls and captured callbacks remain fenced. Quiet
  verification must not claim restoration or relax an actual ancestor hold.
- Build the client and a compiled middleware API (`pnpm --dir remix run
  build:client`, then `NITRO_PRESET=node_middleware pnpm --dir remix run
  build:server`), then run `pnpm --dir remix run test:content-execution:route`.
  Prerequisites are `mongod`, `mongosh`, `npm --prefix MCP ci`, and the
  Playwright Chromium runtime (`npm --prefix MCP exec -- playwright install
  chromium`), running as a regular OS user with Chromium sandbox support. The
  fixture owns Mongo 28166 and HTTP 28167 with normal browser networking.
  An explicit `THINGTIME_ROUTE_TEST_SERVER_BUNDLE` may select a verified compiled
  middleware artifact. The harness copies artifacts, owns a fresh replica and
  browser profile, and creates synthetic accounts through the real API. It
  never uses personal app settings, mock API responses or direct DB content.
- On full `/thing/:id`, restore real held content, complete its receipt, and use
  the normal Rename control to trigger a fresh Schema read. Also cover the
  existing Timeline-applied event path. Completion alone is not an automatic
  refresh workflow. Check 390px top/bottom, menu and Rename dialog plus desktop.
- Interrupt a Schema read; retain the existing template/draft inertly. A newer
  read must supersede delayed success/error. Revoke a foreign Schema's ACL while
  the outer Data remains readable: clear its protected template immediately,
  including after an old authorized response arrives. Current authoritative
  success may release controls; 401/403/404 and invalid/incompatible discovery
  may not. Manifest transport/HTTP/deadline failure includes body interruption.

### Reviewed account file bytes, paths and history (6 November 2026)

- Run `pnpm --dir remix run test:backups:file-restore` against its owned synthetic
  replica and local object store. The runner performs the documented index
  migration/cache drain. No personal account, files, installed app or sync jobs
  are used. Capture through real upload/file/Timeline handlers; current normalized
  links must be reconstructed, never replaced with aggregate-only fixtures.
- Restore over canonical ordinary-created folder metadata. Require exact mapped
  revisions and protected completed provenance; refuse unrelated/active folders,
  stale roots/capabilities, incomplete history, missing/cross-file parents and
  unsupported snapshots before dependent byte publication.
- Remove source object bytes and the first vault, revoke the source session and
  retain an independently copied sealed vault. Compare exact API hierarchy and
  current/historical content, exact-version ETags/range bytes, renamed/moved
  metadata, shared/named branch heads and same-file parents. Check empty files
  and inert symlink target bytes without resolving their targets.
- Interrupt after a committed retained-version effect and retry the original
  immutable operation. Audit receipts and imported source events must not
  duplicate. Completed replay after vault loss preserves later owner edits.
- Inject a current owner edit after bounded verification and revoke the current
  destination session before completion. Both must refuse stale release while
  preserving the owner edit. Do not confuse source-session revocation with
  destination-session authority.
- Run `test:backups`, `test:files`, focused cloud transport/content-gate/managed
  placement tests and `test:api-capabilities`. Cover final-fingerprint failure
  before upload admission, account switches between staging calls, signed PUT
  stalls, cancellation and errored response-body cleanup. Include real-shaped
  moderation Dates/provider diagnostics without exporting them.
- This internal worker phase is not a complete account restore/jobs/UI workflow.
  Live object-provider durability, History audit grouping, final signed/installed
  acceptance and measured large-volume behavior remain independent gates.

### First-party backup workspace and durable dispatch

- The builtin schema projection contract must pin `backup-job` and
  `backup-job-event` to empty public fields while preserving protected generic
  read/write/export refusals. Run `builtinSchemaProjection.test.ts` and the
  protected coordinator cases in `backupJobs.test.mts`.

- Run the catalog/path and dispatch regressions: duplicate basenames in distinct
  nested folders, 75-level retained ancestry across fresh units, corrupt sidecars,
  revocation, stale first-page jobs, transient authority outages across two
  scheduler drains, and late scheduling receipts with the original attempt ID.
- Run `corepack pnpm --dir remix run test:backups:workspace` (builds the compiled
  middleware first) for
  disposable real HTTP/API/replica/Chrome acceptance at Mongo28175/HTTP28176.
  It owns its account, independent local store, browser profile and cleanup;
  networking remains normal. Desktop/mobile use the actual adapter, shared folder
  picker and account Builder transport. Compare restored current/historical
  bytes and ordinary content independently, then save/reload nested Builder
  text and controls. Do not substitute synthetic composition for this gate.
- Keep source, isolated local provider, deployed Workflow/cron and actual S3
  acceptance distinct. An SDK scheduling receipt is not an executed first step;
  an executed first step is not provider recovery proof. An unavailable worker
  blocks admission, while configured/unverified execution can confirm itself
  through the first ordinary snapshot, review or reviewed restore admission.

- Embedded `ThingsPage.locationPicker` must ignore the containing URL's device
  selection/view query while preserving that URL and its sync drafts. Open the
  picker from a normal device Sync & Backup entry, select an owned folder, confirm
  exact timeline revision, then cancel/reopen and reload the outer device page.
  The embedded slot must never recursively render device details.

- Compiled Nitro H3 requests must be reconstructed from public URL/method/headers
  and body stream when adding a deadline signal; native `new Request(h3Request)`
  fails Undici private-state branding. Smoke the built workspace GET refusal and
  normal authenticated POST body path, retaining abort/deadline semantics.

### Native indexed feed idle wake — 2026-11-07

- Run `node --import tsx --test app/fileSync/streamingIndexRecovery.test.ts
  app/fileSync/streamingIndex.test.ts` from `remix/`, then `test:file-sync`.
  Hold a publication after indexing: require a live 25-second native read,
  no repeated two-second reads, continued native delta delivery, and immediate
  finish when the durable consumer drains. Delay a false durable-read result
  across consumer completion and require another readiness check without a tick.
- Stop while both the native read and readiness wait are held: both owned
  signals must abort, preserve the original Stop reason and make no new calls.
  Drain buffered pages before waiting; retain folder-identity-only backoff,
  immediate authority failures, generation/cursor validation and the mandatory
  read after a refused finish. A concurrent native revision must survive finish.
- Re-run the canonical healthy mixed fixture on the final installed app and
  compare native `scan-changes` counts and first-file startup attribution with
  its retained baseline. Unit fixtures do not prove installed startup speed;
  preserve native watcher, uncached admission and current authorization checks.


### Two-way startup compound path observation (2026-11-07)

- On a negotiated Mac access 1.21.0 host, prepare an early candidate and its
  immediate parent through one `observe-path` request. Confirm two fresh native
  identity calls total, complete ordered observations and unchanged policy.
- Change saved settings before dispatch; revoke identity/grant, cancel, expire
  a queued request, or change network/charging during the request. Refuse the
  observation and retain original operation IDs; no effect may use stale data.
- On an older host retain strict separate context/inspection. Compare the
  matched synthetic healthy/recovery fixture's real first upload body,
  scan-to-first-read, native request count and union admission waits. Keep
  5,000,000 B/s scan/transfer and 15% CPU unchanged; verify all byte hashes,
  recovery receipts, no duplicate effects and strict checkpoint convergence.
  Fixture evidence does not establish personal-folder or installed-GUI transfer
  acceptance. Never add grants, resume Home or touch personal files for this test.

## Device root folders and backup entry points

- [ ] Negotiate `api.devices` 1.16.0 and `api.devices-folders` 1.0.0 on the
  selected origin. GET root references before upload without creating folders;
  Show Folder opens an existing normal folder while the device is offline.
- [ ] In the bundled desktop renderer, open **Show Folder** from the device and
  its Things context menu. Confirm it negotiates with the selected API and opens
  an existing folder read-only when the origins differ. Change the selected API
  while the first read is in flight. Confirm the old result does not create or
  open a folder.
- [ ] On new native and remote drafts, show `Device / Files / Photo Library`
  (or selected source label), Change and searchable/paginated private paths.
  Another owned device is selectable before any completed upload. Save uses
  ordinary private folders and does not start a transfer. Preserve existing
  remoteFolderId, native grant ID, drafts, pause state and other cards.
- [ ] Retry lost replies and concurrent same-connection saves: same IDs, one
  root/Files/leaf, ordinary parent relationships and exact readback. Different
  device/origin/owner/plane/connection identities remain separate even when
  labels match. Foreign/shared/replaced roots and malformed IDs are refused.
- [ ] Rename a root/leaf, move a child, and delete a root. Reuse identities and
  current names; never silently move surviving data or overwrite an unrelated
  deterministic-ID occupant. Moved children need explicit destination selection.
- [ ] Collapsed saved cards expose Start backup/Pause/Resume/Retry and inactive
  errors; optional settings stay collapsed. A configured paused connection
  stays paused on Save/open. Explicit Start/Resume CAS-unpauses only that saved
  connection, verifies its confirmed response and fresh readback, then starts.
  CAS refusal, uncertain save, identity changes or retained selected drafts must
  prevent admission; unrelated Home/other connections and draft bytes stay unchanged. Photo Library uses its virtual label,
  while native folders preserve their absolute source path.
- [ ] With exact retained local automatic setup, matching saved revision/policy and strict-capture attention job, an active same-account/device transfer shows the previous unknown failure and a pending automatic check without routine Retry in both the collapsed card and selected editor. Keep Recovery details and the option to keep saved settings. An actionable folder-access, cloud-authorization or write-approval failure retains its control; missing/stale proof, Pause, foreign lane or idle transition restores ordinary attention/Retry. Check at desktop and 375px widths.
- [ ] Root Things shows one Device card and hides only its exact managed folder
  duplicate; search and folder-only pickers still find it. The compact native
  Device setup link opens pairing/grants without an invented device ID or a
  full configuration card on root Things.
- [ ] At desktop and phone widths, open Change, search and page folder choices,
  scroll the whole screen, exercise errors/retry and edit individual destination
  label/path/button/option-template and quick-action/error blocks in Builder.
  Save/reload retains layout and current scope; identity changes immediately
  clear prior account labels and errors. Cancellation stops ancestry traversal;
  offline/API failures retain prior rows and expose a retryable error.

Focused automation: `node --import tsx --test app/fileSync/deviceFolders.test.ts
app/components/Devices/syncFolderCardBlocks.test.ts`; capability suites;
`node scripts/test-remote-device-sync-ui.mjs`; compiled/disposable real API:
`node scripts/test-device-sync-control.mjs .output/server/index.mjs
<path-to-mongod> --device-folders` from Remix. Synthetic fixture/browser evidence
does not establish personal Photos uploads or physical-device permission.

Explicit paused-start regression: `node --import tsx --test
app/fileSync/configurationStart.test.ts` and
`node scripts/test-explicit-sync-start-ui.mjs` cover selected-only CAS resume,
unknown save outcome, CAS refusal, draft arrival/retention, identity withdrawal,
no cross-connection mutation and collapsed Start at desktop/phone widths. The
compiled device-folder real-API fixture also verifies pause-only PATCH/CAS and
private readback while an unrelated Home fixture remains paused.

- [ ] For the selected paired iOS device without a compatible native resource
  capability, show iOS-managed/unavailable CPU, scan and rate policy/telemetry.
  Hide device targets, disable connection limit edits, retain saved limits and
  drafts, and allow explicit Start with no limits. Never infer Mac defaults or
  a 512 MiB native indexer budget from missing readings. The iOS browser fixture
  deliberately supplies stale policy-like readings to verify they stay hidden.

## iOS LiDAR capture and explicit Things save

- Recover a valid sparse archive larger than 6 GB and compare frame counts and
  original bytes. Inject an invalid early header and interrupt before the first
  frame commit: neither may produce a successful 5,632-byte empty scan. Original
  `scan.tar` stays unchanged; valid partial recovery uses `scan-recovered.tar`.
  Retry must address the selected scan even when another completed scan exists.
- Start on a physical LiDAR device and verify the first camera frame is saved
  without terminating the app. Run `LiDARCaptureTests` with mixed Core Video
  attachments: string matrix/primaries, numeric gamma, a real color space and
  an unsupported opaque value must survive the writer/TAR/plist path. Check
  that the color-space name and ICC profile retain their original bytes.
- Open **Scan — Open LiDAR Scanner** in the native drawer; repeat through an
  editable web scan action. On a LiDAR device, verify Start requests camera
  access, Finish retains the original archive locally and creates a private
  File Thing, and its downloaded bytes match the local original.
- Inspect the archive manifest and representative depth/confidence buffers,
  image planes, camera calibration/poses, feature points, meshes and dense point
  cloud. Check actual availability and partial/error markers; do not equate
  visual mesh output with preservation of the raw public ARKit data.
- Deny camera access and use an unsupported device: show a useful state without
  starting capture. Verify VoiceOver labels, large Dynamic Type, safe areas,
  drawer scrolling and all controls at narrow and landscape sizes.
- Interrupt capture or run out of device storage: preserve partial data and
  report the reason. Go offline after capture; reconnect and retry using the
  same scan ID. Reopen after process termination and verify one cloud File Thing,
  unchanged archive bytes, and preservation of the local original.
- Switch account, destination or data plane during capture/save: stop effects,
  preserve the original local ownership, and expose no previous-account status.
  Attempt a cross-origin/iframe bridge call and an external callback/deep-link
  injection: no scan or upload may be authorized.
- Open the Safari handoff with matching and mismatched origins. It opens controls
  only, uses the app's verified account and never silently starts the camera.
  Simulator and synthetic transfer checks are not physical sensor acceptance.

## Thing metadata and file sizes

- Run `pnpm --dir remix run test:thing-metadata` and
  `pnpm --dir remix run test:thing-metadata:integration`. The latter provisions
  a disposable replica, synthetic accounts and local attachment storage; it
  must not load production credentials or use the user's database.
- On desktop and narrow mobile Thing pages, compare File data against downloaded
  attachment bytes and Thing data against the canonical UTF-8 JSON payload.
  A 5,632-byte attachment displays 5.63 KB, independently of its small JSON
  record. Unknown attachment sizes must remain unavailable rather than zero.
- Expand Details, follow the metadata reference and its source link, scroll to
  the bottom, and edit nested labels/buttons through Edit metadata layout.
  Save and reload; each block remains independently editable.
- Reorder object properties: source hash and metadata identity remain stable.
  Change values or array order: the hash changes and the same reference rebuilds.
  Check concurrent saves, source deletion, private/public revocation, another
  account and hidden-link access. Metadata must never grant access to its source.
- Check JSON-only, failed/retried refresh and account/origin changes. Keep good
  same-account measurements during a transient refresh; clear inaccessible data.
## Thing storage and device copies

- On desktop and narrow mobile, open Storage from a Thing page and from its
  context menu; scroll to the bottom, open every choice, edit a nested label
  and control in Builder, save and reload.
- Keep an owned JSON Thing and a real file on this device. Independently compare
  the downloaded bytes and hash, reload offline, and verify the retained data.
  Switch accounts and verify no prior account's data or status appears.
- Pause automatic cloud sync, edit enrolled JSON, and verify the cloud copy is
  unchanged. Re-enable sync, read the exact Thing back, and test a lost reply
  and a conflicting cloud edit without dropping the local pending change.
- Select Cloud and this device, then use a second independently paired device
  or browser installation. Verify catalog access without an automatic original
  download; explicit online opening remains available.
- Select Cloud only. Verify exact cloud identity and bytes before local release.
  Interrupt an upload, modify local bytes, reverse the policy during transfer,
  revoke access and simulate quota/fingerprint errors. Each must preserve the
  last good copy or pending edit and offer an accurate retry state.
- Exercise existing folder sync: policy exclusions must not become cloud Trash,
  false copy receipts, unrelated-file stalls or repeated automatic downloads.
- On an installed iPhone build, keep/open a real File and retry a known LiDAR
  archive. Verify its exact receipt and local fingerprint before cloud-only
  removal; retain and disclose any unuploaded recovery original. Photos,
  picker files and user exports must remain untouched.
- Prepare and stage a multi-gigabyte LiDAR archive while sampling resident
  memory. Growth must remain bounded across the entire archive, with exact
  fingerprints and unchanged original bytes. Keep simulator/build evidence,
  a physical app exit, and an actual iOS crash/termination report distinct.
- When a saved sync run stops with an uncertain publication, expand Progress → Recovery details and check the exact reserved operation/file identities and dispatch/receipt evidence. Verify the read leaves the journal reservation intact, exposes no source path or bytes, and is cleared when the account or run changes. A missing cloud receipt alone must not retire an in-flight operation.


### Google saved-service actions

Use the focused `googleServiceRequests.test.ts` and `namedServiceActions.test.mts`
suites, then Connections, capability, and compiled manifest smoke checks. In a
task-owned isolated browser, verify editable resource-ID controls, complete
results, next-page behavior and clearing across connection/account changes at
desktop and mobile sizes. Real acceptance separately uses each service's
selected Google grant: Drive/Gmail/Calendar/Contacts first and next pages; Docs
and Sheets known IDs. Verify a foreign ID, missing scope, consent cancellation,
expired-token refresh and removal/reconnect isolation without changing siblings.
Enable the service API in the authorized Google Cloud project before calling it.


Google service compatibility regression: serve a newer frontend manifest and an
older proxied `/api/v1/capabilities` at the same selected origin. Named service
actions must stay unavailable, without following foreign authority URLs. After
coherent API contracts are served, resource reads and opaque next-page actions
must work. Also reject a metadata-only Connections 2.2 server for service
projection, which requires 2.3. Retain both actual preview manifests separately.
### Browser assertion AppID compatibility

Run the passkey/provider/client and extension suites, then
`THINGTIME_TEST_PLAYWRIGHT_MODULE=<installed-module> node browser-extension/test/appid-browser.mjs <evidence-dir>`.
Also run `browser-extension/test/appid-extension-browser.mjs` with the same
Playwright settings. It loads the entire packaged MV3 extension with a loopback
synthetic provider, checks real content/runtime messaging and popup cleanup, and
independently verifies the resulting ES256 signature. Browser binaries may be
selected with `THINGTIME_TEST_CHROMIUM_EXECUTABLE`.
The isolated synthetic Chromium fixture must preserve AppID through serialization,
return appid:false, verify the real ES256 assertion independently against the
ordinary RP ID, and delegate an unsupported cross-site request unchanged. Include
an AWS-shaped signin.aws.amazon.com request with an aws.amazon.com AppID path,
unchanged RP/allowlist/discouraged UV, parent/sibling hosts and same-host ports.
Reject credential-bearing/HTTP/cross-site/public-suffix/fragment/malformed AppIDs,
ICANN/private suffix tenant escapes (co.uk, github.io and s3.amazonaws.com), unknown or
mixed extensions, registration AppID, wrong RP and excluded credentials. Preserve
fresh verification and reject changed request/session state. A newer frontend
with an older active API must refuse before any vault operation and permit a
fresh compatible retry. Real relying-party acceptance, installed extension
reload, provider selection and device presence remain separate checks.

### Password workspace and imported field editor

- Run `pnpm --dir remix test:passwords` for typed property round trips, preservation,
  numeric precision/duplicate-key fallback and private display projections.
- Run `pnpm --dir remix test:passwords:editor-ui -- <evidence-dir>` with an installed
  Playwright module/browser selected through `THINGTIME_TEST_PLAYWRIGHT_MODULE`
  and `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Check desktop and phone save/readback,
  ordering, private source/attachment relationships, nested Builder text selection,
  layout save/reload, overflow and zero generic Action calls. Fixtures use synthetic
  route-backed storage only. Do not report this as production-vault acceptance.
- On the intended deployed account separately verify imported source data and real
  attachments through encrypted save/export/reimport; preserve the original vault
  until checked. Native passkeys and provider sign-in retain their own acceptance.
### Facebook saved-grant diagnostics (11 November 2026)

- Negotiate `api.connections-diagnostics` 1.0.0 and `api.connections` 2.2.0 on
  the intended origin. In the exact owner's browser, navigate the documented
  diagnostic GET with its connection ID and expected owner. Verify a private
  no-store JSON response, actual grants or explicit unknown, minimal posts and
  individual optional-field statuses. Named identity-only and default account-only
  connections must make no posts requests even with user_posts on the saved
  token; retain actual permission metadata and mark content checks skipped.
  Compare successful posts with the normal
  selected feed; an empty successful probe is access evidence only.
- Verify default and named callback grants independently: declined user_posts
  is absent; failed/malformed permission verification stays unknown. Legacy
  hardcoded scopes never count as granted. Preserve content and existing grants.
- Wrong owner, service principal, wrong origin/environment, expired grant and
  removal/reconnect during inspection must fail closed. Inspection must never
  refresh/migrate credentials, sync content, follow provider pagination or emit
  tokens, raw errors or post content. Run Connections and capability suites and
  the compiled Connections manifest smoke after the canonical build.
### Personal Claude saved-model effort

- Console diagnostics: synthesize known billing, spend-cap, model-access and
  unsupported-parameter SDK envelopes and verify fixed messages in streamed
  events and saved outcomes. Unknown messages, request echoes and recognized
  prefixes with arbitrary suffixes remain generic; no credentials, provider
  bodies, headers or request IDs enter errors or logs. Preserve HTTP status,
  existing fallback policy and the selected connection. Negotiate reply 1.23.2;
  synthetic classifications do not establish the cause of a real rejection.
- Facebook diagnostics: exact Graph origin, HTTP 400, numeric code 200 and
  subcode 2069030 show fixed New Pages Experience endpoint/account copy; other
  statuses/codes and ordinary denials keep existing mappings. Confirmed
  `user_posts` stays independent, `posts` remains `permission-denied`, optional
  probes skip, and arbitrary upstream text/credentials never appear.
- The Console SDK streaming fixture must run a saved `claude-haiku-4-5` connection
  with inherited High effort and assert the actual HTTP request omits effort and
  thinking fields, keeps the exact model and credential, completes one response
  and never reads the shared-provider waterfall. Verify a supported Opus effort
  remains unchanged and custom-model tuning is preserved.
- Negotiate reply 1.23.1, then repeat the authorized minimal live Haiku prompt on
  the selected personal connection. Verify a real reply and BYO attribution;
  synthetic SSE acceptance does not establish live provider acceptance.

Personal provider reply negotiation regression: a newer frontend advertising
reply 1.23.1 with an older same-origin active API 1.23.0 must refuse omitted or
explicit personal providers before POST. After active API 1.23.1 is available,
retry must send exactly the selected provider. Preserve separate credits,
device and ChatGPT-plan requirements.


### Encrypted password attachment browser downloads

Run `node remix/scripts/test-password-file-download.mjs <evidence-directory>` with
the existing Playwright/browser executable overrides when needed. It uses the
real password attachment UI and client decryption with synthetic encrypted bytes
from a second HTTP origin: missing GET CORS must show the inline error; allowing
only the exact fixture origin must produce a download whose bytes and SHA-256
match the source at desktop and mobile widths. This does not prove production
bucket configuration. For deployed acceptance, upload a synthetic attachment,
reload, download and compare its bytes. Inspect HTTP status/CORS errors only;
never print the file-download JSON, encryption metadata or signed URL.

### iOS ordinary folder backup upload limits

- Negotiate independent native upload-policy support and selected-origin v5
  Things/update/transfer-admission contracts before saving or dispatching. An
  older host must retain the draft and refuse before any upload mutation.
- On device, folder and saved Backup config cards, independently edit upload
  speed, units and hourly allowance. Save/reload and select nested text, numeric
  input and unit blocks separately in Builder at desktop and phone widths.
- Begin with nonempty saved limits, edit speed then hourly allowance (including
  clearing it), repeat unchanged unit events and Save twice. Native readback
  must match every displayed draft value. A v5 iOS Backup retains its direction
  and policy when all limits are blank; unsupported direction changes stay disabled.
- Compare actual native bytes/timing for concurrent configs against strictest
  device/folder/config caps. Include Photos plus folder workers, retries, partial
  failure, cancellation and relaunch. Editing limits must preserve consumed and
  uncertain usage. Historical unattributed part bytes count conservatively.
- Exhaust a rolling-hour allowance, verify its exact persisted deadline and
  automatic resume; an allowance below one provider part remains an actionable
  wait and retains the pending original. Explicit Pause must prevent resume.
- Stop the host after one accepted multipart part, retain its upload/operation
  IDs, and resume the same file across allowances that each fit only one part.
  Provider-confirmed parts must not be PUT again; compare each part hash and the
  final full file hash. Test malformed/unavailable proof, expiry/revocation after
  provider awaits, owner/session change while a verified-part reply is delayed,
  and legacy signing without lookup opt-in. Verified skips add zero new payload
  bytes and never refund prior consumption or uncertain usage.
- Change only upload policy on an existing interrupted Backup job, reload, and
  verify old plan receipts and completed cloud copies survive without duplicate
  publication. Direction, destination, network and security edits stay guarded.
- With multiple configs on the same device, a runnable config must not cause
  policy edits to restart completed, paused or attention admissions. Only
  runnable/scheduled admissions participate in automatic policy recovery.
- Run `uploadPolicy.test.ts`, `photoSettingsRecovery.test.ts`,
  `mobileFolders.client.test.ts`, `syncJobJournal.test.ts`, the native
  `NativePhotoTransferPolicyTests`/`NativeFolderUploadPolicyTests`, and
  `node remix/scripts/test-folder-upload-limits-ui.mjs`. Real native byte and
  installed-device acceptance are separate from mocks and test-bundle builds.

### Incremental Photos source index (12 November 2026)

- At terminal or resumed nonempty nil progress, retain the last actual indexed
  item and counts. Empty/new-pass state resets it; matching same-run history can
  restore a pre-fix journal. Count and retain the first item of a restarted pass.

- Negotiate transfer-admissions1.8.0 on the exact origin; older origins retain
  the outbox and report unavailable indexing. Discover the newest asset and
  inspect the private server index before any original publication.
- Restart with an uncertain metadata reply; require the exact same page/request
  identity, one charged observation per resource, and no duplicate file/Timeline
  revision. Exercise unavailable cloud/read originals and subsequent recovery.
- Page a growing scan using its discovery watermark; appends and status updates
  preserve cursor progress. A pass change explicitly invalidates the cursor.
  Partial metadata and missing records never seal a complete scan or claim zero
  unknown resources. Separate local discovery from cloud acknowledgements.
- Verify wrong device/owner/origin, Pause, revocation, config revision, destination
  privacy and quota failures refuse metadata writes. Owner reads remain private
  and available after Pause/expiry. Old unstamped saved copies are unknown until
  a verified same-scope already-backed check establishes proof without uploading.
- Discard a multi-page index, retry cleanup, and reject late writes to its
  tombstone. Delete a disposable configuration through the canonical API and
  verify index children and their accounted bytes cascade without orphaning.
- Run native outbox/discovery tests, parser/manifests and built HTTP transfer
  fixture. Simulator/build evidence does not establish physical background work.


### Relational collection scale acceptance — 2026-11-12

Save more than 100 selected app Things,
20 database endpoints, 10 deployment links and 50 path rules through the real
API with isolated identities. Check secret redaction, duplicate refusal,
authoritative empty migration, unavailable vault key, revocation and rollback.
Create subspace definitions above the old limits, edit individual fields,
reload all four families and verify byte accounting/ownership/deletion. Pin
more than five posts and exhaust feed cursors without duplicates or omissions.
Inspect consent paging and subspace moderator forms at desktop/mobile widths,
including loading/retry, selection preservation and bottom-of-page controls.

### Compact devices and explicit scan library saves — 2026-11-12

- At desktop/mobile widths, confirm Things breadcrumbs have no LiDAR panel,
  Device setup or Unfiled files button. Reach LiDAR scans and Unfiled files from
  the touch/keyboard and background menus; reach Show Folder from the device menu.
- Fresh device details start with all sections collapsed. Expand every available
  section and menu, scroll to the bottom, and check focus, wrapping and overflow.
  Preserve deliberate remembered choices and account isolation.
- Paired and unknown native status hide Device setup. Unpaired/pending/revoked
  status shows setup below its device card (a compact This device entry when no
  registered item exists); successful pairing hides it immediately.
- Compare location rows with an independent authorized API read. Initially show
  the newest ten; inline Show more immediately below the list appends ten more
  without duplicates and disappears at the end. Test filters, refresh, failure,
  retry, and identity/device changes during reads. Preserve all stored history.
- In the dedicated LiDAR page, inspect device and unsaved/partial scan Things.
  Exercise Save to Thingtime via both button and context menu. Device only must
  survive restart with no cloud write; Cloud must save the exact chosen scan and
  verify the File/attachment receipt. Preserve originals and prior explicit
  upload intents; old hosts must show the update requirement.
- Physical LiDAR iPhone/iPad acceptance covers capture, device-only restart,
  cloud save, cancellation and account changes. Simulator/fixture checks do not
  establish sensor capture or real upload. Edit a nested label/control in Builder,
  save/reload and recheck its behavior independently.

- Focused rendered regressions: `cd remix && node scripts/device-details.browser.mjs`
  and `node scripts/lidar-scan.browser.mjs`. These use isolated Chromium with
  synthetic HTTP/native data; keep their evidence separate from deployed data
  and physical LiDAR acceptance.

## File media and in-app PDF regression — 2026-11-13

- After `pnpm --dir remix run build:client`, run `pnpm --dir remix run test:file-media:production-build`: the actual Vite chunks must retain the called PDF worker initializer and render a synthetic PDF using the real self-hosted module worker under production CSP. Source/esbuild-only fixtures cannot establish bundler initialization.

- Run `pnpm --dir remix run test:file-media` and the shared-media unit tests.
- In Names and Previews grid modes, open a synced PNG/JPEG and video: thumbnails
  must use the bound original bytes; detail and quick look must show media, with
  no duplicate raw data preview. Explicit custom render Components still win.
- Open a canonical PDF and an older octet-stream attachment detected as PDF.
  At desktop and iPhone widths, navigate next/previous, enter a page number,
  zoom, Fit width, open page text, Download and scroll to the bottom. Controls
  remain reachable with visible keyboard focus and no page-level overflow.
- Refused/missing bytes, stale versions and malformed PDFs show one inline
  error with Retry/Download. Account, Character, origin and file-version changes
  must destroy old render/read tasks; no prior private canvas may survive.
- Verify the actual deployed user file against its canonical attachment page.
  Synthetic browser fixtures prove component/PDF behavior, not live ACL/storage
  access. Verify self-hosted worker/CMap/font/WASM assets in the build output.

- Select a PDF toolbar button and page field independently in the Builder,
  edit the label/style, save/reload and verify page navigation still works.
  The isolated fixture exercises the actual element renderer and selection
  callbacks with browser-local saved blocks, distinct from real API persistence.
- A PDF larger than the initial 256 KiB chunk must request later pinned ranges;
  verify Character headers/query selectors, exact ETags and refusal/retry.

### Commander Rust stdin pipe recovery — 2026-11-13

- Run Commander daemon search and filesystem-indexer regressions. Close a real worker's stdin while it remains
  alive: EPIPE must reject every pending request, remain handled after retirement, and allow a replacement worker.
  Buffered old stdout/exit/error events must not settle or fail replacement requests; Rust search failures must
  preserve deterministic local search. Verify the installed signed daemon stays healthy and serves real searches
  after recovery, with bounded worker restarts and preserved settings. See `Commander/docs/TESTING.md`.


## Protected Branch health diagnostics — 13 November 2026

- [ ] On public production, select Branch in the Status footer; confirm its actual branch target is retained and normally reachable while protection is off.
- [ ] With a controlled exact-platform branch 401/403, verify Frontend, Nitro, MongoDB and Vercel show authentication required without cookies or an automation credential crossing the proxy; unrelated targets remain unavailable.
- [ ] Reject redirect responses, never follow a login redirect, and stop stalled response bodies plus legacy fallback within one 3.5-second deadline. Run `test:api-capabilities`.
- [ ] Inspect status labels and refresh controls at desktop/mobile widths, scroll top to bottom, and confirm no clipping or overflow.


## Built gateway harness compatibility — 13 November 2026

- [ ] Build both client and server before `test:environment-gateway:acceptance`. Confirm instrumentation resolves the MongoClient exported by the actual Nitro driver bundle (factory, default or namespace), with a callable connect method; never substitute a separate driver copy for command evidence.
- [ ] The manifest check must accept compatible `api.environment-gateway` updates from1.2.1 while rejecting older or breaking-major versions. Preserve actual API registration/cookie/write/promotion/rollback checks and the zero follower Mongo dial assertion.

- [ ] ACL validator provisioning: on an isolated replica with an API-created
      administrator, run `agent-reporting-acceptance.mjs --acl-provisioning`.
      Anonymous/non-admin calls fail, repeated Dry run leaves missing protection
      pending, Run provisions and repeated Run is idempotent. A custom data plane
      fails before lease/provisioning. Grant/read/revoke works through the real
      API afterward. Run authenticated DDL lifecycle acceptance separately to
      verify independent validators survive and denied metadata/DDL access returns
      only closed stage/category diagnostics, with no false readiness or secrets.

- [ ] ACL provisioning diagnostics: authenticated DDL refusal retains numeric
      MongoDB code 13 and only server/Unauthorized labels. Unknown server codes
      stay unclassified; arbitrary names, string/negative/non-integer/out-of-range
      codes, messages, nested causes and command bodies must never reach public
      migration failures or saved diagnostics. Preserve actual origin/account and
      inspect readiness before retrying any uncertain provisioning attempt.


### Protected frontend SSO diagnostics (2026-11-14)

- [ ] With status-origin overrides absent, check current custom preview aliases and remote selected targets: a bound Vercel SSO 302 must show authentication required while remaining not ready; do not forward cookies or bypass credentials.
- [ ] Compare with a public frontend shell (ready), an outage (unavailable), and actual Nitro storage readiness (preserve its independent degraded state).
- [ ] Refuse foreign/duplicate/unbound SSO locations and all other redirects without following or consuming them. Preserve the 3.5-second header/body/fallback deadline.


### Private platform scheduled reporting

- Create a root account and a named Character through the normal account APIs;
  retry the same Character request and confirm one identity. Conflicting handles
  or a changed handle on the same request must refuse without another account.
- As an administrator, link the platform root, select its active Character and
  an owned private audience group in Admin settings, then save and reload.
  Check separately selectable nested labels, controls and fields in Builder,
  desktop/mobile layout, scrolling and focus, conflicts, errors and retry.
- Keep a dirty same-account draft during refresh; switch account or origin while
  a request is pending and confirm protected content and stale writes are cleared.
- Observe a real automatic scheduled invocation. Read started and terminal posts
  by exact ID as the Character and an audience member (including implicit group
  owner); refuse anonymous and unrelated viewers. Verify the renderer after reload.
- Verify the saved delivery receipt and scheduler timestamp independently. Manual
  administrator requests must not masquerade as automatic executions; do not
  infer a queued worker or email delivery completion from HTTP success.
- Retry an identical event without a duplicate post. Disable reporting or revoke
  Character/account/group authority and verify subsequent publication stops.
- Run the built-server disposable fixture `node remix/scripts/platform-reporting-acceptance.mjs`
  and the editable UI fixture `node remix/scripts/test-platform-reporting-ui.mjs`.

### Platform reporting administration

- [ ] In Settings → Admin, configure scheduled invocation reporting with the owner and Character usernames and a private audience group. Verify exact profile resolution, required expected-actor checks, saved revision and independent reload. Disabled/unconfigured status must remain explicit.
- [ ] At desktop/mobile widths, edit owner/Character fields, reload without losing a dirty draft, simulate a concurrent saved change and use the explicit saved-configuration reset. Select labels, inputs and group options separately in Builder. Scroll top to bottom with no overflow.
- [ ] Create a private audience group, including an uncertain response after a committed create. Reload exact-name groups and select the existing group; retry must not create a duplicate. Change account/origin during profile resolution or saving and verify protected draft state clears and old operations cannot commit.
- [ ] Run `node remix/scripts/test-platform-reporting-ui.mjs <evidence-dir>` with the project's supported isolated Playwright runtime. This fixture uses synthetic transport and does not establish real-account or deployed acceptance.

## macOS incoming Share extension

- Run `pnpm --dir electron run test:share-native` and the Electron suite. Verify
  text/URL/file imports, zero-byte files, Unicode names, path/symlink rejection,
  account/endpoint changes, competing leases and immutable submission retries.
- Verify the final installed signed app and its nested Share extension; confirm
  Thingtime appears in System Settings → Login Items & Extensions → Sharing.
- Run `node --test electron/test/share-signing.test.cjs`. The unprovisioned
  team-prefixed App Group build must omit restricted application/team identity
  entitlements; also launch through the real OS service, since signature
  verification alone does not detect taskgated provisioning refusals.
- Share known text, a URL, an image and multiple files through the real macOS
  sharing service. Compare composer contents and file bytes to the originals.
  Repeat with Thingtime running and closed; repeated delivery of the same UUID
  must focus the existing dialog and must not duplicate a submission.
- Verify actual `NSItemProvider(contentsOf:)` text and image selections remain
  files with their original names and exact bytes, rather than inline text or
  converted previews. Prepare and upload a shared Post attachment on the home
  data plane through the native transport; a custom data plane must retain its
  existing upload destination and must never silently switch to home storage.
- Keep unsaved work in the main window while sharing. Open all three destination
  views, scroll to the bottom, resize narrow/wide, and verify focus, clipping and
  attachment previews. Closing preserves content; File → Resume shared content
  and Saved shares reopen it after relaunch. Switch account/API endpoint while
  open and verify protected content closes before another identity can read it.
- Confirm the normal macOS close button dismisses the share window, the main
  window stays usable, and File → Resume shared content restores it. Share
  multiline plain text with literal markup; Post must preserve line breaks and
  display markup as text rather than interpreting it as HTML or Markdown.
- For publishing/saving acceptance, use a disposable test account and isolated
  backend; read the exact result back through the real API. Failed/uncertain
  submission retries retain the original operation identity and payload.

### Administrator job schedules

In Admin → Scheduled jobs, edit a job’s enabled state and UTC hour, save, reload,
and confirm the stored value. Repeat in a narrow viewport and check an edit from
a stale administrator tab is refused. With synthetic credentials and data, send
two overlapping authenticated scheduled requests after the selected hour. Expect
one execution and one HTTP 204. Check disabled, before-hour and already-claimed
jobs return 204. The weekly digest must remain restricted to Sunday. Verify
unsigned requests never claim a job. A failure after admission keeps the UTC-day
claim to protect irreversible work; inspect run logs before manual recovery.

### Parallel Vercel deployment profiles

- Open Admin → Deployment profiles on Home as an administrator. Add a disabled
  parallel profile using the intended Vercel team ID, project ID and exact test
  alias. Save, reload, edit its name, then enable and disable publication.
  Compare each readback with the protected controller's signed policy read.
- Edit the same profile in two sessions. A stale save must preserve the newer
  revision. Reject duplicate project identities, invalid test aliases,
  impersonated admin headers and signed reads for a different repository or
  purpose. Disabled profiles remain visible after reload.
- Check narrow and wide layouts, editing individual label, field, list and
  button blocks. Switch accounts during a save and check that scoped data
  clears. A disabled test publisher must leave existing domains in place.

- [ ] With the parallel project configured, verify the pilot URL, workload
  identity and preview database using the checks in
  [the gateway runbook](docs/environment-api-gateway.md). Check a wrong project,
  disabled profile, custom database selection and cross-site write remain
  refused. Confirm zero user-configured Vercel env vars and zero pilot crons.
- [ ] For explicit lanes, verify the base, `-dev`, and `-pr-N` aliases report
  their own exact origins, and that preview OIDC cannot enter the production
  authority even with a forged lane header. Disable the saved production lane
  on production and confirm its alias fails closed; restore it only after
  verifying the same immutable project IDs. Check a PR lane still uses the
  shared preview API handlers and database, while production uses the current
  production API handlers. Verify the Admin profile editor loads behind
  same-origin Vercel protection and never sends its cookie to another origin.
