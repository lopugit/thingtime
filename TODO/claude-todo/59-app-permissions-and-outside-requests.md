# 59 — App permissions and outside requests

Status: approved by the owner on 2 January 2027; the code step (M2, C0 to C4) was added the same day and is proposed. Nothing is merged. [Plan](../../PLAN/app-permissions-and-outside-requests.md) · [Evidence](../../NOTES/app-permissions-and-outside-requests-2027-01-02.md).

## Before any code

- [x] Lead Engineer 2 has read the plan (2 January 2027); its nine changes are in.
- [x] Lead Engineer 1 has read the plan at `4751585125` (2 January 2027); its sixteen findings are in.
- [x] The owner approved the plan (2 January 2027). The defaults of section K are built unless the owner changes them.
- [ ] Both Lead Engineers have read section L (the code step) and the changed sections H and I.
- [ ] The owner has approved section L and answered question 8.

## M1 — Grants, the prompt, and the request step on the server

- [ ] Shared transport function, with `lopuNetworkRequest` moved onto it.
- [ ] The other outbound helpers moved onto it, one pull request each.
- [ ] `app-grant` family and `/api/v1/things/app-permissions`.
- [ ] Rows `app.request.server` and `app.key.use` in the permissions table, with the table tests.
- [ ] The prompt on first open and "What this app can do" in the app's menu.
- [ ] `web.request` on the server, key slots, `each.intervalMs`, the `actions.request` rate limit.
- [ ] Security review, merge and deployment.

## M2 — The code step

- [ ] C0 — The place, measured on the platform (needs the owner's answer to question 8).
- [ ] C1 — `code.run` on the server, `app.code.run`, the limits, errors by line.
- [ ] C2 — The code frame in the browser, and editing in Builder with errors by line.
- [ ] C3 — Pause and continue, with a total time setting.
- [ ] C4 — No counts of steps, child runs or depth for any Action.
- [x] Pull request #2034 (a travel-time table for the built-in solver) closed unmerged.

## M3 — Routes on saved Actions

- [ ] Photon, Geoapify and openrouteservice as the owner's private saved Actions.
- [ ] The route solver as the owner's saved Action with a code step.
- [ ] "Where map data comes from" on the Routes page, with saved locations and saved road lines.
- [x] Pull request #2025 closed with a link to what replaced it.
- [ ] M3b — The built-in solver and the `optimize` operation removed, after Routes runs on the saved one on the live page.

## Later milestones

- [ ] M4 — The request step in the browser: request frame, `app.request.browser`, `/api/v1/actions/request`, `app.key.read`.
- [ ] M5 — Data, paths and running in the same prompt.
- [ ] M6 — Keys that an author shares with an app.
- [ ] M7 — Visitors of another author's app, after the output confinement decision of [58](58-run-grants-and-item-sharing.md).
- [ ] M8 — Retire `lookup` and `ACTION_LOOKUP_PROVIDERS`.
