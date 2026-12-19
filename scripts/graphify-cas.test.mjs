import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readlinkSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import test from "node:test"

import {
  activateSnapshot,
  computeSourceFingerprint,
  copyPortableFiles,
  finalizeSnapshot,
  hydrateSemanticCache,
  ingestSemanticCache,
  listSnapshots,
  markSnapshotReadOnly,
  prepareWorkingOutput,
  pruneSnapshots,
  selectSnapshot,
  snapshotRetentionLimit,
  withRepositoryLock,
} from "./graphify-cas.mjs"

// GRAPHIFY_SNAPSHOT_RETENTION is a documented operator override, so an ambient
// value would silently redefine what the retention assertions below mean. The
// suite pins the unset default once, for this process and every child it
// spawns, instead of asserting against whichever policy the caller exported.
delete process.env.GRAPHIFY_SNAPSHOT_RETENTION

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
  }).trim()
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "thingtime-graphify-cas-test-"))
  git(root, ["init", "-q"])
  git(root, ["config", "user.name", "Lopu Test"])
  git(root, ["config", "user.email", "lopu-test@example.invalid"])
  writeFileSync(path.join(root, "source.txt"), "one\n")
  mkdirSync(path.join(root, "graphify-out"), { recursive: true })
  writeFileSync(path.join(root, "graphify-out", "graph.json"), "{}\n")
  git(root, ["add", "."])
  git(root, ["commit", "-qm", "fixture"])
  return root
}

function writeOutput(root, name, nodeCount) {
  const output = path.join(root, "graphify-out", ".work", name)
  mkdirSync(output, { recursive: true })
  const nodes = Array.from({ length: nodeCount }, (_, index) => ({
    id: `node-${index}`,
  }))
  writeFileSync(
    path.join(output, "graph.json"),
    `${JSON.stringify({ directed: false, multigraph: false, graph: {}, nodes, links: [] })}\n`,
  )
  writeFileSync(path.join(output, "manifest.json"), "{}\n")
  writeFileSync(path.join(output, "GRAPH_REPORT.md"), `# ${name}\n`)
  return output
}

