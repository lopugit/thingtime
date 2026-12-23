# Route optimise: free days, must-do dates and priority levels (api.maps 1.6.0)

PR [#1821](https://github.com/lopugit/thingtime/pull/1821), branch `claude/maps-schedules` into `main`, 24 December 2026. The full contract is in [docs/maps.md](../docs/maps.md).

`POST /api/v1/maps` `optimize` can now plan a route on the days you are free. This is `api.maps` 1.6.0. Every new field is optional, and a request without them gets the same plan as in 1.5.0.

## What it adds

- **Free days.** `days.dates` lists the dates, in any order and any number. Each date can have its own hours and break.
- **Must-do dates.** A stop can have `dates`, `earliestDate` and `latestDate`. It is never put on another date. Without room it comes back as `unassigned` with reason `date`.
- **Priority levels.** `priorityMode: 'tiered'` fills the days level by level. A less important stop may be done between two more important ones, but does not push one out or move it to a later day, unless `priorityTolerance` allows it.
- **Reply.** `date` for every stop, `freeMinutes` for every day, `priorityDelay` when less important stops made a stop later, and `budgetReached` when a slow server ended the search early.
- **No refusal for time.** A calculation of more than five seconds used to get 503. It now gets a complete plan.

A small example with made-up stops:

```json
{ "operation": "optimize", "costSource": "straight", "priorityMode": "tiered",
  "stops": [
    { "id": "depot", "coordinates": [10, 0] },
    { "id": "must-do", "coordinates": [10.1, 0], "serviceMinutes": 120, "dates": ["2027-01-07"] },
    { "id": "urgent-1", "coordinates": [10.1, 0.1], "serviceMinutes": 120, "priority": 2 },
    { "id": "urgent-2", "coordinates": [10.3, 0.1], "serviceMinutes": 120, "priority": 2 },
    { "id": "on-the-way", "coordinates": [10.2, 0.1], "serviceMinutes": 20, "priority": 3 }],
  "days": { "dayStart": "08:00", "dayEnd": "17:00",
    "dates": ["2027-01-01", { "date": "2027-01-02", "dayEnd": "13:00" }, "2027-01-07"] } }
```

The reply, shortened:

```json
{ "days": [
    { "date": "2027-01-01", "stopIds": ["depot", "urgent-1", "on-the-way", "urgent-2"], "start": "08:00", "end": "14:43", "freeMinutes": 137.4 },
    { "date": "2027-01-02", "stopIds": [], "start": "08:00", "end": "08:00", "freeMinutes": 300 },
    { "date": "2027-01-07", "stopIds": ["must-do"], "start": "08:00", "end": "10:43", "freeMinutes": 376.6 }],
  "schedule": [{ "id": "urgent-2", "date": "2027-01-01", "arrive": "11:34", "priorityDelay": { "days": 0, "minutes": 20 } }],
  "unassigned": [] }
```

## The 13 rulings it follows

1. `priorityTolerance.days` counts places in the list of free days, not calendar days.
2. `priorityTolerance.minutes` only applies while the stop is on the day of its best place.
3. The best place of a stop comes from a plan with its own level, the levels above it, what a rule puts before those, and every dated stop. One exception: a stop brought in for a later one goes back to its own level when that one finds no room.
4. A stop with only `earliestDate` or only `latestDate` counts as dated.
5. Must-do dates come before every priority. Between two dated stops that cannot both fit, the more important one stays.
6. A less important stop without dates never pushes a more important one out of the plan.
7. A stop with no possible date is `unassigned` with reason `date`, not HTTP 400.
8. A dated stop without room has reason `date`, never `max-days`.
9. `maxDays` with `dates` keeps the earliest dates.
10. The tolerance is used when it is the only way to place a stop.
11. `tiered` without `days` keeps the 1.5.0 windows: a stop can be late, and is reported as late.
12. A date's own fields replace only what they name. A day ends at the earlier of `dayEnd` and `dayStart` plus `maxMinutesPerDay`.
13. The time budget is documented and measured.

Also decided: a stop's own empty `dates` counts as absent, but an empty `days.dates` returns 400. `strict` keeps its level order above the dates.

## Review findings

An independent review read the branch at `53c63f66d8`. All six findings are fixed.

| # | Finding | State | Test |
| --- | --- | --- | --- |
| 1 | With a fixed end, a more important dated stop was left out while a less important one stayed. | Fixed. The end takes its place first and moves along. Dated stops are also planned level by level now. | `tiered: a fixed end keeps out the least important stop, not one that happens to share its day`; the random test `tiered: lower levels push no stop out…` now has fixed ends and fails on the old code |
| 2 | Reading dates cost stops × dates × days: 13 seconds, then 503. | Fixed with a binary search. The same request takes about 1 second. | `dates are read in time that grows with their number…` |
| 3 | A stop whose dates are all outside the plan got `too-long` or `window`. | Fixed: `date` comes first. | `a stop with no date left says so, whatever else is wrong with it` |
| 4 | A stop that only fits when an earlier stop takes the break was rejected. | Fixed for requests that use a 1.6.0 field. The pinned 1.5.0 replies stayed the same with a fix for everybody, but 4 of 1,200 random 1.5.0 requests did not, so those requests keep their old reply. | `a stop that only fits when an earlier one takes the break is kept` |
| 5 | A long chain of rules with a level for every stop got 503. | Fixed. 200 such stops get a complete plan in about 2 seconds. | `a long chain of rules with a level for every stop gets a plan, never a refusal` |
| 6 | `days.dates: []` fell back to a plan without dates. | Fixed: HTTP 400 with a clear message. | `days.dates needs a free day, and a stop without dates of its own has none` |

- **Where the 503 came from.** The search already stopped at its budget. The refusal came from the work guard that `mapboxOptimize` creates, which counted the whole request and stopped at 5 seconds. It now stops at 285 seconds, just before the host would end the request, or when memory runs out. Test: `a clock that runs out ends the search, never the plan`.
- **The example reply in the API docs** is real output, and a test now compares the two.
- **The two untraced `date-dropped` flags at 40 to 90 stops** were not reproduced one by one. Finding 1 had a second cause that fits them: a less important dated stop changed the packing order of the others. After the fix, with the clock stopped, no violation of rulings 5 or 6 is left in 260 random routes of 40 to 90 stops and 3,796 routes of 3 to 6 stops.
- **On an overloaded machine the clock still causes such flags.** 100 of those large routes ran twice on the real clock at a load of 45 to 85. The first run had 9 flags, 3 of them `date-dropped`; the second had 5, none of them `date-dropped`. In the second run the cause was recorded: every flagged reply had `budgetReached: true`. The same 100 routes are clean with the clock stopped. So rulings 5 and 6 are only certain for a reply without `budgetReached`.

## Measured times

Apple silicon Mac that was also doing other work, `costSource: 'straight'`, three levels, a third of the stops dated, 12 runs for each cell.

| Stops | `tiered` | `prefer` | `strict` | `tiered`, free start | `prefer`, free start | `strict`, free start |
| --- | --- | --- | --- | --- | --- | --- |
| 200 | 0.5 to 0.9 s | 0.7 to 1.3 s | 1.3 to 2.0 s | 0.4 to 0.7 s | 0.8 to 1.3 s | 1.9 to 2.6 s |
| 350 | 0.6 to 1.3 s | 0.7 to 1.4 s | 1.5 to 2.9 s | 0.6 to 1.3 s | 0.7 to 1.4 s | 1.9 to 2.8 s |
| 500 | 0.8 to 1.3 s | 0.8 to 1.1 s | 1.6 to 2.1 s | 1.1 to 1.4 s | 1.1 to 1.6 s | 2.0 to 2.9 s |

`budgetReached` was set in 11 of these 216 runs. 4,000 stops took about 6 seconds.

## Limits

- **It is a heuristic.** Hard rules always hold, but it can miss a way to fit one more stop. Against exhaustive search on 1,501 very small tiered routes, 6 placed fewer stops than possible (1 dated, 5 by level). In none of them did a less important stop push out a more important one.
- **The clock can end the search on a slow server.** The plan is still complete and keeps every hard rule. What is promised about priority, and about which dated stop stays, then only covers what the solver got to compare. `budgetReached: true` says so.
- **One calculation holds its server process until it is done.** For thousands of stops that is several seconds. A comment in `mapbox.ts` names the way out: a worker.

## Checks

- With `main` merged in: `test:maps` 163 of 163, `test:api-capabilities` 240 of 240, lint 0 errors, `typecheck:ratchet` 0.
- `test:maps-built` passes against a built Nitro server with a disposable database: the manifest lists `api.maps` 1.6.0. Its check on `api.things` was out of date on `main` (1.50.0) and now accepts newer compatible versions.
- 3,000 random 1.5.0 requests got replies identical to `main`. This ran before `main` was merged in; `main` had not changed the solver.
- 1,500 random tiered routes without days had no violation.

## Not verified

- `costSource: 'road'` against live Mapbox. The tests use a synthetic provider.
- The deployed preview and production. No request was made to either.
- Times on the Vercel servers. They were only measured on the Mac.
- A client that uses the new fields. This change has no user interface.
