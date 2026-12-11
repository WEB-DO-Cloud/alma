import type { Actor } from "@rakazo/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SectorChoiceForbiddenError,
  saveSectorChoice,
  sectorChoiceState,
} from "./alma-activation.js";
import type { PrismaClient } from "./database/client.js";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl
    ? describe
    : describe.skip;

function actor(userId: string, spaceId: string): Actor {
  return {
    userId,
    spaceId,
    email: `${userId}@example.test`,
    isDeploymentOwner: false,
  };
}

describePostgres("sector choice under row-level security", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const guestId = `sector-guest-${suffix}`;
  const hostId = `sector-host-${suffix}`;
  const guestOrgId = `sector-guest-org-${suffix}`;
  const hostOrgId = `sector-host-org-${suffix}`;
  const visitedOrgId = `sector-visited-org-${suffix}`;
  const guestSpaceId = `sector-guest-space-${suffix}`;
  const hostSpaceId = `sector-host-space-${suffix}`;
  const visitedSpaceId = `sector-visited-space-${suffix}`;
  const guestAtHome = actor(guestId, guestSpaceId);
  const guestVisiting = actor(guestId, visitedSpaceId);
  const hostAtHome = actor(hostId, hostSpaceId);
  let owner: ReturnType<typeof createDb>;
  let app: ReturnType<typeof createDb>;
  let system: PrismaClient;

  beforeEach(() => {
    vi.stubEnv("ALMA_ONBOARDING_V2", "true");
  });

  beforeAll(async () => {
    owner = createDb(migrationUrl!);
    app = createDb(runtimeUrl!);
    system = owner.prisma;
    const createdAt = new Date();
    await system.user.createMany({
      data: [
        { id: guestId, name: "Guest", email: guestAtHome.email, emailVerified: false },
        { id: hostId, name: "Host", email: hostAtHome.email, emailVerified: false },
      ],
    });
    await system.organization.createMany({
      data: [
        { id: guestOrgId, name: "Guest org", slug: guestOrgId, createdAt },
        { id: hostOrgId, name: "Host org", slug: hostOrgId, createdAt },
        { id: visitedOrgId, name: "Visited org", slug: visitedOrgId, createdAt },
      ],
    });
    await system.space.createMany({
      data: [
        { id: guestSpaceId, organizationId: guestOrgId, name: "Personal", isDefault: true },
        { id: hostSpaceId, organizationId: hostOrgId, name: "Personal", isDefault: true },
        { id: visitedSpaceId, organizationId: visitedOrgId, name: "Personal", isDefault: true },
      ],
    });
    await system.member.createMany({
      data: [
        {
          id: `guest-own-${suffix}`,
          organizationId: guestOrgId,
          userId: guestId,
          role: "owner",
          createdAt,
        },
        {
          id: `host-own-${suffix}`,
          organizationId: hostOrgId,
          userId: hostId,
          role: "owner",
          createdAt,
        },
        {
          id: `visited-own-${suffix}`,
          organizationId: visitedOrgId,
          userId: hostId,
          role: "owner",
          createdAt,
        },
        {
          id: `visited-guest-${suffix}`,
          organizationId: visitedOrgId,
          userId: guestId,
          role: "guest",
          createdAt,
        },
      ],
    });
    // The default-space trigger copies the organization role. An invite then sets the space role.
    await system.spaceMember.updateMany({
      where: { spaceId: visitedSpaceId, userId: guestId },
      data: { role: "member" },
    });
    await runAsSystem("seed the guest's own sector profile", () =>
      system.almaProfile.create({
        data: {
          organizationId: guestOrgId,
          userId: guestId,
          use: "personal",
          sector: "personal",
          source: "choice",
        },
      }),
    );
  });

  afterAll(async () => {
    if (system) {
      await system.organization.deleteMany({
        where: { id: { in: [guestOrgId, hostOrgId, visitedOrgId] } },
      });
      await system.user.deleteMany({ where: { id: { in: [guestId, hostId] } } });
    }
    await owner?.prisma.$disconnect();
    await owner?.pool.end();
    await app?.prisma.$disconnect();
    await app?.pool.end();
  });

  it("does not ask a guest in someone else's space, and saving is forbidden rather than rejected by row-level security", async () => {
    const state = await runAsTenant({ spaceId: visitedSpaceId, userId: guestId }, () =>
      sectorChoiceState(app.prisma, guestVisiting),
    );
    expect(state).toMatchObject({ onboardingV2: true, needsSectorChoice: false });

    await expect(
      runAsTenant({ spaceId: visitedSpaceId, userId: guestId }, () =>
        saveSectorChoice(app.prisma, guestVisiting, { use: "personal" }),
      ),
    ).rejects.toBeInstanceOf(SectorChoiceForbiddenError);

    const profiles = await runAsSystem("read profiles after a guest save", () =>
      system.almaProfile.findMany({
        where: { organizationId: { in: [visitedOrgId, guestOrgId] } },
        select: { organizationId: true, use: true },
      }),
    );
    expect(profiles).toEqual([{ organizationId: guestOrgId, use: "personal" }]);
  });

  it("asks an owner of a new organization and stores the profile on the current space's organization", async () => {
    const state = await runAsTenant({ spaceId: hostSpaceId, userId: hostId }, () =>
      sectorChoiceState(app.prisma, hostAtHome),
    );
    expect(state.needsSectorChoice).toBe(true);

    const saved = await runAsTenant({ spaceId: hostSpaceId, userId: hostId }, () =>
      saveSectorChoice(app.prisma, hostAtHome, { use: "skip" }),
    );
    expect(saved).toEqual({ botId: null });

    const profile = await runAsSystem("read the owner's saved profile", () =>
      system.almaProfile.findUnique({ where: { organizationId: hostOrgId } }),
    );
    expect(profile).toMatchObject({
      organizationId: hostOrgId,
      userId: hostId,
      use: "skip",
      source: "choice",
    });
  });

  it("does not ask an owner who already has a profile", async () => {
    const state = await runAsTenant({ spaceId: guestSpaceId, userId: guestId }, () =>
      sectorChoiceState(app.prisma, guestAtHome),
    );
    expect(state).toMatchObject({
      needsSectorChoice: false,
      almaUse: "personal",
      almaSector: "personal",
      almaProfileSource: "choice",
    });
  });
});
