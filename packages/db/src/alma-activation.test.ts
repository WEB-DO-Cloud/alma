import type { Actor } from "@rakazo/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SectorChoiceForbiddenError,
  saveSectorChoice,
  sectorChoiceState,
} from "./alma-activation.js";
import type { PrismaClient } from "./database/client.js";

/**
 * Row-level security on alma_profiles shows and accepts a row only for the organization that
 * owns the selected space. A write for any other organization fails the way Postgres does.
 */
class RowSecurityError extends Error {
  constructor(table: string) {
    super(`new row violates row-level security policy for table "${table}"`);
    this.name = "RowSecurityError";
  }
}

type Profile = {
  organizationId: string;
  userId: string;
  use: string;
  sector: string | null;
  source: string;
};

function actor(userId: string, spaceId: string): Actor {
  return {
    userId,
    spaceId,
    email: `${userId}@example.test`,
    isDeploymentOwner: false,
  };
}

function database() {
  const spaces = new Map<string, { organizationId: string }>();
  const members = new Map<string, { role: string }>();
  const profiles = new Map<string, Profile>();
  let sessionSpaceId = "";

  const visible = (organizationId: string) =>
    spaces.get(sessionSpaceId)?.organizationId === organizationId;

  const prisma = {
    space: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const space = spaces.get(where.id);
        if (!space) return null;
        return {
          organizationId: space.organizationId,
          organization: { modelCredits: null, billing: null, almaTrial: null },
        };
      },
    },
    member: {
      findUnique: async ({
        where,
      }: {
        where: { organizationId_userId: { organizationId: string; userId: string } };
      }) =>
        members.get(
          `${where.organizationId_userId.organizationId}:${where.organizationId_userId.userId}`,
        ) ?? null,
    },
    user: {
      findUnique: async () => ({ locale: "en" }),
    },
    message: {
      count: async () => 0,
    },
    signupSurvey: {
      upsert: async () => ({ userId: "saved" }),
    },
    activationEvent: {
      create: async ({ data }: { data: { organizationId: string } }) => {
        if (!visible(data.organizationId)) throw new RowSecurityError("activation_events");
        return data;
      },
    },
    almaProfile: {
      findUnique: async ({ where }: { where: { organizationId: string } }) => {
        if (!visible(where.organizationId)) return null;
        return profiles.get(where.organizationId) ?? null;
      },
      create: async ({ data }: { data: Profile }) => {
        if (!visible(data.organizationId)) throw new RowSecurityError("alma_profiles");
        profiles.set(data.organizationId, data);
        return data;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { organizationId: string };
        create: Profile;
        update: Partial<Profile>;
      }) => {
        if (!visible(where.organizationId)) throw new RowSecurityError("alma_profiles");
        const next = { ...(profiles.get(where.organizationId) ?? create), ...update };
        profiles.set(where.organizationId, next);
        return next;
      },
    },
  };

  return {
    prisma: prisma as unknown as PrismaClient,
    profiles,
    enter(spaceId: string) {
      sessionSpaceId = spaceId;
    },
    space(spaceId: string, organizationId: string) {
      spaces.set(spaceId, { organizationId });
    },
    member(organizationId: string, userId: string, role: string) {
      members.set(`${organizationId}:${userId}`, { role });
    },
    profile(profile: Profile) {
      profiles.set(profile.organizationId, profile);
    },
  };
}

describe("sector choice for the current space", () => {
  beforeEach(() => {
    vi.stubEnv("ALMA_ONBOARDING_V2", "true");
  });

  it("does not ask a guest who already has a profile on their own organization, and the save is refused", async () => {
    const db = database();
    db.space("guest-home", "guest-org");
    db.space("host-space", "host-org");
    db.member("guest-org", "guest", "owner");
    db.member("host-org", "guest", "guest");
    db.member("host-org", "host", "owner");
    db.profile({
      organizationId: "guest-org",
      userId: "guest",
      use: "personal",
      sector: "personal",
      source: "choice",
    });
    const guest = actor("guest", "host-space");
    db.enter(guest.spaceId);

    await expect(sectorChoiceState(db.prisma, guest)).resolves.toMatchObject({
      onboardingV2: true,
      needsSectorChoice: false,
    });
    await expect(saveSectorChoice(db.prisma, guest, { use: "personal" })).rejects.toBeInstanceOf(
      SectorChoiceForbiddenError,
    );
    expect(db.profiles.has("host-org")).toBe(false);
    expect(db.profiles.get("guest-org")).toMatchObject({ use: "personal", sector: "personal" });
  });

  it("does not ask an ordinary member of an organization that has no profile", async () => {
    const db = database();
    db.space("shared", "org");
    db.member("org", "member", "member");
    const member = actor("member", "shared");
    db.enter(member.spaceId);

    await expect(sectorChoiceState(db.prisma, member)).resolves.toMatchObject({
      needsSectorChoice: false,
    });
    await expect(saveSectorChoice(db.prisma, member, { use: "skip" })).rejects.toBeInstanceOf(
      SectorChoiceForbiddenError,
    );
    expect(db.profiles.has("org")).toBe(false);
  });

  it("asks an owner of a new organization and saves the profile on that organization", async () => {
    const db = database();
    db.space("home", "new-org");
    db.member("new-org", "owner", "owner");
    const owner = actor("owner", "home");
    db.enter(owner.spaceId);

    await expect(sectorChoiceState(db.prisma, owner)).resolves.toMatchObject({
      onboardingV2: true,
      needsSectorChoice: true,
      almaUse: null,
    });
    await expect(saveSectorChoice(db.prisma, owner, { use: "skip" })).resolves.toEqual({
      botId: null,
    });
    expect(db.profiles.get("new-org")).toMatchObject({
      organizationId: "new-org",
      userId: "owner",
      use: "skip",
      source: "choice",
    });
    await expect(sectorChoiceState(db.prisma, owner)).resolves.toMatchObject({
      needsSectorChoice: false,
      almaUse: "skip",
      almaProfileSource: "choice",
    });
  });

  it("does not ask an owner whose organization already has a profile", async () => {
    const db = database();
    db.space("home", "org");
    db.member("org", "owner", "admin, owner");
    db.profile({
      organizationId: "org",
      userId: "owner",
      use: "work",
      sector: "abogados",
      source: "choice",
    });
    const owner = actor("owner", "home");
    db.enter(owner.spaceId);

    await expect(sectorChoiceState(db.prisma, owner)).resolves.toMatchObject({
      needsSectorChoice: false,
      almaUse: "work",
      almaSector: "abogados",
      almaProfileSource: "choice",
    });
  });
});
