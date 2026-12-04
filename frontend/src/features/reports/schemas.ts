// reports: form checks. Mirror the BFF's reports.schemas.ts so a mistake shows before Save.
import type { ReportScheduleInput } from './types';

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** "a@x.com, b@y.com\nc@z.com" to a list of addresses. */
export function parseRecipients(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((r) => r.trim())
    .filter(Boolean);
}

/** The i18n key of what is wrong with the form, or undefined. */
export function scheduleProblem(input: ReportScheduleInput): string | undefined {
  if (!input.name.trim()) return 'reportSchedules.invalid.name';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return 'reportSchedules.invalid.time';
  if (input.recipients.length === 0 || input.recipients.some((r) => !EMAIL.test(r))) {
    return 'reportSchedules.invalid.recipients';
  }
  if (
    input.frequency === 'monthly' &&
    (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth! < 1 || input.dayOfMonth! > 31)
  ) {
    return 'reportSchedules.invalid.dayOfMonth';
  }
  return undefined;
}
