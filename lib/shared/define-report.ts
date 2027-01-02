import type {
  FieldRef,
  QuickRange,
  ReportColumn,
  ReportDefinition,
  ReportFilter,
  ReportValueKind,
} from "../types/definition";
import { restrictionProblem } from "./columns";

/** A name the runner writes into SQL itself; `__` is the runner's own prefix. */
const NAME = /^[a-z][a-z0-9_]{0,62}$/;

/** A currency code as `@handijitcom/tr-codes` writes it (ISO 4217, `HAS-G`). */
const CURRENCY = /^[A-Z][A-Z0-9-]{2,7}$/;

const KINDS: ReadonlySet<ReportValueKind> = new Set([
  "text",
  "code",
  "boolean",
  "integer",
  "money",
  "quantity",
  "price",
  "rate",
  "pct",
  "ppm",
  "scaled",
  "date",
  "instant",
]);

/** The kinds a total or a `sum` adds up: amounts and counts, never prices, rates or ratios. */
const SUMMABLE: ReadonlySet<ReportValueKind> = new Set([
  "integer",
  "money",
  "quantity",
  "scaled",
]);

/** The kinds `min` and `max` combine: anything ordered. */
const ORDERED: ReadonlySet<ReportValueKind> = new Set([
  "integer",
  "money",
  "quantity",
  "price",
  "rate",
  "pct",
  "ppm",
  "scaled",
  "date",
  "instant",
  "code",
]);

const QUICK_RANGES: ReadonlySet<QuickRange> = new Set([
  "today",
  "last7",
  "last30",
  "last90",
  "last365",
  "month",
  "lastMonth",
  "year",
  "lastYear",
  "all",
  "custom",
]);

const FILTER_TYPES = new Set([
  "search",
  "text",
  "choice",
  "dateRange",
  "date",
  "number",
  "boolean",
]);

const OPERATORS = new Set(["=", "<=", ">="]);

const fail = (id: string, problem: string): never => {
  throw new TypeError(`defineReport(${JSON.stringify(id)}): ${problem}`);
};

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

const isFieldRef = (value: unknown): value is FieldRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { field?: unknown }).field === "string" &&
  NAME.test((value as FieldRef).field);

const checkName = (id: string, what: string, value: unknown): void => {
  if (typeof value !== "string" || !NAME.test(value))
    fail(
      id,
      `${what} must be a lower-case name of letters, digits and "_", received ${JSON.stringify(value)}`
    );
};

const checkColumn = (id: string, column: ReportColumn): void => {
  checkName(id, "a column key", column.key);
  const at = `column "${column.key}"`;
  if (!isText(column.label)) fail(id, `${at} needs a label`);
  if (!KINDS.has(column.kind))
    fail(id, `${at} has an unknown kind ${JSON.stringify(column.kind)}`);
  const { currency, decimals, unit, scale } = column;
  if (currency !== undefined) {
    if (column.kind !== "money" && column.kind !== "price")
      fail(id, `${at}: only a money or price column has a currency`);
    if (
      !(typeof currency === "string" && CURRENCY.test(currency)) &&
      !isFieldRef(currency)
    )
      fail(id, `${at}: the currency is a code ("TRY") or { field }`);
  }
  if (decimals !== undefined) {
    if (column.kind === "price") {
      if (decimals !== 2 && decimals !== 3 && decimals !== 4)
        fail(id, `${at}: a price's decimals are 2 to 4`);
    } else if (column.kind !== "quantity")
      fail(id, `${at}: only a quantity or price column has decimals`);
    if (
      !(
        Number.isInteger(decimals) &&
        Number(decimals) >= 0 &&
        Number(decimals) <= 4
      ) &&
      !isFieldRef(decimals)
    )
      fail(id, `${at}: decimals are 0 to 4 or { field }`);
  }
  if (column.rounds !== undefined && column.kind !== "price")
    fail(id, `${at}: only a price column rounds`);
  if (unit !== undefined) {
    if (column.kind !== "quantity")
      fail(id, `${at}: only a quantity column has a unit`);
    if (typeof unit !== "string" && !isFieldRef(unit))
      fail(id, `${at}: the unit is a symbol or { field }`);
  }
  if (column.kind === "scaled") {
    if (!(Number.isInteger(scale) && Number(scale) >= 0 && Number(scale) <= 20))
      fail(id, `${at}: a scaled column needs a scale of 0 to 20`);
  } else if (scale !== undefined) {
    fail(id, `${at}: only a scaled column has a scale`);
  }
  if (column.grouping !== undefined) {
    if (column.kind !== "integer")
      fail(id, `${at}: only an integer column has a grouping`);
    if (typeof column.grouping !== "boolean")
      fail(id, `${at}: the grouping is true or false`);
  }
  if (column.total !== undefined) {
    if (column.total !== "sum") fail(id, `${at}: the only total is "sum"`);
    if (!SUMMABLE.has(column.kind))
      fail(id, `${at}: a ${column.kind} column is not added up`);
  }
  if (column.aggregate !== undefined) {
    if (column.aggregate === "sum") {
      if (!SUMMABLE.has(column.kind))
        fail(id, `${at}: a ${column.kind} column is not added up`);
    } else if (column.aggregate === "min" || column.aggregate === "max") {
      if (!ORDERED.has(column.kind))
        fail(id, `${at}: a ${column.kind} column has no order to combine by`);
    } else {
      fail(id, `${at}: the aggregate is "sum", "min" or "max"`);
    }
  }
  if (column.sort !== undefined) {
    if (column.sort === true) {
      if (column.kind === "text")
        fail(
          id,
          `${at}: a text column sorts by a sort key column (data contract §8.3), not by itself`
        );
    } else {
      checkName(id, `${at}'s sort key`, column.sort);
    }
  }
  if (column.restricted !== undefined && !isText(column.restricted))
    fail(id, `${at}: restricted names a permission`);
  if (
    column.only !== undefined &&
    column.only !== "screen" &&
    column.only !== "file"
  )
    fail(id, `${at}: only is "screen" or "file"`);
  if (
    column.width !== undefined &&
    !(
      Number.isInteger(column.width) &&
      column.width >= 1 &&
      column.width <= 255
    )
  )
    fail(id, `${at}: the width is 1 to 255 characters`);
};

