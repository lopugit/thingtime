# PR 1713: Answer a missing script or build asset with a 404, not the page shell

Branch `claude/static-asset-404`. Follow-up to PR 1712 (the desktop app no longer requests `/_vercel/insights/script.js`).

## What it fixes

A request for a script, stylesheet, source map or build asset that does not exist got the HTML app shell with status 200. The browser then parsed the shell as the script ("Unexpected token '<'"), and on Vercel the `/assets/` route's year-long `immutable` header could cache that HTML as the file. This happened on the web (non-browser clients through the Nitro catch-all, browsers through the static shell route) and in the desktop app's local server.

Now such a request gets a plain-text **404 with `Cache-Control: no-store`**.

## How

- `remix/scripts/app-shell-routing.mjs`: one pattern, `STATIC_ASSET_PATH`. It matches anything under `/assets/`, plus `.js`, `.mjs`, `.css` and `.map` paths at the root, under a `_` folder (`/_vercel/`) or under a `public/` folder (`STATIC_FOLDERS`).
- `remix/server/routes/[...].ts`: the page catch-all answers those paths with the 404. The status is set on the event, because h3 treats a returned 404 Response as unhandled and would serve the raw template with 200.
- `remix/scripts/patch-vercel-output.mjs`: a new route sends Vercel misses to the Nitro function. It sits after `filesystem` and the API routes and before every page shell, and it sets `no-store`, which replaces the immutable header on a miss.
- `remix/scripts/verify-vercel-output.mjs`: fails the build if that route is missing, misordered or cacheable.

## Decisions

- **Not "any path ending in `.js`".** Usernames and slugs may contain dots, so `/profile/john.js` is a profile page and keeps its shell. The extension rule lists the places files live. A new `public/` folder that isn't listed falls back to the old behaviour, and `test:vercel-config` fails until it is added.
- **Vercel misses go to the Nitro function** instead of a route-level `status: 404`, so one code path answers them on the web and the desktop. Only misses cost an invocation.

## Checks

- `npm run build` (patch + `verify:vercel-output`) passes. In the emitted config, the miss route sits at index 20: after `filesystem` (17) and the API routes (18–19), before the social card and every shell (21–24).
- `test:vercel-config`: 19/19 pass. The tests cover route order, `no-store`, which paths match and which don't (including `/profile/john.js`), and every `public/` folder being listed.
- `test:agent-docs:built` on the compiled function:
  - GET and HEAD of 5 missing asset paths give 404, `no-store`, `text/plain` and no shell;
  - `/profile/john.js` gives 200 HTML.
- Stale-chunk guard, live in headless Chromium: the built output was served the way the Vercel config routes it, with the `/branding_old` chunk hidden.
  - The chunk answers 404.
  - `import()` of it rejects with "Failed to fetch dynamically imported module", which the guard recognises.
  - A direct load and a stale tab navigating client-side each reload once through `tt-chunk-reload`, then once through the root error page's session recovery (its own back-off), then stop: 3 loads within 0.5 s, none in the next 60 s. Baseline with nothing hidden: 1 load.
- Typecheck: 0 errors. Lint: clean on the changed files.

## Not checked

- The live Vercel deployment. After merge, run `curl -sI https://thingtime.com/assets/missing-0a1b2c3d.js` and expect a 404 with `no-store`. Vercel's route-header precedence (the later `no-store` route over the earlier immutable one) is only verifiable there.
- A missing route chunk lands on the root error page ("We couldn't load your session") after the reload. That screen and its wording are unchanged here.

