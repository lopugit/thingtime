# Quiet surfaces

Rules and recipes for sheets, settings and lists. Read this before authoring or
restyling one, including Builder block files (`*Blocks.ts`).

- Live pages: `/docs/design-system?component=quiet-surfaces`, `disclosure-rows`,
  `button-weights`, `list-rows`, `field-rows`, `fields-and-dropdowns`
- Recipes: [`remix/app/theme/quiet.ts`](../../remix/app/theme/quiet.ts)
- Status: **Proposed**. The recipes, docs and checks exist; no product surface
  has been moved onto them yet. The adoption list is at the end.

## The problem

Each feature's block file defines its own `surface` (a bordered card), `control`
(a bordered button or field) and `badge` (a ringed pill), and folds sections in
a native `<details>`. Composed, a sheet is a bordered card that holds a bordered
card per section, each opened by the browser's filled triangle, with outlined
buttons inside. Every layer also adds padding.

Measured on the two screens that prompted this (360px wide, Chromium, default
theme; the numbers are counted from the rendered DOM by the stories):

| Screen | | Bordered boxes | Frame depth | Deepest text inset | Native carets |
| --- | --- | --- | --- | --- | --- |
| Vault settings sheet | before | 7 | 2 | 58px | 3 |
| | after | 0 | 1 | 16px | 0 |
| Passwords list | before | 11 | 1 | 33px | 0 |
| | after | 0 | 0 | 16px | 0 |

"After" holds the same information and the same actions.

## Five rules

1. **One frame.** At most one visible boundary sits between the screen edge and
   any content. A sheet, popover or modal is that frame (fill and shadow, no
   border). Use a `--tt-shadow-card`, `-panel`, `-popover` or `-toast` token
   for it: each carries a 1px edge, so the frame keeps a boundary on dark
   themes where a soft shadow cannot be seen. A page has none. There is no container recipe: do not add a card or
   a wash to make something "feel like a section".
2. **One inset.** The region applies 16px of horizontal padding. Nothing inside
   it adds more. Nested content starts on the same left edge; a label shows
   hierarchy, indentation does not.
3. **Hairlines, not boxes.** Rows are separated by one 1px line in
   `--tt-border-light`, on every row but the first. `--tt-border` is for a
   frame, never for rows.
4. **Chevrons, not carets.** A disclosure is a whole-row button with
   `aria-expanded` and one 16px trailing line chevron. No browser triangle, no
   leading icon, no box around the row. If the body is three lines or fewer,
   do not fold it at all.
5. **Weights, not outlines.** Buttons are filled (primary, one per region),
   washed (quiet) or text only (plain). Fields are washed. Chips are tinted.
   Nothing has a border. A destructive action is plain danger text at rest and
   a filled danger button only on its confirming step.

`QUIET_BUDGET` in `quiet.ts` states these as numbers: 1 frame per region, 16px
text inset, 1 primary button per region, 0 outlined controls.

## Recipes

`QUIET` is a map of plain CSS declarations with kebab-case keys, which is the
shape of a `WebpageBlock`'s `css` field.

| Recipe | Use |
| --- | --- |
| `region` | Body of a screen, sheet or panel. The only horizontal padding. |
| `section`, `sectionLabel` | A labelled run of rows. No box. |
| `row` | Static row: label and value, or text with one trailing control. |
| `rowAction` | Whole-row button. Hover wash bleeds 8px so text stays on the edge. |
| `rowDivider` | The hairline. On a static row directly; on the wrapper of a pressable row. |
| `rowCopy`, `rowTitle`, `rowHint` | Title over one hint line. |
| `disclosure`, `chevron`, `chevronOpen`, `disclosureBody` | The disclosure row. |
| `buttonPrimary`, `buttonQuiet`, `buttonPlain`, `buttonPlainDanger`, `buttonDanger` | The button weights. |
| `buttonAside` | A small grey option on a card (12px, `--tt-muted`, 32px tall), such as "Don't show again". On a wash, colour it `--tt-text`. |
| `field` | Input, search and select. |
| `fieldLabel`, `fieldValue` | A field of a Thing: a 12px tinted label over a 15px value. |
| `fieldRows` | One wash behind a set of editable field rows. A compound field, used in edit mode only; it is not a section card. |
| `chip` | Status label. Override `background` and `color` for a meaning tint. |
| `fieldGroup` | A field with its label, value and actions. No boundary at rest; a thin accent glow when hovered, focused or selected. Bleeds 8px like `rowAction`. |

Helpers:

- `quietStyle(...parts)` merges recipes and overrides into a React `style`
  object. A falsy part is skipped, so `quietStyle('row', !first && 'rowDivider')`
  works.
