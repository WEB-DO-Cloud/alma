/**
 * Deployment-level service tiers for OpenAI-compatible model endpoints that accept the
 * `munito-service-tier` header (priority, standard, flex).
 *
 * Off unless configured:
 *   ALMA_ROUTINE_MODEL_SERVICE_TIER      tier for runs started by a routine (e.g. flex)
 *   ALMA_INTERACTIVE_MODEL_SERVICE_TIER  tier for runs started by a person in the app or a
 *                                        messaging channel such as WhatsApp (e.g. priority)
 * Other run kinds (webhooks, follow-ups, bot-to-bot, helpers) keep the endpoint default.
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
  if (trigger === "routine") return parseModelServiceTier(env.ALMA_ROUTINE_MODEL_SERVICE_TIER);
  if (trigger === "user" || trigger === "messaging")
    return parseModelServiceTier(env.ALMA_INTERACTIVE_MODEL_SERVICE_TIER);
  return undefined;
}

export function serviceTierHostMatches(
  baseUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!baseUrl) return false;
  const suffix = (env.ALMA_MODEL_SERVICE_TIER_HOST?.trim() || "munito.ai").toLowerCase();
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === suffix || host.endsWith(`.${suffix}`);
  } catch {
    return false;
  }
}

/** Returns the model with the tier header added, or the same model when no tier applies. */
export function withRunServiceTier<
  T extends { baseUrl?: string; headers?: Record<string, string> } | undefined,
>(model: T, trigger: string | null | undefined, env: NodeJS.ProcessEnv = process.env): T {
  if (!model) return model;
  const tier = modelServiceTierForTrigger(trigger, env);
  if (!tier || !serviceTierHostMatches(model.baseUrl, env)) return model;
  return { ...model, headers: { ...model.headers, [MODEL_SERVICE_TIER_HEADER]: tier } };
}

/** Header wait for flex requests, which may sit in the cheaper queue. Default 5 minutes. */
export function flexModelTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.ALMA_FLEX_MODEL_TIMEOUT_MS?.trim() || 300_000);
  return Number.isInteger(raw) && raw >= 1_000 && raw <= 1_800_000 ? raw : 300_000;
}
