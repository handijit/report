import type { FilterState } from "../shared/format-values";
import type { ReportRows } from "../shared/report-tables";
import type { ReportTexts } from "../shared/texts";
import type {
  ReportChoice,
  ReportDefinition,
  SourcelessReport,
} from "./definition";
import type { ReportTotals } from "./request";

/** A module's reports as the Raporlar page lists them (`dashboard.report.list`). */
type CatalogueModule = {
  /** The module's code: the reports' `group`. */
  readonly module: string;
  /** Its name in the program's words. */
  readonly label: string;
  readonly reports: readonly {
    readonly id: string;
    readonly title: string;
    /** What it answers, in one sentence; empty when the definition has none. */
    readonly description: string;
  }[];
};

/** A report as its screen opens it (`dashboard.report.get`): plain data, no SQL. */
type OpenedReport = {
  readonly definition: SourcelessReport;
  /** The company's day. */
  readonly today: string;
  /** The company's IANA time zone. */
  readonly timeZone: string;
  /** The choices the program gives, by filter key. */
  readonly options: Readonly<Record<string, readonly ReportChoice[]>>;
};

/** A whole report read for a printout or a file. */
type ReportOutputReading = {
  readonly definition: ReportDefinition;
  /** Every row, the count and the totals. */
  readonly rows: ReportRows & {
    readonly total: number;
    readonly totals: ReportTotals;
  };
  /** The filters and the grouping the rows were read under, and the choices that name them. */
  readonly filters: FilterState & { readonly grouping: string | null };
  /** The columns the user sees, or null for those not hidden. */
  readonly selected: readonly string[] | null;
  /** The moment it was read (ISO 8601 UTC). */
  readonly at: string;
  readonly timeZone: string;
};

/** Where `reportOutput` of `/print` reads a report from (`createReportOperations`). */
type ReportOutputSource = {
  readonly texts: ReportTexts;
  /** The report `id` read with an output's `params` (`reportOutputItem`). */
  readonly read: (
    id: string,
    params?: Readonly<Record<string, unknown>>
  ) => ReportOutputReading;
};

export type {
  CatalogueModule,
  OpenedReport,
  ReportOutputReading,
  ReportOutputSource,
};
