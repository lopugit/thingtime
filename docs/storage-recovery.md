# Account storage recovery

Ordinary writes continue to update exact account storage in the source
transaction. A healthy ledger has no pending-work size limit. When a trusted,
current account ledger needs reconciliation, an unlimited account may reserve
up to **100 MiB (104,857,600 bytes)** of gross positive pending deltas. This is
the requested recovery budget, not a per-file or per-Thing limit. Finite
allowances with uncertain usage remain closed until exact recovery; malformed,
missing or foreign ledgers are never admission evidence. App and app-user
admission still apply in the same transaction.

The source write, protected pending aggregate, relational `storage-pending`
receipt and durable `storage-recovery` job commit together. Deletes do not
reopen the positive budget. Retained deletion history remains accounted for.
A full queue returns a retryable storage-busy failure; it cannot grow past the
budget. Request retries retain the operation semantics of their existing
writer and Mongo transaction; the queue does not replay user actions.

Recovery runs after authenticated mutations and through the existing protected
five-minute scheduler, `/api/v1/lopu/recordings/run`. The request trigger only
reduces latency; durable jobs survive request termination. The worker claims a
per-account lease, remeasures current source documents in bounded cursor passes,
and fences every transaction against a successor. It replaces the ledger with
an exact census and clears covered pending receipts in the same transaction.
It does not add a delta after counting an already-updated source. New queue
arrivals cannot be erased by an older worker's completion.

Transient failures back off and stop after five consecutive failed attempts.
Unsupported legacy schemas and malformed source envelopes remain explicit
blocked states. Use the existing **Initialize exact whole-account storage
ledgers** migration (`backfill-user-storage-accounting`) for those cases. It
owns prerequisite ordering and fixed-point reconciliation; do not run its
prerequisites separately against live ready ledgers. A newer canonical
reconciliation baseline permits a previously blocked recovery job to rearm.

## Release and monitoring contract

`api.storage-accounting` **1.0.0** advertises the shared transactional queue
and recovery semantics across accounted writers; clients that depend on those
semantics negotiate it independently. Ordinary clients retain their existing
operation contracts. `api.health-nitro` **1.3.0** verifies source stamps as well as trusted ledgers.
`storageAccounting.state` is `ready`, `recovering` or `migration-required`.
Recovering is degraded (`ok: false`), never exact-ready evidence. Public health
returns no account identifiers, contents or per-account byte counts. The
scheduler's **1.6.0** contract adds aggregate `storageRecovery` outcomes while
preserving its cron-secret/admin authorization and home data plane.

The protected `github-actions` controller requires current production readiness
inside the existing merge-required build check. Production candidates require
health 1.3.0 and a complete deployment-scoped runtime error-log query before
alias changes, then ready health at the actual alias. Recovering candidates
have a bounded 90-second drain window. Failed alias verification uses the
existing alias rollback mechanism.

The thin `storage-release-monitor.yml` listener runs after deployment, every
15 minutes and manually. Its protected implementation queries the current
production alias, validates its deployment/project/source identity, checks
readiness and scans a bounded 30-minute error/fatal log window. Truncation,
access failure or ambiguous deployment scope fails the check. It publishes a
deduplicated **Production storage runtime** commit status; no raw provider logs
or credentials are retained in the summary.

### Automatic migration remediation

Release readiness and every accounted write fail closed while storage reports
`migration-required`, so production must not wait for an administrator.
`api.admin-migrations-remediate` **1.1.0**
(`/api/v1/admin/migrations/remediate`) re-reads each readiness source without
its cache. It runs the registered migration that source names only when the
migration opts in with `autoRemediate` and is not destructive. Today that is
`backfill-user-storage-accounting`. It then re-reads the source and returns
closed outcomes: `not-required`, `remediated`, `still-required`,
`not-automatic`, `busy`, `needs-repair`, `failed` or `unavailable`.

Since **1.1.0** every migration refusal carries a remedy
(`migrations/migrationFailure.ts`), and the outcome follows it:

| Remedy | Outcome | Meaning |
| --- | --- | --- |
| `wait` | `busy` | Another run holds the shared migration lease. |
| `retry` | `failed` | Transient: a lost lease, a concurrent change, unavailable accounting. The next run can succeed. |
| `repair` | `needs-repair` | A record no retry can fix: an invalid subscription envelope, an orphan billable Thing, an invalid sandbox marker or attachment envelope, a quota or invariant failure. An operator must repair the named record, then run remediation again. |

