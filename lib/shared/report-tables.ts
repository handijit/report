import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";
import { isCalendarDate } from "@handijitcom/data";
import type {
  CellValue,
  ColumnKind,
  DataTable,
  WriteColumn,
} from "@handijitcom/data";
import { toNumber } from "@handijitcom/decimal";
import { formatDateTime } from "@handijitcom/date";
import { currencyLabelOf, minorUnitOf } from "@handijitcom/tr-codes";

import type { ReportColumn, ReportDefinition } from "../types/definition";
import type {
  ReportRow,
  ReportTotal,
  ReportTotalPart,
  ReportTotals,
  ReportValue,
} from "../types/request";
import { fieldOf, visibleColumns } from "./columns";
import { REPORT_TEXTS } from "./texts";
import type { ReportTexts } from "./texts";

/** The most rows an Excel sheet holds, its header among them. */
const XLSX_MAX_ROWS = 1_048_576;

/** The most characters of an Excel sheet name. */
const SHEET_NAME_LENGTH = 31;

/** The rows a file is made of: every page, and the totals. */
type ReportRows = {
  /** Every row, page by page (`readReport`'s `pages`, or rows already in memory). */
  readonly pages: () => Iterable<readonly ReportRow[]>;
  /** The totals over every row. */
  readonly totals?: ReportTotals;
  /** 1.10: the sentence under the table (`readReport`'s `note`). */
  readonly note?: string | null;
};

/** Options of `toReportTables`. */
type ReportTablesOptions = {
  /** Excel splits into sheets when the rows outgrow one; CSV holds any number of rows. */
  format: "xlsx" | "csv";
  /** The permissions of the user (default none): other restricted columns stay out. */
  granted?: readonly string[];
  /** The grouping the rows were read under, or null. */
  grouping?: string | null;
  /** The columns the user picked, by key (default those not hidden). */
  selected?: readonly string[] | null;
  /** The program's texts (default `REPORT_TEXTS`). */
  texts?: ReportTexts;
  /** The company's IANA time zone: an instant is written as its wall clock there. */
  timeZone?: string;
  /** Rows of one sheet, the header among them (default Excel's 1 048 576). */
  maxSheetRows?: number;
  /** The sheet's name (default the report's title). */
  title?: string;
};

/** A text setting of the row (`{ field }`) or of the column. */
const settingOf = (
  setting: string | { readonly field: string } | undefined,
  values: Readonly<Record<string, ReportValue>>
): string | undefined => {
  if (typeof setting !== "object") return setting;
  const value = values[setting.field];
  return typeof value === "string" && value !== "" ? value : undefined;
};

/**
 * An instant as the wall clock of `timeZone`, written as a UTC date (a spreadsheet cell has no
 * zone). The minute is `@handijitcom/tr`'s `formatDateTime`; the seconds are the instant's own,
 * exact while the zone's offset is whole minutes (every zone in use).
 */
const wallClock = (iso: string, timeZone: string): Date | null => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const [day = "", clock = ""] = formatDateTime(time, { timeZone }).split(" ");
  const [date, month, year] = day.split(".").map(Number) as [
    number,
    number,
    number,
  ];
  const [hour, minute] = clock.split(":").map(Number) as [number, number];
  const instant = new Date(time);
  const wall = new Date(0);
  wall.setUTCFullYear(year, month - 1, date);
  wall.setUTCHours(
    hour,
    minute,
    instant.getUTCSeconds(),
    instant.getUTCMilliseconds()
  );
  return wall;
};

/** A column's cell kind: its number format in Excel, its rendering in CSV. */
const cellKind = (column: ReportColumn): ColumnKind | undefined => {
  switch (column.kind) {
    case "integer":
      // Without a format of its own the cell is a number in Excel's general format: "2024".
      return column.grouping === false ? undefined : "integer";
    case "money":
      return typeof column.currency !== "object" &&
        minorUnitOf(column.currency ?? "TRY") === 2
        ? "money"
        : "number";
    case "pct":
    case "ppm":
      return "percent";
    case "price":
      // Written as money is, over the whole value.
      return column.rounds === true &&
        (column.decimals ?? 2) === 2 &&
        typeof column.currency !== "object" &&
        minorUnitOf(column.currency ?? "TRY") === 2
        ? "money"
        : "number";
    case "quantity":
    case "rate":
    case "scaled":
      return "number";
    case "date":
      return "date";
    case "instant":
      return "datetime";
    default:
      return "text";
  }
};

/** A scaled integer as the number a cell holds, through its exact decimal text (§4.4). */
const numberCell = (
  column: ReportColumn,
  value: number,
  currency: string | undefined
): CellValue => {
  switch (column.kind) {
    case "money":
      return currency === undefined
        ? null
        : toNumber(value, minorUnitOf(currency));
    case "quantity":
    case "price":
    case "pct":
      return toNumber(value, 4);
    case "rate":
    case "ppm":
      return toNumber(value, 6);
    case "scaled":
      return toNumber(value, column.scale as number);
    default:
      return value;
  }
};

/** What a total is in: its currency or its unit, or null. */
const kindOf = ({
  currency,
  unit,
}: ReportTotal | ReportTotalPart): string | null => currency ?? unit ?? null;

