# Commander testing checklist

## Rust worker pipe recovery

- [ ] Run the daemon search and filesystem-indexer tests, including the closed-stdin subprocess fixture.
      A worker that closes stdin while staying alive must reject all pending index requests without an unhandled
      EPIPE, recover on the next request, and leave search usable through its deterministic fallback.
      Delayed stdout, exit and repeated pipe errors from a retired worker must not affect replacement requests.
- [ ] In the installed signed app, verify daemon health and application/file searches after worker failure/recovery;
      confirm the daemon remains running, existing settings persist and restart activity stays bounded.

## Service self-healing

- [ ] With the installed app running, end the Commander service with `kill -ABRT <daemon pid>` (the signal V8 raises on
      an out-of-memory abort). No alert appears; Commander logs the restart and brings back a fresh service on the same
      port within a few seconds. A launcher, Settings or Processes window that was open before the crash reopens;
      hidden windows stay hidden. Search, hotkeys and the menu bar item work again without relaunching the app.
- [ ] Repeat that crash during a full index scan. Within a second, every `commander-indexer` the old service started
      has exited (`ps -axo pid,ppid,command | grep commander-indexer` shows none with parent PID 1), so only the new
      service's writer holds the index.
- [ ] Crash the service six times within ten minutes. The first five restart by themselves with growing delays
      (0.5, 2, 5, 15, 30 seconds); the sixth shows “Commander’s service keeps stopping” with the service output.
      Relaunch Service starts a fresh restart budget. A crash more than ten minutes after the last one restarts
      immediately again.
- [ ] Quit Commander while an automatic restart is pending: no service starts after the app has quit.
- [ ] Heap recovery: a service whose V8 heap stays above 85% of its limit for three samples (one minute) logs the heap
      size, exits with status 75 and is restarted by the app like any crash, before V8's last-resort collections stall it.
- [ ] Live index overlay memory: keep one file changing (for example a growing log) while other files under an indexed
      root change and settle. Once the writer commits them, settled paths leave the overlay even though the log never
      stops changing; only still-changing paths stay in memory. The overlay keeps no per-ancestor scan epochs while
      no observation scan is running. Watch the service's footprint in the Processes window over a long busy session:
      it must level off instead of growing until the heap limit.

## Launcher

- [ ] Upgrade a schema-3 fixture while a writer migration/first refresh is pending. Valid old files must remain
      searchable under current roots/ignore/hidden/Git policy, removed/stale-root paths stay absent, and unknown
      eligible totals display Not measured rather than zero or a global legacy count. Compare contradictory .ignore,
      .gitignore and info/exclude whitelists against a fresh real scan; source precedence and ignored-parent pruning
      must agree. A known mismatched fingerprint
      must never enable legacy adoption. After full reconciliation, verify normal counts and index age resume.

- [ ] Leave background indexing active and search repeatedly: prior committed apps/files stay searchable, typing
      never starts or awaits a scan, and the footer retains its last measured unique index count plus relative index age.
      Resize the native launcher below 720px: keep the summary visible, with no overlap at the minimum window width.
      Detailed processed/total progress appears only in Search Settings. Check the footer in a narrow launcher.
- [ ] Under an isolated root, create/rename/delete files, folders and app bundles, including an inner bundle change;
      verify event-driven changes without Index Now. Exercise continuous events during a scan, inherited/custom ignores,
      root disable/removal, overlapping roots, mounted-volume removal while running and while stopped, and relaunch
      after a saved settings change. Counts must exclude removed/disabled sources and duplicate public/Data-volume paths.
- [ ] Keep a deliberately long full scan active, then create/rename/delete disposable files, folders and app bundles.
      Verify changed exact-path metadata becomes searchable before the full writer commits; missing/ineligible paths
      become tombstones, ignored descendants stay absent, and temporary observations never claim a measured committed
      total. Keep a valid measured baseline visible through repeated pending notifications without returning to
      Ready/Not measured; live results may precede its committed count. A root or ignore/hidden policy change must
      immediately make the total unmeasured until a matching full replacement commits. After reconciliation, verify
      the measured unique count and current results converge.
- [ ] Pause a broad background metadata traversal, then add a file to an already visited folder. Exact new events
      must remain prompt while older descendant work is pending. Change enabled roots during a pending search and
      make that old read fail: neither its fallback nor yielded older work may restore the previous root's results.
      A denied/failed directory enumeration must not by itself mark previously usable children as deleted.
      Repeat a notification for a directory whose earlier walk is paused: known live children must stay visible.
      With filesystem indexing disabled, delete/recreate a parent containing an app and verify its old tombstone
      neither hides the recreated app nor prevents verified overlay retirement.
