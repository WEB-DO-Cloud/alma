import type { SecretStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { decideBusinessDraft } from "./whatsapp-business-drafts.js";
import { WhatsAppBusinessInstallations } from "./whatsapp-business-installations.js";

vi.mock("@rakazo/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@rakazo/db")>()),
  appendEventInTransaction: vi.fn(async () => ({ seq: 7 })),
  canViewBot: vi.fn(async () => true),
  lockRows: vi.fn(async () => []),
}));

const installation = "a".repeat(32);
const threadId = `whatsapp-business~${installation}:7999:18095550103`;

function fixture(draftOnly = true) {
  const row = {
    id: "out-1",
    idempotencyKey: "msg:m-1",
    kind: "dm",
    identityId: "identity-1",
    threadId: null as string | null,
    body: "Original reply",
    status: "draft",
    deliveryErrorCode: null as string | null,
    claimedAt: null as Date | null,
    providerHandle: null,
  };
  const identity = {
    id: "identity-1",
    provider: "whatsapp-business",
    installationId: installation,
    address: `${installation}:18095550103`,
    botId: "bot-1",
    spaceId: "space-1",
  };
  const message = {
    id: "card-1",
    threadId: "main-chat",
    clientNonce: "whatsapp-business-draft:out-1",
    blocks: [
      {
        kind: "card",
        lines: [{ k: "Draft awaiting approval", v: "Original reply" }],
        whatsappBusinessDraft: {
          outboundId: row.id,
          identityId: identity.id,
          botId: "bot-1",
          spaceId: "space-1",
          recipient: "+18095550103",
          body: row.body,
          status: "pending",
        },
      },
    ] as unknown,
  };
  const db = {
    messagingInstallation: { findUnique: async () => ({ draftOnly }) },
    messagingIdentity: { findUnique: async () => identity },
    messagingOutbound: {
      findUnique: async () => ({ ...row }),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: Partial<typeof row>;
      }) => {
        if (where.id !== row.id || where.status !== row.status) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    message: {
      findUnique: async () => message,
      findUniqueOrThrow: async () => message,
      update: async ({ data }: { data: { blocks: unknown } }) => Object.assign(message, data),
    },
    bot: {
      findUnique: async () => ({
        id: "bot-1",
        userId: "owner",
        spaceId: "space-1",
        archivedAt: null,
      }),
    },
    thread: {
      findUnique: async () => ({
        spaceId: "space-1",
        botId: "bot-1",
        memberBotId: null,
        memberUserId: null,
      }),
    },
    spaceMember: { findUnique: async () => null },
    $transaction: async (fn: (tx: PrismaClient) => Promise<unknown>) =>
      fn(db as unknown as PrismaClient),
  };
  const prisma = db as unknown as PrismaClient;
  const store = new WhatsAppBusinessInstallations(prisma, {} as SecretStore);
  const enqueue = vi.fn(async () => undefined);
  const decide = (
    action: "send" | "discard",
    actor = { spaceId: "space-1", userId: "owner" },
    body?: string,
  ) =>
    decideBusinessDraft(
      {
        prisma,
        events: { sendUserMessage: vi.fn(), notify: vi.fn(async () => undefined) },
        lockLane: async () => undefined,
        enqueue,
      },
      actor,
      { messageId: message.id, action, body },
    );
  const allowed = (body = row.body, phone = "+18095550103", operationId = "messaging.send:out-1") =>
    store.allowsTransportSend(
      installation,
      { threadId, body, idempotencyKey: row.idempotencyKey },
      { operationId },
      phone,
    );
  const claim = () => {
    row.status = "sent";
    row.claimedAt = new Date();
  };
  return { row, identity, message, decide, allowed, claim, enqueue };
}

describe("WhatsApp Business draft-only replies", () => {
  it("sends only the edited reply that someone approved, and only to its recipient", async () => {
    const f = fixture();
    expect(await f.allowed()).toBe(false);
    expect(await f.allowed("Original reply", "+18095550103", "tool.send")).toBe(false);
    await f.decide("send", undefined, "Edited reply");
    expect(f.row).toMatchObject({ status: "pending", body: "Edited reply" });
    expect(f.enqueue).toHaveBeenCalledTimes(1);
    f.claim();
    expect(await f.allowed("Edited reply")).toBe(true);
    expect(await f.allowed("Original reply")).toBe(false);
    expect(await f.allowed("Edited reply", "+18095550104")).toBe(false);
    await expect(f.decide("send")).rejects.toThrow();
    f.row.status = "failed";
    f.row.deliveryErrorCode = "DRAFT_ONLY_HOLD";
    expect(await f.allowed("Edited reply")).toBe(false);
  });

  it("blocks a queued reply that nobody approved", async () => {
    const f = fixture();
    f.claim();
    expect(await f.allowed()).toBe(false);
  });

  it("discards without sending", async () => {
    const f = fixture();
    await f.decide("discard");
    expect(f.row.status).toBe("discarded");
    expect(f.enqueue).not.toHaveBeenCalled();
    expect(await f.allowed()).toBe(false);
  });

  it("refuses approval from another space or a non-member, or after the sender moved", async () => {
    const f = fixture();
    await expect(f.decide("send", { spaceId: "space-2", userId: "owner" })).rejects.toThrow();
    await expect(f.decide("send", { spaceId: "space-1", userId: "stranger" })).rejects.toThrow();
    f.identity.botId = "bot-2";
    await expect(f.decide("send")).rejects.toThrow();
    expect(f.row.status).toBe("draft");
    expect(f.enqueue).not.toHaveBeenCalled();
  });

  it("keeps automatic replies for installations without draft-only mode", async () => {
    expect(await fixture(false).allowed()).toBe(true);
  });
});
