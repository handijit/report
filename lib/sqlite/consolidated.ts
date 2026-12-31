import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import {
  COMPANY_COLUMN,
  COMPANY_FIELD,
  REPORT_TEXTS,
  reportError,
} from "@handijitcom/report";
import type {
  ReportDefinition,
  ReportRequest,
  ReportTexts,
  ReportTotal,
  ReportTotalPart,
  ReportTotals,
} from "@handijitcom/report";

import { readReport } from "./run-report";
import type { ReadOptions, ReportReading } from "./run-report";
import { byKind, kindOf } from "./total-parts";

/** One company file of a consolidated report, opened read-only by the program. */
type CompanySource = {
  /** The company's id (`data`'s company registry). */
  readonly id: string;
  /** The company's name, shown in the "Firma" column. */
  readonly name: string;
  /**
   * The file's connection: `openReadOnlyDatabase` of `@handijitcom/data/node`, or the program's
   * own for the open company.
   */
  readonly db: SqlConnection;
};

/** One company's count and totals in a consolidated report. */
type CompanyTotals = {
  readonly id: string;
  readonly name: string;
  readonly total: number;
  readonly totals: ReportTotals;
};

/** A report read over several company files: all of them, and each company's own figures. */
type ConsolidatedReading = ReportReading & {
  /** Each company's count and totals, in the order given. */
  readonly companies: readonly CompanyTotals[];
};

/** The companies' totals per currency or unit; null when one of them could not be split. */
const combineParts = (
  totals: readonly ReportTotal[],
  texts: ReportTexts
): ReportTotalPart[] | null => {
  const combined = new Map<string, ReportTotalPart>();
  for (const { value, mixed, parts, ...rest } of totals) {
    if (mixed && parts === undefined) return null;
    for (const part of parts ?? [{ value: value as number, ...rest }]) {
      const same = combined.get(kindOf(part));
      const sum = (same?.value ?? 0) + part.value;
      if (!Number.isSafeInteger(sum))
        throw reportError(texts, "TOTAL_OVERFLOW");
      const decimals = Math.max(same?.decimals ?? 0, part.decimals ?? 0);
      combined.set(kindOf(part), {
        ...part,
        value: sum,
        ...(part.decimals === undefined ? {} : { decimals }),
      });
    }
  }
  return [...combined.values()].sort(byKind);
};

/** Totals of several companies: one currency or unit adds up, two never do. */
const combineTotals = (
  readings: readonly CompanyTotals[],
  texts: ReportTexts
): ReportTotals => {
  const [first] = readings;
  if (first === undefined) return {};
  // A company without rows has nothing to add (its total is 0 with no currency of its own).
  const counted = readings.filter((reading) => reading.total > 0);
  if (counted.length === 0) return first.totals;
  const combined: Record<string, ReportTotal> = {};
  for (const key of Object.keys(first.totals)) {
    const parts = counted.map((reading) => reading.totals[key] as ReportTotal);
    const currencies = new Set(parts.map((part) => part.currency));
    const units = new Set(parts.map((part) => part.unit));
    if (
      parts.some((part) => part.mixed) ||
      currencies.size > 1 ||
      units.size > 1
    ) {
      const own = combineParts(parts, texts);
      combined[key] = {
        value: null,
        mixed: true,
        ...(own === null ? {} : { parts: own }),
      };
      continue;
    }
    const value = parts.reduce((sum, part) => sum + (part.value as number), 0);
    if (!Number.isSafeInteger(value))
      throw reportError(texts, "TOTAL_OVERFLOW");
    const decimals = parts
      .map((part) => part.decimals)
      .filter((each): each is number => each !== undefined);
    const [{ currency, unit }] = parts as [ReportTotal];
    combined[key] = {
      value,
      mixed: false,
      ...(currency === undefined ? {} : { currency }),
      ...(unit === undefined ? {} : { unit }),
      ...(decimals.length === 0 ? {} : { decimals: Math.max(...decimals) }),
    };
  }
  return combined;
};

/**
 * A report over several company files (data contract §6.5; bookkeeping
 * `reports.consolidated.run`): the same definition and request read in each file on its own,
 * the rows put together company after company with the company's name (`company_name`) and id
 * (`company_id`), and the totals added up across them only where every company's are in the
 * same currency or unit. Nothing is written, merged or mapped. Show and export the rows through
 * `consolidatedDefinition(definition)`. A company's refusal (a missing permission, a wrong
 * filter) is the whole report's.
 */
const readConsolidatedReport = (
  companies: readonly CompanySource[],
  definition: ReportDefinition,
  request: ReportRequest = {},
  {
    granted = [],
    timeZone = DEFAULT_TIME_ZONE,
    texts = REPORT_TEXTS,
    pageSize = 2000,
  }: ReadOptions = {}
): ConsolidatedReading => {
  const ids = companies.map((company) => company.id);
  if (new Set(ids).size !== ids.length)
    throw new TypeError(
      `report ${JSON.stringify(definition.id)}: a company is given twice`
    );
  const readings = companies.map((company) => ({
    company,
    reading: readReport(company.db, definition, request, {
      granted,
      timeZone,
      texts,
      pageSize,
    }),
  }));
  const totals = readings.map(({ company, reading }) => ({
    id: company.id,
    name: company.name,
    total: reading.total,
    totals: reading.totals,
  }));
  return {
    total: totals.reduce((sum, each) => sum + each.total, 0),
    totals: combineTotals(totals, texts),
    companies: totals,
    // Each company's sentence under its name: it speaks of that company's records alone.
    note:
      readings
        .flatMap(({ company, reading }) =>
          reading.note === null ? [] : [`${company.name}: ${reading.note}`]
        )
        .join(" ") || null,
    pages: function* pages() {
      for (const { company, reading } of readings)
        for (const page of reading.pages())
          yield page.map((row) => ({
            key: `${company.id}:${row.key}`,
            values: {
              ...row.values,
              [COMPANY_COLUMN]: company.name,
              [COMPANY_FIELD]: company.id,
            },
          }));
    },
  };
};

export type { CompanySource, CompanyTotals, ConsolidatedReading };
export { readConsolidatedReport };