- [ ] Exercise notification bursts and the installed app with all real enabled roots, including public/Data-volume
      aliases of its database directory. Verify health/search and the native launcher remain responsive, database/WAL
      writes do not feed another scan, and covered repeated events still trigger a bounded notification deadline.
      A small-root fixture or synthetic event burst alone cannot pass installed whole-root acceptance.
- [ ] Instant new apps (regression, 12 December 2026): open a disposable `.dmg` containing an app and drag the app to
      `~/Applications` or `/Applications` while the disk image is still mounted. The app must appear in root search
      within about a second, before and without any full reconciliation finishing, and disappear within about a second
      of moving it to the Trash. Also create a bundle where no native event can be relied on (for example with the
      daemon just restarted) and confirm the next one-minute sweep adds it.
- [ ] Record history (20 December 2026): with the installed app, create, edit and delete a disposable file under an
      indexed root. `sqlite3 -readonly <index> "select event, size, indexed_at_ms from record_history where path = '<file>'"`
      must list `added`, `changed` and `removed` in order while the file has left search. A rescan with nothing changed
      adds no rows.
- [ ] Ignore presets (20 December 2026): tick Linux system files in Settings → Search → Custom ignore list; its rules
      appear below and save, and unticking removes only them. After upgrading an install with the default list, macOS
      system files is ticked; untick it, restart Commander and confirm it stays unticked. Search for a file under
      `/private/var` before and after the next full scan: it must leave search, and
      `sqlite3 -readonly <index> "select count(*) from ignore_policy"` must list each root.
- [ ] Time Machine disks (23 December 2026): the macOS preset lists four Time Machine rules, and an upgraded install that
      had the preset ticked gains them once. Run a backup with live updates on. `select count(*) from record_history
      where path >= '/Volumes/<disk>/' and path < '/Volumes/<disk>0'` must grow by a few rows at most, not by the
      number of files in the backup, and Commander's Node process must return to idle afterwards.
- [ ] Low resource use (23 December 2026): with the installed app, live updates on and other programs busy (a build, a
      package install, several agents), sum the CPU time of the Commander Node process and its `commander-indexer`
      children over at least five minutes (`ps -axo pid,ppid,time,rss,command`). They must stay a small fraction of one
      core together, and the Node process must not keep growing. `filesystem-events.json` must stay `reconciled: true`
      after the first full scan instead of returning to "More changes arrived than can be saved one by one" or "Some
      changes were reported without the paths they affected". Create a
      file while this runs: it must be searchable within seconds. Writing many files inside an ignored folder such as
      `node_modules` must not add work for the Node process. Automated: `event_filter.rs`, `tests/watch.rs`,
      `a_full_scan_that_finds_nothing_new_rewrites_nothing` and `filesystemChanges.test.ts`.
- [ ] Ejected disks (23 December 2026): index a disposable disk image containing two files, eject it, and mount it again
      after changing one of them. Its results disappear and return, and `record_history` gains no `removed` rows and
      only one `changed` row for the file that differs.
- [ ] File history in Thingtime (20 December 2026): with this Commander installed, the Thingtime Mac app's History page
      must list the disposable file's Removed, Changed and Added rows newest first under "Files on this Mac". An older
      Commander that cannot page newest first must be reported as needing an update, not as an empty history.
- [ ] Resumable full scans (20 December 2026): with the installed app and its normal full-scan timeout, start Index
      Everything and watch `~/Library/Application Support/Commander/filesystem-index.sqlite3.scan/`: after a timeout its
      `stage` row count must keep growing across attempts (`sqlite3 -readonly <scan db> "select count(*) from stage"`)
      and the folder must disappear once a scan completes. While the scan runs, create a disposable file under an indexed
      root: it must be searchable within seconds. Delete it before the scan finishes and confirm the finished scan does
      not bring it back.
- [ ] Live updates without polling (regression, 12 December 2026): with the installed app, confirm Search Settings →
      Live updates reads "Following the macOS change journal". Quit Commander, create a disposable file under an
      indexed root, relaunch, and confirm it is searchable within seconds with no full scan pending and no full-scan
      run; `filesystem-events.json` beside the index must advance. Mount a disposable disk image containing a file:
      only that volume is indexed (no full scan) and the file is searchable; eject it and its results disappear.
      Change only the full-scan timeout, the live-update timeout or the schedule: search results must not disappear
      and no rebuild starts. Change an ignore rule: old results stay searchable through the new rule while the
      rebuild runs. Turn Live updates off and on, and confirm the settle delay and live timeout apply to path saves
      while the full-scan timeout applies only to full scans and newly mounted drives. With a full-scan timeout too
      short for the whole disk (scans keep timing out), create a file while Commander keeps working: it must still
      reach the saved index (read `records` with `sqlite3 -readonly`), and `filesystem-events.json` must appear and
      advance within minutes even though the Mac is never idle.
