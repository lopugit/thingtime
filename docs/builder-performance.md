# Fast Builder pages

Owner guidance (11 December 2026, verbatim):

> Can you please update the docs everywhere, at every touch point, to explain
> this pattern and that this pattern should be done when building builder
> pages and making inputs, lists, sorting, and stuff? The goal is for
> everything to be extremely snappy. Normal frameworks like React and Vue, and
> other frameworks, like the best practises on change and template filtering,
> should be used for efficiency.
>
> Please, if you could, update the docs, add AI agent instructions, and update
> the API docs for endpoints to explain that these foundational principles
> should be done to make builder pages run fast and optimally.

Every Builder page should feel instant. A typed character, a tap on a select
and a filter change should paint on the next frame, even with hundreds of
cards and thousands of photos on a phone. Builder pages render through React,
so the rules that keep React, Vue, Svelte or Solid apps fast apply directly.
This page is the canonical source. The short version for authors and Lopu is
the **Keep pages fast** section of `/docs/builder` (`/docs/builder/fast-pages`).
Agent rules are in `AI_ALL.md` → *Fast Builder pages*, and the Builder
endpoints in `/docs/api` link back here.

## The case that set this rule

A saved-search page listed 64 vehicles with about 1,300 photos, thirteen
filter selects and a free-text profile name. On an iPhone each typed letter
appeared 2–2.5 s after the key (the first took about 6 s), selects took
seconds to open, and changing the sort blanked the list before redrawing every
card. Three things combined:

1. Every `$ui` page-state change re-resolved and redrew **every** component
   that read page state, including every row of the list, whether or not the
   component used the key that changed.
2. The text field was a controlled React input, so the letter could only paint
   after that whole redraw finished. Keystrokes queued behind each other.
3. The sort select fed a source input without `retainOnInputChange`, so each
   change discarded the loaded result, then redrew and reloaded every card and
   photo. Taps such as opening the next select waited behind that work.

The runtime now fixes the first two (see *How the runtime does it*). The third
is an authoring choice, covered by rules 3 and 4 below.

## The rules

These apply to everyone who builds a page: people in Builder, Lopu, and agents
writing Webpage or Component Things through the API or MCP.

| # | Builder rule | Same idea elsewhere |
| --- | --- | --- |
| 1 | Read exact page-state keys | Vue computed dependency tracking; React selectors and precise memo dependencies |
| 2 | Keep controls and long lists in separate components | React: colocate state and split components; Vue: component boundaries limit re-render |
| 3 | Filter, search, sort and count in the template | Vue `computed`; React `useMemo` derived views |
| 4 | Re-run a source only when the server must answer, and keep the old result on screen | React Query `placeholderData: keepPreviousData`; SWR `keepPreviousData`; debounced watchers |
| 5 | Keep typing and taps urgent | React `startTransition` / `useDeferredValue`; Vue `v-model.lazy`, debounced watchers |
| 6 | Keyed, memoised rows; page with windows; keep each row light | React `key` + `React.memo`, virtualized lists; Vue `:key` + `v-memo` |
| 7 | Lazy, small, sized images | `loading="lazy"`, `decoding="async"`, thumbnails, `aspect-ratio` |
| 8 | Lean sources | Select only needed fields; paginate |
| 9 | Measure on a phone-speed CPU | Chrome DevTools CPU throttling; Interaction to Next Paint (INP) |

### 1. Read exact page-state keys

Write page-state reads as paths to one key: `{query.maxPrice}`,
`valueArg: "query.sort"`, `arg: "query.state"`. A live component is redrawn
only when a key it reads changes. These forms cannot be narrowed, so the
component redraws on **every** page-state change:

- `query` read whole: `{query}`, `arg: "query"`, `valueArg: "query"`;
- a computed key such as `query.{item.key}`;
- the word `query` anywhere else in the template, including its visible text
  and object keys.

### 2. Keep controls and long lists in separate components

Put filters, search boxes, name fields and other controls in their own
component, and the list they drive in another. Share values with
`ttActionInputs { op: "set", scope: "page", key: "…" }` and read them with
`{query.…}` in the list. Typing in a field the list does not read then leaves
the list alone. A field without `scope` keeps its value in its own component,
which redraws only that component. Keep one long list per component; a second
heavy list in the same component redraws whenever the first one's inputs
change.

