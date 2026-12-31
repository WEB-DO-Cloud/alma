import { createStoredPreference } from "./stored-preference";

type CollectionsRailVisibility = "auto" | "show" | "hide";

const COLLECTIONS_RAIL_STORAGE_KEY = "rakazo.collectionsRail";

function normalizeCollectionsRailVisibility(
  _raw: string | null | undefined,
): CollectionsRailVisibility {
  return "show";
}

export const collectionsRailPreference = createStoredPreference<CollectionsRailVisibility>({
  fixed: true,
  key: COLLECTIONS_RAIL_STORAGE_KEY,
  parse: normalizeCollectionsRailVisibility,
  serialize: normalizeCollectionsRailVisibility,
});
