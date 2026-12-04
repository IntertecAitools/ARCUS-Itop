/**
 * data-import: public API.
 *
 * The ONLY file other modules and the app shell may import from.
 */
export { registerDataImportRoutes } from "./data-import.routes.js";
export { DataImportService, IMPORT_BATCH, MAX_IMPORT_ROWS, type ImportProgress } from "./data-import.service.js";
export { legacyMarker } from "./historical-tickets.js";
export { SyncSourcesService, parseSynchroOutput } from "./sync-sources.service.js";
export {
  MemoryImportReportStore,
  MySqlImportReportStore,
  type ImportReportStore,
} from "./report-store.js";
export { readTable } from "./table.js";
export type * from "./data-import.types.js";