### 3. Filter, search, sort and count in the template

Use `where`, `search` and `sort` on `ttEach`, `tt-collection` and `ttCount`
over the result the source has already loaded. A change then needs no request
and no Apply button, and nothing on screen is thrown away:

```json
{ "ttEach": { "arg": "result.items",
  "where": [{ "path": "state", "valueArg": "query.state" }],
  "search": { "valueArg": "query.q", "paths": ["title", "subtitle"] },
  "sort": { "valueArg": "query.sort", "options": {
    "cheap": { "path": "price" }, "new": { "path": "year", "dir": "desc" } } },
  "node": { "tag": "article", "children": ["{item.title}"] } } }
```

Use the same `where` on `ttCount` for "Showing 12 of 64".

### 4. Re-run a source only when the server must answer

Bind a source input to page state only when the server has to do the work:
another page of results, a server-side search, or a different record. List
every view-only input (filters, sort, view) in the source's
`retainOnInputChange`, so the previous authorized result stays on screen while
the next one loads. This works the same on a block or Component source and on
a `tt-collection`'s own `source`. Singular ID inputs such as `taskId` stay excluded, and
identity or access changes still clear protected results.

```json
{ "action": "list-listings", "inputs": { "sort": "{query.sort}", "page": "{query.page}" },
  "retainOnInputChange": ["sort", "page"] }
```

Typing that reaches a source goes through `tt-change` with `debounceMs`, or
`queryKey` for autocomplete, so a request is sent once the visitor pauses, not
on every key. For large sets, page with a `tt-collection` cursor source
instead of loading everything.

A private page with an `activationAction` reads a source twice on opening only
when it has to:

- A source that names one of its `queryResult` keys in its inputs waits for the
  first run, then reads with the key. So does a source whose Action is listed
  in `readAfter`.
- Every other source reads at once. It is read again after the run only when
  the Action may have written something and the page has no `readAfter`.

