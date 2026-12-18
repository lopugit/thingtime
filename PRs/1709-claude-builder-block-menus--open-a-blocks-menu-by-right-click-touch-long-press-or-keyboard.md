# PR #1709: Open a block's menu by right-click, touch long-press or keyboard

Branch `claude/builder-block-menus`, stacked on #1708. Asked for by the
project manager after #1703: make the block menu a general Builder primitive,
not one for Messages only. It must cover mouse, touch long-press and keyboard,
and a long-press must not start a drag.

## What changed

- `Shell/blockMenuCore.ts` (pure, unit-tested):
  - `BlockMenuSpec`: items for the shared `ThingContextMenu`, or a native
    `node`.
  - `blockMenuModel` and `hasBlockMenuItems`.
  - `isMenuKey`: the context-menu key, or Shift+F10.
  - `keyboardMenuPoint`.
  - `createLongPress`: 500 ms, a 10 px slop, `pressing`, `fired`, `claim`
    and `consume`.
- `Shell/BlockMenu.tsx`: `useBlockMenu(resolve)` returns `triggerProps` (to
  spread on the element) and `menu` (to render).
- `ThingContextMenu`: an `autoFocus` prop that focuses the first item on open,
  for menus opened from the keyboard.
- `ShellPageHost` uses the hook for `data-user-shell-menu` blocks. The native
  Spaces `RowButton` uses it too.
- `channelMenu` in `spaceRowFields.ts` builds the channel menu once for both
  layouts. `PointerMenu.tsx` is removed.

## Commit note

The first feature commit (`d55f852568`) holds only the removal of
`PointerMenu.tsx`: a failed `git add` left the other files out. The next
commit (`b563eaee85`) adds them. No force-push was used. The branch builds
from its head; the commit in between does not.

## Decisions

- The long-press timer starts only on a target that has a menu, so other
  blocks keep their own touch behaviour.
- On Android the browser fires `contextmenu` during a long-press. The press
  claims it, so the menu opens once and the click is dropped.
- A keyboard-opened menu gives focus back to its trigger on close. A menu
  opened by pointer leaves focus where it was.

## Checks

See the TESTING.md row dated 2026-12-19 ("Block menus open from the mouse, a
touch and the keyboard") and the PR body.

## Not checked

- A real phone.
- A menu drawn from a native part (`node`): nothing uses it yet.
- The desktop app.
