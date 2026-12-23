import { Worker, type WorkerOptions } from 'node:worker_threads';
import type { IgnoreRule } from '@commander/filesystem-indexer';

export interface FileChangeBatch {
  paths: string[];
  /**
   * Application bundle roots changed in this batch. Tracked apart from
   * `paths`, so an install is never folded into a broad parent or discarded
   * behind a pending full reconciliation.
   */
  applicationPaths: string[];
  /** More application bundles changed than were kept: sweep application folders. */
  applicationsLost: boolean;
  inventoryPaths: string[];
  inventoryLostEvents: boolean;
  fullReconciliation: boolean;
  /**
   * A volume was mounted or unmounted. Never a reason for a full rescan by
   * itself: the daemon compares mounted volumes and indexes only those that
   * appeared or disappeared.
   */
  volumesChanged: boolean;
  /**
   * Change journal position covering every event recorded into this batch or
   * earlier. Null without a journal (`fs.watch` delivery).
   */
  eventId: number | null;
  /** The journal finished replaying what changed before this stream began. */
  historyDone: boolean;
}

export interface FileChangeJournalOptions {
  /** `commander-indexer`, whose `watch` command streams the macOS change journal. */
  binaryPath: string;
  /** Replay from this event ID; null streams from now. */
  since: number | null;
  /** Paths whose journal identity (device, UUID) is reported at start. */
  volumes: string[];
  /** At most eight paths whose events are never reported. */
  exclude: string[];
  /**
   * Index source roots and ignore rules. The journal process drops changes
   * every source would ignore, and names only the folders they happened in.
   */
  sources?: string[];
  ignores?: IgnoreRule[];
  /**
   * Waits before resuming a stopped journal (each resume replays the gap from
   * the last delivered event); once exhausted, `fs.watch` takes over.
   */
  retryDelaysMs?: number[];
}

export interface JournalVolume {
  path: string;
  device: number;
  uuid: string | null;
}

export interface FileChangeJournalStart {
  /** Journal position when the stream began. */
  currentEventId: number | null;
  replaying: boolean;
  volumes: JournalVolume[];
}

export interface FileChangeOptions {
  roots: string[];
  filesystemRoots: string[];
  databaseDirectory: string;
  filesystemEnabled: boolean;
  inventoryEnabled?: boolean;
  recursive: boolean;
  /** How long a burst of changes settles before the daemon is told. */
  delayMs?: number;
  /** Use the change journal instead of `fs.watch`, falling back to it on failure. */
  journal?: FileChangeJournalOptions;
}

