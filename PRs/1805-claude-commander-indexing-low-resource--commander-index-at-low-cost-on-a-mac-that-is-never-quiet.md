# PR 1805: Commander: index at low cost on a Mac that is never quiet

Branch: `claude/commander-indexing-low-resource`

## Why

Commander kept one core busy for days on this Mac. The service handled every filesystem change, although most of them happen in ignored folders (caches, Git internals, dependencies). Once more than 1,024 changes were waiting it gave up and asked for a scan of the whole disk. That scan rewrote every row it found, and by the time it finished the limit had been hit again.

This follows #1794, #1796 and #1797, which fixed the Time Machine flood and one quadratic loop.

## What changes

- **Ignored changes stop at the source.** `commander-indexer watch` receives the index roots and ignore rules and drops changes that every root would ignore. It still reports the last event it covered, so the saved position advances, and names the folders for the backup inventory.
- **A busy minute no longer forces a full scan.** The worker keeps up to 20,000 exact paths and the queue 50,000 (both were 1,024). A burst is never widened to a disk, volume or home folder.
- **Falling behind no longer forces one either.** When macOS drops only this process's copy of some changes, the worker reads the journal again from the last delivered change. In a 200 s run at a very high event rate this happened ten times, and no full scan was owed.
- **A retried scan no longer starts with the apps again.** Looking for apps walks the whole disk. Each retry of a timed-out full scan repeated it, which used up most of a five-minute limit before the file part could continue. It now runs once per owed scan, and the process that replaces a timed-out one keeps the low priority.
- **The live overlay stays small.** Only batches of up to 256 paths are observed twice, folder walks are bounded, and entries leave memory within seconds instead of waiting for an idle moment. Apps still appear at once.
- **Full scans write only what differs.** Each published chunk reads its own range instead of the whole stage, and the scan writer runs below normal priority.
- **Ejected disks are not deletions.** Schema 8 removes them from search without a `removed` row for every file, and an unchanged file that comes back adds no row. Existing history is untouched.

## Measured

Old and new service side by side for a minute on copies of the real 9.7 GB index, same live disk, load average about 200:

| | Before | After |
| --- | --- | --- |
| Node service, share of one core | 37% | 4% (later run, load about 85 to 150) |
| Service and all indexers together | about 75% | about 19% (same later run) |
| Full scan owed after one minute | yes | no |
| Unchanged full scan of 300,905 files, CPU | 25.4 s | 14.3 s |
| Rows that scan rewrote | 300,905 | 14 |

In that 200 s run a new file became searchable in 1.5 to 4.8 s, except once when it took over 15 s during four replays in a row; the longest wait between replays is now 5 s instead of 15 s.

## Checks

- Rust workspace: all suites pass. Commander: daemon 180, protocol 23, indexer client 9, Raycast 19, lint and type checks pass.
- New regression tests cover the filter, the burst limits, journal replays, bounded overlay walks, unchanged full scans and ejected disks.
- `every_catalogue_can_return_more_than_one_thousand_records_without_reindexing` fails now and then under heavy load. Unmodified `main` failed the same way in a side-by-side run; the query has a 200 ms time budget.
- Two desktop UI tests hit their 5 s limit under load and pass with a longer one. This change does not touch the UI.

## Worth knowing

- The index moves to schema 8, so an older Commander cannot open it afterwards.
- A file deleted from a disk while the disk was away is no longer recorded as removed.
- The six-hour full scan schedule and the owner's own limits are unchanged.
