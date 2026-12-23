import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

export type IndexKind = 'application' | 'file' | 'directory';
export type IgnoreRuleKind = 'glob' | 'regex';

export interface IndexSource {
  id: string;
  root: string;
  kinds: IndexKind[];
  respectGitIgnore?: boolean;
  includeHidden?: boolean;
  followSymlinks?: boolean;
  maxDepth?: number;
}

export interface IgnoreRule {
  kind: IgnoreRuleKind;
  pattern: string;
}

export interface IndexResourceLimits {
  maxThreads?: number;
  maxParallelism?: number;
  maxOpenDirectories?: number;
  maxCpuPercent?: number;
  maxMemoryMiB?: number;
}

export interface IndexConfiguration {
  sources: IndexSource[];
  customIgnores?: IgnoreRule[];
  maxEntries?: number | null;
  resourceLimits?: IndexResourceLimits;
  pruneSourcePrefixes?: string[];
  /** Absolute subtrees to refresh atomically; omitted means a full reconciliation. */
  changedPaths?: string[];
  settingsFingerprint?: string;
}

export interface IndexRecord {
  path: string;
  name: string;
  parent: string;
  kind: IndexKind;
  modifiedAtMs?: number;
  size?: number;
  score: number;
}

export interface QueryRequest {
  query: string;
  kinds?: IndexKind[];
  /** Returned result count only; null returns the complete matching catalogue. */
  limit?: number | null;
}

export interface QueryResponse {
  records: IndexRecord[];
}

export interface KindStatus {
  kind: IndexKind;
  count: number;
  lastIndexedAtMs?: number;
  lastDurationMs?: number;
  lastError?: string;
}

export interface IndexStatus {
  schemaVersion: number;
  totalRecords: number;
  databaseSizeBytes: number;
  configurationFingerprints?: Record<string, string>;
  kinds: KindStatus[];
}

export interface SourceReport {
  sourceId: string;
  root: string;
  indexed: number;
  skipped: number;
  errors: number;
  byKind: Partial<Record<IndexKind, number>>;
  diagnostics: string[];
}

export interface IndexReport {
  startedAtMs: number;
  completedAtMs: number;
  durationMs: number;
  indexed: number;
  skipped: number;
  errors: number;
  sources: SourceReport[];
  status: IndexStatus;
  resources: IndexResourceUsage;
}

export interface IndexProgress {
  sourceId: string;
  root: string;
  processed: number;
  indexed: number;
  skipped: number;
  errors: number;
}

export interface EffectiveResourceLimits {
  logicalCpuCount: number;
  workerThreads: number;
  maxOpenDirectories: number;
  maxCpuPercent: number;
  maxMemoryMiB: number;
  channelCapacity: number;
  sqliteCacheKib: number;
}

export interface IndexResourceUsage {
  effective: EffectiveResourceLimits;
  cpuTimeMs: number;
  averageCpuPercent: number;
  peakMemoryBytes: number;
  throttledMs: number;
  memoryChecks: number;
}

type RequestOperation =
  | { operation: 'status' }
  | { operation: 'readPolicy'; configuration: IndexConfiguration | null }
  | { operation: 'observe'; configuration: IndexConfiguration; paths: string[] }
  | {
      operation: 'listChildren';
      configuration: IndexConfiguration;
      path: string;
      after?: string;
      limit: number;
    }
  | { operation: 'readback'; paths: string[]; sourceIds?: string[] }
  | { operation: 'catalogue'; kinds: IndexKind[]; sourcePrefix: string; sourceIds?: string[] }
  | { operation: 'index'; configuration: IndexConfiguration }
  | { operation: 'query'; request: QueryRequest }
  | { operation: 'lookup'; path: string; kind: IndexKind };

interface SuccessResponse<T> {
  id: string;
  ok: true;
  result: T;
}

interface ErrorResponse {
  id: string;
  ok: false;
  error: { code: string; message: string };
}

