import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type IndexingSettings } from '@commander/protocol';
import type { IndexConfiguration, IndexRecord } from '@commander/filesystem-indexer';
import type {
  FileChangeBatch,
  FileChangeJournalStart,
  FileChangeOptions,
  JournalVolume,
} from './filesystemChanges.js';
import {
  AUTOMATIC_RETRY_BASE_MS,
  CHANGE_CHECKPOINT_FILE,
  indexContentFingerprint,
  IndexingService,
} from './indexing.js';

const { observers, writeIndex, readStatus } = vi.hoisted(() => ({
  observers: [] as ScriptedObserver[],
  writeIndex: vi.fn(),
  readStatus: vi.fn(),
}));

interface ScriptedObserver {
  changed(): void;
  unavailable(): void;
  batches: FileChangeBatch[];
  closed: boolean;
  options: FileChangeOptions;
  instance: {
    journalStarted: ((start: FileChangeJournalStart) => void) | undefined;
    journalVolumes: ((volumes: JournalVolume[]) => void) | undefined;
    journalFailed: (() => void) | undefined;
  };
}

// Metadata answers come from the real disk, like the Rust observer's: an
// existing `.app` directory is an application, anything else is absent.
async function observe(_configuration: IndexConfiguration, paths: string[]) {
  return {
    observations: await Promise.all(
      paths.map(async (itemPath) => {
        const entry = await lstat(itemPath).catch(() => undefined);
        if (!entry) return { path: itemPath, descend: false };
        const application = entry.isDirectory() && itemPath.endsWith('.app');
        const record: IndexRecord = {
          path: itemPath,
          name: application ? path.basename(itemPath, '.app') : path.basename(itemPath),
          parent: path.dirname(itemPath),
          kind: application ? 'application' : entry.isDirectory() ? 'directory' : 'file',
          score: 0,
        };
        return { path: itemPath, record, descend: false };
      }),
    ),
  };
}

vi.mock('@commander/filesystem-indexer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@commander/filesystem-indexer')>()),
  FileSystemIndexerClient: class {
    query = vi.fn(async () => ({ records: [] }));
    catalogue = vi.fn(async () => ({ records: [] }));
    status = readStatus;
    readPolicy = vi.fn(async () => undefined);
    observe = vi.fn(observe);
    // Nothing is ever committed in these scenarios, so live entries stay.
    readback = vi.fn(async (paths: string[]) => ({
      entries: paths.map((itemPath) => ({ path: itemPath, records: [], hasDescendants: false })),
    }));
    listChildren = vi.fn(async () => ({ paths: [] }));
    invalidateInventoryPaths = vi.fn(async () => undefined);
    index = writeIndex;
    close = vi.fn(async () => undefined);
  },
}));

vi.mock('./filesystemChanges.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./filesystemChanges.js')>()),
  FileChangeObserver: class {
    readonly #script: ScriptedObserver;
    journalStarted: ((start: FileChangeJournalStart) => void) | undefined;
    journalVolumes: ((volumes: JournalVolume[]) => void) | undefined;
    journalFailed: (() => void) | undefined;
    constructor(options: FileChangeOptions, changed: () => void, unavailable: () => void) {
      this.#script = { changed, unavailable, batches: [], closed: false, options, instance: this };
      observers.push(this.#script);
    }
    take(): Promise<FileChangeBatch> {
      return Promise.resolve(this.#script.batches.shift() ?? batch({}));
    }
    settled(): Promise<void> {
      return Promise.resolve();
    }
    close(): Promise<void> {
      this.#script.closed = true;
      return Promise.resolve();
    }
  },
}));

function batch(values: Partial<FileChangeBatch>): FileChangeBatch {
  return {
    paths: [],
    applicationPaths: [],
    applicationsLost: false,
    inventoryPaths: [],
    inventoryLostEvents: false,
    fullReconciliation: false,
    volumesChanged: false,
    eventId: null,
    historyDone: false,
    ...values,
  };
}

