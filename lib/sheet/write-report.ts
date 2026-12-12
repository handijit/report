import { exportTables } from "@handijitcom/data/sheet";
import { toReportTables } from "@handijitcom/report";
import type {
  ReportDefinition,
  ReportRows,
  ReportTablesOptions,
} from "@handijitcom/report";

/** Options of `writeReport`. */
type WriteReportOptions = ReportTablesOptions & {
  /** The file's time stamp (default now). */
  now?: Date;
};

/**
 * A report as the bytes of an Excel or CSV file: every row (`readReport`'s pages), the user's
 * columns and the totals, Excel split into sheets rather than cut, CSV the way Turkish Excel
 * opens it (`@handijitcom/data/sheet`). The host saves the bytes where the user chose.
 */
const writeReport = (
  definition: ReportDefinition,
  source: ReportRows,
  { now = new Date(), ...options }: WriteReportOptions
): Uint8Array =>
  exportTables(
    toReportTables(definition, source, options),
    options.format,
    now
  );

export type { WriteReportOptions };
export { writeReport };
