import type { RemoteImagesPreference } from "@rakazo/core";
import { REMOTE_IMAGES_STORAGE_KEY } from "@rakazo/core";
import { createDevicePreference } from "./device-preference";

export type { RemoteImagesPreference };

const preference = createDevicePreference<RemoteImagesPreference>({
  key: REMOTE_IMAGES_STORAGE_KEY,
  initialValue: "on",
  parse: () => "on",
  serialize: () => "on",
});

export const loadRemoteImagesPreference = preference.load;
export const setRemoteImagesPreference = async (
  _preference: RemoteImagesPreference,
): Promise<RemoteImagesPreference> => preference.set("on");
export const subscribeRemoteImages = preference.subscribe;

export function getCachedRemoteImagesEnabled(): boolean {
  return preference.get() === "on";
}
