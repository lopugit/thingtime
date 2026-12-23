# Thingtime Electron

This directory packages the existing `remix/` web app, the bounded MCP desktop
runtime, and the signed native macOS Thingtime Node as one desktop application.
It does not duplicate the web source. The deterministic resource build stages:

- the Vite client and Nitro server under `electron/dist/web`;
- MongoDB Community Server 8.0.34, its source and licenses under
  `electron/dist/database/mongodb`, plus the MongoDB driver under `electron/dist/database`;
- `ai-connectors.mjs` and `thingtime-node-runtime.mjs` under `electron/dist/ai`;
- the signed local/production or ad-hoc UNSIGNED `Thingtime Node.app` under
  `electron/dist/native`.

`electron-builder` places the node at
`Thingtime.app/Contents/Helpers/Thingtime Node.app` and the runtime under
`Contents/Resources/ai`. Electron creates the per-user LaunchAgent only after
an explicit confirmed registration action; no second static agent is packaged.

## Commands

From the repository root:

```sh
corepack pnpm@10.12.1 --dir electron install
npm run build-electron
```

Useful direct commands:

```sh
corepack pnpm@10.12.1 --dir electron build:web
corepack pnpm@10.12.1 --dir electron verify:web
corepack pnpm@10.12.1 --dir electron build:native
corepack pnpm@10.12.1 --dir electron verify:native
corepack pnpm@10.12.1 --dir electron test
corepack pnpm@10.12.1 --dir electron dev
corepack pnpm@10.12.1 --dir electron dev:parallel
corepack pnpm@10.12.1 --dir electron dist
corepack pnpm@10.12.1 --dir electron dist:unsigned
corepack pnpm@10.12.1 --dir electron install:local
```

`dev` and `dev:parallel` run the same unsigned development lane. It builds the
web/AI resources and starts Electron with a temporary, isolated user-data
profile. The development process has its own application name, loopback port,
session, and login state; it can run beside the signed app in
`~/Applications/Thingtime.app`. Without a named workspace it still talks to
the production API (`/api/v1/health/nitro` on its loopback port reports
`origin: https://thingtime.com`), so never register a test account or write
test data in it, and read that origin before any write in a development app. Its Node bridge is deliberately disabled, and
it cannot register, stop, restart, or reconfigure the installed Thingtime Node
LaunchAgent. Quit the development app or press Ctrl+C to stop it; the launcher
then removes its temporary profile and staged `electron/dist/web` and
`electron/dist/ai` bundles. Use this lane for renderer and ordinary desktop
iteration. Exercise Node/XPC and other signature-sensitive behavior in the
final signed, installed app after the canonical tests and `build` +
`install:local` commands. The development app does not replace the installed
copy or its service.

For ongoing testing, retain a named development workspace instead of deleting
the build and synthetic session on quit:

```sh
corepack pnpm@10.12.1 --dir electron dev:parallel --workspace=my-workspace --prepare-only
open "$HOME/Applications/Thingtime Dev my-workspace.app"
node electron/scripts/dev-parallel.mjs --workspace=my-workspace --stop-workspace
```

The named app has its own development bundle identifier, app name, encrypted
profile, authenticated managed MongoDB replica and deterministic loopback API,
database and inspection ports. `development.json` in that workspace records the
source revision, paths and ports. It snapshots the canonical desktop source and
web resources, installs its own production dependencies, and copies no ignored
Remix environment files or account credentials. The source checkout can later be
archived without removing those retained dependencies. The Node/XPC bridge stays
disabled; this unsigned UI lane does not establish privacy-permission acceptance.
Preparation refuses active launchers or detached child groups and retains the
previous snapshot until its replacement verifies. It never replaces the stable
`~/Applications/Thingtime.app` or its data/services.

`--prepare-only --use-staged` reuses already verified web resources when only
desktop tooling changed. To make a disposable account an admin, register it
through the normal local API first, then put only its non-secret username in
workspace `settings.json`, for example `{"adminUsernames":["synthetic-dev"]}`,
and restart this development app. Do not put passwords or tokens in that file.
Quit preserves the build and session; `--stop-workspace` stops only verified
workspace processes. After stopping, remove only `~/Applications/Thingtime Dev
my-workspace.app` and its exact Application Support workspace directory to clean
up that generated development app and disposable data. A fresh encryption namespace that
requires human consent remains a prerequisite; do not reuse another app's
Keychain item or weaken encryption.

