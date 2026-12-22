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

## Checks

- 217 of 217 Shell, template and Schemas tests; lint clean; typecheck 0
  errors.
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

- **Draw time in a production build.** In the dev build all 147 rows are
  drawn after 9 to 12 seconds, against 6 to 7 with the whole-card slot and 6
  in native. The first cards appear first; the template engine draws the
  rest of a long list in steps.
- A temporary account's author detail (unit-tested only).
- The desktop app, which keeps the native page.
