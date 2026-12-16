/**
 * User-facing names for the managed chat models.
 *
 * Screens, catalogs, and saved choices use `alma-*` ids (`deepseek-flash` is
 * `alma-flash`, and every other `deepseek-*` id follows that prefix). Calls to
 * the provider still use the upstream id. A stored or configured `deepseek-*`
 * id keeps working and is shown as its alias.
 *
 * The provider id stays `deepseek` so credentials, environment, and the
 * provider client do not move. Only names and model ids that a person can
 * read change here.
 */

const ALMA_UPSTREAM_PROVIDER_ID = "deepseek";
export const ALMA_PUBLIC_PROVIDER_NAME = "ALMA";
export const ALMA_MANAGED_MODEL_NAME = "ALMA IA v1";
export const ALMA_MANAGED_MODEL_DISPLAY_NAME = ALMA_MANAGED_MODEL_NAME;

const UPSTREAM_PREFIX = "deepseek-";
const PUBLIC_PREFIX = "alma-";
const MANAGED_OFF = new Set(["0", "false", "no", "off"]);

type Environment = Readonly<Record<string, string | undefined>>;

function environment(): Environment | undefined {
  const runtime = (globalThis as { process?: { env?: Environment } }).process;
  return runtime?.env;
}

export function managedModelDisplayActive(env: Environment | undefined = environment()): boolean {
  if (!env) return false;
  const raw = env.ALMA_MANAGED_MODEL?.trim().toLowerCase();
  return !raw || !MANAGED_OFF.has(raw);
}

export function managedChatModelIdentity(
  env: Environment | undefined = environment(),
): { provider: string; id: string } | undefined {
  if (!managedModelDisplayActive(env) || !env) return undefined;
  if (env.ALMA_MODEL_RUNTIME?.trim() === "pi") {
    const provider = env.PI_DEFAULT_PROVIDER?.trim() || "openrouter";
    const id = env.PI_DEFAULT_MODEL?.trim();
    return id ? { provider, id } : undefined;
  }
  const id = env.ALMA_MODEL_ID?.trim();
  if (!id) return undefined;
  return { provider: env.ALMA_MODEL_PROVIDER?.trim() || "xai", id };
}

function sameProvider(provider: string | null | undefined, expected: string): boolean {
  return (provider ?? "").trim().toLowerCase() === expected.trim().toLowerCase();
}

function sameManagedId(provider: string, left: string, right: string): boolean {
  const a = left.trim();
  const b = right.trim();
  if (a === b) return true;
  return isAlmaUpstreamProvider(provider) && toUpstreamModelId(a) === toUpstreamModelId(b);
}

export function isManagedModelProvider(
  provider: string | null | undefined,
  env: Environment | undefined = environment(),
): boolean {
  const managed = managedChatModelIdentity(env);
  return Boolean(managed && sameProvider(provider, managed.provider));
}

export function isManagedChatModel(
  provider: string | null | undefined,
  modelId: string,
  env: Environment | undefined = environment(),
): boolean {
  const managed = managedChatModelIdentity(env);
  if (!managed || !sameProvider(provider, managed.provider)) return false;
  const id = modelId.trim();
  if (id === ALMA_MANAGED_MODEL_NAME) return true;
  return sameManagedId(managed.provider, id, managed.id);
}

export function isAlmaUpstreamProvider(provider: string | null | undefined): boolean {
  return (provider ?? "").trim().toLowerCase() === ALMA_UPSTREAM_PROVIDER_ID;
}

/** Id shown in pickers, settings, usage, and consent. */
export function toPublicModelId(modelId: string): string {
  const id = modelId.trim();
  if (id === ALMA_MANAGED_MODEL_NAME) return id;
  const managed = managedChatModelIdentity();
  if (managed && sameManagedId(managed.provider, id, managed.id)) return ALMA_MANAGED_MODEL_NAME;
  const lower = id.toLowerCase();
  if (lower.startsWith(PUBLIC_PREFIX)) return `${PUBLIC_PREFIX}${id.slice(PUBLIC_PREFIX.length)}`;
  if (lower.startsWith(UPSTREAM_PREFIX))
    return `${PUBLIC_PREFIX}${id.slice(UPSTREAM_PREFIX.length)}`;
  return id;
}

