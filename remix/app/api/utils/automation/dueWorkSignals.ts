import type { DueWorkKindId } from './dueWorkCore';

// The one call writers make when they create or reschedule deferred work.
// The due-work engine (dueWork.ts) installs the handler when the API pipeline
// loads; anywhere it is not installed (unit tests, one-off scripts) the signal
// is a no-op and the hourly sweep finds the work from its rows instead.
// Signals never throw and never delay the caller.
export type DueWorkHandler = {
	note: (kind: DueWorkKindId, at: Date | null, scope: { ownerId?: string }) => void;
	lower: (at: Date) => void;
	refresh: () => Promise<void>;
};

let handler: DueWorkHandler | null = null;

export const installDueWorkHandler = (next: DueWorkHandler | null) => {
	handler = next;
};

/** Work of `kind` is due at `at`: due-now work runs after this response; later work sets the exact wake-up. */
export const announceDueWork = (kind: DueWorkKindId, at: Date | null, scope: { ownerId?: string } = {}): void => {
	try { handler?.note(kind, at, scope); } catch { /* Announcing is best effort; the sweep is the backstop. */ }
};

/** A lease or retry makes something resumable at `at`. */
export const announceDueAt = (at: Date): void => {
	try { handler?.lower(at); } catch { /* Best effort. */ }
};

/** Out-of-band work finished: recompute the shared wake hint from the rows. */
export const refreshDueWork = async (): Promise<void> => {
	try { await handler?.refresh(); } catch { /* Best effort. */ }
};