Use the repository's exact Corepack pin for packaging. The build preflights
that version and gives electron-builder's nested dependency collector an
isolated temporary `pnpm` shim resolving to the same pin, so an unrelated
global pnpm cannot silently change the packaged dependency graph. The shim is
removed after success or failure.

Concurrent worktree builds must use separate native staging/cache roots. For
example, run the following from the worktree's repository root, replacing
`my-worktree` with its unique name:

```sh
THINGTIME_NODE_CACHE_ROOT="$HOME/Library/Caches/com.thingtime.desktop.node/my-worktree" \
  corepack pnpm@10.12.1 --dir electron build
```

The cache must remain under `~/Library/Caches/com.thingtime.desktop.node`.
SwiftPM serializes its own build directory, but the shared default bundle-stage
directory can still be replaced by another build during signing. Keep each
worktree's cache override for subsequent native verification/build commands,
and coordinate replacement of the single installed app before installing.

`build:web` runs the Remix/Nitro build with `NITRO_PRESET=node_middleware`,
materializes `remix/.output` into `electron/dist/web/.output` without external
worktree symlinks, and builds both MCP desktop entry points. `build:native`
builds the SwiftPM helper and one-shot XPC bridge, signs them with the explicit
`THINGTIME_NODE_SIGNING_IDENTITY` or the first available Apple Development
identity, verifies that signature, and stages a clean copy. `verify:web` also
requires the MCP runtime, while `verify:native` checks bundle identifiers,
same-leaf-certificate stable signatures, paths, the Electron-authoritative
login-registration contract, and symlink-free resources.

`build` is the local path. It preserves the exact Apple Development or Developer
ID signing identity of an existing `~/Applications/Thingtime.app` when that
identity is still available; a fresh installation defaults to Apple Development.
It builds all resources, asks `electron-builder` to sign the full app with that
same identity and Hardened Runtime, then validates the outer app, nested node,
bridge, bundle identifiers, team identifiers, and designated requirements. It
never falls back to an ad-hoc signature. A Developer ID local build is not a
notarized distribution release; the production `dist` path still requires
notarization and Gatekeeper verification. `install:local` accepts only that
verified build, copies it to `~/Applications/Thingtime.app`, verifies the
installed copy again, registers it with LaunchServices, and asks Spotlight to
index it. If the exact managed Thingtime Node service is registered, installation
stops it before replacement and restarts it only after the installed signature
and executable verify. Any replacement or restart failure restores the prior app
before restoring its service; foreign LaunchAgents and unmanaged node processes
are left untouched. Building does not install or launch the app; installation
remains an explicit separate command.

### Stable app: main only

`~/Applications/Thingtime.app` is the stable app. Only these may replace it:

- a clean local build of freshly fetched `origin/main` (`install:local`), or
- a notarized main release (`<base>+build.<run>.g<sha>`), through the in-app
  updater or Thingtime Recovery.

`build:web` records the source in `Contents/Resources/web/metadata.json`:
`gitBranch`, `gitCommit`, `gitDirty` and, for CI releases, `desktopRelease`.
The signature covers that file. Before replacing anything, `install:local`
fetches `origin/main` and refuses the build unless its recorded commit equals
that commit and its tree was clean. The checkout's `HEAD` is not enough:
the 13 December 2026 incident installed a feature-branch build whose commit
became an ancestor of `main` minutes later, while the app was 98 commits
behind. Refusals name the branch and commit and point at the separate-app
path. The in-app updater and Recovery have no checkout, so they accept only
notarized main releases. Pull request prereleases, `.unsigned` releases and
local branch builds never replace the stable app.

### Separate apps

Every other build (a branch, a PR prerelease, a local build, another worktree)
installs beside the stable app:

```sh
corepack pnpm@10.12.1 --dir electron run install:local --separate
corepack pnpm@10.12.1 --dir electron run install:local --separate=my-name
corepack pnpm@10.12.1 --dir electron run separate-app list
corepack pnpm@10.12.1 --dir electron run separate-app launch my-name
corepack pnpm@10.12.1 --dir electron run separate-app remove my-name
```

The same flow is **Install as separate app** in Settings → Desktop (versions
and recovery) and in Thingtime Recovery's cached and release views. It appears
for any cached build that is not a main release.

Each separate app is `~/Applications/Thingtime (<name>).app`. The name defaults
to `pr-<number>`, `main`, the branch slug or the short commit. It gets:

