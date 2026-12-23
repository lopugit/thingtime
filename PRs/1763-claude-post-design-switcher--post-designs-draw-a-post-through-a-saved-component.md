# PR #1763 — Post designs: draw a post through a saved Component

Branch `claude/post-design-switcher`, base `main`.

Owner request (22 December 2026): let the native post component switch to
any of the new post Components, with full-width and borderless attached
Things, an argument form while composing, and a limit of the window's width
and height for full-width posts.

## What changed

- **Contract** (`components/Feed/postDesign.ts`). A design is a Component
  Thing. It places native parts with `data-user-post-part="<name>"`:
  `title`, `text`, `media`, `things`, `tags`, `body`, `actions`. It reads the
  post as `{post.*}`, and the post's stored fields at the top level
  (`{title}`, `{text}`) as any Thing's `renderComponent` does.
- **Host** (`PostDesignHost.tsx`, used by `PostCard.tsx`). The card draws
  the design display-only and portals the native parts into the anchors. The
  author row and the ⋯ menu are always the standard ones, above the design
  and outside it. A design that does not surely show an `actions` anchor gets
  the actions below. A design cannot leave its box: fixed, sticky and
  absolute positions are dropped and the box has layout and paint
  containment.
  A post without a design takes the old path; old and new card HTML matched
  on 32 cases.
- **Authoring** (`PostDesignPicker.tsx`). The composer has a collapsed
  **Appearance** row; your own posts have ⋯ → **Appearance…**. Both show
  the design list, the Component's arguments as fields, a live preview,
  **Keep a copy in this post**, **Full width** and **Borderless attached
  Things**.
- **Data**. `renderArgs` is common presentation metadata beside
  `renderComponent` (an object of argument names and JSON values; `{}` or
  null removes the key). On a post or comment a null `renderComponent` also
  removes its key; on every other kind null stays an unavailable renderer, as
  on `main`. Posts take `thingFrame: 'bare'`. The post projection
  returns `renderComponent`, `renderArgs` and `thingFrame`.
  `api.things` 1.82.0, `api.things-update` 1.42.0.
- **Bare frame** (`PostLinkedThings.tsx`, `PostInteractiveThing.tsx`,
  `Thingtime/ThingView.tsx`). An attached Thing has no surface, radius or
  padding; its title row shows on focus or while its menu is open.
- **Size cap** (`POST_LIMIT_SX`). A designed post and each full-width stage
  stop at `100vw` by `100dvh` and scroll inside.
- **Viewer setting**. Settings → Things → Post designs → **Show custom post
  designs**, per browser, on by default. On one card: ⋯ → **Show standard
  card** / **Show the design**, for every viewer, until a reload.
- **Linked designs** share one read per viewer and Component
  (`Thingtime/renderComponentCache.ts`). When the window gets focus again,
  each design is read once more for all of its cards.
- **Docs**. `/docs/builder/post-designs`, the agent docs, the API notes,
  the posts and API feature maps, `TESTING.md` "Post designs".

## Decisions

- No design ships in source. Designs are saved Components, so the ten Post
  kit designs are saved to the owner's account after this deploys.
- The design is display-only, and the native parts are placed inside it.
  Menus, reactions, comments and attachments keep one implementation and
  one set of permission checks.
- **Keep a copy in this post** is ticked by default, so every viewer who
  can see the post sees the design. Unticked, the post links the Component
  and follows later edits, and a viewer without access to it sees the
  standard card.
- Comments, shared originals, media-viewer cards and posts being edited
  always use the standard card.
- The whole designed box is capped. On a standard full-width post each
  full-bleed part (media, attached Things) is capped, not the text.
- Versions are 1.82.0 and 1.42.0: `main` holds 1.80.0 and 1.40.0, and
  PR #1707 lands first with 1.81.0 and 1.41.0.

## Checks

- `tsc` 0 errors. `test:feed` 147, `test:schemas` 492, `test:hooks` 75,
  `test:api-capabilities` 237, `test:things` 404 + 35, `test:theme` 38 + 2,
  all pass.
- Local stack, real API, at 1024 px and 360 px: picker, arguments, preview,
  embedded copy, linked design, **Appearance…** on an existing post, full
  width, bare frame, size cap, the viewer setting off and on, no sideways
  scroll.

## Not checked

- No screenshots: the browser pane was hidden, so the checks read the DOM.
- A viewer without access to a linked design, and a share of a designed
  post, were not opened in a browser (unit tests cover the rules).
- Changing only Appearance on a new post does not save a draft.
- The review fixes (author row, containment, menu item, shared read) were
  checked with tests that render to a string, not in a browser.
- A design can hide its own `text` or `media` anchor. Only the author row,
  the ⋯ menu and the actions are protected.
- A linked design is read again when the window gets focus, the viewer
  changes or the page reloads. Until then an edit to it, or a removed share,
  does not show.
- A design can load remote images over https, so an author can learn that a
  post was viewed, as attached Component Things already allow.
