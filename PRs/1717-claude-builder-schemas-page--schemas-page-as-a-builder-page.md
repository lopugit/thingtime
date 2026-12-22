# PR #1717 — Schemas page as a Builder page

Branch `claude/builder-schemas-page`, from `main`.

## What changed

- In Builder Thingtime (not the desktop app) `/schemas` draws the viewer's
  `thingtime-schemas` page from `schemas/thingtimeApp/schemasPageComponent.ts`
  (classes `ttsc-`). `Schemas/SchemasBrowsePage.tsx` is the seam. It builds the
  query box, the Schema builder, the infinite-scroll marker and each schema
  card once. It draws the native layout in native mode. In Builder mode it
  loads `ShellPageHost` (`page="schemas"`) lazily, with the native layout as
  the Suspense fallback. The create-a-Thing dialog mounts once outside both
  layouts.
- Data: `shell.schemasPage` (`ShellSchemasPageScope`).
- Commands: `schemas.submit`, `schemas.view {view}`, `schemas.sort {sort}`,
  `schemas.show {show}`, `schemas.create`, `schemas.docs` and `schemas.more`.
- Slots: `schemas-query`, `schemas-builder`, `schemas-sentinel` and
  `schemas-card` (one keyed slot per schema).
- Settings → Appearance gains **Customise schemas in Builder**; the Thingtime
  app suite gains the Schemas page and its Component.
- The next page is fetched once when the infinite-scroll marker and **Load
  more** fire together. In the Builder interface, scrolling to Load more fired
  the marker, and the click about 20 ms later asked for the same page again
  before React re-rendered with `loading` set. `claimNextPage`
  (`schemaBrowseTypes.ts`) hands the cursor out once and marks the load
  started straight away.

## Decisions

- The native page stays the default. The desktop app always draws it.
- Only `/schemas` is rebuilt. `/schemas/:key`, `/docs/schemas`, the Schema
  builder and `/components` keep their native pages.
- Each schema card is one keyed native slot, not a row template of blocks.
  A card is a live editor surface (sample render, reactions with the emoji
  picker, library save, fork, create, search-things) that would lose its
  behaviour as plain blocks. The feed, grid and columns containers are blocks,
  so a person can still change the gaps, the grid's column width and the
  column count.
- The three views are three containers behind `ttIf`, each repeating the card
  slot, so each view keeps its own CSS (flex column, auto-fill grid, CSS
  columns) and only the chosen one mounts.
- The feed's narrower column (760px against 1180px) comes from a
  `data-user-view` attribute on the column and one rule, so a person can
  restyle either width.
- Show (All, Mine, Library) sits in one `display: contents` group behind
  `shell.schemasPage.signedIn`, like native's fragment; `schemas.show` is
  ignored when signed out.
- The infinite-scroll marker is a slot. The page now keeps the marker in
  state through a callback ref and observes whichever layout's marker is
  mounted, so scrolling loads more in both layouts.
- Reference docs is a link with an `href` plus a `schemas.docs` command, so in
  Builder mode it navigates inside the app (native reloads the page).
- Create a Schema carries `aria-expanded` from `shell.schemasPage.creating`.
  Native has no such attribute; it is an accessibility addition that does not
  change pixels.
- Search and Create a Schema keep Chakra's fixed pink, like native
  `colorScheme="pink"`; a `shortcut:` note names `--tt-accent`.

## Checks

- `schemasPageComponent.test.ts`: 9/9; `darkButtonHover.test.ts` passes.
- `schemaBrowseTypes.test.ts`: 6/6, including the new `claimNextPage` case
  (marker and Load more together fetch the next page once).
- `test:nav`: 140 pass, 0 fail (includes the new `shellNavDocument` and
  `shellSlot` cases).
- `test:schemas`: 448 pass, 0 fail, including `behaviourSuites.test.ts`.
- `test:webpages`: 285 pass, 0 fail (6 skipped).
- `test:settings`: 70 pass, 0 fail.
- `typecheck`: 0 errors.
- `lint:files` on every changed file: clean.
- Parity, 1280 and 360 px, light and Midnight, signed in and out, 15 states
  (30 shots per run):
  - Native interface, main's page against the refactor: 0 pixels on 17 of
    18 shots; one shot differs by 497 pixels of nav and footer anti-aliasing.
  - Builder interface, main's page against the Builder page: the same boxes
    and computed styles on all 30, 0 pixels on 27. The rest are glyph-edge
    pixels (grid at 360 px) and the Lopu notice for the test's refused cursor.
  - The first pass found three differences, now fixed: buttons were
    `nowrap` (native wraps with `pre-wrap`, which also keeps the space before
    "Reference docs"), the query icon set its colour rather than its stroke,
    and the pill hover and press rules dimmed differently from native.
- Behaviour, native against Builder: search by Enter and by button, no
  matches, the three views, three sorts, All/Mine/Library, Create a Schema
  open and close, Load more and Reference docs all match.
- Builder editor: the intro text and Create a Schema's CSS edited separately,
  saved, shown on `/schemas` after a reload, Create still toggles the builder,
  and Reset to default restores the page. See the TESTING.md rows dated
  2026-12-19.

## Found, not changed

- In the Builder interface the window scroll jumps to the top once, about
  5 seconds after a page loads, because the app layout's `ScrollRestoration`
  runs again. Main's schemas page does the same, so it is outside this PR.

## Not checked

- The desktop app (keeps the native page).
- Load more against a real second page: the local stack returns every schema
  in one page, so a browser route added a `nextCursor` to show the button and
  answer its click.
- Community schemas from many accounts, and reactions or the emoji picker
  opened inside a Builder-drawn card.
- Publishing a schema from the Schema builder while the Builder page shows.
- The native interface's Load more shots: the capture script cannot scroll
  that interface's own scroller, so those shots show the top of the page.
