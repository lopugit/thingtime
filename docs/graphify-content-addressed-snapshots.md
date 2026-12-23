# Content-addressed Graphify snapshots

Thingtime stores Graphify output as immutable snapshots rather than asking
every branch to edit the same `graphify-out/graph.json`, `manifest.json`, and
`GRAPH_REPORT.md` paths.

## Why

Graphify's upstream merge driver is useful on machines where it is installed,
but Git custom merge drivers live in local Git configuration. GitHub cannot run
an arbitrary repository-provided driver while calculating PR mergeability.
Git's built-in `union` driver is also unsuitable for Graphify's atomic JSON
pair: Git warns that union output can have lines in random order, and combining
two manifests can mark discarded graph data as already analyzed.

The design follows the same content-addressed pattern already used by Git and
build caches:

- [Git stores objects by content-derived keys](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects.html).
- [Bazel separates an action-key map from a content-addressable output store](https://bazel.build/remote/caching).
- [Git attributes document that custom merge drivers are configured locally and that `union` requires semantic review](https://git-scm.com/docs/gitattributes).
- [Graphify's upstream multi-developer support union-merges `graph.json`](https://github.com/Graphify-Labs/graphify/discussions/689), but does not make the manifest/report pair atomic on GitHub.

## Layout

```text
graphify-out/
  snapshots/v1/<source-fingerprint>/<artifact-hash>/
    graph.json                                  # or graph.json.gz when oversized
    manifest.json
    GRAPH_REPORT.md
    cost.json
    snapshot.json
  cache/semantic-cas/v1/[p<prompt-hash>/]<input-key>/<content-hash>.json
  .work/.../cache/semantic/<input-key>.json    # ignored private hydration
  graph.json -> snapshots/.../graph.json        # ignored compatibility alias
  manifest.json -> snapshots/.../manifest.json  # ignored compatibility alias
  GRAPH_REPORT.md -> snapshots/.../GRAPH_REPORT.md
```

`source-fingerprint` is SHA-256 over a temporary Git tree containing the actual
tracked and non-ignored worktree, excluding all of `graphify-out/`. It is stable
before and after committing Graphify output, unlike a commit SHA that includes
its own generated files.

`artifact-hash` covers Graphify's version plus every portable output byte. If
two builders produce identical output, they converge on the same path. If LLM
or tool-version differences produce distinct valid outputs for identical
source, both variants coexist without a merge conflict; the router
deterministically prefers the valid variant with the most nodes and edges.

When the exact `graph.json` exceeds GitHub's 100 MiB file limit, the wrapper
stores it as deterministic `graph.json.gz` before addressing the artifact.
The archive preserves the complete original JSON byte for byte. Activation
checks the portable artifact hash and validates the decoded graph size and
SHA-256 before atomically hydrating the ignored `.graphify_graph.json` file.
The artifact hash binds both the archive and the expected decoded graph.
The conventional `graphify-out/graph.json` alias and the wrapped commands
continue to serve ordinary JSON. A fresh checkout can run `scripts/graphify
ensure` to hydrate it or use the wrapped query directly. Existing plain
snapshots stay readable under their original hashes. Stage only the portable
archive and metadata for compressed snapshots, alongside the usual portable
manifest and report.

Graphify's upstream semantic cache is keyed by an input/chunk fingerprint, but
real semantic runs proved that a later model response can replace the bytes at
that same filename. The wrapper therefore ingests each result into a second,
immutable namespace keyed by both the upstream input key and the exact response
bytes. Before a run it hydrates a private mutable cache with the richest valid
variant; after a successful run it ingests new variants. A failed extraction
cannot modify committed cache state.

## Commands

Use the repository wrapper for mutations and queries:

```sh
scripts/graphify update .
scripts/graphify query "conflict resolver Graphify refresh"
scripts/graphify ensure
scripts/graphify fingerprint
scripts/graphify snapshot
scripts/graphify prune
scripts/graphify cache-migrate
```

The wrapper sets Graphify's supported `GRAPHIFY_OUT` override, hydrates a
private semantic cache from immutable variants, validates the graph/manifest pair, generates
the report and HTML, finalizes an immutable snapshot, and refreshes ignored
root aliases. Plain `graphify query` continues to work after activation because
those aliases expose the selected snapshot at Graphify's conventional paths.

AI extraction has been switched off since 23 December 2026 at the owner's request.
`scripts/graphify update .` covers code and docs without it. The rest of this
section describes the `extract` path for when the owner turns it back on.

For a change that touches documentation, scope semantic work to the changed
documents instead of also retrying historical files that lack a semantic
stamp:

```sh
scripts/graphify extract . --backend openai --semantic-file TESTING.md \
  --semantic-file docs/graphify-content-addressed-snapshots.md
```

Repeat `--semantic-file` for each changed document, paper, or image. The
selector only narrows semantic dispatch: structural changes, deleted files,
and the rest of the live corpus still pass through Graphify's normal
incremental scan. An unselected file keeps its prior semantic coverage and
does not get a new semantic stamp. Scoped refresh requires an existing
snapshot and is tested against Graphify 0.9.89. If the Graphify launcher cannot identify its Python interpreter,
set `GRAPHIFY_PYTHON` to the interpreter with Graphify installed.

In every semantic extract, each file or long document slice runs in a separate request, with concurrency
bounded by Graphify's `--max-concurrency`. A slice that returns no source
nodes is incomplete even if a different slice of the same file returned nodes.
The wrapper rejects failed, incomplete, or unstamped semantic work before
publishing a snapshot. It keeps Graphify's shrink protection and finalizes
the per-file semantic cache only after every dispatched slice passes. Earlier
cache entries produced with a different extraction prompt are not reused as
evidence of complete coverage. The immutable cache preserves Graphify’s prompt
namespace so the next checkout can hydrate results using the same prompt. A fresh pass on a large changed document sends
its full text; the cache can reuse a verified result for unchanged content.

Run the offline slice-coverage regression using the same Python interpreter
as Graphify: `python3 -B scripts/graphify-semantic.test.py`.

Every successful mutation or `ensure` also applies bounded retention. The
default is one active portable snapshot in the checked-out tree. Set
`GRAPHIFY_SNAPSHOT_RETENTION` to a positive integer to retain a larger bounded
set for an explicit local workflow. Invalid, zero, and unbounded values fail
closed. `scripts/graphify prune` applies the same policy without rebuilding.
Pruning keeps untracked, staged, and locally modified snapshots. It removes a
superseded snapshot only after its portable files match committed Git content.

`extract --no-cluster` is rejected because Graphify has historically been able
to replace a large graph with only the newly extracted nodes in that mode.

Lock ownership is published as a populated directory in one atomic rename.
Each attempt has a unique owner filename; cleanup removes only that record
and uses non-recursive directory removal, so a delayed cleanup cannot delete
a replacement writer. Queries hold the same lock through the Graphify child
process, including any cache-miss refresh, to keep their snapshot and aliases
available until the read finishes. Concurrent requests wait rather than
rebuilding or pruning each other's selected snapshots.

Finish already-running Graphify commands before updating the wrapper in a
checkout: older router processes use an incompatible recursive cleanup path.
The new router waits for live legacy owners, recovers exited legacy owners,
and refuses to guess when an owner record is malformed. The default wait is
two hours; `GRAPHIFY_CAS_LOCK_TIMEOUT_MS` accepts finite non-negative
milliseconds (`0` performs one acquisition attempt).

## Merge behavior

Snapshot paths are additive while independent branches are in flight. Distinct
source or output hashes never touch the same path, and a matching path must
contain identical bytes. `.gitattributes` uses `-merge` as a fail-closed
hash-invariant check rather than attempting a line merge. After a branch is
activated, bounded retention removes superseded snapshot paths from that
branch's current tree.

After a successful source merge, Lopu runs the trusted snapshot router against
the merged tree and publishes the new snapshot separately. Old pre-migration
branches may conflict once on the deleted legacy root files; Lopu discards the
legacy generated directory and regenerates it under the immutable layout.

## Automatic refresh on every PR

The conflict resolver above only runs when it merges a base into a branch, so
a PR that is never behind used to reach `main` without a snapshot for its tree
(#1588, December 2026). The **Lopu keeps Graphify current** lane closes that
gap: `.github/workflows/lopu-graphify-freshness.yml` on `main` is a thin
listener for the protected controller of the same name on `github-actions`.

- Triggers: every Web CI start (`workflow_run`, which also covers branches
  older than the listener), an hourly sweep, and manual dispatch with an
  optional PR number.
- Each open same-repository PR head (not `main`/`develop`/`github-actions`/
  `all`, not based on `github-actions`, no branch-write pause label) carries a
  **Lopu Graphify** commit status: pending while checked, success when its
  snapshot is current or was refreshed, error when a refresh failed for that
  exact head (the next push retries).
- A head without a snapshot is rebuilt with this repository's router from the
  default branch and Graphify 0.9.89 (structural update, no model spend), and
  Lopu pushes one `graphify-out/`-only commit with a lease. A newer push during
  the rebuild wins; that head gets its own check.
- The automatic lane never uses AI. It keeps any earlier semantic coverage.

## Retention

Snapshots are portable build outputs, not source authority. The current tree
keeps the active source fingerprint and, by default, removes superseded
snapshots that match committed files. Deleted snapshot paths remain recoverable
from Git history, and an open PR or another branch retains its own snapshot until that ref adopts the
new policy. This makes pruning branch-local and safe without querying or
rewriting another ref.

The semantic CAS is intentionally not pruned with portable snapshots. It is
small relative to full graphs, makes fresh-clone semantic rebuilds LLM-free,
and may be shared by future source fingerprints. A separate CAS collector would
need a real reachability proof before removing those variants.
