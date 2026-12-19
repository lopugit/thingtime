# PR 1673: Thing page rebuilt from Builder blocks behind the interface switch

Branch `claude/thing-page-builder`, base `main`, 18 December 2026.

## What it delivers

- In Builder Thingtime (the logo menu's **Switch to Builder Thingtime**)
  `/thing/:id` draws a Builder Component for the page's own chrome (header,
  summary card, Views card, preview and data sections) around the same native
  panels, one-to-one with the native page.
- Native Thingtime stays the default and its Thing page is unchanged. The
  desktop app, the admin migration diagnostic and a loaded diagnostic stay
  native.
- Settings → Appearance → **Customise Thing page in Builder** makes the
  viewer's own copy, where every element is its own block. The Builder canvas
  shows an example Thing while editing.

## Where this came from

The project manager session relayed the order "Thing pages, then profile,
each rebuilt from Builder blocks behind the same native/Builder switch, with
native kept as the default". That is project-manager guidance, not the
owner's own typed confirmation, so the order can be changed. The owner's
verified correction of 17 December 2026 still governs the default: native
Thingtime stays the default, and one switch covers the whole interface.

## Design

- **Seam.** `routes/thing.tsx` builds every part once (Thing actions menu,
  fork and transfer, metadata, storage, paths, file location, attachment, file
  preview, post, preview, data, scheduled, comments) and shows either the
  native layout or, in Builder mode, `Shell/ShellThingPageHost.tsx`, loaded
  lazily with the native layout as the Suspense fallback. The chunk is
  requested at module load when the cached interface is Builder.
- **Data.** `shell.thing.*` (`ShellThingScope` in `Shell/shellScope.ts`) holds
  only display values: kind, title, back link, loading, error, ready, name,
  id, author, kinds, audience text, owner and seeded flags, the Open link, the
  Views card, wide mode, the preview heading and note, the post link and
  `has.<part>` per slot. Raw Thing data and the link key never enter the
  template scope; the data view is a slot inside the template's `pre`.
- **Commands.** `thing.copy`, `thing.retry`, `thing.view.toggle {view}` and
  `thing.go {to: back|page|post}`. The host validates the inputs and resolves
  every destination, so a template never names a URL. Links keep a real
  `href`, so a modified click still opens a new tab.
- **Slots and trust.** Fourteen `thing-*` slots. `PageActionSurface` treats
  clicks inside the page as trusted shell commands and does not exclude slot
  content, so placing a stranger's previewed Component inside it would let
  that markup run shell commands with the page's trust. The host therefore
  renders an empty anchor per slot and portals each native part into it from
  outside the trusted surface: React events from a portal bubble through the
  React tree, not the DOM, so they never reach the trusted handler, and each
  part keeps the native page's contexts. Checked live: a preview button that
  calls `preference.set` shows **Preference not changed**.
- **Parity.** The template copies the Chakra values: Card (radius, shadow,
  padding), Button (sizes, solid ink, outline surface, ghost text colour),
  Badge (subtle colours by scheme), Switch (track, thumb, colours), Spinner,
  and Heading line heights below and from `md`. Its rules match only `ttt-`
  (and `ttn-` icon) classes, so they never restyle native slot content; a
  test fails on any rule that could. Buttons and switches reset only
  `border-width`, so the theme's border colour stays as in Chakra.
- **Editing.** `liveComponent.tsx` gives a template outside a Thing page an
  example Thing (`EXAMPLE_SHELL_THING`) while the Builder is editing, so every
  section shows on the canvas. Real pages never read it.

## Verification

- Local isolated stack: disposable mongod replica set, a disposable local
  account, and Things created through the real API (a folder, a Component, a
  webpage, a public post, and a Component whose preview holds a
  `preference.set` button).
- Each Thing opened in native and in Builder Thingtime, measured in hidden
  iframes at 1280 and 360 px, light and Midnight. Text runs (place, size,
  weight, line height, family, letter spacing, transform, colour, opacity),
  page height, horizontal scroll and every coloured or bordered box were
  compared. All identical, apart from the top offset, which is the Builder
  navbar's own height. The only box difference was the 0 px border colour
  of buttons and switches, now fixed.
- Controls: Copy Thing runs the native handler; the Thing actions menu opens
  from its slot; both Views switches toggle (preview off gives the plain
  920 px layout, data on shows the data card); switching back to native works.
- **Customise Thing page in Builder** installs and opens the private page;
  the canvas shows the example Thing; **Expand into editable blocks** makes
  each element its own block. The Thing page then loads the viewer's copy.
- Tests: `test:nav`, `test:schemas`, `test:webpages`, `test:things`,
  `test:thing-metadata`, new `thingPageComponent.test.ts` and the Thing page
  document test; typecheck 0 errors; lint clean.

## Not checked

- A signed-out visitor and another member (fork and seeded badges), the
  loading spinner, the error card with **Try again**, attachment, file and
  scheduled Things, long comment threads, and saving an edit to the page.
- The border-colour fix through the built-in Component in a browser: the test
  account already had its own installed copy, which keeps the earlier
  template.

## Decisions to revisit

- A saved copy of the page is frozen: later fixes to the built-in Thing page
  do not reach it (as for the drawer and navbars).
- The Copy button's disabled state is gone: once a Thing loads its data
  always exists.
- Reduced motion stops the spinner and transitions; the native page does not.
- On the first Builder load the native layout is the fallback, so slot state
  (an open menu, a typed comment) remounts once when the Builder chunk arrives.
