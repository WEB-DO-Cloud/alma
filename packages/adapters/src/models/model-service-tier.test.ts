import { describe, expect, it } from "vitest";
import {
  flexModelTimeoutMs,
  modelServiceTierForTrigger,
  withRunServiceTier,
} from "./model-service-tier.js";

const eu = "https://api.eu.munito.ai/inference/v1";

describe("model service tiers", () => {
  it("is off when nothing is configured", () => {
    const env = {};
    expect(modelServiceTierForTrigger("routine", env)).toBeUndefined();
    const model = { baseUrl: eu };
    expect(withRunServiceTier(model, "routine", env)).toBe(model);
  });

  it("routes routines to the routine tier and people to the interactive tier", () => {
    const env = {
      ALMA_ROUTINE_MODEL_SERVICE_TIER: "flex",
      ALMA_INTERACTIVE_MODEL_SERVICE_TIER: "priority",
    };
    expect(modelServiceTierForTrigger("routine", env)).toBe("flex");
    expect(modelServiceTierForTrigger("user", env)).toBe("priority");
    expect(modelServiceTierForTrigger("messaging", env)).toBe("priority");
    for (const other of ["webhook", "follow_up", "bot_message", "helper", "created", null])
      expect(modelServiceTierForTrigger(other, env)).toBeUndefined();
  });

  it("ignores unknown tier names", () => {
    expect(
      modelServiceTierForTrigger("routine", { ALMA_ROUTINE_MODEL_SERVICE_TIER: "cheap" }),
    ).toBe(undefined);
  });

  it("adds the header only for the tier host and keeps existing headers", () => {
    const env = { ALMA_ROUTINE_MODEL_SERVICE_TIER: "flex" };
    expect(
      withRunServiceTier({ baseUrl: eu, headers: { "x-a": "b" } }, "routine", env)?.headers,
    ).toEqual({ "x-a": "b", "munito-service-tier": "flex" });
    const other = { baseUrl: "https://api.example.com/v1" };
    expect(withRunServiceTier(other, "routine", env)).toBe(other);
    const lookalike = { baseUrl: "https://notmunito.ai/v1" };
    expect(withRunServiceTier(lookalike, "routine", env)).toBe(lookalike);
    expect(withRunServiceTier(undefined, "routine", env)).toBeUndefined();
  });

  it("bounds the flex header wait", () => {
    expect(flexModelTimeoutMs({})).toBe(300_000);
    expect(flexModelTimeoutMs({ ALMA_FLEX_MODEL_TIMEOUT_MS: "600000" })).toBe(600_000);
    expect(flexModelTimeoutMs({ ALMA_FLEX_MODEL_TIMEOUT_MS: "5" })).toBe(300_000);
  });
});
