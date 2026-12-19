# PR 1696: Draw the home feed as a Builder page

Branch `claude/builder-home-feed`, base `main`, 18 December 2026. Branched
from `main` at `002d6169cc` while PRs 1689 and 1694 waited in the CI queue;
it does not depend on either.

## What it delivers

- In Builder Thingtime, the home feed (`/feed`) draws a Builder Component for
  the page's own chrome around the same native parts, one-to-one with the
  native feed.
- Every post is still the unchanged native `PostCard`, one per keyed slot.
- Native Thingtime stays the default and its feed is unchanged. The desktop
  app stays native.
- Settings → Appearance → **Customise feed in Builder** makes the viewer's
  own copy, adding the new page to an app copy installed before it existed.
  The Builder canvas shows an example feed while editing.

## Where this came from

The project manager session set the order for the next surfaces: the home
feed, then Settings (one Builder page per section), then Messages, one PR
each, with the same seam and parity proof as before. For the feed it said to
draw each post as the native `PostCard`, not to change `PostCard` (the post
chat owns it), and to keep pagination, refresh and optimistic rendering
exactly as today. That is project-manager guidance, not the owner's typed
confirmation.

## Design

- **Seam.** `Feed/Feed.tsx` builds each native part once: the algorithm menu,
  filters menu, location and advanced panels, composer, memories and the
  shortcut help modal. `renderNative(withHelp)` is the old native JSX with
  those parts in place. Native mode (or the desktop app) returns
  `renderNative(true)`. Builder mode loads `ShellPageHost` (`page="feed"`)
  lazily with `renderNative(false)` as the Suspense fallback and renders the
  help modal once, outside the boundary.
- **Keyed slots.** A slot inside a `ttEach` row carries
  `data-user-shell-key="{item.id}"`. `ShellPageHost` keeps one anchor per
  unkeyed slot name and one per `name + key`, and fills keyed anchors from the
  new `keyedParts[name](key)` prop. Anchor refs are cached per id and forget
  themselves only when the cached ref is still theirs, so StrictMode double
  mounts do not loop.
- **Posts.** `FeedBuilderLayout` (in `Feed.tsx`) portals `PostRow` for each
  id into its keyed slot. The portal keeps the card in the feed's React tree,
  so it reads the feed's contexts (including the shortcut registry) and never
  the shell's trust context: a post author's own components cannot reach
  trusted shell commands.
- **Shared list code.** `PostList.tsx` exports `PostRow`, `SkeletonCard` and
  the extracted `useLoadMoreSentinel` (IntersectionObserver, `600px` root
  margin). The native list and the Builder layout use the same pager, the
  same sentinel, the same skeletons, `useFeedEngagement` and
  `useViewTracking`.
- **Data.** `shell.feed` (`ShellFeedScope`) holds only display values and
  post ids. The editor example (`EXAMPLE_SHELL_FEED`) turns every part on, so
  each native part shows a labelled placeholder that can be selected; earlier
  pages hid parts the example did not need.
- **Commands.** `feed.shared.branch`, `feed.shared.dismiss`,
  `feed.tag.clear`, `feed.scope.toggle` and `feed.more`, each calling the
  existing native handler.

## Checks

- Unit: `feedPageComponent.test.ts` (8), plus the feed rows in
  `shellNavDocument.test.ts` and `shellSlot.test.ts`. `test:schemas`,
  `test:nav`, `test:webpages`, `test:components`, `test:feed` all pass;
  typecheck 0 errors; lint 0 errors.
- Parity: with the Builder interface on (same navbar on both sides), main's
  `Feed.tsx` against this branch, 8 captures each (signed in and out, light
  and dark, 1280 and 360 px) at a fixed clock. Same heights; at most 0.001%
  of pixels differ, in one eyebrow character (font hinting).
- An earlier comparison against native Thingtime showed the Builder feed 2 px
  higher. That came from the Builder navbar's own clearance, not the feed, so
  the final comparison holds the interface fixed and swaps only the feed.
- Behaviour, editor save and reset: see `TESTING.md`, "Builder feed page".

## Open

- Checked after review (2026-12-18): the shared-feed-brain invitation
  (`?algorithm=<id>`) with a real shared algorithm, branched by a second test
  identity and seen signed out; the Local panel with **Use my location** and
  a tag; the Advanced panel open and applied; memories; each in Thingtime and
  Midnight at 1280 and 360 px. Both comparisons stay at 0.012% of pixels or
  less (the eyebrow and shared line are now one text node each, as in the
  Builder page), and behaviour is the same in both layouts. Details in
  `TESTING.md`, "Builder feed page, the remaining states".
- Not checked: the desktop app (waits for a rebuild from `main`).
- The Filters panel ends 2 px past the right edge at 360 px, in both layouts
  and on `main`.
