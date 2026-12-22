# PR 1747: Record the shared infinite-scroll sentinel check in the docs

Branch `claude/sentinel-docs`, base `main`, 22 December 2026.

## What

PR #1719 moved the infinite-scroll live-position check into
`remix/app/hooks/useLoadMoreSentinel.ts`. Its docs were written but never
committed. This PR adds them:

- `DECISIONS.md`: every sentinel uses the shared check. An observer entry must
  intersect, and the sentinel's live `getBoundingClientRect().top` must still
  be within the margin of the viewport. A new sentinel must not test
  `isIntersecting` alone.
- The feed and UI-shell feature maps: where the hook lives, its tests
  (`test:hooks`), and which lists use `sentinelShouldLoadMore`.

## Why

A Builder page portals its rows in a frame after the sentinel mounts. The
first IntersectionObserver entry can say "in view" for a sentinel the rows
have already pushed far down, so the page fetched its second page on open.

## Checks

The behaviour these docs describe was checked for #1719: 0 of 10 page loads
fetched page two early on `/feed`, `/profile` and `/schemas`, in native and
Builder layouts, at 1280 and 360 px.

## Not checked

- `/components` still tests `isIntersecting` alone on `main`. #1716 has its
  own copy of the check. Moving it onto the shared hook is a follow-up once
  #1716 merges.
