# PR #1628 — Builder React-parity primitives: child templates, expressions, effects, element controls and remembered state

- PR: https://github.com/lopugit/thingtime/pull/1628
- Branch: `claude/thingtime-builder-runtime-fixes-a539f0` (base `main`)
- Date: 13 December 2026
- Follows: [PR #1611](1611-claude-builder-keyed-lists-scroll-transitions--builder-lists-behave-like-keyed-react-lists-scroll-to-element-transitions-and-agent-readable-docs.md)
  (keyed `ttEach`, list windows, scroll-to-element, transitions, agent docs)
- Guides: [React parity audit and roadmap](../docs/builder-react-parity.md),
  `/docs/builder/react-equivalents`, `/docs/builder/composition`,
  `/docs/builder/expressions`, `/docs/builder/effects`,
  `/docs/builder/element-controls`, `/docs/builder/persisted-state`

## Why

PR #1611 shipped Part 1 of the request (keyed and memoised `ttEach`, list
windows and pagers, virtualisation, `#id` links, `$ui scroll`/`focus`,
`data-tt-reveal`, transitions for page-state changes). This PR covers Part 2:
the React features Builder authors still could not express, chosen by the
audit in `docs/builder-react-parity.md`.

## What changed

### Composition (`componentTemplate.ts`)

- `ttTemplates` names child templates on a Component's root element (or a
  wrapper node); `ttUse` draws one with `props`, `slots` and `children`;
  `ttSlot` places slot content in the caller's scope, with `bind` for render
  slots read as `{slot.*}`. A template sees only `props` plus page context
  (`query`, `page`, `viewer`, `last`, `clock`, `itemStates`); names are
  hidden symbols so stored data cannot forge them. Recursion stops at 32
  levels. Memoised `ttEach` rows track the reads of every template they draw
  (`rowReads`).
- Stored discovery (`visitStoredTemplateActions`, `iterateStoredTemplateNodes`)
  visits template bodies with props unbound, so an Action reference inside a
  template must be literal; slots are visited in the caller's scope. Media
  (`compositionMediaCore.ts`) treats URL-shaped `ttUse` props as media, and
  page copies (`forkCompositionCore.ts`) rewrite inside bodies, slots and
  fallbacks.

### Expressions (`templateExpressions.ts`)

`ttExpr` evaluates the closed Action expression catalogue in templates;
`ttLet` binds names; `ttIf.expr` tests one. Results are memoised per node on
the values read. `random`, `randomInt`, `chance`, `randomPick` and server-only
packs are refused (`onError` draws instead).

> **Reversed 13 December 2026 (PR #1631):** the owner wants randomness on
> Thingtime, so the random functions now work in templates and are never
> memoised (each draw and each list row gets its own value;
> `api.webpages-resolve` 1.24.0). Only server-only packs stay refused.

### Effects (`ComponentEffect.tsx`, `effectTriggers.ts`)

`tt-effect` runs `$ui` steps on `mount`, `change` (`deps`, `debounceMs`,
`immediate`; stops after 50 runs in a second), `interval` (`intervalMs`,
`times`; paused while hidden), `visible`/`hidden` (IntersectionObserver
options, `once`) and `key` chords (`mod+k`, `shift+?`, Escape; field-aware).
Automatic triggers skip gesture-only steps; effects never run an Action.

### Element controls (`domEffects.ts`, `localUiEffects.ts`, `pageUi.ts`)

`$ui blur`, `media` (play, pause, toggle, restart, seek, mute), `dialog`
(open/close/toggle a `tt-dialog` by `id`; `trigger: false` drops its button)
and `download` (text the page has, six text types, safe file names). One page
dispatcher (`pageUi.ts`) now serves both live Components and Builder blocks.

### Remembered state (`persistedPageState.ts`, `webpageRuntime.tsx`)

`persist: "local" | "session"` on page-state steps; `persistScope: "suite"`
shares a value across an app suite's pages. Keys are per viewer (`anon`
signed out), the address always wins, and signing out clears signed-in copies
(`useApi` logout).

