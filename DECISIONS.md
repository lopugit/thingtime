# Decisions

A living log of engineering decisions and the thinking behind them. The point is
not just *what* was decided but *how* — so anyone (human or Claude) picking up
this codebase can predict the call that fits.

---

## Nikolaj Frey — Engineer Decisions

### Recurring principles (the thinking method)

These patterns show up again and again — default to them when unsure:

1. **Single source of truth, no fallbacks.** One way to do a thing. Unified the
   Mongo connection to exactly `MONGODB_CONNECTION_STRING` + `MONGO_PASS` and
   removed the legacy fallback vars — "I don't want multiple var fallbacks."
2. **Determinism over convenience.** Commit lockfiles; pin versions; no floating
   drift between local / CI / prod. (Tracked down a global-gitignore that was
   hiding `pnpm-lock.yaml` and fixed it.)
3. **Functionality cohesion: test == live == direct API.** Seed and test data by
   calling the *real* API (e.g. seed users via the register endpoint), never by
   writing to the DB directly — so a seeded entity and a real one can never
   drift. This is a top-level value (see `FUNDAMENTALS.md` §2).
4. **Consistency across the codebase.** One `thingtime` db, consistent
   collections; no `auth.users` here / `thingtime.things` there.
5. **Security-conscious by reflex.** Caught a connection string with password
   leaking out of the status endpoint; wants secrets stripped, tokens revocable.
6. **Clean git history.** Dislikes squash merges — prefers **merge commits** that
   preserve the individual commits. (We rewrote a squash into a merge commit.)
7. **Wants to be consulted on real forks, with a recommendation.** Likes being
   given clear options + a recommended default, then moves fast.
8. **Verify before declaring done.** Values builds passing and behaviour checked
   live (e.g. confirmed the Mongo status + `.data` endpoints on the real deploy).

### Decision log

**Git / process**
- Merge strategy: **merge commits, not squash** (preserve individual commits).
  A repo *ruleset* was silently blocking merge commits — found and disabled it.
- Lockfiles: **committed** (`pnpm-lock.yaml` tracked), versions pinned to avoid
  skew. Root cause of a `v3_singleFetch` type error was a stale local
  `@remix-run/dev`; floor bumped to `^2.13.1` + lockfile tracked.

**Data layer**
- **One `thingtime` database**, collections `users` / `sessions` / `things`.
- **One Mongo connection source:** `mongodb/config.ts` `getMongoUri()`
  (`MONGODB_CONNECTION_STRING` + `MONGO_PASS`), no fallbacks.