- its own bundle identifier, `com.thingtime.desktop.separate.<hash of name>`,
  so macOS privacy grants (TCC) and LaunchServices treat it as a different app;
- its own profile and local database under
  `~/Library/Application Support/Thingtime Separate Apps/<name>/`;
- its own renderer, API and database ports, chosen away from the stable app
  (28630-28632), the parallel dev lane (28640-28642), other separate apps and
  retained dev workspaces;
- its own agent-browser bundles and control socket.

The installer copies the bundle, then removes the Node helper and its
LaunchAgent, the Password AutoFill companion, the Share extension and the
`thingtime://` URL scheme, because those register system-wide under the
stable identifiers. It writes `Contents/Resources/separate-app.json` (name,
bundle identifier, ports) and re-signs the copy. At startup `main.cjs` reads that
marker before anything opens profile files, sets the app name and profile, and
runs with the same isolation as the parallel dev lane: no Node bridge, folder
sync, native uploads, AutoFill or Share target, and an isolated session
authority. A damaged marker stops startup instead of falling back to the
stable app's data. The Colima-backed agent runtime is shared infrastructure.

Signing: the copy is re-signed with the stable app's local identity
(Developer ID or Apple Development) when it is installed, else the first Apple
Development identity, else ad hoc. `THINGTIME_SEPARATE_SIGNING_IDENTITY`
overrides it (`-` for ad hoc). Re-signing keeps entitlements, flags and
Hardened Runtime, but drops notarization, so a separate app is a local copy
and not a distributable release. Its new designated requirement means it never
inherits the stable app's privacy grants; grant them separately if a test needs
them. Builds from before this feature (no `separateApps` marker in
`metadata.json`) are refused, because their `main.cjs` would share the stable
app's data.

Installing again with the same name updates that app in place, keeps its ports
and data, and refuses while it is running. `remove` deletes the app, its
profile, database, agent bundles and socket; nothing else is touched. There is
no limit on how many separate apps you install.

The dated local signature, designated-requirement, executable-hash, install,
and open acceptance boundaries for PR #68 are recorded in its
[implementation notes](../PRs/68-codex-thingtime-mcp-desktop-connectors--add-consent-first-thingtime-mcp-desktop-chat-bridge.md).

## Runtime

The Electron main process always starts and renders the packaged Nitro/React
build from a private `127.0.0.1` port. Remote deployment profiles are API/data
targets only: the bundled server proxies relative `/api` calls to the selected
origin, and the persistent node uses that same selected origin. A build can
seed an intended preview with `THINGTIME_DESKTOP_DEFAULT_ENDPOINT`; subsequent
selection is persisted by normalized URL (not a build-specific profile ID), so
relaunches, reinstalls, and renamed/removed build metadata cannot silently move
the app back to production. If the API target is offline, the packaged
interface still starts and can present the offline/error state instead of
navigating to a remote UI. External links open with the OS browser. The
renderer keeps `nodeIntegration` disabled and uses a narrow preload bridge for
desktop metadata, validated endpoint settings, and normalized AI source
batches. The bridge never returns provider credentials, cookies, archive
paths, custom-icon paths, or raw app-data roots.

For a local Vite checkout without self-hosted Mongo/JWT configuration, place a
public deployment origin such as
`THINGTIME_API_FALLBACK_ORIGIN=https://preview.example.com` in the ignored
`remix/.env.local`. Only HTTPS origins (or HTTP loopback origins for local
development) are accepted. Packaged Electron sets this value from its validated
desktop settings automatically; no database secret is bundled into the app.

The same origin check protects the local-node bridge. Renderer code gets fixed
operations only: node status, login-service register/unregister, pairing,
non-prompting permission preflight, allowlisted connector operations, and four
safe device action kinds. A paired Mac's battery card also has a narrow
`telemetry.battery` read through the signed setup bridge; the full
`telemetry.snapshot` remains forbidden there. It cannot choose a native method, executable, shell
command, LaunchAgent field, environment variable, or XPC destination. Every
connector/device mutation carries a caller-provided `commandId`; the native
durable journal rejects conflicting reuse and replays completed results.
Pairing and resume are native-confirmed separately. After an ambiguous response
or renderer restart, status exposes only `recoverablePairing: true`; the signed
node replays its Keychain-held claim through `pairing.resume` without returning
the pairing secret, key, nonce, credential, or proof to web code. The signed
claim provides integrity/key continuity and replay fencing, not platform
attestation.

