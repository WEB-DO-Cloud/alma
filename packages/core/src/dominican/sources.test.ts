import { describe, expect, it } from "vitest";
import { dominicanContextApplies } from "./context.js";
import { dominicanAddressLine, formatDop, formatDrDate } from "./conventions.js";
import { estimatePayroll, estimateRegalia } from "./payroll.js";
import { findDominicanPlace } from "./places.js";
import { routeDominicanSources } from "./sources.js";

describe("Dominican trusted sources", () => {
  it("routes ITBIS and exchange-rate questions to DGII and Banco Central", () => {
    expect(
      routeDominicanSources({ query: "tasa de ITBIS vigente" }).sources.map((s) => s.id),
    ).toEqual(["dgii"]);
    expect(routeDominicanSources({ topic: "exchange_rates" }).sources[0]?.domain).toBe(
      "bancentral.gov.do",
    );
    expect(routeDominicanSources({ query: "something else" }).topic).toBe("general");
  });
});

describe("Dominican context signals", () => {
  it("activates for Santo Domingo time or a DO locale, not for Spanish alone", () => {
    expect(dominicanContextApplies({ timeZone: "America/Santo_Domingo" })).toBe(true);
    expect(dominicanContextApplies({ locale: "es-DO" })).toBe(true);
    expect(dominicanContextApplies({ locale: "es", timeZone: "Europe/Madrid" })).toBe(false);
    expect(dominicanContextApplies({})).toBe(false);
  });
});

describe("Dominican local reference", () => {
  it("finds tourism hubs and estimates payroll without treating figures as live caps", () => {
    expect(findDominicanPlace("Bavaro").hubs.map((hub) => hub.name)).toContain("Bávaro");
    const payroll = estimatePayroll(50_000);
    expect(payroll).toMatchObject({ monthlySalary: 50_000 });
    expect("note" in payroll && payroll.note).toContain("tss.gob.do");
    expect(estimateRegalia(60_000, 12)).toMatchObject({ amount: 60_000 });
    expect(formatDrDate("2026-02-27")).toBe("27/02/2026");
    expect(formatDop(1234.5)).toMatch(/RD\$/);
    expect(
      dominicanAddressLine({
        street: "Calle El Sol 12",
        sector: "Naco",
        municipality: "Santo Domingo de Guzmán",
        province: "Distrito Nacional",
      }),
    ).toBe("Calle El Sol 12, Naco, Santo Domingo de Guzmán, Distrito Nacional");
  });
});
