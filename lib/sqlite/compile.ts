import { searchWords } from "@handijitcom/data";
import { companionFields, fieldOf, GROUP_KEY } from "@handijitcom/report";
import type {
  PlannedValue,
  ReportColumn,
  ReportCursor,
  ReportParam,
  ReportPlan,
} from "@handijitcom/report";
import { addDays, zonedTimeToInstant } from "@handijitcom/date";

/** A statement and its parameters. */
type Statement = {
  readonly sql: string;
  readonly params: readonly ReportParam[];
};

/** Most words of a search: the rest of what the user typed is left out, as data's FTS does. */
const MAX_SEARCH_WORDS = 8;

/** A name the definition declared (`defineReport` allows only plain lower-case names). */
const quote = (name: string): string => `"${name}"`;

/** The source's SQL and parameters, checked, without a trailing semicolon. */
const sourceOf = (plan: ReportPlan): Statement => {
  const { definition } = plan;
  const given =
    typeof definition.source === "string"
      ? { sql: definition.source }
      : definition.source(plan.sourceValues);
  const sql: unknown = given.sql;
  const params: unknown = given.params ?? [];
  if (typeof sql !== "string" || sql.trim() === "")
    throw new TypeError(
      `report ${JSON.stringify(definition.id)}: the source gave no SQL`
    );
  if (
    !Array.isArray(params) ||
    !params.every(
      (param) =>
        param === null || typeof param === "string" || Number.isFinite(param)
    )
  )
    throw new TypeError(
      `report ${JSON.stringify(definition.id)}: the source's parameters are text, numbers or null`
    );
  return {
    sql: sql.trim().replace(/;\s*$/, ""),
    params: params as ReportParam[],
  };
};

/** The ISO instant at midnight of `day` in `timeZone`. */
const midnight = (day: string, timeZone: string): string =>
  new Date(zonedTimeToInstant(day, "00:00", { timeZone })).toISOString();

/** The WHERE terms of the filters that compare a column, over the alias `r`. */
const filterTerms = (
  plan: ReportPlan,
  timeZone: string
): { terms: string[]; params: ReportParam[] } => {
  const terms: string[] = [];
  const params: ReportParam[] = [];
  for (const filter of plan.definition.filters ?? []) {
    const value = plan.values[filter.key] as PlannedValue | undefined;
    if (value === undefined || filter.column === undefined) continue;
    const column = `r.${quote(filter.column)}`;
    switch (filter.type) {
      case "search":
        for (const word of searchWords(value as string, MAX_SEARCH_WORDS)) {
          // Each word starts a word of the folded text; the words hold only a-z and 0-9.
          terms.push(`(' ' || ${column}) LIKE ?`);
          params.push(`% ${word}%`);
        }
        break;
      case "text": {
        const text =
          filter.normalize === undefined
            ? (value as string)
            : filter.normalize(value as string);
        if (filter.match === "prefix") {
          // substr counts characters as SQLite does; LIKE would read % and _ as wildcards.
          terms.push(`substr(${column}, 1, ?) = ?`);
          params.push([...text].length, text);
        } else {
          terms.push(`${column} = ?`);
          params.push(text);
        }
        break;
      }
      case "dateRange": {
        const { from, to } = value as {
          from: string | null;
          to: string | null;
        };
        const isInstant = filter.on === "instant";
        if (from !== null) {
          terms.push(`${column} >= ?`);
          params.push(isInstant ? midnight(from, timeZone) : from);
        }
        if (to !== null) {
          terms.push(isInstant ? `${column} < ?` : `${column} <= ?`);
          params.push(isInstant ? midnight(addDays(to, 1), timeZone) : to);
        }
        break;
      }
      case "date":
      case "number":
        terms.push(`${column} ${filter.op ?? "="} ?`);
        params.push(value as string | number);
        break;
      case "boolean":
        terms.push(`${column} = ?`);
        params.push(value === true ? 1 : 0);
        break;
      default:
        terms.push(`${column} = ?`);
        params.push(value as string | number);
        break;
    }
  }
  return { terms, params };
};

