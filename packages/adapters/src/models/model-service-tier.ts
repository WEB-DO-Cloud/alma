/**
 * Deployment-level service tiers for OpenAI-compatible model endpoints that accept the
 * `munito-service-tier` header (priority, standard, flex).
 *
 * Off unless configured:
 *   ALMA_ROUTINE_MODEL_SERVICE_TIER      tier for runs started by a routine (e.g. flex)
 *   ALMA_INTERACTIVE_MODEL_SERVICE_TIER  tier for direct app chat turns (e.g. priority)
 * WhatsApp and other messaging channels, delegated agents, webhooks, computer tasks and every
 * other run use standard when this routing is enabled.
 * Only endpoints on a host ending in ALMA_MODEL_SERVICE_TIER_HOST (default "munito.ai") get the
 * header, so other providers never see it.
 */
export const MODEL_SERVICE_TIER_HEADER = "munito-service-tier";
export type ModelServiceTier = "priority" | "standard" | "flex";

const TIERS = new Set<ModelServiceTier>(["priority", "standard", "flex"]);

export function parseModelServiceTier(value: string | undefined): ModelServiceTier | undefined {
  const tier = value?.trim().toLowerCase();
  return tier && TIERS.has(tier as ModelServiceTier) ? (tier as ModelServiceTier) : undefined;
}

export function modelServiceTierForTrigger(
  trigger: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ModelServiceTier | undefined {
  const routine = parseModelServiceTier(env.ALMA_ROUTINE_MODEL_SERVICE_TIER);
  const interactive = parseModelServiceTier(env.ALMA_INTERACTIVE_MODEL_SERVICE_TIER);
  if (!routine && !interactive) return undefined;
  if (trigger === "routine") return routine ?? "standard";
  if (trigger === "user") return interactive ?? "standard";
  return "standard";
}

export function serviceTierHostMatches(
  baseUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!baseUrl) return false;
  const suffix = (env.ALMA_MODEL_SERVICE_TIER_HOST?.trim() || "munito.ai").toLowerCase();
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === suffix || host.endsWith("." + suffix);
  } catch {
    return false;
  }
}

export interface ServiceTierRunContext {
  run: {
    trigger: string;
    threadId?: string;
    sourceMessageId?: string | null;
    delegatedFromRunId?: string | null;
    routineId?: string | null;
  };
  sourceMessage?: { role: string; threadId?: string } | null;
  thread?: {
    externalConversationId?: string | null;
    helperBotId?: string | null;
  } | null;
  messagingChannel?: boolean;
  voiceCall?: boolean;
}

/** Classifies a run without changing the triggers used for routines. */
export function serviceTierTriggerForRun(ctx: ServiceTierRunContext): string {
  const { run, sourceMessage, thread } = ctx;
  if (run.trigger === "routine") return "routine";
  const directAppChat =
    run.trigger === "user" &&
    Boolean(run.sourceMessageId) &&
    sourceMessage?.role === "user" &&
    !run.delegatedFromRunId &&
    !run.routineId &&
    !thread?.externalConversationId &&
    !thread?.helperBotId &&
    !ctx.messagingChannel &&
    !ctx.voiceCall;
  return directAppChat ? "user" : "standard";
}

function withTier<T extends { baseUrl?: string; headers?: Record<string, string> } | undefined>(
  model: T,
  tier: ModelServiceTier | undefined,
  env: NodeJS.ProcessEnv,
): T {
  if (!model || !tier || !serviceTierHostMatches(model.baseUrl, env)) return model;
  const headers = Object.fromEntries(
    Object.entries(model.headers ?? {}).filter(
      ([name]) => name.trim().toLowerCase() !== MODEL_SERVICE_TIER_HEADER,
    ),
  );
  return { ...model, headers: { ...headers, [MODEL_SERVICE_TIER_HEADER]: tier } };
}

/** Returns the model with the tier header added, or the same model when no tier applies. */
export function withRunServiceTier<
  T extends { baseUrl?: string; headers?: Record<string, string> } | undefined,
>(model: T, trigger: string | null | undefined, env: NodeJS.ProcessEnv = process.env): T {
  return withTier(model, modelServiceTierForTrigger(trigger, env), env);
}

/** Routines keep their tier in computer mode; a chat's computer task uses standard. */
export function withComputerServiceTier<
  T extends { baseUrl?: string; headers?: Record<string, string> } | undefined,
>(model: T, trigger: string, env: NodeJS.ProcessEnv = process.env): T {
  const tier = modelServiceTierForTrigger(trigger, env);
  if (!tier) return model;
  return withTier(model, trigger === "routine" ? tier : "standard", env);
}

/** Header wait for flex requests, which may sit in the cheaper queue. Default 5 minutes. */
export function flexModelTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.ALMA_FLEX_MODEL_TIMEOUT_MS?.trim() || 300_000);
  return Number.isInteger(raw) && raw >= 1_000 && raw <= 1_800_000 ? raw : 300_000;
}
