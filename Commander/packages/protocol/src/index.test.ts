import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INDEXING_LIVE_UPDATES,
  DEFAULT_INDEXING_RESOURCE_LIMITS,
  DEFAULT_INDEXING_SETTINGS,
  fuzzyTextScore,
  hasIgnorePreset,
  INDEXING_FULL_SCAN_WHEN_NEEDED,
  INDEXING_IGNORE_PRESETS,
  INDEXING_MAX_LIVE_DELAY_MS,
  INDEXING_MAX_REFRESH_INTERVAL_MINUTES,
  INDEXING_SETTINGS_VERSION,
  isSettingsTab,
  normalizeActivitySettings,
  normalizeCalculatorSettings,
  normalizeCommanderThingtimeCustomEnvironments,
  normalizeIndexingSettings,
  normalizeSearchCacheSettings,
  normalizeSearchCategoryOrder,
  normalizeSearchPreferences,
  normalizeWindowPinningSettings,
  recordSearchPreference,
  withIgnorePreset,
} from './index.js';

describe('Commander presentation settings', () => {
  it('recognizes the locally sampled Activity settings tab', () => {
    expect(isSettingsTab('activity')).toBe(true);
    expect(isSettingsTab('metrics')).toBe(false);
  });

  it('normalizes category ordering without duplicates and restores missing categories', () => {
    expect(normalizeSearchCategoryOrder(['files', 'files', 'commands'])).toEqual([
      'files',
      'commands',
      'applications',
    ]);
  });

  it('bounds cache and window pinning preferences while preserving valid overrides', () => {
    expect(
      normalizeSearchCacheSettings({
        enabled: false,
        directory: ' ~/Commander Cache ',
        maxSizeBytes: Number.MAX_SAFE_INTEGER,
        ttlMinutes: 1,
      }),
    ).toMatchObject({
      enabled: false,
      directory: '~/Commander Cache',
      maxSizeBytes: 2 * 1024 * 1024 * 1024,
      ttlMinutes: 5,
    });
    expect(
      normalizeWindowPinningSettings({
        enabled: true,
        defaultPinned: true,
        focusRecentOnCurrentDisplay: false,
        shortcut: ' Command+Shift+P ',
      }),
    ).toEqual({
      enabled: true,
      defaultPinned: true,
      focusRecentOnCurrentDisplay: false,
      shortcut: 'Command+Shift+P',
    });
  });

  it('normalizes automatic calculator preferences and bounds displayed precision', () => {
    expect(normalizeCalculatorSettings(undefined)).toEqual({ enabled: true, maxDecimalPlaces: 10 });
    expect(normalizeCalculatorSettings({ enabled: false, maxDecimalPlaces: 99 })).toEqual({
      enabled: false,
      maxDecimalPlaces: 14,
    });
    expect(normalizeCalculatorSettings({ enabled: true, maxDecimalPlaces: -4 })).toEqual({
      enabled: true,
      maxDecimalPlaces: 0,
    });
  });

  it('keeps costly automatic network speed testing opt-in and bounds its interval', () => {
    expect(normalizeActivitySettings(undefined)).toEqual({
      periodicSpeedTestEnabled: false,
      periodicSpeedTestIntervalMinutes: 15,
    });
    expect(
      normalizeActivitySettings({ periodicSpeedTestEnabled: true, periodicSpeedTestIntervalMinutes: 1 }),
    ).toEqual({ periodicSpeedTestEnabled: true, periodicSpeedTestIntervalMinutes: 5 });
    expect(
      normalizeActivitySettings({ periodicSpeedTestEnabled: true, periodicSpeedTestIntervalMinutes: 99_999 }),
    ).toEqual({ periodicSpeedTestEnabled: true, periodicSpeedTestIntervalMinutes: 1440 });
  });

  it('keeps valid custom Thingtime environments while rejecting malformed and duplicate entries', () => {
    expect(
      normalizeCommanderThingtimeCustomEnvironments([
        {
          id: 'staging',
          name: ' Staging ',
          baseUrl: 'https://staging.thingtime.com/',
          clientId: ' ttapp_staging ',
        },
        {
          id: 'staging',
          name: 'Duplicate',
          baseUrl: 'https://duplicate.example',
          clientId: 'ttapp_duplicate',
        },
        { id: 'bad', name: 'Bad', baseUrl: 'javascript:alert(1)', clientId: 'ttapp_bad' },
      ]),
    ).toEqual([
      {
        id: 'staging',
        name: 'Staging',
        baseUrl: 'https://staging.thingtime.com',
        clientId: 'ttapp_staging',
      },
    ]);
  });
});

