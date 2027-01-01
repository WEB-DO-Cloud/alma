import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  rpc,
  signup,
} from "../helpers/helpers";

const DENSITY_KEY = "rakazo.botsSidebarDensity";

test("the sidebar stays compact, ignoring a saved density, and the controls are hidden", async ({
  page,
}, testInfo) => {
  const stamp = Date.now();
  await signup(page, `sidebar-density-${stamp}@rakazo.test`, "password12", "Sidebar Density");
  await completeOnboarding(page);
  await page.goto("/app");
  await page.waitForURL(/\/app\/[^/]+$/);

  const selectedBotId = activeBotId(page);
  const previewBot = await rpc<{ id: string }>(page, "bots/create", {
    name: "Compact Sample",
    description: "",
    instructions: "",
    notifyOnFinish: true,
    computerMode: "team",
  });
  const preview = `compact-density-preview-${stamp}`;
  await rpc(page, "threads/send", { botId: previewBot.id, text: preview });
  await rpc(page, "threads/stop", { botId: previewBot.id });
  await rpc(page, "threads/markUnread", { botId: previewBot.id });
  await page.evaluate((key) => localStorage.setItem(key, "comfortable"), DENSITY_KEY);
  await page.reload();

  const sidebar = page.getByTestId("bots-sidebar");
  const selectedRow = page.locator(`[data-roster-bot-id="${selectedBotId}"]`);
  const previewRow = page.locator(`[data-roster-bot-id="${previewBot.id}"]`);
  await expect(sidebar).toHaveAttribute("data-bots-sidebar-density", "compact");
  await expect(page.locator("html")).toHaveAttribute("data-bots-sidebar-density", "compact");
  await expect(selectedRow).toHaveAttribute("aria-current", "page");
  await expect(previewRow).not.toContainText(preview);
  await expect(previewRow.locator("[data-roster-preview]")).toHaveCount(0);
  await expect(previewRow.locator("[data-roster-bot-name]")).toHaveText("Compact Sample");
  await expect(previewRow).toHaveAttribute("data-roster-unread", "true");
  await expect(previewRow).toHaveAccessibleName(/Compact Sample.*unread/i);
  const compactHeight = await previewRow.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(compactHeight).toBeGreaterThanOrEqual(44);
  await captureScreenshot(page, testInfo, "sidebar-density-compact-unread");

  const settings = await openUserSettings(page);
  await expect(settings.getByTestId("bots-sidebar-density-select")).toHaveCount(0);
  await expect(settings.getByText("Sidebar density")).toHaveCount(0);
  await expect(settings.getByTestId("collections-rail-visibility-select")).toHaveCount(0);
  await expect(settings.getByText("Lists in sidebar")).toHaveCount(0);
  await expect(settings.getByTestId("ui-appearance-select")).toHaveCount(0);
  await expect(settings.getByText("Appearance")).toHaveCount(0);
  await settings.getByRole("button", { name: "Close user settings" }).click();

  await previewRow.focus();
  await expect(previewRow).toBeFocused();
  await previewRow.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/${previewBot.id}$`));
  await expect(previewRow).toHaveAttribute("aria-current", "page");
  await expect(previewRow).toHaveAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");

  const composer = page.locator('textarea[name="chat-message"]');
  try {
    await composer.fill("keep working until I stop you");
    await composer.press("Enter");
    await expect(previewRow.locator('[data-working="true"]')).toBeVisible({ timeout: 30_000 });
    await expect(previewRow).toHaveAccessibleName(/Compact Sample.*Working…/i, {
      timeout: 30_000,
    });
    await expect(previewRow.locator('[data-roster-status="running"]')).toHaveCount(0);
    await expect(previewRow).not.toContainText("keep working until I stop you");
    await captureScreenshot(page, testInfo, "sidebar-density-compact-working");
  } finally {
    await rpc(page, "threads/stop", { botId: previewBot.id }).catch(() => undefined);
  }

  await composer.fill("fail this run");
  await composer.press("Enter");
  await expect(page.getByTestId("composer-error")).toBeVisible({ timeout: 30_000 });
  await expect(previewRow).toHaveAttribute("data-roster-error", "true");
  await expect(previewRow.locator('[data-roster-status="error"]')).toContainText("Error");
  const errorHeight = await previewRow.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(errorHeight).toBe(compactHeight);
  await captureScreenshot(page, testInfo, "sidebar-density-compact-error");

  await selectedRow.click();
  await expect(page).toHaveURL(new RegExp(`/app/${selectedBotId}$`));
  await expect(previewRow).toHaveAttribute("data-roster-error", "true");
  await expect(previewRow.locator('[data-roster-status="error"]')).toContainText("Error");

  await previewRow.click();
  const composerError = page.getByTestId("composer-error");
  await expect(composerError).toContainText("Scripted run failure");
  await page.getByTestId("composer-error-dismiss").click();
  await expect(composerError).toBeHidden();
  await expect(previewRow).not.toHaveAttribute("data-roster-error", "true");
});
