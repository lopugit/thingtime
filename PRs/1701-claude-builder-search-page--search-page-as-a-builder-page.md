# PR #1701 — Search page as a Builder page

Branch `claude/builder-search-page`, stacked on #1700 (Notifications).

## What changed

- In Builder Thingtime (not the desktop app) `/search` draws the viewer's
  `thingtime-search` page from `schemas/thingtimeApp/searchPageComponent.ts`
  (classes `ttse-`). `Search/SearchPage.tsx` is the seam: it builds the query
  box, the three menus, the schema finder, the filter rows and the subspace,
  person and result cards once, draws the native layout in native mode, and
  in Builder mode loads `ShellPageHost` (`page="search"`) lazily with the
  native layout as the Suspense fallback.
- Data: `shell.searchPage` (`ShellSearchPageScope`). Commands: `search.submit`,
  `.add-filter`, `.schemas`, `.clear`, `.schema-sort`, `.schema`,
  `.schemas-more`, `.open-schemas`, `.view`, `.more`. Slots: `search-query`
  (its own form, so Enter still searches), `search-mode`, `search-kind`,
  `search-sort`, `search-schema-find`, `search-filters`, and keyed
  `search-subspace`, `search-person`, `search-result`.
- Settings → Appearance gains **Customise search in Builder**.

## Decisions

- Native Search uses Chakra's fixed `colorScheme="pink"`, not the theme
  accent. The Builder page matches it for parity, Contrast included, with a
  `shortcut:` note naming `--tt-accent` / `--tt-accent-contrast`. Moving to
  the theme accent should change native and Builder together.
- Schema chips gain `aria-pressed` (native has none). This is semantics only.

## Found and fixed while checking parity

- The query icon was wrapped, so it kept 18 px while native's narrows to
  about 16 px at 1280 and 13 px at 360 beside the full-width query box; the
  query text sat 2–5 px right. It is now the field's own flex item.
- Pressed pills (Standard/Data, Recent/Popular, the open **Search by schema**)
  only dimmed on hover. Native Chakra merges its own solid hover
  (`bg: ttInk.600`, the theme's text colour) with the theme's dimming, so they
  now turn `#5a5a66` at 85% (75% pressed). The same fix went to #1700. Feed,
  settings and the Thing page templates have the same gap, and a separate
  small PR fixes those.
- Tests for both fail on the first version of the component.

## Checks

- `searchPageComponent.test.ts` 10/10, `test:nav` 137, `test:schemas` 430,
  `test:webpages` 285, `test:components` 89, `test:notifications` 71, lint
  clean (one warning that main already has), typecheck 0 errors.
- Live parity, behaviour and editor: see the TESTING.md row dated 2026-12-18.
  The native refactor matches main at 0.000% on 20 shots. The Builder page
  matches main at 0.000% on 18, and the other two differ only by
  anti-aliasing.

## Not checked

- The desktop app, community schemas from another account, and a
  `?schema=` deep link from `/schemas`.
