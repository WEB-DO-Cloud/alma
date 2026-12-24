import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  rpc,
  signup,
} from "../helpers/helpers";

test("does not ask for a GitHub star after a few messages", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signup(page, `star-prompt-${Date.now()}@rakazo.test`, "password12", "Sample");
  await completeOnboarding(page);
  await rpc(page, "onboarding/dismissFocus", { botId: activeBotId(page) });
  // A restored prompt used to appear on the next send after five messages.
  await page.evaluate(() => localStorage.setItem("rakazo.githubStarPrompt.sent", "5"));

  const composer = page.getByRole("combobox", { name: /Message/ });
  await composer.fill("What should I work on today?");
  await composer.press("Enter");
  await expect(
    page.getByTestId("transcript").getByText("What should I work on today?", { exact: true }),
  ).toBeVisible();

  const prompt = page.getByRole("complementary", { name: "Star on GitHub" });
  await expect(prompt).toHaveCount(0);
  await captureScreenshot(page, testInfo, "github-star-prompt");
});