After a `needs-repair` outcome, automatic due-work runs hold off: the
`settings` key `required-migration-hold` waits 1 hour, doubling up to 24
hours, until a run no longer needs repair. A `busy` or `failed` pass keeps the
hold as it is. Administrator and controller calls always run and update the
hold. Monitors treat every outcome except `remediated` and `not-required` as
blocking. A failed controller run records its
redacted diagnostic in the admin error log; migration notes and raw errors are
never returned. Signed GET calls are not claimed once per day, unlike the
scheduled jobs.

When the monitor observes `migration-required`, it negotiates that capability
and calls the endpoint with the scheduled-job HMAC (`THINGTIME_CI_ROUTER_SECRET`
from `vercel-prebuilt-control`). It then re-reads health once
(`storage-remediated` / `storage-remediation-<outcome>`). Administrators can
POST the same endpoint from the same origin.

Production no longer waits for the monitor either. When a health read
computes `migration-required`, it announces the `required-migrations`
due-work kind. That kind runs the same remediation pass
(`migrations/remediateRequired.ts`) straight after the response, at most
once per instance per 15 minutes. The hourly due-work sweep re-checks from
the cached readiness answer. A requirement that is not automatic, or keeps
failing, stays visible in health and the admin panel and is never retried in
a loop.

### Storage repair is its own due work

Storage recovery jobs are `storage-recovery` due work
(`api/utils/automation/dueWorkCore.ts`). They run ungated:
- after the request that queued them;
- at their exact `nextAttemptAt` or lease expiry (scheduler alarm);
- on any later request that sees the wake hint has passed;
- in the hourly sweep.

They no longer depend on the `scheduled.recordings-run` notification switch or
on the daily recordings pass. A failing provider cannot starve them.

A recovery job still `running` after its 60-second lease expired is durable,
resumable work: the request holding it died. `api.health-nitro` 1.4.0
reports it as `recovering`, not `migration-required`, and the next due-work
run resumes it. Only an invalid, untrusted or `blocked` job, or an
unstamped billable row, is `migration-required`. See
[event-driven due work](../PLAN/event-driven-due-work.md).

Add a readiness source in `migrations/requiredMigrations.ts` when a new check can
name a migration. Do not add a per-migration endpoint or controller step.
Dedicated writers that insert Things directly (outside `newThingDoc` /
canonical storage writers) must either stamp storage through the canonical
writer or set the server-owned `storageClass: 'control'` for platform plumbing.
An unstamped billable row turns all of production `migration-required`.
Example: one `passkey-app-link` row written by a passkey login on 2026-12-06.

`api.things` 1.46.1 reserves the pending/recovery share-ID namespaces so
ordinary create/upsert calls cannot squat operational identities.

Known storage failures emit fixed codes: `STORAGE_MIGRATION_REQUIRED`,
`STORAGE_RECOVERY_BUSY`, `STORAGE_ACCOUNTING_UNAVAILABLE`, `STORAGE_INVARIANT`.
Handled JSON failures are inspected through a bounded clone; only allowlisted
authored messages become a code. General response bodies never enter logs.

## Fork setup and verification

Use the normal home MongoDB replica-set configuration and existing scheduler
secret. No new Vercel application environment variable or provider secret is
introduced. The controller reuses its protected `vercel-prebuilt-control`
environment: deployment token, project/team ID and team slug. Configure those
through the repository's existing deployment setup, never in product code.
Merge the controller implementation before activating the thin main listener.

Run `test:storage`, `test:storage-recovery`, `test:error-logs`,
`test:api-capabilities`, `test:migrations` and `test:storage-recovery:integration`.
The required API-suite CI job runs the integration on its own disposable Linux
Docker replica before starting the regular dev stack. Local execution uses
`mongod` on PATH, or `THINGTIME_TEST_MONGOD` for an explicit binary. No existing
database or inherited application configuration is reused.

Then smoke the built handler's manifest and health response, deploy the exact
source revision, exercise an authenticated write/reload, and run the protected
monitor. Unit fixtures and a successful build are separate from production
acceptance.
