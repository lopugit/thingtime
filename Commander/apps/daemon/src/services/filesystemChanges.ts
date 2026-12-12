import { Worker, type WorkerOptions } from 'node:worker_threads';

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
  volumesChanged: boolean;
}

export interface FileChangeOptions {
  roots: string[];
  filesystemRoots: string[];
  databaseDirectory: string;
  filesystemEnabled: boolean;
  inventoryEnabled?: boolean;
  recursive: boolean;
}

// Recursive FSEvents delivery can contain a very large native callback batch.
// Keep both delivery and coalescing off the daemon's HTTP/search event loop.
// This is static trusted worker code, not persisted or user-supplied code.
export const FILE_CHANGE_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { watch } = require('node:fs');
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
let firstChangeAt = 0;
// A new or removed application bundle is what a user searches for next, often
// within a second of dropping it into /Applications. Notify after a brief
// settle instead of waiting for the copy's event stream to go quiet.
const APPLICATION_NOTIFY_MS = 150;
const APPLICATION_PENDING_LIMIT = 256;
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
      fullReconciliation || inventoryLostEvents)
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
  for (const entry of paths) if (within(entry, selected)) paths.delete(entry);
  paths.add(selected);
}
function recordChange(event, filename, root) {
  let changed = canonical(filename ? path.resolve(root, filename.toString()) : root);
  // APFS Data-volume aliases must be excluded before WAL writes can feed back.
  if (within(changed, databaseDirectory)) return;
  const mountChange = changed === '/Volumes' || path.dirname(changed) === '/Volumes';
  if (!filename || mountChange || /(?:^|\/)git\/ignore$/.test(changed)) {
    fullReconciliation = true;
    inventoryLostEvents ||= Boolean(workerData.inventoryEnabled);
    volumesChanged ||= mountChange;
    inventoryPending.clear();
    // Keep recording path events. The writer's full reconciliation covers the
    // persistent index, but it can be slow, deferred or fail; these paths still
    // give live search an exact update for what changed meanwhile, such as an
    // app dragged out of the disk image whose mount requested this rescan.
    notify();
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
  if (searchRelevant) remember(pending, changed, 1024);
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
  if (notified) return; // The daemon takes this batch after its active writer.
  if (newApplication && !applicationTimer) applicationTimer = setTimeout(notify, APPLICATION_NOTIFY_MS);
  if (!firstChangeAt) firstChangeAt = Date.now();
  // Native FSEvents delivery itself can starve this worker's timers. Crossing
  // the deadline still notifies the HTTP thread while that delivery continues.
  if (Date.now() - firstChangeAt >= 3000) { notify(); return; }
  if (quietTimer) clearTimeout(quietTimer);
  quietTimer = setTimeout(notify, 750);
  if (!deadlineTimer) deadlineTimer = setTimeout(notify, 3000);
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
notify(); // A new subscription has no checkpoint for changes made while it was absent.
parentPort.on('message', message => {
  if (message.type !== 'take') return;
  clearTimers();
  const inventoryPaths = [...inventoryPending];
  inventoryPending.clear();
  const sorted = [...pending].sort((left, right) => left.length - right.length);
  const paths = [];
  for (const entry of sorted) if (!paths.some(parent => within(entry, parent))) paths.push(entry);
  pending.clear();
  const applicationPaths = [...applicationPending];
  applicationPending.clear();
  firstChangeAt = 0;
  notified = false;
  parentPort.postMessage({
    type: 'batch', paths, applicationPaths, applicationsLost, inventoryPaths, inventoryLostEvents,
    fullReconciliation, volumesChanged,
  });
  fullReconciliation = volumesChanged = inventoryLostEvents = applicationsLost = false;
});
`;

export class FileChangeObserver {
  readonly #worker: Worker;
  #pending: { resolve(batch: FileChangeBatch): void; reject(error: Error): void } | undefined;
  #taking: Promise<FileChangeBatch> | undefined;
  #closed = false;
  #failed = false;

  constructor(
    options: FileChangeOptions,
    changed: () => void,
    unavailable: () => void,
    createWorker: (source: string, options: WorkerOptions) => Worker = (source, options) =>
      new Worker(source, options),
  ) {
    this.#worker = createWorker(FILE_CHANGE_WORKER_SOURCE, { eval: true, workerData: options });
    this.#worker.on('message', (message: FileChangeBatch & { type: string }) => {
      if (this.#closed) return;
      if (message.type === 'changed') changed();
      else if (message.type === 'watch-error') unavailable();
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
    await this.#worker.terminate();
  }
}