const checkFilter = (id: string, filter: ReportFilter): void => {
  checkName(id, "a filter key", filter.key);
  const at = `filter "${filter.key}"`;
  if (!isText(filter.label)) fail(id, `${at} needs a label`);
  if (!FILTER_TYPES.has(filter.type))
    fail(id, `${at} has an unknown type ${JSON.stringify(filter.type)}`);
  if (filter.column !== undefined)
    checkName(id, `${at}'s column`, filter.column);
  if (filter.restricted !== undefined && !isText(filter.restricted))
    fail(id, `${at}: restricted names a permission`);
  switch (filter.type) {
    case "text":
      if (
        filter.match !== undefined &&
        filter.match !== "exact" &&
        filter.match !== "prefix"
      )
        fail(id, `${at}: match is "exact" or "prefix"`);
      if (
        filter.normalize !== undefined &&
        typeof filter.normalize !== "function"
      )
        fail(id, `${at}: normalize is a function`);
      break;
    case "choice": {
      const values = (filter.options ?? []).map((option) => option.value);
      for (const option of filter.options ?? [])
        if (
          !(
            typeof option.value === "string" ||
            Number.isSafeInteger(option.value)
          ) ||
          !isText(option.label)
        )
          fail(id, `${at}: an option is { value: text or integer, label }`);
      if (new Set(values).size !== values.length)
        fail(id, `${at}: two options share a value`);
      if (
        filter.default !== undefined &&
        filter.options !== undefined &&
        !values.includes(filter.default)
      )
        fail(id, `${at}: the default is not one of the options`);
      break;
    }
    case "dateRange": {
      if (
        filter.on !== undefined &&
        filter.on !== "date" &&
        filter.on !== "instant"
      )
        fail(id, `${at}: on is "date" or "instant"`);
      const ranges = filter.quickRanges ?? [];
      for (const range of ranges)
        if (!QUICK_RANGES.has(range))
          fail(id, `${at}: unknown quick range ${JSON.stringify(range)}`);
      if (new Set(ranges).size !== ranges.length)
        fail(id, `${at}: a quick range is listed twice`);
      if (filter.default !== undefined) {
        if (!QUICK_RANGES.has(filter.default) || filter.default === "custom")
          fail(id, `${at}: the default is a quick range other than "custom"`);
        if (
          filter.quickRanges !== undefined &&
          !ranges.includes(filter.default)
        )
          fail(id, `${at}: the default is not one of the quick ranges`);
      }
      break;
    }
    case "date":
      if (filter.op !== undefined && !OPERATORS.has(filter.op))
        fail(id, `${at}: op is "=", "<=" or ">="`);
      if (filter.default !== undefined && filter.default !== "today")
        fail(id, `${at}: the only default is "today"`);
      break;
    case "number": {
      if (filter.op !== undefined && !OPERATORS.has(filter.op))
        fail(id, `${at}: op is "=", "<=" or ">="`);
      const { min, max } = filter;
      for (const bound of [min, max, filter.default])
        if (bound !== undefined && !Number.isSafeInteger(bound))
          fail(id, `${at}: min, max and the default are whole numbers`);
      if (min !== undefined && max !== undefined && min > max)
        fail(id, `${at}: min is above max`);
      if (
        filter.default !== undefined &&
        ((min !== undefined && filter.default < min) ||
          (max !== undefined && filter.default > max))
      )
        fail(id, `${at}: the default is outside min and max`);
      break;
    }
    case "boolean":
      if (filter.default !== undefined && typeof filter.default !== "boolean")
        fail(id, `${at}: the default is true or false`);
      break;
    default:
      // A search has nothing more to check.
      break;
  }
};