- `quietSx(recipe, ...overrides)` adds hover, focus-visible, focus-within,
  selected and disabled states for Chakra's `sx`. The selected state matches
  `data-tt-selected="true"`, which the owner sets on the element (the password
  editor sets it on the field a scanned QR code just added).
- `quietStateRules(recipe, selector)` returns the same states as `tt-style`
  rules for a Builder Component. Inline `css` cannot express `:hover`.
- `QUIET_MARKER_RULE` hides the WebKit disclosure marker on a `<details>` that
  has to stay native.

### Field rows

The Thingtime fields layout (`<Thingtime mods={{ layout: 'fields' }} schema={…} thing={…} />`,
`remix/app/components/Thingtime/ThingFields.tsx`) draws a Thing from its schema
with these recipes. Use it for any Thing whose schema has an ordered list of
`{ label, type, value }` entries, instead of writing a form by hand.

- Reading: each field is a `rowAction` holding `fieldLabel` over `fieldValue`,
  separated by `rowDivider`. The whole row copies; an eye reveals a secret; a
  link opens. Empty fields are hidden. A secret is not in the page until it is
  revealed.
- Editing: each run of fields is one `fieldRows` group. A row is 48px and holds a
  drag handle (also a menu: Move up, Move down, field type), the label and
  value as chrome-less inputs, and a remove button. The row shows the focus
  outline, not the inputs. The last row is "add another field", which opens the
  field types the schema allows.
- The label and value inputs share one 48px row. That is denser than a
  standalone `field`; clicking anywhere on the row focuses the value.

### Nested field rows

The Thingtime nested layout (`<Thingtime mods={{ layout: 'nested' }} thing={…} schema={…} />`,
`remix/app/components/Thingtime/ThingNested.tsx`, model in `nestedValue.ts`)
draws any Thing value at any depth with the same recipes. Use it wherever a
person reads or edits a whole Thing: Thing data on `/thing/<id>`, the Action
program composer and Timeline branch edits. Do not write a JSON form by hand.

- Reading: a value is `fieldLabel` over `fieldValue`. A nested Thing or List is
  a `disclosure` row with its type, its size ("3 fields", "2 items") and one
  trailing chevron.
- Editing: the whole tree sits on one `fieldRows` wash. A row holds the name
  input over the value input, then the value type (Text, Number, Yes / No,
  Thing, List, Empty; the theme dropdown, small and without a fill until
  hovered) and a ⋯ menu (Move up, Move down, Duplicate, Remove). A Thing or
  List ends with an "Add field" / "Add item" row that offers the schema's
  missing fields first and then every value type.
- A tree shows many rows at once, so its type is small and thin, like a
  password manager's field list: names are 10px regular in `--tt-text`, values
  12px at weight 300 in ink (regular where the theme font has no 300), the
  value type and toolbar 11px in `--tt-text`. Small type needs air: every row
  has 10px above the name, 4px between name and value, and 10px below, so a
  one-line row is 52px. Nothing in a row is
  bold, and row icons are 14px with a 1.5 stroke.
- An unsaved draft is one 24px, 11px line above the rows: a lit accent dot,
  "Unsaved draft · 4m" (the full date is the tooltip), a regular-weight
  **Restore** and an 11px ✕. Only the
  newest shows; the rest sit behind "N older". No draft is dropped.
- Depth is never a box. With **Indent** on, nested rows sit behind one guide
  hairline. With Indent off they stay flush on one more layer of shading, under
  a breadcrumb label ("render › props"). The viewer's choice is remembered;
  `mods.indent` fixes it for a surface that needs one or the other.
- A schema gives hints only: the expected type (a mismatch is named under the
  row), the choices of an enum, and its missing fields as shortcuts. It never
  limits what can be added, because the base item is a general Thing.

### Customised field rows

Both layouts are also Builder pages (`thingtime-fields` and `thingtime-nested`,
Components in `remix/app/schemas/thingtimeApp/fieldRowsComponents.ts`). The
built-in rows draw until a viewer saves a copy; the default Component matches
them pixel for pixel (`test:field-rows:browser`). When you change a row in
`ThingFields.tsx` or `ThingNested.tsx`, change the Component in the same commit.
The live example is **Customised: your own rows** under Field rows at
`/docs/design-system`.

## One system, three entry points

The recipes are the single definition. Everything else is a way to reach them:

