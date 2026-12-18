import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";

const execFileAsync = promisify(execFile);

export const CODEX_DEFAULT_MODEL = "codex-default";
export const HIGHEST_AVAILABLE_MODEL = "highest-available";
export const CODEX_REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
export const CODEX_SPEED_MODES = ["normal", "fast"];

const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const CHATGPT_CODEX_BINARY = "/Applications/ChatGPT.app/Contents/Resources/codex";
const DEFAULT_CACHE_TTL_MS = 300_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 15_000;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;

let cachedCatalog;
let catalogRefresh;

export class CodexModelError extends Error {
  constructor(message) {
    super(message);
    this.name = "CodexModelError";
  }
}

function positiveInteger(value, fallback, maximum) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), maximum);
}

export function normalizeModelId(value, label = "model") {
  if (typeof value !== "string") {
    throw new CodexModelError(`${label} must be a string.`);
  }

  const normalized = value.trim();
  if (normalized !== value || !MODEL_ID_PATTERN.test(normalized)) {
    throw new CodexModelError(`${label} is not a valid model ID.`);
  }
  return normalized;
}

export function normalizeReasoningEffort(value, label = "reasoning effort") {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new CodexModelError(`${label} must be a string.`);
  }

  const normalized = value.trim().toLowerCase();
  if (normalized !== value || !CODEX_REASONING_EFFORTS.includes(normalized)) {
    throw new CodexModelError(
      `${label} must be one of: ${CODEX_REASONING_EFFORTS.join(", ")}.`
    );
  }
  return normalized;
}

export function normalizeSpeedMode(value, label = "speed mode") {
  if (value === undefined || value === null || value === "") return "normal";
  if (typeof value !== "string") {
    throw new CodexModelError(`${label} must be a string.`);
  }

  const normalized = value.trim().toLowerCase();
  if (normalized !== value || !CODEX_SPEED_MODES.includes(normalized)) {
    throw new CodexModelError(`${label} must be one of: ${CODEX_SPEED_MODES.join(", ")}.`);
  }
  return normalized;
}

function safeDisplayName(value, fallback) {
  if (typeof value !== "string") return fallback;
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 160);
  return normalized || fallback;
}

function reasoningEfforts(entry) {
  const seen = new Set();
  const efforts = [];
  for (const candidate of Array.isArray(entry?.supported_reasoning_levels)
    ? entry.supported_reasoning_levels
    : []) {
    const value = typeof candidate === "string" ? candidate : candidate?.effort;
    let effort;
    try {
      effort = normalizeReasoningEffort(value);
    } catch {
      effort = undefined;
    }
    if (!effort || seen.has(effort)) continue;
    seen.add(effort);
    efforts.push(effort);
  }
  return efforts;
}

function speedModes(entry) {
  const additional = Array.isArray(entry?.additional_speed_tiers) ? entry.additional_speed_tiers : [];
  const tiers = Array.isArray(entry?.service_tiers) ? entry.service_tiers : [];
  const hasFastTier = additional.some((tier) => String(tier).toLowerCase() === "fast") ||
    tiers.some((tier) => {
      const id = String(typeof tier === "string" ? tier : tier?.id || "").toLowerCase();
      const name = String(typeof tier === "string" ? tier : tier?.name || "").toLowerCase();
      return id === "priority" || name === "fast";
    });
  return hasFastTier ? ["normal", "fast"] : ["normal"];
}

export function normalizeCodexCatalog(payload) {
  const entries = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload?.data)
        ? payload.data
        : [];
  const seen = new Set();

  return entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry && entry.supported_in_api !== false)
    .map(({ entry, index }) => {
      try {
        const id = normalizeModelId(entry.slug ?? entry.id);
        const supportedReasoningEfforts = reasoningEfforts(entry);
        let defaultReasoningEffort;
        try {
          defaultReasoningEffort = normalizeReasoningEffort(entry.default_reasoning_level);
        } catch {
          defaultReasoningEffort = undefined;
        }
        if (
          defaultReasoningEffort &&
          supportedReasoningEfforts.length > 0 &&
          !supportedReasoningEfforts.includes(defaultReasoningEffort)
        ) {
          defaultReasoningEffort = undefined;
        }
        return {
          id,
          hidden: entry.visibility === "hide",
          displayName: safeDisplayName(entry.display_name, id),
          priority: Number.isFinite(Number(entry.priority)) ? Number(entry.priority) : Number.MAX_SAFE_INTEGER,
          reasoningEfforts: supportedReasoningEfforts,
          defaultReasoningEffort,
          speedModes: speedModes(entry),
          index
        };
      } catch {
        return null;
      }
    })
    .filter((entry) => {
      if (!entry || seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    })
    .sort((left, right) => Number(left.hidden) - Number(right.hidden) || left.priority - right.priority || left.index - right.index)
    .map(({ index: _index, ...entry }) => entry);
}

