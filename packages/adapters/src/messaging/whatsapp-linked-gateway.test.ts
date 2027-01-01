import { createHmac } from "node:crypto";
import type { MessagingSurface } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  linkedApproval,
  linkedGatewayFromEnv,
  pairKey,
  verifyLinkedSignature,
  WhatsAppLinkedGateway,
} from "./whatsapp-linked-gateway.js";
import type { WhatsAppLinkedInstallations } from "./whatsapp-linked-installations.js";
import {
  linkedReplyContact,
  linkedThread,
  parseLinkedContactNonce,
} from "./whatsapp-linked-installations.js";
import { WhatsAppLinkedMessagingSurface } from "./whatsapp-linked-surface.js";

const pair = {
  business: "+33123456789",
  recipient: "+33612345678",
  spaceId: "space-a",
  userId: "user-a",
};
const id = "a".repeat(32);
const generation = "b".repeat(32);
const env = {
  ALMA_WHATSAPP_LINKED_ENABLED: "true",
  ALMA_WHATSAPP_LINKED_GATEWAY_URL: "https://linked.example.test",
  ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN: "a".repeat(32),
  ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET: "b".repeat(32),
  ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF: "synthetic approval",
  ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([pair]),
};

describe("authorized linked-device broker boundary", () => {
  it.each([
    ["ALMA_WHATSAPP_LINKED_ENABLED", "false"],
    ["ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF", ""],
    ["ALMA_WHATSAPP_LINKED_GATEWAY_URL", "http://example.test"],
    ["ALMA_WHATSAPP_LINKED_GATEWAY_URL", "https://user:pass@example.test"],
  ])("fails closed for %s", (key, value) =>
    expect(linkedGatewayFromEnv({ ...env, [key]: value })).toBeNull(),
  );
  it.each([{ business: "+12125550111" }, { recipient: "+12125550111" }])(
    "rejects non-eligible +1 numbers %j",
    (override) =>
      expect(
        linkedGatewayFromEnv({
          ...env,
          ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([{ ...pair, ...override }]),
        }),
      ).toBeNull(),
  );
  it.each(["+18095550111", "+18295550111", "+18495550111"])(
    "accepts Dominican Republic number %s as business or recipient",
    (phone) => {
      for (const drPair of [
        { ...pair, business: phone },
        { ...pair, recipient: phone },
      ]) {
        const settings = linkedGatewayFromEnv({
          ...env,
          ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([drPair]),
        });
        expect(settings).not.toBeNull();
        expect(new WhatsAppLinkedGateway(settings!).allowed(drPair)).toBe(true);
      }
    },
  );
  it.each(["false", "true", undefined])(
    "enables pairing when PRIVACY_GATEWAY_REQUIRED is %s",
    (required) => {
      const settings = linkedGatewayFromEnv({
        ...env,
        PRIVACY_GATEWAY_REQUIRED: required,
        PRIVACY_GATEWAY_URL: required === "true" ? "http://privacy" : undefined,
        PRIVACY_GATEWAY_TOKEN: required === "true" ? "synthetic" : undefined,
      });
      expect(settings?.origin).toBe("https://linked.example.test");
    },
  );
  it("accepts a private Compose broker origin over HTTP", () => {
    expect(
      linkedGatewayFromEnv({
        ...env,
        ALMA_WHATSAPP_LINKED_GATEWAY_URL: "http://whatsapp-linked:4318",
      })?.origin,
    ).toBe("http://whatsapp-linked:4318");
  });
  it("requires exact approved space and owner", () => {
    const gateway = new WhatsAppLinkedGateway(linkedGatewayFromEnv(env)!);
    expect(gateway.allowed(pair)).toBe(true);
    expect(gateway.allowed({ ...pair, spaceId: "foreign" })).toBe(false);
    expect(gateway.allowed({ ...pair, userId: "foreign" })).toBe(false);
    expect(gateway.settings.pairs.has(pairKey(pair))).toBe(true);
  });
  it("accepts an all-contacts approved pair", () => {
    const allContacts = { ...pair, recipient: "*" };
    const settings = linkedGatewayFromEnv({
      ...env,
      ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([allContacts]),
    });
    expect(settings).not.toBeNull();
    expect(new WhatsAppLinkedGateway(settings!).allowed(allContacts)).toBe(true);
    expect(
      linkedGatewayFromEnv({
        ...env,
        ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([
          { ...pair, recipient: "*", business: pair.recipient },
        ]),
      }),
    ).not.toBeNull();
  });
  it("still rejects a one-to-one pair whose numbers are the same", () => {
    expect(
      linkedGatewayFromEnv({
        ...env,
        ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([
          { ...pair, recipient: pair.business },
        ]),
      }),
    ).toBeNull();
  });
  it("allows a database-approved organization when the env allowlist is empty", async () => {
    const settings = linkedGatewayFromEnv({
      ...env,
      ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: "[]",
    });
    expect(settings?.pairs.size).toBe(0);
    const fetcher = vi.fn(async (_url: URL, init?: RequestInit) =>
      Response.json({
        state: "pairing",
        qr: "qr",
        expiresAt: new Date(Date.now() + 50_000).toISOString(),
      }),
    );
    const gateway = new WhatsAppLinkedGateway(settings!, fetcher as typeof fetch);
    expect(gateway.allowed(pair)).toBe(false);
    await gateway.start(id, pair, generation);
    const body = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
    expect(body.approval).toBe(linkedApproval(settings!.webhookSecret, pair, generation));
    expect(body).toMatchObject({ business: pair.business, spaceId: pair.spaceId });
  });
  it("never returns a stale pairing QR", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        state: "pairing",
        qr: "secret",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );
    const gateway = new WhatsAppLinkedGateway(linkedGatewayFromEnv(env)!, fetcher as typeof fetch);
    expect(await gateway.start(id, pair, generation)).toEqual({ state: "expired" });
    expect(fetcher).toHaveBeenCalledWith(
      new URL(`https://linked.example.test/v1/sessions/${id}/start`),
      expect.objectContaining({ redirect: "error" }),
    );
  });
  it("checks exact body signatures", () => {
    const signature =
      "sha256=" +
      createHmac("sha256", env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET).update("content").digest("hex");
    expect(
      verifyLinkedSignature(env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET, "content", signature),
    ).toBe(true);
    expect(
      verifyLinkedSignature(env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET, "altered", signature),
    ).toBe(false);
    expect(verifyLinkedSignature(env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET, "content", null)).toBe(
      false,
    );
  });
});

