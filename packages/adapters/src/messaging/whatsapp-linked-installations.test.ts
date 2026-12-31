import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { linkedGatewayFromEnv, WhatsAppLinkedGateway } from "./whatsapp-linked-gateway.js";
import { WhatsAppLinkedInstallations } from "./whatsapp-linked-installations.js";

const owner: Actor = {
  spaceId: "space-a",
  userId: "owner-a",
  email: "owner-a@example.test",
  isDeploymentOwner: false,
};
const admin: Actor = {
  spaceId: "space-a",
  userId: "admin-a",
  email: "admin-a@example.test",
  isDeploymentOwner: false,
};
const member: Actor = {
  spaceId: "space-a",
  userId: "member-a",
  email: "member-a@example.test",
  isDeploymentOwner: false,
};
const spaceOwner: Actor = {
  spaceId: "space-a",
  userId: "space-owner-a",
  email: "space-owner-a@example.test",
  isDeploymentOwner: false,
};
const otherOwner: Actor = {
  spaceId: "space-b",
  userId: "owner-b",
  email: "owner-b@example.test",
  isDeploymentOwner: false,
};
const allContacts = {
  business: "+33123456789",
  recipient: "*",
  userId: owner.userId,
  spaceId: owner.spaceId,
};
const env = {
  ALMA_WHATSAPP_LINKED_ENABLED: "true",
  ALMA_WHATSAPP_LINKED_GATEWAY_URL: "https://linked.example.test",
  ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN: "a".repeat(32),
  ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET: "b".repeat(32),
  ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF: "synthetic approval",
  ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: "[]",
};

type OrganizationRow = {
  id: string;
  name: string;
  allowWhatsappLinked: boolean;
  whatsappLinkedApprovedAt: Date | null;
  whatsappLinkedApprovedByUserId: string | null;
};
type SpaceRow = {
  id: string;
  organizationId: string;
  name: string;
  deletingAt: Date | null;
  pausedAt: Date | null;
};
type MembershipRow = { organizationId: string; spaceId: string; userId: string; role: string };
type BotRow = {
  id: string;
  spaceId: string;
  userId: string;
  name: string;
  archivedAt: Date | null;
  conversationMode: string;
};
type InstallationRow = {
  id: string;
  provider: string;
  workspaceId: string;
  workspaceName: string;
  spaceId: string;
  userId: string;
  botId: string;
  ciphertext: string;
  ownerAddress: string | null;
  draftOnly: boolean;
};
type IdentityRow = {
  id: string;
  provider: string;
  address: string;
  installationId: string | null;
  userId: string;
  spaceId: string;
  botId: string;
  verifiedAt: Date | null;
  dmThreadId: string | null;
};

