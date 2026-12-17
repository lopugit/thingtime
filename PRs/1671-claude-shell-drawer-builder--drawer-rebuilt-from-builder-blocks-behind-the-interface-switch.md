# PR 1671: Drawer rebuilt from Builder blocks behind the interface switch

Branch `claude/shell-drawer-builder`, base `main`, 18 December 2026.

## What it delivers

- In Builder Thingtime (the logo menu's **Switch to Builder Thingtime**) the
  drawer panel and its desktop hover preview are drawn from a Builder
  Component, one-to-one with the native drawer.
- Native Thingtime stays the default and its drawer is unchanged. The desktop
  app keeps the native drawer.
- Settings → Appearance → **Customise drawer in Builder** makes the viewer's
  own copy, where every element is its own block.
- Two general additions to the template grammar (schema 1.11.0): drag to
  reorder any keyed list (`ttReorder`), and `$ui` actions on links that still
  open in a new tab.

## Where this came from

The project manager session relayed that, after the navigation, the next
surface to rebuild is the drawer, "behind this same switch", sharing the Shell
contract, followed by Thing pages and then the profile; posts and the feed
belong to another chat. That is project-manager guidance, not the owner's own
typed confirmation, so the order can be changed. The owner's verified
correction of 17 December 2026 still governs the default: "Let's not replace
nav with builder nav just yet, instead let's add a Thingtime nav logo context
menu option for toggling between builder based Thingtime and native react
hardcode components Thingtime please".

## Design

- **Seam.** `Nav/Drawer/DrawerBody.tsx` is used by `NavDrawer.tsx` (the
  panel) and `DrawerTrigger.tsx` (the hover preview). In native mode, in the
  desktop app, and while the Builder chunk loads it draws the native
  `DrawerContent`; otherwise `Shell/ShellDrawerHost.tsx`.
- **One menu model.** The logic that decided what the drawer shows and does
  moved out of `DrawerContent.tsx` into `drawerModel.ts` (pure) and
  `useDrawerMenu.tsx` (state and click handlers). Both bodies use them, so a
  behaviour change is made once.
- **Data.** `Shell/shellDrawerScope.ts` turns the model into `shell.drawer.*`:
  `top`, `more`, `level`, `sections`, `account`, `builder`, `variant`. Only the
  drawer host fills it; elsewhere a template reads empty defaults.
- **Commands.** Eight new entries in `SHELL_COMMANDS`. The host runs them
  through the native handlers, so close-after-click, popup dismissal and saved
  order behave as before. `drawer.reorder` accepts only an exact permutation.
- **Slots.** Pieces that stay native are slots: publication status, the
  viewer's own items, the Things editor section and the account picture. A
  general `icon` slot draws the app's `Icon`.
- **Template.** `schemas/thingtimeApp/drawerComponent.ts`, classes `ttd-`,
  authored with the helpers of `navComponents.ts`. It is part of the
  `thingtime` app suite (Component `drawer`, page `thingtime-drawer`).
- **`ttReorder`.** `Kinds/TemplateReorder.tsx` wraps the element that holds a
  keyed `ttEach` and uses `useHoldReorder`, the hook extracted from the native
  `ReorderableList.tsx`. The spec survives expansion into blocks
  (`templateBlocks.ts`) and is followed by the sharing and copy walkers.

## Found in the browser

Each of these passed the unit tests and only showed when the two drawers were
measured side by side.

| Finding | Cause | Fix |
| --- | --- | --- |
| No highlight on the selected row | The render policy drops `data-selected` | `aria-current`, plus a test over every attribute and `[attr]` selector |
| Groups could not be dragged | The handle selector matched a dropped `data-` attribute | The handle is the `.ttd-group` class |
| Icons showed only their fallback | `data-icon` was dropped | `data-user-icon`, `data-user-icon-size` |
| Hover preview hid the footer | A `fieldset` wrapper's inner box never shrinks under a `max-height` | The host gives that fieldset `display: contents` |
| Second-level rows 6 px shorter | The › button's font size | 16 px, as native |
| More chevron beside its label | Missing `space-between` | Chevron at the right edge, as native |
| Native Actions row showed 🤷‍♂️ | `⚡` without its variation selector is not in the emoji list | `⚡️` in `drawerMenu.tsx` |

## Decisions and assumptions

- The panel chrome stays native. Only the body is a Builder document, so
  resize, scrim and scroll lock cannot be broken by an edited copy.
- `shell.drawer` is filled only inside the drawer. In the Builder editor the
  lists are therefore empty and the row is edited inside its List template.
- Reordering and link actions were added to the grammar as general features,
  not as drawer-only switches, following the rule to extend the framework.
- Selected state uses `aria-current`, which also tells a screen reader.
- The Lopu activity mark is a CSS ring, not the native `LopuTaskRing`.
- Keyboard reordering was not added; the native drawer has none either.
- An archived copy still resolves and stays in use; deleting it restores the
  built-in drawer. This is how saved pages resolve today and also holds for the
  navigation copies. A "Reset to built-in" control was not added.
- No capability version moved: no route's request or response changed, and no
  server validator reads template keys.
- Work split: design, the template, its tests, docs, review and all browser
  checks were done in the main chat; the menu-model extraction, the drawer
  host and scope, the commands and slots, and `ttReorder` with link actions
  were written by two coding subagents from bounded briefs and reviewed
  through their tests, their diffs outside the agreed files, and the live
  comparison above.

## Checks

- `test:nav` 125/125, `test:schemas` 361/361, `test:webpages` 279 pass and 5
  skipped, `test:api-capabilities` 227/227, Shell, Thingtime app, reorder and
  docs tests 194/194, on the tree merged with `main`.
- `lint:files` on every changed file: 0 errors. `typecheck:ratchet`: at
  baseline.
- Live comparison on an isolated local stack with a disposable account: 1280
  and 360 px, signed in and signed out, light and Midnight, left and right
  drawer. Rows are listed in `TESTING.md` under "Thingtime Builder app,
  Builder navigation and element presets".

## Not checked

- Messages unread count and Lopu activity ring on their rows in a browser.
- The Lucide icon style in a browser.
- The desktop app.
- An admin's publication status and the Things editor section inside the
  Builder drawer.
- A second tab following a reorder.

## Open questions for the owner

- Should the Builder editor show the drawer with your real menu while you edit
  it, instead of empty lists?
- Should Settings offer "Reset drawer to built-in", so a copy does not have to
  be deleted in the Builder?
- Should archiving a navigation or drawer copy stop it being used?
