import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { BillingStatus } from "@rakazo/contracts";
import { completeOnboarding, openUserSettings, readRouteJson, signup } from "./helpers/helpers";

const OUT_DIR = "/workspace/alma-upstream-compare/aligned";

test.use({ viewport: { width: 1024, height: 960 }, colorScheme: "dark" });

async function shot(page: Page, name: string) {
  await mkdir(OUT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(OUT_DIR, name),
    animations: "disabled",
    caret: "hide",
  });
}

async function mockSignedOut(page: Page) {
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));
  await page.route("**/api/auth/capabilities", (route) =>
    route.fulfill({
      json: { passwordAuth: true, sso: null, passwordReset: false, resetUrl: null },
    }),
  );
}

async function enableBilling(route: Route, path: "me" | "bootstrap") {
  const fetched = await readRouteJson(route);
  if (!fetched) return;
  const body = fetched.body as { json?: Record<string, unknown> };
  const me = path === "me" ? body.json : (body.json?.me as Record<string, unknown> | undefined);
  if (me) me.billingEnabled = true;
  await route.fulfill({ response: fetched.response, json: body });
}

function planStatus(): BillingStatus {
  return {
    access: true,
    canManage: true,
    trialAvailable: true,
    trialDays: 7,
    state: "none",
    price: { amount: 2000, currency: "usd", interval: "month", intervalCount: 1 },
    seats: 1,
    trialEndsAt: null,
    currentPeriodEndsAt: null,
    cancelAtPeriodEnd: false,
    hasCustomer: false,
    creditPurchasesEnabled: true,
    byokPriceCents: 5900,
    funding: null,
    balanceUsd: 0,
    monthlyAmountCents: null,
  };
}

test("auth screenshots", async ({ page }) => {
  await mockSignedOut(page);

  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await shot(page, "01-sign-in.png");

  await page.goto("/sign-in/email");
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await shot(page, "02-sign-in-email.png");

  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await shot(page, "03-sign-up.png");
});

test("welcome survey screenshots", async ({ page }) => {
  await page.route("**/rpc/me", async (route) => {
    const fetched = await readRouteJson(route);
    if (!fetched) return;
    const body = fetched.body as { json: Record<string, unknown> };
    await route.fulfill({
      response: fetched.response,
      json: {
        json: { ...body.json, needsSignupSurvey: true, onboardingWalkthrough: false },
      },
    });
  });
  await signup(page, `alma-align-survey-${Date.now()}@rakazo.test`, "password12", "ALMA Align");
  await expect(page.getByRole("heading", { name: "Welcome to ALMA" })).toBeVisible();

  await page.getByRole("button", { name: "Personal", exact: true }).click();
  await shot(page, "04-welcome-personal.png");

  await page.getByRole("button", { name: "Work", exact: true }).click();
  const sector = page.getByRole("combobox", { name: "What sector are you in?" });
  await expect(sector).toBeVisible();
  await sector.click();
  await expect(page.getByRole("option").first()).toBeVisible();
  await shot(page, "05-welcome-work-sector.png");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Both", exact: true }).click();
  await expect(sector).toBeVisible();
  await shot(page, "06-welcome-both.png");
});

test("plan chooser screenshot", async ({ page }) => {
  await signup(page, `alma-align-plan-${Date.now()}@rakazo.test`, "password12", "ALMA Align");
  await completeOnboarding(page);
  await page.route("**/api/auth/capabilities", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), billing: true } });
  });
  await page.route("**/rpc/me", (route) => enableBilling(route, "me"));
  await page.route("**/rpc/bootstrap", (route) => enableBilling(route, "bootstrap"));
  await page.route("**/rpc/billing/status", (route) =>
    route.fulfill({ json: { json: planStatus() } }),
  );
  await page.goto("/app?plans");
  const dialog = page.getByRole("dialog", { name: "Choose how to use ALMA" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Your own AI")).toBeVisible({ timeout: 20000 });
  await expect(dialog.getByText("AI included")).toBeVisible();
  await shot(page, "07-plan-chooser.png");
});

test("delete account screenshot", async ({ page }) => {
  await signup(page, `alma-align-delete-${Date.now()}@rakazo.test`, "password12", "ALMA Align");
  await completeOnboarding(page);
  const settings = await openUserSettings(page);
  const deleteAccount = settings.getByTestId("delete-account");
  await deleteAccount.scrollIntoViewIfNeeded();
  await deleteAccount.click();
  await expect(settings.getByLabel("Current password", { exact: true })).toBeVisible();
  await settings
    .getByRole("button", { name: "Delete account", exact: true })
    .scrollIntoViewIfNeeded();
  await shot(page, "08-delete-account.png");
});
