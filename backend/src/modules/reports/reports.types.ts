/**
 * reports: DTOs. Mirrored by frontend/src/features/reports/types.ts (the
 * schedules) and frontend/src/features/dashboard/types.ts (CsatSummary).
 */

/* ------------------------------------------------------------------------ *
 * Customer satisfaction (CSAT)
 * ------------------------------------------------------------------------ */

export type CsatScore = 1 | 2 | 3 | 4;

/** Responses and scores for one team or one agent. */
export interface CsatGroup {
  name: string;
  responses: number;
  /** Mean score, 1 to 4. */
  average: number;
  /** Share of responses scoring 3 or 4, 0 to 1. */
  satisfied: number;
}

export interface CsatComment {
  id: string;
  ref: string;
  title: string;
  score: CsatScore;
  comment: string;
  /** ISO instant the request was closed (when the rating was given). */
  ratedAt: string;
  team: string;
  agent: string;
}

export interface CsatSummary {
  days: number;
  /** First day counted (YYYY-MM-DD, the service desk's calendar). */
  since: string;
  responses: number;
  /** Mean score 1 to 4; null with no responses. */
  average: number | null;
  /** Share of responses scoring 3 or 4, 0 to 1; null with no responses. */
  satisfied: number | null;
  distribution: Array<{ score: CsatScore; count: number }>;
  /** One entry per week (Monday start) in the window, quiet weeks included. */
  trend: Array<{ weekStart: string; responses: number; average: number | null }>;
  byTeam: CsatGroup[];
  byAgent: CsatGroup[];
  /** The newest responses that came with a comment. */
  recentComments: CsatComment[];
  /** More rated requests than were read; the numbers cover the newest read. */
  truncated: boolean;
}

/* ------------------------------------------------------------------------ *
 * Scheduled reports
 * ------------------------------------------------------------------------ */

export const REPORT_KINDS = ["sla-volume", "csat", "open-backlog"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export type ReportFrequency = "daily" | "weekly" | "monthly";

/** What an administrator sets. */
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
  /** IANA zone, e.g. "Asia/Dubai"; the server's report zone when absent. */
  timeZone?: string;
  recipients: string[];
  /** Attach the rows as a CSV file (the HTML summary is always in the body). */
  attachCsv: boolean;
  enabled: boolean;
}

export interface ReportRunResult {
  at: string;
  ok: boolean;
  /** "scheduled" from the background check, "manual" from Send now. */
  trigger: "scheduled" | "manual";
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
  /** The built-in reports a schedule can send. */
  reports: Array<{ id: ReportKind; label: string; description: string }>;
  mailConfigured: boolean;
  /** False when the background sender is off on this server (Send now still works). */
  schedulerRunning: boolean;
  defaultTimeZone: string;
}
