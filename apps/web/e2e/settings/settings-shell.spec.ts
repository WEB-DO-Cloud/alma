import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

test("changing language updates settings overflow without resizing", async ({ page }, testInfo) => {
  const stamp = Date.now();
  await signup(page, `settings-language-${stamp}@rakazo.test`, "password12", "Settings");
  await completeOnboarding(page);
  const settings = await openUserSettings(page);
  // Below the desktop breakpoint, where the section list scrolls sideways.
  await page.setViewportSize({ width: 640, height: 700 });
  const nav = settings.getByTestId("settings-nav");
  const next = settings.getByRole("button", { name: "Nächste Einstellungsbereiche" });
  const overflow = () => nav.evaluate((node) => node.scrollWidth - node.clientWidth);
  const english = await overflow();

  const language = settings.getByTestId("ui-locale-select");
  await language.click();
  await page.getByRole("option", { name: "Deutsch", exact: true }).click();
  await expect(settings.getByRole("heading", { name: "Allgemein", exact: true })).toBeVisible();
  // Longer German labels overflow further, and the scroll control follows without a resize.
  await expect.poll(overflow).toBeGreaterThan(english);
  await expect(next).toBeVisible();
  await expect(next).toBeEnabled();
  await captureScreenshot(page, testInfo, "settings-tabs-language-overflow");

  await language.click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(settings.getByRole("heading", { name: "General", exact: true })).toBeVisible();
  await expect.poll(overflow).toBe(english);
});

