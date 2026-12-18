# PR 1662 — Thingtime Builder app, Builder navigation and plain HTML element presets

Branch: `claude/thingtime-builder-app` → `main`
Date: 2026-12-17

## Request

The owner asked for the three navigation concepts (Halo, Command, Orbit) to be
built as Builder Components and placed on Builder pages; for a **Thingtime**
Builder app that will become the entry point for rebuilding all of Thingtime in
its own Builder; for a Settings Component whose theme option can swap the
navigation style; for plain HTML elements in the Builder palette (Column and Row
as `div` presets); and for editing affordances such as "Edit values" to appear
only in the Builder, not inside a Component's own output. The stated goal is
that all of Thingtime becomes customisable.

## What shipped

| Area | Where | Notes |
| --- | --- | --- |
| Thingtime app suite | `remix/app/schemas/appSuites/thingtime.ts` | Pages `thingtime` (entry), `thingtime-settings`, `thingtime-nav-<style>`. Pages follow the viewer's theme (`app.background`). |
| Navigation Components | `remix/app/schemas/thingtimeApp/navComponents.ts` | Plain template trees. Three width tiers by container query: below 760 px, from 760 px, from 1040 px. Top regions are 52 px. |
| Settings Component | `remix/app/schemas/thingtimeApp/settingsComponent.ts` | Theme, navigation style, drawer side, links to every settings tab. |
| App shell contract | `remix/app/components/Shell/` | Commands, `shell` scope, insets, navigation host. Template schema 1.8.0. |
| Navigation preference | `remix/app/components/Nav/navVariant.ts`, `useNavVariant.tsx`, `Settings/NavStyleSettings.tsx` | `thingtime.settings.nav.variant`, cache `tt-nav-variant`, default `classic`. |
| Element presets | `remix/app/components/Builder/elementPresets.ts` | Column, Row and Grid are `div` presets; `blockLayout` reads both forms. |
| Program editor as Builder chrome | `remix/app/webPlatform/programEditors.ts`, `Builder/ReusableProgramEditors.tsx` | Drafts are kept per block, viewer and program so View's redraw does not lose them. |
| Suite install creates an app | `remix/app/api/utils/webpages/suites.ts` | One private app folder per viewer and suite, found by `metadata.suiteKey`. `api.webpages-suites-install` 1.7.0. |

## Decisions

- **The navigation bar is a Builder page document.** The built-in Component
  draws first with no request. The viewer's own page `thingtime-nav-<style>`
  replaces it when one exists. A seeded copy or another person's page never
  does, so nobody can change someone else's navigation.
- **Classic stays the default**, and the desktop app keeps it, because the
  classic bar also draws the desktop window's title bar.
- **`preference.set` is trusted-context only** (navigation host, the viewer's
  own pages, seeded app pages). Other commands need a user gesture and run
  anywhere.
- **The Settings Component covers Appearance** (theme, navigation style, drawer
  side) and links to the native tabs. Account, security and password controls
  keep their native verification flows.
- **Suite installs create a Builder app for every app suite**, not only
  Thingtime, and app parts drop "demo" from their names.
- **Orbit on desktop** puts Lopu in the top bar and hides the dock. **Halo on a
  phone** leaves Home to the page menu to keep the search field usable.
- The Builder navigations drew a plain accent-coloured logo, not the viewer's
  customised `nav-logo` document from PR 1659. A follow-up change adds the
  `data-user-shell-slot="logo"` slot, which draws the saved logo.

## Problems found while testing

1. **Overlap at mid widths.** Command's prompt overlapped Home near 900 px. A
   third width tier (1040 px) and explicit grid columns fixed it; measured from
   320 px to 1280 px with no overlap.
2. **Orbit's dock sat under the top bar** and the bottom inset read the full
   viewport height, because wrappers between the fixed layer and the authored
   root were not full height. Fixed in `ShellNavHost.tsx` and `shellInsets.ts`.
3. **Midnight theme.** App pages kept a fixed light background, so headings
   vanished; `SuiteAppDef.background` now lets an app follow the theme.
   Orbit's dark pill and dock had no edge on a dark page; both gained a 1 px
   border.
4. **Builder showed no app after installing a suite.** The install now creates
   the app folder.
5. **`check-web-standards-browser.mjs` failed** after the program editor moved.
   It was rewritten to edit through the Builder inspector, and two races were
   removed: Run was pressed before the Builder had left the page, and before
   View had finished redrawing the block.
6. **Blocks list showed a bare id** for a Component block. `blockLabel` takes
   the Component's name, and labels unnamed elements by `aria-label` or class.

## Known limits

- An empty box element (for example Command's 2 px rainbow line) shows a drop
  well in Builder edit mode.
- A full suite install (not `onlyMissing`) replaces edited parts. This was
  already so; **Customise in Builder** uses `onlyMissing`.
- Two first installs at the same instant could create two apps; later installs
  use the oldest.
- Builder View redraws a block once after its page resolves. A Run pressed in
  that first second is lost. Not changed here.
- A page's theme variables flash to the default for a frame on load when a
  non-default theme is active. Theme loading was not touched in this PR.

## Not checked by hand

See the unchecked boxes in `TESTING.md` → "Thingtime Builder app, Builder
navigation and element presets": the refusal notice for `preference.set` on a
foreign page, keyboard focus rings on every control, Back/Forward/Refresh/Home
and the page-edit toggles from each Builder navigation, the palette as a 390 px
sheet, and the desktop app.

## Next

Drawer, Thing pages, posts and the profile page are the next parts to rebuild
as Components in the `thingtime` suite.
