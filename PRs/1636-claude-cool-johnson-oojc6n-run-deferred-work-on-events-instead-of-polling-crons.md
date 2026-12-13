# PR 1636 — Run deferred work on events instead of polling crons

Branch: `claude/cool-johnson-oojc6n` · Date: 13 December 2026 · Author: Claude (AI)

## Request

Fix the scheduled-work and storage-readiness flaws so they heal automatically
without a growing Vercel bill. Run notifications from events and API requests,
keep at most an hourly backup cron, and separate storage accounting from the
notification job.

## Why the migration was needed (corrected cause)

The first explanation offered in chat was an expired lease or a blocked
recovery job. That was wrong. #1601 found the real trigger: a passkey login
raw-inserted a `passkey-app-link` row without its storage stamp. Readiness
correctly flagged the unstamped row as `migration-required`. #1601 fixed the
writer and added opt-in remediation. This PR runs that remediation
automatically.

## Design

- **Due-work kinds** (`dueWorkCore.ts`), run in this order:
  `required-migrations`, `storage-recovery`, `lopu-reminders`,
  `recording-reminders`, `recording-scan`, `recording-jobs`,
  `recording-handoffs`.
  - The first two have no switch.
  - The rest keep `scheduled.recordings-run`.
  - Each kind is isolated, so a failure is reported under that kind's id only.
- **Triggers:** event (writer request, `waitUntil`), request (piggyback in
  `executeApiRoute`), alarm (Cloudflare Durable Object), sweep (hourly cron),
  manual (admin Run now, legacy run route).
- **Wake hint:** the `due-work-wake` settings singleton. It is a cache that
  each full run recomputes; writers only lower it, by compare-and-set.
- **Backoff:** 1 → 60 min for work that stays due without progress. Work that
  a run did not reach (budget) counts as waiting, not as a stall.
- **Signing:** `thingtime-scheduled-job-v1` for scheduler → app and
  `thingtime-wakeup-v1` for app → scheduler. Both are origin-bound, ±60 s,
  with constant-time compare.
- **Cost:**
  - Polling is gone.
  - Vercel's baseline is about 24 sweep runs a day.
  - Each other invocation matches a real due time or rides on a request that
    already exists.
  - Cloudflare's alarm and cron cost CPU milliseconds.

## Debugging rounds

1. A worker restart happened mid-task. The uncommitted work survived. The
   earlier PR #1598 had merged, so the branch was rebuilt from `origin/main`
   and the stash applied cleanly.
2. The test mocks did not apply to the legacy run route's dynamic import.
   Fix: switched it to a static import.
3. During the live check the wake hint looked absent. The query had read
   `settings` instead of the versioned `settings_v1`; no product bug.
4. A hand-made, unstamped fixture lacked its schema stamp. The migration
   refused it with `schema_prerequisite`, reported as `busy` by #1601's 409
   mapping. Fix: tested with real API-created rows instead. The mapping is
   left as a follow-up.
5. Turning the switch on did not recompute the hint. Fix:
   `changeAutomationSwitches` now refreshes due work.
6. A refresh run counted an overdue reminder it never attempted as a stall.
   Fix: unattempted due kinds keep the hint at "due now" without a stall,
   plus a regression test.

## Verification

See the PR description for the full list. In summary:

- **Unit and contract:**
  - `test:automation` 39/39
  - `test:api-capabilities` 227/227
  - `test:storage` 41/41
  - `test:migrations` 80/80
  - `test:storage-recovery` 17 + 3
  - `test:notifications` 58 + 12
  - Worker 6/6
- **Static:**
  - typecheck clean
  - ratchet at a baseline of 0
  - full lint 0 errors
- **`test:lopu` module-mock half:** 40 pre-existing failures, the same set as
  on `origin/main`.
- **Live real-API run** (disposable replica set):
  - Event remediation turned `migration-required` into `ready` within 2 s,
    for both an initializing ledger and an unstamped API-created Thing. Later
    health reads started no second pass.
  - Reminder switch gating and an exact +30 s wake time both worked.
  - Route refusals were checked.

## Owner steps

1. Run `wrangler secret put THINGTIME_CI_ROUTER_SECRET` interactively, then
   `wrangler deploy` in `cloudflare/scheduler`.
2. Confirm that `/__scheduler/health` reports `configured: true`.
3. Turn on `scheduled.recordings-run` if reminders should be sent.

## Follow-ups

- The release monitor on `github-actions` should treat `recovering` as
  transient.
- #1601's 409 `schema_prerequisite` should not be reported as `busy`.
- Phase 3: notification delivery outbox.
- Phase 4: fold the daily GitHub-dispatched jobs into due-work kinds.
