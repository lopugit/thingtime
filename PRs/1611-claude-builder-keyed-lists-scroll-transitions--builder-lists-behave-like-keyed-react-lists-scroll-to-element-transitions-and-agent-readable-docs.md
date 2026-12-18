# PR #1611 — Builder lists behave like keyed React lists; scroll-to-element, transitions and agent-readable docs

- PR: https://github.com/lopugit/thingtime/pull/1611
- Branch: `claude/builder-keyed-lists-scroll-transitions` (base `main` a2512fd4)
- Date: 12 December 2026
- Guides: [lists, scrolling and state](../docs/builder-lists-and-scrolling.md),
  [React parity audit and roadmap](../docs/builder-react-parity.md),
  [fast pages](../docs/builder-performance.md#measured)

## Why

A large public listings page (`/p/vantracker-page`: 69 cards, ~1,367 photos,
15 filter selects, saved profiles) lagged on a phone. Its template paged by
copying the card into one `ttMap` branch per page, every list redraw rebuilt
every card, and a select change waited for the whole page before it showed its
new value. Builder also had no way to scroll to an element, no per-card state
and no docs an agent could read without running JavaScript.

## What changed

### Lists

- `listWindow.ts`: the window maths for `ttEach` (`offset`, `offsetArg`,
  `maxArg`, `pageArg`, `before`, `after`) and the `{list.*}` values.
  Non-paged lists keep the exact old `max` behaviour.
- `templateRows.ts`: row keys are WeakMap tags (stored markup cannot forge
  them and the resolved tree keeps its shape); `templateReads` finds what a row
  template reads; `TemplateRowCache` reuses a row while its item is the same
  object and its reads are `Object.is`-equal.
- `componentTemplate.ts`: `ttEach` resolves through the window, keys rows,
  reuses cached rows, adds `before`/`after`, `itemKey`, `itemState` and the
  list scope. A keyed list that must draw in steps keeps every row in one
  keyed `DeferredList` (rows already resolved travel as `ready`), so a filter
  that moves a card across the first-screen boundary does not rebuild it.
- Renderers: `KeyedRow` (memo by node identity), `ProgressiveRows keyOf` and
  `initial`, `VirtualRows` (IntersectionObserver windowing with measured
  placeholders, prints everything).
- `ComponentCollection.tsx` (expanded Builder collections) uses the same
  window, keys and per-item state.

### Scrolling, state and transitions

- `reveal.ts`, `HtmlThingRenderer.followHashLink`, `RevealElement`,
  `webpageRuntime` hash on load.
- `localUiEffects.ts`: `$ui` `scroll`, `focus`, `batch` (≤ 32 steps, no
  nesting); `toast` goes through Lopu.
- `localUiAction.ts`: `item:` scoping into the reserved `itemStates` scope
  (refuses prototype keys).
- `liveComponent.tsx`, `PageActionSurface.tsx`, `ComponentChange.tsx`: every
  page-state change inside `React.startTransition`; query `merge`/`replace`.
- `HtmlBoundField`: bound selects, checkboxes and radios are uncontrolled.
- `BlockErrorBoundary`: one failing block shows an inline retry.
- `registry.ts`: component blocks may carry `id` and `data-tt-reveal*`.

### Docs for people and agents

- `agentDocs.ts` + `server/routes/[...].ts` + `patch-vercel-output.mjs`:
  `/llms.txt`, `/llms-full.txt`, `/docs/builder.md`,
  `/docs/builder/<section>.md`, `/docs/template-schema.json`; readable HTML
  injected into `/docs/builder` pages for non-JS clients.
- `builderGuide.ts` sections `fast-lists`, `scrolling`,
  `state-and-transitions`; `templateSchema.ts`; API notes; Lopu/MCP hints;
  `AI_ALL.md`, `FUNDAMENTALS.md` §8, `TESTING.md`, `DECISIONS.md`, feature maps.
- Capability bumps: `api.things` 1.73.0, `api.things-update` 1.33.0,
  `api.webpages-resolve` 1.22.0; `LIST_WINDOW_REQUIREMENTS` negotiated before a
  template using the new keys is saved.

## Debugging rounds

1. Empty `maxArg` (a profile clearing the limit) was read as "all" → empty now
   means "not set" and falls back to `max`.
2. The benchmark first used `longtask`, which misses rendering, then filtered
   out the frame that dispatched the input. It now uses Long Animation Frames
   with overlap attribution and a per-interaction content check.
3. `itemKeyOf` read an inherited `id` → own properties only.
4. Browser test: the pager status was checked before the last two progressive
   rows landed; the test now waits for the full page, and checks the card order
   synchronously instead of the count.
6. The PR preview build failed in `verify:vercel-output`: the verifier took
   the new agent-docs route for the generic Nitro fallback and refused it for
   sitting ahead of the SPA shell. The verifier now names the agent-docs route,
   requires it ahead of static files and every shell, and
   `scripts/vercel-config.test.mjs` checks the route and what its pattern
   matches. A local `npm run build` (patch + verify) passes and the built
   handler serves every agent doc. Web CI does not run that verifier, so a new
   `patch-vercel-output.mjs` route also needs `npm --prefix remix run build`.
5. Kept cards lost their DOM when a filter moved them between the rows drawn at
   once and the progressive rest (two different React parents). Fixed with the
   single keyed container above, plus a unit test and a `TESTING.md` line.
7. Hand-over review (continued from another account's chat): the readable
   docs HTML went into the shell through a `String.replace` replacement
   string, so an escaped `$'` (`$&#39;`) or `"$"` (`$&quot;`) in a future guide
   section would have pasted the matched `<div id="root"></div>` into the
   text. No current page was affected; the replacement is now a function and
   `app/docs/agentDocs.test.ts` (in `test:seo`) covers the paths, escaping and
   literal `$` patterns.
8. Checking the deployed preview: `/docs/builder/<unknown>.md` answered 200
   with the raw source `index.html` (`/app/entry.client.tsx`), a blank page.
   The shell handler returned a 404 `Response`, which h3 treats as unhandled
   from a middleware and passes on to Nitro's raw template. It now sets the
   status on the event and returns a plain body, which h3 keeps as a 404.
   `scripts/smoke-built-agent-docs.mjs` (`test:agent-docs:built`) checks the
   compiled function: the five documents, the 404 for GET and HEAD, 405 for
   POST, and readable `/docs/builder` HTML for a non-browser client (Vercel
   sends browsers the static shell, so Chrome never sees that block).

## Measured

Synthetic 69-card page, 360 × 780, 4× CPU, median of 3 — next paint / longest
frame / TBT in ms. Table in
[builder-performance.md](../docs/builder-performance.md#measured).

| Interaction | Before | After (template unchanged) | After (`maxArg` + `pageArg`) | After (`virtualize`) |
| --- | --- | --- | --- | --- |
| Profile tap | 200 / 108 / 97 | 15 / 63 / 22 | 32 / 70 / 20 | 18 / 88 / 38 |
| Dropdown | 284 / 239 / 189 | 21 / 79 / 29 | 23 / 88 / 38 | 22 / 81 / 31 |
| Sort | 197 / 99 / 91 | 24 / 80 / 32 | 36 / 83 / 33 | 22 / 68 / 18 |
| Next page | 291 / 209 / 159 | 30 / 164 / 118 | 24 / 150 / 111 | 15 / 150 / 100 |
| Show all | 533 / 502 / 452 | 27 / 220 / 170 | 17 / 58 / 8 | 17 / 0 / 0 |
| Typing | 32 / 0 / 0 | 22 / 0 / 0 | 23 / 0 / 0 | 20 / 0 / 0 |

## Tests

- Unit: `listWindow.test.ts`, `localUiEffects.test.ts`,
  `componentBlockProps.test.ts`, `progressiveDrawing.test.ts` (keyed
  container), `test:components`, `test:schemas`, `test:webpages`,
  renderer/actions tests, capability tests.
- Browser: `test:builder-lists:browser`, `test:large-pages:browser`.
- `typecheck`, `typecheck:ratchet`, full lint (0 errors).
- `test:lopu` needs `MONGODB_CONNECTION_STRING`; it fails identically on
  untouched `main` in this environment.

## Decisions

- Empty `maxArg` = not set; `'all'`, `false`, 0 or below = show all.
- An offset past the end shows the last page, never an empty one.
- `virtualize` is opt-in; it suits one long continuous list, not a pager.
- `before`/`after` are not expanded into separate editable blocks yet; the
  expander refuses them with a message telling the author to put the pager in
  its own block.
- Unknown component-block props are ignored (not an error), so older pages keep
  saving.
- Agent docs are served by the server shell handler, not static files, so they
  always match the deployed guide.

## Remaining acceptance

- The live page's saved Things are not changed by this PR (they are private
  user Builder Things). It benefits from keyed rows and transitions as is;
  replacing its 16 `ttMap` page branches with `maxArg` + `pageArg` and an
  `after` pager is a separate saved-Thing edit.
- After deploy: curl every agent doc URL logged out and run the live
  360 px / 4× CPU probe on `/p/vantracker-page`.
