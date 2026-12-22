#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto"
import {
  accessSync,
  closeSync,
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  chmodSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { mkdtempSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { execFileSync, spawnSync } from "node:child_process"
import { gzipSync, gunzipSync } from "node:zlib"

export const SNAPSHOT_SCHEMA = "thingtime.graphify-snapshot.v1"
export const DEFAULT_SNAPSHOT_RETENTION = 1
const MAX_PORTABLE_GRAPH_BYTES = 100 * 1024 * 1024
const PACKED_GRAPH = "graph.json.gz"
const HYDRATED_GRAPH = ".graphify_graph.json"
export const PORTABLE_FILES = [
  "graph.json",
  "manifest.json",
  "GRAPH_REPORT.md",
  "cost.json",
]
const PACKED_PORTABLE_FILES = [PACKED_GRAPH, ...PORTABLE_FILES.slice(1)]
export const REQUIRED_FILES = [
  "graph.json",
  "manifest.json",
  "GRAPH_REPORT.md",
]
const LOCAL_DERIVED_FILES = [
  "graph.html",
  ".graphify_analysis.json",
  ".graphify_labels.json",
]
const SNAPSHOT_FILES = new Set([
  ...PORTABLE_FILES,
  ...LOCAL_DERIVED_FILES,
  PACKED_GRAPH,
  HYDRATED_GRAPH,
  "snapshot.json",
])

const MUTATING_COMMANDS = new Set(["update", "extract", "cluster-only"])
const INTERNAL_COMMANDS = new Set([
  "cache-migrate",
  "ensure",
  "fingerprint",
  "prune",
  "snapshot",
])
const DEFAULT_LOCK_TIMEOUT_MS = 2 * 60 * 60 * 1000

function fail(message) {
  throw new Error(message)
}

function runGit(root, args, options = {}) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
    env: options.env ?? process.env,
  }).trim()
}

export function resolveRepoRoot(cwd = process.cwd()) {
  return runGit(cwd, ["rev-parse", "--show-toplevel"])
}

function sha256Parts(parts) {
  const hash = createHash("sha256")
  for (const part of parts) {
    hash.update(part)
  }
  return hash.digest("hex")
}

/**
 * Build a Git tree from the actual worktree/index while excluding graphify-out.
 *
 * A commit SHA cannot key its own generated output: committing that output
 * changes the commit SHA. This source tree is the stable action key instead.
 * A temporary index keeps the real index untouched and includes tracked edits
 * plus non-ignored untracked source files.
 */
