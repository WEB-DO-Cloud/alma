/** User-facing name of the single server-controlled ALMA model. */
export const ALMA_MODEL_LABEL = "ALMAv1.0";

/** Operator offering id for ALMAv1.0. */
const ALMA_OFFERING_ID = "alma-v1";

/** Munito EU inference. No region suffix belongs on the model id. */
export const ALMA_INFERENCE_BASE_URL = "https://api.eu.munito.ai/inference/v1";
export const ALMA_INFERENCE_MODEL_ID = "deepseek-ai/deepseek-v4.1-flash-1214";
export const ALMA_INFERENCE_PROVIDER = "openai-compatible";

/** Strip an invalid `@eu` (or similar) suffix from a model id. */
export function stripModelRegionSuffix(modelId: string): string {
  return modelId.replace(/@[A-Za-z0-9_-]+$/, "");
}

export function almaInferenceModelId(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  return stripModelRegionSuffix(trimmed || ALMA_INFERENCE_MODEL_ID);
}

/** Product surfaces never show a provider or catalog model name. */
export function almaProductModelLabel(_label?: string | null): string {
  return ALMA_MODEL_LABEL;
}

const folded = (value?: string | null) => value?.trim().toLowerCase() ?? "";

const almaPrefixed = (value?: string | null) => {
  const text = folded(value);
  return text === "alma" || text.startsWith("alma-") || text.startsWith("almav");
};

/**
 * The operator ALMA model, identified by offering id, the ALMAv1.0 name, or the
 * inference model id the offering is backed by. A BYOK DeepSeek id is not enough.
 */
export function isAlmaModel(model: {
  id?: string | null;
  offeringId?: string | null;
  creditOfferingId?: string | null;
  modelId?: string | null;
  modelLabel?: string | null;
  offeringLabel?: string | null;
  label?: string | null;
}): boolean {
  const offeringIds = [model.creditOfferingId, model.offeringId];
  if (offeringIds.some((value) => folded(value) === ALMA_OFFERING_ID || almaPrefixed(value))) {
    return true;
  }
  if (
    almaPrefixed(model.offeringLabel) ||
    folded(model.offeringLabel) === folded(ALMA_MODEL_LABEL)
  ) {
    return true;
  }

  const modelId = (model.modelId ?? model.id)?.trim();
  if (modelId) {
    if (stripModelRegionSuffix(modelId) === ALMA_INFERENCE_MODEL_ID) return true;
    if (almaPrefixed(modelId) || folded(modelId) === ALMA_OFFERING_ID) return true;
    // Role settings rewrite every row to ALMAv1.0, so a display name must not
    // override a different BYOK model id.
    return false;
  }

  const names = [model.modelLabel, model.label];
  return names.some((value) => folded(value) === folded(ALMA_MODEL_LABEL) || almaPrefixed(value));
}

/** Picker and composer name for a model: ALMAv1.0 for the operator offering. */
export function almaModelDisplayLabel(
  model: Parameters<typeof isAlmaModel>[0],
  fallback: string,
): string {
  if (!isAlmaModel(model)) return fallback;
  return model.offeringLabel?.trim() || ALMA_MODEL_LABEL;
}