- **Seed via the real API**, not direct DB writes (cohesion, principle #3).
- **Machine telemetry gets a satellite, not a seat in `things`** (2026-09-02).
  The CI control plane (`ci-*` Things, incl. the append-only `ci-event`
  history) had become 99.75% of `things_v2` — 1.82M rows since August, growing
  ~270k/day — and every one paid an entry in each of the collection's 64
  indexes (3.15 GB of index for ~4.5k real content docs, at the 64-index cap,
  wildcard text index tokenizing CI payloads). Decision: keep
  everything-is-a-thing at the DOCUMENT level (same envelope, same
  deterministic shareIds), but give high-volume, short-lived, never-searched
  control-plane rows their own home-pinned physical collection (`ciControl`)
  with a purpose-sized index plan and TTL retention (`expiresAt`: events 14d,
  job rows 30d, runs/deployments/previews 90d, entities never). Storage
  history that is not a transition is not history: a delivery that changes
  nothing on the repository row records no event (it was half of all events).
  `things` keeps only what users read and search. Audit + measurements:
  `docs/architecture/mongodb-index-storage-audit.md`.
- **Indexes are a budget, and dead ones are retired by name.** Five indexes on
  production served fields no code has ever written (a pre-Things data model);
  they are pruned at boot via `RETIRED_THINGS_INDEXES`, v1-era `kind_*` indexes
  are partial on `kind`'s existence, and index files are reclaimed after mass
  deletes by an explicit rebuild migration (unique constraints held by a twin
  throughout) — never by hoping WiredTiger shrinks a file.

**Auth**
- Model: **httpOnly cookie carrying a signed JWT** (`sub`/`jti`/`exp`) **+ a
  Mongo `sessions` record for revocation**, with `Authorization: Bearer` also
  supported for API clients. Wanted JWT *and* revocability — Mongo is the source
  of truth for whether a token is still live.
- **Email required from signup** (anti-spam + user validation), with an **email
  verification flow**. Initially considered email-optional + a localStorage/JWT
  password-reset; reversed it — emails matter from the get-go.
- **Email delivery:** console/dev stub for now, pluggable to a real provider
  later (flow built either way).
- **Signup UI:** a dedicated `/register` form (username, password, then email),
  separate from `/login`.
- **Unverified login:** allowed — `emailVerified` is just flagged; gate
  sensitive actions later. Prioritises smooth onboarding over hard gating.

**Builder performance (2026-12-11)**
- **Builder pages must be extremely snappy.** A saved-search page with 64
  listings and ~1,300 photos took 2–2.5 s per typed letter on an iPhone,
  because every page-state change redrew every component and every row, and
  the text field waited for that redraw. Decision: follow the change-tracking
  and derived-view practices of React and Vue everywhere. The runtime redraws
  a component only for the `query` keys its template reads and keeps `$ui`
  text fields urgent with the redraw in a transition; authors and agents keep
  controls and lists in separate components, filter/sort in the template, and
  keep view-only source inputs in `retainOnInputChange`. Documented as a
  foundational rule (`FUNDAMENTALS.md` §8, `docs/builder-performance.md`,
  `AI_ALL.md`, `/docs/builder/fast-pages`, the Builder endpoint docs).
- **Lists behave like keyed React lists, and every doc is readable without
  JavaScript (2026-12-12).** On the same 69-card page, filters, sorting and
  pagination still blocked the main thread because every row re-rendered from
  scratch, selects and buttons were not transitions, and paging needed the card
  copied into one `ttMap` branch per page (a 93 KB template). Decision: key and
  memoise `ttEach` rows (default `id`), add list windows (`maxArg`,
  `offsetArg`, `pageArg`, `before`/`after` with derived `list` values) and
  opt-in `virtualize`, run every page-state change in a transition, add
  in-page `#id` links, `$ui scroll`/`focus`/`batch`/`toast`, `data-tt-reveal`
  everywhere, per-item state and query `merge`. Agent docs are served as plain
  text (`/llms.txt`, `/docs/builder/<section>.md`, `/docs/template-schema.json`)
  and the HTML docs carry their text for non-JS clients. The wider React
  parity audit and roadmap is `docs/builder-react-parity.md`.

**The local workflow steps bundle inlines JSON (2026-12-19)**
- **Fix the shared bundler, not each JSON import.** In dev, `workflow/nitro`
  loads its steps bundle with Node's native ESM loader. Upstream
  `@workflow/builders` left JSON external and dropped `with { type: 'json' }`
  (vercel/workflow#3157, #4442), so every local step failed, including Lopu's
  replies. A small pnpm patch (`remix/patches/`) inlines JSON, as the
  production build does, so dev and production load the same data the same way.
- **Inline rather than preserve the attribute.** The unmerged upstream fix,
  #3160, only kept the attribute. Our step code also has attribute-less and
  named JSON imports (`import { features } from './generated/inventory.json'`),
  which Node's native loader can never load. Inlining covers every case
  without touching app code.
- **A patch, not a loader hook or a per-file workaround.** `workflow/nitro`
  exposes no esbuild hook and no option that inlines JSON. Drop the patch once
  upstream inlines JSON or keeps the attributes. The regression test
  (`scripts/workflow-step-bundle.test.mjs`) will show whether an upgrade still
  needs it.

**A missing script or build asset is a 404, never the page shell (2026-12-19)**
- **Any path under `/assets/`, and a `.js`, `.mjs`, `.css` or `.map` path at
  the root, under a `_` folder (`/_vercel/`) or under a `public/` folder,
  that has no file gets a plain-text 404 with `no-store`.** Before this, the
  page catch-all answered it with the HTML shell and 200: the browser parsed
  the shell as the script ("Unexpected token '<'"), and the `/assets/`
  route's year-long `immutable` header could pin that HTML in a cache as the
  file. One pattern (`STATIC_ASSET_PATH`) drives both the Nitro catch-all
  (web and the desktop app's local server) and the Vercel route, so the two
  cannot drift.
- **Vercel sends these misses to the Nitro function rather than answering 404
  in the route config.** One code path answers them everywhere, and only
  misses cost an invocation: every real file is served by the filesystem
  route first.
- **The extension rule is a list of places files live, not "any path ending
  in `.js`".** Usernames and slugs may contain dots, so `/profile/john.js` is
  a profile page and must keep its shell. A new `public/` folder that is not
  added to `STATIC_FOLDERS` only falls back to the old behaviour, and a test
  fails until it is listed.

**No Vercel Analytics in the desktop app (2026-12-19)**
- **The desktop app skips the Vercel Analytics script instead of the local
  server learning a fake `/_vercel/insights` route.** Vercel serves that
  script and its beacon only to its own deployments. The desktop app serves
  the same web build from a local server, which answered the script with the
  HTML shell, so every full load threw "Unexpected token '<'" and no visit was
  counted anyway. Gating the `analytics` region on the existing desktop flag
  (`useElectronDesktop`) removes the error and sends nothing from the desktop
  app; web analytics are unchanged. Desktop usage analytics, if wanted, would
  be a separate choice.

**A screen whose code a deploy replaced says so, not "couldn't load your session" (2026-12-19)**
- **When the root error is a chunk-load failure, the error screen says "A
  newer version of Thingtime is available" with one Reload button.** The
  session is fine; the deploy moved on. Before, it showed the session error
  copy, its Try again button (a revalidate, which cannot fetch the missing
  code) and the desktop-connection help. Every other root failure keeps the
  session page.
- **The session probe and its back-off keep running on both screens.** A
  healthy session still reloads the page on the same 30 s to 5 min schedule,
  so a tab left open recovers on its own; Reload is the immediate way.

**The app layout is a Builder page (2026-12-18)**
- **The root draws one Builder page, the Thingtime app; native and Builder
  parts are both blocks of it.** Owner: "Instead of having a layout file with
  all the native React components, it just renders the builder component with
  the ThingTime app. Everything renders the same, like with the native nav,
  and it's switchable to the builder nav. All the components are now defined
  in a builder app, with builder pages, layouts, and component ordering. The
  components are either the existing native components just rendered through
  builder, or they're builder components." `root.tsx` keeps only the
  providers; the layout is `schemas/thingtimeApp/appLayout.ts`, one native
  block per region (every global host, the navbar, the page, the footer and
  the drawer), and frame regions (the shell, the page scroll, the page area)
  wrap their child blocks so the DOM is exactly what the hand-written root
  drew. One registry (`components/Shell/AppLayoutHost.tsx`) maps each region
  key to its component and keeps its gate (popup, password screens, signed-in
  owner) in code. The desktop app always draws the built-in layout; Builder
  Thingtime draws the viewer's own copy (the Thingtime app's `app` page).
  Regions only draw in the root, never inside a page.
- **A saved app layout is repaired, never replaced, when it lacks a region
  (2026-12-18).** Project manager, applying the owner's choice-over-replacement
  rule: "never throw away a user's arrangement. Instead, insert each missing
  new region into the viewer's saved copy, at its built-in position relative
  to its neighbours." `acceptAppLayout` puts a missing region after its
  nearest earlier built-in neighbour (else before the nearest later one, else
  at the end of its frame) and keeps the viewer's order of everything else,
  at draw time. The Builder opens the same repaired copy so what the viewer
  edits matches what they see, lists the added regions, and writes them only
  when the viewer saves (project manager: "Don't write it to storage on
  open"). The "newer built-in version" note and Reset still apply. Only a repeated or unknown region, a viewer block holding a region's
  id, or a layout that throws draws the built-in layout instead.

**Moderation and privacy (2026-12-13)**
- **Moderators only see public and link-shared content.** Owner: "Private
  content should stay private, only content which is accessible via a public
  link (anyone with the link) or publically (public) should be accessible by
  moderators." Admin evidence access follows the Thing's audience, never the
  admin role: a flagged Thing's content is shown only when an anonymous
  visitor holding its link could see it (`moderatorVisibility.ts`, the
  canonical `canView`/`canViewInherited` check with the verdict under review
  set aside). Private, friends, family, group, custom-without-link and
  private-subspace content stays private. Queue rows and the review page keep
  the kind, owner, audience and verdict so the flag can still be judged and
  overridden; the excerpt, file name, label and text are withheld, and a
  deleted Thing counts as hidden.

**Halo is the default navbar (2026-12-22)**
- **Halo is the default, and native Thingtime is no longer offered.** Owner:
  "I LOVE the halo builder nav, can we make it the default for thingtime
  please? keep the options in the context menu to change when you want though,
  and you can remove the "native" option, but keep the code in the repo", and
  "Have to take into account the electron mac app which puts the nav inline
  with the top bar". Everyone gets Builder Thingtime with Halo until they
  choose Command or Orbit in the logo menu or Settings → Appearance. Classic
  and the native switch are gone from every menu, and an account that was on native
  (the old default) gets Halo. The native code stays in the repo.
  The desktop app keeps the classic navbar, because it sits inside the window
  titlebar. This supersedes "native stays the default" and "switch to native"
  in the decisions of 18 December below.

**User preferences (2026-12-18)**
- **Preferences sync across devices by default, with a per-device opt-out.**
  Owner, in the project manager chat: "Let's make it on by default ❤️❤️❤️❤️❤️
  I changed my thinking around device uniqueness recently with the drawer
  ordering stuff". This follows the synced drawer layouts (PR #1583). The
  interface style ("Same on all my devices", Settings → Appearance →
  Navigation style) was the first preference to change: it shipped off by
  default in PR #1676 and is on by default from PR #1679. Each device keeps the switch,
  so turning it off on one device keeps that device's own style. When devices
  disagree, the choice picked most recently wins; a choice from before the
  stamps existed ranks above the built-in default and below any stamped
  choice, and between two of those the first device to load wins. New
  per-user preferences should follow the same rule: synced by default, with a
  per-device opt-out.
**Builder Thingtime pages (2026-12-18)**
- **All of Thingtime becomes customisable as Builder pages, one surface at a
  time, with choice over replacement.** Owner goal, run by the project
  manager: rebuild each surface as a Builder page the viewer can edit, in this
  order after the Things library: the home feed, then Settings (one page per
  section), then Messages, one PR each. Native stays the default, Builder is
  switchable (logo menu or Settings → Appearance), and there is always a way
  back (Reset to default, or switch to native).
- **Home feed: each post stays the native post card.** The feed page is
  editable blocks around native parts; every post is the unchanged `PostCard`
  portalled into its own keyed slot (`data-user-shell-key`), so the post card
  keeps one owner and a post author's own components never run inside the
  shell's trusted context. Pagination, refresh, optimistic posts, reactions,
  engagement and view reporting are the same code in both layouts
  (`PostRow`, `SkeletonCard` and `useLoadMoreSentinel` are shared from
  `PostList.tsx`). In the editor every feed part shows a labelled placeholder
  so the viewer can select and move it.
- **Settings: one Builder page per category, drawn from one item table.**
  Each settings category is its own page (`settings-<tab>`) in the Thingtime
  app, used by both the settings page and the popup, so a change to a
  category shows in both. The items of every category live in one table
  (`Settings/settingsPageItems.ts`) that the native layout reads too, so the
  two layouts cannot list different settings. Section cards, titles,
  descriptions, summaries and tabs are editable blocks; each section's
  controls stay native (they are forms with their own state, saving and
  permission checks). **Customise settings in Builder** opens the Appearance
  page; the other categories are pages of the same app. The earlier
  appearance `settings` Component stays as it is for apps that already use it.

- **Messages: the Messenger frame is a Builder page; lists, chats and
  dialogs stay native.** In Builder Thingtime `/messages` draws one page
  (`thingtime-messages`): the column card, the Spaces / Chats switch, the
  ✦ AI button and the empty message are editable blocks. The chat list, the
  open conversation and the Lopu-chats checkbox are native parts in slots,
  because they hold live polling, drafts, read state and composer focus.
  The dialogs stay outside the page so they open the same in both layouts.
  Native stays the default; **Customise Messages in Builder** opens the page.
- **Notifications: the history page's frame is a Builder page; the inputs and
  rows stay native.** In Builder Thingtime `/notifications` draws one page
  (`thingtime-notifications`): the header, category chips, Unread only, the
  summary, Mark all read, the messages, Load older and the signed-out card are
  editable blocks. The search box (debounced into the URL), the type menu, the
  two day fields and each notification row are native parts in slots; the
  rows repeat one keyed slot each, and a Builder row template is the next
  step. The page reads `shell.notificationsPage`, because `shell.notifications`
  already holds the bell's count. Native stays the default; **Customise
  notifications in Builder** opens the page. Retry on a failed load now
  reloads: it used to set the same filters again, which changed nothing and
  so never refetched.
- **Any block can open a menu by mouse, touch or keyboard.** A context menu
  opens on right-click, on a 500 ms touch long-press and on the context-menu
  key or Shift+F10. A press blocks a drag and drops the click it ends with,
  and the keyboard puts focus in the menu and back. The menu is the shared
  Thing context menu, or a native part where a page needs one. The Builder
  pages and the native rows use the same hook, so both layouts behave the
  same. This replaced the small right-click list added for channel Rename.
- **Settings rows are data the section owns.** Each settings section with
  simple rows now returns them from a hook in its own file: a label, a hint,
  and a switch or a native control. The native list and the Builder page both
  draw from that, so a row is written once. The Builder draws the label, hint
  and switch as blocks; a select or a button stays native in a slot keyed by
  section and row, in its place in the row. A page saved before still gets
  the whole native section in its old slot. The first seven sections are the
  ones whose bodies are only rows. Privacy, Appearance and Security mix rows
  with other content and follow later.
- **Mixed settings sections are rows too; anything richer is a native row in
  its place.** Privacy, Appearance, Drawer, Close menu after click, Security,
  Builder, This Mac and Lopu now build rows the same way. A row with a label and
  a switch is blocks. A picker, a select, the passkeys list or the desktop
  node cards stay native, each in its own keyed slot in its place in the
  list, so the section's order is the same in both layouts. Drawer was not
  on the request, but it has the same mix, so it moved with Appearance.
  - Spacing: three layouts copy what native drew. Sections whose rows sat
    in one column with no gap are `packed`. Close menu after click is
    `dense` (a heading, then small switches, children indented). Nothing
    native moved by a pixel.
  - Pages saved before: a section that was a part draws the whole native
    section in its old slot. One that was a section draws only its rows
    there, because the saved page already draws its title. The old Things
    part, now split into Builder and This Mac, draws both in its slot.
  - This Mac's title (This device on a phone) is data, so the Builder page
    reads it like a summary. It still has no summary line.
  - The settings hooks now run for every tab, not only the open one. The
    desktop node status (polled every 30 seconds in the desktop app) and the
    device list therefore load only while the Things tab shows, as before.
  - Lopu: the old reason to keep it native (a body shared with the user
    settings modal) was stale, because the modal draws the same
    `SettingsContent`. Its dictation rows are still shared with the voice
    controls, so `LopuDictationSettings` keeps its render prop over the same
    row hook. The "Voice transcription" heading and the AI defaults editor
    are native rows.
- **A block can open a native right-click menu by name.** Builder blocks
  have no context menus of their own, and the Spaces channel rows need
  Rename. Rather than keep each row native, a block marks itself with
  `data-user-shell-menu="<name>"` and the page host opens that page's native
  menu for the block's `data-user-shell-key`. Any page can use it, and the
  menu itself stays native code. The Chakra menus that open from a button
  (＋, ⚙️, ⋯) stay native slots, so their placement and styling match.
- **In Builder Chats rows, photos and the people search stay native.** A
  person's photo can carry its own crop and zoom, which only the native
  image draws, so it is a keyed slot inside the row while letters and AI
  discs are blocks. The search box keeps its typeahead state in a hook both
  layouts share. Spaces keeps its native list until blocks can open a native
  right-click menu (channel rename).
- **List rows on Builder pages are row templates; only rich bodies stay
  native.** A row's fields come from one plain function
  (`notificationRowFields` for notifications) that the native row also
  reads, and the Builder page draws each field as its own block in a keyed
  `ttEach`. Content only a native renderer can draw (a rich-text body) stays
  a keyed slot inside the row. Pages saved before a row template keep their
  whole-row slot, so nobody's saved page loses its rows. A plain click
  inside a native part counts as a click on the Builder control around it,
  as it would in the DOM; links and controls inside the part keep their own
  clicks.
- **Builder dark buttons hover with the theme's text colour, like native.**
  Native dark buttons are Chakra's neutral solid Button. The theme's hover
  only dims (`opacity: 0.85`), but Chakra merges its own solid hover
  (`bg: ttInk.600`, which is `--tt-text`) under it, so hovered and pressed
  they show the text colour. The Builder pages copy what native shows, not
  what the theme file intends; one test checks every ink-filled block. If
  the merged hover is ever judged a bug, fix the theme and the Builder rules
  together.
- **Search: the page's frame is a Builder page; the inputs and cards stay
  native.** In Builder Thingtime `/search` draws one page
  (`thingtime-search`): the query frame and Search button, Add filter, Search
  by schema, Clear filters, the schema browser with its chips, sort pills and
  `/schemas` link, the refine header, the result count, the Standard/Data
  switch, the empty card and Load more are editable blocks. The query box, the
  match/kind/sort menus, the schema finder, the condition rows and each
  subspace, person and result card are native parts in slots. The query box
  sits in its own form inside its slot, so Enter still searches. Schema chips
  are buttons in a keyed `ttEach` and now say which one is picked with
  `aria-pressed`. Native stays the default; **Customise search in Builder**
  opens the page. The Search button and the picked schema keep Chakra's fixed
  pink (`colorScheme="pink"`), because native Search does, so no theme
  (Contrast included) changes them yet; moving both layouts to the theme
  accent (`--tt-accent`) is one later change.
- **Schemas: the browse page's frame is a Builder page; the cards stay
  native.** In Builder Thingtime `/schemas` draws one page
  (`thingtime-schemas`): the title, the intro line, Reference docs, the query
  frame and Search, the view, sort and show pills, Create a Schema, the count
  line, the feed, grid and columns containers, the empty card and Load more
  are editable blocks. The query box, the Schema builder, the infinite-scroll
  marker and each schema card (its live sample render, reactions, library,
  fork and create controls) are native parts in slots. Cards repeat one keyed
  slot rather than a row template of blocks, because each card is a live,
  stateful editor surface (pickers, popovers, sample renders) that would not
  survive being drawn as plain blocks. The containers are blocks, so a person
  can change the grid's column width or the columns count. Only `/schemas` is
  rebuilt: `/schemas/:key`, `/docs/schemas` and the Schema builder keep their
  native pages. Reference docs navigates inside the app in Builder mode (the
  native link reloads the page). Native stays the default; **Customise
  schemas in Builder** opens the page.
- **Passwords: the Builder page arranges the manager's parts and never sees
  what they hold (23 December 2026).** In Builder Thingtime `/passwords` draws
  one page (`thingtime-passwords`). Every region of the password manager was
  already a set of editable layouts, and people may have saved their own. So
  the new page places those regions as slots. Copying them into the page would
  have ignored those saved layouts. The notices, the columns and the open
  entry's card are blocks. The page's scope (`shell.passwords`) holds layout
  state only: `unconfigured`, `error`, `view` and which parts have content. A
  Component on a page can read the whole scope, so no entry, draft, username,
  vault name or id, search text or import preview may go in it. The page is
  not remembered for the Builder canvas either, because the error text can
  come from the server. A test builds the scope from a state full of marked
  values and fails if one appears. The page has no commands of its own.
- **Docs: only the docs home is a Builder page, and all of it is blocks
  (23 December 2026).** In Builder Thingtime `/docs` draws one page
  (`thingtime-docs`): the header, six topic cards, the Reference map's seven
  rows and "On this page". The docs navigation, the docs search and every other
  docs page stay native, because they come from the code's registries and
  should not differ between people. Each card and row is its own set of blocks,
  not one repeated template, because each is authored text that a person may
  want to change alone. The page reads only five public counts (`shell.docs`),
  which the route passes in so the shell does not load the registries. The
  native page keeps the same text for the desktop app and for the moment before
  the Builder module arrives, and a test fails if the two differ. "On this
  page" links go through the router so that Back works. The cost is that such a
  link clears an active docs search, which the native link keeps.
- **Components: the library's frame is a Builder page; the query box and the
  cards stay native.** In Builder Thingtime `/components` draws one page
  (`thingtime-components`): the header, the 💎 Schemas button, the search
  field and Search button, each library, view, sort and show pill, the count
  line, the card list, the empty messages and Load more are editable blocks.
  Each pill is its own block, not a list built from data, so a person can drop
  or reorder a single filter. The query box, the administrators' catalog
  importer, the scroll sentinel and each component card are native parts in
  slots. The cards stay native because each holds a live preview, an args
  editor, the schema view, reactions, an audience picker and save flows; a
  row template does not fit them. The card list is one block whose layout
  follows the chosen view, so grid, feed and columns are restyled in one
  place. No "New component" button was added, because native has none.
  `/components/:key` and its docs stay native. Native stays the default;
  **Customise Components page in Builder** opens the page.
- **Components cards are row templates around four native parts (22 December
  2026).** This replaces "the cards stay native" above. Each card's title
  link, badges, author and time, description, designs click-through,
  reaction pills, tags, Add to library, Save version and Docs are blocks in a
  keyed `ttEach`, filled by `componentCardFields`, which the native card also
  reads. Only what needs a live renderer or a picker stays native, in slots
  keyed by the card: the preview with its open-link, the Args and Schema
  expanders, the "+ react" emoji picker and the save-version panel. Each
  card's own state (the shown design, arg values, what is open, the version
  name and audience) moved from the card into the page, kept per card key,
  because the blocks, the four native parts and the native card all show it;
  so switching the interface keeps an open card open. That state is not
  dropped when a card leaves the list, so a card that comes back (after a
  filter, say) reopens as it was; native used to forget it only when the card
  unmounted. Card commands name the card by its key and are ignored unless
  the card is on the page; a reaction command must name a reaction the card
  shows, because the template only draws those. The title and Docs are plain
  links (the renderer routes them in-app), so they need no command. Saved
  pages keep their whole-card slot.
- **Lopu: the chat page's frame is a Builder page; the conversations and the
  chat stay native.** In Builder Thingtime `/lopu` draws one page
  (`thingtime-lopu`): the header (eyebrow, 🦄 avatar, title, status), Chat |
  Voice, the conversations toggle, the phone header row, the column frames
  and the signed-out welcome are editable blocks. The conversations list and
  the chat (thread, composer, model and attachment pickers, streaming) are
  native parts in slots, and the phone's conversations sheet is a dialog
  outside the page. Only chat mode is rebuilt: `/lopu/voice` keeps its native
  page. The avatar is blocks, not a slot, so its ring and emoji can be
  restyled. The phone layout follows the shell's own mobile flag (the native
  breakpoint), so each width has one DOM, not two hidden by CSS. Native stays
  the default; **Customise Lopu page in Builder** opens the page. Template CSS
  may now set `-webkit-line-clamp`, `-webkit-box-orient` (a one-line clamp,
  Chakra's `noOfLines`) and `-webkit-tap-highlight-color`.
- **Infinite scroll trusts the sentinel's live position, not only the
  observer entry (2026-12-19).** A Builder page portals its rows in a frame
  after the scroll sentinel mounts, so the first IntersectionObserver entry can
  say "in view" for a sentinel the rows have already pushed far down, and the
  page fetched its second page on open. Every sentinel uses the one shared
  check in `remix/app/hooks/useLoadMoreSentinel.ts`: an entry must intersect
  and the sentinel's `getBoundingClientRect().top` must still be within the
  margin of the viewport. Lists use the hook where they can, or the exported
  `sentinelShouldLoadMore` where they keep their own loading state. A new
  sentinel must not test `isIntersecting` alone.
- **The next page is claimed once, in one shared place (2026-12-24).** The
  scroll sentinel and **Load more** can fire within a few milliseconds of each
  other, before React re-renders with `loading` set, so both asked for the same
  page. `claimNextPage` in `remix/app/hooks/useLoadMoreSentinel.ts` marks the
  list's live state as loading and returns the cursor once; the second caller
  gets nothing. The components and schemas pages use it, and schemas' own copy
  is gone. Why one place: the guard is easy to write wrongly against rendered
  state, and two copies had already drifted in their tests. A list that keeps
  its own cursor and loading state must take its next page through
  `claimNextPage`, not test `loading` from the last render.

**App platform (full-power app namespaces — `TODO/claude-todo/16-full-power-app-namespaces.md`, 2026-07-29)**
- **Namespace = server-stamped scalar root `appId`, NOT the acl.** Users can
  already hand-write `tt:app/<x>` acl entries through the site API
  (`sanitizeAcl` accepts them), so an acl-derived namespace is spoofable INTO
  an app's view — a confused deputy. Private app-data carries no app acl entry
  anyway, so acl-contains was never the membership predicate. And `acl` is
  multikey: a scalar `appId` can share a compound index with other fields
  where two multikey paths can't. The acl keeps its PR #150 meaning untouched:
  it is the AUDIENCE among the app's users; the namespace is `appId`.
- **Byte allowances replace doc counts, at both scopes.** The 200-key / 50-key
  caps bounded the wrong resource (an entry count says nothing about bytes).
  Every registered app Thing owns a server-controlled aggregate allowance and
  usage counter; each (user, app) also rides a service-quota-pattern counter
  Thing. A write reserves aggregate then user with guarded conditional
  `findOneAndUpdate` admission, race-safe and FAIL-CLOSED; user refusal
  compensates aggregate. Updates charge deltas, deletes refund both, and crash
  ambiguity can only over-count until the `$sum` reconcile pass. App developer
  update routes never accept allowance fields.
- **App plans and app-user sub-tiers have different homes.** The app's tier,
  optional administrator override, aggregate allowance, and aggregate usage
  live together on the app Thing, so a plan update and the hot admission
  ledger are one atomic document. Owners and linked co-managers change the
  tier/default through `/api/v1/apps/storage`; administrator-custom plans lock
  self-service tier changes. The default user cap starts at 50 MiB. Individual
  overrides live on protected relational `app-storage` Things rather than an
  unbounded map on the app, can be assigned in bulk, and are effective only up
  to the current whole-app ceiling. The normal `/apps/update` route still never
  accepts quota fields.
- **Consent surface deliberately unchanged.** `app-data` already covers
  namespace CRUD — richer querying just moves filtering server-side over bytes
  the app could already read, so no new scope is invented for the things
  surface; `app-data.shared` stays the EXACT cross-user gate (never implied by
  an ancestor). A future `app-data.public` would be its own consent line.
- **App responses never use the PublicPost aggregation.** That projection
  batch-embeds comments/reactions across ALL viewers (scope-blind children) —
  fine first-party, a leak under an app lens. Apps get generic thing
  projections and read children relationally inside the namespace; authors are
  shaped by each author's own grant (the /oauth/userinfo model everywhere).
- **Feed/social surfaces stay closed to apps** (`feed`, `things/user`, `save`,
  `share`, `reactions-recent`, `quota`): they expose the user's social graph,
  which no app-data grant covers. An app "feed" is a namespace search.

**Actions run saved code; no module for one purpose (2027-01-02)**
- The owner, verbatim, after he was told why the route solver was not a saved
  Action: "The solver needs to be able to run as a saved action, it should be
  able to run as much as it want but just use one or a few set limits, like
  compute time, resource usage, it shouldn't be limited on number of steps or
  complexity of steps, just so it doesn't run for 24 hours or something. And
  cloud actions run on Cloudflare now right? Nothing like this specific
  function should run via a hardcoded logic module, it should all use generic
  and simply limited by permissions via builder systems please"
- **Decided by those words:** Actions can run code their author saved. A run
  is limited by time and resources, never by a count of steps. A function for
  one purpose does not live in the server code; the route solver becomes a
  saved Action, and pull request #2034 (a new input for the built-in solver)
  was closed unmerged. Why: Builder must be able to build anything, a module
  for one purpose is a product limit, and a step count is an arbitrary one.
- **Proposed, not yet approved** (`PLAN/app-permissions-and-outside-requests.md`,
  section L): a `code.run` step whose code gets an input and returns a value
  and reaches nothing else; it runs apart from the server, in an isolate that
  Cloudflare starts for the run, and in a sandboxed frame in the browser;
  running it is its own row in the permissions table. Why that place: the real
  solver ran there at today's speed with the same answers, and 22 to 39 times
  slower in an engine inside the server
  (`NOTES/actions-run-saved-code-2027-01-02.md`).
- Actions run on Vercel today, not on Cloudflare; Cloudflare serves the
  domain, the scheduler and the live link.

_Add new entries as decisions are made. Keep the "why" — that's the valuable part._
