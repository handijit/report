import { createFormat, mergeTexts } from "@handijitcom/app-kit";
import { describe, expect, test } from "vitest";

import {
  alignOf,
  DEFAULT_LIMIT,
  defineReport,
  describeFilters,
  formatCell,
  formatTotal,
  GROUP_KEY,
  initialValues,
  isReportError,
  MAX_LIMIT,
  planReport,
  REPORT_TEXTS,
} from "../../lib/index";
import type {
  ReportColumn,
  ReportDefinition,
  ReportRequest,
} from "../../lib/index";
import { DEMO } from "../support/demo";
import { reasonOf } from "../support/refusal";

const COST = { granted: ["cost"] } as const;

/** The refusal (and the field it names) of planning `request`. */
const refusal = (
  request: unknown,
  definition: ReportDefinition = DEMO,
  granted: readonly string[] = ["cost"]
): string => {
  try {
    planReport(definition, request as ReportRequest, { granted });
  } catch (error) {
    if (!isReportError(error)) throw error;
    const [field] = error.fields;
    return `${reasonOf(error)}${field === undefined ? "" : `@${field.field}`}`;
  }
  throw new Error("expected a refusal");
};

describe("planReport", () => {
  test("settles the defaults: the definition's sort, no grouping, 200 rows", () => {
    const plan = planReport(DEMO, undefined, COST);
    expect(plan).toMatchObject({
      values: {},
      grouping: null,
      sort: { key: "name", field: "name_sort", direction: "asc" },
      cursor: null,
      limit: DEFAULT_LIMIT,
    });
    expect(plan.sourceValues).toEqual({
      query: null,
      code: null,
      warehouse: null,
      min_qty: null,
      expiry: null,
      counted: null,
      active: null,
    });
    expect(plan.columns.map((column) => column.key)).toContain("value");
    expect(planReport(DEMO).columns.map((column) => column.key)).not.toContain(
      "value"
    );
    // Without a sort of its own the report reads by its row key; a grouping by its first column.
    const bare = defineReport({ ...DEMO, sort: undefined });
    expect(planReport(bare).sort).toEqual({
      key: "",
      field: "id",
      direction: "asc",
    });
    expect(planReport(bare, { grouping: "warehouse" }).sort).toEqual({
      key: "",
      field: GROUP_KEY,
      direction: "asc",
    });
    const sortedGroup = defineReport({
      ...bare,
      columns: DEMO.columns.map((column) =>
        column.key === "warehouse" ? { ...column, sort: "warehouse" } : column
      ),
      defaultGrouping: "warehouse",
    });
    expect(planReport(sortedGroup).sort).toEqual({
      key: "warehouse",
      field: "warehouse",
      direction: "asc",
    });
    expect(planReport(sortedGroup, { grouping: null }).grouping).toBeNull();
    // The definition's sort holds under a grouping that keeps its column.
    expect(
      planReport(
        defineReport({ ...DEMO, sort: { key: "qty", direction: "desc" } }),
        {
          grouping: "warehouse",
        }
      ).sort
    ).toEqual({ key: "qty", field: "qty", direction: "desc" });
  });

  test("checks and keeps each filter's value; empty values leave the filter out", () => {
    const plan = planReport(DEMO, {
      filters: {
        query: "  elma ",
        code: "",
        warehouse: "a",
        min_qty: 0,
        expiry: { from: "2026-11-01", to: null },
        counted: { from: null, to: null },
        active: false,
      },
    });
    expect(plan.values).toEqual({
      query: "elma",
      warehouse: "a",
      min_qty: 0,
      expiry: { from: "2026-11-01", to: null },
      active: false,
    });
    expect(plan.sourceValues).toMatchObject({ code: null, counted: null });
  });

  test("refuses what the filters do not take, naming the filter", () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ query: 5 }, "INVALID_FILTER@query"],
      [{ query: "x".repeat(201) }, "INVALID_FILTER@query"],
      [{ warehouse: "z" }, "INVALID_FILTER@warehouse"],
      [{ warehouse: 1.5 }, "INVALID_FILTER@warehouse"],
      [{ expiry: "2026-11-01" }, "INVALID_FILTER@expiry"],
      [{ expiry: { from: "2026-13-01", to: null } }, "INVALID_FILTER@expiry"],
      [{ expiry: { from: null, to: 3 } }, "INVALID_FILTER@expiry"],
      [
        { expiry: { from: "2026-11-02", to: "2026-11-01" } },
        "INVALID_FILTER@expiry",
      ],
      [{ min_qty: -1 }, "INVALID_FILTER@min_qty"],
      [{ min_qty: "1" }, "INVALID_FILTER@min_qty"],
      [{ active: "yes" }, "INVALID_FILTER@active"],
      [{ nope: 1 }, "INVALID_REQUEST"],
    ];
    for (const [filters, expected] of bad)
      expect(refusal({ filters })).toBe(expected);
    expect(refusal({ filters: [] })).toBe("INVALID_REQUEST");
    expect(refusal(null)).toBe("INVALID_REQUEST");
    const dated = defineReport({
      ...DEMO,
      filters: [
        { key: "day", label: "Gün", type: "date", column: "expires_on" },
        { key: "top", label: "Üst", type: "number", max: 10 },
        {
          key: "free",
          label: "Serbest",
          type: "choice",
          column: "warehouse_id",
        },
      ],
    });
    expect(refusal({ filters: { day: "dün" } }, dated)).toBe(
      "INVALID_FILTER@day"
    );
    expect(refusal({ filters: { top: 11 } }, dated)).toBe("INVALID_FILTER@top");
    expect(
      planReport(dated, { filters: { day: "2026-11-01", top: 10, free: 7 } })
        .values
    ).toEqual({
      day: "2026-11-01",
      top: 10,
      free: 7,
    });
  });

  test("a required filter needs a value from a user who may use it; a guarded one needs the permission", () => {
    const guarded = defineReport({
      ...DEMO,
      filters: [
        {
          key: "lot",
          label: "Parti",
          type: "text",
          column: "code",
          required: true,
        },
        {
          key: "min_value",
          label: "En az değer",
          type: "number",
          column: "value",
          restricted: "cost",
          required: true,
        },
      ],
    });
    expect(refusal({ filters: {} }, guarded, [])).toBe("FILTER_REQUIRED@lot");
    // Required but guarded: a user without the permission is not asked for it.
    expect(planReport(guarded, { filters: { lot: "A" } }).values).toEqual({
      lot: "A",
    });
    expect(refusal({ filters: { lot: "A" } }, guarded)).toBe(
      "FILTER_REQUIRED@min_value"
    );
    expect(refusal({ filters: { lot: "A", min_value: 1 } }, guarded, [])).toBe(
      "RESTRICTED@min_value"
    );
    expect(refusal({}, defineReport({ ...DEMO, restricted: "boss" }))).toBe(
      "RESTRICTED"
    );
    expect(
      planReport(defineReport({ ...DEMO, restricted: "cost" }), {}, COST)
        .definition.id
    ).toBe("demo.stock");
  });

  test("checks the grouping and the sort against what the user may see", () => {
    expect(refusal({ grouping: "nope" })).toBe("INVALID_GROUPING@grouping");
    expect(refusal({ grouping: 3 })).toBe("INVALID_GROUPING@grouping");
    const byValue = defineReport({
      ...DEMO,
      groupings: [{ key: "value", label: "Değere göre", columns: ["value"] }],
    });
    expect(refusal({ grouping: "value" }, byValue, [])).toBe(
      "RESTRICTED@grouping"
    );
    expect(
      refusal({ sort: { key: "value", direction: "asc" } }, DEMO, [])
    ).toBe("RESTRICTED@sort");
    expect(refusal({ sort: { key: "warehouse", direction: "asc" } })).toBe(
      "INVALID_SORT@sort"
    );
    expect(refusal({ sort: { key: "qty", direction: "up" } })).toBe(
      "INVALID_SORT@sort"
    );
    expect(refusal({ sort: "qty" })).toBe("INVALID_SORT@sort");
    expect(refusal({ sort: { key: 3 } })).toBe("INVALID_SORT@sort");
    // A grouping keeps only its own columns and the totals to sort by.
    expect(
      refusal({
        grouping: "warehouse",
        sort: { key: "code", direction: "asc" },
      })
    ).toBe("INVALID_SORT@sort");
    expect(
      planReport(DEMO, { sort: { key: "expires_on", direction: "desc" } }).sort
    ).toEqual({
      key: "expires_on",
      field: "expires_on",
      direction: "desc",
    });
  });

  test("takes back only the cursor of its own sort and grouping, and 1 to 2000 rows", () => {
    const cursor = {
      sort: "name",
      direction: "asc",
      grouping: null,
      value: "x",
      key: "01",
    } as const;
    expect(planReport(DEMO, { cursor }).cursor).toEqual(cursor);
    expect(
      planReport(DEMO, { cursor: { ...cursor, value: null, key: 3 } }).cursor
        ?.key
    ).toBe(3);
    for (const wrong of [
      { ...cursor, sort: "code" },
      { ...cursor, direction: "desc" },
      { ...cursor, grouping: "warehouse" },
      { ...cursor, value: {} },
      { ...cursor, value: 1.5 },
      { ...cursor, key: null },
      "x",
    ])
      expect(refusal({ cursor: wrong })).toBe("INVALID_CURSOR@cursor");
    expect(planReport(DEMO, { limit: MAX_LIMIT }).limit).toBe(2000);
    for (const limit of [0, 2001, 1.5])
      expect(refusal({ limit })).toBe("INVALID_REQUEST@limit");
  });

  test("holds a definition that skipped defineReport to the permission rule, and speaks the program's words", () => {
    const leaking = {
      ...DEMO,
      fields: ["value"],
    } as ReportDefinition;
    expect(() => planReport(leaking)).toThrow(
      'report "demo.stock": the field "value" is a column that needs "cost"'
    );
    const texts = mergeTexts(REPORT_TEXTS, {
      errors: { INVALID_SORT: "Sıralanamaz" },
    });
    expect(() =>
      planReport(DEMO, { sort: { key: "x", direction: "asc" } }, { texts })
    ).toThrow("Sıralanamaz");
  });
});