- [ ] With a deliberately too-short custom index timeout, confirm scheduled full scans back off (1, 2, 4 … 60 minutes)
      instead of restarting every minute, daemon CPU settles, new apps still appear live, Index Now still runs
      immediately, and no `.commander-frontier-*` files accumulate beside `filesystem-index.sqlite3`.
- [ ] Run `node script/verify-background-index.mjs '<development app path>'` after `script/dev-parallel.sh build`;
      retain its measured search latency and inventory assertions. Run `script/dev-parallel.sh clean` before the final
      signed install. Verify the installed app retains its original account/settings/profile and runs the new source.

- [ ] Type a misspelling in the root launcher and confirm macOS does not show a correction/replacement popover.
- [ ] Search for an application or path-backed file/folder and confirm its real Finder icon replaces the generic Commander glyph.
- [ ] Run a broad query with at least 30 path-backed results, then move selection rapidly through the rows. Generic or
      cached icons must paint immediately; every visible row must progressively receive its real Finder icon (selected
      first) through the bounded queue. Rerun the query to confirm cached icons return without a bridge burst, and the
      macOS cursor must never become a rainbow beachball while visible results are already available.
- [ ] Create a disposable file and folder beneath an indexed root, run Index Files Now and Index Directories Now,
      then verify both appear in root search with native icons, Open, Show in Finder, Copy Path, and Finder-compatible drag-out.
- [ ] Right-click a disposable app, file, and directory result. Verify the type-appropriate menu offers Open, Show in
      Finder, Copy File, Copy Path, and Copy Name; Move to Trash is recoverable, while Delete Permanently requires
      explicit confirmation and removes only the selected disposable item. Confirm filesystem roots, mounted-volume
      roots, the current home folder, and the running Commander bundle are rejected by both destructive actions.
- [ ] Search `index now`; verify the built-in Index Now command appears with separate Apps, Commands, Files, and
      Directories commands. Run Index Apps after installing a disposable app and verify it appears without restarting Commander.
- [ ] Search typo variants such as `settngs`, `extensoin`, and `raycsat`; verify apps, built-ins, extension commands,
      files, and folders use the same typo-tolerant ordering. Choose a lower equivalent result several times, repeat
      the same query, and verify the selected item is promoted without affecting an unrelated query. Quit/relaunch
      and verify the learned ordering persists locally.
- [ ] With a large mixed application/file index containing many one-token matches, search `raycast stop`; verify the
      separator-equivalent `raycast-stop` application is surfaced above `raycast-start`, `raycast-status`, and noisy
      files. Run the broad-fuzzy indexer regression with a one-result output limit and verify all 129 matching FTS
      candidates are evaluated before ranking. Type several refinements quickly and verify only the active and latest
      query complete.
- [ ] With an index above one million records, search a separator-equivalent multiword application such as
      `thingtime recovery`; verify the strict FTS path returns the application promptly. Then search a long,
      nonexistent multiword phrase and verify the bounded fuzzy/path fallbacks reach No results in under two seconds
      rather than leaving the centered Searching spinner visible until the five-second client timeout.
- [ ] Create an extensionless executable named `raycast-start`, a hidden file, a broken symlink, and a nested `.app`
      bundle beneath a disposable root. Index All and verify each reference is searchable without crawling the app
      bundle or following the link.
- [ ] With more results than fit in the launcher, use a mouse wheel or trackpad over the rows and confirm the list scrolls while the header and footer remain fixed.
- [ ] Start from populated results, type a different query, and verify the prior rows disappear immediately rather
      than being presented as matches for the new input. The first exact or nearest-prefix cached batch for the new
      query may paint before the live filesystem batch; it must be query-relevant, and an identical final batch must
      not remount the rows.
- [ ] Start a search that takes long enough to show progress and verify exactly one loading spinner remains beside
      the result count. It must rotate smoothly at one fixed speed without wobbling, stacking, accelerating, or
      restarting as cached and live result batches stream into the list.
- [ ] With an index above one million records, time cold and repeated two-character filesystem searches such as `ea`.
      Verify the cold path uses the bounded indexed prefix lookup rather than a whole-database contains scan, then
      type a refinement and repeat the query to confirm warmed candidate and exact-result cache frames paint promptly.
- [ ] Verify populated search results render as Apps, Commands, and Files & Folders sections. App names omit the
      filename suffix while showing a compact `.app` badge. A very strong text/learned match may place a lower-priority
      section first instead of category preference forcing an irrelevant result above it.
- [ ] Type `256*2` directly into the root search field. Verify Calculator appears first with `512`, Product, and
      Five Hundred Twelve while ordinary search matches remain underneath. Return must copy `512`, close the floating
      launcher, and preserve the calculation in History. Verify incomplete `256*`, bare `256`, and date-like
      `22/08/2026` queries stay in ordinary search; also check parentheses, `100 + 10%`, `sqrt(81)`, and `5!`.

