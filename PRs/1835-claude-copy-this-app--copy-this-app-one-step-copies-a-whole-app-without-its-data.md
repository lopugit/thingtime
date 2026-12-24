# Copy this app: one step copies a whole app without its data

Pull request #1835, branch `claude/copy-this-app`, 24 December 2026.

## What changed

**Copy this app** makes a private app for you out of any app you can read. One request copies every page, Component, Action and schema of the app into a new folder, also the ones that no page uses, and none of the saved data.

- **API:** `POST /api/v1/things/fork` accepts `scope: "app"`, with `preview: true` (reads only) and `activation: true` (keep the page's automatic runs on). Without `scope` the endpoint does what it did. `api.things-fork` goes from 1.9.3 to **1.11.0** in both manifests.
- **The rule for data:** a page, Component, Action or schema is part of the app. Every data Thing is saved data and stays behind, whatever its schema or folder is, also when an Action names it by id. `forkAppCore.ts` holds the rule and `forkAppCore.test.ts` checks it.
- **The copy:** a new top-level app folder with new ids, the copier as owner and a private audience. The existing copy rules rewrite the ids; page addresses, folders, and ids inside longer texts and object keys are pointed at the copy as well. The copier's app data folder is made on first use, so the copy starts empty.
- **Refusal:** if the copier cannot read every part, nothing is written and the answer is a list such as "2 Actions in this app are not shared with you." Private parts are counted, never named.
- **Shared by link:** a link to the app's folder copies the parts shared by link that the app leads to: the folder's start page, and then whatever each reached part uses, or names by id or page key. Any other part that is shared only by link is left out, and the answer only counts it (`leftOut`). From one of its pages the copy is refused, and the answer says that the link is the cause. A copy now reads the files of a page through the same link as the page, which also repairs the one-page copy.
- **UI:** one shared Thing action, `copy-app`, on pages and app folders: in Things, on a Thing's own page, in the Builder's page settings and in the navigation logo's page menu. All of them open one dialog with one primary button.
- **Guide:** `docs/copy-an-app.md`.

## Why

Copying a page follows only the ids it can reach. A second person who wanted a whole app had to copy it page by page, lost the parts that nothing reached by id, and could not tell which data stayed behind.

## How it was checked

- Four synthetic accounts through the real API on a disposable replica set (`test:copy-app:integration`): 14 of 14 groups pass. They cover the refusal list, a whole copy without any data Thing (also not one of an archived schema, a label schema or no schema), a copy that runs its own Actions on its own schemas and empty data folder while the author's rows stay unread and unchanged, an Action that saves in a private folder of the app, an archived folder with a private draft, the activation choice off and on, a copy of the copy, an app that is shared by link (what the start page leads to is copied, the rest is only counted, and nothing is opened without a start page), a page that names another person's private Component and Action (refused, with nothing left behind, until both the page's author and the copier can read them), sharing taken back, and an unchanged single-page copy.
- Size: 312 parts copied in 14.7 seconds on a busy development machine.
- Files, by hand on the same stack with local attachment storage: an app with two pages that give one Component two different images is copied with both files, and an app that is shared by link is copied with its file.
- `test:actions` 245 pass, 1 skipped. `test:things` 427 and 35 pass. `test:schemas` 533 pass. `test:api-capabilities` 241 pass. `test:theme` 42 and 2 pass. `test:webpages` 503 pass, 10 skipped.
- `typecheck:ratchet`: 0 errors. `lint:files` on every changed file: 0 errors.
- In a real browser with synthetic accounts, at 1440 and 360 px, light and dark: all four menus open the dialog, the copy opens afterwards, a double press sends one request, Escape and Back close the dialog, focus order is Close, tick, Cancel, Copy app, nothing overflows, and a signed-out visitor goes to sign-in. The refusal for an app that is shared by link was checked in the same four ways after the review.

## Not verified

- A copy with files in production storage. The two-person test has no files, because uploads need an administrator’s approval.
- A built-in page (`webpage-…`), because the test database has none. The page menu does not offer the action there.
- The time a large copy takes on production.
- A long refusal list on a phone. The dialog body scrolls, but the test app had one line.

## Decisions and assumptions

- **Link to an app's folder** (rule from the coordinating chat after the Lead Engineer's review, recorded as an assumption): the walk starts at the folder's start page only. A public page that the start page does not lead to is copied, but does not open other parts that are shared by link.
- When the folder names no start page in the app, the copy is refused with a line that asks for one, because the list of missing parts is the only message the answer has.
- A page key counts only in a part of the app's owner and only when one page has it, because a key can be guessed. Somebody who may edit a reached page can still write a key there; an id is not affected, because knowing it is having the link.
- A subfolder that is shared only by link is not copied; its parts go in the folder above it.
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
