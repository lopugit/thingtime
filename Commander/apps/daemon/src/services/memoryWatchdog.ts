import { getHeapStatistics } from 'node:v8';

/**
 * Exit status the daemon uses when it restarts itself to recover memory.
 * EX_TEMPFAIL: the native host restarts the service, like after any crash.
 */
export const MEMORY_RECOVERY_EXIT_CODE = 75;

export interface HeapSample {
  usedBytes: number;
  limitBytes: number;
}

export interface MemoryWatchdogOptions {
  /** Share of V8's heap limit that counts as pressure. */
  thresholdRatio?: number;
  /** Consecutive samples above the threshold before acting. */
  consecutiveSamples?: number;
  intervalMs?: number;
  sample?: () => HeapSample;
  onPressure: (sample: HeapSample) => void;
}

/**
 * Tracks sustained heap pressure. A single sample over the threshold can be
 * garbage that the next collection frees, so only an unbroken run counts.
 */
export class HeapPressureMonitor {
  readonly #thresholdRatio: number;
  readonly #consecutiveSamples: number;
  #streak = 0;

  constructor(thresholdRatio = 0.85, consecutiveSamples = 3) {
    if (!(thresholdRatio > 0 && thresholdRatio < 1))
      throw new RangeError('thresholdRatio must be between 0 and 1');
    if (!Number.isInteger(consecutiveSamples) || consecutiveSamples < 1)
      throw new RangeError('consecutiveSamples must be a positive integer');
    this.#thresholdRatio = thresholdRatio;
    this.#consecutiveSamples = consecutiveSamples;
  }

  /** Returns true when pressure has lasted for the configured run of samples. */
  record(sample: HeapSample): boolean {
    const pressured = sample.limitBytes > 0 && sample.usedBytes >= sample.limitBytes * this.#thresholdRatio;
    this.#streak = pressured ? this.#streak + 1 : 0;
    return this.#streak >= this.#consecutiveSamples;
  }
}

export function currentHeapSample(): HeapSample {
  const statistics = getHeapStatistics();
  return { usedBytes: statistics.used_heap_size, limitBytes: statistics.heap_size_limit };
}

/**
 * Calls `onPressure` once when the heap stays near V8's limit. Restarting at
 * that point is faster and safer than V8's last-resort collections, which stall
 * the service for minutes before aborting it.
 */
export function startMemoryWatchdog(options: MemoryWatchdogOptions): () => void {
  const monitor = new HeapPressureMonitor(options.thresholdRatio, options.consecutiveSamples);
  const sample = options.sample ?? currentHeapSample;
  const timer = setInterval(() => {
    const current = sample();
    if (!monitor.record(current)) return;
    clearInterval(timer);
    options.onPressure(current);
  }, options.intervalMs ?? 20_000);
  timer.unref();
  return () => clearInterval(timer);
}

export function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
