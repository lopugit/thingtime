function positiveInteger(value, fallback, { allowZero = false } = {}) {
  const parsed = Number(value);
  const minimum = allowZero ? 0 : 1;
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : fallback;
}

export class QueueSaturatedError extends Error {
  constructor(maxPending) {
    super(`Codex worker queue is full (${maxPending} pending requests).`);
    this.name = "QueueSaturatedError";
    this.code = "CODEX_QUEUE_SATURATED";
    this.maxPending = maxPending;
  }
}

export function createJobQueue({ concurrency = 1, maxPending = 8 } = {}) {
  const limit = positiveInteger(concurrency, 1);
  const pendingLimit = positiveInteger(maxPending, 8, { allowZero: true });
  const pending = [];
  let active = 0;

  function stats() {
    return {
      active,
      pending: pending.length,
      concurrency: limit,
      maxPending: pendingLimit,
      saturated: active >= limit && pending.length >= pendingLimit
    };
  }

  function removePending(entry) {
    const index = pending.indexOf(entry);
    if (index < 0) return false;
    pending.splice(index, 1);
    return true;
  }

  function start(entry) {
    if (entry.signal?.aborted) {
      entry.cleanup();
      entry.reject(entry.signal.reason instanceof Error ? entry.signal.reason : new Error("Queued request was aborted."));
      queueMicrotask(drain);
      return;
    }

    active += 1;
    entry.cleanup();
    Promise.resolve()
      .then(entry.job)
      .then(entry.resolve, entry.reject)
      .finally(() => {
        active -= 1;
        drain();
      });
  }

  function drain() {
    while (active < limit && pending.length) start(pending.shift());
  }

  function enqueue(job, { signal } = {}) {
    if (typeof job !== "function") return Promise.reject(new TypeError("Queue job must be a function."));
    if (signal?.aborted) {
      return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("Queued request was aborted."));
    }

    return new Promise((resolve, reject) => {
      const entry = {
        job,
        signal,
        resolve,
        reject,
        cleanup: () => signal?.removeEventListener("abort", onAbort)
      };
      function onAbort() {
        if (!removePending(entry)) return;
        entry.cleanup();
        reject(signal.reason instanceof Error ? signal.reason : new Error("Queued request was aborted."));
        drain();
      }

      if (active < limit) {
        start(entry);
        return;
      }
      if (pending.length >= pendingLimit) {
        reject(new QueueSaturatedError(pendingLimit));
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      pending.push(entry);
    });
  }

  return Object.freeze({ enqueue, stats });
}

const codexQueue = createJobQueue({
  concurrency: positiveInteger(process.env.CODEX_PROXY_WORKER_CONCURRENCY, 1),
  maxPending: positiveInteger(process.env.CODEX_PROXY_MAX_PENDING_PER_WORKER, 8, { allowZero: true })
});

export function enqueueCodexJob(job, options) {
  return codexQueue.enqueue(job, options);
}

export function getCodexQueueStats() {
  return codexQueue.stats();
}
