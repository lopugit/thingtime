import { execFile } from 'node:child_process';
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SearchItem } from '@commander/protocol';

const run = promisify(execFile);

export const SYSTEM_SETTINGS_EXTENSIONS = '/System/Library/ExtensionKit/Extensions';
const SETTINGS_EXTENSION_POINT = 'com.apple.Settings.extension.ui';
const PARALLEL_READS = 8;

interface SettingsInfo {
  CFBundleIdentifier?: string;
  CFBundleDisplayName?: string;
  CFBundleName?: string;
  EXAppExtensionAttributes?: {
    EXExtensionPointIdentifier?: string;
    SettingsExtensionAttributes?: {
      allowsXAppleSystemPreferencesURLScheme?: boolean;
      hasPersonalities?: boolean;
      providesAvailabilityCheck?: boolean;
      searchTermsFileName?: string;
    };
  };
}

type SearchTerms = Record<string, { localizableStrings?: Array<{ title?: string; index?: string }> }>;

export interface SystemSettingsDestination {
  item: SearchItem;
  url: string;
}

async function readPlist<T>(file: string): Promise<T | undefined> {
  try {
    const { stdout } = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], {
      maxBuffer: 32 * 1024 * 1024,
    });
    return JSON.parse(stdout) as T;
  } catch {
    return undefined; // Missing, or holds a value JSON cannot: this page is skipped, the rest still load.
  }
}

/** The user's first language, its base language, then English. */
export function localeCandidates(language: string): string[] {
  const name = language.replaceAll('-', '_');
  const base = name.split('_')[0]!;
  return [...new Set([name, base, 'en'])];
}

async function preferredLanguage(): Promise<string> {
  try {
    const { stdout } = await run('/usr/bin/defaults', ['read', '-g', 'AppleLanguages']);
    return /[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*/u.exec(stdout)?.[0] ?? 'en';
  } catch {
    return 'en';
  }
}

/**
 * Reads the pages and sub-pages that macOS itself lists for System Settings
 * search, so a page added by a macOS update appears without a Commander change.
 * `knownUrls` are the pages Commander already names by hand.
 */
export async function discoverSystemSettings(
  knownUrls: ReadonlySet<string>,
  directory = SYSTEM_SETTINGS_EXTENSIONS,
  language?: string,
): Promise<SystemSettingsDestination[]> {
  let bundles: string[];
  try {
    bundles = (await readdir(directory)).filter((name) => name.endsWith('.appex')).sort();
  } catch {
    return [];
  }
  const locales = localeCandidates(language ?? (await preferredLanguage()));
  const destinations: SystemSettingsDestination[] = [];
  const queue = bundles.map((name) => path.join(directory, name, 'Contents'));
  await Promise.all(
    Array.from({ length: PARALLEL_READS }, async () => {
      for (let contents = queue.shift(); contents; contents = queue.shift())
        destinations.push(...(await readSettingsPage(contents, locales, knownUrls)));
    }),
  );
  return destinations;
}

async function readSettingsPage(
  contents: string,
  locales: string[],
  knownUrls: ReadonlySet<string>,
): Promise<SystemSettingsDestination[]> {
  const info = await readPlist<SettingsInfo>(path.join(contents, 'Info.plist'));
  const attributes = info?.EXAppExtensionAttributes;
  const settings = attributes?.SettingsExtensionAttributes;
  const pane = info?.CFBundleIdentifier;
  if (
    !pane ||
    attributes?.EXExtensionPointIdentifier !== SETTINGS_EXTENSION_POINT ||
    !settings?.allowsXAppleSystemPreferencesURLScheme
  )
    return [];
  const paneUrl = `x-apple.systempreferences:${pane}`;
  const known = knownUrls.has(paneUrl);
  // These pages only exist with certain hardware, accounts or profiles, and
  // macOS decides that in code. Only the ones named by hand are always there.
  if (!known && (settings.hasPersonalities || settings.providesAvailabilityCheck)) return [];

  const resources = path.join(contents, 'Resources');
  const names = await readPlist<Record<string, Record<string, string>>>(
    path.join(resources, 'InfoPlist.loctable'),
  );
  const localized = locales.map((locale) => names?.[locale]).find(Boolean);
  const name =
    localized?.CFBundleDisplayName ??
    localized?.CFBundleName ??
    info.CFBundleDisplayName ??
    info.CFBundleName;
  if (!name) return [];

  const destinations = new Map<string, SystemSettingsDestination>();
  const add = (title: string, subtitle: string, url: string, keywords: string[]) => {
    const id = `settings:${url}#${title}`;
    if (destinations.has(title) || knownUrls.has(url)) return;
    destinations.set(title, {
      url,
      item: {
        id,
        title,
        subtitle,
        kind: 'system',
        keywords: [...keywords, 'macos', 'system settings', 'system preferences'],
        icon: 'settings',
        favourite: false,
        actions: [{ id: 'run', title: 'Open in System Settings', shortcut: '↵' }],
      },
    });
  };
  add(`${name} Settings`, 'macOS System', paneUrl, [name]);

  const terms = settings.searchTermsFileName
    ? await readSearchTerms(resources, settings.searchTermsFileName, locales)
    : undefined;
  for (const [anchor, group] of Object.entries(terms ?? {}))
    for (const { title, index } of group.localizableStrings ?? [])
      if (title?.trim())
        add(
          title.trim(),
          `System Settings › ${name}`,
          `${paneUrl}?${encodeURIComponent(anchor)}`,
          (index ?? '')
            .split(',')
            .map((word) => word.trim())
            .filter(Boolean),
        );
  return [...destinations.values()];
}

async function readSearchTerms(
  resources: string,
  name: string,
  locales: string[],
): Promise<SearchTerms | undefined> {
  for (const folder of [...locales.map((locale) => `${locale}.lproj`), '.']) {
    const file = path.join(resources, folder, `${name}.searchTerms`);
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    )
      return readPlist<SearchTerms>(file);
  }
  return undefined;
}
