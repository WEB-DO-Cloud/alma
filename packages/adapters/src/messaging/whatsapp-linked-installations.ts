import { randomBytes } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  IsolationError,
  isUniqueViolation,
  organizationWhatsappLinkedApprovedForSpace,
  runAsSystem,
  setOrganizationWhatsappLinked,
  whatsappLinkedManagementForSpace,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { z } from "zod";
import type { WhatsAppLinkedGateway } from "./whatsapp-linked-gateway.js";
import {
  approvedLinkedPair,
  installationIdPattern,
  isAllContactsRecipient,
  LINKED_PROVIDER,
  phonePattern,
  recipientPattern,
} from "./whatsapp-linked-gateway.js";

const credentials = z.object({
  generation: z.string().regex(installationIdPattern),
  business: z.string().regex(phonePattern),
  recipient: z.string().regex(recipientPattern),
  userId: z.string().min(1),
  spaceId: z.string().min(1),
});
export type LinkedInstallation = z.infer<typeof credentials> & {
  id: string;
  userId: string;
  spaceId: string;
  botId: string;
  draftOnly: boolean;
};
export const linkedAddress = (id: string, recipient: string) => `${id}:${recipient}`;
export const linkedThread = (id: string, recipient: string) =>
  `${LINKED_PROVIDER}~${linkedAddress(id, recipient)}`;
export const linkedInboundHandle = (id: string, messageId: string, sender?: string) =>
  sender ? `${id}:${sender}:${messageId}` : `${id}:${messageId}`;

function parseLinkedContactHandle(handle: string, installationId: string): string | null {
  const prefix = `${installationId}:`;
  if (!handle.startsWith(prefix)) return null;
  const rest = handle.slice(prefix.length);
  if (!rest.startsWith("+")) return null;
  const colon = rest.indexOf(":");
  if (colon < 0) return null;
  const phone = rest.slice(0, colon);
  return phonePattern.test(phone) ? phone : null;
}

export function parseLinkedContactNonce(
  clientNonce: string | null | undefined,
  installationId: string,
): string | null {
  const prefix = `messaging:${LINKED_PROVIDER}:`;
  if (!clientNonce?.startsWith(prefix)) return null;
  return parseLinkedContactHandle(clientNonce.slice(prefix.length), installationId);
}

export function parseLinkedContactThread(threadId: string, installationId: string): string | null {
  const prefix = `${LINKED_PROVIDER}~${installationId}:`;
  if (!threadId.startsWith(prefix)) return null;
  const recipient = threadId.slice(prefix.length);
  return phonePattern.test(recipient) || isAllContactsRecipient(recipient) ? recipient : null;
}

/** Resolve the WhatsApp contact a linked-device reply belongs to from the originating inbound. */
export async function linkedReplyContact(
  prisma: PrismaClient,
  installationId: string,
  sourceMessageId: string | null,
): Promise<string | null> {
  let messageId = sourceMessageId;
  const visited = new Set<string>();
  for (let depth = 0; messageId && depth < 8; depth += 1) {
    if (visited.has(messageId)) return null;
    visited.add(messageId);
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: { clientNonce: true, runId: true },
    });
    const phone = parseLinkedContactNonce(message?.clientNonce, installationId);
    if (phone) return phone;
    if (!message?.runId) return null;
    const run = await prisma.run.findUnique({
      where: { id: message.runId },
      select: { sourceMessageId: true, delegatedFromRunId: true },
    });
    if (run?.sourceMessageId && run.sourceMessageId !== messageId) {
      messageId = run.sourceMessageId;
      continue;
    }
    if (!run?.delegatedFromRunId) return null;
    const origin = await prisma.run.findUnique({
      where: { id: run.delegatedFromRunId },
      select: { sourceMessageId: true },
    });
    messageId = origin?.sourceMessageId ?? null;
  }
  return null;
}

export async function linkedOutboundThread(
  prisma: PrismaClient,
  identity: { provider: string; address: string },
  sourceMessageId: string | null,
): Promise<string | null> {
  if (identity.provider !== LINKED_PROVIDER || !identity.address.endsWith(":*")) return null;
  const installationId = identity.address.slice(0, 32);
  const contact = await linkedReplyContact(prisma, installationId, sourceMessageId);
  if (!contact) throw new Error("WhatsApp linked reply refused");
  return linkedThread(installationId, contact);
}

/** True when this WhatsApp linked installation keeps automatic replies in ALMA. */
export async function linkedInstallationDraftOnly(
  prisma: PrismaClient,
  identity: { provider: string; installationId: string | null },
): Promise<boolean> {
  if (identity.provider !== LINKED_PROVIDER || !identity.installationId) return false;
  const installation = await prisma.messagingInstallation.findUnique({
    where: { id: identity.installationId },
    select: { draftOnly: true },
  });
  return installation?.draftOnly === true;
}