async function deliver(values: Partial<FileChangeBatch>): Promise<void> {
  // The service subscribes asynchronously, after resolving its roots.
  await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
  const observer = observers.at(-1)!;
  observer.batches.push(batch(values));
  observer.changed();
}

const report = (status: unknown) => ({ durationMs: 1, completedAtMs: Date.now(), resources: {}, status });

async function fixture(
  platform: 'macos' | 'linux' = 'macos',
  indexedAgoMs = 0,
  options: { root?: string; indexing?: (root: string) => Partial<IndexingSettings> } = {},
) {
  const root =
    options.root ?? (await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-live-apps-'))));
  const settings = {
    ...DEFAULT_SETTINGS,
    indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root], ...options.indexing?.(root) },
  };
  const status = {
    schemaVersion: 4,
    totalRecords: 0,
    databaseSizeBytes: 100,
    configurationFingerprints: { 'filesystem:': indexContentFingerprint(settings.indexing) },
    kinds: ['application', 'file', 'directory'].map((kind) => ({
      kind,
      count: 0,
      lastIndexedAtMs: Date.now() - indexedAgoMs,
    })),
  };
  readStatus.mockResolvedValue(status);
  let applications: { path?: string }[] = [];
  const service = new IndexingService({
    binaryPath: '/mock/indexer',
    platform,
    databasePath: path.join(root, 'state', 'index.sqlite3'),
    applicationRoots: [root],
    settings,
    callbacks: {
      applications: (items) => {
        applications = items;
      },
      commands: () => 0,
    },
  });
  return {
    root,
    status,
    service,
    checkpointPath: path.join(root, 'state', CHANGE_CHECKPOINT_FILE),
    fingerprint: indexContentFingerprint(settings.indexing),
    applicationPaths: () => applications.map((item) => item.path),
    async cleanup() {
      await service.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

// One full scan saves applications and then files and folders: count the latter.
const fullScans = () =>
  writeIndex.mock.calls.filter(
    ([configuration]) =>
      !configuration.changedPaths && configuration.pruneSourcePrefixes?.includes('filesystem:'),
  );

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  observers.length = 0;
});

describe('instant application catalogue updates', () => {
  it('shows an app dragged out of a newly mounted disk image although the full rescan times out', async () => {
    // Regression (12 Dec 2026): a DMG mount requested full reconciliation;
    // that rescan was killed by a 60-second custom timeout, and the app copied
    // into /Applications in the meantime never reached search.
    const live = await fixture();
    writeIndex.mockImplementation(async (configuration: IndexConfiguration) => {
      if (!configuration.changedPaths) throw new Error('Filesystem indexer request timed out after 60000ms');
      return report(live.status);
    });
    try {
      await live.service.initialize();
      const installed = path.join(live.root, 'Grok Build.app');
      await mkdir(path.join(installed, 'Contents'), { recursive: true });
      await deliver({
        fullReconciliation: true,
        volumesChanged: true,
        paths: [installed],
        applicationPaths: [installed],
      });
      await vi.waitFor(() => expect(live.applicationPaths()).toContain(installed), { timeout: 2000 });
      // The rescan was attempted and failed, and the app is still listed.
      await vi.waitFor(() =>
        expect(writeIndex.mock.calls.some(([configuration]) => !configuration.changedPaths)).toBe(true),
      );
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(installed)),
        ).toBe(true),
      );
      expect(live.applicationPaths()).toContain(installed);
    } finally {
      await live.cleanup();
    }
  });

  it('finds an app installed or removed without any native event within one scheduling tick', async () => {
    const live = await fixture();
    writeIndex.mockResolvedValue(report(live.status));
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'Date'] });
    try {
      await live.service.initialize();
      const silent = path.join(live.root, 'Silent.app');
      const managed = path.join(live.root, 'Setapp', 'Managed.app');
      await mkdir(silent);
      await mkdir(managed, { recursive: true });
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() =>
        expect(live.applicationPaths()).toEqual(expect.arrayContaining([silent, managed])),
      );
      await rm(silent, { recursive: true });
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(live.applicationPaths()).not.toContain(silent));
      expect(live.applicationPaths()).toContain(managed);
    } finally {
      await live.cleanup();
    }
  });

  it('sweeps the application folders when a subscription replaced or lost events', async () => {
    const live = await fixture();
    writeIndex.mockResolvedValue(report(live.status));
    try {
      await live.service.initialize();
      const missed = path.join(live.root, 'Missed.app');
      await mkdir(missed);
      await deliver({ applicationsLost: true });
      await vi.waitFor(() => expect(live.applicationPaths()).toContain(missed), { timeout: 2000 });
    } finally {
      await live.cleanup();
    }
  });
});

