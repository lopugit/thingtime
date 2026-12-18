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
  matches main's page under the Builder interface with 0 px differing on all
  10 states.

## Not checked

- The Builder editor round trip on this page: select and edit a nested text
  block and a button separately, save, reload and check the live page.
- Behaviour clicks on the Builder page: Chat and Voice, the conversations
  toggle, the phone's Conversations button, Sign in and Create an account.
- The native interface with this branch against main's native page. The
  refactor only moved the JSX into functions.
- The desktop app.
- A verified account with a real thread: streaming, a long thread scrolling,
  and the model and attachment pickers open. No prompt was sent, so no credits
  were spent.
- The iOS keyboard resizing the phone layout.
