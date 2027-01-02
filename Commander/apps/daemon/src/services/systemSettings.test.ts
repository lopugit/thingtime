import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverSystemSettings, localeCandidates } from './systemSettings.js';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'commander-settings-'));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

async function page(id: string, settings: object, files: Record<string, object> = {}) {
  const contents = path.join(directory, `${id}.appex`, 'Contents');
  const all = {
    'Info.plist': {
      CFBundleIdentifier: id,
      CFBundleDisplayName: id,
      EXAppExtensionAttributes: {
        EXExtensionPointIdentifier: 'com.apple.Settings.extension.ui',
        SettingsExtensionAttributes: { allowsXAppleSystemPreferencesURLScheme: true, ...settings },
      },
    },
    ...files,
  };
  for (const [name, value] of Object.entries(all)) {
    const file = path.join(contents, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value)); // plutil reads JSON as well as plists.
  }
}

it('tries the exact language, then its base, then English', () => {
  expect(localeCandidates('en-AU')).toEqual(['en_AU', 'en']);
  expect(localeCandidates('fr-CA')).toEqual(['fr_CA', 'fr', 'en']);
});

describe.skipIf(process.platform !== 'darwin')('discoverSystemSettings', () => {
  it('finds new pages and the sub-pages of every page, in the user’s language', async () => {
    await page(
      'test.motion',
      { searchTermsFileName: 'Motion' },
      {
        'Resources/InfoPlist.loctable': { fr: { CFBundleDisplayName: 'Mouvement' } },
        'Resources/fr.lproj/Motion.searchTerms': {
          REDUCE: { localizableStrings: [{ title: 'Réduire', index: 'animation, parallaxe' }] },
        },
      },
    );
    const found = await discoverSystemSettings(new Set(), directory, 'fr-CA');
    expect(found.map(({ url, item }) => [url, item.title, item.subtitle])).toEqual([
      ['x-apple.systempreferences:test.motion', 'Mouvement Settings', 'macOS System'],
      ['x-apple.systempreferences:test.motion?REDUCE', 'Réduire', 'System Settings › Mouvement'],
    ]);
    expect(found[1]?.item.keywords).toEqual(expect.arrayContaining(['animation', 'parallaxe']));
  });

  it('does not repeat pages named by hand, and leaves out pages this Mac may not have', async () => {
    await page('test.known', { hasPersonalities: true });
    await page('test.classroom', { providesAvailabilityCheck: true });
    await page('test.nolink', { allowsXAppleSystemPreferencesURLScheme: false });
    expect(
      await discoverSystemSettings(new Set(['x-apple.systempreferences:test.known']), directory, 'en'),
    ).toEqual([]);
    expect(await discoverSystemSettings(new Set(), path.join(directory, 'missing'), 'en')).toEqual([]);
  });
});
