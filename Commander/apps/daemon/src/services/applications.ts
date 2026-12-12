import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SearchItem } from '@commander/protocol';
import { pathActions } from './pathActions.js';

const macApplicationDirectories = [
  '/Applications',
  '/Applications/Utilities',
  '/System/Applications',
  '/System/Applications/Utilities',
  path.join(os.homedir(), 'Applications'),
];

// macOS app subscriptions commonly use one container directory below
// /Applications (for example /Applications/Setapp/CleanMyMac.app). Keep this
// deliberately bounded: Rust stops descending when it reaches an .app bundle,
// so this finds managed apps without walking their contents.
export const APPLICATION_DISCOVERY_MAX_DEPTH = 2;
const execFileAsync = promisify(execFile);

export function applicationDirectories(platform: 'macos' | 'windows' | 'linux'): string[] {
  if (platform === 'macos') return [...macApplicationDirectories];
  if (platform === 'windows')
    return [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter((value): value is string => Boolean(value))
      .map((value) => path.resolve(value));
  return ['/usr/share/applications', path.join(os.homedir(), '.local', 'share', 'applications')];
}

export async function discoverApplications(): Promise<SearchItem[]> {
  if (process.platform !== 'darwin') return [];
  // Spotlight can enumerate application bundles across every indexed volume
  // without recursively crawling the disk. The Rust indexer remains the
  // authoritative full-volume inventory; this is its failure
  // fallback, and the direct scan covers a managed container Spotlight has
  // not indexed yet.
  const [spotlight, direct] = await Promise.all([
    discoverApplicationsWithSpotlight(),
    discoverApplicationsIn(macApplicationDirectories),
  ]);
  return deduplicateApplications([...spotlight, ...direct]);
}

export async function discoverApplicationsIn(directories: readonly string[]): Promise<SearchItem[]> {
  const applications = await Promise.all(
    directories.map((directory) => readApplications(directory, APPLICATION_DISCOVERY_MAX_DEPTH)),
  );
  return deduplicateApplications(applications.flat());
}

export interface ApplicationFolderSweep {
  /** Application bundles found in the swept folders, to the discovery depth. */
  applications: string[];
  /** Directories whose children were read completely. */
  directories: Set<string>;
  /** Every child path seen in those directories, of any file type. */
  entries: Set<string>;
}

/**
 * Reads the standard application folders directly. It costs a handful of
 * directory reads, so the daemon can run it at launch, after any gap in live
 * notifications and on every scheduling tick: an app installed while Commander
 * was not running, or whose event was missed, appears without waiting for a
 * whole-volume reconciliation. Only a directory that was read completely can
 * prove that one of its children is gone.
 */
export async function sweepApplicationFolders(
  directories: readonly string[],
  maxDepth = APPLICATION_DISCOVERY_MAX_DEPTH,
): Promise<ApplicationFolderSweep> {
  const sweep: ApplicationFolderSweep = { applications: [], directories: new Set(), entries: new Set() };
  const visit = async (directory: string, remainingDepth: number): Promise<void> => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return; // Unreadable is unknown, never evidence that its apps were removed.
    }
    const canonical = canonicalApplicationPath(directory);
    sweep.directories.add(canonical);
    const nested: string[] = [];
    for (const entry of entries) {
      const entryPath = path.join(canonical, entry.name);
      sweep.entries.add(entryPath);
      if (!entry.isDirectory()) continue; // Never follow links out of these folders.
      if (entry.name.toLowerCase().endsWith('.app')) sweep.applications.push(entryPath);
      else if (remainingDepth > 1) nested.push(path.join(directory, entry.name));
    }
    await Promise.all(nested.map((child) => visit(child, remainingDepth - 1)));
  };
  await Promise.all([...new Set(directories)].map((directory) => visit(directory, maxDepth)));
  sweep.applications = [...new Set(sweep.applications)];
  return sweep;
}

function canonicalApplicationPath(candidate: string): string {
  return process.platform === 'darwin' && candidate.startsWith('/System/Volumes/Data/')
    ? candidate.slice('/System/Volumes/Data'.length)
    : candidate;
}

async function discoverApplicationsWithSpotlight(): Promise<SearchItem[]> {
  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/mdfind',
      ['kMDItemContentType == "com.apple.application-bundle"'],
      { maxBuffer: 8 * 1024 * 1024 },
    );
    return stdout
      .split(/\r?\n/u)
      .map((value) => value.trim())
      .filter((value) => path.isAbsolute(value) && value.toLowerCase().endsWith('.app'))
      .map((applicationPath) => applicationItem(applicationPath, path.basename(applicationPath)));
  } catch {
    return [];
  }
}

async function readApplications(directory: string, remainingDepth: number): Promise<SearchItem[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const applications: SearchItem[] = [];
    const nestedDirectories: string[] = [];
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory() && entry.name.toLowerCase().endsWith('.app')) {
        applications.push(applicationItem(entryPath, entry.name));
      } else if (entry.isDirectory() && remainingDepth > 1) {
        // Do not follow symlinks: an application scan should never escape its
        // known roots or recursively traverse another mounted volume.
        nestedDirectories.push(entryPath);
      }
    }
    const nested = await Promise.all(
      nestedDirectories.map((nestedDirectory) => readApplications(nestedDirectory, remainingDepth - 1)),
    );
    return [...applications, ...nested.flat()];
  } catch {
    return [];
  }
}

function applicationItem(applicationPath: string, fileName: string): SearchItem {
  if (process.platform === 'darwin' && applicationPath.startsWith('/System/Volumes/Data/')) {
    applicationPath = applicationPath.slice('/System/Volumes/Data'.length);
  }
  const title = fileName.slice(0, -4);
  return {
    id: `app:${applicationPath}`,
    title,
    subtitle: applicationPath,
    kind: 'application' as const,
    keywords: ['app', 'application', title.toLowerCase()],
    icon: 'application',
    path: applicationPath,
    favourite: false,
    actions: pathActions('application'),
  } satisfies SearchItem;
}

function deduplicateApplications(items: SearchItem[]): SearchItem[] {
  const paths = new Set<string>();
  return items.filter((item) => {
    const key = item.path ?? item.id;
    if (paths.has(key)) return false;
    paths.add(key);
    return true;
  });
}
