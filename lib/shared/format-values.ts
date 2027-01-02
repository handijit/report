import { createFormat, fillText } from "@handijitcom/app-kit";
import type { Format } from "@handijitcom/app-kit";
import {
  asKurus,
  asPct2,
  asPpm,
  asPrice4,
  asQty4,
  asRate6,
} from "@handijitcom/decimal";

import type {
  FilterValues,
  ReportChoice,
  ReportColumn,
  SourcelessReport,
  ReportValueKind,
} from "../types/definition";
import type {
  ReportTotal,
  ReportTotalPart,
  ReportValue,
} from "../types/request";
import { REPORT_TEXTS } from "./texts";
import type { ReportTexts } from "./texts";

/** Options of the text formatters. */
type FormatValueOptions = {
  /** The program's formatters (`createFormat` of `@handijitcom/app-kit`: locale, company zone). */
  format?: Format;
  /** The program's texts (default `REPORT_TEXTS`). */
  texts?: ReportTexts;
  /** What an empty value shows (default an en dash, never mistaken for zero). */
  empty?: string;
};

const DEFAULT_FORMAT = createFormat();

/** The kinds that are numbers, right-aligned on screen and on paper. */
const NUMERIC_KINDS: ReadonlySet<ReportValueKind> = new Set([
  "integer",
  "money",
  "quantity",
  "price",
  "rate",
  "pct",
  "ppm",
  "scaled",
]);

/** How a column lines up: numbers at the end, everything else at the start. */
const alignOf = (column: ReportColumn): "start" | "end" =>
  NUMERIC_KINDS.has(column.kind) ? "end" : "start";

/** A text value of the row's own field, or of the column's fixed setting. */
const textSetting = (
  setting: string | { readonly field: string } | undefined,
  values: Readonly<Record<string, ReportValue>>
): string | undefined => {
  if (setting === undefined || typeof setting === "string") return setting;
  const value = values[setting.field];
  return typeof value === "string" && value !== "" ? value : undefined;
};

/** A quantity's decimals: fixed, from the row (0–4), or 4 so no digit is hidden. */
const decimalsOf = (
  setting: number | { readonly field: string } | undefined,
  values: Readonly<Record<string, ReportValue>>
): number => {
  const value = typeof setting === "object" ? values[setting.field] : setting;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 4
    ? value
    : 4;
};

/** A `Price4` at so many decimals, a half away from zero; never "-0". */
const roundPrice = (value: number, decimals: number): number => {
  const step = 10 ** (4 - decimals);
  return Math.sign(value) * Math.round(Math.abs(value) / step) * step + 0;
};

/**
 * A cell as text, the way the screen and the printout show it: scaled integers through
 * `@handijitcom/app-kit`'s formatters at their scale (money in its currency, a quantity with its
 * unit's decimals and symbol), days and instants in the company's time zone. An empty value
 * shows the empty mark; a money cell whose currency column is empty shows it too, rather than
 * guess the lira.
 */
const formatCell = (
  column: ReportColumn,
  values: Readonly<Record<string, ReportValue>>,
  {
    format = DEFAULT_FORMAT,
    texts = REPORT_TEXTS,
    empty = "–",
  }: FormatValueOptions = {}
): string => {
  const value = values[column.key];
  if (value === null || value === undefined || value === "") return empty;
  if (typeof value === "string") {
    if (column.kind === "date") return format.formatDay(value);
    if (column.kind === "instant") return format.formatDateTime(value);
    return value;
  }
  switch (column.kind) {
    case "boolean":
      return value === 0 ? texts.values.no : texts.values.yes;
    case "money": {
      const currency = textSetting(column.currency ?? "TRY", values);
      return currency === undefined
        ? empty
        : format.formatMoney(asKurus(value), currency);
    }
    case "quantity":
      return format.formatQuantity(
        asQty4(value),
        decimalsOf(column.decimals, values),
        textSetting(column.unit, values)
      );
    case "price": {
      const currency = textSetting(column.currency, values);
      if (typeof column.decimals !== "number" && column.rounds !== true)
        return format.formatPrice(asPrice4(value), currency);
      const minDecimals = Number(column.decimals ?? 2);
      const figure = format.formatScaled(
        column.rounds === true ? roundPrice(value, minDecimals) : value,
        4,
        { minDecimals }
      );
      // The currency is written where and as the program's own formatter writes it.
      return format
        .formatPrice(asPrice4(value), currency)
        .replace(format.formatPrice(asPrice4(value)), figure);
    }
    case "rate":
      return format.formatRate(asRate6(value));
    case "pct":
      return format.formatPct(asPct2(value));
    case "ppm":
      return format.formatPpm(asPpm(value));
    case "scaled":
      return format.formatScaled(value, column.scale as number);
    case "integer":
      return column.grouping === false
        ? String(value)
        : format.formatScaled(value, 0);
    default:
      return String(value);
  }
};

