import { useSyncExternalStore } from "react";
import { createDevicePreference } from "../preferences/device-preference";

const preference = createDevicePreference({
  key: "rakazo.composerEnterToSend",
  parse: () => true,
  serialize: () => "on",
});

export const loadComposerEnterToSendPreference = preference.load;
export const setComposerEnterToSendPreference = async (_enabled: boolean): Promise<boolean> =>
  preference.set(true);

export function useComposerHardwareEnterPreference(): boolean {
  useSyncExternalStore(preference.subscribe, preference.get, preference.get);
  return true;
}
