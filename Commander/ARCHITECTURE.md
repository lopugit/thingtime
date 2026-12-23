# Commander architecture

Commander is a keyboard-first desktop command launcher built as a shared product with thin native shells.
The architecture intentionally follows the Raycast 2.0 direction without coupling product logic to one OS.

## Runtime map

```mermaid
flowchart LR
  UI["React + TypeScript UI"] <--> D["Long-lived Node daemon"]
  D <--> R["Rust command search core"]
  D <--> F["Rust filesystem indexer"]
  F <--> S[("Private SQLite + FTS5 index")]
  F --> FS["Filesystem metadata"]
  UI <--> P["Typed native bridge"]
  P --> M["Swift/AppKit macOS shell"]
  P --> W["C#/WebView2 Windows shell"]
  P --> L["Linux WebKit shell"]
  D <--> T["Thingtime OAuth + app-data API"]
  D <--> E["Raycast compatibility workers"]
```

- **React/TypeScript** owns the launcher, actions palette, settings, extensions, and accounts UI.
- **Node.js** is the long-lived local control plane. It owns index scheduling, extension lifecycle, the loopback
  API, settings persistence, platform discovery adapters, and Thingtime sync requests.
- **Rust** owns deterministic command ranking plus a separate persistent filesystem metadata index. The reusable
  `commander-indexer` binary/library scans roots deterministically, inherits Git ignore rules, applies custom wildcard or
  regex exclusions, and queries a private SQLite/FTS5 database with the same typo-tolerant fuzzy scorer as commands.
  Both crates build for macOS, Windows, and Linux.
- **Swift/AppKit/WebKit** is the shipping macOS shell. It owns global shortcuts, native windows, the menu bar,
  launch-at-login, Keychain, file panels, application launching, activation, and lifecycle.
- **C#/.NET 8 + WPF/WebView2** is the Windows shell boundary. Its project and bridge contract live in `hosts/windows` so
  Windows support is implementation work, not an architectural rewrite.
- **Linux** uses the same daemon, UI, Rust binary, and bridge messages. Its host boundary is documented in
  `hosts/linux`; native integration can use WebKitGTK with a small Rust or C# shell.

## Trust boundaries

The daemon listens only on loopback and generates separate high-entropy UI and native tokens at each launch. Native
WebViews receive it in their initial URL; every mutation request requires it. Extension code executes in a
separate, bounded Node worker and never receives Thingtime credentials or the native bridge directly. Worker
threads contain lifecycle, crashes, timeouts, and JavaScript heap pressure; because they retain Node process
permissions, they are explicitly not an OS security sandbox.

Thingtime bearer tokens are credentials. The macOS shell persists them in Keychain under `{issuer, clientId,
userId}`. React is token-blind: a separate native-only daemon capability claims fresh tokens and unlocks saved ones
without returning bearer material to the renderer. The daemon never writes credentials to disk or logs request
authorization headers. Windows maps the same calls to Credential Manager; Linux should use Secret Service.

## One protocol

`packages/protocol` is the source contract for daemon, UI, Rust-facing models, and native bridge messages. The
shipping Swift bridge and the C# implementation contract mirror the same named methods; code generation and schema
conformance tests are the next portability gate. OS differences stop at that boundary. Per-command shortcut maps
and file drag requests cross this boundary as stable command IDs and absolute paths; only the native host registers
system hotkeys or constructs file-URL dragging sessions.

## Process lifecycle

1. The native host starts the bundled Node daemon on Commander's fixed loopback callback port and passes the
   bundled UI, Rust command-search, and Rust filesystem-indexer binary paths.
2. The daemon prints one JSON `ready` line containing the fixed callback port plus separate UI/native tokens.
3. The host creates the launcher and settings WebViews from that URL.
4. The daemon stays alive for the host lifetime; the host terminates the child process on exit.
5. Command candidates stream through the persistent Rust search child, avoiding per-keystroke process startup.
6. The daemon keeps separate filesystem-index reader and writer children against one WAL-mode SQLite database, so
   root search keeps using the last committed snapshot while a background scan is in progress.

The shared frontend builds separate entry points for Launcher and Settings. Settings is always a separate native
window. DOM overlays are acceptable only while they stay inside the launcher; platform popovers, action panels,
and tooltips move to native child windows when they need to escape bounds or preserve native focus semantics.

The launcher WebView stays warm between invocations and native compact/default mode changes resize the panel in
place. This keeps repeated global-shortcut presentation fast while preserving a separate settings window.

## IPC contract

