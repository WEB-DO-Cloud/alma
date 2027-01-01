import { expect, it } from "vitest";
import {
  BLOCKED_PERMISSIONS,
  stripBlockedForegroundServices,
} from "./with-android-blocked-fgs-permissions.js";

it("removes microphone and remote-messaging foreground service declarations", () => {
  const manifest = {
    $: {},
    "uses-permission": [
      { $: { "android:name": "android.permission.RECORD_AUDIO" } },
      { $: { "android:name": "android.permission.FOREGROUND_SERVICE_MICROPHONE" } },
      { $: { "android:name": "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING" } },
    ],
    application: [
      {
        service: [
          {
            $: {
              "android:name": ".RakazoCallService",
              "android:foregroundServiceType": "microphone",
            },
          },
          {
            $: {
              "android:name": ".RakazoNotificationService",
              "android:foregroundServiceType": "remoteMessaging|dataSync",
            },
          },
        ],
      },
    ],
  };

  const next = stripBlockedForegroundServices(manifest);
  const names = next["uses-permission"].map((entry) => entry.$["android:name"]);
  expect(names).toContain("android.permission.RECORD_AUDIO");
  for (const permission of BLOCKED_PERMISSIONS) {
    expect(next["uses-permission"]).toContainEqual({
      $: { "android:name": permission, "tools:node": "remove" },
    });
    expect(
      next["uses-permission"].filter(
        (entry) => entry.$["android:name"] === permission && !entry.$["tools:node"],
      ),
    ).toHaveLength(0);
  }
  expect(next.application[0].service[0].$["android:foregroundServiceType"]).toBeUndefined();
  expect(next.application[0].service[1].$["android:foregroundServiceType"]).toBe("dataSync");
});
