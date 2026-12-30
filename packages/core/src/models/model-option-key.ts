import { canonicalPiProviderId } from "@rakazo/contracts";

type CatalogModelRef = {
  provider: string;
  id: string;
  label: string;
  placeholder?: boolean;
};

const DEEPSEEK_DISPLAY_MODEL_IDS: Record<string, string> = {
  deepseekv41flash: "deepseek-flash",
  deepseekv4pro: "deepseek-v4-pro",
};

function modelToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** API id for a known DeepSeek display label, when it differs from `modelId`. */
function canonicalApiModelId(provider: string, modelId: string): string | undefined {
  if (provider !== "deepseek") return undefined;
  const canonical = DEEPSEEK_DISPLAY_MODEL_IDS[modelToken(modelId)];
  if (!canonical || canonical === modelId) return undefined;
  return canonical;
}

/**
 * A model's picker key; with `credentialId`, the model on that one connection. The connection
 * rides with the provider, which never holds "@", so any model id stays whole.
 */
export function modelOptionKey(
  provider: string,
  modelId: string,
  credentialId?: string | null,
): string {
  const connection = credentialId ? `@${credentialId}` : "";
  return `${canonicalPiProviderId(provider)}${connection}::${modelId}`;
}

export function parseModelOptionKey(
  key: string,
): { provider: string; modelId: string; credentialId?: string } | null {
  const separator = key.indexOf("::");
  if (separator <= 0) return null;
  const [provider = "", credentialId] = key.slice(0, separator).split("@");
  return {
    provider: canonicalPiProviderId(provider),
    modelId: key.slice(separator + 2),
    ...(credentialId ? { credentialId } : {}),
  };
}

/**
 * Model id safe to submit. Catalog ids pass through. A display label such as
 * "DeepSeek-V4.1-Flash" resolves to the API id the catalog actually calls.
 * An id the catalog does not know stays unchanged so a custom model still works.
 */
export function resolveSelectableModelId(
  catalog: readonly CatalogModelRef[],
  provider: string,
  modelId: string,
): string {
  const trimmed = modelId.trim();
  if (!trimmed) return "";
  const canonical = canonicalApiModelId(provider, trimmed);
  if (canonical) return canonical;
  const entries = catalog.filter(
    (entry) =>
      canonicalPiProviderId(entry.provider) === canonicalPiProviderId(provider) &&
      !entry.placeholder,
  );
  if (entries.some((entry) => entry.id === trimmed)) return trimmed;
  const token = modelToken(trimmed);
  const byId = entries.filter((entry) => modelToken(entry.id) === token);
  if (byId.length === 1 && byId[0]) return byId[0].id;
  const byLabel = entries.filter(
    (entry) => modelToken(entry.label) === token && modelToken(entry.id) !== token,
  );
  if (byLabel.length === 1 && byLabel[0]) return byLabel[0].id;
  return trimmed;
}
