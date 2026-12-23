# PR #1775: Passwords page as a Builder page

Branch `claude/builder-passwords-page`, from `main`.

## What changed

- In Builder Thingtime (not the desktop app) `/passwords` draws the viewer's
  `thingtime-passwords` page from
  `schemas/thingtimeApp/passwordsPageComponent.ts` (classes `ttpw-`).
  `Passwords/PasswordManager.tsx` is the seam. It builds each region once. It
  draws the native layout in the desktop app. Elsewhere it loads
  `ShellPageHost` (`page="passwords"`) lazily, with the native layout as the
  Suspense fallback. The dialogs mount once outside both layouts.
- Data: `shell.passwords` (`ShellPasswordsScope`): `unconfigured`, `error`,
  `view` and `has.<part>`. Nothing else.
- Commands: none.
- Slots: `passwords-toolbar`, `passwords-setup`, `passwords-verification`,
  `passwords-passkey`, `passwords-vaults`, `passwords-vault-header`,
  `passwords-filters`, `passwords-list`, `passwords-status` and
  `passwords-editor`.
- Settings → Appearance gains **Customise passwords page in Builder**. The
  Thingtime app suite gains the Passwords page and its Component.
- `PasswordAuthenticatorSetup` is now a hook,
  `usePasswordAuthenticatorSetup`, that the page calls. Its session cancels a
  waiting authenticator setup when it ends. As a component it would have ended
  when the native layout gave way to the Builder page.
- Focus moves to an opened entry's heading from inside the editor
  (`OpenedEntryFocus`). In the Builder page the editor mounts a moment after
  the entry opens, so an effect on the page would have run too early.

## Who sees this

On `main` the interface mode is always `builder` on the web
(`resolveNavPreference` in `Nav/navVariant.ts`, from PR #1767). So this page is
live for every signed-in person on the web as soon as it is merged. It is not
opt-in. The native layout stays for the desktop app and until the Builder
module arrives.

## Decisions

- The page arranges the password manager's parts. It does not copy them. Each
  part is already a set of editable layouts, and people may have saved their
  own. The two notices, the columns and the open entry's card are blocks.
- The page's scope holds layout state only, because any Component on a page can
  read the whole scope. `shellPasswordsScope.test.ts` builds it from a state
  full of marked values and fails if one appears.
- A button that a person adds to the page cannot collect the entry form.
  `gatherFormFields` (`Builder/webpageRuntime.tsx`) skips every field inside a
  slot, and `webpageRuntime.test.ts` covers that.
- The page is not remembered for the Builder canvas. The error text can come
  from the server, so the canvas always shows the example.
- Each slot appears once and keeps its place in every state. A slot that moved
  would mount its part again and drop unsaved text. The columns change through
  `data-user-view` and CSS.
- The vault rail's `position: sticky` stays on the native element, because page
  styles refuse `position` on purpose.
- The page for a signed-out or temporary person stays native.

## Checks

- Tests for Shell, Passwords, settings, navigation and the Thingtime app
  schemas: 444 run, 443 pass, 0 fail, 1 skipped (a fixture test that skips
  itself).
- `tsc --noEmit`: 0 errors.
- `lint:files` on every changed file: 0 errors. Two `react-hooks` warnings on
  one line of `PasswordManager.tsx` that this change does not touch.
- `test-authenticator-setup-ui.mjs`: passes on desktop and mobile.
- Parity, 1280 and 360 px, Thingtime and Midnight. Six states: the list with
  entries, an empty list, an open entry, the same entry in edit mode, a search
  with no result, and both notices showing.
  - Builder page against the native layout, same build: 0 px differ on all 24
    shots. One box differs: the vault column's `aside` measures 12 px shorter,
    because a bottom margin now falls outside it. It draws nothing, and
    everything after it sits at the same place.
  - Native layout, main's page against this branch, same data: 0 px differ on
    22 of 24 shots. Desktop app's layout (Thingtime theme): 0 px on 10 of 12.
    On the other 4, two or three button texts are 0.1 px wider or narrower.
    Main's build differs from itself in the same way between runs. The DOM and
    every computed style of the open entry match on all 368 elements.
- Behaviour, 25 checks, all pass in the Builder page and with the desktop
  app's layout: add, save, reopen, edit, cancel, delete with its confirmation,
  a refused empty title, search, sort, create a vault and switch vaults, Import
  and Export open and close, reload, focus to the opened entry's heading and
  back to its row, a revealed password masked when the page is hidden, and an
  unsaved draft kept in the same field through 1280, 1000, 700, 360 and back to
  1280 px.
- A draft and a search typed before the Builder module arrives are still there
  after it does.
- `/passwords#invites` scrolls to the invitation, and Decline removes it.
- Builder editor: the notice text and the open entry's card were edited
  separately, saved, and shown on `/passwords` after a reload. Search was moved
  below the list (**Select parent** twice, then **Move down**), and it still
  filtered from there. **Reset to default** put everything back. The canvas held
  no entry, username or vault. Nothing from the vault was in `localStorage` or
  `sessionStorage`.

## Found, not changed

- The vault rail does not stick while the page scrolls, in any layout and also
  before this change. `mainFlexRoot` in `Layout/Main.tsx` has
  `overflow: hidden`, which switches `position: sticky` off for every page.
  With `overflow: clip` set there in the browser, the rail sticks at 64 px in
  the native layout and in the Builder page.

## Not checked

- The real desktop app. Its layout was checked in a browser with a stand-in
  for its bridge. That page never asked for the Builder module.
- A real authenticator setup sent by a native app, passkeys, and Touch ID.
