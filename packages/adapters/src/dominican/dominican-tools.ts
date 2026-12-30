import {
  calculateItbis,
  dominicanBankingReference,
  dominicanHolidayOn,
  dominicanHolidays,
  estimatePayroll,
  estimateRegalia,
  estimateSeverance,
  findDominicanPlace,
  formatDop,
  formatDrDate,
  routeDominicanSources,
  validateDominicanId,
  validateFiscalVoucher,
} from "@rakazo/core";
import type { ToolHandlers } from "../runs/tools/run-tool-gate.js";

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export const dominicanToolHandlers: ToolHandlers = {
  async dr_official_sources(_ctx, call) {
    return call.finish(
      routeDominicanSources({
        topic: asString(call.args.topic),
        query: asString(call.args.query),
      }),
    );
  },
  async dr_validate(_ctx, call) {
    const id = asString(call.args.id);
    const voucher = asString(call.args.voucher);
    const itbisBase = asNumber(call.args.itbisBase);
    const itbisRate = asNumber(call.args.itbisRate);
    if (!id && !voucher && itbisBase === undefined) {
      return call.finish({ error: "Pass an id, a voucher, or an itbisBase." });
    }
    return call.finish({
      ...(id ? { id: validateDominicanId(id) } : {}),
      ...(voucher ? { voucher: validateFiscalVoucher(voucher) } : {}),
      ...(itbisBase !== undefined ? { itbis: calculateItbis(itbisBase, itbisRate ?? 0.18) } : {}),
    });
  },
  async dr_payroll(_ctx, call) {
    const monthlySalary = asNumber(call.args.monthlySalary);
    if (monthlySalary === undefined) return call.finish({ error: "monthlySalary is required." });
    const monthsWorked = asNumber(call.args.monthsWorked);
    const payroll = estimatePayroll(monthlySalary);
    return call.finish({
      payroll,
      formattedSalary: formatDop(monthlySalary),
      ...(monthsWorked !== undefined
        ? { regalia: estimateRegalia(monthlySalary, monthsWorked) }
        : {}),
      ...(call.args.includeSeverance === true && monthsWorked !== undefined
        ? { severance: estimateSeverance(monthlySalary, monthsWorked) }
        : {}),
    });
  },
  async dr_local_context(_ctx, call) {
    const year = asNumber(call.args.year) ?? new Date().getUTCFullYear();
    const date = asString(call.args.date);
    const place = asString(call.args.place);
    return call.finish({
      holidays: dominicanHolidays(year).map((holiday) => ({
        ...holiday,
        observedDateDr: formatDrDate(holiday.observedDate),
      })),
      ...(date ? { holidayOnDate: dominicanHolidayOn(date) ?? null } : {}),
      places: findDominicanPlace(place ?? ""),
      ...(call.args.banking === true ? { banking: dominicanBankingReference() } : {}),
    });
  },
};
