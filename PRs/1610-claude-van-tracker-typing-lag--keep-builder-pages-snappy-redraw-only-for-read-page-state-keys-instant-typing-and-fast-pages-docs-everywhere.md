# PR 1610: Keep Builder pages snappy: redraw only for read page-state keys, instant typing, and fast-pages docs everywhere

A private saved-search Builder page (64 listings, about 1,300 photos, 13
filter selects and a profile-name field) lagged badly on an iPhone. Each typed
letter appeared 2–2.5 s after the key (the first took about 6 s), selects were
slow to open, and a sort change blanked the list. The owner then asked for the
pattern to be documented at every touch point as a foundational rule: Builder
pages must be extremely snappy, built with React and Vue best practice.

## Diagnosis

The page itself was not available in this session, so the diagnosis comes
from a screen recording, the runtime source and a synthetic stand-in.

1. Every `$ui` page-state change made every `LiveTemplate` on the page
   re-resolve, because its memo key was `JSON.stringify` of the whole scope,
   including all of `query`. Every `DeferredRows` callback changed, so every
   list row and nested photo row re-rendered. This ran synchronously inside
   the input event.
2. `$ui` fields were controlled (`value` + no-op `onChange`), so a typed
   letter painted only after that redraw. Keystrokes queued behind each other.
3. In the recording, the sort change showed `Showing:  of vans` before
   redrawing. That means the sort fed a source input without
   `retainOnInputChange`, so the result was dropped, refetched and every card
   and photo redrawn. This is an authoring choice, now covered by the docs.

## What changed

| Area | Before | Now |
| --- | --- | --- |
| Component redraws | Any page-state change redrew every component that read page state | `templateQueryKeys()` finds the `query.<key>` paths a template reads. `LiveTemplate` memoizes on those keys only; `null` (can't tell) keeps the old behaviour |
| `$ui` text inputs and textareas | Controlled; the letter waited for the redraw | `HtmlBoundField` is uncontrolled. The change applies in `React.startTransition` with the field's own acknowledgement, and the bound value is written back once the redraw carrying the latest change lands |
| Selects and checkboxes | Controlled, synchronous | Unchanged |
| Docs and agent guidance | Live filters were described, with no performance guidance | New [`docs/builder-performance.md`](../docs/builder-performance.md). The fast-pages section reaches `/docs/builder`, Lopu, MCP, the API docs, `AI_ALL.md`, `FUNDAMENTALS.md`, `DECISIONS.md`, `TESTING.md` and the feature maps |

No API contract changed, so no feature versions were bumped. The API docs
change only adds notes.

## Measured

Synthetic page: 64 listings, 1,274 photos, Chrome at 390 px with a 4× CPU
slowdown. Per-key times include about 43 ms of harness overhead.

| | Before | After |
| --- | --- | --- |
| Per keystroke, separate components | 208 ms | 58 ms |
| Per keystroke, one component | 176 ms | 86 ms |
| Longest input event while typing | 248 ms | 32 ms |
| Sort change until fully re-sorted | ~530 ms | ~530 ms |

## Decisions

- **Selects stay synchronous.** Putting a select's change in a transition kept
  the page responsive, but the list took about 50% longer to finish
  re-sorting (≈500 → ≈740 ms). One change per tap favours finishing fast.
- **Write-back rule.** An effect-only rule ("write back when the bound value
  changes and isn't an echo") missed Clear pressed before the typed redraw
  landed, because the bound value went `''` → `''`. The field instead tracks
  its own last change. Once that change has landed, the bound value is the
  truth; before then, only a value the field never sent replaces typed text.
  The browser test drives that exact race, and it fails against the naive rule.
- **Conservative key detection.** The word `query` anywhere in a template
  (text included) disables narrowing. A false positive costs a redraw; a
  false negative would draw stale data.
- **The private page stays private.** The synthetic benchmark fixture used
  during the investigation is not committed. The owner's page still needs its
  sort/filter source inputs in `retainOnInputChange`, or template sorting.
  That is a saved-Thing change.

## Verification

- `npm run test:webpages`: 250 pass, 0 fail.
- `componentTemplate`, `progressiveDrawing`, `HtmlThingRenderer` and
  `ProgressiveRows` unit tests pass.
- `npm run test:api-capabilities`: 225 pass.
- `test:lopu` unit files: 199 pass. The module-mock files need
  `MONGODB_CONNECTION_STRING`, so 40 couldn't run in the container.
- `test:large-pages:browser` passes, including the new type-then-Clear check.
- `typecheck:ratchet` reports 0 errors. Full Remix lint: 0 errors.

## Follow-ups

- A select/filter change that a list reads still redraws that list once,
  synchronously. Row-level memoization, which skips rows whose inputs didn't
  change, would cut that further.
- Apply `retainOnInputChange` (or template sorting) to the owner's page and
  re-measure it on the phone.