export function resolveCodexCliBinary(environment = process.env, existsSyncImpl = existsSync) {
  const explicit = String(environment.THINGTIME_CODEX_BIN || environment.CODEX_PROXY_CODEX_BIN || environment.CODEX_CLI_PATH || "").trim();
  if (explicit) return explicit;
  const home = homedir();
  const candidates = [
    CHATGPT_CODEX_BINARY,
    join(home, "Applications/ChatGPT.app/Contents/Resources/codex"),
    join(home, ".local/bin/codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex"
  ];
  // A Finder-launched Node does not inherit a shell's PATH additions.
  const installed = candidates.find(path => existsSyncImpl(path));
  if (installed) return installed;
  return "codex";
}

async function refreshCodexModelCatalog({ environment, execFileImpl, existsSyncImpl }) {
  const timeout = positiveInteger(
    environment.CODEX_PROXY_MODELS_COMMAND_TIMEOUT_MS,
    DEFAULT_COMMAND_TIMEOUT_MS,
    60_000
  );
  const binary = resolveCodexCliBinary(environment, existsSyncImpl);
  const { stdout } = await execFileImpl(
    binary,
    ["debug", "models", "-c", 'model_provider="openai"'],
    {
      env: environment,
      encoding: "utf8",
      timeout,
      maxBuffer: MAX_CATALOG_BYTES,
      windowsHide: true
    }
  );
  const text = String(stdout || "");
  if (Buffer.byteLength(text, "utf8") > MAX_CATALOG_BYTES) {
    throw new Error("Codex model catalogue exceeded the proxy size limit.");
  }

  const models = normalizeCodexCatalog(JSON.parse(text));
  if (models.length === 0) {
    throw new Error("Codex did not return any API-capable models.");
  }
  return models;
}

export async function loadCodexModelCatalog({
  environment = process.env,
  execFileImpl = execFileAsync,
  existsSyncImpl = existsSync,
  now = Date.now,
  force = false
} = {}) {
  const currentTime = now();
  const ttl = positiveInteger(environment.CODEX_PROXY_MODELS_CACHE_TTL_MS, DEFAULT_CACHE_TTL_MS, 3_600_000);
  if (!force && cachedCatalog && currentTime < cachedCatalog.expiresAt) {
    return { models: cachedCatalog.models, stale: false };
  }

  if (!catalogRefresh) {
    catalogRefresh = refreshCodexModelCatalog({ environment, execFileImpl, existsSyncImpl })
      .then((models) => {
        cachedCatalog = { models, expiresAt: now() + ttl };
        return { models, stale: false };
      })
      .finally(() => {
        catalogRefresh = undefined;
      });
  }

  try {
    return await catalogRefresh;
  } catch (error) {
    if (cachedCatalog) return { models: cachedCatalog.models, stale: true };
    throw error;
  }
}

export function buildAdvertisedCodexModels(models) {
  const concreteModels = models.filter(({ id }) => id !== HIGHEST_AVAILABLE_MODEL && id !== CODEX_DEFAULT_MODEL);
  const highest = concreteModels[0];
  const modelEntry = ({ id, displayName, reasoningEfforts = [], defaultReasoningEffort, speedModes = ["normal"], hidden = false }, extra = {}) => ({
    id,
    object: "model",
    created: 0,
    owned_by: "local-codex",
    display_name: displayName || id,
    hidden,
    reasoning_efforts: reasoningEfforts,
    speed_modes: speedModes,
    ...(defaultReasoningEffort ? { default_reasoning_effort: defaultReasoningEffort } : {}),
    ...extra
  });
  const aliases = [
    modelEntry({
      id: CODEX_DEFAULT_MODEL,
      displayName: "Codex default",
      reasoningEfforts: highest?.reasoningEfforts,
      defaultReasoningEffort: highest?.defaultReasoningEffort,
      speedModes: highest?.speedModes
    }, { alias_for: "cli-default" }),
    modelEntry({
      id: HIGHEST_AVAILABLE_MODEL,
      displayName: highest ? `Highest available (${highest.displayName})` : "Highest available",
      reasoningEfforts: highest?.reasoningEfforts,
      defaultReasoningEffort: highest?.defaultReasoningEffort,
      speedModes: highest?.speedModes
    }, { alias_for: highest?.id || CODEX_DEFAULT_MODEL })
  ];
  return { data: [...aliases, ...concreteModels.map((model) => modelEntry(model))], highest: highest?.id || CODEX_DEFAULT_MODEL };
}

export function resetCodexModelCatalogCacheForTests() {
  cachedCatalog = undefined;
  catalogRefresh = undefined;
}
