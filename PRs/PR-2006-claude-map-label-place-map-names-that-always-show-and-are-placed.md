# PR 2006: map names that always show and are placed

[Pull request](https://github.com/lopugit/thingtime/pull/2006)

## What this does

On a `tt-mapbox` block with `markerOverlap: "group"`, `markerOverlapLabels` gains a third value, `"place"`. With it every name marked `data-tt-map-overlap-label` shows. A name that would cover a marker, a fixed marker, a grid, a map control or a name placed before it moves to a free place around its own marker, and a thin line (`.tt-map-overlap-label-tie`) ties it to that marker. `"show"` and `"hide"` behave as before; their unit tests and browser cases are unchanged and pass.

- **Order of the tries.** The place the name had (after a pan only), where the page drew it, then below, right, left and above the marker, then the four corners, then the same eight places further out, one step at a time, up to ten rings. A step is the name's shorter side. The first place that is free and inside the kept area (`overlayPadding`, else `fitPadding`, else the map) wins.
- **Reach.** A name moves at most a quarter of the shorter side of the kept area from where the page drew it. The first ring always counts. That is about two rings on a 360 pixel map and five or six on a tablet or desktop, so a tie stays short.
- **Edge.** A try that puts any part of a name outside the map itself is not a place. Only the place the page drew may be partly outside.
- **Order of the names.** The selected marker's name chooses first, then the grid order (`markerOverlapOrderPath`), as `"hide"` already orders them.
- **No free place.** The name still shows, at the try within reach that costs least: a square pixel on a marker, a fixed marker, a grid or a control costs a million, a pixel outside the kept area four, a pixel on another name one. So names overlap each other before they cover a marker, and a name leaves the kept area (never the map) before it covers one. The marker then has `data-label="crowded"` instead of `"placed"`, so a page can style it.
- **The fixed marker has a name too.** An element marked `data-tt-map-overlap-label` inside the `part: "overlap"` child now belongs to the fixed marker: `"hide"` hides it by the same rule and `"place"` places it like any other. It is measured from the button's centre and adds nothing to the button's size. It stays inside the button, because React draws it there: a press on it does nothing, and the guide says to put no control in it. A page whose overlap child has no such element does not change.
- **A name that scrolls keeps its scrolling.** When a name (or something inside it) has its own overflow, the wheel, the touch and the mouse press stay in it and the map neither zooms nor pans. This holds for ordinary markers and fixed markers.
- **Calm.** Names are placed when a move or a zoom ends and when a size changes, in the pass that places the grids; never while a gesture zooms. After a pan a name keeps its place while that place is free. After a zoom every name starts again from where the page drew it.
- **Markers outside the kept area.** Such a marker keeps its name as drawn. Where that name reaches into the area, the other names keep clear of it.
- **How it is applied.** One inline `translate` on the page's own label element, added to the `translate` of the page's rules (read once for each label element), plus the tie element in the marker's own element. The label element is never made again. A name in a floating grid shows on demand, as with `"hide"`; the fixed marker's name speaks for it.
- Stops that `markerGroupPath` joined are one ordinary marker; its name is placed like any other (unit test and browser case: 24 stops, 22 names).

General framework code only. All test data is invented.

## Contract

- Template schema `1.25.0` → `1.26.0`: `markerOverlapLabels` enum `["show", "hide", "place"]`.
- `api.webpages-resolve` `1.49.0` → `1.50.0` (contract and feature). The response is unchanged; an older runtime draws every name where the page put it.
- Saving a page that uses `"place"` negotiates `api.webpages-resolve` 1.50.0 (`MARKER_LABEL_PLACE_REQUIREMENTS` in `authoredControls.ts`, checked in `useWebpage.ts`), as `overlayPadding` does for 1.48.0.
- Updated with it: the guide section "Keep map markers from covering each other" (with an example), `templateSchema.ts`, `apiDocs.ts`, both capability tests, `docs/maps.md`, `TESTING.md`, `remix/CHANGELOG.md`. No MCP or Lopu hint lists this option, and no source file was added, so no feature map changed.

## What the mode does when the names do not fit

They overlap each other. Nothing is hidden and nothing is made smaller. The placer never chooses a place on a marker when any place within reach avoids one. Counts from the browser test (invented data, 60 stops, some of them in grids, so 46 to 51 names stand on the map):

One-line names (about 70 by 16 pixels):

| Map width | Names on the map | Where the page drew them | Moved to a free place | No free place | Of those, touching a marker | Longest tie |
| --- | --- | --- | --- | --- | --- | --- |
| 360 px | 46 | 8 | 11 | 27 | 4 | 111 px |
| 768 px | 51 | 33 | 18 | 0 | 0 | 80 px |
| 1280 px | 51 | 46 | 5 | 0 | 0 | 71 px |
| 1440 px | 51 | 48 | 3 | 0 | 0 | 64 px |
| 360 px, 24 stops | 20 | 14 | 6 | 0 | 0 | 70 px |

Boxes of three lines, 180 by 56 pixels:

| Map width | Names on the map | Where the page drew them | Moved to a free place | No free place | Of those, touching a marker | Longest tie |
| --- | --- | --- | --- | --- | --- | --- |
| 360 px | 46 | 0 | 0 | 46 | 45 | 160 px |
| 768 px | 51 | 0 | 0 | 51 | 42 | 164 px |
| 1280 px | 51 | 3 | 10 | 38 | 10 | 164 px |
| 1440 px | 51 | 6 | 15 | 30 | 3 | 159 px |

A tie is measured from the marker's centre to the name's centre, so it is longer than the move.

Read plainly:

1. **One-line names are clean from 768 pixels up**, and on a phone with a light map (24 stops). With 60 stops on a 360 pixel map, 27 of 46 names have no free place.
2. **Boxes of 180 by 56 with about 50 stops have no room at any width.** At 360 and 768 pixels every box is crowded and most touch a marker; that is harder to read than `"hide"`. Boxes that large need a compact form, or fewer stops in view. A compact form for crowded names is the next pull request; this one does not hold it.
3. **Crowded names and the order of the pins.** A name lives inside its own marker's element. Where a crowded name has to touch another marker, it lies under the markers drawn after its own and over the markers drawn before it. This pull request does not promise "under every pin". Putting names in a layer of their own is a larger change and goes with the compact form.
4. **Do not change a name's size under `data-label="crowded"`.** The state is there for colour or weight. A rule that makes a crowded name smaller makes the map measure it again; the smaller name can then find a free place, lose the state, grow, and switch back, without end. The guide says so. The compact form (next pull request) measures both sizes itself and removes this limit.
5. The page's own `translate` is read once for each label element (marked in the code as a shortcut). A page that changes it later, for example in a media query, keeps the first value until the label element is made again. A page must not set `translate` in the label's inline style.

## How it was verified

Run on this branch after the last merge of `main` (`7c4b1446a5`, with #1998 and #2002), on a Mac under heavy load (load average 45 to 90).

| Check | Result line |
| --- | --- |
| `corepack pnpm --dir remix run typecheck` | `tsc --noEmit`, exit 0 |
| `corepack pnpm --dir remix run typecheck:ratchet` | `Typecheck ratchet: 0 errors, at baseline.` |
| `corepack pnpm --dir remix run lint` | `✖ 508 problems (0 errors, 508 warnings)`, exit 0 |
| `lint:files` on the 14 changed code files | `✖ 24 problems (0 errors, 24 warnings)`; none on a line this branch added |
| `npm run test:maps` (holds `mapboxOverlap.test.ts`: 29 tests, the 18 earlier ones unchanged) | `tests 264`, `pass 264`, `fail 0` |
| `npm run test:api-capabilities` | `tests 242`, `pass 242`, `fail 0` |
| `app/docs/*.test.ts`, `app/schemas/**/*.test.ts` | `tests 661`, `pass 661`, `fail 0` |
| `npm --prefix remix run build:client` | `✓ built in 3.95s`, exit 0 |
| `npm --prefix remix run build:embed`, `verify:embed` | `[verify] Single-file embed ready: dist/embed/thingtime.min.js (2,504,779 bytes, 709,534 gzip; budget 2,560,000 / 716,800 gzip).` |
| `npm run test:map-marker-overlap:browser` (whole file, headless Chromium) | `Map marker overlap: ok`, exit 0 |

**Browser cases added** to `test-map-marker-overlap-ui.mjs` (`MARKER_OVERLAP_ONLY=place` runs them alone): 60 named stops with sets at 360, 768, 1280 and 1440 pixels. Every name shows and none has `data-label="hidden"`; names that had room do not meet; a placed name covers no marker, grid or map button and stays in the map; no name is moved out of the map; no tie is longer than the reach allows; a moved name has a tie and only a moved one; the fixed marker's name shows; a small pan, zooming in and out, a zoom gesture, another selection and longer names leave nothing behind; `"hide"` still hides. Also: the same with boxes of 180 by 56, 24 stops on a phone, a tall name that scrolls by wheel while the map's zoom stays, a press on it that is not a press on the fixed marker, and joined stops. The whole browser file ran once before the last merge of `main`; that merge brought no map file.

**One red seen earlier, not from this branch.** In an earlier `test:maps` run, `app/api/utils/maps/routeSchedule.independent.solver.test.ts` › "days that stay keep every hard constraint on random requests" failed once (`seed 20`, `s13 tier-dropped`, 51 s) at a load average near 90. This branch does not touch `app/api/utils/maps`. Alone it gave `tests 21`, `pass 21`, `fail 0`, and it passed in the three later full runs.

## Performance

- **Pure function, 200 names** on a 360 by 640 map, up to 82 tries each: median 2.02 ms a pass, measured alone at normal priority with the machine at load average 89 (178 to 181 of the 200 are crowded: that many cannot fit). Inside the parallel suite at low priority the median was 14 to 23 ms, so the suite holds the fastest pass to 16 ms. The pass compares numbers only; names are measured by the existing size observer, not inside the loop.
- **Real layout pass in a browser at 4x CPU slowdown**, 60 names on a 360 pixel map, script time for the layout after a move, 21 moves: `"place"` median 6.2 ms, longest 25.3 ms; `"hide"` median 3.1 ms, longest 13.0 ms. (A second run: `"place"` 6.0 and 17.1 ms, `"hide"` 2.4 and 11.0 ms.) The median is well inside one frame; the longest single pass went over 16.7 ms on this loaded machine.

## Pictures

Invented data. Before is `markerOverlapLabels: "hide"`, after is `"place"`, same width, zoom and position.

One-line names, 60 stops:

| Width | Before | After |
| --- | --- | --- |
| 360 px | ![before](assets/map-label-place/before-360.jpg) | ![after](assets/map-label-place/after-360.jpg) |
| 768 px | ![before](assets/map-label-place/before-768.jpg) | ![after](assets/map-label-place/after-768.jpg) |
| 1280 px | ![before](assets/map-label-place/before-1280.jpg) | ![after](assets/map-label-place/after-1280.jpg) |
| 1440 px | ![before](assets/map-label-place/before-1440.jpg) | ![after](assets/map-label-place/after-1440.jpg) |

Boxes of 180 by 56, 60 stops (the crowded case):

| Width | Before | After |
| --- | --- | --- |
| 360 px | ![before](assets/map-label-place/before-360-boxes.jpg) | ![after](assets/map-label-place/after-360-boxes.jpg) |
| 768 px | ![before](assets/map-label-place/before-768-boxes.jpg) | ![after](assets/map-label-place/after-768-boxes.jpg) |
| 1280 px | ![before](assets/map-label-place/before-1280-boxes.jpg) | ![after](assets/map-label-place/after-1280-boxes.jpg) |
| 1440 px | ![before](assets/map-label-place/before-1440-boxes.jpg) | ![after](assets/map-label-place/after-1440-boxes.jpg) |

24 stops on a phone:

| Width | Before | After |
| --- | --- | --- |
| 360 px | ![before](assets/map-label-place/before-360-fewer.jpg) | ![after](assets/map-label-place/after-360-fewer.jpg) |
