# Local development and worktrees

## Offline native VM testing

`apple/OfflineNativeVM` owns the host CLI, exact local manifest, fresh task-owned
RAW disk/auxiliary/identity preparation, separate progress-cancel installer and bounded lifecycle scaffold. See
[offline-native-vm.md](../offline-native-vm.md) and the root `TESTING.md` checklist.
`apple/OfflineNativeVM/scripts/build_media.py` exports exact committed native source
and hash-bound credential-free toolchain bytes into fresh RAW UDF media without
mounting or starting a guest. Its fixed guest recipe checks vendor/toolchain and
license prerequisites before unsigned Mac/iOS test-target compilation. Run
`test_build_media.py` inert fixtures; actual attachment/setup/build/output
acceptance remains separate. Feature `native.offline-vm` 1.1 adds explicit `attach-media` registration under
the latest stopped checkpoint and exclusive lease, binding a fourth read-only
USB image without changing the installed five-file pair or persistent format1.0.
Viewer attempts/worker readback/checkpoints freeze and verify that binding;
candidate admission remains closed. Its SwiftPM tests do not boot a guest. Real installer acceptance and guest setup/toolchain admission are
an explicit remaining gate; there is no network/shared-directory enable option.

## Agent browser runtime

`electron/lib/agent-browsers/` owns device installations, exclusive leases,
network policy, process ownership and the private Unix control socket. The
shipped `runtime/` recipe bundles Chromium, MongoDB and the packaged app without
worktree credentials. `agentTesting.ts` and `apiFallback.ts` fence the backend;
`electron/scripts/agent-browser.mjs` is the token-file CLI. Setup and acceptance
commands live in [agent-browsers.md](../agent-browsers.md). Run the
`electron/test/agent-browser-*.test.cjs` tests and full-app two-agent acceptance
when changing allocation, networking, startup or cleanup.
`electron/scripts/test-agent-acceptance-viewer.cjs` is an opt-in local test GUI
for that existing isolated session, with fixed IPC and origin/task/tab fencing.
Its supported startup, private-profile cleanup and exclusive credential-entry
phase are in [installed-sync-acceptance.md](../installed-sync-acceptance.md).
Run `node --test electron/test/acceptance-viewer.test.cjs` for its boundary checks;
these do not establish GUI or installed-account sign-in acceptance. Select-all
uses fixed focused-field selection against retained Puppeteer runtimes, and a
refused operation fences input until a successful explicit frame refresh.
`electron/scripts/acceptance-relay-keeper.cjs` derives renewal paths from the
private descriptor, verifies the relay PID, and records bounded lifecycle status;
run `electron/test/acceptance-relay-keeper.test.cjs` for path/failure regressions.
`runtime/prepare-native.cjs` replaces Mac-traced native packages with locked
Linux package trees and loads them during image construction. Keep its runtime
lock synchronized with app native dependency upgrades and exercise a packaged
full-app launch, not only host-side module checks.

## First ten minutes in a fresh checkout or worktree

