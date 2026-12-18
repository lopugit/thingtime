#!/usr/bin/env node
import { PROTOCOL_VERSION } from '@commander/protocol';
import { createCommanderServer } from './server.js';
import { parseRuntimeOptions } from './services/config.js';
import {
  formatMegabytes,
  MEMORY_RECOVERY_EXIT_CODE,
  startMemoryWatchdog,
} from './services/memoryWatchdog.js';
import {
  appendRecoveryLog,
  consumeCrashMarker,
  REOPEN_GRACE_MS,
  reopenHost,
  SHUTDOWN_TIMEOUT_MS,
  shouldReopenHost,
} from './services/hostRecovery.js';

const options = parseRuntimeOptions(process.argv.slice(2));
if (options.parentPid !== undefined && process.ppid !== options.parentPid)
  throw new Error('Commander daemon parent does not match --parent-pid');
const server = await createCommanderServer(options);
process.stdout.write(
  `${JSON.stringify({ type: 'ready', protocolVersion: PROTOCOL_VERSION, port: server.port, url: server.url, sessionToken: server.token, nativeToken: server.nativeToken, pid: process.pid })}\n`,
);

let shutdownPromise: Promise<void> | undefined;
let pendingReopen: NodeJS.Timeout | undefined;
let reopenCancelled = false;
const shutdown = (exitCode = 0, beforeExit?: () => void) => {
  shutdownPromise ??= new Promise<void>(() => {
    let exited = false;
    const exit = () => {
      if (exited) return;
      exited = true;
      beforeExit?.();
      process.exit(exitCode);
    };
    // server.close() can wait forever on a stuck child or connection. An
    // orphaned service once lived for days that way after its app crashed.
    setTimeout(() => {
      appendRecoveryLog(options.logFile, `Shutdown took over ${SHUTDOWN_TIMEOUT_MS} ms; exiting anyway.`);
      exit();
    }, SHUTDOWN_TIMEOUT_MS);
    void server.close().finally(exit);
  });
  return shutdownPromise;
};

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    clearTimeout(pendingReopen);
    reopenCancelled = true;
    void shutdown();
  });

// Near the heap limit, restart cleanly so the native host relaunches a fresh
// service instead of waiting through V8's out-of-memory abort.
startMemoryWatchdog({
  onPressure: (sample) => {
    process.stderr.write(
      `Commander service heap reached ${formatMegabytes(sample.usedBytes)} of its ${formatMegabytes(sample.limitBytes)} limit; restarting to recover memory.\n`,
    );
    appendRecoveryLog(
      options.logFile,
      `Heap reached ${formatMegabytes(sample.usedBytes)} of ${formatMegabytes(sample.limitBytes)}; restarting the service.`,
    );
    void shutdown(MEMORY_RECOVERY_EXIT_CODE);
  },
});

if (options.parentPid !== undefined) {
  const parentPid = options.parentPid;
  const parentWatchdog = setInterval(() => {
    if (process.ppid === parentPid) return;
    clearInterval(parentWatchdog);
    const uptimeMs = Math.round(process.uptime() * 1000);
    // The host's crash handler writes the marker before the process dies.
    const crashed = consumeCrashMarker(options.crashMarker);
    if (!shouldReopenHost(uptimeMs, options.relaunchApp, crashed)) {
      const why = crashed ? `crashed ${uptimeMs} ms after starting` : 'was force quit or killed';
      appendRecoveryLog(options.logFile, `Commander app (pid ${parentPid}) ${why}; not reopening it.`);
      void shutdown();
      return;
    }
    const appPath = options.relaunchApp!;
    appendRecoveryLog(options.logFile, `Commander app (pid ${parentPid}) crashed; reopening ${appPath}.`);
    // A logout terminates this service too; the SIGTERM handler cancels this.
    pendingReopen = setTimeout(() => {
      void shutdown(0, () => {
        if (!reopenCancelled) reopenHost(appPath);
      });
    }, REOPEN_GRACE_MS);
  }, 250);
  parentWatchdog.unref();
}