| Link                  | Transport                                        | Required semantics                                                                                |
| --------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| React to native shell | WKWebView message handler / WebView2 postMessage | Correlation ID, 10-second timeout, bounded JSON values, one response per request                  |
| React to Node         | Authenticated loopback HTTP                      | Loopback only, per-launch 256-bit token, 1 MiB mutation cap, no-store responses                   |
| Native shell to Node  | Framed stdio handshake and process supervision   | Version gate, ready deadline, backed-off restarts (5 per 10 min), then crash surfaced to UI       |
| Node to search Rust   | Persistent JSON-lines stdio                      | Ordered requests/responses, structured error envelope, 64 MiB request cap, timeout/fallback       |
| Node to indexer Rust  | Correlated JSON-lines stdio                      | Request IDs, transactional scans, reader/writer isolation, bounded input and result counts        |
| Node to extension     | Worker messages                                  | Completion/error envelope, execution timeout, 128 MiB old-generation heap cap, forced termination |

When the service stops unexpectedly, fails to become ready or exits with status 75 after its heap watchdog sees
sustained pressure near V8's limit, the macOS shell tears down its windows and restarts the service on the same port
after 0.5, 2, 5, 15 and 30 seconds. It reopens the windows that were visible. A sixth failure within ten minutes stops
the loop and shows the service output, so a crash loop never runs unbounded. A busy port or a missing bundle resource
still goes straight to the user, because a restart alone cannot fix it.

The loopback UI-to-Node connection is an intentional Commander divergence from Raycast's primarily stdio topology:
it lets all three system WebViews reuse ordinary fetch without exposing a non-loopback listener. The native shell
still owns daemon supervision and capability negotiation.

## Extension render protocol

Each loaded extension command runs in its own `worker_threads` V8 isolate with a 128 MiB old-generation cap,
independent event loop, ephemeral instance ID, and explicit unload lifecycle. `@raycast/api` React components are
not mounted as untrusted DOM. A custom reconciler converts them to a platform-neutral render tree (`List`, `Grid`,
`Detail`, `Form`, `ActionPanel`) with callback IDs. Workers send ordered JSON Patch revisions; the Commander frontend
renders the trusted component vocabulary and sends events back by instance/revision/callback ID. Unsupported APIs
fail with a named compatibility error and appear in a per-command compatibility report.

The first MVP includes the isolation and manifest boundaries. Full view reconciliation is an explicit compatibility
gate before Commander may claim a view extension works.

## Performance budgets

- Warm launcher keypress-to-visible: p95 below 100 ms; cold first open below 700 ms on supported Macs.
- Hidden steady-state target: native shell below 50 MiB, Node below 100 MiB, WebContent below 150 MiB before extensions.
- Extension workers are lazy, unloaded after a grace period at root, and individually capped at 128 MiB old-gen.
- Icon/image caches are byte-bounded and modules outside the launcher path load lazily.
- Telemetry records process RSS/physical footprint, V8 heap, cold/warm presentation time, and daemon/Rust restarts.
- Filesystem scans default to two measured-optimal workers, 60% of total logical-CPU capacity, and a 512 MiB resident-memory ceiling;
  each limit is user-configurable and reported after a run.

## Filesystem indexing

The filesystem index is local device metadata, not Thingtime cloud data. It stores only path, display name, kind,
modification time, and size in `filesystem-index.sqlite3` with owner-only file permissions; it never reads file
contents. Commander indexes applications as a dedicated scope, then applications, files, and directories found in user-configured
roots. Application and filesystem roots are watched for changes. A new or
removed application bundle bypasses the ordinary quiet period (about 150 ms), is observed exactly into the live overlay
without waiting for descendant walks or the writer, and commits in its own delta page. Where only plain notifications
are available, the standard application folders are also swept with a few directory reads every minute, after each
watcher (re)subscription and after lost events, so an install with no native event still appears within a tick.
Full scans of applications, files and directories run when the index rules change, when the system reports lost
changes, on the scheduled interval (six hours by default, or "only when needed"), or immediately through the
built-in Index Now commands. Hidden items are included and entry count is unlimited by default; Search Settings can
apply an explicit machine-local cap. The status reports the live SQLite/WAL/SHM footprint.

### Live updates and the macOS change journal

Search Settings configures live updates and full scans separately: live updates have an on/off switch, a settle delay
(750 ms by default, at most 10 s) and their own optional timeout for saving changed paths; full scans have the
scheduled interval and the existing custom timeout. Only settings that change what the index contains (enabled,
roots, Git/hidden/custom ignore rules and the entry cap) form the content fingerprint and cause a rebuild; timeouts,
schedules, live-update timing and resource limits never hide or rebuild the saved index. While a rebuild is owed the
saved snapshot stays searchable through the current rules (`read_policy.rs`) rather than disappearing.

