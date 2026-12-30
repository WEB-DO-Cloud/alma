import type { PrismaClient } from "@rakazo/db";
import { isPrivateBot } from "@rakazo/db";
import { linkedInstallationDraftOnly } from "./whatsapp-linked-installations.js";

/**
 * Executor dep answering "does this chat reach a chat app?" — one indexed query
 * per run, and none when the messaging surface is absent.
 */
export function createMessagingContextLoader(prisma: PrismaClient) {
  const identityFor = async (
    bot: { id: string; userId: string; conversationMode: string },
    privateMemberUserId: string | null,
  ) => {
    // A private bot's shared chat belongs to no one's chat app.
    const userId = privateMemberUserId ?? (isPrivateBot(bot) ? null : bot.userId);
    if (userId) {
      const identity = await prisma.messagingIdentity.findUnique({
        where: { botId_userId: { botId: bot.id, userId } },
        select: { id: true, provider: true, installationId: true },
      });
      if (identity) return identity;
    }
    // Linked WhatsApp is bound to the bot owner. A private-bot chat that missed the
    // identity row still has that installation, and the owner must be told it is connected.
    if (privateMemberUserId && privateMemberUserId !== bot.userId) return null;
    const installation = await prisma.messagingInstallation.findFirst({
      where: { botId: bot.id, userId: bot.userId, provider: "whatsapp-linked" },
      select: { id: true },
    });
    return installation
      ? { id: installation.id, provider: "whatsapp-linked", installationId: installation.id }
      : null;
  };
  return {
    hasIdentity: async (
      bot: { id: string; userId: string; conversationMode: string },
      privateMemberUserId: string | null,
    ): Promise<boolean> => (await identityFor(bot, privateMemberUserId)) !== null,
    identityContext: async (
      bot: { id: string; userId: string; conversationMode: string },
      privateMemberUserId: string | null,
    ): Promise<{
      hasIdentity: boolean;
      whatsappLinked: boolean;
      whatsappLinkedDraftOnly: boolean;
      whatsappSend: boolean;
    }> => {
      const identity = await identityFor(bot, privateMemberUserId);
      const whatsappLinked = identity?.provider === "whatsapp-linked";
      return {
        hasIdentity: identity !== null,
        whatsappLinked,
        whatsappLinkedDraftOnly: identity
          ? await linkedInstallationDraftOnly(prisma, identity)
          : false,
        whatsappSend:
          whatsappLinked ||
          identity?.provider === "whatsapp" ||
          identity?.provider === "whatsapp-business",
      };
    },
  };
}