describe('index writer availability', () => {
  it('backs off a scheduled full scan that keeps timing out instead of restarting it every minute', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'Date'] });
    // Due for its periodic refresh, as on a Mac whose last full scan finished days ago.
    const live = await fixture('linux', 7 * 60 * 60_000);
    writeIndex.mockRejectedValue(new Error('Filesystem indexer request timed out after 60000ms'));
    try {
      const started = vi.spyOn(live.service, 'start');
      const scopes = () => started.mock.calls.map(([scope]) => scope);
      await live.service.initialize();
      await vi.waitFor(() => expect(scopes()).toEqual(['all']));
      const ticks: Record<string, number[]> = { all: [], applications: [] };
      for (let minute = 1; minute <= 10; minute++) {
        // Each tick reads status, then decides synchronously; waiting for that
        // read keeps the fake clock from outrunning the tick's real file I/O.
        const reads = readStatus.mock.calls.length;
        const before = started.mock.calls.length;
        await vi.advanceTimersByTimeAsync(AUTOMATIC_RETRY_BASE_MS);
        // A busy test run can take longer than waitFor's default second.
        await vi.waitFor(() => expect(readStatus.mock.calls.length).toBeGreaterThan(reads), {
          timeout: 10_000,
        });
        for (const scope of scopes().slice(before)) ticks[scope]?.push(minute);
      }
      // Without backoff every one-minute tick restarted it: 11 doomed scans.
      // With 1, 2 and 4 minute retries it reruns at minutes 1, 3 and 7.
      expect(ticks.all).toEqual([1, 3, 7]);
      // Meanwhile the much smaller app reconciliation is tried on its own
      // between them, with its own backoff because it fails here too.
      expect(ticks.applications).toEqual([2, 4, 6, 10]);
      started.mockClear();
      // An explicit Index command is never held back by scheduling backoff.
      const writes = writeIndex.mock.calls.length;
      await expect(live.service.start('all')).rejects.toThrow('timed out');
      expect(writeIndex.mock.calls.length).toBeGreaterThan(writes);
    } finally {
      await live.cleanup();
    }
  }, 30_000);

  it('retries a full scan that timed out after saving progress after the base delay', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'Date'] });
    const live = await fixture('linux', 7 * 60 * 60_000);
    // Each attempt saves progress, which the next one continues from.
    writeIndex.mockImplementation(async (configuration: IndexConfiguration, _timeout, onProgress) => {
      const sourceId = configuration.sources[0]?.id ?? 'source';
      onProgress?.({ sourceId, root: '/', processed: 500, indexed: 500, skipped: 0, errors: 0 });
      throw new Error('Filesystem indexer request timed out after 60000ms');
    });
    try {
      const started = vi.spyOn(live.service, 'start');
      const scopes = () => started.mock.calls.map(([scope]) => scope);
      await live.service.initialize();
      await vi.waitFor(() => expect(scopes()).toEqual(['all']));
      const ticks: number[] = [];
      for (let minute = 1; minute <= 6; minute++) {
        const reads = readStatus.mock.calls.length;
        const before = started.mock.calls.length;
        await vi.advanceTimersByTimeAsync(AUTOMATIC_RETRY_BASE_MS);
        await vi.waitFor(() => expect(readStatus.mock.calls.length).toBeGreaterThan(reads), {
          timeout: 10_000,
        });
        if (scopes().slice(before).includes('all')) ticks.push(minute);
      }
      // No doubling: a timeout that kept progress is not a failure to repeat.
      expect(ticks).toEqual([1, 2, 3, 4, 5, 6]);
    } finally {
      await live.cleanup();
    }
  }, 30_000);

  it('retries a failed path delta instead of dropping its changes', async () => {
    const live = await fixture('linux');
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'Date'] });
    writeIndex
      .mockRejectedValueOnce(new Error('Filesystem indexer request timed out after 60000ms'))
      .mockResolvedValue(report(live.status));
    try {
      await live.service.initialize();
      const changed = path.join(live.root, 'report.txt');
      await deliver({ paths: [changed] });
      await vi.waitFor(() => expect(writeIndex).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() => expect(writeIndex).toHaveBeenCalledTimes(2));
      expect(writeIndex.mock.calls[1]![0].changedPaths).toEqual([changed]);
    } finally {
      await live.cleanup();
    }
  });
});

