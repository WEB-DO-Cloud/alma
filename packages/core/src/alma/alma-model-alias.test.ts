import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogModelLabel } from "../models/model-providers.js";
import {
  ALMA_MANAGED_MODEL_NAME,
  presentCatalogEntry,
  presentModelCopy,
  presentModelId,
  presentUsageIdentity,
  publicProviderLabel,
  resolveModelId,
  sameModelId,
  sanitizeUserModelError,
  toPublicModelId,
  toUpstreamModelId,
} from "./alma-model-alias.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stubManagedLocal(modelId: string) {
  vi.stubEnv("ALMA_MANAGED_MODEL", "1");
  vi.stubEnv("ALMA_MODEL_RUNTIME", "pi");
  vi.stubEnv("PI_DEFAULT_PROVIDER", "local");
  vi.stubEnv("PI_DEFAULT_MODEL", modelId);
}

describe("ALMA model aliases", () => {
  it("maps every deepseek- id to alma- and back", () => {
    const pairs = [
      ["deepseek-flash", "alma-flash"],
      ["deepseek-v4-pro", "alma-v4-pro"],
      ["deepseek-chat", "alma-chat"],
      ["deepseek-reasoner", "alma-reasoner"],
    ] as const;
    for (const [upstream, pub] of pairs) {
      expect(toPublicModelId(upstream)).toBe(pub);
      expect(toPublicModelId(pub)).toBe(pub);
      expect(toUpstreamModelId(pub)).toBe(upstream);
      expect(toUpstreamModelId(upstream)).toBe(upstream);
      expect(presentModelId("deepseek", upstream)).toBe(pub);
      expect(resolveModelId("deepseek", pub)).toBe(upstream);
      expect(sameModelId("deepseek", pub, upstream)).toBe(true);
    }
  });

  it("leaves other providers and unrelated ids alone", () => {
    expect(toPublicModelId("claude-sonnet-5")).toBe("claude-sonnet-5");
    expect(resolveModelId("openrouter", "deepseek/deepseek-v4-pro")).toBe(
      "deepseek/deepseek-v4-pro",
    );
    expect(presentModelId("openai-compatible", "deepseek-chat")).toBe("deepseek-chat");
    expect(sameModelId("openai", "gpt-6-luna", "alma-flash")).toBe(false);
  });

  it("hides the vendor in labels, usage, and provider errors", () => {
    const entry = presentCatalogEntry({
      provider: "deepseek",
      providerName: "DeepSeek",
      id: "deepseek-flash",
      label: "DeepSeek V4.1 Flash",
      billing: "Uses your DeepSeek API key. ALMA does not pay for model usage.",
    });
    expect(entry).toMatchObject({
      provider: "deepseek",
      providerName: "ALMA",
      id: "alma-flash",
      label: "ALMA V4.1 Flash",
      billing: "Uses your ALMA API key. ALMA does not pay for model usage.",
    });
    expect(JSON.stringify(presentUsageIdentity("deepseek", "deepseek-flash"))).not.toMatch(
      /deepseek/i,
    );
    expect(presentUsageIdentity("deepseek", "deepseek-v4-pro")).toEqual({
      provider: "ALMA",
      model: "alma-v4-pro",
    });
    expect(sanitizeUserModelError("DeepSeek API error (429): slow down")).toBe(
      "ALMA model error (429): slow down",
    );
    expect(sanitizeUserModelError("deepseek API error (401): rejected")).toBe(
      "ALMA model error (401): rejected",
    );
    expect(presentModelCopy("DeepSeek API error: model deepseek-flash")).not.toMatch(/deepseek/i);
    expect(publicProviderLabel("deepseek")).toBe("ALMA");
    expect(publicProviderLabel("openai")).toBe("openai");
  });

  it("does not rewrite operator key names", () => {
    expect(presentModelCopy("Set DEEPSEEK_API_KEY for the host.")).toBe(
      "Set DEEPSEEK_API_KEY for the host.",
    );
  });

  it.each(["deepseek-ai/deepseek-v4.1-flash-1017@eu", "deepseek-ai/deepseek-v4.1-flash-1214@eu"])(
    "shows the managed local model %s under its display name",
    (modelId) => {
      stubManagedLocal(modelId);
      expect(presentModelId("local", modelId)).toBe(ALMA_MANAGED_MODEL_NAME);
      expect(
        presentCatalogEntry({
          provider: "local",
          providerName: "Local (Ollama / LM Studio)",
          id: modelId,
          label: modelId,
          billing: "Runs on infrastructure configured by the server operator.",
        }),
      ).toMatchObject({
        provider: "local",
        providerName: ALMA_MANAGED_MODEL_NAME,
        id: modelId,
        label: ALMA_MANAGED_MODEL_NAME,
      });
      expect(
        catalogModelLabel([{ provider: "local", id: modelId, label: modelId }], "local", modelId),
      ).toBe(ALMA_MANAGED_MODEL_NAME);
      expect(
        catalogModelLabel(
          [
            {
              provider: "local",
              id: ALMA_MANAGED_MODEL_NAME,
              label: ALMA_MANAGED_MODEL_NAME,
            },
          ],
          "local",
          ALMA_MANAGED_MODEL_NAME,
        ),
      ).toBe(ALMA_MANAGED_MODEL_NAME);
      expect(presentUsageIdentity("local", modelId)).toEqual({
        provider: ALMA_MANAGED_MODEL_NAME,
        model: ALMA_MANAGED_MODEL_NAME,
      });
      expect(resolveModelId("local", ALMA_MANAGED_MODEL_NAME)).toBe(modelId);
    },
  );

  it("cleans Munito technical ids, origins, and vendor names from errors", () => {
    vi.stubEnv("ALMA_MANAGED_MODEL", "1");
    const modelId = "deepseek-ai/deepseek-v4.1-flash-1017@eu";
    for (const raw of [
      `Provider error for ${modelId}`,
      `Failed to reach https://munito.ai/v1/models for alma-ai/alma-v4.1-flash-1017@eu`,
      "Munito rejected the request",
    ]) {
      const cleaned = sanitizeUserModelError(raw);
      expect(cleaned).toContain(ALMA_MANAGED_MODEL_NAME);
      expect(cleaned).not.toMatch(/munito|deepseek|@eu|alma-ai/i);
    }
  });

  it("names the managed model in errors while the managed model is active", () => {
    stubManagedLocal("deepseek-ai/deepseek-v4.1-flash-1017@eu");
    const cleaned = sanitizeUserModelError(
      "DeepSeek API error for deepseek-ai/deepseek-v4.1-flash-1017@eu",
    );
    expect(cleaned).toContain(ALMA_MANAGED_MODEL_NAME);
    expect(cleaned).not.toMatch(/deepseek|@eu|munito/i);
  });

  it("labels the managed model in the browser from the saved display name", () => {
    vi.stubGlobal("process", undefined);
    const catalog = [
      {
        provider: "local",
        id: "deepseek-ai/deepseek-v4.1-flash-1017@eu",
        label: ALMA_MANAGED_MODEL_NAME,
      },
    ];
    expect(catalogModelLabel(catalog, "local", ALMA_MANAGED_MODEL_NAME)).toBe(
      ALMA_MANAGED_MODEL_NAME,
    );
    expect(catalogModelLabel(catalog, "local", "deepseek-ai/deepseek-v4.1-flash-1017@eu")).toBe(
      ALMA_MANAGED_MODEL_NAME,
    );
  });
});
