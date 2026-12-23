import { access, lstat, mkdir, readdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  FileSystemIndexerClient,
  type IndexConfiguration,
  type IndexKind,
  type IndexProgress as FileIndexProgress,
  type IndexRecord,
  type IndexReport,
  type IndexResourceUsage,
  type IndexStatus,
} from '@commander/filesystem-indexer';
import {
  DEFAULT_INDEXING_LIVE_UPDATES,
  INDEXING_TIMEOUT_ATTEMPT_LIMIT,
  INDEXING_TIMING_SAMPLE_LIMIT,
} from '@commander/protocol';
import type {
  CommanderSettings,
  IndexScope,
  IndexingLiveUpdateSettings,
  IndexingLiveUpdateStatus,
  IndexingSettings,
  IndexingStatus,
  IndexRunTiming,
  Platform,
  SearchItem,
} from '@commander/protocol';
import {
  applicationDirectories,
  discoverApplications,
  discoverApplicationsIn,
  sweepApplicationFolders,
} from './applications.js';
import { commanderDataDirectory } from './config.js';
import { pathActions } from './pathActions.js';
import {
  FileChangeObserver,
  type FileChangeBatch,
  type FileChangeJournalStart,
  type JournalVolume,
} from './filesystemChanges.js';
import { IndexOverlay } from './indexOverlay.js';

// Application bundle changes under active volumes are watched with FSEvents.
// Without the macOS change journal, the standard application folders are also
// swept on every scheduling tick. This slower reconciliation is only the safety
// net for apps elsewhere on disk whose native event was missed; it is skipped
// when full scans are set to run only when needed.
export const APPLICATION_REFRESH_MINUTES = 6 * 60;
/** Beside the index database: how far the change journal has been applied. */
export const CHANGE_CHECKPOINT_FILE = 'filesystem-events.json';
const CHANGE_CHECKPOINT_VERSION = 1;
const CHANGE_CHECKPOINT_DELAY_MS = 2_000;
// The boot volume's history: losing it means anything could have changed.
const SYSTEM_VOLUMES = ['/', '/System/Volumes/Data'];

/**
 * Where the macOS change journal was last applied up to. On launch Commander
 * replays the journal from `eventId`, instead of rescanning, to learn what
 * changed while it was closed.
 */
interface ChangeCheckpoint {
  version: typeof CHANGE_CHECKPOINT_VERSION;
  /** Content of the index rules the saved index follows. */
  fingerprint: string;
  /** Every change up to this journal event is saved in the index. */
  eventId: number;
  /** False while a full scan is still owed, for `reason`. */
  reconciled: boolean;
  reason?: string;
  /** Journal identity per volume; a changed UUID means its history was reset. */
  volumes: JournalVolume[];
}

// A scheduled scan that fails (most often one that keeps reaching its timeout)
// is retried with exponential backoff instead of on every one-minute tick, so
// a scan that cannot finish never monopolises the single index writer.
export const AUTOMATIC_RETRY_BASE_MS = 60_000;
export const AUTOMATIC_RETRY_MAX_MS = 60 * 60_000;
// Failed path deltas are retried a few times, then left to reconciliation.
// Their live overlay entries stay visible until a commit is read back.
const DELTA_RETRY_BASE_MS = 15_000;
const DELTA_RETRY_LIMIT = 4;
// More differences than this between the application folders and the
// catalogue mean the catalogue itself is stale: reconcile it instead.
const SWEEP_OBSERVATION_LIMIT = 256;

interface IndexingCallbacks {
  applications(items: SearchItem[]): void;
  commands(): number;
}

interface IndexingServiceOptions {
  binaryPath: string | undefined;
  databasePath?: string;
  /** Isolated test/development catalog roots; production defaults to all volumes. */
  applicationRoots?: string[];
  platform: Platform;
  settings: CommanderSettings;
  callbacks: IndexingCallbacks;
  onProgress?: (progress: FileIndexProgress) => void;
}

interface ScheduledIndexRun {
  scope: IndexScope;
  promise: Promise<void>;
  resolve(): void;
  reject(error: Error): void;
  changedPaths?: string[];
  /** Indexes a whole newly mounted volume: a full scan's timeout applies. */
  volumeScan?: boolean;
  /** Owed-full-scan requests outstanding when this run began. */
  reconcileGeneration?: number;
  /** The queue sequence of the oldest unsaved change behind each changed path. */
  changedSequences?: number[];
  /** Newly mounted volumes queued when a full scan began; queued again if it fails. */
  subsumedPaths?: Map<string, number>;
  /** It timed out after saving progress, which the next attempt continues. */
  keptProgress?: boolean;
}

/** Full scans and newly mounted volumes use the main writer; live saves their own. */
type IndexLane = 'full' | 'live';

// Output page size only: the indexer ranks matching records before returning it.
const FILESYSTEM_RESULT_PAGE_SIZE = 160;
const COMMANDER_INDEX_TIMEOUT_MS = 90_000;
const COMMANDER_MAX_INDEX_TIMEOUT_MS = 15 * 60_000;
const INDEX_STATUS_CACHE_MS = 30_000;
// Beyond this a full scan is cheaper than saving the changes one by one.
const MAX_PENDING_DELTA_PATHS = 50_000;
/** Changed paths one live save covers. */
const LIVE_SAVE_PAGE = 1_024;
// A small change shows in search before it is saved. A burst goes straight to
// the live save instead: observing it twice costs more than the second it wins.
const OVERLAY_BATCH_LIMIT = 256;
const OVERLAY_ENTRY_LIMIT = 4_096;
// Checking reads every waiting entry and its ignore files again, so a Mac that
// is never quiet does it on this rhythm instead of after every save.
const OVERLAY_CHECK_INTERVAL_MS = 5_000;
// Bookkeeping only: dropping the oldest position just saves the checkpoint later.
const MAX_EVENT_BARRIERS = 4096;
const MAX_ACTIVE_OVERLAYS = 4;
const MAX_INVENTORY_INVALIDATION_PATHS = 256;

export class IndexingService {
  readonly #platform: Platform;
  readonly #callbacks: IndexingCallbacks;
  readonly #onProgress: ((progress: FileIndexProgress) => void) | undefined;
  readonly #binaryPath: string | undefined;
  readonly #databasePath: string;
  readonly #applicationRoots: string[];
  readonly #customApplicationRoots: boolean;
  #settings: IndexingSettings;
  #reader: FileSystemIndexerClient | undefined;
  #metadataReader: FileSystemIndexerClient | undefined;
  readonly #overlay: IndexOverlay;
  #persistentApplications: SearchItem[] = [];
  /** Changed paths waiting to be saved, with the queue sequence of their oldest change. */
  #pendingDeltaPaths = new Map<string, number>();
  #pendingFullDelta = false;
  #inventoryPaths = new Set<string>();
  #inventoryLostEvents = false;
  #inventoryNotification: Promise<void> | undefined;
  readonly #inventoryAbort = new AbortController();
  #inventoryWarning: string | undefined;
  #overlayJobs = 0;
  #overlayContext = 0;
  #retiringOverlay = false;
  #retireOverlayRequested = false;
  #retireTimer: ReturnType<typeof setTimeout> | undefined;
  #overlayCheckedAtMs = 0;
  #writer: FileSystemIndexerClient | undefined;
  /** Saves live changes, so they never wait for a full scan on #writer. */
  #liveWriter: FileSystemIndexerClient | undefined;
  /** The live save in progress on #liveWriter. */
  #liveRun: ScheduledIndexRun | undefined;
  #available = false;
  #message: string | undefined;
  #running = new Set<IndexScope>();
  #activeRun: ScheduledIndexRun | undefined;
  #pendingRun: ScheduledIndexRun | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #changeObserver: FileChangeObserver | undefined;
  #watchSignature: string | undefined;
  #notificationWarning: string | undefined;
  #changesPending = false;
  #takingChanges = false;
  #closed = false;
  #watchGeneration = 0;
  #applications: SearchItem[] = [];
  #applicationSignature: string | undefined;
  #applicationInputs: readonly unknown[] | undefined;
  #filesystemCurrent = true;
  #legacySnapshot = false;
  #legacyRoots = '';
  #effectiveFilesystemRoots: string[] = [];
  #settingsDirty = false;
  #lastCommandsIndexedAtMs: number | undefined;
  #lastApplicationsReconciledAtMs: number | undefined;
  #commandCount = 0;
  #lastRunResources: IndexResourceUsage | undefined;
  #recentTimings: IndexRunTiming[] = [];
  #timeoutAttempts: NonNullable<IndexingStatus['timeoutAttempts']> = [];
  #timeoutSequence = 0;
  #lastStatus: IndexStatus | undefined;
  #lastStatusReadAtMs = 0;
  #progress: IndexingStatus['progress'];
  #progressSources = new Map<string, number>();
  readonly #automaticBackoff = new Map<IndexScope, { failures: number; retryAtMs: number }>();
  #deltaRetryPaths = new Map<string, number>();
  #deltaFailures = 0;
  #deltaRetryTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #observerContexts = new WeakMap<FileChangeObserver, number>();
  #sweepingApplications = false;
  #sweepApplicationsAgain = false;
  /** The change journal confirmed it is streaming (macOS). */
  #journalActive = false;
  /** Latest journal event delivered in a batch, or the stream's start position. */
  #deliveredEventId: number | null = null;
  /** Latest journal event whose changes are all saved in the index. */
  #committedEventId: number | null = null;
  /** Increases each time a batch of changed paths is queued. */
  #deltaSequence = 0;
  /** Delivered journal positions, each with the last queue sequence its changes used. */
  #eventBarriers: { eventId: number; sequence: number }[] = [];
  /** Volumes recorded with the launch checkpoint, compared once when the journal starts. */
  #volumeBaseline: JournalVolume[] | undefined;
  /** A full scan owed from before this launch, applied once the journal starts. */
  #launchDebt: string | undefined;
  #journalVolumes = new Map<string, JournalVolume>();
  /** Every source root (application and filesystem) at the last volume check. */
  #knownRoots = new Set<string>();
  #volumeScanPaths = new Set<string>();
  #volumeChecks = 0;
  #batchesInFlight = 0;
  /** No known change is missing from the index; false while a full scan is owed. */
  #reconciled = true;
  #reconcileGeneration = 0;
  /**
   * The reconcile generation whose full scan has done its apps part. Finding
   * apps walks the whole disk, so a retry after a timeout must not repeat it.
   */
  #applicationsScannedFor: number | undefined;
  #fullScanReason: string | undefined;
  #caughtUpAtMs: number | undefined;
  #policyGeneration = 0;
  #checkpointTimer: ReturnType<typeof setTimeout> | undefined;
  #checkpointWrite: Promise<void> = Promise.resolve();
  #savedCheckpoint: string | undefined;
  // Swept bundles that the index policy rejects (for example an ignore rule).
  // Remembered so the per-minute sweep does not observe them again.
  #sweptIneligible = new Set<string>();

