// The data process: the runner with keyset paging and totals, whole readings and report jobs,
// the consolidated reading, dashboard tiles, and the package's two tables (saved filters,
// scheduled exports) with their one schema step. This file holds no logic.
export { readConsolidatedReport } from "./sqlite/consolidated";
export type {
  CompanySource,
  CompanyTotals,
  ConsolidatedReading,
} from "./sqlite/consolidated";
export { runDashboardTiles } from "./sqlite/dashboard";
export type { DashboardOptions } from "./sqlite/dashboard";
export { registerReportFunctions } from "./sqlite/functions";
export type { FunctionConnection } from "./sqlite/functions";
export { createReportOperations } from "./sqlite/operations";
export type {
  ReportInput,
  ReportOperation,
  ReportOperations,
  ReportOperationsOptions,
} from "./sqlite/operations";
export {
  SLOW_AFTER_MS,
  createReportJobs,
  readReportJob,
} from "./sqlite/report-jobs";
export type {
  CollectedReading,
  ReportJob,
  ReportJobOptions,
  ReportJobs,
} from "./sqlite/report-jobs";
export { readReport, runReport } from "./sqlite/run-report";
export type {
  ReadOptions,
  ReportReading,
  RunOptions,
} from "./sqlite/run-report";
export { createSavedFilters } from "./sqlite/saved-filters";
export type {
  ReportActor,
  SavedFilter,
  SavedFilterInput,
  SavedFilterPatch,
  SavedFilters,
  SavedFiltersOptions,
} from "./sqlite/saved-filters";
export { createScheduledExports } from "./sqlite/scheduled-exports";
export type {
  DueExport,
  DueOutcome,
  ScheduledExport,
  ScheduledExportInput,
  ScheduledExportPatch,
  ScheduledExports,
  ScheduledExportsOptions,
  ScheduledRun,
} from "./sqlite/scheduled-exports";
export {
  REPORT_MODULE,
  REPORT_SCHEMA_V1_SQL,
  REPORT_SCHEMA_VERSION,
  migrateReportSchema,
  reportSchemaVersion,
} from "./sqlite/schema";
export type { MigrateReportOptions } from "./sqlite/schema";
export { REPORT_TABLES } from "./sqlite/tables";
