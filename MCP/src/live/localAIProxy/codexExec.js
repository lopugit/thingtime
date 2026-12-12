import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  abortReason,
  CodexExecutionAbortedError,
  CodexExecutionTimeoutError
} from "./errors.js";
import { resolveCodexCliBinary } from "./codexModels.js";

const activeChildren = new Map();
let shutdownHandlersInstalled = false;
let shutdownPromise = null;

function positiveMilliseconds(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function buildPrompt({ messages, wantsJson, maxCompletionTokens, temperature }) {
  const controls = [
    "You are serving a local OpenAI-compatible chat-completions request through Codex.",
    "Do not browse, do not inspect local files, and do not run shell commands.",
    "Answer only from the request messages below.",
    "Return only the assistant message content. Do not include explanations about this proxy."
  ];

  if (wantsJson) {
    controls.push("The caller appears to expect JSON. Return raw valid JSON only, with no markdown fences.");
  }
  if (maxCompletionTokens) {
    controls.push(`The caller requested at most ${maxCompletionTokens} completion tokens; be concise.`);
  }
  if (temperature !== null && temperature !== undefined) {
    controls.push(`The caller supplied temperature=${temperature}; prefer deterministic output for extraction tasks.`);
  }

  const transcript = messages
    .map((message) => {
      const role = String(message.role || "user").toUpperCase();
      return `\n<${role}>\n${message.content || ""}\n</${role}>`;
    })
    .join("\n");

  return `${controls.join("\n")}\n\nMessages:${transcript}\n\nAssistant content:`;
}

function parseTotalTokens(text) {
  const match = text.match(/tokens used\s+([\d,]+)/i);
  if (!match) return 0;
  return Number(match[1].replace(/,/g, "")) || 0;
}

function estimateTokens(text) {
  return Math.max(1, Math.ceil(Buffer.byteLength(text || "", "utf8") / 4));
}

function isolatedCodexEnvironment() {
  const environment = { ...process.env };
  for (const name of ["CODEX_SESSION_ID", "CODEX_THREAD_ID", "CODEX_SHELL", "CODEX_CI"]) {
    delete environment[name];
  }
  return environment;
}

function appendLimited(current, chunk, limit = 64 * 1024) {
  if (current.length >= limit) return current;
  return (current + chunk.toString("utf8")).slice(0, limit);
}

function signalProcessTree(child, signal) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, signal);
    return;
  } catch {
    try { child.kill(signal); } catch {}
  }
}

function waitForClose(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => child.once("close", resolve));
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function installShutdownHandlers() {
  if (shutdownHandlersInstalled) return;
  shutdownHandlersInstalled = true;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      void shutdownCodexChildren().finally(() => process.exit(0));
    });
  }
}

export async function shutdownCodexChildren() {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    const children = [...activeChildren.keys()];
    if (!children.length) return;

    const graceMs = positiveMilliseconds(process.env.CODEX_PROXY_KILL_GRACE_MS, 2_000);
    children.forEach((child) => signalProcessTree(child, "SIGTERM"));
    await Promise.race([Promise.all(children.map(waitForClose)), delay(graceMs)]);

    const survivors = children.filter((child) => child.exitCode === null && child.signalCode === null);
    survivors.forEach((child) => signalProcessTree(child, "SIGKILL"));
    await Promise.race([Promise.all(survivors.map(waitForClose)), delay(1_000)]);
  })();
  return shutdownPromise;
}

export function buildCodexArgs({ model, reasoningEffort, serviceTier, outputPath }) {
  const args = ["-a", "never", "-s", "read-only", "--disable", "shell_tool", "-c", 'web_search="disabled"'];
  if (model && model !== "codex-default") {
    args.push("-m", model);
  }
  if (reasoningEffort) {
    args.push("-c", `model_reasoning_effort="${reasoningEffort}"`);
  }
  if (serviceTier) {
    args.push("-c", `service_tier="${serviceTier}"`);
  }
  args.push(
    "exec",
    "--skip-git-repo-check",
    "--ephemeral",
    "--ignore-user-config",
    "--ignore-rules",
    "--output-last-message",
    outputPath,
    "-"
  );
  return args;
}

export function isModelUnavailableError(error) {
  return /requires a newer version|unknown model|model .*?(?:not found|not available|unsupported)|invalid model/i.test(
    String(error?.message || error)
  );
}

