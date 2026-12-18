import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * A host that dies this soon after starting the service most likely crashes
 * on launch, so reopening it would only start a relaunch loop.
 */
export const MIN_SERVICE_UPTIME_FOR_REOPEN_MS = 60_000;

/** Pause before reopening, so a logout's SIGTERM can still cancel it. */
export const REOPEN_GRACE_MS = 2_000;

/** Longest a shutdown may wait for the server to close before exiting anyway. */
export const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * The native host stops the service with SIGTERM before it quits normally.
 * The parent vanishing without that means the app crashed or was killed.
 */
export function shouldReopenHost(serviceUptimeMs: number, appPath: string | undefined): boolean {
  return appPath !== undefined && serviceUptimeMs >= MIN_SERVICE_UPTIME_FOR_REOPEN_MS;
}

/** Appends one timestamped line. Logging must never stop the recovery. */
export function appendRecoveryLog(logFile: string | undefined, message: string, now = new Date()): void {
  if (!logFile) return;
  try {
    mkdirSync(path.dirname(logFile), { recursive: true });
    appendFileSync(logFile, `${now.toISOString()} [service ${process.pid}] ${message}\n`);
  } catch {
    // The log directory may be unwritable; the app still has to come back.
  }
}

/** Opens the app bundle through LaunchServices, detached from this process. */
export function reopenHost(appPath: string): void {
  const child = spawn('/usr/bin/open', ['-a', appPath], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}
