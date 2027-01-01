type DominicanHoliday = {
  id: string;
  name: string;
  nameEs: string;
  /** Calendar date before Ley 139-97 observation rules. */
  calendarDate: string;
  /** Observed date after movable-holiday rules. */
  observedDate: string;
  movable: boolean;
};

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(year: number, month: number, day: number, delta: number): Date {
  const date = utcDate(year, month, day);
  date.setUTCDate(date.getUTCDate() + delta);
  return date;
}

function isoFromDate(date: Date): string {
  return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Anonymous Gregorian algorithm. Returns month 1-12 and day. */
export function gregorianEaster(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/**
 * Ley 139-97: Tuesday or Wednesday moves to the previous Monday; Thursday or Friday
 * moves to the following Monday. Saturday, Sunday and Monday stay. Fixed national
 * dates and Good Friday are not moved.
 */
export function observedHolidayDate(
  year: number,
  month: number,
  day: number,
  movable: boolean,
): string {
  if (!movable) return iso(year, month, day);
  const date = utcDate(year, month, day);
  const weekday = date.getUTCDay();
  if (weekday === 2 || weekday === 3) return isoFromDate(addDays(year, month, day, 1 - weekday));
  if (weekday === 4) return isoFromDate(addDays(year, month, day, 4));
  if (weekday === 5) return isoFromDate(addDays(year, month, day, 3));
  return iso(year, month, day);
}

type HolidayDef = {
  id: string;
  name: string;
  nameEs: string;
  movable: boolean;
  date: (year: number) => { month: number; day: number };
};

const HOLIDAYS: readonly HolidayDef[] = [
  {
    id: "new-year",
    name: "New Year's Day",
    nameEs: "Año Nuevo",
    movable: false,
    date: () => ({ month: 1, day: 1 }),
  },
  {
    id: "reyes",
    name: "Epiphany",
    nameEs: "Día de los Santos Reyes",
    movable: true,
    date: () => ({ month: 1, day: 6 }),
  },
  {
    id: "altagracia",
    name: "Our Lady of Altagracia",
    nameEs: "Día de la Altagracia",
    movable: false,
    date: () => ({ month: 1, day: 21 }),
  },
  {
    id: "duarte",
    name: "Duarte Day",
    nameEs: "Día de Duarte",
    movable: true,
    date: () => ({ month: 1, day: 26 }),
  },
  {
    id: "independence",
    name: "Independence Day",
    nameEs: "Día de la Independencia",
    movable: false,
    date: () => ({ month: 2, day: 27 }),
  },
  {
    id: "good-friday",
    name: "Good Friday",
    nameEs: "Viernes Santo",
    movable: false,
    date: (year) => {
      const easter = gregorianEaster(year);
      const friday = addDays(year, easter.month, easter.day, -2);
      return { month: friday.getUTCMonth() + 1, day: friday.getUTCDate() };
    },
  },
  {
    id: "labor",
    name: "Labour Day",
    nameEs: "Día del Trabajo",
    movable: true,
    date: () => ({ month: 5, day: 1 }),
  },
  {
    id: "corpus-christi",
    name: "Corpus Christi",
    nameEs: "Corpus Christi",
    movable: true,
    date: (year) => {
      const easter = gregorianEaster(year);
      const corpus = addDays(year, easter.month, easter.day, 60);
      return { month: corpus.getUTCMonth() + 1, day: corpus.getUTCDate() };
    },
  },
  {
    id: "restoration",
    name: "Restoration Day",
    nameEs: "Día de la Restauración",
    movable: false,
    date: () => ({ month: 8, day: 16 }),
  },
  {
    id: "mercedes",
    name: "Our Lady of Mercedes",
    nameEs: "Día de las Mercedes",
    movable: true,
    date: () => ({ month: 9, day: 24 }),
  },
  {
    id: "constitution",
    name: "Constitution Day",
    nameEs: "Día de la Constitución",
    movable: true,
    date: () => ({ month: 11, day: 6 }),
  },
  {
    id: "christmas",
    name: "Christmas Day",
    nameEs: "Navidad",
    movable: false,
    date: () => ({ month: 12, day: 25 }),
  },
];

export function dominicanHolidays(year: number): DominicanHoliday[] {
  if (!Number.isInteger(year) || year < 1970 || year > 2100) return [];
  return HOLIDAYS.map((holiday) => {
    const { month, day } = holiday.date(year);
    return {
      id: holiday.id,
      name: holiday.name,
      nameEs: holiday.nameEs,
      calendarDate: iso(year, month, day),
      observedDate: observedHolidayDate(year, month, day, holiday.movable),
      movable: holiday.movable,
    };
  });
}

export function dominicanHolidayOn(isoDate: string): DominicanHoliday | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return undefined;
  const year = Number(match[1]);
  return dominicanHolidays(year).find(
    (holiday) => holiday.observedDate === isoDate || holiday.calendarDate === isoDate,
  );
}
