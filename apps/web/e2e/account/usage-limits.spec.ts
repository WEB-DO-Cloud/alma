import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

test("Usage and Credits stay hidden on standard clients", async ({ page }, testInfo) => {
  const stamp = Date.now();
  await signup(page, `usage-hidden-${stamp}@rakazo.test`, "password12", "Usage hidden");
  await completeOnboarding(page);

  await page.getByTestId("user-menu-trigger").click();
  const menu = page.locator('[data-slot="popover-content"]');
  await expect(menu.getByRole("button", { name: /^Usage/ })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: "Send feedback", exact: true })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: "Rate ALMA", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const settings = await openUserSettings(page, "usage");
  await expect(settings).toHaveAttribute("data-settings-section", "general");
  await expect(settings.getByTestId("settings-nav-usage")).toHaveCount(0);
  await expect(settings.getByTestId("usage-settings")).toHaveCount(0);
  await expect(settings.getByTestId("credit-balance")).toHaveCount(0);
  await expect(settings.getByText("Credits", { exact: true })).toHaveCount(0);
  await captureScreenshot(page, testInfo, "usage-hidden");
});