export function computeSourceFingerprint(root) {
  const scratch = mkdtempSync(path.join(tmpdir(), "thingtime-graphify-index-"))
  const indexPath = path.join(scratch, "index")
  const env = {
    ...process.env,
    GIT_INDEX_FILE: indexPath,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "core.hooksPath",
    GIT_CONFIG_VALUE_0: "/dev/null",
    GIT_CONFIG_KEY_1: "core.fsmonitor",
    GIT_CONFIG_VALUE_1: "false",
  }

  try {
    runGit(root, ["read-tree", "--empty"], { env })
    runGit(
      root,
      ["add", "-A", "--", ".", ":(exclude)graphify-out"],
      { env },
    )
    const sourceTree = runGit(root, ["write-tree"], { env })
    const sourceFingerprint = sha256Parts([
      `${SNAPSHOT_SCHEMA}\0`,
      sourceTree,
      "\0",
    ])
    return { sourceFingerprint, sourceTree }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

function graphifyRoot(root) {
  return path.join(root, "graphify-out")
}

function sleep(milliseconds) {
  const signal = new Int32Array(new SharedArrayBuffer(4))
  Atomics.wait(signal, 0, 0, milliseconds)
}

const OWNER_FILE = /^owner-[0-9a-f-]{36}\.json$/

function ownerAlive(owner) {
  // Unknown ownership is never grounds for deleting somebody else's lock.
  if (!owner || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) return true
  try {
    process.kill(owner.pid, 0)
    return true
  } catch (error) {
    return error.code !== "ESRCH"
  }
}

function removeEmptyLock(lockPath) {
  try {
    rmdirSync(lockPath)
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error
  }
}

function releaseOwner(lockPath, ownerFile) {
  // A delayed reaper/releaser may now be looking at a replacement directory.
  // Only its uniquely named record can be removed; rmdir cannot remove a new
  // owner's populated directory. Never recursively remove the shared path.
  try {
    unlinkSync(path.join(lockPath, ownerFile))
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  removeEmptyLock(lockPath)
}

function reapExitedOwner(lockPath) {
  let entries
  try {
    entries = readdirSync(lockPath)
  } catch (error) {
    if (error.code === "ENOENT") return
    throw error
  }
  for (const entry of entries) {
    // Recognize an exited pre-upgrade writer, but never recursively delete it.
    if (entry !== "owner.json" && !OWNER_FILE.test(entry)) continue
    if (!ownerAlive(safeJson(path.join(lockPath, entry)))) {
      releaseOwner(lockPath, entry)
    }
  }
}

export function withRepositoryLock(root, callback) {
  const lockPath = path.join(graphifyRoot(root), ".locks", "writer")
  const timeout = Number(
    process.env.GRAPHIFY_CAS_LOCK_TIMEOUT_MS ?? DEFAULT_LOCK_TIMEOUT_MS,
  )
  if (!Number.isFinite(timeout) || timeout < 0) {
    fail("GRAPHIFY_CAS_LOCK_TIMEOUT_MS must be a finite non-negative number")
  }
  const deadline = Date.now() + timeout
  mkdirSync(path.dirname(lockPath), { recursive: true })
  const token = randomUUID()
  const ownerFile = `owner-${token}.json`
  const candidate = path.join(path.dirname(lockPath), `.writer-${token}`)
  mkdirSync(candidate)

  try {
    writeFileSync(
      path.join(candidate, ownerFile),
      `${JSON.stringify({ pid: process.pid, token })}\n`,
      { flag: "wx" },
    )
    while (true) {
      try {
        // Publish ownership atomically. There is never a visible new-format
        // writer directory waiting for its owner record to be written.
        // rename cannot replace a populated directory owned by another writer.
        renameSync(candidate, lockPath)
        break
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error
        reapExitedOwner(lockPath)
        if (Date.now() >= deadline) {
          fail(`Timed out waiting for Graphify snapshot writer ${lockPath}`)
        }
        sleep(50)
      }
    }
    try {
      return callback()
    } finally {
      releaseOwner(lockPath, ownerFile)
    }
  } finally {
    // This path is private to this attempt, never the shared lock pathname.
    rmSync(candidate, { recursive: true, force: true })
  }
}

function snapshotSourceRoot(root, sourceFingerprint) {
  return path.join(
    graphifyRoot(root),
    "snapshots",
    "v1",
    sourceFingerprint,
  )
}

function safeJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

function semanticCacheRoot(root) {
  return path.join(graphifyRoot(root), "cache", "semantic")
}

function semanticCasRoot(root) {
  return path.join(graphifyRoot(root), "cache", "semantic-cas", "v1")
}

function semanticRichness(value) {
  if (!value || Array.isArray(value) || typeof value !== "object") return -1
  const collections = ["nodes", "edges", "links", "hyperedges"]
  return collections.reduce(
    (total, key) => total + (Array.isArray(value[key]) ? value[key].length : 0),
    0,
  )
}

function semanticCacheNamespaces(cachePath) {
  if (!existsSync(cachePath)) return []
  return ["", ...readdirSync(cachePath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^p[0-9a-f]{12}$/.test(entry.name))
    .map((entry) => entry.name)]
}

function semanticCacheEntries(cachePath) {
  return semanticCacheNamespaces(cachePath).flatMap((namespace) => {
    const directory = path.join(cachePath, namespace)
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^[0-9a-f]{64}\.json$/.test(entry.name))
      .map((entry) => ({
        namespace,
        inputKey: entry.name.slice(0, -5),
        path: path.join(directory, entry.name),
      }))
  })
}

/**
 * Preserve Graphify's mutable input-keyed semantic cache as immutable variants.
 *
 * Upstream may write different valid bytes to the same input-key filename.
 * Keying the committed copy by both input key and exact content hash makes
 * concurrent branch results additive instead of merge-conflicting.
 */
export function ingestSemanticCache(
  root,
  mutableCache = semanticCacheRoot(root),
) {
  const stored = []
  for (const entry of semanticCacheEntries(mutableCache)) {
    const bytes = readFileSync(entry.path)
    const parsed = safeJson(entry.path)
    if (semanticRichness(parsed) < 0) {
      fail(`Invalid Graphify semantic cache entry: ${entry.path}`)
    }
    const contentHash = sha256Parts([bytes])
    const destination = path.join(
      semanticCasRoot(root),
      entry.namespace,
      entry.inputKey,
      `${contentHash}.json`,
    )
    if (existsSync(destination)) {
      if (!readFileSync(destination).equals(bytes)) {
        fail(`Semantic cache content-address invariant failed: ${destination}`)
      }
    } else {
      mkdirSync(path.dirname(destination), { recursive: true })
      writeFileSync(destination, bytes)
    }
    stored.push(destination)
  }
  return stored
}

/** Hydrate Graphify's mutable cache with the richest valid immutable variant. */
export function hydrateSemanticCache(
  root,
  mutableCache = semanticCacheRoot(root),
) {
  const casRoot = semanticCasRoot(root)
  mkdirSync(mutableCache, { recursive: true })
  if (!existsSync(casRoot)) return []

  const hydrated = []
  for (const namespace of semanticCacheNamespaces(casRoot)) {
    const casDirectory = path.join(casRoot, namespace)
    const mutableDirectory = path.join(mutableCache, namespace)
    for (const inputKey of readdirSync(casDirectory).sort()) {
      if (!/^[0-9a-f]{64}$/.test(inputKey)) continue
      const inputRoot = path.join(casDirectory, inputKey)
      if (!statSync(inputRoot).isDirectory()) continue
      const candidates = []
      for (const name of readdirSync(inputRoot).sort()) {
        if (!/^[0-9a-f]{64}\.json$/.test(name)) continue
        const candidatePath = path.join(inputRoot, name)
        const bytes = readFileSync(candidatePath)
        const contentHash = sha256Parts([bytes])
        if (name !== `${contentHash}.json`) {
          fail(`Corrupt Graphify semantic cache variant: ${candidatePath}`)
        }
        const parsed = safeJson(candidatePath)
        const richness = semanticRichness(parsed)
        if (richness < 0) {
          fail(`Invalid Graphify semantic cache variant: ${candidatePath}`)
        }
        candidates.push({ bytes, contentHash, richness })
      }
      candidates.sort(
        (left, right) =>
          right.richness - left.richness ||
          left.contentHash.localeCompare(right.contentHash),
      )
      if (candidates.length === 0) continue
      const destination = path.join(mutableDirectory, `${inputKey}.json`)
      mkdirSync(mutableDirectory, { recursive: true })
      writeFileSync(destination, candidates[0].bytes)
      hydrated.push(destination)
    }
  }
  return hydrated
}

function isQueryStampDirectory(snapshotPath, name) {
  if (name !== "cache") return false
  const directory = path.join(snapshotPath, name)
  // Upstream query touches this ignored sidecar next to the resolved graph,
  // even for a read-only query given an explicit immutable graph path.
  if (!lstatSync(directory).isDirectory()) return false
  return readdirSync(directory).every((entry) =>
    entry === "last_query_stamp" && lstatSync(path.join(directory, entry)).isFile(),
  )
}

function snapshotRecord(snapshotPath) {
  const metadata = safeJson(path.join(snapshotPath, "snapshot.json"))
  if (
    !metadata ||
    metadata.schema !== SNAPSHOT_SCHEMA ||
    metadata.artifact_hash !== path.basename(snapshotPath) ||
    requiredSnapshotFiles(metadata).some((name) => !existsSync(path.join(snapshotPath, name)))
  ) {
    return null
  }
  if (metadata.graph_encoding === "gzip") {
    if (
      !Number.isSafeInteger(metadata.graph_bytes) || metadata.graph_bytes <= 0 ||
      typeof metadata.graph_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(metadata.graph_sha256) ||
      existsSync(path.join(snapshotPath, "graph.json")) ||
      !lstatSync(path.join(snapshotPath, PACKED_GRAPH)).isFile()
    ) return null
  } else if (metadata.graph_encoding !== undefined || existsSync(path.join(snapshotPath, PACKED_GRAPH))) {
    return null
  }
  if (
    readdirSync(snapshotPath).some(
      (name) => !SNAPSHOT_FILES.has(name) && !isQueryStampDirectory(snapshotPath, name),
    )
  ) {
    return null
  }
  return { path: snapshotPath, metadata }
}

function requiredSnapshotFiles(metadata) {
  return metadata.graph_encoding === "gzip"
    ? [PACKED_GRAPH, ...REQUIRED_FILES.slice(1)]
    : REQUIRED_FILES
}

export function listSnapshots(root, sourceFingerprint = null) {
  const snapshotsRoot = path.join(graphifyRoot(root), "snapshots", "v1")
  if (!existsSync(snapshotsRoot)) return []

  const sourceNames = sourceFingerprint
    ? [sourceFingerprint]
    : readdirSync(snapshotsRoot).sort()
  const records = []
  for (const sourceName of sourceNames) {
    const sourceRoot = path.join(snapshotsRoot, sourceName)
    if (!existsSync(sourceRoot) || !statSync(sourceRoot).isDirectory()) continue
    for (const artifactName of readdirSync(sourceRoot).sort()) {
      if (!/^[0-9a-f]{64}$/.test(artifactName)) continue
      const record = snapshotRecord(path.join(sourceRoot, artifactName))
      if (record) records.push(record)
    }
  }
  return records
}

function compareSnapshotQuality(left, right) {
  const nodeDelta =
    Number(right.metadata.node_count ?? 0) -
    Number(left.metadata.node_count ?? 0)
  if (nodeDelta !== 0) return nodeDelta
  const linkDelta =
    Number(right.metadata.link_count ?? 0) -
    Number(left.metadata.link_count ?? 0)
  if (linkDelta !== 0) return linkDelta
  return right.metadata.artifact_hash.localeCompare(
    left.metadata.artifact_hash,
  )
}

export function selectSnapshot(root, sourceFingerprint = null) {
  const records = listSnapshots(root, sourceFingerprint)
  records.sort(compareSnapshotQuality)
  return records[0] ?? null
}

export function snapshotRetentionLimit(
  value = process.env.GRAPHIFY_SNAPSHOT_RETENTION,
) {
  if (value === undefined || String(value).trim() === "") {
    return DEFAULT_SNAPSHOT_RETENTION
  }
  const normalized = String(value).trim()
  if (!/^[1-9][0-9]*$/.test(normalized)) {
    fail(
      `GRAPHIFY_SNAPSHOT_RETENTION must be a positive integer, received ${JSON.stringify(value)}`,
    )
  }
  const retention = Number(normalized)
  if (!Number.isSafeInteger(retention)) {
    fail("GRAPHIFY_SNAPSHOT_RETENTION exceeds JavaScript's safe integer range")
  }
  return retention
}

// A valid-looking snapshot may exist only in this worktree. Require its
// portable bytes to match HEAD and refuse staged changes before pruning it.
function snapshotRecoverableFromHead(root, snapshotPath) {
  const relative = path.relative(root, snapshotPath)
  try {
    if (realpathSync(snapshotPath) !== path.join(realpathSync(root), relative)) return false
    runGit(root, ["diff", "--cached", "--quiet", "HEAD", "--", relative])
    const committed = new Map(
      runGit(root, ["ls-tree", "-rz", "--full-tree", "HEAD", "--", relative])
        .split("\0")
        .filter(Boolean)
        .map((entry) => {
          const [header, filename] = entry.split("\t")
          return [filename, header.split(" ")]
        }),
    )

    const portable = readdirSync(snapshotPath)
      .filter((name) => PORTABLE_FILES.includes(name) || name === PACKED_GRAPH || name === "snapshot.json")
      .map((name) => path.join(relative, name))
    // Any committed sidecar must match as well. Untracked derived output and
    // Graphify's known query stamp can be regenerated and do not affect recovery.
    const files = [...new Set([...portable, ...committed.keys()])]
    for (const filename of files) {
      const [mode, kind] = committed.get(filename) ?? []
      if (kind !== "blob" || !["100644", "100755"].includes(mode)) return false
      const file = lstatSync(path.join(root, filename))
      if (!file.isFile() || Boolean(file.mode & 0o111) !== (mode === "100755")) return false
    }
    const hashes = runGit(root, ["hash-object", "--no-filters", "--", ...files]).split("\n")
    return files.every((filename, index) => hashes[index] === committed.get(filename)[2])
  } catch {
    // Missing HEAD, Git errors, missing files or a concurrent change all
    // leave recovery unproven. Keep the snapshot in place.
    return false
  }
}

/**
 * Bound recoverable snapshots while keeping the active source snapshot and
 * any snapshots whose local contents are not safely recoverable from HEAD.
 */
export function pruneSnapshots(
  root,
  activeSnapshot,
  retention = snapshotRetentionLimit(),
) {
  if (!activeSnapshot?.path) fail("Cannot prune without an active snapshot")
  if (!Number.isSafeInteger(retention) || retention < 1) {
    fail("Snapshot retention must be a positive integer")
  }

  const records = listSnapshots(root)
  const activePath = path.resolve(activeSnapshot.path)
  if (!records.some((record) => path.resolve(record.path) === activePath)) {
    fail(`Active snapshot is not a valid snapshot record: ${activePath}`)
  }

  records.sort(compareSnapshotQuality)
  const retained = [activeSnapshot.path]
  const removed = []
  let slots = retention - 1
  for (const record of records) {
    if (path.resolve(record.path) === activePath) continue
    if (!snapshotRecoverableFromHead(root, record.path)) {
      retained.push(record.path)
    } else if (slots > 0) {
      retained.push(record.path)
      slots -= 1
    } else {
      rmSync(record.path, { recursive: true, force: true })
      removed.push(record.path)
      const sourceRoot = path.dirname(record.path)
      if (readdirSync(sourceRoot).length === 0) rmdirSync(sourceRoot)
    }
  }

  return { retention, retained, removed }
}

// Snapshot files are read-only on disk (markSnapshotReadOnly); a working copy
// must be writable again or upstream Graphify cannot overwrite its own output.
function copyWritable(source, destination) {
  cpSync(source, destination)
  chmodSync(destination, (statSync(destination).mode & 0o777) | 0o600)
}

export function copyPortableFiles(from, to) {
  mkdirSync(to, { recursive: true })
  if (existsSync(path.join(from, PACKED_GRAPH))) {
    const packed = snapshotRecord(from)
    if (!packed) fail(`Invalid compressed snapshot: ${from}`)
    verifyPackedArtifact(packed)
    writeFileSync(path.join(to, "graph.json"), readPackedGraph(packed))
  }
  for (const name of PORTABLE_FILES) {
    const source = path.join(from, name)
    if (existsSync(source)) copyWritable(source, path.join(to, name))
  }
  for (const name of [".graphify_analysis.json", ".graphify_labels.json"]) {
    const source = path.join(from, name)
    if (existsSync(source)) copyWritable(source, path.join(to, name))
  }
}

function legacyOutputAvailable(root) {
  const graphPath = path.join(graphifyRoot(root), "graph.json")
  return existsSync(graphPath) && !lstatSync(graphPath).isSymbolicLink()
}

function baselineNodeCount(root, sourceFingerprint) {
  const snapshot =
    selectSnapshot(root, sourceFingerprint) ?? selectSnapshot(root)
  if (snapshot) return Number(snapshot.metadata.node_count ?? 0)
  if (!legacyOutputAvailable(root)) return 0
  const graph = safeJson(path.join(graphifyRoot(root), "graph.json"))
  return Array.isArray(graph?.nodes) ? graph.nodes.length : 0
}

function graphifyVersion() {
  const result = spawnSync("graphify", ["--version"], {
    encoding: "utf8",
    env: { ...process.env, THINGTIME_GRAPHIFY_CAS_CHILD: "1" },
  })
  if (result.status !== 0) return "unknown"
  return (result.stdout || result.stderr || "unknown").trim()
}

export function prepareWorkingOutput(root, sourceFingerprint) {
  const workRoot = path.join(
    graphifyRoot(root),
    ".work",
    "v1",
    sourceFingerprint,
    randomUUID(),
  )
  mkdirSync(workRoot, { recursive: true })

  const exact = selectSnapshot(root, sourceFingerprint)
  const fallback = exact ?? selectSnapshot(root)
  if (fallback) {
    copyPortableFiles(fallback.path, workRoot)
  } else if (legacyOutputAvailable(root)) {
    copyPortableFiles(graphifyRoot(root), workRoot)
  }

  // A failed/partial semantic extraction must never mutate committed state.
  // Hydrate a private work cache, then ingest only after Graphify succeeds.
  ingestSemanticCache(root)
  rmSync(semanticCacheRoot(root), { recursive: true, force: true })
  const workCache = path.join(workRoot, "cache")
  mkdirSync(workCache, { recursive: true })
  hydrateSemanticCache(root, path.join(workCache, "semantic"))

  // AST cache is deterministic and machine-local; sharing it avoids needless
  // parsing without exposing the immutable semantic CAS to upstream writes.
  const sharedAst = path.join(graphifyRoot(root), "cache", "ast")
  mkdirSync(sharedAst, { recursive: true })
  symlinkSync(
    sharedAst,
    path.join(workCache, "ast"),
    "dir",
  )
  return workRoot
}

function graphifyPython() {
  if (process.env.GRAPHIFY_PYTHON) return process.env.GRAPHIFY_PYTHON
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    const executable = path.join(directory, "graphify")
    try {
      accessSync(executable, constants.X_OK)
    } catch {
      continue
    }
    const file = openSync(executable, "r")
    try {
      const header = Buffer.alloc(4096)
      const size = readSync(file, header, 0, header.length, 0)
      const interpreter = /^#!\s*(\/[^\r\n]+)\r?\n/.exec(
        header.toString("utf8", 0, size),
      )?.[1]
      if (interpreter && /(?:^|\/)python[\d.]*$/.test(interpreter)) {
        return interpreter
      }
      break
    } finally {
      closeSync(file)
    }
  }
  // Standard installs use the system interpreter; binary/launcher
  // distributions can point GRAPHIFY_PYTHON to their Python environment.
  return "python3"
}

