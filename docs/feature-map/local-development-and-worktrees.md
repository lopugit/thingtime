# Local development and worktrees

Native Webpage resolution now admits both existing GET/POST handlers on the
protected SQLite home (`api.webpages-resolve` 1.20.0). Run `test:native-things`,
`test:api-capabilities` and the bundled SQLite HTTP fixture. The handler suite
covers exact text/dependencies, site defaults, private/workspace/external
read audiences and revocation; protected metadata fixtures are labeled. No
Actions execute and PAT/app credentials do not gain account authority. Native
composed create/update share exact transaction/effect identity and rollback.
Namespace quota and byte-budget adapters remain guarded foundations pending
normal service billing, token pruning and retention integration. See
[native runtime](../native-web-bundles.md).

## Current managed-local update acceptance

The `managed-local-dialog` receipt on the36e46bb6 payload proves actual
safeStorage/bundled Mongo, normal browser login, signed staging,70-second dirty
refusal, canonical persistence/reload,45-second real HTTP-work protection and
automatic fresh app/Mongo processes with the same account sessions, exact private
Thing/revision/edit and encrypted profile. The pending release clears after
confirmation; desktop/mobile drawer checks and cleanup pass. The idle leg is the
library, not Home-specific idle or native AutoFill recovery. Source, focused UI,
build/API, installed development acceptance and production trust remain distinct.
[Actual receipt](../../artifacts/anonymous-release-2026-11-12/native-auto-activation/managed-local-dialog/verification.json).

## Native web bundle releases

