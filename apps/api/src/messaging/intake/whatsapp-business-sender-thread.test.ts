import { assertBotChatOpen } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import {
  isWhatsAppBusinessSenderThread,
  whatsappBusinessSenderThread,
  whatsappBusinessSenderThreadId,
} from "./direct-intake.js";

type StoredConversation = {
  id: string;
  provider: string;
  workspaceId: string;
  externalKey: string;
  conversationId: string;
  displayName: string | null;
  spaceId: string;
  botId: string;
  userId: string;
};

type StoredThread = {
  id: string;
  spaceId: string;
  userId: string;
  botId: string | null;
  memberBotId: string | null;
  memberUserId: string | null;
  externalConversationId: string | null;
};

function createFakeStore(
  bots: Record<string, { conversationMode: "shared" | "private"; userId: string }>,
) {
  const conversations = new Map<string, StoredConversation>();
  const threads = new Map<string, StoredThread>();
  let nextConv = 1;

  const keyOf = (k: { provider: string; workspaceId: string; externalKey: string }) =>
    `${k.provider}:${k.workspaceId}:${k.externalKey}`;

  const prisma = {
    bot: {
      async findUnique({ where }: { where: { id: string } }) {
        const bot = bots[where.id];
        return bot ? { userId: bot.userId } : null;
      },
    },
    externalConversation: {
      async findUnique({
        where,
      }: {
        where: {
          provider_workspaceId_externalKey: {
            provider: string;
            workspaceId: string;
            externalKey: string;
          };
        };
      }) {
        const conv = conversations.get(keyOf(where.provider_workspaceId_externalKey));
        if (!conv) return null;
        const thread = [...threads.values()].find((t) => t.externalConversationId === conv.id);
        return {
          ...conv,
          thread: thread ? { id: thread.id, userId: thread.userId } : null,
        };
      },
      async create({ data }: { data: Omit<StoredConversation, "id"> }) {
        const k = keyOf(data);
        if (conversations.has(k)) throw new Error("Unique constraint failed");
        const conv: StoredConversation = { id: `ec-${nextConv++}`, ...data };
        conversations.set(k, conv);
        return conv;
      },
      async update({
        where,
        data,
      }: {
        where: { id: string };
        data: { spaceId: string; botId: string; userId: string };
      }) {
        for (const conv of conversations.values()) {
          if (conv.id === where.id) {
            conv.spaceId = data.spaceId;
            conv.botId = data.botId;
            conv.userId = data.userId;
            return conv;
          }
        }
        throw new Error("Conversation not found");
      },
    },
    thread: {
      async findUnique({ where }: { where: { id: string } }) {
        const t = threads.get(where.id);
        if (!t) return null;
        const conv = t.externalConversationId
          ? ([...conversations.values()].find((c) => c.id === t.externalConversationId) ?? null)
          : null;
        return {
          ...t,
          bot: t.botId ? (bots[t.botId] ?? null) : null,
          memberBot: t.memberBotId ? (bots[t.memberBotId] ?? null) : null,
          externalConversation: conv
            ? { provider: conv.provider, spaceId: conv.spaceId, botId: conv.botId }
            : null,
        };
      },
      async create({
        data,
      }: {
        data: {
          id: string;
          spaceId: string;
          userId: string;
          externalConversationId: string;
        };
      }) {
        if (threads.has(data.id)) throw new Error("Unique constraint failed");
        const row: StoredThread = {
          id: data.id,
          spaceId: data.spaceId,
          userId: data.userId,
          botId: null,
          memberBotId: null,
          memberUserId: null,
          externalConversationId: data.externalConversationId,
        };
        threads.set(row.id, row);
        return row;
      },
      async update({
        where,
        data,
      }: {
        where: { id: string };
        data: { spaceId: string; userId?: string };
      }) {
        const t = threads.get(where.id);
        if (!t) throw new Error("Thread not found");
        t.spaceId = data.spaceId;
        if (data.userId) t.userId = data.userId;
        return t;
      },
    },
  };

  return { prisma, conversations, threads };
}

