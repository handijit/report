import { isCalendarDate } from "@handijitcom/data";

import type {
  FilterValue,
  FilterValues,
  ReportColumn,
  ReportDefinition,
  ReportFilter,
  ReportGrouping,
  SourcelessReport,
} from "../types/definition";
import type { ReportCursor, ReportRequest } from "../types/request";
import { groupedColumns, isGranted, restrictionProblem } from "./columns";
import { reportError } from "./errors";
import { quickRangeDates } from "./quick-ranges";
import { REPORT_TEXTS } from "./texts";
import type { ReportTexts } from "./texts";

/** Rows per page when the request names none. */
const DEFAULT_LIMIT = 200;
/** The most rows one page holds; further rows come with the cursor, never cut. */
const MAX_LIMIT = 2000;
/** The longest text a search or text filter takes. */
const MAX_TEXT = 200;

/** A filter's value once checked: never null (a filter without a value is left out). */
type PlannedValue = Exclude<FilterValue, null>;

/** How a plan sorts: a column, or the row key's order (`key` empty). */
type PlannedSort = {
  /** The sort column's key, or "" for the row key's order. */
  readonly key: string;
  /** The result column the rows are ordered by. */
  readonly field: string;
  /** Ascending or descending; empty values always last. */
  readonly direction: "asc" | "desc";
};

/** A request checked against its definition and the user's permissions. */
type ReportPlan = {
  /** The definition. */
  readonly definition: ReportDefinition;
  /** The filters that have a value, by key. */
  readonly values: Readonly<Record<string, PlannedValue>>;
  /** Every filter's value as the source function receives it (null when not given). */
  readonly sourceValues: FilterValues;
  /** The grouping, or null for one row per source row. */
  readonly grouping: ReportGrouping | null;
  /** The columns read: allowed by the permissions, kept by the grouping. */
  readonly columns: readonly ReportColumn[];
  /** The sort. */
  readonly sort: PlannedSort;
  /** Where the page starts, or null for the first page. */
  readonly cursor: ReportCursor | null;
  /** Rows per page. */
  readonly limit: number;
};

/** Options of `planReport`. */
type PlanOptions = {
  /** The permissions of the user the report is read for (default none). */
  granted?: readonly string[];
  /** The program's texts (default `REPORT_TEXTS`). */
  texts?: ReportTexts;
};

/** The key of a grouped row: its group's values. */
const GROUP_KEY = "__key";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What `checkValue` answers for a value of the wrong type or out of range. */
const INVALID = Symbol("report.invalid");

/** A checked filter value, `undefined` when it leaves the filter out, or `INVALID`. */
const checkValue = (
  filter: ReportFilter,
  raw: unknown
): PlannedValue | undefined | typeof INVALID => {
  if (raw === null || raw === undefined) return undefined;
  switch (filter.type) {
    case "search":
    case "text": {
      if (typeof raw !== "string" || raw.length > MAX_TEXT) return INVALID;
      const text = raw.trim();
      return text === "" ? undefined : text;
    }
    case "choice": {
      if (typeof raw !== "string" && !Number.isSafeInteger(raw)) return INVALID;
      if (
        filter.options !== undefined &&
        !filter.options.some((option) => option.value === raw)
      )
        return INVALID;
      return raw as string | number;
    }
    case "dateRange": {
      if (!isObject(raw)) return INVALID;
      const { from, to } = raw;
      const day = (value: unknown): value is string | null =>
        value === null || (typeof value === "string" && isCalendarDate(value));
      if (!day(from) || !day(to)) return INVALID;
      if (from !== null && to !== null && from > to) return INVALID;
      return from === null && to === null ? undefined : { from, to };
    }
    case "date":
      return typeof raw === "string" && isCalendarDate(raw) ? raw : INVALID;
    case "number":
      if (!Number.isSafeInteger(raw)) return INVALID;
      if (filter.min !== undefined && (raw as number) < filter.min)
        return INVALID;
      if (filter.max !== undefined && (raw as number) > filter.max)
        return INVALID;
      return raw as number;
    default:
      return typeof raw === "boolean" ? raw : INVALID;
  }
};

/** The sort field of a sortable column: itself, or the column holding its sort key. */
const sortFieldOf = (column: ReportColumn): string =>
  column.sort === true ? column.key : (column.sort as string);

/**
 * Checks a request (from a screen, across a process) against its definition and the user's
 * permissions, and settles what it leaves to the defaults. A refusal is a `ReportError` naming
 * the filter, sort or grouping to correct; nothing of a column the user may not see is read,
 * filtered or sorted by.
 */
