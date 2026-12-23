/** Digits only, for RNC, cédula and similar identifiers. */
function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function rncCheckDigit(body: string): number {
  const weights = [7, 9, 8, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 8; i += 1) sum += Number(body[i]) * weights[i]!;
  const rest = sum % 11;
  if (rest === 0) return 2;
  if (rest === 1) return 1;
  return 11 - rest;
}

function cedulaCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    let n = Number(body[i]) * ((i % 2) + 1);
    if (n > 9) n -= 9;
    sum += n;
  }
  return (10 - (sum % 10)) % 10;
}

type DominicanIdKind = "rnc" | "cedula";

type DominicanIdCheck = {
  kind: DominicanIdKind | "unknown";
  digits: string;
  formatOk: boolean;
  checkDigitOk: boolean;
  valid: boolean;
  lookup: string;
};

const LOOKUP =
  "Format and check digit only. Confirm the taxpayer is active with DGII's official RNC lookup at https://dgii.gov.do before relying on the name or status.";

/** 9-digit company RNC, or 11-digit cédula used as an RNC. */
export function validateRnc(value: string): DominicanIdCheck {
  const digits = digitsOnly(value);
  if (digits.length === 11) return validateCedula(value);
  const formatOk = digits.length === 9;
  const checkDigitOk = formatOk && rncCheckDigit(digits.slice(0, 8)) === Number(digits[8]);
  return {
    kind: formatOk ? "rnc" : "unknown",
    digits,
    formatOk,
    checkDigitOk,
    valid: formatOk && checkDigitOk,
    lookup: LOOKUP,
  };
}

/** 11-digit Dominican cédula with the official alternating 1-2 check. */
export function validateCedula(value: string): DominicanIdCheck {
  const digits = digitsOnly(value);
  const formatOk = digits.length === 11;
  const checkDigitOk = formatOk && cedulaCheckDigit(digits.slice(0, 10)) === Number(digits[10]);
  return {
    kind: formatOk ? "cedula" : "unknown",
    digits,
    formatOk,
    checkDigitOk,
    valid: formatOk && checkDigitOk,
    lookup: LOOKUP,
  };
}

export function validateDominicanId(value: string): DominicanIdCheck {
  const digits = digitsOnly(value);
  if (digits.length === 11) return validateCedula(value);
  if (digits.length === 9) return validateRnc(value);
  return {
    kind: "unknown",
    digits,
    formatOk: false,
    checkDigitOk: false,
    valid: false,
    lookup: LOOKUP,
  };
}
