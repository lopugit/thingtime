# PR 1697: Draw every settings category as a Builder page

Branch `claude/builder-settings-pages`, base `main`, 18 December 2026. Stacked
on PR 1696 (`claude/builder-home-feed`, the home feed as a Builder page),
because both add a row to the same `ShellPageHost` table and the same suite.
The diff shows PR 1696's commits until that merges.

## What it delivers

- In Builder Thingtime, each of the 13 settings categories draws its own
  Builder page (`settings-<tab>`) from the Thingtime app. The settings page
  (`/settings/<tab>`) and the settings popup (`?settings=<tab>`) both use it.
- The category tabs, section cards, titles, descriptions, summaries,
  hairlines and the signed-out card are individually editable blocks. Each
  section's controls stay native in a named slot.
- Native Thingtime stays the default and looks the same. The desktop app
  stays native.
- Settings → Appearance → **Customise settings in Builder** opens the
  Appearance page.

## Where this came from

The project manager session set the order: the home feed, then Settings (one
Builder page per section, keeping the shared popup and page deep links), then
Messages, one PR each, with the same seam and parity proof as before. That is
project-manager guidance, not the owner's typed confirmation.

## Design

- **One item table.** `remix/app/components/Settings/settingsPageItems.ts`
  lists each category's items in order: a section (`eyebrow`,
  `description`, optional `summary`, `anchor`, `open`) or a bare part. The
  native layout and the template both read it, so they cannot drift.
  `settingsHairlines` works out where a hairline separates two bare parts.
  The hairline depends on which items are shown, so it is data
  (`shell.settings.line.<item>`), not CSS.
- **Seam.** `SettingsContent.tsx` builds each item's body once in `entries`
  (with its `has` condition), draws the native list from the table, and in
  Builder mode lazily loads `ShellPageHost` (`page="settings-<tab>"`) with the
  native layout as the Suspense fallback. The host is keyed by tab, so each
  category mounts its own page.
- **Template.** `remix/app/schemas/thingtimeApp/settingsPageComponents.ts`
  generates one Component per category from the table. The classes are
  `ttsp-` (`tts-` belongs to the older appearance Component). The section card
  copies `SettingsSection`'s quiet disclosure styles (`QUIET.disclosure`,
  `QUIET.chevron`), and the tabs copy the Chakra small button variants.
- **Tabs are links.** Each tab is `a[href]` with a `$ui` `settings.tab`
  command. A plain click switches in place (the page navigates; the popup
  changes `?settings=`), and a modified click opens the category in a new
  tab. Non-current tabs omit `aria-current`, as native does.
- **Deep links.** The hash handler opens the enclosing
  `details.ttsp-section` (or one the anchor wraps), as `SettingsSection` does
  for itself natively.
- **Drawer layouts.** The body is now `DrawerLayoutsBody`, a
  `display: contents` span. It reads the open state of its enclosing
  `details` in either layout, so the account's layouts load only when the
  section opens.
- **Suite.** The Thingtime app gains one Component and one page per category.
  `NavStyleSettings` adds **Customise settings in Builder**, which adds the
  pages to an app copy installed before they existed.

## Problems found and fixed

- Block ids for `settings-characters` and `settings-appearance` came out as
  `app-thingtime-settings-characters-`: the shared demo id helper cut the
  name at 34 characters and could leave a trailing dash, which the page
  validator rejects. The helper now trims the dash (`webpageDemos.ts`),
  and the suite block is named `page`. Only ids that already failed
  validation change.
- `lopuDrawerEntry.test.ts` read `SettingsContent.tsx` source for
  `id="secure-vault"`, `id="lopu"` and the Lopu eyebrow. Those now live in the
  item table, so the test reads the table.

## Verification

- Parity used a local isolated stack and a test identity registered through
  the API. Two runs swapped only `SettingsContent.tsx` (main's against this
  branch's), with the interface held fixed. Each run had 43 shots on a fixed
  clock: every category, signed in and out, at 1280 and 360 px, plus opened
  and Midnight variants.
  - Native interface: same DOM except the Drawer layouts body; at most 0.007%
    of pixels differ.
  - Builder interface: 0.000% on all 43.
- Behaviour: native and Builder interface give the same results for tab
  clicks (page and popup), Cmd-click, 10 deep-link hashes, Drawer layouts
  loading and signed-out **Log in**. The 2 px offset after a deep-link scroll
  comes from the two navbars' heights (54 px against 52 px).
- Editor: open from Settings, expand (94 blocks), move the Navigation logo
  up, save and reload; then **Reset to default**.
- Tests: `test:schemas` 403, `test:nav` 134, `test:webpages` 284,
  `test:components` 89 and the demo tests 18 all pass. The new
  `settingsPageComponents.test.ts` has 9 tests. Typecheck 0 errors; lint
  clean.

## Checked after review (18 December 2026)

The project manager session asked for these before Messages:

- **The Admin category as an administrator.** A throwaway local user was made
  admin by restarting the dev stack with `ADMIN_USERNAMES=<username>`.
  - `/settings/admin` and `?settings=admin` show and select the Admin tab and
    draw Global controls, in native and Builder.
  - A non-admin sees no Admin tab on either route, in both layouts.
  - Pixels match main at 1280 and 360 px, light and Midnight, closed and with
    every section open. The open-state differences (0.002 to 0.006%) are live
    admin data: connection counts, refresh times and "created since server"
    totals. Native against native shows the same differences.
  - No horizontal overflow and no page errors.
- **Editing categories other than Appearance**, in the Builder:
  - Account: move Plan above Lopu credits. It saves, stays after a reload,
    and Reset restores the default order.
  - Security: move Tokens above Sign-in aliases. Same result.
- **The cold-load `/settings#lopu-credits` bug.** Cause: React Router's
  `ScrollRestoration` keys every full page load `"default"`, so a fresh load
  restored the previous page's saved position (the top) about 1.8 s after
  the settings page had scrolled to the section. It affects every page and
  is on main, so the fix is its own PR:
  [PR #1699](1699-claude-scroll-restore-full-loads--keep-a-fresh-deep-link-load-on-its-section.md).
  With that fix, `#lopu-credits`, `#gift-invites`, `#secure-vault` and
  `#lopu` land on the first load and stay, in both layouts.

## Not checked

- The desktop app (it keeps native settings by code path).
- Preview and production deployments.