function extractSemanticScope(root, args) {
  const files = []
  const graphifyArgs = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg !== "--semantic-file") {
      graphifyArgs.push(arg)
      continue
    }
    const source = args[++index]
    if (!source || source.startsWith("-")) fail("--semantic-file requires a path")
    const absolute = path.resolve(root, source)
    const relative = path.relative(root, absolute)
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`)) {
      fail("--semantic-file requires a source inside the repository")
    }
    files.push(relative)
  }
  if (files.length) {
    const [, target] = graphifyArgs
    if (graphifyArgs[0] !== "extract" || !target || path.resolve(root, target) !== root) {
      fail("Use extract . --semantic-file <path> for scoped semantic extraction")
    }
    const incompatible = new Set([
      "--allow-dedup-shrink", "--allow-partial", "--code-only", "--exclude",
      "--force", "--mode", "--no-cluster", "--out", "--token-budget",
    ])
    for (const arg of graphifyArgs) {
      if (incompatible.has(arg.split("=", 1)[0])) {
        fail(`${arg} is incompatible with scoped semantic extraction`)
      }
    }
    if (["1", "true", "yes"].includes(process.env.GRAPHIFY_FORCE?.toLowerCase())) {
      fail("GRAPHIFY_FORCE is incompatible with scoped semantic extraction")
    }
  }
  const flags = new Set(graphifyArgs.map((arg) => arg.split("=", 1)[0]))
  const strict = graphifyArgs[0] === "extract" && !flags.has("--code-only")
  if (strict) {
    for (const flag of ["--allow-partial", "--out", "--output", "--token-budget"]) {
      if (flags.has(flag)) fail(`${flag} is incompatible with verified semantic extraction`)
    }
  }
  return { graphifyArgs, files: strict ? [...new Set(files)] : null }
}

// Checkout and commit hooks start a rebuild in every new worktree, and Graphify
// otherwise spawns one AST worker per core. Several agents creating worktrees
// at once then saturate the machine and make the desktop lag. Cap the workers
// and run at low priority; GRAPHIFY_MAX_WORKERS and GRAPHIFY_PRIORITY=normal
// override either default.
export function graphifyResourceEnv(env, cpus = availableParallelism()) {
  if (env.GRAPHIFY_MAX_WORKERS) return {}
  return { GRAPHIFY_MAX_WORKERS: String(Math.max(1, Math.floor(cpus / 4))) }
}

export function lowPriorityCommand(
  command,
  args,
  env,
  platform = process.platform,
  exists = existsSync,
) {
  if (env.GRAPHIFY_PRIORITY === "normal") return [command, args]
  // Utility QoS lowers CPU and I/O priority so WindowServer and apps win.
  if (platform === "darwin" && exists("/usr/sbin/taskpolicy")) {
    return ["/usr/sbin/taskpolicy", ["-c", "utility", command, ...args]]
  }
  if (platform === "linux" && exists("/usr/bin/nice")) {
    return ["/usr/bin/nice", ["-n", "10", command, ...args]]
  }
  return [command, args]
}

function invokeGraphify(root, outputPath, args, semanticFiles = null) {
  const env = {
    ...process.env,
    GRAPHIFY_OUT: outputPath,
    GRAPHIFY_VIZ_NODE_LIMIT:
      process.env.GRAPHIFY_VIZ_NODE_LIMIT || "1000000",
    THINGTIME_GRAPHIFY_CAS_CHILD: "1",
  }
  let command = "graphify"
  let commandArgs = args
  if (semanticFiles !== null) {
    command = graphifyPython()
    commandArgs = [
      fileURLToPath(new URL("./graphify-semantic.py", import.meta.url)),
      ...args,
    ]
    env.THINGTIME_GRAPHIFY_SEMANTIC_FILES = JSON.stringify(semanticFiles)
    // Graphify otherwise re-execs as its stock module, losing the adapter.
    env.PYTHONHASHSEED ??= "0"
  }
  Object.assign(env, graphifyResourceEnv(env))
  ;[command, commandArgs] = lowPriorityCommand(command, commandArgs, env)
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    env,
    stdio: "inherit",
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    fail(`graphify ${args.join(" ")} exited with ${result.status}`)
  }
}

function validatePortableOutput(outputPath) {
  for (const name of REQUIRED_FILES) {
    const target = path.join(outputPath, name)
    if (!existsSync(target)) fail(`Graphify output is missing ${name}`)
  }
  const graph = safeJson(path.join(outputPath, "graph.json"))
  const manifest = safeJson(path.join(outputPath, "manifest.json"))
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.links)) {
    fail("Graphify graph.json is not a valid node-link graph")
  }
  if (!manifest || Array.isArray(manifest) || typeof manifest !== "object") {
    fail("Graphify manifest.json is not a valid object")
  }
  return graph
}

function artifactHash(outputPath, version, metadata = {}) {
  const parts = [`${SNAPSHOT_SCHEMA}\0`, version, "\0"]
  const packed = metadata.graph_encoding === "gzip"
  if (packed) {
    parts.push("gzip\0", String(metadata.graph_bytes), "\0", metadata.graph_sha256, "\0")
  }
  const portableFiles = packed ? PACKED_PORTABLE_FILES : PORTABLE_FILES
  for (const name of portableFiles) {
    const target = path.join(outputPath, name)
    if (!existsSync(target)) continue
    parts.push(name, "\0", readFileSync(target), "\0")
  }
  return sha256Parts(parts)
}

function verifyPackedArtifact(snapshot) {
  const digest = artifactHash(snapshot.path, snapshot.metadata.graphify_version, snapshot.metadata)
  if (digest !== snapshot.metadata.artifact_hash) fail(`Compressed snapshot integrity check failed: ${snapshot.path}`)
}

function readPackedGraph(snapshot) {
  const { graph_bytes: length, graph_sha256: digest } = snapshot.metadata
  const graph = gunzipSync(readFileSync(path.join(snapshot.path, PACKED_GRAPH)), { maxOutputLength: length })
  if (graph.length !== length || sha256Parts([graph]) !== digest) {
    fail(`Decoded graph integrity check failed: ${snapshot.path}`)
  }
  return graph
}

function hydratePackedGraph(root, snapshot) {
  verifyPackedArtifact(snapshot)
  const target = path.join(snapshot.path, HYDRATED_GRAPH)
  if (existsSync(target) && lstatSync(target).isFile() &&
    statSync(target).size === snapshot.metadata.graph_bytes &&
    sha256Parts([readFileSync(target)]) === snapshot.metadata.graph_sha256) return

  const decoded = readPackedGraph(snapshot)
  // A linked work directory may live on another volume; keep the atomic
  // rename within the snapshot's own volume.
  const temporary = path.join(snapshot.path, `.hydrate-${randomUUID()}`)
  try {
    writeFileSync(temporary, decoded, { mode: 0o400, flag: "wx" })
    renameSync(temporary, target)
  } finally {
    rmSync(temporary, { force: true })
  }
}

function removeCacheLink(outputPath) {
  const cachePath = path.join(outputPath, "cache")
  if (existsSync(cachePath) && lstatSync(cachePath).isSymbolicLink()) {
    rmSync(cachePath)
  }
}

export function finalizeSnapshot(
  root,
  workingOutput,
  {
    sourceFingerprint,
    sourceTree,
    version = graphifyVersion(),
    minimumNodeCount = 0,
    ingestWorkingCache = false,
    maximumPortableGraphBytes = MAX_PORTABLE_GRAPH_BYTES,
  },
) {
  const graph = validatePortableOutput(workingOutput)
  if (
    minimumNodeCount > 0 &&
    graph.nodes.length < Math.floor(minimumNodeCount / 2)
  ) {
    fail(
      `Graphify output collapsed from ${minimumNodeCount} to ${graph.nodes.length} nodes; rerun an intentional large deletion with --force`,
    )
  }
  if (ingestWorkingCache) {
    ingestSemanticCache(root, path.join(workingOutput, "cache", "semantic"))
  }
  removeCacheLink(workingOutput)
  const graphPath = path.join(workingOutput, "graph.json")
  let encoding = {}
  if (statSync(graphPath).size > maximumPortableGraphBytes) {
    const original = readFileSync(graphPath)
    const packed = gzipSync(original)
    if (packed.length > maximumPortableGraphBytes) fail("Compressed Graphify graph exceeds the Git file size limit")
    writeFileSync(path.join(workingOutput, PACKED_GRAPH), packed)
    encoding = { graph_encoding: "gzip", graph_bytes: original.length, graph_sha256: sha256Parts([original]) }
  }
  const portableFiles = encoding.graph_encoding === "gzip" ? PACKED_PORTABLE_FILES : PORTABLE_FILES
  const digest = artifactHash(workingOutput, version, encoding)
  const sourceRoot = snapshotSourceRoot(root, sourceFingerprint)
  const destination = path.join(sourceRoot, digest)
  const staging = path.join(sourceRoot, `.staging-${randomUUID()}`)
  const metadata = {
    schema: SNAPSHOT_SCHEMA,
    source_fingerprint: sourceFingerprint,
    source_tree: sourceTree,
    artifact_hash: digest,
    graphify_version: version,
    node_count: graph.nodes.length,
    link_count: graph.links.length,
    ...encoding,
  }

  mkdirSync(staging, { recursive: true })
  for (const name of [...portableFiles, ...LOCAL_DERIVED_FILES]) {
    const source = path.join(workingOutput, name)
    if (existsSync(source)) cpSync(source, path.join(staging, name))
  }
  writeFileSync(
    path.join(staging, "snapshot.json"),
    `${JSON.stringify(metadata, null, 2)}\n`,
  )

  try {
    if (existsSync(destination)) {
      const existing = snapshotRecord(destination)
      if (!existing) fail(`Existing snapshot is invalid: ${destination}`)
      const existingDigest = artifactHash(
        destination,
        existing.metadata.graphify_version,
        existing.metadata,
      )
      if (
        existingDigest !== digest ||
        existing.metadata.source_fingerprint !== sourceFingerprint ||
        existing.metadata.source_tree !== sourceTree
      ) {
        fail(`Content-addressed snapshot invariant failed: ${destination}`)
      }
    } else {
      renameSync(staging, destination)
      markSnapshotReadOnly(destination)
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
    rmSync(workingOutput, { recursive: true, force: true })
  }
  return snapshotRecord(destination)
}

function isTracked(root, relativePath) {
  try {
    runGit(root, ["ls-files", "--error-unmatch", "--", relativePath])
    return true
  } catch {
    return false
  }
}

function isIgnored(root, relativePath) {
  try {
    runGit(root, ["check-ignore", "-q", "--", relativePath])
    return true
  } catch {
    return false
  }
}

/**
 * Snapshot files are immutable content: mark them read-only so an older
 * upstream `graphify` hook that writes through a root alias symlink fails
 * loudly (EACCES) instead of silently editing committed bytes. Git only tracks
 * the executable bit, so this never shows up as a diff; directories stay
 * writable so pruning can still remove a superseded snapshot.
 */
export function markSnapshotReadOnly(snapshotPath) {
  for (const name of SNAPSHOT_FILES) {
    const file = path.join(snapshotPath, name)
    if (!existsSync(file)) continue
    const mode = statSync(file).mode & 0o777
    if (mode & 0o222) chmodSync(file, mode & ~0o222)
  }
}

/** Materialize compatibility aliases without putting mutable pointers in Git. */
export function activateSnapshot(root, snapshot) {
  const outputRoot = graphifyRoot(root)
  mkdirSync(outputRoot, { recursive: true })
  const packed = snapshot.metadata.graph_encoding === "gzip"
  if (packed) hydratePackedGraph(root, snapshot)
  markSnapshotReadOnly(snapshot.path)
  const names = [...PORTABLE_FILES, "graph.html"]
  for (const name of names) {
    const source = path.join(snapshot.path, packed && name === "graph.json" ? HYDRATED_GRAPH : name)
    if (!existsSync(source)) continue
    const alias = path.join(outputRoot, name)
    const relativeAlias = path.relative(root, alias)
    let stat = null
    try {
      stat = lstatSync(alias)
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
    if (stat) {
      if (stat.isSymbolicLink()) {
        const current = readlinkSync(alias)
        const desired = path.relative(outputRoot, source)
        if (current === desired) continue
        rmSync(alias)
      } else if (isTracked(root, relativeAlias)) {
        // Migration mode: never replace a still-tracked portable output.
        continue
      } else if (isIgnored(root, relativeAlias)) {
        // Older upstream hooks can materialize an ignored regular file at a
        // fixed compatibility path. It is generated, recoverable, and safe to
        // replace; unrelated untracked files still fail closed below.
        rmSync(alias)
      } else {
        fail(`Refusing to replace non-symlink Graphify alias: ${alias}`)
      }
    }
    symlinkSync(path.relative(outputRoot, source), alias)
  }
  return packed ? outputRoot : snapshot.path
}

function runMutation(root, args) {
  const { graphifyArgs, files } = extractSemanticScope(root, args)
  const retention = snapshotRetentionLimit()
  return withRepositoryLock(root, () => {
    const fingerprint = computeSourceFingerprint(root)
    const minimumNodeCount = args.includes("--force")
      ? 0
      : baselineNodeCount(root, fingerprint.sourceFingerprint)
    const workingOutput = prepareWorkingOutput(
      root,
      fingerprint.sourceFingerprint,
    )
    try {
      invokeGraphify(root, workingOutput, graphifyArgs, files)
      if (args[0] === "extract") {
        // This derived step must not fan out into more backend requests.
        // Existing labels are reused; operators can name new communities
        // separately through the explicit label command.
        invokeGraphify(root, workingOutput, ["cluster-only", root, "--no-label"])
      }
      invokeGraphify(root, workingOutput, ["export", "html"])
      if (
        files !== null &&
        computeSourceFingerprint(root).sourceFingerprint !== fingerprint.sourceFingerprint
      ) {
        fail("Thingtime sources changed during semantic extraction; retry with a stable source tree")
      }
      const snapshot = finalizeSnapshot(root, workingOutput, {
        ...fingerprint,
        minimumNodeCount,
        ingestWorkingCache: true,
      })
      activateSnapshot(root, snapshot)
      pruneSnapshots(root, snapshot, retention)
      process.stdout.write(`${snapshot.path}\n`)
      return snapshot
    } catch (error) {
      rmSync(workingOutput, { recursive: true, force: true })
      throw error
    }
  })
}

function ensureSnapshot(root, consume = (snapshot) => snapshot) {
  const retention = snapshotRetentionLimit()
  return withRepositoryLock(root, () => {
    const current = computeSourceFingerprint(root)
    const existing = selectSnapshot(root, current.sourceFingerprint)
    if (existing) {
      const outputPath = activateSnapshot(root, existing)
      pruneSnapshots(root, existing, retention)
      return consume(existing, outputPath)
    }

    const workingOutput = prepareWorkingOutput(
      root,
      current.sourceFingerprint,
    )
    const minimumNodeCount = baselineNodeCount(
      root,
      current.sourceFingerprint,
    )
    try {
      invokeGraphify(root, workingOutput, ["update", root])
      invokeGraphify(root, workingOutput, ["export", "html"])
      ingestSemanticCache(
        root,
        path.join(workingOutput, "cache", "semantic"),
      )
      const snapshot = finalizeSnapshot(root, workingOutput, {
        ...current,
        minimumNodeCount,
      })
      const outputPath = activateSnapshot(root, snapshot)
      pruneSnapshots(root, snapshot, retention)
      return consume(snapshot, outputPath)
    } catch (error) {
      rmSync(workingOutput, { recursive: true, force: true })
      throw error
    }
  })
}

function pruneSnapshotStore(root) {
  const retention = snapshotRetentionLimit()
  return withRepositoryLock(root, () => {
    const current = computeSourceFingerprint(root)
    const snapshot =
      selectSnapshot(root, current.sourceFingerprint) ?? selectSnapshot(root)
    if (!snapshot) fail("No valid Graphify snapshot is available to retain")
    activateSnapshot(root, snapshot)
    const result = pruneSnapshots(root, snapshot, retention)
    return { snapshot, ...result }
  })
}

function runRouted(root, args) {
  if (args.length === 0) {
    invokeGraphify(root, graphifyRoot(root), ["--help"])
    return
  }
  if (args.includes("--no-cluster") && args[0] === "extract") {
    fail("Thingtime refuses graphify extract --no-cluster because it can shrink the graph")
  }
  if (MUTATING_COMMANDS.has(args[0])) {
    runMutation(root, args)
    return
  }
  if (args[0] === "ensure") {
    const snapshot = ensureSnapshot(root)
    process.stdout.write(`${snapshot.path}\n`)
    return
  }
  if (args[0] === "fingerprint") {
    process.stdout.write(`${JSON.stringify(computeSourceFingerprint(root))}\n`)
    return
  }
  if (args[0] === "prune") {
    const result = pruneSnapshotStore(root)
    process.stdout.write(
      `${JSON.stringify({
        active: path.relative(root, result.snapshot.path),
        retention: result.retention,
        retained: result.retained.length,
        removed: result.removed.length,
      })}\n`,
    )
    return
  }
  if (args[0] === "snapshot") {
    const fingerprint = computeSourceFingerprint(root)
    const snapshot = selectSnapshot(root, fingerprint.sourceFingerprint)
    if (!snapshot) process.exitCode = 1
    else process.stdout.write(`${snapshot.path}\n`)
    return
  }
  if (args[0] === "cache-migrate") {
    const result = withRepositoryLock(root, () => {
      const stored = ingestSemanticCache(root)
      const legacyEntries = semanticCacheEntries(semanticCacheRoot(root)).length
      rmSync(semanticCacheRoot(root), { recursive: true, force: true })
      return { stored: stored.length, removed: legacyEntries }
    })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    return
  }

  // Hook management configures Graphify itself and must not be redirected.
  if (args[0] === "hook" || args[0] === "install") {
    invokeGraphify(root, graphifyRoot(root), args)
    return
  }

  // Keep the selected snapshot and its aliases pinned until the reader exits.
  ensureSnapshot(root, (_snapshot, outputPath) => invokeGraphify(root, outputPath, args))
}

export function main(argv = process.argv.slice(2)) {
  const root = resolveRepoRoot()
  const separator = argv.indexOf("--")
  const args = separator >= 0 ? argv.slice(separator + 1) : argv
  if (args[0] === "run") args.shift()
  if (INTERNAL_COMMANDS.has(args[0])) {
    runRouted(root, args)
    return
  }
  runRouted(root, args)
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : ""
if (import.meta.url === entry) {
  try {
    main()
  } catch (error) {
    process.stderr.write(`graphify-cas: ${error.message}\n`)
    process.exitCode = 1
  }
}
