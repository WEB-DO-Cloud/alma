import { describe, expect, it } from "vitest";
import {
  almaSetupAppProviders,
  isHiddenAlmaMessagingApp,
  visibleAlmaMessagingApps,
  visibleAlmaMessagingProviders,
  visibleAlmaSetupApps,
} from "./alma-messaging-apps.js";

describe("ALMA Messaging settings apps", () => {
  it("hides Linq, Telegram and Feishu and keeps WhatsApp, Slack and Teams", () => {
    expect(isHiddenAlmaMessagingApp("linq")).toBe(true);
    expect(isHiddenAlmaMessagingApp("linq-whatsapp")).toBe(true);
    expect(isHiddenAlmaMessagingApp("telegram")).toBe(true);
    expect(isHiddenAlmaMessagingApp("telegram-work")).toBe(true);
    expect(isHiddenAlmaMessagingApp("lark")).toBe(true);
    expect(isHiddenAlmaMessagingApp("whatsapp")).toBe(false);
    expect(isHiddenAlmaMessagingApp("slack")).toBe(false);
    expect(isHiddenAlmaMessagingApp("teams")).toBe(false);
    expect(isHiddenAlmaMessagingApp("sendblue")).toBe(false);
    expect(
      visibleAlmaMessagingProviders([
        "slack",
        "telegram",
        "lark",
        "linq",
        "linq-whatsapp",
        "whatsapp",
        "teams",
      ]),
    ).toEqual(["slack", "whatsapp", "teams"]);
    expect(
      visibleAlmaMessagingApps([
        { provider: "telegram", id: "1" },
        { provider: "slack", id: "2" },
      ]),
    ).toEqual([{ provider: "slack", id: "2" }]);
  });

  it("drops hidden names from the operator placeholder and omits WhatsApp", () => {
    expect(
      visibleAlmaSetupApps(["Slack", "Microsoft Teams", "Telegram", "Feishu", "Telegram (work)"]),
    ).toEqual(["Slack", "Microsoft Teams"]);
    expect(visibleAlmaSetupApps(["Telegram", "Feishu"])).toEqual([]);
    expect(
      almaSetupAppProviders(["slack", "teams", "telegram", "linq", "whatsapp", "lark"]),
    ).toEqual(["slack", "teams"]);
  });
});