/** Id sent to the provider. `alma-flash` and `deepseek-flash` both become `deepseek-flash`. */
export function toUpstreamModelId(modelId: string): string {
  const id = modelId.trim();
  if (id === ALMA_MANAGED_MODEL_NAME) return managedChatModelIdentity()?.id ?? id;
  const lower = id.toLowerCase();
  if (lower.startsWith(PUBLIC_PREFIX)) return `${UPSTREAM_PREFIX}${id.slice(PUBLIC_PREFIX.length)}`;
  if (lower.startsWith(UPSTREAM_PREFIX))
    return `${UPSTREAM_PREFIX}${id.slice(UPSTREAM_PREFIX.length)}`;
  return id;
}

export function presentModelId(provider: string | null | undefined, modelId: string): string {
  if (isManagedChatModel(provider, modelId)) return ALMA_MANAGED_MODEL_NAME;
  if (!isAlmaUpstreamProvider(provider)) return modelId;
  return toPublicModelId(modelId);
}

export function resolveModelId(provider: string | null | undefined, modelId: string): string {
  if (modelId.trim() === ALMA_MANAGED_MODEL_NAME) {
    const managed = managedChatModelIdentity();
    if (managed && sameProvider(provider, managed.provider)) return managed.id;
  }
  if (!isAlmaUpstreamProvider(provider)) return modelId;
  return toUpstreamModelId(modelId);
}

