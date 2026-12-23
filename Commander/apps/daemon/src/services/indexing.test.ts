import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@commander/protocol';
import type { IndexConfiguration, IndexRecord, QueryRequest } from '@commander/filesystem-indexer';
import {
  decodeIndexedItemId,
  indexedItemId,
  indexRecordToSearchItem,
  indexContentFingerprint,
  indexTimeoutMs,
  IndexingService,
} from './indexing.js';

const {
  queryIndex,
  readCatalogue,
  readStatus,
  writeIndex,
  fallbackApps,
  readPolicy,
  observePaths,
  readback,
} = vi.hoisted(() => ({
  queryIndex: vi.fn(),
  readCatalogue: vi.fn(),
  readStatus: vi.fn(),
  writeIndex: vi.fn(),
  fallbackApps: vi.fn(),
  readPolicy: vi.fn(async () => undefined),
  observePaths: vi.fn(),
  readback: vi.fn(),
}));
vi.mock('@commander/filesystem-indexer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@commander/filesystem-indexer')>()),
  FileSystemIndexerClient: class {
    query = queryIndex;
    catalogue = readCatalogue;
    status = readStatus;
    readPolicy = readPolicy;
    observe = observePaths;
    readback = readback;
    invalidateInventoryPaths = vi.fn(async () => undefined);
    index = writeIndex;
    close = vi.fn(async () => undefined);
  },
}));
vi.mock('./applications.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./applications.js')>()),
  discoverApplications: fallbackApps,
}));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('application candidate coverage', () => {
  const record = (name: string, kind: IndexRecord['kind']): IndexRecord => ({
    name,
    kind,
    path: `/test/${name}`,
    parent: '/test',
    score: 0,
  });

  it('reads ranked file pages without rescanning or imposing another result cap', async () => {
    queryIndex.mockImplementation(async ({ limit }: QueryRequest) => ({
      records: Array.from({ length: limit! }, (_, index) => record(`Recovery-${index}`, 'file')),
    }));
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 0 },
    });
    try {
      const items = await service.queryItems('recovery');
      expect(items).toHaveLength(160);
      expect(queryIndex).toHaveBeenCalledWith({
        query: 'recovery',
        kinds: ['file', 'directory'],
        limit: 160,
      });
      expect(await service.queryItems('magician', 1501)).toHaveLength(1501);
      await service.queryItems('recovery');
      expect(writeIndex).not.toHaveBeenCalled();
      expect(fallbackApps).not.toHaveBeenCalled();
      expect(readCatalogue).not.toHaveBeenCalled();
    } finally {
      await service.close();
    }
  });

  // Regression (24 Dec 2026): looking for apps walks the whole disk, and each
  // retry of a timed-out full scan did it again before continuing with files.
  it('looks for applications once per full scan, however often its file part is retried', async () => {
    readCatalogue.mockResolvedValue({ records: [] });
    const scanned: string[] = [];
    let timeouts = 2;
    writeIndex.mockImplementation(async (configuration: IndexConfiguration) => {
      const family = configuration.sources[0]!.id.split(':')[0]!;
      scanned.push(family);
      if (family === 'filesystem' && timeouts-- > 0) throw new Error('index timed out after 250 ms');
      return {
        completedAtMs: Date.now(),
        durationMs: 1,
        resources: {},
        status: { schemaVersion: 1, totalRecords: 0, kinds: [] },
      };
    });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 0 },
    });
    try {
      await expect(service.start('all')).rejects.toThrow('timed out');
      await expect(service.start('all')).rejects.toThrow('timed out');
      await service.start('all');
      expect(scanned).toEqual(['applications', 'filesystem', 'filesystem', 'filesystem']);
      await vi.waitFor(async () => expect((await service.status()).running).toEqual([]));
      await service.start('all');
      expect(scanned.slice(4)).toEqual(['applications', 'filesystem']);
    } finally {
      await service.close();
    }
  });

  it('keeps the complete application catalogue after every completed scan', async () => {
    const installed = record('Thingtime Recovery.app', 'application');
    const helpers = Array.from({ length: 1501 }, (_, index) => record(`Helper-${index}.app`, 'application'));
    readCatalogue.mockResolvedValue({ records: [installed, ...helpers] });
    writeIndex.mockResolvedValue({
      durationMs: 1,
      resources: {},
      status: { schemaVersion: 1, totalRecords: 5000, kinds: [] },
    });
    const applications = vi.fn();
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications, commands: () => 0 },
    });
    try {
      await service.start('applications');
      expect(applications).toHaveBeenLastCalledWith(
        expect.arrayContaining([indexRecordToSearchItem(installed)]),
      );
      expect(applications.mock.lastCall![0]).toHaveLength(1502);
      expect(readCatalogue).toHaveBeenCalledWith(['application'], 'applications:', ['applications:/']);
      await vi.waitFor(async () => expect((await service.status()).running).toEqual([]));
      // A committed deletion is reflected without merging an independent scan.
      readCatalogue.mockResolvedValue({ records: helpers });
      await service.start('applications');
      expect(applications.mock.lastCall![0]).toHaveLength(1501);
      expect(fallbackApps).not.toHaveBeenCalled();
    } finally {
      await service.close();
    }
  });

  it('loads a fresh saved catalogue on launch without starting indexing', async () => {
    const persistedIndexTime = Date.now() - 60_000;
    readCatalogue.mockResolvedValue({ records: [record('Thingtime Recovery', 'application')] });
    // Saved before live-update settings existed: the fingerprint then hashed
    // every setting and the mounted roots. That snapshot is still current.
    const { liveUpdates: _liveUpdates, ...legacySettings } = DEFAULT_SETTINGS.indexing;
    readStatus.mockResolvedValue({
      schemaVersion: 4,
      configurationFingerprints: {
        'filesystem:': createHash('sha256')
          .update(JSON.stringify({ settings: legacySettings, roots: ['/'] }))
          .digest('hex'),
      },
      totalRecords: 4503,
      kinds: ['application', 'file', 'directory'].map((kind) => ({
        kind,
        count: 1501,
        lastIndexedAtMs: persistedIndexTime,
      })),
    });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 0 },
    });
    try {
      expect(await service.initialize()).toEqual([expect.objectContaining({ title: 'Thingtime Recovery' })]);
      const restored = await service.status();
      expect(restored.countsCurrent).toBe(true);
      expect(restored.searchableRecords).toBe(3003); // saved files/folders plus the actual app catalogue
      expect(restored.lastIndexedAtMs).toBe(persistedIndexTime);
      expect(writeIndex).not.toHaveBeenCalled();
      expect(readPolicy).not.toHaveBeenCalled();
      expect(fallbackApps).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(readStatus).toHaveBeenCalledTimes(2));
      expect(writeIndex).not.toHaveBeenCalled();
      expect((await service.status()).running).toEqual([]);
    } finally {
      await service.close();
    }
  });
  it('starts cold application discovery through the Rust index', async () => {
    const applications = vi.fn();
    readStatus.mockResolvedValue({ schemaVersion: 4, kinds: [] });
    readCatalogue.mockResolvedValueOnce({ records: [] }).mockResolvedValue({
      records: [record('Cold Discovery', 'application')],
    });
    writeIndex.mockResolvedValue({
      completedAtMs: Date.now(),
      durationMs: 1,
      resources: {},
      status: { schemaVersion: 4, kinds: [] },
    });
    // An empty folder of its own: the shared temporary directory can hold
    // other tests' bundles, which the live application sweep would observe.
    const root = await mkdtemp(path.join(os.tmpdir(), 'commander-cold-discovery-'));
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      applicationRoots: [root],
      platform: 'macos',
      settings: { ...DEFAULT_SETTINGS, indexing: { ...DEFAULT_SETTINGS.indexing, enabled: false } },
      callbacks: { applications, commands: () => 0 },
    });
    try {
      expect(await service.initialize()).toEqual([]);
      await vi.waitFor(() =>
        expect(applications).toHaveBeenLastCalledWith([expect.objectContaining({ title: 'Cold Discovery' })]),
      );
      expect(writeIndex).toHaveBeenCalledTimes(1);
      expect(writeIndex.mock.calls[0]![0].sources).toEqual([
        expect.objectContaining({ kinds: ['application'] }),
      ]);
      expect(fallbackApps).not.toHaveBeenCalled();
    } finally {
      await service.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports a missing Mac indexer without falling back to a separate catalogue', async () => {
    const service = new IndexingService({
      binaryPath: undefined,
      platform: 'macos',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 0 },
    });
    try {
      expect(await service.initialize()).toEqual([]);
      expect((await service.status()).message).toContain('Reinstall Commander');
      await expect(service.start('applications')).rejects.toThrow('Reinstall Commander');
      expect(fallbackApps).not.toHaveBeenCalled();
    } finally {
      await service.close();
    }
  });
});

