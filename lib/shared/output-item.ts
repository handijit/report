import type { ReportRequest } from "../types/request";
import type { ExportFormat } from "./export-file";

/** The code a report's printout and files are registered under (`reportOutput` of `/print`). */
const REPORT_OUTPUT = "report";

/** What a report's screen shows: its request and the columns the user sees. */
type ReportScreenState = {
  readonly request: ReportRequest;
  readonly columns: readonly string[];
};

/** A report as an output of the program: what `outputs.render` and `outputs.excel` take. */
type ReportOutputItem = {
  readonly output: string;
  /** The report's id. */
  readonly record: string;
  readonly params: Readonly<Record<string, unknown>>;
};

/** The output of a report as its screen shows it: every row, not the page on screen. */
const reportOutputItem = (
  id: string,
  { request, columns }: ReportScreenState,
  format?: Exclude<ExportFormat, "pdf">
): ReportOutputItem => ({
  output: REPORT_OUTPUT,
  record: id,
  params: {
    request: { ...request, cursor: null },
    columns: [...columns],
    ...(format === undefined ? {} : { format }),
  },
});

export type { ReportOutputItem, ReportScreenState };
export { REPORT_OUTPUT, reportOutputItem };
