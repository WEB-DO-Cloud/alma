import { describe, expect, it } from "vitest";
import { calculateItbis, validateFiscalVoucher } from "./fiscal.js";

describe("NCF and e-CF", () => {
  it("reads a traditional credit-fiscal NCF and an electronic consumer e-CF", () => {
    expect(validateFiscalVoucher("B01 00000001")).toMatchObject({
      formatOk: true,
      kind: "ncf",
      type: { code: "B01" },
      sequence: "00000001",
    });
    expect(validateFiscalVoucher("E320000000001")).toMatchObject({
      formatOk: true,
      kind: "ecf",
      type: { code: "E32" },
    });
    expect(validateFiscalVoucher("X9901").formatOk).toBe(false);
  });

  it("computes ITBIS on a taxable base", () => {
    expect(calculateItbis(1000)).toMatchObject({ tax: 180, total: 1180, rate: 0.18 });
    expect(calculateItbis(-1)).toEqual({ error: "Base must be a non-negative number." });
  });
});