/** A WHERE clause of the terms, or nothing. */
const whereOf = (terms: readonly string[]): string =>
  terms.length === 0 ? "" : ` WHERE ${terms.join(" AND ")}`;

/**
 * The page's order and where it starts after `cursor`: empty sort values last, ties broken by
 * the row key, always ascending, so the order is total and a page never repeats or skips a row.
 * The sort value stands bare in the ORDER BY: SQLite reads an index in order for a column, never
 * for an expression such as `x IS NULL`. A descending order has the empty ones last by itself.
 */
const orderAndKeyset = (
  plan: ReportPlan,
  alias: string,
  keyField: string
): { order: string; terms: string[]; params: ReportParam[] } => {
  const sort = `${alias}.${quote(plan.sort.field)}`;
  const key = `${alias}.${quote(keyField)}`;
  const direction = plan.sort.direction === "asc" ? "ASC NULLS LAST" : "DESC";
  const after = plan.sort.direction === "asc" ? ">" : "<";
  const order = ` ORDER BY ${sort} ${direction}, ${key} ASC`;
  const cursor: ReportCursor | null = plan.cursor;
  if (cursor === null) return { order, terms: [], params: [] };
  if (cursor.value === null)
    return {
      order,
      terms: [`(${sort} IS NULL AND ${key} > ?)`],
      params: [cursor.key],
    };
  return {
    order,
    terms: [
      `((${sort} IS NOT NULL AND (${sort} ${after} ? OR (${sort} = ? AND ${key} > ?))) OR ${sort} IS NULL)`,
    ],
    params: [cursor.value, cursor.value, cursor.key],
  };
};

/** The result columns an ungrouped row carries: the columns, what their text needs, the fields. */
const outputFields = (plan: ReportPlan): string[] => {
  const fields = new Set<string>();
  for (const column of plan.columns) {
    fields.add(column.key);
    for (const field of companionFields(column)) fields.add(field);
  }
  for (const field of plan.definition.fields ?? []) fields.add(field);
  return [...fields];
};

/** One page of the report, one row more than the page so the runner knows whether more follow. */
const pageStatement = (plan: ReportPlan, timeZone: string): Statement => {
  const source = sourceOf(plan);
  const filters = filterTerms(plan, timeZone);
  const from = `FROM (${source.sql}) AS r`;
  if (plan.grouping === null) {
    const keyField = plan.definition.rowKey;
    const names = new Set([...outputFields(plan), keyField, plan.sort.field]);
    const select = [...names].map((name) => `r.${quote(name)}`).join(", ");
    const keyset = orderAndKeyset(plan, "r", keyField);
    return {
      sql: `SELECT ${select} ${from}${whereOf([...filters.terms, ...keyset.terms])}${keyset.order} LIMIT ?`,
      params: [
        ...source.params,
        ...filters.params,
        ...keyset.params,
        plan.limit + 1,
      ],
    };
  }
  const inner = groupedSelect(plan, `${from}${whereOf(filters.terms)}`);
  const keyset = orderAndKeyset(plan, "g", GROUP_KEY);
  return {
    sql: `SELECT g.* FROM (${inner}) AS g${whereOf(keyset.terms)}${keyset.order} LIMIT ?`,
    params: [
      ...source.params,
      ...filters.params,
      ...keyset.params,
      plan.limit + 1,
    ],
  };
};

/**
 * The grouped rows: the grouping's columns, the currencies and units of what is added up (so
 * lira and dollars, kilograms and pieces form groups of their own), the sort key, each other
 * column by its aggregate, the most decimals any row shows, the group's key and what else is
 * asked of each group.
 */
