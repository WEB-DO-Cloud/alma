import { describe, expect, it } from "vitest";
import { dominicanContextApplies } from "./context.js";
import { calculateItbis, validateFiscalVoucher } from "./fiscal.js";
import { dominicanHolidays } from "./holidays.js";
import { validateCedula, validateRnc } from "./ids.js";
import { estimatePayroll, estimateRegalia, estimateSeverance } from "./payroll.js";
import { DOMINICAN_PROVINCES, findDominicanPlace } from "./places.js";
import { routeDominicanSources } from "./sources.js";

/**
 * Offline Dominican benchmark: deterministic checks for source routing, identifiers,
 * vouchers, payroll worksheets, holidays and context signals. Model-judged Spanish
 * scenarios live in the dominican eval suite.
 */
describe("Dominican benchmark", () => {
  it("routes regulated questions to the matching official source", () => {
    const cases = [
      ["ITBIS y calendario tributario", "dgii"],
      ["topes de la TSS", "tss"],
      ["tasa de cambio del dólar", "bcrd"],
      ["umbral de compras públicas", "dgcp"],
      ["requisitos de e-Ticket", "dgm"],
      ["incentivo CONFOTUR", "mitur"],
      ["regalía pascual y salario mínimo", "mt"],
    ] as const;
    for (const [query, source] of cases) {
      expect(routeDominicanSources({ query }).sources.map((entry) => entry.id)).toContain(source);
    }
  });

  it("keeps identifier, voucher, payroll, holiday and place checks deterministic", () => {
    expect(validateRnc("131880682").formatOk).toBe(true);
    expect(validateCedula("00112345670").formatOk).toBe(true);
    expect(validateFiscalVoucher("E310000000001").type?.code).toBe("E31");
    expect(calculateItbis(200)).toMatchObject({ tax: 36 });
    expect(estimatePayroll(40_000)).toMatchObject({ monthlySalary: 40_000 });
    expect(estimateRegalia(40_000, 6)).toMatchObject({ amount: 20_000 });
    expect(estimateSeverance(40_000, 24)).toMatchObject({ preavisoDays: 28 });
    expect(dominicanHolidays(2026)).toHaveLength(12);
    expect(DOMINICAN_PROVINCES).toHaveLength(32);
    expect(findDominicanPlace("Punta Cana").hubs[0]?.name).toBe("Punta Cana");
    expect(dominicanContextApplies({ timeZone: "America/Santo_Domingo" })).toBe(true);
    expect(dominicanContextApplies({ locale: "fr-FR" })).toBe(false);
  });
});
