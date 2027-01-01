import { createStoredPreference } from "./stored-preference";

export type BotsSidebarDensity = "comfortable" | "compact";

const BOTS_SIDEBAR_DENSITY_STORAGE_KEY = "rakazo.botsSidebarDensity";

export function normalizeBotsSidebarDensity(_raw: string | null | undefined): BotsSidebarDensity {
  return "compact";
}

export const botsSidebarDensityPreference = createStoredPreference<BotsSidebarDensity>({
  fixed: true,
  key: BOTS_SIDEBAR_DENSITY_STORAGE_KEY,
  parse: normalizeBotsSidebarDensity,
  serialize: normalizeBotsSidebarDensity,
});
