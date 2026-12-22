# PR 1715: Say a newer version is available when a screen's code is gone

Branch `claude/chunk-error-message`. Follow-up to PR 1713 (missing assets get a 404).

## What it fixes

When a deploy replaces a screen's code, an open tab or a cached page can no longer load it. The stale-chunk guard reloads once. If that does not help, the root error page used to say "We couldn't load your session", with Try again (a revalidate, which cannot fetch the missing code) and the desktop-connection help. The session was fine; the build had moved on.

Now, when the root route error is a chunk-load failure (`isStaleChunkLoadError`, the same check the guard uses), the page says **"A newer version of Thingtime is available"**: "Part of this page changed in an update. Reload to get the newest version." It shows one **Reload** button.

## How

- `remix/app/components/Layout/RootRecovery.tsx` reads `useRouteError()`. A chunk-load error switches the heading, the text and the controls. Any other root failure keeps the session page unchanged.
- The session probe and its back-off (`utils/sessionRecovery.ts`, 30 s to 5 min) keep running on both screens, so a tab left open still recovers on its own.

## Decisions

- One Reload button only. Try again would revalidate, which can't load the missing code, and the desktop-connection help is unrelated here.
- The back-off is unchanged, as asked. Reload is the immediate way out.

## Checks

- `RootRecovery.test.tsx` (added to `test:preview-build`) renders the root error page through a memory router:
  - with the Chromium, Safari and Firefox chunk-error messages, it shows the newer-version copy and one Reload button, without the session copy or Try again;
  - with a session error, it shows the session page as before.
- Live: the built output ran on a local server with the `/branding_old` chunk hidden, in headless Chromium.
  - A direct load at 1280 and 360 px and a stale tab navigating client-side all end on the new message, with one Reload button and no horizontal overflow.
  - 3 loads, then none (the guard reload, then the session back-off reload).
- Reload, live: with the message showing, the chunk was restored and Reload clicked. One load follows, the chunk is served with 200, and the `/branding_old` page draws. The message does not come back, and nothing else reloads in the next 8 s.
- `npm run build` passes, typecheck has 0 errors, and lint is clean on the changed files.

## Not checked (post-merge)

- Safari and Firefox in a real browser. Their error messages are covered by the unit test only.
- A real deploy replacing a chunk on thingtime.com.

