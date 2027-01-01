import { GUEST_ROLE } from "../billing/billing.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";

type MailboxAccessDb = Pick<PrismaClient, "bot"> | Prisma.TransactionClient;

/**
 * ALMA layer: the bot's own mailbox is available to the bot's owner and to people who belong to
 * the bot's Space or its organization, never to guests or people outside it.
 */
export async function canUseBotMailbox(
  db: MailboxAccessDb,
  input: { botId: string; userId: string },
): Promise<boolean> {
  return runAsSystem("check who may use a bot mailbox", async () => {
    if (typeof db.bot?.findUnique !== "function") return false;
    const bot = await db.bot.findUnique({
      where: { id: input.botId },
      select: {
        userId: true,
        space: {
          select: {
            deletingAt: true,
            memberships: {
              where: { userId: input.userId },
              select: { member: { select: { role: true } } },
              take: 1,
            },
            organization: {
              select: {
                members: {
                  where: { userId: input.userId },
                  select: { role: true },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });
    if (!bot || bot.space.deletingAt) return false;
    if (bot.userId === input.userId) return true;
    const spaceRole = bot.space.memberships[0]?.member.role;
    if (spaceRole && spaceRole !== GUEST_ROLE) return true;
    const organizationRole = bot.space.organization.members[0]?.role;
    return Boolean(organizationRole && organizationRole !== GUEST_ROLE);
  });
}
