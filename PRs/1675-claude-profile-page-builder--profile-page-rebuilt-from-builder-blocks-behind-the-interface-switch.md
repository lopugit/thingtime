# PR 1675: Profile page rebuilt from Builder blocks behind the interface switch

Branch `claude/profile-page-builder`, base `main`, 18 December 2026. Stacked
on PR 1673 (the Thing page).

## What it delivers

- In Builder Thingtime, `/profile` and `/profile/<username>` draw a Builder
  Component for the page's own chrome around the same native parts, one-to-one
  with the native page.
- Native Thingtime stays the default and its profile is unchanged. The desktop
  app stays native.
- Settings → Appearance → **Customise profile page in Builder** makes the
  viewer's own copy. The Builder canvas shows an example profile while editing.

## Where this came from

The project manager session relayed the order "Thing pages, then profile, each
rebuilt from Builder blocks behind the same native/Builder switch, with native
kept as the default". That is project-manager guidance, not the owner's typed
confirmation.

## Design

- **Seam.** `Profile/ProfilePage.tsx` builds each native part once: banner,
  avatar, bio (`MentionText`), relationship controls, activity heatmap,
  advanced filters, composer, posts and the Edit profile dialog. Native mode
  renders the old layout through those parts. Builder mode loads
  `Shell/ShellPageHost.tsx` lazily, with the native layout as the Suspense
  fallback. The Edit profile dialog stays outside the host in both modes.
- **One host.** `ShellThingPageHost.tsx` became `ShellPageHost.tsx`. Its
  `PAGES` table maps `thing` and `profile` to their saved page key, cache key,
  built-in Component and slot names. Handlers are keyed by the command name
  (`ShellCommandHandlers`) and run through `runShellCommand`. A command the
  page does not handle goes to the app shell. `ShellPageScopeContext` carries
  `shell.thing` or `shell.profile`.
- **Data.** `shell.profile.*` holds only display values. Exactly one of
  `anonymous`, `missing`, `loading` and `ready` is set. The other fields are
  the username, name, identity line, email line, bio placeholder, joined line,
  Share, the theme chip, the claim link of a temporary profile, the self flag,
  Resend, the filters button state and `has.<part>`.
- **Commands.** `profile.edit`, `profile.logout`, `profile.resend`,
  `profile.share`, `profile.theme`, `profile.filters.toggle` and
  `profile.go {to}`. The host resolves each destination, so a template never
  names a URL. Links keep their `href`.
- **Parity.** The template copies the Chakra values:
  - Button sizes sm and xs.
  - The outline variant's `border: 0px solid`, whose colour follows the text.
  - The rainbow buttons and the rainbow headings: the `moving-rainbow`
    animation, `background-clip: text`, `color: transparent` and
    `-webkit-text-fill-color: transparent`.
  - The 680 px column from `sm`.
  - The `-48px` avatar row, positioned relative with no `z-index`, which
    template CSS refuses.
- **Framework.** Gradient text needs `-webkit-background-clip` and
  `-webkit-text-fill-color`. Before this change the template CSS compiler
  dropped every vendor property. It now allows exactly those two.

## Verification

- `test:nav` 128/128, `test:schemas` 377/377, `test:webpages` 280/280,
  `typecheck` 0 errors, lint clean, `test:content-execution:route` passes on
  the compiled `/thing` route.
- Local isolated stack with hidden-iframe snapshots comparing native and
  Builder at 1280 and 360 px. Pages covered:
  - your own profile and another member's, in Midnight;
  - another member's and a missing username, signed out, in the light theme;
  - the signed-out hero.

  Text runs and coloured boxes match in every case. The page height differs by
  the Builder navbar's 2 px clearance.
- The first comparison found two differences, both now fixed:
  - Outline buttons' border colour: native is `currentColor` and invisible at
    0 px.
  - The not-found heading's computed `color`: native is `transparent`.
- Controls in Builder mode run the native handlers: Advanced, Edit profile,
  Share, All settings, Resend and Log out.

## Not checked

A temporary account, a worn public theme chip and its try-on, the loading
placeholder, a profile with images, the desktop app, and saving an edit to the
page. `TESTING.md` lists them.
