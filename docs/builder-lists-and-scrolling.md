# Builder lists, scrolling and state

Canonical reference for keyed and windowed `ttEach` lists, virtualized lists,
in-page `#id` links, `$ui` scroll / focus / batch, `data-tt-reveal`,
`data-tt-keep-scroll`, per-item state, partial query updates and the transitions behind page-state changes.

Where else this lives:

| Reader | Where |
| --- | --- |
| Authors in Thingtime | `/docs/builder/fast-lists`, `/docs/builder/scrolling`, `/docs/builder/state-and-transitions` (also in docs search and Lopu's prompt) |
| Agents, plain HTTP GET | `/llms.txt`, `/docs/builder.md`, `/docs/builder/<section>.md`, `/docs/template-schema.json` (JSON Schema) |
| API clients | `/api/docs` preamble and the `api.webpages-resolve` (1.22.0 core, current 1.51.0), `api.things` 1.73.0, `api.things-update` 1.33.0 notes |
| Agents in this repo | `AI_ALL.md` → *Fast Builder pages* |
| Performance rules | [builder-performance.md](builder-performance.md) |
| Child templates, expressions, effects, element controls, remembered state | `/docs/builder/composition`, `/docs/builder/expressions`, `/docs/builder/effects`, `/docs/builder/element-controls`, `/docs/builder/persisted-state`, `/docs/builder/react-equivalents` |
| What is still missing | [builder-react-parity.md](builder-react-parity.md) |

Versions: the core keyed and windowed lists, virtualization, `$ui` scroll/focus/batch, query merge, in-page links and `data-tt-reveal` ship in `api.webpages-resolve` 1.22.0 (current runtime is 1.51.0). Saving a template that uses the 1.22.0 features negotiates `api.things` 1.73.0 / `api.things-update` 1.33.0 (`LIST_WINDOW_REQUIREMENTS`, `usesListWindows` in `app/schemas/authoredControls.ts`). Older runtimes ignore the new keys and draw every item, so nothing that worked before changes. Selection range (`set-members`, `range: true`) needs 1.38.0. `data-tt-keep-scroll` needs `api.webpages-resolve` 1.49.0 (template schema 1.25.0); an older runtime starts the list at the top.

## Keyed, memoised rows

Every `ttEach` row carries its item's identity, the way a React list uses
`key`:

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `keyField` | path string or `false` | `id` | Field of the item that identifies it (`"vin"`, `"meta.slug"`). |
| `key` | path string or `false` | — | Alias of `keyField` (`keyField` wins). |

Without either, the key is the item's own `id`, then an object entry's `key`,
then a plain string or number item itself. `key: false` switches keying off.
A repeated identity gets `~1`, `~2`… so keys stay unique. Rows bind `itemKey`.

On a live page an unchanged keyed row is reused as the same object, so it is
neither resolved nor rendered again when a filter, sort or unrelated
page-state key changes. React moves its DOM instead of rewriting it, so photos
do not reload. A row is drawn again only when:

- its item object changes (a new source result), or
- a value it reads from outside the row changes: `{query.currency}`, a
  component argument, its `itemState`, and so on.

`{index}`, `{n}`, `{first}` and `{last}` tie a row to its position; a card
that shows them redraws when it moves. Reads inside a nested `ttEach` (a photo
strip's own `{index}`) do not count against the card.

## Windows: pages without duplicated cards

| Key | Type | Meaning |
| --- | --- | --- |
| `max` | integer | Rows per page; without a window key, the most rows drawn (unchanged). |
| `maxArg` | scope path | Page size from page state (`query.limit`), an argument (`pageSize`) or a `$ui` value. `"all"`, `0` or `false`: every item. Empty or missing: `max`. |
| `offset` | integer | Fixed number of items to skip. |
| `offsetArg` | scope path | Items to skip. Wins over `pageArg` and `offset`. |
| `pageArg` | scope path | 1-based page number (needs `max` or `maxArg`). |
| `before` / `after` | node | Drawn once around the rows with `list` in scope, e.g. a pager. Left out when the filtered list is empty. |

`where`, `search` and `sort` apply first. An offset past the end shows the
last page, so narrowing a filter never strands the visitor on an empty page.
A plan's `listItems` setting still caps the rows (every plan is unlimited).

With any window key (`offset`, `offsetArg`, `maxArg`, `pageArg`, `before`,
`after`) rows and `before`/`after` read `list`:

| `list.` | Meaning |
| --- | --- |
| `total` | items after where/search/sort |
| `count` | rows drawn |
| `offset` | items skipped |
| `pageSize` | rows per page (`total` when unlimited) |
| `limited` | a page size applies |
| `page`, `totalPages` | 1-based page and page count (0 when empty) |
| `startIndex`, `endIndex` | 0-based, end exclusive (`items[startIndex..endIndex)`) |
| `from`, `to` | 1-based, inclusive, for "Showing 13–24 of 69" (0 when none) |
| `hasMore`, `hasPrevious` | items after / before this page |
| `nextOffset`, `previousOffset` | offsets of the next and previous page |
| `nextPage`, `previousPage` | page numbers (the same page at either end) |
| `showingAll` | every matching item is drawn |

Rows also get `total`, `remaining` (items after this page) and `position`
(1-based place in the whole filtered list).

```json
{ "ttEach": {
  "arg": "result.items", "keyField": "id",
  "where": [{ "path": "body", "valueArg": "query.body" }],
  "sort": { "valueArg": "query.sort", "options": { "cheap": { "path": "price" } } },
  "max": 12, "maxArg": "query.limit", "pageArg": "query.page",
  "before": { "tag": "p", "props": { "role": "status" }, "children": ["Showing {list.from}–{list.to} of {list.total}"] },
  "node": { "tag": "article", "children": [{ "tag": "h2", "children": ["{item.title}"] }] },
  "after": { "tag": "nav", "children": [
    { "tag": "button", "props": { "type": "button", "disabled": { "ttIf": { "arg": "list.hasPrevious", "then": false, "else": true } } },
      "ttAction": "$ui", "ttActionInputs": { "op": "set", "scope": "page", "key": "page", "value": "{list.previousPage}" }, "children": ["Previous"] },
    "Page {list.page} of {list.totalPages}",
    { "tag": "button", "props": { "type": "button", "disabled": { "ttIf": { "arg": "list.hasMore", "then": false, "else": true } } },
      "ttAction": "$ui", "ttActionInputs": { "op": "set", "scope": "page", "key": "page", "value": "{list.nextPage}" }, "children": ["Next"] },
    { "tag": "button", "props": { "type": "button" }, "ttAction": "$ui",
      "ttActionInputs": { "op": "batch", "steps": [
        { "op": "patch", "scope": "page", "values": { "limit": "all", "page": "" } },
        { "op": "scroll", "target": "results" } ] },
      "children": ["Show all {list.total}"] } ] },
  "empty": { "tag": "p", "children": ["No matches"] } } }
```

This replaces the older workaround of copying the whole card into one `ttMap`
branch per page window, which multiplied the template's size and made every
card depend on the page number.

## Virtualized windows

`virtualize: true`, or `{ "estimate": rowHeightPx, "overscan": px }`
(defaults 320 and 1200), mounts only the rows near the screen. Every other row
is one empty element of its last measured height in the same grid, list or
table, so layout and the scrollbar stay put. Rows mount `overscan` px before
they reach the screen and unmount well after they leave it.

It is opt-in because find-in-page, `#id` links and screen-reader browsing
cannot reach rows that are not mounted; printing mounts them all. Prefer a page
window for browsing; use `virtualize` for one very long continuous list. It
applies to HTML component templates on live pages. Chakra templates and
expanded Builder collections keep progressive drawing.

## Expanded Builder collections

A `ttEach` expanded into individually editable blocks becomes a `collection`
block that keeps `keyField`, `maxItems`, `maxArg`, `offset`, `offsetArg` and
`pageArg`, keys its rows, binds the same `list` values and reuses an unchanged
row's scope. `before`/`after` cannot be expanded yet: put the pager in its own
block that reads the same page-state keys.

## Scrolling

### In-page `#id` links

`<a href="#results">` scrolls smoothly to the element with `id="results"` and
records `#results` in the address. There is no router navigation, remount or
refetch. `href="#"` and `"#top"` scroll to the top. Ctrl/⌘/Shift/Alt-clicks
keep the browser's behaviour, and an id that is not on the page leaves the
click alone. Opening `/p/<page>#results` scrolls there once that element
draws, waiting a few seconds for progressive rows. Visitors who ask the system
for reduced motion get an instant jump.

Ids come from any template node (`props.id`), an element block, or a component
block's `props.id`.

### `$ui` scroll, focus and batch

```json
{ "op": "scroll", "target": "results", "behavior": "smooth", "block": "start", "offset": 56 }
{ "op": "scroll", "target": "top" }
{ "op": "focus", "target": "search-box", "select": true }
{ "op": "batch", "steps": [ { "op": "patch", "scope": "page", "values": { "limit": "all" } }, { "op": "scroll", "target": "results" } ] }
```

| Field | Values | Default |
| --- | --- | --- |
| `op` | `scroll` (alias `scrollTo`), `focus`, `batch` | — |
| `target` | an id (`"results"` or `"#results"`); scroll also `"top"`, `"bottom"` | — |
| `behavior` | `smooth`, `auto` | `smooth` (reduced motion: `auto`) |
| `block` | `start`, `center`, `end`, `nearest` | `start` |
| `offset` | px to stop above an id target (sticky headers) | 0 |
| `select`, `preventScroll` | focus options | false |
| `steps` | up to 32 `$ui` operations, run in order; no nested batch | — |

`top` and `bottom` scroll the scrolling panel around the control, or else the
page. A target that the step before it is still drawing is waited for over a
few frames, then given up on quietly.

### `data-tt-reveal`

Works on any template node in a Component, on element blocks and on component
blocks. When the bound value changes to a selected value — non-empty text
other than `"false"`, any number, or `true` — the element scrolls into the
nearest visible area. An unchanged value never scrolls, so background
refreshes leave the page alone, and editors and previews never scroll.

| Attribute | Values | Default |
| --- | --- | --- |
| `data-tt-reveal` | a value or binding | — |
| `data-tt-reveal-block` | `start`, `center`, `end`, `nearest` | `nearest` |
| `data-tt-reveal-behavior` | `smooth`, `auto` | instant |

```json
{ "tag": "article", "props": {
  "data-tt-reveal": { "ttIf": { "arg": "item.id", "op": "eq", "valueArg": "query.selected", "then": true, "else": false } },
  "data-tt-reveal-block": "center" }, "children": ["{item.title}"] }
```

A component block keeps `props: { id, "data-tt-reveal", "data-tt-reveal-block",
"data-tt-reveal-behavior" }`. Other component-block props are ignored as
before. A wrong type is refused with the exact field, e.g.
`Block cards props.data-tt-reveal-block must be start, center, end or nearest`.

### `data-tt-keep-scroll`: a list keeps its place

A page often shows one of several views: a list, then a detail or a form, then
the list again. The list is drawn again, so it starts at the top. Give the
element that scrolls a name, and it goes back to where it was:

```json
{ "tag": "ul", "props": { "data-tt-keep-scroll": "addresses-{query.groupId}",
    "style": { "overflowY": "auto", "maxHeight": "60vh" } },
  "children": [{ "ttEach": { "arg": "result.items", "node": { "tag": "li", "children": ["{item.title}"] } } }] }
```

It works on a template node and on an element block. The code is
`remix/app/components/Kinds/keepScroll.ts`.

- **What is remembered.** `scrollTop` and `scrollLeft`, one pair for each
  viewer, page and name. The memory lasts until the tab is reloaded or closed.
  Nothing is stored, and it is no page state, so remembering redraws nothing.
  A page may use any number of names.
- **When it goes back.** When an element with the same name is drawn again on
  the same page. The jump is instant, also with reduced motion and with
  `scroll-behavior: smooth`.
- **Rows that arrive later.** The list goes as far as its rows allow, and
  further each time it grows, for at most 3 seconds. This covers rows from a
  source and rows that draw in steps.
- **It never fights the person.** It stops the moment they scroll, touch or
  press in the list, or press a key. From then on their own position is what
  is remembered.
- **Forgetting.** There is no step for it. Put the value that should reset the
  list in its name, as `{query.groupId}` above. Each value has its own
  position. A list that takes a new name while it stays drawn goes to the top,
  or to where that name was.
- **Where it does nothing.** Builder Edit, previews, display-only places, and
  a list that is only hidden with CSS (it is not drawn again).

With the other scrolling features:

| Also there | What happens |
| --- | --- |
| `data-tt-reveal` in the list | When the list is drawn again, the remembered position wins. A reveal whose value changes after that scrolls as usual and ends the wait for rows. A reveal on an element block does not end the wait. |
| `$ui` `scroll` / `scrollTo` | A step that scrolls to an element in the list, or to `top` or `bottom` from a control in the list, ends the wait for rows and wins. |
| `ttReorder` on the same element | Both work. A drag starts with a press, which ends the wait for rows. |
| `ttSnap` on the same element or around it | Both work. A smaller sheet has less to scroll, and the browser keeps the position inside it. |
| `virtualize` | The position in pixels comes back. The same row is there when the rows are as tall as `estimate`; other heights are measured again as the rows draw. |
| A component block | Its `props` do not take the name. Put it on the element that scrolls. |

## State

### Per-item state

Add `item: "{itemKey}"` to any `set`, `toggle`, `increment`, `cycle`, `patch`
or `reset` inside a keyed row. It changes only that row's state, read as
`{itemState.<key>}`:

```json
{ "tag": "article", "children": [
  { "tag": "button", "props": { "type": "button" }, "ttAction": "$ui",
    "ttActionInputs": { "op": "toggle", "key": "open", "item": "{itemKey}" }, "children": ["Details"] },
  { "ttIf": { "arg": "itemState.open", "then": { "tag": "p", "children": ["{item.notes}"] } } } ] }
```

It belongs to the component instance (not page state), survives filtering,
sorting and paging, and redraws only the changed row. `__proto__`,
`constructor` and `prototype` are refused as item ids.

Add `persist: "local"` (or `"session"`) and it survives a reload too, under
the rules of remembered page state: per viewer, page and origin, removed at
sign-out, `""` and `persist: false` forget. Each block that holds a list has
its own record, so two lists with the same item keys stay apart unless they
are in one Component, where they already share `itemStates`.
`persistScope: "suite"` shares the state between the suite's pages that use
the same Component.

```json
{ "op": "toggle", "key": "folded", "item": "{itemKey}", "persist": "local" }
```

**When an item's entry is dropped.** The runtime cannot tell a short list from
a complete one: a source Action may filter, search or stop at a limit without
saying so. An item that is missing therefore keeps its state, whether it is on
another page, filtered out, or left out by a failed, cached or partial load.
Entries go only when the source Action returns `listComplete: true` beside its
rows, which says that every item there is came back. A later load drops an item
when all of this holds:

- it is a fresh answer, not the cached one, asked for after the entry was
  written;
- the source has no input that the visit, a filter or an argument filled in;
- an earlier `listComplete` answer of the same source had the item;
- the item's key is nowhere in the new result, the arguments or the template.

Without `listComplete` one small entry stays for each card a person changed;
loading a list never adds one. Lists expanded into Builder blocks share one
record per page and may come from several sources, so their entries always stay
until they are cleared or the viewer signs out.

### Selecting rows

```json
{ "tag": "button", "props": { "type": "button",
    "aria-pressed": { "ttIf": { "arg": "page.selection.picked.items", "op": "includes", "valueArg": "item.id", "then": "true", "else": "false" } },
    "data-tt-modifier-action-inputs": { "op": "toggle-member", "scope": "page", "key": "picked", "value": "{item.id}", "range": true } },
  "ttAction": "$ui", "ttActionInputs": { "op": "set", "scope": "page", "key": "open", "value": "{item.id}" },
  "children": ["{item.title}"] }
```

A plain click runs the row's own action. Control or Command click ticks the
row. With `range: true`, a Shift click, or Shift with Space on the focused row,
adds every row from the one **ticked last** to this one. The range is one
`set-members` step, so one page-state change and one transition. It adds and
never removes, and it does not move its own start: a second Shift click starts
from the same row.

The order is the order on screen, read when the click happens. It covers the
row buttons in one Component with the same `key` and `context`, so a list split
into groups is one range and a sort or a filter needs nothing extra. Rows that
are hidden or disabled are left out.

It never guesses at rows it cannot see. This row alone is ticked when:

- nothing was ticked yet, or the last tick had another `context`;
- a filter or the pager took away the row ticked last;
- `virtualize` has unmounted that row, or a row between. Selecting across more
  than the mounted rows takes `set-members` with the ids.

`{ "op": "set-members", "scope": "page", "key": "picked", "values": [ids],
"mode": "replace" | "add" | "remove" }` sets many at once, such as Select all.
Give touch users an ordinary tick button that runs `toggle-member`.

Show the tick with `{ "ttIf": { "arg": "page.selection.picked.items", "op":
"includes", "valueArg": "item.id", … } }`. A keyed row then depends on its own
yes or no and not on the whole selection, so ticking one row of 69 draws that
row and leaves the other 68 as they are (all 69 were drawn before). A row that
also prints the selection, or its count, still follows every change; put the
count outside the list.

Needs `api.webpages-resolve` 1.38.0 (template schema 1.18.0). An older runtime
ignores `range` and `set-members`; Control and Command click keep working.

### Partial query updates

`set`, `patch`, `toggle` and `reset` with `scope: "page"` already change only
their keys. `{ "op": "query", "scope": "page", "merge": true, "params": { "sort":
"price" } }` now merges too instead of replacing every other key. Without
`scope`, `op: "query"` with `merge: true` navigates and keeps the other URL
parameters.

### Transitions

Every page-state change — a typed field, a select, a checkbox or radio, a
profile, pager or Clear button, `tt-change` `queryKey` — runs as a React
transition. The control shows its new value immediately (selects, checkboxes
and radios are uncontrolled while a change is on its way, like text fields);
the lists that read the key redraw behind it in small, interruptible steps.
Component-local state without `scope` stays immediate.

## How the runtime does it

| Piece | File |
| --- | --- |
| Window maths, row keys, virtual options | `app/components/ComponentsLibrary/listWindow.ts` |
| Row keys (WeakMap tags), row reads, row cache | `app/components/ComponentsLibrary/templateRows.ts` |
| `ttEach` resolution, keyed rows, before/after, deferred/virtual lists | `componentTemplate.ts` (`resolveKeyedRow`, `resolveRows`) |
| Keyed, memoised rendering | `app/components/Kinds/HtmlThingRenderer.tsx` (`KeyedRow`), `ChakraThingRenderer.tsx` |
| Windowed rows | `app/components/Kinds/VirtualRows.tsx` |
| Progressive rows keep keyed DOM | `ProgressiveRows.tsx` (`keyOf`) |
| `#id` links, reveal, scroll/focus helpers | `HtmlThingRenderer.tsx` (`followHashLink`, `RevealElement`), `app/components/Kinds/reveal.ts` |
| `$ui` scroll/focus/batch, transitions | `app/components/Actions/localUiEffects.ts`, `liveComponent.tsx`, `PageActionSurface.tsx` |
| Per-item state | `localUiAction.ts` (`ITEM_STATES`), `templateRows.ts` (`itemStateOf`) |
| Remembered per-item state | `persistedPageState.ts` (`writePersistedItemStates`), `usePersistedItemStates.ts` |
| Expanded collections | `app/components/Builder/ComponentCollection.tsx` |
| Component block props | `app/schemas/registry.ts` (`COMPONENT_BLOCK_PROPS`), `WebpageBlocksRenderer.tsx` |
| Hash on load | `webpageRuntime.tsx` |
| Discovery, copies, media | `visitStoredTemplateActions`, `iterateStoredTemplateNodes`, `compositionMediaCore.ts`, `forkCompositionCore.ts` |

A row is reused when `TemplateRowCache` holds an entry for its list node,
enclosing row path and key whose item is the same object and whose
`templateReads` dependencies are `Object.is`-equal. Rows resolved with finite
tier budgets, in data positions or for server discovery are never cached.
A row holds the entries of the keyed lists nested in it, so they live exactly
as long as it does: draws that reuse the row without looking inside do not age
them, and they go when it leaves the list. A nested row's `itemState` counts as
a read of `itemStates` for the row around it, so changing one stop's state
resolves the enclosing days again but reuses every other stop.
`KeyedRow` skips rendering while the node is the same object and nothing
counts drawn elements.

A keyed list on a live page that has to draw in steps keeps all of its rows in
one keyed `ProgressiveRows` container from then on: the rows resolved at once
are handed over as `ready` and drawn on the first frame, the rest follow in
idle steps. A filter or sort that moves a card across the first-screen boundary
therefore moves its element instead of rebuilding it.

## Tests and benchmark

```sh
cd remix
node --import tsx --test app/components/ComponentsLibrary/listWindow.test.ts \
  app/components/Actions/localUiEffects.test.ts app/schemas/componentBlockProps.test.ts
npm run test:builder-lists:browser   # real Chrome at 360px: keyed DOM, no inner redraws, transitions,
                                     # pager, Show all, #id links, $ui scroll/focus, reveal, item state, virtualize
npm run benchmark:builder-lists -- --mode window   # legacy | window | virtual; --root <checkout> for before/after
```

Results are in [builder-performance.md](builder-performance.md#measured).