/** A row's cell: lira as lira, a percentage as its fraction, a day as a date, text as text. */
const cellOf = (
  column: ReportColumn,
  values: Readonly<Record<string, ReportValue>>,
  texts: ReportTexts,
  timeZone: string
): CellValue => {
  const value = values[column.key];
  if (value === null || value === undefined) return null;
  if (column.kind === "boolean")
    return value === 0 ? texts.values.no : texts.values.yes;
  if (typeof value === "string") {
    if (column.kind === "date" && isCalendarDate(value))
      return new Date(`${value}T00:00:00.000Z`);
    if (column.kind === "instant") return wallClock(value, timeZone) ?? value;
    return value;
  }
  if (column.kind === "text" || column.kind === "code") return String(value);
  return numberCell(
    column,
    value,
    settingOf(
      column.kind === "money" ? (column.currency ?? "TRY") : undefined,
      values
    )
  );
};

/**
 * The totals rows: each total as a number, a unit or currency column showing its value. Totals
 * over several currencies or units take a row per currency or unit; where the file has no column
 * to name it, the row's first cell does ("Toplam (USD)").
 */
const totalsRows = (
  columns: readonly ReportColumn[],
  totals: ReportTotals,
  texts: ReportTexts
): CellValue[][] => {
  const totalled = columns.filter((column) => totals[column.key] !== undefined);
  if (totalled.length === 0) return [];
  const own = new Set(columns.map((column) => column.key));
  /** The currencies or units a companion field's totals are in, a row each. */
  const kinds = new Map<string, (string | null)[]>();
  for (const column of totalled) {
    const total = totals[column.key] as ReportTotal;
    const field = fieldOf(column.currency) ?? fieldOf(column.unit);
    if (field === null) continue;
    const shown = (total.parts ?? [total]).map(kindOf);
    const known = kinds.get(field);
    kinds.set(
      field,
      known === undefined || known.join("\n") === shown.join("\n")
        ? shown
        : [null]
    );
  }
  const count = Math.max(1, ...[...kinds.values()].map((each) => each.length));
  return Array.from({ length: count }, (_, at) => {
    const unnamed = [...kinds]
      .filter(([field, each]) => each.length > 1 && !own.has(field))
      .map(([, each]) => each[at])
      .filter((kind) => typeof kind === "string")
      .map(currencyLabelOf);
    const label =
      unnamed.length === 0
        ? texts.values.total
        : `${texts.values.total} (${unnamed.join(", ")})`;
    return columns.map((column, index) => {
      const total = totals[column.key];
      if (total === undefined)
        return kinds.get(column.key)?.[at] ?? (index === 0 ? label : null);
      const part = total.parts?.[at] ?? (at === 0 ? total : undefined);
      return part === undefined || part.value === null
        ? null
        : numberCell(column, part.value, part.currency);
    });
  });
};

/** A sheet name with a suffix, cut so the suffix survives Excel's 31 characters. */
const sheetName = (title: string, suffix: string): string =>
  [...title].slice(0, SHEET_NAME_LENGTH - suffix.length).join("") + suffix;

/**
 * A report as the tables of a file (`exportTables` of `@handijitcom/data/sheet` writes them):
 * every row, read page by page, the user's columns, the totals after them (a row per
 * currency or unit) and the note last. Numbers are real
 * numbers from the exact decimal text, never text. Excel gets as many sheets as the rows need,
 * each with its header ("Stok değeri (1)", "(2)" …), instead of dropping what one sheet cannot
 * hold; a CSV holds every row.
 */
const toReportTables = (
  definition: ReportDefinition,
  source: ReportRows,
  {
    format,
    granted = [],
    grouping = null,
    selected = null,
    texts = REPORT_TEXTS,
    timeZone = DEFAULT_TIME_ZONE,
    maxSheetRows = XLSX_MAX_ROWS,
    title = definition.title,
  }: ReportTablesOptions
): DataTable[] => {
  if (format !== "xlsx" && format !== "csv")
    throw new TypeError(
      `toReportTables: the format is "xlsx" or "csv", received ${String(format)}`
    );
  if (
    !Number.isInteger(maxSheetRows) ||
    maxSheetRows < 2 ||
    maxSheetRows > XLSX_MAX_ROWS
  )
    throw new RangeError(
      `toReportTables: maxSheetRows is 2 to ${String(XLSX_MAX_ROWS)}, received ${String(maxSheetRows)}`
    );
  const columns = visibleColumns(definition, {
    target: "file",
    granted,
    grouping,
    selected,
  });
  const header: WriteColumn[] = columns.map((column) => ({
    header: column.label,
    kind: cellKind(column),
    ...(column.width === undefined ? {} : { width: column.width }),
  }));
  const rows: CellValue[][] = [];
  for (const page of source.pages())
    for (const row of page)
      rows.push(
        columns.map((column) => cellOf(column, row.values, texts, timeZone))
      );
  if (rows.length > 0)
    rows.push(...totalsRows(columns, source.totals ?? {}, texts));
  // An empty row before it: sorting the table in Excel leaves the sentence where it is.
  if ((source.note ?? null) !== null)
    rows.push(
      columns.map(() => null),
      columns.map((_, index) => (index === 0 ? (source.note as string) : null))
    );

  const perSheet = maxSheetRows - 1;
  if (format === "csv" || rows.length <= perSheet)
    return [{ name: sheetName(title, ""), columns: header, rows }];
  const tables: DataTable[] = [];
  for (let start = 0; start < rows.length; start += perSheet)
    tables.push({
      name: sheetName(title, ` (${String(tables.length + 1)})`),
      columns: header,
      rows: rows.slice(start, start + perSheet),
    });
  return tables;
};

export type { ReportRows, ReportTablesOptions };
export { toReportTables, XLSX_MAX_ROWS };
