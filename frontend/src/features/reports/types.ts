// reports: feature types. Mirrors the BFF's modules/reports/reports.types.ts (the schedules).

export type ReportKind = 'sla-volume' | 'csat' | 'open-backlog';
export type ReportFrequency = 'daily' | 'weekly' | 'monthly';

export interface ReportScheduleInput {
  name: string;
  report: ReportKind;
  frequency: ReportFrequency;
  /** "HH:MM", 24-hour, in `timeZone`. */
  time: string;
  /** Weekly: 0 = Sunday … 6 = Saturday. */
  dayOfWeek?: number;
  /** Monthly: 1 to 31; a shorter month sends on its last day. */
  dayOfMonth?: number;
  timeZone?: string;
  recipients: string[];
  attachCsv: boolean;
  enabled: boolean;
}

export interface ReportRunResult {
  at: string;
  ok: boolean;
  trigger: 'scheduled' | 'manual';
  recipients: number;
  error?: string;
}

export interface ReportSchedule extends ReportScheduleInput {
  id: string;
  timeZone: string;
  /** ISO instant of the next send; "" when disabled. */
  nextRunAt: string;
  lastRunAt?: string;
  lastResult?: ReportRunResult;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ReportSchedulesDto {
  items: ReportSchedule[];
  reports: Array<{ id: ReportKind; label: string; description: string }>;
  mailConfigured: boolean;
  schedulerRunning: boolean;
  defaultTimeZone: string;
}
