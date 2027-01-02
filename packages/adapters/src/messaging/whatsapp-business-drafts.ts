import type { Actor, MessageBlock } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  appendEventInTransaction,
  canViewBot,
  changeMessageBlocks,
  createThreadMessageInTransaction,
  lockRows,
  runAsSystem,
  runAsSystemInTransaction,
  storedMessageBlocks,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { linkedChatThread } from "../threads/linked-chat-thread.js";
import type { MessagingDeliveryDeps, OutboundLane } from "./messaging-outbound-queue.js";
import { fileArtifactId } from "./outbound-files.js";

export const BUSINESS_DRAFT_APPROVED = "WHATSAPP_DRAFT_APPROVED";
const PROVIDER = "whatsapp-business";

export type DraftRow = {
  identityId?: unknown;
  threadId?: unknown;
  sourceMessageId?: unknown;
  provider?: unknown;
};

export type DraftNotification = { threadId: string; seq: number };

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

export function businessInstallationId(identity: {
  installationId: string | null;
  address: string;
}): string {
  return identity.installationId ?? identity.address.split(":")[0] ?? "";
}

export async function businessIdentityDraftOnly(
  prisma: PrismaClient,
  identity: { provider: string; installationId: string | null; address: string },
): Promise<boolean> {
  if (identity.provider !== PROVIDER) return false;
  const installation = await runAsSystem("check WhatsApp Business draft-only mode", () =>
    prisma.messagingInstallation.findUnique({
      where: { id: businessInstallationId(identity) },
      select: { draftOnly: true },
    }),
  );
  return installation ? installation.draftOnly : true;
}

/** Every route, including the default and future ones, follows the installation's setting. */
export async function requiresBusinessDraft(
  tx: Prisma.TransactionClient,
  row: DraftRow,
): Promise<boolean> {
  const identityId = str(row.identityId);
  const threadId = str(row.threadId);
  const threaded = threadId?.startsWith(`${PROVIDER}~`) || row.provider === PROVIDER;
  if (!identityId && !threaded) return false;
  // Partial test doubles for other providers may not define these models.
  if (!tx.messagingIdentity?.findUnique) return false;
  const identity = identityId
    ? await tx.messagingIdentity.findUnique({ where: { id: identityId } })
    : null;
  if (identity?.provider !== PROVIDER && !threaded) return false;
  return runAsSystemInTransaction(tx, "check WhatsApp Business draft-only mode", async () => {
    const installationId =
      identity?.provider === PROVIDER
        ? businessInstallationId(identity)
        : (threadId?.slice(PROVIDER.length + 1).split(":")[0] ?? "");
    const installation = await tx.messagingInstallation.findUnique({
      where: { id: installationId },
      select: { draftOnly: true, provider: true },
    });
    return installation ? installation.draftOnly : true;
  });
}

function plainText(blocks: unknown): string {
  if (!Array.isArray(blocks)) return "";
  return blocks
    .flatMap((block: unknown) => {
      if (
        block &&
        typeof block === "object" &&
        "kind" in block &&
        block.kind === "text" &&
        "text" in block &&
        typeof block.text === "string"
      )
        return [block.text];
      return [];
    })
    .join("\n")
    .slice(0, 1500);
}

