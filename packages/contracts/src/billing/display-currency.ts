const DISPLAY_CURRENCIES = ["DOP", "USD"] as const;
type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];

/** Dominican Republic uses DOP; every other trusted country uses USD. */
export function displayCurrencyForCountry(country: string | null | undefined): DisplayCurrency {
  return country?.trim().toUpperCase() === "DO" ? "DOP" : "USD";
}

/**
 * Convert a USD amount with a configured rate. Never relabel a USD figure as DOP.
 * Returns null when DOP is requested without a positive rate.
 */
export function convertUsdAmount(
  usd: number,
  currency: DisplayCurrency,
  usdToDop: number | null | undefined,
): { amount: number; currency: DisplayCurrency } | null {
  if (!Number.isFinite(usd)) return null;
  if (currency === "USD") return { amount: usd, currency: "USD" };
  if (typeof usdToDop !== "number" || !Number.isFinite(usdToDop) || usdToDop <= 0) return null;
  return { amount: usd * usdToDop, currency: "DOP" };
}

/** ISO 3166-1 alpha-2 from a trusted edge header. Unknown values are ignored. */
export function trustedCountryCode(value: string | null | undefined): string | null {
  const country = value?.trim().toUpperCase() ?? "";
  return /^[A-Z]{2}$/.test(country) && country !== "XX" && country !== "T1" ? country : null;
}