/**
 * Checks a report definition once, where it is declared, and returns it unchanged: every name
 * the runner writes into SQL is a plain name, every scale and currency the contract's, every
 * reference resolves, and nothing reads a permission-guarded column for a user without the
 * permission (a field, a currency, unit, decimals or sort key, a filter). A mistake is a
 * `TypeError` naming the report and the part, so it shows at start-up instead of in front of a
 * user.
 */
const defineReport = <Definition extends ReportDefinition>(
  definition: Definition
): Definition => {
  if (typeof definition !== "object" || definition === null)
    throw new TypeError("defineReport: expected a report definition object");
  const id = definition.id;
  if (!isText(id)) throw new TypeError("defineReport: a report needs an id");
  if (!isText(definition.title)) fail(id, "a report needs a title");
  if (!isText(definition.source) && typeof definition.source !== "function")
    fail(id, "the source is a SELECT statement or a function that returns one");
  if (definition.note !== undefined && typeof definition.note !== "function")
    fail(id, "the note is a function that returns a sentence or null");
  checkName(id, "the row key", definition.rowKey);
  if (!Array.isArray(definition.columns) || definition.columns.length === 0)
    fail(id, "a report needs at least one column");
  const keys = new Set<string>();
  for (const column of definition.columns) {
    checkColumn(id, column);
    if (keys.has(column.key)) fail(id, `two columns are named "${column.key}"`);
    keys.add(column.key);
  }
  for (const field of definition.fields ?? []) checkName(id, "a field", field);
  if (definition.restricted !== undefined && !isText(definition.restricted))
    fail(id, "restricted names a permission");

  const filterKeys = new Set<string>();
  for (const filter of definition.filters ?? []) {
    checkFilter(id, filter);
    if (filterKeys.has(filter.key))
      fail(id, `two filters are named "${filter.key}"`);
    filterKeys.add(filter.key);
  }

  const groupingKeys = new Set<string>();
  for (const grouping of definition.groupings ?? []) {
    checkName(id, "a grouping key", grouping.key);
    if (groupingKeys.has(grouping.key))
      fail(id, `two groupings are named "${grouping.key}"`);
    groupingKeys.add(grouping.key);
    if (!isText(grouping.label))
      fail(id, `grouping "${grouping.key}" needs a label`);
    if (!Array.isArray(grouping.columns) || grouping.columns.length === 0)
      fail(id, `grouping "${grouping.key}" needs at least one column`);
    for (const key of grouping.columns)
      if (!keys.has(key))
        fail(id, `grouping "${grouping.key}" names no column "${String(key)}"`);
    if (new Set(grouping.columns).size !== grouping.columns.length)
      fail(id, `grouping "${grouping.key}" names a column twice`);
  }
  if (
    definition.defaultGrouping !== undefined &&
    !groupingKeys.has(definition.defaultGrouping)
  )
    fail(
      id,
      `the default grouping "${definition.defaultGrouping}" does not exist`
    );

  if (definition.sort !== undefined) {
    const column = definition.columns.find(
      (candidate) => candidate.key === definition.sort?.key
    );
    if (column?.sort === undefined)
      fail(
        id,
        `the default sort names no sortable column "${definition.sort.key}"`
      );
    if (
      definition.sort.direction !== "asc" &&
      definition.sort.direction !== "desc"
    )
      fail(id, 'the default sort\'s direction is "asc" or "desc"');
  }
  const leak = restrictionProblem(definition);
  if (leak !== null) fail(id, leak);
  return definition;
};

export { checkColumn, checkName, defineReport, isText };