- [ ] Global shortcut opens the launcher over the active application without moving focus elsewhere first.
- [ ] The first visible frame contains rendered UI; there is no white, transparent, or stale flash.
- [ ] Type `settings`; Settings / Commander Settings is first and Return opens the separate settings window.
- [ ] Type `exit`; the built-in Commander extension's Close Commander command is first and Return quits the host, daemon, and Rust child, releasing port 47820.
- [ ] Reopen Commander, type `hide window`, run Close Commander Window, and verify the launcher disappears while the host and daemon remain alive; use the global shortcut to reopen it.
- [ ] Type a unique query and launch a command from its results. Hide and reopen with the global shortcut; verify the input is blank while the launched command appears first under History and its search term appears next as a separate full-width top-level result. Return reruns the command from its row and restores the query from the search-term row. Quit/relaunch Commander and verify both persist.
- [ ] Create at least nine distinct search sessions. Verify only the newest eight appear initially, Show More expands the retained history, Show Less collapses it again, and arrow navigation keeps every revealed row visible.
- [ ] With text in the search field, Command-A selects the complete query and typing replaces it; on Windows/Linux shells, repeat with Control-A.
- [ ] Tap Up/Down rapidly: each press moves exactly one row immediately. Hold an arrow: repeat begins after 180ms,
      ramps smoothly to 40 rows/second, and stops on release without jumps, overscroll or wrapping at either end.
      Repeat with slow and fast macOS keyboard-repeat settings; system repeats must not add extra selection steps.
      Verify History, Calculator and grouped results stay visible with instant nearest scrolling, including the last row.
      Select a lower result in a tall launcher, then shrink it to its minimum size without pressing another arrow:
      the same selected row must stay visible immediately, with no smooth-scroll delay or scroll/resize loop.
      Press Return immediately after rapid arrows and verify the current highlighted primary action executes once.
- [ ] During a held arrow, reverse direction, type a new query, replace/shrink results, move focus to Settings,
      open Actions or a context/pin menu, open a bundled view, hide/reopen Commander and switch applications.
      Selection must stop when ownership changes and must not resume from stray native repeat events.
      Command/Control/Option/Shift arrows and IME composition retain their input editing/menu behavior.
      Keep a native icon request unresolved while navigating: unrelated rows must not cancel/requeue their icons.
- [ ] Hover a lower result, stop moving the pointer, then keep typing. The refreshed list resets to its first result; the stationary pointer must not steal selection until it moves again.
- [ ] Type a new query and press Return immediately, before the search debounce settles. Commander must never execute an item left over from the previous query.
- [ ] Command-K opens Actions for the selected item; Escape closes Actions before closing Commander.
- [ ] Open an application, reveal it in Finder, and copy its path through Actions.
- [ ] Open an indexed application, URL, and System Settings result; if Launch Services takes time to launch any of
      them, Commander must still dismiss/reopen and accept typing immediately without a rainbow beachball.
- [ ] Search `accessibility`; verify Accessibility Settings is the first `System` result and Return opens Privacy & Security → Accessibility without changing any permission. Repeat with `screen recording`, `full disk access`, and `login items`.
- [ ] Search `displays` on a machine whose file index contains many `display*` names. Verify Displays Settings remains the first result above matching applications/files and Return opens System Settings → Displays.
- [ ] Search for an application and drag its result into a disposable Terminal prompt. Verify the exact shell-escaped `.app` path is inserted, no app opens during the drag, and ordinary click/double-click execution still works. Cancel or clear the prompt without running it; do not mutate macOS Privacy & Security permissions during routine QA.
- [ ] Verify default and compact modes; expansion never shows an unrendered blank region.
- [ ] Force-terminate the native host once; its parent watchdog must stop the daemon and Rust child and release port 47820 before relaunch.
- [ ] Drag the launcher by its icon/header chrome; the window follows the pointer without moving focus into the search field.
- [ ] Drag each launcher corner and edge inward and outward in default and compact modes. Verify native resize cursors
      appear, the panel follows the pointer down to its mode-specific minimum, and content remains usable without an
      opaque outer rectangle. Keep the mouse held after the first small movement, cross cursor/tracking boundaries,
      change Shift, and reverse direction: resizing must continue beyond the first pixel until release. Run the native
      passive-event dispatch regression to cover cursor, enter/exit, framework and modifier notifications between drag
      steps; endpoint-only automated drags do not establish that interleaved-event behavior.
