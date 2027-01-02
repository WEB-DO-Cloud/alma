import { createHash, randomBytes } from "node:crypto";
import { redactSecrets } from "@rakazo/core";
import { isUniqueViolation, runAsSystem } from "@rakazo/db";
import { z } from "zod";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall, ToolHandlers } from "../runs/tools/run-tool-gate.js";
import { argsError } from "../runs/turn/tool-args.js";
import { lockLane } from "./messaging-outbound-queue.js";
import { publishBusinessDraft } from "./whatsapp-business-drafts.js";
import { WHATSAPP_BUSINESS_PROVIDER } from "./whatsapp-business-installations.js";
import { normalizeWhatsAppPhone } from "./whatsapp-business-routing.js";

/**
 * draft_whatsapp: a bot prepares a WhatsApp Business message to a contact routed to it.
 * It only ever stores a pending draft, shown as the usual WhatsApp draft card with
 * Send/Discard in the bot's chat. Nothing leaves until a person approves that card.
 */
export const DRAFT_WHATSAPP = "draft_whatsapp";
export const DRAFT_WHATSAPP_TEXT_MAX = 4096;
const WINDOW_MS = 24 * 60 * 60 * 1000;

export const whatsappContactDraftTools = [
  {
    name: DRAFT_WHATSAPP,
    description:
      "Prepare a WhatsApp Business message to a contact who is routed to this bot. It creates a draft card in this bot's chat; nothing is sent until a person presses Send on that card. Use it when someone asks you in this chat to message a routed contact, including during routines. Pass the contact's phone number as to (E.164, for example +18095550123) and the message as text. Never use it to resend a message that was already delivered.",
    inputSchema: {
      type: "object",
      properties: {
        to: {
          type: "string",
          description: "The routed contact's phone number in E.164 form.",
        },
        text: { type: "string", description: "The message for the contact." },
      },
      required: ["to", "text"],
    },
  },
] as const;

const ArgsSchema = z
  .object({
    to: z.string().trim().min(1).max(64),
    text: z.string().trim().min(1).max(DRAFT_WHATSAPP_TEXT_MAX),
  })
  .strict();

export function businessWindowOpen(lastInboundAt: Date | null, now = Date.now()): boolean {
  return (
    !!lastInboundAt &&
    lastInboundAt.getTime() <= now + 60_000 &&
    lastInboundAt.getTime() > now - WINDOW_MS
  );
}

function messagingUserId(address: string): string {
  return `${createHash("sha256")
    .update(JSON.stringify([WHATSAPP_BUSINESS_PROVIDER, address]))
    .digest("hex")}-msg`;
}

export type RoutedContact =
  | {
      ok: true;
      installationId: string;
      phone: string;
      address: string;
      label: string | null;
    }
  | { ok: false; error: string };

/** The contact must have an enabled route to this bot, and the target organization must allow shared WhatsApp Business routing. */
export async function resolveRoutedContact(
  ctx: Pick<RunContext, "deps" | "bot">,
  to: string,
): Promise<RoutedContact> {
  const phone = normalizeWhatsAppPhone(to);
  if (!phone) return { ok: false, error: "to must be a phone number in E.164 form." };
  const prisma = ctx.deps.prisma;
  const routes = await runAsSystem("find WhatsApp Business routes for draft", () =>
    prisma.whatsAppBusinessRoute.findMany({
      where: { targetBotId: ctx.bot.id, senderPhone: phone, enabled: true },
      select: {
        installationId: true,
        label: true,
        targetSpaceId: true,
        installation: { select: { provider: true } },
        targetOrg: {
          select: {
            allowSharedWhatsappBusiness: true,
            sharedWhatsappBusinessApprovedAt: true,
          },
        },
        targetSpace: { select: { pausedAt: true, deletingAt: true } },
      },
    }),
  );
  const route = routes.find(
    (row) =>
      row.installation.provider === WHATSAPP_BUSINESS_PROVIDER &&
      row.targetSpaceId === ctx.bot.spaceId,
  );
  if (!route) {
    return {
      ok: false,
      error: `${phone} is not a contact routed to this bot on WhatsApp Business.`,
    };
  }
  if (
    !route.targetOrg.allowSharedWhatsappBusiness ||
    route.targetOrg.sharedWhatsappBusinessApprovedAt === null
  ) {
    return {
      ok: false,
      error: "WhatsApp Business routing is not enabled for this organization.",
    };
  }
  if (route.targetSpace.pausedAt || route.targetSpace.deletingAt || ctx.bot.archivedAt) {
    return { ok: false, error: "This bot cannot prepare WhatsApp drafts right now." };
  }
  return {
    ok: true,
    installationId: route.installationId,
    phone,
    address: `${route.installationId}:${phone.slice(1)}`,
    label: route.label,
  };
}

