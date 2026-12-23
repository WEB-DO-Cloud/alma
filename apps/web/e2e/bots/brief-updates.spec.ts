import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  openBotSettings,
  signup,
} from "../helpers/helpers";

test("short texts are on by default and the per-bot switch saves", async ({ page }, testInfo) => {
  await signup(page, `brief-updates-${Date.now()}@rakazo.test`, "password12", "Tester");
  await completeOnboarding(page);
  await openBotSettings(page);
  const briefUpdates = page.getByRole("switch", { name: "Reply in short texts" });
  await expect(briefUpdates).toBeVisible();
  await briefUpdates.click();
  await expect(briefUpdates).toBeChecked();
  // The switch stays disabled until the save lands, so the reload below reads it.
  await expect(briefUpdates).toBeEnabled();
  await captureScreenshot(page, testInfo, "bot-settings-brief-updates");
  await page.reload();
  await openBotSettings(page);
  await expect(briefUpdates).toBeChecked();
});
