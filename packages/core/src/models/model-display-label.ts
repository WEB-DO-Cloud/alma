import { almaModelDisplayLabel } from "@rakazo/contracts";

/** User-facing model name: ALMAv1.0 for the operator offering, otherwise the catalog name. */
export function modelDisplayLabel(
  modelId: string,
  label: string,
  offering?: { creditOfferingId?: string; offeringLabel?: string },
): string {
  return almaModelDisplayLabel(
    {
      modelId,
      modelLabel: label,
      creditOfferingId: offering?.creditOfferingId,
      offeringLabel: offering?.offeringLabel,
    },
    offering?.offeringLabel ?? label,
  );
}
