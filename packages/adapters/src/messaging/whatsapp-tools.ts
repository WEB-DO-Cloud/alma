import type { AdapterContext, MessagingSurface } from "@rakazo/adapter-kit";
import { redactSecrets } from "@rakazo/core";
import { z } from "zod";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall, ToolHandlers } from "../runs/tools/run-tool-gate.js";
import { argsError } from "../runs/turn/tool-args.js";
import { WHATSAPP_BUSINESS_PROVIDER } from "./whatsapp-business-installations.js";
import {
  isAllContactsRecipient,
  LINKED_PROVIDER,
  LINKED_WINDOW_MS,
  phonePattern,
} from "./whatsapp-linked-gateway.js";
import { linkedAddress, linkedReplyContact } from "./whatsapp-linked-installations.js";
import {
  LIST_WHATSAPP_CHATS,
  READ_WHATSAPP_CHAT,
  SEND_WHATSAPP,
  WHATSAPP_SEND_TEXT_MAX,
} from "./whatsapp-send.tool-definition.js";

const WHATSAPP_CLOUD_PROVIDERS = new Set(["whatsapp", WHATSAPP_BUSINESS_PROVIDER]);
const CLOUD_WINDOW_MS = 24 * 60 * 60 * 1000;

const SendWhatsAppSchema = z
  .object({
    to: z.string().trim().min(1).max(254).optional(),
    text: z.string().trim().min(1).max(WHATSAPP_SEND_TEXT_MAX),
  })
  .strict();

type WhatsAppIdentity = {
  provider: string;
  address: string;
  displayName: string | null;
  dmThreadId: string | null;
  installationId: string | null;
  lastInboundAt: Date | null;
};

type SendTarget = {
  provider: string;
  address: string;
  to: string;
  threadId?: string;
};

function recent(date: Date | null, windowMs: number) {
  return !!date && date.getTime() <= Date.now() + 60_000 && date.getTime() > Date.now() - windowMs;
}

function cloudContact(identity: WhatsAppIdentity): string {
  const raw = identity.address.includes(":")
    ? identity.address.slice(identity.address.indexOf(":") + 1)
    : identity.address;
  if (phonePattern.test(raw)) return raw;
  if (/^[1-9]\d{7,14}$/u.test(raw)) return `+${raw}`;
  return raw;
}

async function loadIdentity(ctx: RunContext): Promise<WhatsAppIdentity | null> {
  const userId = ctx.privateMemberUserId ?? ctx.bot.userId;
  const identity = await ctx.deps.prisma.messagingIdentity.findUnique({
    where: { botId_userId: { botId: ctx.bot.id, userId } },
    select: {
      provider: true,
      address: true,
      displayName: true,
      dmThreadId: true,
      installationId: true,
      lastInboundAt: true,
    },
  });
  if (identity) return identity;
  if (ctx.run.userId !== ctx.bot.userId) return null;
  const installation = await ctx.deps.prisma.messagingInstallation.findFirst({
    where: {
      botId: ctx.bot.id,
      userId: ctx.bot.userId,
      spaceId: ctx.run.spaceId,
      provider: LINKED_PROVIDER,
    },
    select: { id: true },
  });
  if (!installation) return null;
  return {
    provider: LINKED_PROVIDER,
    address: `${installation.id}:*`,
    displayName: null,
    dmThreadId: null,
    installationId: installation.id,
    lastInboundAt: null,
  };
}

async function linkedRecipient(
  ctx: RunContext,
  identity: WhatsAppIdentity,
  requested: string | undefined,
): Promise<string | { error: string }> {
  if (!identity.installationId) return { error: "WhatsApp is not connected for this bot." };
  const installation = await ctx.deps.prisma.messagingInstallation.findUnique({
    where: { id: identity.installationId },
    select: { provider: true, botId: true, userId: true, spaceId: true },
  });
  if (
    !installation ||
    installation.provider !== LINKED_PROVIDER ||
    installation.botId !== ctx.bot.id ||
    installation.userId !== ctx.run.userId ||
    installation.spaceId !== ctx.run.spaceId
  ) {
    return { error: "WhatsApp is not connected for this bot." };
  }
  const paired = identity.address.endsWith(":*")
    ? "*"
    : identity.address.slice(identity.installationId.length + 1);
  if (requested) {
    if (!phonePattern.test(requested)) return { error: "to must be a phone number in E.164 form." };
    if (!isAllContactsRecipient(paired) && requested !== paired) {
      return { error: "This WhatsApp connection can only message its paired contact." };
    }
    return requested;
  }
  if (!isAllContactsRecipient(paired) && phonePattern.test(paired)) return paired;
  const inbound = await linkedReplyContact(
    ctx.deps.prisma,
    identity.installationId,
    ctx.run.sourceMessageId,
  );
  if (!inbound) return { error: "Name the WhatsApp contact in to." };
  return inbound;
}

