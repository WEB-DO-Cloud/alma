import { describe, expect, it, vi } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall } from "../runs/tools/run-tool-gate.js";
import { selectBuiltinToolsForRun } from "../runs/tools/run-tool-selection.js";
import { prepareWhatsAppSend, whatsappTools } from "./whatsapp-tools.js";

const installationId = "a".repeat(32);
const contact = "+15551234567";

function context(options: {
  draftOnly?: boolean;
  send?: ReturnType<typeof vi.fn>;
  lastInboundAt?: Date | null;
  provider?: string;
  address?: string;
}) {
  const sendApprovedWhatsApp = options.send ?? vi.fn(async () => ({ handle: "sent-1" }));
  const identity = {
    provider: options.provider ?? "whatsapp-linked",
    address: options.address ?? `${installationId}:${contact}`,
    displayName: "Alex",
    dmThreadId: `whatsapp-linked~${installationId}:${contact}`,
    installationId,
    lastInboundAt: options.lastInboundAt === undefined ? new Date() : options.lastInboundAt,
  };
  const ctx = {
    bot: { id: "bot-1", userId: "user-1" },
    run: {
      userId: "user-1",
      spaceId: "space-1",
      sourceMessageId: "msg-1",
    },
    secrets: [],
    context: { signal: new AbortController().signal },
    privateMemberUserId: null,
    deps: {
      prisma: {
        messagingIdentity: {
          findUnique: vi.fn(async () => identity),
        },
        messagingInstallation: {
          findUnique: vi.fn(async () => ({
            provider: "whatsapp-linked",
            botId: "bot-1",
            userId: "user-1",
            spaceId: "space-1",
            draftOnly: options.draftOnly ?? true,
          })),
          findFirst: vi.fn(async () => ({ id: installationId })),
        },
        message: { findUnique: vi.fn(async () => null) },
        run: { findUnique: vi.fn(async () => null) },
      },
      messaging: {
        surface: {
          sendApprovedWhatsApp,
          listWhatsAppChats: vi.fn(async () => ({
            chats: [
              {
                phone: contact,
                name: "Alex",
                preview: "Hi",
                at: "2026-12-30T10:00:00.000Z",
                unread: 1,
              },
            ],
          })),
          readWhatsAppChat: vi.fn(async () => ({
            phone: contact,
            name: "Alex",
            messages: [{ id: "m1", text: "Hi", at: "2026-12-30T10:00:00.000Z", fromMe: false }],
          })),
        },
      },
    },
  } as unknown as RunContext;
  const call = (args: Record<string, unknown>, effectKey = "effect-1") =>
    whatsappTools.send_whatsapp!(ctx, {
      name: "send_whatsapp",
      args,
      effectKey,
      executionId: "c",
      finish: async (result: unknown) => result,
    } as unknown as ToolCall) as Promise<Record<string, unknown>>;
  return { ctx, call, sendApprovedWhatsApp };
}

describe("send_whatsapp", () => {
  it("is offered only when the bot has a WhatsApp identity", () => {
    const names = (whatsappSend: boolean) =>
      selectBuiltinToolsForRun({
        graphicalToolsAllowed: false,
        groupId: null,
        trigger: "user",
        semanticMemoryEnabled: false,
        messagingChannelRun: false,
        whatsappSend,
      }).map((tool) => tool.name);
    expect(names(true)).toContain("send_whatsapp");
    expect(names(false)).not.toContain("send_whatsapp");
    expect(names(true)).not.toContain("list_whatsapp_chats");
  });

  it("offers read-only chat tools only for a linked installation", () => {
    const names = (whatsappLinked: boolean) =>
      selectBuiltinToolsForRun({
        graphicalToolsAllowed: false,
        groupId: null,
        trigger: "user",
        semanticMemoryEnabled: false,
        messagingChannelRun: false,
        whatsappLinked,
      }).map((tool) => tool.name);
    expect(names(true)).toEqual(
      expect.arrayContaining(["list_whatsapp_chats", "read_whatsapp_chat"]),
    );
    expect(names(false)).not.toContain("list_whatsapp_chats");
    expect(names(false)).not.toContain("read_whatsapp_chat");
  });

  it("fills the paired contact before the approval card", async () => {
    const { ctx } = context({});
    await expect(prepareWhatsAppSend(ctx, { text: "Hello" })).resolves.toEqual({
      to: contact,
      text: "Hello",
    });
  });

  it("sends the approved text, including draft-only installations", async () => {
    const { call, sendApprovedWhatsApp } = context({ draftOnly: true });
    await expect(call({ to: contact, text: "Edited reply" })).resolves.toMatchObject({
      sent: true,
      to: contact,
    });
    expect(sendApprovedWhatsApp).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "whatsapp-linked",
        body: "Edited reply",
        idempotencyKey: "effect-1",
      }),
      expect.anything(),
    );
  });

  it("uses the same idempotency key so a retry cannot send twice", async () => {
    const send = vi.fn(async () => ({ handle: "sent-1" }));
    const { call } = context({ send });
    await call({ to: contact, text: "Hello" }, "effect-9");
    await call({ to: contact, text: "Hello" }, "effect-9");
    expect(send).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ idempotencyKey: "effect-9" }),
      expect.anything(),
    );
    expect(send).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ idempotencyKey: "effect-9" }),
      expect.anything(),
    );
  });

  it("sends nothing when the reply window has closed", async () => {
    const { call, sendApprovedWhatsApp } = context({
      lastInboundAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    });
    await expect(call({ to: contact, text: "Hello" })).resolves.toMatchObject({
      error: expect.stringContaining("24 hours"),
    });
    expect(sendApprovedWhatsApp).not.toHaveBeenCalled();
  });

  it("lists and reads linked chats without sending", async () => {
    const { ctx } = context({});
    const listed = (await whatsappTools.list_whatsapp_chats!(ctx, {
      name: "list_whatsapp_chats",
      args: { limit: 10 },
      effectKey: "read-1",
      executionId: "c",
      finish: async (result: unknown) => result,
    } as unknown as ToolCall)) as { chats: Array<{ phone: string }> };
    expect(listed.chats[0]?.phone).toBe(contact);
    const read = (await whatsappTools.read_whatsapp_chat!(ctx, {
      name: "read_whatsapp_chat",
      args: { chat: contact },
      effectKey: "read-2",
      executionId: "c",
      finish: async (result: unknown) => result,
    } as unknown as ToolCall)) as { messages: Array<{ text: string }> };
    expect(read.messages[0]?.text).toBe("Hi");
  });
});
