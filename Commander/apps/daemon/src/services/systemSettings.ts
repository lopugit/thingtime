import { execFile } from 'node:child_process';
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SearchItem } from '@commander/protocol';

const run = promisify(execFile);

export const SYSTEM_SETTINGS_EXTENSIONS = '/System/Library/ExtensionKit/Extensions';
const SETTINGS_EXTENSION_POINT = 'com.apple.Settings.extension.ui';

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

type LocalizedNames = Record<string, Record<string, string>>;

export interface SystemSettingsDestination {
  item: SearchItem;
  url: string;
}

/**
 * Converts every file in one child process: starting one per file blocks the
 * service for about a second just as it launches. A file that is missing, or
 * that JSON cannot hold, gives undefined and the rest still load.
 */
async function readPlists<T>(files: string[]): Promise<Array<T | undefined>> {
  if (!files.length) return [];
  const script = 'for file; do /usr/bin/plutil -convert json -o - "$file" 2>/dev/null; printf "\\0"; done';
  const { stdout } = await run('/bin/sh', ['-c', script, 'sh', ...files], { maxBuffer: 64 * 1024 * 1024 });
  const documents = stdout.split('\0');
  return files.map((_, index) => {
    try {
      return JSON.parse(documents[index] ?? '') as T;
    } catch {
      return undefined;
    }
  });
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
  const contents = bundles.map((name) => path.join(directory, name, 'Contents'));
  const infos = await readPlists<SettingsInfo>(contents.map((folder) => path.join(folder, 'Info.plist')));
  const pages = infos.flatMap((info, index) => {
    const page = settingsPage(info, knownUrls);
    return page ? [{ ...page, resources: path.join(contents[index]!, 'Resources') }] : [];
  });
  const names = await readPlists<LocalizedNames>(
    pages.map(({ resources }) => path.join(resources, 'InfoPlist.loctable')),
  );
  const terms = await readPlists<SearchTerms>(
    await Promise.all(
      pages.map(({ resources, termsName }) => searchTermsFile(resources, termsName, locales)),
    ),
  );
  return pages.flatMap((page, index) =>
    pageDestinations(page, locales, names[index], terms[index], knownUrls),
  );
}

function settingsPage(info: SettingsInfo | undefined, knownUrls: ReadonlySet<string>) {
  const attributes = info?.EXAppExtensionAttributes;
  const settings = attributes?.SettingsExtensionAttributes;
  const pane = info?.CFBundleIdentifier;
  if (
    !pane ||
    attributes?.EXExtensionPointIdentifier !== SETTINGS_EXTENSION_POINT ||
    !settings?.allowsXAppleSystemPreferencesURLScheme
  )
    return undefined;
  const paneUrl = `x-apple.systempreferences:${pane}`;
  // These pages only exist with certain hardware, accounts or profiles, and
  // macOS decides that in code. Only the ones named by hand are always there.
  if (!knownUrls.has(paneUrl) && (settings.hasPersonalities || settings.providesAvailabilityCheck))
    return undefined;
  return {
    paneUrl,
    fallbackName: info.CFBundleDisplayName ?? info.CFBundleName,
    termsName: settings.searchTermsFileName,
  };
}

function pageDestinations(
  { paneUrl, fallbackName }: { paneUrl: string; fallbackName: string | undefined },
  locales: string[],
  names: LocalizedNames | undefined,
  terms: SearchTerms | undefined,
  knownUrls: ReadonlySet<string>,
): SystemSettingsDestination[] {
  const localized = locales.map((locale) => names?.[locale]).find(Boolean);
  const name = localized?.CFBundleDisplayName ?? localized?.CFBundleName ?? fallbackName;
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

async function searchTermsFile(
  resources: string,
  name: string | undefined,
  locales: string[],
): Promise<string> {
  if (name)
    for (const folder of [...locales.map((locale) => `${locale}.lproj`), '.']) {
      const file = path.join(resources, folder, `${name}.searchTerms`);
      if (
        await access(file).then(
          () => true,
          () => false,
        )
      )
        return file;
    }
  return ''; // This page has no sub-pages to list.
}
