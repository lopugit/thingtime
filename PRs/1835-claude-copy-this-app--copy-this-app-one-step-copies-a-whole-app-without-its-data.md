# Copy this app: one step copies a whole app without its data

Pull request #1835, branch `claude/copy-this-app`, 24 December 2026.

## What changed

**Copy this app** makes a private app for you out of any app you can read. One request copies every page, Component, Action and schema of the app into a new folder, also the ones that no page uses, and none of the saved data.

- **API:** `POST /api/v1/things/fork` accepts `scope: "app"`, with `preview: true` (reads only) and `activation: true` (keep the page's automatic runs on). Without `scope` the endpoint does what it did. `api.things-fork` goes from 1.9.2 to **1.10.0** in both manifests.
- **The rule for data:** a page, Component, Action or schema is part of the app. Every data Thing is saved data and stays behind, whatever its schema or folder is, also when an Action names it by id. `forkAppCore.ts` holds the rule and `forkAppCore.test.ts` checks it.
- **The copy:** a new top-level app folder with new ids, the copier as owner and a private audience. The existing copy rules rewrite the ids; page addresses, folders, and ids inside longer texts and object keys are pointed at the copy as well. The copier's app data folder is made on first use, so the copy starts empty.
- **Refusal:** if the copier cannot read every part, nothing is written and the answer is a list such as "2 Actions in this app are not shared with you." Private parts are counted, never named.
- **Shared by link:** the link to the app's folder is enough to copy an app whose parts are all shared by link. From one of its pages the copy is refused, and the answer says that the link is the cause.
- **UI:** one shared Thing action, `copy-app`, on pages and app folders: in Things, on a Thing's own page, in the Builder's page settings and in the navigation logo's page menu. All of them open one dialog with one primary button.
- **Guide:** `docs/copy-an-app.md`.

## Why

Copying a page follows only the ids it can reach. A second person who wanted a whole app had to copy it page by page, lost the parts that nothing reached by id, and could not tell which data stayed behind.

## How it was checked

- Two synthetic accounts through the real API on a disposable replica set (`test:copy-app:integration`): 7 of 7 groups pass. They cover the refusal list, a whole copy without rows, a copy that runs its own Actions on its own schemas and empty data folder while the author's rows stay unread and unchanged, the activation choice off and on, a copy of the copy, sharing taken back, and an unchanged single-page copy.
- Size: 309 parts copied in 16.8 seconds on a busy development machine.
- `test:actions` 242 pass, 1 skipped. `test:things` 427 and 35 pass. `test:schemas` 532 pass. `test:api-capabilities` 240 pass. `test:theme` 42 and 2 pass.
- `test:webpages` 499 pass, 9 skipped, 1 fail: "the markers of a map share one time allowance", a timing test this change does not touch. It passes on its own (12 of 12) and with three test files at a time (311 of 311 Builder tests). The machine's load average was above 200 during the failing runs.
- `typecheck:ratchet`: 0 errors. `lint:files` on every changed file: 0 errors.
- In a real browser with synthetic accounts, at 1440 and 360 px, light and dark: all four menus open the dialog, the copy opens afterwards, a double press sends one request, Escape and Back close the dialog, focus order is Close, tick, Cancel, Copy app, nothing overflows, and a signed-out visitor goes to sign-in.

## Not verified

- A copy with files in production storage. The files follow the existing copy path; the two-person test has no files.
- A built-in page (`webpage-…`), because the test database has none. The page menu does not offer the action there.
- The time a large copy takes on production.
- A long refusal list on a phone. The dialog body scrolls, but the test app had one line.

## Decisions and assumptions

- An archived part comes along only when something still uses it.
- When the app's folder itself is private, the copy is allowed if every part is readable. Otherwise the answer only says that some parts are private.
- No data Thing is copied, also not one that has nothing to do with the app's schemas. The dialog promises that saved data stays, and a simple rule cannot miss a case. Copying one page keeps its own, older rule.
- A folder that an Action saves in and the copier cannot read becomes an empty folder called "Folder". Its real name is private.
- An unused Action that names a missing schema still stops the copy, for the owner too, because the task asks to refuse instead of leaving a part out silently.
- Automatic runs are off by default because they run as the copier. One tick covers all pages. A start time that the original reads from a settings row is not copied.
- Comment threads are not copied with a whole app.
- A page outside an app folder counts as an app of its own and gets a new app folder.
- There is no fixed limit on parts. One copy may take two minutes, the same as copying one Thing; after that it is stopped and removed, which needs time before the host ends the request at five minutes. A copy that continues over several requests is left out.
- If the connection ends before the answer, the dialog asks you to look for the new app before you try again, so nobody makes two copies by accident.

No shared function in `sharedComposition*.ts` or the run route was changed.
