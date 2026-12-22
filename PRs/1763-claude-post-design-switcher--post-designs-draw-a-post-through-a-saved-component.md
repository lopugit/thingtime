# PR #1763 — Post designs: draw a post through a saved Component

Branch `claude/post-design-switcher`, base `main`.

Owner request (22 December 2026): let the native post component switch to
any of the new post Components, with full-width and borderless attached
Things, an argument form while composing, and a limit of the window's width
and height for full-width posts.

## What changed

- **Contract** (`components/Feed/postDesign.ts`). A design is a Component
  Thing. It places native parts with `data-user-post-part="<name>"`:
  `header`, `avatar`, `menu`, `title`, `text`, `media`, `things`, `tags`,
  `body`, `actions`. It reads the post as `{post.*}`.
- **Host** (`PostDesignHost.tsx`, used by `PostCard.tsx`). The card draws
  the design display-only and portals the native parts into the anchors. A
  design that places no `menu` or no `actions` gets them above and below.
  A post without a design takes the old path; old and new card HTML matched
  on 32 cases.
- **Authoring** (`PostDesignPicker.tsx`). The composer has a collapsed
  **Appearance** row; your own posts have ⋯ → **Appearance…**. Both show
  the design list, the Component's arguments as fields, a live preview,
  **Keep a copy in this post**, **Full width** and **Borderless attached
  Things**.
- **Data**. `renderArgs` is common presentation metadata beside
  `renderComponent` (an object of argument names and JSON values; `{}` or
  null stores null). Posts take `thingFrame: 'bare'`. The post projection
  returns `renderComponent`, `renderArgs` and `thingFrame`.
  `api.things` 1.81.0, `api.things-update` 1.41.0.
- **Bare frame** (`PostLinkedThings.tsx`, `PostInteractiveThing.tsx`,
  `Thingtime/ThingView.tsx`). An attached Thing has no surface, radius or
  padding; its title row shows on focus or while its menu is open.
- **Size cap** (`POST_LIMIT_SX`). A designed post and each full-width stage
  stop at `100vw` by `100dvh` and scroll inside.
- **Viewer setting**. Settings → Things → Post designs → **Show custom post
  designs**, per browser, on by default.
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
- Versions are 1.81.0 and 1.41.0 because PR #1707 lands first with 1.80.0
  and 1.40.0.

## Checks

- `tsc` 0 errors. `test:feed` 140, `test:schemas` 491, `test:hooks` 75,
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
- Each card with a linked design reads its Component once; there is no
  shared cache yet.
- A design that hides an anchor with CSS can hide the menu or the actions.
