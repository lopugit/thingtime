# 58 — Run grants, per-item sharing and roles

Status: milestone 1 is merged and live. Milestone 2 is built and waiting for review. [Plan](../../PLAN/run-grants-and-item-sharing.md) · [Evidence](../../NOTES/app-sharing-2026-12-22.md).

## M1 — Tick "may run this Action" for a person or role

- [x] `run` grant family beside the audience and token families; their row ids and meaning are unchanged.
- [x] Owner-approved run scope, bound to a hash of the program. Every edit of the program pauses other people's runs.
- [x] Delegated runs through `POST /api/v1/actions/run`, only on a click, limited to the approved Things and fields.
- [x] Visitor named in the run record and in Timeline; the visitor's page receives only the outcome and the return value.
- [x] "Who can run this" on the Action page and in the share dialog.
- [x] Merge and deployment.
- [ ] Security review (no record of it here).
- [ ] Owner check with two accounts, one role and the real board.

## M2 — Choose what is included, and reads when a shared page opens

- [x] Granted reads on page load: the owner ticks the Action, the visitor agrees once per app and can stop. Approved fields only.
- [x] "Runs for @owner" on the control before the first press.
- [x] "Choose what is included" in the share dialog: stored references, folder contents and approved scopes, saved together or not at all.
- [x] "Groups and roles" wording and an optional group description.
- [x] One run per request id, so a retry cannot create twice.
- [x] A switch, off by default, that keeps access after the owner's own edits.
- [ ] Security review, merge and deployment.

## Later milestones

- [ ] M3 — Tokens, connected apps and the visitor's own list of runs. Planned in detail, not built: [plan, M3](../../PLAN/run-grants-and-item-sharing.md#m3-tokens-connected-apps-and-the-visitors-own-record). Pull request B waits for the owner's answer to question 11; `family: run` on the MCP sharing tool waits for question 9.
- [ ] M4 — Child Actions, loops and delete.
- [x] M4 — Groups inside roles (23 December 2026).
- [ ] Owner decision: a member cannot see or leave a group that another account added them to. Letting them leave means showing people which private lists hold them ([plan, question 8](../../PLAN/run-grants-and-item-sharing.md#g-questions-for-the-owner)).
- [x] M5 — Private app data folder for each visitor, write-only: folder, agreement, confined runs and `$app.dataFolderId`. Built; review, merge and deployment remain. Off for Routes until M6.
- [ ] M6 — Show the visitor's data inside the app, after a viewer-result fence and its own security review.