`native-bundles/{release,inventory,host}.cjs` owns signed executable inventories and
runtime compatibility; `package-release.mjs` packages verified immutable releases
from the actual Electron web build. `electron/lib/web-bundle-store.cjs` retains
confirmed versions separately from launch trials. Run
`node --test native-bundles/*.test.cjs electron/test/web-bundle-store.test.cjs electron/test/native-bundle-build.test.cjs`.
The real `build:web`/`verify:web` paths prove build metadata and complete inventory;
unit tests alone do not prove installed updates. See [native web bundles](../native-web-bundles.md)
for the remaining API and iOS work. `electron/lib/web-bundle-launch.cjs`,
`main.cjs` and `desktopRendererReady.ts` gate trial promotion on real server and
renderer startup. `verify-web-bundle-startup.mjs` exercises the installed isolated
development app, including early-import failure and fresh-process rollback;
its React-boundary fixture uses a separate Chromium process. Run launch/host,
renderer-readiness and desktop-shutdown tests with the store checks.
`archive.mjs` streams the shared stored ZIP/ZIP64 format; the registered catalogue
and exact-range content routes are mapped in [API capabilities](api-endpoints-and-capabilities.md#native-web-release-catalogue-and-content).
`web-bundle-download.cjs` negotiates them, resumes exact 2 MiB windows and checks
signed file hashes; `web-bundle-updates.cjs` stages after healthy startup for the
next normal process start, without live-editor reload. Cover both modules' tests
with cancellation/retry/cleanup and keep real selected-origin downloads distinct
from synthetic transport fixtures. Empty shipped trust disables production
background download until supported provisioning.

`iOS/scripts/native-runtime-probe/` and `iOS/scripts/native-image-probe/`
preserve isolated actual Node 24/bcrypt and Sharp/libvips experiments. Genuine
image operations, canonical Nitro and its manifest through native Fetch now pass
on the recorded prior bundle. The probe preserves the runtime's required
`UNDICI_NO_WASM_SIMD=1` default. See the [current image probe](../../iOS/scripts/native-image-probe/README.md).
The separate `iOS/scripts/native-sqlite-probe/` runs frozen real document/collection
modules in the imported Node runtime. It proves transactions, BSON fidelity and
committed WAL recovery after an ownership-verified SIGKILL in a disposable
simulator. Exact receipts and cleanup are retained; canonical API selection,
full app integration, physical devices and runtime reproducibility remain open.
[SQLite probe](../../iOS/scripts/native-sqlite-probe/README.md).

`electron/scripts/verify-web-bundle-auto-activation.mjs` uses a separate
remote-mode development workspace and synthetic signed catalogue/content fixture.
It verifies real download/staging after baseline startup before dirty/background
checks. Actual native control, dirty refusal and submitted/persisted/hard-reload value
now pass on a recorded checkpoint. Automatic replacement timed out; a closed
editor projection fix is observed in the next actual renderer, whose text-entry
readiness assertion then stopped the run. Automatic replacement remains open. See [partial acceptance](../../artifacts/anonymous-release-2026-11-11/native-auto-activation/README.md).

## Embedded document storage foundation

Keep both local providers. macOS packaging embeds pinned MongoDB through
`electron/scripts/build-mongodb.mjs` and `lib/bundled-mongodb.cjs`, including
source/license/notices. `lib/local-runtime.cjs` owns its authenticated replica,
profile data and lifecycle. `scripts/test-bundled-local-runtime.cjs` uses the
actual `startRendererServer` owner around compiled `node_middleware`; running
that middleware file alone does not start an HTTP listener. The disposable
offline check covers normal API registration, private CRUD, two-account ACLs,
session/content retention after API+database restart and stale-revision refusal.
Build the desktop web/database artifacts first. This does not substitute for
signed app acceptance. [Evidence](../../artifacts/anonymous-release-2026-11-12/mongo-provider/README.md).

`remix/app/api/utils/documentStore/{contract,sqliteStore}.ts` provides a
transaction-scoped file store for exact BSON bytes, with ordered paged scans,
rollback and serialized async callbacks. The caller supplies an absolute path;
no account authority, API capabilities or Mongo-compatible behavior is inferred.
`test:document-store` runs actual SQLite file and fresh-process recovery checks
and is included in `test:unit`. The runtime needs Node 24 with `node:sqlite`.
`collectionContract.ts` and `collectionProvider.ts` add an explicit typed native
collection vocabulary over that transaction boundary: conditional mutation,
ordered paging and durable sparse/multikey single-field uniqueness. The existing
test command also runs `collectionProvider.test.ts`, including cross-collection
rollback, competing revision claims and hostile/unsupported input admission.
This scan-based adapter is not Mongo syntax/parity or an activated API provider.
Canonical query translation, complete ledger/history and ACL route acceptance,
efficient indexes and native profile bootstrap are still required.
Do not select this store in production merely because these foundation tests pass.

`documentStore/nativeUserStorage.ts` consumes canonical `applyUserStorageDelta`
through an opaque owner/home-plane transaction capability. The persisted ordinary
account and trusted ready ledger are validated before entering the callback.
`storage/userStorageAdmission.ts` shares existing allowance/ready/quota policy
with Mongo. `nativeUserStorage.test.ts`, included in `test:document-store`, covers
real-file accounting, competing claims, rollback and escaped-session refusals.
Synthetic history rows do not prove the canonical Timeline adapter. Character,
pending/reconciliation/deletion recovery and API identity/session bootstrap
remain disabled gaps. [Evidence](../../artifacts/anonymous-release-2026-11-12/sqlite-accounting/README.md).

The native 1.3 activation host negotiates the process-local Nitro runtime-work
contract and combines its reservation with the HTTP and ChatGPT admissions.
The existing `getInfo` bridge adds an allowlisted activation projection used by
the actual gate; the isolated verifier negotiates its origin/version. Development
pending-release heartbeats distinguish main-process observation from renderer
IPC failure. Keep diagnostic callbacks read-only and test throwing discovery.
Optional closed-enum checkpoint/cancellation reasons preserve the exact current
window/nonce checks and old two-field clients. Run the renderer/safety unit tests
and `node --test remix/app/utils/desktopBundleActivation.browser.test.mjs`;
the latter uses real Chromium MutationObserver with synthetic host controls.
The close coordinator retains operation/nonce ownership after cancellation until
the dispatched close actually ends. Its focused tests cover delayed veto/closed
events and exactly-once release/relaunch. Closed-enum development lifecycle
observations distinguish close, disconnect, send completion and service cleanup;
they never authorize shutdown or claim a replacement process exists.
`CustomDrawerItems` omits its known closed editor from the rendered projection;
open drafts and Builder layouts retain every saved block. The global unknown-draft
guard still protects hidden unsaved editors. Run `test:nav` for the projection.
Stream cancellation and request timeout tests must retain actual producer,
cleanup and write lifetimes. Run the native activation/launch/runtime checks,
`test:environment-gateway`, and the changed provider, backup, moderation,
notification, inventory, catalogue and overview regressions. Actual automatic
replacement remains an independent installed-app acceptance requirement.

`auth/{sessions,sessionRepository,sessionCore}.ts` now separates canonical
session persistence from driver syntax. Mongo remains the default; the internal
`documentStore/nativeSessions.ts` adapter requires an exact, active home scope.
Real SQLite tests exercise the existing creation/live-read/revocation helpers,
unique identities, restart retention and detached-scope refusal. The BSON encoder
rejects hostile metadata before serialization. `test:document-store` includes
these checks. Native registration, wider transactions, TTL cleanup and API
selection remain incomplete; this module does not activate a database provider.
[Session evidence](../../artifacts/anonymous-release-2026-11-12/sqlite-sessions/README.md).

### First-launch local home and isolated helper acceptance

`local-workspace/localHomeBootstrap{,.client}.ts` and the ordinary `RootRecovery`
provide explicit device-home initialization only after compatible exact-origin
native negotiation. `ThingtimeLocalWorkspaceFence.swift` and `WebView.swift`
retire document identity on every navigation and recheck live document state against the immutable bundled runtime origin
after async cookie proof. Existing/pending workspaces and account authority refuse
initialization. Run `test:local-workspace` and the native fence fixture; actual iOS
New/Rename/reload remains required beyond controlled browser evidence.

`electron/scripts/password-helper-identity.mjs` and `build-native-passwords.mjs`
validate isolated signed helper identities/resources before/after dev-snapshot
copy. `verify-isolated-password-helper.mjs` uses the separate compile-guarded
native fixture and canonical atomic `PasswordSessionStore.saveIfAbsent` to verify
exact synthetic authority without overwriting unrelated state. Run the focused
password-helper tests and shared Swift package, then the real helper proof.
`verify-web-bundle-auto-activation.mjs` accepts the explicit
`--password-helper-app=`, `--password-helper-host=`, `--password-helper-team=`
and `--password-helper-signing-identity=` options together. Its opt-in QA workspace
follows actual signed download, dirty refusal, normal persistence, automatic
replacement and readback. No production credential or release trust is supplied
by these fixtures. Retain the verified
development build separately from disposable QA profiles/processes.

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

`app/api/utils/deployment/environmentGateway.ts` guards driver and cached-collection
access; configured followers skip `server/plugins/mongo-warmup.ts`. Owner streams
and detached work retain their admission during promotion, then drain pools and
readiness caches. `mongodb/indexLifecycle.ts` coordinates the canonical index plan
with a durable fingerprint and renewable lease; normal writes require readiness,
while authenticated admin migrations use the scoped recovery path.
`test:collections` covers lifecycle/admission/recovery; `test:environment-gateway`
covers forwarding and ownership. The built acceptance runner creates isolated
synthetic API identities under a verified OS network boundary. See
[the gateway runbook](../environment-api-gateway.md).

## Password AutoFill release tooling

`electron/scripts/build-native-passwords.mjs --prepare-signing` exports a reviewed
native Git closure and builds the canonical Xcode/local-package graph under
network denial. `password-provider-release.mjs` owns private state, artifact and
manual-profile/entitlement binding, bounded cleanup and the release contract;
`sign-native-passwords.mjs` consumes an independently reviewed manifest digest
and stages timestamped Developer ID signatures without installation or candidate
execution. It reuses `verify-password-provider.mjs` with a sanitized command
environment and explicit fixed bundle IDs; legacy callers retain their defaults.
See README "Prepare and sign the standalone Password AutoFill companion" and
TESTING.md's split companion checklist. Safe checks:
`node --test electron/scripts/password-provider-release.test.mjs`.


Standalone companion recovery uses `WebConnection.swift`,
`PasskeyRegistration.swift`, `SessionStore.swift` and `PasswordClient.swift` under
`apple/Passwords/Sources/ThingtimePasswordCore/`, with the private native connection
view in `macos/ThingtimePasswords/PasswordSetupEditor.swift`. Explicit companion
links are independently owned; Electron's automatic host lifecycle cannot adopt
or delete them. `NativeRecoveryTests.swift` covers synthetic failure/retry and
ownership boundaries. Signed installed-device passkey creation/assertion and
Keychain/AutoFill acceptance remain separate gates. Provider prerequisites and
vault labels are in [provider-access-setup.md](../provider-access-setup.md).
