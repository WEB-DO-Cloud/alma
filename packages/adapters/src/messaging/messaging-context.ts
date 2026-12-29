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
    if (!userId) return null;
    return prisma.messagingIdentity.findUnique({
      where: { botId_userId: { botId: bot.id, userId } },
      select: { id: true, provider: true, installationId: true },
    });
  };
  return {
    hasIdentity: async (
      bot: { id: string; userId: string; conversationMode: string },
      privateMemberUserId: string | null,
    ): Promise<boolean> => (await identityFor(bot, privateMemberUserId)) !== null,
    identityContext: async (
      bot: { id: string; userId: string; conversationMode: string },
      privateMemberUserId: string | null,
    ): Promise<{ hasIdentity: boolean; whatsappLinkedDraftOnly: boolean }> => {
      const identity = await identityFor(bot, privateMemberUserId);
      return {
        hasIdentity: identity !== null,
        whatsappLinkedDraftOnly: identity
          ? await linkedInstallationDraftOnly(prisma, identity)
          : false,
      };
    },
  };
}