function world(pairs: object[] = []) {
  const organizations = new Map<string, OrganizationRow>([
    [
      "org-a",
      {
        id: "org-a",
        name: "Org A",
        allowWhatsappLinked: false,
        whatsappLinkedApprovedAt: null,
        whatsappLinkedApprovedByUserId: null,
      },
    ],
    [
      "org-b",
      {
        id: "org-b",
        name: "Org B",
        allowWhatsappLinked: false,
        whatsappLinkedApprovedAt: null,
        whatsappLinkedApprovedByUserId: null,
      },
    ],
  ]);
  const spaces = new Map<string, SpaceRow>([
    [
      "space-a",
      {
        id: "space-a",
        organizationId: "org-a",
        name: "Space A",
        deletingAt: null,
        pausedAt: null,
      },
    ],
    [
      "space-b",
      {
        id: "space-b",
        organizationId: "org-b",
        name: "Space B",
        deletingAt: null,
        pausedAt: null,
      },
    ],
  ]);
  const memberships: MembershipRow[] = [
    { organizationId: "org-a", spaceId: "space-a", userId: owner.userId, role: "owner" },
    { organizationId: "org-a", spaceId: "space-a", userId: admin.userId, role: "member" },
    { organizationId: "org-a", spaceId: "space-a", userId: member.userId, role: "member" },
    { organizationId: "org-a", spaceId: "space-a", userId: spaceOwner.userId, role: "owner" },
    { organizationId: "org-b", spaceId: "space-b", userId: otherOwner.userId, role: "owner" },
  ];
  const orgRoles = new Map<string, string>([
    [`org-a:${owner.userId}`, "owner"],
    [`org-a:${admin.userId}`, "admin"],
    [`org-a:${member.userId}`, "member"],
    [`org-a:${spaceOwner.userId}`, "member"],
    [`org-b:${otherOwner.userId}`, "owner"],
  ]);
  const bots = new Map<string, BotRow>([
    [
      "bot-shared-a",
      {
        id: "bot-shared-a",
        spaceId: "space-a",
        userId: owner.userId,
        name: "Nahara",
        archivedAt: null,
        conversationMode: "shared",
      },
    ],
    [
      "bot-private-a",
      {
        id: "bot-private-a",
        spaceId: "space-a",
        userId: owner.userId,
        name: "Private A",
        archivedAt: null,
        conversationMode: "private",
      },
    ],
    [
      "bot-admin-a",
      {
        id: "bot-admin-a",
        spaceId: "space-a",
        userId: admin.userId,
        name: "Admin A",
        archivedAt: null,
        conversationMode: "private",
      },
    ],
    [
      "bot-space-owner-a",
      {
        id: "bot-space-owner-a",
        spaceId: "space-a",
        userId: spaceOwner.userId,
        name: "Space Owner A",
        archivedAt: null,
        conversationMode: "private",
      },
    ],
    [
      "bot-b",
      {
        id: "bot-b",
        spaceId: "space-b",
        userId: otherOwner.userId,
        name: "Other",
        archivedAt: null,
        conversationMode: "private",
      },
    ],
  ]);
  const installations = new Map<string, InstallationRow>();
  const identities = new Map<string, IdentityRow>();
  const credentials = new Map<string, string>();
  const audit: unknown[] = [];
  let idSequence = 0;

  const prisma = {
    space: {
      findUnique: vi.fn(
        async ({
          where,
          select,
        }: {
          where: Record<string, unknown>;
          select?: Record<string, unknown>;
        }) => {
          const space = spaces.get(String(where.id));
          if (!space || (where.deletingAt === null && space.deletingAt)) return null;
          const organization = organizations.get(space.organizationId)!;
          if (!select) return space;
          const result: Record<string, unknown> = {};
          if (select.organizationId) result.organizationId = space.organizationId;
          if (select.name) result.name = space.name;
          if (select.memberships) {
            const requested = (select.memberships as { where?: { userId?: string }; take?: number })
              ?.where?.userId;
            result.memberships = memberships
              .filter((row) => row.spaceId === space.id && row.userId === requested)
              .slice(0, 1)
              .map(({ role }) => ({ role }));
          }
          if (select.organization) {
            const requested = (
              select.organization as { select?: { members?: { where?: { userId?: string } } } }
            ).select;
            const selected: Record<string, unknown> = {};
            if (requested?.members) {
              const userId = requested.members.where?.userId;
              const role = userId ? orgRoles.get(`${organization.id}:${userId}`) : undefined;
              selected.members = role ? [{ role }] : [];
            }
            if (requested && "allowWhatsappLinked" in (requested ?? {})) {
              selected.allowWhatsappLinked = organization.allowWhatsappLinked;
              selected.whatsappLinkedApprovedAt = organization.whatsappLinkedApprovedAt;
            }
            result.organization = selected;
          }
          return result;
        },
      ),
    },
    organization: {
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Partial<OrganizationRow> }) => {
          const organization = organizations.get(where.id)!;
          Object.assign(organization, data);
          return organization;
        },
      ),
    },
    member: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { organizationId_userId: { organizationId: string; userId: string } };
        }) => {
          const role = orgRoles.get(
            `${where.organizationId_userId.organizationId}:${where.organizationId_userId.userId}`,
          );
          return role ? { role } : null;
        },
      ),
      findMany: vi.fn(async () => []),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        email: `${where.id}@example.test`,
      })),
    },
    auditEvent: {
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => {
        audit.push(...data);
        return { count: data.length };
      }),
    },
    bot: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const mode = where.conversationMode as { in?: string[] } | string | undefined;
        for (const bot of bots.values()) {
          if (where.id && bot.id !== where.id) continue;
          if (where.userId && bot.userId !== where.userId) continue;
          if (where.spaceId && bot.spaceId !== where.spaceId) continue;
          if (where.archivedAt === null && bot.archivedAt) continue;
          if (typeof mode === "string" && bot.conversationMode !== mode) continue;
          if (
            mode &&
            typeof mode === "object" &&
            mode.in &&
            !mode.in.includes(bot.conversationMode)
          )
            continue;
          return { id: bot.id, conversationMode: bot.conversationMode };
        }
        return null;
      }),
    },
    messagingInstallation: {
      create: vi.fn(async ({ data }: { data: InstallationRow }) => {
        installations.set(data.id, { ...data });
        return data;
      }),
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        [...installations.values()]
          .filter(
            (row) =>
              row.provider === where.provider &&
              row.spaceId === where.spaceId &&
              row.userId === where.userId,
          )
          .map((row) => ({ ...row, bot: { name: bots.get(row.botId)?.name ?? "Bot" } })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = installations.get(where.id);
        if (!row) return null;
        const space = spaces.get(row.spaceId)!;
        const bot = bots.get(row.botId)!;
        return {
          ...row,
          space: {
            pausedAt: space.pausedAt,
            deletingAt: space.deletingAt,
            organizationId: space.organizationId,
          },
          bot: {
            archivedAt: bot.archivedAt,
            userId: bot.userId,
            spaceId: bot.spaceId,
            conversationMode: bot.conversationMode,
          },
        };
      }),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const row of installations.values()) {
          if (where.id && row.id !== where.id) continue;
          if (where.provider && row.provider !== where.provider) continue;
          if (where.userId && row.userId !== where.userId) continue;
          if (where.spaceId && row.spaceId !== where.spaceId) continue;
          return row;
        }
        return null;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; ownerAddress?: null };
          data: Record<string, unknown>;
        }) => {
          const row = installations.get(where.id);
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
      ),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = installations.get(where.id);
        installations.delete(where.id);
        return row;
      }),
    },
    messagingIdentity: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `identity-${++idSequence}`;
        const row = {
          id,
          address: String(data.address),
          installationId: String(data.installationId),
          provider: String(data.provider),
          userId: String(data.userId),
          spaceId: String(data.spaceId),
          botId: String(data.botId),
          verifiedAt: null,
          dmThreadId: null,
        } satisfies IdentityRow;
        identities.set(id, row);
        return row;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const row of identities.values()) {
            if (where.provider && row.provider !== where.provider) continue;
            if (where.address && row.address !== where.address) continue;
            if (where.installationId && row.installationId !== where.installationId) continue;
            if (where.userId && row.userId !== where.userId) continue;
            if (where.spaceId && row.spaceId !== where.spaceId) continue;
            if (where.botId && row.botId !== where.botId) continue;
            if (where.verifiedAt === null && row.verifiedAt) continue;
            Object.assign(row, data);
            count += 1;
          }
          return { count };
        },
      ),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const row of identities.values()) {
          if (where.provider && row.provider !== where.provider) continue;
          if (where.address && row.address !== where.address) continue;
          if (where.installationId && row.installationId !== where.installationId) continue;
          if (where.userId && row.userId !== where.userId) continue;
          if (where.spaceId && row.spaceId !== where.spaceId) continue;
          if (where.botId && row.botId !== where.botId) continue;
          const verified = where.verifiedAt as { not?: null } | undefined;
          if (verified?.not === null && !row.verifiedAt) continue;
          return row;
        }
        return null;
      }),
    },
    $queryRaw: vi.fn(async () => [{ bypass: "off", key: "", login: "test" }]),
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };

  const secrets = {
    put: vi.fn(async (value: string) => {
      const ciphertext = `sealed:${value}`;
      credentials.set(ciphertext, value);
      return { ciphertext };
    }),
    load: vi.fn(async (ciphertext: string) => {
      const value = credentials.get(ciphertext);
      if (value === undefined) throw new Error("missing credential");
      return value;
    }),
    delete: vi.fn(async () => undefined),
  };

  const fetcher = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/start")) {
      return Response.json({
        state: "pairing",
        qr: "synthetic-qr",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
    }
    if (url.pathname.endsWith("/status")) return Response.json({ state: "connected" });
    return Response.json({ ok: true });
  });
  const gateway = new WhatsAppLinkedGateway(
    linkedGatewayFromEnv({
      ...env,
      ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify(pairs),
    })!,
    fetcher as typeof fetch,
  );
  const store = new WhatsAppLinkedInstallations(
    prisma as unknown as PrismaClient,
    secrets as never,
    gateway,
  );
  return {
    prisma,
    organizations,
    installations,
    identities,
    credentials,
    audit,
    fetcher,
    gateway,
    store,
  };
}