- [ ] Hover without clicking along both sides of each visible launcher border and all four corners. Pause, move along
      the border, and cross a corner: the resize cursor must remain stable and match the direction available on drag.
      Repeat after default/compact changes and at minimum and wide/tall window sizes. Center links, text fields,
      header/footer controls and file dragging must retain normal input and cursors. Disable custom resize handling:
      its native handle views must stop intercepting hits and cursors. Run the loaded-WebKit native cursor regression
      for sibling hit ownership, system cursor selection and relayout/invalidation. Run
      `swift test --package-path hosts/macos --filter CommanderWebViewTests/testResizeBorderWindowServerTargetingAndMotionDispatch`
      from `Commander/`: the shown, non-key fixture must pass WindowServer targeting on the inner and outer halves
      of every edge/corner in both modes at normal/minimum sizes, plus continued motion, central cursor restoration
      and removal of the exterior input surface when disabled. An unavailable/occluded WindowServer fixture skips
      that integration check explicitly. Dispatched events and endpoint drags do not substitute for physical hover
      when automation lacks pointer movement; inspect the barely painted native band for unwanted visible edges.
- [ ] While resizing, trigger an emoji insertion or press Return to paste from Commander’s Emoji & Symbols picker,
      release the mouse, press Escape, change focus, hide, or close the launcher. The resize session must cancel
      immediately, so later pointer movement cannot resize the panel. In
      General, turn custom resize handling off and verify AppKit's standard edge resizing works; turn it back on and
      verify Commander’s inner resize handles work again after relaunch.
- [ ] Pin the launcher from the bottom-right window icon, focus another app, and verify the pinned window remains
      visible. Command-Space must focus the most recently used Commander window on the current display. Right-click
      the icon and choose Open New Window; verify the newly created window starts pinned even when the global default
      is off, and both windows retain independent queries. Exercise the configured pin/unpin shortcut and confirm the
      icon's active opacity follows native pinned state.
- [ ] With two displays, pin a launcher on display A and click into another app on display B. With the pointer on B,
      press Command-Space, run a per-command shortcut such as Command-E for Emoji & Symbols, choose Open from the
      menu bar, and reopen Commander from Finder. Each must present a launcher on B; the pinned window must stay
      where it is, keep its query, and never become key, and the menu bar and keyboard focus must not move to A. Paste
      an emoji, press Escape, and run a Commander-only action from the B launcher: dismissing it must not hand focus
      to the pinned window on A. With the pointer on A, Command-Space must still focus the pinned window there. Turn
      off "Focus the most recent window on the current display" and confirm Command-Space returns to the most recent
      window on any display while command shortcuts still use a separate launcher. Run
      `swift test --package-path hosts/macos --filter LauncherWindowSelectionTests` from `Commander/`; its two-display
      fixture skips explicitly on a single display.
- [ ] Run an index while the launcher is visible. Keep scan labels and processed/indexed progress in Search Settings;
      the launcher footer retains its measured searchable-total/age summary, or explicitly unmeasured state when
      current eligibility has not been counted. Indexing must not interrupt typing or replace the search view.
- [ ] Search `emoji` or `symbols`, run Search Emoji & Symbols, and verify the launcher changes into the eight-column picker without opening Settings or an external app.
- [ ] With execution HTTP deliberately stalled, invoke the enabled Emoji & Symbols command's native shortcut.
      The local picker must open immediately; a disabled extension/command must remain disabled. Navigate away
      before completing the old request and verify its late view response cannot reopen or replace the current view.
- [ ] In the emoji picker, search `heart`; verify semantic matches, category and skin-tone selectors, Left/Right/Up/Down navigation, selected-cell scrolling, and Command-K actions. Command-Return copies and Shift-Command-C copies Unicode code points.
      At the minimum 480 × 240 compact size, open Command-K Actions and wheel to the final action without moving
      the picker or its toolbar. Move the active action down and back up with the arrow keys and verify it stays
      visible within the menu at every step.
- [ ] Type `ear` and verify macOS does not show a spelling/correction pill over the picker; while the search field remains focused, arrow keys must move the selected emoji instead of entering correction UI. Search misspellings such as `haert` and `hert` and verify relevant heart emoji still appear.
- [ ] Search `heart`, arrow to a non-leading heart, and choose it twice. Reopen the picker and search `heart` again; verify that emoji is promoted. Quit/relaunch Commander and repeat the query to verify the bounded device-local query/emoji counts persist.
- [ ] Bind Search Emoji & Symbols to Command-E. With another app active, press Command-E and immediately type `heart`; the picker must remain visible and focused. Dismiss it, then press Command-Space once and verify the normal launcher reappears. Repeat after hiding Commander with Command-H to confirm the global shortcut restores the app in one press.
- [ ] Open Commander over a disposable TextEdit document, choose an emoji, and press Return. With Commander trusted in Accessibility, verify the launcher closes and the emoji is pasted into that original app; without trust, verify the picker stays open, explains how to recover access, and preserves the clipboard unless Copy Emoji was explicitly chosen. Never prompt on launch.
- [ ] In Extensions → Bundled, change Emoji & Symbols' Return action among Paste to Current App, Paste and Keep a
      Copy, Copy Emoji, and Copy Unicode. Verify each persists across relaunch. For Paste to Current App, seed the
      clipboard with unique text, paste an emoji into TextEdit, then verify the unique clipboard content is restored.
