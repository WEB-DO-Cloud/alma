import { describe, expect, it } from "vitest";
import type { ServiceTierRunContext } from "./model-service-tier.js";
import {
  flexModelTimeoutMs,
  modelServiceTierForTrigger,
  serviceTierTriggerForRun,
  withComputerServiceTier,
  withRunServiceTier,
} from "./model-service-tier.js";

const eu = "https://api.eu.munito.ai/inference/v1";
const model: { baseUrl: string; headers?: Record<string, string> } = { baseUrl: eu };
const enabled = {
  ALMA_ROUTINE_MODEL_SERVICE_TIER: "flex",
  ALMA_INTERACTIVE_MODEL_SERVICE_TIER: "priority",
};

function appChat(trigger = "user"): ServiceTierRunContext {
  return {
    run: { trigger, threadId: "thread-1", sourceMessageId: "message-1" },
    sourceMessage: { role: "user", threadId: "thread-1" },
    thread: {},
  };
}

function tiers(ctx: ServiceTierRunContext, env: NodeJS.ProcessEnv = enabled) {
  const trigger = serviceTierTriggerForRun(ctx);
  return {
    main: withRunServiceTier(model, trigger, env).headers?.["munito-service-tier"],
    computer: withComputerServiceTier(model, trigger, env).headers?.["munito-service-tier"],
  };
}

describe("model service tiers", () => {
  it("is off when nothing is configured", () => {
    const env = {};
    expect(modelServiceTierForTrigger("routine", env)).toBeUndefined();
    for (const trigger of ["routine", "user", "messaging", "webhook", "helper"]) {
      const kind = serviceTierTriggerForRun(appChat(trigger));
      expect(withRunServiceTier(model, kind, env)).toBe(model);
      expect(withComputerServiceTier(model, kind, env)).toBe(model);
    }
  });

  it("routes routines to the routine tier and direct app chat to the interactive tier", () => {
    expect(tiers(appChat("routine"))).toEqual({ main: "flex", computer: "flex" });
    expect(tiers({ run: { trigger: "routine", routineId: "routine-1" } })).toEqual({
      main: "flex",
      computer: "flex",
    });
    expect(tiers(appChat("user"))).toEqual({ main: "priority", computer: "standard" });
  });

  it.each([
    "messaging",
    "webhook",
    "follow_up",
    "bot_message",
    "helper",
    "helper_result",
    "spawn",
    "tickets",
    "created",
    "reaction",
    "unknown",
    "",
  ])("routes %s runs to standard", (trigger) => {
    expect(tiers(appChat(trigger))).toEqual({ main: "standard", computer: "standard" });
  });

  it.each<[string, (ctx: ServiceTierRunContext) => ServiceTierRunContext]>([
    ["a delegated run", (ctx) => ({ ...ctx, run: { ...ctx.run, delegatedFromRunId: "parent" } })],
    ["a routine-related run", (ctx) => ({ ...ctx, run: { ...ctx.run, routineId: "routine-1" } })],
    ["a run without a user message", (ctx) => ({ ...ctx, run: { trigger: "user" } })],
    ["a missing source message", (ctx) => ({ ...ctx, sourceMessage: null })],
    ["a message from another bot", (ctx) => ({ ...ctx, sourceMessage: { role: "bot" } })],
    ["a messaging channel", (ctx) => ({ ...ctx, messagingChannel: true })],
    [
      "an external conversation",
      (ctx) => ({ ...ctx, thread: { externalConversationId: "external-1" } }),
    ],
    ["a helper thread", (ctx) => ({ ...ctx, thread: { helperBotId: "bot-1" } })],
    ["a voice call", (ctx) => ({ ...ctx, voiceCall: true })],
  ])("routes a user-triggered run from %s to standard", (_name, change) => {
    expect(tiers(change(appChat()))).toEqual({ main: "standard", computer: "standard" });
  });

  it("keeps unconfigured sides on standard and ignores unknown tier names", () => {
    expect(
      modelServiceTierForTrigger("routine", { ALMA_ROUTINE_MODEL_SERVICE_TIER: "cheap" }),
    ).toBe(undefined);
    const routineOnly = { ALMA_ROUTINE_MODEL_SERVICE_TIER: "flex" };
    expect(tiers(appChat(), routineOnly).main).toBe("standard");
    const interactiveOnly = { ALMA_INTERACTIVE_MODEL_SERVICE_TIER: "priority" };
    expect(tiers(appChat("routine"), interactiveOnly).main).toBe("standard");
    expect(modelServiceTierForTrigger(null, enabled)).toBe("standard");
  });

  it("adds the header only for the tier host and keeps existing headers", () => {
    const env = { ALMA_ROUTINE_MODEL_SERVICE_TIER: "flex" };
    expect(
      withRunServiceTier({ baseUrl: eu, headers: { "x-a": "b" } }, "routine", env)?.headers,
    ).toEqual({ "x-a": "b", "munito-service-tier": "flex" });
    expect(
      withRunServiceTier(
        { baseUrl: eu, headers: { "Munito-Service-Tier": "priority" } },
        "messaging",
        enabled,
      )?.headers,
    ).toEqual({ "munito-service-tier": "standard" });
    const other = { baseUrl: "https://api.example.com/v1" };
    expect(withRunServiceTier(other, "routine", env)).toBe(other);
    expect(withRunServiceTier(other, "messaging", enabled)).toBe(other);
    const lookalike = { baseUrl: "https://notmunito.ai/v1" };
    expect(withRunServiceTier(lookalike, "routine", env)).toBe(lookalike);
    expect(withRunServiceTier(undefined, "routine", env)).toBeUndefined();
    expect(withComputerServiceTier(undefined, "user", enabled)).toBeUndefined();
  });

  it("bounds the flex header wait", () => {
    expect(flexModelTimeoutMs({})).toBe(300_000);
    expect(flexModelTimeoutMs({ ALMA_FLEX_MODEL_TIMEOUT_MS: "600000" })).toBe(600_000);
    expect(flexModelTimeoutMs({ ALMA_FLEX_MODEL_TIMEOUT_MS: "5" })).toBe(300_000);
  });
});
