/**
 * Statutory TSS contribution structure used as a worksheet, not a live bulletin.
 * Caps and percentages change; verify on https://tss.gob.do and https://mt.gob.do.
 */
const TSS_REFERENCE = {
  sfsEmployee: 0.0304,
  sfsEmployer: 0.0709,
  afpEmployee: 0.0287,
  afpEmployer: 0.071,
  srlEmployerMin: 0.011,
  srlEmployerMax: 0.013,
  infotepEmployer: 0.01,
  note: "Reference percentages from the TSS contribution structure. Salary caps, SRL risk class and any reform must be verified on tss.gob.do before payroll is filed.",
} as const;

type PayrollEstimate = {
  monthlySalary: number;
  employee: { sfs: number; afp: number; total: number };
  employer: { sfs: number; afp: number; srlMin: number; srlMax: number; infotep: number };
  netBeforeIsr: number;
  note: string;
};

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

export function estimatePayroll(monthlySalary: number): PayrollEstimate | { error: string } {
  if (!Number.isFinite(monthlySalary) || monthlySalary < 0) {
    return { error: "Monthly salary must be a non-negative number." };
  }
  const employeeSfs = money(monthlySalary * TSS_REFERENCE.sfsEmployee);
  const employeeAfp = money(monthlySalary * TSS_REFERENCE.afpEmployee);
  return {
    monthlySalary,
    employee: {
      sfs: employeeSfs,
      afp: employeeAfp,
      total: money(employeeSfs + employeeAfp),
    },
    employer: {
      sfs: money(monthlySalary * TSS_REFERENCE.sfsEmployer),
      afp: money(monthlySalary * TSS_REFERENCE.afpEmployer),
      srlMin: money(monthlySalary * TSS_REFERENCE.srlEmployerMin),
      srlMax: money(monthlySalary * TSS_REFERENCE.srlEmployerMax),
      infotep: money(monthlySalary * TSS_REFERENCE.infotepEmployer),
    },
    netBeforeIsr: money(monthlySalary - employeeSfs - employeeAfp),
    note: `${TSS_REFERENCE.note} ISR withholding is not included; look up the current DGII scale.`,
  };
}

type RegaliaEstimate = {
  monthlyOrdinarySalary: number;
  monthsWorked: number;
  amount: number;
  note: string;
};

/** Christmas salary (regalía pascual): one twelfth of ordinary salary earned in the calendar year. */
export function estimateRegalia(
  monthlyOrdinarySalary: number,
  monthsWorked: number,
): RegaliaEstimate | { error: string } {
  if (!Number.isFinite(monthlyOrdinarySalary) || monthlyOrdinarySalary < 0) {
    return { error: "Monthly ordinary salary must be a non-negative number." };
  }
  if (!Number.isFinite(monthsWorked) || monthsWorked < 0 || monthsWorked > 12) {
    return { error: "Months worked must be between 0 and 12." };
  }
  return {
    monthlyOrdinarySalary,
    monthsWorked,
    amount: money((monthlyOrdinarySalary * monthsWorked) / 12),
    note: "Regalía pascual is due by 20 December. Confirm the current Labor Code rule and any excluded pay on mt.gob.do.",
  };
}

type SeveranceEstimate = {
  monthsWorked: number;
  dailySalary: number;
  preavisoDays: number;
  cesantiaDays: number;
  preavisoAmount: number;
  cesantiaAmount: number;
  note: string;
};

function preavisoDays(months: number): number {
  if (months < 3) return 0;
  if (months < 6) return 7;
  if (months < 12) return 14;
  return 28;
}

function cesantiaDays(months: number): number {
  if (months < 3) return 0;
  if (months < 6) return 6;
  if (months < 12) return 13;
  const years = months / 12;
  if (years < 5) return Math.round(21 * years);
  return Math.round(23 * years);
}

/** Preaviso and cesantía days from Código de Trabajo arts. 76 and 80, as a worksheet. */
export function estimateSeverance(
  monthlyOrdinarySalary: number,
  monthsWorked: number,
): SeveranceEstimate | { error: string } {
  if (!Number.isFinite(monthlyOrdinarySalary) || monthlyOrdinarySalary < 0) {
    return { error: "Monthly ordinary salary must be a non-negative number." };
  }
  if (!Number.isFinite(monthsWorked) || monthsWorked < 0) {
    return { error: "Months worked must be a non-negative number." };
  }
  const dailySalary = money(monthlyOrdinarySalary / 23.83);
  const notice = preavisoDays(monthsWorked);
  const cesantia = cesantiaDays(monthsWorked);
  return {
    monthsWorked,
    dailySalary,
    preavisoDays: notice,
    cesantiaDays: cesantia,
    preavisoAmount: money(dailySalary * notice),
    cesantiaAmount: money(dailySalary * cesantia),
    note: "Worksheet from Código de Trabajo arts. 76 and 80, using a 23.83-day month. Confirm tenure, cause and current rules on mt.gob.do. This is not legal advice.",
  };
}
