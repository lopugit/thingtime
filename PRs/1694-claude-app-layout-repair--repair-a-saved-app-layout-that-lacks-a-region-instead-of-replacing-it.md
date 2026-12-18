# PR #1694: Repair a saved app layout that lacks a region instead of replacing it

Branch `claude/app-layout-repair`, follow-up to #1689 (the app layout as a
Builder page). Date: 2026-12-18.

## Why

#1689 drew the whole built-in layout whenever a viewer's saved
`thingtime-app` copy did not hold every region exactly once. A newer build
that adds a region would then throw away every viewer's arrangement until
they pressed Reset. The project manager, applying the owner's
choice-over-replacement rule: "never throw away a user's arrangement.
Instead, insert each missing new region into the viewer's saved copy, at its
built-in position relative to its neighbours."

## What changed

- `remix/app/schemas/thingtimeApp/appLayout.ts`: `acceptAppLayout` refuses
  only repeated or unknown regions and blocks holding a region's id. For each
  region the copy lacks, in built-in order (frames before their regions), it
  inserts a native block after the nearest earlier built-in neighbour present
  in the copy, else before the nearest later one, else at the end of its
  frame, else at the end. The repair runs on a copy at draw time; the saved
  page is not rewritten.
- The Builder's "newer built-in version" note from #1676 already covers this
  page: `suitePageRevision` hashes the page's blocks, so a new region changes
  the revision. Reset to default is unchanged.
- Docs: `DECISIONS.md` (new entry), the UI shell feature map, `TESTING.md`,
  `remix/CHANGELOG.md`.

## Tracked shortcut

Blocks a viewer adds beside the regions draw, but no page Action surface
wraps the app layout, so their Actions do not run. The `shortcut:` comment in
`remix/app/components/Shell/AppLayoutHost.tsx` marks it; add an Action
surface when someone needs interactive blocks in the app layout.

## Checks

- `appLayout.test.ts`, three new cases: a copy missing `lopu` and `footer`
  keeps the viewer's moved `nav` and gets both regions in their built-in
  slots; a missing region goes next to its nearest neighbour after that
  neighbour moved; a missing frame returns with its missing regions inside.
- Live, local isolated stack (disposable replica set), signed-in test
  account, Builder Thingtime: saved a copy with `nav` moved down and the
  `lopu` region removed from the save request. `#lopuPageViewport` kept
  devkit, page scroll, nav, drawer and the Lopu launcher drew. Reset to
  default restored all 33 regions.
- `test:schemas` 396/0, `test:nav` 134/0, typecheck 0 errors, lint clean on
  the changed files.

## Not checked

- The desktop app (it always draws the built-in layout).
- The preview deployment.
- The Builder editor shows the saved copy as saved (without the new region)
  until Reset; only the drawn app is repaired.
