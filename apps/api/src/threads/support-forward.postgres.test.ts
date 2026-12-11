import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../../../../packages/testkit/src/index.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "http://127.0.0.1:5173";
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres("a new account's Support chat reaches Chatwoot", () => {
  let server: Server;
  let baseUrl = "";
  let handles: Awaited<ReturnType<typeof createApp>>;
  let dataDir = "";
  let cookie = "";
  let supportBotId = "";
  const calls: string[] = [];

  function enableChatwoot() {
    vi.stubEnv("SUPPORT_BOT_ENABLED", "true");
    vi.stubEnv("CHATWOOT_BASE_URL", baseUrl);
    vi.stubEnv("CHATWOOT_ACCOUNT_ID", "1");
    vi.stubEnv("CHATWOOT_INBOX_ID", "2");
    vi.stubEnv("CHATWOOT_INBOX_IDENTIFIER", "inbox");
    vi.stubEnv("CHATWOOT_API_TOKEN", "token");
    vi.stubEnv("ALMA_CHATWOOT_WEBHOOK_SECRET", "secret");
  }

  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = req.url ?? "";
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk;
      });
      req.on("end", () => {
        calls.push(`${req.method} ${url}`);
        if (req.method === "POST" && url.includes("/messages")) calls.push(raw);
        res.setHeader("content-type", "application/json");
        if (url.endsWith("/contacts") && req.method === "POST") {
          res.end(JSON.stringify({ id: 9, source_id: "source-1" }));
          return;
        }
        if (req.method === "GET" && url.includes("/conversations/")) {
          res.end(JSON.stringify({ id: 42, status: "open" }));
          return;
        }
        if (url.endsWith("/conversations") && req.method === "POST") {
          res.end(JSON.stringify({ id: 42 }));
          return;
        }
        if (req.method === "POST" && url.includes("/messages")) {
          res.end(JSON.stringify({ id: 7 }));
          return;
        }
        res.statusCode = 404;
        res.end("{}");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    enableChatwoot();
    dataDir = await mkdtemp(join(tmpdir(), "alma-support-forward-"));
    handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      signupAllowlist: "",
      webOrigin: origin,
      authUrl: origin,
    });
    const email = `support-${Date.now()}@example.test`;
    const signup = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email, password: "test-password-123", name: "Ada" }),
    });
    expect(signup.status).toBeLessThan(400);
    cookie = sessionCookieHeader(signup);
    const first = await call("onboarding/firstBot");
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const user = await runAsSystem("read the new account", () =>
      handles.prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } }),
    );
    const support = await runAsSystem("read the support bot", () =>
      handles.prisma.bot.findFirst({
        where: { userId: user.id, kind: "support" },
        select: { id: true },
      }),
    );
    expect(support?.id).toBeTruthy();
    supportBotId = support!.id;
  });

  afterAll(async () => {
    server?.close();
    await handles?.stop();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  async function call(procedure: string, json: unknown = {}) {
    const response = await handles.app.request(`/rpc/${procedure}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin },
      body: JSON.stringify({ json }),
    });
    const body = (await response.json()) as { json: Record<string, unknown> };
    return { status: response.status, json: body.json };
  }

  async function supportRunCount() {
    return runAsSystem("count support runs", () =>
      handles.prisma.run.count({ where: { botId: supportBotId } }),
    );
  }

  it("forwards the first send to Chatwoot and starts no model run", async () => {
    enableChatwoot();
    const sent = await call("threads/send", {
      botId: supportBotId,
      text: "Need a hand",
      clientNonce: "support-send-1",
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(sent.json.runIds).toEqual([]);
    await handles.awaitIdle?.();
    expect(calls.join("\n")).toContain("Need a hand");
    expect(await supportRunCount()).toBe(0);
  });

  it("forwards a follow-up to Chatwoot and starts no model run", async () => {
    enableChatwoot();
    const sent = await call("threads/followUp", {
      botId: supportBotId,
      text: "Still waiting",
      clientNonce: "support-follow-1",
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    await handles.awaitIdle?.();
    expect(calls.join("\n")).toContain("Still waiting");
    expect(await supportRunCount()).toBe(0);
  });
});
