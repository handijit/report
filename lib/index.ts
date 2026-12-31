// The pure entry: report definitions and their checks, the registry and catalogue, request
// planning, quick periods, cell, total and filter text, saved-filter presets, dashboard tile
// definitions, the consolidated definition, file names, a report's file tables, the refusals and
// the texts. No table and no Node module: it loads in Electron's main process, the data process,
// a renderer and a worker alike. This file holds no logic.
export {
  companionFields,
  fieldOf,
  isGranted,
  visibleColumns,
} from "./shared/columns";
export type { VisibleColumnsOptions } from "./shared/columns";
export {
  COMPANY_COLUMN,
  COMPANY_FIELD,
  consolidatedDefinition,
} from "./shared/consolidated";
export {
  MAX_TILE_ROWS,
  defineDashboardTile,
  tileLimit,
  visibleTiles,
} from "./shared/dashboard-tile";
export type {
  DashboardTile,
  DashboardTileResult,
} from "./shared/dashboard-tile";
export { defineReport } from "./shared/define-report";
export {
  REPORT_ERROR_REVIVERS,
  REPORT_REFUSAL_CODES,
  ReportError,
  isReportError,
  reportError,
} from "./shared/errors";
export type { ReportErrorCode, ReportRefusal } from "./shared/errors";
export {
  EXPORT_FORMATS,
  exportFileName,
  reportPeriod,
} from "./shared/export-file";
export type { ExportFormat } from "./shared/export-file";
export {
  alignOf,
  describeFilters,
  formatCell,
  formatTotal,
  formatTotalParts,
} from "./shared/format-values";
export type { FilterState, FormatValueOptions } from "./shared/format-values";
export {
  DEFAULT_LIMIT,
  GROUP_KEY,
  MAX_LIMIT,
  initialValues,
  planReport,
} from "./shared/plan-report";
export type {
  PlanOptions,
  PlannedSort,
  PlannedValue,
  ReportPlan,
} from "./shared/plan-report";
export {
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "./shared/builders";
export type { ColumnOptions } from "./shared/builders";
export { localizeReport } from "./shared/localize-report";
export { REPORT_OUTPUT, reportOutputItem } from "./shared/output-item";
export type { ReportOutputItem, ReportScreenState } from "./shared/output-item";
export {
  DEFAULT_QUICK_RANGES,
  quickRangeDates,
  quickRangesOf,
} from "./shared/quick-ranges";
export {
  checkPreset,
  presetRequest,
  resolvePresetFilters,
  toPresetFilters,
} from "./shared/report-preset";
export type {
  CheckPresetOptions,
  ReportPreset,
  SavedFilterValue,
  SavedFilterValues,
} from "./shared/report-preset";
export { createReportRegistry } from "./shared/report-registry";
export type {
  CatalogueGroup,
  ReportGroup,
  ReportRegistry,
} from "./shared/report-registry";
export { XLSX_MAX_ROWS, toReportTables } from "./shared/report-tables";
export type { ReportRows, ReportTablesOptions } from "./shared/report-tables";
export { REPORT_TEXTS } from "./shared/texts";
export type { ReportTextOverrides, ReportTexts } from "./shared/texts";
export type {
  BooleanFilter,
  ChoiceFilter,
  DateFilter,
  DateRangeFilter,
  FieldRef,
  FilterValue,
  FilterValues,
  NumberFilter,
  QuickRange,
  ReportAggregate,
  ReportChoice,
  ReportColumn,
  ReportDefinition,
  ReportFilter,
  ReportGrouping,
  ReportNote,
  ReportNoteRead,
  ReportParam,
  ReportSort,
  ReportSource,
  ReportValueKind,
  SearchFilter,
  SourcelessReport,
  TextFilter,
} from "./types/definition";
export type {
  CatalogueModule,
  OpenedReport,
  ReportOutputReading,
  ReportOutputSource,
} from "./types/operations";
export type {
  ReportCursor,
  ReportPage,
  ReportProgress,
  ReportRequest,
  ReportRow,
  ReportTotal,
  ReportTotalPart,
  ReportTotals,
  ReportValue,
} from "./types/request";
