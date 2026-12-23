# PR 1768: Actions: run grants, owner-approved run scopes and delegated runs (M1)

Branch `claude/run-grants-m1`. https://github.com/lopugit/thingtime/pull/1768

## What this does

An Action's owner can now let chosen people or groups run that Action with the owner's access, inside limits the owner approves. This is milestone 1 of the plan in `PLAN/run-grants-and-item-sharing.md` (the "read / write / execute" request for shared apps).

- **Who may run:** a third grant family, `run`, beside read and write in the relational `acl-entry` rows. It is offered as a tick box in "Who can run this" on the Action page and in the audience picker. A `run` grant never gives view or edit access.
- **What a run may touch:** an owner-approved scope, stored as a protected row beside the Action and bound to a hash of the exact program the owner reviewed. Rules name a schema, a folder or exact Things, and the fields a run may read, create or change. Editing the Action pauses other people's runs until the owner approves it again.
- **How a run happens:** `POST /api/v1/actions/run` with `delegated: true`. The server runs the program as the owner but every step passes through the approved scope first (`delegatedRun.ts`). The visitor is named in `$viewer`, on the owner's run record and in History.

New route: `GET/POST /api/v1/actions/run-scope` (owner review and approval).

## Limits in this milestone

- Server-runtime Actions only, with the steps `return`, `compute`, `fail`, `things.get`, `things.search` (own Things), `things.create`, `things.update`. Browser Actions, `http.request`, `lookup`, `things.ensure`, `things.delete`, child Actions and `each` are refused with a message that names the step.
- Only ordinary Data Things the owner owns. Created Things stay private to the owner.
- Signed-in full accounts only. Tokens, apps, Characters and temporary accounts are refused.
- Existing Things keep exactly their current access. Nothing is granted by default.

Later milestones (per-item sharing and reads on page load, tokens, child Actions, a private per-visitor app data folder) are planned in `PLAN/run-grants-and-item-sharing.md` and not built here.

## Review

An independent adversarial review of the fence found no path that widens access. It found and fixed one leak: a delegated `things.search` returned `ownerId` and `createdAt` beside the approved fields (`77537aaae7`, with a regression check in the integration test).

Open design questions, left unchanged for the owner:

1. A failed visitor run notifies the owner, and the text can come from the visitor. Existing per-visitor and per-visitor-per-Action rate limits apply.
2. Visitor runs use the owner's plan and storage.
3. The Action's own History outcome names the owner as actor; the run record and data events name the visitor.
4. Changes to run grants are not recorded in History.
5. A search can sort by `createdAt` or `updatedAt` without approval.
6. Things inside an archived folder stay reachable unless they are archived themselves.

## Checks

Run after merging `main` (`f71ee77e1b`): `typecheck`, `typecheck:ratchet`, `lint:files` (0 errors), `test:api-capabilities`, `test:pat-scopes`, `test:actions`, `test:acl`, `test:acl:relational`, `test:run-grants:integration` (built server, disposable replica set). All pass.

Browser, before the merge of `main`: Action page and visitor clicks; "Who can run this" at desktop and 390 px in light and dark; share dialog at desktop light and 390 px dark.

Not verified: the share dialog at desktop dark and 390 px light, ticking an individual person in the browser, the UI after the merge of `main`, and custom-database, held-content and mid-run-change paths beyond mocked tests. Graphify was not refreshed in this branch.

API versions bumped and registered in both manifests; `permissions.ts` gains a `share` column so the sharing screens read the one permissions table.
