# How good are planned routes?

Measured on 24 December 2026 for the route solver of `POST /api/v1/maps`
`optimize`. The solver is a heuristic: it gives a good plan, not a proven best
one. This page says how far its plans are from good ones, before and after
`api.maps` 1.7.1, and how to measure it again. See [Maps](maps.md) for what the
operation promises.

## Result

176 made-up routes of 20, 51, 100 and 200 stops, planned over working days. The
reference is another search, which gets 18 to 120 seconds for each route. The
solver took about 1 second.

| | Before (1.7.0) | After (1.7.1) |
| --- | --- | --- |
| Working days, all routes together (reference: 2,869) | 3,040 | 2,925 |
| Routes with more days than the reference | 96 | 52 |
| Distance above the reference, median | 5.5% | 2.3% |
| Distance above the reference, worst route | 141.3% | 19.8% |
| Driving time above the reference, median | 4.8% | 2.1% |
| Broken rules | 0 | 0 |

76 of the 176 routes need fewer days than before, and one needs a day more.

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
| Priorities, `prefer` | 290 | 277 | 268 | +11.1% | +4.8% | +19.3% | +16.9% |
| Priorities, `strict` | 312 | 305 | 295 | +3.3% | +1.7% | +28.9% | +6.2% |
| Priorities, `tiered` | 273 | 271 | 269 | +2.6% | +1.3% | +14.3% | +11.8% |
| `tiered`, a day late allowed | 285 | 281 | 275 | +10.7% | +8.5% | +19.7% | +15.2% |
| Windows, dates, rules and `tiered` together | 290 | 281 | 278 | +6.7% | +4.3% | +14.2% | +19.8% |

| Stops | Routes | Days before | Days after | Days, reference | Distance before | Distance after |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 44 | 196 | 190 | 190 | +1.7% | 0.0% |
| 51 | 44 | 434 | 414 | 408 | +5.8% | +1.7% |
| 100 | 44 | 827 | 789 | 775 | +7.8% | +3.5% |
| 200 | 44 | 1,583 | 1,532 | 1,496 | +6.0% | +4.9% |

"Distance" is the median over the routes of a row. A plan with fewer days can
drive a little further, so read days and distance together. In two routes of
each version the solver left out one stop that the reference found room for.

264 other made-up routes, from seeds that nobody looked at while the search was
being changed, agree: 4,563 days before and 4,399 after, and 5.3% less distance.
One of them leaves one more stop out than before: its more important stops need
one day less, which leaves no room for a less important stop with a date.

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
  rest. The total is unchanged.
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
- Above nine stops the reference is not proven to be the best plan. In 6 of the
  176 routes the solver found a better one. The real gap is at least the one shown.
- Not measured: `maxDays`, free days with different hours, `priorityTolerance.minutes`
  and traffic.
- The gap grows with the number of stops, because the search time does not.
- When not all work fits in the free days, a stop can still be on a later day while
  an earlier free day is empty: in 133 of 1,500 small random plans, against 119
  before.
