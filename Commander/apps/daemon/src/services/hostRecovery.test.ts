import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRuntimeOptions } from './config.js';
import {
  appendRecoveryLog,
  consumeCrashMarker,
  MIN_SERVICE_UPTIME_FOR_REOPEN_MS,
  shouldReopenHost,
} from './hostRecovery.js';

describe('host recovery', () => {
  const app = '/Applications/Commander.app';

  it('reopens a host that crashed after running for a while', () => {
    expect(shouldReopenHost(MIN_SERVICE_UPTIME_FOR_REOPEN_MS, app, true)).toBe(true);
    expect(shouldReopenHost(5 * 24 * 60 * 60 * 1000, app, true)).toBe(true);
  });

  it('leaves a force-quit host closed', () => {
    expect(shouldReopenHost(5 * 24 * 60 * 60 * 1000, app, false)).toBe(false);
  });

  it('does not reopen a host that crashed during launch, or without an app path', () => {
    expect(shouldReopenHost(MIN_SERVICE_UPTIME_FOR_REOPEN_MS - 1, app, true)).toBe(false);
    expect(shouldReopenHost(MIN_SERVICE_UPTIME_FOR_REOPEN_MS * 10, undefined, true)).toBe(false);
  });

  it('reads the crash marker once and removes it', () => {
    const marker = path.join(mkdtempSync(path.join(os.tmpdir(), 'commander-marker-')), '.crashed-1');
    expect(consumeCrashMarker(marker)).toBe(false);
    writeFileSync(marker, '');
    expect(consumeCrashMarker(marker)).toBe(true);
    expect(existsSync(marker)).toBe(false);
    expect(consumeCrashMarker(undefined)).toBe(false);
  });

  it('appends timestamped lines and creates the log folder', () => {
    const logFile = path.join(mkdtempSync(path.join(os.tmpdir(), 'commander-log-')), 'logs', 'Commander.log');
    appendRecoveryLog(logFile, 'first', new Date('2026-12-18T03:07:58Z'));
    appendRecoveryLog(logFile, 'second', new Date('2026-12-18T03:08:00Z'));
    const lines = readFileSync(logFile, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^2026-12-18T03:07:58\.000Z \[service \d+\] first$/);
  });

  it('never throws when the log cannot be written', () => {
    expect(() => appendRecoveryLog('/dev/null/not-a-folder/Commander.log', 'x')).not.toThrow();
    expect(() => appendRecoveryLog(undefined, 'x')).not.toThrow();
  });

  it('parses the relaunch and log arguments', () => {
    const options = parseRuntimeOptions([
      '--ui', '/tmp/ui',
      '--relaunch-app', '/Users/me/Applications/Commander.app',
      '--log-file', '/Users/me/Library/Logs/Commander/Commander.log',
    ]);
    expect(options.relaunchApp).toBe('/Users/me/Applications/Commander.app');
    expect(options.logFile).toBe('/Users/me/Library/Logs/Commander/Commander.log');
    expect(parseRuntimeOptions(['--ui', '/tmp/ui']).relaunchApp).toBeUndefined();
  });
});
