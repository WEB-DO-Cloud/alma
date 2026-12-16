import { describe, expect, it } from "vitest";
import { DOP_PER_USD, formatDopUsd } from "./alma-price";

describe("formatDopUsd", () => {
  it.each([
    [5900, { dop: "RD$3,540", usd: "US$59" }],
    [2000, { dop: "RD$1,200", usd: "US$20" }],
    [1250, { dop: "RD$750", usd: "US$13" }],
  ])("formats %i cents", (cents, expected) => {
    expect(formatDopUsd(cents)).toEqual(expected);
  });

  it("converts a whole dollar amount at the pesos-per-dollar rate", () => {
    expect(formatDopUsd(DOP_PER_USD * 100)).toEqual({ dop: "RD$3,600", usd: "US$60" });
  });
});