- **Chakra components.** `remix/app/Providers/Chakra` maps the recipes onto the
  shared theme, so plain Chakra controls follow the rules with no local style:
  - `<Button>` or `variant="solid"` is primary (ink fill); `colorScheme="red"`
    makes it the danger fill.
  - `variant="outline"` is quiet (wash, no border). The name is Chakra's; the
    look is not an outline.
  - `variant="ghost"` is plain; `colorScheme="red"` makes it plain danger.
  - `<Input>`, `<Textarea>` and `<Select>` are wash fields with the accent focus
    outline. `<Badge>` is a tinted pill; `variant="outline"` has no ring.
  - `app/Providers/Chakra/Components/quiet.test.ts` asserts the variants use the
    same tokens as the recipes.
- **React components.** `remix/app/components/Quiet` exports `QuietRegion`,
  `QuietSection`, `QuietRow`, `QuietRowAction`, `QuietCopy`, `QuietChevron`,
  `QuietDisclosure`, `QuietButton` and `QuietChip`. The design-system stories
  render these same components.
- **Block files.** Spread `QUIET.*` into a block's `css`, and add
  `quietStateRules(...)` to the Component's `tt-style` for hover and focus.

Native disclosures are handled once for the whole document: the theme installs
`QUIET_DETAILS_RULES`, which removes the browser triangle from every
`<details>` and draws one trailing chevron that turns when open. A summary that
renders its own chevron icon keeps that icon instead. `quietDetailsCss()` gives
the same rules as a string for a document without the theme provider.
`data-native-disclosure` on a `<details>` opts out; only the "before" examples
use it.

## Using them

In a block file, import the recipes instead of redefining locals:

```ts
import { QUIET } from '~/theme/quiet';

// before: const control = { padding: '8px 12px', border: '1px solid var(--tt-border, #ddd)', ... };
// after:
el('pwv-new', 'button', 'New vault', { type: 'button', ...action('vault.new') }, undefined, QUIET.buttonPlain);
```

In React:

```tsx
import { quietStyle, quietSx } from '~/theme/quiet';

<div style={quietStyle('row', !first && 'rowDivider')}>…</div>
<Box as="button" type="button" sx={quietSx('buttonQuiet')}>Set up</Box>
```

What each old local becomes:

| Old local | Replace with |
| --- | --- |
| `surface` around a page or sheet body | `QUIET.region` (the sheet itself keeps its fill and shadow) |
| `surface` around a section or an item | nothing; rows with `QUIET.rowDivider` |
| `control` on a button | `QUIET.buttonQuiet`, or the weight its consequence deserves |
| `control` on an input or select | `QUIET.field` |
| `badge` | `QUIET.chip` |
| `details` + `summary` driven by state | a `button` with `aria-expanded` styled `QUIET.disclosure`, and a conditional body styled `QUIET.disclosureBody` |
| `details` + `summary` that holds form fields | keep the element; `QUIET.disclosure` on the summary and `QUIET_MARKER_RULE` in the Component's `tt-style` |
| a visible label that repeats its control | `aria-label` on the control |

Blocks stay individually editable: a recipe is only the `css` of one block, so a
row's title, hint, chevron and chip remain separate, selectable blocks.

## Checking a surface

- `npm --prefix remix run test:theme` runs `app/theme/quiet.test.ts`: no recipe
  has a border, pressable recipes keep at least a 24px target and a focus outline, only
  the region indents, and the state rules pass the `tt-style` sanitizer.
- `npm --prefix remix run test:quiet-surfaces:browser` renders the real stories
  in Chromium at desktop, mobile and mobile with the Midnight theme. It asserts
  every "after" screen is inside the budget and every "before" screen is over
  it, and exercises the confirmation step, keyboard disclosure, mounted form
  state in a native `<details>`, touch targets, hover and horizontal overflow.
  Set `TT_PLAYWRIGHT_MODULE` when `MCP/node_modules` is not installed.
- To check a new surface, render it inside `PhoneFrame` from
  `remix/app/routes/docs/design-system/entries/quietStoryKit.tsx`. It prints the
  four counts under the screen and recounts on every change.

## Accessibility notes

- Removing a border never removes a target: buttons are 32px, fields 36px and
  rows 48px (WCAG 2.2 asks for 24px), and focus is a 2px accent outline on all
  of them.
- Text on a wash is `--tt-ink` or `--tt-text`, never `--tt-muted` or
  `--tt-faint`. A placeholder uses `--tt-text` at regular weight. In a segmented
  switch (`QUIET.segmented`) the chosen option is a card-colour fill in ink at
  600 (`segmentOn`); the others are `--tt-text` at 500 (`segment`). Colour is
  never the only signal: the chosen option also changes fill and weight.
- Hints use `--tt-text` (6.8:1 on the default card). Since 14 December 2026
  `--tt-muted` is at least 4.5:1 on a card and 4:1 on the wash in every built-in
  theme, and `--tt-faint` at least 3.5:1 on the wash (`quiet.test.ts` checks
  this). Faint is for timestamps, counts and small section labels, never body
  text.