/** Puts an approval card in the chat of the bot that owns this conversation. */
export async function publishBusinessDraft(
  tx: Prisma.TransactionClient,
  outboundId: string,
  options: { windowClosed?: boolean } = {},
): Promise<DraftNotification | null> {
  return runAsSystemInTransaction(tx, "publish WhatsApp Business draft", async () => {
    const row = await tx.messagingOutbound.findUnique({ where: { id: outboundId } });
    if (!row) return null;
    const identity = row.identityId
      ? await tx.messagingIdentity.findUnique({ where: { id: row.identityId } })
      : null;
    const source = row.sourceMessageId
      ? await tx.message.findUnique({
          where: { id: row.sourceMessageId },
          select: {
            botId: true,
            thread: { select: { botId: true, externalConversation: { select: { botId: true } } } },
            runId: true,
          },
        })
      : null;
    const scopedInstallation = row.threadId?.startsWith(`${PROVIDER}~`)
      ? await tx.messagingInstallation.findUnique({
          where: { id: row.threadId.slice(PROVIDER.length + 1).split(":")[0] ?? "" },
          select: { botId: true },
        })
      : null;
    const run = source?.runId
      ? await tx.run.findUnique({
          where: { id: source.runId },
          select: { botId: true, sourceMessage: { select: { blocks: true } } },
        })
      : null;
    const botId =
      identity?.botId ??
      run?.botId ??
      source?.botId ??
      source?.thread.botId ??
      source?.thread.externalConversation?.botId ??
      scopedInstallation?.botId;
    if (!botId) return null;
    const bot = await tx.bot.findUnique({
      where: { id: botId },
      select: { id: true, spaceId: true, userId: true },
    });
    if (!bot) return null;
    const chat = await linkedChatThread(tx, {
      spaceId: bot.spaceId,
      userId: bot.userId,
      botId: bot.id,
    });
    if (!chat) return null;
    await lockRows(tx, { threads: chat.id });
    const clientNonce = `whatsapp-business-draft:${row.id}`;
    const existing = await tx.message.findUnique({
      where: { threadId_clientNonce: { threadId: chat.id, clientNonce } },
      select: { id: true },
    });
    if (existing) return null;
    const phone = identity
      ? identity.address.slice(identity.address.indexOf(":") + 1).replace(/^\+/, "")
      : (row.threadId?.split(":").at(-1) ?? "").replace(/^\+/, "");
    const number = phone ? `+${phone}` : "";
    const recipient = identity?.displayName ? `${identity.displayName} (${number})` : number;
    const incoming = plainText(run?.sourceMessage?.blocks);
    const fileId = fileArtifactId(row.idempotencyKey);
    const file = fileId
      ? await tx.artifact.findFirst({
          where: { id: fileId, spaceId: bot.spaceId },
          select: { name: true },
        })
      : null;
    const attachment = fileId ? (file?.name ?? "Attachment") : undefined;
    const windowClosed = options.windowClosed === true;
    const draft = {
      outboundId: row.id,
      identityId: row.identityId,
      botId: bot.id,
      spaceId: bot.spaceId,
      recipient,
      ...(incoming ? { incoming } : {}),
      ...(windowClosed ? { windowClosed: true } : {}),
      body: row.body,
      ...(attachment ? { attachment } : {}),
      status: "pending" as const,
    };
    const block: MessageBlock = {
      kind: "card",
      lines: [
        { k: "WhatsApp", v: recipient },
        ...(incoming ? [{ k: "Message", v: incoming }] : []),
        ...(windowClosed
          ? [
              {
                k: "Warning",
                v: "The 24-hour WhatsApp window is closed. WhatsApp will reject this message unless the contact writes again.",
              },
            ]
          : []),
        {
          k: "Draft awaiting approval",
          v: attachment ? `${attachment} ${row.body}`.trim() : row.body,
        },
      ],
      whatsappBusinessDraft: draft,
    };
    const created = await createThreadMessageInTransaction(tx, {
      threadId: chat.id,
      role: "bot",
      botId: bot.id,
      blocks: [block],
      clientNonce,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: bot.spaceId,
      threadId: chat.id,
      botId: bot.id,
      type: "thread.message.created",
      payload: {
        messageId: created.id,
        seq: created.seq,
        role: "bot",
        botId: bot.id,
        blocks: [block],
      },
    });
    return { threadId: chat.id, seq: event.seq };
  });
}

export type BusinessDraftDecision = {
  messageId: string;
  action: "send" | "discard";
  body?: string | undefined;
};