Development group cleanup in `electron/lib/local-runtime.cjs` requires ESRCH
before deleting temporary state. After a successful SIGKILL, macOS can briefly
return EPERM for a zombie-only group: [XNU's group-signal filter and return
code](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/kern_sig.c#L1612-L1621).
Poll only within the existing kill deadline; persistent EPERM and permission
failures before or during signal delivery remain errors. The owned-child zombie
and permission regressions live in `electron/test/local-runtime.test.cjs`.

```sh
npm run worktree-bootstrap          # deps relink, env copy, .claude/launch.json, hooksPath
npm run web-ports                   # this checkout's derived ports + PM2 name
npm run web-pms                     # start/restart the PM2-managed dev stack
```

`remix/scripts/worktree-bootstrap.cjs` is idempotent and also runs from the
tracked `.githooks/post-checkout` the first time a linked worktree is checked
out without `remix/node_modules/.pnpm`; `ensure-dependencies.js` holds an
install lock, so a bootstrap still running in the background and your own
`npm run worktree-setup` never write `node_modules` at once. It copies the
`.env*` entries of `.worktreeinclude` and writes two `.claude/launch.json`
entries: `thingtime-web-<port>` attaches to the PM2 stack, `…-foreground`
owns a fresh stack (only while PM2's is stopped — same ports). Ports come from
`remix/scripts/worktree-ports.cjs` (main checkout: Vite 9999 / HMR 9998 / Nitro
10000; worktrees: a deterministic trio in 11000–19899). `TT_WEB_PORT`,
`TT_HMR_PORT`, `TT_API_PORT` override. Preview tooling that must own the
process can run a second foreground stack: `TT_WEB_PORT=… npm --prefix remix run dev`.

## Environment

| Need | How |
| --- | --- |
| Mongo | local `mongod` on 27017 (`MONGODB_CONNECTION_STRING` in `remix/.env`); collections are versioned (`things_v2`) — always use `getCollection()` |
| Stored attachment bytes | `THINGTIME_LOCAL_ATTACHMENT_STORAGE_DIR=.local-attachments` in `remix/.env` (filesystem stand-in for the private bucket; never on Vercel; relative to the dev server's working directory, `~` expands). Add `THINGTIME_LOCAL_ATTACHMENT_STORAGE_ORIGIN=http://127.0.0.1:<nitro port>` when a native app or a script (not the browser) must PUT/GET the signed URLs |
| Admin locally | register a user, add it to `ADMIN_USERNAMES` in `remix/.env`, restart |
| Realistic data | `node remix/scripts/seed-fixture.mjs create --files 3 --name demo` → `resume` after enabling uploads → `cleanup remix/.fixtures/demo.json` (real API only, never direct Mongo writes) |
| Branch name / Vercel parity | `remix/.env.auto` is regenerated by `remix/scripts/pre-dev.sh` |
| bcrypt native binding missing | `corepack pnpm --dir remix run ensure-bcrypt`, then restart |

## Tests and checks

Recovery's native AI Apps manager is in `macos/ThingtimeRecovery/Services/AIIntegration*.swift`
with its SwiftUI store/view and bundled `ThingtimeIntegrationManager` helper.
Adapters preserve unrelated client configuration and maintain private ownership
receipts; discovery never executes found binaries. The canonical skill/MCP package
is `integrations/ChatGPT/plugin/thingtime-chatgpt`, staged before app signing.
Use `script/dev.sh` for an isolated unsigned debug app; run the Recovery Swift
suite and the AI Apps checklist in `TESTING.md` before the signed installed build.
The update source reuses the existing Recovery release-verification pipeline.
See README's AI app integrations section for adapters, schedule and storage.

| What | Command |
| --- | --- |
| Unit suites (node --test via tsx) | `npm --prefix remix run test:<suite>` — `test:attachments`, `test:things`, `test:feed`, `test:api-capabilities`, `test:acl`, … (`test:unit` runs them all) |
| Local workspace regressions | `corepack pnpm --dir remix run test:local-workspace` discovers TypeScript and MJS tests, then checks the offline shell. Browser tests remain explicit opt-ins; `accountThemeHistoryCustom.browser.test.mjs` uses its own isolated loopback origin, artifact directory and task session settings. |
| Unified Thingtime MCP | `npm --prefix MCP test` includes the artifact extractor and isolated transport regressions. `MCP/test/render-export.integration.test.ts` additionally needs explicit pinned-image/socket settings and `TT_DRAFT_BROWSER_TEST=1`; it verifies actual native crop-enabled/disabled resources. See `MCP/README.md` for host configuration and the desktop acceptance boundary. |
| Headless API suite against a live stack | `npm --prefix remix run test:api -- --base http://127.0.0.1:<nitro>` |
| Editable app composition fixture | `remix/scripts/test-builder-app-local.ts`, with explicit `TT_BUILDER_QA_ORIGIN` and private `TT_BUILDER_QA_SESSION`; loopback-only, real API, stable synthetic IDs. See README "Builder component SDK". |
| Lint changed files | `corepack pnpm --dir remix run lint:files -- <files>` |
| Types | `corepack pnpm --dir remix run typecheck` (raw) and `corepack pnpm --dir remix run typecheck:ratchet` (strict zero-error baseline; never raise it) |
| Full lint | `corepack pnpm --dir remix run lint` (errors fail; warnings have no numeric budget) |
| Gate and legacy-helper regressions | `npm --prefix remix run test:typecheck-ratchet`; `npm --prefix remix run test:smarts` |
| Vercel output contract | `npm --prefix remix run verify:vercel-output` |
| Graphify | `scripts/graphify update .` after code changes; `npm run test:graphify-cas` for the wrapper |
| Electron restart storage | `corepack pnpm --dir electron run verify:renderer-restart` after `build:web` + `verify:web`; isolated multi-process Chromium acceptance of `electron/lib/renderer-server.cjs`, shared journal and drafts. Nitro uses `node_middleware`; the profile owns a stable, collision-checked origin. See `electron/README.md`. |
| Sync settings continuity | `node remix/scripts/test-sync-continuity-ui.mjs` exercises actual retry/scheduled discovery against synthetic native/API replies; `node remix/scripts/test-device-sync-resources-ui.mjs` covers desktop/mobile retained measurements and draft boundaries. These isolated browser checks do not prove installed native transfers. |
| Native upload admission/recovery | With `THINGTIME_TEST_COMMANDER_INDEXER` set to the built disposable Rust helper, run `swift test --package-path macos/ThingtimeNode --filter MacUploadBatchOperationTests`. The peer verifies only submitted receipt subsets; 256-file completion spans fresh bounded windows with no repeated PUTs. Run `node --import tsx --test app/fileSync/uploadBatchJournal.test.ts` from `remix` for canonical individual-recovery and original-ID journal coverage. |
| Mac native sync fixtures | `macos/ThingtimeNode/scripts/test-commander-backup.sh` builds the isolated Rust helper, exports `THINGTIME_TEST_COMMANDER_INDEXER`, and runs folder, photo-original and remote-filesystem regressions. A clean full `swift test --package-path macos/ThingtimeNode` must also compile its executable dependency; the `@main` entry is `ThingtimeNodeApplication.swift`. |
| Local Electron bundle | `corepack pnpm --dir electron run build` runs `npm ci` for the separately locked `MCP/` helper before the web/native build and preserves an available installed app signing identity; a fresh worktree needs no manual MCP dependency install |
| Retained development app | `corepack pnpm@10.12.1 --dir electron dev:parallel --workspace=<task> --prepare-only` snapshots the canonical runtime into a named development app with independent dependencies/profile/managed replica/ports. `dev-workspace.mjs` owns transactional preparation and process ownership; `--stop-workspace` stops its verified group while preserving state. Never install an unmerged candidate over stable. See `electron/README.md` and `electron/test/dev-workspace.test.cjs`. |
| Stable app vs separate apps | `install:local` replaces `~/Applications/Thingtime.app` only with a clean build of freshly fetched `origin/main`; the in-app updater and Recovery only with a notarized main release. `install:local --separate[=<name>]`, `separate-app list/launch/remove` and **Install as separate app** install any other build as `Thingtime (<name>).app` with its own identity, profile and ports. Policy: `electron/lib/separate-apps.cjs` and `macos/ThingtimeRecovery/Services/RecoveryStablePolicy.swift`; installer: `electron/scripts/separate-app.mjs`; tests: `electron/test/separate-apps.test.cjs`, `install-local-app.test.cjs`, Recovery `StablePolicyTests.swift`. |

See [static analysis baselines](../static-analysis-baselines.md) for the audit,
workspace coverage and formatter/CI limitations. A compiler launch failure is
not a clean run and cannot justify rewriting the baseline.

## Graphify snapshots and hooks

- `scripts/graphify` wraps every mutation into immutable content-addressed
  snapshots under `graphify-out/snapshots/v1/` and refreshes ignored root
  aliases (`graphify-out/graph.json` etc. are symlinks). Snapshot files are
  marked read-only on activation so an older upstream hook writing through an
  alias fails instead of mutating committed bytes. Commit the snapshot
  directory the wrapper selected; never the root aliases.
- Hooks are opt-in per checkout: `npm run install-git-hooks` sets the
  relative `core.hooksPath .githooks` (the bootstrap does the same per
  worktree). Never point `core.hooksPath` at another checkout's absolute path.
- Design: [`docs/graphify-content-addressed-snapshots.md`](../graphify-content-addressed-snapshots.md).

## Browser verification

Use the in-app Browser pane with the checkout's `.claude/launch.json` entry
(`thingtime-web-<port>`), or a Chrome tab. Check desktop and 375 px, scroll to
the bottom, open menus/dialogs. When the pane is hidden, pointer actions time
out — probe with `javascript_tool` (`getBoundingClientRect`, `.click()`).

## Publishing

Feature/fix/docs PRs target `develop`; `main` only with explicit authorization
for that exact PR. Report the pushed branch, PR URL and the Vercel preview
(`pr-<n>.previews.dev.thingtime.com`). Add a `remix/CHANGELOG.md` entry under
`[Unreleased]`, a `PRs/<number>-<branch-slug>--<title-slug>.md` note for large
PRs (rename it once the PR number exists), `TESTING.md` lines for new bug
classes, and refresh the Graphify snapshot before the final commit.

The Web Platform runner is built by `build:platform` into `dist/platform`. Its
HTML references the exact JavaScript digest, and Vite/Vercel serve both assets
with no-store. Keep these outputs together when copying a runtime for testing;
`verify:vercel-output` checks the digest, isolated CSP and cache-header order.

Mac voice input follows `electron/lib/speech-recognition.cjs` → the signed
`macos/ThingtimeNode/Sources/ThingtimeSpeech` helper →
`remix/app/components/Lopu/desktopSpeechRecognition.ts` → the shared Lopu voice
engine. Packaging and permission setup are in `electron/README.md`; the desktop
mesh section of `TESTING.md` includes the installed-app acceptance checklist.

## Account drafts and templates

See [account-drafts-and-templates.md](account-drafts-and-templates.md) for the
private draft API, editor recovery, account isolation and independent media copies.

`build:draft` builds the isolated native renderer into `dist/draft-preview`;
normal client builds and PM2 development include it. The generated policy is
shared by Vite/Vercel headers and the offline MCP capture process. See
[no-login draft setup](../no-login-draft-preview.md); its QA uses a uniquely
named canonical PM2 app on ports 22460–22462 and a new disposable replica.


`electron test/fixtures/folder-sync-host.cjs` is an isolated desktop folder-host
check: new temporary profile, real Chromium session/IPC, synthetic native dispatch.
It never registers or reconfigures the installed Node. The shared browser fixture
`/scripts/mobile-sync-editor.browser.html?platform=desktop` exercises the actual
editor with synthetic native/API replies. Neither proves signed installed Mac
transfers, restart journal recovery or native streaming throughput.
## Local API isolation

Vite always forwards to this checkout’s Nitro port. Missing Mongo/signing settings
return `503 LOCAL_API_NOT_CONFIGURED`; neither server selects production implicitly.
`remix/scripts/local-api-isolation-smoke.mjs` exercises built Nitro and Vite under
a macOS OS network sandbox, including direct-IP and redirect denial. Fixture
requests accept only a literal loopback HTTP origin and same-origin uploads.
Keep backend/browser network isolation and dedicated test credentials in place.

## Gateway runtime and Mongo admission

## Local workflow steps and Lopu chat

Lopu replies run as workflow steps (`app/api/utils/lopu/continuationSteps.server.ts`,
`runLopuPart`). In dev, `workflow/nitro` builds `remix/node_modules/.nitro/workflow/steps.mjs`
and loads it with Node's native ESM loader. Local step state is kept in
`remix/.workflow-data/`. Every external import in that bundle must therefore
load in plain Node. `remix/patches/@workflow__builders@4.1.6.patch`
(vercel/workflow#3157, #4442) inlines JSON so attribute-less and named JSON
imports work. Run `test:dependencies` (`scripts/workflow-step-bundle.test.mjs`)
when you change workflow versions, add JSON imports to step code or touch the
patch. For a live reply without model credits, use `LOPU_CHAT_PROVIDER=test`
and a local admin account. Grant it local test credits through
`POST /api/v1/admin/lopu/credits`.

## Commander native background indexing

`Commander/apps/daemon/src/services/indexing.ts` schedules coalesced subtree updates and periodic full reconciliation;
`filesystem-indexer/crates/indexer` owns transactional SQLite/WAL snapshots, ignore traversal and unique counters.
`Commander/script/dev-parallel.sh` runs an isolated native development bundle beside the installed app;
`Commander/script/verify-background-index.mjs` verifies its real bundled daemon against disposable filesystem events.
Run Commander typecheck/tests, both Rust crates and the native checks in `Commander/docs/TESTING.md`. Index status
changes negotiate the daemon's `commander.index-status` capability; no Thingtime data API is added by this lane.

## Shared Rust filesystem workspace

`filesystem-indexer/Cargo.toml` owns the local `core`, `indexer` and `ffi` crates
and one lockfile. Native build scripts reference these paths directly; no
registry release is required. `filesystem-indexer/README.md` documents consumers,
iOS toolchains and isolated build outputs. Run workspace Cargo tests, the linked
Swift/Rust fixture (`apple/FileSync/test-embedded-rust.sh`) and affected native
host suites before signing and installing. Release listeners include changes in
this directory for every consuming app.

The iOS TestFlight workflow resolves the stable Cargo executable through rustup,
preserves custom toolchain homes and installs device plus arm64/x86_64 simulator
targets before its pre-credential native tests. Its executable setup regression
is `node --test iOS/scripts/tests/rust-release-toolchain.test.mjs`; the fixture
runs the actual workflow step without downloading a toolchain or using secrets.

The early Mac sync fixture uses `scripts/mac-fixture-tls.mjs` and the test-only
`mac-fixture-worker-trust.cjs` preload for ephemeral HTTPS byte storage on 28313.
API/native identity remain on 28311; only the exact canonical transfer-worker
child receives the public test CA. `mac-fixture-tls.test.mjs` covers correct,
wrong and missing CA trust plus unrelated-child isolation. No OS trust changes.

Native Release packaging uses the explicit shipping-product set in
`macos/ThingtimeNode/scripts/build-bundle.sh`, shared by build, executable checks
and copying. Test-only Swift fixtures remain in the debug lane. Run
`electron/test/native-bundle-build.test.cjs` for required-product failure/missing
executable refusal before staging, then the canonical signed bundle verification.

Fixture phase evidence uses `FixtureReceiptObservations` and request timing in
`mac-fixture-transport.mjs`; native clock provenance lives only in the
`Tests/MacFolderSyncFixture` executable (`--self-test-timing`). Proof observers
must drain before success/resume while leaving the consumer unblocked. Shipping
Swift sources, authorization, rates and native active-slot policy are unchanged.

## Encrypted attachment download CORS regression

`remix/scripts/test-password-file-download.mjs` exercises the real password
attachment UI against a separate synthetic storage origin. It rejects missing
GET CORS, then verifies an exact-origin response downloads decrypted bytes at
desktop and mobile widths. See TESTING.md for invocation and production checks.

## Protected preview retirement listener

`.github/workflows/develop-pr-preview.yml` forwards optional exact deployment
selection and a boolean dry-run flag to the separately deployed `github-actions`
controller. Run `node remix/scripts/workflow-caller-contract.mjs` for the thin
listener contract. See [the rollout](../../README.md#reviewed-preview-retirement)
and the preview-retention checklist in [TESTING.md](../../TESTING.md). Policy,
authorization and execution remain protected controller work; the caller adds no
runner, secret handling or deletion implementation.

## Reviewed retained-preview maintenance

`.github/workflows/develop-pr-preview.yml` forwards the optional pinned main
artifact commit, manifest path and SHA-256 only to the protected controller.
Frozen manifests and protection overlays live under `ops/preview-maintenance/`;
the [artifact runbook](../../ops/preview-maintenance/README.md) describes exact
source reconstruction, provenance and honest maintenance metadata. Run
`node remix/scripts/workflow-caller-contract.mjs`; protected controller tests
cover trust, source fences, atomic promotion and retention. Live candidate and
protected-browser acceptance remain required before a protection rollout.