describe('live updates from the macOS change journal', () => {
  it('indexes only a newly mounted volume, with the full-scan timeout, and saves live changes with their own', async () => {
    // Regression (12 Dec 2026): mounting any disk, even an installer image,
    // rescanned every indexed disk.
    let volume = '';
    const live = await fixture('macos', 0, {
      indexing: (root) => {
        volume = `${root}-volume`;
        return {
          roots: [root, volume],
          customTimeoutMs: 300_000,
          liveUpdates: { enabled: true, delayMs: 750, timeoutMs: 4_000 },
        };
      },
    });
    writeIndex.mockResolvedValue(report(live.status));
    try {
      await live.service.initialize();
      await mkdir(volume);
      await deliver({ volumesChanged: true });
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(volume)),
        ).toBe(true),
      );
      const mounted = writeIndex.mock.calls.find(([configuration]) =>
        configuration.changedPaths?.includes(volume),
      )!;
      expect(mounted[0].changedPaths).toEqual([volume]);
      expect(mounted[1]).toBe(300_000);
      const changed = path.join(live.root, 'notes.txt');
      await deliver({ paths: [changed] });
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(changed)),
        ).toBe(true),
      );
      expect(
        writeIndex.mock.calls.find(([configuration]) => configuration.changedPaths?.includes(changed))![1],
      ).toBe(4_000);
      expect(fullScans()).toEqual([]);
    } finally {
      await live.cleanup();
      await rm(volume, { recursive: true, force: true });
    }
  });

  it('indexes a configured root on a drive mounted outside every watched path within one tick', async () => {
    let volume = '';
    const live = await fixture('macos', 0, {
      indexing: (root) => {
        volume = `${root}-unplugged`;
        return { roots: [root, volume] };
      },
    });
    writeIndex.mockResolvedValue(report(live.status));
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'Date'] });
    try {
      await live.service.initialize();
      await mkdir(volume);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(volume)),
        ).toBe(true),
      );
      expect(fullScans()).toEqual([]);
    } finally {
      await live.cleanup();
      await rm(volume, { recursive: true, force: true });
    }
  });

  it('stops polling the application folders once the journal is streaming', async () => {
    const live = await fixture();
    writeIndex.mockResolvedValue(report(live.status));
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'Date'] });
    try {
      await live.service.initialize();
      await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
      observers.at(-1)!.instance.journalStarted?.({ currentEventId: 500, replaying: false, volumes: [] });
      expect((await live.service.status()).liveUpdates).toMatchObject({
        mode: 'journal',
        caughtUpAtMs: expect.any(Number),
      });
      const silent = path.join(live.root, 'Silent.app');
      await mkdir(silent);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(live.applicationPaths()).not.toContain(silent);
      // The journal's own event is what lists it.
      await deliver({ paths: [silent], applicationPaths: [silent], eventId: 501 });
      await vi.waitFor(() => expect(live.applicationPaths()).toContain(silent));
    } finally {
      await live.cleanup();
    }
  });

  it('catches up from the saved journal position on the next launch instead of rescanning', async () => {
    const first = await fixture();
    writeIndex.mockResolvedValue(report(first.status));
    const changed = path.join(first.root, 'report.txt');
    try {
      await first.service.initialize();
      await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
      expect(observers.at(-1)!.options.journal).toMatchObject({ since: null });
      // No saved position yet: one full scan establishes the baseline.
      observers.at(-1)!.instance.journalStarted?.({
        currentEventId: 500,
        replaying: false,
        volumes: [{ path: '/', device: 1, uuid: 'BOOT' }],
      });
      expect((await first.service.status()).fullScanReason).toContain('no record');
      await vi.waitFor(() => expect(fullScans()).toHaveLength(1));
      await deliver({ paths: [changed], eventId: 640 });
      await vi.waitFor(
        async () =>
          expect(JSON.parse(await readFile(first.checkpointPath, 'utf8'))).toMatchObject({
            eventId: 640,
            reconciled: true,
            fingerprint: first.fingerprint,
            volumes: [{ path: '/', device: 1, uuid: 'BOOT' }],
          }),
        { timeout: 5_000, interval: 100 },
      );
    } finally {
      await first.service.close();
    }
    writeIndex.mockClear();
    observers.length = 0;
    const second = await fixture('macos', 0, { root: first.root });
    writeIndex.mockResolvedValue(report(second.status));
    try {
      await second.service.initialize();
      await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
      expect(observers.at(-1)!.options.journal).toMatchObject({ since: 640 });
      observers.at(-1)!.instance.journalStarted?.({
        currentEventId: 900,
        replaying: true,
        volumes: [{ path: '/', device: 1, uuid: 'BOOT' }],
      });
      await deliver({ paths: [changed], eventId: 900, historyDone: true });
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(changed)),
        ).toBe(true),
      );
      const status = await second.service.status();
      expect(status.fullScanReason).toBeUndefined();
      expect(status.liveUpdates).toMatchObject({ mode: 'journal', caughtUpAtMs: expect.any(Number) });
      expect(fullScans()).toEqual([]);
    } finally {
      await second.cleanup();
    }
  });

  it('saves changes taken over by an owed full scan that times out', async () => {
    const live = await fixture();
    const changed = path.join(live.root, 'report.txt');
    // Every full scan times out, as a whole-disk scan does under a short full-scan timeout.
    writeIndex.mockImplementation(async (configuration) => {
      if (!configuration.changedPaths) throw new Error('Filesystem indexer request timed out after 300000ms');
      return report(live.status);
    });
    try {
      await live.service.initialize();
      // Events were lost, so a full scan is owed; this change arrived with them.
      await deliver({ paths: [changed], fullReconciliation: true, eventId: 700 });
      await vi.waitFor(() =>
        expect(writeIndex.mock.calls.some(([configuration]) => !configuration.changedPaths)).toBe(true),
      );
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(changed)),
        ).toBe(true),
      );
      expect((await live.service.status()).fullScanReason).toContain('without the paths');
    } finally {
      await live.cleanup();
    }
  });

  it('saves the journal position up to the oldest change still being saved on a busy Mac', async () => {
    const live = await fixture();
    const saved = path.join(live.root, 'saved.txt');
    const slow = path.join(live.root, 'slow.txt');
    let finishSlow: (() => void) | undefined;
    writeIndex.mockImplementation((configuration) =>
      configuration.changedPaths?.includes(slow)
        ? new Promise((resolve) => (finishSlow = () => resolve(report(live.status))))
        : Promise.resolve(report(live.status)),
    );
    const checkpoint = async () =>
      JSON.parse(await readFile(live.checkpointPath, 'utf8')) as { eventId: number };
    try {
      await live.service.initialize();
      await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
      observers.at(-1)!.instance.journalStarted?.({
        currentEventId: 500,
        replaying: false,
        volumes: [{ path: '/', device: 1, uuid: 'BOOT' }],
      });
      await vi.waitFor(() => expect(fullScans()).toHaveLength(1));
      await vi.waitFor(async () => expect((await checkpoint()).eventId).toBe(500), {
        timeout: 5_000,
        interval: 100,
      });
      // One change is saved while a later one is still being written: the
      // service is never idle, yet the saved change is checkpointed.
      await deliver({ paths: [saved], eventId: 600 });
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(saved)),
        ).toBe(true),
      );
      await deliver({ paths: [slow], eventId: 700 });
      await vi.waitFor(() => expect(finishSlow).toBeDefined());
      await vi.waitFor(async () => expect((await checkpoint()).eventId).toBe(600), {
        timeout: 5_000,
        interval: 100,
      });
      // It never moves past the change that is still unsaved.
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      expect((await checkpoint()).eventId).toBe(600);
      finishSlow!();
      await vi.waitFor(async () => expect((await checkpoint()).eventId).toBe(700), {
        timeout: 5_000,
        interval: 100,
      });
    } finally {
      await live.cleanup();
    }
  }, 20_000);

  it('indexes a volume afresh when its journal was reset, and rescans everything when the startup disk’s was', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-live-apps-')));
    const volume = `${root}-volume`;
    await mkdir(volume);
    const indexing = () => ({ roots: [root, volume] });
    const fingerprint = indexContentFingerprint({ ...DEFAULT_SETTINGS.indexing, roots: [root, volume] });
    await mkdir(path.join(root, 'state'), { recursive: true });
    const saved = {
      version: 1,
      fingerprint,
      eventId: 100,
      reconciled: true,
      volumes: [
        { path: '/', device: 1, uuid: 'BOOT' },
        { path: volume, device: 9, uuid: 'BEFORE' },
      ],
    };
    await writeFile(path.join(root, 'state', CHANGE_CHECKPOINT_FILE), JSON.stringify(saved));
    const live = await fixture('macos', 0, { root, indexing });
    writeIndex.mockResolvedValue(report(live.status));
    try {
      await live.service.initialize();
      await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
      expect(observers.at(-1)!.options.journal).toMatchObject({ since: 100 });
      observers.at(-1)!.instance.journalStarted?.({
        currentEventId: 200,
        replaying: true,
        volumes: [
          { path: '/', device: 1, uuid: 'BOOT' },
          { path: volume, device: 9, uuid: 'AFTER' },
        ],
      });
      await vi.waitFor(() =>
        expect(
          writeIndex.mock.calls.some(([configuration]) => configuration.changedPaths?.includes(volume)),
        ).toBe(true),
      );
      expect(fullScans()).toEqual([]);
    } finally {
      await live.service.close();
    }
    writeIndex.mockClear();
    observers.length = 0;
    await writeFile(path.join(root, 'state', CHANGE_CHECKPOINT_FILE), JSON.stringify(saved));
    const reset = await fixture('macos', 0, { root, indexing });
    // The owed full scan is still running when its reason is read.
    writeIndex.mockImplementation(async (configuration: IndexConfiguration) =>
      configuration.changedPaths ? report(reset.status) : new Promise(() => undefined),
    );
    try {
      await reset.service.initialize();
      await vi.waitFor(() => expect(observers.length).toBeGreaterThan(0));
      observers.at(-1)!.instance.journalStarted?.({
        currentEventId: 200,
        replaying: true,
        volumes: [
          { path: '/', device: 1, uuid: 'ERASED' },
          { path: volume, device: 9, uuid: 'BEFORE' },
        ],
      });
      await vi.waitFor(() =>
        expect(writeIndex.mock.calls.some(([configuration]) => !configuration.changedPaths)).toBe(true),
      );
      expect((await reset.service.status()).fullScanReason).toContain('startup disk');
    } finally {
      await reset.cleanup();
      await rm(volume, { recursive: true, force: true });
    }
  });
});
