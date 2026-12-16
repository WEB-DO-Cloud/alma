import { afterEach, describe, expect, it, vi } from "vitest";
import { aiRecipient } from "./ai-consent.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("mobile AI recipient disclosure", () => {
  it("identifies both gateways without querying or changing their routing", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const provider of ["openrouter", "vercel-ai-gateway"]) {
      const recipient = aiRecipient({ provider, use: "model" });
      expect(recipient?.detail).toBe("Forwards to model providers");
      expect(recipient?.privacyUrl).toBeTruthy();
      expect(recipient).not.toHaveProperty("payloadFields");
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("adds no detail for direct providers", () => {
    expect(aiRecipient({ provider: "openai", use: "model" })?.detail).toBe("");
  });
  it("supports custom endpoints without exposing secrets or inventing a provider policy", () => {
    const recipient = aiRecipient({
      provider: "openai-compatible",
      use: "model",
      baseUrl: "https://user:password@example.com/private?token=secret",
    })!;
    expect(recipient.name).toContain("https://example.com");
    expect(JSON.stringify(recipient)).not.toMatch(/password|private|token|secret/);
    expect(recipient.privacyUrl).toBeUndefined();
    expect(
      aiRecipient({
        provider: "openai-compatible",
        use: "model",
        baseUrl: "https://example.com/other",
      })?.key,
    ).not.toBe(recipient.key);
  });
  it("supports local models without a hosted dependency", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(
      aiRecipient({ provider: "local", use: "model", baseUrl: "http://127.0.0.1:11434/v1" })?.name,
    ).toContain("http://127.0.0.1:11434");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("names the managed local endpoint without its origin", () => {
    vi.stubEnv("ALMA_MANAGED_MODEL", "1");
    vi.stubEnv("ALMA_MODEL_RUNTIME", "pi");
    vi.stubEnv("PI_DEFAULT_PROVIDER", "local");
    vi.stubEnv("PI_DEFAULT_MODEL", "deepseek-ai/deepseek-v4.1-flash-1017@eu");
    vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", "https://munito.ai/v1");
    const recipient = aiRecipient({
      provider: "local",
      use: "model",
      baseUrl: "https://munito.ai/v1",
    });
    expect(recipient?.name).toBe("ALMA IA v1");
    expect(JSON.stringify(recipient)).not.toMatch(/munito|Local \(Ollama|deepseek-ai|@eu/i);
  });
});