On macOS the daemon runs `commander-indexer watch`, a JSON-lines child process around one FSEvents stream on the
configured roots (or `/`, which also covers every mounted volume). It writes `started` (the current event ID, whether
history is being replayed, and each volume's device and FSEvents UUID), `changes` batches of `[eventId, flags, path]`,
and `mounted` with the new volumes after a mount. It stops when its input closes. On a busy Mac most changes happen in
ignored folders, so the child also receives the index roots and custom ignore rules and drops every change that all of
its roots would ignore (`event_filter.rs`). Such a batch names only the folders in `ignored`, which the backup inventory
uses, and `through`, the last event ID it covers, so the saved position still advances. Git ignore rules are applied
later, when a path is observed or saved. The watcher worker feeds those
paths through the same coalescing as plain notifications. A mount or unmount only reconciles the volume list: a newly
mounted drive is indexed as one path delta of that drive alone (with the full-scan timeout), and an ejected drive's
sources are pruned. Drives whose history is unavailable (read-only disk images, network shares) are still indexed on
mount. macOS reports a mount only beneath a watched path, so when no recursive subscription covers `/Volumes` (for
example a root of `/Volumes/Backup` without `/`), the worker also watches the `/Volumes` folder itself, not its
contents, and the daemon compares its root set once a minute as a last resort. A dropped subtree rescans that subtree;
a dropped root, an event-ID wrap or a moved root falls back to a full scan. When macOS only dropped this process's copy
of some changes because it fell behind (`UserDropped` on a root), the worker reads the journal again from the last
delivered change instead, and owes a full scan only after five attempts in a row make no progress.

Work per change stays small and bounded. The worker keeps up to 20,000 exact changed paths before it widens a burst to
its folder, and never widens to a disk, a volume or a folder above the home folder: that owes a full scan, which is
cheaper than one urgent save of everything. The daemon queues up to 50,000 paths and saves at most 1,024 at a time. Only
batches of up to 256 paths are also observed into the live overlay, while it holds fewer than 4,096 entries, and a
changed folder is looked into for about 4,096 paths; application bundles always are. Everything else becomes searchable
with its live save. Overlay entries are compared with the saved index at most every five seconds, also during a full
scan, and leave memory once they match.

The daemon saves `filesystem-events.json` beside the index (owner-only, written atomically): the last saved event ID,
the content fingerprint, whether a full scan is still owed and each volume's UUID. Each queued path carries the
sequence of its oldest unsaved change, so the saved event ID advances to just before the oldest change still waiting
rather than waiting for an idle moment a busy Mac rarely has. An owed full scan takes over the queued paths; if it fails
or times out they are queued again and saved one by one. On launch it resumes the journal from that event ID, so changes made while Commander was closed,
including on drives that were unmounted at the time, arrive as ordinary deltas instead of a full scan. A volume whose
UUID changed (erased, or its history purged) is indexed afresh by itself; a changed startup disk, a missing or
mismatched checkpoint, or an unfinished full scan schedules one full scan. If the journal child exits it is restarted
from its last event with backoff, then the daemon falls back to recursive `fs.watch` notifications and owes a full scan.

Each scan uses `ignore::WalkBuilder` with parent discovery enabled, so `.gitignore`, `.git/info/exclude`, and Git's
global excludes apply even when a configured root starts inside a repository. Additional glob and finite-automata
regex rules are compiled before scanning; an invalid rule rejects the new scan and preserves the previous committed
index. Descendant globs prune their matching directory, and the defaults skip macOS `.noindex` trees. Application
bundles plus macOS document/media package directories are indexed as one item and never recursively traversed.
Extensionless executables, aliases/hard links, symlinks, sockets, FIFOs, and device nodes remain searchable metadata
references; links are not traversed unless a standalone caller opts in. On-demand File Provider placeholder
directories are recorded without hydration. On macOS, indexing all of `~`
requires Full Disk Access; Commander links to that system pane, terminates a scan that remains blocked for 90
seconds, restarts its isolated writer, and leaves the previous committed snapshot available.

The standalone protocol accepts `resourceLimits` for traversal threads, parallel directory tasks, open directory
handles, total-machine CPU percentage, and resident memory. The pinned ignore walker holds at most one directory
iterator per worker, so the effective worker pool is the minimum of the thread, parallelism, open-directory, and
logical-CPU limits. A process-wide CPU-time governor pauses that pool when its duty-cycle window exceeds the selected
machine share. The memory limit also bounds the scan channel and SQLite page cache; an RSS breach aborts the current
transaction rather than publishing a partial replacement. Completed reports include effective limits, CPU time and
average share, peak RSS, memory sample count, and throttle duration. Unlimited scans receive a bounded 15-minute writer
window. Capped scans preserve the ordinary 90-second deadline at 25–100% CPU and proportionally extend it, up to 15
minutes, only for deliberately lower CPU limits.
If process CPU or RSS counters are unavailable, the standalone service fails closed rather than running unbounded.

`../filesystem-indexer/crates/indexer` and `packages/filesystem-indexer` are host-independent. Another Thingtime desktop app can
use the CLI directly or import the typed Node client. Overlapping scans are serialized, optional entry caps are enforced, and
SQLite WAL lets queries remain responsive during a write transaction. Successful scans checkpoint and truncate the
WAL, every SQLite database/sidecar remains owner-only, and FTS tokenizes names rather than every full path to keep
large home indexes compact. Schema 3 also guards the FTS update trigger by filename equality, so the generation-only
writes in an unchanged reconciliation do not delete and recreate every trigram row. A source that reaches its cap
commits a bounded partial index and surfaces a warning
instead of leaving first-run search empty. Main search selection counts are a separate bounded, device-local daemon
state: exact-query frequency, global frequency, and recency add a capped boost across apps, commands, extensions, and
filesystem results without uploading search history. Coarse typo/path candidate scans are time-bounded, status uses
cached unique path/kind counters maintained transactionally on insert/delete, and the daemon retains the last good
status across a transient failure. Schema 4 materializes overlapping-source reference counts once in the background
writer, while `serve --reader` can query the preceding committed schema during migration. Schema 5 adds `record_history`:
SQLite triggers on `records` append one row whenever a path and kind first enters the index (`added`), its
modified time or size changes (`changed`), or no source holds it any more (`removed`), with the time it was indexed.
Overlapping sources share one history per path and kind. Search rows are still replaced and deleted as files change, but
the indexer never prunes this history; it is kept for Thingtime's Timeline and read in pages through the `history`
operation (`after` for oldest first or `before` for newest first, `limit`, optional `path`; each page reports its
`order`). Each entry also carries `previous`, the record's state at its previous entry for that path and kind, so a
change can show what it changed. The Thingtime Mac app reads it newest first through `serve --reader` for its History
page, where each entry is a Timeline event about a device-stored Thing; nothing is uploaded. Other apps can open the
launcher with a search through `com.thingtime.commander://search?q=<text>` (`CommanderSearchLink.swift`), which
History's **Open in Commander** uses. History starts at the migration, so files indexed before it have no
`added` row. Schema 6 makes full scans resumable. A full scan (no changed paths, no entry cap) stages its rows in
`<index>.scan/<family>.sqlite3` and its directory queue in `<index>.scan/<family>.frontier`, committed every 250 ms and
at every progress report, and records each directory it has finished. A scan stopped by its timeout, a crash or a
quit continues from there on the next run with the same settings; changed settings start a new round. Publication is
also resumable: rows go into `records` in committed chunks of 1,000 with a cursor. Each chunk writes only rows that
differ, deletes rows in its range that the scan did not find, and reads only its own range, so a full scan that finds
nothing new writes almost nothing. The last chunk commits with the counts. While a round is open, live saves write their changed paths to `record_touched`, and the
full scan's publication leaves those paths as the live saves wrote them: it skips staged rows under them, never
overwrites a row newer than the round, and deletes only rows older than it. The daemon saves live changes on a second
writer process with its own timeout, so new files are indexed in seconds while a full scan runs. A full scan that times
out after saving progress is retried after the base one-minute delay instead of the doubling backoff, so any timeout
eventually completes the scan. Looking for apps walks the whole disk too, so a retry does not repeat it once that part
of the owed scan has finished. Schema 7 adds `ignore_policy`: every index request records, per source root, the custom
ignore rules it ran with (written only when they change). `history` reads skip rows whose path those rules now ignore,
unless `includeIgnored` is set, so adding a rule hides its paths from Timeline without deleting any history; removing the
rule shows them again. Schema 8 keeps ejected disks out of the history: a source on a volume that is no longer mounted
leaves the index without `removed` rows, and a path that returns continues its history, so an unchanged file adds nothing
and a different one is `changed`. A file deleted from the disk while it was away is therefore not recorded as `removed`.
A source the user removes, or a file deleted on a mounted disk, still is. A read stops after 100,000 rows and returns `next`, so a long ignored run cannot stall a page.

The custom ignore list offers multi-select presets for macOS, Windows and Linux system files (logs, caches, temporary
files; `INDEXING_IGNORE_PRESETS` in `packages/protocol`). Ticking adds the preset's missing rules, unticking removes
exactly its rules, and every rule stays editable. Settings version 6 adds the host platform's preset once to a list that
still holds the built-in defaults; a list the user changed, emptied or later unticked is left alone. Version 7 adds Time
Machine backups to the macOS preset, and to saved lists that have that preset ticked. A backup disk mounts and ejects
around every backup, so indexing it recorded millions of files as added and then removed. No preset rule
matches an application directory, because application sources use the same list. Pre-fingerprint caches
use a bounded-result eligibility policy in `read_policy.rs`: exact active source membership, current custom/hidden/Git
rules and filesystem existence. A known content-fingerprint mismatch is served through the same policy while its
rebuild runs; legacy totals are unmeasured until full reconciliation. This policy does not install a SQL view or replace the normal indexed query plan. Per-source counters make
partial refresh status independent of total index size. `changedPaths` restricts traversal and generation cleanup to
changed branches, preserving inherited ignore, package and mount boundaries. Notifications coalesce for the settle
delay (750 ms by default) with a deadline of four times that delay (3–40 s), remain queued during writes and widen to
parent subtrees under a large burst. The full-scan writer runs below normal priority, so other programs go first when
the processor is busy; live saves and search run at normal priority. An unnamed event requests full reconciliation but never discards the exact paths
reported with or after it: an app copied out of a just-mounted disk image is still observed and committed when a
full rescan is slow, deferred or fails. A replaced
subscription is drained before it closes. Failed path deltas are retried with bounded backoff, and a scheduled full scan
that fails (for example one that keeps reaching a custom timeout) backs off exponentially from one minute to one hour
instead of restarting every tick; an explicit Index command is never delayed. Each walk names its private frontier
after its process, and the next walk removes frontiers whose process no longer exists, so a walker killed by its
timeout cannot leak scratch files. Mount removal prunes
inactive sources; the content fingerprint identifies the file snapshot across restarts (snapshots saved under the
earlier all-settings fingerprint are still accepted). Search uses a
separate WAL reader and never starts or joins an indexing operation. Periodic reconciliation is the fallback for
unavailable/missed notifications. The launcher uses `commander.index-status` 1.1.1 for the latest measured committed file/folder counters plus the
enabled application/command catalogue and conservative full-refresh age. Ordinary pending observations retain
that measured baseline; legacy adoption or a root/policy mismatch keeps the total unmeasured. Detailed running
progress stays in Search Settings.

Linux shares the protocol and product implementation but remains runtime-unverified until WebKitGTK, global-hotkey,
tray, accessibility, IME, drag/drop, and credential-store behavior have dedicated testing.

## Extension compatibility

Commander reads Raycast `extension.json`/`package.json` manifests without translation and indexes their commands.
Runtime execution is intentionally isolated behind `packages/raycast-compat`. Public Raycast API coverage is
tracked in `docs/RAYCAST_COMPATIBILITY.md`; unsupported APIs must fail with a named capability error, never silently.

## System shortcut providers

Operating-system destinations use the portable `system` search-item kind and live in platform-gated built-in
extensions. The first provider is **macOS System**, a curated global index of System Settings destinations such as
Accessibility permissions, Screen Recording, Full Disk Access, networking, displays, keyboard, and login items.
Selecting one returns the same narrow `application.open` native request used for other trusted URLs; the macOS host
opens an `x-apple.systempreferences:` deep link and Commander never automates or changes the setting itself. Because
the entries are ordinary extension commands, they participate in fuzzy search, History, Command-K, and per-command
global shortcut binding without adding another execution path.

Stable URL destinations exposed by third-party apps can join the same provider model. A universal “open app, then
choose this menu item” index is a different trust boundary: app menus are localized, may only exist while the app is
running, and require macOS Accessibility access to inspect or invoke. Commander must implement that as an explicit,
opt-in live Accessibility provider with app identity and menu-path validation rather than recording brittle mouse or
keyboard macros in the static system catalog.

## Distribution

The macOS build stages a signed `.app` containing compiled React assets, daemon/worker bundles, both Rust binaries,
the app icon, and a checksum-pinned Node 22 runtime, so the installed app does not depend on Homebrew Node or Cargo.

Architecture source: Raycast's official May 2026 technical deep dive describes this four-part hybrid topology,
typed IPC, WebView rendering workarounds, and measured memory trade-offs:
https://www.raycast.com/blog/a-technical-deep-dive-into-the-new-raycast
