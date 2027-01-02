# 59 — App permissions and outside requests

Status: proposed, 2 January 2027. Nothing is built. [Plan](../../PLAN/app-permissions-and-outside-requests.md) · [Evidence](../../NOTES/app-permissions-and-outside-requests-2027-01-02.md).

## Before any code

- [x] Lead Engineer 2 has read the plan (2 January 2027); its nine changes are in.
- [x] Lead Engineer 1 has read the plan at `4751585125` (2 January 2027); its sixteen findings are in.
- [x] The owner approved the plan (2 January 2027). The defaults of section K are built unless the owner changes them.

## M1 — Grants, the prompt, and the request step on the server

- [ ] Shared transport function, with `lopuNetworkRequest` moved onto it.
- [ ] The other outbound helpers moved onto it, one pull request each.
- [ ] `app-grant` family and `/api/v1/things/app-permissions`.
- [ ] Rows `app.request.server` and `app.key.use` in the permissions table, with the table tests.
- [ ] The prompt on first open and "What this app can do" in the app's menu.
- [ ] `web.request` on the server, key slots, `each.intervalMs`, the `actions.request` rate limit.
- [ ] Security review, merge and deployment.

## M2 — The solver takes a table

- [ ] `costs` on `optimize`; the house number in a match; the storable straight-line answer.

## M3 — Routes on saved Actions

- [ ] Photon, Geoapify and openrouteservice as the owner's private saved Actions.
- [ ] "Where map data comes from" on the Routes page, with saved locations and saved road lines.
- [ ] Pull request #2025 closed with a link to what replaced it.

## Later milestones

- [ ] M4 — The request step in the browser: request frame, `app.request.browser`, `/api/v1/actions/request`, `app.key.read`.
- [ ] M5 — Data, paths and running in the same prompt.
- [ ] M6 — Keys that an author shares with an app.
- [ ] M7 — Visitors of another author's app, after the output confinement decision of [58](58-run-grants-and-item-sharing.md).
- [ ] M8 — Retire `lookup` and `ACTION_LOOKUP_PROVIDERS`.
