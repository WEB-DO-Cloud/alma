import { createHmac } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  WhatsAppBusinessInstallations,
  whatsappBusinessChallenge,
} from "./whatsapp-business-installations.js";
import { WhatsAppBusinessMessagingSurface } from "./whatsapp-business-surface.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

function createMemoryStore() {
  const secretsMap = new Map<string, string>();
  let seq = 0;
  const secrets: SecretStore = {
    describe: () => ({
      id: "mem",
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { rotate: false },
    }),
    put: async (value) => {
      const ref = `ref-${++seq}`;
      secretsMap.set(ref, value);
      return { id: ref, ref, ciphertext: ref, keyVersion: "v1" };
    },
    load: async (ref) => {
      const val = secretsMap.get(ref);
      if (!val) throw new Error(`Missing secret ${ref}`);
      return val;
    },
    isRemote: () => false,
    redact: (value: string) => value,
    onChange: () => () => {},
    start: async () => {},
    close: async () => {},
    delete: async (ref: string) => {
      secretsMap.delete(ref);
    },
  };

  type Row = {
    id: string;
    provider: string;
    workspaceId: string;
    workspaceName: string;
    spaceId: string;
    userId: string;
    botId: string;
    ciphertext: string;
    createdAt: Date;
  };
  const rows = new Map<string, Row>();
  const prisma = {
    bot: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; userId: string; spaceId: string } }) =>
          where.userId === "user-1" && where.spaceId === "space-1" && where.id.startsWith("bot-")
            ? { id: where.id, name: where.id === "bot-1" ? "Chief" : "Desk" }
            : where.userId === "user-2" && where.spaceId === "space-2" && where.id === "bot-2"
              ? { id: "bot-2", name: "Other" }
              : null,
      ),
    },
    messagingInstallation: {
      findMany: vi.fn(async ({ where }: { where: { userId: string; spaceId: string } }) =>
        [...rows.values()]
          .filter((row) => row.userId === where.userId && row.spaceId === where.spaceId)
          .map((row) => ({ ...row, bot: { name: row.botId === "bot-1" ? "Chief" : "Desk" } })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = rows.get(where.id);
        if (!row) return null;
        return { ...row, space: { pausedAt: null, deletingAt: null } };
      }),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { provider: string; workspaceId: string; NOT?: { id: string } };
        }) =>
          [...rows.values()].find(
            (row) =>
              row.provider === where.provider &&
              row.workspaceId === where.workspaceId &&
              row.id !== where.NOT?.id,
          ) ?? null,
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { id: string };
          create: Row;
          update: Partial<Row>;
        }) => {
          const current = rows.get(where.id);
          const next = current ? { ...current, ...update } : { ...create, createdAt: new Date() };
          rows.set(where.id, next);
          return next;
        },
      ),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        rows.delete(where.id);
      }),
    },
    messagingIdentity: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };
  return { secrets, prisma, rows };
}

function signedPost(body: unknown, secret: string, installationId: string) {
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "acct", changes: [{ field: "messages", value: body }] }],
  });
  return new Request(
    `https://api.example.test/api/v1/messaging/webhook/whatsapp-business/${installationId}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`,
      },
      body: raw,
    },
  );
}

describe("WhatsApp Business Cloud API", () => {
  it("accepts a matching verify token and rejects a forged one", () => {
    const ok = whatsappBusinessChallenge(
      "verify-me",
      new Request(
        "https://api.example.test/api/v1/messaging/webhook/whatsapp-business/abc?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42",
      ),
    );
    expect(ok?.status).toBe(200);
    const denied = whatsappBusinessChallenge(
      "verify-me",
      new Request(
        "https://api.example.test/api/v1/messaging/webhook/whatsapp-business/abc?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42",
      ),
    );
    expect(denied?.status).toBe(403);
  });

  it("routes signed inbound messages to the paired installation and rejects the other tenant", async () => {
    const { secrets, prisma } = createMemoryStore();
    const store = new WhatsAppBusinessInstallations(
      prisma as never,
      secrets,
      "https://app.example.test",
    );
    const first = await store.save(actor, {
      botId: "bot-1",
      displayPhone: "+18095550100",
      phoneNumberId: "11111",
      accessToken: "token-a",
      appSecret: "secret-a",
      verifyToken: "verify-a",
    });
    const secondActor = { ...actor, userId: "user-2", spaceId: "space-2" };
    const second = await store.save(secondActor, {
      botId: "bot-2",
      displayPhone: "+18095550101",
      phoneNumberId: "22222",
      accessToken: "token-b",
      appSecret: "secret-b",
      verifyToken: "verify-b",
    });
    expect(first.webhookUrl).toContain(first.id);
    expect(await store.list(actor)).toHaveLength(1);
    expect(await store.list(secondActor)).toHaveLength(1);

    const surface = new WhatsAppBusinessMessagingSurface(store);
    const received: unknown[] = [];
    surface.onInbound(async (event) => {
      received.push(event);
    });
    const inbound = {
      messaging_product: "whatsapp",
      metadata: { phone_number_id: "11111", display_phone_number: "18095550100" },
      contacts: [{ wa_id: "18095550999", profile: { name: "Cliente" } }],
      messages: [
        {
          from: "18095550999",
          id: "wamid.one",
          timestamp: "1700000000",
          type: "text",
          text: { body: "hola" },
        },
      ],
    };
    const ok = await surface.handleInstallationWebhook(
      "whatsapp-business",
      first.id,
      signedPost(inbound, "secret-a", first.id),
    );
    expect(ok?.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: "message",
      provider: "whatsapp-business",
      installationId: first.id,
      installationSpaceId: "space-1",
      installationBotId: "bot-1",
      content: "hola",
    });

    const forged = await surface.handleInstallationWebhook(
      "whatsapp-business",
      first.id,
      signedPost(inbound, "secret-b", first.id),
    );
    expect(forged?.status).toBe(401);
    expect(received).toHaveLength(1);

    const crossed = await surface.handleInstallationWebhook(
      "whatsapp-business",
      second.id,
      signedPost(inbound, "secret-a", second.id),
    );
    expect(crossed?.status).toBe(401);

    await store.remove(actor, first.id);
    expect(await store.list(actor)).toHaveLength(0);
    await surface.shutdown();
  });
});
