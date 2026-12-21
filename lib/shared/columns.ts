import type {
  FieldRef,
  ReportColumn,
  ReportDefinition,
  ReportGrouping,
  SourcelessReport,
} from "../types/definition";

/** Whether a permission-guarded part is allowed: unguarded, or its permission granted. */
const isGranted = (
  restricted: string | undefined,
  granted: readonly string[]
): boolean => restricted === undefined || granted.includes(restricted);

/** A value of another column of the row: the field's name, or null for a fixed value. */
const fieldOf = (value: unknown): string | null =>
  typeof value === "object" && value !== null
    ? (value as FieldRef).field
    : null;

/**
 * The result columns a column's text needs besides its own value: its currency's, unit's or
 * decimals' column.
 */
const companionFields = (column: ReportColumn): string[] =>
  [
    fieldOf(column.currency),
    fieldOf(column.unit),
    fieldOf(column.decimals),
  ].filter((field): field is string => field !== null);

/**
 * The columns a grouped report keeps, in the definition's order: the grouping's own, the others
 * that combine (an `aggregate`, or a total that sums), and the columns that show what those need
 * (the unit or currency column a group is split by).
 */
const groupedColumns = (
  columns: readonly ReportColumn[],
  grouping: ReportGrouping
): ReportColumn[] => {
  const kept = columns.filter(
    (column) =>
      grouping.columns.includes(column.key) ||
      column.aggregate !== undefined ||
      column.total === "sum"
  );
  const needed = new Set(kept.flatMap(companionFields));
  return columns.filter(
    (column) => kept.includes(column) || needed.has(column.key)
  );
};

/** Options of `visibleColumns`. */
type VisibleColumnsOptions = {
  /** On screen, or in a file and on paper (default the screen). */
  target?: "screen" | "file";
  /** The permissions the user has (default none). */
  granted?: readonly string[];
  /** A grouping's key: only the columns it keeps (default one row per source row). */
  grouping?: string | null;
  /** The columns the user picked, by key; default those not marked `hidden`. */
  selected?: readonly string[] | null;
};

/**
 * The columns a user sees, in the definition's order: the target's, those their permissions
 * allow, those the grouping keeps, and the ones they picked (or, before they pick, the ones not
 * hidden).
 */
const visibleColumns = (
  definition: SourcelessReport,
  {
    target = "screen",
    granted = [],
    grouping = null,
    selected = null,
  }: VisibleColumnsOptions = {}
): ReportColumn[] => {
  const found =
    grouping === null
      ? undefined
      : definition.groupings?.find((candidate) => candidate.key === grouping);
  const allowed = definition.columns.filter((column) =>
    isGranted(column.restricted, granted)
  );
  const kept = found === undefined ? allowed : groupedColumns(allowed, found);
  return kept.filter(
    (column) =>
      (column.only === undefined || column.only === target) &&
      (selected === null
        ? column.hidden !== true
        : selected.includes(column.key))
  );
};

/**
 * Where a definition would read a permission-guarded column for a user who lacks its permission,
 * or null when it never does. A part reads a column as plainly as the column itself: the row key
 * and the `fields` for every user, a column's currency, unit, decimals and sort key with that
 * column, a filter's column whenever the filter has a value. So each must need the column's
 * permission too (or the whole report must); otherwise a hidden cost would come back in a row,
 * order the rows, or filter them.
 */
const restrictionProblem = (definition: ReportDefinition): string | null => {
  const guards = new Map<string, string>();
  for (const column of definition.columns)
    if (column.restricted !== undefined)
      guards.set(column.key, column.restricted);
  if (guards.size === 0) return null;
  const leak = (by: string | undefined, field: string): string | null => {
    const needed = guards.get(field);
    return needed === undefined ||
      needed === by ||
      needed === definition.restricted
      ? null
      : needed;
  };
  const rowKey = leak(undefined, definition.rowKey);
  if (rowKey !== null)
    return `the row key "${definition.rowKey}" is a column that needs "${rowKey}"; every row carries its key`;
  for (const field of definition.fields ?? []) {
    const needed = leak(undefined, field);
    if (needed !== null)
      return `the field "${field}" is a column that needs "${needed}"; fields reach every user, so leave it out of fields`;
  }
  for (const column of definition.columns) {
    const parts: [string, string | null][] = [
      ["currency", fieldOf(column.currency)],
      ["unit", fieldOf(column.unit)],
      ["decimals", fieldOf(column.decimals)],
      ["sort key", typeof column.sort === "string" ? column.sort : null],
    ];
    for (const [part, field] of parts) {
      if (field === null) continue;
      const needed = leak(column.restricted, field);
      if (needed !== null)
        return `column "${column.key}"'s ${part} reads "${field}", a column that needs "${needed}"; give column "${column.key}" restricted: "${needed}"`;
    }
  }
  for (const filter of definition.filters ?? []) {
    if (filter.column === undefined) continue;
    const needed = leak(filter.restricted, filter.column);
    if (needed !== null)
      return `filter "${filter.key}" compares "${filter.column}", a column that needs "${needed}"; give filter "${filter.key}" restricted: "${needed}"`;
  }
  return null;
};

export type { VisibleColumnsOptions };
export {
  companionFields,
  fieldOf,
  groupedColumns,
  isGranted,
  restrictionProblem,
  visibleColumns,
};
