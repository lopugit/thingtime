# Event-driven due work

Status: active (milestones 1, 3 and 4 in review in PR #1636; milestone 2 is the owner's). Evidence:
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
  | `notification-deliveries` | none | Push retries; only exists after a send already ran |
  | `email-outbox` | none | Email retries and interrupted sends |
  | `recording-scan` | `scheduled.recordings-run` | Discovery; never sets a wake-up |
  | `recording-jobs` | `scheduled.recordings-run` | — |
  | `recording-handoffs` | `scheduled.recordings-run` | — |
  | `scheduled-jobs` | each job's `scheduled.<job>` | Alarm, sweep and Run now only |

  Correctness kinds always run. The retry kinds have no switch of their own:
  a row exists only after a send that its own switch and the recipient's
  preferences already allowed, and the drain re-checks those preferences.
  Provider kinds keep the administrator switch. A kind can name the triggers it
  runs on; `scheduled-jobs` never runs inside a request or an event, so a
  backup or peer sync never runs piggybacked on someone's request. There it
  stays due, and the run arms the scheduler for now.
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
3. **Notification delivery outbox (delivered in #1636, 13 December 2026).**
   - **Push:** the first push still runs inline. Registrations Apple asks to
     retry (`TooManyRequests`, 5xx, `Shutdown`) or whose answer was lost in
     transit become one protected `notification-delivery` control Thing per
     notification (unique key, `parentId` = the notification).
     - The `notification-deliveries` kind retries it after 1, 5, 30 and 120
       minutes, five attempts in all.
     - Each retry goes only to the stored registrations, under the same APNs
       collapse id, so a device that did get it replaces rather than repeats
       the banner.
     - Before each retry it re-checks the recipient's push preferences and
       that the notification is still unread.
   - **Email:** `email_messages` rows already were the outbox.
     - A definite provider refusal (HTTP 429, 5xx, or a named throttling or
       service error) of non-sensitive mail becomes `retrying` on the same
       schedule.
     - A send with no answer (timeout, dropped connection) stays `failed`,
       because it may have been delivered.
     - A row left `queued` for 15 minutes, or `sending` past its lease, is
       closed as `failed` with `interrupted: true`, not resent.
     - Sensitive mail stores a redacted body and is never resent.
   - **Indexes:** no new index. The push scan is an equality on `thingtime`
     over the few pending rows, using the general things index. Email uses
     the existing `(stream, status, createdAt)` index.
   - **Measured** with `explain('executionStats')` on a disposable MongoDB 7.0
     replica set, with indexes from `ensureIndexes()`, 60,000 Things, 40
     pending deliveries and 50,000 email rows:
     - The push due scan and claim use the general `thingtime` index and
       examine exactly the 40 pending rows (40 keys, 40 docs), sorted in
       memory.
     - The unread check is one `shareId` key.
     - All four email scans use `(stream, status, createdAt)`, examining 1–11
       keys.

     Revisit only if pending push retries reach the thousands.
4. **Fold the other daily jobs in (delivered in #1636; dispatcher change in
   the `github-actions` PR).**
   - The `scheduled-jobs` kind runs every scheduled job except
     `recordings-run`, in process, through the job's own route loader, at
     its saved hour.
     - Its administrator switch, its schedule (enabled and hour), its
       authorization and its platform run report are unchanged.
     - It uses the once-per-UTC-day claim shared with the signed HTTP path,
       so a job never runs twice in a day while both paths exist.
     - Saving a schedule or a `scheduled.*` switch recomputes the wake-up.
   - **Dispatcher:** the GitHub dispatcher stops calling the job paths once
     production advertises `api.automation-due-work` 1.1.0 and the
     scheduler's health check reports `configured: true`. Until then it keeps
     dispatching, which is harmless because of the shared claim. It still
     calls `recordings-run`, whose route runs a full due-work sweep, as the
     backstop for a stopped scheduler.
   - **Next:** delete the dispatcher workflow once the scheduler has run the
     jobs for a few weeks without a gap.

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
