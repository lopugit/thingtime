# Builder ↔ React parity: audit and roadmap

Audit date: 12 December 2026, updated 13 December 2026, with later runtime notes through 1.49.0. Question: can people
and agents build a 1-to-1 equivalent of a modern React app, page or component
on Thingtime's Builder, template engine and runtime? This page records what
already existed, what shipped with the keyed-lists change (PR #1611, "Builder
lists, scrolling and transitions", marked 🆕), what shipped with the
React-parity change (13 December 2026, marked ✨: `api.webpages-resolve`
1.23.0, `api.things` 1.74.0, `api.things-update` 1.34.0), and a prioritized
spec for the rest. Authoring syntax: `/docs/builder/react-equivalents`,
`/docs/builder/composition`, `/docs/builder/expressions`,
`/docs/builder/effects`, `/docs/builder/element-controls`,
`/docs/builder/persisted-state` and `/docs/template-schema.json`. Mistakes
that React habits lead to (select defaults, form scope, refresh, remembered
filters, paging) are collected in `/docs/builder/pitfalls`.

Ground rules for every item below, from `AI_ALL.md`: add generally reusable
framework primitives only; keep apps as saved Things; never execute authored
JavaScript, fetch arbitrary URLs or widen authority; keep each feature an
individually editable block where it renders UI; negotiate capability
versions; no arbitrary product limits.

Legend: ✅ available · 🟡 partial · ❌ missing · 🆕 shipped with PR #1611 · ✨ shipped with the React-parity change.

## A. Composition and scoped state

| React | Thingtime | Status |
| --- | --- | --- |
| Child components with props | Component blocks inside containers, collections and conditions; `args` + `argBindings` read the parent scope (`{item.title}`), including inside repeated collection rows and map markers | ✅ (page level) |
| Props of any shape | ✨ Component arguments (18 December 2026): `crystal.args` names them with no fixed type list (`type` is only an input hint); each page block sets `args` to any Thing value (text, number, yes/no, object, list), read as `{person.name}` or `ttEach arg: "person.langs"`. Element blocks take `args` too. Edited in the Builder inspector (Arguments) and on the Component page | ✨ |
| Component inside a component template | ⚠️ Deprecated 18 December 2026: do not author new templates; pass values through Component arguments instead. The inspector's **Make its own Component** turns a template part into a private saved Component with arguments and inlines each use in the parent as ordinary elements. ✨ `ttTemplates` + `ttUse`: named child templates inside one Component, with `props`, recursion to 32 levels and context isolation (a template sees only props and page context). A saved Component from *another* Thing still nests through the page block tree | ✨ (same Component) · ❌ cross-Thing → P1 |
| `children` / slots / render props | ✨ `children` and named `slots` placed with `ttSlot` (caller scope); ✨ render slots with `ttSlot.bind` (`{slot.*}`) | ✨ |
| `useState` per instance | `$ui` local values per component instance (`set`, `toggle`, `increment`, `cycle`, `patch`, `reset`) | ✅ |
| `useState` per list item | 🆕 `item: "{itemKey}"` on any `$ui` state op, read as `{itemState.<key>}`; only that row redraws; add `persist` to remember it | 🆕 |
| `useReducer` | `$ui` ops are a fixed reducer; 🆕 `batch` applies several steps from one event | 🟡 |
| `createContext` / `useContext` (page) | `scope: "page"` page state read by every component as `{query.<key>}`; page selection | ✅ |
| Multi-select list (tick, Ctrl/Cmd, Shift range, Select all) | 🆕 page selection with `toggle-member`, `range: true` in `data-tt-modifier-action-inputs` and `set-members`, read as `page.selection.<key>.items` | 🆕 |
| App-level context across pages | ✨ `persistScope: "suite"` shares remembered page-state keys across every page of an app suite | ✨ |
| Persisted state (localStorage/sessionStorage) | ✨ `persist: "local" \| "session"` on page-state `$ui` steps, and on steps with `item` for one card's state; per-viewer keys (`anon` signed out), URL wins, sign-out clears signed-in copies | ✨ |

## B. Derived values, effects, async UI

| React | Thingtime | Status |
| --- | --- | --- |
| `useMemo` filtering/sorting/counting | `where` / `search` / `sort` on `ttEach`, `tt-collection`, `ttCount`; `ttFormat` (number, percent, date, bytes, elapsed…); `ttIf` comparisons | ✅ |
| Paging maths | 🆕 `list.page`, `totalPages`, `from`, `to`, `hasMore`… on windowed `ttEach` | 🆕 |
| General expressions (math, string, grouping in templates) | ✨ `ttExpr` over the closed Action expression catalogue (server packs refused; random functions welcome and never memoised), `ttLet`, `ttIf.expr`; memoised per node on the values read | ✨ |
| `React.memo` + `key` for lists | 🆕 keyed, memoised `ttEach` rows; keyed progressive rows | 🆕 |
| Virtualized lists | 🆕 `virtualize` | 🆕 |
| `startTransition` | 🆕 every page-state change (fields, selects, checkboxes, buttons, `tt-change queryKey`) | 🆕 |
| `useEffect` on mount / on change | ✨ `tt-effect` `on: "mount" \| "change"` (`deps`, `debounceMs`, `immediate`, loop guard) running `$ui` steps; sources still refetch on load, control runs, intervals and live streams | ✨ (`$ui` only; Action effects deliberately not offered) |
| Timers / intervals | ✨ `tt-effect` `on: "interval"` (`intervalMs`, `times`; pauses while hidden); source `refresh: "interval"`; `ttFormat elapsed` | ✨ |
| Abortable requests | Sources cancel stale reads (identity/generation fencing) | ✅ |
| `Suspense` / skeleton | `state` (`loading`, `ok`, `error`), `refreshing`, `pending`, `pendingAction` in scope; last-known results paint first | ✅ |
| `ErrorBoundary` | 🆕 one per Builder block: a block that throws shows an inline error with Try again; the page keeps working | 🆕 |
| `useOptimistic` with rollback | App shell is optimistic; template Actions wait for the run | ❌ → P2 |

## C. Events, forms, refs

| React | Thingtime | Status |
| --- | --- | --- |
| `onClick` | `ttAction` (Action or `$ui`) | ✅ |
| `onChange` / `onInput` with debounce | `$ui` fields; `tt-change` with `inputPath`, `debounceMs`, `queryKey` | ✅ |
| `onKeyDown` with key matching | ✨ `tt-effect` `on: "key"` with chords (`mod+k`, `shift+?`, `Escape`), page-wide or `target: "self"`, field-aware | ✨ |
| `onFocus` / `onBlur` / `onScroll` | ✨ `tt-effect` `on: "focus" | "blur" | "scroll"` (`api.webpages-resolve` 1.32.0). Scroll `threshold` is a fraction of the range; `0` runs as it scrolls, at most once a frame; `target: "self"` watches the scrolling elements inside it. Automatic, so gesture-only steps are skipped | ✨ |
| Drag and drop | `tt-drag` / `tt-drop` with grouped inputs | ✅ |
| Bottom sheet or drawer with snap points (Vaul, Motion `drag`) | ✨ `ttSnap` `{ edge, at, handle, disabled, stops }` on the element that moves; each stop's `run` is `$ui` steps. A free position without stops is not there yet | ✨ |
| `IntersectionObserver` triggers | ✨ `tt-effect` `on: "visible" \| "hidden"` (`rootMargin`, `threshold`, `once`) | ✨ |
| Forms, identity, retries | `tt-form` (identity, revision, resetKey, completion), native constraints, server validation | ✅ |
| Form scope per row (each row its own `<form>`) | `fieldset` per form and per row; since webpages-resolve 1.25.0 a keyed `ttEach` row is also its own form scope (row fields > `ttActionInputs` > same-named fields elsewhere), in Chakra-style templates too since 1.26.0 | ✅ |
| Controlled `<select>` with a default | `value` binding plus an All/Any first option with value `""`, `defaultValue` (1.26.0) or `ttExpr coalesce`; since 1.25.0 an unmatched value shows the first option, never a blank | ✅ |
| `defaultValue` on fields | `defaultValue` on input, select and textarea (1.26.0): the starting value when there is no `value`; on a select with a `value`, the option shown when no option matches it | ✅ |
| `defaultChecked` on checkboxes and radios | `defaultChecked` (1.27.0): ticks the input when there is no `checked`; a binding to a missing key leaves `checked` (and other on/off attributes) out | ✅ |
| Multi-field rules with inline messages | Native constraint validation only | 🟡 → P2 |
| File inputs | `tt-upload`, `tt-attachments` | ✅ |
| `ref.focus()` / `scrollIntoView` | 🆕 `$ui focus`, 🆕 `$ui scroll`, 🆕 `data-tt-reveal` on any node | 🆕 |
| Scroll restoration when a view is shown again (`<Activity>`, a scroll-position ref) | ✨ `data-tt-keep-scroll: "<name>"` on the element that scrolls (`api.webpages-resolve` 1.49.0): the position comes back when the element is drawn again, waits up to 3 seconds for rows and never moves a list the person is scrolling. Keeping a hidden view mounted is not offered: it would redraw on every page-state change | ✨ |
| `<dialog>` open/close | `tt-dialog` (`autoOpen`, `closeQuery`, `closeOnAction`); ✨ `$ui dialog` open/close/toggle by id, `tt-dialog` `id` and `trigger: false` | ✨ |
| Media control, measure, download | ✨ `$ui media` (play, pause, toggle, restart, seek, mute), ✨ `$ui download` of text the page has (six text types); `$ui copy`; measuring is not offered yet | 🟡 → P2 (measure) |

### React DOM prop names (1:1)

Template `props` take React's prop names and behave as they do in React.
HTML imports map HTML names (`class`, `for`, `maxlength`, `autocorrect`, …)
to the same props.

| React prop | Thingtime | Status |
| --- | --- | --- |
| `className`, `htmlFor`, `id`, `style` (object), `title`, `role`, `aria-*`, `tabIndex`, `hidden` | Same names | ✅ |
| `value` / `defaultValue`, `checked` / `defaultChecked` | Same names and semantics (1.26.0 / 1.27.0); fields stay uncontrolled so typing is never blocked | ✅ |
| `name`, `type`, `placeholder`, `disabled`, `readOnly`, `required`, `min`, `max`, `step`, `minLength`, `maxLength`, `multiple`, `size`, `rows`, `cols`, `wrap`, `accept` | Same names | ✅ |
| `autoComplete`, `autoCapitalize`, `autoCorrect`, `spellCheck`, `inputMode`, `enterKeyHint`, `capture`, `label` on `<option>` | Same names (`autoCorrect`, `capture`, option `label` since 1.27.0) | ✅ |
| `selected` on `<option>` | Accepted, though React prefers `value`/`defaultValue` on the select | ✅ |
| `onClick`, `onChange`, other `on*` | Never as props: `ttAction`, `$ui` fields, `tt-change`, `tt-effect` | ✅ (by design) |
| `key` | `keyField` on `ttEach` | ✅ |
| `ref` | `$ui focus`, `scroll`, `blur`, `media`, `dialog` by id | ✅ |
| `autoFocus`, `autoPlay` (video, audio) | Same names (1.28.0). They act only on a live page: not in previews, cards or display-only embeds, and not while editing in the Builder (see below) | ✅ |
| `pattern` | Refused: an author's regex runs on the visitor's main thread with no timeout. Validate with Action input descriptors, `minLength`/`maxLength`, `min`/`max` | ❌ (security) |
| `srcSet`, `sizes`, `crossOrigin`, `referrerPolicy` on images | Refused: they skip media URL checks. Use `tt-media`, `tt-carousel` and thumbnail files | ❌ (security) |
| `form`, `list`, `popoverTarget`, `accessKey`, `contentEditable`, `dangerouslySetInnerHTML` | Refused: they reach outside the template, hijack keys, or inject markup | ❌ (security) |

#### Builder edit mode

Renderers take a mode: `live` (the page and Builder View), `edit` (the Builder
canvas while editing) or `static` (previews, cards, display-only embeds). In
`edit` these props stay saved and show in block settings with an "Off while
you edit here" note, but are not applied (`BUILDER_EDIT_INERT_PROPS` in
`htmlRenderPolicy.ts`):

