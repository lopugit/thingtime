# Lead Engineer lessons

Newest first. Each line is something that went wrong or cost time.

## 23 December 2026

- Before each merge commit, count the files under `graphify-out` and list the
  files that the merge deletes. One train deleted every Graphify file, and a
  later merge almost did.
- `git rm --cached` stops when other files are still in conflict. Resolve
  those first, or the index ends up half changed.
- `merge=union` can leave both versions of a changed entry in
  `remix/CHANGELOG.md`. Look for duplicates after each merge.
- List every open pull request that has auto-merge on before starting a train.
  One that lands meanwhile puts the train behind.
- When a shared component changes its layout, open every route that uses it.
- When a limit of the work guard goes up, check that one request cannot hold
  the server for that long. Other people's requests wait meanwhile.
- When work moves into a thread, a clock that a test holds no longer reaches
  it. The test then fails only on a busy machine.
- A test that compares two results of a search with a time limit needs a held
  clock. Otherwise one of them can stop early.
- When a pull request depends on something the host may not support, give it a
  fallback, and a public health field that says whether it works there.

## 22 December 2026: the second train

- Check what a CI run does before calling it a duplicate. The extra CodeQL
  runs looked like repeat scans, but no commit was scanned twice. They only
  took runner slots.
- Old documentation pull requests hold facts that have expired. Compare each
  claim with `main` and the live setup before merging it.
- A pull request that is up to date and has auto-merge on lands faster alone.
  Pushing a train first puts it behind and restarts its checks.

## 22 December 2026: the first train (#1755, 16 pull requests)

- A merge can fail without a conflict, for example when the index is busy.
  After each merge, check that the pull request's head is an ancestor of
  `HEAD`. One pull request was lost without notice until this check existed.
- Read large pull requests before including them. Green checks did not show
  that two Builder changes could lose or rewrite a user's Component content.
- Merges leave half-copied Graphify snapshots. Before pushing, reset
  `graphify-out/snapshots/v1` to the base branch's tree. When the local
  rebuild queue is long, let the "Lopu keeps Graphify current" workflow
  rebuild the snapshot. It pushes one commit, so pull before pushing again.
- `taskpolicy -c utility` starves checks on a loaded Mac. Run them at normal
  priority, one suite at a time, with `--test-concurrency=4`.
- The GraphQL pull request list with check rollups returns HTTP 502 on this
  repository. Ask for one pull request at a time through REST, in parallel.
- Never set `rerere.enabled`. It creates a cache that every worktree shares.
- `DECISIONS.md` and `TESTING.md` conflicted on nearly every merge, so
  `.gitattributes` now merges them with `union`, like the changelog. Union
  keeps both versions of a line that both sides edited: read the result.
