# PR #1714 — Lopu page as a Builder page

Branch `claude/builder-lopu-page`, from `main`.

## What changed

- In Builder Thingtime (not the desktop app) `/lopu` and `/lopu/:chatId` draw
  the viewer's `thingtime-lopu` page from
  `schemas/thingtimeApp/lopuPageComponent.ts` (classes `ttlp-`).
  `Lopu/LopuPage.tsx` is the seam. It builds the conversations list, the chat
  surface and the phone's conversations sheet once. It draws the native layout
  in native mode and in voice mode. In Builder chat mode it loads
  `ShellPageHost` (`page="lopu"`) lazily, with the native layout as the
  Suspense fallback.
- Data: `shell.lopuPage` (`ShellLopuPageScope`).
- Commands: `lopu.mode {mode}`, `lopu.sidebar`, `lopu.conversations`,
  `lopu.login` and `lopu.register`.
- Slots: `lopu-conversations` and `lopu-chat`.
- Settings → Appearance gains **Customise Lopu page in Builder**.
- Template CSS may now set `-webkit-line-clamp`, `-webkit-box-orient` and
  `-webkit-tap-highlight-color` (`Builder/componentStyleRules.ts`).

## Decisions

- The native page stays the default. The desktop app always draws it.
- Only chat mode is rebuilt. `/lopu/voice`, `/lopu/tasks` and
  `/lopu/recordings` keep their native pages.
- The phone layout follows `shell.mobile`, which uses the same media query as
  the native page. Each width therefore gets one DOM; CSS does not hide a
  second layout.
- The 🦄 avatar is built from blocks (a ring and a disc), not put in a slot,
  so people can restyle it.
- The signed-out welcome's five lines are five separate text blocks.
- The phone's conversations sheet is a dialog outside the page, mounted once.
- The visual viewport (keyboard) reaches the template through
  `--tt-lopu-page-height` and `--tt-lopu-page-bottom`. The template falls back
  to `100dvh`.
- Chat is a link marked `aria-current="page"`, as in native. Voice is a link
  to the voice page.
- `shell.lopuPage` is a new scope because `shell.lopu` already holds the
  navbar button.

## Checks

- `lopuPageComponent.test.ts`: 9/9.
- `test:nav`: 140 pass.
- `test:schemas`: 448 pass, including `behaviourSuites.test.ts`.
- `test:webpages`: 286 pass, including the new `componentStyleRules` case.
- `test:settings`: 70 pass.
- `typecheck`: 0 errors.
- `lint:files` on every changed file: clean.
- Live parity: see the TESTING.md row dated 2026-12-19. The Builder page
  matches main's page under the Builder interface, and the refactored native
  page matches main's native page. Both comparisons show 0 px differing on
  all 10 states.
- Behaviour: Voice, Chat, the conversations toggle, the phone's sheet, Sign
  in and Create an account all work on the Builder page, and the links
  navigate without a reload.
- Builder editor: expanded the page into blocks (100). Edited a nested text
  block (the eyebrow) and, separately, a button's CSS (the conversations
  toggle). Saved, reloaded and checked the live page. Reset to default
  afterwards.

## Not checked

- The desktop app.
- [x] A streamed reply (2026-12-19). This branch was run locally with the
  local job runner fix from PR #1718 merged in (the merge was not pushed). It
  used the built-in scripted provider (`LOPU_CHAT_PROVIDER=test`), a local
  admin test account and local test credits, in Builder mode. The Builder
  Lopu page (`ttlp-` blocks) streamed one complete reply at 1280 px and at
  360 px. The page text grew over 5 and 4 samples, no error showed and there
  was no horizontal overflow. `runLopuPart` and `finishLopuWorkflow` completed
  on their first attempt.
- A long thread scrolling, and the model and attachment pickers open
  (post-merge check).
- The iOS keyboard resizing the phone layout.
