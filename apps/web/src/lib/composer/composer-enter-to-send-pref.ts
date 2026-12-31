import { createStoredPreference } from "../preferences/stored-preference";

export const COMPOSER_ENTER_TO_SEND_STORAGE_KEY = "rakazo.composerEnterToSend";

export const composerEnterToSendPreference = createStoredPreference({
  fixed: true,
  key: COMPOSER_ENTER_TO_SEND_STORAGE_KEY,
  parse: () => true,
  serialize: () => "1",
});
