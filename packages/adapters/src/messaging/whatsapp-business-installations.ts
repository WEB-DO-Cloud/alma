import { randomBytes } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  IsolationError,
  runAsSystem,
  setOrganizationSharedWhatsappBusiness,
  sharedWhatsappBusinessManagementForSpace,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { credentialDigest } from "../secrets/credential-digest.js";
import { clampWhatsAppDebounceMs, normalizeWhatsAppPhone } from "./whatsapp-business-routing.js";

export const WHATSAPP_BUSINESS_PROVIDER = "whatsapp-business";
const BUSINESS_DRAFT_APPROVED = "WHATSAPP_DRAFT_APPROVED";
const INSTALLATION_ID_RE = /^[0-9a-f]{32}$/;

type WhatsAppBusinessConfig = {
  accessToken: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  displayPhone: string;
};

export type WhatsAppBusinessSummary = {
  id: string;
  phoneNumberId: string;
  displayPhone: string;
  botId: string;
  botName?: string;
  debounceMs: number;
  webhookUrl: string;
  state: "connected" | "revoked";
};

export type WhatsAppBusinessSaveInput = {
  id?: string;
  botId: string;
  accessToken?: string;
  phoneNumberId: string;
  appSecret?: string;
  verifyToken?: string;
  displayPhone: string;
  debounceMs?: number;
};