An activation that ensures today's record writes on the first opening of the day.
In the same browser, later openings that find the same record read once. To read
once on the first opening too, give such a
page a `readAfter` with the Actions of the sources that show the record. See
[Run an Action when a private page opens](builder-browser-actions.md#run-an-action-when-a-private-page-opens).

### 5. Keep typing and taps urgent

`$ui` text inputs, textareas, selects, checkboxes and radios show the change
at once. Every page-state change — from a field, a select, a profile or pager
button, Clear or `tt-change` `queryKey` — is applied in a React transition, so
the redraw it causes never holds up the tap or the next key, and only the
latest value is drawn. Clear, a saved profile or a navigation still write the
field. Do not route a text field through a source without a debounce, and bind
a field's `value` to its own key.

### 6. Keyed, memoised rows; page with windows; keep each row light

`ttEach` rows are keyed by item (`keyField`, default `id`) and memoised: when a
filter, sort or unrelated page-state key changes, an unchanged card is neither
resolved nor rendered again, and React moves its DOM instead of rewriting it.
A row is drawn again only when its item changes or a value it reads from
outside the row changes, so keep rows reading only what they show; `{index}` or
`{n}` in a card ties it to its position.

Page with `max`/`maxArg` and `pageArg`/`offsetArg`, with a `before`/`after`
pager reading `{list.page}`, `{list.totalPages}`, `{list.hasMore}` and so on.
Never copy the card into one `ttMap` branch per page: that multiplies the
template and makes every card depend on the page number. Without a window,
`ttEach` draws the first rows straight away and the rest in short idle steps,
and every row stays on the page for find-in-page and printing. `virtualize`
mounts only nearby rows of one very long continuous list (opt-in: unmounted
rows are out of reach of find-in-page and `#id` links). Show one photo per card
with `tt-carousel` rather than every photo inline. Syntax:
[Builder lists, scrolling and state](builder-lists-and-scrolling.md); see also
*Large pages* in [tier feature limits](tier-feature-limits.md).

### 7. Lazy, small, sized images

Template images load lazily with async decoding by default. Do not set
`loading: "eager"` on repeated images. Use thumbnail-sized files for thumbnail
grids, not the full photo. `tt-carousel` mounts only the slide on show; keep
`preload` at 1 or 0. Give each image a fixed size or `aspect-ratio` so loading
does not move the layout.

### 8. Lean sources

Return only the fields the page draws. A component compares its whole scope
whenever it is drawn again, so a multi-megabyte result costs something on
every change. Page large sets instead of loading them whole.

Browser Action steps that read `GET /api/v1/things` at the same moment share one
request, so a page of many small Components does not send one request per Thing.
Nothing in the page changes for this. Each source still sends its own Action
run, so one source that several Components read is better than one per Component.

### 9. Measure on a phone-speed CPU

In Chrome DevTools set the CPU to a 4–6× slowdown. Type a word into each text
field, change each select, open each select, then scroll to the bottom. Every
interaction should paint within about 100 ms; Interaction to Next Paint under
200 ms counts as good. `npm --prefix remix run test:large-pages:browser`
checks the synthetic large page.

### 10. Prove which Components redraw

The re-render checker mounts a saved page in the real renderer, changes one
page-state key through an ordinary input, and lists every Component that React
rendered again:

```sh
npm --prefix remix run check:builder-rerenders -- --page garden.json --key bed --value north \
  --allow garden-controls,garden-list
npm --prefix remix run check:builder-rerenders -- --page garden.json --lint-only
```

**Input.** `--page` is a Builder export (`thingtime.transfer` JSON): a `things`
list with one `webpage` and its `component` Things. A folder works too: every
`.json` file in it is merged. The checker has no account and no network, so add
the data of source-bound blocks to the file as an extra top-level
`actionResults: { "<source.action>": <result> }`. Remove that key before you
import the file into Builder. `remix/scripts/fixtures/builder-rerenders/` holds
one page that passes and one that fails. The checker needs Playwright
(`npm --prefix MCP install`).

**Output.**

- `UNEXPECTED` lines are Components that rendered but are not in `--allow`.
  Any of them makes the exit code 1. Exit code 2 means the check could not run.
- Renders are React Profiler commits inside what the Component draws. The DOM
  line counts mutation records and the Components they landed in. A Component
  can render without changing the DOM: it still cost time.
- *React work on the whole page* also includes the small wrapper of every
  Component, which runs on each page-state change to compare its keys.
- *Reads "query" whole* gives the Component or block and the path to change to
  an exact `{query.<key>}` (rule 1). It is a warning here and a failure with
  `--lint-only`.
- *Not checked, never drawn* names Components that were hidden, for example in
  a condition. The result says nothing about them.
- `--json` prints the same report as one JSON object.

**When to use `--allow`.** List the Components that must follow the key: the
control that shows its value and the lists it filters. Name them by block ID,
Component ID or `componentKey`. Do not add a Component only to make the check
pass. Native controls (`tt-select`, `tt-collection`, `tt-dialog`, `tt-effect`,
`tt-change`, `tt-mapbox`) and a `$ui` control with `op: "query"` redraw only for
the keys their Component reads. The exception is a `tt-mapbox` with
`onSelectQuery` or `onRouteSelectQuery`: it keeps the page state for the next
press, so the map renders on every change, but its markers stay as drawn.

## Checklist before saving a page

- [ ] Page-state reads are exact `query.<key>` paths; no template reads `query` whole.
- [ ] `check:builder-rerenders` passes for each key a control writes, with only its readers in `--allow`.
- [ ] Controls and each long list live in separate components.
- [ ] Filtering, search, sorting and counts use `where` / `search` / `sort` over the loaded result.
- [ ] Every view-only source input is listed in `retainOnInputChange`; typed input that reaches a source is debounced.
- [ ] List rows are keyed (an `id` or `keyField`) and do not show `{index}`/`{n}` unless needed.
- [ ] Paging uses `maxArg`/`pageArg`/`offsetArg` and a `before`/`after` pager, not a card copied per page.
- [ ] Repeated images are lazy, thumbnail-sized and sized in the layout.
- [ ] Totals and groupings use `ttExpr`/`ttLet` (memoised), not a filtered copy of the list per card.
- [ ] A `tt-effect` with `on: "change"` has narrow `deps` (exact `{query.key}` paths) and a `debounceMs` for typed input.
- [ ] Typing, selects and scrolling stay smooth at 4–6× CPU slowdown at 360 px.
- [ ] Correctness pitfalls checked (`/docs/builder/pitfalls`): every filter select has an
      All/Any first option with value `""` (or a `coalesce` default); each independent form and
      each `ttEach` row with controls is its own `fieldset`; destructive Actions start with a
      `fail` step for a missing id; `persist` sits on filter steps only, never on `pg`/`lim`.

## How the runtime does it

This section is for people changing the framework.

- **Which keys a template reads.** `templateQueryKeys(render)` in
  `app/components/ComponentsLibrary/componentTemplate.ts` collects the
  `query.<key>` paths a template reads. It returns `null` when that cannot be
  shown, which only costs a redraw and is never stale.
- **Redraw only on those keys.** `LiveTemplate` in
  `app/components/Builder/liveComponent.tsx` builds its memo key from the
  template's own `query` keys. An unrelated page-state change leaves the
  resolved tree as it is, and the memoized `HtmlThingRenderer` skips it. The
  scope is neither built nor serialised again for such a change, and the scope
  and `$ui` handler that native controls read from context stay the same
  objects.
- **The `op` of a `$ui` step is not a read.** `uiStepsOf` finds the steps in a
  control's inputs, in a batch and in a `tt-effect`'s `run`; the word `query`
  as their `op` names an operation. Anywhere else the word still counts.
- **Page state travels apart.** `PageActionSurface` provides page state in
  `PageQueryScope`, and the rest of the page's scope in `ComponentDataScope`.
  React marks every reader below a changed provider, also one that a nearer
  provider shields, so a page scope that changed with each key would redraw
  every native control. A block or control that can sit directly on a page
  reads its scope with `useDataScope()`, which puts the two together; reading
  `ComponentDataScope` itself there misses `query`. A control that needs the
  runtime but no page state uses `useStableWebpageRuntime()`; one that needs page
  state only sometimes uses `useRuntimeReading(needsIt)`.
- **Keyed, memoised rows.** The resolver tags each keyed `ttEach` row with its
  item's identity (`templateRows.ts`, a WeakMap so the tree keeps its shape)
  and reuses an unchanged row from the component's `TemplateRowCache` when its
  item and every outside path it reads (`templateReads`) are unchanged.
  `KeyedRow` in `HtmlThingRenderer.tsx` uses the identity as the React key and
  skips a row whose node is the same object; `ProgressiveRows` keys deferred
  rows the same way (`keyOf`). Windows and `virtualize` are in
  `listWindow.ts` and `VirtualRows.tsx`. A row that draws child templates
  (`ttUse`) is reused only when the reads of every template it can draw are
  unchanged too (`rowReads` in `componentTemplate.ts`).
- **Rows keep their identity through props.** A list passed into a child
  template (`props: { rows: { ttArg: 'result.rows' } }`, a slot `bind`) is a
  bounded copy of the source; with unlimited tier budgets each source object
  maps to one frozen copy (`resolveScopeValue`), so the rows a template walks
  are the same objects on every draw and the row memo still applies. Only the
  page-context reads of the templates a row draws count as its reads; a
  template's `props.rows` is not one. A refetched source keeps every
  unchanged part of the previous result (`shareUnchanged` in
  `templateRows.ts`, as React Query's `replaceEqualDeep`), so after a save
  only the changed row draws again. Measure it with
  `benchmark:builder-lists --mode props` (the `row details` interaction).
- **Derived values are memoised.** `ttExpr` and `ttLet` results are cached
  per template node on the scope values they read (`templateExpressions.ts`),
  so a `groupBy` or `sum` over a long list runs again only when that list
  changes. Prefer `where`/`search`/`sort` for filtering: they keep rows keyed.
- **Map markers are kept like rows.** `MapMarker` in `ComponentMapbox.tsx` gives
  each marker one scope object, which stays the same until its point, the scope
  around the map or the zoom it reads changes. The scope also holds the marker's
  own memo (`MARKER_MEMO`): the expression results of its template nodes, which
  all markers share, and its last drawing with the values it read (`rowReads`).
  Both go when the point goes. A marker that is worked out again and gives the
  same tree (`sameDrawing`) is not rendered again. `map.zoom` and
  `map.markerScale` reach markers only when `markerReadsMap` finds that the
  marker may read them, at most once per frame and as a transition; the pins
  themselves scale at once. Marker blocks on a page follow the page-state keys
  their blocks name, all markers together, and every change of the state in the
  scope around the map. Slot content from outside the marker, a template too big
  to scan and `query` read whole all fall back to a redraw on every change. A
  map built from page blocks redraws all its markers for a key they read, so put
  a map with many markers in a Component. A finite tier budget keeps no marker. Measure it with
  `MARKER_REDRAWS_TABLE=1 npm run test:map-marker-redraws:browser`.
- **Typing and taps stay urgent.** `fieldProps` in
  `app/components/Kinds/HtmlThingRenderer.tsx` renders `$ui` text inputs,
  textareas, selects, checkboxes and radios through `HtmlBoundField`, which is
  uncontrolled while the visitor types or picks. Page-state changes from
  buttons and `tt-change` also run in `React.startTransition`
  (`localUiEffects.ts` `isPageInput`). `LiveTemplate` and `PageActionSurface` apply the field's change inside
  `React.startTransition` together with the field's `deferredUiFieldAck`.
  Once the redraw carrying the field's latest change lands, the bound value is
  the truth again, so Clear and saved profiles write it back, including when
  they arrive before that redraw. Until then, only a value the field never sent
  can replace what was typed.
- **Long lists.** `ProgressiveRows` (`app/components/Kinds/ProgressiveRows.tsx`)
  draws rows through one page-wide idle queue. A step aims for 120 ms: React
  yields inside it, so it is not a freeze, and smaller steps are slower,
  because each one repaints the page and waits up to 200 ms for idle while
  anything is animating. `DeferredRows` in
  `HtmlThingRenderer.tsx` memoizes its `render` callback. A new callback
  redraws every row, which is why an unchanged resolved tree must stay
  memoized.
- **Images.** The template resolver in `componentTemplate.ts` defaults
  template images to `loading="lazy"` and `decoding="async"` unless the
  author sets `loading`.
- **Sources.** `retainOnInputChange` keeps the prior result for listed
  non-ID inputs (`useThingSource` in `liveComponent.tsx`, and
  `useCollectionSource` for a collection's own `source`). A map source that
  reads all its pages again keeps its complete result until the new read ends
  (`mapboxResultWhileReading`); only a first read shows pages as they come.
- **Activation.** `activationWait.ts` decides which sources wait
  (`awaitedInputs`, from the saved inputs) and whether everything is read again
  after the run (`activationMayHaveWritten`, from the run's trace). The page
  runtime holds the wait until `settleActivation`; `WebpageActivation.tsx` calls
  it in the same update as the new keys, so a waiting source reads once. While
  it waits, a source paints its cached result for the same page, block and other
  inputs. Once the key is known, only a result for that key is shown.

Rules for framework code:

- A looping animation changes `transform` or `opacity` only. Anything else,
  such as `background-position`, repaints the page every frame, and on a slow
  device leaves no idle time for the rows of a long list.
- A shared-state change must not redraw components that do not read it. Track
  dependencies, as Vue and React selectors do; do not key memoization on the
  whole shared state.
- Keep urgent event handlers tiny. Show the input, then schedule the expensive
  redraw in a transition. Never make an input wait for a page-wide redraw.
- Keep callbacks and objects passed to memoized children stable.
- Re-measure with `test:large-pages:browser`, `test:builder-lists:browser`,
  `benchmark:builder-lists` and a CPU-throttled run when changing these paths,
  and keep the browser regressions for type-then-Clear and kept-card DOM.

## Measured

Synthetic page: 64 listings, 1,274 photos, 13 page-state selects and a
profile-name text field. Chrome at 390 px with a 4× CPU slowdown. Times per
keystroke include about 43 ms of harness overhead, measured on an unbound
field.

| | Before | After |
| --- | --- | --- |
| Per keystroke, controls and list in separate components | 208 ms | 58 ms |
| Per keystroke, everything in one component | 176 ms | 86 ms |
| Longest single input event while typing | 248 ms | 32 ms |
| Sort change until the list is fully re-sorted | ~530 ms | ~530 ms (unchanged) |

The sort change still redraws the list once, because the list reads that key.
Rules 3 and 4 keep that redraw from also refetching, blanking and reloading
every photo.

### Keyed lists, windows and transitions (12 December 2026)

Synthetic page shaped like a large listings page (no private content): 69
cards, 12–28 photos each (about 1,370), 15 page-state filter selects, a sort
select, a search field, three saved profiles, 12 cards per page and a Show all
button. Chrome at 360 × 780 with a 4× CPU slowdown, median of 3 runs,
`npm run benchmark:builder-lists`. Each cell is *next paint after the input /
longest animation frame / total blocking time*, in ms. Next paint is the
interaction-to-next-paint figure a phone user feels.

| Interaction | Before (main) | After, template unchanged (`ttMap` page branches) | After, `maxArg` + `pageArg` pager | After, `virtualize` |
| --- | --- | --- | --- | --- |
| Profile tap | 200 / 108 / 97 | 15 / 63 / 22 | 32 / 70 / 20 | 18 / 88 / 38 |
| Filter dropdown change | 284 / 239 / 189 | 21 / 79 / 29 | 23 / 88 / 38 | 22 / 81 / 31 |
| Sort change | 197 / 99 / 91 | 24 / 80 / 32 | 36 / 83 / 33 | 22 / 68 / 18 |
| Next page | 291 / 209 / 159 | 30 / 164 / 118 | 24 / 150 / 111 | 15 / 150 / 100 |
| Show all (69 cards) | 533 / 502 / 452 | 27 / 220 / 170 | 17 / 58 / 8 | 17 / 0 / 0 |
| Typing in search | 32 / 0 / 0 | 22 / 0 / 0 | 23 / 0 / 0 | 20 / 0 / 0 |

- Every control now paints its own new state on the next frame, because
  page-state changes run as React transitions and bound selects are
  uncontrolled. The list follows 60–130 ms later, without a long frame on the
  way. Before, the select itself waited 200–530 ms for the whole page.
- Show all with a `maxArg` window draws the first rows in about 40 ms and the
  rest in idle steps with no frame over 60 ms; the old per-page `ttMap`
  template still draws all 69 cards in one 220 ms frame.
- Next page still costs one frame of 150–160 ms: twelve new cards with their
  photos really are new DOM. Kept cards are never rebuilt (the browser test
  asserts zero mutations inside them).

React-parity primitives (13 December 2026): `main` against the branch adding
child templates, expressions, effects and remembered state, `maxArg` +
`pageArg` window mode, 4× CPU at 360 px, median of 5 runs, two rounds each.
The page itself uses none of the new syntax, so this measures the cost they
add to every page.

| Interaction | `main` | With the new primitives |
| --- | --- | --- |
| Profile tap | 18 / 83–87 / 33–37 | 18–20 / 87–88 / 37–38 |
| Filter dropdown change | 14–15 / 82 / 32 | 14–15 / 78–82 / 28–32 |
| Sort change | 15–16 / 85–88 / 35–38 | 14–15 / 83–87 / 33–37 |
| Next page | 22 / 102 / 52–55 | 18–21 / 101–104 / 51–54 |
| Show all (69 cards) | 12–13 / 0 / 0 | 13 / 0 / 0 |
| Typing in search | 15–16 / 0 / 0 | 15–17 / 0 / 0 |

No measurable difference: the new resolver branches cost nothing when a
template does not use them (`rowReads` and `drawsTemplates` are cached per
template node and run once per list, not per row).

## Tests

```sh
cd remix
node --import tsx --test app/components/ComponentsLibrary/componentTemplate.test.ts \
  app/components/Kinds/HtmlThingRenderer.test.ts app/components/Builder/liveFilters.test.tsx
npm run test:webpages
npm run test:large-pages:browser   # real browser: live filters, type-then-Clear, 600-card typing
npm run test:map-marker-redraws:browser   # how often map markers draw, and 300 random changes against draws with nothing remembered
node scripts/webpage-activation.browser.mjs <private folder>   # what a page with an activation reads, and when
npm run test:builder-rerenders:browser   # the re-render checker on a page that passes, one that fails, and one of each native control
```

The manual checklist is *Fast Builder pages* in [TESTING.md](../TESTING.md).
