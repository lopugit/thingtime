# PR #1704 — Editable row templates: Messages Chats rows

Branch `claude/builder-chats-rows`, stacked on #1703. Step 3 of the Builder
app plan, part 2 (Spaces rows and settings rows follow).

## What changed

- `Messenger/chatRowFields.ts`: one chat as plain fields (`ShellChatRow` in
  `Shell/shellScope.ts`), plus `inboxConversations` (Chats leaves channels to
  Spaces), `chatAvatarMembers` and `chatPreview`. The native inbox reads it.
- `Messenger/InboxSidebar.tsx`: the people search is now `useInboxSearch`,
  `InboxSearchInput` and `InboxSearchResults`, so the Builder page can draw
  the same search. `InboxSidebar` keeps its props (Share to message uses it).
- `Messenger/MessengerPage.tsx`: fills `shell.messages.chats`, the two search
  parts, the keyed `messages-chat-photo` part and the `messages.open`,
  `messages.requests` and `messages.new-group` handlers.
- `schemas/thingtimeApp/messagesPageComponent.ts`: in Chats, the list column
  draws the title, New group, Message requests, the row template and the
  empty message as blocks. Spaces keeps the `messages-list` slot.

## Decisions

- Photos stay native because a profile photo carries its own crop and zoom
  (`PresentedImage`); letters and AI discs are blocks.
- The search box keeps its typeahead state in a hook both layouts share.
- Spaces waits for a shared way for a block to open a native right-click
  menu (channel rename).
- Pages saved before keep the whole native list: `has.list` stays true and
  the old page's `messages-list` slot still fills in both modes.

## Checks

See the TESTING.md row dated 2026-12-18 ("Builder Messages Chats rows are row
templates"). Summary:

- Row element shots at 1280 and 360 px, native against Builder: identical
  apart from at most 1 level on the rainbow avatars. Builder runs sometimes
  anti-alias text differently; Builder against Builder shows the same.
- Unread styling, hover, the open-chat tint, New group, Message requests,
  the people search, phone turn-taking and Spaces ↔ Chats match.
- The owner's page saved during the Messages PR drew the whole native list
  and worked; after a reset the template draws. Editing a row in the editor
  survives save and reload.
- `test:messenger` 90, `test:nav` 140, `test:schemas` 433, `test:webpages`
  285, `test:components` 89, `test:notifications` 74, lint clean, typecheck 0
  errors.

## Not checked

- Photo avatars, AI chats, a muted chat and the desktop app.
