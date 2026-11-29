import { randomUUID } from "node:crypto";
import type { Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { computerProviderDescriptors } from "../../../../packages/adapters/src/providers/computer/fake/fake-computer-settings.test-support";
import {
  captureScreenshot,
  chooseOption,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

async function adminComputers(route: Route) {
  await editAccount(route, (me) => {
    me.sandboxProvider = "docker";
    me.isAdmin = true;
    me.computerSettingsEnabled = true;
  });
}

// A reload can abort the profile request this handler already fetched. Reading that body throws,
// and failing the test for the request the page gave up on hides the one that replaced it.
async function editAccount(route: Route, change: (me: Record<string, unknown>) => void) {
  try {
    const response = await route.fetch();
    const body = (await response.json()) as { json?: Record<string, unknown> };
    const me = (body.json?.me ?? body.json) as Record<string, unknown> | undefined;
    if (me) change(me);
    await route.fulfill({ response, json: body });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/disposed|aborted|already handled|Target closed|Failed to find context/i.test(message)) {
      throw error;
    }
    await route.abort().catch(() => undefined);
  }
}

test("an admin selects a computer provider and sees its fields", async ({ page }, testInfo) => {
  await signup(
    page,
    `computer-settings-${randomUUID()}@rakazo.test`,
    "password12",
    "Computer settings",
  );
  await completeOnboarding(page);
  await page.route("**/rpc/me", adminComputers);
  await page.route("**/rpc/bootstrap", adminComputers);
  await page.route(/\/rpc\/computerProvider\/get(\?|$)/, (route) =>
    route.fulfill({
      json: {
        json: {
          provider: "default",
          defaultProvider: "docker",
          providers: computerProviderDescriptors(),
          values: {},
          savedSecrets: {},
          signedIn: null,
        },
      },
    }),
  );
  await page.route(/\/rpc\/computerProvider\/account\/get(\?|$)/, (route) =>
    route.fulfill({
      json: {
        json: {
          provider: "default",
          defaultProvider: "docker",
          providers: computerProviderDescriptors(true, (id) => id === "test-sign-in"),
          values: {},
          savedSecrets: {},
          signedIn: null,
        },
      },
    }),
  );
  await page.reload();
  const settings = await openUserSettings(page, "computer");
  const form = settings.getByTestId("computer-provider-settings");
  await chooseOption(form.getByLabel("New computers run on"), "Test desktop");
  await form.getByLabel("Desktop ID").fill("ecd-example");
  await form.getByLabel("End user ID").fill("example-user");
  await form.getByLabel("Region").fill("cn-hangzhou");
  await form.getByLabel("Gateway URL").fill("https://gateway.example.com/mcp");
  await expect(form.getByLabel("Access key secret")).toHaveAttribute("type", "password");
  await captureScreenshot(page, testInfo, "computer-provider-settings");
  await chooseOption(form.getByLabel("New computers run on"), "Test cloud");
  await expect(form.getByLabel("API key")).toBeVisible();
  await expect(form.getByLabel("Desktop ID")).toHaveCount(0);

  // An account connects a provider that offers sign-in by signing in, not by pasting keys.
  await settings.getByText("My computers").click();
  const mine = settings.getByTestId("computer-provider-settings").nth(1);
  await chooseOption(mine.getByLabel("New computers run on"), "Test sign-in");
  await expect(mine.getByRole("button", { name: "Sign in to Test sign-in" })).toBeVisible();
  await expect(mine.getByLabel("API key")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "computer-provider-sign-in");
});

for (const enabled of [undefined, false]) {
  test(`Computer settings stay hidden when the flag is ${enabled}`, async ({ page }, testInfo) => {
    await signup(page, `computer-hidden-${randomUUID()}@rakazo.test`, "password12", "Settings");
    await completeOnboarding(page);
    const disabledComputers = async (route: Route) => {
      await editAccount(route, (me) => {
        me.sandboxProvider = "none";
        me.isAdmin = true;
        if (enabled === undefined) delete me.computerSettingsEnabled;
        else me.computerSettingsEnabled = enabled;
      });
    };
    await page.route("**/rpc/me", disabledComputers);
    await page.route("**/rpc/bootstrap", disabledComputers);
    await page.reload();
    const settings = await openUserSettings(page);
    await expect(settings.getByTestId("settings-nav-computer")).toHaveCount(0);
    await captureScreenshot(page, testInfo, "computer-settings-hidden");
  });
}
