import { describe, expect, test } from "vitest";

import {
  companionFields,
  createReportRegistry,
  DEFAULT_QUICK_RANGES,
  defineReport,
  fieldOf,
  isGranted,
  quickRangeDates,
  quickRangesOf,
  REPORT_ERROR_REVIVERS,
  REPORT_TEXTS,
  reportError,
  visibleColumns,
} from "../../lib/index";
import type { ReportColumn, ReportDefinition } from "../../lib/index";
import { DEMO } from "../support/demo";

/** The smallest report: one code column. */
const BASE: ReportDefinition = {
  id: "base",
  title: "Temel",
  source: "SELECT id, code FROM t",
  rowKey: "id",
  columns: [{ key: "code", label: "Kod", kind: "code" }],
};

const withColumn = (column: Record<string, unknown>): ReportDefinition =>
  ({
    ...BASE,
    columns: [{ key: "c", label: "C", ...column }],
  }) as unknown as ReportDefinition;

const withFilter = (filter: Record<string, unknown>): ReportDefinition =>
  ({
    ...BASE,
    filters: [{ key: "f", label: "F", ...filter }],
  }) as unknown as ReportDefinition;

describe("defineReport", () => {
  test.each([2, 3, 4])("a price column takes %d decimals", (decimals) => {
    const definition = withColumn({ kind: "price", decimals });
    expect(defineReport(definition as never)).toBeDefined();
  });

  test("returns a definition unchanged", () => {
    expect(defineReport(DEMO)).toBe(DEMO);
    const full = defineReport({
      ...BASE,
      source: () => ({ sql: "SELECT 1" }),
      restricted: "cost",
      columns: [
        { key: "code", label: "Kod", kind: "code", sort: true },
        { key: "on", label: "Açık", kind: "boolean", only: "screen" },
        { key: "n", label: "Adet", kind: "integer", aggregate: "max" },
        {
          key: "price",
          label: "Fiyat",
          kind: "price",
          currency: "USD",
          aggregate: "min",
        },
        {
          key: "qty",
          label: "Miktar",
          kind: "quantity",
          decimals: 2,
          unit: "kg",
          aggregate: "sum",
          only: "file",
          width: 12,
        },
        { key: "s", label: "S", kind: "scaled", scale: 3, total: "sum" },
        {
          key: "secret",
          label: "Gizli",
          kind: "money",
          restricted: "cost",
        },
      ],
      fields: ["secret"],
      filters: [
        {
          key: "t",
          label: "T",
          type: "text",
          match: "exact",
          normalize: (s) => s,
        },
        { key: "c", label: "C", type: "choice", default: "x" },
        {
          key: "r",
          label: "R",
          type: "dateRange",
          on: "instant",
          quickRanges: ["today", "month"],
          default: "month",
        },
        { key: "d", label: "D", type: "date", op: "<=", default: "today" },
        {
          key: "n",
          label: "N",
          type: "number",
          op: ">=",
          min: 0,
          max: 9,
          default: 3,
        },
        { key: "b", label: "B", type: "boolean", default: false },
        {
          key: "g",
          label: "G",
          type: "number",
          column: "secret",
          restricted: "cost",
        },
      ],
      groupings: [{ key: "by_code", label: "Koda göre", columns: ["code"] }],
      defaultGrouping: "by_code",
      sort: { key: "code", direction: "desc" },
    });
    expect(full.id).toBe("base");
  });

  test("names the report and the part of every mistake", () => {
    const wrong: [ReportDefinition, string][] = [
      [{ ...BASE, title: " " }, "a report needs a title"],
      [{ ...BASE, source: "" }, "the source is a SELECT statement"],
      [{ ...BASE, rowKey: "Id" }, "the row key must be a lower-case name"],
      [{ ...BASE, columns: [] }, "a report needs at least one column"],
      [
        { ...BASE, columns: [...BASE.columns, ...BASE.columns] },
        'two columns are named "code"',
      ],
      [{ ...BASE, fields: ["Bad"] }, "a field must be"],
      [{ ...BASE, restricted: "" }, "restricted names a permission"],
      [withColumn({ kind: "text", label: "" }), 'column "c" needs a label'],
      [withColumn({ kind: "blob" }), 'unknown kind "blob"'],
      [
        withColumn({ kind: "text", currency: "TRY" }),
        "only a money or price column has a currency",
      ],
      [
        withColumn({ kind: "money", currency: "try" }),
        'the currency is a code ("TRY")',
      ],
      [
        withColumn({ kind: "money", currency: { field: "X" } }),
        'the currency is a code ("TRY")',
      ],
      [
        withColumn({ kind: "text", decimals: 2 }),
        "only a quantity or price column has decimals",
      ],
      [
        withColumn({ kind: "price", decimals: 1 }),
        "a price's decimals are 2 to 4",
      ],
      [withColumn({ kind: "quantity", decimals: 5 }), "decimals are 0 to 4"],
      [
        withColumn({ kind: "text", unit: "kg" }),
        "only a quantity column has a unit",
      ],
      [
        withColumn({ kind: "quantity", unit: 3 }),
        "the unit is a symbol or { field }",
      ],
      [
        withColumn({ kind: "scaled" }),
        "a scaled column needs a scale of 0 to 20",
      ],
      [
        withColumn({ kind: "scaled", scale: 21 }),
        "a scaled column needs a scale",
      ],
      [
        withColumn({ kind: "integer", scale: 2 }),
        "only a scaled column has a scale",
      ],
      [
        withColumn({ kind: "money", rounds: true }),
        "only a price column rounds",
      ],
      [
        withColumn({ kind: "code", grouping: false }),
        "only an integer column has a grouping",
      ],
      [
        withColumn({ kind: "integer", grouping: "no" }),
        "the grouping is true or false",
      ],
      [
        withColumn({ kind: "integer", total: "avg" }),
        'the only total is "sum"',
      ],
      [
        withColumn({ kind: "price", total: "sum" }),
        "a price column is not added up",
      ],
      [
        withColumn({ kind: "rate", aggregate: "sum" }),
        "a rate column is not added up",
      ],
      [
        withColumn({ kind: "text", aggregate: "max" }),
        "a text column has no order to combine by",
      ],
      [
        withColumn({ kind: "integer", aggregate: "avg" }),
        'the aggregate is "sum", "min" or "max"',
      ],
      [
        withColumn({ kind: "text", sort: true }),
        "a text column sorts by a sort key column",
      ],
      [withColumn({ kind: "text", sort: "Key" }), "sort key must be"],
      [
        withColumn({ kind: "text", restricted: " " }),
        "restricted names a permission",
      ],
      [
        withColumn({ kind: "text", only: "paper" }),
        'only is "screen" or "file"',
      ],
      [
        withColumn({ kind: "text", width: 0 }),
        "the width is 1 to 255 characters",
      ],
      [
        withColumn({ kind: "text", width: 1.5 }),
        "the width is 1 to 255 characters",
      ],
      [withFilter({ type: "text", label: "" }), 'filter "f" needs a label'],
      [withFilter({ type: "list" }), 'unknown type "list"'],
      [withFilter({ type: "text", column: "C" }), "column must be"],
      [
        withFilter({ type: "text", restricted: "" }),
        "restricted names a permission",
      ],
      [
        withFilter({ type: "text", match: "suffix" }),
        'match is "exact" or "prefix"',
      ],
      [
        withFilter({ type: "text", normalize: "upper" }),
        "normalize is a function",
      ],
      [
        withFilter({ type: "choice", options: [{ value: 1.5, label: "x" }] }),
        "an option is",
      ],
      [
        withFilter({ type: "choice", options: [{ value: "a", label: "" }] }),
        "an option is",
      ],
      [
        withFilter({
          type: "choice",
          options: [
            { value: "a", label: "A" },
            { value: "a", label: "B" },
          ],
        }),
        "two options share a value",
      ],
      [
        withFilter({
          type: "choice",
          options: [{ value: "a", label: "A" }],
          default: "b",
        }),
        "the default is not one of the options",
      ],
      [
        withFilter({ type: "dateRange", on: "week" }),
        'on is "date" or "instant"',
      ],
      [
        withFilter({ type: "dateRange", quickRanges: ["decade"] }),
        "unknown quick range",
      ],
      [
        withFilter({ type: "dateRange", quickRanges: ["today", "today"] }),
        "listed twice",
      ],
      [
        withFilter({ type: "dateRange", default: "custom" }),
        'other than "custom"',
      ],
      [
        withFilter({ type: "dateRange", default: "decade" }),
        'other than "custom"',
      ],
      [
        withFilter({
          type: "dateRange",
          quickRanges: ["today"],
          default: "month",
        }),
        "the default is not one of the quick ranges",
      ],
      [withFilter({ type: "date", op: "<" }), 'op is "=", "<=" or ">="'],
      [
        withFilter({ type: "date", default: "yesterday" }),
        'the only default is "today"',
      ],
      [withFilter({ type: "number", op: "!=" }), 'op is "=", "<=" or ">="'],
      [
        withFilter({ type: "number", min: 0.5 }),
        "min, max and the default are whole numbers",
      ],
      [withFilter({ type: "number", min: 5, max: 1 }), "min is above max"],
      [
        withFilter({ type: "number", min: 5, default: 1 }),
        "the default is outside min and max",
      ],
      [
        withFilter({ type: "number", max: 5, default: 9 }),
        "the default is outside min and max",
      ],
      [
        withFilter({ type: "boolean", default: "yes" }),
        "the default is true or false",
      ],
      [
        {
          ...BASE,
          filters: [
            { key: "q", label: "Q", type: "search" },
            { key: "q", label: "Q", type: "search" },
          ],
        },
        'two filters are named "q"',
      ],
      [
        { ...BASE, groupings: [{ key: "G", label: "G", columns: ["code"] }] },
        "a grouping key must be",
      ],
      [
        {
          ...BASE,
          groupings: [
            { key: "g", label: "G", columns: ["code"] },
            { key: "g", label: "H", columns: ["code"] },
          ],
        },
        'two groupings are named "g"',
      ],
      [
        { ...BASE, groupings: [{ key: "g", label: "", columns: ["code"] }] },
        'grouping "g" needs a label',
      ],
      [
        { ...BASE, groupings: [{ key: "g", label: "G", columns: [] }] },
        "needs at least one column",
      ],
      [
        { ...BASE, groupings: [{ key: "g", label: "G", columns: ["nope"] }] },
        'names no column "nope"',
      ],
      [
        {
          ...BASE,
          groupings: [{ key: "g", label: "G", columns: ["code", "code"] }],
        },
        "names a column twice",
      ],
      [
        { ...BASE, defaultGrouping: "g" },
        'the default grouping "g" does not exist',
      ],
      [
        { ...BASE, sort: { key: "code", direction: "asc" } },
        'no sortable column "code"',
      ],
      [
        {
          ...BASE,
          columns: [{ key: "code", label: "Kod", kind: "code", sort: true }],
          sort: { key: "code", direction: "up" as "asc" },
        },
        'direction is "asc" or "desc"',
      ],
    ];
    for (const [definition, message] of wrong)
      expect(() => defineReport(definition), message).toThrow(message);
    expect(() => defineReport(null as unknown as ReportDefinition)).toThrow(
      "defineReport: expected a report definition object"
    );
    expect(() => defineReport({ ...BASE, id: "" })).toThrow(
      "defineReport: a report needs an id"
    );
  });

  test("refuses every way a guarded column would reach a user without its permission", () => {
    const cost: ReportColumn = {
      key: "cost",
      label: "Maliyet",
      kind: "money",
      restricted: "cost",
    };
    const leaks: [Partial<ReportDefinition>, string][] = [
      [{ rowKey: "cost" }, 'the row key "cost" is a column that needs "cost"'],
      [{ fields: ["cost"] }, 'the field "cost" is a column that needs "cost"'],
      [
        {
          columns: [
            cost,
            {
              key: "price",
              label: "F",
              kind: "money",
              currency: { field: "cost" },
            },
          ],
        },
        'column "price"\'s currency reads "cost"',
      ],
      [
        {
          columns: [
            cost,
            { key: "q", label: "Q", kind: "quantity", unit: { field: "cost" } },
          ],
        },
        'column "q"\'s unit reads "cost"',
      ],
      [
        {
          columns: [
            cost,
            {
              key: "q",
              label: "Q",
              kind: "quantity",
              decimals: { field: "cost" },
            },
          ],
        },
        'column "q"\'s decimals reads "cost"',
      ],
      [
        {
          columns: [cost, { key: "n", label: "N", kind: "text", sort: "cost" }],
        },
        'column "n"\'s sort key reads "cost"',
      ],
      [
        {
          columns: [cost],
          filters: [{ key: "f", label: "F", type: "number", column: "cost" }],
        },
        'filter "f" compares "cost"',
      ],
    ];
    for (const [patch, message] of leaks)
      expect(() =>
        defineReport({ ...BASE, columns: [cost], ...patch })
      ).toThrow(message);
    // The same permission on the part, or on the whole report, closes the leak.
    expect(
      defineReport({
        ...BASE,
        restricted: "cost",
        columns: [cost],
        fields: ["cost"],
      }).id
    ).toBe("base");
    expect(
      defineReport({
        ...BASE,
        columns: [
          cost,
          {
            key: "n",
            label: "N",
            kind: "text",
            sort: "cost",
            restricted: "cost",
          },
        ],
        filters: [
          {
            key: "f",
            label: "F",
            type: "number",
            column: "cost",
            restricted: "cost",
          },
        ],
      }).id
    ).toBe("base");
  });
});

