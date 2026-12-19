# PR 1677: Things library rebuilt from Builder blocks behind the interface switch

Branch `claude/things-page-builder`, base `main`, 18 December 2026. Built on
PR 1676 (merged as `0efe1369`).

## What it delivers

- In Builder Thingtime, the main `/things` library view draws a Builder
  Component for the page's own chrome around the same native parts, one-to-one
  with the native page.
- Native Thingtime stays the default and its library is unchanged. The desktop
  app stays native.
- Settings → Appearance → **Customise Things page in Builder** makes the
  viewer's own copy, adding the new page to an app copy installed before it
  existed. The Builder canvas shows an example library while editing.

## Where this came from

The project manager session answered this chat's question "should I start
rebuilding /things behind the interface switch in this chat?" with yes: its
own PR against `main`, native as the default, individually editable blocks
through `ShellPageHost`, cached state painting instantly, and posts left to
the post chat. That is project-manager guidance, not the owner's typed
confirmation.

## Design

- **Seam.** `Things/ThingsPage.tsx` names each native part once: the settings
  and create menus, search box, sort and group menus, breadcrumbs, folder
  tree, pinned Things, the grid / list / columns views, and the overlays
  (device drawer, dialogs, context menus). `renderLayout(withOverlays)` is the
  old native JSX with those parts in place. Native mode returns
  `renderLayout(true)`. Builder mode loads `ShellPageHost` (`page="things"`)
  lazily with `renderLayout(false)` as the Suspense fallback, and renders the
  overlays once, outside the boundary, so they never mount twice.
- **Kept native.** The device sync and device pages return early before the
  seam. The Builder library (`builderMode`), the location picker and the
  desktop app return `renderLayout(true)`.
- **One host.** `ShellPageHost` gains a `things` row in its `PAGES` table
  (`thingtime-things`, `tt-shell-things:<dataPlane>:<viewerId>`). The cached
  page document paints first, so the library shows at once on a warm load.
- **Data.** `shell.things.*` holds only display values: title, archive,
  busy, transfer, folder archive, view, display, kinds, clipboard, selection,
  mail, search, loading, empty, more and `has.<part>`. Labels are computed by
  the native page, so the template never formats counts or sizes.
- **Commands.** `things.archive.toggle`, `things.import`, `things.paste`,
  `things.download`, `things.download.folder`, `things.view {view}`,
  `things.display {mode}`, `things.kind {id}`, `things.clipboard.clear`,
  `things.selection {action}`, `things.more` and `things.go {to}`. Each
  handler checks its input against the native choices. The two links keep
  their `href`.
- **Background menu.** One element, marked `data-user-things-background`,
  wraps pinned Things and the views. A right-click whose target is inside it
  opens the native background menu; the folder tree is outside it.
- **Parity.** The template copies Chakra's pill and button values and the
  rainbow title. The search **Load more** shows "Loading more results…" in
  place of Chakra's spinner.

## Verification

- `thingsPageComponent.test.ts` (8 tests), `test:nav` 132/132,
  `test:schemas` 386/386, `test:webpages` 280/280, typecheck 0 errors, lint
  0 errors on the changed files.
- Local isolated stack (disposable replica set, test identity through the
  API, five Things). Element snapshots (text, box, colours, font size and
  weight) of native and Builder: identical at 360 px (84/84). At 1024 px the
  only difference was the title's computed `color` (native transparent), fixed
  by adding `color: transparent` to the title rule.
- Exercised in Builder mode: Grid / List / Columns, Names / Previews, kind
  pills (Folders hides Mail), Archived ("Archived Things" / **Active
  Things**), right-click on the empty area (background menu) and on the tree
  (none), Select all → "5 selected" bar → Clear, Settings → **Customise Things
  page in Builder** → canvas with the example data → **Expand into editable
  blocks** → the title row and the Grid label select on their own.

## Not checked

- Copy and Cut putting up the paste pill: the hidden Browser pane cannot write
  the clipboard ("Document is not focused"), natively too.
- Load more across several pages, the Midnight theme, and the desktop app.
- No PR preview: previews need an admin to select them.

## Decisions to revisit

- Only the main library view is rebuilt. Device views, the Builder library
  and the location picker stay native.
- The menus, search, sort and group, breadcrumbs, tree, pinned Things and the
  views are slots, not blocks, because they own drag-and-drop, keyboard
  selection and their own menus.