describe('filesystem index search item bridge', () => {
  it('maps a persistent file record to native open, reveal, copy, icon, and drag metadata', () => {
    const item = indexRecordToSearchItem({
      path: '/Users/test/Documents/report.pdf',
      name: 'report.pdf',
      parent: '/Users/test/Documents',
      kind: 'file',
      size: 42,
      score: 60_000,
    });
    expect(item).toMatchObject({
      title: 'report.pdf',
      subtitle: '/Users/test/Documents/report.pdf',
      kind: 'file',
      icon: 'file',
      path: '/Users/test/Documents/report.pdf',
      actions: [
        { id: 'open', title: 'Open', shortcut: '↵' },
        { id: 'show-in-finder', title: 'Show in Finder', shortcut: '⇧⌘R' },
        { id: 'copy-file', title: 'Copy', shortcut: '⌘C' },
        { id: 'copy-path', title: 'Copy Path', shortcut: '⇧⌘C' },
        { id: 'copy-name', title: 'Copy Name' },
        { id: 'move-to-trash', title: 'Move to Trash', shortcut: '⌘⌫', destructive: true },
        {
          id: 'delete',
          title: 'Delete Immediately…',
          shortcut: '⌥⌘⌫',
          destructive: true,
        },
      ],
    });
    expect(decodeIndexedItemId(item.id)).toEqual({
      kind: 'file',
      path: '/Users/test/Documents/report.pdf',
    });
  });

  it('uses a stable opaque ID and rejects malformed or relative paths', () => {
    expect(indexedItemId('directory', '/Users/test/Documents')).toBe(
      indexedItemId('directory', '/Users/test/Documents'),
    );
    expect(decodeIndexedItemId('index:file:bm90LXJlYWxseS1hYnNvbHV0ZQ')).toBeUndefined();
    expect(decodeIndexedItemId('index:unknown:abcd')).toBeUndefined();
  });
});

