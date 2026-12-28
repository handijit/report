import type {
  FilterValue,
  FilterValues,
  QuickRange,
  ReportDefinition,
} from "../types/definition";
import type { ReportRequest } from "../types/request";
import { isGranted } from "./columns";
import { reportError } from "./errors";
import { isFilterValue } from "./plan-report";
import { quickRangeDates, quickRangesOf } from "./quick-ranges";
import { REPORT_TEXTS } from "./texts";
import type { ReportTexts } from "./texts";

/**
 * A filter's value as a saved filter keeps it: the value itself, or for a period a quick period
 * (`{ quick: "month" }`) that is worked out again on the day the filter is applied, so a saved
 * "Bu ay" and a monthly scheduled export read the month they run in, never the day they were
 * saved on.
 */
type SavedFilterValue = FilterValue | { readonly quick: QuickRange };

/** A saved filter's values by filter key. */
type SavedFilterValues = Readonly<Record<string, SavedFilterValue>>;

/**
 * What a saved filter (`report_saved_filter`) holds of a report screen: its filters, the
 * columns the user picked and the grouping.
 */
type ReportPreset = {
  /** The filters' values; a filter left out is not applied. */
  readonly filters: SavedFilterValues;
  /** The columns, by key, in the order picked; null for the report's own choice. */
  readonly columns: readonly string[] | null;
  /** A grouping's key, null for one row per source row, undefined for the report's default. */
  readonly grouping?: string | null;
};

/** Options of `checkPreset`. */
type CheckPresetOptions = {
  /** The permissions of the user who saves it (default none). */
  granted?: readonly string[];
  /** The program's texts (default `REPORT_TEXTS`). */
  texts?: ReportTexts;
};

/** The quick periods a saved period is kept as: those with both ends worked out from a day. */
const RELATIVE: ReadonlySet<QuickRange> = new Set([
  "today",
  "month",
  "lastMonth",
  "year",
  "lastYear",
  "last7",
  "last30",
  "last90",
  "last365",
]);

/** What a filter without periods of its own offered in the versions before 1.9. */
const EARLIER_DEFAULTS: readonly QuickRange[] = [
  "last7",
  "last30",
  "last90",
  "last365",
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isQuick = (value: unknown): value is { quick: QuickRange } =>
  isObject(value) && "quick" in value;

/**
 * A screen's filter values as a saved filter keeps them: a period whose days are a quick period
 * of `today` (the company's day) becomes that quick period; empty values are left out.
 */
const toPresetFilters = (
  definition: ReportDefinition,
  values: FilterValues,
  today: string
): SavedFilterValues => {
  const kept: Record<string, SavedFilterValue> = {};
  for (const filter of definition.filters ?? []) {
    const value = values[filter.key];
    if (value === undefined || value === null || value === "") continue;
    if (filter.type === "dateRange" && isObject(value)) {
      // A filter that names no periods offered these before; a saved one still moves with the day.
      const earlier = filter.quickRanges === undefined ? EARLIER_DEFAULTS : [];
      const quick = [...quickRangesOf(filter), ...earlier].find((range) => {
        if (!RELATIVE.has(range)) return false;
        const dates = quickRangeDates(range, today);
        return dates.from === value.from && dates.to === value.to;
      });
      kept[filter.key] = quick === undefined ? value : { quick };
      continue;
    }
    kept[filter.key] = value;
  }
  return kept;
};

/** The filter values of a saved filter on `today`: each quick period's days worked out. */
const resolvePresetFilters = (
  filters: SavedFilterValues,
  today: string
): FilterValues => {
  const values: Record<string, FilterValue> = {};
  for (const [key, value] of Object.entries(filters))
    values[key] = isQuick(value)
      ? quickRangeDates(value.quick, today)
      : (value as FilterValue);
  return values;
};

/**
 * A saved filter applied on `today`: the request for `runReport`, `readReport` or a report job
 * (its filters with their quick periods worked out, its grouping) and the columns for a file.
 */
const presetRequest = (
  preset: ReportPreset,
  today: string
): {
  request: ReportRequest & Required<Pick<ReportRequest, "filters">>;
  columns: readonly string[] | null;
} => ({
  request: {
    filters: resolvePresetFilters(preset.filters, today),
    ...(preset.grouping === undefined ? {} : { grouping: preset.grouping }),
  },
  columns: preset.columns,
});

/**
 * Checks a saved filter against its report and the permissions of the user who saves it, and
 * returns it as it is kept: every filter is the report's and takes its value (a quick period
 * only on a period, and one with both ends), every column and the grouping are the report's,
 * and nothing guarded is saved by someone who may not use it. A refusal is a `ReportError`
 * naming the field; a required filter may be left for the screen to ask.
 */
const checkPreset = (
  definition: ReportDefinition,
  preset: unknown,
  { granted = [], texts = REPORT_TEXTS }: CheckPresetOptions = {}
): ReportPreset => {
  if (!isGranted(definition.restricted, granted))
    throw reportError(texts, "RESTRICTED");
  if (!isObject(preset)) throw reportError(texts, "INVALID_REQUEST");
  const filters: unknown = preset.filters ?? {};
  if (!isObject(filters)) throw reportError(texts, "INVALID_REQUEST");
  const kept: Record<string, SavedFilterValue> = {};
  for (const [key, value] of Object.entries(filters)) {
    const filter = definition.filters?.find((each) => each.key === key);
    if (filter === undefined)
      throw reportError(texts, "INVALID_REQUEST", {}, key);
    const valid = isQuick(value)
      ? filter.type === "dateRange" &&
        Object.keys(value).length === 1 &&
        RELATIVE.has(value.quick)
      : isFilterValue(filter, value);
    if (!valid)
      throw reportError(texts, "INVALID_FILTER", { label: filter.label }, key);
    if (value === null || value === undefined) continue;
    if (!isGranted(filter.restricted, granted))
      throw reportError(texts, "RESTRICTED", {}, key);
    kept[key] = value as SavedFilterValue;
  }
  const columns: unknown = preset.columns ?? null;
  if (columns !== null) {
    if (
      !Array.isArray(columns) ||
      new Set(columns).size !== columns.length ||
      columns.length === 0
    )
      throw reportError(texts, "INVALID_REQUEST", {}, "columns");
    for (const key of columns as unknown[]) {
      const column = definition.columns.find((each) => each.key === key);
      if (column === undefined)
        throw reportError(texts, "INVALID_REQUEST", {}, "columns");
      if (!isGranted(column.restricted, granted))
        throw reportError(texts, "RESTRICTED", {}, "columns");
    }
  }
  const grouping: unknown = preset.grouping;
  if (grouping !== undefined && grouping !== null) {
    const found = definition.groupings?.find((each) => each.key === grouping);
    if (found === undefined)
      throw reportError(texts, "INVALID_GROUPING", {}, "grouping");
    const allowed = found.columns.every((key) =>
      isGranted(
        definition.columns.find((column) => column.key === key)?.restricted,
        granted
      )
    );
    if (!allowed) throw reportError(texts, "RESTRICTED", {}, "grouping");
  }
  return {
    filters: kept,
    columns: columns as readonly string[] | null,
    ...(grouping === undefined ? {} : { grouping: grouping as string | null }),
  };
};

export type {
  CheckPresetOptions,
  ReportPreset,
  SavedFilterValue,
  SavedFilterValues,
};
export { checkPreset, presetRequest, resolvePresetFilters, toPresetFilters };