- The default pink (`hotpink`) is the brand and stays the default, but white on
  it is only 2.6:1. The built-in **Contrast** theme (18 December 2026) is
  Thingtime with a deeper pink, `#d6127a`: white on it, and it on the accent
  tint or the wash, are all at least 4.5:1 (`quiet.test.ts` checks this). Pick
  it in Settings → Appearance. It changes accent text and fills only; logos and
  brand artwork keep their own colours.
- Status text and icons (paired, Always allow, setup needed, the Locked icon)
  use `quietStatusText('--tt-positive' | '--tt-warning' | '--tt-danger' |
  '--tt-link')`: half the status colour, half ink. A callout fill uses
  `quietStatusTint(...)`, 14% of the status colour over the card, with ink
  text. Both read at 4.5:1 or better in every built-in theme; the raw warning
  yellow is only 1.7:1 on white. The Chakra `Alert` theme uses them, so every
  `<Alert status="warning">` follows the theme in dark mode too.
- The chevron uses `--tt-text`. It is `aria-hidden` because the state is in
  `aria-expanded`, but sighted readers depend on it, so it is not faint.
- Danger text on a card, and white on the danger fill, are 4.3:1 in the default
  theme. Keep those labels at 14px/600 and say what will happen in the sentence
  above the button.

## One control size

Added 14 December 2026 at the owner's request ("prefer the smaller button size
like on things filters and settings button nav for all page controls").

- Buttons, chips that act and other page controls are 32px tall with 12px
  horizontal padding and a 14px/600 label (`QUIET_CONTROL_HEIGHT`, Chakra
  `size="sm"`, the theme default). Do not pass `size="md"` or `size="lg"`, and
  do not set a height or padding on a button.
- Fields and selects are 36px (`QUIET_FIELD_HEIGHT`).
- Rows stay 48px. A hero call to action on a landing or empty screen may be
  larger; nothing else is.
- Control radius is 8px (`--tt-radius-sm`) and the row wash 6px
  (`--tt-radius-xs`) at the default radius scale.

## One control of each kind

Added 22 December 2026. Use the plain control and pass no `size`, `variant`,
background, border or radius. Set only layout: width, flex and margin. The live
example is `/docs/design-system?component=fields-and-dropdowns`.

- **Dropdown.** A native `<select>` or a Chakra `Select`. Never build a styled
  dropdown by hand. The theme draws the closed field, and the open list where
  the browser supports customisable selects (Chrome and Edge). Safari and
  Firefox show the system list. A `multiple` or `size` select is a list box and
  keeps the browser's look.
- **Field.** 36px tall with 14px text. Chakra `sm` and `md` are the same size.
- **Button.** 32px tall. `size="xs"` is only an alias of `sm`, kept for old
  callers.
- **Tick box and radio.** A Chakra `Checkbox` or `Radio`, or the raw input. All
  are 16px.
- **Switch.** One size, the Chakra `Switch`.
- **Search field.** A plain Chakra `Input`. For an icon, use `InputGroup` with
  `InputLeftElement`. When the field shares its wash with a submit button, as on
  `/search`, the wash belongs to the wrapper and the input inside is `unstyled`.

The rules are `QUIET_SELECT_RULES`, `QUIET_SELECT_PICKER_RULES`,
`QUIET_SELECT_TOUCH_RULES` and `QUIET_TICK_RULES` in `quiet.ts`. They have zero
specificity, so a saved Builder block with its own style keeps it.

## Adoption

Applied across the web app on 13 December 2026:

- The shared Chakra theme, `Settings/SettingsSection` and the document-level
  disclosure rules carry the look to every screen that uses plain controls.
- Each product area was swept for local overrides: bordered controls, a box
  inside a box, a bordered card per list item, extra indentation, caret glyphs
  and control radii above `--tt-radius-sm`.

Still open:

- Native shells (iOS, macOS, Android, Commander) draw their own chrome and are
  not covered by these recipes.
- Marketing and landing pages keep the selectable `MK` trend themes, whose
  hard borders and shadows are brand styling. Real controls on those pages
  still follow the button weights.
- `Builder/ServiceWorkspace/serviceWorkspaceStyles.ts` is a self-contained
  themed workspace with its own `--sw-*` palette and has not been moved onto
  the recipes.
- Rendered user content (saved Webpage and Component Things, rich HTML, game
  and demo suites) keeps the styling its author gave it.
- There is no shared recipe for a segmented control yet. Current ones are a
  wash track with a card-coloured active segment, written with tokens inline.
- New work: follow the "Quiet surfaces" section of `AI_ALL.md`.
