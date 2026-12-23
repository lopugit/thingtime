import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { FileSystemIndexerClient, type IndexConfiguration } from '@commander/filesystem-indexer';
import { IndexOverlay } from './indexOverlay.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { IndexRecord } from '@commander/filesystem-indexer';

describe('live index overlay', () => {
  beforeAll(async () => {
    await promisify(execFile)('cargo', [
      'build',
      '--locked',
      '--manifest-path',
      '../../../filesystem-indexer/crates/indexer/Cargo.toml',
    ]);
  }, 120_000);
  it('handles parent-directory-only create/rename/delete notifications including children and apps, then verifies retirement', async () => {
    const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-overlay-parent-')));
    const root = path.join(temporary, 'root');
    const original = path.join(root, 'original');
    const moved = path.join(root, 'moved');
    await mkdir(original, { recursive: true });
    await writeFile(path.join(original, 'unchanged-child.txt'), 'cached');
    await mkdir(path.join(original, 'Inside.app'));
    const client = new FileSystemIndexerClient({
      binaryPath: path.resolve('../../../filesystem-indexer/target/debug/commander-indexer'),
      databasePath: path.join(temporary, 'index.sqlite3'),
    });
    const configuration: IndexConfiguration = {
      sources: [
        {
          id: 'fixture',
          root,
          kinds: ['application', 'file', 'directory'],
          respectGitIgnore: true,
          includeHidden: false,
        },
      ],
    };
    const overlay = new IndexOverlay(
      (config, paths) => client.observe(config, paths),
      (paths) => client.readback(paths, ['fixture']),
      () => undefined,
      (config, directory, after, limit) => client.listChildren(config, directory, after, limit),
    );
    try {
      await client.index(configuration);
      await overlay.apply(configuration, [original]);
      expect(await overlay.query('unchanged-child', 20)).toEqual([]); // unchanged committed metadata is not copied into the transient inventory
      expect(await overlay.retireAfterReadback()).toBe(true);
      await writeFile(path.join(original, 'new-child.txt'), 'new');
      await overlay.apply(configuration, [original]); // no child notification supplied
      expect((await overlay.query('new-child', 20)).map((record) => record.path)).toContain(
        path.join(original, 'new-child.txt'),
      );
      await rename(original, moved);
      await overlay.apply(configuration, [original, moved]); // no child-path notifications supplied
      expect(overlay.masks(path.join(original, 'unchanged-child.txt'))).toBe(true);
      const children = await overlay.query('child', 20);
      expect(children.map((record) => record.path)).toEqual(
        expect.arrayContaining([path.join(moved, 'unchanged-child.txt'), path.join(moved, 'new-child.txt')]),
      );
      expect(children.some((record) => record.path.startsWith(`${original}/`))).toBe(false);
      expect(overlay.applications().map((record) => record.path)).toEqual([path.join(moved, 'Inside.app')]);
      await rm(moved, { recursive: true });
      await overlay.apply(configuration, [moved]);
      expect(await overlay.query('child', 20)).toEqual([]);
      expect(overlay.applications()).toEqual([]);
      expect(await overlay.retireAfterReadback()).toBe(false); // old committed subtree must not reappear
      await client.index(configuration);
      expect(await overlay.retireAfterReadback()).toBe(true);
      expect(overlay.pending).toBe(false);
    } finally {
      overlay.clear();
      await client.close();
      await rm(temporary, { recursive: true, force: true });
    }
  });

  // Regression (23 Dec 2026): every deleted path walked the whole overlay, so
  // steady deletions kept one processor core busy for days.
  it('does not walk the overlay for deletions that have nothing beneath them', async () => {
    const record = (itemPath: string) => ({ path: itemPath, name: path.basename(itemPath), kind: 'file' });
    const overlay = new IndexOverlay(
      async (_configuration, paths) =>
        ({
          observations: paths.map((itemPath) => ({
            path: itemPath,
            descend: false,
            ...(itemPath.startsWith('/gone') ? {} : { record: record(itemPath) }),
          })),
        }) as never,
      async () => ({ entries: [] }) as never,
      () => undefined,
      async () => ({ paths: [] }) as never,
    );
    const configuration = { sources: [] } as IndexConfiguration;
    const live = Array.from({ length: 5_000 }, (_, index) => `/live/${index}.txt`);
    const gone = Array.from({ length: 1_000 }, (_, index) => `/gone/${index}.txt`);
    await overlay.apply(configuration, live);
    // Every overlay entry a deletion looks at costs one prefix comparison.
    const startsWith = String.prototype.startsWith;
    let comparisons = 0;
    String.prototype.startsWith = function (this: string, ...args: [string, number?]) {
      comparisons++;
      return startsWith.apply(this, args);
    };
    try {
      await overlay.apply(configuration, gone);
    } finally {
      String.prototype.startsWith = startsWith;
    }
    expect(comparisons).toBeLessThan(50_000);
    expect(overlay.masks('/gone/7.txt')).toBe(true);
    expect(overlay.resolve('/live/7.txt')).toMatchObject({ path: '/live/7.txt' });
    overlay.clear();
  });

  // Regression (23 Dec 2026): a changed folder made the overlay read every file
  // inside it, however many, while the save doing the same was already queued.
  it('looks at a bounded number of files inside a changed folder and removes none it did not reach', async () => {
    const total = 20_000;
    const file = (index: number) => `/big/${String(index).padStart(6, '0')}.txt`;
    const record = (itemPath: string) => ({ path: itemPath, name: path.basename(itemPath), kind: 'file' });
    let listed = 0;
    const overlay = new IndexOverlay(
      async (_configuration, paths) =>
        ({
          observations: paths.map((itemPath) =>
            itemPath === '/big'
              ? { path: itemPath, descend: true, record: { ...record(itemPath), kind: 'directory' } }
              : { path: itemPath, record: record(itemPath) },
          ),
        }) as never,
      async () => ({ entries: [] }) as never,
      () => undefined,
      async (_configuration, _directory, after, limit) => {
        const start = after ? Number(path.basename(after, '.txt')) + 1 : 0;
        const paths = Array.from({ length: Math.min(limit, total - start) }, (_, index) =>
          file(start + index),
        );
        listed += paths.length;
        return { paths, nextAfter: start + paths.length < total ? paths.at(-1) : null } as never;
      },
    );
    const configuration = { sources: [] } as IndexConfiguration;
    await overlay.apply(configuration, [file(total - 1)]);
    await overlay.apply(configuration, ['/big']);
    expect(listed).toBeGreaterThan(1_000);
    expect(listed).toBeLessThan(5_000);
    expect(overlay.resolve(file(total - 1))).toMatchObject({ path: file(total - 1) });
    overlay.clear();
  });

  it('observes a new exact path while an older descendant page is intentionally paused', async () => {
    const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-overlay-priority-')));
    const root = path.join(temporary, 'root');
    await mkdir(root);
    const oldPath = path.join(root, 'old.txt');
    const newPath = path.join(root, 'new.txt');
    await writeFile(oldPath, 'old');
    const client = new FileSystemIndexerClient({
      binaryPath: path.resolve('../../../filesystem-indexer/target/debug/commander-indexer'),
      databasePath: path.join(temporary, 'index.sqlite3'),
    });
    const configuration: IndexConfiguration = {
      sources: [{ id: 'fixture', root, kinds: ['file', 'directory'] }],
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const paused = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let holdDescendant = false;
    const overlay = new IndexOverlay(
      async (config, paths) => {
        const result = await client.observe(config, paths);
        if (holdDescendant && paths.includes(oldPath)) {
          entered();
          await gate;
        }
        return result;
      },
      (paths) => client.readback(paths, ['fixture']),
      () => undefined,
      (config, directory, after, limit) => client.listChildren(config, directory, after, limit),
    );
    try {
      await overlay.apply(configuration, [oldPath]);
      holdDescendant = true;
      const older = overlay.apply(configuration, [root]);
      await paused;
      await overlay.apply(configuration, [root]);
      expect((await overlay.query('old', 20)).map((record) => record.path)).toContain(oldPath);
      await writeFile(newPath, 'new');
      await Promise.race([
        overlay.apply(configuration, [newPath]),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Exact path waited on old descendant page')), 1000),
        ),
      ]);
      expect((await overlay.query('new', 20)).map((record) => record.path)).toContain(newPath);
      release();
      await older;
      expect((await overlay.query('new', 20)).map((record) => record.path)).toContain(newPath);
    } finally {
      release();
      overlay.clear();
      await client.close();
      await rm(temporary, { recursive: true, force: true });
    }
  });

  it('keeps prior live children when a directory cannot be enumerated', async () => {
    const record = (itemPath: string): IndexRecord => ({
      path: itemPath,
      name: path.basename(itemPath),
      parent: path.dirname(itemPath),
      kind: itemPath === '/fixture/parent' ? 'directory' : 'file',
      score: 0,
    });
    const configuration: IndexConfiguration = {
      sources: [{ id: 'fixture', root: '/fixture', kinds: ['file', 'directory'] }],
    };
    const overlay = new IndexOverlay(
      async (_config, paths) => ({
        observations: paths.map((itemPath) => ({
          path: itemPath,
          record: record(itemPath),
          descend: itemPath === '/fixture/parent',
        })),
      }),
      async (paths) => ({
        entries: paths.map((itemPath) => ({ path: itemPath, records: [], hasDescendants: false })),
      }),
      () => undefined,
      async () => {
        throw new Error('enumeration unavailable');
      },
    );
    await overlay.apply(configuration, ['/fixture/parent/kept.txt']);
    await overlay.apply(configuration, ['/fixture/parent']);
    expect((await overlay.query('kept', 20)).map((item) => item.path)).toEqual(['/fixture/parent/kept.txt']);
  });

  it('fences delayed old-context metadata after settings clear', async () => {
    const configuration: IndexConfiguration = {
      sources: [{ id: 'fixture', root: '/fixture', kinds: ['file'] }],
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const overlay = new IndexOverlay(
      async (_config, paths) => {
        if (paths.includes('/fixture/old.txt')) {
          entered();
          await gate;
        }
        return {
          observations: paths.map((itemPath) => ({
            path: itemPath,
            record: {
              path: itemPath,
              name: path.basename(itemPath),
              parent: '/fixture',
              kind: 'file' as const,
              score: 0,
            },
            descend: false,
          })),
        };
      },
      async (paths) => ({
        entries: paths.map((itemPath) => ({ path: itemPath, records: [], hasDescendants: false })),
      }),
      () => undefined,
      async () => ({ paths: [] }),
    );
    const older = overlay.apply(configuration, ['/fixture/old.txt']);
    await started;
    overlay.clear();
    await overlay.apply(configuration, ['/fixture/new.txt']);
    release();
    await older;
    expect((await overlay.query('new', 20)).map((record) => record.path)).toEqual(['/fixture/new.txt']);
    expect(overlay.resolve('/fixture/old.txt')).toBeUndefined();
  });

  it('excludes internal database directories while walking a broad parent, including Data aliases', async () => {
    const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-overlay-self-')));
    const root = path.join(temporary, 'root');
    const state = path.join(root, 'state');
    await mkdir(state, { recursive: true });
    await writeFile(path.join(root, 'cached.txt'), 'cached');
    const wal = path.join(state, 'self-index.sqlite3-wal');
    await writeFile(wal, 'one');
    const client = new FileSystemIndexerClient({
      binaryPath: path.resolve('../../../filesystem-indexer/target/debug/commander-indexer'),
      databasePath: path.join(temporary, 'index.sqlite3'),
    });
    const configuration: IndexConfiguration = {
      sources: [{ id: 'fixture', root, kinds: ['file', 'directory'] }],
    };
    const observed: string[] = [];
    const overlay = new IndexOverlay(
      (config, paths) => {
        observed.push(...paths);
        return client.observe(config, paths);
      },
      (paths) => client.readback(paths, ['fixture']),
      () => undefined,
      (config, directory, after, limit) => client.listChildren(config, directory, after, limit),
      { excludedDirectories: [state] },
    );
    try {
      await client.index(configuration);
      await writeFile(wal, 'changed own WAL');
      await overlay.apply(configuration, [root, `/System/Volumes/Data${wal}`]);
      expect(observed.some((itemPath) => itemPath === state || itemPath.startsWith(`${state}/`))).toBe(false);
      expect(overlay.pending).toBe(false);
    } finally {
      overlay.clear();
      await client.close();
      await rm(temporary, { recursive: true, force: true });
    }
  });

  it('clears an old app-only parent tombstone when that container is recreated', async () => {
    const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-overlay-apponly-')));
    const root = path.join(temporary, 'root');
    const parent = path.join(root, 'parent');
    await mkdir(path.join(parent, 'Inside.app'), { recursive: true });
    const client = new FileSystemIndexerClient({
      binaryPath: path.resolve('../../../filesystem-indexer/target/debug/commander-indexer'),
      databasePath: path.join(temporary, 'index.sqlite3'),
    });
    const configuration: IndexConfiguration = { sources: [{ id: 'fixture', root, kinds: ['application'] }] };
    const overlay = new IndexOverlay(
      (config, paths) => client.observe(config, paths),
      (paths) => client.readback(paths, ['fixture']),
      () => undefined,
      (config, directory, after, limit) => client.listChildren(config, directory, after, limit),
    );
    try {
      await overlay.apply(configuration, [parent]);
      expect(overlay.applications()).toHaveLength(1);
      await rm(parent, { recursive: true });
      await overlay.apply(configuration, [parent]);
      expect(overlay.applications()).toEqual([]);
      await mkdir(path.join(parent, 'Inside.app'), { recursive: true });
      await overlay.apply(configuration, [parent]);
      expect(overlay.applications().map((record) => record.path)).toEqual([path.join(parent, 'Inside.app')]);
      await client.index(configuration);
      expect(await overlay.retireAfterReadback()).toBe(true);
      expect(overlay.pending).toBe(false);
    } finally {
      overlay.clear();
      await client.close();
      await rm(temporary, { recursive: true, force: true });
    }
  });
});

describe('live index overlay retirement under continuous filesystem activity', () => {
  const configuration: IndexConfiguration = {
    sources: [{ id: 'fixture', root: '/fixture', kinds: ['file', 'directory'] }],
  };
  const record = (itemPath: string, version: number, kind: IndexRecord['kind'] = 'file'): IndexRecord => ({
    path: itemPath,
    name: path.basename(itemPath),
    parent: path.dirname(itemPath),
    kind,
    modifiedAtMs: version,
    size: version,
    score: 0,
  });

  /** In-memory filesystem plus the writer's committed rows. */
  function harness() {
    const disk = new Map<string, IndexRecord>();
    const committed = new Map<string, IndexRecord>();
    const overlay = new IndexOverlay(
      async (_config, paths) => ({
        observations: paths.map((itemPath) => ({
          path: itemPath,
          ...(disk.has(itemPath) ? { record: disk.get(itemPath)! } : {}),
          descend: false,
        })),
      }),
      async (paths) => ({
        entries: paths.map((itemPath) => ({
          path: itemPath,
          records: committed.has(itemPath) ? [committed.get(itemPath)!] : [],
          hasDescendants: [...committed.keys()].some((candidate) => candidate.startsWith(`${itemPath}/`)),
        })),
      }),
      () => undefined,
      async () => ({ paths: [] }),
    );
    const commit = () => {
      committed.clear();
      for (const [itemPath, value] of disk) committed.set(itemPath, value);
    };
    return { disk, committed, overlay, commit };
  }

  it('retires every committed observation while one file keeps changing', async () => {
    const { disk, overlay, commit } = harness();
    const files = Array.from({ length: 300 }, (_, index) => `/fixture/dir${index % 10}/file${index}.txt`);
    const busy = '/fixture/logs/busy.log';
    for (const file of files) disk.set(file, record(file, 1));
    disk.set(busy, record(busy, 1));
    await overlay.apply(configuration, [...files, busy]);
    expect(overlay.footprint.entries).toBe(301);

    commit(); // the writer catches up...
    disk.set(busy, record(busy, 2)); // ...but the log is written again before retirement
    expect(await overlay.retireAfterReadback()).toBe(false);
    // Only the changing file stays in memory. Before, all 301 stayed until a
    // moment when nothing at all was changing, which a busy Mac may never reach.
    expect(overlay.footprint).toEqual({ entries: 1, applications: 0, ancestors: 3, subtreeEpochs: 0 });
    expect((await overlay.query('busy', 20)).map((item) => item.path)).toEqual([busy]);
    expect(await overlay.query('file1', 20)).toEqual([]); // served by the committed index again

    await overlay.apply(configuration, [busy]);
    commit();
    expect(await overlay.retireAfterReadback()).toBe(true);
    expect(overlay.footprint).toEqual({ entries: 0, applications: 0, ancestors: 0, subtreeEpochs: 0 });
  });

  it('forgets subtree epochs as soon as no scan is running', async () => {
    const { disk, overlay } = harness();
    const deep = '/fixture/a/b/c/d/e/f/g/file.txt';
    disk.set(deep, record(deep, 1));
    await overlay.apply(configuration, [deep, '/fixture/a/b/c/gone.txt']);
    expect(overlay.footprint.subtreeEpochs).toBe(0);
    expect(overlay.footprint.entries).toBe(2);
  });

  it('keeps a deleted folder hiding its committed children until the writer removes them', async () => {
    const { disk, committed, overlay } = harness();
    const gone = '/fixture/gone';
    const child = '/fixture/gone/child.txt';
    const other = '/fixture/other.txt';
    committed.set(gone, record(gone, 1, 'directory'));
    committed.set(child, record(child, 1));
    disk.set(other, record(other, 2));
    await overlay.apply(configuration, [gone, other]);
    committed.set(other, record(other, 2));

    expect(await overlay.retireAfterReadback()).toBe(false);
    expect(overlay.masks(child)).toBe(true);
    expect(overlay.resolve(other)).toBeUndefined(); // retired: committed copy is current
    expect(overlay.footprint.entries).toBe(1);

    committed.delete(gone);
    committed.delete(child);
    expect(await overlay.retireAfterReadback()).toBe(true);
    expect(overlay.masks(child)).toBe(false);
  });

  it('keeps a recreated child visible while its older parent tombstone is unverified', async () => {
    const { disk, committed, overlay } = harness();
    const parent = '/fixture/parent';
    const child = '/fixture/parent/new.txt';
    committed.set(parent, record(parent, 1, 'directory'));
    await overlay.apply(configuration, [parent]); // deleted: tombstone
    disk.set(parent, record(parent, 2, 'directory'));
    disk.set(child, record(child, 2));
    await overlay.apply(configuration, [child]); // only the child's event arrives
    committed.set(child, record(child, 2)); // the writer has the child, not the new parent

    expect(await overlay.retireAfterReadback()).toBe(false);
    expect((await overlay.query('new', 20)).map((item) => item.path)).toEqual([child]);
    expect(overlay.footprint.entries).toBe(2);

    committed.set(parent, record(parent, 2, 'directory'));
    // Parent and child verify together and retire as one subtree.
    expect(await overlay.retireAfterReadback()).toBe(true);
    expect(overlay.masks(child)).toBe(false);
  });
});
