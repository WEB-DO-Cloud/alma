import type { OrganizationPolicy } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { recordAuditEventInTransaction } from "../account/audit-events.js";
import { GUEST_ROLE, isOwnerRole } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";
import { cachedRead } from "../database/read-cache.js";
import { IsolationError } from "../database/scope.js";
import {
  lockOrganizationMembers,
  organizationRole,
  requireOrganizationManager,
} from "./organization-members.js";

export const organizationPolicySelect = {
  allowGuests: true,
  allowPersonalMcp: true,
  allowCustomApis: true,
  allowPersonalPlugins: true,
  allowPersonalModels: true,
  allowNeverAsk: true,
  allowPermanentApprovals: true,
  allowWhatsappLinked: true,
} as const satisfies Record<keyof OrganizationPolicy, true>;

type OrganizationPolicyDb = Pick<PrismaClient, "space"> &
  Partial<Pick<PrismaClient, "$queryRaw" | "$connect">>;

export async function organizationPolicyForSpace(
  db: OrganizationPolicyDb,
  spaceId: string,
): Promise<OrganizationPolicy> {
  return cachedRead(db, `organizationPolicyForSpace:${spaceId}`, async () => {
    if (typeof db.$queryRaw === "function" && typeof db.$connect === "function") {
      const rows = await db.$queryRaw<OrganizationPolicy[]>`
        SELECT
          o."allowGuests",
          o."allowPersonalMcp",
          o."allowCustomApis",
          o."allowPersonalPlugins",
          o."allowPersonalModels",
          o."allowNeverAsk",
          o."allowPermanentApprovals",
          o."allowWhatsappLinked"
        FROM spaces s
        JOIN organization o ON o.id = s."organizationId"
        WHERE s.id = ${spaceId}
        LIMIT 1
      `;
      if (rows[0]) return rows[0];
    }
    const { organization } = await db.space.findUniqueOrThrow({
      where: { id: spaceId },
      select: { organization: { select: organizationPolicySelect } },
    });
    return organization;
  });
}

export async function setOrganizationPolicy(
  prisma: PrismaClient,
  input: {
    userId: string;
    organizationId: string;
    key: keyof OrganizationPolicy;
    allowed: boolean;
  },
) {
  const { organizationId, userId, key, allowed } = input;
  return prisma.$transaction(async (tx) => {
    await lockOrganizationMembers(tx, organizationId);
    await requireOrganizationManager(tx, organizationId, userId);
    const changed =
      key === "allowWhatsappLinked"
        ? await tx.organization.updateMany({
            where: { id: organizationId, allowWhatsappLinked: !allowed },
            data: {
              allowWhatsappLinked: allowed,
              whatsappLinkedApprovedAt: allowed ? new Date() : null,
              whatsappLinkedApprovedByUserId: allowed ? userId : null,
            },
          })
        : await tx.organization.updateMany({
            where: { id: organizationId, [key]: !allowed },
            data: { [key]: allowed },
          });
    if (!changed.count) return false;
    await recordAuditEventInTransaction(tx, {
      action: "organization.policy.changed",
      actor: { type: "user", id: userId },
      organizationId,
      target: { type: "organization", id: organizationId },
      metadata: { key, allowed },
    });
    return true;
  });
}

type WhatsAppLinkedManagement = {
  organizationId: string;
  approved: boolean;
};

/**
 * The organization whose WhatsApp linked-device setting this person may manage: the
 * organization's owner/admin or the Space's owner. Guests and plain members are refused.
 */
export async function whatsappLinkedManagementForSpace(
  db: Pick<PrismaClient, "space">,
  scope: { spaceId: string; userId: string },
): Promise<WhatsAppLinkedManagement | null> {
  const space = await db.space.findUnique({
    where: { id: scope.spaceId, deletingAt: null },
    select: {
      organizationId: true,
      memberships: { where: { userId: scope.userId }, select: { role: true }, take: 1 },
      organization: {
        select: {
          members: { where: { userId: scope.userId }, select: { role: true }, take: 1 },
          allowWhatsappLinked: true,
          whatsappLinkedApprovedAt: true,
        },
      },
    },
  });
  if (!space) return null;
  const spaceMember = space.memberships[0];
  const member = space.organization.members[0];
  if (!spaceMember || !member) return null;
  const organizationManager =
    member.role !== GUEST_ROLE && organizationRole(member.role) !== "member";
  if (!organizationManager && !isOwnerRole(spaceMember.role)) return null;
  return {
    organizationId: space.organizationId,
    approved:
      space.organization.allowWhatsappLinked &&
      space.organization.whatsappLinkedApprovedAt !== null,
  };
}

/** Whether the Space's organization has enabled and approved WhatsApp linked-device pairing. */
export async function organizationWhatsappLinkedApprovedForSpace(
  db: Pick<PrismaClient, "space">,
  spaceId: string,
): Promise<boolean> {
  const space = await db.space.findUnique({
    where: { id: spaceId },
    select: {
      organization: {
        select: { allowWhatsappLinked: true, whatsappLinkedApprovedAt: true },
      },
    },
  });
  return Boolean(
    space?.organization.allowWhatsappLinked && space.organization.whatsappLinkedApprovedAt,
  );
}

