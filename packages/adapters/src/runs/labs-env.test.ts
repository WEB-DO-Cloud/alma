import { LAB_FEATURES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { deploymentLabsFromEnv } from "./labs-env.js";

describe("deploymentLabsFromEnv", () => {
  it("enables every finished workspace feature by default", () => {
    expect(deploymentLabsFromEnv({})).toEqual([...LAB_FEATURES]);
  });

  it("restores board-only opt-in when ALMA_LABS_OPT_IN is true", () => {
    expect(deploymentLabsFromEnv({ ALMA_LABS_OPT_IN: "true" })).toEqual([]);
    expect(
      deploymentLabsFromEnv({ ALMA_LABS_OPT_IN: "true", TICKET_BOARD_ENABLED: "true" }),
    ).toEqual(["board"]);
  });
});