function setup() {
  const row = { ...pair, id, generation, botId: "bot-a", draftOnly: false };
  const gateway = {
    settings: linkedGatewayFromEnv(env)!,
    status: vi.fn(async () => ({ state: "connected" })),
    send: vi.fn(async () => ({ handle: "reply" })),
  };
  const store = {
    gateway,
    load: vi.fn(async () => row),
    verifyInbound: vi.fn(async () => true),
    lastInbound: vi.fn(async () => new Date()),
  };
  const fallback = {
    onInbound: vi.fn(),
    platforms: () => [],
    sendToThread: vi.fn(),
  } as unknown as MessagingSurface;
  const surface = new WhatsAppLinkedMessagingSurface(
    store as unknown as WhatsAppLinkedInstallations,
    fallback,
  );
  const sink = vi.fn(async () => {});
  surface.onInbound(sink);
  const event = {
    generation,
    messageId: "example",
    from: pair.recipient,
    text: "Hello",
    sentAt: new Date().toISOString(),
  };
  function webhook(overrides: object = {}, signed = true) {
    const body = JSON.stringify({ ...event, ...overrides });
    const signature =
      "sha256=" +
      createHmac("sha256", env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET).update(body).digest("hex");
    return surface.handleInstallationWebhook(
      "whatsapp-linked",
      id,
      new Request("https://api.example.test", {
        method: "POST",
        body,
        headers: signed ? { "x-alma-signature": signature } : {},
      }),
    );
  }
  return { row, surface, sink, store, gateway, webhook };
}
describe("linked-device routing", () => {
  it("routes a verified DM into the scoped existing intake", async () => {
    const { webhook, sink } = setup();
    expect((await webhook())?.status).toBe(204);
    expect(sink).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "whatsapp-linked",
        installationId: id,
        installationBotId: "bot-a",
        installationSpaceId: pair.spaceId,
        installationUserId: pair.userId,
        handle: `${id}:example`,
        threadId: linkedThread(id, pair.recipient),
        content: "Hello",
      }),
    );
  });
  it.each([{ generation: "c".repeat(32) }, { from: "+33699999999" }, { extra: "group" }])(
    "rejects invalid callbacks %j",
    async (overrides) => {
      const { webhook, sink } = setup();
      expect([400, 403]).toContain((await webhook(overrides))?.status);
      expect(sink).not.toHaveBeenCalled();
    },
  );
  it("rejects unsigned and expired messages", async () => {
    const { webhook, sink } = setup();
    expect((await webhook({}, false))?.status).toBe(403);
    expect(
      (await webhook({ sentAt: new Date(Date.now() - 100_000_000).toISOString() }))?.status,
    ).toBe(204);
    expect(sink).not.toHaveBeenCalled();
  });
  it("requires exact actor, bot, reply window and stable idempotency key", async () => {
    const { surface, gateway, store, row } = setup();
    const context = {
      operationId: "op",
      traceId: "trace",
      spaceId: pair.spaceId,
      userId: pair.userId,
      botId: row.botId,
      signal: new AbortController().signal,
    };
    const request = {
      threadId: linkedThread(id, pair.recipient),
      body: "Reply",
      idempotencyKey: "msg:1",
    };
    await expect(
      surface.sendToThread(request, { ...context, userId: "foreign" }),
    ).rejects.toThrow();
    await expect(surface.sendToThread(request, { ...context, botId: "foreign" })).rejects.toThrow();
    await expect(
      surface.sendToThread({ ...request, idempotencyKey: undefined }, context),
    ).rejects.toThrow();
    expect(gateway.send).not.toHaveBeenCalled();
    expect(await surface.sendToThread(request, context)).toEqual({ handle: `${id}:reply` });
    store.lastInbound.mockResolvedValue(new Date(0));
    await expect(surface.sendToThread(request, context)).rejects.toThrow();
    expect(gateway.send).toHaveBeenCalledTimes(1);
  });
  it("refuses another organization's chats, reads and approved sends", async () => {
    const { surface, gateway, store, row } = setup();
    const foreign = {
      operationId: "op",
      traceId: "trace",
      spaceId: "space-b",
      userId: "user-b",
      botId: "bot-b",
      signal: new AbortController().signal,
    };
    await expect(
      surface.listWhatsAppChats({ installationId: id, limit: 10 }, foreign),
    ).rejects.toThrow();
    await expect(
      surface.readWhatsAppChat({ installationId: id, chat: pair.recipient, limit: 10 }, foreign),
    ).rejects.toThrow();
    await expect(
      surface.sendApprovedWhatsApp(
        {
          provider: "whatsapp-linked",
          address: `${id}:${pair.recipient}`,
          body: "Nope",
          idempotencyKey: "foreign-1",
        },
        foreign,
      ),
    ).rejects.toThrow();
    expect(gateway.send).not.toHaveBeenCalled();
    expect(store.load).toHaveBeenCalled();
    expect(row.botId).toBe("bot-a");
  });
  it("keeps inbound delivery and blocks outbound replies in draft-only mode", async () => {
    const { webhook, sink, surface, gateway, row } = setup();
    row.draftOnly = true;
    expect((await webhook())?.status).toBe(204);
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ content: "Hello" }));
    const context = {
      operationId: "op",
      traceId: "trace",
      spaceId: pair.spaceId,
      userId: pair.userId,
      botId: row.botId,
      signal: new AbortController().signal,
    };
    await expect(
      surface.sendToThread(
        {
          threadId: linkedThread(id, pair.recipient),
          body: "Reply",
          idempotencyKey: "msg:1",
        },
        context,
      ),
    ).rejects.toThrow();
    expect(gateway.send).not.toHaveBeenCalled();
    expect(
      await surface.canSendDirect("whatsapp-linked", {
        address: `${id}:${pair.recipient}`,
        lastInboundAt: new Date(),
      }),
    ).toBe(false);
  });
  it("sends an approved reply even when draft-only is on", async () => {
    const { surface, gateway, row } = setup();
    row.draftOnly = true;
    const context = {
      operationId: "op",
      traceId: "trace",
      spaceId: pair.spaceId,
      userId: pair.userId,
      botId: row.botId,
      signal: new AbortController().signal,
    };
    expect(
      await surface.sendApprovedWhatsApp(
        {
          provider: "whatsapp-linked",
          address: `${id}:${pair.recipient}`,
          body: "Approved reply",
          idempotencyKey: "effect-1",
        },
        context,
      ),
    ).toEqual({ handle: `${id}:reply` });
    expect(gateway.send).toHaveBeenCalledTimes(1);
    const sent = new Set<string>();
    gateway.send.mockImplementation(async (...args: unknown[]) => {
      const key = String(args[4]);
      if (sent.has(key)) return { handle: "reply" };
      sent.add(key);
      return { handle: "reply" };
    });
    sent.add("effect-1");
    await surface.sendApprovedWhatsApp(
      {
        provider: "whatsapp-linked",
        address: `${id}:${pair.recipient}`,
        body: "Approved reply",
        idempotencyKey: "effect-1",
      },
      context,
    );
    expect(sent.size).toBe(1);
  });
  it("still sends outbound replies when draft-only is off", async () => {
    const { surface, gateway, row } = setup();
    const context = {
      operationId: "op",
      traceId: "trace",
      spaceId: pair.spaceId,
      userId: pair.userId,
      botId: row.botId,
      signal: new AbortController().signal,
    };
    expect(
      await surface.sendToThread(
        {
          threadId: linkedThread(id, pair.recipient),
          body: "Reply",
          idempotencyKey: "msg:1",
        },
        context,
      ),
    ).toEqual({ handle: `${id}:reply` });
    expect(gateway.send).toHaveBeenCalledTimes(1);
    expect(
      await surface.canSendDirect("whatsapp-linked", {
        address: `${id}:${pair.recipient}`,
        lastInboundAt: new Date(),
      }),
    ).toBe(true);
  });
});

