export class ProxyRequestTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Proxy request deadline exceeded after ${timeoutMs}ms.`);
    this.name = "ProxyRequestTimeoutError";
    this.code = "PROXY_REQUEST_TIMEOUT";
    this.timeoutMs = timeoutMs;
  }
}

export class ProxyRequestAbortedError extends Error {
  constructor(message = "Proxy request was disconnected by the client.") {
    super(message);
    this.name = "ProxyRequestAbortedError";
    this.code = "PROXY_REQUEST_ABORTED";
  }
}

export class CodexExecutionTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Codex execution timed out after ${timeoutMs}ms.`);
    this.name = "CodexExecutionTimeoutError";
    this.code = "CODEX_EXEC_TIMEOUT";
    this.timeoutMs = timeoutMs;
  }
}

export class CodexExecutionAbortedError extends Error {
  constructor(message = "Codex execution was aborted.") {
    super(message);
    this.name = "CodexExecutionAbortedError";
    this.code = "CODEX_EXEC_ABORTED";
  }
}

export function abortReason(signal, fallback = new CodexExecutionAbortedError()) {
  return signal?.reason instanceof Error ? signal.reason : fallback;
}
