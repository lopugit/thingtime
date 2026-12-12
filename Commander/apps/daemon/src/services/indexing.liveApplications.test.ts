import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@commander/protocol';
import type { IndexConfiguration, IndexRecord } from '@commander/filesystem-indexer';
import type { FileChangeBatch } from './filesystemChanges.js';
import { AUTOMATIC_RETRY_BASE_MS, IndexingService } from './indexing.js';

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
    constructor(_options: unknown, changed: () => void, unavailable: () => void) {
      this.#script = { changed, unavailable, batches: [], closed: false };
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

async function fixture(platform: 'macos' | 'linux' = 'macos', indexedAgoMs = 0) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-live-apps-')));
  const settings = { ...DEFAULT_SETTINGS, indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root] } };
  const status = {
    schemaVersion: 4,
    totalRecords: 0,
    databaseSizeBytes: 100,
    configurationFingerprints: {
      'filesystem:': createHash('sha256')
        .update(JSON.stringify({ settings: settings.indexing, roots: [root] }))
        .digest('hex'),
    },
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
    applicationPaths: () => applications.map((item) => item.path),
    async cleanup() {
      await service.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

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
        await vi.waitFor(() => expect(readStatus.mock.calls.length).toBeGreaterThan(reads));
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
  });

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
