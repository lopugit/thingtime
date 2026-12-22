# PR #1753 — Builder schemas page: each card is an editable row template

Branch `claude/builder-schemas-card-rows`, stacked on #1717
(`claude/builder-schemas-page`). It follows #1751's pattern.

## What changed

- `Schemas/schemaCardFields.ts`: one card as plain fields
  (`ShellSchemasCard` in `Shell/shellScope.ts`). The native card and the
  template both draw them. `commandCard` finds the card a command names.
- `schemas/thingtimeApp/schemasPageComponent.ts`: a keyed `ttEach` over
  `shell.schemasPage.cards` draws the card, each field in its own block. One
  card list lays itself out as Feed, Grid or Columns.
- Slots, keyed by the card: `schemas-card-sample`, `schemas-card-reactions`,
  `schemas-card-library` and `schemas-card-fork`.
- Commands: `schemas.open`, `schemas.fields`, `schemas.create-thing` and
  `schemas.search-things`, each with `{id}`.
- `SchemasBrowsePage.tsx`: each card's state (`SchemaCardUi`: the open field
  list and the emoji picker) lives in the page, per card key. The native
  parts are memoized. A card's source, state and field objects stay the same
  while nothing in that card changes.
- `schemas-card` moved to `LEGACY_ROW_SLOT_NAMES`, filled for saved pages.

## Decisions

- **The card's top part keeps its click.** In native, clicking the text
  around the title opens the schema, so that block carries `schemas.open`.
  The title is a real link, so cmd-click opens a new tab.
- **Docs is a plain link with no command**, as in native.
- **Commands check their card.** A command is ignored unless its card is on
  the page and native would show that button.

## Render counts

Renders in the other 146 cards when one of 147 cards changes (development
build, where React renders twice):

| Change | Builder | Native |
| --- | --- | --- |
| Reaction on | 0 | 0 |
| Reaction off | 0 | 0 |
| "+2 more" | 0 | 0 |
| "+ react" picker | 0 | 0 |

In the changed card, each part renders at most 4 times in both interfaces.

## Draw time

Production build, 147 cards, a signed-in test account that has seen the page.
The old whole-card slot and the new rows were timed in turn in the same run,
on a busy machine (load 70 to 216 on 14 cores), so compare the columns, not
the absolute times. Median ms:

| Case | Old slot, all cards | Rows, first screen | Rows, all cards | Longest freeze, old and new |
| --- | --- | --- | --- | --- |
| 1280 px, 4 runs | 2528 | 2143 | 3446 | 1498 and 746 |
| 360 px, 4x slower CPU, 2 runs | 14433 | 10240 | 32036 | 8876 and 4389 |

The first version of the rows took 54818 ms for all cards in the 360 px case
(old slot 14175, first screen 9779, on a quieter machine). What was slow:

- `BUILDER_OVERLAY_CHROME_CSS` matched the dev kit with
  `html:has(...) [class~="tt.devKit"]`, which made the browser restyle every
  element whenever anything was added, on every page. It is now the class
  selector `.tt\.devKit`.
- The feed's flex column measured every card again at each step. It is now a
  plain block with margins.
- `ShellPageHost` drew the whole page again, and compared the whole scope as
  JSON, each time a step added slots. It now keeps the blocks and remembers
  the scope only when it changes.
- Each chip was two elements, and each card built its own list of the 49
  stamped fields. Chips are one element and the cards share one list.

Main-thread time for the list, one card per step as on a slow phone, fell
from 9.4 s to about 5.0 s.

**What is left** is the template engine: on a slow device it draws one card per
step (`STEP_TARGET_MS`, 24 ms, in `Kinds/ProgressiveRows.tsx`). Measured only,
not changed here: 60 ms steps cut the time after the first screen from 18.9 s
to 11.2 s, and 120 ms steps to 9.3 s, with the longest freeze after the first
screen at 198, 212 and 255 ms.

A reload or a step back keeps the last page height until the rows fill it
(`KeepHeight`), so it lands where the viewer was, even when reloaded mid-draw.

## Checks

- 219 of 219 Shell, template, Schemas and overlay tests; lint clean;
  typecheck 0 errors.
- The production build before and after the speed fixes: 0 differing boxes and
  0 pixels in feed, grid, columns and Mine, at 1280 and 360 px.
- Every page that shares `ShellPageHost` still draws: Things, Messages,
  notifications, search, Components, Lopu, settings, feed, profile and a
  Thing. The view pills on Components and the filter on notifications work.
- The launchers hide and return in the same cases as before at 1280 and
  360 px (Builder drawer, device drawer, device page, mobile workspace).
- Builder, the old whole-card slot against the template, 1280 and 360 px,
  Thingtime and Midnight, signed in and out: 0 differing boxes and 0 pixels
  on 22 of 22 states.
- Native, before against after: 0 on 21 of 22. The last is the open emoji
  picker, whose fade and recent-emoji order change between captures.
- Behaviour: 12 of 12 in Builder, 11 of 11 native.
- Real Builder: Customise, Expand (202 blocks), edit the card title's CSS,
  save and reload. The live page showed it on all 147 cards, and the 12
  behaviour checks passed there. Reset to default restored the page.
- A page saved before the template still draws 147 whole native cards.

## Not checked

- Draw time on a real phone; 360 px with a 4x slower CPU stands in for one.
- A temporary account's author detail (unit-tested only).
- The desktop app, which keeps the native page.