test("narrow settings reveals the active section and offers scroll controls", async ({
  page,
}, testInfo) => {
  const stamp = Date.now();
  await signup(page, `settings-narrow-${stamp}@rakazo.test`, "password12", "Settings");
  await completeOnboarding(page);
  const settings = await openUserSettings(page, "organization");
  const nav = settings.getByTestId("settings-nav");
  // The last section, so the nav has nothing further to scroll to.
  const last = settings.getByTestId("settings-nav-organization");
  const previous = settings.getByRole("button", { name: "Previous settings sections" });
  const next = settings.getByRole("button", { name: "Next settings sections" });

  for (const width of [640, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(last).toHaveAttribute("aria-current", "page");
    // Deep links and resizing must reveal the whole selected section.
    await expect
      .poll(async () => {
        const viewport = await nav.boundingBox();
        const active = await last.boundingBox();
        return Boolean(
          viewport &&
            active &&
            active.x >= viewport.x - 1 &&
            active.x + active.width <= viewport.x + viewport.width + 1,
        );
      })
      .toBe(true);
    await expect(previous).toBeEnabled();
    await expect(next).toBeDisabled();
    await captureScreenshot(page, testInfo, `settings-tabs-${width}`);
    const offset = await nav.evaluate((node) => node.scrollLeft);
    await previous.click();
    await expect.poll(() => nav.evaluate((node) => node.scrollLeft)).toBeLessThan(offset);
    await settings.getByTestId("settings-nav-general").click();
    await expect(settings).toHaveAttribute("data-settings-section", "general");
    await expect(next).toBeEnabled();
    await next.click();
    await expect.poll(() => nav.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    const header = settings.getByTestId("settings-header");
    const before = await header.boundingBox();
    await settings.getByTestId("delete-account").scrollIntoViewIfNeeded();
    await expect
      .poll(() => settings.getByTestId("settings-scroll").evaluate((node) => node.scrollTop))
      .toBeGreaterThan(0);
    expect(await header.boundingBox()).toEqual(before);
    expect(await settings.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expect(settings.getByRole("button", { name: "Close user settings" })).toBeVisible();
    await captureScreenshot(page, testInfo, `settings-narrow-scrolled-${width}`);
    await last.click();
    await expect(settings).toHaveAttribute("data-settings-section", "organization");
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(previous).toBeHidden();
  await expect(next).toBeHidden();
  await expect(last).toBeVisible();
  await expect(last).toHaveAttribute("aria-current", "page");
});

test("settings shell is two-pane and hides optional navigation including Usage", async ({
  page,
}, testInfo) => {
  const stamp = Date.now();
  const userName = `Settings shell ${stamp}`;
  await signup(page, `settings-shell-${stamp}@rakazo.test`, "password12", userName);
  await completeOnboarding(page);

  await page.getByTestId("user-menu-trigger").click();
  const menu = page.locator('[data-slot="popover-content"]');
  await expect(menu.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Usage", exact: true })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: "Log out", exact: true })).toBeVisible();
  await captureScreenshot(page, testInfo, "settings-account-menu-lean");
  await page.keyboard.press("Escape");

  const settings = await openUserSettings(page);
  await expect(settings.getByTestId("settings-nav")).toBeVisible();
  await expect(settings.getByTestId("settings-nav-general")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(settings.getByRole("heading", { name: "General", exact: true })).toBeVisible();
  await expect(settings.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  const streamReplies = settings.getByTestId("response-streaming-toggle");
  await expect(streamReplies).toHaveCount(0);
  for (const testId of [
    "composer-enter-to-send-toggle",
    "tool-activity-toggle",
    "remote-images-toggle",
    "open-links-without-prompt-toggle",
  ]) {
    await expect(settings.getByTestId(testId)).toHaveCount(0);
  }
  await expect(settings.getByText("Chat", { exact: true })).toHaveCount(0);
  await captureScreenshot(page, testInfo, "settings-shell-general");
  const scroller = settings.getByTestId("settings-scroll");
  await scroller.evaluate((node) => {
    node.scrollTop = Math.max(0, (node.scrollHeight - node.clientHeight) / 2);
  });
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  // Scrolled content clips at a visible divider with space under the subtitle.
  const headerEdge = await settings.getByTestId("settings-header").evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      border: Number.parseFloat(style.borderBottomWidth),
      borderStyle: style.borderBottomStyle,
      padding: Number.parseFloat(style.paddingBottom),
    };
  });
  expect(headerEdge.border).toBeGreaterThanOrEqual(1);
  expect(headerEdge.borderStyle).toBe("solid");
  expect(headerEdge.padding).toBeGreaterThanOrEqual(16);
  await captureScreenshot(page, testInfo, "settings-shell-scrolled");
  await page.reload();
  await expect(streamReplies).toHaveCount(0);
  const deleteAccount = settings.getByTestId("delete-account");
  await deleteAccount.scrollIntoViewIfNeeded();
  await expect(deleteAccount).toBeVisible();
  await captureScreenshot(page, testInfo, "settings-general-delete-account");
  await deleteAccount.click();
  await expect(settings.getByLabel("Current password", { exact: true })).toBeVisible();
  await captureScreenshot(page, testInfo, "settings-general-delete-confirmation");
  await deleteAccount.click();

  for (const tab of ["models", "memory", "voice", "labs", "confirmations", "usage"])
    await expect(settings.getByTestId(`settings-nav-${tab}`)).toHaveCount(0);
  await expect(settings.getByText("Send feedback")).toHaveCount(0);
  await expect(settings.getByText("Rate ALMA")).toHaveCount(0);
  await expect(settings.getByText("Credits")).toHaveCount(0);
  await page.getByRole("button", { name: "Close user settings" }).click();
  await expect(page.getByTestId("user-settings")).toHaveCount(0);

  await openUserSettings(page, "usage");
  await expect(page.getByTestId("user-settings")).toHaveAttribute(
    "data-settings-section",
    "general",
  );
  await expect(page.getByTestId("usage-settings")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "settings-shell-usage-hidden");
});

test("Memory settings stay hidden on standard clients", async ({ page }, testInfo) => {
  const stamp = Date.now();
  await signup(page, `memory-honcho-${stamp}@rakazo.test`, "password12", "Memory settings");
  await completeOnboarding(page);
  const settings = await openUserSettings(page, "memory");
  await expect(settings).toHaveAttribute("data-settings-section", "general");
  await expect(settings.getByTestId("memory-settings")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "memory-hidden");
});

test("desktop notification sound stays hidden", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "rakazoDesktop", { value: { platform: "darwin" } });
  });
  await signup(
    page,
    `notification-sound-${Date.now()}@rakazo.test`,
    "password12",
    "Settings Tester",
  );
  await completeOnboarding(page);
  const settings = await openUserSettings(page);
  await expect(
    settings.getByRole("switch", { name: "Sound for alerts that need attention" }),
  ).toHaveCount(0);
  await captureScreenshot(page, testInfo, "desktop-notification-sound-hidden");
});
