# PR #1689 — Draw the app layout as a Builder page

Branch `claude/app-root-builder`, base `main`. 18 December 2026.

## Why

Owner (relayed by the project manager): "Instead of having a layout file with
all the native React components, it just renders the builder component with
the ThingTime app. Everything renders the same, like with the native nav, and
it's switchable to the builder nav. All the components are now defined in a
builder app, with builder pages, layouts, and component ordering."

## How it works

- `remix/app/schemas/thingtimeApp/appLayout.ts` holds the region list, the
  frames (`shell` → devkit, nav, page-scroll, drawer; `page-scroll` → main;
  `main` → page, footer), the built-in layout and `acceptAppLayout`.
- `remix/app/components/Shell/AppLayoutHost.tsx` is the region registry and
  the host `root.tsx` renders. A region is `region(name, gate, draw)`; frames
  draw their children. The gates are the old root's conditions, unchanged.
- `WebpageBlocksRenderer` passes a native block's children to `renderNative`,
  and in the editor draws them under the placeholder. The server sanitizer
  (`sanitizeWebpageBlocks`) accepts children on native blocks.
- The Thingtime app suite has a new `app` page (`thingtime-app`), which Settings
  opens with **Customise app layout in Builder**.

## Debugging notes

- **Region remounts on layout switch.** The installed page's block ids are
  page-scoped (`app-thingtime-app-nav`); the built-in ones are `app-nav`.
  React keys blocks by id, so a switch from the saved layout to the built-in
  one remounted every region. `InterfaceSyncHost` then remounted, pulled the
  account's `builder` choice and undid the switch to native. Fix:
  `acceptAppLayout` gives every region its built-in id, and refuses a copy
  where another block already has one.
- **Parity harness race.** `window.thingtime` loads after `networkidle`. A
  setting written before it loads is overwritten by the stored one, so the
  first signed-in captures showed the Builder navbar. The harness now waits
  for the store first.
- **Version clash with #1680.** Both PRs claimed `api.things` 1.76.0 and
  `api.things-update` 1.36.0. Main kept those versions; this PR moved to
  1.77.0 and 1.37.0.

## Verification

See the PR body. Parity: 48 of 48 screenshot pairs (native and Builder
interface; 1280 and 360 px; signed in and out; light and Midnight) have the same
DOM. The only pixel difference is a ≤0.011% band on signed-in `/things` that
also differs between two runs of the same code.