interface ProgressResponse {
  id: string;
  event: 'progress';
  progress: IndexProgress;
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timeout: { cancel(): void };
  onProgress?: (progress: IndexProgress) => void;
}

interface QueuedQuery {
  key: string;
  request: QueryRequest;
  promise: Promise<QueryResponse>;
  resolve(value: QueryResponse): void;
  reject(error: Error): void;
}

export interface FileSystemIndexerClientOptions {
  binaryPath: string;
  databasePath: string;
  /** Query client: serve committed old-schema data while writer migrations run. */
  reader?: boolean;
  requestTimeoutMs?: number;
  indexTimeoutMs?: number;
  /** Runs the indexer after ordinary programs when the processor is busy. */
  lowPriority?: boolean;
  /** Primarily useful for test harnesses or a platform launcher wrapper. */
  prefixArguments?: string[];
}

const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;
const DEFAULT_INDEX_TIMEOUT_MS = 30 * 60_000;
const INDEXER_CPU_SAMPLE_MS = 2_000;
const INDEXER_HIGH_CPU_PERCENT = 85;
const INDEXER_HIGH_CPU_SAMPLES = 3;
const INDEXER_MAX_RESTART_ATTEMPTS = 5;
const MAX_TIMER_DELAY_MS = 0x7fffffff;
const execFileAsync = promisify(execFile);

export class FileSystemIndexerClient {
  readonly #options: FileSystemIndexerClientOptions;
  #process: ChildProcessWithoutNullStreams | undefined;
  #pending = new Map<string, PendingRequest>();
  #sequence = 0;
  #stderrBytes = 0;
  #closed = false;
  #restartTimer: ReturnType<typeof setTimeout> | undefined;
  #cpuTimer: ReturnType<typeof setInterval> | undefined;
  #highCpuSamples = 0;
  #indexRequests = new Set<string>();
  // The JSONL daemon is single-threaded. Keep one index operation in flight so
  // an accidental concurrent caller joins the same work instead of queueing a
  // duplicate whole-tree scan behind it.
  #indexOperation: Promise<IndexReport> | undefined;
  #queryOperation: { key: string; promise: Promise<QueryResponse> } | undefined;
  #queuedQuery: QueuedQuery | undefined;
  #restartAttempts = 0;
  #readPolicy: IndexConfiguration | null | undefined;
  #policyRestore: Promise<void> | undefined;

  constructor(options: FileSystemIndexerClientOptions) {
    this.#options = options;
    this.#start();
    this.#cpuTimer = setInterval(() => void this.#checkWorkerCpu(), INDEXER_CPU_SAMPLE_MS);
    this.#cpuTimer.unref();
  }

  observe(
    configuration: IndexConfiguration,
    paths: string[],
  ): Promise<{ observations: { path: string; record?: IndexRecord; descend: boolean }[] }> {
    return this.#request({ operation: 'observe', configuration, paths });
  }

