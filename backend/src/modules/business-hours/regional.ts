import type { OpenInterval, Weekday } from "./business-hours.types.js";

/**
 * Regional working weeks and public-holiday calendars for the Gulf (FUN-07),
 * shipped with the product so an administrator applies them in one click
 * instead of typing them in.
 *
 *  - UAE: Monday to Friday (federal government since 2022; most private
 *    employers), plus the federal-government pattern with a short Friday.
 *  - KSA: Sunday to Thursday.
 *
 * Holiday dates: fixed-date holidays are exact. Islamic holidays follow the
 * Hijri calendar and are confirmed by moon sighting a few days before, so
 * the dates below are the expected (Umm al-Qura based) ones and are marked
 * `provisional`: an administrator moves them when the official announcement
 * differs. The admin screen and docs/admin say so.
 */

export type CountryCode = "AE" | "SA";

export interface RegionalPreset {
  id: string;
  country: CountryCode;
  name: string;
  description: string;
  /** IANA zone the working day is meant in; the SLA engine counts in its own configured zone. */
  timeZone: string;
  intervals: OpenInterval[];
}

export interface RegionalHoliday {
  date: string;
  name: string;
  nameAr: string;
  /** Hijri-calendar holiday: expected date, confirm against the official announcement. */
  provisional: boolean;
}

export interface RegionalCalendar {
  id: string;
  country: CountryCode;
  name: string;
  holidays: RegionalHoliday[];
}

const days = (list: Weekday[], start: string, end: string): OpenInterval[] =>
  list.map((weekday) => ({ weekday, start, end }));

const MON_FRI: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const MON_THU: Weekday[] = ["monday", "tuesday", "wednesday", "thursday"];
const SUN_THU: Weekday[] = ["sunday", "monday", "tuesday", "wednesday", "thursday"];

export const REGIONAL_PRESETS: readonly RegionalPreset[] = [
  {
    id: "uae-business",
    country: "AE",
    name: "UAE business week (Mon–Fri 08:00–17:00)",
    description: "United Arab Emirates, private sector: Monday to Friday, Saturday and Sunday off.",
    timeZone: "Asia/Dubai",
    intervals: days(MON_FRI, "08:00", "17:00"),
  },
  {
    id: "uae-government",
    country: "AE",
    name: "UAE government week (Mon–Thu 07:30–15:30, Fri 07:30–12:00)",
    description: "United Arab Emirates, federal government pattern: a short Friday for prayers.",
    timeZone: "Asia/Dubai",
    intervals: [...days(MON_THU, "07:30", "15:30"), { weekday: "friday", start: "07:30", end: "12:00" }],
  },
  {
    id: "ksa-business",
    country: "SA",
    name: "KSA business week (Sun–Thu 08:00–17:00)",
    description: "Kingdom of Saudi Arabia: Sunday to Thursday, Friday and Saturday off.",
    timeZone: "Asia/Riyadh",
    intervals: days(SUN_THU, "08:00", "17:00"),
  },
];

const fixed = (date: string, name: string, nameAr: string): RegionalHoliday => ({ date, name, nameAr, provisional: false });
const hijri = (date: string, name: string, nameAr: string): RegionalHoliday => ({ date, name, nameAr, provisional: true });

/** Consecutive days of one holiday, e.g. the Eid break. */
function span(from: string, count: number, name: string, nameAr: string): RegionalHoliday[] {
  const out: RegionalHoliday[] = [];
  const start = Date.parse(`${from}T00:00:00Z`);
  for (let k = 0; k < count; k += 1) {
    out.push(hijri(new Date(start + k * 86_400_000).toISOString().slice(0, 10), name, nameAr));
  }
  return out;
}

export const REGIONAL_CALENDARS: readonly RegionalCalendar[] = [
  {
    id: "ae",
    country: "AE",
    name: "UAE public holidays",
    holidays: [
      // 2026
      fixed("2026-01-01", "New Year's Day", "رأس السنة الميلادية"),
      ...span("2026-03-19", 4, "Eid al-Fitr", "عيد الفطر"),
      hijri("2026-05-26", "Arafat Day", "يوم عرفة"),
      ...span("2026-05-27", 3, "Eid al-Adha", "عيد الأضحى"),
      hijri("2026-06-16", "Islamic New Year", "رأس السنة الهجرية"),
      hijri("2026-08-25", "Prophet's Birthday", "المولد النبوي"),
      fixed("2026-12-01", "Commemoration Day", "يوم الشهيد"),
      fixed("2026-12-02", "National Day", "اليوم الوطني"),
      fixed("2026-12-03", "National Day", "اليوم الوطني"),
      // 2027
      fixed("2027-01-01", "New Year's Day", "رأس السنة الميلادية"),
      ...span("2027-03-09", 4, "Eid al-Fitr", "عيد الفطر"),
      hijri("2027-05-15", "Arafat Day", "يوم عرفة"),
      ...span("2027-05-16", 3, "Eid al-Adha", "عيد الأضحى"),
      hijri("2027-06-06", "Islamic New Year", "رأس السنة الهجرية"),
      hijri("2027-08-14", "Prophet's Birthday", "المولد النبوي"),
      fixed("2027-12-01", "Commemoration Day", "يوم الشهيد"),
      fixed("2027-12-02", "National Day", "اليوم الوطني"),
      fixed("2027-12-03", "National Day", "اليوم الوطني"),
    ],
  },
  {
    id: "sa",
    country: "SA",
    name: "KSA public holidays",
    holidays: [
      // 2026
      fixed("2026-02-22", "Founding Day", "يوم التأسيس"),
      ...span("2026-03-19", 5, "Eid al-Fitr", "عيد الفطر"),
      ...span("2026-05-26", 4, "Eid al-Adha", "عيد الأضحى"),
      fixed("2026-09-23", "Saudi National Day", "اليوم الوطني السعودي"),
      // 2027
      fixed("2027-02-22", "Founding Day", "يوم التأسيس"),
      ...span("2027-03-09", 5, "Eid al-Fitr", "عيد الفطر"),
      ...span("2027-05-15", 4, "Eid al-Adha", "عيد الأضحى"),
      fixed("2027-09-23", "Saudi National Day", "اليوم الوطني السعودي"),
    ],
  },
];

export const presetById = (id: string) => REGIONAL_PRESETS.find((p) => p.id === id);
export const calendarById = (id: string) => REGIONAL_CALENDARS.find((c) => c.id === id);

/** The holiday dates of a shipped calendar, as the SLA engine wants them. */
export function holidayDates(id: string, year?: number): Set<string> {
  const list = calendarById(id)?.holidays ?? [];
  return new Set(list.filter((h) => year === undefined || h.date.startsWith(String(year))).map((h) => h.date));
}
