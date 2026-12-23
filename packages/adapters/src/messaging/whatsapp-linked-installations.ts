import { randomBytes } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError, isUniqueViolation, runAsSystem } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { z } from "zod";
import type { WhatsAppLinkedGateway } from "./whatsapp-linked-gateway.js";
import { installationIdPattern, LINKED_PROVIDER, phonePattern } from "./whatsapp-linked-gateway.js";

const credentials = z.object({
  generation: z.string().regex(installationIdPattern),
  business: z.string().regex(phonePattern),
  recipient: z.string().regex(phonePattern),
});
export type LinkedInstallation = z.infer<typeof credentials> & {
  id: string;
  userId: string;
  spaceId: string;
  botId: string;
};
export const linkedAddress = (id: string, recipient: string) => `${id}:${recipient}`;
export const linkedThread = (id: string, recipient: string) =>
  `${LINKED_PROVIDER}~${linkedAddress(id, recipient)}`;

export class WhatsAppLinkedInstallations {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    readonly gateway: WhatsAppLinkedGateway,
  ) {}

  async list(actor: Actor) {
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
      row.bot.conversationMode !== "private" ||
      row.bot.userId !== row.userId ||
      row.bot.spaceId !== row.spaceId
    )
      return null;
    const data = credentials.parse(JSON.parse(await this.secrets.load(row.ciphertext, id)));
    const loaded = { ...data, id, userId: row.userId, spaceId: row.spaceId, botId: row.botId };
    return this.gateway.allowed(loaded) ? loaded : null;
  }

  private async owned(actor: Actor, id: string) {
    const row = await this.load(id);
    if (!row || row.spaceId !== actor.spaceId || row.userId !== actor.userId)
      throw new IsolationError("WhatsApp connection not found");
    return row;
  }

  async start(actor: Actor, input: { business: string; recipient: string; botId: string }) {
    const pair = {
      business: input.business,
      recipient: input.recipient,
      userId: actor.userId,
      spaceId: actor.spaceId,
    };
    if (!this.gateway.allowed(pair))
      throw new ClientError("FORBIDDEN", "WhatsApp linked-device pairing is not authorized");
    const bot = await runAsSystem("resolve linked WhatsApp bot", () =>
      this.prisma.bot.findFirst({
        where: {
          id: input.botId,
          userId: actor.userId,
          spaceId: actor.spaceId,
          archivedAt: null,
          conversationMode: "private",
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
    const row = await this.owned(actor, id);
    return this.gateway.status(id, row.generation);
  }

  async reconnect(actor: Actor, id: string) {
    const row = await this.owned(actor, id);
    return this.gateway.start(id, row, row.generation);
  }

  async remove(actor: Actor, id: string) {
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