describe("all-contacts linked-device routing", () => {
  const allPair = { ...pair, recipient: "*" };
  function setupAll() {
    const row = { ...allPair, id, generation, botId: "bot-a", draftOnly: false };
    const gateway = {
      settings: linkedGatewayFromEnv({
        ...env,
        ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([allPair]),
      })!,
      status: vi.fn(async () => ({ state: "connected" })),
      send: vi.fn(async () => ({ handle: "reply" })),
    };
    const store = {
      gateway,
      load: vi.fn(async () => row),
      verifyInbound: vi.fn(async () => true),
      lastInbound: vi.fn(async () => new Date()),
    };
    const fallback = {
      onInbound: vi.fn(),
      platforms: () => [],
      sendToThread: vi.fn(),
    } as unknown as MessagingSurface;
    const surface = new WhatsAppLinkedMessagingSurface(
      store as unknown as WhatsAppLinkedInstallations,
      fallback,
    );
    const sink = vi.fn(async () => {});
    surface.onInbound(sink);
    function webhook(overrides: object = {}) {
      const body = JSON.stringify({
        generation,
        messageId: "example",
        from: "+33699999999",
        fromLabel: "Marie",
        text: "Hello",
        sentAt: new Date().toISOString(),
        ...overrides,
      });
      const signature =
        "sha256=" +
        createHmac("sha256", env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET).update(body).digest("hex");
      return surface.handleInstallationWebhook(
        "whatsapp-linked",
        id,
        new Request("https://api.example.test", {
          method: "POST",
          body,
          headers: { "x-alma-signature": signature },
        }),
      );
    }
    return { row, surface, sink, store, gateway, webhook };
  }
  it("delivers any contact with sender metadata on a per-contact thread", async () => {
    const { webhook, sink } = setupAll();
    expect((await webhook())?.status).toBe(204);
    expect(sink).toHaveBeenCalledWith(
      expect.objectContaining({
        from: `${id}:*`,
        fromLabel: "Marie (+33699999999)",
        handle: `${id}:+33699999999:example`,
        threadId: linkedThread(id, "+33699999999"),
        content: "Marie (+33699999999): Hello",
      }),
    );
  });
  it("rejects the linked account itself and keeps replies on the contact thread", async () => {
    const { webhook, sink, surface, gateway, row } = setupAll();
    expect((await webhook({ from: pair.business }))?.status).toBe(403);
    expect(sink).not.toHaveBeenCalled();
    const context = {
      operationId: "op",
      traceId: "trace",
      spaceId: pair.spaceId,
      userId: pair.userId,
      botId: row.botId,
      signal: new AbortController().signal,
    };
    await expect(
      surface.sendToThread(
        { threadId: linkedThread(id, "*"), body: "Reply", idempotencyKey: "msg:1" },
        context,
      ),
    ).rejects.toThrow();
    expect(
      await surface.sendToThread(
        {
          threadId: linkedThread(id, "+33699999999"),
          body: "Reply",
          idempotencyKey: "msg:2",
        },
        context,
      ),
    ).toEqual({ handle: `${id}:reply` });
    expect(gateway.send).toHaveBeenCalledWith(
      id,
      row,
      generation,
      "Reply",
      "msg:2",
      context.signal,
      "+33699999999",
    );
  });
  it("recovers the reply contact from the inbound message nonce", async () => {
    expect(
      parseLinkedContactNonce(`messaging:whatsapp-linked:${id}:+33699999999:example`, id),
    ).toBe("+33699999999");
    expect(parseLinkedContactNonce(`messaging:whatsapp-linked:${id}:example`, id)).toBeNull();
    const prisma = {
      message: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === "bot-reply"
            ? { clientNonce: null, runId: "run-1" }
            : {
                clientNonce: `messaging:whatsapp-linked:${id}:+33611111111:one`,
                runId: "run-1",
              },
        ),
      },
      run: {
        findUnique: vi.fn(async () => ({ sourceMessageId: "inbound", delegatedFromRunId: null })),
      },
    };
    expect(await linkedReplyContact(prisma as never, id, "bot-reply")).toBe("+33611111111");
    expect(await linkedReplyContact(prisma as never, id, null)).toBeNull();
  });
});
