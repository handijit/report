import type { FilterValues, ReportSort } from "./definition";

/** A cell of a row as the runner reads it: text, a safe integer, or nothing. */
type ReportValue = string | number | null;

/** Where the next page starts: the last row's sort value and key, under the sort they belong to. */
type ReportCursor = {
  /** The sort's column key. */
  readonly sort: string;
  /** The sort's direction. */
  readonly direction: "asc" | "desc";
  /** The grouping the page was read under, or null. */
  readonly grouping: string | null;
  /** The last row's sort value. */
  readonly value: ReportValue;
  /** The last row's key. */
  readonly key: string | number;
};

/** What to read: the filters' values, the sort, the grouping and the page. */
type ReportRequest = {
  /** The filters' values by filter key; a filter left out is not applied. */
  readonly filters?: FilterValues;
  /** The sort (default the definition's, else the row key ascending). */
  readonly sort?: ReportSort | null;
  /** A grouping's key, or null for one row per source row (default the definition's). */
  readonly grouping?: string | null;
  /** The previous page's `next`; null or left out for the first page. */
  readonly cursor?: ReportCursor | null;
  /** Rows per page (1–2000, default 200). */
  readonly limit?: number;
};

/** A row: its key and its values by column key (and the definition's `fields`). */
type ReportRow = {
  /** Unique in the report under its grouping: the row key, or the group's values. */
  readonly key: string;
  /** The values by result column. */
  readonly values: Readonly<Record<string, ReportValue>>;
};

/**
 * A column's total over every row the filter matches. When the rows are in more than one
 * currency or unit there is no one total (`value` null, `mixed` true) but one per currency or
 * unit (`parts`): kilograms and pieces, lira and dollars are never added up.
 */
type ReportTotal = {
  /** The sum at the column's scale, or null when the rows mix currencies or units. */
  readonly value: number | null;
  /** The rows mix currencies or units. */
  readonly mixed: boolean;
  /** The currency of a money or price total. */
  readonly currency?: string;
  /** The unit of a quantity total. */
  readonly unit?: string;
  /** The decimals of a quantity total: the most any of its rows shows. */
  readonly decimals?: number;
  /**
   * A mixed total's own totals, one per currency (lira first) or unit, by its code. Left out when
   * rows without a currency hold an amount.
   */
  readonly parts?: readonly ReportTotalPart[];
};

/** The total of a column's rows in one currency or unit. */
type ReportTotalPart = {
  /** The sum at the column's scale. */
  readonly value: number;
  readonly currency?: string;
  /** Left out for the rows that have no unit. */
  readonly unit?: string;
  readonly decimals?: number;
};

/** The totals by column key. */
type ReportTotals = Readonly<Record<string, ReportTotal>>;

/** One page of a report. */
type ReportPage = {
  /** The page's rows. */
  readonly rows: readonly ReportRow[];
  /** The cursor of the next page, or null at the end. */
  readonly next: ReportCursor | null;
  /** Rows (or groups) the filter matches; on the first page only. */
  readonly total?: number;
  /** The totals; on the first page only. */
  readonly totals?: ReportTotals;
  /** 1.10: the sentence under the table (`ReportDefinition.note`); on the first page only. */
  readonly note?: string;
};

/** How far a report job has read (`createReportJobs`, `readReportJob`). */
type ReportProgress = {
  /** Reading, finished, cancelled, or stopped by an error. */
  readonly state: "running" | "done" | "cancelled" | "failed";
  /** Rows (or groups) read so far. */
  readonly read: number;
  /** Rows (or groups) the filter matches, once counted; null before. */
  readonly total: number | null;
  /** Milliseconds since the job started. */
  readonly elapsedMs: number;
  /** It has run past the slow mark (10 s): the screen shows its progress and a cancel button. */
  readonly slow: boolean;
};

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
};
