# PR 2016: a compact form for placed map names

[Pull request](https://github.com/lopugit/thingtime/pull/2016)

## What this does

With `markerOverlapLabels: "place"` (#2006) every map name shows, but large names often find no free place and then lie on each other. This gives a placed name a second, smaller form for exactly that case.

- **Order.** A name is tried in its full form first, in the places of #2006. With no free place within reach it is tried in its compact form in the same places. With none, it lies where the compact form covers least (`data-label="crowded"`).
- **The page draws the compact form.** While a name is drawn compact, the map sets `data-label-form="compact"` beside `data-label`: on the marker's own element (`[data-tt-map-point]`), and for the name of a fixed marker on its root (`.tt-map-overlap`). The page writes the compact look as `tt-style` rules under that attribute. A page without such rules has one form and behaves as in #2006. There is no new option and no save gate; an older runtime never sets the attribute.
- **The map measures both forms itself**, inside the layout pass and before the frame is painted: every changed name in the form it is not drawn in, then in the form it is drawn in. That is two layouts whatever the number of names, with transitions off on names meanwhile (`data-tt-map-measuring` on the map's element). A name is measured again when its size no longer fits the form it is drawn in, when something inside it changes, when its marker is selected or no longer selected, and when the option changes to `"place"`.
- **No feedback loop.** A size report that only repeats the form a name is drawn in starts no pass, so the switch between the forms never places anything again. Sizes during a CSS transition of the page are ignored. The check compares width and height only.
- **The form is held with the place.** After a pan a name keeps its place while that is free, and with it its form: a compact name does not go back to full because room frees up during a pan. Forms are chosen again after a zoom, when the map changes size, when markers come or go, when a name is measured again, and for a name that lost its place. A name without a free place has no kept place, so it is tried again on each pass.
- **Hover, focus and selection.** A page may draw a compact name in full again while the pointer is over its marker, while it has the focus or while it is selected. A size report from a name whose marker matches `:hover` or `:focus-within` is dropped: it starts no measuring and no pass and changes no stored size. So that the compact size is right even when the pointer rests on a name while the map measures, such a page adds a second selector that starts with `[data-tt-map-measuring]` and leaves `:hover` and `:focus-visible` out (the guide says so). A name that is full in both measurements, such as one the page always shows in full when selected, has one form.
- **Screen readers.** The guide tells a page to hide the other lines from the eye only (`height: 1px`, `margin: -1px 0 0`, `overflow: hidden`, `clip-path: inset(50%)`), or to give the marker's button the full text as its `aria-label`. The browser case reads the accessible name in both forms.
- **Style rules.** The Builder's style compiler already keeps rules keyed on `[data-label-form="compact"]`; a unit case holds that. It drops a rule that uses `~` and the declaration `position: absolute`, and the guide says what to write instead.

### A fix for #2006 in the same code path

A name that the page drew partly outside the map stayed there, because the drawn place was the one try allowed outside. A name without a free place often ends at that try, so names at the edge of a crowded map were cut off, with one form as well as with two. Now the drawn place is moved into the map by the least move that takes, for placed and for crowded names. A marker outside the area still keeps its name as drawn.

General framework code only. All test data is invented.

## Contract

- Template schema `1.26.0` to `1.27.0`: the description of `markerOverlapLabels` names the compact form and `data-label-form`.
- `api.webpages-resolve` `1.50.0` to `1.51.0` (contract and feature). The response is unchanged.
- Updated with it: the guide section "Keep map markers from covering each other", `templateSchema.ts`, `apiDocs.ts`, both capability tests, `docs/maps.md`, `TESTING.md`, `remix/CHANGELOG.md`.

## Counts

Browser, 60 invented stops, names as boxes of 180 by 56 pixels with a compact form of 96 by 24 that the page's own `tt-style` rules draw. "Touch" is how many of the names without a free place touch a marker.

| Width | Names in the map | Placed in full | Placed compact | Without a free place (touch) | One form: placed | One form: without a free place (touch) |
| --- | --- | --- | --- | --- | --- | --- |
| 360 | 46 | 0 | 8 | 38 (18) | 0 | 46 (46) |
| 768 | 51 | 0 | 41 | 10 (0) | 0 | 51 (45) |
| 1280 | 51 | 15 | 36 | 0 (0) | 14 | 37 (12) |
| 1440 | 51 | 20 | 30 | 1 (0) | 21 | 30 (4) |

The one-form columns are this branch with a page that has no compact rules, so they hold the edge fix. #2006 as merged gave, placed / without a free place (touch): 0 / 46 (45) at 360, 0 / 51 (42) at 768, 13 / 38 (10) at 1280 and 21 / 30 (3) at 1440.

Names that switched form on a pan of 3 pixels: 0 at every width. A map at rest starts no pass. A pan, a zoom and new text start as many passes as without a compact form.

## Limits

- **More names than room.** The compact form needs room too. At 360 pixels most of these names still lie on each other; the table shows it. Nothing is hidden.
- **Names lie in their marker's layer.** A name is part of its marker's element, so a name without a free place lies under the pins of later markers and over earlier ones. Names in a layer of their own (a `part: "label"` child) would be a third piece; it is not in this pull request.
- **Lowering crowded markers was tried and left out.** A rule that puts markers with a crowded name at `z-index: 0` changed nothing in the crowded picture: a press on a pin reached its own marker 38 of 38 times at 360 and 45 of 45 at 768, before and after. With order ranks it would need `!important` over the page's inline `z-index`.
- **A name under the pointer while the map measures** needs the `[data-tt-map-measuring]` selector described above. Without it that one name has one form until it is measured again.
- **Size only.** A page that changes the size of a name under `data-label` (not `data-label-form`) can still make it switch without end, as the guide warns since #2012.
- **Where a moved name lies is measured to about a pixel**, because the scale comes from rounded sizes. This is as in #2006; the size check no longer depends on it.

## How it was verified

- `corepack pnpm --dir remix run typecheck`: `tsc --noEmit, exit 0`
- `typecheck:ratchet`: `Typecheck ratchet: 0 errors, at baseline.`
- Full Remix lint: `✖ 508 problems (0 errors, 508 warnings)`
- `lint:files` on the 11 changed files: `✖ 17 problems (0 errors, 17 warnings)`
- `test:maps` (holds the placer's unit cases, 34 in `mapboxOverlap.test.ts`): `tests 278, pass 278, fail 0`
- `test:api-capabilities`: `tests 243, pass 243, fail 0`
- Docs and schema suites (`app/docs`, `app/schemas`): `tests 666, pass 666, fail 0`
- Style compiler (`componentStyleRules.test.ts`): `tests 8, pass 8, fail 0`
- `build:client`: `✓ built in 10.48s`
- `build:embed`, `verify:embed`: `Single-file embed ready: dist/embed/thingtime.min.js (2,504,779 bytes, 709,534 gzip; budget 2,560,000 / 716,800 gzip)`
- Whole overlap browser test, `npm run test:map-marker-overlap:browser`: `Map marker overlap: ok`

Browser cases (invented data, a flat stand-in for the map SDK, no key and no outside request), at 360, 768, 1280 and 1440: every name shows and has the size of its form; a name without a free place is compact and inside the map; at rest no pass; 0 form switches on a pan of 3 pixels; new text, a pan and a zoom start as many passes as with one form; the accessible name is whole in both forms; a page with a transition between the forms comes to rest; hover grows a compact name without a pass and without any other name changing; a selected name drawn in full has one form and gets its two forms back afterwards.

Not verified: a real map SDK, a real device, a screen reader by ear.

## Performance

- Pure placer, 200 names with up to 82 tries each on a 360 by 640 map: median 2.87 ms a pass at low priority (180 without a free place). The unit case holds the fastest pass under 16 ms.
- Browser, 4x CPU slowdown, 60 names on a 360 pixel map, script for the layout after a move (median / longest): `"place"` with one form 2.4 / 3.7 ms; with a compact form 2.8 / 7.0 ms. On a busier machine the same runs gave 5.3 / 54.6 ms and 4.9 / 60.7 ms.
- The pass that measures both forms of all 60 names again and places them (every text changed at once), 4x slowdown: 21.2 ms; 17.0 to 129.8 ms over six runs, the spread is machine load. It runs only when text, selection or the option changes, not on a move.

## Pictures

Invented data. Before is #2006 as merged (`"place"`, one form, before the edge fix); after is this pull request with the compact form, same width, zoom and scroll.

| Width | Before | After |
| --- | --- | --- |
| 360 | ![before, 360 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/before-360.jpg) | ![after, 360 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/after-360.jpg) |
| 768 | ![before, 768 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/before-768.jpg) | ![after, 768 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/after-768.jpg) |
| 1280 | ![before, 1280 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/before-1280.jpg) | ![after, 1280 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/after-1280.jpg) |
| 1440 | ![before, 1440 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/before-1440.jpg) | ![after, 1440 px](https://raw.githubusercontent.com/lopugit/thingtime/c8f12973cac2fc3e712ecc60acbf7dc4b0c3ecb0/PRs/assets/map-label-compact/after-1440.jpg) |
