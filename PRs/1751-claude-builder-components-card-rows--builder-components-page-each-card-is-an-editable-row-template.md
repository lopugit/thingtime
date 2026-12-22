# PR #1751 — Builder Components page: each card is an editable row template

Branch `claude/builder-components-card-rows`, stacked on #1703
(`claude/builder-row-templates`). It also carries #1748 (the shared
Components sentinel check), merged in before this work.

## What changed

- `ComponentsLibrary/componentCardFields.ts`: one card as plain fields
  (`ShellComponentsCard` in `Shell/shellScope.ts`):
  - id (the family key), title, href, docsHref, library, origin, category,
    version and versions (numbers; 0 hides the badge);
  - author, authorDetail, time and description;
  - designs (visible, count, items with card, id, label, active);
  - reactions (card, token, count, mine);
  - tags (tag, attribution), saved and versionOpen.
  - `componentCardHref`, `initialCardUi` and `commandCard` live there too.
  - The native `ComponentCard` reads the same fields.
- `schemas/thingtimeApp/componentsPageComponent.ts`: the keyed `ttEach` over
  `shell.componentsPage.cards` draws a card template. Each field is its own
  block. The live parts are slots keyed by the card:
  - `components-card-preview`: the preview and its stretched open-link;
  - `components-card-editor`: the Args and Schema expanders;
  - `components-card-react`: the "+ react" emoji picker;
  - `components-card-save`: the save-version panel, shown only while open.
- New commands in `Shell/shellCommands.ts`:
  - `components.design {id, design}`;
  - `components.react {id, token}`;
  - `components.library {id}`;
  - `components.version {id}`.
- `ComponentsBrowsePage.tsx`:
  - Each card's state now lives in the page, per card key (`ComponentCardUi`):
    the shown design, arg values, Args and Schema open, the save panel, its
    name and audience, saving, and the picker.
  - The native card is split into `CardPreview`, `CardEditor`,
    `CardReactPicker` and `CardSavePanel`. These are used by the native card
    and by the Builder parts.
  - It adds the four keyed parts and the four handlers.
  - It keeps the whole-card `components-card` part for saved pages.
- `Shell/shellContext.tsx`: `components-card` moved to
  `LEGACY_ROW_SLOT_NAMES`, and the four card slots joined
  `COMPONENTS_PAGE_SLOT_NAMES`. `ShellPageHost` fills the legacy names for
  the Components page.

## Decisions

- **State lives in the page, per card key.** The blocks, the native parts
  and the native card all show it, so switching the interface keeps an open
  card open.
- **State is kept when a card leaves the list.** A card that comes back
  after a filter reopens as it was. Native used to forget it when the card
  unmounted.
- **Commands check their card.** They name the card by its key and are
  ignored unless that card is on the page.
  - `components.design` must name one of the card's designs.
  - `components.react` must name a reaction the card shows. The template
    draws only those; new reactions go through the native picker.
- **The title and Docs are plain links, with no command.** The renderer
  routes internal links in-app.
- **Some fields are split into parts so native renders as before.** The
  origin, version, saved-versions count and byline are kept as parts, so
  the native card keeps its exact text nodes and stays pixel-identical. A
  single joined string shifted anti-aliasing slightly.
- **Builder buttons copy what native draws, not the theme file.**
  - Design and reaction pills copy Chakra's unstyled Button: no padding and
    the inherited line height.
  - In my library copies the solid button's merged hover (the theme's text
    colour at 85%, 75% while pressed).
- **`cardUi` is never pruned.** It keeps one small entry per card key that
  someone touched.

## Checks

- **Tests.** `node --import tsx --test` over Shell, thingtimeApp schemas,
  ComponentsLibrary and hooks: 352 of 352 pass.
  - New: `componentCardFields.test.ts` (5).
  - `componentsPageComponent.test.ts` extended: commands and inputs, keyed
    slots, the legacy slot, every example field drawn, per-card ids, the
    save slot shown only when open, and the render policy.
