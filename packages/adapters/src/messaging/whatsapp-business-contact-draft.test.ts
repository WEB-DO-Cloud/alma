import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall } from "../runs/tools/run-tool-gate.js";
import { selectBuiltinToolsForRun } from "../runs/tools/run-tool-selection.js";
import {
  businessWindowOpen,
  whatsappContactDraftHandlers,
} from "./whatsapp-business-contact-draft.js";
import { publishBusinessDraft } from "./whatsapp-business-drafts.js";

vi.mock("./whatsapp-business-drafts.js", () => ({
  publishBusinessDraft: vi.fn(async () => ({ threadId: "main-chat", seq: 3 })),
}));
vi.mock("./messaging-outbound-queue.js", () => ({
  lockLane: vi.fn(async () => new Date()),
}));

const installationId = "a".repeat(32);
const contact = "+18095550103";

type Options = {
  routes?: Record<string, unknown>[];
  identity?: Record<string, unknown> | null;
  ownerSlotTaken?: boolean;
  trigger?: string;
  runUserId?: string;
  messagingChannelRun?: boolean;
  existingKey?: boolean;
  duplicateOnCreate?: boolean;
};

function route(overrides: Record<string, unknown> = {}) {
  return {
    installationId,
    label: "Alex",
    targetSpaceId: "space-1",
    installation: { provider: "whatsapp-business" },
    targetOrg: { allowSharedWhatsappBusiness: true, sharedWhatsappBusinessApprovedAt: new Date() },
    targetSpace: { pausedAt: null, deletingAt: null },
    ...overrides,
  };
}

function context(options: Options = {}) {
  const created: Record<string, unknown>[] = [];
  const identities: Record<string, unknown>[] = [];
  const identity =
    options.identity === undefined
      ? {
          id: "identity-1",
          botId: "bot-1",
          spaceId: "space-1",
          installationId,
          lastInboundAt: new Date(),
        }
      : options.identity;
  const tx = {
    messagingOutbound: {
      findUnique: vi.fn(async () =>
        options.existingKey ? { id: "out-old", status: "draft" } : null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: "out-1" };
      }),
    },
  };
  const prisma = {
    whatsAppBusinessRoute: {
      findMany: vi.fn(async () => options.routes ?? [route()]),
      count: vi.fn(async () => 1),
    },
    messagingIdentity: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if ("botId_userId" in where) return options.ownerSlotTaken ? { id: "owner-slot" } : null;
        return identity;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        identities.push(data);
        if (options.duplicateOnCreate) throw new Error("duplicate");
        return { id: "identity-new", ...data };
      }),
    },
    user: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx)),
  };
  const notify = vi.fn(async () => undefined);
  const ctx = {
    bot: { id: "bot-1", userId: "owner-1", spaceId: "space-1", archivedAt: null },
    run: {
      userId: options.runUserId ?? "owner-1",
      spaceId: "space-1",
      trigger: options.trigger ?? "user",
    },
    source: { messagingChannelRun: options.messagingChannelRun ?? false },
    secrets: [],
    deps: { prisma, events: { notify } },
  } as unknown as RunContext;
  const call = (args: Record<string, unknown>, effectKey = "effect-1") =>
    whatsappContactDraftHandlers.draft_whatsapp!(ctx, {
      name: "draft_whatsapp",
      args,
      effectKey,
      executionId: "c",
      finish: async (result: unknown) => result,
    } as unknown as ToolCall) as Promise<Record<string, unknown>>;
  return { call, created, identities, prisma, notify };
}

beforeEach(() => {
  vi.mocked(publishBusinessDraft).mockClear();
});