describe("columns", () => {
  test("a column's companions, a field reference, a granted permission", () => {
    const qty = DEMO.columns.find(
      (column) => column.key === "qty"
    ) as ReportColumn;
    expect(companionFields(qty)).toEqual(["unit", "decimals"]);
    expect(fieldOf("TRY")).toBeNull();
    expect(fieldOf({ field: "currency" })).toBe("currency");
    expect(isGranted(undefined, [])).toBe(true);
    expect(isGranted("cost", [])).toBe(false);
    expect(isGranted("cost", ["cost"])).toBe(true);
  });

  test("visible columns by target, permission, grouping and the user's choice", () => {
    const keys = (columns: readonly ReportColumn[]) =>
      columns.map((c) => c.key);
    expect(keys(visibleColumns(DEMO))).toEqual([
      "code",
      "name",
      "warehouse",
      "qty",
      "expires_on",
    ]);
    expect(
      keys(
        visibleColumns(DEMO, {
          granted: ["cost"],
          selected: ["value", "counted_at"],
        })
      )
    ).toEqual(["value", "counted_at"]);
    expect(
      keys(visibleColumns(DEMO, { grouping: "warehouse", granted: ["cost"] }))
    ).toEqual(["warehouse", "qty", "value"]);
    expect(keys(visibleColumns(DEMO, { grouping: "nope" }))).toHaveLength(5);
    const split = defineReport({
      ...BASE,
      columns: [
        { key: "code", label: "Kod", kind: "code" },
        { key: "s", label: "S", kind: "text", only: "screen" },
        { key: "f", label: "F", kind: "text", only: "file" },
        { key: "unit", label: "Birim", kind: "text" },
        {
          key: "q",
          label: "Q",
          kind: "quantity",
          unit: { field: "unit" },
          aggregate: "max",
        },
      ],
      groupings: [{ key: "g", label: "G", columns: ["code"] }],
    });
    expect(keys(visibleColumns(split))).toEqual(["code", "s", "unit", "q"]);
    expect(keys(visibleColumns(split, { target: "file" }))).toEqual([
      "code",
      "f",
      "unit",
      "q",
    ]);
    // A grouping keeps the unit column its aggregate needs.
    expect(keys(visibleColumns(split, { grouping: "g" }))).toEqual([
      "code",
      "unit",
      "q",
    ]);
  });
});

