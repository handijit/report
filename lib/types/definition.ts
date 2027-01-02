/**
 * How a column's stored value is read and shown. The numeric kinds are the data contract's
 * scaled integers (§4.1), the time kinds its stored forms (§5.1):
 * - `text`: plain text; `code`: a code, a number or a key, monospace on screen;
 * - `boolean`: 0 or 1; `integer`: a whole number (a count, days);
 * - `money`: a `Kurus` in the minor unit of its currency; `quantity`: a `Qty4`;
 * - `price`: a `Price4`; `rate`: a `Rate6`; `pct`: a `Pct2`; `ppm`: a `Ppm`;
 * - `scaled`: an integer at the column's own `scale`;
 * - `date`: a calendar day `YYYY-MM-DD`; `instant`: an ISO 8601 UTC instant.
 */
type ReportValueKind =
  | "text"
  | "code"
  | "boolean"
  | "integer"
  | "money"
  | "quantity"
  | "price"
  | "rate"
  | "pct"
  | "ppm"
  | "scaled"
  | "date"
  | "instant";

/** A value read from another result column of the same row. */
type FieldRef = { readonly field: string };

/** What a grouped report does with a column that is not one of the grouping's columns. */
type ReportAggregate = "sum" | "min" | "max";

/** A column of a report: a result column of the report's source. */
type ReportColumn = {
  /** The result column's name: lower-case letters, digits and `_`, unique in the report. */
  readonly key: string;
  /** The header. */
  readonly label: string;
  /** How the value is stored and shown. */
  readonly kind: ReportValueKind;
  /** `money` and `price`: the currency, fixed (`"TRY"`) or from a column; default `TRY`. */
  readonly currency?: string | FieldRef;
  /**
   * `quantity`: the decimals the unit shows (0–4), fixed or from a column; default 4. `price`: the
   * fewest decimals written (2–4; default 2), so with 4 every row of the column has the same; a
   * digit is never dropped, unless the column `rounds`.
   */
  readonly decimals?: number | FieldRef;
  /**
   * `price`: written with exactly its `decimals`, rounded half up ("885,18 TL" of 885,1830): a cost
   * that was worked out, not a price somebody wrote. The value itself, the sorting and the number in
   * a spreadsheet keep every digit.
   */
  readonly rounds?: true;
  /** `quantity`: the unit symbol written after the number, fixed or from a column. */
  readonly unit?: string | FieldRef;
  /** `scaled`: the decimals the stored integer carries (0–20). */
  readonly scale?: number;
  /**
   * `integer`: whether it is grouped by three ("1.250"); default true. False for a number that is
   * no quantity: a year reads "2024" on screen, on paper and in Excel, where it stays a number.
   */
  readonly grouping?: boolean;
  /** Summed over every row the filter matches, under the table and in the files. */
  readonly total?: "sum";
  /** In a grouped report: how the rows of a group combine (default `sum` for a total column). */
  readonly aggregate?: ReportAggregate;
  /**
   * Sortable: by the value itself (`true`), or by another result column that holds the sort key
   * (`"name_sort"`). A `text` column names a key: SQLite's own order is not Turkish (§8.3).
   */
  readonly sort?: true | string;
  /** The permission that shows the column (`"cost"`); without it the column is never read. */
  readonly restricted?: string;
  /** Only on screen or only in a file and on paper. */
  readonly only?: "screen" | "file";
  /** Left out until the user picks it in the column chooser. */
  readonly hidden?: boolean;
  /** A number below zero is no bad news here (a change in weight): it keeps its sign, not a colour. */
  readonly neutral?: boolean;
  /** The width in a spreadsheet, in characters; the screen derives its own. */
  readonly width?: number;
};

/** One choice of a `choice` filter. */
type ReportChoice = {
  /** The value compared with the column. */
  readonly value: string | number;
  /** What the user sees. */
  readonly label: string;
};

/** The quick periods of a date range filter; `all` and `custom` leave the dates open. */
type QuickRange =
  | "today"
  | "last7"
  | "last30"
  | "last90"
  | "last365"
  | "month"
  | "lastMonth"
  | "year"
  | "lastYear"
  | "all"
  | "custom";

/** What every filter has. */
type FilterBase = {
  /** The filter's name in a request: lower-case letters, digits and `_`, unique in the report. */
  readonly key: string;
  /** The label on the filter bar and in the printed filter line. */
  readonly label: string;
  /**
   * The result column the filter compares. Without one the value only reaches the source
   * function (an "as of" day the source reads itself).
   */
  readonly column?: string;
  /** The report is not run until the filter has a value (a lot number to trace). */
  readonly required?: boolean;
  /** The permission that allows the filter; without it a value is refused. */
  readonly restricted?: string;
};

/**
 * Folded search (§8.1) over a result column holding `searchText` of the row: every word the
 * user types must start a word of it.
 */
type SearchFilter = FilterBase & { readonly type: "search" };

/** Text compared whole or by its start, after the definition's own normalisation. */
type TextFilter = FilterBase & {
  readonly type: "text";
  /** `exact` (default) or `prefix`. */
  readonly match?: "exact" | "prefix";
  /** Turns what the user typed into the column's form (a code key's upper case). */
  readonly normalize?: (input: string) => string;
};

