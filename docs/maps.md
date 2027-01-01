# Editable maps and routing

`tt-mapbox` is a map viewport primitive, usable in a saved Component or an
individually editable Builder element. Headings, fields, route cards and actions
remain ordinary blocks beside it. Application pages, schemas and Actions are
private saved Things; the framework does not install a hardcoded route app.

The viewport can load `favouritesSource` and `routeSource` from saved read
Actions using the normal viewer/shared authorization boundary. Both use
`{action,inputs}`; inputs can reference the page query. Each Action returns
`items` and an optional `nextCursor`, accepted back as the next `cursor` input.
The map follows all pages, deduplicates stable record IDs and refuses repeated
cursors. It does not impose a catalogue-size limit. Each validated page publishes progressively while subsequent pages load.
A failed page shows an inline error; a permission refusal clears protected
results. Account, Character, origin and target changes fence late responses. Any page marked `cache:'no-store'` makes the whole source
result nonpersistent.

Favourites may provide `{id,label,coordinates:[longitude,latitude]}` records or
saved Things with `crystal.title`, `crystal.longitude` and `crystal.latitude`.
They display as teal pins. Route sources additionally return
`points:[{id,label,coordinates}]`, displayed as coral numbered stops while
favourites remain visible. `showFavourites:false` (or query string `"false"`)
hides favourites without clearing route stops. Fitting prioritizes the selected
route; selection-only changes preserve the current camera and Mapbox instance.
`onSelectQuery` and `onRouteSelectQuery` name page-query parameters for marker
selection, preserving the other current parameters. Optional
`onSelectQueryParams` and `onRouteSelectQueryParams` apply additional scalar
query values atomically with selection, for example to open the appropriate
list tab. Bind the corresponding collection’s `selectedKey`, `itemKey` and
`revealSelected` to reveal the actual row, including a row on another page. `selectedFavouriteId` and
`selectedRoutePointId` highlight their respective pins. `focusPoint` and
optional `focusZoom` focus a chosen coordinate without rebuilding the map.

Bind a live optimization result to `transientRoute`, with `routeId` set to the
selected route ID (or use `routeSource.inputs.routeId`). Only a matching
`transientRoute.routeId` can supply its `geometry` and `orderedStopIds`; switching
routes clears the previous line and optimization order immediately. Route
selection itself shows saved stop pins without making a Navigation request.
An explicit optimization displays the real provider line. This result remains
in the page runtime, outside saved Things and persistent source caches.

`height` accepts positive pixel numbers and simple CSS lengths such as
`100%`, `80dvh` or `calc(100dvh - 64px)` for map-first layouts. The existing
container observer resizes the canvas as editable drawers and responsive panels
change its size. Mapbox attribution and controls remain visible.

Keep the persistent viewport outside source-bound subtrees: those intentionally
reset local drafts on query navigation. `PageActionSurface` supplies the live
page's `query`, `last`, `viewer` and `page` bindings to ordinary editable blocks,
so an unconditional map does not need a source wrapper. Place route-bound forms
and record panels in their own source subtrees. Inert Builder previews retain
their inherited inspection scope and do not execute the sources.

Builder edits every element of a Component in place (Expand into editable blocks was retired on 18 December 2026; pages expanded earlier keep the blocks described here). Expansion converted guarded `tt-form`, `tt-select`,
`tt-style`, `tt-change`, `tt-mapbox`, `tt-collection` and repeated `ttEach` nodes
into normal nested blocks. Each form field, button and repeated-card template
child keeps its own selection identity. Expansion retains the Component's source
Action and arguments; saving these intrinsic blocks negotiates `api.things`
1.44.0 and, for updates, `api.things-update` 1.14.0.

## Provider contract