  listChildren(
    configuration: IndexConfiguration,
    path: string,
    after: string | undefined,
    limit: number,
  ): Promise<{ paths: string[]; nextAfter?: string | null }> {
    return this.#request({
      operation: 'listChildren',
      configuration,
      path,
      ...(after ? { after } : {}),
      limit,
    });
  }

  /** Host-only notification: the helper returns a count, with no grant or root details. */
  invalidateInventoryPaths(paths: string[], lostEvents: boolean, signal: AbortSignal): Promise<void> {
    const args = [
      ...(this.#options.prefixArguments ?? []),
      'inventory',
      '--database',
      this.#options.databasePath,
    ];
    return new Promise((resolve, reject) => {
      const child = execFile(
        this.#options.binaryPath,
        args,
        {
          signal,
          timeout: 15_000,
          maxBuffer: 4096,
          killSignal: 'SIGKILL',
        },
        (error, stdout) => {
          if (error) {
            reject(new Error('The Rust inventory could not record filesystem changes.'));
            return;
          }
          try {
            const result = JSON.parse(stdout);
            if (!Number.isSafeInteger(result.invalidatedScopes) || result.invalidatedScopes < 0)
              throw new Error('Invalid inventory invalidation reply');
            resolve();
          } catch {
            reject(new Error('The Rust inventory returned an invalid filesystem change receipt.'));
          }
        },
      );
      child.stdin?.on('error', () => undefined); // Process failure is reported by the callback.
      child.stdin?.end(
        JSON.stringify({ version: 1, operation: 'invalidatePaths', paths, lostEvents }) + '\n',
      );
    });
  }

  readback(
    paths: string[],
    sourceIds?: string[],
  ): Promise<{ entries: { path: string; records: IndexRecord[]; hasDescendants: boolean }[] }> {
    return this.#request({ operation: 'readback', paths, ...(sourceIds ? { sourceIds } : {}) });
  }

  readPolicy(configuration: IndexConfiguration | null): Promise<void> {
    this.#readPolicy = configuration === null ? null : structuredClone(configuration);
    return this.#request<void>({ operation: 'readPolicy', configuration: this.#readPolicy });
  }

  status(): Promise<IndexStatus> {
    return this.#request<IndexStatus>({ operation: 'status' });
  }

  index(
    configuration: IndexConfiguration,
    timeoutMs?: number,
    onProgress?: (progress: IndexProgress) => void,
  ): Promise<IndexReport> {
    if (this.#indexOperation) return this.#indexOperation;
    const operation = this.#request<IndexReport>(
      { operation: 'index', configuration },
      timeoutMs ?? this.#options.indexTimeoutMs ?? DEFAULT_INDEX_TIMEOUT_MS,
      onProgress,
    );
    this.#indexOperation = operation;
    void operation.then(
      () => {
        if (this.#indexOperation === operation) this.#indexOperation = undefined;
      },
      () => {
        if (this.#indexOperation === operation) this.#indexOperation = undefined;
      },
    );
    return operation;
  }

  query(request: QueryRequest): Promise<QueryResponse> {
    const key = JSON.stringify(request);
    if (!this.#queryOperation) return this.#beginQuery(key, request);
    if (this.#queryOperation.key === key) return this.#queryOperation.promise;
    if (this.#queuedQuery?.key === key) return this.#queuedQuery.promise;
    this.#queuedQuery?.resolve({ records: [] });
    let resolve!: (value: QueryResponse) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<QueryResponse>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    this.#queuedQuery = { key, request, promise, resolve, reject };
    return promise;
  }

  /** Complete catalogue reads must not be superseded by interactive typing. */
  catalogue(kinds: IndexKind[], sourcePrefix?: string, sourceIds?: string[]): Promise<QueryResponse> {
    if (sourcePrefix)
      return this.#request<QueryResponse>({
        operation: 'catalogue',
        kinds,
        sourcePrefix,
        ...(sourceIds ? { sourceIds } : {}),
      });
    return this.#request<QueryResponse>({
      operation: 'query',
      request: { query: '', kinds, limit: null },
    });
  }

  lookup(path: string, kind: IndexKind): Promise<IndexRecord | null> {
    return this.#request<IndexRecord | null>({ operation: 'lookup', path, kind });
  }

  async close(): Promise<void> {
    this.#closed = true;
    if (this.#restartTimer) clearTimeout(this.#restartTimer);
    if (this.#cpuTimer) clearInterval(this.#cpuTimer);
    this.#restartTimer = undefined;
    this.#cpuTimer = undefined;
    const child = this.#process;
    this.#process = undefined;
    this.#failPending(new Error('Filesystem indexer closed'));
    this.#queuedQuery?.reject(new Error('Filesystem indexer closed'));
    this.#queuedQuery = undefined;
    if (!child || child.exitCode !== null) return;
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
        resolve();
      }, 2_000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  #start(): void {
    const arguments_ = [
      ...(this.#options.prefixArguments ?? []),
      'serve',
      '--database',
      this.#options.databasePath,
      ...(this.#options.reader ? ['--reader'] : []),
    ];
    const child = spawn(this.#options.binaryPath, arguments_, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      // Keep the Rust indexer in an isolated process group. A stalled worker can
      // be terminated without taking down Commander or its Node daemon.
      detached: process.platform !== 'win32',
    });
    this.#stderrBytes = 0;
    this.#process = child;
    if (this.#options.lowPriority && child.pid !== undefined) {
      try {
        setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        // It already exited, or the system refused: it runs as usual.
      }
    }
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.#process === child) this.#receive(line);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (this.#stderrBytes >= 16_384) return;
      const remaining = 16_384 - this.#stderrBytes;
      const message = chunk.subarray(0, remaining).toString('utf8').trim();
      this.#stderrBytes += chunk.length;
      if (message) process.stderr.write(`[commander-indexer] ${message}\n`);
    });
    // A write callback does not consume the stream's separate error event.
    // Keep this listener on retired children too, until their pipe has drained.
    child.stdin.on('error', (error) => this.#failProcess(child, error));
    child.once('error', (error) => this.#failProcess(child, error));
    child.once('exit', (code, signal) =>
      this.#failProcess(child, new Error(`Filesystem indexer exited (${signal ?? code ?? 'unknown'})`)),
    );
    if (this.#readPolicy !== undefined) {
      const restore = this.#request<void>({ operation: 'readPolicy', configuration: this.#readPolicy });
      this.#policyRestore = restore;
      void restore.then(
        () => {
          if (this.#policyRestore === restore) this.#policyRestore = undefined;
        },
        (error) => {
          if (this.#policyRestore === restore) this.#policyRestore = undefined;
          this.#failProcess(child, error instanceof Error ? error : new Error(String(error)));
        },
      );
    }
  }

  #beginQuery(key: string, request: QueryRequest): Promise<QueryResponse> {
    const promise = this.#request<QueryResponse>({ operation: 'query', request });
    const operation = { key, promise };
    this.#queryOperation = operation;
    void promise.then(
      () => this.#finishQuery(operation),
      () => this.#finishQuery(operation),
    );
    return promise;
  }

  #finishQuery(operation: { key: string; promise: Promise<QueryResponse> }): void {
    if (this.#queryOperation !== operation) return;
    this.#queryOperation = undefined;
    const queued = this.#queuedQuery;
    this.#queuedQuery = undefined;
    if (!queued) return;
    if (this.#closed) {
      queued.reject(new Error('Filesystem indexer closed'));
      return;
    }
    void this.#beginQuery(queued.key, queued.request).then(queued.resolve, queued.reject);
  }

  #request<T>(
    operation: RequestOperation,
    timeoutMs?: number,
    onProgress?: (progress: IndexProgress) => void,
  ): Promise<T> {
    this.#closed = false;
    if (!this.#process) this.#start();
    const restore = this.#policyRestore;
    if (restore && (operation.operation === 'query' || operation.operation === 'lookup')) {
      return restore.then(() => this.#request<T>(operation, timeoutMs, onProgress));
    }
    const child = this.#process!;
    const id = `indexer-${process.pid}-${++this.#sequence}`;
    return new Promise<T>((resolve, reject) => {
      const duration = timeoutMs ?? this.#options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
      const timeout = scheduleTimeout(() => {
        this.#failProcess(child, new Error(`Filesystem indexer request timed out after ${duration}ms`));
      }, duration);
      this.#pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timeout,
        ...(onProgress ? { onProgress } : {}),
      });
      if (['index', 'observe', 'readback'].includes(operation.operation)) this.#indexRequests.add(id);
      child.stdin.write(`${JSON.stringify({ id, ...operation })}\n`, (error) => {
        if (error) this.#failProcess(child, error);
      });
    });
  }

  #receive(line: string): void {
    let response: SuccessResponse<unknown> | ErrorResponse | ProgressResponse;
    try {
      response = JSON.parse(line) as SuccessResponse<unknown> | ErrorResponse | ProgressResponse;
    } catch (error) {
      this.#failPending(
        new Error(
          `Filesystem indexer returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      return;
    }
    if (!response || typeof response.id !== 'string') {
      this.#failPending(new Error('Filesystem indexer returned an uncorrelated response'));
      return;
    }
    const pending = this.#pending.get(response.id);
    if (!pending) return;
    if ('event' in response) {
      if (response.event === 'progress') pending.onProgress?.(response.progress);
      return;
    }
    this.#pending.delete(response.id);
    this.#indexRequests.delete(response.id);
    this.#restartAttempts = 0;
    pending.timeout.cancel();
    if (response.ok) pending.resolve(response.result);
    else pending.reject(new Error(`${response.error.code}: ${response.error.message}`));
  }

  #failProcess(child: ChildProcessWithoutNullStreams, error: Error): void {
    if (this.#process !== child) return;
    this.#process = undefined;
    this.#policyRestore = undefined;
    if (child.exitCode === null) child.kill('SIGTERM');
    this.#failPending(error);
    this.#scheduleRestart();
  }

  #failPending(error: Error): void {
    for (const pending of this.#pending.values()) {
      pending.timeout.cancel();
      pending.reject(error);
    }
    this.#pending.clear();
    this.#indexRequests.clear();
    this.#indexOperation = undefined;
  }

  #scheduleRestart(): void {
    if (this.#closed || this.#restartTimer || this.#restartAttempts >= INDEXER_MAX_RESTART_ATTEMPTS) return;
    const delay = Math.min(10_000, 1_000 * 2 ** this.#restartAttempts);
    this.#restartAttempts += 1;
    this.#restartTimer = setTimeout(() => {
      this.#restartTimer = undefined;
      if (!this.#closed && !this.#process) this.#start();
    }, delay);
    this.#restartTimer.unref();
  }

  async #checkWorkerCpu(): Promise<void> {
    const child = this.#process;
    if (this.#closed || !child || child.pid === undefined || this.#indexRequests.size > 0) {
      this.#highCpuSamples = 0;
      return;
    }
    try {
      const { stdout } = await execFileAsync('/bin/ps', ['-o', '%cpu=', '-p', String(child.pid)], {
        timeout: 1_000,
        maxBuffer: 1_024,
      });
      const cpu = Number(stdout.trim());
      this.#highCpuSamples =
        Number.isFinite(cpu) && cpu >= INDEXER_HIGH_CPU_PERCENT ? this.#highCpuSamples + 1 : 0;
      if (this.#highCpuSamples < INDEXER_HIGH_CPU_SAMPLES) return;
      this.#highCpuSamples = 0;
      this.#failProcess(
        child,
        new Error('Filesystem indexer restarted after sustained high CPU outside indexing'),
      );
    } catch {
      // A process that exits between sampling and ps is handled by its exit listener.
    }
  }
}

/**
 * Node clamps a single setTimeout call above 2^31-1 milliseconds. Chain the
 * timer internally so the user-facing index timeout has no product ceiling.
 */
function scheduleTimeout(callback: () => void, durationMs: number): { cancel(): void } {
  let remaining = Math.max(1, Math.floor(durationMs));
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    const delay = Math.min(remaining, MAX_TIMER_DELAY_MS);
    timer = setTimeout(() => {
      if (cancelled) return;
      remaining -= delay;
      if (remaining > 0) schedule();
      else callback();
    }, delay);
  };
  schedule();
  return {
    cancel() {
      cancelled = true;
      if (timer) clearTimeout(timer);
    },
  };
}
