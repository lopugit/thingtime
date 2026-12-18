# PR #1702 — Builder dark buttons hover like native

Branch `claude/builder-dark-hover`, stacked on #1701 (Search).

## What changed

- Native dark buttons are Chakra's neutral solid Button. The theme
  (`Providers/Chakra/Components/Button.tsx`) only dims on hover, but Chakra
  merges its own solid hover (`bg: ttInk.600`, which is `--tt-text`) under
  it. A hovered native dark button therefore shows `rgb(90, 90, 102)` at 85%,
  and 75% while pressed.
- Builder templates fixed here: feed `.ttf-solid` (**Branch a copy**; the
  busy, disabled copy keeps the ink fill), settings
  `.ttsp-tab[aria-current="page"]` and `.ttsp-login`, and Thing page
  `.ttt-ink` (**Copy Thing**). Notifications and Search were fixed in #1700
  and #1701.
- `schemas/thingtimeApp/darkButtonHover.test.ts` walks every Thingtime app
  Component. For each rule with the ink fill and card text, any `:hover` or
  `:active` rule must use the text colour. It fails on the old feed rules.

## Decision

- The Builder pages copy what native shows, not what the theme file intends.
  If the merged hover is later judged a bug, fix the theme and these rules
  together.

## Checks

- `test:schemas` 431 pass, lint clean, typecheck 0 errors.
- Live, 1280 px, native and Builder: the current settings tab and **Copy
  Thing** read `rgb(90, 90, 102)` at 0.85 hovered and 0.75 pressed.

## Not checked

- Live: the feed's **Branch a copy** (shared feed only) and signed-out
  Settings **Log in** (an overlay covers it in both layouts). The desktop
  app keeps native pages.
