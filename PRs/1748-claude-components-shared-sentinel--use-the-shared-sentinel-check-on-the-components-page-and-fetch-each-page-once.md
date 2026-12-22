# PR 1748: Use the shared sentinel check on the Components page and fetch each page once

Branch `claude/components-shared-sentinel`, base `main`, 22 December 2026.

## What changed

- `ComponentsLibrary/ComponentsBrowsePage.tsx`: the sentinel's observer uses
  the shared `sentinelShouldLoadMore` from `hooks/useLoadMoreSentinel.ts`.
  `componentBrowseTypes.ts` drops its own `LOAD_MORE_MARGIN_PX` and
  `shouldLoadMore`, which #1716 kept only until #1719 landed. Same 600 px
  margin and the same rule, so behaviour is unchanged.
- `hooks/useLoadMoreSentinel.ts`: new `claimNextPage`. The sentinel, **Load
  more** and the `components.more` command all go through one
  `loadMoreRef`, which read `loading` from the last render. Two calls before
  React re-rendered both passed the guard and fetched the same next page.
  `claimNextPage` marks the live state loading and returns the cursor once.

## Checks

- `node --import tsx --test app/hooks/*.test.ts
  app/components/ComponentsLibrary/*.test.ts
  app/schemas/thingtimeApp/componentsPageComponent.test.ts`: 174 pass, 0 fail.
  New test: two claims in a row return the cursor, then `null`.
- `lint:files` on the 5 changed files: clean. `typecheck`: 0 errors.
- Local stack (Vite dev, signed-in test identity, the catalog loaded), headless
  Chromium:
  - 10 loads each in Builder and native at 1280 and 360 px: 0 of 40 loads
    fetched page two on open. Scrolling to the end fetched it once in each.
  - Two **Load more** clicks in one task, 3 runs each: 1 next-page fetch per
    run in native and in Builder. With the old guard put back: 2 per run.

## Not checked

- The desktop app (keeps the native page).
- `/schemas` gets the same claim fix in #1717 with its own copy of
  `claimNextPage` in `schemaBrowseTypes.ts`. Moving it onto the shared one is
  a follow-up once #1717 merges.