describe("initialValues", () => {
  test("each filter's default; a period as its days; nothing for the others", () => {
    const opened = defineReport({
      ...DEMO,
      filters: [
        { key: "q", label: "Q", type: "search", column: "search" },
        {
          key: "p",
          label: "P",
          type: "dateRange",
          column: "expires_on",
          default: "month",
        },
        { key: "open", label: "O", type: "dateRange", column: "expires_on" },
        {
          key: "d",
          label: "D",
          type: "date",
          column: "expires_on",
          default: "today",
        },
        { key: "d2", label: "D2", type: "date", column: "expires_on" },
        {
          key: "c",
          label: "C",
          type: "choice",
          column: "warehouse_id",
          default: "a",
        },
        { key: "c2", label: "C2", type: "choice", column: "warehouse_id" },
        { key: "n", label: "N", type: "number", column: "qty", default: 5 },
        {
          key: "b",
          label: "B",
          type: "boolean",
          column: "active",
          default: true,
        },
      ],
    });
    expect(initialValues(opened, "2026-11-14")).toEqual({
      p: { from: "2026-11-01", to: "2026-11-14" },
      d: "2026-11-14",
      c: "a",
      n: 5,
      b: true,
    });
    expect(
      initialValues({ ...DEMO, filters: undefined }, "2026-11-14")
    ).toEqual({});
  });
});

