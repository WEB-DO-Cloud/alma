import { describe, expect, it } from "vitest";
import { dominicanSystemInstruction, dominicanTurnInstruction } from "./dominican.prompt.js";
import { dominicanTools } from "./dominican.tool-definition.js";
import { DOMINICAN_AGENT_SKILLS } from "./dominican-skills.prompt.js";
import { dominicanToolHandlers } from "./dominican-tools.js";

const finish = async (result: unknown) => result;

describe("Dominican context layer", () => {
  it("never assumes the user is in the Dominican Republic and names official sources", () => {
    const text = dominicanSystemInstruction(true);
    expect(text).toContain("ALMAv1.0 is built for the Dominican Republic");
    expect(text).toContain("Never assume the user is in the Dominican Republic");
    expect(text).toContain("dr_official_sources");
    expect(text).toContain(".gob.do");
    expect(text).not.toMatch(/rakazo|deepseek|munito/i);
    expect(dominicanTurnInstruction({ timeZone: "America/Santo_Domingo" })).toContain(
      "Apply Dominican conventions",
    );
    expect(dominicanTurnInstruction({ locale: "es", timeZone: "Europe/Madrid" })).toBeUndefined();
  });

  it("exposes read-only tools the model can call", () => {
    expect(dominicanTools.map((tool) => tool.name)).toEqual([
      "dr_official_sources",
      "dr_validate",
      "dr_payroll",
      "dr_local_context",
    ]);
    expect(dominicanTools.every((tool) => tool.readOnly)).toBe(true);
  });

  it("routes an ITBIS question and validates a voucher through the tools", async () => {
    const sources = await dominicanToolHandlers.dr_official_sources!(
      {} as never,
      {
        args: { query: "ITBIS rate" },
        finish,
      } as never,
    );
    expect(sources).toMatchObject({ topic: "taxes" });

    const checked = await dominicanToolHandlers.dr_validate!(
      {} as never,
      {
        args: { voucher: "B0100000001", itbisBase: 100 },
        finish,
      } as never,
    );
    expect(checked).toMatchObject({
      voucher: { formatOk: true, type: { code: "B01" } },
      itbis: { tax: 18, total: 118 },
    });
  });

  it("ships Dominican workflow skills under 72-character descriptions", () => {
    expect(DOMINICAN_AGENT_SKILLS.map((skill) => skill.name)).toEqual([
      "Dominican invoicing",
      "Dominican real estate",
      "Dominican tourism",
      "Dominican WhatsApp replies",
    ]);
    for (const skill of DOMINICAN_AGENT_SKILLS) {
      expect(skill.description.length).toBeLessThanOrEqual(72);
      expect(skill.content).not.toMatch(/rakazo|deepseek|munito/i);
    }
  });
});
