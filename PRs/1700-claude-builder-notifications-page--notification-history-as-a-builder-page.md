# PR 1700: Notification history as a Builder page

Branch `claude/builder-notifications-page`, base `main`, 18 December 2026.
Stacked on PR 1698 (`claude/builder-messages-page`), which is stacked on PR
1697 and PR 1696. All of them add a row to the same `ShellPageHost` table and
the same suite. The diff shows the earlier PRs' commits until they merge.

## What it delivers

- In Builder Thingtime, `/notifications` draws the viewer's notifications page
  (`thingtime-notifications`) from the Thingtime app.
- These parts are individually editable blocks:
  - the header, with the Settings button
  - the category chips: All, then one chip per category from a keyed `ttEach`
  - **Unread only**
  - the summary line and **Mark all read**
  - the error with **Retry**, the loading spinner, and the empty message with
    **Clear filters**
  - **Load older**, the footnote and the signed-out card with **Log in**
- The search box, the type menu, the two day fields and every notification row
  stay native, in named slots. The rows repeat one keyed slot each.
- Native Thingtime stays the default and looks the same. The desktop app stays
  native.
- Settings → Appearance → **Customise notifications in Builder** opens the page.
- Fix: **Retry** after a failed load now reloads (see below).

## Where this came from

The project manager session set the order after Messages: notifications, then
search, then Builder row templates for the native rows. That is
project-manager guidance, not the owner's typed confirmation.

## Design

- **Seam.** `remix/app/components/Notifications/NotificationsPage.tsx` builds
  the four inputs once and draws each row through `renderRow(id)`.
  - In native mode, or in the desktop app, it draws the native layout
    (`renderNative`).
  - In Builder mode it lazily loads `Shell/ShellPageHost.tsx`
    (`page="notifications"`). The native layout is the Suspense fallback.
- **Template.** `remix/app/schemas/thingtimeApp/notificationsPageComponent.ts`
  (classes `ttnt-`) mirrors the native Chakra layout: `PageShell` width 760,
  `PageHeader`, the filters card, the xs and sm buttons in their solid,
  outline and ghost variants, and the dimmed list while it refreshes.
- **Busy buttons.** Chakra's `isLoading` keeps the label's width and draws a
  spinner over it. Authored CSS drops `position: absolute`, so the busy button
  is an inline grid with the hidden label and the spinner in one cell.
- **Data.** `shell.notificationsPage` (`ShellNotificationsPageScope` in
  `shellScope.ts`). `shell.notifications` was already the bell's count, so the
  page has its own key. The editor shows `EXAMPLE_SHELL_NOTIFICATIONS_PAGE`,
  which turns every part on.
- **Commands.** `notifications.category {category}` accepts only `all` or a
  known category. The others are `.unread`, `.reset`, `.read-all` (ignored
  when nothing is unread), `.retry`, `.more`, `.settings` and `.login`.
- **Slots.** `notifications-search`, `notifications-type`,
  `notifications-since`, `notifications-until` and `notifications-row`.

## The Retry fix

The history load runs when `[user?.id, filtersKey, revision]` changes. The
native Retry button called `updateFilters({ ...filters })`, which writes the
same URL, so `filtersKey` stayed the same and nothing reloaded. On main, after
a failed load, Retry sent 0 requests and the error stayed. Retry now bumps
`revision` in both layouts: 1 request, and the error clears.
`notificationsRetry.test.ts` fails on main and passes here.

## Decisions and assumptions

- The inputs and rows stay native. The search box debounces into the URL and
  the rows own read state and click-through. Drawing each row's fields as
  blocks is the project manager's next step: a shared row template, not code
  for this page alone.
- The chips are a template list over `categories`, so a new category in
  `NOTIFICATION_CATEGORIES` shows up without editing the page.
- The summary text is built in the seam, the same way the native page builds
  it, so both layouts always show the same words.
- Mark all read stays visible when nothing is unread, but marked
  `aria-disabled`, matching the native disabled button.

## Checks

- Typecheck: 0 errors. Lint is clean on the changed TypeScript files.
- Test suites:

  | Suite | Passed |
  | --- | --- |
  | `test:schemas` | 419/419 |
  | `test:nav` | 136/136 |
  | `test:webpages` | 285/285 |
  | `test:components` | 89/89 |
  | `test:notifications` | 58/58 + 12/12 |

- New `notificationsPageComponent.test.ts` (8 tests). It checks:
  - every rule compiles in full
  - no rule reaches native content
  - commands and their inputs, on named buttons or a link with an `href`
  - the pressed, disabled, busy and dimmed states
  - slots, has-flags and the row key
  - defaults and example data
  - block expansion through the page gate
  - the render policy
- New `notificationsRetry.test.ts` (1 test).
- Live parity: see the TESTING.md row dated 2026-12-18. The native refactor
  matches main at 0.000% across 18 shots. The Builder page matches main at
  0.001% to 0.207% (emoji anti-aliasing and the Lopu bubble). Behaviour is the
  same in both layouts. The editor customise, save, reload and reset steps
  work.

## Follow-up checks (project manager review)

- Rows with media: the illustrated and rich-text test notifications draw the
  same in native and Builder at 1280, 360 and 320 px (picture size, bold,
  list, italics, row size). Clicking either marks it read and stays on
  `/notifications`, because test notifications have no link.
- The five category chips: one line at 1280, two lines at 360 and 320, same
  positions in both layouts, no sideways scroll.
- Found and fixed: dark buttons hovered differently. Native Chakra merges its
  own solid hover (`bg: ttInk.600`, the theme's text colour) with the theme's
  dimming, so a pressed chip, a pressed **Unread only** and a dark button turn
  `#5a5a66` at 85% (75% pressed). The Builder page only dimmed the ink fill.
  Its rules now match, and a disabled dark button keeps the ink fill. New test:
  "dark buttons hover and press like native".
- Feed, settings and the Thing page templates have the same hover gap. A
  separate small PR fixes those.

## Not checked

- The desktop app.
