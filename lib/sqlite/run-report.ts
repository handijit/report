import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import {
  fieldOf,
  GROUP_KEY,
  planReport,
  REPORT_TEXTS,
  reportError,
} from "@handijitcom/report";
import type {
  ReportColumn,
  ReportDefinition,
  ReportPage,
  ReportPlan,
  ReportRequest,
  ReportRow,
  ReportTexts,
  ReportTotal,
  ReportTotalPart,
  ReportTotals,
  ReportValue,
} from "@handijitcom/report";

import {
  isGroupTotalled,
  pageStatement,
  splitTotalsStatement,
  TOTAL,
  totalledPageStatement,
  totalsStatements,
} from "./compile";
import type { Statement } from "./compile";
import { byKind } from "./total-parts";

/** Options of `runReport` and `readReport`. */
type RunOptions = {
  /** The permissions of the user the report is read for (default none). */
  granted?: readonly string[];
  /** The company's IANA time zone, for periods over instants (default `Europe/Istanbul`). */
  timeZone?: string;
  /** The program's texts (default `REPORT_TEXTS`). */
  texts?: ReportTexts;
};

/** The kinds whose values are safe integers. */
const NUMERIC = new Set([
  "boolean",
  "integer",
  "money",
  "quantity",
  "price",
  "rate",
  "pct",
  "ppm",
  "scaled",
]);

/** A row as node:sqlite returns it. */
type RawRow = Record<string, unknown>;

/** A value SQLite gave, as a report value; a blob or an unsafe integer is a definition error. */
const scalarOf = (id: string, field: string, value: unknown): ReportValue => {
  if (value === null || value === undefined || typeof value === "string")
    return value ?? null;
  if (
    typeof value === "bigint" &&
    value >= Number.MIN_SAFE_INTEGER &&
    value <= Number.MAX_SAFE_INTEGER
  )
    return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new TypeError(
    `report ${JSON.stringify(id)}: "${field}" holds a value a report cannot show (${typeof value})`
  );
};

/** A column's value, checked against its kind: a scaled integer stays a safe integer. */
const columnValue = (
  id: string,
  column: ReportColumn,
  value: unknown
): ReportValue => {
  const scalar = scalarOf(id, column.key, value);
  if (scalar === null) return null;
  if (NUMERIC.has(column.kind) && !Number.isSafeInteger(scalar))
    throw new TypeError(
      `report ${JSON.stringify(id)}: column "${column.key}" is ${column.kind} and holds ${JSON.stringify(scalar)}, not a safe integer (data contract §4.1)`
    );
  if (
    (column.kind === "date" || column.kind === "instant") &&
    typeof scalar !== "string"
  )
    throw new TypeError(
      `report ${JSON.stringify(id)}: column "${column.key}" is a ${column.kind} and holds a number, not text (data contract §5.1)`
    );
  return scalar;
};

/** The fields a row carries, as `outputFields` of the compiler lists them. */
const rowFields = (
  plan: ReportPlan
): { columns: ReportColumn[]; extra: string[] } => {
  const columns = [...plan.columns];
  const own = new Set(columns.map((column) => column.key));
  const extra = new Set<string>();
  for (const column of columns)
    for (const field of [
      fieldOf(column.currency),
      fieldOf(column.unit),
      fieldOf(column.decimals),
    ])
      if (field !== null && !own.has(field)) extra.add(field);
  if (plan.grouping === null)
    for (const field of plan.definition.fields ?? [])
      if (!own.has(field)) extra.add(field);
  return { columns, extra: [...extra] };
};

/** SQLite's integer overflow in a SUM, or a sum past what JavaScript holds exactly. */
const isOverflow = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    code === "ERR_OUT_OF_RANGE" ||
    (typeof message === "string" && /integer overflow/i.test(message))
  );
};

const all = (db: SqlConnection, statement: Statement): RawRow[] =>
  db.prepare(statement.sql).all(...statement.params) as RawRow[];

/** The definition's sentence for the filters asked; null for none, and for an empty one. */
const noteOf = (db: SqlConnection, plan: ReportPlan): string | null =>
  plan.definition.note?.(
    plan.sourceValues,
    (sql, params = []) =>
      all(db, { sql, params: [...params] })[0] as
        Readonly<Record<string, ReportValue>> | undefined
  ) || null;

/**
 * A mixed column's totals, one per currency or unit. An amount without a currency can be said in
 * none: then there are no parts, and the total stays mixed.
 */
const partsOf = (
  id: string,
  column: ReportColumn,
  rows: readonly RawRow[]
): ReportTotalPart[] | null => {
  const parts: ReportTotalPart[] = [];
  for (const row of rows) {
    const kind = String(row["__kind"]);
    const value = (columnValue(id, column, row[column.key]) ?? 0) as number;
    if (column.kind === "money") {
      if (kind !== "") parts.push({ value, currency: kind });
      else if (value !== 0) return null;
      continue;
    }
    const decimals =
      typeof column.decimals === "object"
        ? row[`${column.key}__d`]
        : (column.decimals ?? 4);
    parts.push({
      value,
      ...(kind === "" ? {} : { unit: kind }),
      ...(typeof decimals === "number" ? { decimals } : {}),
    });
  }
  return parts.sort(byKind);
};

