import { expect, test } from "@playwright/test";
import { captureScreenshot } from "./helpers/helpers";

test("the sign-in logo follows the theme", async ({ page }, testInfo) => {
  await page.goto("/sign-in");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  await expect(page.getByRole("heading", { name: "Sign in to ALMA", exact: true })).toBeVisible();
  await expect(page.locator('img[src="/alma-wordmark-metal.png"]')).toBeVisible();
  await captureScreenshot(page, testInfo, "sign-in-light");

  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await expect(page.locator('img[src="/alma-wordmark-metal.png"]')).toBeVisible();
  await captureScreenshot(page, testInfo, "sign-in-dark");
});
