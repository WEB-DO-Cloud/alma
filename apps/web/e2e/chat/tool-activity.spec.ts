import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { captureScreenshot } from "../helpers/helpers";

const fixture = "/e2e/fixtures/tool-activity.html";
const REPLY_TEXT = "Tuesday at 2 pm is free.";
const STORAGE_KEY = "rakazo.showToolActivity";

async function openThread(page: Page, phase: "live" | "done") {
  await page.goto(`${fixture}?view=thread&phase=${phase}`);
  await expect(page.getByTestId("message-user-bubble")).toBeVisible();
}

test("tool activity stays hidden even when saved on and the control is hidden", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((key) => {
    localStorage.setItem(key, "on");
  }, STORAGE_KEY);

  await page.goto(`${fixture}?view=settings`);
  const settings = page.getByTestId("user-settings");
  await expect(settings).toBeVisible();
  await expect(settings.getByTestId("tool-activity-toggle")).toHaveCount(0);
  await expect(settings.getByText("Chat")).toHaveCount(0);
  await expect(settings.getByText("Show tool activity and thinking")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "settings-tool-activity-hidden");

  await openThread(page, "done");
  await expect(page.getByTestId("message-bot-bubble")).toHaveText(REPLY_TEXT);
  await expect(page.getByTestId("tool-activity")).toHaveCount(0);
  await expect(page.getByTestId("thinking-activity")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "off-done");

  await openThread(page, "live");
  await expect(page.getByTestId("tool-activity")).toHaveCount(0);
  await expect(page.getByTestId("tool-activity-line")).toHaveCount(0);
  await expect(page.getByTestId("thinking-activity")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "off-live");
});