/**
 * The first page of a grouped report, its totals beside every row. Null where the page and the
 * totals are read each for itself: for a later page, for a plan whose groups do not say the totals,
 * and for a sum past what SQLite or JavaScript holds, whose refusal the separate readings give.
 */
const readTotalled = (
  db: SqlConnection,
  plan: ReportPlan,
  timeZone: string
): RawRow[] | null => {
  if (plan.cursor !== null || !isGroupTotalled(plan)) return null;
  try {
    return all(db, totalledPageStatement(plan, timeZone));
  } catch (error) {
    if (isOverflow(error)) return null;
    throw error;
  }
};

/** The answer of the totals' own statement, as the rows of `readTotalled` carry it. */
const carriedTotals = (
  plan: ReportPlan,
  [first = {}]: readonly RawRow[]
): RawRow => {
  const row: RawRow = { __count: first[TOTAL.count] ?? 0 };
  for (const { currency, key, total, unit } of plan.columns) {
    if (total !== "sum") continue;
    row[key] = first[TOTAL.sum(key)];
    const kind = fieldOf(currency) ?? fieldOf(unit);
    if (kind === null) continue;
    const lowest = first[TOTAL.lowest(kind)];
    // How many there are is asked only to tell none, one and more apart.
    row[`${key}__n`] =
      lowest === undefined ? 0 : lowest === first[TOTAL.highest(kind)] ? 1 : 2;
    row[`${key}__v`] = lowest;
  }
  return row;
};

/**
 * Reads the report's totals and its count; an overflow is a `ReportError`. `read` is how many
 * groups the first page held when it held them all: they are not grouped again to be counted.
 * `carried` is the answer the first page brought itself: only totals of several currencies or units
 * are read then.
 */
const readTotals = (
  db: SqlConnection,
  plan: ReportPlan,
  timeZone: string,
  texts: ReportTexts,
  {
    read = null,
    carried = null,
  }: { read?: number | null; carried?: RawRow | null } = {}
): { total: number; totals: ReportTotals } => {
  const statements = totalsStatements(plan, timeZone);
  const summed = (statement: Statement): RawRow[] => {
    try {
      return all(db, statement);
    } catch (error) {
      if (isOverflow(error)) throw reportError(texts, "TOTAL_OVERFLOW");
      throw error;
    }
  };
  const row = carried ?? (summed(statements.totals)[0] as RawRow);
  const groups =
    carried !== null || statements.groups === null
      ? undefined
      : read === null
        ? summed(statements.groups)[0]
        : { __count: read };
  const totals: Record<string, ReportTotal> = {};
  const split = new Map<string, ReportColumn[]>();
  for (const column of plan.columns) {
    if (column.total !== "sum") continue;
    const sum = columnValue(plan.definition.id, column, row[column.key]);
    const value = sum === null ? 0 : (sum as number);
    const distinct = row[`${column.key}__n`];
    const single = row[`${column.key}__v`];
    const mixed = typeof distinct === "number" && distinct > 1;
    const kind = fieldOf(column.currency) ?? fieldOf(column.unit);
    if (mixed && kind !== null)
      split.set(kind, [...(split.get(kind) ?? []), column]);
    const total: {
      value: number | null;
      mixed: boolean;
      currency?: string;
      unit?: string;
      decimals?: number;
    } = { value: mixed ? null : value, mixed };
    if (column.kind === "money") {
      const currency =
        typeof column.currency === "object"
          ? distinct === 1 && single !== ""
            ? String(single)
            : undefined
          : (column.currency ?? "TRY");
      if (currency !== undefined) total.currency = currency;
    }
    if (column.kind === "quantity") {
      const unit =
        typeof column.unit === "object"
          ? distinct === 1 && single !== ""
            ? String(single)
            : undefined
          : column.unit;
      if (unit !== undefined) total.unit = unit;
      const decimals =
        typeof column.decimals === "object"
          ? row[`${column.key}__d`]
          : (column.decimals ?? 4);
      if (typeof decimals === "number") total.decimals = decimals;
    }
    totals[column.key] = total;
  }
  for (const [kind, columns] of split) {
    const rows = summed(
      splitTotalsStatement(plan, timeZone, { kind, columns })
    );
    for (const column of columns) {
      const parts = partsOf(plan.definition.id, column, rows);
      if (parts !== null)
        totals[column.key] = { ...(totals[column.key] as ReportTotal), parts };
    }
  }
  const count = (groups ?? row)["__count"];
  return { total: Number(count), totals };
};

/**
 * Reads one page of rows (one more than asked, to know whether more follow). A group's sum past
 * what JavaScript holds exactly (or past SQLite's own integers) is a `ReportError`, as a total's
 * is; an ungrouped row holding such a value breaks the data contract and is a `TypeError`. `given`
 * is the page when it was read already.
 */