export async function decideBusinessDraft(
  deps: Pick<MessagingDeliveryDeps, "prisma" | "events"> & {
    lockLane: (tx: Prisma.TransactionClient, lane: OutboundLane) => Promise<unknown>;
    enqueue: (tx: Prisma.TransactionClient, outboundId: string) => Promise<unknown>;
  },
  actor: Pick<Actor, "spaceId" | "userId">,
  input: BusinessDraftDecision,
): Promise<{ lane: OutboundLane | null; status: "approved" | "discarded" }> {
  const result = await runAsSystem("decide WhatsApp Business draft", () =>
    deps.prisma.$transaction(async (tx) => {
      const initial = await tx.message.findUnique({ where: { id: input.messageId } });
      const initialBlock =
        initial &&
        storedMessageBlocks(initial).find(
          (block): block is Extract<MessageBlock, { kind: "card" }> =>
            block.kind === "card" && Boolean(block.whatsappBusinessDraft),
        );
      const draft = initialBlock?.whatsappBusinessDraft;
      if (!initial || !draft || draft.spaceId !== actor.spaceId)
        throw new ClientError("NOT_FOUND", "WhatsApp draft not found");
      const bot = await tx.bot.findUnique({
        where: { id: draft.botId },
        select: { id: true, userId: true, spaceId: true, archivedAt: true },
      });
      const thread = await tx.thread.findUnique({
        where: { id: initial.threadId },
        select: { spaceId: true, botId: true, memberBotId: true, memberUserId: true },
      });
      if (
        !bot ||
        bot.spaceId !== actor.spaceId ||
        !thread ||
        thread.spaceId !== actor.spaceId ||
        (thread.botId !== bot.id && thread.memberBotId !== bot.id) ||
        (thread.memberUserId && thread.memberUserId !== actor.userId) ||
        initial.clientNonce !== `whatsapp-business-draft:${draft.outboundId}`
      )
        throw new ClientError("NOT_FOUND", "WhatsApp draft not found");
      const membership = await depsMember(tx, actor);
      if (
        (bot.userId !== actor.userId && !membership) ||
        !(await canViewBot(tx, actor, bot.id)) ||
        (bot.userId !== actor.userId &&
          (membership?.role === "viewer" || membership?.role === "read_only"))
      )
        throw new ClientError("FORBIDDEN", "You cannot approve this WhatsApp draft");

      const row = await tx.messagingOutbound.findUnique({ where: { id: draft.outboundId } });
      if (!row) throw new ClientError("NOT_FOUND", "WhatsApp draft not found");
      const lane: OutboundLane | null = row.identityId
        ? { identityId: row.identityId }
        : row.threadId
          ? { identityId: null, threadId: row.threadId }
          : null;
      if (lane) await deps.lockLane(tx, lane);
      await lockRows(tx, { threads: initial.threadId });

      let body = row.body;
      if (input.action === "send") {
        if (bot.archivedAt) throw new ClientError("CONFLICT", "This bot is archived");
        if (row.identityId !== draft.identityId)
          throw new ClientError("CONFLICT", "The recipient of this draft changed");
        if (row.identityId) {
          const identity = await tx.messagingIdentity.findUnique({ where: { id: row.identityId } });
          if (
            !identity ||
            identity.provider !== PROVIDER ||
            identity.botId !== bot.id ||
            identity.spaceId !== actor.spaceId
          )
            throw new ClientError("CONFLICT", "The recipient of this draft changed");
        }
        if (!fileArtifactId(row.idempotencyKey)) {
          body = (input.body ?? row.body).trim();
          if (!body || body.length > 4096)
            throw new ClientError("BAD_REQUEST", "Write a message of 1 to 4096 characters");
        }
      }
      const status = input.action === "send" ? ("approved" as const) : ("discarded" as const);
      const updated = await tx.messagingOutbound.updateMany({
        where: { id: row.id, status: "draft" },
        data:
          input.action === "send"
            ? {
                status: "pending",
                body,
                deliveryErrorCode: BUSINESS_DRAFT_APPROVED,
                claimedAt: null,
              }
            : { status: "discarded", claimedAt: null },
      });
      if (updated.count !== 1)
        throw new ClientError("CONFLICT", "This WhatsApp draft is no longer waiting for approval");
      if (input.action === "send") await deps.enqueue(tx, row.id);
      const current = await tx.message.findUniqueOrThrow({ where: { id: initial.id } });
      const changed = changeMessageBlocks(current, (block) =>
        block.kind === "card" && block.whatsappBusinessDraft
          ? {
              ...block,
              lines: block.lines.map((line) =>
                line.k === "Draft awaiting approval"
                  ? {
                      k: status === "approved" ? "Approved" : "Discarded",
                      v: block.whatsappBusinessDraft?.attachment ?? body,
                    }
                  : line,
              ),
              whatsappBusinessDraft: { ...block.whatsappBusinessDraft, body, status },
            }
          : block,
      );
      let notification: DraftNotification | null = null;
      if (changed) {
        await tx.message.update({ where: { id: initial.id }, data: { blocks: changed.stored } });
        const event = await appendEventInTransaction(tx, {
          spaceId: actor.spaceId,
          threadId: initial.threadId,
          botId: bot.id,
          type: "thread.message.updated",
          payload: { messageId: initial.id, role: "bot", blocks: changed.blocks },
        });
        notification = { threadId: initial.threadId, seq: event.seq };
      }
      return { lane: input.action === "send" ? lane : null, status, notification };
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );
  if (result.notification)
    await deps.events.notify(result.notification.threadId, result.notification.seq).catch(() => {});
  return { lane: result.lane, status: result.status };
}

function depsMember(tx: Prisma.TransactionClient, actor: Pick<Actor, "spaceId" | "userId">) {
  return tx.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    select: { role: true },
  });
}

