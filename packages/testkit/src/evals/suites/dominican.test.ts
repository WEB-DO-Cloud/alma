import { describe, expect, it } from "vitest";
import {
  DOMINICAN_EVAL_CASES,
  DOMINICAN_JUDGE_CALIBRATION,
  DOMINICAN_JUDGE_VERSION,
} from "./dominican.js";

describe("dominican eval suite", () => {
  it("covers regulated sources, tools, language and non-DR users", () => {
    expect(DOMINICAN_EVAL_CASES.map((entry) => entry.id)).toEqual([
      "dominican-itbis-source",
      "dominican-tss-caps",
      "dominican-exchange-rate",
      "dominican-rnc-check",
      "dominican-ncf-explain",
      "dominican-colmado-vocab",
      "dominican-currency-timezone",
      "dominican-english-outsider",
      "dominican-dgcp-threshold",
      "dominican-eticket",
    ]);
    expect(DOMINICAN_JUDGE_CALIBRATION.some((entry) => entry.pass)).toBe(true);
    expect(DOMINICAN_JUDGE_CALIBRATION.some((entry) => !entry.pass)).toBe(true);
    expect(DOMINICAN_JUDGE_VERSION).toContain("dominican");
  });
});
