export const DR_TIME_ZONE = "America/Santo_Domingo";
export function formatDop(amount: number): string {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency: "DOP" }).format(amount);
}

export function formatDrDate(isoDate: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return undefined;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function dominicanAddressLine(parts: {
  street?: string;
  sector?: string;
  municipality?: string;
  province?: string;
}): string {
  return [parts.street, parts.sector, parts.municipality, parts.province]
    .filter(Boolean)
    .join(", ");
}
