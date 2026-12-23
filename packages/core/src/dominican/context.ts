import { DR_TIME_ZONE } from "./conventions.js";

type DominicanContextSignals = {
  timeZone?: string | null;
  locale?: string | null;
};

/** Trusted account signals that the user is in the Dominican Republic. Spanish alone is not enough. */
export function dominicanContextApplies(signals: DominicanContextSignals): boolean {
  const zone = signals.timeZone?.trim();
  if (zone === DR_TIME_ZONE) return true;
  const locale = signals.locale?.trim().replaceAll("_", "-").toLowerCase() ?? "";
  return locale === "es-do" || locale.endsWith("-do");
}