const planReport = (
  definition: ReportDefinition,
  request: ReportRequest = {},
  { granted = [], texts = REPORT_TEXTS }: PlanOptions = {}
): ReportPlan => {
  // A definition that skipped defineReport is held to the same rule before anything is read.
  const leak = restrictionProblem(definition);
  if (leak !== null)
    throw new TypeError(`report ${JSON.stringify(definition.id)}: ${leak}`);
  if (!isObject(request)) throw reportError(texts, "INVALID_REQUEST");
  if (!isGranted(definition.restricted, granted))
    throw reportError(texts, "RESTRICTED");

  const rawFilters: unknown = request.filters ?? {};
  if (!isObject(rawFilters)) throw reportError(texts, "INVALID_REQUEST");
  const filters = definition.filters ?? [];
  for (const key of Object.keys(rawFilters))
    if (!filters.some((filter) => filter.key === key))
      throw reportError(texts, "INVALID_REQUEST");
  const values: Record<string, PlannedValue> = {};
  const sourceValues: Record<string, FilterValue> = {};
  for (const filter of filters) {
    const value = checkValue(filter, rawFilters[filter.key]);
    if (value === INVALID)
      throw reportError(
        texts,
        "INVALID_FILTER",
        { label: filter.label },
        filter.key
      );
    if (value === undefined) {
      if (filter.required === true && isGranted(filter.restricted, granted))
        throw reportError(
          texts,
          "FILTER_REQUIRED",
          { label: filter.label },
          filter.key
        );
      sourceValues[filter.key] = null;
      continue;
    }
    if (!isGranted(filter.restricted, granted))
      throw reportError(texts, "RESTRICTED", {}, filter.key);
    values[filter.key] = value;
    sourceValues[filter.key] = value;
  }

  const groupingKey =
    request.grouping === undefined
      ? (definition.defaultGrouping ?? null)
      : request.grouping;
  let grouping: ReportGrouping | null = null;
  if (groupingKey !== null) {
    const found =
      typeof groupingKey === "string"
        ? definition.groupings?.find(
            (candidate) => candidate.key === groupingKey
          )
        : undefined;
    if (found === undefined)
      throw reportError(texts, "INVALID_GROUPING", {}, "grouping");
    grouping = found;
  }

  const allowed = definition.columns.filter((column) =>
    isGranted(column.restricted, granted)
  );
  if (
    grouping !== null &&
    !grouping.columns.every((key) =>
      allowed.some((column) => column.key === key)
    )
  )
    throw reportError(texts, "RESTRICTED", {}, "grouping");
  const columns =
    grouping === null ? allowed : groupedColumns(allowed, grouping);

  const keyOrder: PlannedSort = {
    key: "",
    field: grouping === null ? definition.rowKey : GROUP_KEY,
    direction: "asc",
  };
  const sortable = (key: string): ReportColumn | undefined =>
    columns.find((column) => column.key === key && column.sort !== undefined);
  let sort: PlannedSort = keyOrder;
  if (request.sort !== undefined && request.sort !== null) {
    const asked: unknown = request.sort;
    const column =
      isObject(asked) && typeof asked.key === "string"
        ? sortable(asked.key)
        : undefined;
    const direction = isObject(asked) ? asked.direction : undefined;
    if (column === undefined || (direction !== "asc" && direction !== "desc")) {
      const hidden =
        isObject(asked) &&
        definition.columns.some((candidate) => candidate.key === asked.key) &&
        !allowed.some((candidate) => candidate.key === asked.key);
      throw reportError(
        texts,
        hidden ? "RESTRICTED" : "INVALID_SORT",
        {},
        "sort"
      );
    }
    sort = { key: column.key, field: sortFieldOf(column), direction };
  } else {
    const preferred =
      (definition.sort === undefined
        ? undefined
        : sortable(definition.sort.key)) ??
      (grouping === null ? undefined : sortable(grouping.columns[0] as string));
    if (preferred !== undefined)
      sort = {
        key: preferred.key,
        field: sortFieldOf(preferred),
        direction:
          definition.sort?.key === preferred.key
            ? definition.sort.direction
            : "asc",
      };
  }

  const cursor = request.cursor ?? null;
  if (cursor !== null) {
    const raw: unknown = cursor;
    const scalar = (value: unknown): boolean =>
      typeof value === "string" || Number.isSafeInteger(value);
    if (
      !isObject(raw) ||
      raw.sort !== sort.key ||
      raw.direction !== sort.direction ||
      raw.grouping !== (grouping?.key ?? null) ||
      !(raw.value === null || scalar(raw.value)) ||
      !scalar(raw.key)
    )
      throw reportError(texts, "INVALID_CURSOR", {}, "cursor");
  }

  const limit = request.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
    throw reportError(texts, "INVALID_REQUEST", {}, "limit");

  return {
    definition,
    values,
    sourceValues,
    grouping,
    columns,
    sort,
    cursor,
    limit,
  };
};

/**
 * The filters' values a report opens with on `today` (the company's day): each filter's
 * default, a date range's quick period as its days. Filters without a default are left out.
 */
const initialValues = (
  definition: SourcelessReport,
  today: string
): FilterValues => {
  const values: Record<string, FilterValue> = {};
  for (const filter of definition.filters ?? []) {
    switch (filter.type) {
      case "dateRange": {
        const dates = quickRangeDates(filter.default ?? "all", today);
        if (dates.from !== null) values[filter.key] = dates;
        break;
      }
      case "date":
        if (filter.default === "today") values[filter.key] = today;
        break;
      case "choice":
      case "number":
      case "boolean":
        if (filter.default !== undefined) values[filter.key] = filter.default;
        break;
      default:
        break;
    }
  }
  return values;
};

export type { PlannedSort, PlannedValue, PlanOptions, ReportPlan };
/** Whether `raw` is a value `filter` takes (empty counts as valid: it leaves the filter out). */
const isFilterValue = (filter: ReportFilter, raw: unknown): boolean =>
  checkValue(filter, raw) !== INVALID;

export {
  DEFAULT_LIMIT,
  GROUP_KEY,
  initialValues,
  isFilterValue,
  MAX_LIMIT,
  planReport,
};