- **Lint and typecheck.** `lint:files` is clean on the changed files;
  `typecheck` has 0 errors.
- **Parity setup.** Local stack. A fresh test identity was registered
  through the API, and reactions and a library save were added through the
  real API. Captures cover 23 states:
  - 1280 and 360 px, Thingtime and Midnight, signed out and in;
  - Feed, Columns, Mine, Library, Ant Design and Oldest;
  - a card with Args, Schema and Save version open;
  - the picker open.
  - Reaction keys are sorted in the capture, because the browse API returns
    them in no fixed order.
- **Native parity.** Main's card against the refactor: no state has a
  differing box, text or colour. 0 px on 21; 1 px of anti-aliasing on two
  360 px shots, which also flickers between captures of the same code.
- **Builder parity.** The whole native card in its slot against the
  template: 22 of 23 states reach 0 boxes and 0 px. In the last (picker
  open, Midnight, 360 px), the origin badge and a design pill sit 1 px
  apart, and that also moves between captures of the same code.
- **Builder behaviour: 11 of 11 pass.**
  - Design switch, and back to the family's own design.
  - Reaction toggle.
  - "+ react" adds a pill, which then removes it.
  - Args open, and an arg change re-renders the preview.
  - Schema open.
  - The interface switch keeps Args, Schema and the typed value.
  - Add to library and back.
  - Save version open and close.
  - The title and Docs links.
- **Legacy saved page.** The seeded account's saved page still draws the
  whole native card in each `components-card` slot.
- **Render count (review fix, 22 Dec).** The Builder template draws each
  card's live parts in their own slot, so the parts must be memoized: before
  the fix, typing 5 characters into one card's Args re-rendered every card's
  preview (200 preview renders with 20 cards in Builder mode, 10 in native).
  `CardPreview`, `CardEditor`, `CardReactPicker` and `CardSavePanel` are now
  `React.memo`; Builder mode then does 10, the same as native. The Builder
  behaviour run above passed 11/11 again with the fix.
- **Customise in the real Builder (22 Dec, after the memo fix).** Settings →
  Appearance → Customise Components page in Builder, on a fresh test account.
  - After Expand, each card part is its own block: the title link, the
    badges, the byline, the description, the designs and reaction rows, the
    tag chip and the actions.
  - The card title block (`a · {item.title}`) got the CSS
    `color: rgb(255, 0, 128)`. The tag chip (`p · {item.tag}`) was then
    selected on its own: its inspector showed its own text and an empty CSS
    box.
  - Save sent `PATCH /api/v1/things` 200. After a fresh load of the Builder
    the title block still had the CSS.
  - The live `/components` page in Builder mode drew the pink title on all
    40 loaded cards.
  - The behaviour run on the customised page passed 11 of 12. The twelfth,
    the links check, failed only because that card was the viewer's own: its
    title went to its `/builder?thing=` href and the Builder then added its
    own view parameters to the URL.
  - Reset to default then restored the page: titles are back to the theme
    colour and the saved page holds no edit.
  - Note: Customise installs the Thingtime app suite, which adds about 27
    of the account's own component Things. They are newest, so the seeded
    families move to page 2 in both interfaces.
- **Save version from a Builder card: 6 of 6 pass.** On the "Parity toggle"
  card in Builder mode, Save version was opened, named and submitted.
  - `POST /api/v1/things` returned 200, the panel closed, the saved toast
    showed and the card count went up by one at once.
  - Reading back the exact id returned the name, `componentKey`
    `parity-toggle-antd`, `forkOf` and `acl ["tt:user"]`.
  - After a reload, the Builder and native cards showed the same new count,
    and Mine listed the version in both interfaces.
  - The test versions were deleted afterwards through the API.

## Not checked

- A temporary account's author detail.
- The desktop app (keeps the native page).