describe("createReportRegistry", () => {
  const OTHER = defineReport({
    ...BASE,
    id: "other",
    title: "Kasa özeti",
    description: "Günlük kasa",
    group: "money",
  });
  const LOOSE = defineReport({ ...BASE, id: "loose", title: "Serbest rapor" });
  const GUARDED = defineReport({
    ...BASE,
    id: "guarded",
    title: "Gizli rapor",
    restricted: "cost",
    group: "stock",
  });
  const registry = createReportRegistry(
    [DEMO, OTHER, LOOSE, GUARDED],
    [
      { id: "stock", label: "Stok" },
      { id: "money", label: "Para" },
      { id: "empty", label: "Boş" },
    ]
  );

  test("lists, finds and groups the reports a user may see", () => {
    expect(registry.list().map((each) => each.id)).toEqual([
      "demo.stock",
      "other",
      "loose",
      "guarded",
    ]);
    expect(registry.get("other")).toBe(OTHER);
    expect(registry.get("nope")).toBeUndefined();
    expect(
      registry
        .catalogue()
        .map((group) => [group.id, group.reports.map((each) => each.id)])
    ).toEqual([
      ["stock", ["demo.stock"]],
      ["money", ["other"]],
      ["", ["loose"]],
    ]);
    expect(
      registry.catalogue("", ["cost"])[0]?.reports.map((each) => each.id)
    ).toEqual(["demo.stock", "guarded"]);
  });

  test("searches titles, descriptions, keywords and group names, Turkish letters folded", () => {
    const ids = (query: string) =>
      registry
        .catalogue(query)
        .flatMap((group) => group.reports.map((each) => each.id));
    expect(ids("ENVANTER")).toEqual(["demo.stock"]);
    expect(ids("kasa gün")).toEqual(["other"]);
    expect(ids("para")).toEqual(["other"]);
    expect(ids("serb")).toEqual(["loose"]);
    expect(ids("yok")).toEqual([]);
    expect(createReportRegistry([LOOSE]).catalogue("zz")).toEqual([]);
  });

  test("checks every definition and refuses a repeated id", () => {
    expect(() => createReportRegistry([LOOSE, LOOSE])).toThrow(
      'createReportRegistry: two reports have the id "loose"'
    );
    expect(() => createReportRegistry([{ ...BASE, title: "" }])).toThrow(
      "a report needs a title"
    );
  });
});