- [ ] With Accessibility denied (or a stale enabled grant), select a non-leading emoji and repeatedly press Return or double-click it. The native window, font size, eight-column grid width, selected emoji, recents and learned ranking must remain stable. The complete explanation, Open Accessibility Settings and Copy Emoji controls must fit at standard, minimum, compact and large-text sizes; scroll to the final emoji and open Actions without clipping. The keep-clipboard action must not change the pasteboard change count even transiently. Only an explicit Copy Emoji action may replace it.
- [ ] For a signing-identity migration, compare the installed app's designated requirement with its prior build. If macOS still shows the old grant enabled but rejects paste, refresh only Commander's Accessibility toggle after explicit user approval, relaunch the same installed bundle, and verify Return and double-click paste into a disposable TextEdit document while retaining the previous clipboard.
- [ ] With a nonempty emoji search, dismiss the window and immediately reopen the picker with its shortcut in the same launcher. Verify the focused search is empty and only the unfiltered grid appears. Repeat via Back and the Search Emoji & Symbols result. Verify Recently Used ordering and the selected skin tone persist, and the normal launcher returns with an empty query when opened separately.

## Settings

- [ ] Run the launcher results for Extensions and Accounts. Each opens the matching Settings tab rather than General; direct `?tab=extensions` and native tab events do the same.
- [ ] In Advanced, select Production and Develop and verify each immediately fills its built-in Thingtime URL and public client ID. Add a named custom environment, select it after reopening Settings, edit it, then remove it; existing custom URL/client overrides must remain available as “Custom configuration” rather than being replaced.
- [ ] Search `commander cpu` and open Commander Activity. Verify the native Activity tab refreshes every two seconds
      with Commander host/daemon CPU, memory, storage, and process count plus local Mac CPU, best-effort GPU,
      memory, thermal state, and filesystem values. Disconnect the native bridge only in a test shell and verify the
      unavailable state appears without sending machine metrics to the daemon or Thingtime.
- [ ] Open Activity repeatedly with real IORegistry GPU output larger than a pipe buffer; metrics must finish, and an unavailable or stalled GPU probe must stop within its deadline instead of freezing the app.
- [ ] In Activity, verify System memory shows used/total plus Active, Wired, Cached, Compressed, and Purgeable values;
      verify Filesystem includes the macOS purgeable-capacity estimate. Sort the full-width process table by every
      available header, enable Group by parent, and confirm CPU, memory, and disk rows update without crashing the
      native host. GPU and network process columns must remain unavailable rather than showing fabricated values.
- [ ] In Activity → Responsiveness signals, verify a UI app is only called unresponsive after two timed-out
      accessibility probes. Verify agents and services remain visible with their type and an “AX probe inconclusive”
      badge and explain that they are alive but generically unprobeable. Every listed process must retain Quit,
      Force quit, and Quit & restart controls for deliberate management; only Force quit and Quit & restart show
      their data-loss confirmation before proceeding.
- [ ] In Activity → Thingtime network, verify a 15-second uncached latency refresh splits request/send, response/receive,
      and round-trip times. Run the explicit test and confirm its five fixed packet sizes (56 KiB, 500 KiB, 2 MiB, 5 MiB,
      and 10 MiB) produce download/upload rates. Turn on periodic testing, verify the saved cadence survives relaunch,
      and confirm it defaults off and cannot be configured below 15 minutes in the UI.
- [ ] Toggle launch at login and verify `SMAppService.mainApp.status` changes after relaunch.
- [ ] Record a non-conflicting shortcut containing Option (for example Command-Option-J), verify the physical key is retained instead of its generated symbol, close Settings, and verify the new shortcut opens Commander.
- [ ] Drag Settings by its centered title-bar chrome and verify buttons and fields remain independently clickable.
- [ ] Toggle menu-bar visibility and verify exactly one Commander item exists when enabled.
- [ ] Verify light, dark, and system appearance plus default/large text size without clipping.
- [ ] Verify favourites-in-compact-mode is disabled unless Compact is selected.
- [ ] In General → Pinned Windows, toggle pinning, default-pinned behavior, and current-display recent-window focus;
      record a non-conflicting pin shortcut, relaunch, and verify every control remains effective.
