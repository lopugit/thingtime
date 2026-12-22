# PR #1706 — Editable row templates: Messages Spaces rows

Branch `claude/builder-spaces-rows`, stacked on #1704. Step 3 of the Builder
app plan, part 3 (settings section rows follow).

## What changed

- `Messenger/spaceRowFields.ts`: the Spaces list as plain fields
  (`ShellSpacesScope` in `Shell/shellScope.ts`), plus the helpers the native
  sidebar now uses: `activeCommunity`, `isCommunityAdmin`, `spaceSections`,
  `sectionKey`, `channelMenuItems` and `unreadBadge`.
- `Messenger/SlackSidebar.tsx`: reads those helpers, takes the fold state as
  props (`collapsed`, `onToggleSection`), and exports its three menus
  (`SpacesAddMenu`, `SpaceSettingsMenu`, `SectionMenu`). Its row menu is the
  shared `Shell/PointerMenu.tsx`.
- `Messenger/MessengerPage.tsx`: builds the sidebar's props once
  (`slackProps`), keeps the fold state, fills `shell.messages.spaces`, the
  menu slots, the `messages-channel` right-click menu and the Spaces
  commands.
- `Shell/ShellPageHost.tsx`: `menus` prop. A block marked
  `data-user-shell-menu="<name>"` opens that menu for its
  `data-user-shell-key` on right-click; with no items the browser's own menu
  shows.
- `schemas/thingtimeApp/messagesPageComponent.ts`: the Spaces list as blocks,
  and the list column picks Chats or Spaces through `show.chats` /
  `show.spaces` (the editor shows both).
- `messages-list` moved to `LEGACY_ROW_SLOT_NAMES` and `has.list` to
  `LEGACY_MESSAGES_PAGE_PARTS`: still filled for older saved pages.

## Decisions

- Right-click menus are a general block attribute, not a native row.
- Menus that open from a button stay native slots, so their placement and
  styling match.
- `community.addChannel` (not `managed`), so every flag the template reads
  is true in the editor example and the button can be selected there.
- The theme's `outline` button is a wash with no border; Join matches it.

## Checks

See the TESTING.md row dated 2026-12-18 ("Builder Messages Spaces rows are
row templates"). Summary:

- Every Spaces control as an element at 1280 and 360 px, native against
  Builder, in the default, Contrast and Midnight themes: identical (0 levels).
  The no-communities state is identical too.
- Behaviour matches line for line, including right-click Rename.
- Chats parity is unchanged.
- An editor edit survives save and reload, and right-click survives the save.
- `test:messenger` 94, `test:nav` 140, `test:schemas` 434, `test:webpages`
  285, `test:components` 89, `test:notifications` 74, lint clean, typecheck 0
  errors.

## Not checked

- Community direct messages (none can be made locally), an AI app's
  community, a long community name, and the desktop app.
