# Live link

Status: active (milestone 1 in PR #1793; milestone 2 is the owner's).

## Evidence

The Mac's repeating heartbeat and command check were switched off on 25 November
2026 to cut Vercel cost ([notes](../NOTES/vercel-cost-reduction-2026-11-25.md)).
Since then paired Macs looked disconnected and remote commands waited. The owner
asked on 23 December 2026 for reporting on Cloudflare that is "more dynamic,
slower, and only fast when a user reopens a page or app".

## Goal

A device or page learns that something changed without asking. Vercel runs only
for real work, never for the passage of time.

## Model

- One idle WebSocket per connected Mac and visible device page, on the
  [`cloudflare/live`](../cloudflare/live/README.md) Worker.
- The socket carries cues, never content. Every read and write still goes
  through the Thingtime API with its usual permission checks.
- A Mac reports each minute only while someone has a device page open.
- If the link is down, everything still works as it does today: check-ins on
  start, wake and reconnect, and reads when a page opens.

## Milestones

1. Worker, ticket endpoint, Mac helper and device pages, off by default.
2. Deploy the Worker and turn on `mac.live`. Watch Vercel function time and
   Cloudflare Durable Object requests for a week.
3. If milestone 2 holds, send iPhone and Android device pages, notifications and
   messages over the same link by adding topics.

## Stop conditions

Turn `mac.live` off if Vercel device calls rise, or if Durable Object cost for a
week exceeds what the removed polling cost.
