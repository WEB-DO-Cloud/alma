import type { Actor } from "@rakazo/contracts";
import { beforeEach, expect, it, vi } from "vitest";
import { saveSectorChoice } from "./alma-activation.js";
import { ComputerLimitError } from "./computers/computers.js";
import type { PrismaClient } from "./database/client.js";

const createBot = vi.hoisted(() => vi.fn());

vi.mock("./bots/bot-repository.js", () => ({
  createRepos: () => ({ createBot }),
}));

function actor(): Actor {
  return {
    userId: "owner",
    spaceId: "home",
    email: "owner@example.test",
    isDeploymentOwner: false,
  };
}

function database(): PrismaClient {
  const profile = {
    organizationId: "org",
    userId: "owner",
    use: "personal",
    sector: "personal",
    source: "choice",
    appliedInstructions: null as string | null,
  };
  return {
    space: {
      findUnique: async () => ({
        organizationId: "org",
        organization: { modelCredits: null, billing: null, almaTrial: null },
      }),
    },
    member: { findUnique: async () => ({ role: "owner" }) },
    user: { findUnique: async () => ({ locale: "en" }) },
    message: { count: async () => 0 },
    signupSurvey: { upsert: async () => ({}) },
    activationEvent: { create: async () => ({}) },
    bot: { findMany: async () => [] },
    almaProfile: {
      findUnique: async () => profile,
      upsert: async () => profile,
      update: async ({ data }: { data: { appliedInstructions: string } }) => {
        profile.appliedInstructions = data.appliedInstructions;
        return profile;
      },
    },
  } as unknown as PrismaClient;
}

beforeEach(() => {
  vi.stubEnv("ALMA_ONBOARDING_V2", "true");
  createBot.mockReset();
  createBot.mockResolvedValue({ id: "bot-1" });
});

it("gives the starter assistant the team desktop a new bot gets", async () => {
  await expect(saveSectorChoice(database(), actor(), { use: "personal" })).resolves.toEqual({
    botId: "bot-1",
  });
  expect(createBot).toHaveBeenCalledOnce();
  expect(createBot.mock.calls[0]?.[1]).not.toHaveProperty("attachComputer");
});

it("creates the assistant without a desktop when the computer limit is reached", async () => {
  createBot.mockRejectedValueOnce(new ComputerLimitError(1));
  await expect(saveSectorChoice(database(), actor(), { use: "personal" })).resolves.toEqual({
    botId: "bot-1",
  });
  expect(createBot).toHaveBeenCalledTimes(2);
  expect(createBot.mock.calls[0]?.[1]).not.toHaveProperty("attachComputer");
  expect(createBot.mock.calls[1]?.[1]).toMatchObject({ attachComputer: false });
});