test("source fingerprint excludes every graphify-out change", () => {
  const root = fixture()
  try {
    const first = computeSourceFingerprint(root)
    writeFileSync(path.join(root, "graphify-out", "graph.json"), '{"changed":true}\n')
    const graphOnly = computeSourceFingerprint(root)
    assert.deepEqual(graphOnly, first)

    writeFileSync(path.join(root, "source.txt"), "two\n")
    const sourceChanged = computeSourceFingerprint(root)
    assert.notEqual(sourceChanged.sourceFingerprint, first.sourceFingerprint)
    assert.notEqual(sourceChanged.sourceTree, first.sourceTree)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("source fingerprint never changes the caller's staged index", () => {
  const root = fixture()
  try {
    writeFileSync(path.join(root, "source.txt"), "staged\n")
    git(root, ["add", "source.txt"])
    const treeBefore = git(root, ["write-tree"])
    const patchBefore = git(root, ["diff", "--cached", "--binary"])

    computeSourceFingerprint(root)

    assert.equal(git(root, ["write-tree"]), treeBefore)
    assert.equal(git(root, ["diff", "--cached", "--binary"]), patchBefore)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("an external work directory resolves its AST cache symlink", () => {
  const root = fixture()
  const external = mkdtempSync(path.join(tmpdir(), "thingtime-graphify-external-work-"))
  try {
    symlinkSync(external, path.join(root, "graphify-out", ".work"), "dir")
    const fingerprint = computeSourceFingerprint(root)
    const output = prepareWorkingOutput(root, fingerprint.sourceFingerprint)
    const ast = path.join(output, "cache", "ast")
    assert.equal(realpathSync(ast), realpathSync(path.join(root, "graphify-out", "cache", "ast")))
    assert.equal(statSync(ast).isDirectory(), true)
    const packedOutput = writeOutput(root, "external-packed", 1)
    const graph = `{"nodes":[{"id":"${"a".repeat(4000)}"}],"links":[]}`
    writeFileSync(path.join(packedOutput, "graph.json"), graph)
    const packed = finalizeSnapshot(root, packedOutput, { ...fingerprint, version: "graphify test", maximumPortableGraphBytes: 1024 })
    activateSnapshot(root, packed)
    assert.equal(readFileSync(path.join(packed.path, ".graphify_graph.json"), "utf8"), graph)
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(external, { recursive: true, force: true })
  }
})

test("immutable output variants coexist and richer valid output wins", () => {
  const root = fixture()
  try {
    const fingerprint = computeSourceFingerprint(root)
    const first = finalizeSnapshot(root, writeOutput(root, "first", 1), {
      ...fingerprint,
      version: "graphify test",
    })
    const second = finalizeSnapshot(root, writeOutput(root, "second", 2), {
      ...fingerprint,
      version: "graphify test",
    })

    assert.notEqual(first.path, second.path)
    assert.equal(listSnapshots(root, fingerprint.sourceFingerprint).length, 2)
    assert.equal(selectSnapshot(root, fingerprint.sourceFingerprint).path, second.path)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("oversized snapshots deterministically preserve and route exact graph bytes from a fresh clone", () => {
  const root = fixture()
  const scratch = mkdtempSync(path.join(tmpdir(), "thingtime-graphify-packed-clone-"))
  try {
    git(root, ["rm", "graphify-out/graph.json"])
    writeFileSync(path.join(root, ".gitignore"), [
      "graphify-out/graph.json", "graphify-out/.work/", "graphify-out/.locks/",
      "graphify-out/snapshots/**/.graphify_*", "",
    ].join("\n"))
    git(root, ["add", ".gitignore"])
    git(root, ["commit", "-qm", "remove legacy graph"])
    const fingerprint = computeSourceFingerprint(root)
    const graph = Buffer.from(` {\r\n"nodes":[{"id":"${"é a ".repeat(800)}","weight":9007199254740993}],"links":[]}\n`)
    const finalize = () => {
      const output = writeOutput(root, "packed", 1)
      writeFileSync(path.join(output, "graph.json"), graph)
      return finalizeSnapshot(root, output, { ...fingerprint, version: "test", maximumPortableGraphBytes: 1024 })
    }
    const packed = finalize()
    assert.equal(packed.metadata.graph_encoding, "gzip")
    assert.equal(packed.metadata.graph_bytes, graph.length)
    assert.equal(finalize().path, packed.path)
    const archive = readFileSync(path.join(packed.path, "graph.json.gz"))
    assert(archive.length < 1024)
    assert.equal(archive.readUInt32LE(4), 0, "gzip mtime is zero")
    assert.equal(existsSync(path.join(packed.path, "graph.json")), false)
    const relative = path.relative(root, packed.path)
    git(root, ["add", relative])
    git(root, ["commit", "-qm", "add packed portable snapshot"])
    const clone = path.join(scratch, "clone")
    git(root, ["clone", "-q", "--local", root, clone])
    assert.deepEqual(computeSourceFingerprint(clone), fingerprint)
    const snapshot = selectSnapshot(clone, fingerprint.sourceFingerprint)
    const hydrated = path.join(snapshot.path, ".graphify_graph.json")
    assert.equal(existsSync(hydrated), false)

    const bin = path.join(scratch, "bin")
    mkdirSync(bin)
    writeFileSync(path.join(bin, "graphify"), `#!${process.execPath}\n
      const fs = require("node:fs"), path = require("node:path");
      const graph = path.join(process.env.GRAPHIFY_OUT, "graph.json");
      fs.readFileSync(graph).equals(Buffer.from(${JSON.stringify(graph.toString("base64"))}, "base64")) || process.exit(42);
      JSON.parse(fs.readFileSync(path.join(process.env.GRAPHIFY_OUT, "manifest.json")));
    `, { mode: 0o755 })
    const routed = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "graphify-cas.mjs"), "query", "node"], {
      cwd: clone, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, encoding: "utf8",
    })
    assert.equal(routed.status, 0, routed.stderr)
    assert.deepEqual(readFileSync(path.join(clone, "graphify-out", "graph.json")), graph)
    assert.equal(statSync(hydrated).mode & 0o222, 0)
    copyPortableFiles(snapshot.path, path.join(scratch, "working"))
    assert.deepEqual(readFileSync(path.join(scratch, "working", "graph.json")), graph)
    assert.equal(existsSync(path.join(scratch, "working", "graph.json.gz")), false)

    chmodSync(hydrated, 0o600)
    writeFileSync(hydrated, Buffer.alloc(graph.length, 0x20))
    activateSnapshot(clone, snapshot)
    assert.deepEqual(readFileSync(hydrated), graph, "tampered local hydration is rebuilt")

    const metadataPath = path.join(snapshot.path, "snapshot.json")
    const originalMetadata = readFileSync(metadataPath)
    chmodSync(metadataPath, 0o600)
    writeFileSync(metadataPath, JSON.stringify({ ...snapshot.metadata, graph_sha256: "0".repeat(64) }))
    const tampered = selectSnapshot(clone, fingerprint.sourceFingerprint)
    assert.throws(() => activateSnapshot(clone, tampered), /Compressed snapshot integrity check failed/)
    writeFileSync(metadataPath, originalMetadata)

    const pathToArchive = path.join(snapshot.path, "graph.json.gz")
    chmodSync(pathToArchive, 0o600)
    archive[archive.length - 1] ^= 1
    writeFileSync(pathToArchive, archive)
    assert.throws(() => activateSnapshot(clone, snapshot), /Compressed snapshot integrity check failed/)
    assert.throws(() => copyPortableFiles(snapshot.path, path.join(scratch, "rejected")), /Compressed snapshot integrity check failed/)
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(scratch, { recursive: true, force: true })
  }
})

test("a Graphify query stamp does not invalidate the immutable baseline", () => {
  const root = fixture()
  try {
    const current = computeSourceFingerprint(root)
    const snapshot = finalizeSnapshot(root, writeOutput(root, "queried", 3), {
      ...current,
      version: "test",
    })
    const cache = path.join(snapshot.path, "cache")
    mkdirSync(cache)
    writeFileSync(path.join(cache, "last_query_stamp"), "1")
    assert.equal(selectSnapshot(root, current.sourceFingerprint)?.path, snapshot.path)
    writeFileSync(path.join(cache, "unexpected"), "unrelated")
    assert.equal(selectSnapshot(root, current.sourceFingerprint), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("bounded retention keeps the active snapshot and prunes superseded trees", () => {
  const root = fixture()
  try {
    const firstFingerprint = computeSourceFingerprint(root)
    const first = finalizeSnapshot(root, writeOutput(root, "first", 1), {
      ...firstFingerprint,
      version: "graphify test",
    })

    writeFileSync(path.join(root, "source.txt"), "two\n")
    const secondFingerprint = computeSourceFingerprint(root)
    const second = finalizeSnapshot(root, writeOutput(root, "second", 2), {
      ...secondFingerprint,
      version: "graphify test",
    })

    writeFileSync(path.join(root, "source.txt"), "three\n")
    const thirdFingerprint = computeSourceFingerprint(root)
    const third = finalizeSnapshot(root, writeOutput(root, "third", 3), {
      ...thirdFingerprint,
      version: "graphify test",
    })

    git(root, ["add", "--", path.dirname(first.path), path.dirname(second.path), path.dirname(third.path)])
    git(root, ["commit", "-qm", "save portable snapshots"])
    const result = pruneSnapshots(root, second, 2)
    assert.equal(result.retention, 2)
    assert.equal(result.retained.length, 2)
    assert.equal(result.removed.length, 1)
    assert.equal(existsSync(second.path), true)
    assert.equal(existsSync(third.path), true)
    assert.equal(existsSync(first.path), false)
    assert.equal(listSnapshots(root).length, 2)
    assert.equal(
      existsSync(path.dirname(first.path)),
      false,
      "empty source-fingerprint directories are removed",
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("ensure and prune preserve local snapshots outside the committed retention bound", () => {
  const root = fixture()
  try {
    const make = (name, nodes) => finalizeSnapshot(root, writeOutput(root, name, nodes), {
      ...computeSourceFingerprint(root),
      version: "graphify test",
    })
    const clean = make("clean", 1)
    const dirty = make("dirty", 2)
    const stagedEdit = make("staged edit", 3)
    git(root, ["add", "--", clean.path, dirty.path, stagedEdit.path])
    git(root, ["commit", "-qm", "commit three snapshots"])

    const editedReport = (snapshot) => path.join(snapshot.path, "GRAPH_REPORT.md")
    chmodSync(editedReport(dirty), 0o644)
    writeFileSync(editedReport(dirty), "# local revision\n")
    const original = readFileSync(editedReport(stagedEdit))
    chmodSync(editedReport(stagedEdit), 0o644)
    writeFileSync(editedReport(stagedEdit), "# staged revision\n")
    git(root, ["add", "--", editedReport(stagedEdit)])
    writeFileSync(editedReport(stagedEdit), original)

    const untracked = make("untracked", 4)
    const stagedNew = make("staged new", 5)
    git(root, ["add", "--", stagedNew.path])
    writeFileSync(path.join(root, "source.txt"), "active\n")
    const active = make("active", 6)
    const local = [dirty, stagedEdit, untracked, stagedNew, active]
    const invoke = (command) => execFileSync(process.execPath, [
      new URL("./graphify-cas.mjs", import.meta.url).pathname, command,
    ], { cwd: root, encoding: "utf8" })

    invoke("ensure")
    assert.equal(existsSync(clean.path), false)
    assert.deepEqual(new Set(listSnapshots(root).map(({ path }) => path)), new Set(local.map(({ path }) => path)))
    assert.equal(readFileSync(editedReport(dirty), "utf8"), "# local revision\n")

    invoke("prune")
    assert.deepEqual(new Set(listSnapshots(root).map(({ path }) => path)), new Set(local.map(({ path }) => path)))
    assert.equal(git(root, ["diff", "--cached", "--name-only", "--", stagedEdit.path]), path.relative(root, editedReport(stagedEdit)))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("snapshot retention defaults to one and rejects unsafe values", () => {
  assert.equal(snapshotRetentionLimit(undefined), 1)
  assert.equal(snapshotRetentionLimit("3"), 3)
  assert.throws(() => snapshotRetentionLimit("0"), /positive integer/)
  assert.throws(() => snapshotRetentionLimit("1.5"), /positive integer/)
  assert.throws(() => snapshotRetentionLimit("all"), /positive integer/)
})

test("a large graph collapse requires an explicit force decision", () => {
  const root = fixture()
  try {
    const fingerprint = computeSourceFingerprint(root)
    finalizeSnapshot(root, writeOutput(root, "baseline", 4), {
      ...fingerprint,
      version: "graphify test",
    })
    assert.throws(
      () =>
        finalizeSnapshot(root, writeOutput(root, "collapsed", 1), {
          ...fingerprint,
          version: "graphify test",
          minimumNodeCount: 4,
        }),
      /Graphify output collapsed from 4 to 1 nodes/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("byte-identical output deduplicates to one snapshot", () => {
  const root = fixture()
  try {
    const fingerprint = computeSourceFingerprint(root)
    const firstOutput = writeOutput(root, "same-a", 2)
    const firstReport = readFileSync(
      path.join(firstOutput, "GRAPH_REPORT.md"),
      "utf8",
    )
    const first = finalizeSnapshot(root, firstOutput, {
      ...fingerprint,
      version: "graphify test",
    })
    const secondOutput = writeOutput(root, "same-b", 2)
    writeFileSync(
      path.join(secondOutput, "GRAPH_REPORT.md"),
      firstReport,
    )
    const second = finalizeSnapshot(root, secondOutput, {
      ...fingerprint,
      version: "graphify test",
    })

    assert.equal(second.path, first.path)
    assert.equal(listSnapshots(root, fingerprint.sourceFingerprint).length, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("query cache preserves snapshot reuse, portable copying, and pruning", () => {
  const root = fixture()
  try {
    writeFileSync(path.join(root, ".gitignore"), "graphify-out/snapshots/**/cache/\n")
    const bin = path.join(root, "graphify-out", "test-bin")
    mkdirSync(bin)
    writeFileSync(path.join(bin, "graphify"), `#!${process.execPath}\n
      const fs = require("node:fs"), path = require("node:path");
      if (process.argv[2] !== "query") throw new Error("unexpected rebuild");
      const cache = path.join(process.env.GRAPHIFY_OUT, "cache");
      fs.mkdirSync(cache, { recursive: true });
      fs.writeFileSync(path.join(cache, "last_query_stamp"), "local query");
    `, { mode: 0o755 })
    const invoke = (...args) => execFileSync(process.execPath, [
      new URL("./graphify-cas.mjs", import.meta.url).pathname, ...args,
    ], {
      cwd: root,
      env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
      encoding: "utf8",
    }).trim()
    const fingerprint = computeSourceFingerprint(root)
    const snapshot = finalizeSnapshot(root, writeOutput(root, "queried", 2), {
      ...fingerprint, version: "graphify test",
    })
    git(root, ["add", "--", snapshot.path])
    git(root, ["commit", "-qm", "save queried snapshot before pruning"])
    invoke("query", "source")
    assert.equal(existsSync(path.join(snapshot.path, "cache", "last_query_stamp")), true)
    assert.equal(selectSnapshot(root, fingerprint.sourceFingerprint)?.path, snapshot.path)
    assert.equal(realpathSync(invoke("ensure")), realpathSync(snapshot.path), "a query must not trigger a rebuild")
    assert.equal(finalizeSnapshot(root, writeOutput(root, "queried", 2), {
      ...fingerprint, version: "graphify test",
    }).path, snapshot.path, "local query cache does not change artifact identity")

    const copy = path.join(root, "graphify-out", "portable-copy")
    copyPortableFiles(snapshot.path, copy)
    assert.equal(existsSync(path.join(copy, "graph.json")), true)
    assert.equal(existsSync(path.join(copy, "cache")), false)

    writeFileSync(path.join(root, "source.txt"), "two\n")
    const nextFingerprint = computeSourceFingerprint(root)
    const next = finalizeSnapshot(root, writeOutput(root, "next", 3), {
      ...nextFingerprint, version: "graphify test",
    })
    assert.equal(realpathSync(invoke("ensure")), realpathSync(next.path))
    assert.equal(existsSync(snapshot.path), false, "pruning includes queried snapshots")
    assert.equal(listSnapshots(root).length, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("snapshot validation rejects unknown entries and non-directory query caches", () => {
  const root = fixture()
  try {
    const fingerprint = computeSourceFingerprint(root)
    const snapshot = finalizeSnapshot(root, writeOutput(root, "strict", 2), {
      ...fingerprint, version: "graphify test",
    })
    const unknown = path.join(snapshot.path, "unknown")
    const cache = path.join(snapshot.path, "cache")
    for (const [entry, create] of [
      [unknown, () => writeFileSync(unknown, "unexpected")],
      [unknown, () => mkdirSync(unknown)],
      [cache, () => writeFileSync(cache, "not a directory")],
      [cache, () => symlinkSync(root, cache, "dir")],
    ]) {
      create()
      assert.equal(selectSnapshot(root, fingerprint.sourceFingerprint), null)
      rmSync(entry, { recursive: true, force: true })
    }
    assert.equal(selectSnapshot(root, fingerprint.sourceFingerprint)?.path, snapshot.path)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("an existing artifact path rejects changed portable bytes", () => {
  const root = fixture()
  try {
    const fingerprint = computeSourceFingerprint(root)
    const firstOutput = writeOutput(root, "original", 2)
    const originalReport = readFileSync(
      path.join(firstOutput, "GRAPH_REPORT.md"),
      "utf8",
    )
    const snapshot = finalizeSnapshot(root, firstOutput, {
      ...fingerprint,
      version: "graphify test",
    })
    // snapshot files are read-only on disk; simulate an out-of-band corruption
    chmodSync(path.join(snapshot.path, "graph.json"), 0o644)
    writeFileSync(
      path.join(snapshot.path, "graph.json"),
      '{"directed":false,"multigraph":false,"graph":{},"nodes":[],"links":[]}\n',
    )
    const retryOutput = writeOutput(root, "retry", 2)
    writeFileSync(
      path.join(retryOutput, "GRAPH_REPORT.md"),
      originalReport,
    )

    assert.throws(
      () =>
        finalizeSnapshot(root, retryOutput, {
          ...fingerprint,
          version: "graphify test",
        }),
      /Content-addressed snapshot invariant failed/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("mutable semantic cache revisions become immutable coexisting variants", () => {
  const root = fixture()
  try {
    const inputKey = "a".repeat(64)
    const mutable = path.join(root, "graphify-out/cache/semantic")
    const mutableEntry = path.join(mutable, `${inputKey}.json`)
    mkdirSync(mutable, { recursive: true })
    writeFileSync(
      mutableEntry,
      `${JSON.stringify({ nodes: [{ id: "one" }], edges: [], hyperedges: [] })}\n`,
    )
    ingestSemanticCache(root)

    writeFileSync(
      mutableEntry,
      `${JSON.stringify({ nodes: [{ id: "one" }, { id: "two" }], edges: [{ source: "one", target: "two" }], hyperedges: [] })}\n`,
    )
    ingestSemanticCache(root)
    rmSync(mutable, { recursive: true, force: true })
    hydrateSemanticCache(root)

    const variants = path.join(
      root,
      "graphify-out/cache/semantic-cas/v1",
      inputKey,
    )
    assert.equal(
      readdirSync(variants).filter((name) => name.endsWith(".json")).length,
      2,
    )
    const hydrated = JSON.parse(readFileSync(mutableEntry, "utf8"))
    assert.equal(hydrated.nodes.length, 2)
    assert.equal(hydrated.edges.length, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("repository ignore policy publishes semantic CAS but not mutable cache", () => {
  const root = path.resolve(import.meta.dirname, "..")
  const inputKey = "a".repeat(64)
  const contentHash = "b".repeat(64)
  const semanticCas = `graphify-out/cache/semantic-cas/v1/${inputKey}/${contentHash}.json`
  const mutableSemantic = `graphify-out/cache/semantic/${inputKey}.json`
  const checkIgnore = (candidate) =>
    spawnSync(
      "git",
      ["-C", root, "check-ignore", "-q", "--no-index", "--", candidate],
      { encoding: "utf8" },
    ).status

  assert.equal(checkIgnore(semanticCas), 1)
  assert.equal(checkIgnore(mutableSemantic), 0)
  const snapshot = `graphify-out/snapshots/v1/${inputKey}/${contentHash}`
  assert.equal(checkIgnore(`${snapshot}/cache/last_query_stamp`), 0)
  assert.equal(checkIgnore(`${snapshot}/graph.html`), 0)
  for (const name of ["graph.json", "manifest.json", "GRAPH_REPORT.md", "snapshot.json"]) {
    assert.equal(checkIgnore(`${snapshot}/${name}`), 1)
  }
})

test("activation replaces a dangling compatibility alias", () => {
  const root = fixture()
  try {
    git(root, ["rm", "-q", "graphify-out/graph.json"])
    git(root, ["commit", "-qm", "remove legacy graph"])
    const fingerprint = computeSourceFingerprint(root)
    const first = finalizeSnapshot(root, writeOutput(root, "first-alias", 1), {
      ...fingerprint,
      version: "graphify test",
    })
    activateSnapshot(root, first)
    const alias = path.join(root, "graphify-out/graph.json")
    rmSync(first.path, { recursive: true, force: true })
    assert.equal(existsSync(alias), false)

    const second = finalizeSnapshot(root, writeOutput(root, "second-alias", 2), {
      ...fingerprint,
      version: "graphify test",
    })
    activateSnapshot(root, second)
    assert.equal(
      path.resolve(path.dirname(alias), readlinkSync(alias)),
      path.join(second.path, "graph.json"),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("activation replaces an ignored regular compatibility output", () => {
  const root = fixture()
  try {
    git(root, ["rm", "-q", "graphify-out/graph.json"])
    writeFileSync(path.join(root, ".gitignore"), "graphify-out/graph.json\n")
    git(root, ["add", ".gitignore"])
    git(root, ["commit", "-qm", "ignore generated graph alias"])
    mkdirSync(path.join(root, "graphify-out"), { recursive: true })
    writeFileSync(
      path.join(root, "graphify-out/graph.json"),
      '{"stale":true}\n',
    )

    const fingerprint = computeSourceFingerprint(root)
    const snapshot = finalizeSnapshot(
      root,
      writeOutput(root, "ignored-regular-alias", 2),
      { ...fingerprint, version: "graphify test" },
    )
    activateSnapshot(root, snapshot)

    const alias = path.join(root, "graphify-out/graph.json")
    assert.equal(
      path.resolve(path.dirname(alias), readlinkSync(alias)),
      path.join(snapshot.path, "graph.json"),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a live repository writer serializes the next writer", async () => {
  const root = fixture()
  const moduleUrl = pathToFileURL(
    path.join(import.meta.dirname, "graphify-cas.mjs"),
  ).href
  const childCode = `
    import { withRepositoryLock } from ${JSON.stringify(moduleUrl)};
    const signal = new Int32Array(new SharedArrayBuffer(4));
    withRepositoryLock(${JSON.stringify(root)}, () => {
      process.stdout.write("locked\\n");
      Atomics.wait(signal, 0, 0, 500);
    });
  `
  const child = spawn(
    process.execPath,
    ["--input-type=module", "-e", childCode],
    { stdio: ["ignore", "pipe", "inherit"] },
  )
  try {
    await new Promise((resolve, reject) => {
      child.stdout.once("data", resolve)
      child.once("error", reject)
      child.once("exit", (code) => {
        if (code !== null && code !== 0) {
          reject(new Error(`lock child exited ${code}`))
        }
      })
    })
    assert.equal(
      existsSync(path.join(root, "graphify-out", ".locks", "writer")),
      true,
    )
    const started = Date.now()
    withRepositoryLock(root, () => {})
    assert.ok(Date.now() - started >= 250)
  } finally {
    if (child.exitCode === null) child.kill()
    if (child.exitCode === null) {
      await new Promise((resolve) => child.once("exit", resolve))
    }
    rmSync(root, { recursive: true, force: true })
  }
})

test("independent branch snapshots merge without generated-file conflicts", () => {
  const root = mkdtempSync(path.join(tmpdir(), "thingtime-graphify-merge-test-"))
  try {
    git(root, ["init", "-q", "-b", "main"])
    git(root, ["config", "user.name", "Lopu Test"])
    git(root, ["config", "user.email", "lopu-test@example.invalid"])
    writeFileSync(
      path.join(root, ".gitattributes"),
      "graphify-out/snapshots/** -merge\ngraphify-out/cache/semantic-cas/** -merge\n",
    )
    writeFileSync(path.join(root, "source.txt"), "base\n")
    git(root, ["add", "."])
    git(root, ["commit", "-qm", "base"])

    git(root, ["checkout", "-qb", "branch-a"])
    const branchA = path.join(
      root,
      "graphify-out/snapshots/v1/source-a/artifact-a",
    )
    mkdirSync(branchA, { recursive: true })
    writeFileSync(path.join(branchA, "graph.json"), '{"nodes":[],"links":[]}\n')
    const cacheA = path.join(
      root,
      "graphify-out/cache/semantic-cas/v1/input-key/content-a.json",
    )
    mkdirSync(path.dirname(cacheA), { recursive: true })
    writeFileSync(cacheA, '{"nodes":[{"id":"a"}],"edges":[],"hyperedges":[]}\n')
    git(root, ["add", "."])
    git(root, ["commit", "-qm", "snapshot a"])

    git(root, ["checkout", "-q", "main"])
    git(root, ["checkout", "-qb", "branch-b"])
    const branchB = path.join(
      root,
      "graphify-out/snapshots/v1/source-b/artifact-b",
    )
    mkdirSync(branchB, { recursive: true })
    writeFileSync(path.join(branchB, "graph.json"), '{"nodes":[],"links":[]}\n')
    const cacheB = path.join(
      root,
      "graphify-out/cache/semantic-cas/v1/input-key/content-b.json",
    )
    mkdirSync(path.dirname(cacheB), { recursive: true })
    writeFileSync(cacheB, '{"nodes":[{"id":"b"}],"edges":[],"hyperedges":[]}\n')
    git(root, ["add", "."])
    git(root, ["commit", "-qm", "snapshot b"])

    git(root, ["merge", "--no-edit", "branch-a"])
    assert.equal(
      readFileSync(path.join(branchA, "graph.json"), "utf8"),
      '{"nodes":[],"links":[]}\n',
    )
    assert.equal(
      readFileSync(path.join(branchB, "graph.json"), "utf8"),
      '{"nodes":[],"links":[]}\n',
    )
    assert.equal(existsSync(cacheA), true)
    assert.equal(existsSync(cacheB), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a merge unions branch snapshots and pruning restores the retention bound", () => {
  const root = fixture()
  try {
    const base = git(root, ["rev-parse", "HEAD"])
    git(root, ["checkout", "-qb", "branch-a"])
    // Each branch edits its own source file so the two histories merge cleanly
    // while still producing distinct source fingerprints.
    writeFileSync(path.join(root, "a.txt"), "branch-a\n")
    const fingerprintA = computeSourceFingerprint(root)
    const snapshotA = finalizeSnapshot(root, writeOutput(root, "branch-a", 1), {
      ...fingerprintA,
      version: "graphify test",
    })
    git(root, ["add", "-A"])
    git(root, ["commit", "-qm", "snapshot a"])

    git(root, ["checkout", "-q", base])
    git(root, ["checkout", "-qb", "branch-b"])
    writeFileSync(path.join(root, "b.txt"), "branch-b\n")
    const fingerprintB = computeSourceFingerprint(root)
    const snapshotB = finalizeSnapshot(root, writeOutput(root, "branch-b", 2), {
      ...fingerprintB,
      version: "graphify test",
    })
    git(root, ["add", "-A"])
    git(root, ["commit", "-qm", "snapshot b"])

    // Each branch pruned to its own single snapshot while it built, but the
    // snapshots are content-addressed to different source fingerprints, so the
    // merge unions two distinct paths instead of conflicting. Nothing in the
    // merge itself re-applies the bound, which is how a promotion branch grows
    // past retention one snapshot per merged branch.
    git(root, ["merge", "--no-edit", "-m", "merge branch-a", "branch-a"])
    assert.equal(existsSync(snapshotA.path), true)
    assert.equal(existsSync(snapshotB.path), true)
    assert.equal(
      listSnapshots(root).length,
      2,
      "a merge unions both branch snapshots into one tree",
    )
    assert.ok(
      listSnapshots(root).length > snapshotRetentionLimit(),
      "the merged tree exceeds the retention bound until it is pruned again",
    )

    const active = selectSnapshot(root)
    assert.equal(
      active.path,
      snapshotB.path,
      "the richer branch snapshot stays active across the merge",
    )

    const result = pruneSnapshots(root, active)
    assert.equal(result.retention, snapshotRetentionLimit())
    assert.equal(result.removed.length, 1)
    assert.equal(existsSync(snapshotB.path), true)
    assert.equal(existsSync(snapshotA.path), false)
    assert.equal(
      listSnapshots(root).length,
      snapshotRetentionLimit(),
      "pruning after a merge restores the bounded snapshot tree",
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Exercise the filesystem protocol through independent processes. These are
// barriers around real syscalls, not mocks of the lock's liveness decisions.
const lockModuleUrl = new URL("./graphify-cas.mjs", import.meta.url).href

function lockWorker(root, body) {
  const code = `
    import fs from "node:fs";
    import path from "node:path";
    import { syncBuiltinESMExports } from "node:module";
    const root = ${JSON.stringify(root)};
    const lock = path.join(root, "graphify-out", ".locks", "writer");
    const signal = new Int32Array(new SharedArrayBuffer(4));
    const mark = name => fs.writeFileSync(path.join(root, name), "1");
    function wait(name) {
      const deadline = Date.now() + 10000;
      while (!fs.existsSync(path.join(root, name))) {
        if (Date.now() >= deadline) throw new Error("barrier timeout: " + name);
        Atomics.wait(signal, 0, 0, 5);
      }
    }
    ${body}
  `
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GRAPHIFY_CAS_LOCK_TIMEOUT_MS: "8000" },
  })
  let stderr = ""
  child.stderr.on("data", (data) => { stderr += data })
  const done = new Promise((resolve, reject) => {
    child.once("error", reject)
    child.once("close", (code, signal) => resolve({ code, signal, stderr }))
  })
  return { child, done }
}

async function waitForLockMarker(root, name) {
  const deadline = Date.now() + 8000
  while (!existsSync(path.join(root, name))) {
    if (Date.now() >= deadline) throw new Error(`Missing lock barrier ${name}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function stopLockWorkers(workers) {
  for (const { child } of workers) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
  }
  await Promise.all(workers.map(({ done }) => done))
}

for (const staleOwnerFile of ["owner.json", "owner-00000000-0000-4000-8000-000000000000.json"]) {
test(`a delayed stale-lock reaper preserves a replacement owner (${staleOwnerFile})`, { timeout: 15000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), "graphify-lock-race-"))
  const lock = path.join(root, "graphify-out", ".locks", "writer")
  mkdirSync(lock, { recursive: true })
  writeFileSync(path.join(lock, staleOwnerFile), JSON.stringify({ pid: 2147483647 }))
  const workers = []
  try {
    const reaper = lockWorker(root, `
      let paused = false, cleaned = false;
      const remove = fs.rmSync, unlink = fs.unlinkSync;
      function intercept(fn, target, args) {
        if (!paused && (target === lock || target === path.join(lock, ${JSON.stringify(staleOwnerFile)}))) {
          paused = true; mark("stale-observed"); wait("resume-reaper");
          try { return fn(target, ...args); }
          finally { cleaned = true; }
        }
        return fn(target, ...args);
      }
      fs.rmSync = (target, ...args) => intercept(remove, target, args);
      fs.unlinkSync = (target, ...args) => intercept(unlink, target, args);
      for (const method of ["mkdirSync", "renameSync"]) {
        const original = fs[method];
        fs[method] = (...args) => {
          if (!cleaned || (method === "mkdirSync" ? args[0] : args[1]) !== lock) return original(...args);
          let acquired = false;
          try { const result = original(...args); acquired = true; return result; }
          finally { fs.writeFileSync(path.join(root, "post-reap-attempt.json"), JSON.stringify({ acquired })); }
        };
      }
      syncBuiltinESMExports();
      const { withRepositoryLock } = await import(${JSON.stringify(lockModuleUrl)});
      withRepositoryLock(root, () => mark("reaper-entered"));
    `)
    workers.push(reaper)
    await waitForLockMarker(root, "stale-observed")
    // A different stale-lock observer retires the old directory first.
    rmSync(lock, { recursive: true })
    const owner = lockWorker(root, `
      const { withRepositoryLock } = await import(${JSON.stringify(lockModuleUrl)});
      withRepositoryLock(root, () => { mark("owner-entered"); wait("release-owner"); });
    `)
    workers.push(owner)
    await waitForLockMarker(root, "owner-entered")
    const ownership = readdirSync(lock)
    writeFileSync(path.join(root, "resume-reaper"), "1")
    await waitForLockMarker(root, "post-reap-attempt.json")
    assert.equal(JSON.parse(readFileSync(path.join(root, "post-reap-attempt.json"))).acquired, false)
    assert.deepEqual(readdirSync(lock), ownership)
    assert.equal(existsSync(path.join(root, "reaper-entered")), false)
    writeFileSync(path.join(root, "release-owner"), "1")
    for (const worker of workers) {
      const result = await worker.done
      assert.equal(result.code, 0, result.stderr)
    }
    assert.equal(existsSync(lock), false)
  } finally {
    await stopLockWorkers(workers)
    rmSync(root, { recursive: true, force: true })
  }
})

}

test("concurrent contenders never overlap their critical sections", { timeout: 15000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), "graphify-lock-contenders-"))
  writeFileSync(path.join(root, "count"), "0")
  const workers = Array.from({ length: 6 }, () => lockWorker(root, `
    const { withRepositoryLock } = await import(${JSON.stringify(lockModuleUrl)});
    wait("start");
    for (let i = 0; i < 5; i++) withRepositoryLock(root, () => {
      const guard = path.join(root, "critical-section");
      fs.writeFileSync(guard, String(process.pid), { flag: "wx" });
      const count = Number(fs.readFileSync(path.join(root, "count"), "utf8"));
      Atomics.wait(signal, 0, 0, 2);
      fs.writeFileSync(path.join(root, "count"), String(count + 1));
      fs.unlinkSync(guard);
    });
  `))
  try {
    writeFileSync(path.join(root, "start"), "1")
    for (const worker of workers) {
      const result = await worker.done
      assert.equal(result.code, 0, result.stderr)
    }
    assert.equal(readFileSync(path.join(root, "count"), "utf8"), "30")
    assert.deepEqual(readdirSync(path.join(root, "graphify-out", ".locks")), [])
  } finally {
    await stopLockWorkers(workers)
    rmSync(root, { recursive: true, force: true })
  }
})

test("an exited writer is reclaimed and callback failures release ownership", { timeout: 15000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), "graphify-lock-exit-"))
  const worker = lockWorker(root, `
    const { withRepositoryLock } = await import(${JSON.stringify(lockModuleUrl)});
    withRepositoryLock(root, () => { mark("entered"); wait("never"); });
  `)
  try {
    await waitForLockMarker(root, "entered")
    worker.child.kill("SIGKILL")
    await worker.done
    assert.throws(() => withRepositoryLock(root, () => { throw new Error("callback failure") }), /callback failure/)
    assert.equal(withRepositoryLock(root, () => "recovered"), "recovered")
    assert.deepEqual(readdirSync(path.join(root, "graphify-out", ".locks")), [])
  } finally {
    await stopLockWorkers([worker])
    rmSync(root, { recursive: true, force: true })
  }
})

test("unknown ownership and a live legacy writer fail closed with a bounded timeout", () => {
  const root = mkdtempSync(path.join(tmpdir(), "graphify-lock-timeout-"))
  const lock = path.join(root, "graphify-out", ".locks", "writer")
  const previous = process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS
  process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS = "0"
  try {
    for (const record of ["invalid json", JSON.stringify({ pid: process.pid })]) {
      mkdirSync(lock, { recursive: true })
      writeFileSync(path.join(lock, "owner.json"), record)
      assert.throws(() => withRepositoryLock(root, () => assert.fail("must not enter")), /Timed out/)
      assert.equal(readFileSync(path.join(lock, "owner.json"), "utf8"), record)
      assert.deepEqual(readdirSync(path.dirname(lock)), ["writer"])
    }
    for (const value of ["NaN", "Infinity", "-1"]) {
      process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS = value
      assert.throws(() => withRepositoryLock(root, () => {}), /finite non-negative/)
    }
  } finally {
    if (previous === undefined) delete process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS
    else process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS = previous
    rmSync(root, { recursive: true, force: true })
  }
})

test("a routed query holds its snapshot lock until the subprocess finishes", { timeout: 15000 }, async () => {
  const root = fixture()
  const workers = []
  try {
    const bin = path.join(root, "graphify-out", "test-bin")
    mkdirSync(bin)
    const executable = path.join(bin, "graphify")
    writeFileSync(executable, `#!${process.execPath}\n
      const fs = require("node:fs"), path = require("node:path");
      const lock = path.join(process.cwd(), "graphify-out", ".locks", "writer");
      if (!fs.existsSync(lock)) throw new Error("query has no snapshot lock");
      const snapshot = process.env.GRAPHIFY_OUT;
      JSON.parse(fs.readFileSync(path.join(snapshot, "graph.json")));
      fs.writeFileSync(path.join(process.cwd(), "query-entered"), "1");
      const deadline = Date.now() + 8000;
      while (!fs.existsSync(path.join(process.cwd(), "release-query"))) {
        if (Date.now() > deadline) throw new Error("query barrier timeout");
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      }
      JSON.parse(fs.readFileSync(path.join(snapshot, "manifest.json")));
    `, { mode: 0o755 })
    const older = computeSourceFingerprint(root)
    const untracked = finalizeSnapshot(root, writeOutput(root, "untracked older", 2), { ...older, version: "test" })
    writeFileSync(path.join(root, "source.txt"), "reader source\n")
    const current = computeSourceFingerprint(root)
    finalizeSnapshot(root, writeOutput(root, "reader", 3), { ...current, version: "test" })
    const reader = spawn(process.execPath, [new URL("./graphify-cas.mjs", import.meta.url).pathname, "query", "source"], {
      cwd: root, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, stdio: ["ignore", "pipe", "pipe"],
    })
    let stderr = ""
    reader.stderr.on("data", data => { stderr += data })
    const done = new Promise(resolve => reader.once("close", code => resolve({ code, stderr })))
    workers.push({ child: reader, done })
    await waitForLockMarker(root, "query-entered")
    assert.equal(existsSync(untracked.path), true, "query must preserve an untracked snapshot")
    const lock = path.join(root, "graphify-out", ".locks", "writer")
    assert.equal(existsSync(lock), true)
    const contender = lockWorker(root, `
      const { withRepositoryLock } = await import(${JSON.stringify(lockModuleUrl)});
      process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS = "0";
      try { withRepositoryLock(root, () => { throw new Error("reader lock was released early"); }); }
      catch (error) { if (!error.message.includes("Timed out")) throw error; }
    `)
    workers.push(contender)
    const result = await contender.done
    assert.equal(result.code, 0, result.stderr)
    writeFileSync(path.join(root, "release-query"), "1")
    const readResult = await done
    assert.equal(readResult.code, 0, readResult.stderr)
    assert.equal(existsSync(lock), false)
  } finally {
    await stopLockWorkers(workers)
    rmSync(root, { recursive: true, force: true })
  }
})

test("snapshot files are marked read-only so alias writes cannot mutate committed content", () => {
  const snapshot = mkdtempSync(path.join(tmpdir(), "graphify-readonly-"))
  try {
    for (const name of ["graph.json", "manifest.json", "GRAPH_REPORT.md", "snapshot.json"]) writeFileSync(path.join(snapshot, name), "{}\n")
    writeFileSync(path.join(snapshot, "unrelated.txt"), "x")
    markSnapshotReadOnly(snapshot)
    for (const name of ["graph.json", "manifest.json", "GRAPH_REPORT.md", "snapshot.json"]) {
      assert.equal(statSync(path.join(snapshot, name)).mode & 0o222, 0, `${name} must be read-only`)
    }
    assert.notEqual(statSync(path.join(snapshot, "unrelated.txt")).mode & 0o222, 0, "only snapshot files are touched")
    // an in-place write through the path now fails instead of editing the snapshot
    assert.throws(() => writeFileSync(path.join(snapshot, "GRAPH_REPORT.md"), "rewritten"), /EACCES|EPERM/)
    assert.equal(readFileSync(path.join(snapshot, "GRAPH_REPORT.md"), "utf8"), "{}\n")
    // idempotent and safe on an already read-only tree; the directory stays removable
    markSnapshotReadOnly(snapshot)
  } finally {
    rmSync(snapshot, { recursive: true, force: true })
  }
  assert.equal(existsSync(snapshot), false, "read-only files never block pruning")
})

test("working copies of a read-only snapshot are writable again", () => {
  const snapshot = mkdtempSync(path.join(tmpdir(), "graphify-readonly-source-"))
  const work = mkdtempSync(path.join(tmpdir(), "graphify-work-"))
  try {
    for (const name of ["graph.json", "manifest.json", "GRAPH_REPORT.md", ".graphify_labels.json"]) writeFileSync(path.join(snapshot, name), "{}\n")
    markSnapshotReadOnly(snapshot)
    copyPortableFiles(snapshot, work)
    for (const name of ["graph.json", "manifest.json", "GRAPH_REPORT.md", ".graphify_labels.json"]) {
      assert.notEqual(statSync(path.join(work, name)).mode & 0o200, 0, `${name} copy must be writable`)
      writeFileSync(path.join(work, name), "rewritten\n")
    }
    assert.equal(statSync(path.join(snapshot, "graph.json")).mode & 0o222, 0, "the source snapshot stays read-only")
  } finally {
    rmSync(snapshot, { recursive: true, force: true })
    rmSync(work, { recursive: true, force: true })
  }
})
