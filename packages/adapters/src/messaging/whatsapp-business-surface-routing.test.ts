import { createHmac } from "node:crypto";
import type { MessagingInboundEvent, SecretStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { WhatsAppBusinessInstallations } from "./whatsapp-business-installations.js";
import { WhatsAppBusinessMessagingSurface } from "./whatsapp-business-surface.js";

const almaActor: Actor = {
  spaceId: "space-alma",
  userId: "user-damien",
  email: "damien@calvignac.com",
  isDeploymentOwner: false,
};

function createMultiOrgStore() {
  const secretsMap = new Map<string, string>();
  let seq = 0;
  const secrets: SecretStore = {
    describe: () => ({
      id: "mem",
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { rotate: false },
    }),
    put: async (value) => {
      const ref = `ref-${++seq}`;
      secretsMap.set(ref, value);
      return { id: ref, ref, ciphertext: ref, keyVersion: "v1" };
    },
    load: async (ref) => {
      const val = secretsMap.get(ref);
      if (!val) throw new Error(`Missing secret ${ref}`);
      return val;
    },
    isRemote: () => false,
    redact: (value: string) => value,
    onChange: () => () => {},
    start: async () => {},
    close: async () => {},
    delete: async (ref: string) => {
      secretsMap.delete(ref);
    },
  };

  type Org = {
    id: string;
    name: string;
    allowSharedWhatsappBusiness: boolean;
    sharedWhatsappBusinessApprovedAt: Date | null;
    sharedWhatsappBusinessApprovedByUserId: string | null;
  };
  type Space = {
    id: string;
    name: string;
    organizationId: string;
    pausedAt: Date | null;
    deletingAt: Date | null;
  };
  type Bot = {
    id: string;
    name: string;
    spaceId: string;
    userId: string;
    archivedAt: Date | null;
  };
  type Installation = {
    id: string;
    provider: string;
    workspaceId: string;
    workspaceName: string;
    spaceId: string;
    userId: string;
    botId: string;
    ciphertext: string;
    debounceMs: number;
    createdAt: Date;
  };
  type Route = {
    id: string;
    installationId: string;
    senderPhone: string;
    label: string | null;
    targetOrgId: string;
    targetSpaceId: string;
    targetBotId: string;
    enabled: boolean;
    createdByUserId: string;
    createdAt: Date;
    updatedAt: Date;
  };

  const orgs = new Map<string, Org>([
    [
      "org-alma",
      {
        id: "org-alma",
        name: "ALMA",
        allowSharedWhatsappBusiness: false,
        sharedWhatsappBusinessApprovedAt: null,
        sharedWhatsappBusinessApprovedByUserId: null,
      },
    ],
    [
      "org-nahara",
      {
        id: "org-nahara",
        name: "NAHĀRA",
        allowSharedWhatsappBusiness: false,
        sharedWhatsappBusinessApprovedAt: null,
        sharedWhatsappBusinessApprovedByUserId: null,
      },
    ],
    [
      "org-festival",
      {
        id: "org-festival",
        name: "Festival de Las Terrenas",
        allowSharedWhatsappBusiness: true,
        sharedWhatsappBusinessApprovedAt: new Date("2026-12-31T12:00:00Z"),
        sharedWhatsappBusinessApprovedByUserId: "user-digna",
      },
    ],
  ]);

  const spaces = new Map<string, Space>([
    [
      "space-alma",
      {
        id: "space-alma",
        name: "ALMA Sales",
        organizationId: "org-alma",
        pausedAt: null,
        deletingAt: null,
      },
    ],
    [
      "space-nahara",
      {
        id: "space-nahara",
        name: "NAHĀRA Hotel",
        organizationId: "org-nahara",
        pausedAt: null,
        deletingAt: null,
      },
    ],
    [
      "space-festival",
      {
        id: "space-festival",
        name: "Festival",
        organizationId: "org-festival",
        pausedAt: null,
        deletingAt: null,
      },
    ],
  ]);

  const bots = new Map<string, Bot>([
    [
      "bot-alma-sales",
      {
        id: "bot-alma-sales",
        name: "ALMA Sales",
        spaceId: "space-alma",
        userId: "user-damien",
        archivedAt: null,
      },
    ],
    [
      "bot-nahara",
      {
        id: "bot-nahara",
        name: "Nahara Bot",
        spaceId: "space-nahara",
        userId: "user-edgar",
        archivedAt: null,
      },
    ],
    [
      "bot-festival",
      {
        id: "bot-festival",
        name: "Festival Bot",
        spaceId: "space-festival",
        userId: "user-digna",
        archivedAt: null,
      },
    ],
  ]);

  const installations = new Map<string, Installation>();
  const routes = new Map<string, Route>();
  let routeSeq = 0;

  const prisma = {
    bot: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const bot of bots.values()) {
          if (where.id && bot.id !== where.id) continue;
          if (where.spaceId && bot.spaceId !== where.spaceId) continue;
          if (where.userId && bot.userId !== where.userId) continue;
          if (where.archivedAt === null && bot.archivedAt !== null) continue;
          const space = spaces.get(bot.spaceId)!;
          const spaceFilter = where.space as Record<string, unknown> | undefined;
          if (spaceFilter) {
            if (spaceFilter.organizationId && space.organizationId !== spaceFilter.organizationId)
              continue;
            if (spaceFilter.deletingAt === null && space.deletingAt !== null) continue;
            if (spaceFilter.pausedAt === null && space.pausedAt !== null) continue;
          }
          const org = orgs.get(space.organizationId)!;
          return {
            ...bot,
            space: {
              ...space,
              organization: org,
            },
          };
        }
        return null;
      }),
    },
    messagingInstallation: {
      findMany: vi.fn(async ({ where }: { where: { userId: string; spaceId: string } }) =>
        [...installations.values()]
          .filter((row) => row.userId === where.userId && row.spaceId === where.spaceId)
          .map((row) => ({ ...row, bot: { name: bots.get(row.botId)?.name ?? "" } })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = installations.get(where.id);
        if (!row) return null;
        const space = spaces.get(row.spaceId)!;
        return { ...row, space };
      }),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { provider: string; workspaceId: string; NOT?: { id: string } };
        }) =>
          [...installations.values()].find(
            (row) =>
              row.provider === where.provider &&
              row.workspaceId === where.workspaceId &&
              row.id !== where.NOT?.id,
          ) ?? null,
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { id: string };
          create: Omit<Installation, "createdAt">;
          update: Partial<Installation>;
        }) => {
          const current = installations.get(where.id);
          const next = current ? { ...current, ...update } : { ...create, createdAt: new Date() };
          installations.set(where.id, next);
          return next;
        },
      ),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        installations.delete(where.id);
      }),
    },
    whatsAppBusinessRoute: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { installationId_senderPhone: { installationId: string; senderPhone: string } };
        }) => {
          const key = `${where.installationId_senderPhone.installationId}::${where.installationId_senderPhone.senderPhone}`;
          const route = routes.get(key);
          if (!route) return null;
          return {
            ...route,
            targetOrg: orgs.get(route.targetOrgId)!,
            targetSpace: spaces.get(route.targetSpaceId)!,
            targetBot: bots.get(route.targetBotId)!,
          };
        },
      ),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const route of routes.values()) {
          if (where.installationId && route.installationId !== where.installationId) continue;
          if (where.targetSpaceId && route.targetSpaceId !== where.targetSpaceId) continue;
          if (where.enabled !== undefined && route.enabled !== where.enabled) continue;
          if (where.senderPhone && route.senderPhone !== where.senderPhone) continue;
          return {
            ...route,
            targetOrg: orgs.get(route.targetOrgId)!,
            targetSpace: spaces.get(route.targetSpaceId)!,
            targetBot: bots.get(route.targetBotId)!,
          };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where: { installationId: string } }) =>
        [...routes.values()]
          .filter((r) => r.installationId === where.installationId)
          .map((r) => ({
            ...r,
            targetOrg: orgs.get(r.targetOrgId)!,
            targetSpace: spaces.get(r.targetSpaceId)!,
            targetBot: bots.get(r.targetBotId)!,
          })),
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { installationId_senderPhone: { installationId: string; senderPhone: string } };
          create: Omit<Route, "id" | "createdAt" | "updatedAt">;
          update: Partial<Route>;
        }) => {
          const key = `${where.installationId_senderPhone.installationId}::${where.installationId_senderPhone.senderPhone}`;
          const existing = routes.get(key);
          const now = new Date();
          const saved: Route = existing
            ? { ...existing, ...update, updatedAt: now }
            : { ...create, id: `route-${++routeSeq}`, createdAt: now, updatedAt: now };
          routes.set(key, saved);
          return {
            ...saved,
            targetOrg: orgs.get(saved.targetOrgId)!,
            targetSpace: spaces.get(saved.targetSpaceId)!,
            targetBot: bots.get(saved.targetBotId)!,
          };
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string; installationId: string } }) => {
        for (const [key, route] of routes) {
          if (route.id === where.id && route.installationId === where.installationId) {
            routes.delete(key);
            return { count: 1 };
          }
        }
        return { count: 0 };
      }),
    },
    messagingIdentity: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };

  return { secrets, prisma, orgs, spaces, bots, installations, routes };
}

