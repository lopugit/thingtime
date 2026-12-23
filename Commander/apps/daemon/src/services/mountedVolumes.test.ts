import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { mountedVolumeRoots } from './indexing.js';

// Regression (23 Dec 2026): each backup added and then removed millions of
// files under the Time Machine disk.
it('indexes ordinary external disks but not Time Machine disks', async () => {
  const volumes = await mkdtemp(path.join(os.tmpdir(), 'commander-volumes-'));
  try {
    for (const directory of [
      'Backups/2026-12-22-203425.previous/Data',
      '.timemachine/ABC/2026-12-22-203425.backup',
      'com.apple.TimeMachine.localsnapshots',
      'Photos/2026-12-22-203425',
      'Empty',
    ])
      await mkdir(path.join(volumes, directory), { recursive: true });
    expect((await mountedVolumeRoots(volumes)).sort()).toEqual([
      path.join(volumes, 'Empty'),
      path.join(volumes, 'Photos'),
    ]);
  } finally {
    await rm(volumes, { recursive: true, force: true });
  }
});
