# PR 1667: Logo menu: switch between native and Builder Thingtime, pick any navigation

Branch `claude/shell-nav-default-logo-edit`, base `main`, 17 December 2026.

## What it delivers

- The navigation logo's menu ends its Thingtime section with **Switch to
  Builder Thingtime** / **Switch to native Thingtime**, and a **Navigation**
  section lists every navigation style with a tick on the one drawn.
- Native Thingtime with the Classic bar stays the default.
- The page menu offers **Edit** on a page that shows one Thing, following that
  Thing's own context menu.
- The classic phone bar shows one brand mark, the logo.
- Halo, Command and Orbit gained the Classic behaviours they lacked.

## How the request changed during the work

1. The project manager chat first answered "should a Builder navigation
   replace Classic as the default?" with yes, on a measured parity check. A
   read-only parity audit counted gaps per style (Halo 14, Command 11, Orbit
   13), so Command was picked and the gaps were fixed on this branch.
2. The owner then said: "Let's not replace nav with builder nav just yet,
   instead let's add a Thingtime nav logo context menu option for toggling
   between builder based Thingtime and native react hardcode components
   Thingtime please". The default switch and its cache migration were removed
   before anything was pushed. The parity fixes stayed, because they serve
   anyone who chooses a Builder navigation.
3. The project manager chat relayed one more request, to make the navigation
   switchable between all variants. That became the Navigation section.

## Design

One rule, `resolveNavPreference(storedMode, storedVariant)` in
`remix/app/components/Nav/navVariant.ts`:

| Saved mode | Saved Builder style | Interface | Navbar drawn |
| --- | --- | --- | --- |
| none | none | native | Classic |
| none | Halo, Command or Orbit | builder | that style |
| `native` | any | native | Classic |
| `builder` | none | builder | Command |
| `builder` | a style | builder | that style |

- The mode is `thingtime.settings.interface.mode`; the style stays at
  `thingtime.settings.nav.variant`. Both are saved the same way as before
  (namespace `nav`, out of the undo timeline, broadcast across tabs).
- Choosing Classic saves only the mode, so the Builder style is remembered.
- The second row keeps the choice of anyone who picked a Builder navigation
  before the mode existed.
- The first-paint cache `tt-nav-variant` holds the navbar actually drawn.
- The switch, the Navigation section and Settings → Appearance → Navigation
  style all go through `useNavVariant`, so they cannot disagree.
- The mode is one switch for the whole interface. Today only the navigation
  has a Builder version. The drawer rebuild will read the same mode.

## Decisions and assumptions

- **Classic stays the default** (owner, 17 December 2026).
- **One whole-interface switch, default native, same storage as the
  appearance choice** (project manager's reading of the owner's request).
- **Command is the Builder style used until one is chosen.** It had the fewest
  parity gaps and is a full-width 52 px top bar like Classic.
- **The desktop app shows neither control.** It always draws Classic because
  the Classic bar also draws the window titlebar.
- **Phones keep Back, Forward and Refresh in the page menu** for the Builder
  styles, two taps away, instead of on the bar.
- **Edit mirrors the Thing's own menu.** No new permission. A collaborator who
  may edit through a custom audience but does not own the Thing gets no Edit,
  as in that menu today, because the client is not told a viewer may edit.
  `/things/<path>` is the browser's own tree, so its Edit is always offered.
- **Storage is per device and account, not synced between devices**, the same
  as the navigation style before this change.
- **The classic phone bar loses its 🦄 home link.** Home is in the logo's menu.

## Checks

- Automated: `test:nav` 106/106, `test:schemas` 354/354, `test:webpages` 268
  pass and 5 skipped, `test:api-capabilities` 227/227, Shell and Thingtime app
  tests 43/43, lint with 0 errors, `typecheck:ratchet` at baseline.
- Live browser on an isolated local stack with disposable accounts, at 1280
  and 360 px, signed out and signed in: recorded in `TESTING.md` under
  "Navigation logo and page menu" and "Thingtime Builder app, Builder
  navigation and element presets".

## Not checked

- Lopu busy mark while a reply streams (no model on the local stack).
- The desktop app.
- A second tab following the switch without a reload.
- `/media/<id>` and `/actions/<id>` Edit in a browser.
- Production with a signed-in account.

## Open questions for the owner

- Should the interface mode and navigation style sync between a person's
  devices? Today they are saved on each device.
- Should collaborators with write access through a custom audience get Edit?
  That needs the server to tell the client which Things the viewer may edit.