describe("draft_whatsapp", () => {
  it("is offered only to bots that contacts are routed to", () => {
    const names = (whatsappContactDraft: boolean, trigger = "user") =>
      selectBuiltinToolsForRun({
        graphicalToolsAllowed: false,
        groupId: null,
        trigger,
        semanticMemoryEnabled: false,
        messagingChannelRun: false,
        whatsappContactDraft,
      }).map((tool) => tool.name);
    expect(names(true)).toContain("draft_whatsapp");
    expect(names(true, "routine")).toContain("draft_whatsapp");
    expect(names(false)).not.toContain("draft_whatsapp");
  });

  it("creates a pending draft and its approval card for a routed contact, without sending", async () => {
    const { call, created, notify } = context();
    const result = await call({ to: "+1 809 555 0103", text: "Hello Alex" });
    expect(result).toMatchObject({
      draft_created: true,
      sent: false,
      status: "awaiting_approval",
      window_open: true,
    });
    expect(created).toEqual([
      {
        idempotencyKey: "draft-tool:effect-1",
        kind: "dm",
        identityId: "identity-1",
        body: "Hello Alex",
        status: "draft",
      },
    ]);
    expect(publishBusinessDraft).toHaveBeenCalledWith(expect.anything(), "out-1", {
      windowClosed: false,
    });
    expect(notify).toHaveBeenCalledWith("main-chat", 3);
  });

  it("works when a co-owner, not the bot's owner account, is chatting", async () => {
    const { call, created } = context({ runUserId: "co-owner-damien" });
    const result = await call({ to: contact, text: "Hi" });
    expect(result.draft_created).toBe(true);
    expect(created).toHaveLength(1);
  });

  it("works in a routine run when the routine explicitly calls it", async () => {
    const { call, created } = context({ trigger: "routine" });
    const result = await call({ to: contact, text: "Hi" });
    expect(result.draft_created).toBe(true);
    expect(created[0]).toMatchObject({ status: "draft" });
  });

  it("refuses a contact that is not routed to this bot", async () => {
    const { call, created } = context({ routes: [] });
    const result = await call({ to: contact, text: "Hi" });
    expect(result.error).toContain("not a contact routed to this bot");
    expect(created).toHaveLength(0);
    expect(publishBusinessDraft).not.toHaveBeenCalled();
  });

  it("refuses a route that targets the bot in another space or another provider", async () => {
    for (const bad of [
      route({ targetSpaceId: "space-2" }),
      route({ installation: { provider: "whatsapp-linked" } }),
    ]) {
      const { call, created } = context({ routes: [bad] });
      const result = await call({ to: contact, text: "Hi" });
      expect(result.error).toContain("not a contact routed");
      expect(created).toHaveLength(0);
    }
  });

  it("refuses when the target organization has not opted in to shared WhatsApp Business", async () => {
    for (const targetOrg of [
      { allowSharedWhatsappBusiness: false, sharedWhatsappBusinessApprovedAt: new Date() },
      { allowSharedWhatsappBusiness: true, sharedWhatsappBusinessApprovedAt: null },
    ]) {
      const { call, created } = context({ routes: [route({ targetOrg })] });
      const result = await call({ to: contact, text: "Hi" });
      expect(result.error).toContain("not enabled");
      expect(created).toHaveLength(0);
    }
  });

  it("refuses a conversation that belongs to another bot", async () => {
    const { call, created } = context({
      identity: {
        id: "identity-x",
        botId: "bot-2",
        spaceId: "space-1",
        installationId,
        lastInboundAt: new Date(),
      },
    });
    const result = await call({ to: contact, text: "Hi" });
    expect(result.error).toContain("another bot");
    expect(created).toHaveLength(0);
  });

  it("refuses calls that come from a WhatsApp or shared-channel message", async () => {
    for (const options of [{ trigger: "messaging" }, { messagingChannelRun: true }]) {
      const { call, created } = context(options);
      const result = await call({ to: contact, text: "Hi" });
      expect(result.error).toContain("own chat");
      expect(created).toHaveLength(0);
    }
  });

  it("still creates the draft when the 24-hour window is closed, and marks it", async () => {
    const { call, created } = context({
      identity: {
        id: "identity-1",
        botId: "bot-1",
        spaceId: "space-1",
        installationId,
        lastInboundAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      },
    });
    const result = await call({ to: contact, text: "Hi" });
    expect(result).toMatchObject({ draft_created: true, sent: false, window_open: false });
    expect(String(result.warning)).toContain("WhatsApp will reject");
    expect(created[0]).toMatchObject({ status: "draft" });
    expect(publishBusinessDraft).toHaveBeenCalledWith(expect.anything(), "out-1", {
      windowClosed: true,
    });
  });

  it("creates the contact's conversation when it never wrote, with the window closed", async () => {
    const { call, identities, created } = context({ identity: null, ownerSlotTaken: true });
    const result = await call({ to: contact, text: "Hi" });
    expect(identities[0]).toMatchObject({
      provider: "whatsapp-business",
      address: `${installationId}:18095550103`,
      botId: "bot-1",
      lastInboundAt: null,
    });
    expect(identities[0]!.userId).not.toBe("owner-1");
    expect(created[0]).toMatchObject({ identityId: "identity-new", status: "draft" });
    expect(result.window_open).toBe(false);
  });

  it("does not create a second draft when the same call is retried", async () => {
    const { call, created } = context({ existingKey: true });
    const result = await call({ to: contact, text: "Hi" });
    expect(result.draft_created).toBe(true);
    expect(created).toHaveLength(0);
    expect(publishBusinessDraft).not.toHaveBeenCalled();
  });

  it("rejects invalid input", async () => {
    const { call, created } = context();
    expect((await call({ to: "not a phone", text: "Hi" })).error).toBeTruthy();
    expect((await call({ to: contact, text: "" })).error).toBeTruthy();
    expect(created).toHaveLength(0);
  });
});

describe("businessWindowOpen", () => {
  it("is open only within 24 hours of the contact's last message", () => {
    const now = Date.now();
    expect(businessWindowOpen(new Date(now - 60_000), now)).toBe(true);
    expect(businessWindowOpen(new Date(now - 25 * 60 * 60 * 1000), now)).toBe(false);
    expect(businessWindowOpen(null, now)).toBe(false);
  });
});
