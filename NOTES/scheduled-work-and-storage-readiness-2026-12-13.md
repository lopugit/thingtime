# Scheduled work, storage readiness and the cost of waking up

Last grounded: 2026-12-13. Plan: [event-driven due work](../PLAN/event-driven-due-work.md).

## What happened

Around 2026-12-06, production `/api/v1/health/nitro` changed from `ready` to
`storageAccounting.state: migration-required`. It changed between two health
observations, at 23:19 and 01:05 UTC, with no deploy in between. The storage release monitor treats
that as a failed release gate, so every PR into `main` failed its gate.

- **Trigger.** A passkey login raw-inserted an unstamped `passkey-app-link`
  row. Readiness then found billable content without a storage stamp. PR #1601
  (merged 2026-12-06) stamped passkey rows with `storageClass: 'control'`. It
  also let `backfill-user-storage-accounting` opt into `autoRemediate`, and
  added `GET|POST /api/v1/admin/migrations/remediate` for the release
  controller.
- **First hypothesis, now superseded.** Before #1601 I attributed the state to
  a recovery job stuck `running` with an expired lease. That path does exist
  (below), but #1601's evidence shows the passkey row caused this incident.

## Design flaws behind it (code as of `origin/main` bca614dd)

1. **An interrupted repair read as a missing migration.**
   `userStorageLedgersState` (`remix/app/api/utils/storage/userStorageReadiness.ts`)
   reported `migration-required` for a recovery job still `running` after its
   60-second lease expired. Such a job is durable and resumable: the request
   holding it died. It needs a worker, not an administrator's migration.
2. **Storage repair was bundled into the notification job.** The only
   scheduled driver of storage recovery was the daily
   `/api/v1/lopu/recordings/run` pass. That pass also sent reminders and ran
   recording transcription. It was gated by the `scheduled.recordings-run`
   automation switch and claimed once per UTC day. So:
   - with the notification switch off, nothing ever resumed storage repair;
   - a provider failure in the recordings step rejected the whole pass, which
     the existing test asserted as expected behaviour.

   This answers the question of why storage accounting depended on a
   notification job: it should not have.
3. **Nothing resumes work between daily passes.** Production keeps every
   automation switch off by default. The GitHub dispatcher
   (`.github/workflows/thingtime-scheduled-jobs.yml`, cron `13 * * * *`) runs
   hourly, but each job is day-claimed (`claimScheduledDay`), and GitHub
   delays scheduled workflows under load. The Vercel crons in `vercel.json`
   are disabled at the project level.
4. **Readiness remediation waits for a controller.** #1601's remediation runs
   only when the protected controller on the `github-actions` branch or an
   administrator calls it.
5. **The product described a polling loop that no longer existed.** Several
   strings said reminders were "checked every five minutes": the
   `lopu-reminders` API docs, the Scheduled task panel, Notification tools and
   Lopu's default prompt. In fact a reminder waited for the next daily pass,
   or never ran while the switch was off.

## Cost constraints

- Vercel Fluid compute bills provisioned memory (2 GB here) for every second a
  request is open. See [Vercel cost reduction](vercel-cost-reduction-2026-11-25.md)
  and [Vercel memory and CI webhooks](../PLAN/vercel-memory-and-ci-webhooks.md).
  A five-minute poll is 288 runs a day, each paying a cold start and a Mongo
  connection, whether or not anything is due.
- Work run after a response already in flight (`waitUntil`) costs only its own
  seconds. An exact wake-up costs one run per real due time.
- Cloudflare Workers bill CPU, not wall time. A Durable Object alarm and an
  hourly cron cost close to nothing. The `thingtime.com` zone is on Workers
  Paid ([router README](../cloudflare/router/README.md)).

## Open questions

- ~~The storage release monitor on the `github-actions` branch fails on
  `recovering` as well as `migration-required`.~~ Answered on 13 December
  2026 (controller PR against `github-actions`):
  - The monitor now treats `recovering` as temporary. It asks production to
    run due work, waits up to two minutes, and reports `pending` rather than
    failure.
  - It fails with `storage-recovery-stalled` only after two hours of
    continuous `recovering`.
  - The premerge check waits up to one minute before refusing.
- ~~#1601 reports a refusal that needs an operator as `busy`.~~ Answered in
  #1636:
  - Every migration refusal now carries a remedy, which is `wait`, `retry` or
    `repair`.
  - Remediation reports `needs-repair` for the last.
  - Automatic runs hold off for 1 hour, doubling up to 24 hours, until the
    outcome changes.
- Should reminders and recordings stay behind one switch
  (`scheduled.recordings-run`)? Reminders cost nothing external; transcription
  spends provider credits.
- ~~Notification delivery (push and email) has no durable retry.~~ Answered
  in #1636: push retries and the email outbox are due-work kinds (plan
  milestone 3).
  - A push lost together with its whole `waitUntil`, before Apple answered
    anything, is still not retried. The first attempt has no durable record
    until Apple refuses or the connection fails.
  - Recording every push before sending it would add a write to every
    notification. That has not been measured.
