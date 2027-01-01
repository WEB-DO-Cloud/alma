import { expect, test } from "@playwright/test";
import { completeOnboarding, openUserSettings, signup } from "../helpers/helpers";

test("Approvals stay hidden, including the spending limit that lived there", async ({ page }) => {
  await signup(page, `approvals-hidden-${Date.now()}@rakazo.test`, "password12", "Spender");
  await completeOnboarding(page);
  const settings = await openUserSettings(page, "confirmations");
  await expect(settings).toHaveAttribute("data-settings-section", "general");
  await expect(settings.getByTestId("settings-nav-confirmations")).toHaveCount(0);
  await expect(settings.getByTestId("approval-mode")).toHaveCount(0);
  await expect(settings.getByTestId("spending-limit")).toHaveCount(0);
});