describe('filesystem index resource scheduling', () => {
  it('extends the isolated writer timeout for deliberately CPU-constrained scans', () => {
    expect(indexTimeoutMs(100)).toBe(90_000);
    expect(indexTimeoutMs(60)).toBe(90_000);
    expect(indexTimeoutMs(20)).toBe(112_500);
    expect(indexTimeoutMs(5)).toBe(450_000);
  });

  it('allows an unlimited whole-home scan to run for the full bounded indexing window', () => {
    expect(indexTimeoutMs(100, true)).toBe(15 * 60_000);
    expect(indexTimeoutMs(5, true)).toBe(15 * 60_000);
  });
});

describe('background scheduling and active search totals', () => {
  const current = () => ({
    schemaVersion: 4,
    totalRecords: 10,
    databaseSizeBytes: 1024,
    configurationFingerprints: {
      'filesystem:': indexContentFingerprint(DEFAULT_SETTINGS.indexing),
    },
    kinds: [
      { kind: 'application', count: 2, lastIndexedAtMs: Date.now() },
      { kind: 'file', count: 5, lastIndexedAtMs: Date.now() },
      { kind: 'directory', count: 3, lastIndexedAtMs: Date.now() },
    ],
  });

  it('counts actual catalogue apps and enabled commands, then immediately excludes disabled files', async () => {
    readCatalogue.mockResolvedValue({
      records: [{ name: 'one.app', kind: 'application', path: '/test/one.app', parent: '/test', score: 0 }],
    });
    readStatus.mockImplementation(async () => current());
    writeIndex.mockResolvedValue({
      durationMs: 1,
      completedAtMs: Date.now(),
      resources: {},
      status: current(),
    });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 4 },
    });
    try {
      await service.initialize();
      expect((await service.status()).searchableRecords).toBe(13); // one actual app, four commands, eight files/folders
      service.updateSettings({
        ...DEFAULT_SETTINGS,
        indexing: { ...DEFAULT_SETTINGS.indexing, enabled: false },
      });
      expect((await service.status()).searchableRecords).toBe(5);
      expect(await service.queryItems('anything')).toEqual([]);
      expect(await service.resolveItem(indexedItemId('file', '/test/old.txt'))).toBeUndefined();
    } finally {
      await service.close();
    }
  });

  it('reconciles due indexes in the background while queries use the independent reader', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000_000);
    readCatalogue.mockResolvedValue({ records: [] });
    const saved = current();
    saved.kinds = saved.kinds.map((kind) => ({
      ...kind,
      lastIndexedAtMs: Date.now() - 6 * 60 * 60_000 + 30_000,
    }));
    readStatus.mockResolvedValue(saved);
    let finish!: (report: unknown) => void;
    writeIndex.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    queryIndex.mockResolvedValue({ records: [] });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 4 },
    });
    try {
      await service.initialize();
      expect(writeIndex).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60_000);
      vi.useRealTimers();
      await vi.waitFor(() => expect(writeIndex).toHaveBeenCalledTimes(1));
      await expect(service.queryItems('still-searchable')).resolves.toEqual([]);
      expect((await service.status()).running).not.toEqual([]);
      finish({ durationMs: 1, completedAtMs: Date.now(), resources: {}, status: current() });
    } finally {
      await service.close();
    }
  });
});

