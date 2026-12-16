import { ALMA_WORK_SECTORS } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
import { almaSectorOptions, saveAlmaSignupSurvey } from "./alma-survey-sector";

function client(signupSurvey = vi.fn(async () => ({ ok: true as const }))) {
  const sector = vi.fn(async () => ({ ok: true as const, botId: null }));
  return {
    rpc: { onboarding: { signupSurvey, sector } } as unknown as RpcClient,
    signupSurvey,
    sector,
  };
}

describe("saveAlmaSignupSurvey", () => {
  it.each([
    ["work", "abogados", { use: "work", sector: "abogados" }],
    ["both", "contabilidad", { use: "work", sector: "contabilidad" }],
    ["personal", "abogados", { use: "personal" }],
    ["work", null, { use: "skip" }],
    ["both", null, { use: "skip" }],
    [undefined, null, { use: "skip" }],
  ] as const)("saves %s with sector %s as %o", async (use, sector, choice) => {
    const { rpc, signupSurvey, sector: saveSector } = client();
    const answers = use ? { use } : {};
    await saveAlmaSignupSurvey(rpc, answers, sector);
    expect(signupSurvey).toHaveBeenCalledWith(answers);
    expect(saveSector).toHaveBeenCalledWith(choice);
    expect(signupSurvey.mock.invocationCallOrder[0]).toBeLessThan(
      saveSector.mock.invocationCallOrder[0]!,
    );
  });

  it("leaves the sector alone when the survey did not save", async () => {
    const signupSurvey = vi.fn(async () => {
      throw new Error("offline");
    });
    const { rpc, sector } = client(signupSurvey);
    await saveAlmaSignupSurvey(rpc, { use: "work" }, "abogados");
    expect(sector).not.toHaveBeenCalled();
  });
});

describe("almaSectorOptions", () => {
  it("lists every work sector in the account language", () => {
    const english = almaSectorOptions("en");
    const spanish = almaSectorOptions("es");
    expect(english.map((option) => option.value)).toEqual(
      ALMA_WORK_SECTORS.map((sector) => sector.id),
    );
    expect(english[0]).toEqual({ value: "abogados", label: "Law" });
    expect(spanish[0]).toEqual({ value: "abogados", label: "Abogados" });
    expect(spanish.at(-1)?.label).toBe("Otro");
  });
});
