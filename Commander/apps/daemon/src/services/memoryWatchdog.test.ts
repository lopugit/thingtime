import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeapPressureMonitor, startMemoryWatchdog, type HeapSample } from './memoryWatchdog.js';

const limit = 4096 * 1024 * 1024;
const sample = (ratio: number): HeapSample => ({ usedBytes: Math.round(limit * ratio), limitBytes: limit });

describe('heap pressure monitor', () => {
  it('acts only on an unbroken run of samples near the heap limit', () => {
    const monitor = new HeapPressureMonitor(0.85, 3);
    expect(monitor.record(sample(0.9))).toBe(false);
    expect(monitor.record(sample(0.9))).toBe(false);
    expect(monitor.record(sample(0.5))).toBe(false); // a collection freed it
    expect(monitor.record(sample(0.86))).toBe(false);
    expect(monitor.record(sample(0.87))).toBe(false);
    expect(monitor.record(sample(0.88))).toBe(true);
  });

  it('ignores samples without a known limit and rejects invalid settings', () => {
    const monitor = new HeapPressureMonitor(0.85, 1);
    expect(monitor.record({ usedBytes: 10, limitBytes: 0 })).toBe(false);
    expect(() => new HeapPressureMonitor(1, 1)).toThrow(RangeError);
    expect(() => new HeapPressureMonitor(0.8, 0)).toThrow(RangeError);
  });
});

describe('memory watchdog', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('requests one restart after sustained pressure and then stops sampling', () => {
    vi.useFakeTimers();
    const samples = [0.4, 0.9, 0.9, 0.9, 0.95, 0.95];
    let reads = 0;
    const onPressure = vi.fn();
    startMemoryWatchdog({
      intervalMs: 1000,
      consecutiveSamples: 3,
      sample: () => sample(samples[Math.min(reads++, samples.length - 1)]!),
      onPressure,
    });
    vi.advanceTimersByTime(3000);
    expect(onPressure).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onPressure).toHaveBeenCalledTimes(1);
    expect(onPressure.mock.calls[0]![0]).toEqual(sample(0.9));
    vi.advanceTimersByTime(10_000);
    expect(onPressure).toHaveBeenCalledTimes(1);
    expect(reads).toBe(4);
  });

  it('can be stopped before it acts', () => {
    vi.useFakeTimers();
    const onPressure = vi.fn();
    const stop = startMemoryWatchdog({
      intervalMs: 1000,
      consecutiveSamples: 1,
      sample: () => sample(0.99),
      onPressure,
    });
    stop();
    vi.advanceTimersByTime(5000);
    expect(onPressure).not.toHaveBeenCalled();
  });
});
