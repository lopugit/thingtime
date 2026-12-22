# PR #1718 — Inline JSON in the local workflow steps bundle so Lopu replies stream on dev

Branch `claude/workflow-json-imports`, from `main`.

## Symptom

On a local dev stack (`npm --prefix remix run dev`), Lopu chat replies never
started. Every queued `runLopuPart` step returned HTTP 500 with
`TypeError [ERR_IMPORT_ATTRIBUTE_MISSING]` for
`unicode-emoji-json/data-by-emoji.json`. Production was not affected.

## Root cause

In dev, `workflow/nitro` builds `remix/node_modules/.nitro/workflow/steps.mjs`
with `@workflow/builders` and loads it from disk with Node's native ESM loader.
The builder's `swc-workflow-plugin` externalizes every import that is not a
step entry or project-local source. That includes JSON files from packages and
JSON next to steps' dependencies. Two things then break:

- SWC drops `with { type: 'json' }`, and esbuild treats the attribute as
  unsupported for `es2022`. Some of our imports also have no attribute in
  source (`./content/cities.json`).
- Some imports are named (`import { features } from './generated/inventory.json'`).
  Node only gives JSON modules a default export.

Node therefore refused to link the bundle, so no step could run. Production
is unaffected because Nitro's Rollup pass and the Vercel step function inline
JSON.

Upstream: vercel/workflow#3157 and #4442. Both issues are closed. The proposed
fix, #3160, was not merged. It only preserved the attribute, which still fails
on our attribute-less and named JSON imports.

## Fix

- `remix/patches/@workflow__builders@4.1.6.patch`, registered under
  `patchedDependencies` in `remix/pnpm-workspace.yaml` with a comment naming
  the upstream issues. The steps bundler now always inlines `.json` modules, as
  the production build does. No app file or package is special-cased.
- Why a patch: `workflow/nitro` exposes no esbuild hook, and its only bundler
  option, `externalPackages`, can only add externals. No supported option
  could inline JSON. Drop the patch once upstream inlines JSON or keeps the
  attributes.
- `remix/.gitignore` now ignores `.workflow-data`, the local runs, steps and
  queue state that a dev Lopu reply writes.
- `remix/scripts/ensure-dependencies.js` (the check dev, build, lint,
  `worktree-setup` and `worktree-bootstrap` run) now confirms every pnpm patch
  is applied. Reproduced on 22 Dec: a checkout installed before the patch
  existed, then `pnpm install --frozen-lockfile --offline` (or
  `--prefer-offline`) once it does, links
  `@workflow+builders@4.1.6_patch_hash=…` with the original files. Nothing
  fails until a Lopu reply runs a step. A plain install keeps those files;
  `--force` rewrites them. The check reads `patchedDependencies` from
  `pnpm-workspace.yaml`, takes each patch's first added line per file as a
  marker, and when an installed patched folder lacks it, runs the existing
  single forced relink (`--check` reports `unpatched: …`).

## Checks

- `scripts/workflow-step-bundle.test.mjs`, in `test:dependencies`. It builds
  the steps bundle with `workflow/nitro`'s `LocalBuilder` in dev mode and loads
  it with plain Node (no tsx). It asserts that no external JSON import is left,
  that `POST` loads and that `runLopuPart` is registered. It fails on the
  unpatched builder ("JSON imports must be inlined") and passes with the patch.
- `test:dependencies`: 13/13 pass (22 Dec, with the patch check). New tests:
  a fake install with the original files is reported unpatched and with the
  patched files is not; an unpatched dependency triggers exactly one
  `--force` install; `--check` reports it without installing; this checkout
  has every patch applied.
- Patch check, 22 Dec, on a worktree left in the broken state: `--check`
  failed with `unpatched: @workflow/builders@4.1.6` and the steps-bundle test
  failed ("JSON imports must be inlined"). `node scripts/ensure-dependencies.js`
  ran one forced relink (24 s); the marker was then present, `--check`
  passed and the steps-bundle test passed 1/1. In a scratch copy, the
  pre-patch install followed by `--offline` and by `--prefer-offline` both
  left the marker missing; `--force` restored it.
- `typecheck`: 0 errors.
- `lint:files` on the new test: clean.
- `npm run build` (includes `verify:vercel-output`): passes. The production
  step function (`.vercel/output/functions/.well-known/workflow/v1/step.func/index.js`)
  still inlines `data-by-emoji.json` in an esbuild `__esm` wrapper and has no
  external JSON import.
- Live, local dev stack. The run used `LOPU_CHAT_PROVIDER=test`, a disposable
  local admin account and local test credits. The native `/lopu` page streamed
  one complete reply at 1280 and 360 px. `runLopuPart` and
  `finishLopuWorkflow` completed on their first attempt, and the log had no
  `ERR_IMPORT_ATTRIBUTE_MISSING`.
- PR #1714 (Builder Lopu page), with this fix merged locally and not pushed.
  In Builder mode, one complete reply streamed at 1280 and 360 px. Recorded in
  that PR's note.

## Not checked

- The Electron desktop build (`node_middleware` preset). It also uses the
  patched `LocalBuilder`, but no desktop build was run.
- Streaming with a real model provider. Only the scripted test provider was
  used, so no real credits were spent.
- Node versions other than 24.18.0.