| Prop | Why it is off while editing |
| --- | --- |
| `autoFocus` | Would take focus from the settings panel each time a block redraws |
| `autoPlay` | Would start media while you arrange the page |
| `disabled` | A disabled control (or a disabled fieldset's fields) swallows the click, so it could not be selected |
| `inert` | Clicks would pass through, so the block could not be selected |
| `draggable` | Would start a native drag instead of a selection or text edit |

`autoFocus` and `autoPlay` are also off in `static`. To add a prop that should
only act on the live page, add it to that list.

The Builder bar has four modes (`Builder/seamlessMode.ts`):

| Mode | What it draws | What runs |
| --- | --- | --- |
| View | The live page | Everything |
| Edit | The live page: the matching branch of each condition, every list row, hidden blocks hidden | Sources, `tt-effect`, the page activation |
| Layout | The parts of the page: every branch, one row template for each list, hidden blocks, open `details` and dialogs | Block sources |
| Builder | The same parts | Nothing |

In Edit a click selects. The click never reaches the page, its fields take no
keys, and a click in any row selects the block that draws every row. Hold Alt
(Option) for one click, or choose **Interact**, to use the page instead, for
example to open the view you want to edit. While you use the page from Edit:

- Page state and item state stay in memory. They start from what the browser has
  stored (`persist`) and are never written back. Query links, `$ui query` and
  `$ui back` change that state too, not the address.
- No Action runs from a click, a key or a field change, because nothing tells an
  Action that only reads from one that writes. `$install`, search, app commands
  and links that leave the page do not run either.
- Dialogs open over the page but are not modal, so the Builder's controls work.
  Esc clears the selection, then closes the last dialog unless it has
  `closeDisabled`.
- Comments, uploads, service workspaces and native screens can only be selected.

A block that the page does not draw now, such as one in the other branch of a
condition, can be selected in **Blocks** or the block path. Edit then draws it
until you clear the selection or choose **Back to live**. This is never saved.

The activation runs once while the Builder has the page open, also after a save.
A page with **Fill the screen** keeps its frame in Edit, sized to the area above
the Builder bar and beside the Inspector (on a phone the Inspector covers it).
Such a page has no "Add a block" line below it: use the + in the block toolbar.
An empty container without a size gets a dashed box while it is selected.

Edit draws through View's render path. `liveCanvasGuard.ts` takes the clicks and
keys before the page does, and `liveSelection.ts` finds the drawn copies of a
block. Outlines come from a style sheet, so hovering redraws no block.

## D. Routing, query state, overlays

| React | Thingtime | Status |
| --- | --- | --- |
| Partial query updates | 🆕 `op: "query", merge: true`; page-state `set`/`patch`/`reset` | 🆕 |
| Programmatic navigation, replace vs push | `$ui query` / `back`; 🆕 `replace: true` | 🆕 |
| `#hash` scrolling | 🆕 in-page `#id` links and `/p/<page>#id` on load | 🆕 |
| Dynamic params / nested layouts | `/p/:id?query`, site pages + global blocks, relative query links | 🟡 → P3 |
| Modals, menus | `tt-dialog` (native top layer, Escape, focus return), `tt-menu` (popover, typeahead) | ✅ |
| Toasts | 🆕 `$ui toast` through Lopu notifications | 🆕 |
| Drawers, tooltips, lightbox | Composable from `tt-dialog` + `tt-carousel` + `tt-style` | 🟡 → P3 |

## E. Styling, data, users

| React | Thingtime | Status |
| --- | --- | --- |
| Scoped styles, CSS variables | `tt-style` rules (instance-namespaced), inherited custom properties | ✅ |
| `@media` | `tt-style` rule `maxWidth`; ✨ `minWidth`, `colorScheme`, `reducedMotion` | ✨ |
| `@container`, keyframes, dark-mode tokens | ✨ `containerMinWidth`/`containerMaxWidth` with `container: true`; ✨ instance-scoped `keyframes` with animation-name rewriting; themes are `--tt-*` tokens (Midnight is the dark theme) and ✨ `colorScheme` follows the device | ✨ |
| Stale-while-revalidate | Per-viewer source cache paints last result; `retainOnInputChange` | ✅ |
| Cursor / infinite pagination | `tt-collection` source with `cursorPath`, `offsetInput`/`limitInput` | ✅ |
| Invalidation after mutations | Every control run bumps the runtime version; bound sources refetch | ✅ |
| Real-time | Registered SSE source streams (`refresh: "live"`) | 🟡 (by design: registered adapters only) |
| Per-visitor state | Signed-in viewers' Actions write their own private Things; shared pages run read-only | 🟡 → P2 |

## Prioritized spec for the rest

Shipped from the earlier list: P1 Builder editing for the new syntax (18
December 2026; Expand was retired the same day in favour of in-place element
editing and Component arguments): **Expand into editable blocks** expanded `ttTemplates`,
`ttUse`, `ttSlot`, `ttLet`, `ttExpr`/`ttCount`/`ttArg` children, `ttEach`
`before`/`after`/`empty`, `tt-effect` and `tt-dialog` without new block types.
Element blocks gained three fields: `value` (a text run: text or one
`ttExpr`/`ttCount`/`ttArg`), `part` (`before`, `after` or `empty` under an
expanded `ttEach`; `trigger` or `close` under a `tt-dialog`) and `wrap`
(`{ ttUse, props }`, `{ ttSlot, bind }` or `{ ttLet: { bind, onError } }`).
The expanded blocks draw the same HTML as the Component
(`templateBlocksParity.test.ts`), each block edits on its own, and sharing
discovery visits a `ttUse` wrap's children with only its props and page
context, as for the template. Saving them needs `api.things` 1.76.0,
`api.things-update` 1.36.0 and `api.webpages-resolve` 1.29.0. Expansion still
refuses, with a message: a template that uses itself (blocks are a finite
tree), a template that is never used (it would be lost), a `ttExpr`/`ttLet`
whose `onError` is an element, and `ttMerge`. A template used twice becomes
two independent copies: editing one use does not change the other.
Re-collapsing blocks into one shared template is not built yet.

Also shipped: P1 persisted page state, template expressions,
effects and `tt-in-view` (as `tt-effect` `visible`/`hidden`); the slots half of
`tt-component`; P2 key maps and blur, media control and download (as text),
`tt-style` media/container/keyframes/colour scheme, and suite-level shared
state. Focus, blur and scroll triggers shipped 22 December 2026
(`api.webpages-resolve` 1.32.0). Later runtime additions that do not change the remaining gaps: 1.45.0 adds `ttSnap` (a visitor drags a sheet or drawer between named sizes, with the new size’s $ui steps running once at rest); 1.49.0 adds `data-tt-keep-scroll` (a scrolling element restores its scroll position when drawn again, for example a list returning after a detail view). What remains (tracked as a Priority 1 item in
[`TODO/TODO.md`](../TODO/TODO.md)):

### P1

1. **Cross-Thing `tt-component`.** `{ "tag": "tt-component", "props": { "component": "<componentKey|shareId>", "args": { "title": "{item.title}" } }, "children": [ … ] }`
   renders another saved Component inside a template, passing `children`
   and `slots` to its `ttSlot`s exactly as `ttUse` does now. Resolution reuses
   the canonical composition: server discovery (`visitStoredTemplateActions`,
   `iterateStoredTemplateNodes`, `sharedCompositionCore`), ACL checks per
   foreign author, copy rewriting and `webpages-resolve` returning referenced
   Components. Cycles and depth are refused. `ttUse` already proves the
   scope rules (props + page context only; slots in the caller scope).
   Acceptance: nested editing, sharing, private copy and reload.
### P2

2. Optimistic `$ui` patch on an Action (`optimistic: { … }`) applied at once
   and reverted on failure.
3. Field rules: `tt-form` `rules: [{ name, op, value | valueArg, message }]`
   with inline messages and `aria-invalid`.
4. `$ui measure` into a local key, and `$ui download` of a same-origin
   authorized attachment (the current `download` saves text only).
5. Visitor-writable Things: an Action capability for anonymous or
   any-signed-in writers into a dedicated schema, with rate limits, quota,
   moderation and owner review. Needs a security review before building.

### P3

6. Nested layout routes for `/p/` suites (`layout` page with an outlet
   block) and typed dynamic segments.
7. Drawer, tooltip and lightbox presets as saved Components (not native
   code) composed from `tt-dialog`, `tt-carousel`, `tt-style` and `ttTemplates`.

Each item needs: the canonical contract and validator, capability version,
docs at every touch point (Builder guide section, `/docs/template-schema.json`,
API notes, Lopu and MCP hints, this page), unit tests, a browser test at 360 px
with CPU throttling, and Builder editing as individual blocks.

## Security decisions in the React-parity change

- `tt-effect` runs `$ui` steps only. An effect never runs an Action, so no
  write or read happens as the visitor without their gesture. Automatic
  triggers (mount, change, interval, visible, hidden, focus, blur, scroll) also skip gesture-only
  steps: copy, download, toast, search, back and query navigation. A key
  press is the visitor's gesture, so key effects may run every `$ui` step.
- `ttExpr` refuses every server-only function pack. `random`, `randomInt`,
  `chance` and `randomPick` are welcome (owner decision, 13 December 2026:
  randomness is fun and encouraged on Thingtime). A call to one is worked
  out afresh each time its node is drawn, never memoised, so each list row
  gets its own value and a redraw rolls again (`api.webpages-resolve` 1.24.0).
- Child-template `props` and `slot` values are run-time values: stored
  discovery visits template bodies with them unbound, so an Action reference
  inside a template must be literal. Caller-chosen controls go in slots,
  which discovery visits in the caller's scope. A media address passed as a
  prop is copied like one written in a `src`.
- Persisted page state stores only the short page-state strings the address
  already carries, keyed by viewer (`anon` when signed out); the URL always
  wins and sign-out removes signed-in copies. Each tab stores only what it
  changed.
- `$ui download` saves text the page already rendered as one of six text
  types; it fetches nothing.