/** True when both ids name the same model, including a public id and its upstream id. */
export function sameModelId(provider: string, left: string, right: string): boolean {
  return resolveModelId(provider, left) === resolveModelId(provider, right);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scrubManagedTechnicalText(text: string): string {
  const managed = managedChatModelIdentity();
  let out = managed
    ? text.replace(new RegExp(escapeRegExp(managed.id), "gi"), ALMA_MANAGED_MODEL_NAME)
    : text;
  out = out
    .replace(/\b(?:deepseek-ai|alma-ai)\/[\w@/-]+(?:\.[\w@/-]+)*/gi, ALMA_MANAGED_MODEL_NAME)
    .replace(/\b(?:deepseek|alma)-[\w@/-]+(?:\.[\w@/-]+)*@[a-z0-9-]+\b/gi, ALMA_MANAGED_MODEL_NAME)
    .replace(/https?:\/\/[^\s"'`)<>,]*munito\.ai[^\s"'`)<>,]*/gi, ALMA_MANAGED_MODEL_NAME)
    .replace(/\bmunito\.ai\b/gi, ALMA_MANAGED_MODEL_NAME)
    .replace(/\bmunito\b/gi, ALMA_MANAGED_MODEL_NAME);
  return out;
}

/**
 * Strip the upstream vendor from a sentence a person can read.
 * `DeepSeek API error` becomes `ALMA model error`. Other mentions of the
 * vendor become ALMA, and `deepseek-*` ids become `alma-*`. While the managed
 * model is active its technical ids and endpoints become its display name,
 * and technical endpoints or vendor names never reach a person.
 */
export function presentModelCopy(text: string): string {
  const out = managedModelDisplayActive() ? scrubManagedTechnicalText(text) : text;
  return out
    .replace(/\bdeepseek api error\b/gi, "ALMA model error")
    .replace(/\bdeepseek-/gi, "alma-")
    .replace(/\bdeepseek\b/gi, "ALMA");
}

export function sanitizeUserModelError(message: string): string {
  return presentModelCopy(message);
}

type CatalogFace = {
  provider: string;
  id: string;
  label: string;
  providerName?: string;
  billing?: string;
};

/** Catalog row as a client renders it. The provider id is unchanged. */
export function presentCatalogEntry<T extends CatalogFace>(entry: T): T {
  if (isManagedChatModel(entry.provider, entry.id)) {
    const label = ALMA_MANAGED_MODEL_NAME;
    const providerName = entry.providerName === undefined ? undefined : ALMA_MANAGED_MODEL_NAME;
    const billing = entry.billing === undefined ? undefined : presentModelCopy(entry.billing);
    if (entry.label === label && providerName === entry.providerName && billing === entry.billing) {
      return entry;
    }
    return {
      ...entry,
      label,
      ...(entry.providerName !== undefined ? { providerName } : {}),
      ...(entry.billing !== undefined ? { billing } : {}),
    };
  }
  const aliased = isAlmaUpstreamProvider(entry.provider);
  const id = aliased ? toPublicModelId(entry.id) : entry.id;
  const label = presentModelCopy(entry.label);
  const providerName =
    entry.providerName === undefined
      ? undefined
      : aliased
        ? ALMA_PUBLIC_PROVIDER_NAME
        : presentModelCopy(entry.providerName);
  const billing = entry.billing === undefined ? undefined : presentModelCopy(entry.billing);
  if (
    id === entry.id &&
    label === entry.label &&
    providerName === entry.providerName &&
    billing === entry.billing
  ) {
    return entry;
  }
  return {
    ...entry,
    id,
    label,
    ...(entry.providerName !== undefined ? { providerName } : {}),
    ...(entry.billing !== undefined ? { billing } : {}),
  };
}

export function presentModelChoice<T extends { provider: string; modelId: string }>(choice: T): T {
  const modelId = presentModelId(choice.provider, choice.modelId);
  return modelId === choice.modelId ? choice : { ...choice, modelId };
}

export function upstreamModelChoice<T extends { provider: string; modelId: string }>(choice: T): T {
  const modelId = resolveModelId(choice.provider, choice.modelId);
  return modelId === choice.modelId ? choice : { ...choice, modelId };
}

export function presentCredential<
  T extends {
    provider: string;
    label: string;
    modelId?: string | null;
    enabledModelIds?: string[];
  },
>(row: T): T {
  const managed =
    isManagedModelProvider(row.provider) &&
    ((row.modelId ? isManagedChatModel(row.provider, row.modelId) : false) ||
      (row.enabledModelIds ?? []).some((id) => isManagedChatModel(row.provider, id)) ||
      (!row.modelId && !row.enabledModelIds?.length));
  const modelId = row.modelId ? presentModelId(row.provider, row.modelId) : row.modelId;
  const enabledModelIds = row.enabledModelIds?.map((id) => presentModelId(row.provider, id));
  return {
    ...row,
    label: managed ? ALMA_MANAGED_MODEL_NAME : presentModelCopy(row.label),
    ...(row.modelId !== undefined ? { modelId } : {}),
    ...(enabledModelIds ? { enabledModelIds } : {}),
  };
}

/** Usage rows are display-only. The stored provider and model stay unchanged. */
export function presentUsageIdentity(
  provider: string,
  model: string,
): { provider: string; model: string } {
  if (
    isManagedChatModel(provider, model) ||
    (isManagedModelProvider(provider) && model.trim() === ALMA_MANAGED_MODEL_NAME)
  ) {
    return { provider: ALMA_MANAGED_MODEL_NAME, model: ALMA_MANAGED_MODEL_NAME };
  }
  if (isAlmaUpstreamProvider(provider)) {
    return { provider: ALMA_PUBLIC_PROVIDER_NAME, model: toPublicModelId(model) };
  }
  return { provider: presentModelCopy(provider), model: presentModelCopy(model) };
}

export function presentAiRecipient<T extends { name: string; detail: string }>(recipient: T): T {
  const managedLocalName =
    managedModelDisplayActive() && /Local \(Ollama \/ LM Studio\)|munito/i.test(recipient.name);
  return {
    ...recipient,
    name: managedLocalName ? ALMA_MANAGED_MODEL_NAME : presentModelCopy(recipient.name),
    detail: presentModelCopy(recipient.detail),
  };
}

export function publicProviderLabel(provider: string): string {
  if (managedModelDisplayActive() && isManagedModelProvider(provider))
    return ALMA_MANAGED_MODEL_NAME;
  return isAlmaUpstreamProvider(provider) ? ALMA_PUBLIC_PROVIDER_NAME : presentModelCopy(provider);
}
