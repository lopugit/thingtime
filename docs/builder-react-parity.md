# Builder ↔ React parity: audit and roadmap

Audit date: 12 December 2026. Question: can people and agents build a 1-to-1
equivalent of a modern React app, page or component on Thingtime's Builder,
template engine and runtime? This page records what already existed, what
shipped with the keyed-lists change (PR "Builder lists, scrolling and
transitions"), and a prioritized spec for the rest.

Ground rules for every item below, from `AI_ALL.md`: add generally reusable
framework primitives only; keep apps as saved Things; never execute authored
JavaScript, fetch arbitrary URLs or widen authority; keep each feature an
individually editable block where it renders UI; negotiate capability
versions; no arbitrary product limits.

Legend: ✅ available · 🟡 partial · ❌ missing · 🆕 shipped in this change.

## A. Composition and scoped state

| React | Thingtime | Status |
| --- | --- | --- |
| Child components with props | Component blocks inside containers, collections and conditions; `args` + `argBindings` read the parent scope (`{item.title}`), including inside repeated collection rows and map markers | ✅ (page level) |
| Component inside a component template | No `tt-component` node; nesting happens in the page's block tree | ❌ → P1 |
| `children` / slots / render props | Host-registered `contentSlots` only; `tt-collection itemTemplate` is a row template | 🟡 → P1 |
| `useState` per instance | `$ui` local values per component instance (`set`, `toggle`, `increment`, `cycle`, `patch`, `reset`) | ✅ |
| `useState` per list item | 🆕 `item: "{itemKey}"` on any `$ui` state op, read as `{itemState.<key>}`; only that row redraws | 🆕 |
| `useReducer` | `$ui` ops are a fixed reducer; 🆕 `batch` applies several steps from one event | 🟡 |
| `createContext` / `useContext` (page) | `scope: "page"` page state read by every component as `{query.<key>}`; page selection | ✅ |
| App-level context across pages | URL query only | ❌ → P2 |
| Persisted state (localStorage/sessionStorage) | Source results cache per viewer; page state is not persisted | ❌ → P1 |

## B. Derived values, effects, async UI

| React | Thingtime | Status |
| --- | --- | --- |
| `useMemo` filtering/sorting/counting | `where` / `search` / `sort` on `ttEach`, `tt-collection`, `ttCount`; `ttFormat` (number, percent, date, bytes, elapsed…); `ttIf` comparisons | ✅ |
| Paging maths | 🆕 `list.page`, `totalPages`, `from`, `to`, `hasMore`… on windowed `ttEach` | 🆕 |
| General expressions (math, string, grouping in templates) | Action expression grammar (`indexBy`, `groupBy`, arithmetic) exists for Actions only | ❌ → P1 |
| `React.memo` + `key` for lists | 🆕 keyed, memoised `ttEach` rows; keyed progressive rows | 🆕 |
| Virtualized lists | 🆕 `virtualize` | 🆕 |
| `startTransition` | 🆕 every page-state change (fields, selects, checkboxes, buttons, `tt-change queryKey`) | 🆕 |
| `useEffect` on mount / on change | Sources run on load, after every control run, on an interval or a registered live stream; `tt-change` `debounceMs`; private `activationAction` | 🟡 → P1 |
| Timers / intervals | Source `refresh: "interval"`; `ttFormat elapsed` with the page clock | 🟡 |
| Abortable requests | Sources cancel stale reads (identity/generation fencing) | ✅ |
| `Suspense` / skeleton | `state` (`loading`, `ok`, `error`), `refreshing`, `pending`, `pendingAction` in scope; last-known results paint first | ✅ |
| `ErrorBoundary` | 🆕 one per Builder block: a block that throws shows an inline error with Try again; the page keeps working | 🆕 |
| `useOptimistic` with rollback | App shell is optimistic; template Actions wait for the run | ❌ → P2 |

## C. Events, forms, refs

| React | Thingtime | Status |
| --- | --- | --- |
| `onClick` | `ttAction` (Action or `$ui`) | ✅ |
| `onChange` / `onInput` with debounce | `$ui` fields; `tt-change` with `inputPath`, `debounceMs`, `queryKey` | ✅ |
| `onKeyDown` with key matching | Enter submits the fieldset; no key map | 🟡 → P2 |
| `onFocus` / `onBlur` / `onScroll` | — | ❌ → P2 |
| Drag and drop | `tt-drag` / `tt-drop` with grouped inputs | ✅ |
| `IntersectionObserver` triggers | Internal only (progressive rows, lazy images, carousels, 🆕 virtual rows) | ❌ → P1 (`tt-in-view`) |
| Forms, identity, retries | `tt-form` (identity, revision, resetKey, completion), native constraints, server validation | ✅ |
| Multi-field rules with inline messages | Native constraint validation only | 🟡 → P2 |
| File inputs | `tt-upload`, `tt-attachments` | ✅ |
| `ref.focus()` / `scrollIntoView` | 🆕 `$ui focus`, 🆕 `$ui scroll`, 🆕 `data-tt-reveal` on any node | 🆕 |
| `<dialog>` open/close | `tt-dialog` (`autoOpen`, `closeQuery`, `closeOnAction`) | ✅ |
| Media control, measure, download | `$ui copy` only | ❌ → P2 |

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
| `@media` | `tt-style` rule `maxWidth` breakpoint | 🟡 → P2 |
| `@container`, keyframes, dark-mode tokens | — | ❌ → P2 |
| Stale-while-revalidate | Per-viewer source cache paints last result; `retainOnInputChange` | ✅ |
| Cursor / infinite pagination | `tt-collection` source with `cursorPath`, `offsetInput`/`limitInput` | ✅ |
| Invalidation after mutations | Every control run bumps the runtime version; bound sources refetch | ✅ |
| Real-time | Registered SSE source streams (`refresh: "live"`) | 🟡 (by design: registered adapters only) |
| Per-visitor state | Signed-in viewers' Actions write their own private Things; shared pages run read-only | 🟡 → P2 |

## Prioritized spec for the rest

### P1

1. **`tt-component` and slots.** `{ "tag": "tt-component", "props": { "component": "<componentKey|shareId>", "args": { "title": "{item.title}" } }, "children": [ … ] }`
   renders a saved Component inside a template; the child template places
   passed children with `{ "ttSlot": "default" }` (named slots by
   `data-tt-slot`). Resolution reuses the canonical composition: server
   discovery (`visitStoredTemplateActions`, `iterateStoredTemplateNodes`,
   `sharedCompositionCore`), ACL checks per foreign author, copy rewriting and
   `webpages-resolve` returning referenced Components. Cycles and depth are
   refused. Acceptance: nested editing, sharing, private copy and reload.
2. **Persisted page state.** `{ "op": "set", "scope": "page", "key": "sort", "persist": "local" | "session" }`
   and a page-level `persist: ["sort", "body"]` list. Storage key:
   `tt-page-state:<viewer|anon>:<pageId>`; restored like activation query
   values (URL wins); cleared on sign-out for signed-in viewers. Lets
   signed-out visitors keep filters and profiles.
3. **Template expressions.** `{ "ttExpr": "price * 1.1" }` and
   `ttLet: { name: expr }` using the existing Action expression grammar
   (no eval, node budget, same validator client and server), memoised on the
   paths it reads (`templateReads` already provides the dependency set).
4. **Effects.** `{ "tag": "tt-effect", "props": { "on": "mount" | "change", "deps": ["query.q"], "debounceMs": 300, "intervalMs": 0 }, "ttAction": "…", "ttActionInputs": { … } }`
   — runs a `$ui` op or an owned Action through the existing click path
   (sign-in, confirmation, budgets), cancelled on unmount or identity change.
5. **`tt-in-view`.** An element that runs its `ttAction` once (or each time)
   it scrolls near the screen: infinite scroll via `$ui increment` of a
   `maxArg` key, lazy sections, read receipts. Shares the `VirtualRows`
   observer.

### P2

6. Optimistic `$ui` patch on an Action (`optimistic: { … }`) applied at once
   and reverted on failure.
7. Key maps: `ttKeys: { "Escape": op, "mod+k": op }` on a container; focus and
   blur ops; `onScroll` thresholds.
8. Field rules: `tt-form` `rules: [{ name, op, value | valueArg, message }]`
   with inline messages and `aria-invalid`.
9. `$ui media { target, action: "play" | "pause" | "seek", time }`,
   `$ui measure` into a local key, `$ui download` of a same-origin authorized
   attachment.
10. `tt-style` rules with `media`, `container` and `keyframes` (property
    allowlist, no resource loading) and a `colorScheme: "dark"` selector.
11. App-level shared state across a suite's pages (same rules as persisted
    page state, keyed by suite).
12. Visitor-writable Things: an Action capability for anonymous or
    any-signed-in writers into a dedicated schema, with rate limits, quota,
    moderation and owner review. Needs a security review before building.

### P3

13. Nested layout routes for `/p/` suites (`layout` page with an outlet
    block) and typed dynamic segments.
14. Drawer, tooltip and lightbox presets as saved Components (not native
    code) composed from `tt-dialog`, `tt-carousel` and `tt-style`.

Each item needs: the canonical contract and validator, capability version,
docs at every touch point (Builder guide section, `/docs/template-schema.json`,
API notes, Lopu and MCP hints, this page), unit tests, a browser test at 360 px
with CPU throttling, and Builder editing as individual blocks.
