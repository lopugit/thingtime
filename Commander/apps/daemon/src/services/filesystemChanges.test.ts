import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { FILE_CHANGE_WORKER_SOURCE, FileChangeObserver } from './filesystemChanges.js';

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
      expect(paths.length).toBeLessThanOrEqual(1024);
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
    ['an unnamed event', "recordChange('change', null, '/outside')", false],
    ['a volume mount', "recordChange('rename', 'External', '/Volumes')", true],
  ])(
    'requests full reconciliation for %s without relying on path deltas',
    async (_reason, event, volumesChanged) => {
      const changed = vi.fn();
      const observer = new FileChangeObserver(
        options,
        changed,
        () => undefined,
        (source, workerOptions) => new Worker(`${source}\n${event};`, workerOptions),
      );
      try {
        await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
        expect(await observer.take()).toMatchObject({ paths: [], fullReconciliation: true, volumesChanged });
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

  it('keeps an app copied out of a newly mounted disk image after the mount requests full reconciliation', async () => {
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
        fullReconciliation: true,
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
