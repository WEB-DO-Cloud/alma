import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

test("Models settings stay hidden on standard clients", async ({ page }, testInfo) => {
  await signup(page, `organization-model-${Date.now()}@rakazo.test`, "password12", "Model Preview");
  await completeOnboarding(page);
  const settings = await openUserSettings(page, "models");
  await expect(settings).toHaveAttribute("data-settings-section", "general");
  await expect(settings.getByTestId("model-role-main")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "models-hidden");
});