export class WhatsAppLinkedInstallations {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    readonly gateway: WhatsAppLinkedGateway,
  ) {}

  async access(actor: Pick<Actor, "spaceId" | "userId">) {
    const managed = await whatsappLinkedManagementForSpace(this.prisma, actor);
    return managed
      ? { manager: true as const, ...managed }
      : { manager: false as const, organizationId: null, approved: false };
  }

  private async requireManagement(actor: Pick<Actor, "spaceId" | "userId">) {
    const managed = await whatsappLinkedManagementForSpace(this.prisma, actor);
    if (!managed)
      throw new ClientError(
        "FORBIDDEN",
        "Only an organization owner or admin, or the Space owner, can manage Private QR pairing",
      );
    return managed;
  }

  async setEnabled(actor: Pick<Actor, "spaceId" | "userId">, enabled: boolean) {
    return setOrganizationWhatsappLinked(this.prisma, {
      userId: actor.userId,
      spaceId: actor.spaceId,
      enabled,
    });
  }

  private async pairAllowed(pair: {
    business: string;
    recipient: string;
    userId: string;
    spaceId: string;
  }) {
    if (!approvedLinkedPair(pair)) return false;
    if (this.gateway.allowed(pair)) return true;
    return organizationWhatsappLinkedApprovedForSpace(this.prisma, pair.spaceId);
  }

  async list(actor: Actor) {
    await this.requireManagement(actor);
    const rows = await runAsSystem("list linked WhatsApp installations", () =>
      this.prisma.messagingInstallation.findMany({
        where: { provider: LINKED_PROVIDER, spaceId: actor.spaceId, userId: actor.userId },
        include: { bot: { select: { name: true } } },
        orderBy: { id: "asc" },
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      business: row.workspaceName,
      botId: row.botId,
      botName: row.bot.name,
      draftOnly: row.draftOnly,
    }));
  }

  async load(id: string): Promise<LinkedInstallation | null> {
    if (!installationIdPattern.test(id)) return null;
    const row = await runAsSystem("load linked WhatsApp installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        include: {
          space: { select: { pausedAt: true, deletingAt: true } },
          bot: {
            select: { archivedAt: true, userId: true, spaceId: true, conversationMode: true },
          },
        },
      }),
    );
    if (
      !row ||
      row.provider !== LINKED_PROVIDER ||
      row.space.pausedAt ||
      row.space.deletingAt ||
      row.bot.archivedAt ||
      !["private", "shared"].includes(row.bot.conversationMode) ||
      row.bot.userId !== row.userId ||
      row.bot.spaceId !== row.spaceId
    )
      return null;
    const data = credentials.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
    if (
      data.business !== row.workspaceId ||
      data.userId !== row.userId ||
      data.spaceId !== row.spaceId
    )
      return null;
    if (!row.ownerAddress) {
      await runAsSystem("record linked WhatsApp owner address", () =>
        this.prisma.messagingInstallation.updateMany({
          where: { id, ownerAddress: null },
          data: { ownerAddress: data.business },
        }),
      );
    }
    const loaded = {
      ...data,
      id,
      userId: row.userId,
      spaceId: row.spaceId,
      botId: row.botId,
      draftOnly: row.draftOnly,
    };
    return (await this.pairAllowed(loaded)) ? loaded : null;
  }

  private async owned(actor: Actor, id: string) {
    const row = await this.load(id);
    if (!row || row.spaceId !== actor.spaceId || row.userId !== actor.userId)
      throw new IsolationError("WhatsApp connection not found");
    return row;
  }

  async start(actor: Actor, input: { business: string; recipient: string; botId: string }) {
    await this.requireManagement(actor);
    const pair = {
      business: input.business,
      recipient: input.recipient,
      userId: actor.userId,
      spaceId: actor.spaceId,
    };
    if (!(await this.pairAllowed(pair)))
      throw new ClientError("FORBIDDEN", "WhatsApp linked-device pairing is not authorized");
    const bot = await runAsSystem("resolve linked WhatsApp bot", () =>
      this.prisma.bot.findFirst({
        where: {
          id: input.botId,
          userId: actor.userId,
          spaceId: actor.spaceId,
          archivedAt: null,
          conversationMode: { in: ["private", "shared"] },
        },
        select: { id: true },
      }),
    );
    if (!bot) throw new IsolationError("Bot not found");
    const id = randomBytes(16).toString("hex");
    const generation = randomBytes(16).toString("hex");
    const sealed = await this.secrets.put(
      JSON.stringify({ ...pair, generation }),
      {
        operationId: id,
        traceId: id,
        userId: actor.userId,
        spaceId: actor.spaceId,
        signal: AbortSignal.timeout(10_000),
      },
      { recordId: id },
    );
    try {
      await runAsSystem("reserve linked WhatsApp installation", () =>
        this.prisma.$transaction(async (tx) => {
          await tx.messagingInstallation.create({
            data: {
              id,
              provider: LINKED_PROVIDER,
              workspaceId: pair.business,
              workspaceName: pair.business,
              userId: actor.userId,
              spaceId: actor.spaceId,
              botId: bot.id,
              ciphertext: sealed.ciphertext,
              ownerAddress: pair.business,
            },
          });
          // Reserve the owner/bot slot, never create a synthetic user or silently replace another link.
          await tx.messagingIdentity.create({
            data: {
              provider: LINKED_PROVIDER,
              address: linkedAddress(id, pair.recipient),
              installationId: id,
              userId: actor.userId,
              spaceId: actor.spaceId,
              botId: bot.id,
            },
          });
        }),
      );
    } catch (error) {
      await bestEffort(
        "discard unused linked credentials",
        this.secrets.delete(sealed.ciphertext, id),
      );
      if (isUniqueViolation(error))
        throw new ClientError("CONFLICT", "Business or bot is already linked");
      throw error;
    }
    // A failed start leaves a recoverable local reservation, visible in the list.
    return { id, status: await this.gateway.start(id, pair, generation) };
  }

  async status(actor: Actor, id: string) {
    await this.requireManagement(actor);
    const row = await this.owned(actor, id);
    return this.gateway.status(id, row.generation);
  }

  async reconnect(actor: Actor, id: string) {
    await this.requireManagement(actor);
    const row = await this.owned(actor, id);
    return this.gateway.start(id, row, row.generation);
  }

  async setDraftOnly(actor: Actor, id: string, draftOnly: boolean) {
    await this.requireManagement(actor);
    await this.owned(actor, id);
    await runAsSystem("set linked WhatsApp draft-only", () =>
      this.prisma.messagingInstallation.update({
        where: { id },
        data: { draftOnly },
      }),
    );
    return { draftOnly };
  }

  async remove(actor: Actor, id: string) {
    await this.requireManagement(actor);
    // Removal works even after authorization is withdrawn, without disclosing secrets.
    const row = await runAsSystem("find owned linked WhatsApp installation", () =>
      this.prisma.messagingInstallation.findFirst({
        where: { id, provider: LINKED_PROVIDER, userId: actor.userId, spaceId: actor.spaceId },
      }),
    );
    if (!row) throw new IsolationError("WhatsApp connection not found");
    const data = credentials.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
    await runAsSystem("remove linked WhatsApp installation", () =>
      this.prisma.messagingInstallation.delete({ where: { id } }),
    );
    // Local inbound and outbound are immediately denied even if remote logout is unavailable.
    try {
      await this.gateway.revoke(id, data.generation);
    } catch {
      return { remoteRevoked: false };
    } finally {
      await bestEffort(
        "delete linked WhatsApp credentials",
        this.secrets.delete(row.ciphertext, id),
      );
    }
    return { remoteRevoked: true };
  }

  async verifyInbound(row: LinkedInstallation, sentAt: Date) {
    return runAsSystem("verify linked WhatsApp sender", async () => {
      const changed = await this.prisma.messagingIdentity.updateMany({
        where: {
          provider: LINKED_PROVIDER,
          address: linkedAddress(row.id, row.recipient),
          installationId: row.id,
          userId: row.userId,
          spaceId: row.spaceId,
          botId: row.botId,
          verifiedAt: null,
        },
        data: { verifiedAt: sentAt, dmThreadId: linkedThread(row.id, row.recipient) },
      });
      if (changed.count) return true;
      return !!(await this.prisma.messagingIdentity.findFirst({
        where: {
          provider: LINKED_PROVIDER,
          address: linkedAddress(row.id, row.recipient),
          installationId: row.id,
          userId: row.userId,
          spaceId: row.spaceId,
          botId: row.botId,
          verifiedAt: { not: null },
        },
        select: { id: true },
      }));
    });
  }

  async lastInbound(row: LinkedInstallation) {
    const identity = await runAsSystem("check linked WhatsApp reply window", () =>
      this.prisma.messagingIdentity.findFirst({
        where: {
          provider: LINKED_PROVIDER,
          address: linkedAddress(row.id, row.recipient),
          installationId: row.id,
          userId: row.userId,
          spaceId: row.spaceId,
          botId: row.botId,
          verifiedAt: { not: null },
        },
        select: { lastInboundAt: true },
      }),
    );
    return identity?.lastInboundAt ?? null;
  }
}