/** Shows a previously held reply for approval again, reusing its card if it already had one. */
export async function republishBusinessDraft(
  tx: Prisma.TransactionClient,
  outboundId: string,
): Promise<DraftNotification | null> {
  const previous = await tx.message.findFirst({
    where: { clientNonce: `whatsapp-business-draft:${outboundId}` },
    include: { thread: { select: { spaceId: true } } },
  });
  if (!previous) return publishBusinessDraft(tx, outboundId);
  await lockRows(tx, { threads: previous.threadId });
  const current = await tx.message.findUniqueOrThrow({ where: { id: previous.id } });
  const changed = changeMessageBlocks(current, (block) =>
    block.kind === "card" && block.whatsappBusinessDraft
      ? {
          ...block,
          lines: [
            { k: "WhatsApp", v: block.whatsappBusinessDraft.recipient },
            ...(block.whatsappBusinessDraft.incoming
              ? [{ k: "Message", v: block.whatsappBusinessDraft.incoming }]
              : []),
            ...(block.whatsappBusinessDraft.windowClosed
              ? [
                  {
                    k: "Warning",
                    v: "The 24-hour WhatsApp window is closed. WhatsApp will reject this message unless the contact writes again.",
                  },
                ]
              : []),
            {
              k: "Draft awaiting approval",
              v: block.whatsappBusinessDraft.attachment ?? block.whatsappBusinessDraft.body,
            },
          ],
          whatsappBusinessDraft: { ...block.whatsappBusinessDraft, status: "pending" as const },
        }
      : block,
  );
  if (!changed) return null;
  await tx.message.update({ where: { id: current.id }, data: { blocks: changed.stored } });
  const draft = changed.blocks.find(
    (block): block is Extract<MessageBlock, { kind: "card" }> =>
      block.kind === "card" && Boolean(block.whatsappBusinessDraft),
  )?.whatsappBusinessDraft;
  if (!draft) return null;
  const event = await appendEventInTransaction(tx, {
    spaceId: previous.thread.spaceId,
    threadId: previous.threadId,
    botId: draft.botId,
    type: "thread.message.updated",
    payload: { messageId: current.id, role: "bot", blocks: changed.blocks },
  });
  return { threadId: previous.threadId, seq: event.seq };
}
