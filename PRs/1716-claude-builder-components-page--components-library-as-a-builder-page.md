# PR #1716 — Components library as a Builder page

Branch `claude/builder-components-page`, based on `main`.

## What changed

- In Builder Thingtime (not the desktop app) `/components` draws the viewer's
  `thingtime-components` page from
  `schemas/thingtimeApp/componentsPageComponent.ts` (classes `ttco-`).
  `ComponentsLibrary/ComponentsBrowsePage.tsx` is the seam: it builds the
  query box, the catalog importer, the scroll sentinel and each card once,
  draws the native layout in native mode, and in Builder mode loads
  `ShellPageHost` (`page="components"`) lazily with the native layout as the
  Suspense fallback.
- Data: `shell.componentsPage` (`ShellComponentsPageScope`). Commands:
  `components.submit`, `.schemas`, `.lib`, `.view`, `.sort`, `.scope`,
  `.more`; each handler checks its input against the native option lists, and
  `.scope` needs an account. Slots: `components-importer`,
  `components-query` (its own form, so Enter still searches),
  `components-sentinel`, and keyed `components-card`.
- Settings → Appearance gains **Customise Components page in Builder**; the
  Thingtime app suite gains the **Components page**.
- Only `/components` is rebuilt. `/components/:key`, its docs and `/schemas`
  stay native.

## Decisions

- Each card stays a native keyed slot. A card holds a live preview, the args
  editor, the schema view, reactions, an audience picker and the library and
  version saving flows, so the row-template pattern does not fit.
- The card list is one block for every view. `data-user-view` on the column
  and the list picks grid, feed (760 px column) or newspaper columns, so one
  set of rules restyles all three. In columns each card's slot is a block with
  `break-inside: avoid`. Switching views keeps each card's state in Builder;
  native remounts the cards.
- Each library, view, sort and show pill is its own block, not a list built
  from data, so a person can drop or reorder one filter. The library labels
  are copied from `COMPONENT_LIBRARY_LABELS` (that module imports the heavy
  registry); a test fails if they drift.
- The three empty messages are separate text blocks, each shown for its scope.
- Pills gain `aria-pressed` (native has none). No **New component** button was
  added, because native has none.
- The infinite-scroll sentinel is a slot, and the page keeps the sentinel
  element in state, so the observer follows it from the Suspense fallback into
  the Builder page.

## Found and fixed while checking

- The first Builder pills dimmed to 85% on hover. Native's pill `_hover` sets
  only its background, which replaces the theme's hover dimming, so native
  pills only dim while pressed. The rule now matches, and the component test
  fails on the old rule.
- Native bug, both layouts: a card's **Add to library** saved but kept its
  label (and reactions kept their old count) until the list reloaded, because
  the card copied its family into state only when the family key changed. The
  card now follows its family while it shows the family's own design.
- Builder only: opening `/components` sometimes fetched the second page at
  once (2 of 5 loads). The Builder page portals the first cards in a frame
  after the scroll sentinel, so the observer could report the sentinel "in
  view" at its old spot. `shouldLoadMore` now also checks the sentinel's live
  position; `componentBrowseTypes.test.ts` covers the stale entry.

## Checks

- `componentsPageComponent.test.ts` 12/12; `test:nav` 140, `test:schemas` 451,
  `test:webpages` 285 pass (6 skipped), `test:settings` 70,
  `test:components` 90; lint clean; typecheck 0 errors.
- Follow-up checks, native vs Builder, local data only: the administrators'
  catalog importer (rendering at 1280 and 360 px in both themes, and
  publishing a local catalog file), a card's design click-through and back,
  and hover and press colours under Midnight for the pills and card actions.
  All match; see the TESTING.md rows dated 2026-12-19.
- Live parity, behaviour and editor: see the TESTING.md rows dated
  2026-12-19. The native refactor matches main at 0 pixels on 13 of 15 shots
  (1 pixel of anti-aliasing on two). The Builder page matches main's page in
  the Builder interface at 0 pixels on all 15.

## Not checked

- The desktop app (keeps the native page); check it after merge.