describe("formatting", () => {
  const column = (
    patch: Partial<ReportColumn> & Pick<ReportColumn, "kind">
  ): ReportColumn => ({
    key: "v",
    label: "V",
    ...patch,
  });
  const cell = (
    patch: Partial<ReportColumn> & Pick<ReportColumn, "kind">,
    values: Record<string, string | number | null>
  ) => formatCell(column(patch), values);

  test("a cell as the screen and the paper show it", () => {
    expect([
      cell({ kind: "text" }, { v: "Elma" }),
      cell({ kind: "text" }, { v: null }),
      cell({ kind: "text" }, {}),
      cell({ kind: "code" }, { v: "" }),
      cell({ kind: "date" }, { v: "2026-11-14" }),
      cell({ kind: "instant" }, { v: "2026-11-14T06:30:00.000Z" }),
      cell({ kind: "boolean" }, { v: 0 }),
      cell({ kind: "boolean" }, { v: 1 }),
      cell({ kind: "money" }, { v: 123_456 }),
      cell({ kind: "money", currency: "USD" }, { v: -5 }),
      cell(
        { kind: "money", currency: { field: "cur" } },
        { v: 100, cur: "EUR" }
      ),
      cell({ kind: "money", currency: { field: "cur" } }, { v: 100, cur: "" }),
      cell({ kind: "quantity" }, { v: 12_345 }),
      cell({ kind: "quantity", decimals: 1, unit: "kg" }, { v: 12_345 }),
      cell(
        { kind: "quantity", decimals: { field: "d" }, unit: { field: "u" } },
        { v: 12_345, d: 2, u: "lt" }
      ),
      cell({ kind: "quantity", decimals: { field: "d" } }, { v: 12_345, d: 9 }),
      cell({ kind: "price", currency: "TRY" }, { v: 1_234_567 }),
      cell({ kind: "price" }, { v: 1_234_567 }),
      cell({ kind: "rate" }, { v: 34_123_456 }),
      cell({ kind: "pct" }, { v: 1_850 }),
      cell({ kind: "ppm" }, { v: 2_500 }),
      cell({ kind: "scaled", scale: 3 }, { v: 1_234_567 }),
      cell({ kind: "integer" }, { v: 1_234_567 }),
      cell({ kind: "code" }, { v: 42 }),
    ]).toMatchInlineSnapshot(`
      [
        "Elma",
        "–",
        "–",
        "–",
        "14.11.2026",
        "14.11.2026 09:30",
        "Hayır",
        "Evet",
        "1.234,56 TL",
        "-0,05 USD",
        "1,00 EUR",
        "–",
        "1,2345",
        "1,2 kg",
        "1,23 lt",
        "1,2345",
        "123,4567 TL",
        "123,4567",
        "34,123456",
        "%18,5",
        "%0,25",
        "1.234,567",
        "1.234.567",
        "42",
      ]
    `);
    expect(formatCell(column({ kind: "text" }), {}, { empty: "" })).toBe("");
    const utc = createFormat({ timeZone: "UTC" });
    expect(
      formatCell(
        column({ kind: "instant" }),
        { v: "2026-11-14T22:30:00.000Z" },
        { format: utc }
      )
    ).toBe("14.11.2026 22:30");
  });

  test("a year is written as it is", () => {
    expect([
      cell({ kind: "integer", grouping: false }, { v: 2_024 }),
      cell({ kind: "integer", grouping: true }, { v: 2_024 }),
      cell({ kind: "integer" }, { v: 2_024 }),
    ]).toEqual(["2024", "2.024", "2.024"]);
  });

  test("a price column with decimals writes every row with as many, and drops none", () => {
    const of = (v: number, more: Partial<ReportColumn> = {}) =>
      cell({ kind: "price", currency: "TRY", decimals: 4, ...more }, { v });
    expect([
      of(577_000),
      of(1_138_974),
      of(351),
      of(1_138_974, { decimals: 2 }),
      cell({ kind: "price", decimals: 3 }, { v: 5_000 }),
    ]).toEqual([
      "57,7000 TL",
      "113,8974 TL",
      "0,0351 TL",
      "113,8974 TL",
      "0,500",
    ]);
    expect(
      formatCell(
        column({ kind: "price", currency: "TRY", decimals: 4 }),
        { v: 577_000 },
        { format: createFormat({ liraSign: true }) }
      )
    ).toBe("₺57,7000");
  });

  test("a price column that rounds writes its decimals and no more", () => {
    const of = (v: number, more: Partial<ReportColumn> = {}) =>
      cell({ kind: "price", currency: "TRY", rounds: true, ...more }, { v });
    expect([
      of(8_851_830),
      of(62_876_756),
      of(577_000),
      of(50),
      of(49),
      of(-50),
      of(-49),
      of(12_345, { decimals: 3 }),
      of(12_345, { decimals: 4 }),
    ]).toEqual([
      "885,18 TL",
      "6.287,68 TL",
      "57,70 TL",
      "0,01 TL",
      "0,00 TL",
      "-0,01 TL",
      "0,00 TL",
      "1,235 TL",
      "1,2345 TL",
    ]);
  });

  test("a total in its currency or unit, or mixed units in words", () => {
    expect([
      formatTotal(column({ kind: "money" }), undefined),
      formatTotal(column({ kind: "money" }), { value: null, mixed: true }),
      formatTotal(column({ kind: "money" }), {
        value: 598_310,
        mixed: false,
        currency: "TRY",
      }),
      formatTotal(column({ kind: "money" }), { value: 100, mixed: false }),
      formatTotal(column({ kind: "quantity" }), {
        value: 220_000,
        mixed: false,
        unit: "kg",
        decimals: 3,
      }),
      formatTotal(column({ kind: "quantity" }), {
        value: 220_000,
        mixed: false,
      }),
      formatTotal(column({ kind: "scaled", scale: 2 }), {
        value: 12_345,
        mixed: false,
      }),
      formatTotal(column({ kind: "integer" }), { value: 12_345, mixed: false }),
    ]).toMatchInlineSnapshot(`
      [
        "",
        "Birimler karışık",
        "5.983,10 TL",
        "1,00 TL",
        "22 kg",
        "22",
        "123,45",
        "12.345",
      ]
    `);
  });

  test("numbers line up at the end", () => {
    expect(
      (
        [
          "text",
          "code",
          "boolean",
          "date",
          "instant",
          "integer",
          "money",
          "quantity",
          "price",
          "rate",
          "pct",
          "ppm",
          "scaled",
        ] as const
      ).map((kind) => alignOf(column({ kind })))
    ).toEqual([
      "start",
      "start",
      "start",
      "start",
      "start",
      "end",
      "end",
      "end",
      "end",
      "end",
      "end",
      "end",
      "end",
    ]);
  });

  test("the filters in words, the grouping last", () => {
    const described = defineReport({
      ...DEMO,
      filters: [
        ...(DEMO.filters ?? []),
        { key: "day", label: "Gün", type: "date", column: "expires_on" },
        {
          key: "loaded",
          label: "Depo (yüklenen)",
          type: "choice",
          column: "warehouse_id",
        },
      ],
    });
    expect(
      describeFilters(described, {
        values: {
          query: "elma",
          code: "",
          warehouse: "i",
          min_qty: 1500,
          expiry: { from: "2026-11-01", to: null },
          counted: { from: null, to: null },
          active: true,
          day: "2026-11-14",
          loaded: 9,
        },
        grouping: "warehouse",
        options: { loaded: [{ value: 8, label: "Sekiz" }] },
      })
    ).toEqual([
      "Ara: elma",
      "Depo: İstanbul",
      "En az miktar: 1.500",
      "Son kullanma: 01.11.2026 – …",
      "Etkin: Evet",
      "Gün: 14.11.2026",
      "Depo (yüklenen): 9",
      "Gruplama: Depoya göre",
    ]);
    expect(
      describeFilters(described, {
        values: {
          expiry: { from: null, to: "2026-11-30" },
          active: false,
          loaded: 8,
          warehouse: "x",
        },
        grouping: "nope",
        options: { loaded: [{ value: 8, label: "Sekiz" }] },
      })
    ).toEqual([
      "Depo: x",
      "Son kullanma: … – 30.11.2026",
      "Etkin: Hayır",
      "Depo (yüklenen): Sekiz",
    ]);
    expect(
      describeFilters(
        { ...DEMO, filters: undefined, groupings: undefined },
        { values: {} }
      )
    ).toEqual([]);
    // A list whose choices the host never gave shows the value itself.
    expect(
      describeFilters(
        defineReport({
          ...DEMO,
          filters: [{ key: "w", label: "W", type: "choice" }],
        }),
        {
          values: { w: "a" },
        }
      )
    ).toEqual(["W: a"]);
  });
});
