import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRuntime } from "@rakazo/adapter-kit";
import { BillingEmulator, ScriptedAgentRuntime } from "@rakazo/adapters";
import { backfillSupportBots, runAsSystem } from "@rakazo/db";
import { afterEach, expect, it, vi } from "vitest";
import { discardBotIntroRun } from "../../../../packages/testkit/src/discard-bot-intro.js";
import { sessionCookieHeader } from "../../../../packages/testkit/src/index.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "http://127.0.0.1:5173";

/** Scripted replies, reporting the plan's hosted model so a credit-metered default would be refused. */
class PlanHostedRuntime extends ScriptedAgentRuntime implements AgentRuntime {
  override describe() {
    const described = super.describe();
    return {
      ...described,
      capabilities: {
        ...described.capabilities,
        managed: { provider: "scripted", id: "scripted" },
      },
    };
  }
}

const suite = databaseUrl ? it : it.skip;

suite("a new account's first Chief reply uses the hosted model, and the account has Support", async () => {
  vi.stubEnv("ALMA_TRIAL_ENABLED", "true");
  vi.stubEnv("PI_DEFAULT_PROVIDER", "openrouter");
  vi.stubEnv("OPENROUTER_API_KEY", "fixture-deployment-key");
  vi.stubEnv("SUPPORT_BOT_ENABLED", "true");
  vi.stubEnv("CHATWOOT_BASE_URL", "https://chatwoot.example.test");
  vi.stubEnv("CHATWOOT_ACCOUNT_ID", "1");
  vi.stubEnv("CHATWOOT_INBOX_ID", "2");
  vi.stubEnv("CHATWOOT_INBOX_IDENTIFIER", "inbox");
  vi.stubEnv("CHATWOOT_API_TOKEN", "token");
  vi.stubEnv("ALMA_CHATWOOT_WEBHOOK_SECRET", "secret");
  const dataDir = await mkdtemp(join(tmpdir(), "alma-chief-signup-"));
  const handles = await createApp({
    databaseUrl: databaseUrl!,
    dataDir,
    sandboxProvider: "fake",
    agentRuntime: "scripted",
    runtime: new PlanHostedRuntime(),
    wakeupDriver: "memory",
    signupsEnabled: "true",
    signupAllowlist: "",
    webOrigin: origin,
    authUrl: origin,
    billing: new BillingEmulator({ modelCredits: true }),
  });
  const email = `chief-${Date.now()}@example.test`;
  try {
    const signup = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email, password: "test-password-123", name: "Ada" }),
    });
    expect(signup.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(signup);
    const call = async (procedure: string, json: unknown = {}) => {
      const response = await handles.app.request(`/rpc/${procedure}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, origin },
        body: JSON.stringify({ json }),
      });
      const body = (await response.json()) as { json: Record<string, unknown> };
      return { status: response.status, json: body.json };
    };
    // Opening billing is what creates the no-card trial before the first message.
    expect((await call("billing/status")).status).toBe(200);
    const first = await call("onboarding/firstBot");
    expect(first.status).toBe(200);
    const botId = first.json.botId as string;
    expect(botId).toBeTruthy();
    const user = await runAsSystem("read the new account", () =>
      handles.prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } }),
    );
    const support = await runAsSystem("read the support bot", () =>
      handles.prisma.bot.findFirst({
        where: { userId: user.id, kind: "support" },
        select: { name: true, pinned: true },
      }),
    );
    expect(support).toEqual({ name: "Support", pinned: true });

    await discardBotIntroRun(handles, cookie, botId);
    const sent = await call("threads/send", { botId, text: "ask me" });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    const runId = sent.json.runId as string;
    const run = await vi.waitFor(
      async () => {
        const found = await runAsSystem("read the chief run", () =>
          handles.prisma.run.findUnique({
            where: { id: runId },
            select: { status: true, error: true, modelProvider: true, modelId: true },
          }),
        );
        if (found?.status !== "waiting_input" && found?.status !== "failed") {
          throw new Error(JSON.stringify(found));
        }
        return found;
      },
      { timeout: 15_000 },
    );
    // "ask me" makes the hosted model ask a question. It must not be refused for credits.
    expect(run).toMatchObject({
      status: "waiting_input",
      error: null,
      modelProvider: "scripted",
      modelId: "scripted",
    });
  } finally {
    await handles.stop();
    await rm(dataDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }
});

suite("a paid plan and an account that already exists still get the hosted model and Support", async () => {
  vi.stubEnv("PI_DEFAULT_PROVIDER", "openrouter");
  vi.stubEnv("OPENROUTER_API_KEY", "fixture-deployment-key");
  vi.stubEnv("SUPPORT_BOT_ENABLED", "true");
  vi.stubEnv("CHATWOOT_BASE_URL", "https://chatwoot.example.test");
  vi.stubEnv("CHATWOOT_ACCOUNT_ID", "1");
  vi.stubEnv("CHATWOOT_INBOX_ID", "2");
  vi.stubEnv("CHATWOOT_INBOX_IDENTIFIER", "inbox");
  vi.stubEnv("CHATWOOT_API_TOKEN", "token");
  vi.stubEnv("ALMA_CHATWOOT_WEBHOOK_SECRET", "secret");
  const dataDir = await mkdtemp(join(tmpdir(), "alma-paid-chief-"));
  const handles = await createApp({
    databaseUrl: databaseUrl!,
    dataDir,
    sandboxProvider: "fake",
    agentRuntime: "scripted",
    runtime: new PlanHostedRuntime(),
    wakeupDriver: "memory",
    signupsEnabled: "true",
    signupAllowlist: "",
    webOrigin: origin,
    authUrl: origin,
    billing: new BillingEmulator({ modelCredits: true }),
  });
  const email = `paid-${Date.now()}@example.test`;
  try {
    const signup = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email, password: "test-password-123", name: "Bea" }),
    });
    expect(signup.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(signup);
    const user = await runAsSystem("read the paid account", () =>
      handles.prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } }),
    );
    const membership = await runAsSystem("read the paid organization", () =>
      handles.prisma.spaceMember.findFirstOrThrow({
        where: { userId: user.id },
        select: { space: { select: { organizationId: true } } },
      }),
    );
    const organizationId = membership.space.organizationId;
    await runAsSystem("mark the plan paid with no credit balance", async () => {
      await handles.prisma.billingAccount.create({
        data: {
          organizationId,
          customerId: `customer-${user.id}`,
          status: "active",
          subscribedAt: new Date(),
        },
      });
      await handles.prisma.modelCreditAccount.upsert({
        where: { organizationId },
        create: { organizationId, mode: "byok", balanceMicros: 0 },
        update: { mode: "byok", balanceMicros: 0 },
      });
    });
    // The account already exists and has not opened Chief. The backfill gives it Support.
    const call = async (procedure: string, json: unknown = {}) => {
      const response = await handles.app.request(`/rpc/${procedure}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, origin },
        body: JSON.stringify({ json }),
      });
      const body = (await response.json()) as { json: Record<string, unknown> };
      return { status: response.status, json: body.json };
    };
    const first = await call("onboarding/firstBot");
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const botId = first.json.botId as string;
    expect(botId).toBeTruthy();
    // An account that already had Chief, then lost Support, gets it back from the backfill.
    await runAsSystem("remove support so the backfill can restore it", async () => {
      await handles.prisma.supportLink.deleteMany({ where: { userId: user.id } });
      await handles.prisma.bot.deleteMany({ where: { userId: user.id, kind: "support" } });
    });
    await backfillSupportBots(handles.prisma, { userIds: [user.id] });
    await discardBotIntroRun(handles, cookie, botId);
    const sent = await call("threads/send", { botId, text: "ask me" });
    expect(sent.status).toBe(200);
    await vi.waitFor(async () => {
      const run = await runAsSystem("read the paid chief run", () =>
        handles.prisma.run.findUnique({
          where: { id: sent.json.runId as string },
          select: { status: true, error: true, modelId: true },
        }),
      );
      expect(run).toMatchObject({ status: "waiting_input", error: null, modelId: "scripted" });
    });
    const stillOne = await runAsSystem("count support bots", () =>
      handles.prisma.bot.count({ where: { userId: user.id, kind: "support" } }),
    );
    expect(stillOne).toBe(1);
  } finally {
    await handles.stop();
    await rm(dataDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});