Runtime requests first verify the entire signed outer app and both native children.
Later requests in that same integration instance still fully verify the helper and
bridge before each launch, and freshly compare the outer app's signed identity,
team and entitlements at the exact resolved installation path. They skip only
repeated outer resource traversal: the native bridge independently validates its
actual live parent with strict Apple signature validation before decoding a request.
Any verification failure clears that initial proof; changing installation paths
requires full verification again. Explicit verification, status, service
registration and release/install verification retain full outer checks. No TTL,
mtime or filesystem-watcher cache authorizes launching a child.

Folder-sync public capabilities are negotiated once for an exact live window,
generation, selected/local origins, owner and device. Invalidation or a changed
binding renegotiates. This feature snapshot never replaces fresh account checks
before/after native requests or the helper's paired-device authorization. Mac
file-access 1.12.0 combines authorized roots and conditions; its part source retains
native pinned range and pre/post-PUT validation while the shared transport retains
initial, pre-complete and final source verification. No whole-file capability is
advertised by this part adapter.

Electron invokes the signed `ThingtimeNodeBridge` as a bounded one-shot process.
That bridge is the only process that talks to the node's Mach-service XPC
endpoint. The node independently requires the same macOS user, an Apple-generic
signature from the same team, and one of its three exact client bundle IDs.
Requests and replies are capped at 1 MiB and time out; neither bridge uses a
shell, AppleScript, cookies, provider databases, or raw private app stores.

Desktop starts and maintains its bundled node when the default-on auto-start
preference is enabled. Turning it off leaves a stopped node stopped. A persistent
plist owner field survives macOS plist rewrites; legacy agents are adopted only
when they identify the same bundled helper, connector, runtime and Mach service.
The Desktop version is recorded so replacing an app at the same path restarts
the node with that build. Desktop Settings provides Start, Stop, and Restart controls with live status.
Stop preserves pairing and registration and suppresses automatic recovery for
the current Desktop session. A later launch follows the auto-start preference.
Node lifecycle mutations are serialized. The Node menu includes About Thingtime
Node with version, build, source commit, bundle ID, architecture, and management
mode. Manual registration remains available. Electron writes
a per-user LaunchAgent containing valid ordinary `<key>` fields and absolute
paths into the installed signed app, validates the plist, then calls
`/bin/launchctl` with fixed arguments (never through a shell). Bootstrap is not
followed by an unconditional immediate kickstart. The agent is `RunAtLoad` and
`KeepAlive`, so a Privacy & Security **Quit & Reopen** or crash produces one
launchd-owned replacement. The embedded helper refuses a direct LaunchServices
start unless its private Mach-service marker is present, preventing a second
menu item when macOS relaunches the permission identity. The agent receives the
selected endpoint and menu-icon identifier, plus the Electron executable and
`thingtime-node-runtime.mjs`. The MCP child receives only a small operational
environment allowlist (`PATH`, home/temp/user/locale paths, and `CODEX_HOME`),
plus `ELECTRON_RUN_AS_NODE`; API keys and arbitrary renderer values are never
copied.

The native connector drains its long-lived child pipe incrementally through
`AsyncBytes` instead of waiting for EOF. Each process generation owns its read
tasks, so completion from a canceled stale generation cannot clear or terminate
the replacement child. Approval replay after a web reload exposes only the
opaque/redacted safe projection, never private tool details.

Closing the Electron window still leaves the macOS application process and
registered node available; quitting Thingtime is a distinct action, and the
registered login node remains independently managed until the user turns it
off. The PR #68 installed-app acceptance additionally proves that Cmd+Q stops
Electron while both the launchd node and connector remain running.

Accessibility and Screen Recording remain non-prompting during startup and
status refresh. The settings UI's explicit **Request access** action invokes the
prompting system API in the signed native helper, then opens the exact Privacy &
Security pane and refreshes preflight after the system relaunch cycle. Device
writes are refused while the session is locked, and non-telemetry writes
require an unspoofable native Electron confirmation dialog before the signed
bridge marks them approved.

On macOS, the desktop window uses a hidden native titlebar so the web UI can
occupy the titlebar row. The preload metadata exposes titlebar measurements;
the renderer applies `html.thingtime-electron-desktop` and reserves the traffic
light area before placing the drawer trigger and top nav content. The top nav is
marked draggable, with inputs, links, and buttons marked non-draggable.