describe("quick ranges", () => {
  test("every quick period ends today; all and custom are open", () => {
    expect(DEFAULT_QUICK_RANGES.at(-1)).toBe("custom");
    const today = "2026-03-01";
    // No longer offered, still read: a saved filter keeps them.
    const KEPT_RANGES = ["last7", "last30", "last90", "last365"] as const;
    expect(
      Object.fromEntries(
        [...DEFAULT_QUICK_RANGES, ...KEPT_RANGES].map((range) => [
          range,
          quickRangeDates(range, today),
        ])
      )
    ).toEqual({
      today: { from: today, to: today },
      last7: { from: "2026-02-23", to: today },
      last30: { from: "2026-01-31", to: today },
      last90: { from: "2025-12-02", to: today },
      last365: { from: "2025-03-02", to: today },
      month: { from: "2026-03-01", to: today },
      lastMonth: { from: "2026-02-01", to: "2026-02-28" },
      year: { from: "2026-01-01", to: today },
      lastYear: { from: "2025-01-01", to: "2025-12-31" },
      all: { from: null, to: null },
      custom: { from: null, to: null },
    });
  });

  test("a filter that opens with a period no longer offered still offers it", () => {
    expect(quickRangesOf({})).toEqual(DEFAULT_QUICK_RANGES);
    expect(quickRangesOf({ default: "last30" })).toEqual([
      "last30",
      ...DEFAULT_QUICK_RANGES,
    ]);
  });
});

describe("errors", () => {
  test("a refusal crosses a process and comes back whole", () => {
    const error = reportError(
      REPORT_TEXTS,
      "NAME_TAKEN",
      { name: "Ay" },
      "name"
    );
    expect(error).toMatchObject({
      name: "ReportError",
      code: "CONFLICT",
      message: "Bu raporda “Ay” adlı bir kayıtlı süzgeç zaten var.",
      fields: [{ field: "name", message: error.message }],
      details: { reason: "NAME_TAKEN" },
    });
    const revived = REPORT_ERROR_REVIVERS["ReportError"]?.({
      name: "ReportError",
      code: error.code,
      message: error.message,
      fields: error.fields,
      details: error.details,
    });
    expect(revived).toMatchObject({
      name: "ReportError",
      code: "CONFLICT",
      details: { reason: "NAME_TAKEN" },
    });
    expect(reportError(REPORT_TEXTS, "INVALID_SORT")).toMatchObject({
      code: "INVALID",
      fields: [],
    });
  });
});
