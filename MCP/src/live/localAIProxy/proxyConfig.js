import {
  normalizeModelId,
  normalizeReasoningEffort,
  normalizeSpeedMode
} from "./codexModels.js";

function normalizeModelSettings(value, modelWaterfall, legacyReasoningEffort, modelCatalog, allowUnavailableModels) {
  const supplied = value.modelSettings ?? Object.create(null);
  if (!supplied || typeof supplied !== "object" || Array.isArray(supplied)) {
    throw new Error("Model settings must be an object.");
  }
  if (Object.keys(supplied).some((model) => !modelWaterfall.includes(model))) {
    throw new Error("Model settings may only configure models in the waterfall.");
  }

  const available = modelCatalog
    ? new Map(modelCatalog.map((model) => [model.id, model]))
    : null;
  const modelSettings = Object.create(null);
  for (const model of modelWaterfall) {
    const raw = Object.hasOwn(supplied, model) ? supplied[model] : {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Settings for ${model} must be an object.`);
    }
    let reasoningEffort;
    let speedMode;
    try {
      reasoningEffort = normalizeReasoningEffort(raw.reasoningEffort ?? legacyReasoningEffort);
      speedMode = normalizeSpeedMode(raw.speedMode);
    } catch (error) {
      throw new Error(error.message);
    }

    const availableModel = available?.get(model);
    if (available && !availableModel && !allowUnavailableModels) {
      throw new Error(`${model} is not available from the installed Codex catalogue.`);
    }
    if (availableModel?.reasoning_efforts?.length && reasoningEffort && !availableModel.reasoning_efforts.includes(reasoningEffort)) {
      throw new Error(`${availableModel.display_name || model} does not support ${reasoningEffort} reasoning.`);
    }
    if (availableModel && speedMode === "fast" && !availableModel.speed_modes?.includes("fast")) {
      throw new Error(`${availableModel?.display_name || model} does not offer Fast mode.`);
    }
    modelSettings[model] = { reasoningEffort: reasoningEffort || null, speedMode };
  }
  return modelSettings;
}

function normalizeWaterfallSettings(value, modelWaterfall, legacySettings, legacyReasoningEffort, modelCatalog, allowUnavailableModels) {
  if (value.modelWaterfallSettings == null) {
    return modelWaterfall.map((model) => legacySettings[model]);
  }
  if (!Array.isArray(value.modelWaterfallSettings) || value.modelWaterfallSettings.length !== modelWaterfall.length) {
    throw new Error("Model waterfall settings must include one entry for each waterfall row.");
  }

  const entries = value.modelWaterfallSettings;
  const available = modelCatalog
    ? new Map(modelCatalog.map((model) => [model.id, model]))
    : null;
  return entries.map((raw, index) => {
    const model = modelWaterfall[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Settings for waterfall row ${index + 1} must be an object.`);
    }
    let reasoningEffort;
    let speedMode;
    try {
      reasoningEffort = normalizeReasoningEffort(raw.reasoningEffort ?? legacyReasoningEffort);
      speedMode = normalizeSpeedMode(raw.speedMode);
    } catch (error) {
      throw new Error(error.message);
    }
    const availableModel = available?.get(model);
    if (available && !availableModel && !allowUnavailableModels) {
      throw new Error(`${model} is not available from the installed Codex catalogue.`);
    }
    if (availableModel?.reasoning_efforts?.length && reasoningEffort && !availableModel.reasoning_efforts.includes(reasoningEffort)) {
      throw new Error(`${availableModel.display_name || model} does not support ${reasoningEffort} reasoning.`);
    }
    if (availableModel && speedMode === "fast" && !availableModel.speed_modes?.includes("fast")) {
      throw new Error(`${availableModel?.display_name || model} does not offer Fast mode.`);
    }
    return { reasoningEffort: reasoningEffort || null, speedMode };
  });
}

export function normalizeRoutingConfig(value, { modelCatalog, allowUnavailableModels = false } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Configuration must be an object.");
  }

  const modelWaterfall = value.modelWaterfall;
  if (!Array.isArray(modelWaterfall) || !modelWaterfall.length) {
    throw new Error("Add a desired model before saving.");
  }
  try {
    modelWaterfall.forEach((model) => normalizeModelId(model, "model"));
  } catch (error) {
    throw new Error(error.message);
  }
  let reasoningEffort;
  try {
    reasoningEffort = normalizeReasoningEffort(value.reasoningEffort);
  } catch (error) {
    throw new Error(error.message);
  }

  const modelSettings = normalizeModelSettings(value, modelWaterfall, reasoningEffort, modelCatalog, allowUnavailableModels);
  const modelWaterfallSettings = normalizeWaterfallSettings(
    value,
    modelWaterfall,
    modelSettings,
    reasoningEffort,
    modelCatalog,
    allowUnavailableModels
  );
  return {
    modelWaterfall,
    reasoningEffort: reasoningEffort || null,
    modelSettings: Object.fromEntries(modelWaterfall.map((model, index) => [model, modelWaterfallSettings[index]])),
    modelWaterfallSettings
  };
}
