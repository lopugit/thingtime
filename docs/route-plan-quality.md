# How good are planned routes?

Measured on 24 December 2026 for the route solver of `POST /api/v1/maps`
`optimize`. The solver is a heuristic: it gives a good plan, not a proven best
one. This page says how far its plans are from good ones, before `api.maps` 1.7.1
and in 1.7.2, and how to measure it again. See [Maps](maps.md) for what the
operation promises.

## Result

176 made-up routes of 20, 51, 100 and 200 stops, planned over working days. The
reference is another search, which gets 18 to 120 seconds for each route. The
solver took about 1 second.

| | Before (1.7.0) | After (1.7.2) |
| --- | --- | --- |
| Working days, all routes together (reference: 2,869) | 3,040 | 2,928 |
| Routes with more days than the reference | 96 | 53 |
| Distance above the reference, median | 5.5% | 2.2% |
| Distance above the reference, worst route | 141.3% | 19.8% |
| Driving time above the reference, median | 4.8% | 2.1% |
| Broken rules | 0 | 0 |

74 of the 176 routes need fewer days than before, and one needs a day more.

This holds for requests that use a schedule field: listed free days
(`days.dates`), dates on stops, or `priorityMode:'tiered'`. Requests without one
were promised the replies of 1.5.0, so they still get the older search. To get
the better plans, list the free days instead of sending `startDate` and
`skipWeekdays`.

## By kind of route

Each row has 16 routes: four sizes, two layouts and two seeds.

| Kind | Days before | Days after | Days, reference | Distance before | Distance after | Worst before | Worst after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Start point, no other rules | 275 | 267 | 262 | +3.6% | +1.4% | +7.1% | +5.3% |
| No start point | 267 | 227 | 222 | +26.4% | +4.5% | +141.3% | +17.0% |
| Fixed last stop | 222 | 213 | 210 | +5.0% | +1.2% | +9.8% | +7.7% |
| Arrival windows on a quarter | 274 | 268 | 265 | +4.8% | +2.8% | +13.1% | +10.7% |
| Must-do dates on one in seven | 281 | 272 | 267 | +8.4% | +0.9% | +17.5% | +10.3% |
| "This stop before that stop" rules | 271 | 263 | 258 | +3.8% | +1.2% | +8.8% | +6.6% |
| Priorities, `prefer` | 290 | 280 | 268 | +11.1% | +6.1% | +19.3% | +17.7% |
| Priorities, `strict` | 312 | 305 | 295 | +3.3% | +1.7% | +28.9% | +6.2% |
| Priorities, `tiered` | 273 | 271 | 269 | +2.6% | +1.3% | +14.3% | +11.8% |
| `tiered`, a day late allowed | 285 | 281 | 275 | +10.7% | +8.5% | +19.7% | +15.2% |
| Windows, dates, rules and `tiered` together | 290 | 281 | 278 | +6.7% | +4.3% | +14.2% | +19.8% |

| Stops | Routes | Days before | Days after | Days, reference | Distance before | Distance after |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 44 | 196 | 190 | 190 | +1.7% | 0.0% |
| 51 | 44 | 434 | 415 | 408 | +5.8% | +1.7% |
| 100 | 44 | 827 | 790 | 775 | +7.8% | +3.6% |
| 200 | 44 | 1,583 | 1,533 | 1,496 | +6.0% | +4.9% |

"Distance" is the median over the routes of a row. A plan with fewer days can
drive a little further, so read days and distance together. In two routes of
each version the solver left out one stop that the reference found room for.

264 other made-up routes, from seeds that nobody looked at while the search was
being changed, agree: 4,563 days before and 4,399 with 1.7.1, and 5.3% less
distance. One of them leaves one more stop out than before: its more important
stops need one day less, which leaves no room for a less important stop with a
date. Which routes leave more or fewer stops out depends on the sample. In 1,185
small random requests with 1.7.1, 13 left out more than before and 63 fewer.

## Too few free days

The routes above have enough days. When the days are too few, somebody stays out,
and with priorities that should be the least important stops. This is `prefer`
with free days for nine tenths of the work. Seven in ten stops have a priority.
Each number counts stops left out.