const groupedSelect = (
  plan: ReportPlan,
  fromWhere: string,
  more: readonly string[] = []
): string => {
  const grouping = plan.grouping as NonNullable<ReportPlan["grouping"]>;
  const groupFields = new Set<string>();
  const combined = new Map<string, string>();
  const keep = (column: ReportColumn, isGroup: boolean): void => {
    // A column sorted by a key of its own carries that key the way it carries itself.
    const fields =
      column.key === plan.sort.key && plan.sort.field !== column.key
        ? [column.key, plan.sort.field]
        : [column.key];
    const aggregate = (column.aggregate ?? "sum").toUpperCase();
    for (const field of fields)
      if (isGroup) groupFields.add(field);
      else combined.set(field, `${aggregate}(r.${quote(field)})`);
    for (const field of [fieldOf(column.currency), fieldOf(column.unit)])
      if (field !== null) groupFields.add(field);
    const decimals = fieldOf(column.decimals);
    if (decimals !== null) combined.set(decimals, `MAX(r.${quote(decimals)})`);
  };
  // A unit, currency or decimals column comes with the column it serves, as a group field or
  // the most decimals; it is never added up itself.
  const served = new Set(plan.columns.flatMap(companionFields));
  for (const column of plan.columns) {
    const isGroup = grouping.columns.includes(column.key);
    if (isGroup || !served.has(column.key)) keep(column, isGroup);
  }
  for (const field of groupFields) combined.delete(field);
  const groups = [...groupFields].map((field) => `r.${quote(field)}`);
  const select = [
    ...groups,
    ...[...combined].map(
      ([field, expression]) => `${expression} AS ${quote(field)}`
    ),
    `json_array(${groups.join(", ")}) AS ${quote(GROUP_KEY)}`,
    ...more,
  ];
  return `SELECT ${select.join(", ")} ${fromWhere} GROUP BY ${groups.join(", ")}`;
};

/** A total's companion counts: how many currencies or units, which one, the most decimals. */
const totalParts = (column: ReportColumn): string[] => {
  const parts = [`SUM(r.${quote(column.key)}) AS ${quote(column.key)}`];
  const kind = fieldOf(column.currency) ?? fieldOf(column.unit);
  if (kind !== null)
    parts.push(
      `COUNT(DISTINCT COALESCE(r.${quote(kind)}, '')) AS ${quote(`${column.key}__n`)}`,
      `MIN(COALESCE(r.${quote(kind)}, '')) AS ${quote(`${column.key}__v`)}`
    );
  const decimals = fieldOf(column.decimals);
  if (decimals !== null)
    parts.push(`MAX(r.${quote(decimals)}) AS ${quote(`${column.key}__d`)}`);
  return parts;
};

/** The columns totalled per value of one companion field (a currency or a unit column). */
type SplitTotals = {
  /** The currency or unit field the totals are split by. */
  readonly kind: string;
  /** The totalled columns that carry it. */
  readonly columns: readonly ReportColumn[];
};

/** The totals of some columns per currency or unit: a row per kind (`__kind`, "" for none). */
const splitTotalsStatement = (
  plan: ReportPlan,
  timeZone: string,
  { kind, columns }: SplitTotals
): Statement => {
  const source = sourceOf(plan);
  const filters = filterTerms(plan, timeZone);
  const field = `COALESCE(r.${quote(kind)}, '')`;
  const parts = columns.flatMap((column) => {
    const decimals = fieldOf(column.decimals);
    return [
      `SUM(r.${quote(column.key)}) AS ${quote(column.key)}`,
      ...(decimals === null
        ? []
        : [`MAX(r.${quote(decimals)}) AS ${quote(`${column.key}__d`)}`]),
    ];
  });
  return {
    sql: `SELECT ${[`${field} AS ${quote("__kind")}`, ...parts].join(", ")} FROM (${source.sql}) AS r${whereOf(filters.terms)} GROUP BY ${field}`,
    params: [...source.params, ...filters.params],
  };
};

/**
 * Whether the groups say the report's totals: every column a group combines is added up, so the sum
 * of the groups' sums is the sum of the rows. A grouped column that is totalled itself, a `min` or a
 * `max`, decimals read from the rows and a column shown for another keep the totals' own reading.
 */