/** One currency's or unit's total as text. */
const partText = (
  column: ReportColumn,
  total: ReportTotalPart,
  format: Format
): string => {
  switch (column.kind) {
    case "money":
      return format.formatMoney(asKurus(total.value), total.currency);
    case "quantity":
      return format.formatQuantity(
        asQty4(total.value),
        total.decimals ?? 4,
        total.unit
      );
    case "scaled":
      return format.formatScaled(total.value, column.scale as number);
    default:
      return format.formatScaled(total.value, 0);
  }
};

/**
 * A column's total as texts: one in its currency or unit, or one per currency or unit when its
 * rows mix them (never a sum of lira and dollars); "Birimler karışık" when they cannot be told
 * apart. A column without a total has none.
 */
const formatTotalParts = (
  column: ReportColumn,
  total: ReportTotal | undefined,
  { format = DEFAULT_FORMAT, texts = REPORT_TEXTS }: FormatValueOptions = {}
): string[] => {
  if (total === undefined) return [];
  const { value, parts } = total;
  if (value !== null) return [partText(column, { ...total, value }, format)];
  return parts === undefined || parts.length === 0
    ? [texts.values.mixed]
    : parts.map((part) => partText(column, part, format));
};

/** A column's total on one line ("1.200,00 TL · 350,00 USD"); empty without a total. */
const formatTotal = (
  column: ReportColumn,
  total: ReportTotal | undefined,
  options: FormatValueOptions = {}
): string => formatTotalParts(column, total, options).join(" · ");

/** What `describeFilters` describes. */
type FilterState = {
  /** The filters' values. */
  values: FilterValues;
  /** The grouping's key, or null. */
  grouping?: string | null;
  /** The choices of filters whose options the host loads (a warehouse list), by filter key. */
  options?: Readonly<Record<string, readonly ReportChoice[]>>;
};

/**
 * The filters in words, for the printout's subtitle and a file's name: "Dönem: 01.11.2026 –
 * 10.11.2026", "Depo: Merkez", the grouping last. Filters without a value are left out.
 */
const describeFilters = (
  definition: SourcelessReport,
  { values, grouping = null, options = {} }: FilterState,
  { format = DEFAULT_FORMAT, texts = REPORT_TEXTS }: FormatValueOptions = {}
): string[] => {
  const words: string[] = [];
  for (const filter of definition.filters ?? []) {
    const value = values[filter.key];
    if (value === null || value === undefined || value === "") continue;
    let text: string;
    if (typeof value === "object") {
      if (value.from === null && value.to === null) continue;
      text = fillText(texts.filters.period, {
        from:
          value.from === null
            ? texts.values.open
            : format.formatDay(value.from),
        to: value.to === null ? texts.values.open : format.formatDay(value.to),
      });
    } else if (typeof value === "boolean") {
      text = value ? texts.values.yes : texts.values.no;
    } else if (filter.type === "choice") {
      const choices = filter.options ?? options[filter.key] ?? [];
      text =
        choices.find((choice) => choice.value === value)?.label ??
        String(value);
    } else if (filter.type === "date") {
      text = format.formatDay(String(value));
    } else if (typeof value === "number") {
      text = format.formatScaled(value, 0);
    } else {
      text = value;
    }
    words.push(
      fillText(texts.filters.named, { label: filter.label, value: text })
    );
  }
  const found = definition.groupings?.find(
    (candidate) => candidate.key === grouping
  );
  if (found !== undefined)
    words.push(
      fillText(texts.filters.named, {
        label: texts.view.grouping,
        value: found.label,
      })
    );
  return words;
};

export type { FilterState, FormatValueOptions };
export { alignOf, describeFilters, formatCell, formatTotal, formatTotalParts };
