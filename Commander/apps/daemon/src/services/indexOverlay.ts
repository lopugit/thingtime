import path from 'node:path';
import { setImmediate as yieldToLoop } from 'node:timers/promises';
import { fuzzyTextScore } from '@commander/protocol';
import type { IndexConfiguration, IndexRecord } from '@commander/filesystem-indexer';

export interface PathObservation {
  path: string;
  record?: IndexRecord;
  descend?: boolean;
}
export interface PersistentPathState {
  path: string;
  records: IndexRecord[];
  hasDescendants: boolean;
}
type Observe = (
  configuration: IndexConfiguration,
  paths: string[],
) => Promise<{ observations: PathObservation[] }>;
type ListChildren = (
  configuration: IndexConfiguration,
  directory: string,
  after: string | undefined,
  limit: number,
) => Promise<{ paths: string[]; nextAfter?: string | null }>;
type Readback = (paths: string[]) => Promise<{ entries: PersistentPathState[] }>;
interface Entry {
  record?: IndexRecord;
  epoch: number;
}
const BATCH_SIZE = 128; // Work page only; no searchable-item ceiling.
// A changed folder can hold any number of files. The overlay looks at this many
// inside it; the save that follows within seconds makes the rest searchable.
const DESCENDANT_LIMIT = 4_096;
const canonicalPath = (candidate: string) =>
  candidate.startsWith('/System/Volumes/Data/') ? candidate.slice('/System/Volumes/Data'.length) : candidate;
const within = (candidate: string, root: string) =>
  candidate === root || candidate.startsWith(root.endsWith(path.sep) ? root : `${root}${path.sep}`);
const depth = (candidate: string) => candidate.split(path.sep).length;
function* strictAncestors(candidate: string): Generator<string> {
  for (
    let child = candidate, ancestor = path.dirname(child);
    ancestor !== child;
    ancestor = path.dirname(child)
  ) {
    yield ancestor;
    child = ancestor;
  }
}

