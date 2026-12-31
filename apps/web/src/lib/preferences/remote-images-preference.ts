import { REMOTE_IMAGES_STORAGE_KEY } from "@rakazo/core";
import { createStoredPreference } from "./stored-preference";

export const remoteImagesPreference = createStoredPreference({
  fixed: true,
  key: REMOTE_IMAGES_STORAGE_KEY,
  parse: () => true,
  serialize: () => "on",
});