function signedWebhook(value: unknown, secret: string, installationId: string) {
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "waba-1", changes: [{ field: "messages", value }] }],
  });
  return new Request(
    `https://api.example.test/api/v1/messaging/webhook/whatsapp-business/${installationId}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`,
      },
      body: raw,
    },
  );
}

describe("WhatsApp Business shared number routing & cross-org isolation", () => {
  it("enforces target org opt-in, routes matched senders, falls back to default bot, and isolates outbound sends", async () => {
    const { secrets, prisma, orgs } = createMultiOrgStore();
    const store = new WhatsAppBusinessInstallations(
      prisma as never,
      secrets,
      "https://api.example.test",
    );
    const surface = new WhatsAppBusinessMessagingSurface(store);
    const inbound: MessagingInboundEvent[] = [];
    surface.onInbound(async (event) => {
      inbound.push(event);
    });

    const conn = await store.save(almaActor, {
      botId: "bot-alma-sales",
      displayPhone: "+1 829-428-7020",
      phoneNumberId: "100200300",
      accessToken: "token-alma",
      appSecret: "secret-alma",
      verifyToken: "verify-alma",
      debounceMs: 5000,
    });

    // 1. Cross-org route to NAHĀRA MUST be rejected before NAHĀRA opts in.
    await expect(
      store.upsertRoute(almaActor, {
        installationId: conn.id,
        senderPhone: "+1 809-919-8808",
        label: "Edgar - NAHĀRA",
        targetOrgId: "org-nahara",
        targetSpaceId: "space-nahara",
        targetBotId: "bot-nahara",
      }),
    ).rejects.toThrow("The target organization must enable shared WhatsApp Business routing first");

    // 2. NAHĀRA opts in; now bulk seeding routes for NAHĀRA and Festival succeeds.
    orgs.get("org-nahara")!.allowSharedWhatsappBusiness = true;
    orgs.get("org-nahara")!.sharedWhatsappBusinessApprovedAt = new Date();

    const seeded = await store.seedRoutes(almaActor, {
      installationId: conn.id,
      routes: [
        {
          senderPhone: "+1 809-919-8808",
          label: "Edgar - NAHĀRA",
          targetOrgId: "org-nahara",
          targetSpaceId: "space-nahara",
          targetBotId: "bot-nahara",
        },
        {
          senderPhone: "+18095551234",
          label: "Digna - Festival",
          targetOrgId: "org-festival",
          targetSpaceId: "space-festival",
          targetBotId: "bot-festival",
        },
      ],
    });
    expect(seeded).toHaveLength(2);
    expect(seeded[0]?.senderPhone).toBe("+18099198808");

    // 3. Matched sender (+18099198808) routes ONLY to NAHĀRA space/bot, never ALMA sales bot.
    const edgarResp = await surface.handleInstallationWebhook(
      "whatsapp-business",
      conn.id,
      signedWebhook(
        {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "+18294287020", phone_number_id: "100200300" },
          contacts: [{ profile: { name: "Edgar" }, wa_id: "18099198808" }],
          messages: [
            {
              from: "18099198808",
              id: "wamid.edgar1",
              timestamp: "1735680000",
              text: { body: "Check hotel bookings" },
              type: "text",
            },
          ],
        },
        "secret-alma",
        conn.id,
      ),
    );
    expect(edgarResp?.status).toBe(200);
    expect(inbound).toHaveLength(1);
    expect(inbound[0]).toMatchObject({
      type: "message",
      installationSpaceId: "space-nahara",
      installationBotId: "bot-nahara",
      installationUserId: "user-edgar",
      debounceMs: 5000,
      content: "Check hotel bookings",
    });

    // 4. Unmatched sender routes to default bot (ALMA Sales).
    const leadResp = await surface.handleInstallationWebhook(
      "whatsapp-business",
      conn.id,
      signedWebhook(
        {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "+18294287020", phone_number_id: "100200300" },
          contacts: [{ profile: { name: "New Lead" }, wa_id: "18097770000" }],
          messages: [
            {
              from: "18097770000",
              id: "wamid.lead1",
              timestamp: "1735680005",
              text: { body: "Hola, quiero información de ALMA" },
              type: "text",
            },
          ],
        },
        "secret-alma",
        conn.id,
      ),
    );
    expect(leadResp?.status).toBe(200);
    expect(inbound).toHaveLength(2);
    expect(inbound[1]).toMatchObject({
      type: "message",
      installationSpaceId: "space-alma",
      installationBotId: "bot-alma-sales",
      installationUserId: "user-damien",
    });

    // 5. Reaction webhook is stored as nonWaking in the target org's bot, never waking it.
    const reactionResp = await surface.handleInstallationWebhook(
      "whatsapp-business",
      conn.id,
      signedWebhook(
        {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "+18294287020", phone_number_id: "100200300" },
          contacts: [{ profile: { name: "Edgar" }, wa_id: "18099198808" }],
          messages: [
            {
              from: "18099198808",
              id: "wamid.react1",
              timestamp: "1735680010",
              type: "reaction",
              reaction: { message_id: "wamid.edgar1", emoji: "👍" },
            },
          ],
        },
        "secret-alma",
        conn.id,
      ),
    );
    expect(reactionResp?.status).toBe(200);
    expect(inbound).toHaveLength(3);
    expect(inbound[2]).toMatchObject({
      type: "message",
      installationSpaceId: "space-nahara",
      installationBotId: "bot-nahara",
      nonWaking: true,
      content: "[Reaction: 👍]",
    });

    // 6. Outbound send isolation: NAHĀRA can send to Edgar (+18099198808), NEVER to Festival's contact (+18095551234).
    expect(await store.canSpaceSendViaInstallation(conn.id, "space-nahara", "+18099198808")).toBe(
      true,
    );
    expect(await store.canSpaceSendViaInstallation(conn.id, "space-nahara", "+18095551234")).toBe(
      false,
    );
    expect(await store.canSpaceSendViaInstallation(conn.id, "space-festival", "+18095551234")).toBe(
      true,
    );
    expect(await store.canSpaceSendViaInstallation(conn.id, "space-festival", "+18099198808")).toBe(
      false,
    );

    // 7. If NAHĀRA revokes opt-in, inbound from Edgar is BLOCKED (never leaks to ALMA Sales!) and outbound is denied.
    orgs.get("org-nahara")!.allowSharedWhatsappBusiness = false;
    orgs.get("org-nahara")!.sharedWhatsappBusinessApprovedAt = null;
    expect(await store.canSpaceSendViaInstallation(conn.id, "space-nahara", "+18099198808")).toBe(
      false,
    );

    const revokedResp = await surface.handleInstallationWebhook(
      "whatsapp-business",
      conn.id,
      signedWebhook(
        {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "+18294287020", phone_number_id: "100200300" },
          contacts: [{ profile: { name: "Edgar" }, wa_id: "18099198808" }],
          messages: [
            {
              from: "18099198808",
              id: "wamid.edgar-after-revoke",
              timestamp: "1735680020",
              text: { body: "Confidential hotel update" },
              type: "text",
            },
          ],
        },
        "secret-alma",
        conn.id,
      ),
    );
    expect(revokedResp?.status).toBe(200);
    // Still 3 events: the message was dropped rather than leaking to org-alma's default bot!
    expect(inbound).toHaveLength(3);
  });
});