describe("WhatsApp Business sender threads", () => {
  it("gives each sender identity its own stable thread id", () => {
    const a = whatsappBusinessSenderThreadId("cmycj75pe000z02qdc1adtxl1");
    const b = whatsappBusinessSenderThreadId("cmyczanwx001u02qdgppb88hg");
    expect(a).toBe("wabusiness-cmycj75pe000z02qdc1adtxl1");
    expect(a).not.toBe(b);
    expect(whatsappBusinessSenderThreadId("cmycj75pe000z02qdc1adtxl1")).toBe(a);
  });

  it("creates per-sender external-conversation threads accepted by shared ALMA default bot", async () => {
    const ALMA_SPACE = "842b82daea2f6a4feb5eebea63df446f";
    const ALMA_BOT = "cmy1hlq2o8gtx86fohtz6opb0";
    const INSTALLATION = "786032efb14c40d60e9c5a51c25154bf";
    const store = createFakeStore({
      [ALMA_BOT]: { conversationMode: "shared", userId: "damien-owner" },
    });

    const first = await whatsappBusinessSenderThread(store.prisma as never, {
      id: "id-sender-1",
      spaceId: ALMA_SPACE,
      userId: "owner-user-1",
      botId: ALMA_BOT,
      installationId: INSTALLATION,
      displayName: "First Lead",
    });
    const second = await whatsappBusinessSenderThread(store.prisma as never, {
      id: "id-sender-2",
      spaceId: ALMA_SPACE,
      userId: "synthetic-sender-2-msg",
      botId: ALMA_BOT,
      installationId: INSTALLATION,
      displayName: "Ysmael Lino",
    });

    expect(first.id).toBe("wabusiness-id-sender-1");
    expect(second.id).toBe("wabusiness-id-sender-2");
    expect(first.id).not.toBe(second.id);

    for (const threadId of [first.id, second.id]) {
      const row = store.threads.get(threadId);
      expect(row?.externalConversationId).toBeTruthy();
      expect(row?.botId).toBeNull();
      expect(row?.memberBotId).toBeNull();
      await expect(assertBotChatOpen(store.prisma as never, threadId)).resolves.toBeUndefined();
      await expect(
        isWhatsAppBusinessSenderThread(store.prisma as never, {
          threadId,
          spaceId: ALMA_SPACE,
          botId: ALMA_BOT,
        }),
      ).resolves.toBe(true);
    }

    // Reusing the same sender returns the existing thread id without creating a duplicate.
    const secondAgain = await whatsappBusinessSenderThread(store.prisma as never, {
      id: "id-sender-2",
      spaceId: ALMA_SPACE,
      userId: "synthetic-sender-2-msg",
      botId: ALMA_BOT,
      installationId: INSTALLATION,
      displayName: "Ysmael Lino",
    });
    expect(secondAgain.id).toBe(second.id);
    expect(store.threads.size).toBe(2);
  });

  it("isolates a routed sender on the shared NAHĀRA bot from ALMA default", async () => {
    const ALMA_SPACE = "842b82daea2f6a4feb5eebea63df446f";
    const ALMA_BOT = "cmy1hlq2o8gtx86fohtz6opb0";
    const NAHARA_SPACE = "9631d862321436a959ef4594fa585d70";
    const NAHARA_BOT = "cmy0t18dbvoz5mb3yz4g5kt8e";
    const INSTALLATION = "786032efb14c40d60e9c5a51c25154bf";
    const store = createFakeStore({
      [ALMA_BOT]: { conversationMode: "shared" },
      [NAHARA_BOT]: { conversationMode: "shared", userId: "edgar-approver" },
    });

    const naharaThread = await whatsappBusinessSenderThread(store.prisma as never, {
      id: "id-nahara-18099198808",
      spaceId: NAHARA_SPACE,
      userId: "GEASE04LYEpglHK5vE9cdBVWBWzzcmmU",
      botId: NAHARA_BOT,
      installationId: INSTALLATION,
      displayName: "NAHĀRA Contact",
    });

    expect(naharaThread.id).toBe("wabusiness-id-nahara-18099198808");
    await expect(
      assertBotChatOpen(store.prisma as never, naharaThread.id),
    ).resolves.toBeUndefined();
    await expect(
      isWhatsAppBusinessSenderThread(store.prisma as never, {
        threadId: naharaThread.id,
        spaceId: NAHARA_SPACE,
        botId: NAHARA_BOT,
      }),
    ).resolves.toBe(true);
    // Cross-org claim against ALMA must fail.
    await expect(
      isWhatsAppBusinessSenderThread(store.prisma as never, {
        threadId: naharaThread.id,
        spaceId: ALMA_SPACE,
        botId: ALMA_BOT,
      }),
    ).resolves.toBe(false);
  });
});