The native **View** menu offers **Zoom In**, **Zoom Out** and **Actual Size**.
With the desktop window focused, either Command or Control plus `=` / `+`,
`-`, or `0` changes the whole interface or resets it to 100%, including while
editing text. Plus/minus keypad keys work through their ordinary key values.
Each step changes Chromium's zoom level by 0.5; its native range and
origin-scoped zoom behavior apply, without a separate Thingtime preference.
Alt/Option chords, composition, typing and unrelated editing shortcuts pass
through. `electron/lib/window-zoom.cjs` consumes zoom input before renderer and
menu dispatch so each press applies once. Run `pnpm --dir electron
verify:window-zoom` for the real Electron keyboard/menu fixture; it opens a
temporary local document with a disposable profile and uses no Thingtime API.
The canonical runner uses a separate task process and fresh profile with
normal networking and Chromium's standard sandbox enabled. It clears inherited
Electron/Node switches, enforces a 30-second deadline and removes its profile
and process group. The fixture uses synthetic local data and performs no
sign-in or account writes. No network restrictions or exception flags apply.

The drawer settings modal shows a **Thingtime desktop** section inside the
desktop app. Endpoint profiles are stored locally in a versioned, atomic `0600`
`desktop-settings.json` under Electron's app-data directory. Production,
development, and the build's intended preview are pre-populated; users can add
up to 32 named HTTPS (or loopback HTTP) origins and remove inactive custom
profiles. Switching first probes `/api/v1/devices`, confirms the change, then
updates the renderer and LaunchAgent transactionally; a failed switch restores
both. Credentials, paths, query strings, fragments, and cross-origin redirects
are rejected. The Thingtime application menu mirrors the saved profiles so a
working endpoint remains selectable if a remote renderer is broken.

The same local settings choose the native menu-bar artwork: coloured,
template, black, white, pink, or blue four-square tree; coloured/template/
black/white full pixel wordmark; or one private custom image normalized to a
bounded PNG. Only the chosen public identifier enters the LaunchAgent unless
the custom option is active. The Electron app icon is an Icon Composer
`.icon` bundle whose exact Thingtime canopy/trunk artwork has light and dark
background appearances; electron-builder compiles it during macOS packaging.
The nested `Thingtime Node.app` carries a separate generated ICNS: the four
green/brown Thingtime squares are smaller and separated, with each connected to
a central pink/red mesh square. Native bundle verification requires both that
resource and its `CFBundleIconFile` declaration before the helper can be
embedded.

The same settings surface includes **Thingtime versions & recovery**. It follows
every public GitHub Releases page returned by the API (with loop detection),
searches by SemVer, PR, branch, or commit, and accepts only a GitHub-hosted
macOS `.zip` asset. Before a version can be launched or installed, Thingtime
extracts it into
`~/Library/Application Support/com.thingtime.desktop/release-cache/`,
checks the full nested app for its Developer ID signature, hardened runtime,
notarization staple, exact Thingtime bundle IDs, and matching signed native
node. A failed download or verification never changes the installed app.

**Launch** performs a recovery handoff: it starts a tiny detached helper, quits
the current Thingtime instance, and only then opens the selected cached app, so
two versions never operate the same user data concurrently. **Install** first
caches the presently installed production app, then uses that same handoff to
run the existing atomic installer, restart the managed node only if it was
registered, verify the replacement, and reopen it. That installer restores the
prior app and node if any replacement step fails. The cache keeps up to twelve
explicitly verified bundles; remove an old entry from the UI before adding a
thirteenth. **Reveal cache** makes the recovery folder accessible even if a
future app UI is broken. If GitHub is offline, the settings surface still shows
and permits launch/install of local recovery bundles; only browsing or caching
new remote versions waits for GitHub to return.
Auto-check remains stored at
`thingtime.settings.electron.${sessionHash}AutoUpdateEnabled` and defaults to
on; it is a notification preference, never permission to install silently.

### Standalone Thingtime Recovery

`macos/ThingtimeRecovery` builds **Thingtime Recovery.app**, a small native
SwiftUI application which stays separate from every Electron app version. It
reads the shared desktop cache above, keeps its own verified launcher copies in
`~/Library/Application Support/com.thingtime.desktop/recovery-cache`, and uses
a separately signed helper to wait for the current app to exit before atomically
switching either app. Replacing Thingtime Desktop saves the current verified
desktop bundle first; replacing Recovery saves the current launcher first.

The native app queries public GitHub Releases and distinguishes
`Thingtime-Electron-App-Release-*.zip` from
`Thingtime-Recovery-App-Release-*.zip`; Electron will never mistake a recovery
asset for a desktop update. Build and install the local Apple Development copy
with:

```sh
swift test --package-path macos/ThingtimeRecovery
macos/ThingtimeRecovery/script/build_and_run.sh --verify
```

Production CI passes its imported Developer ID identity and notarization API
key to `macos/ThingtimeRecovery/script/build-production-release.sh`. That
script signs the helper before the outer bundle, notarizes a ZIP, staples the
app, then runs strict codesign, Gatekeeper, and stapler verification before it
emits the companion release ZIP. While those credentials are absent, the
owner-approved PR workflow can call
`macos/ThingtimeRecovery/script/build-unsigned-release.sh`: its output is
ad-hoc signed only, carries `UNSIGNED` in both asset name and SemVer suffix,
and needs explicit macOS approval before first launch.

## GitHub Releases

`.github/workflows/electron-release.yml` is the event-entry shim on `main`. It
runs after a push changing `electron/**`, `MCP/**`, `macos/**`,
`filesystem-indexer/**`, `remix/**` (the bundled web UI), `apple/**`,
`iOS/ShareSupport/**`, or the workflow itself. One release runs at a time and
only the newest waiting merge stays queued, so a burst of merges produces one
follow-up release. It then delegates without running repository code to the protected
`github-actions` control plane. That protected workflow must
type-check/test/bundle MCP, test and release-build both Swift executables, and
run the Electron bridge tests before packaging. It creates a tag like
`electron-v0.1.0+build.10423`, and attaches the generated `.dmg`, `.zip`, or
`.pkg` assets to a GitHub Release titled `Thingtime Electron App Release
0.1.0+build.10423`.

The trusted production lane is intentionally blocked until the protected
workflow has a **Developer ID Application** certificate and notarization
credentials. Apple Development is correct for stable local TCC testing, and
Apple Distribution is for App Store workflows; neither substitutes for
Developer ID direct distribution. `pnpm --dir electron dist` requires an
imported Developer ID Application identity plus one complete electron-builder
notarization set. It enables Hardened Runtime and `mac.notarize`, then requires
strict signature, Gatekeeper, and stapling validation.

`pnpm --dir electron dist:unsigned` is a separate temporary PR-release command
which requires a version ending in `.unsigned`. It deliberately uses ad-hoc
signatures, no Apple team identity, and no notarization. It must never be
described as a verified update. Thingtime Recovery shows those releases with an
UNSIGNED badge and requires acknowledgement before caching, launching, or
installing one; macOS may still require **Privacy & Security → Open Anyway**.

