import { getHeapStatistics } from 'node:v8';
import { SERVER_SCAN_MS, createWorkGuard, type WorkGuard } from '../../utils/workGuard';

export const freeHeapBytes = (): number => {
	const heap = getHeapStatistics();
	return Math.max(0, heap.heap_size_limit - heap.used_heap_size);
};

/** Milliseconds on a clock that every thread of a process shares and that nothing sets back. */
export const sharedNow = () => Number(process.hrtime.bigint()) / 1e6;

/** For reading what a saved page or component refers to, which happens on every
 * visit. Measures time and memory, never how much somebody has saved. */
export const serverScanGuard = (): WorkGuard => createWorkGuard({ holdMs: SERVER_SCAN_MS, freeBytes: freeHeapBytes });