### Styles (`componentStyleRules.ts`)

`tt-style` rules accept `minWidth`, `containerMinWidth`/`containerMaxWidth`
(with `container: true`), `colorScheme`, `reducedMotion`, and instance-scoped
`keyframes` (animation names rewritten to `tt-<scope>-<name>`). An invalid
condition drops the rule.

### Contracts and clients

`api.webpages-resolve` 1.23.0, `api.things` 1.74.0, `api.things-update`
1.34.0 (`BUILDER_PARITY_NOTE` in `apiDocs.ts`). Saving or resolving a template
that uses the new syntax negotiates them (`BUILDER_PARITY_REQUIREMENTS`,
`usesBuilderParity`). Older runtimes ignore the new keys.

### Docs

Six new Builder guide sections (in `/docs/builder`, docs search, Lopu, and as
Markdown at `/docs/builder/<section>.md`), `/llms.txt` summary,
`/docs/template-schema.json` 1.2.0 (new `$defs`, function list, ops), API
notes, Lopu prompt and tool hints, MCP instructions, `AI_ALL.md`,
`FUNDAMENTALS.md`, `TESTING.md`, the UI feature map, the performance and
lists docs, and the parity roadmap.

## Decisions to revisit

- Effects run `$ui` steps only; Action effects are deliberately not offered.
- A key press inside a text field belongs to the field (except Escape), so
  `mod+k` does nothing while typing.
- Child templates are per Component. Using a saved Component from another
  Thing inside a template (`tt-component`) is the next P1 item; it needs the
  sharing/ACL traversal work described in the roadmap.
- Expanding a Component that uses the new operators into Builder blocks is
  refused explicitly rather than flattened; Builder block types for them are
  the other P1 item.
- The live `/p/vantracker-page` belongs to a private account; its saved
  Things still page with `ttMap` branches. Moving it to `maxArg`/`pageArg` is
  a saved-Thing edit, not part of this source PR.

## Verification

- Unit suites: `test:components` 88/88, `test:actions` 191 (+1 skip),
  `test:webpages` 257 (+4 skips), `test:editorjs` 138 (+1 skip), `test:seo`
  18/18, `test:schemas` 333/333, `test:api-capabilities` 226/226,
  `test:chatgpt` 71/71, `test:lopu` 199 + 183, `test:lopu-ui` 279/279.
- `typecheck` clean; `typecheck:ratchet` at the 0 baseline; lint 0 errors
  (the remaining warnings predate this change).
- `npm run build` with `verify:vercel-output`, then `test:agent-docs:built`.
- Browser (360 px, synthetic): new `test:builder-parity:browser` (child
  templates and slots, memoised rows redrawn by a template-only read,
  totals, refused random, interval/loop-guard/key/visible effects, dialog by
  id, CSV download, container/dark-scheme/keyframe styles, persisted sort and
  URL precedence), plus `test:builder-lists:browser` and
  `test:large-pages:browser`.
- Benchmark: `benchmark:builder-lists --mode window`, 4× CPU, median of 5,
  two rounds each against an `origin/main` export: no measurable difference
  (table in [builder-performance.md](../docs/builder-performance.md#measured)).
- Live production (still #1611), `https://thingtime.com/p/vantracker-page`,
  logged out, 360 px, 4× CPU: HTTP 200, first select after 3.3 s, changing
  Sort / Max price / Roadworthy / Meets hard criteria paints its next frame in
  15–24 ms with no frame over 27 ms.
- Still to check after deploy: logged-out `curl` of every new
  `/docs/builder/<section>.md`, `/llms.txt`, `/llms-full.txt` and
  `/docs/template-schema.json`.

## Not done here

- Agent overview reporting: the only connected Thingtime account in this
  session has the `things` scope but not `agents.report`, so no reporting
  records were written.
- The private `/p/vantracker-page` saved Things were not edited (see
  Decisions).
