# Quiet surfaces

Rules and recipes for sheets, settings and lists. Read this before authoring or
restyling one, including Builder block files (`*Blocks.ts`).

- Live pages: `/docs/design-system?component=quiet-surfaces`, `disclosure-rows`,
  `button-weights`, `list-rows`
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
   border). A page has none. There is no container recipe: do not add a card or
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
| `field` | Input, search and select. |
| `chip` | Status label. Override `background` and `color` for a meaning tint. |

Helpers:

- `quietStyle(...parts)` merges recipes and overrides into a React `style`
  object. A falsy part is skipped, so `quietStyle('row', !first && 'rowDivider')`
  works.
- `quietSx(recipe, ...overrides)` adds hover, focus-visible and disabled states
  for Chakra's `sx`.
- `quietStateRules(recipe, selector)` returns the same states as `tt-style`
  rules for a Builder Component. Inline `css` cannot express `:hover`.
- `QUIET_MARKER_RULE` hides the WebKit disclosure marker on a `<details>` that
  has to stay native.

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
  has a border, pressable recipes keep a 44px target and a focus outline, only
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

- Removing a border never removes a target: pressable recipes are 44px or
  taller, and focus is a 2px accent outline on all of them.
- Hints use `--tt-text` (6.8:1 on the default card). `--tt-muted` is 2.8:1 and
  `--tt-faint` 2:1; neither carries information.
- The chevron uses `--tt-text`. It is `aria-hidden` because the state is in
  `aria-expanded`, but sighted readers depend on it, so it is not faint.
- Danger text on a card, and white on the danger fill, are 4.3:1 in the default
  theme. Keep those labels at 14px/600 and say what will happen in the sentence
  above the button.

## Adoption

Not started. In order:

1. `remix/app/components/Passwords/passwordVaultBlocks.ts`: vault rail, vault
   settings, leave and share sections (on the vault-sharing branch at the time
   of writing).
2. The other `Passwords/*Blocks.ts` files that carry a local `control`, and the
   passwords list.
3. `Settings/SettingsSection`: drop the per-section border and move its chevron
   to the trailing `QUIET.chevron`.
4. Add `quiet` to the Chakra Button theme and retire `outline` in product
   chrome, so React and block surfaces share the weights.

When a surface moves, check it at desktop and narrow mobile widths in the real
Builder: select and edit a row's title, its chip and a button separately, save,
reload.
