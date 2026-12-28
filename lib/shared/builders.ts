import type {
  FilterValues,
  QuickRange,
  ReportChoice,
  ReportColumn,
  ReportFilter,
} from "../types/definition";

/** What a column builder leaves open: anything of the column but its name and kind. */
type ColumnOptions = Partial<Omit<ReportColumn, "key" | "label" | "kind">>;

/** The quick periods of a report whose SQL reads the period: never all time. */
const SOURCE_RANGES: readonly QuickRange[] = [
  "today",
  "month",
  "lastMonth",
  "year",
  "lastYear",
  "custom",
];

/**
 * The columns most reports are made of, each as a definition writes it; `options` lays anything
 * else over it (`{ width: 28 }`, `{ hidden: true }`).
 */
const reportColumn = Object.freeze({
  /** An amount, summed and sortable, in the row's `currency` column (`{ currency: "TRY" }`: fixed). */
  money: (
    key: string,
    label: string,
    options: ColumnOptions = {}
  ): ReportColumn => ({
    key,
    label,
    kind: "money",
    currency: { field: "currency" },
    total: "sum",
    sort: true,
    ...options,
  }),
  /** A calendar day, sortable. */
  day: (
    key: string,
    label: string,
    options: ColumnOptions = {}
  ): ReportColumn => ({ key, label, kind: "date", sort: true, ...options }),
  /** Plain text; it sorts only by a sort key column (`{ sort: "name_sort" }`). */
  text: (
    key: string,
    label: string,
    options: ColumnOptions = {}
  ): ReportColumn => ({ key, label, kind: "text", ...options }),
  /** A code or a number, sortable. */
  code: (
    key: string,
    label: string,
    options: ColumnOptions = {}
  ): ReportColumn => ({ key, label, kind: "code", sort: true, ...options }),
  /** A whole number, sortable: added up under the table, or a group's largest or smallest. */
  integer: (
    key: string,
    label: string,
    combine: "sum" | "max" | "min",
    options: ColumnOptions = {}
  ): ReportColumn => ({
    key,
    label,
    kind: "integer",
    sort: true,
    ...(combine === "sum" ? { total: combine } : { aggregate: combine }),
    ...options,
  }),
  /** The rows of a group: the source gives `1 AS count`. */
  count: (label = "Adet"): ReportColumn => ({
    key: "count",
    label,
    kind: "integer",
    total: "sum",
  }),
});

/** The filters every engine's reports share. */
const reportFilter = Object.freeze({
  /** A period over a day column (`period`), open unless `default` names one. */
  period: (
    column: string,
    {
      label = "Dönem",
      default: opens,
    }: { readonly label?: string; readonly default?: QuickRange } = {}
  ): ReportFilter => ({
    key: "period",
    label,
    type: "dateRange",
    column,
    ...(opens === undefined ? {} : { default: opens }),
  }),
  /**
   * A period the report's SQL reads itself, with `periodDays` (a row per day, a summary over the
   * period): required, this month when the report opens.
   */
  sourcePeriod: (label = "Dönem"): ReportFilter => ({
    key: "period",
    label,
    type: "dateRange",
    required: true,
    default: "month",
    quickRanges: SOURCE_RANGES,
  }),
  /**
   * One of a list. `options` are the choices the definition knows; without them the program gives
   * them (`createReportOperations`' `choices`). Without a `column` the SQL reads the value itself.
   */
  choice: (
    key: string,
    label: string,
    {
      column,
      options,
    }: {
      readonly column?: string;
      readonly options?: readonly ReportChoice[];
    } = {}
  ): ReportFilter => ({
    key,
    label,
    type: "choice",
    ...(column === undefined ? {} : { column }),
    ...(options === undefined ? {} : { options }),
  }),
  /** The customer, searched in the folded `account_search` column, under the program's word. */
  account: ({
    label = "Müşteri",
    column = "account_search",
  }: {
    readonly label?: string;
    readonly column?: string;
  } = {}): ReportFilter => ({
    key: "account",
    label,
    type: "search",
    column,
  }),
  /** The day the SQL counts to (`values.as_of`: days waited, days left): today when it opens. */
  asOf: (label = "Gün"): ReportFilter => ({
    key: "as_of",
    label,
    type: "date",
    required: true,
    default: "today",
  }),
});

/**
 * A list of choices as SQL: a `CASE` that writes each stored value's label, and a value the list
 * does not know as it is.
 */
const labelSql = (
  column: string,
  options: readonly { readonly value: string; readonly label: string }[]
): string => {
  const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;
  return `CASE ${column} ${options
    .map(({ value, label }) => `WHEN ${quoted(value)} THEN ${quoted(label)}`)
    .join(" ")} ELSE ${column} END`;
};

/**
 * The first and last day of a period the SQL reads itself (`reportFilter.sourcePeriod`); with one
 * end left open, that one day. The filter is a required one: without a value the report is not run.
 */
const periodDays = (values: FilterValues, key = "period"): [string, string] => {
  const period = values[key];
  const { from, to } =
    typeof period === "object" && period !== null
      ? period
      : { from: null, to: null };
  const first = from ?? to;
  if (first === null)
    throw new TypeError(
      `periodDays: the filter "${key}" has no day; a period the source reads is a required filter`
    );
  return [first, to ?? first];
};

export type { ColumnOptions };
export { labelSql, periodDays, reportColumn, reportFilter };
