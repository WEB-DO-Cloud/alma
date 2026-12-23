import { describe, expect, it } from "vitest";
import {
  ALMA_INFERENCE_MODEL_ID,
  ALMA_MODEL_LABEL,
  almaInferenceModelId,
  almaProductModelLabel,
  stripModelRegionSuffix,
} from "./alma-model.js";

describe("ALMA product model", () => {
  it("shows ALMAv1.0 and strips an invalid region suffix", () => {
    expect(almaProductModelLabel("DeepSeek V4.1 Flash")).toBe(ALMA_MODEL_LABEL);
    expect(stripModelRegionSuffix("deepseek-ai/deepseek-v4.1-flash-1214@eu")).toBe(
      ALMA_INFERENCE_MODEL_ID,
    );
    expect(almaInferenceModelId("deepseek-ai/deepseek-v4.1-flash-1214@eu")).toBe(
      ALMA_INFERENCE_MODEL_ID,
    );
    expect(almaInferenceModelId("")).toBe(ALMA_INFERENCE_MODEL_ID);
  });
});