| Routes | Version | Priority 1 | Priority 2 | Priority 3 | No priority |
| --- | --- | --- | --- | --- | --- |
| 16, seeds 1 and 2 | 1.7.0 | 0 | 1 | 1 | 135 |
| | 1.7.1 | 4 | 13 | 17 | 83 |
| | 1.7.2 | 0 | 1 | 1 | 128 |
| | reference | 0 | 0 | 0 | 73 |
| 96, seeds 3 to 14 | 1.7.0 | 2 | 9 | 37 | 1,043 |
| | 1.7.1 | 23 | 136 | 219 | 553 |
| | 1.7.2 | 1 | 9 | 34 | 991 |

The 16 routes have 20 to 200 stops and the 96 have 51 to 200. In 1.7.1 the long
route got a tenth of its search, and with priorities its order decides who stays
out. The routes above did not show that. From about 150 stops on, priority 1
stops stayed out for less important ones.

With enough days, 1.7.2 does priority 1 stops earlier than 1.7.1, and later than
1.7.0, which needs more days. For 8 routes of 200 stops with a priority on every
stop, that is on average day 6.2 with 253 days (1.7.0), day 7.4 with 241 days
(1.7.1) and day 6.5 with 243 days (1.7.2).

## One day

A plan of one day is one route. On 6 routes of 100 stops, `tiered` without `days`
or with one listed day drove 1.6% further than the same route without days in
1.7.1, and 5.1% in the worst case. In 1.7.2 that is 0.2% and 0.8%.

## Full days first

