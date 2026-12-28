import {
  DEFAULT_TIME_ZONE,
  outputFileName,
  periodFileDetail,
} from "@handijitcom/app-kit";
import type { Period } from "@handijitcom/app-kit";
import { instantToZonedTime } from "@handijitcom/date";

import type { FilterValues, ReportDefinition } from "../types/definition";

/** The file formats a report is exported in. */
type ExportFormat = "xlsx" | "csv" | "pdf";

/** The formats, in the order a form offers them. */
const EXPORT_FORMATS: readonly ExportFormat[] = ["xlsx", "csv", "pdf"];

/**
 * The days a report was read for: its first period with a value, else its first day ("as of"), else
 * every day there is.
 */
const reportPeriod = (
  { filters = [] }: Pick<ReportDefinition, "filters">,
  values: FilterValues
): Period => {
  for (const type of ["dateRange", "date"])
    for (const filter of filters) {
      const value = filter.type === type ? values[filter.key] : undefined;
      if (typeof value === "string") return { from: value, to: value };
      if (typeof value === "object" && value !== null) return value;
    }
  return { from: null, to: null };
};

/**
 * The name of an exported report's file, by the rule of every output (app-kit's `outputFileName`):
 * its title and the days it was read for ("stok-hareketleri-2026-01-01-2026-12-28.xlsx"), without a
 * period the company's day (`at` in its time zone).
 */
const exportFileName = (
  title: string,
  at: string,
  format: ExportFormat,
  timeZone: string = DEFAULT_TIME_ZONE,
  period: Period = { from: null, to: null }
): string =>
  outputFileName(
    {
      document: title,
      detail: periodFileDetail(
        period,
        instantToZonedTime(Date.parse(at), { timeZone }).date
      ),
    },
    format
  );

export type { ExportFormat };
export { EXPORT_FORMATS, exportFileName, reportPeriod };
