# PR 1699: Keep a fresh deep-link load on its section

Branch `claude/scroll-restore-full-loads`, base `main`, 18 December 2026.

## What it fixes

A fresh load of a deep link such as `/settings#lopu-credits` scrolled to its
section, then jumped back to the top about a second later. A second visit
seemed to work. It happened in native and Builder settings alike, and on
`main`.

## Where this came from

I found it while checking the Builder settings pages (PR 1697) and noted it as
"found on main too". The project manager session asked for a fix in both
layouts with a regression test, in PR 1697 or a small PR of its own. It is an
app-wide root change, so it is its own PR.

## Cause

React Router gives the location of every full page load the key `"default"`.
`ScrollRestoration` saves scroll positions by that key in `sessionStorage`,
so every document opened in one tab shared one saved position.

When the router finished its first load (about 1.8 s in dev), it restored
the previous page's position (`/`, y=0). That landed on top of the settings
page's own scroll to the section, which had already stopped. Tracing
`window.scrollTo` showed the call coming from React Router's restore effect.

## Fix

- `remix/app/components/Shell/scrollRestorationKey.ts` keys a full page load
  by its URL (`pathname + search + hash`). In-app navigations keep their own
  history entry key.
- The `scroll-restoration` region in `remix/app/components/Shell/AppLayoutHost.tsx` passes it as `getKey` (it was `root.tsx` until #1689 moved the app's regions into `AppLayoutHost`).
- Effect: a reload still returns to its saved position, a new page starts at
  the top, and Back still returns to where it was.

## Checks

- `Shell/scrollRestorationKey.test.ts` (3 tests, in `test:nav`).
- `test:nav` 135/135. Lint is clean. Typecheck: 0 errors.
- Live on a local isolated stack, with the Builder settings pages from PR 1697
  plus this change, in native and Builder:
  - `#lopu-credits`, `#gift-invites`, `#secure-vault` and `#lopu` land on the
    first load and stay.
  - A reload keeps its position.
  - A new full load starts at the top.
  - Back returns to the earlier position.

### After merging main (PR 1689: the app layout is a Builder page)

PR 1689 moved `ScrollRestoration` from `root.tsx` into the
`scroll-restoration` region of `Shell/AppLayoutHost.tsx`, so the merge put
`getKey={scrollRestorationKey}` there. Re-checked on 19 December 2026 at merge
commit 59a54bc634, on a local isolated stack (headless Chromium, 1280 × 900,
local test account). Each run: leave a tab on `/things`, cold-load
`/settings#lopu-credits` in it, reload, click the in-app `/things` link, then
Back.

| Path | Cold load | Reload | New page | Back |
| --- | --- | --- | --- | --- |
| Native interface (built-in layout) | on section | on section | at top | on section |
| Builder interface, built-in layout (no saved copy) | on section | on section | at top | on section |
| Builder interface, the viewer's saved `app` layout copy with the nav moved below the page | on section | on section | at top | on section |

- The saved copy was installed through `POST /api/v1/webpages/suites/install`
  (`thingtime` suite, page `app`) and edited in Builder. The drawn region
  order confirmed the copy was in use (the nav came after the page).
- On every path React Router saved positions under URL keys (`/things`,
  `/settings#lopu-credits`), so the region passes the key.
- Control: with `getKey` removed from the region, positions were saved under
  the shared key `default` again. In headless Chromium the cold load still
  landed on the section, so this run proves the key reaches React Router; it
  does not reproduce the original jump to the top.

### The /schemas scroll jump (19 December 2026)

- Found while checking the Builder schemas page (PR 1717): on `main`, a fresh
  load of `/schemas` after `/` jumped back to the top about 4 s after load,
  in native and Builder at 1280 and 360 px, even after the person had
  scrolled. Tracing showed `enableScrollRestoration` reading the shared
  `default` key (y=0) when the region mounted at about 1.3 s; the state update
  only committed with the page's slow first transition, and then
  `ScrollRestoration` called `window.scrollTo(0, 0)`. With this PR the key is
  `/schemas`, nothing is restored, and the page stays put in all four cases.
- New regression test in `scrollRestorationKey.test.ts`: a memory router
  (first entry keyed `default`, like a full load) with React Router's own key
  restores the previous document's 0; with `scrollRestorationKey` it restores
  nothing, and a reload still restores its own position. Against `main`'s
  shell files the test file fails.
- Re-checked 22 December 2026 on `/feed` in the Builder interface (local
  stack, 1280 px, a scripted wheel scroll 1 s after a fresh load that
  followed `/things`, then the position sampled every 250 ms for 9 s).
  Without this change the page snapped from y=421 to 0 between 1.5 and 2 s
  after load in 2 of 2 runs. With it the page stayed at 421 in 3 of 3 runs.
- Not fixed here, and not checked live: by the same mechanism, a reload of a
  page that is slow to settle can still restore its own saved position late,
  after the person has started scrolling.

## Not checked

- Other deep-link pages were not checked one by one. They share the same
  `ScrollRestoration` region.
- The desktop app (it always draws the built-in layout through the same
  region).
