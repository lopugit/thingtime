type ReturnStatus =
  | { status: 'pending' }
  | { status: 'linked'; provider: string }
  | { status: 'failed'; code: string };

// Keep at most one collection request in flight. Focus and visibility events
// let the suspended native WebView collect as soon as the user returns.
export function waitForBrowserReturn(
  collect: () => Promise<ReturnStatus>,
  timeoutMs: number,
  signal: AbortSignal,
  isCurrent: () => boolean
): Promise<Exclude<ReturnStatus, { status: 'pending' }> | null> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve(null);
    let running = false;
    let finished = false;
    let next: number;
    const deadline = window.setTimeout(() => finish(null), timeoutMs);
    const finish = (result: Exclude<ReturnStatus, { status: 'pending' }> | null, error?: unknown) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(deadline);
      window.clearTimeout(next);
      window.removeEventListener('focus', poll);
      document.removeEventListener('visibilitychange', poll);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(result);
    };
    const abort = () => finish(null);
    const poll = async () => {
      if (running || finished) return;
      if (!isCurrent()) return finish(null);
      window.clearTimeout(next);
      running = true;
      try {
        const result = await collect();
        if (result.status !== 'pending') return finish(result);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status && status !== 429 && status < 500) return finish(null, error);
      } finally {
        running = false;
      }
      if (!finished) next = window.setTimeout(poll, 3000);
    };
    signal.addEventListener('abort', abort, { once: true });
    window.addEventListener('focus', poll);
    document.addEventListener('visibilitychange', poll);
    next = window.setTimeout(poll, 3000);
  });
}
