function createError({statusCode, statusMessage}) {
  return Object.assign(new Error(statusMessage), {statusCode});
}
import { buildAdvertisedCodexModels, loadCodexModelCatalog, normalizeModelId, normalizeReasoningEffort, normalizeSpeedMode } from "./codexModels.js";
import { normalizeRoutingConfig } from "./proxyConfig.js";

export async function resolveRequestRouting(body, config, profileId, loadCatalog = loadCodexModelCatalog) {
  if (profileId !== undefined) {
    const profile = (config.profiles || []).find((entry) => entry.id === profileId);
    if (!profile) throw createError({ statusCode: 404, statusMessage: "Unknown endpoint profile." });
    // Fixed endpoints deliberately ignore SDK model defaults and all routing overrides.
    return profile;
  }
  try {
    const model = body.model == null ? null : normalizeModelId(body.model);
    if (body.reasoning != null && (typeof body.reasoning !== "object" || Array.isArray(body.reasoning))) throw new Error("reasoning must be an object.");
    const flat = normalizeReasoningEffort(body.reasoning_effort);
    const nested = normalizeReasoningEffort(body.reasoning?.effort);
    if (flat && nested && flat !== nested) throw new Error("Conflicting reasoning efforts.");
    const effort = flat || nested;
    const hasEffort = body.reasoning_effort !== undefined || body.reasoning?.effort !== undefined;
    const hasSpeed = body.speed_mode !== undefined;
    const speed = normalizeSpeedMode(body.speed_mode);
    // codex-default remains the backwards-compatible alias for the saved waterfall.
    const explicitModel = model && model !== "codex-default";
    if (!explicitModel && !hasEffort && !hasSpeed) return config;
    let catalog;
    try { catalog = await loadCatalog(); } catch { throw createError({ statusCode: 503, statusMessage: "Model catalogue unavailable; cannot validate request overrides." }); }
    const advertised = buildAdvertisedCodexModels(catalog.models);
    const selected = model === "highest-available" ? advertised.highest : model;
    const waterfall = explicitModel ? [selected] : config.modelWaterfall;
    const settings = waterfall.map((entry, index) => {
      const base = explicitModel ? {} : (config.modelWaterfallSettings?.[index] || config.modelSettings?.[entry] || {});
      return { reasoningEffort: hasEffort ? effort || null : base.reasoningEffort || null, speedMode: hasSpeed ? speed : base.speedMode || "normal" };
    });
    return normalizeRoutingConfig({ modelWaterfall: waterfall, modelWaterfallSettings: settings }, { modelCatalog: advertised.data });
  } catch (error) {
    if (error.statusCode) throw error;
    throw createError({ statusCode: 400, statusMessage: error.message || "Invalid request routing." });
  }
}
