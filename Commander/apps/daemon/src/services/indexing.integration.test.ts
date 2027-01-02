import { mkdtemp, mkdir, writeFile, rename, rm, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@commander/protocol';
import { IndexingService } from './indexing.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// This acceptance test uses the real Rust process, SQLite WAL and OS watcher.
// Build commander-indexer before running the daemon tests.
describe('background filesystem inventory', () => {
  beforeAll(async () => {
    await promisify(execFile)('cargo', [
      'build',
      '--locked',
      '--manifest-path',
      '../../../filesystem-indexer/crates/indexer/Cargo.toml',
    ]);
  }, 120_000);
  it('finishes a full scan over later runs when each one reaches its timeout', async () => {
    const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-resume-')));
    const root = path.join(temporary, 'files');
    for (let folder = 0; folder < 40; folder += 1) {
      const directory = path.join(root, `d${folder}`);
      await mkdir(directory, { recursive: true });
      await Promise.all(
        Array.from({ length: 500 }, (_, file) => writeFile(path.join(directory, `f${file}.txt`), 'x')),
      );
    }
    const databasePath = path.join(temporary, 'state', 'index.sqlite3');
    const service = new IndexingService({
      binaryPath: path.resolve('../../../filesystem-indexer/target/debug/commander-indexer'),
      databasePath,
      applicationRoots: [],
      platform: process.platform === 'darwin' ? 'macos' : 'linux',
      settings: {
        ...DEFAULT_SETTINGS,
        // Far too short for one run to walk 20,000 files.
        indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root], customTimeoutMs: 250 },
      },
      callbacks: { applications: () => undefined, commands: () => 0 },
    });
    try {
      await service.initialize();
      let attempts = 0;
      for (;;) {
        attempts += 1;
        expect(attempts).toBeLessThan(200);
        const done = await service.start('all').then(
          () => true,
          () => false,
        );
        if (done) break;
      }
      expect(attempts).toBeGreaterThan(1);
      // Regression (24 Dec 2026): a timed-out scan gets a new process, which
      // must give way to other programs just like the first one.
      const { stdout } = await promisify(execFile)('ps', ['-axww', '-o', 'nice=,command='], {
        maxBuffer: 16 * 1024 * 1024,
      });
      const processes = stdout.split('\n').filter((line) => line.includes(databasePath));
      expect(
        processes.some((line) => line.trim().startsWith(`${os.constants.priority.PRIORITY_BELOW_NORMAL} `)),
      ).toBe(true);
      const status = await service.status();
      expect(status.kinds.find((entry) => entry.kind === 'file')?.count).toBe(20_000);
      console.info('Timed-out full scan finished after attempts', attempts);
    } finally {
      await service.close();
      await rm(temporary, { recursive: true, force: true });
    }
  }, 120_000);

  it('updates created, renamed and deleted files/folders/apps without searching initiating a scan', async () => {
    const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-watch-')));
    const root = path.join(temporary, 'files');
    await mkdir(root);
    const apps: { items: { path?: string }[] } = { items: [] };
    const service = new IndexingService({
      binaryPath: path.resolve('../../../filesystem-indexer/target/debug/commander-indexer'),
      databasePath: path.join(temporary, 'state', 'index.sqlite3'),
      applicationRoots: [root],
      platform: process.platform === 'darwin' ? 'macos' : 'linux',
      settings: {
        ...DEFAULT_SETTINGS,
        indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root], refreshIntervalMinutes: 1 },
      },
      callbacks: {
        applications: (items) => {
          apps.items = items;
        },
        commands: () => 7,
      },
    });
    try {
      await service.initialize();
      await service.start('all');
      await vi.waitFor(async () => expect((await service.status()).running).toEqual([]));
      await writeFile(path.join(root, 'background-old.txt'), 'one');
      await mkdir(path.join(root, 'Background.app'));
      await mkdir(path.join(root, 'background-folder'));
      await vi.waitFor(
        async () => {
          expect((await service.queryItems('background-old')).map((item) => item.title)).toContain(
            'background-old.txt',
          );
          expect(apps.items.some((item) => item.path === path.join(root, 'Background.app'))).toBe(true);
          expect((await service.queryItems('background-folder')).map((item) => item.title)).toContain(
            'background-folder',
          );
        },
        { timeout: 30_000 },
      );
      await rename(path.join(root, 'background-old.txt'), path.join(root, 'background-new.txt'));
      await vi.waitFor(
        async () => {
          expect(
            (await service.queryItems('background-old')).some((item) => item.title === 'background-old.txt'),
          ).toBe(false);
          expect(
            (await service.queryItems('background-new')).some((item) => item.title === 'background-new.txt'),
          ).toBe(true);
        },
        { timeout: 30_000 },
      );
      await rm(path.join(root, 'background-new.txt'));
      await rm(path.join(root, 'Background.app'), { recursive: true });
      await rm(path.join(root, 'background-folder'), { recursive: true });
      await vi.waitFor(
        async () => {
          expect(await service.queryItems('background')).toEqual([]);
          expect(apps.items).toEqual([]);
          const status = await service.status();
          expect(status.searchableRecords).toBe(8); // root directory + seven commands
        },
        { timeout: 30_000 },
      );
    } finally {
      await service.close();
      await rm(temporary, { recursive: true, force: true });
    }
  }, 120_000);

  it.skipIf(process.platform !== 'darwin')(
    'forwards an authorized Mac watcher event into a private Rust inventory generation',
    async () => {
      const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-watch-scope-')));
      const root = path.join(temporary, 'files');
      const databasePath = path.join(temporary, 'state', 'index.sqlite3');
      const binaryPath = path.resolve('../../../filesystem-indexer/target/debug/commander-indexer');
      const scope = {
        origin: 'https://fixture.invalid',
        accountId: 'account',
        deviceId: 'device',
        rootId: 'root',
      };
      await mkdir(root);
      const identity = await stat(root, { bigint: true });
      const inventory = (operation: string, extra = {}) =>
        new Promise<string>((resolve, reject) => {
          const helper = execFile(
            binaryPath,
            ['inventory', '--database', databasePath],
            {
              timeout: 30_000,
              maxBuffer: 65_536,
            },
            (error, stdout) => (error ? reject(error) : resolve(stdout)),
          );
          helper.stdin?.on('error', () => undefined);
          helper.stdin?.end(JSON.stringify({ version: 1, operation, scope, ...extra }) + '\n');
        });
      const service = new IndexingService({
        binaryPath,
        databasePath,
        applicationRoots: [root],
        platform: 'macos',
        settings: { ...DEFAULT_SETTINGS, indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root] } },
        callbacks: { applications: () => undefined, commands: () => 0 },
      });
      try {
        // The watcher cannot see this scope until it has connected to the same
        // database. A startup checkpoint marker invalidates this generation.
        const scan = { mode: 'strict', root, rootIdentity: `${identity.dev}:${identity.ino}` };
        await inventory('scan', { ...scan, generation: 'before-watcher' });
        await service.initialize();
        await vi.waitFor(
          async () => {
            const status = JSON.parse(await inventory('status', { generation: 'before-watcher' }));
            expect(status.coverage).toBe('invalidated');
          },
          { timeout: 30_000, interval: 100 },
        );

        await inventory('scan', { ...scan, generation: 'active-watcher' });
        const status = async () => JSON.parse(await inventory('status', { generation: 'active-watcher' }));
        expect((await status()).coverage).toBe('prepared');
        await writeFile(path.join(root, 'changed.txt'), 'watched');
        await vi.waitFor(async () => expect((await status()).coverage).toBe('invalidated'), {
          timeout: 30_000,
          interval: 100,
        });
      } finally {
        await service.close();
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it.skipIf(process.platform === 'win32')(
    'saves live file, child directory and app events while the full writer is stopped',
    async () => {
      const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-held-writer-')));
      const root = path.join(temporary, 'files');
      await mkdir(root);
      for (let offset = 0; offset < 4000; offset += 128) {
        await Promise.all(
          Array.from({ length: Math.min(128, 4000 - offset) }, (_, index) =>
            writeFile(path.join(root, `baseline-${offset + index}.txt`), 'baseline'),
          ),
        );
      }
      await writeFile(path.join(root, 'baseline-anchor.txt'), 'keep visible');
      const databasePath = path.join(temporary, 'state', 'index.sqlite3');
      const binaryPath = path.resolve('../../../filesystem-indexer/target/debug/commander-indexer');
      const apps: { items: { path?: string }[] } = { items: [] };
      let armed = false;
      let stopped = false;
      let writerPid = 0;
      let held!: () => void;
      const heldPromise = new Promise<void>((resolve) => {
        held = resolve;
      });
      const service = new IndexingService({
        binaryPath,
        databasePath,
        applicationRoots: [root],
        platform: process.platform === 'darwin' ? 'macos' : 'linux',
        settings: { ...DEFAULT_SETTINGS, indexing: { ...DEFAULT_SETTINGS.indexing, roots: [root] } },
        callbacks: {
          applications: (items) => {
            apps.items = items;
          },
          commands: () => 7,
        },
        onProgress(progress) {
          if (!armed || stopped || !progress.sourceId.startsWith('filesystem:') || progress.processed < 500) {
            return;
          }
          process.kill(writerPid, 'SIGSTOP');
          stopped = true;
          held();
        },
      });
      const measurements: Record<string, number> = {};
      try {
        await service.initialize();
        await service.start('all');
        await vi.waitFor(async () => expect((await service.status()).running).toEqual([]), {
          timeout: 30_000,
        });
        const snapshot = await service.status();
        expect(snapshot.countsCurrent).toBe(true);
        expect(snapshot.searchableRecords).toBeDefined();
        const { stdout: childIds } = await promisify(execFile)('/usr/bin/pgrep', ['-P', String(process.pid)]);
        const ownedPids = childIds.trim().split(/\s+/u).filter(Boolean);
        const { stdout: commands } = await promisify(execFile)('/bin/ps', [
          '-p',
          ownedPids.join(','),
          '-o',
          'pid=,command=',
        ]);
        const writer = commands
          .split('\n')
          .find(
            (line) => line.includes(binaryPath) && line.includes(databasePath) && !line.includes('--reader'),
          );
        if (!writer) throw new Error('Task-owned writer not found');
        writerPid = Number(writer.trim().split(/\s+/u)[0]);
        armed = true;
        const fullRun = service.start('all');
        void fullRun.catch(() => undefined); // The finally path can close the writer after an assertion fails.
        await Promise.race([
          heldPromise,
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Writer did not stage filesystem rows')), 10_000),
          ),
        ]);
        expect((await service.status()).running).toContain('all');
        const backup = path.join(temporary, 'approved-backup');
        await mkdir(backup);
        await writeFile(path.join(backup, 'independent.txt'), 'shared database, independent write');
        const identity = await stat(backup, { bigint: true });
        const backupResult = await new Promise<string>((resolve, reject) => {
          const helper = execFile(
            binaryPath,
            ['inventory', '--database', databasePath],
            { timeout: 8_000, maxBuffer: 65_536 },
            (error, stdout) => (error ? reject(error) : resolve(stdout)),
          );
          helper.stdin?.on('error', () => undefined);
          helper.stdin?.end(
            JSON.stringify({
              version: 1,
              operation: 'scan',
              scope: {
                origin: 'https://fixture.invalid',
                accountId: 'account',
                deviceId: 'device',
                rootId: 'backup',
              },
              mode: 'backup',
              generation: 'during-search-walk',
              root: backup,
              rootIdentity: `${identity.dev}:${identity.ino}`,
            }) + '\n',
          );
        });
        expect(
          backupResult
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line)),
        ).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ event: 'complete', coverage: 'provisional', entryCount: 1 }),
          ]),
        );
        expect(stopped).toBe(true);

        const visible = async (query: string, title: string) =>
          (await service.queryItems(query)).some((item) => item.title === title);
        const observe = async (label: string, check: () => Promise<boolean>) => {
          const start = performance.now();
          // Generous: under a full parallel build, FSEvents delivery alone can pass 5 s.
          await vi.waitFor(async () => expect(await check()).toBe(true), { timeout: 15_000, interval: 40 });
          measurements[label] = Math.round(performance.now() - start);
          expect(stopped).toBe(true); // visibility cannot come from the held writer
          // Live changes never erase the measured snapshot.
          const status = await service.status();
          expect(status.countsCurrent).toBe(true);
          expect(status.lastIndexedAtMs).toBeDefined();
        };
        const fileCount = async () =>
          (await service.status()).kinds.find((entry) => entry.kind === 'file')?.count;
        const snapshotFiles = snapshot.kinds.find((entry) => entry.kind === 'file')?.count ?? 0;
        await writeFile(path.join(root, 'live-created.txt'), 'new');
        await observe('fileCreateMs', () => visible('live-created', 'live-created.txt'));
        // Live saves have their own writer: the new file is saved to the
        // index while the full scan is still held.
        await observe('fileSavedMs', async () => (await fileCount()) === snapshotFiles + 1);
        expect(await visible('baseline-anchor', 'baseline-anchor.txt')).toBe(true);
        await rename(path.join(root, 'live-created.txt'), path.join(root, 'live-renamed.txt'));
        await observe(
          'fileRenameMs',
          async () =>
            (await visible('live-renamed', 'live-renamed.txt')) &&
            !(await visible('live-created', 'live-created.txt')),
        );
        await mkdir(path.join(root, 'live-directory'));
        await writeFile(path.join(root, 'live-directory', 'live-child.txt'), 'child');
        await observe('childCreateMs', () => visible('live-child', 'live-child.txt'));
        await rename(path.join(root, 'live-directory'), path.join(root, 'live-directory-renamed'));
        await observe('directoryRenameMs', async () =>
          (await service.queryItems('live-child')).some(
            (item) => item.path === path.join(root, 'live-directory-renamed', 'live-child.txt'),
          ),
        );
        expect(
          (await service.queryItems('live-child')).some(
            (item) => item.path === path.join(root, 'live-directory', 'live-child.txt'),
          ),
        ).toBe(false);
        await mkdir(path.join(root, 'LiveOverlay.app'));
        await observe('appCreateMs', async () =>
          apps.items.some((item) => item.path === path.join(root, 'LiveOverlay.app')),
        );
        await rename(path.join(root, 'LiveOverlay.app'), path.join(root, 'LiveOverlayRenamed.app'));
        await observe(
          'appRenameMs',
          async () =>
            apps.items.some((item) => item.path === path.join(root, 'LiveOverlayRenamed.app')) &&
            !apps.items.some((item) => item.path === path.join(root, 'LiveOverlay.app')),
        );
        await rm(path.join(root, 'live-renamed.txt'));
        await rm(path.join(root, 'live-directory-renamed'), { recursive: true });
        await rm(path.join(root, 'LiveOverlayRenamed.app'), { recursive: true });
        await observe(
          'deleteMs',
          async () =>
            !(await visible('live-renamed', 'live-renamed.txt')) &&
            !(await visible('live-child', 'live-child.txt')) &&
            !apps.items.some((item) => item.path === path.join(root, 'LiveOverlayRenamed.app')),
        );
        // Every live save is committed while the full writer is held, so the
        // deletions bring the counts back to the measured snapshot.
        await vi.waitFor(
          async () => expect((await service.status()).searchableRecords).toBe(snapshot.searchableRecords),
          { timeout: 5000, interval: 40 },
        );
        expect(stopped).toBe(true);
        // A real policy change still invalidates the snapshot immediately,
        // including while live changes and an older full write remain pending.
        service.updateSettings({
          ...DEFAULT_SETTINGS,
          indexing: {
            ...DEFAULT_SETTINGS.indexing,
            roots: [root],
            includeHidden: !DEFAULT_SETTINGS.indexing.includeHidden,
          },
        });
        expect((await service.status()).countsCurrent).toBe(false);
        expect((await service.status()).searchableRecords).toBeUndefined();
        console.info('Held full-writer live metadata measurements', measurements);
        armed = false;
        process.kill(writerPid, 'SIGCONT');
        stopped = false;
        await fullRun;
        await vi.waitFor(
          async () => {
            const status = await service.status();
            expect(status.running).toEqual([]);
            expect(status.countsCurrent).toBe(true);
          },
          { timeout: 15_000 },
        );
        expect(await visible('baseline-anchor', 'baseline-anchor.txt')).toBe(true);
      } finally {
        if (stopped && writerPid) {
          try {
            process.kill(writerPid, 'SIGCONT');
          } catch {
            /* Own child already exited. */
          }
        }
        await service.close();
        await rm(temporary, { recursive: true, force: true });
      }
    },
    150_000,
  );
});
