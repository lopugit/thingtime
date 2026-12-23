import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  FILE_CHANGE_WORKER_SOURCE,
  FileChangeObserver,
  type FileChangeJournalStart,
} from './filesystemChanges.js';

const options = {
  roots: [],
  filesystemRoots: ['/fixture'],
  databaseDirectory: '/fixture/state',
  filesystemEnabled: true,
  recursive: true,
};
const within = (candidate: string, root: string) => candidate === root || candidate.startsWith(`${root}/`);

function message(worker: Worker, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const received = (value: { type: string }) => {
      if (value.type !== type) return;
      worker.off('message', received);
      worker.off('error', reject);
      resolve(value);
    };
    worker.on('message', received);
    worker.once('error', reject);
  });
}

describe('background filesystem notification delivery', () => {
  it('keeps HTTP responsive during a 250,000-event native-style callback burst and preserves affected subtrees', async () => {
    const server = createServer((_request, response) => response.end('healthy'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected loopback server');
    const worker = new Worker(
      `${FILE_CHANGE_WORKER_SOURCE}
      parentPort.on('message', message => {
        if (message.type !== 'burst') return;
        parentPort.postMessage({type:'started'});
        for (let index = 0; index < 250000; index++) {
          recordChange('rename', '/fixture/cache/group-' + Math.floor(index / 256) + '/file-' + index + '.txt', '/');
          recordChange('change', '/System/Volumes/Data/fixture/state/index.sqlite3-wal', '/');
        }
        parentPort.postMessage({type:'done'});
      });`,
      { eval: true, workerData: options },
    );
    try {
      const started = message(worker, 'started');
      const done = message(worker, 'done');
      let finished = false;
      void done.then(() => {
        finished = true;
      });
      worker.postMessage({ type: 'burst' });
      await started;
      const latencies: number[] = [];
      let overlapping = 0;
      for (let count = 0; count < 30; count++) {
        const before = performance.now();
        const response = await fetch(`http://127.0.0.1:${address.port}/healthz`, {
          signal: AbortSignal.timeout(1000),
        });
        expect(await response.text()).toBe('healthy');
        latencies.push(performance.now() - before);
        if (!finished) overlapping++;
      }
      expect(overlapping).toBeGreaterThan(0);
      expect(Math.max(...latencies)).toBeLessThan(500);
      console.info('Filesystem event-storm health measurements', {
        events: 250_000,
        requests: latencies.length,
        overlapping,
        maximumLatencyMs: Math.round(Math.max(...latencies) * 100) / 100,
      });
      await done;
      const batchPromise = message(worker, 'batch');
      worker.postMessage({ type: 'take' });
      const batch = await batchPromise;
      const paths = batch.paths as string[];
      expect(paths.length).toBeGreaterThan(0);
      expect(paths.length).toBeLessThanOrEqual(20_000);
      for (const index of [0, 100_000, 249_999]) {
        const candidate = `/fixture/cache/group-${Math.floor(index / 256)}/file-${index}.txt`;
        expect(paths.some((root) => within(candidate, root))).toBe(true);
      }
      expect(paths.some((root) => within('/fixture/state/index.sqlite3-wal', root))).toBe(false);
    } finally {
      await worker.terminate();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }, 15_000);

  it('notifies by the deadline when every subsequent event is already covered and timers cannot run', async () => {
    const worker = new Worker(
      `${FILE_CHANGE_WORKER_SOURCE}
      let clock = 1000;
      Date.now = () => clock;
      recordChange('rename', '/fixture/cache/same.txt', '/');
      clock += 3001;
      for (let index = 0; index < 1000; index++) recordChange('rename', '/fixture/cache/same.txt', '/');
      parentPort.postMessage({type:'done'});`,
      { eval: true, workerData: options },
    );
    const sequence: string[] = [];
    worker.on('message', (value: { type: string }) => sequence.push(value.type));
    try {
      await message(worker, 'done');
      expect(sequence).toEqual(['changed', 'done']);
    } finally {
      await worker.terminate();
    }
  });

  it('excludes both public and Data-volume database aliases before they can schedule more indexing', async () => {
    const worker = new Worker(
      `${FILE_CHANGE_WORKER_SOURCE}
      recordChange('change', '/fixture/state/index.sqlite3', '/');
      recordChange('change', '/System/Volumes/Data/fixture/state/index.sqlite3-wal', '/');
      recordChange('change', '/System/Volumes/Data/fixture/state/index.sqlite3-shm', '/');
      parentPort.postMessage({type:'done'});`,
      { eval: true, workerData: options },
    );
    try {
      await message(worker, 'done');
      const batchPromise = message(worker, 'batch');
      worker.postMessage({ type: 'take' });
      expect((await batchPromise).paths).toEqual([]);
    } finally {
      await worker.terminate();
    }
  });

  it.each([
    ['an unnamed event', "recordChange('change', null, '/outside')", true, false],
    // Regression (12 Dec 2026): any mount, even an installer disk image,
    // rescanned every indexed disk. Only the volumes that came or went are.
    ['a volume mount', "recordChange('rename', 'External', '/Volumes')", false, true],
  ])(
    'reports %s without relying on path deltas',
    async (_reason, event, fullReconciliation, volumesChanged) => {
      const changed = vi.fn();
      const observer = new FileChangeObserver(
        options,
        changed,
        () => undefined,
        (source, workerOptions) => new Worker(`${source}\n${event};`, workerOptions),
      );
      try {
        await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
        await vi.waitFor(async () =>
          expect(await observer.take()).toMatchObject({ paths: [], fullReconciliation, volumesChanged }),
        );
      } finally {
        await observer.close();
      }
    },
  );

  it('forwards authorized filesystem events without collapsing inventory paths into application bundles', async () => {
    const changed = vi.fn();
    let worker!: Worker;
    const observer = new FileChangeObserver(
      { ...options, inventoryEnabled: true },
      changed,
      () => undefined,
      (source, workerOptions) => {
        worker = new Worker(
          `${source}
          parentPort.on('message', message => {
            if (message.type === 'inventory-change')
              {
                recordChange('change', 'content.txt', '/fixture/Inside.app');
                recordChange('change', 'external.txt', '/not-a-search-root');
              }
          });
        `,
          workerOptions,
        );
        return worker;
      },
    );
    try {
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
      expect(await observer.take()).toMatchObject({
        paths: [],
        inventoryPaths: [],
        inventoryLostEvents: true,
        fullReconciliation: false,
      });
      worker.postMessage({ type: 'inventory-change' });
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2), { timeout: 2500 });
      expect(await observer.take()).toMatchObject({
        paths: ['/fixture/Inside.app'],
        inventoryPaths: ['/fixture/Inside.app/content.txt'],
        inventoryLostEvents: false,
      });
    } finally {
      await observer.close();
    }
  });

  it('keeps an app copied out of a newly mounted disk image without a full rescan', async () => {
    // Regression (12 Dec 2026): opening a DMG set fullReconciliation, which
    // cleared and then ignored every later event until the daemon took the
    // batch. The full rescan was killed by its timeout, so the app dragged into
    // /Applications never reached search at all.
    const worker = new Worker(
      `${FILE_CHANGE_WORKER_SOURCE}
      recordChange('rename', 'Grok Build Installer', '/Volumes');
      recordChange('rename', 'Grok Build.app', '/Applications');
      recordChange('change', 'Grok Build.app/Contents/Info.plist', '/Applications');
      recordChange('rename', 'notes.txt', '/fixture');
      parentPort.postMessage({type:'done'});`,
      { eval: true, workerData: options },
    );
    try {
      await message(worker, 'done');
      const batchPromise = message(worker, 'batch');
      worker.postMessage({ type: 'take' });
      const batch = await batchPromise;
      expect(batch).toMatchObject({
        fullReconciliation: false,
        volumesChanged: true,
        applicationPaths: ['/Applications/Grok Build.app'],
        applicationsLost: false,
      });
      expect(batch.paths).toEqual(
        expect.arrayContaining(['/Applications/Grok Build.app', '/fixture/notes.txt']),
      );
    } finally {
      await worker.terminate();
    }
  });

  it('notifies about a new application bundle well before the ordinary quiet window', async () => {
    const elapsed = async (event: string) => {
      const worker = new Worker(
        `${FILE_CHANGE_WORKER_SOURCE}
        parentPort.on('message', message => {
          if (message.type === 'go') ${event};
        });`,
        { eval: true, workerData: options },
      );
      try {
        const changed = message(worker, 'changed');
        const started = performance.now();
        worker.postMessage({ type: 'go' });
        await changed;
        return performance.now() - started;
      } finally {
        await worker.terminate();
      }
    };
    const application = await elapsed("recordChange('rename', 'Fresh.app', '/Applications')");
    const file = await elapsed("recordChange('rename', 'plain.txt', '/fixture')");
    expect(application).toBeLessThan(600);
    expect(file).toBeGreaterThanOrEqual(700);
  });

  it('waits only as long as the configured live-update delay for ordinary changes', async () => {
    const elapsed = async (delayMs?: number) => {
      const worker = new Worker(
        `${FILE_CHANGE_WORKER_SOURCE}
        parentPort.on('message', message => {
          if (message.type === 'go') recordChange('rename', 'plain.txt', '/fixture');
        });`,
        { eval: true, workerData: { ...options, ...(delayMs === undefined ? {} : { delayMs }) } },
      );
      try {
        const changed = message(worker, 'changed');
        const started = performance.now();
        worker.postMessage({ type: 'go' });
        await changed;
        return performance.now() - started;
      } finally {
        await worker.terminate();
      }
    };
    expect(await elapsed(25)).toBeLessThan(400);
    expect(await elapsed(1_500)).toBeGreaterThanOrEqual(1_400);
    expect(await elapsed()).toBeGreaterThanOrEqual(700);
  });

  it('asks for an application sweep instead of growing a list of changed bundles without bound', async () => {
    const worker = new Worker(
      `${FILE_CHANGE_WORKER_SOURCE}
      for (let index = 0; index < 300; index++) recordChange('rename', 'App-' + index + '.app', '/Applications');
      parentPort.postMessage({type:'done'});`,
      { eval: true, workerData: options },
    );
    try {
      await message(worker, 'done');
      const batchPromise = message(worker, 'batch');
      worker.postMessage({ type: 'take' });
      expect(await batchPromise).toMatchObject({ applicationPaths: [], applicationsLost: true });
    } finally {
      await worker.terminate();
    }
  });

  // Regression (23 Dec 2026): 1,024 scattered changes were widened to `/`, so
  // one urgent save tried to walk the whole disk, failed, and owed a full scan.
  it('keeps thousands of scattered changes exact, and asks for a full scan rather than widening to a disk', async () => {
    const run = async (count: number) => {
      const worker = new Worker(
        `${FILE_CHANGE_WORKER_SOURCE}
        for (let index = 0; index < ${count}; index++) recordChange('rename', '/fixture-' + index + '/file.txt', '/');
        parentPort.postMessage({type:'done'});`,
        { eval: true, workerData: { ...options, filesystemRoots: ['/'] } },
      );
      try {
        await message(worker, 'done');
        const batch = message(worker, 'batch');
        worker.postMessage({ type: 'take' });
        return (await batch) as { paths: string[]; fullReconciliation: boolean };
      } finally {
        await worker.terminate();
      }
    };
    const kept = await run(15_000);
    expect(kept.paths).toHaveLength(15_000);
    expect(kept.fullReconciliation).toBe(false);
    const lost = await run(25_000);
    expect(lost.paths).not.toContain('/');
    expect(lost.paths.length).toBeLessThan(20_000);
    expect(lost.fullReconciliation).toBe(true);
  });

  it('reports a changed folder once instead of also listing what changed inside it', async () => {
    const worker = new Worker(
      `${FILE_CHANGE_WORKER_SOURCE}
      for (const changed of ['/fixture/a/deep/one.txt', '/fixture/ab.txt', '/fixture/a']) recordChange('rename', changed, '/');
      parentPort.postMessage({type:'done'});`,
      { eval: true, workerData: options },
    );
    try {
      await message(worker, 'done');
      const batch = message(worker, 'batch');
      worker.postMessage({ type: 'take' });
      expect(((await batch).paths as string[]).sort()).toEqual(['/fixture/a', '/fixture/ab.txt']);
    } finally {
      await worker.terminate();
    }
  });

  it('settles concurrent takes with one batch instead of stranding the first caller', async () => {
    const observer = new FileChangeObserver(
      options,
      () => undefined,
      () => undefined,
      (source, workerOptions) =>
        new Worker(`${source}\nrecordChange('rename', 'Joined.app', '/Applications');`, workerOptions),
    );
    try {
      const first = observer.take();
      const second = observer.take();
      expect(second).toBe(first);
      await expect(first).resolves.toMatchObject({ applicationPaths: ['/Applications/Joined.app'] });
      await observer.settled();
      await expect(observer.take()).resolves.toMatchObject({ applicationPaths: [] });
    } finally {
      await observer.close();
    }
  });

  describe('macOS change journal', () => {
    /**
     * A stand-in for `commander-indexer watch`: records each request, then
     * prints the scripted lines and waits for its input to close.
     */
    async function fakeWatch(
      script: string,
    ): Promise<{ binaryPath: string; requests(): Promise<unknown[]>; cleanup(): Promise<void> }> {
      const directory = await mkdtemp(path.join(os.tmpdir(), 'commander-fake-watch-'));
      const log = path.join(directory, 'requests.jsonl');
      const program = path.join(directory, 'watch.cjs');
      await writeFile(
        program,
        `const fs = require('node:fs');
        let input = '';
        let handled = false;
        const runs = fs.existsSync(${JSON.stringify(log)}) ? fs.readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length : 0;
        const emit = value => process.stdout.write(JSON.stringify(value) + '\\n');
        process.stdin.on('data', chunk => {
          input += chunk;
          if (handled || !input.includes('\\n')) return;
          handled = true;
          const request = JSON.parse(input.slice(0, input.indexOf('\\n')));
          fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(request) + '\\n');
          ${script}
        });
        process.stdin.on('end', () => process.exit(0));`,
      );
      const binaryPath = path.join(directory, 'commander-indexer');
      await writeFile(
        binaryPath,
        `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(program)} "$@"\n`,
      );
      await chmod(binaryPath, 0o755);
      return {
        binaryPath,
        requests: async () =>
          (await readFile(log, 'utf8').catch(() => ''))
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as unknown),
        cleanup: () => rm(directory, { recursive: true, force: true }),
      };
    }

    const journalOptions = (binaryPath: string, since: number | null, extra = {}) => ({
      ...options,
      roots: ['/fixture'],
      journal: { binaryPath, since, volumes: ['/fixture'], exclude: ['/fixture/state'], ...extra },
    });

    it('replays history from the checkpoint, then reports where it is safe to resume', async () => {
      const watch = await fakeWatch(`
        emit({ event: 'started', currentEventId: 500, replaying: request.since !== null, volumes: [{ path: '/fixture', device: 7, uuid: 'A' }] });
        emit({ event: 'changes', events: [[401, 0x100 | 0x10000, '/fixture/made-while-closed.txt']] });
        emit({ event: 'changes', events: [[402, 0x40, '/Volumes/Drive'], [0, 0x10, '']] });`);
      const changed = vi.fn();
      const started = vi.fn<(start: FileChangeJournalStart) => void>();
      const observer = new FileChangeObserver(
        journalOptions(watch.binaryPath, 400),
        changed,
        () => undefined,
      );
      observer.journalStarted = started;
      try {
        await vi.waitFor(() => expect(started).toHaveBeenCalled());
        expect(started.mock.calls[0]![0]).toEqual({
          currentEventId: 500,
          replaying: true,
          volumes: [{ path: '/fixture', device: 7, uuid: 'A' }],
        });
        await vi.waitFor(async () => {
          const batch = await observer.take();
          expect(batch.historyDone).toBe(true);
          expect(batch).toMatchObject({
            paths: ['/fixture/made-while-closed.txt'],
            volumesChanged: true,
            fullReconciliation: false,
            // History is complete through the stream's start position.
            eventId: 500,
          });
        });
        expect(await watch.requests()).toEqual([
          {
            paths: ['/fixture'],
            exclude: ['/fixture/state'],
            since: 400,
            latencyMs: 100,
            volumes: ['/fixture'],
          },
        ]);
      } finally {
        await observer.close();
        await watch.cleanup();
      }
    });

    it('advances past ignored changes and tells only the backup inventory about them', async () => {
      const watch = await fakeWatch(`
        emit({ event: 'started', currentEventId: 10, replaying: false, volumes: [] });
        setTimeout(() => emit({ event: 'changes', events: [], ignored: ['/fixture/cache'], through: 42 }), 300);`);
      const observer = new FileChangeObserver(
        {
          ...journalOptions(watch.binaryPath, null, {
            sources: ['/fixture'],
            ignores: [{ kind: 'glob', pattern: '**/cache/**' }],
          }),
          inventoryEnabled: true,
        },
        () => undefined,
        () => undefined,
      );
      try {
        // The first batch has no checkpoint yet, so the inventory starts afresh.
        expect(await observer.take()).toMatchObject({ inventoryLostEvents: true });
        await vi.waitFor(async () =>
          expect(await observer.take()).toMatchObject({
            paths: [],
            inventoryPaths: ['/fixture/cache'],
            fullReconciliation: false,
            eventId: 42,
          }),
        );
        expect((await watch.requests())[0]).toMatchObject({
          sources: ['/fixture'],
          ignores: [{ kind: 'glob', pattern: '**/cache/**' }],
        });
      } finally {
        await observer.close();
        await watch.cleanup();
      }
    });

    // Regression (24 Dec 2026): under load macOS dropped this process's copy of
    // some changes every minute, and each time the whole disk was scanned.
    it('reads the journal again from the last change when only its own copy was dropped', async () => {
      const watch = await fakeWatch(`
        emit({ event: 'started', currentEventId: 10, replaying: runs > 0, volumes: [] });
        if (runs === 0) {
          emit({ event: 'changes', events: [[11, 0x100, '/fixture/before.txt']], through: 11 });
          emit({ event: 'changes', events: [[15, 0x1 | 0x2, '/fixture'], [16, 0x100, '/fixture/after.txt']], through: 16 });
        } else {
          emit({ event: 'changes', events: [[14, 0x100, '/fixture/missed.txt'], [16, 0x100, '/fixture/after.txt']], through: 16 });
        }`);
      const observer = new FileChangeObserver(
        journalOptions(watch.binaryPath, null, { retryDelaysMs: [10, 10, 10] }),
        () => undefined,
        () => undefined,
      );
      try {
        const paths = new Set<string>();
        await vi.waitFor(async () => {
          const batch = await observer.take();
          expect(batch.fullReconciliation).toBe(false);
          for (const changed of batch.paths) paths.add(changed);
          expect([...paths].sort()).toEqual([
            '/fixture/after.txt',
            '/fixture/before.txt',
            '/fixture/missed.txt',
          ]);
          expect(batch.eventId).toBe(16);
        });
        expect(
          (await watch.requests()).map((request) => (request as { since: number | null }).since),
        ).toEqual([null, 11]);
      } finally {
        await observer.close();
        await watch.cleanup();
      }
    });

    it('scans everything when reading the journal again keeps dropping at the same place', async () => {
      const watch = await fakeWatch(`
        emit({ event: 'started', currentEventId: 10, replaying: runs > 0, volumes: [] });
        emit({ event: 'changes', events: [[15, 0x1 | 0x2, '/fixture']], through: 15 });`);
      const observer = new FileChangeObserver(
        journalOptions(watch.binaryPath, null, { retryDelaysMs: [10, 10, 10] }),
        () => undefined,
        () => undefined,
      );
      try {
        await vi.waitFor(
          async () => expect(await observer.take()).toMatchObject({ fullReconciliation: true, eventId: 15 }),
          { timeout: 5_000 },
        );
        expect(await watch.requests()).toHaveLength(6);
      } finally {
        await observer.close();
        await watch.cleanup();
      }
    });

    it('rescans a subtree whose events were dropped, and everything when the watched root was', async () => {
      const watch = await fakeWatch(`
        emit({ event: 'started', currentEventId: 10, replaying: false, volumes: [] });
        emit({ event: 'changes', events: [[11, 0x1 | 0x2, '/fixture/busy']] });`);
      const observer = new FileChangeObserver(
        journalOptions(watch.binaryPath, null),
        () => undefined,
        () => undefined,
      );
      try {
        await vi.waitFor(async () =>
          expect(await observer.take()).toMatchObject({
            paths: ['/fixture/busy'],
            fullReconciliation: false,
            eventId: 11,
          }),
        );
      } finally {
        await observer.close();
        await watch.cleanup();
      }
      const rootWatch = await fakeWatch(`
        emit({ event: 'started', currentEventId: 10, replaying: false, volumes: [] });
        emit({ event: 'changes', events: [[12, 0x1 | 0x4, '/fixture']] });`);
      const rootObserver = new FileChangeObserver(
        journalOptions(rootWatch.binaryPath, null),
        () => undefined,
        () => undefined,
      );
      try {
        await vi.waitFor(async () =>
          expect(await rootObserver.take()).toMatchObject({ fullReconciliation: true, eventId: 12 }),
        );
      } finally {
        await rootObserver.close();
        await rootWatch.cleanup();
      }
    });

    it('resumes a stopped journal from its last event, then falls back to fs.watch', async () => {
      const watch = await fakeWatch(`
        if (runs < 2) {
          emit({ event: 'started', currentEventId: 20, replaying: runs > 0, volumes: [] });
          if (runs === 0) emit({ event: 'changes', events: [[21, 0x100, '/fixture/before-crash.txt']] });
          setTimeout(() => process.exit(3), 50);
        } else process.exit(3);`);
      const unavailable = vi.fn();
      const failed = vi.fn();
      const observer = new FileChangeObserver(
        journalOptions(watch.binaryPath, null, { retryDelaysMs: [10, 10] }),
        () => undefined,
        unavailable,
      );
      observer.journalFailed = failed;
      try {
        await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1), { timeout: 5_000 });
        expect(unavailable).toHaveBeenCalled();
        const requests = (await watch.requests()) as Array<{ since: number | null }>;
        expect(requests.map((request) => request.since)).toEqual([null, 21, 21]);
        expect(await observer.take()).toMatchObject({ paths: ['/fixture/before-crash.txt'], eventId: 21 });
      } finally {
        await observer.close();
        await watch.cleanup();
      }
    });

    it('falls back to fs.watch at once when the journal never starts', async () => {
      const watch = await fakeWatch(`process.exit(2);`);
      const failed = vi.fn();
      const observer = new FileChangeObserver(
        journalOptions(watch.binaryPath, 7),
        () => undefined,
        () => undefined,
      );
      observer.journalFailed = failed;
      try {
        await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1), { timeout: 900 });
        expect(await watch.requests()).toHaveLength(1);
      } finally {
        await observer.close();
        await watch.cleanup();
      }
    });
  });

  it('contains a worker failure, rejects pending/future batches and never enters a restart loop', async () => {
    let starts = 0;
    const unavailable = vi.fn();
    const observer = new FileChangeObserver(
      options,
      () => undefined,
      unavailable,
      (source, workerOptions) => {
        starts++;
        return new Worker(`${source}\nthrow new Error('synthetic worker failure');`, workerOptions);
      },
    );
    try {
      await vi.waitFor(() => expect(unavailable).toHaveBeenCalledTimes(1));
      await expect(observer.take()).rejects.toThrow('unavailable');
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(starts).toBe(1);
      expect(unavailable).toHaveBeenCalledTimes(1);
    } finally {
      await observer.close();
    }
  });
});