/** Live eligible metadata while the canonical writer finishes its snapshot. */
export class IndexOverlay {
  readonly #observe: (
    configuration: IndexConfiguration,
    paths: string[],
  ) => Promise<{ observations: PathObservation[] }>;
  readonly #readback: (paths: string[]) => Promise<{ entries: PersistentPathState[] }>;
  readonly #changed: () => void;
  readonly #listChildren: ListChildren;
  readonly #excludedDirectories: string[];
  #activeDirectories = new Map<string, number>();
  #subtreeEpoch = new Map<string, number>();
  #configuration: IndexConfiguration | undefined;
  #rescanDirectories = new Set<string>();
  #entries = new Map<string, Entry>();
  // Strict ancestor -> number of overlay entries beneath it. It shrinks with
  // #entries, so a retained tombstone can tell whether it still hides anything.
  #descendantCounts = new Map<string, number>();
  #applications = new Map<string, IndexRecord>();
  #generation = 0;
  #epoch = 0;
  #jobs = 0;

  constructor(
    observe: Observe,
    readback: Readback,
    changed: () => void,
    listChildren: ListChildren,
    options: { excludedDirectories?: string[] } = {},
  ) {
    this.#listChildren = listChildren;
    this.#excludedDirectories = (options.excludedDirectories ?? []).map(canonicalPath);
    this.#observe = observe;
    this.#readback = readback;
    this.#changed = changed;
  }

  get pending(): boolean {
    return this.#jobs > 0 || this.#entries.size > 0;
  }

  /** Transient bookkeeping sizes, for leak regression checks and diagnostics. */
  get footprint(): { entries: number; applications: number; ancestors: number; subtreeEpochs: number } {
    return {
      entries: this.#entries.size,
      applications: this.#applications.size,
      ancestors: this.#descendantCounts.size,
      subtreeEpochs: this.#subtreeEpoch.size,
    };
  }

  clear(): void {
    this.#generation++;
    this.#entries.clear();
    this.#descendantCounts.clear();
    this.#applications.clear();
    this.#subtreeEpoch.clear();
    this.#activeDirectories.clear();
    this.#rescanDirectories.clear();
    this.#changed();
  }

  /**
   * Observes `paths` and, unless `descend` is false, walks every eligible
   * directory among them. Exact-only observation is bounded by the path count,
   * so callers can run it for an urgent change (a new application bundle)
   * without waiting behind or adding to the descendant walks already running.
   */
  apply(
    configuration: IndexConfiguration,
    paths: string[],
    options: { descend?: boolean } = {},
  ): Promise<void> {
    const generation = this.#generation;
    this.#configuration = configuration;
    this.#jobs++;
    // Each new exact-path batch starts immediately. A long descendant walk
    // yields in bounded pages and never owns the queue ahead of later events.
    return this.#scan(configuration, paths, generation, options.descend ?? true).finally(() => {
      this.#jobs--;
      // Subtree epochs only order scans that overlap in time. Every later scan
      // gets a larger epoch, so with none in flight they can never match again.
      // Keeping them grew one Map entry per changed ancestor for the life of
      // the service, which ran a week-long daemon out of heap.
      if (!this.#jobs) this.#subtreeEpoch.clear();
    });
  }

  #setEntry(itemPath: string, entry: Entry): void {
    if (!this.#entries.has(itemPath))
      for (const ancestor of strictAncestors(itemPath))
        this.#descendantCounts.set(ancestor, (this.#descendantCounts.get(ancestor) ?? 0) + 1);
    this.#entries.set(itemPath, entry);
  }

  #deleteEntry(itemPath: string): void {
    if (!this.#entries.delete(itemPath)) return;
    for (const ancestor of strictAncestors(itemPath)) {
      const remaining = (this.#descendantCounts.get(ancestor) ?? 1) - 1;
      if (remaining > 0) this.#descendantCounts.set(ancestor, remaining);
      else this.#descendantCounts.delete(ancestor);
    }
  }

  masks(candidate: string): boolean {
    let ancestor = candidate;
    while (true) {
      const entry = this.#entries.get(ancestor);
      if ((ancestor === candidate && entry) || (entry && !entry.record)) return true;
      const next = path.dirname(ancestor);
      if (next === ancestor) return false;
      ancestor = next;
    }
  }

  #deleted(candidate: string): boolean {
    const liveEpoch = this.#entries.get(candidate)?.epoch ?? 0;
    let ancestor = candidate;
    while (true) {
      const entry = this.#entries.get(ancestor);
      if (entry && !entry.record && entry.epoch >= liveEpoch) return true;
      const next = path.dirname(ancestor);
      if (next === ancestor) return false;
      ancestor = next;
    }
  }

  resolve(candidate: string): IndexRecord | null | undefined {
    const entry = this.#entries.get(candidate);
    if (entry) return entry.record ?? null;
    if (this.masks(candidate)) return null;
    return undefined;
  }

  applications(): IndexRecord[] {
    return [...this.#applications.values()].filter((record) => !this.#deleted(record.path));
  }

  #markEpoch(candidate: string, epoch: number): void {
    let ancestor = candidate;
    while (true) {
      this.#subtreeEpoch.set(ancestor, Math.max(epoch, this.#subtreeEpoch.get(ancestor) ?? 0));
      const next = path.dirname(ancestor);
      if (next === ancestor) return;
      ancestor = next;
    }
  }

  #superseded(candidate: string, epoch: number): boolean {
    let ancestor = candidate;
    while (true) {
      const entry = this.#entries.get(ancestor);
      if (entry && entry.epoch > epoch && (ancestor === candidate || !entry.record)) return true;
      const next = path.dirname(ancestor);
      if (next === ancestor) return false;
      ancestor = next;
    }
  }

  async query(query: string, limit: number): Promise<IndexRecord[]> {
    const generation = this.#generation;
    const found: IndexRecord[] = [];
    let visited = 0;
    for (const entry of this.#entries.values()) {
      const record = entry.record;
      if (record && record.kind !== 'application' && !this.#deleted(record.path)) {
        const score = Math.max(
          fuzzyTextScore(query, record.name),
          record.path.toLowerCase().includes(query.toLowerCase()) ? 1 : 0,
        );
        if (score > 0) found.push({ ...record, score });
      }
      if (++visited % BATCH_SIZE === 0) {
        found.sort((left, right) => right.score - left.score || left.path.localeCompare(right.path));
        found.splice(limit);
        await yieldToLoop();
        if (generation !== this.#generation) return [];
      }
    }
    return found
      .sort((left, right) => right.score - left.score || left.path.localeCompare(right.path))
      .slice(0, limit);
  }

  async #scan(
    configuration: IndexConfiguration,
    paths: string[],
    generation: number,
    descend: boolean,
  ): Promise<void> {
    if (generation !== this.#generation) return;
    const epoch = ++this.#epoch;
    const directories: string[] = [];
    let descendants = 0;
    const completeTrees: string[] = [];
    const unavailableTrees: string[] = [];

    const observe = async (batch: string[], roots = false) => {
      if (generation !== this.#generation) return;
      const eligibleBatch = batch
        .map(canonicalPath)
        .filter(
          (candidate) =>
            candidate !== '/System/Volumes/Data' &&
            !this.#excludedDirectories.some((root) => within(candidate, root)),
        );
      if (!eligibleBatch.length) return;
      const response = await this.#observe(configuration, eligibleBatch);
      if (generation !== this.#generation) return;
      // A broad parent event must not retain the unchanged multi-million-row
      // inventory in RAM. Already-committed metadata needs no transient copy.
      const existing = await this.#readback(response.observations.map((observation) => observation.path));
      if (generation !== this.#generation) return;
      const committed = new Map(existing.entries.map((entry) => [entry.path, entry]));
      for (const observation of response.observations) {
        if (
          this.#superseded(observation.path, epoch) ||
          (!observation.record &&
            !observation.descend &&
            (this.#subtreeEpoch.get(observation.path) ?? 0) > epoch)
        )
          continue;
        if (!observation.record && observation.descend) {
          // An eligible existing app-only container is not a tombstone. A
          // recreated parent must stop hiding its freshly observed children.
          this.#deleteEntry(observation.path);
          this.#markEpoch(observation.path, epoch);
        }
        const alreadyCommitted =
          observation.record &&
          observation.record.kind !== 'application' &&
          !this.#entries.has(observation.path) &&
          committed.get(observation.path)?.records.some((record) => sameRecord(record, observation.record!));
        if (!alreadyCommitted && (observation.record || !observation.descend)) {
          this.#markEpoch(observation.path, epoch);
          this.#setEntry(observation.path, {
            ...(observation.record ? { record: observation.record } : {}),
            epoch,
          });
          if (observation.record?.kind === 'application')
            this.#applications.set(observation.path, observation.record);
          else this.#applications.delete(observation.path);
          if (!observation.record && !observation.descend) {
            // One removed parent supersedes every older live child beneath it.
            // Keep its prefix tombstone until persistent readback is empty.
            // Most deletions hide nothing here, so only walk the overlay while
            // it still holds something beneath this path.
            let checked = 0;
            for (const child of this.#entries.keys()) {
              if (generation !== this.#generation) return;
              if (!this.#descendantCounts.has(observation.path)) break;
              if (
                child !== observation.path &&
                (this.#entries.get(child)?.epoch ?? 0) <= epoch &&
                within(child, observation.path)
              ) {
                this.#deleteEntry(child);
                this.#applications.delete(child);
              }
              if (++checked % BATCH_SIZE === 0) {
                await yieldToLoop();
                if (generation !== this.#generation) return;
              }
            }
          }
        }
        // An exact-only pass never enumerates a container, so it must not
        // infer that unseen children were deleted.
        if (observation.descend && descend) {
          directories.push(observation.path);
          if (roots) completeTrees.push(observation.path);
        }
      }
      this.#changed();
      await yieldToLoop();
    };
    for (let offset = 0; offset < paths.length; offset += BATCH_SIZE)
      await observe(paths.slice(offset, offset + BATCH_SIZE), true);
    // One directory handle at a time; Rust's metadata eligibility decides which
    // containers may be entered, including opaque/dataless/symlink boundaries.
    for (let offset = 0; offset < directories.length && generation === this.#generation; offset++) {
      const directory = directories[offset]!;
      directories[offset] = '';
      if (this.#activeDirectories.has(directory)) {
        this.#rescanDirectories.add(directory);
        unavailableTrees.push(directory); // no enumeration in this job, so no absence inference
        continue;
      }
      if (descendants >= DESCENDANT_LIMIT) {
        unavailableTrees.push(directory);
        continue;
      }
      this.#activeDirectories.set(directory, epoch);
      try {
        let after: string | undefined;
        do {
          const page = await this.#listChildren(configuration, directory, after, BATCH_SIZE);
          if (page.paths.length > BATCH_SIZE || (page.nextAfter && page.nextAfter === after))
            throw new Error('Invalid Rust directory page');
          await observe(page.paths);
          descendants += page.paths.length;
          after = page.nextAfter ?? undefined;
        } while (after && descendants < DESCENDANT_LIMIT && generation === this.#generation);
        if (after) unavailableTrees.push(directory);
      } catch {
        // Failure to enumerate is unavailable, never proof of child deletion.
        unavailableTrees.push(directory);
      }
      if (this.#activeDirectories.get(directory) === epoch) this.#activeDirectories.delete(directory);
      if (
        generation === this.#generation &&
        this.#rescanDirectories.delete(directory) &&
        generation === this.#generation &&
        !unavailableTrees.includes(directory)
      )
        directories.push(directory);
    }
    if (generation !== this.#generation) return;
    // Only trees with overlay entries beneath them can hide a deleted child.
    const occupiedTrees = completeTrees.filter((root) => this.#descendantCounts.has(root));
    let visited = 0;
    for (const [itemPath, entry] of occupiedTrees.length ? this.#entries : []) {
      if (generation !== this.#generation) return;
      if (
        entry.epoch < epoch &&
        occupiedTrees.some((root) => within(itemPath, root)) &&
        !unavailableTrees.some((root) => within(itemPath, root))
      ) {
        this.#setEntry(itemPath, { epoch });
        this.#applications.delete(itemPath);
      }
      if (++visited % BATCH_SIZE === 0) {
        await yieldToLoop();
        if (generation !== this.#generation) return;
      }
    }
    this.#changed();
  }

  /**
   * Called when the canonical writer and observation queue are idle. Each entry
   * whose committed readback already matches the current filesystem is retired
   * on its own, so one path that keeps changing (a log, a cache, a build output)
   * no longer pins every other observation in memory. Returns true once the
   * overlay is empty.
   */
  async retireAfterReadback(): Promise<boolean> {
    if (this.#jobs || !this.pending) return false;
    const generation = this.#generation;
    const entries = [...this.#entries];
    // Verified entries a batch could not retire on its own (for example a
    // tombstone whose children come in a later batch) wait for the final pass.
    const deferred = new Map<string, Entry>();
    let retired = 0;
    try {
      for (let offset = 0; offset < entries.length; offset += BATCH_SIZE) {
        const batch = entries.slice(offset, offset + BATCH_SIZE);
        const paths = batch.map(([itemPath]) => itemPath);
        const current = this.#configuration
          ? await this.#observe(this.#configuration, paths)
          : { observations: [] };
        const response = await this.#readback(paths);
        // A scan that is still running may apply an observation older than
        // this readback, so nothing is retired while one is in flight.
        if (generation !== this.#generation || this.#jobs) return false;
        const persisted = new Map(response.entries.map((entry) => [entry.path, entry]));
        const observed = new Map(current.observations.map((observation) => [observation.path, observation]));
        const verified = new Map<string, Entry>();
        for (const [itemPath, expected] of batch) {
          if (committedMatches(persisted.get(itemPath), observed.get(itemPath)))
            verified.set(itemPath, expected);
        }
        // Retire as each batch verifies, so steady filesystem activity that
        // interrupts a long pass still lets the overlay shrink.
        retired += this.#retireVerified(verified);
        for (const [itemPath, expected] of verified) deferred.set(itemPath, expected);
        await yieldToLoop();
      }
      if (generation !== this.#generation || this.#jobs) return false;
      retired += this.#retireVerified(deferred);
      if (!this.#entries.size) {
        this.#applications.clear();
        this.#descendantCounts.clear();
        this.#subtreeEpoch.clear();
      }
      return !this.#entries.size;
    } finally {
      if (retired && generation === this.#generation) this.#changed();
    }
  }

  /**
   * Retires verified entries that are unchanged since verification, deepest
   * first. A verified tombstone whose whole overlay subtree is verified retires
   * together with that subtree, exactly as the whole overlay used to. Outside
   * such a subtree, a visible live record stays while an older ancestor
   * tombstone remains (the tombstone would mask its committed copy), and a
   * tombstone stays while anything beneath it remains (removing it could
   * reveal an older hidden child).
   */
  #retireVerified(verified: Map<string, Entry>): number {
    for (const [itemPath, expected] of verified)
      if (this.#entries.get(itemPath) !== expected) verified.delete(itemPath);
    if (!verified.size) return 0;
    const verifiedBeneath = new Map<string, number>();
    for (const itemPath of verified.keys())
      for (const ancestor of strictAncestors(itemPath))
        verifiedBeneath.set(ancestor, (verifiedBeneath.get(ancestor) ?? 0) + 1);
    const ordered = [...verified.keys()].sort((left, right) => depth(left) - depth(right));
    const closing = new Set<string>();
    for (const itemPath of ordered) {
      if (verified.get(itemPath)!.record) continue;
      if ((verifiedBeneath.get(itemPath) ?? 0) !== (this.#descendantCounts.get(itemPath) ?? 0)) continue;
      if (this.#hasRetainedTombstoneAncestor(itemPath, closing)) continue;
      closing.add(itemPath);
    }
    let retired = 0;
    for (const itemPath of ordered.reverse()) {
      const expected = verified.get(itemPath)!;
      const closed =
        closing.has(itemPath) || [...strictAncestors(itemPath)].some((ancestor) => closing.has(ancestor));
      if (!closed) {
        const blocked = expected.record
          ? this.#visibleOverTombstone(itemPath, expected.epoch)
          : (this.#descendantCounts.get(itemPath) ?? 0) > 0;
        if (blocked) continue;
      }
      this.#deleteEntry(itemPath);
      this.#applications.delete(itemPath);
      verified.delete(itemPath);
      retired++;
    }
    return retired;
  }

  #hasRetainedTombstoneAncestor(itemPath: string, closing: ReadonlySet<string>): boolean {
    for (const ancestor of strictAncestors(itemPath)) {
      const entry = this.#entries.get(ancestor);
      if (entry && !entry.record && !closing.has(ancestor)) return true;
    }
    return false;
  }

  #visibleOverTombstone(itemPath: string, epoch: number): boolean {
    for (const ancestor of strictAncestors(itemPath)) {
      const entry = this.#entries.get(ancestor);
      if (entry && !entry.record && entry.epoch < epoch) return true;
    }
    return false;
  }
}

function committedMatches(
  actual: PersistentPathState | undefined,
  current: PathObservation | undefined,
): boolean {
  if (!actual) return false;
  const currentRecord = current?.record;
  if (!currentRecord) {
    const container = current?.descend === true;
    return !actual.records.length && (container || !actual.hasDescendants);
  }
  return actual.records.some((record) => sameRecord(record, currentRecord));
}

function sameRecord(left: IndexRecord, right: IndexRecord): boolean {
  return (
    left.path === right.path &&
    left.kind === right.kind &&
    left.name === right.name &&
    left.modifiedAtMs === right.modifiedAtMs &&
    left.size === right.size
  );
}
