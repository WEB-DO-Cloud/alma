import { createStoredPreference } from "../preferences/stored-preference";

export const TOOL_ACTIVITY_STORAGE_KEY = "rakazo.showToolActivity";

export const toolActivityPreference = createStoredPreference({
  fixed: true,
  key: TOOL_ACTIVITY_STORAGE_KEY,
  parse: () => false,
  serialize: () => "off",
});