async function resolveWhatsAppSendTarget(
  ctx: RunContext,
  args: Record<string, unknown>,
): Promise<SendTarget | { error: string }> {
  if (ctx.run.userId !== ctx.bot.userId) return { error: "Only the bot's owner can do that." };
  const parsed = SendWhatsAppSchema.safeParse(args);
  if (!parsed.success) return { error: argsError(parsed.error) };
  const identity = await loadIdentity(ctx);
  if (!identity) return { error: "WhatsApp is not connected for this bot." };
  const requested = parsed.data.to;
  if (identity.provider === LINKED_PROVIDER) {
    const to = await linkedRecipient(ctx, identity, requested);
    if (typeof to !== "string") return to;
    if (!recent(identity.lastInboundAt, LINKED_WINDOW_MS)) {
      return { error: "WhatsApp can only reply within 24 hours of the last inbound message." };
    }
    return {
      provider: LINKED_PROVIDER,
      address: linkedAddress(identity.installationId!, to),
      to,
    };
  }
  if (!WHATSAPP_CLOUD_PROVIDERS.has(identity.provider)) {
    return { error: "WhatsApp is not connected for this bot." };
  }
  const contact = cloudContact(identity);
  if (requested && requested !== contact && requested !== identity.address) {
    return { error: "This WhatsApp connection can only reply in the current chat." };
  }
  if (!identity.dmThreadId) return { error: "WhatsApp can only reply after an inbound message." };
  if (!recent(identity.lastInboundAt, CLOUD_WINDOW_MS)) {
    return { error: "WhatsApp can only reply within 24 hours of the last inbound message." };
  }
  return {
    provider: identity.provider,
    address: identity.address,
    to: contact,
    threadId: identity.dmThreadId,
  };
}

/** Fill `to` before the approval card so the owner always sees the recipient. */
export async function prepareWhatsAppSend(
  ctx: RunContext,
  args: Record<string, unknown>,
): Promise<{ to: string; text: string } | { error: string }> {
  const text = typeof args.text === "string" ? redactSecrets(args.text, ctx.secrets).trim() : "";
  if (!text) return { error: "text is required" };
  if (text.length > WHATSAPP_SEND_TEXT_MAX) {
    return { error: `The message must stay under ${WHATSAPP_SEND_TEXT_MAX} characters.` };
  }
  const target = await resolveWhatsAppSendTarget(ctx, { ...args, text });
  if ("error" in target) return target;
  return { to: target.to, text };
}

async function sendApproved(
  surface: MessagingSurface,
  target: SendTarget,
  body: string,
  idempotencyKey: string,
  context: AdapterContext,
) {
  if (surface.sendApprovedWhatsApp) {
    return surface.sendApprovedWhatsApp(
      {
        provider: target.provider,
        address: target.address,
        body,
        idempotencyKey,
        ...(target.threadId ? { threadId: target.threadId } : {}),
      },
      context,
    );
  }
  const threadId =
    target.threadId ?? (await surface.openDirectThread(target.provider, target.address, context));
  return surface.sendToThread({ threadId, body, idempotencyKey }, context);
}

async function sendWhatsApp(ctx: RunContext, call: ToolCall) {
  const prepared = await prepareWhatsAppSend(ctx, call.args);
  if ("error" in prepared) return call.finish(prepared);
  const target = await resolveWhatsAppSendTarget(ctx, prepared);
  if ("error" in target) return call.finish(target);
  const surface = ctx.deps.messaging?.surface;
  if (!surface) return call.finish({ error: "WhatsApp is not available on this server." });
  try {
    const result = await sendApproved(
      surface,
      target,
      String(prepared.text),
      call.effectKey,
      ctx.context,
    );
    return call.finish({ sent: true, to: target.to, handle: result.handle });
  } catch {
    return call.finish({ error: "The WhatsApp message could not be sent." });
  }
}

async function linkedInstallationId(ctx: RunContext): Promise<string | { error: string }> {
  if (ctx.run.userId !== ctx.bot.userId) return { error: "Only the bot's owner can do that." };
  const identity = await loadIdentity(ctx);
  if (identity?.provider === LINKED_PROVIDER && identity.installationId)
    return identity.installationId;
  return { error: "WhatsApp is not connected for this bot." };
}

async function listWhatsAppChats(ctx: RunContext, call: ToolCall) {
  const installationId = await linkedInstallationId(ctx);
  if (typeof installationId !== "string") return call.finish(installationId);
  const surface = ctx.deps.messaging?.surface;
  if (!surface?.listWhatsAppChats)
    return call.finish({ error: "WhatsApp is not available on this server." });
  const limit = typeof call.args.limit === "number" ? call.args.limit : 10;
  try {
    return call.finish(await surface.listWhatsAppChats({ installationId, limit }, ctx.context));
  } catch {
    return call.finish({ error: "WhatsApp chats could not be read." });
  }
}

async function readWhatsAppChat(ctx: RunContext, call: ToolCall) {
  const installationId = await linkedInstallationId(ctx);
  if (typeof installationId !== "string") return call.finish(installationId);
  const chat = typeof call.args.chat === "string" ? call.args.chat.trim() : "";
  if (!chat) return call.finish({ error: "chat is required" });
  const surface = ctx.deps.messaging?.surface;
  if (!surface?.readWhatsAppChat)
    return call.finish({ error: "WhatsApp is not available on this server." });
  const limit = typeof call.args.limit === "number" ? call.args.limit : 20;
  try {
    return call.finish(
      await surface.readWhatsAppChat({ installationId, chat, limit }, ctx.context),
    );
  } catch {
    return call.finish({ error: "That WhatsApp chat could not be read." });
  }
}

export const whatsappTools: ToolHandlers = {
  [LIST_WHATSAPP_CHATS]: listWhatsAppChats,
  [READ_WHATSAPP_CHAT]: readWhatsAppChat,
  [SEND_WHATSAPP]: sendWhatsApp,
};
