import { describe, expect, it } from "vitest";
import {
  dominicanHolidayOn,
  dominicanHolidays,
  gregorianEaster,
  observedHolidayDate,
} from "./holidays.js";

describe("Dominican holidays", () => {
  it("computes Easter and keeps fixed national dates", () => {
    expect(gregorianEaster(2026)).toEqual({ month: 4, day: 5 });
    const holidays = dominicanHolidays(2026);
    expect(holidays.find((holiday) => holiday.id === "independence")).toMatchObject({
      calendarDate: "2026-02-27",
      observedDate: "2026-02-27",
    });
    expect(holidays.find((holiday) => holiday.id === "good-friday")?.calendarDate).toBe(
      "2026-04-03",
    );
  });

  it("moves a Tuesday or Wednesday holiday to the previous Monday under Ley 139-97", () => {
    // 2026-01-06 is a Tuesday.
    expect(observedHolidayDate(2026, 1, 6, true)).toBe("2026-01-05");
    expect(dominicanHolidayOn("2026-01-05")?.id).toBe("reyes");
  });
});