describe('legacy snapshot adoption', () => {
  it('keeps filtered old files searchable without presenting unverified totals during the background refresh', async () => {
    readStatus.mockResolvedValue({
      schemaVersion: 3,
      totalRecords: 4_300_000,
      databaseSizeBytes: 100,
      kinds: [],
    });
    readCatalogue.mockResolvedValue({ records: [] });
    writeIndex.mockImplementation(() => new Promise(() => undefined));
    queryIndex.mockResolvedValue({ records: [] });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 4 },
    });
    try {
      await service.initialize();
      expect(readPolicy).toHaveBeenCalledWith(
        expect.objectContaining({
          sources: [expect.objectContaining({ id: 'filesystem:/', root: '/' })],
          customIgnores: DEFAULT_SETTINGS.indexing.customIgnores,
        }),
      );
      await service.queryItems('old-valid-file');
      expect(queryIndex).toHaveBeenCalledWith(expect.objectContaining({ query: 'old-valid-file' }));
      const status = await service.status();
      expect(status.countsCurrent).toBe(false);
      expect(status.searchableRecords).toBeUndefined();
    } finally {
      await service.close();
    }
  });

  it('searches a snapshot saved under other rules only through the current rules while it rebuilds', async () => {
    // Regression (12 Dec 2026): changing any setting, even a timeout, hid
    // every saved file from search until a full scan finished. Rules that do
    // change the index now filter the saved snapshot instead.
    readStatus.mockResolvedValue({
      schemaVersion: 4,
      totalRecords: 10,
      databaseSizeBytes: 100,
      configurationFingerprints: { 'filesystem:': 'known-old-settings' },
      kinds: ['application', 'file', 'directory'].map((kind) => ({
        kind,
        count: 2,
        lastIndexedAtMs: Date.now(),
      })),
    });
    readCatalogue.mockResolvedValue({ records: [] });
    queryIndex.mockResolvedValue({ records: [] });
    writeIndex.mockImplementation(() => new Promise(() => undefined));
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 4 },
    });
    try {
      await service.initialize();
      expect(readPolicy).toHaveBeenCalledWith(
        expect.objectContaining({
          sources: [expect.objectContaining({ id: 'filesystem:/', root: '/' })],
          customIgnores: DEFAULT_SETTINGS.indexing.customIgnores,
        }),
      );
      await service.queryItems('old-root-file');
      expect(queryIndex).toHaveBeenCalledWith(expect.objectContaining({ query: 'old-root-file' }));
      const status = await service.status();
      expect(status.countsCurrent).toBe(false);
      expect(status.searchableRecords).toBeUndefined();
      expect(status.fullScanReason).toBe('The index rules changed since the last full scan');
    } finally {
      await service.close();
    }
  });

  it('keeps searching the saved index when only timeouts, schedules or live-update timing change', async () => {
    readStatus.mockResolvedValue({
      schemaVersion: 4,
      totalRecords: 10,
      databaseSizeBytes: 100,
      configurationFingerprints: { 'filesystem:': indexContentFingerprint(DEFAULT_SETTINGS.indexing) },
      kinds: ['application', 'file', 'directory'].map((kind) => ({
        kind,
        count: 2,
        lastIndexedAtMs: Date.now(),
      })),
    });
    readCatalogue.mockResolvedValue({ records: [] });
    queryIndex.mockResolvedValue({
      records: [{ name: 'kept.txt', kind: 'file', path: '/test/kept.txt', parent: '/test', score: 0 }],
    });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 0 },
    });
    try {
      await service.initialize();
      writeIndex.mockClear();
      service.updateSettings({
        ...DEFAULT_SETTINGS,
        indexing: {
          ...DEFAULT_SETTINGS.indexing,
          customTimeoutMs: 300_000,
          refreshIntervalMinutes: 0,
          liveUpdates: { enabled: true, delayMs: 100, timeoutMs: 20_000 },
        },
      });
      expect(await service.queryItems('kept')).toEqual([expect.objectContaining({ title: 'kept.txt' })]);
      expect(writeIndex).not.toHaveBeenCalled();
      expect(readPolicy).not.toHaveBeenCalled();
      const status = await service.status();
      expect(status.countsCurrent).toBe(true);
      expect(status.fullScanReason).toBeUndefined();
      expect(status.automaticRefresh).toEqual({ applicationsMinutes: 0, filesystemMinutes: 0 });
      expect(status.liveUpdates).toMatchObject({ delayMs: 100, timeoutMs: 20_000 });
    } finally {
      await service.close();
    }
  });
});