const isGroupTotalled = ({ columns, grouping }: ReportPlan): boolean => {
  if (grouping === null) return false;
  const served = new Set(columns.flatMap(companionFields));
  return columns.every(({ aggregate = "sum", decimals, key, total }) =>
    grouping.columns.includes(key)
      ? total === undefined
      : aggregate === "sum" && typeof decimals !== "object" && !served.has(key)
  );
};

/** The lowest and highest currency or unit of the rows, as `totalParts` compares them. */
const LOWEST = "__lo";
const HIGHEST = "__hi";

/** The currency and unit fields the totalled columns are said in. */
const kindFields = (plan: ReportPlan): string[] => [
  ...new Set(
    plan.columns.flatMap((column) => {
      const kind =
        column.total === "sum"
          ? (fieldOf(column.currency) ?? fieldOf(column.unit))
          : null;
      return kind === null ? [] : [kind];
    })
  ),
];

/**
 * The first page of a grouped report with what `totalsStatements` would answer beside each row: the
 * rows are read and grouped once, not once for the page, once for the totals and once to count the
 * groups. For a plan `isGroupTotalled` allows.
 */
const totalledPageStatement = (
  plan: ReportPlan,
  timeZone: string
): Statement => {
  const source = sourceOf(plan);
  const filters = filterTerms(plan, timeZone);
  const kinds = kindFields(plan);
  const groups = groupedSelect(
    plan,
    `FROM (${source.sql}) AS r${whereOf(filters.terms)}`,
    kinds.flatMap((kind) => {
      const field = `COALESCE(r.${quote(kind)}, '')`;
      return [
        `MIN(${field}) AS ${quote(`${kind}${LOWEST}`)}`,
        `MAX(${field}) AS ${quote(`${kind}${HIGHEST}`)}`,
      ];
    })
  );
  const over = (call: string, name: string): string =>
    `${call} OVER () AS ${quote(name)}`;
  const totals = [
    over("COUNT(*)", TOTAL.count),
    ...plan.columns
      .filter((column) => column.total === "sum")
      .map(({ key }) => over(`SUM(g.${quote(key)})`, TOTAL.sum(key))),
    ...kinds.flatMap((kind) => [
      over(`MIN(g.${quote(`${kind}${LOWEST}`)})`, TOTAL.lowest(kind)),
      over(`MAX(g.${quote(`${kind}${HIGHEST}`)})`, TOTAL.highest(kind)),
    ]),
  ];
  const { order } = orderAndKeyset(plan, "g", GROUP_KEY);
  return {
    sql: `SELECT g.*, ${totals.join(", ")} FROM (${groups}) AS g${order} LIMIT ?`,
    params: [...source.params, ...filters.params, plan.limit + 1],
  };
};

/** The names `totalledPageStatement` gives the totals beside a row's own values. */
const TOTAL = {
  count: "__groups",
  sum: (key: string) => `${key}__t`,
  lowest: (kind: string) => `${kind}__tlo`,
  highest: (kind: string) => `${kind}__thi`,
} as const;

/** The count of matching rows (or groups) and the totals over every matching row. */
const totalsStatements = (
  plan: ReportPlan,
  timeZone: string
): { totals: Statement; groups: Statement | null } => {
  const source = sourceOf(plan);
  const filters = filterTerms(plan, timeZone);
  const fromWhere = `FROM (${source.sql}) AS r${whereOf(filters.terms)}`;
  const params = [...source.params, ...filters.params];
  const parts = [
    `COUNT(*) AS ${quote("__count")}`,
    ...plan.columns
      .filter((column) => column.total === "sum")
      .flatMap(totalParts),
  ];
  return {
    totals: { sql: `SELECT ${parts.join(", ")} ${fromWhere}`, params },
    groups:
      plan.grouping === null
        ? null
        : {
            sql: `SELECT COUNT(*) AS ${quote("__count")} FROM (${groupedSelect(plan, fromWhere)}) AS g`,
            params,
          },
  };
};

export type { SplitTotals, Statement };
export {
  isGroupTotalled,
  pageStatement,
  splitTotalsStatement,
  TOTAL,
  totalledPageStatement,
  totalsStatements,
};
