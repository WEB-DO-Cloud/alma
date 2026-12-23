/** User-facing name of the single server-controlled ALMA model. */
export const ALMA_MODEL_LABEL = "ALMAv1.0";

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