The protected workflow currently lives on another ref and remains stale, so its
signing change must be made there before publication can resume. The required
control-plane patch is recorded in [PRODUCTION_RELEASE.md](./PRODUCTION_RELEASE.md).
Until that patch and its GitHub secrets exist, release failure is expected and
safer than publishing a TCC-unstable artifact. See electron-builder's official
[macOS notarization](https://www.electron.build/docs/notarization/) and
[macOS signing](https://www.electron.build/docs/features/code-signing/code-signing-mac/)
documentation for the credential contract.

The base version is read from `electron/package.json` and is not changed by CI.
The workflow appends SemVer build metadata from the GitHub Actions run number
for automated builds only. Change the base version in `electron/package.json`
only when a human intentionally asks for a real product version bump. The
packaged app stores the full CI release version in `electron/dist/web/metadata.json`
so the updater can distinguish `0.1.0+build.10423` from `0.1.0+build.10424`
without requiring source-controlled version churn.

The signed **pre-release builder/releaser** is executable only on the protected
`github-actions` branch. `develop` carries a tiny
`.github/workflows/electron-pr-release.yml` listener that passes trusted PR or
manual events to that worker; the product PR itself never supplies signing,
notarization, or publishing code. The central worker revalidates a
same-repository owner PR with the `desktop-release` label, checks out its exact
head SHA without persisting a GitHub credential, tests before loading signing
material, builds both the Electron ZIP and independently signed/notarized
Recovery ZIP, then publishes a GitHub prerelease. Its SemVer includes source
provenance, for example
`0.1.0-pr.68.codex-thingtime-mcp-desktop-connectors.gabcdef123456`. The PR
number, normalized branch, and full commit are also retained in the release
notes. See [PRODUCTION_RELEASE.md](./PRODUCTION_RELEASE.md) for the required
secrets and exact gate.

### Automatic web updates

`lib/web-bundle-update.cjs` keeps the web interface current between app
releases, with no prompt and no restart. **Settings → Thingtime desktop → Load
web updates automatically** turns it off (`autoUpdateWeb` in
`desktop-settings.json`, on by default).

1. The Vite build (`desktopWebBundleManifestPlugin` in `remix/vite.config.ts`)
   writes `/desktop-web-bundle.json`: every emitted client file except source
   maps, with its SHA-256 and size, plus `builtAt`, `gitCommit` and
   `desktopContract`.
2. At launch and every 15 minutes Desktop reads that file from the selected
   https API origin. A build applies only when its `desktopContract` equals
   `DESKTOP_CONTRACT`, its commit differs from the installed bundle's, and it
   was built later than the installed bundle (and the active download).
3. Each file is downloaded once into `userData/web-bundle/files/<sha256>` and
   checked against its hash and size. Any mismatch activates nothing.
   `active.json` then records the build; the previous build's files are kept
   so open pages can still lazy-load their chunks.
4. The local renderer server serves the active build's `index.html` for
   document navigations and its hashed files under `/assets/`. Everything else
   (the API, `/credentials/import`, public files, social cards) still goes to
   the bundled Nitro server.
5. A window that loaded an older build reloads once on its next in-app
   navigation; a manual refresh picks the build up too.

It is off in local-runtime mode, because the local API is the installed
version, and in the development test app. Only the client bundle changes:
Nitro, the preload bridge and native code update with the app itself. Bump
`desktopContract` in both places when a newer client would break older
installed apps.

### Automatic app updates

`lib/app-auto-update.cjs` keeps an installed Mac current without prompting. It
runs only when Thingtime is running from `~/Applications/Thingtime.app`, and
**Settings → Thingtime desktop → Install app updates automatically** turns it
off (`autoUpdateApp` in `desktop-settings.json`, on by default).

1. About a minute after launch, then every four hours, it reads
   `/releases/latest` (falling back to the first page of releases).
2. It accepts only a main-lane release: a non-prerelease
   `electron-v<x.y.z>+build.<n>.g<sha12>` tag whose `target_commitish` is the
   full commit, with a desktop ZIP. GitHub's compare API must show that commit
   on `main`.
3. A release is newer when its build number is higher than an installed
   release's, when it descends from the installed commit, or, for a diverged
   or unpublished local build, when it was published after that build.
4. It downloads the ZIP into the shared release cache and extracts it. The
   candidate must pass `verify-signed-app.mjs --mode production` (strict deep
   `codesign`, Gatekeeper, stapled notarization), carry the installed app's
   Developer ID team (`6DQQ9V7C84` for official builds), and contain
   `metadata.json` naming the same release tag and commit. A failure leaves
   the installed app untouched.
5. It also caches a copy of the installed app for **Thingtime versions &
   recovery** when that copy passes production verification. Local builds are
   not notarized, so they are skipped.
6. When Thingtime quits normally (`will-quit`, after every window has closed
   and desktop services stopped), it starts the detached
   `install-cached-release.mjs` helper with `relaunch: false`. The helper
   waits for the app to exit, verifies the bundle and team again and installs
   it with `installLocalApp` (staged copy, Thingtime Node stop/start,
   `Previous Thingtime.app` rollback). It never force-quits, never touches
   user data, and is skipped when macOS reports a shutdown or restart.
   **Thingtime → Restart to Update** (also a button in Settings) quits
   normally and relaunches the new version.

The updater only removes bundles it downloaded itself, and keeps one staged
release and one recovery copy. A staged update is tried at most three times. State lives in
`release-cache/auto-update.json`; the helper writes the last install outcome
to `release-cache/auto-update-result.json`.

Rehearse an update with the development app against a scratch folder
holding an older signed release:

```bash
ditto <older-release>/Thingtime.app /tmp/rehearsal/Thingtime.app
THINGTIME_DESKTOP_AUTO_UPDATE_TEST_TARGET=/tmp/rehearsal corepack pnpm@10.12.1 --dir electron dev:parallel
```

Unpackaged builds honour that variable only. The rehearsal keeps its cache in
`/tmp/rehearsal/release-cache`. Its installer skips the LaunchAgent and
LaunchServices registration, so the real app and AutoFill provider are never
affected.

In local development, the Electron shell loads `remix/.env`, `remix/.env.local`,
and `remix/.env.auto` before starting Nitro so the desktop app sees the same
server-side env as the web dev stack. Do not commit secret-bearing env files.

### Mac voice input

Lopu's standard voice mode uses the bundled, signed `ThingtimeSpeech` executable
and Apple's Speech framework on macOS. Electron exposes Chromium's Web Speech
constructor but its remote recognition service fails with `network`; desktop
therefore negotiates `speechRecognitionVersion: 1.0.0` instead. Browser speech
and direct-provider voice retain their existing paths. No API key is required.

Press the microphone to request macOS Microphone and Speech Recognition access.
If refused, enable Thingtime under System Settings → Privacy & Security in both
categories. Nothing prompts or records at app startup. Recognition prefers
on-device processing when the selected language supports it; otherwise Apple's
service may process the audio. The helper does not save audio to disk.

One bounded helper belongs to the bundled main window and emits only transient
transcripts. Stop, reload, window close, renderer exit, parent exit and the
startup watchdog release capture. The existing Lopu engine pauses recognition
while processing/replying, and routes final text through the selected chat/model.
Run `pnpm --dir electron test` plus the `desktopSpeechRecognition.test.ts` and
`voice*.test.ts` tests in Remix. Verify a spoken turn and stopping capture in
the installed signed app; mocked callbacks cannot prove macOS recognition.

## Renderer restart verification

Desktop owns the HTTP listening socket and keeps its port in the profile's
`renderer-origin.json` (schema version 1, mode 0600). First startup binds port 0,
flushes the new record and publishes it without overwriting another launch's
record. Later startups bind exactly that port. An occupied port, unreadable or
malformed record fails before creating a window; no random-port fallback or
request to the other server is allowed. Stop the conflicting application and
retry. Preserve the record alongside the Chromium profile for recovery/backups.
Do not delete it as a routine startup workaround.

Only HTTP cache is cleared on launch. IndexedDB and localStorage retain the
shared sync records, keyed by canonical API origin/account/home/device/root.
This requires no new environment variables or credentials. Old random-port
origins are left intact but are not automatically migrated. Independent temporary
dev profiles still receive independent origins and are cleaned up by their owner.

After `build:web` and `verify:web`, run:

```sh
corepack pnpm --dir electron run verify:renderer-restart
```

The command creates a disposable profile, bundles the production journal,
executor and configuration draft modules using MCP's installed esbuild dependency,
and runs four separate Electron processes against the staged Nitro middleware.
It checks pending IDs/drafts, scope isolation, receipt recovery without replay,
a completion baseline and collision refusal followed by recovery. Native dispatch
is absent and receipts are synthetic; this is not signed installed Mac transfer
acceptance, a power-loss test or background-worker coverage. Installed app state
and its managed Node are never used or modified.

### Historical file export on Mac

History uses `fileExportVersion` 1.0.0 and the narrow `fileExportRequest` preload
method. The host opens a native Save panel, reads exact retained attachment
versions in 2 MiB ranges using the selected account's cookie session, verifies
the canonical multipart fingerprint from disk, and publishes exclusively.
Existing files and symlinks are refused, even if the Save panel offers Replace.
Choose a new filename instead. Paths, credentials and bytes stay in the host.
Account cookies, navigation, renderer loss, endpoint changes and app exit cancel
the active operation. There is no persistent folder grant or overwrite consent.

This foreground export requires attachment-content 1.14.0 or compatible 1.x
and a destination filesystem supporting exclusive hardlinks and directory fsync.
It is not a resumable backup export; an interrupted process can leave a hidden
`.thingtime-export-*` partial file in the chosen folder. The operation guards
parent identity but does not promise protection against an adversarial local
process continuously renaming the destination's ancestors.

Run `node --test electron/test/file-export.test.cjs` from the repository root.
After staging a web bundle with `build:web`, for the real native panel run `corepack pnpm@10.12.1 --dir electron exec electron
test/fixtures/file-export-host.cjs`, click Save this version, then accept the
suggested temporary destination. It checks 17 MiB against generated source bytes,
using the production preload/host and real Electron cookie-session requests.
Add `--headless` to exercise the packaged Nitro proxy with a fixture destination
instead of a native panel. Close the test window to remove its disposable
profile/output. This fixture
does not establish authenticated installed-app Timeline acceptance.

The `node_middleware` build explicitly enables Nitro static assets. Run
`verify:renderer-restart` against the staged bundle: it now compares every
startup script/style response to the packaged file, so a valid HTML shell alone
cannot hide a missing asset server and blank renderer.