describe('application namespace scheduling', () => {
  it('does not repeat a successful application refresh because old filesystem app rows have an older timestamp', async () => {
    const old = Date.now() - 7 * 60 * 60_000;
    const saved = {
      schemaVersion: 4,
      totalRecords: 10,
      databaseSizeBytes: 100,
      configurationFingerprints: {
        'filesystem:': indexContentFingerprint(DEFAULT_SETTINGS.indexing),
      },
      kinds: [
        { kind: 'application', count: 2, lastIndexedAtMs: old },
        { kind: 'file', count: 5, lastIndexedAtMs: Date.now() },
        { kind: 'directory', count: 3, lastIndexedAtMs: Date.now() },
      ],
    };
    readStatus.mockResolvedValue(saved);
    readCatalogue.mockResolvedValue({ records: [] });
    writeIndex.mockResolvedValue({ completedAtMs: Date.now(), durationMs: 1, resources: {}, status: saved });
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: 'linux',
      settings: DEFAULT_SETTINGS,
      callbacks: { applications: vi.fn(), commands: () => 0 },
    });
    try {
      await service.start('applications');
      await vi.waitFor(async () => expect((await service.status()).running).toEqual([]));
      await service.initialize();
      await vi.waitFor(() => expect(readStatus.mock.calls.length).toBeGreaterThanOrEqual(2));
      expect(writeIndex).toHaveBeenCalledTimes(1);
    } finally {
      await service.close();
    }
  });
});

describe('live query settings fence', () => {
  it('does not return old overlay data from a failed request after sources are disabled', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-overlay-fence-')));
    const settings = { ...DEFAULT_SETTINGS, indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root] } };
    const saved = {
      schemaVersion: 4,
      totalRecords: 1,
      databaseSizeBytes: 100,
      configurationFingerprints: {
        'filesystem:': indexContentFingerprint(settings.indexing),
      },
      kinds: ['application', 'file', 'directory'].map((kind) => ({
        kind,
        count: 0,
        lastIndexedAtMs: Date.now(),
      })),
    };
    readStatus.mockResolvedValue(saved);
    readCatalogue.mockResolvedValue({ records: [] });
    queryIndex.mockResolvedValue({ records: [] });
    writeIndex.mockResolvedValue({ completedAtMs: Date.now(), durationMs: 1, resources: {}, status: saved });
    observePaths.mockImplementation(async (_config: IndexConfiguration, paths: string[]) => ({
      observations: paths.map((itemPath) => ({
        path: itemPath,
        record: {
          path: itemPath,
          name: path.basename(itemPath),
          parent: path.dirname(itemPath),
          kind: 'file',
          score: 0,
        },
        descend: false,
      })),
    }));
    readback.mockImplementation(async (paths: string[]) => ({
      entries: paths.map((itemPath) => ({ path: itemPath, records: [], hasDescendants: false })),
    }));
    const service = new IndexingService({
      binaryPath: '/mock/indexer',
      platform: process.platform === 'darwin' ? 'macos' : 'linux',
      databasePath: path.join(root, 'state', 'index.sqlite3'),
      applicationRoots: [root],
      settings,
      callbacks: { applications: () => undefined, commands: () => 0 },
    });
    const itemPath = path.join(root, 'live-fenced.txt');
    try {
      await service.initialize();
      // On macOS the watcher tries the change journal first and only falls
      // back to fs.watch once the mock binary fails to start, so keep writing
      // until a watcher reports the file rather than racing that start.
      await vi.waitFor(
        async () => {
          await writeFile(itemPath, 'fixture');
          expect((await service.queryItems('live-fenced')).some((item) => item.path === itemPath)).toBe(true);
        },
        { timeout: 10_000, interval: 100 },
      );
      let rejectQuery!: (error: Error) => void;
      queryIndex.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectQuery = reject;
          }),
      );
      const pending = service.queryItems('live-fenced');
      service.updateSettings({ ...settings, indexing: { ...settings.indexing, enabled: false } });
      rejectQuery(new Error('old request failed'));
      expect(await pending).toEqual([]);
      expect(await service.resolveItem(indexedItemId('file', itemPath))).toBeUndefined();
    } finally {
      await service.close();
      await rm(root, { recursive: true, force: true });
    }
  }, 15_000);
});