describe('normalizeIndexingSettings', () => {
  it('migrates legacy settings to safe local indexing defaults', () => {
    expect(normalizeIndexingSettings(undefined)).toEqual(DEFAULT_INDEXING_SETTINGS);
  });

  it('upgrades the former singleton home-directory default to whole-volume indexing', () => {
    expect(normalizeIndexingSettings({ version: 4, roots: ['~'] }).roots).toEqual(['/']);
    expect(normalizeIndexingSettings({ version: 4, roots: ['~/Projects'] }).roots).toEqual(['~/Projects']);
  });

  it('preserves valid roots and wildcard/regex rules while enforcing resource bounds', () => {
    expect(
      normalizeIndexingSettings({
        enabled: false,
        roots: [' ~/Documents ', '~/Documents', '/Volumes/Work'],
        respectGitIgnore: false,
        includeHidden: true,
        customIgnores: [
          { kind: 'glob', pattern: ' **/build/** ' },
          { kind: 'regex', pattern: '(^|/)scratch-[0-9]+' },
          { kind: 'unknown', pattern: 'discarded' },
        ],
        refreshIntervalMinutes: 1,
        maxEntries: 99_000_000,
        resourceLimits: {
          maxThreads: 99,
          maxParallelism: 0,
          maxOpenDirectories: 999,
          maxCpuPercent: 1,
          maxMemoryMiB: 999_999,
        },
      }),
    ).toEqual({
      version: INDEXING_SETTINGS_VERSION,
      enabled: false,
      roots: ['~/Documents', '/Volumes/Work'],
      respectGitIgnore: false,
      includeHidden: true,
      customIgnores: [
        { kind: 'glob', pattern: '**/build/**' },
        { kind: 'regex', pattern: '(^|/)scratch-[0-9]+' },
      ],
      refreshIntervalMinutes: 5,
      maxEntries: 99_000_000,
      customTimeoutMs: null,
      liveUpdates: DEFAULT_INDEXING_LIVE_UPDATES,
      resourceLimits: {
        maxThreads: 64,
        maxParallelism: 1,
        maxOpenDirectories: 256,
        maxCpuPercent: 5,
        maxMemoryMiB: 131_072,
      },
    });
  });

  it('allows an intentionally empty custom ignore list', () => {
    expect(normalizeIndexingSettings({ customIgnores: [] }).customIgnores).toEqual([]);
  });

  it('migrates missing machine resource limits without changing valid custom values', () => {
    expect(normalizeIndexingSettings({}).resourceLimits).toEqual(DEFAULT_INDEXING_RESOURCE_LIMITS);
    expect(
      normalizeIndexingSettings({
        resourceLimits: {
          maxThreads: 7,
          maxParallelism: 3,
          maxOpenDirectories: 11,
          maxCpuPercent: 42,
          maxMemoryMiB: 768,
        },
      }).resourceLimits,
    ).toEqual({
      maxThreads: 7,
      maxParallelism: 3,
      maxOpenDirectories: 11,
      maxCpuPercent: 42,
      maxMemoryMiB: 768,
    });
  });

  it('keeps a positive custom timeout without imposing a product cap', () => {
    expect(normalizeIndexingSettings({ customTimeoutMs: Number.MAX_SAFE_INTEGER }).customTimeoutMs).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(normalizeIndexingSettings({ customTimeoutMs: 900_000 }).customTimeoutMs).toBe(900_000);
    expect(normalizeIndexingSettings({ customTimeoutMs: 0 }).customTimeoutMs).toBeNull();
    expect(normalizeIndexingSettings({ customTimeoutMs: 2.5 }).customTimeoutMs).toBeNull();
  });

  it('keeps full scans on demand only or on a schedule of up to a week', () => {
    expect(
      normalizeIndexingSettings({ refreshIntervalMinutes: INDEXING_FULL_SCAN_WHEN_NEEDED })
        .refreshIntervalMinutes,
    ).toBe(INDEXING_FULL_SCAN_WHEN_NEEDED);
    expect(normalizeIndexingSettings({ refreshIntervalMinutes: 3 * 24 * 60 }).refreshIntervalMinutes).toBe(
      3 * 24 * 60,
    );
    expect(normalizeIndexingSettings({ refreshIntervalMinutes: 99_999_999 }).refreshIntervalMinutes).toBe(
      INDEXING_MAX_REFRESH_INTERVAL_MINUTES,
    );
    expect(normalizeIndexingSettings({ refreshIntervalMinutes: -1 }).refreshIntervalMinutes).toBe(5);
  });

  it('gives live updates their own delay and timeout, independent of full scans', () => {
    expect(normalizeIndexingSettings({ customTimeoutMs: 300_000 }).liveUpdates).toEqual(
      DEFAULT_INDEXING_LIVE_UPDATES,
    );
    expect(
      normalizeIndexingSettings({
        customTimeoutMs: 300_000,
        liveUpdates: { enabled: false, delayMs: 50, timeoutMs: 20_000 },
      }),
    ).toMatchObject({
      customTimeoutMs: 300_000,
      liveUpdates: { enabled: false, delayMs: 50, timeoutMs: 20_000 },
    });
    expect(
      normalizeIndexingSettings({ liveUpdates: { enabled: 'yes', delayMs: 99_999_999, timeoutMs: 0 } })
        .liveUpdates,
    ).toEqual({ enabled: true, delayMs: INDEXING_MAX_LIVE_DELAY_MS, timeoutMs: null });
    expect(
      normalizeIndexingSettings({ liveUpdates: { delayMs: -5, timeoutMs: null } }).liveUpdates,
    ).toMatchObject({
      delayMs: 0,
      timeoutMs: null,
    });
  });

  it('adds the noindex default to the previous built-in ignore set', () => {
    const migrated = normalizeIndexingSettings({
      customIgnores: DEFAULT_INDEXING_SETTINGS.customIgnores.slice(0, -1),
      refreshIntervalMinutes: 30,
      maxEntries: 2_000_000,
    });
    expect(migrated.customIgnores).toEqual(DEFAULT_INDEXING_SETTINGS.customIgnores);
    expect(migrated.refreshIntervalMinutes).toBe(360);
    expect(migrated.maxEntries).toBeNull();
    expect(migrated.includeHidden).toBe(true);
    expect(migrated.version).toBe(INDEXING_SETTINGS_VERSION);
  });

  it('migrates former built-in caps and hidden-file defaults while preserving current choices', () => {
    const legacy = normalizeIndexingSettings({
      includeHidden: false,
      maxEntries: 500_000,
      customIgnores: DEFAULT_INDEXING_SETTINGS.customIgnores,
    });
    expect(legacy).toMatchObject({ includeHidden: true, maxEntries: null });

    const versionTwo = normalizeIndexingSettings({
      version: 2,
      includeHidden: false,
      maxEntries: 500_000,
      customIgnores: [{ kind: 'regex', pattern: '^custom/' }],
    });
    expect(versionTwo).toMatchObject({ includeHidden: true, maxEntries: null });

    const explicit = normalizeIndexingSettings({
      version: INDEXING_SETTINGS_VERSION,
      includeHidden: false,
      maxEntries: 250_000,
      customIgnores: DEFAULT_INDEXING_SETTINGS.customIgnores,
    });
    expect(explicit).toMatchObject({ includeHidden: false, maxEntries: 250_000 });
  });
});