  constructor(options: IndexingServiceOptions) {
    this.#platform = options.platform;
    this.#applicationRoots = options.applicationRoots ?? ['/'];
    this.#customApplicationRoots = options.applicationRoots !== undefined;
    this.#callbacks = options.callbacks;
    this.#onProgress = options.onProgress;
    this.#settings = structuredClone(options.settings.indexing);
    this.#binaryPath = options.binaryPath;
    this.#databasePath =
      options.databasePath ?? path.join(commanderDataDirectory(), 'filesystem-index.sqlite3');
    this.#overlay = new IndexOverlay(
      (configuration, paths) =>
        this.#metadataReader?.observe(configuration, paths) ?? Promise.resolve({ observations: [] }),
      async (paths) => {
        const configuration = await this.#observationConfiguration();
        return (
          this.#reader?.readback(
            paths,
            configuration.sources.map((source) => source.id),
          ) ?? { entries: [] }
        );
      },
      () => this.#refreshApplications(),
      (configuration, directory, after, limit) => {
        if (!this.#metadataReader) throw new Error('Rust filesystem metadata reader unavailable');
        return this.#metadataReader.listChildren(configuration, directory, after, limit);
      },
      { excludedDirectories: [path.dirname(this.#databasePath)] },
    );
    if (!options.binaryPath) {
      this.#message =
        this.#platform === 'macos'
          ? 'The bundled Rust filesystem indexer is unavailable. Reinstall Commander and retry indexing.'
          : 'The bundled Rust filesystem indexer is unavailable.';
      return;
    }
    const clientOptions = { binaryPath: options.binaryPath, databasePath: this.#databasePath };
    this.#reader = new FileSystemIndexerClient({ ...clientOptions, reader: true });
    // Exact-path observations and bounded descendant batches never queue ahead
    // of interactive search or contend with the canonical SQLite writer.
    this.#metadataReader = new FileSystemIndexerClient({ ...clientOptions, reader: true });
    this.#writer = this.#newWriter(options.binaryPath, false);
    this.#liveWriter = this.#newWriter(options.binaryPath, true);
  }

  /** Full scans give way to other programs; saves of live changes do not. */
  #newWriter(binaryPath: string, live: boolean): FileSystemIndexerClient {
    return new FileSystemIndexerClient({
      binaryPath,
      databasePath: this.#databasePath,
      indexTimeoutMs: COMMANDER_INDEX_TIMEOUT_MS,
      lowPriority: !live,
    });
  }

  async initialize(): Promise<SearchItem[]> {
    this.reindexCommands();
    let applications: SearchItem[] = [];
    if (this.#reader) {
      try {
        this.#effectiveFilesystemRoots = await indexRoots(this.#platform, this.#settings.roots);
        this.#knownRoots = await this.#currentRoots();
        this.#lastStatus = await this.#reader.status();
        this.#lastStatusReadAtMs = Date.now();
        const savedFingerprint = this.#lastStatus.configurationFingerprints?.['filesystem:'];
        this.#filesystemCurrent = true;
        if (this.#settings.enabled && !this.#fingerprintMatches(savedFingerprint)) {
          // A snapshot saved under other rules (or none recorded) still answers
          // searches, filtered by the current source membership and policy,
          // without claiming an unmeasured total, until a full scan replaces it.
          await this.#reader.readPolicy(this.#legacyReadConfiguration());
          this.#legacySnapshot = true;
          this.#legacyRoots = JSON.stringify(this.#effectiveFilesystemRoots);
          if (savedFingerprint !== undefined)
            this.#markUnreconciled('The index rules changed since the last full scan');
        }
        await this.#loadCheckpoint();
        this.#available = true;
        applications = await this.#queryApplications();
      } catch (error) {
        this.#disableRust(error);
      }
    }
    if (this.#available || this.#platform === 'macos') this.#publishApplications(applications);
    else await this.#refreshFallbackApplications();
    this.#timer = setInterval(() => void this.#automaticRefresh(), 60_000);
    this.#timer.unref();
    void this.#watchSources();
    // Search always reads the latest committed catalog snapshot. Indexing runs
    // independently and swaps that catalog when its atomic database update
    // completes, so new searches remain live without a startup race.
    // Reuse a fresh persisted index on launch, rather than scanning every time
    // Commander starts. Watchers and the reconciliation schedule keep it fresh.
    void this.#automaticRefresh();
    return applications;
  }

  updateSettings(settings: CommanderSettings): void {
    const previous = this.#settings;
    this.#settings = structuredClone(settings.indexing);
    if (JSON.stringify(previous) === JSON.stringify(this.#settings)) return;
    // New limits (for example a longer timeout) deserve a prompt attempt.
    this.#automaticBackoff.clear();
    const contentChanged = indexContentKey(previous) !== indexContentKey(this.#settings);
    const wasLive = liveUpdateSettings(previous).enabled;
    if (contentChanged || JSON.stringify(liveUpdateSettings(previous)) !== JSON.stringify(this.#live()))
      void this.#watchSources();
    // Timeouts, schedules, resource limits and live-update timing change how
    // the index is kept, not what it holds: nothing is rebuilt for them.
    if (!contentChanged) {
      // The journal replays from its checkpoint when it resumes; plain
      // notifications have no history for the time they were off.
      if (!wasLive && this.#live().enabled && !this.#journalCapable())
        this.#requireFullScan('Live updates were off');
      this.#pumpDeltas();
      return;
    }
    this.#overlayContext++;
    this.#overlay.clear();
    this.#pendingDeltaPaths.clear();
    this.#deltaRetryPaths.clear();
    this.#activeRun?.subsumedPaths?.clear();
    this.#volumeScanPaths.clear();
    this.#sweptIneligible.clear();
    this.#markUnreconciled('The index rules changed');
    this.#pendingFullDelta = false;
    // The full scan covers the new roots; later mounts compare against them.
    const rootsContext = this.#overlayContext;
    void this.#currentRoots()
      .then((roots) => {
        if (rootsContext === this.#overlayContext) this.#knownRoots = roots;
      })
      .catch(() => undefined);
    // Keep answering from the saved index, filtered by the new rules, while
    // the full scan those rules need runs.
    void this.#serveSnapshotUnderPolicy();
    // A settings change during an active run must rebuild with the new rules.
    if (this.#activeRun) this.#settingsDirty = true;
    else void this.start('all').catch(() => undefined);
  }

  async queryItems(query: string, limit = FILESYSTEM_RESULT_PAGE_SIZE): Promise<SearchItem[]> {
    if (!this.#reader || !this.#settings.enabled || !query.trim()) return [];
    const context = this.#overlayContext;
    const live = this.#overlay.query(query, Math.max(1, limit));
    try {
      const response = this.#filesystemCurrent
        ? await this.#reader.query({ query, kinds: ['file', 'directory'], limit: Math.max(1, limit) })
        : { records: [] };
      let persistent = response.records;
      if (this.#overlay.pending && persistent.length && this.#metadataReader) {
        const eligible = await this.#metadataReader.observe(
          await this.#observationConfiguration(),
          persistent.map((record) => record.path),
        );
        persistent = eligible.observations.flatMap((observation) =>
          observation.record && observation.record.kind !== 'application' ? [observation.record] : [],
        );
      }
      if (context !== this.#overlayContext) return [];
      const merged = new Map<string, SearchItem>();
      for (const record of persistent) {
        if (!this.#overlay.masks(record.path))
          merged.set(`${record.kind}:${record.path}`, indexRecordToSearchItem(record));
      }
      const liveRecords = await live;
      if (context !== this.#overlayContext || !this.#settings.enabled) return [];
      for (const record of liveRecords)
        merged.set(`${record.kind}:${record.path}`, indexRecordToSearchItem(record));
      return [...merged.values()];
    } catch (error) {
      const records = await live;
      if (context !== this.#overlayContext || !this.#settings.enabled) return [];
      this.#message = errorMessage(error);
      return records.map(indexRecordToSearchItem);
    }
  }

  async resolveItem(itemId: string): Promise<SearchItem | undefined> {
    const decoded = decodeIndexedItemId(itemId);
    if (!decoded || !this.#reader) return undefined;
    if (decoded.kind !== 'application' && !this.#settings.enabled) return undefined;
    const live = this.#overlay.resolve(decoded.path);
    if (live !== undefined)
      return live === null || live.kind !== decoded.kind ? undefined : indexRecordToSearchItem(live);
    if (decoded.kind === 'application') return this.#applications.find((item) => item.path === decoded.path);
    if (!this.#settings.enabled || !this.#filesystemCurrent) return undefined;
    try {
      const record = await this.#reader.lookup(decoded.path, decoded.kind);
      return record ? indexRecordToSearchItem(record) : undefined;
    } catch (error) {
      this.#message = errorMessage(error);
      return undefined;
    }
  }

  start(scope: IndexScope): Promise<void> {
    if (this.#closed) return Promise.reject(new Error('Filesystem indexing service closed'));
    const active = this.#activeRun;
    if (!active) return this.#beginRun(scope);
    // A complete run contains every narrower scope, so those requests can
    // safely join it rather than scheduling an unnecessary scan.
    if (active.scope === scope || active.scope === 'all') return active.promise;

    const pending = this.#pendingRun;
    if (pending) {
      if (pending.scope === scope || pending.scope === 'all') return pending.promise;
      // Keep the oldest active database writer intact, but make queued work
      // latest-wins. This preserves automatic indexing without allowing a
      // long queue of stale full-tree scans to build up behind it.
      pending.scope = 'all';
      return pending.promise;
    }
    const next = this.#createRun(scope);
    this.#pendingRun = next;
    return next.promise;
  }

  #beginRun(scope: IndexScope): Promise<void> {
    const run = this.#createRun(scope);
    this.#activateRun(run);
    return run.promise;
  }

  #createRun(scope: IndexScope): ScheduledIndexRun {
    let resolve: (() => void) | undefined;
    let reject: ((error: Error) => void) | undefined;
    const promise = new Promise<void>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    return {
      scope,
      promise,
      resolve: () => resolve?.(),
      reject: (error) => reject?.(error),
    };
  }

  #activateRun(run: ScheduledIndexRun): void {
    this.#activeRun = run;
    run.reconcileGeneration = this.#reconcileGeneration;
    this.#running.add(run.scope);
    void this.#perform(run.scope, run.changedPaths)
      .then(() => {
        this.#recordRunOutcome(run, false);
        run.resolve();
      })
      .catch((error) => {
        this.#message = errorMessage(error);
        this.#recordRunOutcome(run, true);
        run.reject(error instanceof Error ? error : new Error(errorMessage(error)));
      })
      .finally(() => {
        if (this.#progress?.scope === run.scope) this.#progress = undefined;
        this.#running.delete(run.scope);
        if (this.#activeRun !== run) return;
        this.#activeRun = undefined;
        const next = this.#pendingRun;
        this.#pendingRun = undefined;
        if (this.#closed) return;
        if (this.#settingsDirty) {
          this.#settingsDirty = false;
          const replacement = this.#createRun('all');
          void replacement.promise.then(
            () => next?.resolve(),
            (error) => next?.reject(error),
          );
          void replacement.promise.catch(() => undefined);
          this.#activateRun(replacement);
        } else if (next) this.#activateRun(next);
        else {
          this.#pumpDeltas();
          this.#flushChanges();
          void this.#retireOverlay();
          this.#scheduleCheckpoint();
        }
      });
  }

  #activateLiveRun(run: ScheduledIndexRun): void {
    this.#liveRun = run;
    void this.#perform(run.scope, run.changedPaths, 'live')
      .then(() => {
        this.#recordRunOutcome(run, false);
        run.resolve();
      })
      .catch((error) => {
        this.#message = errorMessage(error);
        this.#recordRunOutcome(run, true);
        run.reject(error instanceof Error ? error : new Error(errorMessage(error)));
      })
      .finally(() => {
        if (this.#liveRun === run) this.#liveRun = undefined;
        if (this.#closed) return;
        this.#pumpDeltas();
        this.#flushChanges();
        void this.#retireOverlay();
        this.#scheduleCheckpoint();
      });
  }

  #recordRunOutcome(run: ScheduledIndexRun, failed: boolean): void {
    if (run.changedPaths) {
      if (failed) this.#retryDelta(run.changedPaths, run.changedSequences);
      else {
        this.#deltaFailures = 0;
        for (const changed of run.changedPaths) this.#volumeScanPaths.delete(changed);
      }
      return;
    }
    if (!failed) {
      // The full scan indexed the volumes it took over.
      for (const changed of run.subsumedPaths?.keys() ?? []) this.#volumeScanPaths.delete(changed);
      if (run.scope === 'all') {
        this.#applicationsScannedFor = undefined;
        this.#automaticBackoff.clear();
        if (run.reconcileGeneration === this.#reconcileGeneration) {
          this.#reconciled = true;
          this.#fullScanReason = undefined;
        }
      } else this.#automaticBackoff.delete(run.scope);
      return;
    }
    // A full scan that timed out after saving progress continues from it, so
    // the next attempt waits only the base delay.
    const failures = run.keptProgress ? 1 : (this.#automaticBackoff.get(run.scope)?.failures ?? 0) + 1;
    const delay = Math.min(AUTOMATIC_RETRY_MAX_MS, AUTOMATIC_RETRY_BASE_MS * 2 ** Math.min(failures - 1, 16));
    this.#automaticBackoff.set(run.scope, { failures, retryAtMs: Date.now() + delay });
    // An owed full scan stays owed: it is retried once its backoff elapses.
    if (run.scope === 'all' && !this.#reconciled) this.#pendingFullDelta = true;
    // The volumes it took over are still unindexed: index each on its own.
    if (run.subsumedPaths?.size) this.#enqueueDeltaPaths(run.subsumedPaths);
  }

  /** Scheduled work respects backoff; a user's explicit Index command never does. */
  #scheduledAllowed(scope: IndexScope, now = Date.now()): boolean {
    return (this.#automaticBackoff.get(scope)?.retryAtMs ?? 0) <= now;
  }

  #startAutomatic(scope: IndexScope): void {
    if (!this.#scheduledAllowed(scope)) return;
    void this.start(scope).catch(() => undefined);
  }

  #retryDelta(paths: string[], sequences: readonly number[] = []): void {
    if (this.#closed) return;
    this.#deltaFailures++;
    if (this.#deltaFailures > DELTA_RETRY_LIMIT) {
      this.#deltaFailures = 0;
      for (const changed of paths) this.#volumeScanPaths.delete(changed);
      this.#requireFullScan('Some changes could not be saved after several attempts');
      return;
    }
    paths.forEach((changed, index) => {
      // A retry keeps the age of the change it is saving, so the checkpoint
      // never moves past it while it waits.
      const sequence = sequences[index] ?? this.#deltaSequence;
      const queued = this.#deltaRetryPaths.get(changed);
      if (queued === undefined || sequence < queued) this.#deltaRetryPaths.set(changed, sequence);
    });
    if (this.#deltaRetryTimer) return;
    this.#deltaRetryTimer = setTimeout(
      () => {
        this.#deltaRetryTimer = undefined;
        const retry = new Map(this.#deltaRetryPaths);
        this.#deltaRetryPaths.clear();
        this.#enqueueDeltaPaths(retry);
      },
      DELTA_RETRY_BASE_MS * 2 ** (this.#deltaFailures - 1),
    );
    this.#deltaRetryTimer.unref();
  }

  reindexCommands(): number {
    this.#commandCount = this.#callbacks.commands();
    this.#lastCommandsIndexedAtMs = Date.now();
    return this.#commandCount;
  }

  async status(): Promise<IndexingStatus> {
    const status =
      !this.#lastStatus || Date.now() - this.#lastStatusReadAtMs >= INDEX_STATUS_CACHE_MS
        ? ((await this.#safeRustStatus()) ?? this.#lastStatus)
        : this.#lastStatus;
    const filesystemEnabled = this.#settings.enabled && this.#filesystemCurrent;
    // Live observations can precede their queued commit without invalidating
    // the last measured snapshot. Only a policy/root mismatch or an unmeasured
    // legacy snapshot makes the committed filesystem counters ineligible.
    const countsCurrent = !this.#legacySnapshot && (!this.#settings.enabled || this.#filesystemCurrent);
    const kinds = (status?.kinds ?? emptyKindStatuses()).map((kind) => ({
      ...kind,
      count:
        kind.kind === 'application'
          ? this.#applications.length
          : filesystemEnabled && countsCurrent
            ? kind.count
            : 0,
    }));
    const timestamps = [
      this.#lastCommandsIndexedAtMs,
      this.#lastApplicationsReconciledAtMs ??
        kinds.find((kind) => kind.kind === 'application')?.lastIndexedAtMs,
      ...(filesystemEnabled
        ? kinds.filter((kind) => kind.kind !== 'application').map((kind) => kind.lastIndexedAtMs)
        : []),
    ];
    const lastIndexedAtMs = timestamps.every((time) => time !== undefined)
      ? Math.min(...(timestamps as number[]))
      : undefined;
    return {
      available: this.#available,
      running: [...this.#running],
      totalRecords: status?.totalRecords ?? 0,
      countsCurrent,
      ...(!countsCurrent || (status && status.schemaVersion < 4)
        ? {}
        : {
            searchableRecords: kinds.reduce((total, kind) => total + kind.count, this.#commandCount),
          }),
      ...(lastIndexedAtMs === undefined ? {} : { lastIndexedAtMs }),
      databaseSizeBytes: status?.databaseSizeBytes ?? 0,
      kinds,
      commands: {
        count: this.#commandCount,
        ...(this.#lastCommandsIndexedAtMs === undefined
          ? {}
          : { lastIndexedAtMs: this.#lastCommandsIndexedAtMs }),
      },
      automaticRefresh: {
        applicationsMinutes: this.#settings.refreshIntervalMinutes > 0 ? APPLICATION_REFRESH_MINUTES : 0,
        filesystemMinutes: this.#settings.refreshIntervalMinutes,
      },
      customTimeoutMs: this.#settings.customTimeoutMs,
      liveUpdates: this.#liveUpdateStatus(),
      ...(this.#fullScanReason && (!this.#reconciled || this.#legacySnapshot)
        ? { fullScanReason: this.#fullScanReason }
        : {}),
      resourceLimits: structuredClone(this.#settings.resourceLimits),
      ...(this.#lastRunResources ? { lastRunResources: structuredClone(this.#lastRunResources) } : {}),
      timing: timingSummary(this.#recentTimings),
      timeoutAttempts: structuredClone(this.#timeoutAttempts),
      ...(this.#progress ? { progress: structuredClone(this.#progress) } : {}),
      ...(this.#notificationWarning || this.#inventoryWarning || this.#message
        ? { message: this.#notificationWarning ?? this.#inventoryWarning ?? this.#message! }
        : {}),
    };
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#inventoryAbort.abort();
    await this.#inventoryNotification;
    this.#overlayContext++;
    this.#overlay.clear();
    this.#watchGeneration += 1;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
    if (this.#deltaRetryTimer) clearTimeout(this.#deltaRetryTimer);
    if (this.#retireTimer) clearTimeout(this.#retireTimer);
    this.#deltaRetryTimer = undefined;
    if (this.#checkpointTimer) clearTimeout(this.#checkpointTimer);
    this.#checkpointTimer = undefined;
    // Whatever is still queued is replayed from the last saved position.
    await this.#writeCheckpoint();
    await this.#changeObserver?.close().catch(() => undefined);
    this.#changeObserver = undefined;
    const pending = this.#pendingRun;
    this.#pendingRun = undefined;
    pending?.reject(new Error('Filesystem indexing service closed'));
    await Promise.allSettled([
      this.#reader?.close(),
      this.#writer?.close(),
      this.#liveWriter?.close(),
      this.#metadataReader?.close(),
    ]);
    this.#reader = undefined;
    this.#writer = undefined;
    this.#liveWriter = undefined;
    this.#available = false;
  }

  async #perform(scope: IndexScope, changedPaths?: string[], lane: IndexLane = 'full'): Promise<void> {
    // Progress describes the full lane; live saves are too brief to show.
    if (lane === 'full') this.#beginProgress(scope);
    if (this.#legacySnapshot && this.#reader) await this.#reader.readPolicy(this.#legacyReadConfiguration());
    if (scope === 'commands') {
      this.reindexCommands();
      if (this.#progress) this.#progress.processed = 1;
      return;
    }
    if (scope === 'all') {
      if (!changedPaths) this.reindexCommands();
      const aboveApplications = new Set(
        this.#persistentApplications.flatMap((item) => (item.path ? pathAndAncestors(item.path) : [])),
      );
      const applicationChanges = changedPaths
        ? (
            await Promise.all(
              changedPaths.map(async (changed) => {
                if (isApplicationCatalogChange(changed) || aboveApplications.has(changed)) return changed;
                return await lstat(changed).then(
                  (entry) => (entry.isDirectory() ? changed : undefined),
                  () => undefined,
                );
              }),
            )
          ).filter((changed): changed is string => changed !== undefined)
        : undefined;
      const generation = this.#reconcileGeneration;
      if (applicationChanges ? applicationChanges.length : this.#applicationsScannedFor !== generation) {
        await this.#indexApplications(applicationChanges, lane);
        if (!applicationChanges) this.#applicationsScannedFor = generation;
      }
      if (this.#settings.enabled) await this.#indexFilesystem(['file', 'directory'], changedPaths, lane);
      return;
    }
    if (scope === 'applications') {
      await this.#indexApplications();
      return;
    }
    if (!this.#settings.enabled) throw new Error('Filesystem indexing is disabled in Search Settings');
    await this.#indexFilesystem([scope === 'files' ? 'file' : 'directory']);
  }

  async #indexApplications(changedPaths?: string[], lane: IndexLane = 'full'): Promise<void> {
    if (!this.#writer || !this.#reader) {
      if (this.#platform === 'macos') throw new Error(this.#message);
      await this.#refreshFallbackApplications();
      return;
    }
    const roots = await indexRoots(this.#platform, this.#applicationRoots);
    const report = await this.#writeIndex(
      {
        sources: roots.map((root) => ({
          id: `applications:${root}`,
          root,
          kinds: ['application'],
          respectGitIgnore: this.#settings.respectGitIgnore,
          includeHidden: this.#settings.includeHidden,
          followSymlinks: false,
        })),
        customIgnores: this.#settings.customIgnores,
        maxEntries: this.#settings.maxEntries,
        resourceLimits: this.#settings.resourceLimits,
        pruneSourcePrefixes: ['applications:'],
        ...(changedPaths ? { changedPaths } : {}),
      },
      lane,
    );
    if (!changedPaths) this.#lastApplicationsReconciledAtMs = report.completedAtMs;
    this.#available = true;
    this.#message = undefined;
    this.#publishApplications(await this.#queryApplications());
  }

  async #indexFilesystem(
    kinds: IndexKind[],
    changedPaths?: string[],
    lane: IndexLane = 'full',
  ): Promise<void> {
    if (!this.#writer) throw new Error('The bundled Rust filesystem indexer is unavailable');
    const roots = await indexRoots(this.#platform, this.#settings.roots);
    this.#effectiveFilesystemRoots = roots;
    const indexedKinds = [...new Set([...kinds, 'application' as const])];
    const configuration: IndexConfiguration = {
      sources: roots.map((root) => ({
        id: `filesystem:${root}`,
        root,
        kinds: indexedKinds,
        respectGitIgnore: this.#settings.respectGitIgnore,
        includeHidden: this.#settings.includeHidden,
        followSymlinks: false,
      })),
      customIgnores: this.#settings.customIgnores,
      maxEntries: this.#settings.maxEntries,
      resourceLimits: this.#settings.resourceLimits,
      settingsFingerprint: this.#contentFingerprint(),
      pruneSourcePrefixes: ['filesystem:'],
      ...(changedPaths ? { changedPaths } : {}),
    };
    const contentAtStart = indexContentKey(this.#settings);
    await this.#writeIndex(configuration, lane);
    if (!changedPaths && contentAtStart === indexContentKey(this.#settings)) {
      // The replacement is now bound to these settings, so normal indexed
      // queries and cached unique counters can take over atomically.
      this.#policyGeneration++;
      await this.#reader?.readPolicy(null);
      this.#legacySnapshot = false;
      this.#filesystemCurrent = true;
    }
    this.#available = true;
    this.#message = undefined;
  }

  async #writeIndex(configuration: IndexConfiguration, lane: IndexLane): Promise<IndexReport> {
    // Saving live changes and full scans have separate writers and timeouts.
    // A newly mounted volume is indexed whole, so a full scan's timeout applies.
    const live = lane === 'live';
    const writer = live ? this.#liveWriter : this.#writer;
    if (!writer) throw new Error('The bundled Rust filesystem indexer is unavailable');
    const timeoutMs =
      (live ? this.#live().timeoutMs : this.#settings.customTimeoutMs) ??
      indexTimeoutMs(configuration.resourceLimits?.maxCpuPercent, configuration.maxEntries == null);
    // A full scan reports progress only once it is saved.
    let progressed = false;
    try {
      const report = await writer.index(
        configuration,
        timeoutMs,
        live
          ? undefined
          : (progress) => {
              progressed = true;
              this.#recordProgress(progress);
            },
      );
      this.#lastRunResources = report.resources;
      this.#recentTimings = [
        {
          scope: this.#progress?.scope ?? 'all',
          completedAtMs: report.completedAtMs,
          durationMs: report.durationMs,
        },
        ...this.#recentTimings,
      ].slice(0, INDEXING_TIMING_SAMPLE_LIMIT);
      this.#lastStatus = structuredClone(report.status);
      this.#lastStatusReadAtMs = Date.now();
      return report;
    } catch (error) {
      if (!errorMessage(error).includes('timed out')) throw error;
      if (progressed && configuration.maxEntries == null && this.#activeRun)
        this.#activeRun.keptProgress = true;
      const scope = this.#progress?.scope ?? 'all';
      const message = live
        ? `Saving live changes timed out after ${formatTimeout(timeoutMs)}. Increase the live update timeout if these changes need longer.`
        : `Index ${indexScopeLabel(scope)} timed out after ${formatTimeout(timeoutMs)}. Increase the full scan timeout if this scan needs longer.`;
      this.#timeoutAttempts = [
        {
          id: `index-timeout-${Date.now()}-${++this.#timeoutSequence}`,
          scope,
          occurredAtMs: Date.now(),
          timeoutMs,
          message,
          ...(live ? { live: true } : {}),
        },
        ...this.#timeoutAttempts,
      ].slice(0, INDEXING_TIMEOUT_ATTEMPT_LIMIT);
      this.#message = message;
      // The timed-out writer is stopped; a full scan resumes from its saved
      // progress on the next attempt.
      if ((live ? this.#liveWriter : this.#writer) === writer) {
        if (live) this.#liveWriter = undefined;
        else this.#writer = undefined;
        await writer.close();
        if (this.#binaryPath) {
          const replacement = this.#newWriter(this.#binaryPath, live);
          if (live) this.#liveWriter = replacement;
          else this.#writer = replacement;
        }
      }
      if (this.#platform === 'macos') {
        throw new Error(
          `${message} If it appears stuck rather than slow, grant Commander Full Disk Access or narrow the configured roots before retrying.`,
        );
      }
      throw error;
    }
  }

  #beginProgress(scope: IndexScope): void {
    this.#progressSources.clear();
    const existing = this.#lastStatus?.kinds ?? [];
    const count = (kind: IndexKind) => existing.find((item) => item.kind === kind)?.count ?? 0;
    const totals: Record<IndexScope, number> = {
      all: Math.max(1, (this.#lastStatus?.totalRecords ?? 0) + this.#commandCount),
      applications: Math.max(1, count('application')),
      commands: 1,
      files: Math.max(1, count('file')),
      directories: Math.max(1, count('directory')),
    };
    const labels: Record<IndexScope, string> = {
      all: 'Indexing Everything',
      applications: 'Indexing Apps',
      commands: 'Indexing Commands',
      files: 'Indexing Files',
      directories: 'Indexing Folders',
    };
    this.#progress = {
      scope,
      label: labels[scope],
      processed: 0,
      total: totals[scope],
      startedAtMs: Date.now(),
    };
  }

  #recordProgress(progress: FileIndexProgress): void {
    this.#onProgress?.(progress);
    if (!this.#progress) return;
    this.#progressSources.set(progress.sourceId, progress.processed);
    const processed = [...this.#progressSources.values()].reduce((sum, value) => sum + value, 0);
    this.#progress.processed = processed;
    this.#progress.total = Math.max(this.#progress.total ?? 0, processed);
  }

  async #queryApplications(): Promise<SearchItem[]> {
    if (!this.#reader) return [];
    const roots = await indexRoots(this.#platform, this.#applicationRoots);
    const response = await this.#reader.catalogue(
      ['application'],
      'applications:',
      roots.map((root) => `applications:${root}`),
    );
    return response.records.map(indexRecordToSearchItem);
  }

  async #automaticRefresh(): Promise<void> {
    this.#flushInventoryInvalidation();
    // Without the change journal, a few directory reads each tick show new or
    // removed apps in the standard folders even when their event never came.
    // The journal reports dropped events itself, so nothing is polled then.
    if (!this.#journalActive || this.#notificationWarning) void this.#sweepApplications();
    // A deferred full reconciliation starts here once its backoff elapses.
    this.#pumpDeltas();
    if (this.#closed) return;
    void this.#noticeRootChanges();
    if (this.#activeRun) return;
    this.#effectiveFilesystemRoots = await indexRoots(this.#platform, this.#settings.roots);
    // A mounted or ejected volume changes which sources the snapshot covers;
    // filter it by the new set rather than hiding it until a full scan.
    if (this.#legacySnapshot && this.#legacyRoots !== JSON.stringify(this.#effectiveFilesystemRoots))
      void this.#serveSnapshotUnderPolicy();
    this.reindexCommands();
    const status = await this.#safeRustStatus();
    if (!status) {
      if (this.#platform === 'macos' && !this.#reader) return;
      if (
        !this.#running.has('applications') &&
        (!this.#lastApplicationsReconciledAtMs ||
          Date.now() - this.#lastApplicationsReconciledAtMs >= APPLICATION_REFRESH_MINUTES * 60_000)
      )
        this.#startAutomatic('applications');
      return;
    }
    const now = Date.now();
    if (this.#settings.enabled && (!this.#filesystemCurrent || this.#legacySnapshot)) {
      this.#startAutomatic('all');
      return;
    }
    // Zero schedules no full scans: they run only when the index needs one.
    const interval = this.#settings.refreshIntervalMinutes;
    const applicationsDue =
      interval > 0 &&
      (this.#lastApplicationsReconciledAtMs === undefined
        ? isDue(status, 'application', APPLICATION_REFRESH_MINUTES, now)
        : now - this.#lastApplicationsReconciledAtMs >= APPLICATION_REFRESH_MINUTES * 60_000);
    if (!this.#settings.enabled) {
      if (applicationsDue) this.#startAutomatic('applications');
      return;
    }
    const filesDue = interval > 0 && isDue(status, 'file', interval, now);
    const directoriesDue = interval > 0 && isDue(status, 'directory', interval, now);
    if ((filesDue && directoriesDue) || (applicationsDue && (filesDue || directoriesDue))) {
      // While a failing complete scan backs off, the app catalogue still gets
      // its own, much smaller, reconciliation.
      if (this.#scheduledAllowed('all', now)) this.#startAutomatic('all');
      else if (applicationsDue) this.#startAutomatic('applications');
    } else if (applicationsDue) this.#startAutomatic('applications');
    else if (filesDue) this.#startAutomatic('files');
    else if (directoriesDue) this.#startAutomatic('directories');
  }

  async #safeRustStatus(): Promise<IndexStatus | undefined> {
    if (!this.#reader) return undefined;
    try {
      const status = await this.#reader.status();
      this.#available = true;
      this.#message = undefined;
      this.#lastStatus = structuredClone(status);
      this.#lastStatusReadAtMs = Date.now();
      return status;
    } catch (error) {
      this.#disableRust(error);
      return undefined;
    }
  }

  #disableRust(error: unknown): void {
    this.#available = false;
    this.#message =
      this.#platform === 'macos'
        ? `Rust filesystem index unavailable: ${errorMessage(error)}. Retry indexing in Search Settings.`
        : errorMessage(error);
  }

  async #refreshFallbackApplications(): Promise<void> {
    const applications = this.#customApplicationRoots
      ? await discoverApplicationsIn(this.#applicationRoots)
      : await discoverApplications();
    this.#lastApplicationsReconciledAtMs = Date.now();
    this.#publishApplications(applications);
  }

  #legacyReadConfiguration(): IndexConfiguration {
    return {
      sources: this.#effectiveFilesystemRoots.map((root) => ({
        id: `filesystem:${root}`,
        root,
        kinds: ['file', 'directory'],
        respectGitIgnore: this.#settings.respectGitIgnore,
        includeHidden: this.#settings.includeHidden,
        followSymlinks: false,
      })),
      customIgnores: this.#settings.customIgnores,
    };
  }

  #contentFingerprint(): string {
    return indexContentFingerprint(this.#settings);
  }

  /**
   * Snapshots saved before the fingerprint covered only index content hashed
   * every setting and mounted volume, so they stay current until rebuilt.
   */
  #fingerprintMatches(saved: string | undefined): boolean {
    if (saved === undefined) return false;
    if (saved === this.#contentFingerprint()) return true;
    const { liveUpdates: _liveUpdates, ...settings } = this.#settings;
    return (
      saved ===
      createHash('sha256')
        .update(JSON.stringify({ settings, roots: [...this.#effectiveFilesystemRoots].sort() }))
        .digest('hex')
    );
  }

  /** Answers from the saved index under the current rules until a full scan replaces it. */
  async #serveSnapshotUnderPolicy(): Promise<void> {
    const generation = ++this.#policyGeneration;
    this.#filesystemCurrent = false;
    if (!this.#reader || !this.#settings.enabled) return;
    try {
      const roots = await indexRoots(this.#platform, this.#settings.roots);
      if (generation !== this.#policyGeneration || this.#closed) return;
      this.#effectiveFilesystemRoots = roots;
      await this.#reader.readPolicy(this.#legacyReadConfiguration());
      if (generation !== this.#policyGeneration || this.#closed) return;
      this.#legacySnapshot = true;
      this.#legacyRoots = JSON.stringify(roots);
      this.#filesystemCurrent = true;
    } catch (error) {
      if (!this.#closed) this.#message = errorMessage(error);
    }
  }

  #live(): IndexingLiveUpdateSettings {
    return liveUpdateSettings(this.#settings);
  }

  /** macOS keeps a persistent change journal Commander can replay. */
  #journalCapable(): boolean {
    return this.#platform === 'macos' && process.platform === 'darwin' && this.#binaryPath !== undefined;
  }

  #liveUpdateStatus(): IndexingLiveUpdateStatus {
    const live = this.#live();
    const mode: IndexingLiveUpdateStatus['mode'] = !live.enabled
      ? 'off'
      : this.#notificationWarning
        ? 'unavailable'
        : this.#journalActive
          ? 'journal'
          : 'watching';
    return {
      mode,
      delayMs: live.delayMs,
      timeoutMs: live.timeoutMs,
      ...(this.#caughtUpAtMs === undefined ? {} : { caughtUpAtMs: this.#caughtUpAtMs }),
    };
  }

  /** Records that a full scan is owed, without starting it. */
  #markUnreconciled(reason: string): void {
    this.#reconciled = false;
    this.#fullScanReason = reason;
    this.#reconcileGeneration++;
    this.#pendingFullDelta = true;
  }

  #requireFullScan(reason: string): void {
    this.#markUnreconciled(reason);
    this.#pumpDeltas();
  }

  #publishApplications(applications: SearchItem[]): void {
    this.#persistentApplications = applications;
    this.#refreshApplications();
  }

  #refreshApplications(): void {
    if (this.#closed) return;
    const saved = this.#persistentApplications.filter(
      (item) => !item.path || !this.#overlay.masks(item.path),
    );
    const live = this.#overlay.applications();
    // This runs after every live change, and hardly any of them is an app.
    const inputs = [...saved, ...live];
    const previous = this.#applicationInputs;
    if (inputs.length === previous?.length && inputs.every((item, index) => item === previous[index])) return;
    this.#applicationInputs = inputs;
    const applications = mergeApplications(saved, live.map(indexRecordToSearchItem));
    const signature = JSON.stringify(applications);
    this.#applications = applications;
    if (signature === this.#applicationSignature) return;
    this.#applicationSignature = signature;
    this.#callbacks.applications(applications);
  }

  async #watchSources(): Promise<void> {
    const generation = ++this.#watchGeneration;
    if (!this.#live().enabled) {
      // Off: full scans alone keep the index. The journal checkpoint is kept,
      // so turning live updates back on replays everything changed meanwhile.
      const previous = this.#changeObserver;
      this.#changeObserver = undefined;
      this.#watchSignature = undefined;
      this.#journalActive = false;
      if (previous) void this.#retireObserver(previous);
      return;
    }
    const filesystemRoots =
      this.#reader && this.#settings.enabled ? await indexRoots(this.#platform, this.#settings.roots) : [];
    const roots = await existingDirectories([
      ...(this.#reader ? await indexRoots(this.#platform, this.#applicationRoots) : []),
      ...filesystemRoots,
      ...(!this.#customApplicationRoots ? applicationDirectories(this.#platform) : []),
    ]);
    if (this.#closed || generation !== this.#watchGeneration) return;
    const recursive = this.#platform !== 'linux';
    const databaseDirectory = path.dirname(this.#databasePath);
    // A recursive subscription to a root already covers volumes mounted below
    // it, so mounting a drive neither restarts the subscription nor its replay.
    const options = {
      roots: recursive ? collapsePaths(roots) : roots,
      filesystemRoots: recursive ? collapsePaths(filesystemRoots) : filesystemRoots,
      databaseDirectory,
      filesystemEnabled: this.#settings.enabled,
      inventoryEnabled:
        this.#platform === 'macos' && filesystemRoots.length > 0 && this.#writer !== undefined,
      recursive,
      delayMs: this.#live().delayMs,
    };
    // What the journal process filters by. Volumes are left out: `/` stands for
    // them, so mounting a drive does not restart the subscription.
    const filter = {
      sources: roots.filter((root) => path.dirname(root) !== '/Volumes' || !roots.includes('/')),
      ignores: this.#settings.customIgnores,
    };
    const signature = JSON.stringify({ ...options, journal: this.#journalCapable() && filter });
    if (signature === this.#watchSignature) return;
    const journal = this.#journalCapable()
      ? {
          binaryPath: this.#binaryPath!,
          since: this.#deliveredEventId ?? this.#committedEventId,
          volumes: [
            ...new Set([
              ...SYSTEM_VOLUMES,
              ...roots.filter((root) => isWithin(root, '/Volumes') && root !== '/Volumes'),
            ]),
          ],
          exclude: [databaseDirectory],
          ...filter,
        }
      : undefined;
    const previous = this.#changeObserver;
    this.#watchSignature = signature;
    this.#notificationWarning = undefined;
    this.#journalActive = false;
    const observer = new FileChangeObserver(
      { ...options, ...(journal ? { journal } : {}) },
      () => {
        this.#changesPending = true;
        this.#flushChanges();
      },
      () => {
        if (this.#closed || this.#notificationWarning || observer !== this.#changeObserver) return;
        this.#notificationWarning =
          'Live filesystem notifications are unavailable; periodic reconciliation remains active.';
        this.#queueInventoryInvalidation([], true);
        this.#requireFullScan('Live filesystem notifications stopped');
        void this.#sweepApplications();
      },
    );
    observer.journalStarted = (start) => this.#journalStarted(observer, start);
    observer.journalVolumes = (volumes) => {
      if (observer !== this.#changeObserver) return;
      for (const volume of volumes) this.#journalVolumes.set(volume.path, volume);
    };
    observer.journalFailed = () => {
      if (observer !== this.#changeObserver || this.#closed) return;
      // Plain notifications took over. They cannot say what was missed while
      // a running journal was down; the saved checkpoint covers a relaunch.
      const wasRunning = this.#journalActive;
      this.#journalActive = false;
      if (wasRunning) this.#requireFullScan('The macOS change journal stopped');
    };
    this.#observerContexts.set(observer, this.#overlayContext);
    this.#changeObserver = observer;
    // The new subscription is already registered, so the two overlap. Collect
    // what the old one recorded but had not delivered before closing it.
    if (previous) void this.#retireObserver(previous);
    // A new subscription has no checkpoint for anything that changed before it
    // registered (including the gap before launch); the app folders are cheap.
    void this.#sweepApplications();
  }

  async #retireObserver(observer: FileChangeObserver): Promise<void> {
    try {
      await observer.settled();
      await this.#processBatch(observer, await observer.take());
    } catch {
      // Closed or failed: the new subscription and the sweep cover the gap.
    } finally {
      await observer.close().catch(() => undefined);
    }
  }

  #flushChanges(): void {
    if (this.#closed || this.#takingChanges || !this.#changesPending || !this.#changeObserver) return;
    const observer = this.#changeObserver;
    this.#changesPending = false;
    this.#takingChanges = true;
    void observer
      .take()
      .then((batch) => this.#processBatch(observer, batch))
      .catch((error) => {
        if (!this.#closed) this.#message = errorMessage(error);
      })
      .finally(() => {
        this.#takingChanges = false;
        if (this.#changesPending) this.#flushChanges();
        else void this.#retireOverlay();
      });
  }

  async #processBatch(observer: FileChangeObserver, batch: FileChangeBatch): Promise<void> {
    this.#batchesInFlight++;
    try {
      await this.#applyBatch(observer, batch);
    } finally {
      this.#batchesInFlight--;
      this.#scheduleCheckpoint();
    }
  }

  async #applyBatch(observer: FileChangeObserver, batch: FileChangeBatch): Promise<void> {
    if (this.#closed) return;
    const eventId = typeof batch.eventId === 'number' ? batch.eventId : null;
    if (eventId !== null && eventId > (this.#deliveredEventId ?? 0)) this.#deliveredEventId = eventId;
    if (batch.historyDone) this.#caughtUpAtMs = Date.now();
    // A batch recorded under older index settings is superseded by the full
    // rebuild those settings started; a replaced subscription's batch is not.
    // The full rebuild those settings started covers this batch.
    if (this.#observerContexts.get(observer) !== this.#overlayContext) return this.#markDelivered(eventId);
    this.#queueInventoryInvalidation(batch.inventoryPaths, batch.inventoryLostEvents);
    if (batch.volumesChanged) void this.#checkVolumes();
    // Application bundles first, as exact observations outside the overlay
    // job cap: an install must not wait for a full reconciliation, a broad
    // descendant walk or the writer.
    if (batch.applicationPaths?.length) void this.#observeApplications(batch.applicationPaths);
    if (batch.applicationsLost) void this.#sweepApplications();
    if (this.#settings.maxEntries !== null) {
      // A capped index is only ever rebuilt whole.
      if (batch.paths.length || batch.fullReconciliation)
        this.#requireFullScan('An index with a maximum entry count is only rebuilt whole');
      return this.#markDelivered(eventId);
    }
    if (batch.fullReconciliation)
      this.#markUnreconciled('Some changes were reported without the paths they affected');
    // Paths stay queued beside a full reconciliation: if that rescan is
    // deferred by backoff, they are still committed in the meantime.
    this.#queueDelta(batch.paths, false);
    this.#markDelivered(eventId);
    if (!batch.paths.length) return;
    const context = this.#overlayContext;
    const configuration = await this.#observationConfiguration();
    if (context !== this.#overlayContext || this.#closed) return;
    const changed = new Set(batch.paths);
    const small =
      batch.paths.length <= OVERLAY_BATCH_LIMIT && this.#overlay.footprint.entries < OVERLAY_ENTRY_LIMIT;
    const observedPaths = [
      ...new Set([
        ...(small ? batch.paths : []),
        // Apps always show at once, also when a folder above them moved.
        ...this.#persistentApplications.flatMap((item) =>
          item.path && pathAndAncestors(item.path).some((above) => changed.has(above)) ? [item.path] : [],
        ),
      ]),
    ];
    if (!observedPaths.length) return;
    // At capacity, the exact changed paths are still observed live; only their
    // descendant walks wait for a free overlay job.
    const descend = this.#overlayJobs < MAX_ACTIVE_OVERLAYS;
    this.#overlayJobs++;
    void this.#overlay
      .apply(configuration, observedPaths, { descend })
      .catch((error) => {
        if (!this.#closed && context === this.#overlayContext) this.#message = errorMessage(error);
      })
      .finally(() => {
        this.#overlayJobs--;
        void this.#retireOverlay();
      });
  }

  async #currentRoots(): Promise<Set<string>> {
    return new Set([
      ...(await indexRoots(this.#platform, this.#applicationRoots)),
      ...(this.#settings.enabled ? await indexRoots(this.#platform, this.#settings.roots) : []),
    ]);
  }

  /**
   * macOS reports a mount only beneath a watched path, so a configured root on
   * a drive that is not mounted yet (such as /Volumes/Backup without /) is
   * noticed by comparing the root set once a minute: a few access() calls.
   */
  async #noticeRootChanges(): Promise<void> {
    if (this.#volumeChecks) return;
    const context = this.#overlayContext;
    try {
      const roots = await this.#currentRoots();
      if (this.#closed || this.#volumeChecks || context !== this.#overlayContext) return;
      if (roots.size === this.#knownRoots.size && [...roots].every((root) => this.#knownRoots.has(root)))
        return;
    } catch {
      return;
    }
    await this.#checkVolumes();
  }

  /**
   * Indexes exactly the volumes that were mounted or ejected: a new disk is
   * scanned on its own, an ejected one leaves the index, and every other
   * volume is untouched.
   */
  async #checkVolumes(): Promise<void> {
    this.#volumeChecks++;
    try {
      const context = this.#overlayContext;
      const roots = await this.#currentRoots();
      if (this.#closed || context !== this.#overlayContext) return;
      const added = [...roots].filter((root) => !this.#knownRoots.has(root));
      const removed = [...this.#knownRoots].filter((root) => !roots.has(root));
      this.#knownRoots = roots;
      for (const root of removed) this.#journalVolumes.delete(root);
      if (this.#legacySnapshot) void this.#serveSnapshotUnderPolicy();
      void this.#watchSources();
      for (const root of added) this.#volumeScanPaths.add(root);
      if (added.length || removed.length) this.#queueDelta([...added, ...removed], false);
    } catch {
      // Unreadable mount table: the next mount event or full scan retries.
    } finally {
      this.#volumeChecks--;
      this.#scheduleCheckpoint();
    }
  }

  #journalStarted(observer: FileChangeObserver, start: FileChangeJournalStart): void {
    if (this.#closed || observer !== this.#changeObserver) return;
    this.#journalActive = true;
    for (const volume of start.volumes) this.#journalVolumes.set(volume.path, volume);
    if (!start.replaying && start.currentEventId !== null) {
      // Streaming from now: earlier changes are covered by the index itself,
      // or by the full scan owed below.
      if (start.currentEventId > (this.#deliveredEventId ?? 0)) this.#deliveredEventId = start.currentEventId;
      this.#markDelivered(start.currentEventId);
      // Nothing to replay: the journal is current from the moment it starts.
      this.#caughtUpAtMs ??= Date.now();
    }
    const debt = this.#launchDebt;
    this.#launchDebt = undefined;
    if (debt) this.#requireFullScan(debt);
    const baseline = this.#volumeBaseline;
    this.#volumeBaseline = undefined;
    if (baseline && start.replaying) this.#compareVolumes(baseline, start.volumes);
    this.#scheduleCheckpoint();
  }

  /**
   * Replay covers a volume only while its journal is the one checkpointed: a
   * new UUID means the history was reset (or the disk was erased), so that
   * volume is indexed afresh, and a reset boot volume needs a full scan.
   */
  #compareVolumes(baseline: JournalVolume[], current: JournalVolume[]): void {
    const before = new Map(baseline.map((volume) => [volume.path, volume]));
    const rescan: string[] = [];
    for (const volume of current) {
      const previous = before.get(volume.path);
      before.delete(volume.path);
      if (previous?.uuid && previous.uuid === volume.uuid) continue;
      // No history kept (read-only images, snapshots): unchanged only if it
      // never left, which its device number shows.
      if (previous && !previous.uuid && !volume.uuid && previous.device === volume.device) continue;
      if (SYSTEM_VOLUMES.includes(volume.path)) {
        this.#requireFullScan('macOS reset its change history for the startup disk');
        return;
      }
      if (this.#knownRoots.has(volume.path)) rescan.push(volume.path);
    }
    // Ejected while Commander was closed: their sources leave the index.
    const ejected = [...before.keys()].filter((root) => !SYSTEM_VOLUMES.includes(root));
    for (const root of rescan) this.#volumeScanPaths.add(root);
    if (rescan.length || ejected.length) this.#queueDelta([...rescan, ...ejected], false);
  }

  #checkpointPath(): string {
    return path.join(path.dirname(this.#databasePath), CHANGE_CHECKPOINT_FILE);
  }

  async #loadCheckpoint(): Promise<void> {
    if (!this.#journalCapable()) return;
    let checkpoint: ChangeCheckpoint | undefined;
    try {
      checkpoint = parseChangeCheckpoint(JSON.parse(await readFile(this.#checkpointPath(), 'utf8')));
    } catch {
      checkpoint = undefined;
    }
    if (checkpoint && checkpoint.fingerprint === this.#contentFingerprint()) {
      this.#committedEventId = checkpoint.eventId;
      this.#volumeBaseline = checkpoint.volumes;
      this.#savedCheckpoint = JSON.stringify(checkpoint);
      if (!checkpoint.reconciled)
        this.#launchDebt = checkpoint.reason ?? 'An earlier full scan has not finished';
      return;
    }
    this.#launchDebt = checkpoint
      ? 'The index rules changed while Commander was closed'
      : 'Commander has no record of what changed before this launch';
  }

  #quiescent(): boolean {
    return (
      !this.#activeRun &&
      !this.#liveRun &&
      !this.#pendingRun &&
      !this.#pendingDeltaPaths.size &&
      !this.#deltaRetryPaths.size &&
      !this.#deltaRetryTimer &&
      !this.#batchesInFlight &&
      !this.#volumeChecks &&
      !this.#takingChanges &&
      !this.#changesPending
    );
  }

  #scheduleCheckpoint(): void {
    if (this.#closed || this.#checkpointTimer || !this.#journalActive) return;
    this.#checkpointTimer = setTimeout(() => {
      this.#checkpointTimer = undefined;
      void this.#writeCheckpoint();
    }, CHANGE_CHECKPOINT_DELAY_MS);
    this.#checkpointTimer.unref?.();
  }

  /** Records that every change up to this journal position has been queued. */
  #markDelivered(eventId: number | null): void {
    if (eventId === null) return;
    const last = this.#eventBarriers.at(-1);
    // Nothing queued since the last position: the later one replaces it.
    if (last && last.sequence === this.#deltaSequence) last.eventId = Math.max(last.eventId, eventId);
    else this.#eventBarriers.push({ eventId, sequence: this.#deltaSequence });
    if (this.#eventBarriers.length > MAX_EVENT_BARRIERS) this.#eventBarriers.shift();
  }

  /** Queue sequence of the oldest change not yet saved; Infinity when none waits. */
  #oldestUnsavedSequence(): number {
    let oldest = Number.POSITIVE_INFINITY;
    const consider = (changed: string, sequence: number) => {
      // A volume awaiting its own scan is left out of the checkpoint instead,
      // so the next launch scans it whatever position is saved.
      if (!this.#volumeScanPaths.has(changed)) oldest = Math.min(oldest, sequence);
    };
    for (const [changed, sequence] of this.#pendingDeltaPaths) consider(changed, sequence);
    for (const [changed, sequence] of this.#deltaRetryPaths) consider(changed, sequence);
    for (const run of [this.#activeRun, this.#liveRun])
      run?.changedPaths?.forEach((changed, index) => consider(changed, run.changedSequences?.[index] ?? 0));
    return oldest;
  }

  /**
   * Saves how far the journal has been applied. The position never passes a
   * change still waiting to be saved, so every change up to it is in the
   * index; anything later is replayed on the next launch.
   */
  async #writeCheckpoint(): Promise<void> {
    const write = this.#checkpointWrite.then(async () => {
      // Without a running journal nothing advances: a later launch replays
      // from the saved position, which also covers what this session missed.
      if (!this.#journalCapable() || !this.#journalActive) return;
      if (this.#quiescent() && this.#deliveredEventId !== null) {
        this.#committedEventId = Math.max(this.#committedEventId ?? 0, this.#deliveredEventId);
        this.#eventBarriers = [];
      } else if (!this.#volumeChecks) {
        // A busy Mac is rarely idle. Advance to just before the oldest change
        // still waiting to be saved; everything later replays next launch.
        const oldest = this.#oldestUnsavedSequence();
        while (this.#eventBarriers.length && this.#eventBarriers[0]!.sequence < oldest) {
          const barrier = this.#eventBarriers.shift()!;
          this.#committedEventId = Math.max(this.#committedEventId ?? 0, barrier.eventId);
        }
      }
      if (this.#committedEventId === null) return;
      const checkpoint: ChangeCheckpoint = {
        version: CHANGE_CHECKPOINT_VERSION,
        fingerprint: this.#contentFingerprint(),
        eventId: this.#committedEventId,
        reconciled: this.#reconciled,
        ...(this.#reconciled || !this.#fullScanReason ? {} : { reason: this.#fullScanReason }),
        // A volume still waiting for its own scan is left out, so the next
        // launch scans it rather than trusting a replay it never had.
        volumes: [...this.#journalVolumes.values()].filter(
          (volume) => !this.#volumeScanPaths.has(volume.path),
        ),
      };
      const serialized = JSON.stringify(checkpoint);
      if (serialized === this.#savedCheckpoint) return;
      const file = this.#checkpointPath();
      const temporary = `${file}.${process.pid}.tmp`;
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(temporary, serialized, { mode: 0o600 });
      await rename(temporary, file);
      this.#savedCheckpoint = serialized;
    });
    this.#checkpointWrite = write.catch(() => undefined);
    await this.#checkpointWrite;
  }

  /** Exact live observation of application bundles, then a queued commit. */
  async #observeApplications(paths: string[]): Promise<void> {
    if (this.#closed || !paths.length || !this.#metadataReader) return;
    const context = this.#overlayContext;
    try {
      const configuration = await this.#observationConfiguration();
      if (context !== this.#overlayContext || this.#closed) return;
      await this.#overlay.apply(configuration, paths, { descend: false });
    } catch (error) {
      if (!this.#closed && context === this.#overlayContext) this.#message = errorMessage(error);
      return;
    }
    if (this.#closed || context !== this.#overlayContext) return;
    this.#queueDelta(paths, false);
    void this.#retireOverlay();
  }

  /**
   * Compares the standard application folders with the published catalogue
   * and observes only the differences, through the same eligibility rules and
   * overlay as native events. Steady state costs a few directory reads.
   */
  async #sweepApplications(): Promise<void> {
    if (this.#platform !== 'macos' || this.#closed || !this.#metadataReader) return;
    if (this.#sweepingApplications) {
      this.#sweepApplicationsAgain = true;
      return;
    }
    this.#sweepingApplications = true;
    try {
      do {
        this.#sweepApplicationsAgain = false;
        const folders = await existingDirectories(
          this.#customApplicationRoots ? this.#applicationRoots : applicationDirectories(this.#platform),
        );
        const sweep = await sweepApplicationFolders(folders);
        if (this.#closed) return;
        const found = new Set(sweep.applications);
        for (const candidate of this.#sweptIneligible)
          if (!found.has(candidate)) this.#sweptIneligible.delete(candidate);
        const listed = new Set(this.#applications.flatMap((item) => (item.path ? [item.path] : [])));
        const added = sweep.applications.filter(
          (candidate) => !listed.has(candidate) && !this.#sweptIneligible.has(candidate),
        );
        const removed = [...listed].filter(
          (candidate) => sweep.directories.has(path.dirname(candidate)) && !sweep.entries.has(candidate),
        );
        if (!added.length && !removed.length) continue;
        if (added.length + removed.length > SWEEP_OBSERVATION_LIMIT) {
          // A cold or long-stale catalogue: one reconciliation is cheaper and
          // more complete than observing every bundle one by one.
          this.#startAutomatic('applications');
          continue;
        }
        await this.#observeApplications([...added, ...removed]);
        const published = new Set(this.#applications.flatMap((item) => (item.path ? [item.path] : [])));
        for (const candidate of added) if (!published.has(candidate)) this.#sweptIneligible.add(candidate);
      } while (this.#sweepApplicationsAgain && !this.#closed);
    } catch {
      // Unreadable folders are unknown; native events and reconciliation remain.
    } finally {
      this.#sweepingApplications = false;
    }
  }

  async #observationConfiguration(): Promise<IndexConfiguration> {
    const [applications, filesystem] = await Promise.all([
      indexRoots(this.#platform, this.#applicationRoots),
      this.#settings.enabled ? indexRoots(this.#platform, this.#settings.roots) : Promise.resolve([]),
    ]);
    return {
      sources: [
        ...applications.map((root) => ({
          id: `applications:${root}`,
          root,
          kinds: ['application' as const],
        })),
        ...filesystem.map((root) => ({
          id: `filesystem:${root}`,
          root,
          kinds: ['file' as const, 'directory' as const],
        })),
      ].map((source) => ({
        ...source,
        respectGitIgnore: this.#settings.respectGitIgnore,
        includeHidden: this.#settings.includeHidden,
        followSymlinks: false,
      })),
      customIgnores: structuredClone(this.#settings.customIgnores),
    };
  }

  #queueInventoryInvalidation(paths: string[], lostEvents: boolean): void {
    if (this.#platform !== 'macos' || !this.#settings.enabled || this.#closed || !this.#writer) return;
    if (!this.#inventoryLostEvents) {
      for (const changed of paths) this.#inventoryPaths.add(changed);
      this.#inventoryLostEvents = lostEvents || this.#inventoryPaths.size > MAX_INVENTORY_INVALIDATION_PATHS;
      if (this.#inventoryLostEvents) this.#inventoryPaths.clear();
    }
    this.#flushInventoryInvalidation();
  }

  #flushInventoryInvalidation(): void {
    if (this.#closed || !this.#settings.enabled || !this.#writer || this.#inventoryNotification) return;
    const lostEvents = this.#inventoryLostEvents;
    const paths = [...this.#inventoryPaths];
    if (!lostEvents && !paths.length) return;
    this.#inventoryLostEvents = false;
    this.#inventoryPaths.clear();
    let delivered = false;
    this.#inventoryNotification = this.#writer
      .invalidateInventoryPaths(paths, lostEvents, this.#inventoryAbort.signal)
      .then(() => {
        this.#inventoryWarning = undefined;
        delivered = true;
      })
      .catch(() => {
        if (this.#closed) return;
        this.#inventoryPaths.clear();
        this.#inventoryLostEvents = true;
        this.#inventoryWarning =
          'The Rust inventory could not record filesystem changes. Reconciliation will retry.';
      })
      .finally(() => {
        this.#inventoryNotification = undefined;
        if (delivered) this.#flushInventoryInvalidation();
      });
  }

  #queueDelta(paths: string[], fullReconciliation: boolean): void {
    if (!this.#reader || !this.#writer) return;
    if (fullReconciliation) this.#pendingFullDelta = true;
    const sequence = ++this.#deltaSequence;
    this.#enqueueDeltaPaths(paths.map((changed) => [changed, sequence] as const));
  }

  /** Queues changed paths, each keeping the sequence of its oldest unsaved change. */
  #enqueueDeltaPaths(entries: Iterable<readonly [string, number]>): void {
    if (!this.#reader || !this.#writer) return;
    for (const [changed, sequence] of entries) {
      const queued = this.#pendingDeltaPaths.get(changed);
      if (queued === undefined || sequence < queued) this.#pendingDeltaPaths.set(changed, sequence);
    }
    if (this.#pendingDeltaPaths.size > MAX_PENDING_DELTA_PATHS) {
      this.#pendingDeltaPaths.clear();
      this.#volumeScanPaths.clear();
      this.#markUnreconciled('More changes arrived than can be saved one by one');
    }
    this.#pumpDeltas();
  }

  #pumpDeltas(): void {
    if (this.#closed) return;
    // Live saves have a writer of their own, so they never wait for a full
    // scan however long it runs. Processing page only: subsequent runs drain
    // every queued path. Bundle changes get a page of their own first, so a
    // slow subtree in the same burst can neither delay nor fail an install.
    if (!this.#liveRun) {
      const ordinary = [...this.#pendingDeltaPaths.keys()].filter(
        (changed) => !this.#volumeScanPaths.has(changed),
      );
      const bundles = ordinary.filter(isApplicationBundleChange);
      const page = (bundles.length ? bundles : ordinary).slice(0, LIVE_SAVE_PAGE);
      if (page.length) this.#activateLiveRun(this.#takeDeltaRun(page));
    }
    if (this.#activeRun) return;
    if (this.#pendingFullDelta && this.#scheduledAllowed('all')) {
      // A complete reconciliation covers every newly mounted volume. It keeps
      // them so a failed or timed-out scan can still index each one.
      this.#pendingFullDelta = false;
      const run = this.#createRun('all');
      run.subsumedPaths = new Map(
        [...this.#pendingDeltaPaths].filter(([changed]) => this.#volumeScanPaths.has(changed)),
      );
      for (const changed of run.subsumedPaths.keys()) this.#pendingDeltaPaths.delete(changed);
      void run.promise.catch(() => undefined);
      this.#activateRun(run);
      return;
    }
    // A newly mounted volume is indexed whole, one volume per run.
    const volume = [...this.#pendingDeltaPaths.keys()].find((changed) => this.#volumeScanPaths.has(changed));
    if (volume === undefined) return;
    const run = this.#takeDeltaRun([volume]);
    run.volumeScan = true;
    this.#activateRun(run);
  }

  /** A run saving `paths`, taken off the queue with the age of their changes. */
  #takeDeltaRun(paths: string[]): ScheduledIndexRun {
    const run = this.#createRun('all');
    run.changedPaths = paths;
    run.changedSequences = paths.map(
      (changed) => this.#pendingDeltaPaths.get(changed) ?? this.#deltaSequence,
    );
    for (const changed of paths) this.#pendingDeltaPaths.delete(changed);
    void run.promise.catch(() => undefined);
    return run;
  }

  async #retireOverlay(): Promise<void> {
    if (this.#retiringOverlay) {
      // The running pass may stop early for a new observation. Run once more
      // afterwards instead of dropping this request until the next event.
      this.#retireOverlayRequested = true;
      return;
    }
    // Each entry is checked against both the saved index and the file itself, so
    // it can go as soon as it is saved. Waiting for a quiet moment instead kept
    // everything in memory on a Mac that is never quiet.
    if (this.#closed || this.#overlayJobs || this.#retireTimer || !this.#overlay.pending) return;
    const wait = this.#overlayCheckedAtMs + OVERLAY_CHECK_INTERVAL_MS - Date.now();
    if (wait > 0) {
      this.#retireTimer = setTimeout(() => {
        this.#retireTimer = undefined;
        void this.#retireOverlay();
      }, wait);
      this.#retireTimer.unref();
      return;
    }
    this.#retiringOverlay = true;
    this.#retireOverlayRequested = false;
    try {
      await this.#overlay.retireAfterReadback();
    } catch {
      /* Keep live metadata until committed readback can be verified. */
    } finally {
      this.#retiringOverlay = false;
      this.#overlayCheckedAtMs = Date.now();
      if (this.#retireOverlayRequested) {
        this.#retireOverlayRequested = false;
        void this.#retireOverlay();
      }
    }
  }
}

function timingSummary(timings: readonly IndexRunTiming[]): IndexingStatus['timing'] {
  if (!timings.length) return { samples: 0 };
  const durations = timings.map((timing) => timing.durationMs);
  return {
    samples: durations.length,
    averageDurationMs: Math.round(durations.reduce((total, value) => total + value, 0) / durations.length),
    lastDurationMs: durations[0]!,
    longestDurationMs: Math.max(...durations),
  };
}

function indexScopeLabel(scope: IndexScope): string {
  return {
    all: 'Everything',
    applications: 'Apps',
    commands: 'Commands',
    files: 'Files',
    directories: 'Folders',
  }[scope];
}

function formatTimeout(value: number): string {
  if (value < 1_000) return `${value} ms`;
  if (value < 60_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')} seconds`;
  return `${(value / 60_000).toFixed(1).replace(/\.0$/, '')} minutes`;
}

export function indexTimeoutMs(maxCpuPercent = 100, unlimited = false): number {
  const boundedCpu = Math.min(100, Math.max(5, maxCpuPercent));
  const resourceAdjusted =
    boundedCpu >= 25
      ? COMMANDER_INDEX_TIMEOUT_MS
      : Math.min(COMMANDER_MAX_INDEX_TIMEOUT_MS, Math.ceil((COMMANDER_INDEX_TIMEOUT_MS * 25) / boundedCpu));
  return unlimited ? COMMANDER_MAX_INDEX_TIMEOUT_MS : resourceAdjusted;
}

export function indexRecordToSearchItem(record: IndexRecord): SearchItem {
  return {
    id: indexedItemId(record.kind, record.path),
    title: record.name,
    subtitle: record.path,
    kind: record.kind,
    keywords: [record.kind, path.extname(record.name).replace(/^\./, ''), record.parent].filter(Boolean),
    icon: record.kind,
    path: record.path,
    favourite: false,
    actions: pathActions(record.kind),
  };
}

export function indexedItemId(kind: IndexKind, itemPath: string): string {
  return `index:${kind}:${Buffer.from(itemPath, 'utf8').toString('base64url')}`;
}

export function decodeIndexedItemId(itemId: string): { kind: IndexKind; path: string } | undefined {
  const match = /^index:(application|file|directory):([A-Za-z0-9_-]+)$/.exec(itemId);
  if (!match) return undefined;
  const kind = match[1] as IndexKind;
  try {
    const itemPath = Buffer.from(match[2]!, 'base64url').toString('utf8');
    if (!path.isAbsolute(itemPath) || itemPath.includes('\0')) return undefined;
    return { kind, path: itemPath };
  } catch {
    return undefined;
  }
}

function pathAndAncestors(value: string): string[] {
  const paths = [value];
  for (let parent = path.dirname(value); parent !== paths.at(-1); parent = path.dirname(parent))
    paths.push(parent);
  return paths;
}

function expandRoot(value: string): string {
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2));
  return path.resolve(value);
}

/**
 * `/` means every eligible mounted volume on macOS, not merely the files that
 * happened to be one directory below /Applications. Each source stays on its
 * own filesystem in the Rust walker, avoiding duplicate traversal through
 * mount points while still covering external disks explicitly.
 */
async function indexRoots(platform: Platform, roots: readonly string[]): Promise<string[]> {
  const expanded = roots.map(expandRoot);
  if (platform !== 'macos' || !expanded.some((root) => path.resolve(root) === path.parse(root).root))
    return existingDirectories(expanded);
  return existingDirectories([...expanded, ...(await mountedVolumeRoots())]);
}

async function mountedVolumeRoots(): Promise<string[]> {
  try {
    const entries = await readdir('/Volumes', { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => path.join('/Volumes', entry.name));
  } catch {
    return [];
  }
}

async function existingDirectories(values: string[]): Promise<string[]> {
  const unique = [
    ...new Set(
      values.map((value) => {
        const resolved = path.resolve(value);
        return process.platform === 'darwin' && isWithin(resolved, '/System/Volumes/Data')
          ? path.join('/', path.relative('/System/Volumes/Data', resolved))
          : resolved;
      }),
    ),
  ];
  const existing = await Promise.all(
    unique.map(async (value) => {
      try {
        await access(value);
        return await realpath(value);
      } catch {
        return undefined;
      }
    }),
  );
  return existing.filter((value): value is string => Boolean(value));
}

function mergeApplications(indexed: SearchItem[], fallback: SearchItem[]): SearchItem[] {
  const paths = new Set<string>();
  return [...indexed, ...fallback]
    .map((item) => {
      const prefix = '/System/Volumes/Data';
      if (process.platform !== 'darwin' || !item.path?.startsWith(`${prefix}/`)) return item;
      const itemPath = item.path.slice(prefix.length);
      return {
        ...item,
        path: itemPath,
        subtitle: itemPath,
        id: item.id.startsWith('index:') ? indexedItemId('application', itemPath) : `app:${itemPath}`,
      };
    })
    .filter((item) => {
      const key = item.path ?? item.id;
      if (paths.has(key)) return false;
      paths.add(key);
      return true;
    });
}

export function applicationBundleRoot(changed: string): string {
  const parts = path.resolve(changed).split(path.sep);
  const bundle = parts.findIndex((part) => part.toLowerCase().endsWith('.app'));
  return bundle < 0 ? path.resolve(changed) : parts.slice(0, bundle + 1).join(path.sep);
}

function isApplicationBundleChange(changed: string): boolean {
  return /\.app(?:[\\/]|$)/iu.test(changed);
}

function isApplicationCatalogChange(changed: string): boolean {
  return (
    /\.app(?:[\\/]|$)|\.(?:desktop|exe)$/iu.test(changed) ||
    /(?:^|[\\/])(?:Applications|Volumes)(?:[\\/]|$)/iu.test(changed)
  );
}

function isWithin(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  );
}

export function collapsePaths(paths: readonly string[]): string[] {
  const result: string[] = [];
  for (const candidate of [...new Set(paths.map((value) => path.resolve(value)))].sort(
    (a, b) => a.length - b.length,
  )) {
    if (!result.some((root) => isWithin(candidate, root))) result.push(candidate);
  }
  return result;
}

/** The settings that decide what the index holds, as opposed to how it is kept. */
function indexContentKey(settings: IndexingSettings): string {
  return JSON.stringify({
    enabled: settings.enabled,
    roots: settings.roots.map(expandRoot),
    respectGitIgnore: settings.respectGitIgnore,
    includeHidden: settings.includeHidden,
    customIgnores: settings.customIgnores,
    maxEntries: settings.maxEntries,
  });
}

/**
 * Identifies the index content a snapshot was built for. Timeouts, schedules,
 * resource limits and live-update timing are left out, as are mounted volumes:
 * changing those never invalidates what is already indexed.
 */
export function indexContentFingerprint(settings: IndexingSettings): string {
  return createHash('sha256')
    .update(JSON.stringify({ version: 2, content: indexContentKey(settings) }))
    .digest('hex');
}

function liveUpdateSettings(settings: IndexingSettings): IndexingLiveUpdateSettings {
  return settings.liveUpdates ?? DEFAULT_INDEXING_LIVE_UPDATES;
}

function parseChangeCheckpoint(value: unknown): ChangeCheckpoint | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<ChangeCheckpoint>;
  if (
    candidate.version !== CHANGE_CHECKPOINT_VERSION ||
    typeof candidate.fingerprint !== 'string' ||
    !Number.isSafeInteger(candidate.eventId) ||
    (candidate.eventId ?? 0) <= 0 ||
    typeof candidate.reconciled !== 'boolean' ||
    !Array.isArray(candidate.volumes)
  )
    return undefined;
  const volumes = candidate.volumes.flatMap((volume: Partial<JournalVolume>) =>
    volume &&
    typeof volume.path === 'string' &&
    path.isAbsolute(volume.path) &&
    typeof volume.device === 'number' &&
    (volume.uuid === null || typeof volume.uuid === 'string')
      ? [{ path: volume.path, device: volume.device, uuid: volume.uuid }]
      : [],
  );
  return {
    version: CHANGE_CHECKPOINT_VERSION,
    fingerprint: candidate.fingerprint,
    eventId: candidate.eventId!,
    reconciled: candidate.reconciled,
    ...(typeof candidate.reason === 'string' ? { reason: candidate.reason } : {}),
    volumes,
  };
}

function isDue(status: IndexStatus, kind: IndexKind, minutes: number, now: number): boolean {
  const last = status.kinds.find((candidate) => candidate.kind === kind)?.lastIndexedAtMs;
  return last === undefined || now - last >= minutes * 60_000;
}

function emptyKindStatuses(): IndexingStatus['kinds'] {
  return [
    { kind: 'application', count: 0 },
    { kind: 'file', count: 0 },
    { kind: 'directory', count: 0 },
  ];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Filesystem indexing failed';
}
