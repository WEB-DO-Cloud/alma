import type { ConnectorTool } from "@rakazo/adapter-kit";
import { DOMINICAN_SOURCE_TOPICS } from "@rakazo/core";

export const dominicanTools: ConnectorTool[] = [
  {
    name: "dr_official_sources",
    label: "Finding official Dominican sources",
    description:
      "Route a regulated or time-sensitive Dominican Republic question to official primary sources (DGII, TSS, Banco Central, DGCP, DGM, MITUR, Ministerio de Trabajo). Returns domains, home URLs and site: search queries. Then fetch those pages; do not invent current rates or deadlines.",
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          enum: [...DOMINICAN_SOURCE_TOPICS],
          description: "Subject area when it is already clear.",
        },
        query: {
          type: "string",
          description: "What to look up, used to pick sources and build site: searches.",
        },
      },
    },
    readOnly: true,
  },
  {
    name: "dr_validate",
    label: "Checking a Dominican identifier or voucher",
    description:
      "Check a Dominican RNC or cédula (format and check digit), or an NCF / e-CF voucher, and optionally compute ITBIS on a base amount. Format checks are not a DGII status lookup.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "RNC (9 digits) or cédula (11 digits)." },
        voucher: {
          type: "string",
          description: "NCF such as B0100000001 or e-CF such as E320000000001.",
        },
        itbisBase: { type: "number", description: "Taxable base for an ITBIS calculation." },
        itbisRate: {
          type: "number",
          description: "ITBIS rate as a fraction. Omit to use 0.18, then verify on DGII.",
        },
      },
    },
    readOnly: true,
  },
  {
    name: "dr_payroll",
    label: "Estimating Dominican payroll",
    description:
      "Estimate TSS employee and employer contributions, regalía pascual, and preaviso or cesantía from a monthly salary. Figures are a worksheet; verify current caps on tss.gob.do and mt.gob.do.",
    inputSchema: {
      type: "object",
      properties: {
        monthlySalary: { type: "number", description: "Monthly ordinary salary in DOP." },
        monthsWorked: {
          type: "number",
          description: "Months worked this year for regalía, or tenure in months for severance.",
        },
        includeSeverance: {
          type: "boolean",
          description:
            "When true, also estimate preaviso and cesantía from monthsWorked as tenure.",
        },
      },
      required: ["monthlySalary"],
    },
    readOnly: true,
  },
  {
    name: "dr_local_context",
    label: "Looking up Dominican local context",
    description:
      "Look up Dominican public holidays for a year, provinces and tourism hubs, or major banks and payment methods. Holiday dates follow Ley 139-97 where it applies.",
    inputSchema: {
      type: "object",
      properties: {
        year: { type: "integer", description: "Year for the holiday list." },
        date: { type: "string", description: "ISO date YYYY-MM-DD to test as a holiday." },
        place: { type: "string", description: "Province, municipality or tourism hub to find." },
        banking: { type: "boolean", description: "When true, include banks and payment methods." },
      },
    },
    readOnly: true,
  },
];