describe('ignore presets', () => {
  const preset = (id: string) => INDEXING_IGNORE_PRESETS.find((candidate) => candidate.id === id)!;

  it('ticks and unticks exactly one preset among other rules', () => {
    const custom = [{ kind: 'glob' as const, pattern: '**/build/**' }];
    const both = withIgnorePreset(withIgnorePreset(custom, preset('macos'), true), preset('linux'), true);
    expect(hasIgnorePreset(both, preset('macos'))).toBe(true);
    expect(hasIgnorePreset(both, preset('linux'))).toBe(true);
    expect(hasIgnorePreset(both, preset('windows'))).toBe(false);
    expect(withIgnorePreset(both, preset('macos'), true)).toEqual(both);
    const linuxOnly = withIgnorePreset(both, preset('macos'), false);
    expect(hasIgnorePreset(linuxOnly, preset('macos'))).toBe(false);
    expect(linuxOnly).toEqual([...custom, ...preset('linux').rules]);
  });

  it('adds the platform preset once to an unchanged built-in list, then keeps the user’s choice', () => {
    const migrated = normalizeIndexingSettings(
      { version: 5, customIgnores: DEFAULT_INDEXING_SETTINGS.customIgnores, includeHidden: false, maxEntries: 9 },
      'macos',
    );
    expect(migrated.version).toBe(INDEXING_SETTINGS_VERSION);
    expect(hasIgnorePreset(migrated.customIgnores, preset('macos'))).toBe(true);
    expect(hasIgnorePreset(migrated.customIgnores, preset('windows'))).toBe(false);
    // Version 5 choices are not reset by the version 6 migration.
    expect(migrated).toMatchObject({ includeHidden: false, maxEntries: 9 });

    const unticked = { ...migrated, customIgnores: withIgnorePreset(migrated.customIgnores, preset('macos'), false) };
    expect(normalizeIndexingSettings(unticked, 'macos').customIgnores).toEqual(unticked.customIgnores);
    expect(hasIgnorePreset(normalizeIndexingSettings(undefined, 'windows').customIgnores, preset('windows'))).toBe(true);
    expect(normalizeIndexingSettings({ version: 5, customIgnores: [] }, 'macos').customIgnores).toEqual([]);
    const custom = [{ kind: 'regex' as const, pattern: '^mine/' }];
    expect(normalizeIndexingSettings({ version: 5, customIgnores: custom }, 'linux').customIgnores).toEqual(custom);
    expect(normalizeIndexingSettings({ version: 5 }).customIgnores).toEqual(DEFAULT_INDEXING_SETTINGS.customIgnores);
  });

  it('adds the Time Machine rules once to a ticked macOS preset, and not to an unticked one', () => {
    const timeMachine = preset('macos').rules.filter((rule) => /backup|timemachine/i.test(rule.pattern));
    expect(timeMachine).toHaveLength(4);
    const ticked = withIgnorePreset([{ kind: 'glob', pattern: '**/build/**' }], preset('macos'), true).filter(
      (rule) => !timeMachine.some((added) => added.pattern === rule.pattern),
    );
    const upgraded = normalizeIndexingSettings({ version: 6, customIgnores: ticked }, 'macos');
    expect(upgraded.customIgnores).toEqual([...ticked, ...timeMachine]);

    // Removing them afterwards is the user's choice and stays.
    expect(normalizeIndexingSettings({ ...upgraded, customIgnores: ticked }, 'macos').customIgnores).toEqual(ticked);
    const unticked = DEFAULT_INDEXING_SETTINGS.customIgnores;
    expect(normalizeIndexingSettings({ version: 6, customIgnores: unticked }, 'macos').customIgnores).toEqual(unticked);
    expect(normalizeIndexingSettings({ version: 6, customIgnores: ticked }, 'linux').customIgnores).toEqual(ticked);
  });
});