// Recursive FSEvents delivery can contain a very large native callback batch.
// Keep both delivery and coalescing off the daemon's HTTP/search event loop.
// This is static trusted worker code, not persisted or user-supplied code.
export const FILE_CHANGE_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { watch } = require('node:fs');
const { spawn } = require('node:child_process');
const { homedir } = require('node:os');
const path = require('node:path');
const pending = new Set();
const applicationPending = new Set();
const inventoryPending = new Set();
const watchers = [];
const watchedRoots = [];
let quietTimer;
let deadlineTimer;
let applicationTimer;
let notified = false;
let fullReconciliation = false;
let volumesChanged = false;
let applicationsLost = false;
let inventoryLostEvents = Boolean(workerData.inventoryEnabled);
let historyDone = false;
let lastEventId = 0;
let firstChangeAt = 0;
// A burst settles for QUIET_MS; continuous activity still reports by the deadline.
const QUIET_MS = Math.max(0, Number.isSafeInteger(workerData.delayMs) ? workerData.delayMs : 750);
const DEADLINE_MS = Math.min(40000, Math.max(3000, QUIET_MS * 4));
// A new or removed application bundle is what a user searches for next, often
// within a second of dropping it into /Applications. Notify after a brief
// settle instead of waiting for the copy's event stream to go quiet.
const APPLICATION_NOTIFY_MS = 150;
const APPLICATION_PENDING_LIMIT = 256;
// Changed paths kept before a burst is widened to the folder it happened in.
const PENDING_LIMIT = 20000;
// FSEvents groups later changes for this long; the first is still immediate.
const JOURNAL_LATENCY_MS = 100;
const within = (candidate, root) => candidate === root || candidate.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
const canonical = value => {
  const resolved = path.resolve(value);
  return resolved.startsWith('/System/Volumes/Data/') ? resolved.slice('/System/Volumes/Data'.length) : resolved;
};
const databaseDirectory = canonical(workerData.databaseDirectory);
const inFilesystemRoots = candidate => workerData.filesystemRoots.some(
  entry => within(candidate, entry) || within(entry, candidate),
);
function clearTimers() {
  if (quietTimer) clearTimeout(quietTimer);
  if (deadlineTimer) clearTimeout(deadlineTimer);
  if (applicationTimer) clearTimeout(applicationTimer);
  quietTimer = deadlineTimer = applicationTimer = undefined;
}
function notify() {
  clearTimers();
  if (
    !notified &&
    (pending.size || applicationPending.size || applicationsLost || inventoryPending.size ||
      fullReconciliation || inventoryLostEvents || volumesChanged || historyDone)
  ) {
    notified = true;
    parentPort.postMessage({ type: 'changed' });
  }
}
function foldBurst(paths) {
  // Bound metadata, not user data: widen a dense changed subtree instead of
  // dropping any event or repeatedly sorting the entire set per notification.
  const counts = new Map();
  for (const entry of paths) {
    let parent = path.dirname(entry);
    while (true) {
      counts.set(parent, (counts.get(parent) || 0) + 1);
      const next = path.dirname(parent);
      if (next === parent) break;
      parent = next;
    }
  }
  const threshold = Math.ceil(paths.size / 4);
  let selected = path.parse(paths.values().next().value).root;
  for (const [parent, count] of counts) {
    if (count >= threshold && parent.length > selected.length) selected = parent;
  }
  // Widening to a whole disk or home folder would walk everything in it as one
  // urgent save. The full scan does that in the background, in saved steps.
  if (paths === pending && (watchedRoots.includes(selected) || path.dirname(selected) === '/Volumes' ||
      within(homedir(), selected))) {
    paths.clear();
    lose();
    return;
  }
  for (const entry of paths) if (within(entry, selected)) paths.delete(entry);
  paths.add(selected);
}
function recordChange(event, filename, root) {
  let changed = canonical(filename ? path.resolve(root, filename.toString()) : root);
  // APFS Data-volume aliases must be excluded before WAL writes can feed back.
  if (within(changed, databaseDirectory)) return;
  if (changed === '/Volumes' || path.dirname(changed) === '/Volumes') {
    // A mount or unmount. The daemon indexes exactly the volumes that came or
    // went; a disk image appearing is no reason to rescan every other disk.
    volumesChanged = true;
    inventoryLostEvents ||= Boolean(workerData.inventoryEnabled);
    inventoryPending.clear();
    schedule(false);
    return;
  }
  if (!filename || /(?:^|\/)git\/ignore$/.test(changed)) {
    lose();
    return;
  }
  if (changed.endsWith(path.sep + '.git' + path.sep + 'info' + path.sep + 'exclude')) changed = path.resolve(changed, '../../..');
  else if (['.gitignore', '.ignore'].includes(path.basename(changed))) changed = path.dirname(changed);
  // Forward only authorized filesystem watch events, before applying launcher
  // bundle semantics. Private inventory roots remain unknown to Commander.
  const inventoryRelevant = workerData.inventoryEnabled && !inventoryLostEvents && inFilesystemRoots(changed);
  if (inventoryRelevant) remember(inventoryPending, changed, 256);
  const bundle = changed.split(path.sep).findIndex(part => part.toLowerCase().endsWith('.app'));
  if (bundle >= 0) changed = changed.split(path.sep).slice(0, bundle + 1).join(path.sep);
  const searchRelevant = (workerData.filesystemEnabled && inFilesystemRoots(changed)) ||
    event === 'rename' || /(?:^|\/)(?:Applications|Volumes)(?:\/|$)|\.app(?:\/|$)/i.test(changed);
  if (searchRelevant) remember(pending, changed, PENDING_LIMIT);
  let newApplication = false;
  if (bundle >= 0 && !applicationsLost && !applicationPending.has(changed)) {
    if (applicationPending.size >= APPLICATION_PENDING_LIMIT) {
      // The daemon sweeps the application folders instead of trusting a
      // partial list; nothing here grows with the size of an install burst.
      applicationsLost = true;
      applicationPending.clear();
    } else applicationPending.add(changed);
    newApplication = true;
  }
  if (!searchRelevant && !inventoryRelevant && !newApplication) return;
  schedule(newApplication);
}
// Events are no longer trustworthy as a list of paths: the daemon reconciles.
function lose() {
  fullReconciliation = true;
  inventoryLostEvents ||= Boolean(workerData.inventoryEnabled);
  inventoryPending.clear();
  // Keep recording path events. The writer's full reconciliation covers the
  // persistent index, but it can be slow, deferred or fail; these paths still
  // give live search an exact update for what changed meanwhile.
  notify();
}
function schedule(fast) {
  if (notified) return; // The daemon takes this batch after its active writer.
  if (fast && !applicationTimer) applicationTimer = setTimeout(notify, APPLICATION_NOTIFY_MS);
  if (!firstChangeAt) firstChangeAt = Date.now();
  // Native FSEvents delivery itself can starve this worker's timers. Crossing
  // the deadline still notifies the HTTP thread while that delivery continues.
  if (Date.now() - firstChangeAt >= DEADLINE_MS) { notify(); return; }
  if (quietTimer) clearTimeout(quietTimer);
  quietTimer = setTimeout(notify, QUIET_MS);
  if (!deadlineTimer) deadlineTimer = setTimeout(notify, DEADLINE_MS);
}
// macOS change journal flags (FSEvents). Hints only; paths are reconciled.
const MUST_SCAN_SUBDIRS = 0x1, USER_DROPPED = 0x2, KERNEL_DROPPED = 0x4, IDS_WRAPPED = 0x8, HISTORY_DONE = 0x10, ROOT_CHANGED = 0x20;
const MOUNT = 0x40, UNMOUNT = 0x80, CREATED = 0x100, REMOVED = 0x200, RENAMED = 0x800;
let journalStartEventId = 0;
function recordJournal(id, flags, changed) {
  if (id > lastEventId) lastEventId = id;
  if (flags & HISTORY_DONE) {
    // Every event before the stream began has now been delivered.
    if (journalStartEventId > lastEventId) lastEventId = journalStartEventId;
    historyDone = true;
    schedule(false);
    return;
  }
  if (flags & (IDS_WRAPPED | ROOT_CHANGED)) { lose(); return; }
  if (flags & (MOUNT | UNMOUNT)) {
    volumesChanged = true;
    inventoryLostEvents ||= Boolean(workerData.inventoryEnabled);
    inventoryPending.clear();
    schedule(false);
    return;
  }
  if (!changed || !path.isAbsolute(changed)) return;
  // Coalesced or dropped events: rescan that subtree, or everything when the
  // subtree is a watched root.
  if (flags & MUST_SCAN_SUBDIRS && watchedRoots.includes(canonical(changed))) { lose(); return; }
  recordChange(flags & (MUST_SCAN_SUBDIRS | CREATED | REMOVED | RENAMED) ? 'rename' : 'change', changed, '/');
}
function remember(paths, changed, limit) {
  let ancestor = changed;
  while (true) {
    if (paths.has(ancestor)) return;
    const next = path.dirname(ancestor);
    if (next === ancestor) break;
    ancestor = next;
  }
  paths.add(changed);
  if (paths.size > limit) foldBurst(paths);
}
function registerWatchers() {
  let registrationFailed = false;
  for (const root of workerData.roots) {
    if (workerData.recursive && watchedRoots.some(parent => within(root, parent))) continue;
    try {
      const watcher = watch(root, { persistent: false, recursive: workerData.recursive }, (event, filename) => recordChange(event, filename, root));
      watcher.on('error', () => parentPort.postMessage({ type: 'watch-error' }));
      watchers.push(watcher);
      watchedRoots.push(root);
    } catch { registrationFailed = true; /* Keep any usable descendant fallback roots. */ }
  }
  if (registrationFailed) parentPort.postMessage({ type: 'watch-error' });
}
let journal;
let journalFailures = 0;
let closing = false;
const JOURNAL_RETRY_MS = (workerData.journal && workerData.journal.retryDelaysMs) || [1000, 5000, 15000];
function startJournal(since) {
  const options = workerData.journal;
  let child;
  try {
    child = spawn(options.binaryPath, ['watch'], { stdio: ['pipe', 'pipe', 'ignore'] });
  } catch { journalFailed(); return; }
  journal = child;
  let started = false;
  let buffered = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    if (journal !== child) return; // Replaced: its successor reports the rest.
    buffered += chunk;
    for (let index = buffered.indexOf('\n'); index >= 0; index = buffered.indexOf('\n')) {
      const line = buffered.slice(0, index);
      buffered = buffered.slice(index + 1);
      if (!line || journal !== child) continue;
      if (!started && line.includes('"started"')) started = true;
      receiveJournal(line);
    }
  });
  const ended = () => {
    if (journal !== child) return;
    journal = undefined;
    if (closing) return;
    // One that never started (missing binary, unsupported system) will not
    // start on a retry either: fall back to plain notifications at once.
    if (!started) journalFailures = JOURNAL_RETRY_MS.length;
    journalFailed();
  };
  child.on('error', ended);
  child.on('exit', ended);
  child.stdin.on('error', () => {});
  child.stdin.write(JSON.stringify({
    paths: watchedRoots, exclude: options.exclude, since, latencyMs: JOURNAL_LATENCY_MS, volumes: options.volumes,
    sources: options.sources, ignores: options.ignores,
  }) + '\n');
}
function receiveJournal(line) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.event === 'started') {
    journalStartEventId = Number(message.currentEventId) || 0;
    // Streaming from now: the start position is already a safe checkpoint.
    if (!message.replaying && journalStartEventId > lastEventId) lastEventId = journalStartEventId;
    parentPort.postMessage({
      type: 'journal-started',
      currentEventId: journalStartEventId || null,
      replaying: Boolean(message.replaying),
      volumes: Array.isArray(message.volumes) ? message.volumes : [],
    });
    return;
  }
  if (message.event === 'mounted') {
    if (Array.isArray(message.volumes)) parentPort.postMessage({ type: 'journal-volumes', volumes: message.volumes });
    return;
  }
  if (message.event !== 'changes' || !Array.isArray(message.events)) return;
  if (message.events.some(droppedHere) && replayDropped()) return;
  journalFailures = 0;
  for (const event of message.events) {
    if (Array.isArray(event)) recordJournal(Number(event[0]) || 0, Number(event[1]) || 0, String(event[2] || ''));
  }
  // Ignored changes never reach the index, but a backup inventory may cover
  // the folders they happened in.
  if (workerData.inventoryEnabled && !inventoryLostEvents) {
    for (const folder of message.ignored || []) {
      const changed = canonical(folder);
      if (!inventoryLostEvents && inFilesystemRoots(changed)) remember(inventoryPending, changed, 256);
    }
    if (inventoryPending.size) schedule(false);
  }
  // Everything up to here is recorded or ignored, so nothing replays it.
  if (Number(message.through) > lastEventId) lastEventId = Number(message.through);
}
// On a very busy Mac this process can fall behind, and macOS drops its copy of
// some changes. The disk's journal still has them, so read it again from the
// last delivered change. Changes the kernel dropped are in no journal.
function droppedHere(event) {
  return Array.isArray(event) && event[1] & USER_DROPPED && !(event[1] & KERNEL_DROPPED) &&
    watchedRoots.includes(canonical(String(event[2] || '')));
}
let replayedFrom = 0;
let replaysWithoutProgress = 0;
const MAX_REPLAYS_WITHOUT_PROGRESS = 5;
function replayDropped() {
  if (!lastEventId) return false;
  replaysWithoutProgress = lastEventId > replayedFrom ? 0 : replaysWithoutProgress + 1;
  if (replaysWithoutProgress >= MAX_REPLAYS_WITHOUT_PROGRESS) return false;
  replayedFrom = lastEventId;
  const child = journal;
  journal = undefined;
  if (child) { child.stdin.end(); child.kill(); }
  setTimeout(() => { if (!closing) startJournal(lastEventId); }, JOURNAL_RETRY_MS[Math.min(1, replaysWithoutProgress)]);
  return true;
}
function journalFailed() {
  if (closing) return;
  if (journalFailures < JOURNAL_RETRY_MS.length) {
    // Resume from the last delivered event: the journal replays the gap.
    const delay = JOURNAL_RETRY_MS[journalFailures++];
    setTimeout(() => { if (!closing) startJournal(lastEventId || workerData.journal.since); }, delay);
    return;
  }
  parentPort.postMessage({ type: 'journal-failed' });
  watchedRoots.length = 0;
  registerWatchers();
}
if (workerData.journal) {
  for (const root of [...workerData.roots].sort((left, right) => left.length - right.length)) {
    if (!watchedRoots.some(parent => within(root, parent))) watchedRoots.push(root);
  }
  lastEventId = workerData.journal.since || 0;
  startJournal(workerData.journal.since);
} else registerWatchers();
// macOS reports a mount only beneath a watched path. Watching the /Volumes
// folder itself, not its contents, notices every drive that comes or goes
// when no recursive subscription covers it already.
if (process.platform === 'darwin' && workerData.recursive && !watchedRoots.some(root => within('/Volumes', root))) {
  try {
    const volumes = watch('/Volumes', { persistent: false }, (event, filename) => {
      if (filename) recordChange(event, filename, '/Volumes');
    });
    volumes.on('error', () => undefined);
    watchers.push(volumes);
  } catch { /* The daemon also compares its roots once a minute. */ }
}
notify(); // A new subscription has no checkpoint for changes made while it was absent.
parentPort.on('message', message => {
  if (message.type === 'close') {
    closing = true;
    const child = journal;
    journal = undefined;
    if (child) { child.stdin.end(); child.kill(); }
    parentPort.postMessage({ type: 'closed' });
    return;
  }
  if (message.type !== 'take') return;
  clearTimers();
  const inventoryPaths = [...inventoryPending];
  inventoryPending.clear();
  // A changed folder covers the changes inside it.
  const paths = [...pending].filter(entry => {
    for (let child = entry, parent = path.dirname(child); parent !== child; child = parent, parent = path.dirname(child))
      if (pending.has(parent)) return false;
    return true;
  });
  pending.clear();
  const applicationPaths = [...applicationPending];
  applicationPending.clear();
  firstChangeAt = 0;
  notified = false;
  parentPort.postMessage({
    type: 'batch', paths, applicationPaths, applicationsLost, inventoryPaths, inventoryLostEvents,
    fullReconciliation, volumesChanged, eventId: lastEventId || null, historyDone,
  });
  fullReconciliation = volumesChanged = inventoryLostEvents = applicationsLost = historyDone = false;
});
`;

export class FileChangeObserver {
  readonly #worker: Worker;
  #pending: { resolve(batch: FileChangeBatch): void; reject(error: Error): void } | undefined;
  #taking: Promise<FileChangeBatch> | undefined;
  #closed = false;
  #failed = false;
  #closedAcknowledged: (() => void) | undefined;
  /** Called when the change journal stream starts (and again after a resume). */
  journalStarted: ((start: FileChangeJournalStart) => void) | undefined;
  /** Called when the journal could not be kept running and `fs.watch` took over. */
  journalFailed: (() => void) | undefined;
  /** Journal identity of volumes mounted while the stream runs. */
  journalVolumes: ((volumes: JournalVolume[]) => void) | undefined;

  constructor(
    options: FileChangeOptions,
    changed: () => void,
    unavailable: () => void,
    createWorker: (source: string, options: WorkerOptions) => Worker = (source, options) =>
      new Worker(source, options),
  ) {
    this.#worker = createWorker(FILE_CHANGE_WORKER_SOURCE, { eval: true, workerData: options });
    this.#worker.on('message', (message: FileChangeBatch & FileChangeJournalStart & { type: string }) => {
      if (message.type === 'closed') {
        this.#closedAcknowledged?.();
        return;
      }
      if (this.#closed) return;
      if (message.type === 'changed') changed();
      else if (message.type === 'watch-error') unavailable();
      else if (message.type === 'journal-started')
        this.journalStarted?.({
          currentEventId: message.currentEventId,
          replaying: message.replaying,
          volumes: message.volumes,
        });
      else if (message.type === 'journal-failed') this.journalFailed?.();
      else if (message.type === 'journal-volumes') this.journalVolumes?.(message.volumes);
      else if (message.type === 'batch') {
        const pending = this.#pending;
        this.#pending = undefined;
        pending?.resolve(message);
      }
    });
    const failed = () => {
      if (this.#closed || this.#failed) return;
      this.#failed = true;
      this.#pending?.reject(new Error('Filesystem notification worker unavailable'));
      this.#pending = undefined;
      unavailable();
    };
    this.#worker.on('error', failed);
    this.#worker.on('exit', failed);
    this.#worker.unref();
  }

  /**
   * Takes every change recorded since the previous batch. A take requested
   * while another is still in flight joins it: one reply settles both, so no
   * caller is left waiting on a replaced resolver.
   */
  take(): Promise<FileChangeBatch> {
    if (this.#closed || this.#failed)
      return Promise.reject(new Error('Filesystem notification observer unavailable'));
    if (this.#taking) return this.#taking;
    const taking = new Promise<FileChangeBatch>((resolve, reject) => {
      this.#pending = { resolve, reject };
      this.#worker.postMessage({ type: 'take' });
    });
    this.#taking = taking;
    const settle = () => {
      if (this.#taking === taking) this.#taking = undefined;
    };
    void taking.then(settle, settle);
    return taking;
  }

  /** Settles once any batch already requested has been delivered or failed. */
  settled(): Promise<void> {
    return (this.#taking ?? Promise.resolve()).then(
      () => undefined,
      () => undefined,
    );
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#pending?.reject(new Error('Filesystem notification observer closed'));
    this.#pending = undefined;
    if (!this.#failed) {
      // Let the worker end its journal process before the thread goes away.
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1_000);
        timer.unref?.();
        this.#closedAcknowledged = () => {
          clearTimeout(timer);
          resolve();
        };
        try {
          this.#worker.postMessage({ type: 'close' });
        } catch {
          resolve();
        }
      });
    }
    await this.#worker.terminate();
  }
}
