# PR 1612: Commander restarts its service after crashes and stops the overlay heap leak

Branch `claude/commander-self-heal-restart-365639`, against `main`.

## Trigger

After about six days of uptime, Commander's Node service aborted with
`FATAL ERROR: CALL_AND_RETRY_LAST Allocation failed - JavaScript heap out of memory`.
It was at 3.9 GB of the bundled Node 22's 4144 MB `heap_size_limit` (4096 MB old space plus a 48 MB young reserve),
inside a `Map` rehash. The app then showed "Commander's service stopped (status 6)" and waited for a click.

## What changed

| Layer | Change |
| --- | --- |
| Host (Swift) | `DaemonRestartPolicy`: restarts after an unexpected exit, a ready timeout or a bad handshake. Waits 0.5, 2, 5, 15, then 30 s. Allows 5 restarts per 10 minutes, then shows the alert. Recovery reopens the launcher, Settings or Processes window if it was visible. Quitting cancels a pending restart. A busy port or a missing resource still goes to the user. |
| Daemon | `memoryWatchdog.ts`: if the heap stays at or above 85% of the V8 limit for 3 samples taken 20 s apart, the service shuts down gracefully with exit 75 (forced after 10 s). The host restarts it like any crash. |
| Daemon (root cause) | `IndexOverlay` retires each committed observation on its own. Before, it retired only when the whole overlay matched in one pass, which a busy Mac never reaches. It also drops subtree epochs whenever no scan is running. `#retireOverlay` re-runs when a request arrives mid-pass. |
| Rust indexer | `serve`, `backup` and `inventory` exit within about 250 ms after their parent exits. Before, an orphaned writer in a long scan kept scanning and holding the index's write lock beside the restarted service's writer. |
| desktop-ui test | The first wait for the lazy emoji picker allows 10 s. Its 1 s default timed out when every workspace ran tests at once in `build_and_run.sh --verify`. |

## Debugging rounds

1. **Heap probes need Commander's runtime.** nvm's Node 24 reports a much larger young reserve, so heap probes must run on the bundled Node 22 with `env -u NODE_OPTIONS`.
2. **Overlay retirement design.**
   - Per-batch retirement makes progress even while a log keeps changing.
   - Leftovers are retired once at the end, which avoids quadratic cost on large overlays.
   - A closure rule frees a stale tombstone together with its verified children, so neither keeps the other alive.
3. **First signed verify failed.** The desktop-ui emoji test failed under full-workspace load. It passes 3 of 3 runs alone, with 0.8–1.35 s for a 1 s wait. The fix is the timeout above.
4. **Installed-app crash test exposed orphans.** `kill -ABRT` on the installed service recovered in 0.74 s with the same host process. The old service's writer indexer, though, was re-parented to launchd and kept running at about 75% CPU. A stack sample showed it in SQLite scan work. Fixed with the parent watch, plus `crates/indexer/tests/parent_exit.rs`, which fails without the fix after 5 s.
5. **Cargo kept a stale binary.** Restoring a file with `cp` (rsync `-a` on this machine) kept its old timestamp. Cargo skipped the rebuild, and the new test briefly "failed" against a stale binary. `touch` the file before rerunning.
6. **Auto-merge raced the last push.** #1612 merged at `57170b53`, which was a Lopu Graphify snapshot commit. The push carrying round 4's indexer fix, the emoji-test timeout and this note arrived seconds later, so none of it reached `main`. It landed in follow-up #1622, cherry-picked onto fresh `main`. Enable auto-merge only after the last change is pushed and verified, and check `git merge-base --is-ancestor <commit> origin/main` after a merge.
7. **The first parent watch never exited live.** On the installed build, the busy writer was re-parented within 10 ms but kept running. Its `eprintln!` wrote to the dead service's stderr socket, panicked on the broken pipe and ended the watch thread before `exit`. The binary test had sent stderr to `/dev/null`. It now keeps stderr as a pipe nobody reads, which reproduced the failure, and the watch ignores that write error.

## Verification

- Daemon: 140 tests pass. desktop-ui: 145. protocol: 18. filesystem-indexer package: 9. raycast-compat: 19.
- Rust indexer: all suites pass, including the new parent-exit test (5 of 5 repeats, about 0.28 s each).
- Swift tests pass, including `DaemonRestartPolicyTests`.
- Isolated dev app:
  - A crash recovered in 0.69 s.
  - Three further crashes recovered after 2.1, 5.1 and 15.9 s, matching the backoff.
- Watchdog on the bundled Node 22 with a 1 GB heap fired at 926 MB and exited 75.
- Signed, notarized install of #1612's head: an aborted service came back in 0.74 s with the same host process. That test is what exposed the orphaned writer.
- Signed install with the indexer fix, and the crash check during a scan: see #1622.

## Not done here

- The sixth-crash alert was not triggered live, to avoid putting a modal on the owner's screen. Unit tests cover it.
- Other hosts that bundle `commander-indexer` (the Thingtime Mac helper, AppleFileSync) get the parent watch only when they are next rebuilt.
