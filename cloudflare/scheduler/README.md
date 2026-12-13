# thingtime.com due-work scheduler Worker

Plan: [`PLAN/event-driven-due-work.md`](../../PLAN/event-driven-due-work.md).

Thingtime runs deferred server work (Lopu reminders, recording reminders and
jobs, handoffs, storage repair, required migrations) on **events**: a request
that creates or reschedules work runs it straight after its response when it
is due now, and any later API request picks up overdue work. Two cases have no
request to ride on:

- work due **later** (a reminder at 9:00 tomorrow) when nobody is using the
  site;
- work a lost write never announced.

This Worker covers both, without polling Vercel:

- **One exact wake-up.** A Durable Object (`DueWorkAlarm`) holds a single alarm
  for the earliest time anything is due. Thingtime asks for it with a signed
  `POST /__scheduler/wake {at}`; the alarm only ever moves earlier. When it
  fires, the Worker calls the signed `GET /api/v1/automation/due-work` and
  re-arms from the returned `nextDueAt`. Nothing due means no alarm.
- **An hourly backup sweep** (cron `17 * * * *`) calls the same endpoint with
  `X-Thingtime-Due-Work: sweep`, which also rediscovers unannounced work.

An idle system therefore costs 24 short Vercel runs a day, plus one per real
due time. Successive runs are at least 30 seconds apart whatever anyone asks;
Thingtime backs off broken work exponentially to an hour on its side.

## Signing

Both directions use the shared scheduled-job secret
(`THINGTIME_CI_ROUTER_SECRET`, the same one Vercel production uses) with an
HMAC-SHA256 over a domain-separated message and a fresh timestamp (±60 s):

| Direction            | Request                                 | Signed message (joined with `\n`)                                                   |
| -------------------- | --------------------------------------- | ----------------------------------------------------------------------------------- |
| Thingtime → Worker   | `POST /__scheduler/wake` body `{ "at" }` | `thingtime-wakeup-v1`, `POST`, origin, `/__scheduler/wake`, timestamp, `at`          |
| Worker → Thingtime   | `GET /api/v1/automation/due-work`       | `thingtime-scheduled-job-v1`, `GET`, origin, `/api/v1/automation/due-work`, timestamp |

Headers: `X-Thingtime-Schedule-Time` (ISO timestamp) and
`X-Thingtime-CI-Signature: sha256=<hex>`. The domains differ, so neither can be
replayed as the other. A replayed wake-up can only re-arm the same signed time.
`ORIGIN` in `wrangler.toml` must equal Thingtime's production authority origin
exactly. Only the production data authority asks for wake-ups; previews, local
development and forks run due work on their own traffic and never wake
production.

`GET /__scheduler/health` returns `{ ok, service, version, configured }` only.

## Deploying (owner step)

```bash
cd cloudflare/scheduler
export CLOUDFLARE_API_TOKEN=...            # from the vault; never pass it as an argument
npx wrangler@4.45.0 secret put THINGTIME_CI_ROUTER_SECRET   # paste the production value at the prompt
npx wrangler@4.45.0 deploy
curl -s https://thingtime.com/__scheduler/health   # configured: true
```

Until the Worker is deployed Thingtime still works: events and request
piggybacking run due work, and the existing daily scheduled jobs remain. Only
work due later on a quiet site waits for the next request.

Rollback: `npx wrangler@4.45.0 delete` (or remove the route). Thingtime's wake
requests then fail quietly and it falls back to events and requests.

## Tests

```bash
node --test test/*.test.js
```

`remix/app/api/utils/automation/dueWorkScheduler.test.ts` also checks this
Worker's signatures against Thingtime's own verifier and signer
(`corepack pnpm --dir remix run test:automation`).
