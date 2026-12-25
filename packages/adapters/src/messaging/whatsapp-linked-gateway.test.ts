import { createHmac } from "node:crypto";
import type { MessagingSurface } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  linkedGatewayFromEnv,
  pairKey,
  verifyLinkedSignature,
  WhatsAppLinkedGateway,
} from "./whatsapp-linked-gateway.js";
import type { WhatsAppLinkedInstallations } from "./whatsapp-linked-installations.js";
import { linkedThread } from "./whatsapp-linked-installations.js";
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
  const row = { ...pair, id, generation, botId: "bot-a" };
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
});
