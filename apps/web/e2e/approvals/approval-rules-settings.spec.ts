import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

test("Approvals settings stay hidden on standard clients", async ({ page }, testInfo) => {
  await signup(page, `approval-rules-${Date.now()}@rakazo.test`, "password12", "Permissions");
  await completeOnboarding(page);
  const settings = await openUserSettings(page, "confirmations");
  await expect(settings).toHaveAttribute("data-settings-section", "general");
  await expect(settings.getByTestId("settings-nav-confirmations")).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "Add rule", exact: true })).toHaveCount(0);
  await captureScreenshot(page, testInfo, "approval-rules-hidden");
});

test("shows the scope of an approval that saves multiple rules", async ({ page }, testInfo) => {
  await page.goto("/e2e/fixtures/gallery.html?embed&scenario=approvals&theme=light");
  await expect(page.getByTestId("ask-detail").filter({ hasText: "Notes Personal" })).toBeVisible();
  const always = page.getByRole("button", { name: "Always allow these tools" });
  await always.scrollIntoViewIfNeeded();
  await expect(always).toBeEnabled();
  await captureScreenshot(page, testInfo, "scoped-batch-approval");
});