Negotiate origin-scoped `api.maps` before `POST /api/v1/maps`.
Every operation uses the current full-account session and an owned `vaultId`.
Never put an API token in a saved page, Action, query string or source file.
Since 1.12.0 `suggest`, `optimize` and `lines` take an optional `provider`; see
[Providers whose results may be saved](#providers-whose-results-may-be-saved-apimaps-1120).
Without it, every request goes to Mapbox and gets the answer it got before.

- `browser-config`: returns only a public Mapbox `pk` token for the SDK.
  Secret `sk` tokens are refused. The map retains this only in component memory.
- `suggest`: `query`, optional `autocomplete` (defaults to `true`), `permanent`
  and `expectedId`. Set `autocomplete:false` for a complete address. Suggestions
  include allowlisted `featureType`, `accuracy`, and `matchCode` metadata when
  supplied by the provider; absence is unknown, never proof of an exact match.
  The saved app decides how to present or select ambiguous candidates.
- `suggest` also takes two optional inputs since 1.4.0. `country` is one
  two-letter ISO 3166-1 code or a list of them, and only returns results from
  those countries. `proximity` is `{lat,lng}` and ranks nearby results first.
  They apply to `query` and to every entry of `queries`. Null and empty strings
  count as absent; other invalid values return 400 naming the field. Repeat the
  same values on the permanent lookup, so the selected result still matches.
- For multiple address lookups, `suggest` accepts `queries:[{id,query,expectedId?}]`
  instead of `query`, returning `results:[{id,suggestions}]` in caller order.
  IDs must be unique. Repeated address strings share a provider lookup, and the
  adapter processes requests in chunks of 50; that is not a catalogue limit.
  Cancellation, a failed chunk or an incomplete provider reply cannot return a
  successful partial batch. Provider billing still applies to each unique query.
- Search results are temporary. To save a selected geocode, send its full
  address with `permanent:true` and the exact `expectedId` (on every batch entry).
  Permanent lookup disables autocomplete; any changed selected match fails
  closed. Permanent Geocoding entitlement, billing and provider conditions apply.
- `optimize`: `stops` of `{id,coordinates:[longitude,latitude]}`, `profile`
  (`driving`, `driving-traffic`, `walking`, `cycling`) and `roundtrip`.
  Two or more stops, with no maximum. By default the first stop stays first,
  and a non-roundtrip also keeps the last stop last. Up to 12 stops without
  constraints use Mapbox Optimization v1; see
  [Route ordering](#route-ordering-with-constraints-apimaps-130) for the rest.
  The result has `orderedStopIds`, GeoJSON `geometry`, `distanceMeters`,
  `durationSeconds` and `cachePolicy:'transient'`.
- `lines`: `paths` of `{id,coordinates:[[longitude,latitude],...]}` that are
  already in order, and `profile`. Returns one road line for each path; see
  [Road lines](#road-lines-for-paths-in-order-apimaps-1110).

Provider destinations are fixed HTTPS origins in the code, one for each
provider; redirects, arbitrary URLs and caller-supplied headers are refused. Failures never expose tokens or
upstream bodies. Responses are private/no-store. Browser programs must avoid
source-result persistence for temporary geocodes and optimization output.

## Route ordering with constraints (api.maps 1.3.0)

`optimize` orders any number of stops. Every field here is optional; null and
empty values count as absent.

| Field | Meaning |
| --- | --- |
| `stops[].priority` | Whole number from 1; lower is earlier. Absent means none. |
| `stops[].serviceMinutes` | Time spent at the stop. |
| `stops[].bufferMinutes` | Slack after the stop, before leaving. |
| `stops[].window` | Arrival window `{start?, end?}` as `HH:MM`. Arriving early waits until `start`; arriving after `end` is late. |
| `rules` | `[{before, after}]` stop IDs; `before` is always visited first. |
| `departAt` | Route start, `08:00` by default. |
| `priorityMode` | `prefer` (default) pulls prioritised stops earlier as a soft cost. `strict` finishes each priority level before the next, then the rest. `tiered` (1.6.0) plans level by level; see [priority levels](#priority-levels). |
| `costSource` | `road` (default) or `straight`. |
| `fixedStart`, `fixedEnd` | Keep the first or last requested stop in place. `fixedStart` defaults to true, `fixedEnd` to true unless `roundtrip`. |

More than 12 stops, or any of these fields, selects Thingtime's own solver
(`api/utils/maps/routeOrder.ts`, `solver:'thingtime-route-order'`). Other
requests still use Mapbox Optimization v1 (`solver:'mapbox-optimization-v1'`),
whose reply has no schedule.

The solver adds to the reply:

- `schedule:[{id, arrive, start, depart, waitMinutes, lateMinutes, travelMinutesFromPrevious, distanceMetersFromPrevious}]` in visiting order.
- `legs:[{from, to, travelMinutes, distanceMeters}]`, including the leg home of a roundtrip.
- `totals:{travelMinutes, serviceMinutes, bufferMinutes, waitMinutes, lateMinutes, finish, distanceMeters}`. `finish` is the return to the start for a roundtrip, otherwise the departure from the last stop.
- `violations:[{type:'window', stopId, lateMinutes}]`, `costSource` and `solver`.

Clock times keep counting past midnight: `25:10` is 01:10 the next day. Window
times accept the same form. Clock times round to the minute and minute values
to a tenth. `distanceMeters` and `durationSeconds` cover travel only and
come from the same travel table as the schedule.

Rules and strict priorities always hold. Unknown stop IDs, loops, and rules
that contradict a fixed end or a strict priority return 400 naming the stops.
There is one exception: a start that the solver picks itself
(`fixedStart:false`) can have a day of its own, because of its dates or its
window. In `strict` mode it can then come after stops of a less important level.
Windows are soft: the search strongly avoids lateness and reports what remains.
The solver is a heuristic (nearest-neighbour start, 2-opt, Or-opt, then seeded
restarts), so it returns a good order rather than a proven optimum. Its time
budget bounds improvement only: every stop is placed first, however many there
are. `budgetReached: true` in the reply means that a slow server ended the
improvement early (see [time budget](#time-budget)). Without it, the same request
and travel times give the same order.

Results are stable for ties. An input order that is already as good comes back
unchanged, so optimising `orderedStopIds` again returns the same order. Stops
at identical coordinates keep their input order unless a rule, a priority, a
fixed end, a window or extra waiting makes another order better.

`straight` uses great-circle distance × 1.3 at 40 km/h driving, 30 km/h
driving-traffic, 4.8 km/h walking or 15 km/h cycling. It calls no provider and
needs no `vaultId`; its line joins the stops directly. A `road` failure is
returned as an error and never switches to `straight`.

### Working days (api.maps 1.5.0)

An optional `days` object on `optimize` splits the route into days. Each day
leaves from the start point, unless the day before it
[stays where it ended](#going-on-from-the-last-stop-apimaps-1100). It also selects
Thingtime's own solver.

| `days` field | Meaning |
| --- | --- |
| `dayStart` | `HH:MM`; defaults to `departAt`, and replaces it when both are sent. |
| `dayEnd` | `HH:MM`, after `dayStart` and at most 24 hours later. |
| `maxMinutesPerDay` | Longest day, up to 1440. With `dayEnd`, the earlier bound applies. One of the two, or `windows`, is required. |
| `windows` | Several working windows a day, instead of the three fields above: see [several windows a day](#several-windows-a-day-apimaps-190) (1.9.0). |
| `breakMinutes` | One break per day, inside the hours. It follows the first stop finished in the second half of the available day, or the last stop of a shorter day. |
| `returnToStart` | Drive back each day, inside the hours. Defaults to `roundtrip`. |
| `maxDays` | Most days to use. Absent means no limit. |
| `fill` | `driving`, the default, or `front`: see [full days first](#full-days-first-apimaps-180) (1.8.0). |
| `continueFromLastStop` | `true`, or a list of day numbers: see [going on from the last stop](#going-on-from-the-last-stop-apimaps-1100) (1.10.0). |
| `startDate`, `skipWeekdays` | `YYYY-MM-DD` and weekday numbers, 0 (Sunday) to 6. They only label days with dates; `skipWeekdays` does nothing without `startDate`. |

The reply adds:

- `days:[{index, date?, stopIds, start, end, travelMinutes, serviceMinutes, bufferMinutes, waitMinutes, distanceMeters, break?:{start,end}, geometry}]`. `index` counts from 0. `start` is when the day begins and `end` is when it is over, including the drive back. `geometry` is that day's own line.
- `day` on every `schedule` and `legs` entry. Times are within that day.
- `unassigned:[{stopId, reason}]`.

| `reason` | The stop is left out because |
| --- | --- |
| `too-long` | Its drive, service, buffer and the break are longer than a day. |
| `window` | Its arrival window cannot be met inside the hours when it is the only stop of a day. |
| `rule` | A stop that must come before it is unassigned. |
| `max-days` | It did not fit in `maxDays` days, or on the listed free days. |
| `date` | None of its dates is a day of the plan, or it has no room on them (1.6.0). |

Every stop is in exactly one day or in `unassigned`. The start stop is visited
once, on day 0; later days only leave from it. `orderedStopIds`, `totals` and
the top-level distances cover the placed stops of all days, and `totals.finish`
is the end of the last day. Without `returnToStart`, the top-level `geometry`
jumps from one day's last stop to the start point, so draw `days[].geometry`.

Rules, strict priorities and a fixed end hold across days: `before` is on an
earlier day, or earlier the same day. A fixed end is the last stop of the last
day. Arrival windows apply on whichever day the stop lands and are hard here: a
stop that would be late moves to another day. With `fixedStart:false` the solver
picks one start point and uses it for every day. When stops have windows it
compares first plans from several starts (every possible one up to
about 95 stops, a few likely ones beyond that), so a start that opens late does not hold up the first day.

With `maxDays`, a fixed end keeps its place: stops before it are left out to
make room, unless a rule needs them first or the start stop leaves too little
time. In `strict` mode, once a stop is left out for `max-days`, no stop of a
less important level is placed. In `prefer` mode priorities stay a soft pull,
so a prioritised stop can still be left out while others are placed.

`routeDays.ts` orders the whole route first, cuts it where a day is full, then
moves and swaps stops between days and reorders each day while that lowers the
cost. It never drives more than that first cut, unless soft priorities or
windows ask for it. See [time budget](#time-budget).

A request with a [schedule field](#free-days-must-do-dates-and-priority-levels-apimaps-160)
gets a more thorough search from 1.7.1 on. It goes on from that plan by taking
runs of stops out and putting them back where they cost least, first to do
without a day and then to drive less. Without a start point it also compares
starts, those closest to every stop first. On made-up routes this needs 4 percent
fewer days, and it halves the distance above a much longer search; see
[how good are planned routes](route-plan-quality.md). To get it, list the free
days in `days.dates` instead of sending `startDate` and `skipWeekdays`.

With soft priorities the order of the whole route decides which stops stay out
when the days are too few. From 1.7.2 on it is searched as long as before 1.7.1,
and whole days change places when that brings important stops forward.

### Full days first (api.maps 1.8.0)

By default the solver uses as few days as it can and then drives as little as it
can. It does not mind which day is short, so the first day can hold a single
job. `days.fill:'front'` asks for full days from the first one on, with a short
day, if there is one, at the end.

The rule: the solver first makes the plan it gives without `fill`, and then
moves stops to earlier days until no single stop of a later day fits into an
earlier day that has work. A stop fits when it has a place somewhere in the order
of that day, travel, stop time, break and drive back included, and both days still
keep every rule: hours, dates, arrival windows, `rules`, the start and the end,
and the priorities. The result never has more days than the plan without `fill`,
and never leaves out more, or more important, stops. Among the full plans it finds
it takes the one with the lowest cost, which is mostly driving. The same request
gives the same plan.

- Only one stop at a time is tried, and the other stops of the day stay in their
  order. Changing two days completely could sometimes still save some room.
- A day can end early when no stop of a later day fits any more. With dates,
  `strict` priorities or long drives that can still be hours. In `strict` mode a
  less important stop waits until every more important one has been done.
- `tiered` keeps its promise: the best place of a stop is the one it has in the
  plan without `fill`, and `priorityDelay` counts from there. A less important
  stop moves forward only when that delays no more important one past it.
- A listed free day without work stays empty when using it would take a day more.
- `driving` and `front` give a reply with the same fields. `driving`, or no
  `fill`, is the reply of 1.7.2. Another value returns 400.
- A client must negotiate `api.maps` 1.8.0 before it sends `fill`: an older server
  ignores the field.

What it costs: on made-up routes of 51 stops, `front` drove between 5% less and 3%
more, left 35% to 58% less free time before the last day, and took about twice as
long to calculate. [How good are planned routes](route-plan-quality.md#full-days-first)
has the numbers.

### Several windows a day (api.maps 1.9.0)

`days.windows` lists the working windows of a day, for example a morning and an
evening:

```json
{
  "windows": [{ "start": "07:00", "end": "11:00" }, { "start": "16:00", "end": "19:00" }],
  "dates": ["2027-01-04", { "date": "2027-01-05", "windows": [{ "start": "08:00", "end": "12:00" }] }]
}
```

The rule: every drive, every stop with its buffer, the break and the drive back
happens inside a window, and none of them is split between two windows. What does
not fit into the rest of a window begins in the first later window that has room
for it. The time between two windows is off. A drive can end one window and its
stop begin the next.

- The drive back waits as well: when a stop ends at 10:34 and the drive back takes 34
  minutes, a window until 11:00 is too short, so it begins at 16:00. The solver uses
  as few days as it can and then drives as little as it can, and does not count
  where somebody spends the time off.
- `windows` replaces `dayStart`, `dayEnd` and `maxMinutesPerDay`. Sending `windows`
  with one of them, in `days` or in one entry of `days.dates`, returns 400. An
  entry with `windows` replaces the hours of `days` for its date, and an entry with
  one of the three fields replaces the `windows` of `days`; it then needs a `dayEnd`
  or `maxMinutesPerDay` of its own. `departAt` is not used.
- The list may be in any order and needs at least one window. Windows may touch but
  not overlap. The first starts before 24:00, and all of them together span at most
  24 hours, so `25:00` is one in the morning. Anything else returns 400. One window
  is the same as `dayStart` and `dayEnd`.
- `breakMinutes`: time off of at least that long is the break, and the day gets no
  other. When all time off is shorter, the break is planned as on any day: after
  the first stop finished in the second half of the time from the first start to the
  last end, inside a window. Then `days[].break` is in the reply.
- The arrival window of a stop holds for the moment its work starts: a stop that is
  reached in time, but cannot start before its window closes, goes to another day.
- A stop is `too-long` when its drive, its work or the drive back does not fit into
  any window of a day.
- With `fill:'front'` a stop fits into an earlier day when one of its windows has room
  for it, so a day can keep time at the end of a window that no stop fits into.
- The reply has the same fields. `days[].start` is the start of the first window,
  and `end` is when the day is over. `waitMinutes` and `freeMinutes` count working
  time only, so they leave out the time off. Between two stops, `arrive` can be
  later than `depart` plus the drive, because the drive waited for the next window.
- A client must negotiate `api.maps` 1.9.0 before it sends `windows`. An older
  server ignores them, and returns 400 when there are no other hours.

### Going on from the last stop (api.maps 1.10.0)

`days.continueFromLastStop` is for a trip: somebody sleeps near the last stop of a
day and goes on from there. It is `true` for every day, or a list of day numbers
counted from 0, the `index` of a day in the reply.

```json
{ "dayStart": "08:00", "dayEnd": "18:00", "continueFromLastStop": [0, 1] }
```

With this list, days 0 and 1 end at their last stop, day 1 starts at the last stop of
day 0 and day 2 at the last stop of day 1. Day 2 is not listed, so it drives back,
and day 3 leaves from the start point again.

- A listed day only stays when a later day has stops. The last day with stops ends as
  `returnToStart` says, also when it is listed. Listing it is no error.
- A day that is not listed ends as `returnToStart` says, and the next one leaves from
  the start point.
- A listed day without stops passes its own start on.
- With `returnToStart` on, a day that stays is followed by the drive home on the
  first later empty day that is not listed and whose hours can hold that drive. That
  day then has a leg, but no break. When no such day comes before the next day with
  stops, there is no drive home in between: the next day with stops starts at the
  stop where the staying day ended (its answer carries `from`, as after an ordinary
  night). A plan is never cut short only because an empty day is too short for the
  drive home. Before 1.11.1 it was, and the stops after that day came back as
  `max-days` or `date`.
- When all stops fit without going past a short day, no day ends farther out only to
  save a drive home. The search first plans as if the first empty day that is not
  listed must hold the drive. Only when that leaves stops out does it plan again and
  go past the short days, and it keeps that plan when it places more stops.
- Numbers of days that are not used are ignored. `false`, an empty list or no field
  is the reply of 1.9.0. Anything else returns 400.
- It works with `fill`, `windows`, `startDate`, `dates`, priorities, dates on stops,
  `rules` and a fixed end. One combination returns 400: a list, dates on stops, and
  no `days.dates`. List the free days there, or send `true`.
- With a list, every day up to the last used one is in `days`, also a day without
  stops, so `index` always is the number in the list.
- A stop can be reached that is too far away for a day of its own from the start
  point. It is still `too-long` when no day of the plan comes close enough. The
  search does not look at every plan: against every possible plan of five stops,
  none of 3,000 left a stop out that had a place, 10 had one day more than needed and
  the others drove 0.01% more.
- As few days as possible still comes first, and then as little driving.

The reply adds one field: `days[].from`, the ID of the stop where the day starts, only
on a day that does not start at the start point. Beside that:

- A day that stays has no `legs` entry back to the start point, and `days[].end` is
  when its last stop is done. Its `geometry` ends there.
- The first `legs` entry of the next day leaves from that stop, and so do
  `travelMinutesFromPrevious` and `distanceMetersFromPrevious` of its first
  `schedule` entry and the `geometry` of the day.

A client must negotiate `api.maps` 1.10.0 before it sends the field: an older server
ignores it, and every day starts at the start point.

### Free days, must-do dates and priority levels (api.maps 1.6.0)

All of these fields are optional additions to `optimize`. A request without them
gets the reply that 1.5.0 gave.

#### Free days

`days.dates` lists the days you are free, in any order and any number. It
replaces `startDate` and `skipWeekdays`; sending both returns 400. An entry is
`"YYYY-MM-DD"`, or an object that changes the hours of that date only:

```json
{
  "dayStart": "08:00", "dayEnd": "17:00", "breakMinutes": 30,
  "dates": ["2027-01-01", { "date": "2027-01-02", "dayEnd": "13:00" }, "2027-01-07"]
}
```

An entry may set `dayStart`, `dayEnd`, `maxMinutesPerDay` and `breakMinutes`, or
[`windows`](#several-windows-a-day-apimaps-190) instead of the first three. A
field it leaves out keeps the value from `days`. A day ends at the earlier of
`dayEnd` and `dayStart` plus `maxMinutesPerDay`. With `maxDays`, only the
earliest dates are used. A repeated or invalid date returns 400, and so does an
empty list: a plan needs at least one free day. Leave `dates` out to plan without
dates.

The days are used from the first one on. A free day without stops is returned
with an empty `stopIds`, but only before a day that has some.

#### Must-do dates

| `stops[]` field | Meaning |
| --- | --- |
| `dates` | The stop is done on one of these dates. An empty list counts as absent, unlike an empty `days.dates`. |
| `earliestDate`, `latestDate` | Not before, and not after, this date. |

The fields combine, and each counts on its own. They need `days.dates` or
`days.startDate`, and a fixed start or end cannot have them; otherwise the reply
is 400. They are hard: a stop is never put on another date. When no allowed date
is a day of the plan, or the allowed days are full, the stop is `unassigned`
with reason `date`, also when it is too long or its window is closed. Two stops whose rule contradicts their dates return 400.

With `startDate`, a stop can have a date far ahead. Working days without stops
are then left out of `days`, so read the `date` of a day instead of counting
`index`. With `fixedStart:false` a stop with dates can be the start point; it is
visited on its own day, and earlier days only leave from it.

#### Priority levels

`priorityMode:'tiered'` fills the days level by level: priority 1, then 2, and so
on, then the stops without a priority. A less important stop may share a day with
more important ones, also between two of them. It never pushes one out of the
plan, and never past its best place by more than `priorityTolerance` allows.

The best place of a stop is the one it has in a plan without the less important
stops. Stops that a rule puts before it, and all stops with dates, are part of
that plan.

| `priorityTolerance` field | Meaning |
| --- | --- |
| `days` | How many free days later a more important stop may end up. 0 by default. It counts the days of the plan: with 1 January and 1 March free, one day later is 1 March. |
| `minutes` | How many minutes later it may be reached on the day of its best place. Absent means any delay inside that day. It does not apply once the stop is on another day. |

- Must-do dates come before every priority. A stop with dates keeps its date even
  when a priority 1 stop without dates then moves to another day or has no room.
  When two stops with dates cannot both fit, the more important one stays.
- The tolerance is also used when it is the only way to find room for a stop.
- A rule that puts a less important stop before a more important one is fine
  here. The first one is planned early, together with the stop that waits for it.
  When the two do not fit, it goes back to its own level.
- The start point, and a fixed end, are planned with the first level. When there is
  no room for the end, the least important stop stays out: one without dates
  first, then the one with dates that has the least important level. An end that
  a rule puts after a less important stop is planned together with that stop.
- Without `days` the route is one long day. `priorityTolerance.minutes` applies
  and `days` does nothing. Windows are soft there, as in the other modes: a
  stop can be late, and `violations` lists it.

In `strict` mode the order of the levels comes before the dates: levels still
come one after another across the days, so a stop whose dates do not agree with
that is left out with reason `date`. In `prefer` mode stops with dates are placed
first, then the others.

A stop may only fit when another one takes the break of the day before it: a
visit at 13:20 on a day that ends at 14:35, for example. A request with one of
the fields of this section gets such a stop planned. One without them still gets
it back as `unassigned`, as in 1.5.0.

#### Reply

- `date` on every `schedule` entry of a request that uses one of these fields,
  when the days have dates.
- `freeMinutes` on every `days` entry of such a request: working time left over.
- `priorityDelay:{days, minutes}` on a `schedule` entry that less important stops
  made later than its best place. Absent when there is no delay. `minutes` is 0
  when the stop moved to another day.
- `budgetReached:true` when a slow server ended the search early; see
  [time budget](#time-budget). It is the only one of these fields that a request
  without a schedule field can also get. Absent otherwise.

### Time budget

The solver has no limit on stops, days or levels. It searches for at most 3.4
seconds. With a schedule field that is 0.15 on the order of the whole route, 0.4
on choosing a start point when `fixedStart` is false, and 2.85 on the days.
Without one it is 1.5, 0.4 and 1.5, and also with priorities in `prefer` mode
and when there can only be one day, because then the order of the whole route
decides more. The levels of a `tiered` plan share that time. Working out the
travel times and giving every stop its first place come on top. `days.fill:'front'`
searches the days a second time: up to 2.85 seconds more with a schedule field and
1.5 without. `days.continueFromLastStop` counts as a schedule field here. When the clock ends that second search before it has a complete
plan, the reply is the plan without `fill`, with `budgetReached: true`. When it
ends later, a stop may still fit into an earlier day. Planning again to go past a
short empty day adds no time to these limits: it uses what is left of them.

The search is counted as work rather than measured by the clock, so the same
request gives the same plan. On a server that is too slow for that, the clock
stops the search and the reply says `budgetReached: true`. That plan is complete
and keeps every hard rule, but asking again later can give a better one. What is
promised about priority, and about which of two dated stops stays, then only
holds for the plans the solver got to compare.

A calculation runs in a thread of its own, so other requests on that server
process are answered meanwhile. Only a route of up to 10 stops with few dates is
planned in the process itself. That takes about 20 milliseconds, and at most 90
in a test, which is no longer than starting a thread for it. The thread
gets coordinates, numbers and rules, and no stop IDs or keys. The local
development server has no such threads: there, a route holds up other requests.

When a thread does not start, or does not report within 10 seconds, the server
process plans the route itself. It then holds up other requests for at most 15
seconds, and the server log says `A route thread did not start`. A thread that
breaks later fails only the route it was calculating.
`GET /api/v1/health/nitro` says in `routeThreads` whether a thread starts on that
server: `yes` or `no`.

A request may take 285 seconds, because the host ends it at 300. When every stop
has been looked at by then, the reply is the best plan so far with
`budgetReached: true`. Only a request without such a first complete plan gets
503, and so does one with too little free memory for the travel table, from
roughly 8,000 different locations on.

Each server process calculates one ordinary route and one very large route at a
time. Very large means that stops × (stops + listed dates) is more than a
million. The others wait, and people take turns however many requests one person
has sent. While somebody else waits, a calculation gets 95 seconds. When the
waiting requests take up too much memory, the person with the most of them gets
503 for the newest. The calculation stops when the client closes the connection,
if the host reports that. Vercel does not report it to this function today, so
there the calculation goes on until it is done.

What a stop can do on a free day is worked out once for all dates with the same
hours, so many dates cost little. Many dates that each have hours of their own
cost more: 1,000 stops with 20,000 such dates took 5.5 seconds, and 3,000 stops
with 50,000 took 30 to 40 seconds. During the last one, a route of 30 stops was
answered in 0.04 to 0.2 seconds, and the process was never busy for longer than
90 ms at a stretch.

Measured on an Apple silicon Mac that was also doing other work, on 24 December
2026, 6 runs for each number: `costSource:'straight'`, three levels, a third of
the stops dated, a tenth with a window, and 7 to 73 free days.

| Stops | `tiered` | `prefer` | `strict` | `tiered`, free start | `prefer`, free start | `strict`, free start |
| --- | --- | --- | --- | --- | --- | --- |
| 51 | 0.3 to 0.5 s | 0.6 to 1.1 s | 0.8 to 1.4 s | 0.4 to 0.8 s | 0.8 to 1.1 s | 1.4 to 2.6 s |
| 200 | 0.6 to 1.1 s | 0.8 to 1.3 s | 1.2 to 1.7 s | 0.6 to 0.8 s | 0.9 to 1.3 s | 1.3 to 2.4 s |
| 350 | 0.7 to 1.9 s | 1.1 to 3.0 s | 1.7 to 2.8 s | 0.7 to 1.0 s | 1.1 to 1.7 s | 1.6 to 2.2 s |
| 500 | 0.7 to 1.1 s | 0.8 to 2.0 s | 1.2 to 1.8 s | 0.7 to 0.8 s | 1.0 to 2.6 s | 1.7 to 2.5 s |

With `days.fill:'front'` and listed free days, 51 stops took 0.9 to 1.2 seconds
instead of 0.4 to 0.7 (medians), 200 took 1.0 to 1.8 instead of 0.6 to 1.3, and
1,000 took 1.9 to 2.8 instead of 1.2 to 2.1.

Two `windows` a day took about as long as one with the same working time: medians
of 0.4 to 0.7 seconds for 51 stops, 0.8 to 1.2 for 200 and 1.4 to 2.3 for 1,000,
against 0.4 to 0.8, 0.7 to 1.1 and 1.3 to 2.1. The plans needed up to 4 percent
more days, because no drive or stop can go on past the end of a window.

`budgetReached` was set in 1 of the 144 runs in the table. Larger requests, `tiered` with a
fixed start, measured once: 1,000 stops took 1.7 seconds, 2,000 took 2.4, 4,000
took 5.8 and 7,000 took 21.5. Version 1.7.0 took as long for the last three.

With many free dates that share their hours, `tiered` and a fixed start, one run each:

| Stops | Free dates | Request size | Time |
| --- | --- | --- | --- |
| 500 | 3,650 | 98 KB | 0.7 s |
| 1,500 | 20,000 | 412 KB | 1.1 s |
| 3,000 | 50,000 | 955 KB | 2.7 s |

The plan is a heuristic. It checks every hard rule, but on a full calendar it can
miss a way to fit one more stop. [How good are planned routes](route-plan-quality.md)
compares its plans with those of a much longer search.

### Provider usage of one `road` request

Stops at identical coordinates share one table row. For `L` different
coordinates Mapbox bills `L × L` Matrix elements, sent as one request up to 25
coordinates (10 for `driving-traffic`) and otherwise `ceil(L/12)²` requests
(`ceil(L/5)²`). The line takes one Directions request per 24 legs, counted
separately for each day when `days` is sent. 50 different
addresses are 2,500 elements in 25 requests; 300 are 90,000 elements in 625.
Mapbox's default Matrix quota is 60 requests a minute (30 for
`driving-traffic`), so about 84 different coordinates (25 with traffic) fit
at once. A larger `road` request gets 429 unless the account has a higher
quota, and requests already answered are still billed. Use `straight` there.
The table uses one travel time per pair for the whole day.

## Road lines for paths in order (api.maps 1.11.0)

`lines` draws the roads through points whose order is already known, such as the
days of a saved plan. It orders nothing and needs no `optimize` reply.

```json
{
  "operation": "lines", "vaultId": "<owned-vault-entry-id>", "profile": "driving",
  "paths": [
    { "id": "2027-01-04", "coordinates": [[144.96, -37.81], [144.97, -37.82], [144.96, -37.81]] },
    { "id": "2027-01-05", "coordinates": [[144.96, -37.81], [145.1, -37.85]] }
  ]
}
```

```json
{
  "ok": true, "operation": "lines",
  "lines": [
    { "id": "2027-01-04", "geometry": { "type": "LineString", "coordinates": [[144.96, -37.81], [144.97, -37.82], [144.96, -37.81]] }, "distanceMeters": 4620.5, "durationSeconds": 742.3 },
    { "id": "2027-01-05", "error": "Mapbox could not find a route between some of these stops." }
  ],
  "cachePolicy": "transient",
  "notice": "Mapbox navigation results are for current display only and must not be stored or cached."
}
```

- `lines` has one entry for each path, in the order of the request. `id` is any
  non-empty text, unique in the request, and comes back unchanged.
- `profile` is optional and takes the values of `optimize`; the default is `driving`.
- `distanceMeters` and `durationSeconds` are Mapbox's road totals for the path,
  rounded to one decimal like the totals of `optimize`.
- A path can have any number of points, and a request any number of paths. The
  server splits a path into Mapbox Directions requests of 25 points and joins the
  pieces, so a caller never splits a path. One Directions request is billed for
  every 24 legs of a path.
- A path with one point, or with the same point repeated, gets a line of that
  point twice with 0 metres and 0 seconds. It uses no provider request.
- One path that Mapbox cannot route does not fail the others. Its entry is
  `{id,error}` with the provider message (the 422 words: "Mapbox could not find a
  route between some of these stops." or "Mapbox could not process these
  locations."), and the reply is still 200. This also holds for a request of one path.
- Everything else fails the whole request with the same status and words as
  `optimize`: 429 for a Mapbox rate limit, 409 for a refused credential, 502 when
  Mapbox is unavailable or its reply is incomplete, 499 when the request is
  cancelled. Send the request again; there is no partial reply.
- Bad input refuses the whole request with 400 before the credential is read: no
  `paths` or an empty list, a path without an `id` or without points, a point that
  is not `[longitude, latitude]`, an `id` used twice, or an unknown `profile`. A
  missing `vaultId` is also 400.
- There is no maximum number of paths or points. The server answers 503 only when
  it has no memory left to write the reply.
- The lines are Mapbox navigation results: draw them now and do not save them.
  Ask again when the saved order changes.
- `lines` has its own rate bucket, `maps.lines`: 60 requests a minute for each account.

A client must negotiate `api.maps` 1.11.0 before it sends `lines`: an older server
answers 400, "Choose a supported map operation."

## Storage and attribution

Mapbox Product Terms dated 20 October 2026, section 2.10.1, prohibit caching
Navigation API results. Standard integration therefore does not store provider
geometry, distances, durations or schedules built from them. The returned
ordering of the caller's own stop IDs is the caller's plan and may be saved.
Saved user-entered addresses, contacts, groups and
chosen stop order are separate user content. A route cache needs a provider
contract permitting retention; never relabel provider output as user content.

Mapbox Geocoding temporary results also cannot become saved locations. Store
only independently supplied coordinates or valid Permanent Geocoding results
under its entitlement and conditions. Google Places results displayed on a map
require Google Maps, so do not mix that provider's results into this Mapbox map.
Keep SDK attribution and navigation safety guidance visible.

Results from `photon`, `geoapify` and `openrouteservice` may be saved: their
answers say `cachePolicy: "storable"` and carry the `attribution` to keep and
show with them. See
[Providers whose results may be saved](#providers-whose-results-may-be-saved-apimaps-1120).
The map tiles still come from Mapbox, so its SDK attribution stays.

Sources: [Mapbox Optimization v1](https://docs.mapbox.com/api/navigation/optimization-v1/),
[Matrix](https://docs.mapbox.com/api/navigation/matrix/),
[Directions](https://docs.mapbox.com/api/navigation/directions/),
[Product Terms](https://www.mapbox.com/legal/service-terms),
[Geocoding API](https://docs.mapbox.com/api/search/geocoding/),
[Geocoding storage](https://docs.mapbox.com/help/dive-deeper/understand-temporary-vs-permanent-geocoding/),
[Google Places policy](https://developers.google.com/maps/documentation/places/web-service/policies),
[Photon](https://photon.komoot.io/),
[OpenStreetMap copyright](https://www.openstreetmap.org/copyright),
[Geoapify Geocoding API](https://apidocs.geoapify.com/docs/geocoding/),
[Geoapify terms](https://www.geoapify.com/terms-and-conditions/),
[Geoapify pricing and attribution](https://www.geoapify.com/pricing/),
[openrouteservice limits](https://giscience.github.io/openrouteservice/hosted-api-restrictions),
[openrouteservice terms](https://account.heigit.org/info/tos).

## Providers whose results may be saved (`api.maps` 1.12.0)

Mapbox results are for display: a geocode may be saved only through Permanent
Geocoding, and a route or a road line not at all. Three more providers give
results that may be saved, with a credit shown. Choose one with `provider`.

| `provider` | Operations | Key | Rate bucket |
| --- | --- | --- | --- |
| `mapbox` (default) | `suggest`, `optimize`, `lines`, `browser-config` | Mapbox token in the Vault | as before |
| `photon` | `suggest` | none | `maps.photon`, 30 a minute for each account |
| `geoapify` | `suggest` | Geoapify key in the Vault | `maps.geoapify`, 120 a minute for each account |
| `openrouteservice` | `optimize` (road costs and day lines), `lines` | openrouteservice key in the Vault | `maps.optimize`, `maps.lines` |

- `vaultId` names the Vault entry that holds the key of the chosen provider.
  `photon` reads no Vault entry.
- An answer from `photon`, `geoapify` or `openrouteservice` has
  `cachePolicy: "storable"`, no `notice`, `attribution` (the text to show
  wherever the result is shown), `attributionLinks` (`label` and `href` for each
  name in that text) and `provider`. A page may save such a result. Save the
  attribution with it and show it beside the result.
- A Mapbox answer keeps its fields and gains `provider: "mapbox"`. An `optimize`
  with `costSource: "straight"` asks no provider. Its times and distances are
  this server's own arithmetic, so since 1.12.0 its answer says
  `cachePolicy: "storable"` (it said `"transient"`) and may be saved. It keeps
  the notice "Times and distances are straight-line estimates, not road
  directions." and has no `provider` and no `attribution`. This is the route
  ordering that is free and may be saved.
- `permanent` and `expectedId` are for Mapbox. `permanent: true` with another
  provider answers 400, because those results may be saved as they are.
- An unknown `provider`, or one that does not offer the operation, answers 400
  with a sentence such as `photon does not offer road lines. Use mapbox or
  openrouteservice.` No credential is read and no provider is asked.
- Every suggestion, from every provider, has `match.houseNumber`:
  `"matched"` when the house number in the query is the house number of the
  result; `"missing"` when the query has a house number and the result has
  another one or none; `"none-asked"` when the query has no house number. A
  `"missing"` result is a street or a place near the address, so a page should
  show it as "not the exact address" and never save it as the address. The
  query's number is read where English addresses put it, before the street name
  (`12 Example Road`, `3/12 Example Road`, `Level 2, 12 Example Road`).
- Suggestions from `photon` and `geoapify` use Mapbox's `featureType` words
  (`address`, `street`, `place`, ...) and `accuracy` of `address`, `street` or
  `place`. `geoapify` suggestions also carry `matchCode.match_type`, in
  Geoapify's own words (`full_match`, `match_by_street`, ...).

### The providers

- **`photon`** is OpenStreetMap search on the public server
  `photon.komoot.io`, which is free, has no account and asks for fair use. This
  server therefore sends one request at a time, with an identifying User-Agent
  and a 10-second timeout, and asks a list of `queries` one a second. Use it for
  type-ahead and single lookups, not for geocoding a large list. It takes one
  `country` code or none; a list of countries answers 400. Data: OpenStreetMap,
  under the ODbL. Credit: `© OpenStreetMap contributors`.
- **`geoapify`** is address search with the owner's own Geoapify key:
  `autocomplete: true` (the default) asks its Address Autocomplete endpoint,
  `autocomplete: false` its Forward Geocoding endpoint. `country` may be a
  list. This server sends one request at a time and keeps them a fifth of a
  second apart, which is the free plan's 5 requests a second. Credit:
  `Powered by Geoapify | © OpenStreetMap contributors`, with "Geoapify" linked
  to `https://www.geoapify.com/`. Its terms ask for the OpenStreetMap credit
  always, and for the Geoapify credit on the free plan.
- **`openrouteservice`** gives travel-time tables and road lines with the
  owner's own key. It receives coordinates only, never an address. A table is
  asked in requests of at most 3,500 cells and a line in requests of at most 50
  points, which this server joins; neither is a limit on the number of stops.
  Profiles: `driving`, `walking`, `cycling`. It has no live traffic, so
  `driving-traffic` answers 400. Credit:
  `© openrouteservice by HeiGIT | Data from OpenStreetMap`. Its terms license
  results under CC BY-SA 4.0 and forbid sending personal data.

Up to 12 plain stops with `provider: "openrouteservice"` go through the route
solver (`solver: "thingtime-route-order"`), not Mapbox Optimization v1.

Privacy: the address or the coordinates of a request go to the chosen provider
and to no other. This server does not log a query, an address, a coordinate or
a key, and an error names the provider and never the request or the provider's
own words. Do not send personal data to a provider whose terms forbid it.

What is verified: `test:maps` covers every provider with invented answers in
the shapes of their documentation. Photon's answer shape was confirmed by one
read of a public landmark. No request has been sent to Geoapify or to
openrouteservice, because no key exists yet: check one real lookup, one table
and one line with a key before a page depends on them.

To add a provider, add a file in `remix/app/api/utils/maps/providers/` that
exports a `MapProvider` (`types.ts`) and list it in `providers/index.ts`. Fix
its origin in the code, take its key from the Vault, and give it a rate bucket
when its limits are tighter than the operation's.

## Verification

Run `pnpm --dir remix run test:maps` and `test:api-capabilities`, targeted lint,
and typecheck. For built HTTP coverage, build Nitro with `NITRO_PRESET=node-server`
and run `pnpm --dir remix run test:maps-built`. The smoke uses a disposable
replica set and synthetic account; it checks origin-scoped discovery, map
authentication, Vault failure handling, and schema/parent-filtered Thing lists.
`THINGTIME_TEST_MONGOD` selects an installed MongoDB executable. It never loads
production environment files or provider credentials.

Provider fixtures prove validation and redaction, not live token
access or Permanent Geocoding entitlement. Smoke the built manifest and map
endpoint, then verify a real account/Vault request, selection, optimization,
visible map and saved user data reload on the deployed origin. Use separate
synthetic local identities for local UI tests.


## Authored marker presentation (api.maps1.2.0)

`tt-mapbox` accepts `markerScale` (base multiplier, default1),
`markerScaleWithZoom` (defaultfalse) and `markerScaleReferenceZoom` (default12).
Actual SDK zoom drives a bounded visual multiplier through the owner window's
animation frame. The stable SDK anchor keeps its positioning transform while an
inner visual scales; data sources and SDK markers do not restart per zoom/base
change. Authored scope includes `map.zoom`, `map.markerScale` and
`map.markerBaseScale`. Use `var(--tt-map-marker-min-target,44px)` as actual marker
button minimum dimensions to retain screen touch targets. Native top-layer menus
and dialogs retain viewport positioning. Empty marker-anchor space leaves neighbouring controls and the map
surface available for pointer input, also over the inline `pointer-events: auto`
that Mapbox GL writes on each anchor (1.44.1). Use native or authored action targets for
marker interactions.

The children of a `tt-mapbox` are its marker, drawn once for each point. This
works in both places a map can be written:

- **On a page**, child blocks of a `tt-mapbox` element block. A child may be a
  saved Component block.
- **Inside a Component's `render` tree**, `children` of the `tt-mapbox` node.
  They are ordinary elements: `ttIf`, `ttExpr`, `ttEach`, `ttAction` and named
  fields work as they do elsewhere in the Component. A Component cannot place
  another saved Component yet, in a marker or anywhere else in its tree.

```json
{ "tag": "tt-mapbox", "props": { "pointsSource": { "action": "list-stops" } }, "children": [
  { "tag": "strong", "children": ["{point.label}"] },
  { "tag": "button", "ttAction": "visit-stop", "ttActionInputs": { "stop": "{point.id}" }, "children": ["Visit"] }
] }
```

A marker reads `point`, `item`, `markerGroup` and `map`, plus everything the
Component or page around it can read. Those four names always mean the marker's
own point: an outer row's `item` or an argument called `point` is not visible
there, also when the map sits in a menu trigger, in a dialog part or in an older
child template with a slot. A child template used inside a marker sees only its
`props`, as everywhere, so pass it `{point.id}`. A map without children keeps the
default pins.

Each marker is its own form. A button in a marker sends its static inputs, then
the named fields around the map, then its own marker's fields, each beating the
one before; fields in other markers are never sent, and in a keyed list row the
static inputs also beat every field outside that row. A row inside a marker beats
the marker, and a marker inside a row beats the row. Enter in a marker's field
presses that marker's button, and a required field in another marker does not
stop it. A button outside every marker reads the whole form, markers included.

- On a page, the fields around the map count only when a `fieldset` holds them
  and the map. Without one, the marker alone is the form.
- Radio buttons with the same `name` in one form are one group for the browser,
  so choosing one in a marker clears the choice in another. Keyed list rows have
  the same limit. Put the point in the name, or give each marker its own form
  with another control, such as a `select`.

Marker children give no new access. Reference discovery reads the saved children
in a Component and in page blocks, and a name that comes from point data, or from
an argument called `point`, `item`, `markerGroup` or `map`, grants nothing. Write
Actions and files literally. In a shared Component or page, a marker reference is
checked on save and rebound in a copy like any other: the marker rows of
`referencePositions.fixture.ts` list the positions. Only the owner adds a marker
control whose Action comes from the point, or changes the point data it reads. In Edit the map shows the marker
once, without a point, and each element is selected and edited in place.

The markers of one map share one time allowance and one tier budget. If the
template takes too long, the markers that do not fit wait for one **Keep drawing**
button below the map. Known limit: every zoom step works out all markers again
and starts a new allowance, so keep marker templates light.

Optional `markerGroupPath` reads an explicit key from `{point,item}`. Equal
nonempty string/finite-number keys associate visuals; missing keys and unrelated
colocated points remain independent. `markerGroup` supplies `key`, `count`,
`selected` and `members:[{point,item}]`, retaining original authorized IDs, roles
and rows. Existing point/item use the first member. A keyed singleton already
has its stable visual identity before other pages arrive. Original route geometry
and fit points remain unchanged. Route labels use the complete rank-sorted item
list before coordinate filtering; explicit source `markerLabel` remains
authoritative. These are presentation contracts, never coordinate inference or
new sharing grants.

Use the shared authored `tt-menu contextMenu:true` target/content slots and
ordinary trigger for member actions. `tt-rich-text` fields/read views preserve
Editor.js JSON and optional plain text from one awaited save. For edit forms,
bind field `resetKey` to the record ID when local selection changes; do not use
updatedAt, which would discard same-record drafts during refresh. A generated
`tt-form` operation identity remounts its descendants only after a matching
successful completion, retaining uncertain retries. No generated form-identity
template scope is exposed.

Default native marker faces scale inside transparent targets that retain at
least44px on-screen interaction size. Authored Components can use the documented
minimum-target CSS variable for the same separation. Transient optimized stop
IDs reorder resolved members within the complete itinerary's existing slots;
unresolved rows retain a slot, and explicit source markerLabel values remain
authoritative. Optimization does not persist rank or coordinates implicitly.

## Route lines and marker order

`routeColor` sets the colour of the route line: hex, `rgb()`, `hsl()` or a
`var(--name)` read from the map element when the line is drawn. Any other value
keeps the default colour. A theme change alone does not redraw the line; the
next data update reads the variable again.

`routeSegments` draws several lines in list order:

```json
[{ "id": "mon", "points": [[144.96, -37.81], [144.99, -37.83]], "color": "#c4513c" },
 { "id": "tue", "geometry": { "type": "LineString", "coordinates": [[144.99, -37.83], [145.01, -37.8]] }, "width": 4, "opacity": 0.7, "dashed": true }]
```

`color` falls back to `routeColor`, then the default. Segments that cannot be
drawn are skipped; if at least one can be drawn, segments replace the single
line. Camera fitting uses the usual points and route plus every segment.
Coordinates may carry elevation, which is ignored. A `geometry` with fewer
than two positions falls back to `points`. `width` is held between 0.5 and
64 px and `opacity` between 0 and 1. All segments share one map source and
layer, so there is no segment limit; `id` is an optional label for authors.

`markerOrderPath` names a number in the `{point,item}` scope, like
`markerGroupPath`: `"item.zIndex"`, or `"point.selected"` to raise the selected
marker. Higher draws on top, no order counts as 0, and equal orders keep their
usual stacking. A shared marker takes its members' highest order. The map turns
orders into ranks, so negative, fractional and very large numbers are safe and
markers stay below the map controls.

These props are additive presentation. An older client ignores them and draws
the default line and stacking; no API version changes.

## Markers that never overlap (api.webpages-resolve 1.39.0)

`markerOverlap: "group"` on `tt-mapbox` keeps drawn markers from covering each
other. `"allow"`, the default, leaves the map exactly as it was. The authoring
syntax is in the Builder guide (`/docs/builder/map-marker-overlap`).

- `Maps/mapboxOverlapLayout.ts` is the pure layout, in two passes. `overlapSets`
  joins markers whose boxes cover each other. A set of two or more takes one
  fixed marker at the mean of its members, and what that marker covers joins
  too, until nothing is covered. A grid never joins anything, so a full map does
  not collapse into one set. There is no cap.
- `placeOverlapGrids` then looks for a place for each grid of `ceil(sqrt(n))`
  columns: right, left, above, then below. The whole grid must keep 4 px from
  every marker, fixed marker and placed grid, and lie inside the map, or inside
  `overlayPadding`, else `fitPadding`, when the page sets it. The selected set chooses first, then the
  smaller sets, then point order. Without a place only the fixed marker shows
  (`data-side="none"`): the members stay in the hidden grid, so they keep their
  state and size, and focus goes to the fixed marker.
- A set keeps its last side while that side fits, so a small pan does not make a
  grid jump. The sets depend on the view alone; only the side has this memory.
- `Maps/mapboxOverlap.ts` measures and moves. It moves each marker's own SDK
  element between the map and a grid, so React content, drafts and focus stay.
  It lays out at most once per frame while the camera zooms, turns or tilts, and
  at the end of a pan. A pan moves a set and its markers as one.
- A marker has a size on the map and one in a grid. Overlap uses the size on the
  map, so a page that draws grid members smaller cannot make sets come and go.
- Each layout starts with every fixed marker at 44 px and gives a set its own
  size once the set is a result, so the sets depend on the view and not on the
  views before it. A new set's content is drawn and measured in the same frame.
  Changed data, a changed template or a changed label measures again.
- Pressing the fixed marker zooms in when a closer zoom parts its members, by
  three levels at most unless only a larger step parts them. It never zooms out.
- Otherwise, as for several markers at one address, the press opens the grid over
  the map (`data-side="open"`). The grid lies next to its marker, inside the
  visible map and clear of the controls, and may cover other markers. Its
  columns follow the space, and it scrolls when it is larger than that space. If
  the grid already shows, the press moves the focus into it.
- An open grid takes the focus. A second press on the marker, a press outside,
  Escape or a map move closes it, and focus inside it returns to the marker. The
  button has `aria-expanded`.
- Grids keep clear of the controls in the map's element: the zoom buttons, the
  attribution and any other child that takes presses. `mapboxOverlap.ts` measures
  them when the map or a control changes size and when a control comes or goes,
  not for each frame.
- From `zoomstart` to `moveend` only the fixed markers follow the map, and the
  grids are placed once at the end. A grid that holds the focus stays, so nobody
  loses a draft.
- `markerOverlapOrderPath` (1.41.0) orders the members of a set.
  `orderOverlapMarkers` in `mapboxGrouping.ts` numbers all markers once for each
  change of the data: two numbers by value, else text with a natural compare, no
  value last, ties in point order. Sets and fixed markers stay the same. Without
  it the members are in point order. The members of a `markerGroupPath` marker
  keep the point order, because the first one is its identity.
- `point.position` (1.42.0) is the place of a `routeResult` stop in the order
  shown, as a number: the saved order, or `navigation.orderedStopIds`. It counts
  over the whole route, so day 2 counts on from day 1. A stop without coordinates
  keeps its place, and so does a stop that a plan left out. Favourites and
  `points` have none, so `markerOverlapOrderPath: "point.position"` puts them
  last.
- `markerOverlapLabels: "hide"` (1.41.0) hides the element marked
  `data-tt-map-overlap-label` where it would cover a marker, a fixed marker, a
  grid or a label that stays (`hiddenOverlapLabels`). Selected markers keep their
  label, then the grid order decides. Labels take no part in the sets: the page
  must position them absolutely, because the size of a marker is its layout box.
  A label is measured when it or its marker changes size; each layout only
  compares boxes. The result is `data-label="shown"`, `"hidden"` or `"selected"`
  on the marker, and CSS does the rest, so pointing at a marker runs no layout.
- `markerOverlapLabels: "place"` (1.50.0) shows every label and moves the ones
  that would cover something (`placeOverlapLabels`). The tries, in order: the
  place it had (after a pan only), where the page drew it, then up to ten rings
  of eight around its marker (below, right, left, above, the corners), each ring
  further out by the label's shorter side. A try counts only when it moves the
  label no more than a quarter of the area's shorter side (the first ring always
  counts) and leaves no part of it outside the map. So a phone-sized map has
  about two rings and a desktop map five or six, and a tie stays short. The
  first try that covers no marker,
  fixed marker, grid, map control or earlier label and lies in the area of
  `overlayPadding` wins. Without one, the try with the least cost wins: a square
  pixel on a marker costs a million, outside the area four, on a label one. The
  result is `data-label="placed"` or `"crowded"`, one inline `translate` on the
  label (added to the page's own, which is read once for each label element)
  and a `.tt-map-overlap-label-tie` span in the marker's own element. A selected
  marker has `data-selected-label` and keeps the pointer. Labels are placed when
  a move ends and when a size changes, not while the map zooms. A marker outside
  the area keeps its label as drawn, and the others keep clear of that label
  where it reaches into the area. One pass compares numbers only; 200 labels
  take a few milliseconds. Where there are more labels than room they lie on
  each other: the mode shows every label, it cannot make them all fit.
- Since 1.51.0 the place the page drew is moved into the map when it is partly
  outside (the least move, `home` in `placeOverlapLabels`), also for a label
  without a free place and for a label with one form. Before, a crowded label
  near the edge could stay cut off. A marker outside the area still keeps its
  label as drawn.
- A placed label can have a compact form (1.51.0). The page draws it with its
  own rules under `[data-label-form="compact"]`; the map sets that attribute on
  the marker's element, or on the root of a fixed marker, beside `data-label`.
  `placeOverlapLabels` tries the full box first, then the compact box the same
  way, then takes the least bad place of the compact box (`crowded`). A compact
  label keeps its form while its kept place is free, so a pan never switches
  it; the forms are chosen again for another zoom, map size or set of markers,
  and for a label whose content changed.
- Both forms are measured by the map (`measureForms` in `mapboxOverlap.ts`),
  inside the layout pass and before the frame is painted: all changed labels
  with the attribute, then all without it, so two layouts whatever their
  number, with transitions off on labels meanwhile. A label is measured again
  when a size report differs from the stored box of the form it is drawn in,
  or when something inside its marker changes. A report that only repeats the
  current form starts no pass, and sizes during a CSS transition are ignored.
  A page without rules for the attribute has two equal boxes and one form.
- A page may draw a compact label in full under the pointer, with the focus
  or when its marker is selected. A size report from a label whose marker
  matches `:hover` or `:focus-within` is dropped: it starts no pass and
  changes no stored box. The map has `data-tt-map-measuring` on its element
  while it measures, so the page can keep the compact look then even with the
  pointer on a label. A change of `selected` on a point measures its label
  again; a label that is full in both measurements has one form.
- The size check of a report compares width and height only. Where a label
  lies is measured to about a pixel while it is moved (the scale comes from
  rounded sizes), so its position is not compared there.
- A label inside the `part: "overlap"` child belongs to the fixed marker
  (1.50.0), with "hide" and with "place". It is measured from the button's
  centre and stays inside the button, because React draws it there; a press on
  it is not a press on the fixed marker. A label that scrolls stops the wheel,
  the touch and the mouse press from reaching the map, as an open grid does.
  A hidden label is clipped, not removed, so it still names its marker.
- The child with `part: "overlap"` is drawn by `OverlapSlots` in
  `ComponentMapbox.tsx`. It follows the sets apart from the map, so a new set
  redraws no list and writes no page state.
- `.tt-map-overlap`, `-marker`, `-face`, `-content`, `-count`, `-tie` and `-grid`
  are stable class names. `data-side` holds the side.

Known limits: a marker behind the globe at a very low zoom counts like a visible
one. Elements a page lays over the map from outside the map's element are not
measured; keep them clear with `overlayPadding` or `fitPadding`. A label in an open grid that scrolls
is cut at the edge of that grid. A label may still cross the edge of the map. While a pan runs, a grid moves with the map and
gets a new place when the pan ends. Tests: `Maps/mapboxOverlap.test.ts` (in `test:maps`) and
`test:map-marker-overlap:browser`.

## Camera padding and map taps (api.webpages-resolve 1.34.0)

`tt-mapbox` accepts `fitPadding`, the pixels kept clear around fitted points:
one number for every side, or `{ top, right, bottom, left }`. A missing or
invalid side is 42, the value used before the prop existed. Each side is clamped
to 0–4096, and the pair on an axis shrinks to 90% of the map when it would leave
no room, because the SDK ignores such a fit. Bindings to page state work; a new
value fits again.

Since 1.43.0 a side is also a percentage, such as `{ bottom: "46%" }`: top and
bottom of the map's height, left and right of its width, clamped to 0–100%. It is
turned into pixels each time the padding is used, with the size the map has then.
A resize alone places the grids of `markerOverlap` again and does not move the
camera, so nobody loses their own view. `focusPoint` lands in the middle of the
part that the padding leaves clear, at the zoom of `focusZoom`, at once and without
leaving a padding on the SDK's map. So a page with uneven `fitPadding` in pixels now
gets its chosen point centred in the uncovered area instead of the box's middle.

`overlayPadding` (1.48.0) takes the same forms and limits, and alone decides the
area for the grids of `markerOverlap`, placed or opened by a press. The camera
never reads it: it is not in the bounds key, so a new value fits nothing and only
places the grids again on the next frame. A sheet dragged over a map of one size
keeps one `fitPadding` and changes `overlayPadding`. Without it the grids use
`fitPadding`, or the whole map.

`onMapClick` takes one `$ui` step or a list of steps, run when the visitor taps
the map itself. A tap on a marker or a map control does not run it, and it never
runs an Action. Give the page a button for the same change, since the map
background cannot be pressed from the keyboard.