- [ ] In Search → Results & Cache, drag all three result sections into a new order and verify the launcher follows it.
      Set a custom cache folder, size, and expiry; close/reopen Settings, verify they persist, reveal the effective
      folder, clear it, and verify size/entry count return to zero without changing the filesystem index.
- [ ] Open Search → Search Index. Verify application, command, file, and folder counts update while a scan runs;
      Index All and each scoped button remain responsive and Settings can scroll to the final ignore row without clipping.
- [ ] Verify Include hidden files starts enabled, Maximum entries starts blank/Unlimited, and the database footprint
      displays in B, KB, MB, or GB. Set a custom entry cap, close/reopen Settings, verify it persists, then clear the
      field and verify the saved value returns to unlimited.
- [ ] With an index above one million records, leave Search Settings open for at least four status polls. Counts and
      database size must stay populated, each poll must complete within five seconds, and no timeout may replace the
      last-known values with zeroes. Search a long nonexistent term afterward and verify status polling recovers.
- [ ] Under the existing saved 512 MiB memory ceiling, reconcile a wide/deep enabled whole-volume root
      in the signed installed app without raising or resetting the policy. Verify the writer commits, the launcher
      leaves Not measured for an independently checked unique total/freshness, and health/search remain responsive.
      Cover directory-handle limits 1, 2 and 16, cross-chunk ignore rules, disappearing boundary directories and
      exclusion of the index database, WAL/SHM and temporary frontier; failure must preserve the previous snapshot.
- [ ] Change Scanner threads, Parallel tasks, Open folders, Max CPU, and Max memory; close/reopen Settings and verify
      every value persists. Run a scan and verify the last-run line reports effective workers, average CPU, peak RAM,
      and throttle time. Set the three concurrency ceilings to different values and verify effective workers use the
      smallest value (also bounded by logical CPUs).
- [ ] Against a disposable standalone database, run the same synthetic tree at 100% and 5% CPU and sample process CPU;
      verify the low profile is throttled and remains searchable. Set RAM below current RSS and verify a `resource_limit`
      error leaves the prior snapshot searchable; verify traversal directory handles never exceed effective workers.
- [ ] Against a disposable large index, compare one, two, three, and four worker profiles and keep the measured winner as
      the default. Re-run the winning profile unchanged; verify schema 3 avoids FTS churn, keeps the result count stable,
      and finishes materially faster than a fresh build. Open a schema-2 fixture and verify it upgrades in place without
      rebuilding or losing searchable records.
- [ ] On macOS, verify the prominent macOS whole-volume access card at the top of Search reports Full Disk Access
      granted or not granted from the native read-only TCC probe, and Recheck updates the same state. Verify Open Full Disk Access opens Privacy & Security
      → Full Disk Access without changing the toggle.
      With access withheld and a deliberately blocking root, verify the scan stops after 90 seconds, the writer recovers,
      actionable guidance appears, and the last committed index remains searchable.
- [ ] In Search → Search Index → Index reliability, enter a digits-only custom timeout in milliseconds, close/reopen
      Settings, and verify it persists without a product maximum. Force a disposable scan past that limit; verify the
      timeout appears in Timed out attempts, the recent timing summary remains visible, and Commander sends one macOS
      notification recommending a higher limit while preserving the prior committed index.
- [ ] Add a disposable index root. With `.gitignore` in a parent directory, verify ignored descendants stay absent;
      add wildcard `**/build/**` and regex `(^|/)scratch-[0-9]+(/|$)` rules and verify matching paths disappear after reindex.
      Verify a `large.noindex` directory is skipped by the defaults and descendant globs prune their directory tree.
- [ ] Enter an invalid regular expression and run a scan. Verify Commander reports the error and continues serving
      results from the last committed index; remove the rule and reindex successfully.
- [ ] Set a disposable standalone index source above its entry cap. Verify the capped results remain searchable and
      Settings reports the warning instead of rolling the source back to an empty index.
- [ ] Leave Commander running, add an `.app` bundle to `~/Applications` and to a mounted volume, and verify the
      volume watcher makes it searchable promptly. Verify `/` indexes the boot disk plus mounted volumes without
      crossing a mount boundary twice; the user-visible ignore and `.gitignore` rules must still exclude matches.
      The six-hour app reconciliation is only a safety net for missed volume events, as are the six-hour default
      file/folder refreshes.

## Extensions

