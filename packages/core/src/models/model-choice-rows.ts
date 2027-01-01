import { compatibleModelLabel, withConnectionName } from "@rakazo/contracts";
import { modelDisplayLabel } from "./model-display-label.js";
import type { ConnectedModelChoice } from "./model-providers.js";

type CatalogModelRef = {
  provider: string;
  id: string;
  label: string;
  providerName?: string;
  images?: boolean;
  creditOfferingId?: string;
  offeringLabel?: string;
};

type CredentialModelRef = {
  preserveModelOrder?: boolean;
  provider: string;
  label: string;
  modelLabels?: Readonly<Record<string, string>>;
};

import { modelOptionKey, resolveSelectableModelId } from "./model-option-key.js";

export function freeFormChoice(
  credential: CredentialModelRef,
  modelId: string,
): ConnectedModelChoice {
  const modelLabel = modelDisplayLabel(
    modelId,
    compatibleModelLabel(credential.modelLabels, modelId),
  );
  return {
    preserveModelOrder: credential.preserveModelOrder,
    key: modelOptionKey(credential.provider, modelId),
    provider: credential.provider,
    modelId,
    label: withConnectionName(modelLabel, credential.label),
    providerLabel: credential.label,
    modelLabel,
  };
}

export function catalogChoices(
  providerModels: readonly CatalogModelRef[],
  preserveModelOrder?: boolean,
): ConnectedModelChoice[] {
  return providerModels.map((entry) => {
    const modelId = resolveSelectableModelId(providerModels, entry.provider, entry.id);
    const modelLabel = modelDisplayLabel(modelId, entry.label, entry);
    return {
      ...(preserveModelOrder ? { preserveModelOrder: true } : {}),
      key: modelOptionKey(entry.provider, modelId),
      provider: entry.provider,
      modelId,
      label: withConnectionName(modelLabel, entry.providerName ?? entry.provider),
      providerLabel: entry.providerName ?? entry.provider,
      modelLabel,
      images: entry.images,
    };
  });
}
