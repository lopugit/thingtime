# Private app data folder

- Date: 2026-12-24
- Branch: `claude/app-data-folder-m5`, into `main`
- Plan: `PLAN/run-grants-and-item-sharing.md`, M5

## What it adds

An app can now save data for each person who uses it, in a private folder that belongs to that person.

- A server Action with `appData: true` works only in one folder: the runner's own folder for that app. It can create, search, read and update plain data Things there. A request, child, loop, delete or Vault step cannot be saved on such an Action.
- The first press on another person's page asks once per app. Storage is charged to the person who runs it, and they can stop at any time. Stopping keeps the folder.
- `$app.dataFolderId` gives an Action you own the same folder, so a copied app starts with an empty one.
- The folder can be exported, and definitions the person cannot read are left out and reported.

## Security model

- The program belongs to the author and the data belongs to the visitor. The server finds the app from the open page and the folder from the app and the account. An id in the request is never used.
- The page learns nothing about the outcome. A run from another person's page always answers `accepted`, on success and on failure. The outcome is in the visitor's own run history and in Thingtime's own message.
- What such an Action writes gets a server-side mark, `appWritten`. The mark stays through move, edit, copy, fork, export and import, backup, recovery and linked deployments. Thingtime's own views draw a marked Thing as plain text, and Thingtime never reads it as a setting, a membership, a credential entry or a run grant.
- Only the owner can clear the mark (`op: 'trust'` in the bulk endpoint), from their own same-origin session, after the Thing left the folder. The Action runtime refuses to send that request.
- Nothing is written to a folder or a Thing that is shared with anybody.

## Known limits

- The folder is private, but the page is the author's program. What a visitor types on it can be sent to the author, for example inside an image address. The agreement says this before the first save.
- A page's own template that lists marked rows through a source or an Action still draws them as the template says. The rows only carry `appData: true` and, for their owner, the id of the app that wrote them.
- Closing both is a new plan item, M5b (output confinement), with an owner question. Blocking marked values in addresses needs a label that survives string templates, `ttExpr` and `ttLet`, so it was not a contained change for this PR.
- Trusting a Thing is available through the API only. Linked deployments do not receive marked Things until they are trusted.
- Copying a Thing whose schema the person cannot read is still refused.

## Review rounds

1. **First review.** Refused templates in the folder and writes to shared folders or Things, made the export work with unreadable definitions, made a reused request id run nothing, and corrected how run records are kept and deleted.
2. **Second review.** Added the mark. Before it, a data row that an app wrote could count as a membership of the visitor's service workspace. Every reader that treats a person's data Things as authority now ignores marked rows. Membership of the folder is found at any depth, run records are deleted only after the delete is saved, and a record that cannot be stored is logged and reported as `runSaved: false`.
3. **Third review.** An MCP delete no longer offers an undo that would lose the mark. A service workspace member keeps access when the owner files their row elsewhere. Marked Things no longer use up a sync pass. Returned rows carry the mark. Trust got its same-origin and account checks. The agreement and the docs state what the author's page can still send.

## Versions

`api.things` 1.84.0, `api.things-update` 1.44.0, `api.things-bulk` 1.13.0, `api.things-export` 1.19.0, `api.things-import` 1.16.0, `api.things-app-consent` 1.1.0, `api.actions-run` 1.51.0, `api.actions-runs` 1.2.0, `api.webpages-resolve` 1.35.0, `api.builder-workspaces` 1.1.1, `api.timeline` 1.21.1, `api.deployment-links-sync` 1.1.1. PR #1801 holds `api.things` 1.83.0 and `api.things-update` 1.43.0.

There is no migration, no new index and no change to the access of existing Things.

## Checks

Run on `85e4c52726`, which contains `main` at `facf91c298`:

- Type check and ratchet: 0 errors. Lint of changed files: 0 errors, 114 warnings.
- `test:actions` 210, `test:webpages` 315, `test:things` 423 + 35, `test:acl` 6, `test:acl:relational` 63 + 73, `test:api-capabilities` 240, `test:theme` 42 + 2, `test:collections` 120 + 8, `test:service-workspaces` 12, `test:deployments` 55, `test:chatgpt` 77, `test:timeline` 269, `test:lopu` 183 + 200, `test:migrations` 82, `test:backups` 230. All passed.
- The app-data-folder and run-grants integrations passed against a disposable local replica set.
- A browser run with synthetic accounts passed: first press, agreement, success and failure, folder, library label, stop, and 390 px in light and dark.

## Not verified

- No deployed preview or production check, and no check with real accounts.
- No sync between two live deployments; the mark is covered by unit tests there.
- `test:timeline:recovery` and `test:timeline:versions` fail. They failed the same way on plain `main` at `d300f20b4b`, and were not run again on this commit.