/** Finds the contact's WhatsApp Business identity on this bot, creating it (never contacted yet) when missing. */
async function contactIdentity(
  ctx: Pick<RunContext, "deps" | "bot">,
  contact: Extract<RoutedContact, { ok: true }>,
): Promise<{ id: string; lastInboundAt: Date | null } | { error: string }> {
  const prisma = ctx.deps.prisma;
  const where = {
    provider_address: { provider: WHATSAPP_BUSINESS_PROVIDER, address: contact.address },
  } as const;
  const check = (identity: { botId: string; spaceId: string; installationId: string | null }) =>
    identity.botId === ctx.bot.id &&
    identity.spaceId === ctx.bot.spaceId &&
    (identity.installationId ?? contact.installationId) === contact.installationId;
  const existing = await prisma.messagingIdentity.findUnique({ where });
  if (existing) {
    if (!check(existing)) {
      return { error: "This contact's WhatsApp conversation belongs to another bot." };
    }
    return { id: existing.id, lastInboundAt: existing.lastInboundAt };
  }
  const ownerTaken = await prisma.messagingIdentity.findUnique({
    where: { botId_userId: { botId: ctx.bot.id, userId: ctx.bot.userId } },
    select: { id: true },
  });
  let userId = ctx.bot.userId;
  if (ownerTaken) {
    userId = messagingUserId(contact.address);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) {
      await prisma.user
        .create({
          data: {
            id: userId,
            name: contact.label ?? `WhatsApp ${contact.phone.slice(-4)}`,
            email: `msg-${randomBytes(16).toString("hex")}@messaging.invalid`,
            emailVerified: false,
          },
        })
        .catch((error: unknown) => {
          if (!isUniqueViolation(error)) throw error;
        });
    }
  }
  try {
    const created = await prisma.messagingIdentity.create({
      data: {
        provider: WHATSAPP_BUSINESS_PROVIDER,
        address: contact.address,
        displayName: contact.label,
        dmThreadId: null,
        // Never contacted: the 24-hour window is closed until the contact writes.
        lastInboundAt: null,
        installationId: contact.installationId,
        userId,
        spaceId: ctx.bot.spaceId,
        botId: ctx.bot.id,
      },
    });
    return { id: created.id, lastInboundAt: null };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await prisma.messagingIdentity.findUnique({ where });
    if (!raced || !check(raced)) {
      return { error: "This contact's WhatsApp conversation belongs to another bot." };
    }
    return { id: raced.id, lastInboundAt: raced.lastInboundAt };
  }
}

export const WINDOW_CLOSED_WARNING =
  "The 24-hour WhatsApp window is closed: this contact has not written in the last 24 hours. WhatsApp will reject this message unless they write again first.";

async function draftWhatsApp(ctx: RunContext, call: ToolCall) {
  // Only the bot's own chat (owner or co-owner) and its routine runs may prepare drafts.
  // A message that arrived over WhatsApp or another shared channel never can.
  if (
    ctx.run.trigger === "messaging" ||
    ctx.source?.messagingChannelRun ||
    ctx.source?.nonOwnerMessagingRun
  ) {
    return call.finish({
      error:
        "WhatsApp drafts for routed contacts can only be prepared from this bot's own chat or its routines.",
    });
  }
  const parsed = ArgsSchema.safeParse(call.args);
  if (!parsed.success) return call.finish({ error: argsError(parsed.error) });
  const text = redactSecrets(parsed.data.text, ctx.secrets).trim();
  if (!text) return call.finish({ error: "text is required" });
  const contact = await resolveRoutedContact(ctx, parsed.data.to);
  if (!contact.ok) return call.finish({ error: contact.error });
  const identity = await contactIdentity(ctx, contact);
  if ("error" in identity) return call.finish({ error: identity.error });
  const windowOpen = businessWindowOpen(identity.lastInboundAt);
  const prisma = ctx.deps.prisma;
  const idempotencyKey = `draft-tool:${call.effectKey}`;
  const lane = { identityId: identity.id };
  const stored = await prisma.$transaction(async (tx) => {
    await lockLane(tx, lane);
    const existing = await tx.messagingOutbound.findUnique({
      where: { idempotencyKey },
      select: { id: true, status: true },
    });
    if (existing) return { id: existing.id, notification: null, duplicate: true };
    // Always a pending draft, whatever the installation's draft-only setting: this tool never sends.
    const row = await tx.messagingOutbound.create({
      data: {
        idempotencyKey,
        kind: "dm",
        identityId: identity.id,
        body: text,
        status: "draft",
      },
      select: { id: true },
    });
    const notification = await publishBusinessDraft(tx, row.id, {
      windowClosed: !windowOpen,
    });
    return { id: row.id, notification, duplicate: false };
  });
  if (stored.notification) {
    await ctx.deps.events
      ?.notify(stored.notification.threadId, stored.notification.seq)
      .catch(() => undefined);
  }
  return call.finish({
    draft_created: true,
    sent: false,
    to: contact.phone,
    status: "awaiting_approval",
    window_open: windowOpen,
    ...(windowOpen ? {} : { warning: WINDOW_CLOSED_WARNING }),
    note: "The draft is waiting for approval in this bot's chat. It is sent only when a person presses Send on the draft card.",
  });
}

export const whatsappContactDraftHandlers: ToolHandlers = {
  [DRAFT_WHATSAPP]: draftWhatsApp,
};

/** Whether this bot is the target of at least one enabled WhatsApp Business route. */
export async function botHasWhatsAppBusinessRoutes(
  prisma: RunContext["deps"]["prisma"],
  botId: string,
): Promise<boolean> {
  if (!prisma.whatsAppBusinessRoute?.count) return false;
  const count = await runAsSystem("check WhatsApp Business routes for bot", () =>
    prisma.whatsAppBusinessRoute.count({ where: { targetBotId: botId, enabled: true } }),
  ).catch(() => 0);
  return count > 0;
}