`days.fill:'front'` (1.8.0) moves stops to earlier days until none fits there any
more, so a short day is normally the last one ([rule](maps.md#full-days-first-apimaps-180)).
These are 16 made-up routes of 51 stops in each row, seeds 1 to 8 in both layouts,
where 70% of the stops have a priority. Each cell shows `driving` / `front`, added up
over the 16 routes. Free time is what is left of the working hours on every day but
the last.

| Listed free days | Days | Driving, hours | Free time before the last day, hours | First days that end before 11:00 | Time, median |
| --- | --- | --- | --- | --- | --- |
| `prefer`, start point | 168 / 163 | 648.5 / 636.1 | 66.1 / 39.8 | 0 / 0 | 0.7 s / 1.2 s |
| `prefer`, no start point | 133 / 133 | 346.8 / 350.6 | 57.6 / 29.4 | 0 / 0 | 0.7 s / 1.1 s |
| `strict`, start point | 171 / 169 | 617.5 / 627.6 | 133.7 / 81.5 | 1 / 0 | 0.4 s / 0.9 s |
| `strict`, no start point | 145 / 144 | 373.7 / 384.9 | 128.0 / 83.1 | 1 / 0 | 0.4 s / 1.2 s |
| `tiered`, start point | 159 / 159 | 572.6 / 581.2 | 74.6 / 43.4 | 0 / 0 | 0.4 s / 1.0 s |
| `tiered`, no start point | 142 / 142 | 395.6 / 406.4 | 78.4 / 47.5 | 0 / 0 | 0.4 s / 1.2 s |

| `startDate` instead of `dates` | Days | Driving, hours | Free time before the last day, hours | First days that end before 11:00 | Time, median |
| --- | --- | --- | --- | --- | --- |
| `prefer`, start point | 172 / 165 | 656.9 / 648.7 | 84.7 / 37.6 | 0 / 0 | 0.4 s / 0.8 s |
| `prefer`, no start point | 150 / 143 | 470.6 / 446.3 | 81.3 / 34.1 | 0 / 0 | 0.6 s / 0.9 s |
| `strict`, start point | 176 / 169 | 629.2 / 626.3 | 153.8 / 81.6 | 0 / 0 | 0.4 s / 0.8 s |
| `strict`, no start point | 170 / 163 | 552.2 / 554.0 | 168.3 / 82.1 | 1 / 0 | 0.4 s / 0.8 s |

Per group, `front` drives between 5% less and 3% more, and leaves 35% to 58% less
free time before the last day. `strict` keeps the most, because a less important
stop has to wait for every more important one. No plan broke a rule. For
`tiered` that includes the best places of the plan without `fill`.

```sh
npm --prefix remix run benchmark:route-quality -- --fill
npm --prefix remix run benchmark:route-quality -- --fill --unlisted
```

Longer routes with listed free days, start point: 6 routes of 200 stops
(`--sizes 200 --seeds 3`) and 2 of 1,000 (`--sizes 1000 --seeds 1`).

| Stops | Days | Driving, hours | Free time before the last day, hours | Time, median |
| --- | --- | --- | --- | --- |
| 200, `prefer` | 213 / 211 | 714.8 / 707.3 | 67.4 / 42.2 | 0.6 s / 1.0 s |
| 200, `strict` | 233 / 230 | 796.9 / 806.7 | 143.7 / 86.3 | 0.9 s / 1.8 s |
| 200, `tiered` | 211 / 211 | 721.5 / 725.7 | 63.9 / 49.8 | 0.6 s / 1.6 s |
| 1,000, `prefer` | 354 / 352 | 1,225.9 / 1,219.8 | 74.4 / 57.1 | 1.3 s / 1.9 s |
| 1,000, `strict` | 368 / 364 | 1,240.9 / 1,241.4 | 145.1 / 97.7 | 2.1 s / 2.8 s |
| 1,000, `tiered` | 339 / 338 | 1,052.5 / 1,053.2 | 83.3 / 72.3 | 1.2 s / 2.5 s |

## What changed in the solver

- **Ruin and recreate.** Moving and swapping stops ends where no small step
  helps. The search now goes on from there: it takes neighbouring runs of stops
  out of a few days and puts each back where it costs least. First it tries to do
  without a whole day, then to drive less. It sometimes accepts a longer plan, and
  less and less often (simulated annealing).
- **A central start.** Without a start point the first stop of the plan is where
  every day begins. The solver compared starts only when a stop had a window. Now
  it always does, those closest to everybody first.
- **Work goes to the days.** The order of one long route only suggests which
  stops belong together, so it gets 0.15 seconds instead of 1.5. The days get the
  rest. The total is unchanged. From 1.7.2 on this does not apply with priorities
  in `prefer` mode, where that order decides who stays out, or when there can only
  be one day, which is that route.
- **Whole days change places (1.7.2).** In `prefer` mode a day with more important
  stops goes before one with less important stops when that lowers the cost.
  Moving a few stops at a time does not get there.
- **One clock.** The search is counted as work, and the clock only stops a slow
  server. That clock now covers the whole search instead of each part. In a test
  with 32 routes on a server three times slower than the test machine, the clock
  ended 3 searches; before, it ended 21. So more replies are repeatable.

The random choices use a fixed seed, so the same request still gives the same plan.
A level of a `tiered` plan still never depends on a less important one.

## How it is measured

```sh
npm --prefix remix run benchmark:route-quality -- --sizes 20,51,100,200 --seeds 2 \
  --references /tmp/references.json --out /tmp/results.json
```

The first run makes the references, which takes about three hours of processor
time. Later runs with the same file take about a minute. `--solver` measures
another version of `mapbox.ts`, `--check` tests the reference, and the head of
`remix/scripts/route-quality/benchmark.ts` lists all options. The benchmark is a
development script: it is not in the server bundle or in `test:maps`.

- **Routes.** Seeded and made up, shaped like the work of somebody who drives to
  jobs of 30 to 120 minutes: towns of different sizes, either in a suburban area
  of about 36 by 36 km or a region of 220 by 160 km. Days last from 07:00 to 17:00
  with a break of 30 minutes, and weekends are skipped. Roads are made up as well:
  a detour of a fifth to a half, and faster on longer drives.
- **Reference.** `reference.ts` is written from [Maps](maps.md) and shares no code
  with the solver. Up to nine stops it is exact. Above that it is ruin and recreate
  for 18 seconds of processor time (20 stops) to 120 seconds (200 stops).
- **Rules.** The independent verifier of the test suite checks every plan of both,
  including what `tiered` promises to more important stops.
- **Score.** Stops left out by importance, then days with work, then cost. The
  cost is driving time plus what waiting and late priorities cost.

## Limits

- The roads are made up. Real roads have rivers and one-way streets.
- Above nine stops the reference is not proven to be the best plan. In 5 of the
  176 routes the solver found a better one. The real gap is at least the one shown.
- When the free days are too few, the solver leaves out more stops than needed:
  128 stops without a priority, where the reference leaves out 73.
- Not measured: free days with different hours, `priorityTolerance.minutes` and
  traffic.
- The gap grows with the number of stops, because the search time does not.
- When not all work fits in the free days, a stop can still be on a later day while
  an earlier free day is empty: in 133 of 1,500 small random plans, against 119
  before.