async function runCodexAttempt(options) {
  if (options.signal?.aborted) throw abortReason(options.signal);

  const { model } = options;
  const tempDir = await mkdtemp(join(tmpdir(), "codex-llm-proxy-"));
  const outputPath = join(tempDir, "final.txt");
  const prompt = buildPrompt(options);
  const args = buildCodexArgs({
    model,
    reasoningEffort: options.reasoningEffort,
    serviceTier: options.serviceTier,
    outputPath
  });
  const timeoutMs = positiveMilliseconds(
    options.timeoutMs,
    positiveMilliseconds(
      process.env.CODEX_PROXY_CODEX_TIMEOUT_MS || process.env.CODEX_PROXY_TIMEOUT_MS,
      600_000
    )
  );
  const killGraceMs = positiveMilliseconds(process.env.CODEX_PROXY_KILL_GRACE_MS, 2_000);
  const hardCleanupMs = positiveMilliseconds(process.env.CODEX_PROXY_HARD_CLEANUP_MS, 2_000);
  const cwd = tempDir;
  const executable = resolveCodexCliBinary();

  try {
    const { stdout, stderr } = await new Promise((resolve, reject) => {
      const child = spawn(executable, args, {
        cwd,
        detached: true,
        env: isolatedCodexEnvironment(),
        stdio: ["pipe", "pipe", "pipe"]
      });
      installShutdownHandlers();
      activeChildren.set(child, { startedAt: Date.now() });

      let stdout = "";
      let stderr = "";
      let settled = false;
      let closed = false;
      let terminationError = null;
      let killTimer;
      let hardTimer;

      const timeoutTimer = setTimeout(() => {
        beginTermination(new CodexExecutionTimeoutError(timeoutMs));
      }, timeoutMs);
      timeoutTimer.unref?.();

      function cleanupListeners() {
        clearTimeout(timeoutTimer);
        clearTimeout(killTimer);
        clearTimeout(hardTimer);
        options.signal?.removeEventListener("abort", onAbort);
      }

      function finish(error, result) {
        if (settled) return;
        settled = true;
        cleanupListeners();
        if (error) reject(error);
        else resolve(result);
      }

      function beginTermination(error) {
        if (terminationError) return;
        terminationError = error;
        signalProcessTree(child, "SIGTERM");
        killTimer = setTimeout(() => signalProcessTree(child, "SIGKILL"), killGraceMs);
        killTimer.unref?.();
        hardTimer = setTimeout(() => finish(terminationError), killGraceMs + hardCleanupMs);
        hardTimer.unref?.();
      }

      function onAbort() {
        beginTermination(abortReason(options.signal, new CodexExecutionAbortedError()));
      }

      child.stdout.on("data", (chunk) => { stdout = appendLimited(stdout, chunk); });
      child.stderr.on("data", (chunk) => { stderr = appendLimited(stderr, chunk); });
      child.on("error", (error) => finish(terminationError || error));
      child.on("close", (code) => {
        closed = true;
        activeChildren.delete(child);
        if (terminationError) {
          finish(terminationError);
        } else if (code === 0) {
          finish(null, { stdout, stderr });
        } else {
          finish(new Error(`codex exec exited ${code}: ${stderr || stdout}`.slice(0, 4000)));
        }
      });
      options.signal?.addEventListener("abort", onAbort, { once: true });
      if (options.signal?.aborted) onAbort();

      child.stdin.on("error", (error) => {
        if (!terminationError && !closed) beginTermination(error);
      });
      child.stdin.end(prompt);
    });

    const content = (await readFile(outputPath, "utf8")).trim();
    const reportedTokens = parseTotalTokens(stdout);
    const promptTokens = estimateTokens(prompt);
    const completionTokens = reportedTokens || estimateTokens(content);
    await writeFile(join(tempDir, "stdout.log"), stdout);
    await writeFile(join(tempDir, "stderr.log"), stderr);

    return {
      content,
      model,
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens
      }
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export async function runModelWaterfall(options, attempt = runCodexAttempt) {
  const modelWaterfall = Array.isArray(options.modelWaterfall) && options.modelWaterfall.length
    ? options.modelWaterfall
    : ["codex-default"];
  let lastError;

  for (const [index, model] of modelWaterfall.entries()) {
    const startedAt = Date.now();
    const settings = options.modelWaterfallSettings?.[index] || options.modelSettings?.[model] || {};
    await options.onAttempt?.({ index, model, ...settings, startedAt, state: "running" });
    try {
      const result = await attempt({
        ...options,
        model,
        reasoningEffort: settings.reasoningEffort ?? options.reasoningEffort,
        serviceTier: settings.speedMode === "fast" ? "priority" : undefined
      });
      await options.onAttempt?.({ index, model, ...settings, startedAt, durationMs: Date.now() - startedAt, state: "success" });
      return result;
    } catch (error) {
      await options.onAttempt?.({ index, model, ...settings, startedAt, durationMs: Date.now() - startedAt, state: "error" });
      lastError = error;
      const canFallback = index < modelWaterfall.length - 1 && isModelUnavailableError(error);
      if (!canFallback) throw error;
    }
  }

  throw lastError || new Error("No configured Codex model could be started.");
}

export async function runCodexCompletion(options) {
  return runModelWaterfall(options);
}
