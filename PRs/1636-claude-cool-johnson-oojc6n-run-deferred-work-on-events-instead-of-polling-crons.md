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

## Follow-ups, delivered in this PR (13 December 2026)

The owner asked for all four follow-ups.

1. **Migration remedies.** Each refusal carries `wait`, `retry` or `repair`.
   - `busy` now means only a held lease.
   - A record an operator must fix reports `needs-repair`.
   - Automatic runs hold off 1 hour, doubling to 24, through the
     `required-migration-hold` setting
     (`api.admin-migrations-remediate` 1.1.0).
   - The old 409 `schema_prerequisite` case is `needs-repair`.
2. **Push retries** (`notification-deliveries`, `api.automation-due-work`
   1.1.0) and the **email outbox** (`email-outbox`). See plan milestone 3.
3. **Scheduled jobs** (`scheduled-jobs`): eight daily and weekly jobs run in
   process at their saved hour. They share the day claim and never run
   inside a request. See plan milestone 4.
4. **Release monitor** (separate PR against `github-actions`).
   - `recovering` runs due work and drains for 2 minutes, then reports
     `pending`. It fails only after 2 hours (`storage-recovery-stalled`).
   - The premerge check waits up to 1 minute.
   - The scheduled-jobs dispatcher stops calling the job paths once
     production advertises due work 1.1.0 and the scheduler reports
     `configured: true`.

### Debugging rounds for the follow-ups

- The first live drain picked up rows left by the explain-plan fixture. Those
  rows had no stored registrations, which exposed a real gap: such a row
  would have been retried to every device of its owner. Fix: a row that names
  no registration is dropped without sending, and a regression test covers
  it.
- A piggyback request could have started a backup or peer sync inside
  someone's request. Fix: kinds can name their triggers, and
  `scheduled-jobs` runs only on the alarm, the sweep or Run now. A regression
  test covers it.

### Verification of the follow-ups

- **Unit tests:**
  - `test:automation` 47/47 (adds `deliveryAndJobs.test.ts`)
  - `test:migrations` 82/82
  - `test:notifications` 58 + 12
  - `test:schemas` 335/335
  - `test:storage` 41/41
  - `test:api-capabilities` 227/227
  - typecheck clean
- **`test:platform-reporting`:** 10 failures, identical on the base. A
  module mock lacks `registerGatewayDrain`.
- **Live, on a disposable MongoDB 7.0 replica set:**
  - 13/13 outbox checks: unique row, stored-registration-only retries, 5
    minute reschedule, read-notification drop, refusal resend, interrupted
    close, sensitive never resent.
  - 7/7 scheduled-job checks: switch gating, once per day, shared HTTP claim,
    next slot.
  - One real job (`invites-expire`) ran in process through its own loader,
    authorized by the verified invocation alone.
  - Index plans are recorded in the plan's milestone 3.
