#!/usr/bin/env node
import { PROTOCOL_VERSION } from '@commander/protocol';
import { createCommanderServer } from './server.js';
import { parseRuntimeOptions } from './services/config.js';
import {
  formatMegabytes,
  MEMORY_RECOVERY_EXIT_CODE,
  startMemoryWatchdog,
} from './services/memoryWatchdog.js';

const options = parseRuntimeOptions(process.argv.slice(2));
if (options.parentPid !== undefined && process.ppid !== options.parentPid)
  throw new Error('Commander daemon parent does not match --parent-pid');
const server = await createCommanderServer(options);
process.stdout.write(
  `${JSON.stringify({ type: 'ready', protocolVersion: PROTOCOL_VERSION, port: server.port, url: server.url, sessionToken: server.token, nativeToken: server.nativeToken, pid: process.pid })}\n`,
);

let shutdownPromise: Promise<void> | undefined;
const shutdown = (exitCode = 0) => {
  shutdownPromise ??= server.close().finally(() => process.exit(exitCode));
  return shutdownPromise;
};

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void shutdown());

// Near the heap limit, restart cleanly so the native host relaunches a fresh
// service instead of waiting through V8's out-of-memory abort.
startMemoryWatchdog({
  onPressure: (sample) => {
    process.stderr.write(
      `Commander service heap reached ${formatMegabytes(sample.usedBytes)} of its ${formatMegabytes(sample.limitBytes)} limit; restarting to recover memory.\n`,
    );
    const forceExit = setTimeout(() => process.exit(MEMORY_RECOVERY_EXIT_CODE), 10_000);
    forceExit.unref();
    void shutdown(MEMORY_RECOVERY_EXIT_CODE);
  },
});

if (options.parentPid !== undefined) {
  const parentPid = options.parentPid;
  const parentWatchdog = setInterval(() => {
    if (process.ppid === parentPid) return;
    clearInterval(parentWatchdog);
    void shutdown();
  }, 250);
  parentWatchdog.unref();
}
