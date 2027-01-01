import { expect, test } from "@playwright/test";
import { completeOnboarding, openUserSettings, signup } from "../helpers/helpers";

test("Models provider picker stays hidden on ALMA standard clients", async ({ page }) => {
  await signup(page, `provider-labels-${Date.now()}@rakazo.test`, "password12", "Provider labels");
  await completeOnboarding(page);
  await openUserSettings(page);
  await expect(page.getByRole("button", { name: "Add provider", exact: true })).toHaveCount(0);
});
