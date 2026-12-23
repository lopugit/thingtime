# PR 1777: choose what is included, and granted reads on page load (run grants M2)

## Summary

Milestone 2 of [the run-grants plan](../PLAN/run-grants-and-item-sharing.md): the owner chooses what is included when sharing a parent Thing, and a shared page can load rows through a granted read that returns only the fields the owner approved.

1. **Granted reads on page load.** A server-runtime Action whose approved scope holds only `read` rules may run delegated when a shared page opens. The owner opts each Action in with a separate tick ("May load when the page opens", off by default). The visitor agrees once per app ("@owner will see that you opened this") and can withdraw; until then loads stay click-only and no identity is recorded. Signed-out visitors get 401 and today's shared-page behaviour is unchanged. The page learns which of its Actions this visitor may run, for display only.
2. **Choose what is included.** `GET`/`POST /api/v1/things/share-items` (owner session only) lists stored dependencies, folder children and scope rules. The share dialog gains one collapsed row, "Choose what is included", with tick boxes read from the permissions table. Parts a shared page already exposes are shown as included and locked; where that cannot be resolved cheaply the row says "May be included by a page here", never "private". Apply is all-or-nothing with expected revisions.
3. **Request receipts.** An optional `requestId` on delegated runs means a retry cannot create twice.
4. **Keep access after the owner's own edits.** A per-Action switch, off by default, keeps run access when the owner's own edit still fits the approved scope. Edits by anyone else, and restores, still pause runs.

New routes: `/api/v1/things/share-items` (`api.things-share-items` 1.0.0), `/api/v1/things/app-consent` (`api.things-app-consent` 1.0.0). Bumped: `api.actions-run` 1.50.0, `api.actions-run-scope` 1.1.0, `api.webpages-resolve` 1.33.0, `api.groups` 1.3.0. Wording "Groups and roles" in the picker.

## Not in this PR

- Rows owned by anyone other than the Action's owner (including the owner's Characters) stay refused, exactly as in milestone 1.
- Tokens and apps (M3), child Actions, loops and delete (M4), private app data folder (M5, stacked on this branch), viewer-result fence (M6).

## Access for existing Things

Unchanged. No migration, no default rows, no new index, no change to what audiences mean.

## Verification

- Replica-set integration `run-grants.integration.mts`: 18 blocks pass.
- `test:pat-scopes` 16, `test:api-capabilities` 240, `test:acl` 6, `test:acl:relational` 63 + 62, `test:actions` 204, `test:webpages` 314, `test:theme` 44. No failures.
- `typecheck` clean, `typecheck:ratchet` 0, `lint:files` 0 errors.
- Browser, isolated local stack, two synthetic accounts and one role, desktop and 390 px, light and dark: member is asked, agrees, sees only approved fields, reloads, withdraws; owner sets run-access ticks, included parts and folder list.

## Security review

An independent review found no critical or high issue and no path for a visitor to read a field, row or count outside the approved scope. Eight smaller findings were fixed with regression tests (`3ab3e52eda`, `deab4a5a3b`): withdrawal now also clears consent stored under the page and its other roots; folder rows report parts a page already exposes; the Read tick reflects real access including public audiences and exclusions; receipts keep a small result, are pruned by age and count and go with their Action; an unknown-result 409 keeps its request id; partial saves report "N of M saved"; the local consent choice is keyed by account; rule counts use the same filter as delegated searches.

## Limits and not verified

- The folder check for "included by a page here" covers pages in the same app, up to 40 Things or 3 seconds, then falls back to "May be included".
- A save too large for one transaction returns 413; the screen then sends 20 at a time, which is not all-or-nothing across parts.
- The keep-access switch, partial-save message and account switch are covered by tests, not clicked in the browser.
- No Vercel preview was checked before opening this PR.

