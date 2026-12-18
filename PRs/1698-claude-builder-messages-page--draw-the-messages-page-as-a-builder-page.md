# PR 1698: Draw the Messages page as a Builder page

Branch `claude/builder-messages-page`, base `main`, 18 December 2026. Stacked
on PR 1697 (`claude/builder-settings-pages`), which is stacked on PR 1696
(`claude/builder-home-feed`). All three add a row to the same `ShellPageHost`
table and the same suite. The diff shows the earlier PRs' commits until they
merge.

## What it delivers

- In Builder Thingtime, `/messages` draws the viewer's Messages page
  (`thingtime-messages`) from the Thingtime app.
- These parts are individually editable blocks:
  - the column card and header
  - the Spaces / Chats switch, which marks the current mode pressed
  - the ✦ AI button
  - the empty message
- The **Show Lopu chats** checkbox, the Spaces or Chats list and the open
  conversation stay native in named slots.
- The dialogs stay outside the page, so they open the same in both layouts.
  They are: new chat, new Space, Space settings, AI apps and chat details.
- Native Thingtime stays the default and looks the same. The desktop app
  stays native.
- Settings → Appearance → **Customise Messages in Builder** opens the page.

## Where this came from

The project manager session set the order: the home feed, then Settings, then
Messages, one PR each, with the same seam and parity proof as before. That is
project-manager guidance, not the owner's typed confirmation.

## Design

- **Seam.** `remix/app/components/Messenger/MessengerPage.tsx` builds the
  Lopu checkbox, the list (`sidebar`) and the conversation (`mainPane`) once.
  - In native mode, or in the desktop app, it draws the native layout
    (`renderNative`).
  - In Builder mode it lazily loads `Shell/ShellPageHost.tsx`
    (`page="messages"`). The native layout is the Suspense fallback.
  - The dialogs render beside the host, so they mount exactly once in both
    layouts.
- **Template.** `remix/app/schemas/thingtimeApp/messagesPageComponent.ts`
  (classes `ttm-`) mirrors the native Chakra layout:
  - the 1400 px card with nav clearance
  - the 340 px list (300 px in Spaces)
  - the xs ghost buttons
  - the pill switch
  - the empty state
- **Data.** `shell.messages` (`ShellMessagesScope` in `shellScope.ts`):
  - `mode`
  - `show.list` and `show.conversation` (a phone shows one)
  - `empty.visible`, `empty.icon` and `empty.text`
  - `has.<part>`
  The editor shows `EXAMPLE_SHELL_MESSAGES`, which turns every part on.
- **Commands.**
  - `messages.mode {mode}` calls the native `switchMode` and accepts only
    `slack` or `messenger`.
  - `messages.ai` opens the AI apps dialog.
- **Slots.** `messages-lopu-toggle`, `messages-list` and
  `messages-conversation`.

## Decisions and assumptions

- The list and the conversation stay native. They hold live polling, drafts,
  read state, thread panes and composer focus. Rebuilding them as blocks
  would be a separate, much larger change.
- Authored CSS allows only `position: static | relative`. The native ✦ AI
  button is absolutely positioned, so the Builder header is a three-column
  grid instead: the switch is centred and ✦ AI sits at the right edge. It
  measures the same, with 0.000% pixel difference.
- The empty message is two blocks, the icon and the text, so each can be
  selected and styled separately.
- The customise button opens this one page. It sits after the feed's button
  and before the settings button.

## Checks

- Typecheck: 0 errors. Lint is clean on the 13 changed TypeScript files.
- Test suites:

  | Suite | Passed |
  | --- | --- |
  | `test:schemas` | 411/411 |
  | `test:nav` | 135/135 |
  | `test:webpages` | 285/285 |
  | `test:components` | 89/89 |
  | `test:messenger` | 72/72 + 14/14 |

- New `messagesPageComponent.test.ts` (8 tests). It checks:
  - every rule compiles in full
  - no rule reaches native content
  - commands and their inputs
  - the pressed state
  - slots and has-flags
  - defaults and example data
  - block expansion through the page gate
  - the render policy
- Live parity: see the TESTING.md row dated 2026-12-18. The native refactor
  and the Builder page each match main at 0.000% across 10 shots. Behaviour
  is the same in both layouts. The editor customise, save, reload and reset
  steps work.

## Not checked

- The Lopu 1:1 chat. The test identity is refused one: `/api/v1/lopu/chats`
  returned 403.
- Group chats, threads, a Space overview with several channels, and invites.
- The desktop app.