const readRows = (
  db: SqlConnection,
  plan: ReportPlan,
  timeZone: string,
  texts: ReportTexts,
  given: readonly RawRow[] | null = null
): { rows: ReportRow[]; next: ReportPage["next"] } => {
  const id = plan.definition.id;
  let raw: readonly RawRow[];
  try {
    raw = given ?? all(db, pageStatement(plan, timeZone));
  } catch (error) {
    if (!isOverflow(error)) throw error;
    if (plan.grouping !== null) throw reportError(texts, "TOTAL_OVERFLOW");
    throw new TypeError(
      `report ${JSON.stringify(id)}: a row holds a number past what JavaScript holds exactly, not a safe integer (data contract §4.1)`,
      { cause: error }
    );
  }
  const { columns, extra } = rowFields(plan);
  const keyField = plan.grouping === null ? plan.definition.rowKey : GROUP_KEY;
  const rows: ReportRow[] = [];
  let last: { value: ReportValue; key: string | number } | null = null;
  for (const item of raw.slice(0, plan.limit)) {
    const key = scalarOf(id, keyField, item[keyField]);
    if (key === null)
      throw new TypeError(
        `report ${JSON.stringify(id)}: a row's key "${keyField}" is empty; the row key is never empty`
      );
    const values: Record<string, ReportValue> = {};
    for (const column of columns)
      values[column.key] = columnValue(id, column, item[column.key]);
    for (const field of extra) values[field] = scalarOf(id, field, item[field]);
    rows.push({ key: String(key), values });
    last = { value: scalarOf(id, plan.sort.field, item[plan.sort.field]), key };
  }
  const next =
    raw.length > plan.limit && last !== null
      ? {
          sort: plan.sort.key,
          direction: plan.sort.direction,
          grouping: plan.grouping?.key ?? null,
          value: last.value,
          key: last.key,
        }
      : null;
  return { rows, next };
};

/**
 * One page of a report, read in the data process over the program's connection: the filters
 * compare columns in SQL, pages continue from the last row's sort value and key (keyset paging:
 * page 500 costs what page 1 costs), and the first page also counts the rows and totals every
 * column that sums, over all of them, never adding up two currencies or two units: each has a
 * total of its own (`ReportTotal.parts`). Columns the
 * user may not see are not read at all (`defineReport` and `planReport` refuse a definition
 * whose fields, companions, sort keys or filters would read one). A wrong request, and a sum
 * past what JavaScript holds exactly, is a `ReportError`.
 */
const runReport = (
  db: SqlConnection,
  definition: ReportDefinition,
  request: ReportRequest = {},
  {
    granted = [],
    timeZone = DEFAULT_TIME_ZONE,
    texts = REPORT_TEXTS,
  }: RunOptions = {}
): ReportPage => {
  const plan = planReport(definition, request, { granted, texts });
  const totalled = readTotalled(db, plan, timeZone);
  const page = readRows(db, plan, timeZone, texts, totalled);
  if (plan.cursor !== null) return page;
  const read = page.next === null ? page.rows.length : null;
  const carried = totalled === null ? null : carriedTotals(plan, totalled);
  const note = noteOf(db, plan);
  return {
    ...page,
    ...(note === null ? {} : { note }),
    ...readTotals(db, plan, timeZone, texts, { read, carried }),
  };
};

/** Options of `readReport`. */
type ReadOptions = RunOptions & {
  /** Rows read at a time (1–2000, default 2000); the reading goes on to the last row. */
  pageSize?: number;
};

/** A whole report: its count and totals now, its rows page by page as they are read. */
type ReportReading = {
  /** Rows (or groups) the filter matches. */
  readonly total: number;
  /** The totals over every matching row. */
  readonly totals: ReportTotals;
  /** 1.10: the sentence under the table (`ReportDefinition.note`), or null. */
  readonly note: string | null;
  /** Every row, page by page, from the first to the last: nothing is cut. */
  readonly pages: () => Generator<readonly ReportRow[], void, undefined>;
};

/**
 * Every row of a report, for a file or a printout: the count and totals are read at once, the
 * rows page by page through the same keyset paging as the screen, to the last one. The request's
 * cursor and limit are not used.
 */
const readReport = (
  db: SqlConnection,
  definition: ReportDefinition,
  request: ReportRequest = {},
  {
    granted = [],
    timeZone = DEFAULT_TIME_ZONE,
    texts = REPORT_TEXTS,
    pageSize = 2000,
  }: ReadOptions = {}
): ReportReading => {
  const plan = planReport(
    definition,
    { ...request, cursor: null, limit: pageSize },
    { granted, texts }
  );
  const { total, totals } = readTotals(db, plan, timeZone, texts);
  return {
    total,
    totals,
    note: noteOf(db, plan),
    pages: function* pages() {
      let cursor: ReportPage["next"] = null;
      do {
        const page = readRows(db, { ...plan, cursor }, timeZone, texts);
        if (page.rows.length > 0) yield page.rows;
        cursor = page.next;
      } while (cursor !== null);
    },
  };
};

export type { ReadOptions, ReportReading, RunOptions };
export { columnValue, readReport, runReport, scalarOf };
