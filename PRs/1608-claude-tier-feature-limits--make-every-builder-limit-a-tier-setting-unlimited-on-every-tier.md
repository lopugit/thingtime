# PR 1608: Make every Builder limit a tier setting, unlimited on every tier

Every limit on components, pages, Actions and the Builder API is now a subscription-tier setting, and every tier is unlimited for all 92 of them. Long pages stay fast, filters update a list at once, and images can preload their neighbours.

**This lifts production limits, so it is left for the owner to merge.**

> **Follow-up:** [#1609](https://github.com/lopugit/thingtime/pull/1609) includes this PR. It makes export and import, drafts, version history links and formats unlimited too (99 settings), and far rows no longer give their DOM back: every row mounts through a queue, so find-in-page works. See [its note](1609-claude-optimistic-turing-4uckse--make-exports-drafts-version-history-and-formats-unlimited-and-keep-every-list-row-on-the-page.md).

## What changed

- **One config:** `remix/app/api/utils/subscriptions/featureLimits.ts`. `null` is unlimited and skips the check. Admin → Tiers and an account's subscription gain **Feature limits**, so a value can change without a deploy.
- **Large lists:** a component draws a first slice, then rows as they come within two screens. Far rows give their DOM back. Nothing is dropped.
- **Live filters:** `$ui` controls with `scope: "page"` share state between components. `ttEach`, `tt-collection` and `ttCount` accept `where`, `search` and `sort`.
- **Images:** repeated images load lazily. New `tt-carousel` (mounts the photo on show and its neighbours) and a `preload` option on `img`.
- **Found on the way:** components were silently cut after 600 drawn elements, and visitors could not open uploaded photos past the first 1,600 template nodes.

Every old limit, where it lived, the new settings and how to change them: [`docs/tier-feature-limits.md`](https://github.com/lopugit/thingtime/blob/claude/tier-feature-limits/docs/tier-feature-limits.md).

## Benchmark

The 58-card, 1,309-photo test page. Chrome, 360 × 780, CPU slowed 4×, median of 3.

| | Before (live) | New client, page as saved | One list, live filters* |
|---|---|---|---|
| First card | 7.0 s | 6.5 s | 4.6 s |
| Elements at load | 7,752 | 7,767 | 1,791 |
| Main thread blocked | 2.7 s | 2.7 s | 1.6 s |
| Photos at load | 96 (11.9 MB) | 109 (15.4 MB) | 1 (0.1 MB) |
| Action runs at load | 21 | 21 | 2 |
| Filter change | 2 taps, 2.6 s, 20 requests | 2 taps, 2.6 s, 20 requests | 1 tap, 0.1 s, none |
| Slow frames when scrolling (p95) | 601 ms | 616 ms | 209 ms |

\* Built in memory from the page's own data; the saved page was not changed. Its one list request was timed as a normal small run, so a real 58-card run will take somewhat longer.

## Check before merging

- Signed-out page loads, shared Action runs and media reads no longer have a per-address limit. Free accounts can save Things without a rate limit.
- An `each` step without `max` now runs every item instead of the first 20.
- Runaway guards remain. They measure time and memory, never size.
- Kept: storage and other paid quotas, sign-in, messaging and posting limits, id formats, and the export archive format.

## Tests

- Typecheck and lint: no errors. Unit tests for the touched areas pass. `files.test.ts` (pins an older `api.files` version) already failed on `main`; `browseStorageProjection.test.ts` and `usersStorageLegacy.test.ts` did not load under this test command and were not checked on `main`.
- New: every tier unlimited, unlimited skips enforcement, finite values enforced, live filters, nested lists, hostile templates.
- `npm run test:large-pages:browser` passes in Chrome at 360px.
- Client bundles and the Vercel server build succeed.
- Not run: API integration tests (no MongoDB here) and the Graphify refresh (tool not installed).

