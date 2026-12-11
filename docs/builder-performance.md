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
| 5 | Keep typing urgent | React `startTransition` / `useDeferredValue`; Vue `v-model.lazy`, debounced watchers |
| 6 | Long lists draw progressively; keep each row light | Progressive or virtualized lists and cheap row components in React and Vue |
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
the next one loads. Singular ID inputs such as `taskId` stay excluded, and
identity or access changes still clear protected results.

```json
{ "action": "list-listings", "inputs": { "sort": "{query.sort}", "page": "{query.page}" },
  "retainOnInputChange": ["sort", "page"] }
```

Typing that reaches a source goes through `tt-change` with `debounceMs`, or
`queryKey` for autocomplete, so a request is sent once the visitor pauses, not
on every key. For large sets, page with a `tt-collection` cursor source
instead of loading everything.

### 5. Keep typing urgent

`$ui` text inputs and textareas show each keystroke at once. The page-state
change behind them is applied in a React transition, so the redraw it causes
gives way to the next key and only the latest value is drawn. Clear, a saved
profile or a navigation still write the field. Selects and checkboxes apply
straight away; with rules 1–4 their redraw is small. Do not route a text field
through a source without a debounce, and bind a field's `value` to its own key.

### 6. Long lists draw progressively; keep each row light

Leave `max` out. `ttEach` draws the first rows straight away and the rest in
short idle steps, and every row stays on the page for find-in-page and
printing. Every row is drawn again when the list's inputs change, so the cost
of one row is multiplied by the number of rows. Show one photo per card with
`tt-carousel` rather than every photo inline: a grid of every photo in every
card multiplies the row's cost by its photo count. See *Large pages* in
[tier feature limits](tier-feature-limits.md).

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

### 9. Measure on a phone-speed CPU

In Chrome DevTools set the CPU to a 4–6× slowdown. Type a word into each text
field, change each select, open each select, then scroll to the bottom. Every
interaction should paint within about 100 ms; Interaction to Next Paint under
200 ms counts as good. `npm --prefix remix run test:large-pages:browser`
checks the synthetic large page.

## Checklist before saving a page

- [ ] Page-state reads are exact `query.<key>` paths; no template reads `query` whole.
- [ ] Controls and each long list live in separate components.
- [ ] Filtering, search, sorting and counts use `where` / `search` / `sort` over the loaded result.
- [ ] Every view-only source input is listed in `retainOnInputChange`; typed input that reaches a source is debounced.
- [ ] Repeated images are lazy, thumbnail-sized and sized in the layout.
- [ ] Typing, selects and scrolling stay smooth at 4–6× CPU slowdown at 360 px.

## How the runtime does it

This section is for people changing the framework.

- **Which keys a template reads.** `templateQueryKeys(render)` in
  `app/components/ComponentsLibrary/componentTemplate.ts` collects the
  `query.<key>` paths a template reads. It returns `null` when that cannot be
  shown, which only costs a redraw and is never stale.
- **Redraw only on those keys.** `LiveTemplate` in
  `app/components/Builder/liveComponent.tsx` builds its memo key from the
  template's own `query` keys. An unrelated page-state change leaves the
  resolved tree as it is, and the memoized `HtmlThingRenderer` skips it.
- **Typing stays urgent.** `fieldProps` in
  `app/components/Kinds/HtmlThingRenderer.tsx` renders `$ui` text inputs and
  textareas through `HtmlBoundField`, which is uncontrolled while the visitor
  types. `LiveTemplate` and `PageActionSurface` apply the field's change inside
  `React.startTransition` together with the field's `deferredUiFieldAck`.
  Once the redraw carrying the field's latest change lands, the bound value is
  the truth again, so Clear and saved profiles write it back, including when
  they arrive before that redraw. Until then, only a value the field never sent
  can replace what was typed.
- **Long lists.** `ProgressiveRows` (`app/components/Kinds/ProgressiveRows.tsx`)
  draws rows through one page-wide idle queue. `DeferredRows` in
  `HtmlThingRenderer.tsx` memoizes its `render` callback. A new callback
  redraws every row, which is why an unchanged resolved tree must stay
  memoized.
- **Images.** The template resolver in `componentTemplate.ts` defaults
  template images to `loading="lazy"` and `decoding="async"` unless the
  author sets `loading`.
- **Sources.** `retainOnInputChange` keeps the prior result for listed
  non-ID inputs (`useThingSource` in `liveComponent.tsx`).

Rules for framework code:

- A shared-state change must not redraw components that do not read it. Track
  dependencies, as Vue and React selectors do; do not key memoization on the
  whole shared state.
- Keep urgent event handlers tiny. Show the input, then schedule the expensive
  redraw in a transition. Never make an input wait for a page-wide redraw.
- Keep callbacks and objects passed to memoized children stable.
- Re-measure with `test:large-pages:browser` and a CPU-throttled run when
  changing these paths, and keep the browser regression for type-then-Clear.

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

## Tests

```sh
cd remix
node --import tsx --test app/components/ComponentsLibrary/componentTemplate.test.ts \
  app/components/Kinds/HtmlThingRenderer.test.ts app/components/Builder/liveFilters.test.tsx
npm run test:webpages
npm run test:large-pages:browser   # real browser: live filters, type-then-Clear, 600-card typing
```

The manual checklist is *Fast Builder pages* in [TESTING.md](../TESTING.md).