describe("organization-scoped WhatsApp linked devices", () => {
  it("lets an owner enable and pair with a shared bot, and an admin pair their own bot", async () => {
    const { store, organizations } = world();
    expect((await store.access(owner)).manager).toBe(true);
    expect((await store.access(owner)).approved).toBe(false);
    await store.setEnabled(owner, true);
    expect(organizations.get("org-a")).toMatchObject({
      allowWhatsappLinked: true,
      whatsappLinkedApprovedByUserId: owner.userId,
    });
    expect(organizations.get("org-b")?.allowWhatsappLinked).toBe(false);
    const started = await store.start(owner, {
      business: allContacts.business,
      recipient: "*",
      botId: "bot-shared-a",
    });
    expect(started.status.state).toBe("pairing");
    await expect(store.list(owner)).resolves.toEqual([
      expect.objectContaining({
        id: started.id,
        business: allContacts.business,
        botId: "bot-shared-a",
        botName: "Nahara",
      }),
    ]);
    expect(await store.load(started.id)).toMatchObject({
      id: started.id,
      botId: "bot-shared-a",
      spaceId: owner.spaceId,
      userId: owner.userId,
    });

    const adminStarted = await store.start(admin, {
      business: "+33627993951",
      recipient: "*",
      botId: "bot-admin-a",
    });
    expect(adminStarted.status.state).toBe("pairing");
    await expect(store.access(admin)).resolves.toMatchObject({
      manager: true,
      approved: true,
    });
  });

  it("lets a Space owner enable and pair even when they are only an organization member", async () => {
    const { store } = world();
    await expect(store.access(spaceOwner)).resolves.toMatchObject({ manager: true });
    await store.setEnabled(spaceOwner, true);
    const started = await store.start(spaceOwner, {
      business: allContacts.business,
      recipient: "*",
      botId: "bot-space-owner-a",
    });
    expect(started.status.state).toBe("pairing");
  });

  it("refuses plain members and prevents them from enabling or pairing", async () => {
    const { store, organizations } = world();
    await expect(store.access(member)).resolves.toMatchObject({ manager: false, approved: false });
    await expect(store.list(member)).rejects.toThrow(/owner or admin/);
    await expect(store.setEnabled(member, true)).rejects.toThrow(/owner or admin/);
    await expect(
      store.start(member, {
        business: allContacts.business,
        recipient: "*",
        botId: "bot-shared-a",
      }),
    ).rejects.toThrow(/owner or admin/);
    expect(organizations.get("org-a")?.allowWhatsappLinked).toBe(false);
  });

  it("keeps another organization from listing, pairing, reading or controlling installations", async () => {
    const { store, installations } = world();
    await store.setEnabled(owner, true);
    const started = await store.start(owner, {
      business: allContacts.business,
      recipient: "*",
      botId: "bot-shared-a",
    });
    await store.setEnabled(otherOwner, true);
    await expect(store.list(otherOwner)).resolves.toEqual([]);
    await expect(
      store.start(otherOwner, {
        business: allContacts.business,
        recipient: "*",
        botId: "bot-shared-a",
      }),
    ).rejects.toThrow(/Bot not found/);
    await expect(store.status(otherOwner, started.id)).rejects.toThrow(/not found/);
    await expect(store.reconnect(otherOwner, started.id)).rejects.toThrow(/not found/);
    await expect(store.setDraftOnly(otherOwner, started.id, true)).rejects.toThrow(/not found/);
    await expect(store.remove(otherOwner, started.id)).rejects.toThrow(/not found/);
    expect(installations.has(started.id)).toBe(true);
  });

  it("keeps the env allowlist as an override for an existing Personal pair", async () => {
    const personal = { ...allContacts, recipient: "+33612345678" };
    const { store, gateway } = world([personal]);
    expect((await store.access(owner)).approved).toBe(false);
    expect(gateway.hasApproval(owner)).toBe(true);
    const started = await store.start(owner, {
      business: personal.business,
      recipient: personal.recipient,
      botId: "bot-private-a",
    });
    expect(started.status.state).toBe("pairing");
    expect(await store.load(started.id)).toMatchObject({
      business: personal.business,
      recipient: personal.recipient,
      spaceId: owner.spaceId,
      userId: owner.userId,
    });
    await expect(
      store.start(otherOwner, {
        business: personal.business,
        recipient: personal.recipient,
        botId: "bot-b",
      }),
    ).rejects.toThrow(/not authorized/);
  });

  it("stops inbound, outbound and sending when the organization disables pairing", async () => {
    const { store, installations } = world();
    await store.setEnabled(owner, true);
    const started = await store.start(owner, {
      business: allContacts.business,
      recipient: "*",
      botId: "bot-shared-a",
    });
    expect(await store.load(started.id)).not.toBeNull();
    await store.setEnabled(owner, false);
    expect(await store.load(started.id)).toBeNull();
    expect(installations.has(started.id)).toBe(true);
    await expect(store.remove(owner, started.id)).resolves.toEqual({ remoteRevoked: true });
    expect(installations.has(started.id)).toBe(false);
  });

  it("rejects an installation whose bot or credentials leave its org, space or owner", async () => {
    const { store, installations, credentials } = world();
    await store.setEnabled(owner, true);
    const started = await store.start(owner, {
      business: allContacts.business,
      recipient: "*",
      botId: "bot-shared-a",
    });
    const row = installations.get(started.id)!;
    const secret = credentials.get(row.ciphertext)!;
    credentials.set(row.ciphertext, JSON.stringify({ ...JSON.parse(secret), spaceId: "space-b" }));
    expect(await store.load(started.id)).toBeNull();
    credentials.set(row.ciphertext, secret);
    expect(await store.load(started.id)).not.toBeNull();
    credentials.set(
      row.ciphertext,
      JSON.stringify({ ...JSON.parse(secret), userId: otherOwner.userId }),
    );
    expect(await store.load(started.id)).toBeNull();
  });
});
