# PR 1712: Skip Vercel Analytics in the desktop app

## What it fixes

The desktop app threw "Unexpected token '<'" on every full page load: six or
seven page errors over a short visit to `/`, `/things` and `/settings`. They
showed up while comparing the desktop app before and after PR 1689, on both
builds, so the error predates the app layout change.

## Cause

A CDP trace in the desktop dev lane listed every non-document response that
came back as `text/html`. The only one was `/_vercel/insights/script.js`
(status 200), once per full load. The `analytics` region draws Vercel's
`<Analytics />`, which loads that script in a production build. Vercel serves
`/_vercel/insights/*` only to its own deployments: `thingtime.com` returns
the script as `application/javascript`. The desktop app serves the same web
build from its local server, which has no such route and answers with the
HTML shell, so the browser failed to parse it as a script.

## Fix

`Shell/AppLayoutHost.tsx`: the `analytics` region draws `VercelAnalytics`,
which renders `<Analytics />` on the web and nothing in the desktop app
(`useElectronDesktop`, read at first render, so the script never loads).

## Checks

- `Shell/vercelAnalytics.test.ts` (2 tests, in `test:nav`). `test:nav`
  141/141. Lint clean. Typecheck: 0 errors.
- Desktop dev lane from this branch (named workspace, removed afterwards),
  CDP trace of `/`, `/things` and `/settings`: no HTML responses to
  non-document requests and no page errors. Before the fix (same lane, main
  at af896bf27c): 3× `script 200 /_vercel/insights/script.js` and the page
  error.
- Web dev stack: `/things` still injects Vercel Analytics
  (`va.vercel-scripts.com/v1/script.debug.js` in dev) with no page errors.

## Decisions

- Skip the script in the desktop app rather than add a fake
  `/_vercel/insights` route to the local server: the desktop app could never
  report to Vercel. Desktop usage analytics, if wanted, would be a separate
  choice.

## Not checked

- The installed signed app; it gets the fix through the normal release and
  Restart to Update.
- Production answers a missing `.js` path (for example
  `/definitely-missing-asset.js`) with the HTML shell and status 200. A stale
  chunk after a deploy could hit the same parse error; the app's stale-chunk
  recovery guard is meant to handle that. Not changed here.
