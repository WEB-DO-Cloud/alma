type FiscalVoucherKind = "ncf" | "ecf";

type FiscalVoucherType = {
  code: string;
  kind: FiscalVoucherKind;
  name: string;
  nameEs: string;
};

/** Common DGII NCF (B) and e-CF (E) type codes. Names are explanatory, not a live catalog. */
const FISCAL_VOUCHER_TYPES: readonly FiscalVoucherType[] = [
  { code: "B01", kind: "ncf", name: "Tax credit invoice", nameEs: "Factura de crédito fiscal" },
  { code: "B02", kind: "ncf", name: "Consumer invoice", nameEs: "Factura de consumo" },
  { code: "B03", kind: "ncf", name: "Debit note", nameEs: "Nota de débito" },
  { code: "B04", kind: "ncf", name: "Credit note", nameEs: "Nota de crédito" },
  { code: "B11", kind: "ncf", name: "Purchase voucher", nameEs: "Comprobante de compras" },
  { code: "B13", kind: "ncf", name: "Minor expenses", nameEs: "Gastos menores" },
  { code: "B14", kind: "ncf", name: "Special regime", nameEs: "Regímenes especiales" },
  { code: "B15", kind: "ncf", name: "Government", nameEs: "Gubernamental" },
  {
    code: "E31",
    kind: "ecf",
    name: "Electronic tax credit invoice",
    nameEs: "Factura de crédito fiscal electrónica",
  },
  {
    code: "E32",
    kind: "ecf",
    name: "Electronic consumer invoice",
    nameEs: "Factura de consumo electrónica",
  },
  { code: "E33", kind: "ecf", name: "Electronic debit note", nameEs: "Nota de débito electrónica" },
  {
    code: "E34",
    kind: "ecf",
    name: "Electronic credit note",
    nameEs: "Nota de crédito electrónica",
  },
  { code: "E41", kind: "ecf", name: "Electronic purchases", nameEs: "Compras electrónico" },
  {
    code: "E43",
    kind: "ecf",
    name: "Electronic minor expenses",
    nameEs: "Gastos menores electrónico",
  },
  {
    code: "E44",
    kind: "ecf",
    name: "Electronic special regimes",
    nameEs: "Regímenes especiales electrónico",
  },
  { code: "E45", kind: "ecf", name: "Electronic government", nameEs: "Gubernamental electrónico" },
  { code: "E46", kind: "ecf", name: "Electronic exports", nameEs: "Exportaciones electrónico" },
  {
    code: "E47",
    kind: "ecf",
    name: "Electronic payments abroad",
    nameEs: "Pagos al exterior electrónico",
  },
];

const TYPE_BY_CODE = new Map(FISCAL_VOUCHER_TYPES.map((entry) => [entry.code, entry]));

type FiscalVoucherCheck = {
  raw: string;
  normalized: string;
  formatOk: boolean;
  kind: FiscalVoucherKind | "unknown";
  type: FiscalVoucherType | null;
  sequence: string | null;
  note: string;
};

const VERIFY =
  "Confirm current NCF and e-CF rules, sequences and ITBIS treatment on https://dgii.gov.do. This check is format and type only.";

function normalizeFiscalVoucher(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

/** Traditional NCF is 11 characters (B + type + 8-digit sequence). e-CF is 13 (E + type + 10 digits). */
export function validateFiscalVoucher(value: string): FiscalVoucherCheck {
  const normalized = normalizeFiscalVoucher(value);
  const ncf = /^B(\d{2})(\d{8})$/.exec(normalized);
  const ecf = /^E(\d{2})(\d{10})$/.exec(normalized);
  const match = ncf ?? ecf;
  if (!match) {
    return {
      raw: value,
      normalized,
      formatOk: false,
      kind: "unknown",
      type: null,
      sequence: null,
      note: VERIFY,
    };
  }
  const code = `${normalized[0]}${match[1]}`;
  const type = TYPE_BY_CODE.get(code) ?? null;
  return {
    raw: value,
    normalized,
    formatOk: true,
    kind: ncf ? "ncf" : "ecf",
    type,
    sequence: match[2] ?? null,
    note: type
      ? VERIFY
      : `${VERIFY} Type ${code} is well-formed but not in the common type list; look it up on DGII.`,
  };
}

type ItbisBreakdown = {
  base: number;
  rate: number;
  tax: number;
  total: number;
  note: string;
};

const ITBIS_NOTE =
  "Uses the rate you pass, or 18% as the usual standard ITBIS rate. Reduced and exempt treatments change; verify the current DGII list before invoicing.";

/** ITBIS on a taxable base. Amounts are rounded to cents. */
export function calculateItbis(base: number, rate = 0.18): ItbisBreakdown | { error: string } {
  if (!Number.isFinite(base) || base < 0) return { error: "Base must be a non-negative number." };
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    return { error: "Rate must be a fraction between 0 and 1, for example 0.18." };
  }
  const tax = Math.round(base * rate * 100) / 100;
  const total = Math.round((base + tax) * 100) / 100;
  return { base, rate, tax, total, note: ITBIS_NOTE };
}
