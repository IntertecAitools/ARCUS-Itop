import { addDays, itopDay, itopTimeToIso, weekday } from "../../shared/itop-time.js";
import type { ReportFrequency } from "./reports.types.js";

/**
 * When a schedule sends next: the first moment strictly after `after` that
 * matches its frequency, day and wall-clock time in its time zone.
 *
 * Days are calendar days in the zone, so 08:00 stays 08:00 across daylight
 * saving. A monthly day past the end of a month (31 in April, 29-31 in
 * February) sends on that month's last day. A wall time that does not exist
 * on the day (the hour skipped when clocks go forward) sends at the matching
 * instant just after the gap.
 */
export interface NextRunRule {
  frequency: ReportFrequency;
  time: string;
  dayOfWeek?: number;
  dayOfMonth?: number;
  timeZone: string;
}

function daysInMonth(day: string): number {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

function matches(rule: NextRunRule, day: string): boolean {
  if (rule.frequency === "daily") return true;
  if (rule.frequency === "weekly") return weekday(day) === (rule.dayOfWeek ?? 1);
  const wanted = Math.min(rule.dayOfMonth ?? 1, daysInMonth(day));
  return Number(day.slice(8, 10)) === wanted;
}

/** True when `zone` is an IANA time zone this runtime knows. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function nextRunAfter(rule: NextRunRule, after: Date): Date {
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.test(rule.time) ? rule.time : "08:00";
  // Start the day before, in case the zone is behind and today's slot is still ahead.
  let day = addDays(itopDay(after, rule.timeZone), -1);
  for (let i = 0; i < 400; i++, day = addDays(day, 1)) {
    if (!matches(rule, day)) continue;
    const at = new Date(itopTimeToIso(`${day} ${time}:00`, rule.timeZone));
    if (at.getTime() > after.getTime()) return at;
  }
  throw new Error("No next run within 400 days.");
}

/** The window a report covers when sent at this frequency, in days. */
export function periodDays(frequency: ReportFrequency): number {
  return frequency === "daily" ? 1 : frequency === "weekly" ? 7 : 30;
}
