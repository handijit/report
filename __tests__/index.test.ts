import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as print from "../lib/print";
import * as react from "../lib/react";
import * as sheet from "../lib/sheet";
import * as sqlite from "../lib/sqlite";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident.
const SURFACE = {
  pure: [
    "COMPANY_COLUMN",
    "COMPANY_FIELD",
    "DEFAULT_LIMIT",
    "DEFAULT_QUICK_RANGES",
    "EXPORT_FORMATS",
    "GROUP_KEY",
    "MAX_LIMIT",
    "MAX_TILE_ROWS",
    "REPORT_ERROR_REVIVERS",
    "REPORT_OUTPUT",
    "REPORT_REFUSAL_CODES",
    "REPORT_TEXTS",
    "ReportError",
    "XLSX_MAX_ROWS",
    "alignOf",
    "checkPreset",
    "companionFields",
    "consolidatedDefinition",
    "createReportRegistry",
    "defineDashboardTile",
    "defineReport",
    "describeFilters",
    "exportFileName",
    "reportPeriod",
    "quickRangesOf",
    "fieldOf",
    "formatCell",
    "formatTotal",
    "formatTotalParts",
    "initialValues",
    "isGranted",
    "isReportError",
    "labelSql",
    "localizeReport",
    "periodDays",
    "planReport",
    "reportColumn",
    "reportFilter",
    "reportOutputItem",
    "presetRequest",
    "quickRangeDates",
    "reportError",
    "resolvePresetFilters",
    "tileLimit",
    "toPresetFilters",
    "toReportTables",
    "visibleColumns",
    "visibleTiles",
  ],
  sqlite: [
    "REPORT_MODULE",
    "REPORT_SCHEMA_V1_SQL",
    "REPORT_SCHEMA_VERSION",
    "REPORT_TABLES",
    "SLOW_AFTER_MS",
    "createReportJobs",
    "createReportOperations",
    "registerReportFunctions",
    "createSavedFilters",
    "createScheduledExports",
    "migrateReportSchema",
    "readConsolidatedReport",
    "readReport",
    "readReportJob",
    "reportSchemaVersion",
    "runDashboardTiles",
    "runReport",
  ],
  sheet: ["writeReport", "writeReportFile"],
  print: [
    "REPORT_TEMPLATE_KEY",
    "renderReportDocument",
    "reportOutput",
    "reportPrintData",
    "reportTemplate",
    "toReportDocument",
  ],
  react: [
    "ReportFilterBar",
    "ReportScreen",
    "ReportsPage",
    "ReportTable",
    "ReportTextsProvider",
    "ReportView",
    "useReportPages",
    "useReportTexts",
  ],
};

describe("the entries", () => {
  test("export exactly their names", () => {
    const sorted = (names: string[]) => [...names].sort();
    expect(sorted(Object.keys(pure))).toEqual(sorted(SURFACE.pure));
    expect(sorted(Object.keys(sqlite))).toEqual(sorted(SURFACE.sqlite));
    expect(sorted(Object.keys(sheet))).toEqual(sorted(SURFACE.sheet));
    expect(sorted(Object.keys(print))).toEqual(sorted(SURFACE.print));
    expect(sorted(Object.keys(react))).toEqual(sorted(SURFACE.react));
  });

  test("the refusal codes are ORTAK §10's", () => {
    expect(new Set(Object.values(pure.REPORT_REFUSAL_CODES))).toEqual(
      new Set(["NOT_FOUND", "CONFLICT", "WRONG_STATUS", "FORBIDDEN", "BLOCKED"])
    );
    for (const reason of Object.keys(pure.REPORT_REFUSAL_CODES))
      expect(pure.REPORT_TEXTS.errors).toHaveProperty(reason);
  });
});
