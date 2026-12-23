# PR #1784: Docs home as a Builder page

Branch `claude/builder-docs-page`, stacked on `claude/builder-passwords-page`
(PR #1775).

## What changed

- In Builder Thingtime (not the desktop app) `/docs` draws the viewer's
  `thingtime-docs` page from `schemas/thingtimeApp/docsPageComponent.ts`
  (classes `ttdo-`). `routes/docs/index.tsx` is the seam. It draws the native
  layout in the desktop app. Elsewhere it loads `ShellPageHost`
  (`page="docs"`) lazily, with the native layout as the Suspense fallback.
- The header, the six topic cards, the Reference map's seven rows and "On this
  page" are ordinary blocks.
- Data: `shell.docs` (`ShellDocsScope`): `endpoints`, `schemas`, `mockups`,
  `designSystem` and `concepts`. Nothing else.
- Commands: none. Slots: none. Every control is a link.
- Settings → Appearance gains **Customise docs home in Builder**. The Thingtime
  app suite gains the Docs home page and its Component.
- `DocsLayout.tsx` (docs navigation, docs search, phone bar) and every other
  docs page are unchanged and stay native.

## Who sees this

The interface mode is always `builder` on the web (`resolveNavPreference` in
`Nav/navVariant.ts`, since PR #1767). So this page is live for every web
visitor, signed out or signed in, as soon as it is merged. It is not opt-in.
The native layout stays for the desktop app and until the Builder module
arrives.

## Decisions

- Each card and row is written out as its own blocks. A repeated template would
  have made them impossible to edit one at a time.
- The route passes the counts in. The registries behind them are heavy, and the
  shell modules must not load them.
- The page is not remembered for the Builder canvas. The canvas shows example
  counts.
- "On this page" is plain blocks. Checked in a browser at 1680 px on the
  unchanged page: it is `position: sticky`, but it does not stick. It scrolls
  away with the page, because `DocsLayout.tsx` and `mainFlexRoot`
  (`Layout/Main.tsx`) clip their overflow. The native `top: 96px` still moves it
  down by 96px, so the Builder page has 96px of padding there.
- "On this page" links are written `/docs#<id>`. The Builder's link follows a
  plain `#<id>` without a history entry, so Back would have left the docs home.
- The text now lives in the native page and in the Component. A test compares
  them and fails when a text, link or card id differs.

## Differences from the native page

- An "On this page" link clears an active docs search (`?q=`). The native link
  keeps it.
- A keyboard focus ring shows on the Reference map's rows and on the "On this
  page" links. The native page shows none there.

## Checks

- Tests, on this branch merged with `main` at `f83cfb50cc`: Shell, Nav,
  Settings, Passwords, schemas and docs, 1,012 run, 1,011 pass, 1 skipped.
- `tsc --noEmit` on the same merge: 0 errors. `lint:files` on the changed code
  files: 0 errors.
- The browser checks below ran before that merge.
- Parity on a production build, with the moving navbar and other fixed parts
  hidden. States: 1280, 1680 and 360 px in Thingtime and Midnight, and the
  pointer on a card button and on a Reference map row at 1280 px in both.

  | Builder page against native, same build | Signed out | Signed in |
  | --- | --- | --- |
  | Thingtime 1280 px | 5 px (0 on one repeat) | 5 px |
  | Thingtime 1680 px | 5 px | 0 px |
  | Thingtime 360 px | 0 px | 0 px |
  | Midnight 1280, 1680 and 360 px | 0 px | 0 px |
  | Pointer on a card button, both themes | 0 px | 0 px |
  | Pointer on a row, both themes | 3 px | 3 px |

  The 5 px are two in the native docs navigation and three at a card's corner.
  The 3 px are on one arrow's edge and differ by at most 6 of 255.
- In one signed-out run, two of the ten comparisons (Thingtime 1280 px and
  Midnight 1680 px) differed by about 35,000 px in the edges of all text, the
  native docs navigation included. Test suites were running at the same time.
  Two repeats of each gave the numbers in the table.
- Native layout, before this change against after it: 0 px on all 10 states,
  signed out.
- Behaviour, signed out and signed in, 1680 px: all 13 page links open without a
  reload and Back returns. All five anchors work with Back, Forward and a second
  click. `/docs#design-system` works on a fresh load. Focus order matches the
  native page. The docs search still works. The same script passes on the native
  page before this change.
- No sideways scroll at 360, 1280 or 1680 px. No page errors. The console
  messages are the same as on the native page (missing Vercel analytics locally,
  and the drawer's own 404 for a page that is not saved).
- `ShellPageHost` held back: the native layout shows, and `/docs#design-system`
  stays in place when the module arrives.
- Builder editor: one card's heading and one Reference map row were edited
  separately and saved. `/docs` showed both after a reload. **Reset to default**
  restored the page.

## Not checked

- The real desktop app. Its layout was checked in a browser with a stand-in for
  its bridge. That page never asked for the Builder module.
- Safari, Firefox and a real phone.
- A screen reader. The headings and link texts are the native page's.
- Themes other than Thingtime and Midnight.
