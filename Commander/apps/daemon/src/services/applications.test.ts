import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APPLICATION_DISCOVERY_MAX_DEPTH,
  discoverApplicationsIn,
  sweepApplicationFolders,
} from './applications.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('macOS application discovery', () => {
  it('finds an application inside a managed /Applications container without descending into bundles', async () => {
    const applications = await mkdtemp(path.join(os.tmpdir(), 'commander-applications-'));
    temporaryDirectories.push(applications);
    await mkdir(path.join(applications, 'Setapp', 'CleanMyMac.app', 'Contents', 'Helpers', 'Internal.app'), {
      recursive: true,
    });

    const discovered = await discoverApplicationsIn([applications]);

    expect(APPLICATION_DISCOVERY_MAX_DEPTH).toBeGreaterThanOrEqual(2);
    expect(discovered).toEqual([
      expect.objectContaining({
        id: `app:${path.join(applications, 'Setapp', 'CleanMyMac.app')}`,
        title: 'CleanMyMac',
        subtitle: path.join(applications, 'Setapp', 'CleanMyMac.app'),
        kind: 'application',
      }),
    ]);
  });

  it('keeps separate application installs with the same display name across scan roots', async () => {
    const first = await mkdtemp(path.join(os.tmpdir(), 'commander-applications-first-'));
    const second = await mkdtemp(path.join(os.tmpdir(), 'commander-applications-second-'));
    temporaryDirectories.push(first, second);
    await Promise.all([
      mkdir(path.join(first, 'CleanMyMac.app')),
      mkdir(path.join(second, 'Setapp', 'CleanMyMac.app'), { recursive: true }),
    ]);

    const discovered = await discoverApplicationsIn([first, second]);

    expect(discovered).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: 'CleanMyMac', subtitle: path.join(first, 'CleanMyMac.app') }),
        expect.objectContaining({
          title: 'CleanMyMac',
          subtitle: path.join(second, 'Setapp', 'CleanMyMac.app'),
        }),
      ]),
    );
  });

  it('sweeps application folders cheaply: no bundle contents, no links and unreadable folders stay unknown', async () => {
    const applications = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-sweep-')));
    const outside = await realpath(await mkdtemp(path.join(os.tmpdir(), 'commander-sweep-outside-')));
    temporaryDirectories.push(applications, outside);
    await mkdir(path.join(applications, 'Top.app', 'Contents', 'Helpers', 'Helper.app'), { recursive: true });
    await mkdir(path.join(applications, 'Setapp', 'Managed.app'), { recursive: true });
    await mkdir(path.join(outside, 'Linked.app'));
    await symlink(path.join(outside, 'Linked.app'), path.join(applications, 'Linked.app'));
    await writeFile(path.join(applications, 'notes.txt'), 'not an app');

    const sweep = await sweepApplicationFolders([applications, path.join(applications, 'missing')]);

    expect(sweep.applications.sort()).toEqual(
      [path.join(applications, 'Setapp', 'Managed.app'), path.join(applications, 'Top.app')].sort(),
    );
    expect([...sweep.directories].sort()).toEqual([applications, path.join(applications, 'Setapp')].sort());
    // Every listed entry is known, so a catalogue app missing from it was removed.
    expect(sweep.entries).toContain(path.join(applications, 'Linked.app'));
    expect(sweep.entries).not.toContain(path.join(applications, 'Top.app', 'Contents'));
  });
});
