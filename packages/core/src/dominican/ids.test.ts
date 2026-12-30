import { describe, expect, it } from "vitest";
import { validateCedula, validateDominicanId, validateRnc } from "./ids.js";

function rncWithCheck(body: string): string {
  const weights = [7, 9, 8, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 8; i += 1) sum += Number(body[i]) * weights[i]!;
  const rest = sum % 11;
  const check = rest === 0 ? 2 : rest === 1 ? 1 : 11 - rest;
  return `${body}${check}`;
}

function cedulaWithCheck(body: string): string {
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    let n = Number(body[i]) * ((i % 2) + 1);
    if (n > 9) n -= 9;
    sum += n;
  }
  return `${body}${(10 - (sum % 10)) % 10}`;
}

describe("Dominican identifiers", () => {
  it("accepts a 9-digit RNC with a valid check digit and rejects a wrong one", () => {
    const valid = rncWithCheck("13188068");
    expect(validateRnc(valid).valid).toBe(true);
    expect(validateRnc(`${valid.slice(0, 8)}${(Number(valid[8]) + 1) % 10}`).valid).toBe(false);
    expect(validateRnc("123").formatOk).toBe(false);
  });

  it("accepts an 11-digit cédula with a valid check digit", () => {
    const valid = cedulaWithCheck("0011234567");
    expect(validateCedula(valid)).toMatchObject({ kind: "cedula", valid: true });
    expect(validateDominicanId(valid).kind).toBe("cedula");
    expect(validateCedula("00112345678").valid).toBe(false);
  });
});