/** Enable or disable Private QR pairing for the organization of the actor's current Space. */
export async function setOrganizationWhatsappLinked(
  prisma: PrismaClient,
  input: { userId: string; spaceId: string; enabled: boolean },
): Promise<{ enabled: boolean }> {
  const { userId, spaceId, enabled } = input;
  return prisma.$transaction(async (tx) => {
    const space = await tx.space.findUnique({
      where: { id: spaceId, deletingAt: null },
      select: { organizationId: true },
    });
    if (!space) throw new IsolationError();
    await lockOrganizationMembers(tx, space.organizationId);
    const managed = await whatsappLinkedManagementForSpace(tx, { spaceId, userId });
    if (!managed)
      throw new ClientError(
        "FORBIDDEN",
        "Only an organization owner or admin, or the Space owner, can change Private QR pairing",
      );
    await tx.organization.update({
      where: { id: managed.organizationId },
      data: {
        allowWhatsappLinked: enabled,
        whatsappLinkedApprovedAt: enabled ? new Date() : null,
        whatsappLinkedApprovedByUserId: enabled ? userId : null,
      },
    });
    await recordAuditEventInTransaction(tx, {
      action: "organization.policy.changed",
      actor: { type: "user", id: userId },
      organizationId: managed.organizationId,
      target: { type: "organization", id: managed.organizationId },
      metadata: { key: "allowWhatsappLinked", allowed: enabled },
    });
    return { enabled };
  });
}

/** Whether the actor manages shared WhatsApp Business routing opt-in for this Space's organization. */
export async function sharedWhatsappBusinessManagementForSpace(
  db: Pick<PrismaClient, "space">,
  scope: { spaceId: string; userId: string },
): Promise<{
  organizationId: string;
  organizationName: string;
  approved: boolean;
  canManage: boolean;
} | null> {
  const space = await db.space.findUnique({
    where: { id: scope.spaceId, deletingAt: null },
    select: {
      organizationId: true,
      memberships: { where: { userId: scope.userId }, select: { role: true }, take: 1 },
      organization: {
        select: {
          name: true,
          members: { where: { userId: scope.userId }, select: { role: true }, take: 1 },
          allowSharedWhatsappBusiness: true,
          sharedWhatsappBusinessApprovedAt: true,
        },
      },
    },
  });
  if (!space) return null;
  const spaceMember = space.memberships[0];
  const member = space.organization.members[0];
  if (!spaceMember || !member) return null;
  const organizationManager =
    member.role !== GUEST_ROLE && organizationRole(member.role) !== "member";
  const canManage = organizationManager || isOwnerRole(spaceMember.role);
  return {
    organizationId: space.organizationId,
    organizationName: space.organization.name,
    approved:
      space.organization.allowSharedWhatsappBusiness &&
      space.organization.sharedWhatsappBusinessApprovedAt !== null,
    canManage,
  };
}

/** Whether the Space's organization has opted in to shared WhatsApp Business routing. */
export async function organizationSharedWhatsappBusinessApprovedForSpace(
  db: Pick<PrismaClient, "space">,
  spaceId: string,
): Promise<boolean> {
  const space = await db.space.findUnique({
    where: { id: spaceId },
    select: {
      organization: {
        select: { allowSharedWhatsappBusiness: true, sharedWhatsappBusinessApprovedAt: true },
      },
    },
  });
  return Boolean(
    space?.organization.allowSharedWhatsappBusiness &&
      space.organization.sharedWhatsappBusinessApprovedAt,
  );
}

/** Opt this Space's organization in or out of receiving routed messages from a shared WhatsApp Business number. */
export async function setOrganizationSharedWhatsappBusiness(
  prisma: PrismaClient,
  input: { userId: string; spaceId: string; enabled: boolean },
): Promise<{ enabled: boolean }> {
  const { userId, spaceId, enabled } = input;
  return prisma.$transaction(async (tx) => {
    const space = await tx.space.findUnique({
      where: { id: spaceId, deletingAt: null },
      select: { organizationId: true },
    });
    if (!space) throw new IsolationError();
    await lockOrganizationMembers(tx, space.organizationId);
    const managed = await sharedWhatsappBusinessManagementForSpace(tx, { spaceId, userId });
    if (!managed?.canManage) {
      throw new ClientError(
        "FORBIDDEN",
        "Only an organization owner or admin, or the Space owner, can change shared WhatsApp Business routing",
      );
    }
    await tx.organization.update({
      where: { id: managed.organizationId },
      data: {
        allowSharedWhatsappBusiness: enabled,
        sharedWhatsappBusinessApprovedAt: enabled ? new Date() : null,
        sharedWhatsappBusinessApprovedByUserId: enabled ? userId : null,
      },
    });
    await recordAuditEventInTransaction(tx, {
      action: "organization.policy.changed",
      actor: { type: "user", id: userId },
      organizationId: managed.organizationId,
      target: { type: "organization", id: managed.organizationId },
      metadata: { key: "allowSharedWhatsappBusiness", allowed: enabled },
    });
    return { enabled };
  });
}
