import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { UI_LOCALES } from "../i18n/ui-locale";

const mobileRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const nativeRoot = resolve(mobileRoot, "modules/rakazo-notifications/android/src/main");

function source(path: string) {
  return readFileSync(resolve(nativeRoot, path), "utf8");
}

describe("Android call notifications", () => {
  it("does not declare a microphone or remote-messaging foreground service", () => {
    const manifest = source("AndroidManifest.xml");
    expect(manifest).not.toContain("android.permission.FOREGROUND_SERVICE_MICROPHONE");
    expect(manifest).not.toContain("android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING");
    expect(manifest).not.toContain("android.permission.FOREGROUND_SERVICE");
    expect(manifest).not.toContain("RakazoCallService");
    expect(manifest).not.toContain("foregroundServiceType");
    const poller = source("java/com/rakazo/notifications/RakazoNotificationService.kt");
    expect(poller).not.toContain("startForeground");
    expect(poller).not.toContain("FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING");
    expect(poller).toContain("manager.notify(LIVE_NOTIFICATION_ID, liveBuilder.build())");
    const module = source("java/com/rakazo/notifications/RakazoNotificationsModule.kt");
    expect(module).not.toContain('AsyncFunction("startCall")');
    expect(module).not.toContain("RakazoCallService");
  });

  it("uses the saved app locale for the incoming-call notification and call screen", () => {
    const calls = source("java/com/rakazo/notifications/IncomingCalls.kt");
    expect(calls).toContain(
      "val copy = localizedContext(context, NotificationStorage(context).locale)",
    );
    for (const key of ["rakazo_call_title", "rakazo_call_decline", "rakazo_call_answer"]) {
      expect(calls).not.toMatch(new RegExp(`context\\.getString\\(R\\.string\\.${key}`));
    }
    expect(calls).toContain(
      "super.attachBaseContext(localizedContext(base, NotificationStorage(base).locale))",
    );
  });

  it("provides call strings in every shipped mobile locale", () => {
    const directories = {
      en: "values",
      "zh-CN": "values-zh-rCN",
      "zh-TW": "values-zh-rTW",
      ru: "values-ru",
      de: "values-de",
      nl: "values-nl",
      ja: "values-ja",
      es: "values-es",
      pl: "values-pl",
      fr: "values-fr",
      ar: "values-ar",
      he: "values-iw",
      hi: "values-hi",
      id: "values-in",
      it: "values-it",
      ko: "values-ko",
      "pt-BR": "values-pt-rBR",
      th: "values-th",
      tr: "values-tr",
      uk: "values-uk",
      vi: "values-vi",
    } as const satisfies Record<(typeof UI_LOCALES)[number], string>;
    const keys = ["rakazo_call_title", "rakazo_call_answer", "rakazo_call_decline"];
    for (const locale of UI_LOCALES) {
      const xml = source(`res/${directories[locale]}/call_strings.xml`);
      for (const key of keys) expect(xml).toContain(`name="${key}"`);
    }
  });
});