export type WhatsAppBusinessRouteSummary = {
  id: string;
  installationId: string;
  senderPhone: string;
  label: string | null;
  targetOrgId: string;
  targetOrgName: string;
  targetSpaceId: string;
  targetSpaceName: string;
  targetBotId: string;
  targetBotName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WhatsAppBusinessRouteUpsertInput = {
  installationId: string;
  senderPhone: string;
  label?: string | null;
  targetOrgId: string;
  targetSpaceId: string;
  targetBotId: string;
  enabled?: boolean;
};

export type WhatsAppBusinessAssignableTarget = {
  organizationId: string;
  organizationName: string;
  isOwningOrg: boolean;
  spaces: Array<{
    spaceId: string;
    spaceName: string;
    bots: Array<{
      botId: string;
      botName: string;
    }>;
  }>;
};

export type SharedWhatsAppBusinessStatus = {
  enabled: boolean;
  canManage: boolean;
  organizationId: string;
  organizationName: string;
};

export type ResolvedWhatsAppBusinessRoute =
  | {
      kind: "default";
      spaceId: string;
      botId: string;
      userId: string;
      debounceMs: number;
    }
  | {
      kind: "routed";
      routeId: string;
      targetOrgId: string;
      spaceId: string;
      botId: string;
      userId: string;
      debounceMs: number;
    }
  | {
      kind: "blocked";
      reason: "route_disabled" | "target_org_not_approved" | "target_unavailable";
    };

export type LoadedWhatsAppBusiness = WhatsAppBusinessConfig & {
  id: string;
  spaceId: string;
  organizationId: string;
  botId: string;
  userId: string;
  debounceMs: number;
  digest: string;
};

function webhookUrl(origin: string | undefined, id: string) {
  const path = `/api/v1/messaging/webhook/${WHATSAPP_BUSINESS_PROVIDER}/${id}`;
  return origin ? new URL(path, origin).toString() : path;
}

function secretContext(actor: Actor, id: string) {
  return {
    operationId: id,
    traceId: id,
    spaceId: actor.spaceId,
    userId: actor.userId,
    signal: AbortSignal.timeout(10_000),
  };
}

function parseConfig(
  input: WhatsAppBusinessSaveInput,
  previous?: WhatsAppBusinessConfig,
): WhatsAppBusinessConfig {
  const accessToken = input.accessToken?.trim() || previous?.accessToken || "";
  const phoneNumberId = input.phoneNumberId.trim();
  const appSecret = input.appSecret?.trim() || previous?.appSecret || "";
  const verifyToken = input.verifyToken?.trim() || previous?.verifyToken || "";
  const displayPhone = input.displayPhone.trim();
  if (!accessToken || !phoneNumberId || !appSecret || !verifyToken || !displayPhone) {
    throw new ClientError("BAD_REQUEST", "WhatsApp Business credentials are incomplete");
  }
  if (!/^\d{5,32}$/.test(phoneNumberId)) {
    throw new ClientError("BAD_REQUEST", "WhatsApp phone number id is invalid");
  }
  return { accessToken, phoneNumberId, appSecret, verifyToken, displayPhone };
}

function formatRoute(row: {
  id: string;
  installationId: string;
  senderPhone: string;
  label: string | null;
  targetOrgId: string;
  targetOrg: { name: string };
  targetSpaceId: string;
  targetSpace: { name: string };
  targetBotId: string;
  targetBot: { name: string };
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}): WhatsAppBusinessRouteSummary {
  return {
    id: row.id,
    installationId: row.installationId,
    senderPhone: row.senderPhone,
    label: row.label,
    targetOrgId: row.targetOrgId,
    targetOrgName: row.targetOrg.name,
    targetSpaceId: row.targetSpaceId,
    targetSpaceName: row.targetSpace.name,
    targetBotId: row.targetBotId,
    targetBotName: row.targetBot.name,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class WhatsAppBusinessInstallations {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly inboundOrigin?: string,
  ) {}

  async list(actor: Actor): Promise<WhatsAppBusinessSummary[]> {
    const rows = await runAsSystem("list WhatsApp Business installations", () =>
      this.prisma.messagingInstallation.findMany({
        where: {
          userId: actor.userId,
          spaceId: actor.spaceId,
          provider: WHATSAPP_BUSINESS_PROVIDER,
        },
        include: { bot: { select: { name: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      phoneNumberId: row.workspaceId,
      displayPhone: row.workspaceName,
      botId: row.botId,
      ...(row.bot?.name ? { botName: row.bot.name } : {}),
      debounceMs: clampWhatsAppDebounceMs(row.debounceMs),
      webhookUrl: webhookUrl(this.inboundOrigin, row.id),
      state: "connected" as const,
    }));
  }

  async sharedRoutingStatus(actor: Actor): Promise<SharedWhatsAppBusinessStatus | undefined> {
    if (!this.prisma.space?.findUnique) return undefined;
    const status = await runAsSystem("load shared WhatsApp Business routing status", () =>
      sharedWhatsappBusinessManagementForSpace(this.prisma, {
        spaceId: actor.spaceId,
        userId: actor.userId,
      }),
    );
    if (!status) return undefined;
    return {
      enabled: status.approved,
      canManage: status.canManage,
      organizationId: status.organizationId,
      organizationName: status.organizationName,
    };
  }

  async setSharedRoutingEnabled(actor: Actor, enabled: boolean): Promise<{ enabled: boolean }> {
    return runAsSystem("update shared WhatsApp Business routing opt-in", () =>
      setOrganizationSharedWhatsappBusiness(this.prisma, {
        userId: actor.userId,
        spaceId: actor.spaceId,
        enabled,
      }),
    );
  }

  async save(actor: Actor, input: WhatsAppBusinessSaveInput): Promise<WhatsAppBusinessSummary> {
    const bot = await runAsSystem("resolve WhatsApp Business bot", () =>
      this.prisma.bot.findFirst({
        where: {
          id: input.botId,
          userId: actor.userId,
          spaceId: actor.spaceId,
          archivedAt: null,
        },
        select: { id: true, name: true },
      }),
    );
    if (!bot) throw new IsolationError("Bot not found");
    if (input.id && !INSTALLATION_ID_RE.test(input.id)) {
      throw new ClientError("BAD_REQUEST", "Invalid installation id");
    }
    const id = input.id ?? randomBytes(16).toString("hex");
    const existing = await runAsSystem("check WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          spaceId: true,
          provider: true,
          ciphertext: true,
          debounceMs: true,
        },
      }),
    );
    if (
      existing &&
      (existing.userId !== actor.userId ||
        existing.spaceId !== actor.spaceId ||
        existing.provider !== WHATSAPP_BUSINESS_PROVIDER)
    ) {
      throw new ClientError("BAD_REQUEST", "WhatsApp connection cannot be updated");
    }
    const previous = existing ? await this.readConfig(existing.ciphertext, id) : undefined;
    const config = parseConfig(input, previous);
    const debounceMs = clampWhatsAppDebounceMs(input.debounceMs ?? existing?.debounceMs);
    const duplicate = await runAsSystem("check WhatsApp phone uniqueness", () =>
      this.prisma.messagingInstallation.findFirst({
        where: {
          provider: WHATSAPP_BUSINESS_PROVIDER,
          workspaceId: config.phoneNumberId,
          NOT: { id },
        },
        select: { id: true },
      }),
    );
    if (duplicate) {
      throw new ClientError("CONFLICT", "That WhatsApp Business number is already connected");
    }
    const sealed = await this.secrets.put(JSON.stringify(config), secretContext(actor, id), {
      recordId: id,
    });
    await runAsSystem("save WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.upsert({
        where: { id },
        create: {
          id,
          provider: WHATSAPP_BUSINESS_PROVIDER,
          workspaceId: config.phoneNumberId,
          workspaceName: config.displayPhone,
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId: bot.id,
          ciphertext: sealed.ciphertext,
          debounceMs,
        },
        update: {
          workspaceId: config.phoneNumberId,
          workspaceName: config.displayPhone,
          botId: bot.id,
          ciphertext: sealed.ciphertext,
          debounceMs,
        },
      }),
    );
    if (existing && existing.ciphertext !== sealed.ciphertext) {
      await bestEffort(
        "delete rotated WhatsApp Business credentials",
        this.secrets.delete(existing.ciphertext, id),
      );
    }
    return {
      id,
      phoneNumberId: config.phoneNumberId,
      displayPhone: config.displayPhone,
      botId: bot.id,
      botName: bot.name,
      debounceMs,
      webhookUrl: webhookUrl(this.inboundOrigin, id),
      state: "connected",
    };
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const existing = await runAsSystem("load WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        select: { id: true, userId: true, spaceId: true, provider: true, ciphertext: true },
      }),
    );
    if (
      !existing ||
      existing.userId !== actor.userId ||
      existing.spaceId !== actor.spaceId ||
      existing.provider !== WHATSAPP_BUSINESS_PROVIDER
    ) {
      throw new IsolationError("WhatsApp connection not found");
    }
    await runAsSystem("remove WhatsApp Business installation", async () => {
      await this.prisma.messagingIdentity.deleteMany({ where: { installationId: id } });
      await this.prisma.messagingInstallation.delete({ where: { id } });
    });
    await bestEffort(
      "delete revoked WhatsApp Business credentials",
      this.secrets.delete(existing.ciphertext, id),
    );
  }

  async load(id: string): Promise<LoadedWhatsAppBusiness | null> {
    const row = await runAsSystem("load WhatsApp Business credentials", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        select: {
          id: true,
          provider: true,
          ciphertext: true,
          spaceId: true,
          botId: true,
          userId: true,
          debounceMs: true,
          space: { select: { organizationId: true, pausedAt: true, deletingAt: true } },
        },
      }),
    );
    if (!row || row.provider !== WHATSAPP_BUSINESS_PROVIDER) return null;
    if (row.space.pausedAt || row.space.deletingAt) return null;
    const plaintext = await this.secrets.load(row.ciphertext, id);
    const config = JSON.parse(plaintext) as WhatsAppBusinessConfig;
    return {
      ...config,
      id: row.id,
      spaceId: row.spaceId,
      organizationId: row.space.organizationId,
      botId: row.botId,
      userId: row.userId,
      debounceMs: clampWhatsAppDebounceMs(row.debounceMs),
      digest: credentialDigest(plaintext),
    };
  }

  /** In draft-only mode, only a reply a person approved may leave for its exact recipient. */
  async allowsTransportSend(
    installationId: string,
    request: { threadId: string; body: string; idempotencyKey?: string },
    context: { operationId: string },
    recipientPhone: string | null,
  ): Promise<boolean> {
    return runAsSystem("verify WhatsApp Business send approval", async () => {
      const installation = await this.prisma.messagingInstallation.findUnique({
        where: { id: installationId },
        select: { draftOnly: true },
      });
      if (!installation) return false;
      if (!installation.draftOnly) return true;
      if (!context.operationId.startsWith("messaging.send:")) return false;
      const row = await this.prisma.messagingOutbound.findUnique({
        where: { id: context.operationId.slice("messaging.send:".length) },
      });
      if (
        !row ||
        row.deliveryErrorCode !== BUSINESS_DRAFT_APPROVED ||
        row.status !== "sent" ||
        !row.claimedAt ||
        row.providerHandle !== null ||
        row.body !== request.body ||
        row.idempotencyKey !== request.idempotencyKey
      )
        return false;
      if (row.identityId) {
        const identity = await this.prisma.messagingIdentity.findUnique({
          where: { id: row.identityId },
        });
        if (!identity || identity.provider !== WHATSAPP_BUSINESS_PROVIDER) return false;
        const own = identity.installationId ?? identity.address.split(":")[0];
        const phone = identity.address.slice(identity.address.indexOf(":") + 1);
        return (
          own === installationId &&
          recipientPhone !== null &&
          normalizeWhatsAppPhone(phone) === recipientPhone
        );
      }
      return row.threadId === request.threadId;
    });
  }

  /** Verify the actor manages this WhatsApp Business installation inside their active Space. */
  private async requireManagedInstallation(actor: Actor, installationId: string) {
    if (!INSTALLATION_ID_RE.test(installationId)) {
      throw new ClientError("BAD_REQUEST", "Invalid installation id");
    }
    const row = await runAsSystem("verify managed WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id: installationId },
        select: {
          id: true,
          provider: true,
          userId: true,
          spaceId: true,
          space: { select: { organizationId: true } },
        },
      }),
    );
    if (!row || row.provider !== WHATSAPP_BUSINESS_PROVIDER || row.spaceId !== actor.spaceId) {
      throw new IsolationError("WhatsApp connection not found");
    }
    if (row.userId !== actor.userId) {
      const managed = await runAsSystem("check WhatsApp Business route manager", () =>
        sharedWhatsappBusinessManagementForSpace(this.prisma, {
          spaceId: actor.spaceId,
          userId: actor.userId,
        }),
      );
      if (!managed?.canManage) {
        throw new IsolationError("WhatsApp connection not found");
      }
    }
    return { id: row.id, spaceId: row.spaceId, organizationId: row.space.organizationId };
  }

  async listRoutes(
    actor: Actor,
    installationId: string,
  ): Promise<{
    routes: WhatsAppBusinessRouteSummary[];
    targets: WhatsAppBusinessAssignableTarget[];
  }> {
    const installation = await this.requireManagedInstallation(actor, installationId);
    const [rows, targets] = await Promise.all([
      runAsSystem("list WhatsApp Business routes", () =>
        this.prisma.whatsAppBusinessRoute.findMany({
          where: { installationId: installation.id },
          include: {
            targetOrg: { select: { name: true } },
            targetSpace: { select: { name: true } },
            targetBot: { select: { name: true } },
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        }),
      ),
      this.listAssignableTargets(actor, installation.organizationId),
    ]);
    return {
      routes: rows.map(formatRoute),
      targets,
    };
  }

  /**
   * Lists organizations/spaces/bots the actor can route to: the owning organization
   * plus any other organization the actor belongs to that has explicitly enabled
   * shared WhatsApp Business routing.
   */
  async listAssignableTargets(
    actor: Actor,
    owningOrganizationId: string,
  ): Promise<WhatsAppBusinessAssignableTarget[]> {
    const memberships = await runAsSystem("list assignable WhatsApp Business target orgs", () =>
      this.prisma.member.findMany({
        where: { userId: actor.userId },
        select: {
          organization: {
            select: {
              id: true,
              name: true,
              allowSharedWhatsappBusiness: true,
              sharedWhatsappBusinessApprovedAt: true,
              spaces: {
                where: { deletingAt: null, pausedAt: null },
                select: {
                  id: true,
                  name: true,
                  bots: {
                    where: { archivedAt: null },
                    select: { id: true, name: true },
                    orderBy: [{ name: "asc" }, { id: "asc" }],
                  },
                },
                orderBy: [{ name: "asc" }, { id: "asc" }],
              },
            },
          },
        },
      }),
    );
    const seen = new Set<string>();
    const targets: WhatsAppBusinessAssignableTarget[] = [];
    for (const membership of memberships) {
      const org = membership.organization;
      if (seen.has(org.id)) continue;
      const isOwningOrg = org.id === owningOrganizationId;
      const approved =
        org.allowSharedWhatsappBusiness && org.sharedWhatsappBusinessApprovedAt !== null;
      if (!isOwningOrg && !approved) continue;
      seen.add(org.id);
      const spaces = org.spaces
        .filter((space) => space.bots.length > 0)
        .map((space) => ({
          spaceId: space.id,
          spaceName: space.name,
          bots: space.bots.map((bot) => ({ botId: bot.id, botName: bot.name })),
        }));
      if (spaces.length === 0) continue;
      targets.push({
        organizationId: org.id,
        organizationName: org.name,
        isOwningOrg,
        spaces,
      });
    }
    return targets.sort((a, b) =>
      a.isOwningOrg !== b.isOwningOrg
        ? a.isOwningOrg
          ? -1
          : 1
        : a.organizationName.localeCompare(b.organizationName),
    );
  }

  async upsertRoute(
    actor: Actor,
    input: WhatsAppBusinessRouteUpsertInput,
  ): Promise<WhatsAppBusinessRouteSummary> {
    const installation = await this.requireManagedInstallation(actor, input.installationId);
    const senderPhone = normalizeWhatsAppPhone(input.senderPhone);
    if (!senderPhone) {
      throw new ClientError(
        "BAD_REQUEST",
        "Sender phone number must be a valid E.164 number (for example +18099198808)",
      );
    }
    const label = input.label?.trim() || null;
    const enabled = input.enabled ?? true;

    const targetBot = await runAsSystem("validate WhatsApp Business route target", () =>
      this.prisma.bot.findFirst({
        where: {
          id: input.targetBotId,
          spaceId: input.targetSpaceId,
          archivedAt: null,
          space: {
            id: input.targetSpaceId,
            organizationId: input.targetOrgId,
            deletingAt: null,
            pausedAt: null,
          },
        },
        select: {
          id: true,
          spaceId: true,
          space: {
            select: {
              organizationId: true,
              organization: {
                select: {
                  allowSharedWhatsappBusiness: true,
                  sharedWhatsappBusinessApprovedAt: true,
                },
              },
            },
          },
        },
      }),
    );
    if (!targetBot) {
      throw new ClientError("BAD_REQUEST", "Target organization, space, or bot was not found");
    }
    const isCrossOrg = targetBot.space.organizationId !== installation.organizationId;
    if (
      isCrossOrg &&
      (!targetBot.space.organization.allowSharedWhatsappBusiness ||
        targetBot.space.organization.sharedWhatsappBusinessApprovedAt === null)
    ) {
      throw new ClientError(
        "FORBIDDEN",
        "The target organization must enable shared WhatsApp Business routing first",
      );
    }

    const row = await runAsSystem("upsert WhatsApp Business route", () =>
      this.prisma.whatsAppBusinessRoute.upsert({
        where: {
          installationId_senderPhone: {
            installationId: installation.id,
            senderPhone,
          },
        },
        create: {
          installationId: installation.id,
          senderPhone,
          label,
          targetOrgId: input.targetOrgId,
          targetSpaceId: input.targetSpaceId,
          targetBotId: input.targetBotId,
          enabled,
          createdByUserId: actor.userId,
        },
        update: {
          label,
          targetOrgId: input.targetOrgId,
          targetSpaceId: input.targetSpaceId,
          targetBotId: input.targetBotId,
          enabled,
        },
        include: {
          targetOrg: { select: { name: true } },
          targetSpace: { select: { name: true } },
          targetBot: { select: { name: true } },
        },
      }),
    );
    return formatRoute(row);
  }

  async seedRoutes(
    actor: Actor,
    input: {
      installationId: string;
      routes: Array<Omit<WhatsAppBusinessRouteUpsertInput, "installationId">>;
    },
  ): Promise<WhatsAppBusinessRouteSummary[]> {
    await this.requireManagedInstallation(actor, input.installationId);
    const saved: WhatsAppBusinessRouteSummary[] = [];
    for (const route of input.routes) {
      saved.push(
        await this.upsertRoute(actor, {
          ...route,
          installationId: input.installationId,
        }),
      );
    }
    return saved;
  }

  async removeRoute(
    actor: Actor,
    input: { installationId: string; routeId: string },
  ): Promise<void> {
    const installation = await this.requireManagedInstallation(actor, input.installationId);
    const deleted = await runAsSystem("delete WhatsApp Business route", () =>
      this.prisma.whatsAppBusinessRoute.deleteMany({
        where: { id: input.routeId, installationId: installation.id },
      }),
    );
    if (deleted.count === 0) {
      throw new IsolationError("WhatsApp Business route not found");
    }
  }

  /**
   * Plain server-side lookup (no AI call) that resolves an inbound WhatsApp Business
   * sender to either an explicitly routed org/space/bot or the installation's default bot.
   * If an explicit route exists but is disabled or its target org revoked shared routing,
   * returns "blocked" so private client messages never leak into the default bot.
   */
  async resolveInboundRoute(
    installationId: string,
    rawSenderPhone: string,
  ): Promise<ResolvedWhatsAppBusinessRoute | null> {
    const installation = await runAsSystem("load WhatsApp Business installation for routing", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id: installationId },
        select: {
          id: true,
          provider: true,
          spaceId: true,
          botId: true,
          userId: true,
          debounceMs: true,
          space: { select: { organizationId: true, pausedAt: true, deletingAt: true } },
        },
      }),
    );
    if (!installation || installation.provider !== WHATSAPP_BUSINESS_PROVIDER) return null;
    if (installation.space.pausedAt || installation.space.deletingAt) return null;

    const debounceMs = clampWhatsAppDebounceMs(installation.debounceMs);
    const senderPhone = normalizeWhatsAppPhone(rawSenderPhone);
    if (!senderPhone || !this.prisma.whatsAppBusinessRoute?.findUnique) {
      return {
        kind: "default",
        spaceId: installation.spaceId,
        botId: installation.botId,
        userId: installation.userId,
        debounceMs,
      };
    }

    const route = await runAsSystem("resolve WhatsApp Business sender route", () =>
      this.prisma.whatsAppBusinessRoute.findUnique({
        where: {
          installationId_senderPhone: {
            installationId: installation.id,
            senderPhone,
          },
        },
        select: {
          id: true,
          enabled: true,
          targetOrgId: true,
          targetSpaceId: true,
          targetBotId: true,
          targetOrg: {
            select: {
              allowSharedWhatsappBusiness: true,
              sharedWhatsappBusinessApprovedAt: true,
            },
          },
          targetSpace: {
            select: { pausedAt: true, deletingAt: true },
          },
          targetBot: {
            select: { userId: true, archivedAt: true },
          },
        },
      }),
    );

    if (!route) {
      return {
        kind: "default",
        spaceId: installation.spaceId,
        botId: installation.botId,
        userId: installation.userId,
        debounceMs,
      };
    }
    if (!route.enabled) {
      return { kind: "blocked", reason: "route_disabled" };
    }
    const isCrossOrg = route.targetOrgId !== installation.space.organizationId;
    if (
      isCrossOrg &&
      (!route.targetOrg.allowSharedWhatsappBusiness ||
        route.targetOrg.sharedWhatsappBusinessApprovedAt === null)
    ) {
      return { kind: "blocked", reason: "target_org_not_approved" };
    }
    if (route.targetSpace.pausedAt || route.targetSpace.deletingAt || route.targetBot.archivedAt) {
      return { kind: "blocked", reason: "target_unavailable" };
    }

    return {
      kind: "routed",
      routeId: route.id,
      targetOrgId: route.targetOrgId,
      spaceId: route.targetSpaceId,
      botId: route.targetBotId,
      userId: route.targetBot.userId,
      debounceMs,
    };
  }

  /**
   * Authorizes outbound replies through a shared WhatsApp Business installation.
   * The owning Space can always send; a routed target Space can send ONLY to a
   * sender phone explicitly routed to it while its organization has shared routing enabled.
   */
  async canSpaceSendViaInstallation(
    installationId: string,
    spaceId: string,
    recipientPhone?: string | null,
  ): Promise<boolean> {
    const installation = await runAsSystem("check WhatsApp Business send installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id: installationId },
        select: {
          id: true,
          provider: true,
          spaceId: true,
          space: { select: { organizationId: true, pausedAt: true, deletingAt: true } },
        },
      }),
    );
    if (!installation || installation.provider !== WHATSAPP_BUSINESS_PROVIDER) return false;
    if (installation.space.pausedAt || installation.space.deletingAt) return false;
    if (installation.spaceId === spaceId) return true;
    if (!this.prisma.whatsAppBusinessRoute?.findFirst) return false;

    const normalizedRecipient = normalizeWhatsAppPhone(recipientPhone);
    const route = await runAsSystem("verify routed WhatsApp Business send authorization", () =>
      this.prisma.whatsAppBusinessRoute.findFirst({
        where: {
          installationId: installation.id,
          targetSpaceId: spaceId,
          enabled: true,
          ...(normalizedRecipient ? { senderPhone: normalizedRecipient } : {}),
          targetSpace: { pausedAt: null, deletingAt: null },
          targetBot: { archivedAt: null },
        },
        select: {
          targetOrgId: true,
          targetOrg: {
            select: {
              allowSharedWhatsappBusiness: true,
              sharedWhatsappBusinessApprovedAt: true,
            },
          },
        },
      }),
    );
    if (!route) return false;
    if (route.targetOrgId === installation.space.organizationId) return true;
    return (
      route.targetOrg.allowSharedWhatsappBusiness &&
      route.targetOrg.sharedWhatsappBusinessApprovedAt !== null
    );
  }

  private async readConfig(ciphertext: string, id: string): Promise<WhatsAppBusinessConfig> {
    return JSON.parse(await this.secrets.load(ciphertext, id)) as WhatsAppBusinessConfig;
  }
}

export function whatsappBusinessChallenge(verifyToken: string, request: Request): Response | null {
  const url = new URL(request.url);
  if (request.method !== "GET") return null;
  if (url.searchParams.get("hub.mode") !== "subscribe") {
    return new Response("Forbidden", { status: 403 });
  }
  if (url.searchParams.get("hub.verify_token") !== verifyToken) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
}
