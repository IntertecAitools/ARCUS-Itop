/**
 * reports: public API.
 *
 * The ONLY file other modules and the app shell may import from.
 */
export { registerReportRoutes } from "./reports.routes.js";
export { CsatService, RATED_KIND, weekStartOf } from "./csat.service.js";
export { ReportBuilder, REPORT_CATALOGUE, renderReport, toCsv, type ReportTable } from "./report-builder.js";
export { ReportSchedulesService, type ReportScope } from "./report-schedules.service.js";
export { isTimeZone, nextRunAfter, periodDays, type NextRunRule } from "./next-run.js";
export type {
  CsatComment,
  CsatGroup,
  CsatScore,
  CsatSummary,
  ReportFrequency,
  ReportKind,
  ReportRunResult,
  ReportSchedule,
  ReportScheduleInput,
  ReportSchedulesDto,
} from "./reports.types.js";
