# Event-driven due work

Status: active (milestone 1 in review). Evidence:
[scheduled work and storage readiness](../NOTES/scheduled-work-and-storage-readiness-2026-12-13.md).

## Goal

Deferred server work runs when it is due, and the system heals itself without
an administrator. Vercel cost stays proportional to real work, never to the
passage of time. The request path is:

```
user request → API writer → (due now?) run after the response
                          → (due later?) one exact scheduler wake-up
any API request → overdue? run after the response (≤ 1 hint read / instance / min)
scheduler alarm → GET /api/v1/automation/due-work → re-arm from nextDueAt
hourly sweep    → same, plus rediscovery of anything never announced
```

## Model

- **Due work** is a durable row that says when it is due: a Lopu reminder's
  `nextRunAt`, a recording job, a storage recovery job's `nextAttemptAt` or
  lease, a reminder window. Nothing polls for it.
- **Kinds** (`remix/app/api/utils/automation/dueWorkCore.ts`) run in a fixed
  order, each isolated, so one failure reports only its id:

  | Kind | Switch | Notes |
  | --- | --- | --- |
  | `required-migrations` | none | — |
  | `storage-recovery` | none | — |
  | `lopu-reminders` | `scheduled.recordings-run` | — |
  | `recording-reminders` | `scheduled.recordings-run` | — |
  | `recording-scan` | `scheduled.recordings-run` | Discovery; never sets a wake-up |
  | `recording-jobs` | `scheduled.recordings-run` | — |
  | `recording-handoffs` | `scheduled.recordings-run` | — |

  Correctness kinds always run. Notification and provider kinds keep the
  administrator switch.
- **Triggers:** `event` (the writer's own request), `request` (piggyback),
  `alarm` (exact wake-up), `sweep` (hourly) and `manual` (administrator Run
  now or the legacy run route).
- **Wake hint:** the settings singleton `due-work-wake`
  (`{ nextDueAt?, revision, stalls, armedAt? }`). It is a cache, never the
  truth: every full run recomputes it from the rows. Writers only lower it, by
  compare-and-set, so concurrent writers cannot lose an earlier time.
- **Backoff:** work that stays due without progress waits 1, 2, 4 … up to 60
  minutes. Successive wake-ups are at least 30 s apart.
- **Scheduler:** `cloudflare/scheduler` is one Durable Object alarm plus an
  hourly cron. Both directions are HMAC-signed with domain separation. Only
  the production data authority asks for wake-ups.

## Milestones

1. **Engine, kinds and self-healing storage (this PR).**
   - Readiness reports an expired lease as `recovering`.
   - Storage repair leaves the notification job.
   - #1601's remediation runs when a health read finds `migration-required`
     (at most once per instance per 15 minutes).
   - Writers announce work.
   - The legacy run route delegates to the engine.
   - The scheduler Worker source is added.

   Gate: unit coverage for the engine, kinds, route, signatures in both
   directions, and the Worker.
2. **Turn it on (owner).**
   - Deploy `cloudflare/scheduler` and set its secret.
   - Check `/__scheduler/health` shows `configured: true`.
   - Turn on `scheduled.recordings-run` if reminders should be sent.

   Gate:
   - a reminder created for five minutes ahead is delivered within a minute of
     its time on an idle site;
   - Vercel invocations of `/api/v1/automation/due-work` stay near 24 a day
     plus real due times.
3. **Notification delivery outbox.** Push and email deliveries become durable
   rows with `nextRunAt` and bounded retries, as one more due-work kind. Before
   relying on a shared due-time index, capture representative
   `explain('executionStats')` plans for the per-kind `nextDueAt` queries.
   Use the central index registry; add no per-kind index without evidence.
4. **Fold the other daily jobs in.**
   - Invitation expiry, attachment cleanup and observation cleanup have
     natural due times.
   - Move each to a kind, then retire its day-claimed GitHub dispatch.
   - Retire the GitHub dispatcher once nothing uses it.

## Metrics

- Delay from a reminder's `nextRunAt` to its delivery.
- Time from `migration-required` or `recovering` to `ready` after an incident.
- Due-work runs per day, by trigger, and their total GB-seconds on Vercel.
- p95 latency of ordinary API requests. Piggyback work runs after the
  response; it must not move this.

## Stop conditions

- Piggyback or event runs measurably raise ordinary request latency or
  GB-seconds: disable piggyback, keep events and alarms.
- Wake-ups exceed about 500 a day without matching due work: look for a writer
  announcing in a loop before raising any gap.
- A kind fails on every run: the backoff holds it at one attempt an hour.
  Fix the kind; do not widen the backoff.