describe('search preference learning', () => {
  it('normalizes query casing and increments only the selected query/item/action tuple', () => {
    const first = recordSearchPreference([], ' RayCast Start ', 'index:file:raycast', 'open', 100);
    const second = recordSearchPreference(first, 'raycast start', 'index:file:raycast', 'open', 200);
    const third = recordSearchPreference(second, 'raycast start', 'index:file:other', 'open', 300);

    expect(third).toEqual([
      {
        query: 'raycast start',
        itemId: 'index:file:other',
        actionId: 'open',
        count: 1,
        lastSelectedAtMs: 300,
      },
      {
        query: 'raycast start',
        itemId: 'index:file:raycast',
        actionId: 'open',
        count: 2,
        lastSelectedAtMs: 200,
      },
    ]);
  });

  it('drops malformed preference rows and merges duplicate persisted rows', () => {
    expect(
      normalizeSearchPreferences([
        { query: 'SET', itemId: 'settings', actionId: 'open', count: 2, lastSelectedAtMs: 10 },
        { query: 'set', itemId: 'settings', actionId: 'open', count: 3, lastSelectedAtMs: 20 },
        { query: 'set', itemId: '', actionId: 'open', count: 999, lastSelectedAtMs: 30 },
      ]),
    ).toEqual([
      {
        query: 'set',
        itemId: 'settings',
        actionId: 'open',
        count: 5,
        lastSelectedAtMs: 20,
      },
    ]);
  });
});

describe('fuzzyTextScore', () => {
  it('matches omissions, substitutions, and transpositions but rejects unrelated text', () => {
    expect(fuzzyTextScore('settngs', 'Commander Settings')).toBeGreaterThanOrEqual(0);
    expect(fuzzyTextScore('nite', 'note')).toBeGreaterThanOrEqual(0);
    expect(fuzzyTextScore('raycsat', 'raycast-start')).toBeGreaterThanOrEqual(0);
    expect(fuzzyTextScore('raycsat', 'unrelated')).toBe(-1);
  });

  it('treats a space-separated query as an exact filename title', () => {
    expect(fuzzyTextScore('raycast stop', 'raycast-stop')).toBe(100_000);
    expect(fuzzyTextScore('raycast stop', 'raycast-stop')).toBeGreaterThan(
      fuzzyTextScore('raycast stop', 'raycast-start'),
    );
  });
});
