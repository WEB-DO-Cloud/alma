import { describe, expect, it } from "vitest";
import {
  ALMA_INFERENCE_MODEL_ID,
  ALMA_MODEL_LABEL,
  almaInferenceModelId,
  almaModelDisplayLabel,
  almaProductModelLabel,
  isAlmaModel,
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

  it("recognizes the ALMA offering without treating a BYOK DeepSeek id as ALMA", () => {
    expect(
      isAlmaModel({
        creditOfferingId: "alma-v1",
        modelId: ALMA_INFERENCE_MODEL_ID,
        offeringLabel: ALMA_MODEL_LABEL,
      }),
    ).toBe(true);
    expect(isAlmaModel({ modelId: `${ALMA_INFERENCE_MODEL_ID}@eu` })).toBe(true);
    expect(isAlmaModel({ modelLabel: ALMA_MODEL_LABEL })).toBe(true);
    expect(isAlmaModel({ modelId: "deepseek-chat", modelLabel: ALMA_MODEL_LABEL })).toBe(false);
    expect(isAlmaModel({ modelId: "deepseek-v4-1-flash-1017" })).toBe(false);
    expect(almaModelDisplayLabel({ modelId: ALMA_INFERENCE_MODEL_ID }, "DeepSeek")).toBe(
      ALMA_MODEL_LABEL,
    );
    expect(almaModelDisplayLabel({ modelId: "deepseek-chat" }, "DeepSeek Chat")).toBe(
      "DeepSeek Chat",
    );
  });
});