- [ ] In Installed, click Record Shortcut beside a command, press a modified key combination, close Settings, and invoke it while another app is active. Rebind it, verify the old shortcut stops firing, then press Delete in recording mode and verify the binding clears.
- [ ] Try assigning the launcher shortcut or another command's shortcut to a command. macOS must reject the conflict, show the error, keep the previous command bindings registered, and leave persisted settings unchanged.
- [ ] Sideload the `Commander/extensions/raycast/` fixture and a ZIP copy; verify commands appear with honest compatibility state.
- [ ] Choose Inspect Only and Build & Add separately; no package script runs without explicit consent.
- [ ] Try an invalid folder; the error is visible and the installed list is unchanged.
- [ ] Search Store, open the live Raycast catalog, and verify Commander does not pretend an uninstalled result is installed.
- [ ] Open Your Raycast and verify it lists the current macOS Raycast profile with metadata/counts only; no preference value, password, token, encrypted database content, or Keychain content reaches the renderer.
- [ ] For a disposable public extension, choose Add to Commander and verify its bounded source snapshot is installed without dependency installation or package scripts, then verify only manifest-declared non-password settings are reported as copied.
- [ ] For an already installed extension, choose Sync to Commander and verify its safe extension/command preferences refresh. Password fields remain protected, and development extensions direct the user to Sideload instead of guessing a source path.
- [ ] Execute a compatible prebuilt no-view command and confirm a worker crash cannot terminate the daemon.
- [ ] Verify Installed contains the enabled built-in Commander extension with Close Commander, Close Commander Window, and Open Commander native commands.
- [ ] Verify the macOS System built-in exposes its indexed destinations and per-command shortcut controls on macOS, while Windows/Linux bootstrap catalogs omit it.
- [ ] Open Bundled and verify Emoji & Symbols appears separately from installed/sideloaded extensions with its built-in badge, Raycast-inspired description, Search Emoji & Symbols command count, and default Return-action control.
- [ ] In Extensions → Bundled, verify Calculator has its own built-in card. Disable Automatic Results and confirm a
      valid expression no longer creates a Calculator section; re-enable it, change maximum decimal places, relaunch,
      and verify both the setting and formatted answer persist.
- [ ] Import `Commander/extensions/raycast/`, run its no-view Open Commander command from Raycast after Commander has quit, and verify the installed app relaunches with a focused, empty query.

## Thingtime accounts and sync

- [ ] Upgrade a state file whose `thingtimeClientId` is blank and verify Commander restores the bundled public client ID while preserving explicit non-blank overrides.
- [ ] Start sign-in in the system browser; redirect only to the exact registered loopback callback.
- [ ] Complete PKCE exchange and verify token exists in Keychain, not `state.json`, logs, command line, or UI storage.
- [ ] Add two accounts, switch in both directions, restart, and verify public profiles paint immediately from local state.
- [ ] Unlock each token from Keychain and sync `commander.settings.v1` through the real app-data API.
- [ ] Remove an account and verify its Keychain credential is deleted without affecting the other account.

## Visual QA

- [ ] Open the native launcher above light and dark desktop content; only the compositor-masked rounded launcher
      surface and its shadow are visible, with no larger rectangular panel/WebView background at first paint, after
      at least ten seconds focused, after focus loss/return, or after search/actions updates. The inner launcher
      surface itself must remain fully opaque throughout.
- [ ] Compare launcher and settings screenshots against `design/commander-concept.png` and the three user references.
- [ ] Inspect every settings tab and the open Actions state at native window sizes.
- [ ] Resize Settings to its minimum and a large desktop size; no clipping, overlap, or horizontal overflow.
- [ ] Verify keyboard focus, VoiceOver labels, reduced motion, and high-contrast/dark appearance.

## Signed releases

- [ ] Follow the root TESTING.md Commander release checklist. Verify the downloaded
      archive with `script/verify-production-bundle.sh`, then check the installed
      copy's signature, bundled executable, daemon health, and launcher search.
- [ ] After adding or renaming a UI window surface, run `node --test script/release-packaging.test.mjs`
      (also run by `script/build_and_run.sh`): every document the Swift host loads must be built by Vite
      and checked by `script/verify-production-bundle.sh`, or the main release fails before signing.
- [ ] Confirm Recovery lists the GitHub build and commit in Commander and Recovery
      caches, preserves the previous app, and leaves Electron's cache unchanged.

## Thingtime callback registration recovery

- Verify the built daemon manifest reports its exact origin and every runtime operation; the UI must reject a missing, older or breaking login capability before posting a login request.

- [ ] With a native callback registered, sign in from installed Commander and verify native handoff, the correct account, and Keychain persistence after relaunch.
- [ ] With only Commander's exact loopback origin registered, sign in and verify browser consent succeeds, the loopback callback completes, and the same account persists after relaunch.
- [ ] With neither callback registered, or with a suspended app, incompatible capability manifest, or unreachable server, verify Commander shows an actionable failure without opening a broken consent page or accepting another callback.
- [ ] Change the selected environment during an outstanding login and send a mismatched callback; verify no code reaches another origin and the original state cannot be replayed.