/** One value of a list. */
type ChoiceFilter = FilterBase & {
  readonly type: "choice";
  /** The choices, when the definition knows them; otherwise the host gives them to the view. */
  readonly options?: readonly ReportChoice[];
  /** The value the report opens with. */
  readonly default?: string | number;
};

/** A period of calendar days, over a day column or an instant column. */
type DateRangeFilter = FilterBase & {
  readonly type: "dateRange";
  /** What the column holds: calendar days (default) or instants, read in the company's zone. */
  readonly on?: "date" | "instant";
  /** The quick periods offered, in order (default `DEFAULT_QUICK_RANGES`). */
  readonly quickRanges?: readonly QuickRange[];
  /** The period the report opens with (default `all`). */
  readonly default?: QuickRange;
};

/** One calendar day compared with a day column (`<=` for "until"), or read by the source. */
type DateFilter = FilterBase & {
  readonly type: "date";
  /** How the column compares with the day (default `=`). */
  readonly op?: "=" | "<=" | ">=";
  /** The day the report opens with: today, or no day (default). */
  readonly default?: "today";
};

/** A whole number compared with an integer column, or read by the source (days, a threshold). */
type NumberFilter = FilterBase & {
  readonly type: "number";
  /** How the column compares with the number (default `=`). */
  readonly op?: "=" | "<=" | ">=";
  /** The smallest number accepted. */
  readonly min?: number;
  /** The largest number accepted. */
  readonly max?: number;
  /** The number the report opens with. */
  readonly default?: number;
};

/** Yes or no over a 0/1 column. */
type BooleanFilter = FilterBase & {
  readonly type: "boolean";
  /** The value the report opens with. */
  readonly default?: boolean;
};

/** A filter of a report. */
type ReportFilter =
  | SearchFilter
  | TextFilter
  | ChoiceFilter
  | DateRangeFilter
  | DateFilter
  | NumberFilter
  | BooleanFilter;

/** A way to group the rows: the columns that stay, the others combined by their aggregate. */
type ReportGrouping = {
  /** The grouping's name in a request. */
  readonly key: string;
  /** What the user sees ("Depoya göre"). */
  readonly label: string;
  /** The columns a group is made of, in order. */
  readonly columns: readonly string[];
};

/** The sort of a report: a sortable column and its direction. */
type ReportSort = {
  /** A sortable column's key. */
  readonly key: string;
  /** Ascending or descending; empty values always come last. */
  readonly direction: "asc" | "desc";
};

/** A value bound into the source's SQL. */
type ReportParam = string | number | null;

/** A filter's value, by the filter's type. */
type FilterValue =
  | string
  | number
  | boolean
  | null
  | { readonly from: string | null; readonly to: string | null };

/** The filters' values by filter key. */
type FilterValues = Readonly<Record<string, FilterValue>>;

/**
 * The SQL the report reads: one `SELECT` whose result columns are the report's columns, or a
 * function of the filters' values that returns it with its parameters (a report "as of" a day).
 */
type ReportSource =
  | string
  | ((values: FilterValues) => {
      readonly sql: string;
      readonly params?: readonly ReportParam[];
    });

/** Reads the first row of a `SELECT` for a report's note, or undefined when there is none. */
type ReportNoteRead = (
  sql: string,
  params?: readonly ReportParam[]
) => Readonly<Record<string, string | number | null>> | undefined;

/**
 * 1.10: a sentence under the report's table, of the filters' values ("Onay bekleyen 2 hakediş
 * toplama girmedi."), or null for none. What it counts it reads with `read`.
 */
type ReportNote = (values: FilterValues, read: ReportNoteRead) => string | null;

/** A report: what it reads, how it filters, groups, sorts and totals. */
type ReportDefinition = {
  /** The report's id, unique in a program (`"stok.stock-value"`). */
  readonly id: string;
  /** The title. */
  readonly title: string;
  /** A sentence under the title in the catalogue. */
  readonly description?: string;
  /** The catalogue group (`"stock"`). */
  readonly group?: string;
  /** Other words users search the catalogue for ("stok ekstresi"). */
  readonly keywords?: string;
  /** The permission that shows the report at all (a stock value report needs `"cost"`). */
  readonly restricted?: string;
  /** The SQL the report reads. */
  readonly source: ReportSource;
  /** The result column that tells rows apart: unique, never empty. */
  readonly rowKey: string;
  /** The columns, in the order they are shown. */
  readonly columns: readonly ReportColumn[];
  /** Result columns the rows carry besides the columns (ids to open, a state that tints). */
  readonly fields?: readonly string[];
  /** The filters, in the order the filter bar shows them. */
  readonly filters?: readonly ReportFilter[];
  /** The ways to group the rows. */
  readonly groupings?: readonly ReportGrouping[];
  /** The grouping the report opens with (default none: one row per source row). */
  readonly defaultGrouping?: string;
  /** The sort the report opens with (default the row key, ascending). */
  readonly sort?: ReportSort;
  /** 1.10: the sentence under the table, on screen, on paper and in the files; also with no rows. */
  readonly note?: ReportNote;
};

/**
 * A definition without its SQL: all a screen needs (its note comes with the first page). The data process keeps the source and hands
 * this to the page (`createReportOperations`).
 */
type SourcelessReport = Omit<ReportDefinition, "source" | "note">;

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
};
