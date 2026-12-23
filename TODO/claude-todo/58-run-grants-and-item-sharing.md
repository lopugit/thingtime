# 58 — Run grants, per-item sharing and roles

Status: milestone 1 is built and waiting for review. Nothing is released. [Plan](../../PLAN/run-grants-and-item-sharing.md) · [Evidence](../../NOTES/app-sharing-2026-12-22.md).

## M1 — Tick "may run this Action" for a person or role

- [x] `run` grant family beside the audience and token families; their row ids and meaning are unchanged.
- [x] Owner-approved run scope, bound to a hash of the program. Every edit of the program pauses other people's runs.
- [x] Delegated runs through `POST /api/v1/actions/run`, only on a click, limited to the approved Things and fields.
- [x] Visitor named in the run record and in Timeline; the visitor's page receives only the outcome and the return value.
- [x] "Who can run this" on the Action page and in the share dialog.
- [ ] Security review, merge and deployment.
- [ ] Owner check with two accounts, one role and the real board.

## Later milestones

- [ ] M2 — Choose what a shared page includes; granted reads on page load after the visitor agrees; say "Runs for @owner" on the control before the first press; a switch that keeps access after the owner's own edits.
- [ ] M3 — Tokens, connected apps and the visitor's own list of runs.
- [ ] M4 — Child Actions, loops, delete, and groups inside roles.
- [ ] M5 — Private app data folder for each visitor, write-only.
- [ ] M6 — Show the visitor's data inside the app, after a viewer-result fence and its own security review.
