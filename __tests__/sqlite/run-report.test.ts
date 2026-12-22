import { DatabaseSync } from "node:sqlite";

import { migrateDataTables } from "@handijitcom/data/sqlite";
import { compareTr } from "@handijitcom/tr";
import { describe, expect, test } from "vitest";

import { defineReport, isReportError } from "../../lib/index";
import type {
  ReportDefinition,
  ReportRequest,
  ReportRow,
} from "../../lib/index";
import {
  migrateReportSchema,
  readReport,
  REPORT_SCHEMA_V1_SQL,
  REPORT_SCHEMA_VERSION,
  REPORT_TABLES,
  reportSchemaVersion,
  runReport,
} from "../../lib/sqlite";
import { DEMO, demoDatabase, ITEMS } from "../support/demo";
import { reasonOf } from "../support/refusal";

const COST = { granted: ["cost"] } as const;

/** Every row of a report, page by page through the cursor. */
const allPages = (
  db: DatabaseSync,
  definition: ReportDefinition,
  request: ReportRequest
): ReportRow[] => {
  const rows: ReportRow[] = [];
  let cursor: ReportRequest["cursor"] = null;
  do {
    const page = runReport(db, definition, { ...request, cursor }, COST);
    rows.push(...page.rows);
    cursor = page.next;
  } while (cursor !== null);
  return rows;
};

const keys = (rows: readonly ReportRow[]): string[] =>
  rows.map((row) => row.key);

describe("runReport", () => {
  const db = demoDatabase();

  test("the first page: rows in the report's order, the count and totals that never mix", () => {
    const page = runReport(db, DEMO, { limit: 3 }, COST);
    // Turkish order: Çay, Dana eti, Ekmek, Elma, Fındık, ıspanak, İncir.
    expect(keys(page.rows)).toEqual(["02", "03", "06"]);
    expect(page.rows[0]).toEqual({
      key: "02",
      values: {
        code: "CAY-1",
        name: "Çay",
        warehouse: "Ankara",
        qty: 30_000,
        value: 120_000,
        expires_on: "2027-03-01",
        counted_at: "2026-11-01T07:00:00.000Z",
        unit: "kg",
        decimals: 2,
        currency: "TRY",
        warehouse_id: "a",
      },
    });
    expect(page.total).toBe(7);
    expect(page.totals).toEqual({
      qty: {
        value: null,
        mixed: true,
        decimals: 3,
        parts: [
          { value: 450_000, unit: "adet", decimals: 0 },
          { value: 230_000, unit: "kg", decimals: 3 },
        ],
      },
      // Each currency and unit on its own, lira first.
      value: {
        value: null,
        mixed: true,
        parts: [
          { value: 598_310, currency: "TRY" },
          { value: 1_200, currency: "USD" },
        ],
      },
    });
    expect(page.next).toEqual({
      sort: "name",
      direction: "asc",
      grouping: null,
      value: expect.any(String) as string,
      key: "06",
    });
    // A later page has no count or totals.
    const second = runReport(db, DEMO, { limit: 3, cursor: page.next }, COST);
    expect(keys(second.rows)).toEqual(["01", "05", "04"]);
    expect(second).not.toHaveProperty("totals");
    // Without the permission the value is not even read.
    expect(
      runReport(db, DEMO, { limit: 1 }).rows[0]?.values
    ).not.toHaveProperty("value");
  });

  test("each filter compares its column in SQL", () => {
    const run = (filters: Record<string, unknown>): string[] =>
      keys(
        runReport(
          db,
          DEMO,
          { filters, sort: { key: "code", direction: "asc" } } as ReportRequest,
          COST
        ).rows
      );
    expect(run({ query: "ISPANAK" })).toEqual(["04"]);
    expect(run({ query: "istan elm" })).toEqual([]);
    expect(run({ query: "ankara e" })).toEqual(["03", "01"]);
    expect(run({ query: "!!!" })).toHaveLength(7);
    expect(run({ code: "ek" })).toEqual(["06"]);
    expect(run({ warehouse: "a" })).toEqual(["02", "03", "01"]);
    expect(run({ min_qty: 50_000 })).toEqual(["06", "01", "07"]);
    expect(run({ expiry: { from: "2026-11-20", to: "2026-11-30" } })).toEqual([
      "03",
      "04",
    ]);
    expect(run({ expiry: { from: null, to: "2026-11-13" } })).toEqual(["06"]);
    // Instants are read in the company's day: 14 Nov in Istanbul starts at 13 Nov 21:00 UTC.
    expect(run({ counted: { from: "2026-11-14", to: "2026-11-14" } })).toEqual([
      "03",
      "06",
    ]);
    expect(run({ counted: { from: "2026-11-13", to: null } })).toEqual([
      "03",
      "06",
      "01",
    ]);
    expect(run({ active: false })).toEqual(["04"]);
    expect(run({ active: true })).toHaveLength(6);
  });

  test("text filters match whole or by their start, after the definition's normalisation", () => {
    const exact = defineReport({
      ...DEMO,
      filters: [
        { key: "code", label: "Kod", type: "text", column: "code" },
        {
          key: "day",
          label: "Gün",
          type: "date",
          column: "expires_on",
          op: ">=",
        },
        { key: "plain", label: "Düz", type: "date", column: "expires_on" },
        { key: "any", label: "Herhangi", type: "choice" },
      ],
    });
    const run = (filters: Record<string, unknown>): string[] =>
      keys(runReport(db, exact, { filters } as ReportRequest).rows);
    expect(run({ code: "EKM-1" })).toEqual(["06"]);
    expect(run({ code: "EKM" })).toEqual([]);
    expect(run({ day: "2027-01-01" })).toEqual(["02", "05"]);
    expect(run({ plain: "2026-11-25" })).toEqual(["03"]);
    // A filter without a column only reaches the source.
    expect(run({ any: "x" })).toHaveLength(7);
  });

  test("the source may be a function of the filters' values with its own parameters", () => {
    const asOf = defineReport({
      ...DEMO,
      id: "as-of",
      source: (values) => ({
        sql: "SELECT * FROM (SELECT id, code, name, name_sort, search, warehouse, warehouse_id, unit, decimals, qty, value, currency, expires_on, counted_at, active FROM demo_stock WHERE expires_on <= ?);  ",
        params: [(values["day"] as string | null) ?? "9999-12-31"],
      }),
      filters: [{ key: "day", label: "Gün", type: "date" }],
    });
    expect(
      keys(runReport(db, asOf, { filters: { day: "2026-11-20" } }).rows)
    ).toEqual(["06", "04"]);
    expect(runReport(db, asOf).total).toBe(6);
    const broken = (source: ReportDefinition["source"]): ReportDefinition => ({
      ...DEMO,
      source,
    });
    expect(() =>
      runReport(
        db,
        broken(() => ({ sql: "" }))
      )
    ).toThrow("the source gave no SQL");
    expect(() =>
      runReport(
        db,
        broken(() => ({ sql: "SELECT 1", params: [Number.NaN] }))
      )
    ).toThrow("the source's parameters are text, numbers or null");
    expect(() =>
      runReport(
        db,
        broken(() => ({ sql: "SELECT 1", params: "x" as never }))
      )
    ).toThrow("the source's parameters are text, numbers or null");
  });

  test("a grouping adds up within each currency and unit, keyed by the group's values", () => {
    const page = runReport(db, DEMO, { grouping: "warehouse" }, COST);
    expect(page.total).toBe(4);
    const shown = page.rows.map((row) => {
      const { warehouse, unit, currency, qty, value, decimals } = row.values;
      return [warehouse, unit, currency, qty, value, decimals];
    });
    expect(shown).toEqual([
      ["Ankara", "kg", "TRY", 200_000, 560_000, 3],
      ["İstanbul", "adet", "TRY", 450_000, 20_000, 0],
      ["İstanbul", "kg", "TRY", 20_000, 18_310, 3],
      ["İstanbul", "kg", "USD", 10_000, 1_200, 2],
    ]);
    expect(page.rows[0]?.key).toBe('["Ankara","kg","TRY"]');
    // Paged under the grouping, sorted by a total.
    const sorted = allPages(db, DEMO, {
      grouping: "warehouse",
      sort: { key: "value", direction: "desc" },
      limit: 1,
    });
    expect(sorted.map((row) => row.values["value"])).toEqual([
      560_000, 20_000, 18_310, 1_200,
    ]);
  });

  test("groups that all came on the first page are not grouped again to be counted", () => {
    const read = (limit: number) => {
      const prepared: string[] = [];
      const counting = {
        prepare: (sql: string) => {
          prepared.push(sql);
          return db.prepare(sql);
        },
      } as unknown as DatabaseSync;
      const { total } = runReport(
        counting,
        DEMO,
        { grouping: "warehouse", limit },
        COST
      );
      return {
        total,
        counts: prepared.filter((sql) =>
          /^SELECT COUNT\(\*\) AS "__count" FROM \(SELECT.*\) AS g$/s.test(sql)
        ).length,
      };
    };
    const whole = read(50);
    expect(whole.counts).toBe(0);
    expect(read(1)).toEqual({ total: whole.total, counts: 1 });
    expect(read(whole.total as number)).toEqual(whole);
  });

  test("a grouping by a column with a sort key of its own; a companion that is a column itself", () => {
    const byName = defineReport({
      ...DEMO,
      columns: [...DEMO.columns, { key: "unit", label: "Birim", kind: "text" }],
      fields: ["warehouse_id", "code"],
      groupings: [{ key: "name", label: "Ürüne göre", columns: ["name"] }],
    });
    const rows = allPages(db, byName, {
      grouping: "name",
      sort: { key: "name", direction: "desc" },
      limit: 2,
    });
    expect(rows.map((row) => row.values["name"])).toEqual([
      "İncir",
      "ıspanak",
      "Fındık",
      "Elma",
      "Ekmek",
      "Dana eti",
      "Çay",
    ]);
    // The unit is the quantity's group field, shown, never added up.
    expect(rows[0]?.values).toMatchObject({ unit: "adet", qty: 50_000 });
    // A field that is a column already is read once.
    expect(runReport(db, byName, { limit: 1 }).rows[0]?.values["code"]).toBe(
      "CAY-1"
    );
  });

  test("keyset paging never repeats or skips a row, whatever the sort, page size and empty values", () => {
    const sorts: ReportRequest["sort"][] = [
      { key: "code", direction: "asc" },
      { key: "code", direction: "desc" },
      { key: "name", direction: "asc" },
      { key: "name", direction: "desc" },
      { key: "qty", direction: "asc" },
      { key: "value", direction: "desc" },
      { key: "expires_on", direction: "asc" },
      { key: "expires_on", direction: "desc" },
      null,
    ];
    for (const sort of sorts)
      for (const limit of [1, 2, 3, 7, 50]) {
        const rows = allPages(db, DEMO, { sort, limit });
        expect(keys(rows).sort()).toEqual(ITEMS.map((item) => item.id).sort());
      }
    // Ties on the sort value break by the row key; empty values come last both ways.
    const asc = allPages(db, DEMO, {
      sort: { key: "expires_on", direction: "asc" },
      limit: 2,
    });
    const desc = allPages(db, DEMO, {
      sort: { key: "expires_on", direction: "desc" },
      limit: 2,
    });
    expect(asc.at(-1)?.key).toBe("07");
    expect(desc.at(-1)?.key).toBe("07");
    expect(
      keys(
        allPages(db, DEMO, {
          sort: { key: "value", direction: "asc" },
          limit: 1,
        })
      ).slice(1, 3)
    ).toEqual(["06", "07"]);
  });

  test(
    "random worlds: paging, grouping and totals agree with a plain reading",
    { timeout: 60_000 },
    () => {
      let seed = 7;
      const random = (n: number): number => {
        seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
        return seed % n;
      };
      const names = [
        "Elma",
        "elma",
        "Çay",
        "çay",
        "Ilık",
        "ılık",
        "İnce",
        "Şeker",
        "Zeytin",
        "",
      ];
      for (let world = 0; world < 24; world += 1) {
        const items = Array.from({ length: 1 + random(40) }, (_, index) => ({
          ...ITEMS[random(ITEMS.length)]!,
          id: String(index).padStart(3, "0"),
          name: names[random(names.length)] as string,
          qty: random(5) === 0 ? 0 : random(1_000_000),
          value: random(2_000_000) - 500_000,
          expires_on:
            random(4) === 0
              ? null
              : `2026-11-${String(1 + random(28)).padStart(2, "0")}`,
        }));
        const worldDb = demoDatabase(items);
        // Several empty days: a page may end on one, and the next goes on among them.
        expect(
          keys(
            allPages(worldDb, DEMO, {
              sort: { key: "expires_on", direction: "asc" },
              limit: 1,
            })
          ).sort()
        ).toEqual(items.map((item) => item.id).sort());
        for (const direction of ["asc", "desc"] as const) {
          const rows = allPages(worldDb, DEMO, {
            sort: { key: "name", direction },
            limit: 1 + random(9),
          });
          expect(keys(rows).sort()).toEqual(
            items.map((item) => item.id).sort()
          );
          // Turkish order (the sort key's binary order is compareTr's), ties by the row key.
          for (let at = 1; at < rows.length; at += 1) {
            const [a, b] = [rows[at - 1]!, rows[at]!];
            const order = compareTr(
              String(a.values["name"]),
              String(b.values["name"])
            );
            expect(direction === "asc" ? order <= 0 : order >= 0).toBe(true);
            if (order === 0) expect(a.key < b.key).toBe(true);
          }
        }
        const reading = runReport(worldDb, DEMO, { limit: 1 }, COST);
        const sameKind = new Set(items.map((item) => item.currency)).size === 1;
        expect(reading.totals?.["value"]).toEqual(
          sameKind
            ? {
                value: items.reduce((sum, item) => sum + item.value, 0),
                mixed: false,
                currency: items[0]?.currency,
              }
            : {
                value: null,
                mixed: true,
                parts: ["TRY", "USD"].map((currency) => ({
                  value: items
                    .filter((item) => item.currency === currency)
                    .reduce((sum, item) => sum + item.value, 0),
                  currency,
                })),
              }
        );
        const groups = allPages(worldDb, DEMO, {
          grouping: "warehouse",
          limit: 2,
        });
        expect(
          groups.reduce((sum, row) => sum + Number(row.values["qty"]), 0)
        ).toBe(items.reduce((sum, item) => sum + item.qty, 0));
        worldDb.close();
      }
    }
  );

  test("totals: one currency or unit, the most decimals, a fixed currency or unit", () => {
    const fixed = defineReport({
      ...DEMO,
      columns: [
        { key: "code", label: "Kod", kind: "code", sort: true },
        {
          key: "qty",
          label: "Miktar",
          kind: "quantity",
          unit: "kg",
          total: "sum",
        },
        {
          key: "q2",
          label: "Miktar 2",
          kind: "quantity",
          decimals: 2,
          total: "sum",
        },
        { key: "value", label: "Değer", kind: "money", total: "sum" },
        {
          key: "usd",
          label: "Dolar",
          kind: "money",
          currency: "USD",
          total: "sum",
        },
        { key: "n", label: "Adet", kind: "integer", total: "sum" },
      ],
      source:
        "SELECT id, code, qty, qty AS q2, value, value AS usd, 1 AS n, name_sort, search, warehouse_id, expires_on, counted_at, active FROM demo_stock WHERE unit = 'kg' AND currency = 'TRY'",
      sort: undefined,
      groupings: undefined,
      fields: undefined,
    });
    expect(runReport(db, fixed).totals).toEqual({
      qty: { value: 220_000, mixed: false, unit: "kg", decimals: 4 },
      q2: { value: 220_000, mixed: false, decimals: 2 },
      value: { value: 578_310, mixed: false, currency: "TRY" },
      usd: { value: 578_310, mixed: false, currency: "USD" },
      n: { value: 4, mixed: false },
    });
    const kg = demoDatabase(
      ITEMS.filter((item) => item.unit === "kg" && item.currency === "TRY")
    );
    expect(runReport(kg, DEMO, {}, COST).totals).toEqual({
      qty: { value: 220_000, mixed: false, unit: "kg", decimals: 3 },
      value: { value: 578_310, mixed: false, currency: "TRY" },
    });
    // No rows: a zero total, no currency to name.
    expect(runReport(demoDatabase([]), DEMO, {}, COST)).toMatchObject({
      rows: [],
      next: null,
      total: 0,
      totals: {
        qty: { value: 0, mixed: false },
        value: { value: 0, mixed: false },
      },
    });
  });

  test("rows without a currency or a unit among those that have one", () => {
    const [apple, tea] = [ITEMS[0]!, ITEMS[4]!];
    const without = (value: number) =>
      demoDatabase([
        apple,
        tea,
        { ...apple, id: "9", value, currency: "" as "TRY", unit: "" as "kg" },
      ]);
    // Nothing to say of a zero in no currency; a unitless quantity has a total of its own.
    expect(runReport(without(0), DEMO, {}, COST).totals).toEqual({
      qty: {
        value: null,
        mixed: true,
        decimals: 3,
        parts: [
          { value: 125_000, decimals: 3 },
          { value: 135_000, unit: "kg", decimals: 3 },
        ],
      },
      value: {
        value: null,
        mixed: true,
        parts: [
          { value: 140_000, currency: "TRY" },
          { value: 1_200, currency: "USD" },
        ],
      },
    });
    // An amount in no currency cannot be told apart.
    expect(runReport(without(5), DEMO, {}, COST).totals?.["value"]).toEqual({
      value: null,
      mixed: true,
    });
  });

  test("a unit whose rows hold no quantity totals zero", () => {
    const world = demoDatabase();
    const empty = {
      ...DEMO,
      source: `SELECT id, name, unit, NULLIF(decimals, 0) AS decimals,
        CASE unit WHEN 'kg' THEN qty END AS qty FROM demo_stock`,
      columns: DEMO.columns.filter((column) => column.key === "qty"),
      fields: [],
      filters: [],
      groupings: [],
      defaultSort: undefined,
      defaultGrouping: undefined,
    } as unknown as ReportDefinition;
    expect(runReport(world, empty).totals?.["qty"]?.parts).toEqual([
      { value: 0, unit: "adet" },
      { value: 230_000, unit: "kg", decimals: 3 },
    ]);
  });

  test("fixed decimals of a quantity split by its unit", () => {
    const qty = {
      key: "qty",
      label: "Miktar",
      kind: "quantity",
      unit: { field: "unit" },
      total: "sum",
    } as const;
    const plain = { ...DEMO, columns: [qty] };
    const partsOf = (definition: ReportDefinition) =>
      runReport(demoDatabase(), definition, { sort: null }).totals?.[
        "qty"
      ]?.parts?.map((part) => part.decimals);
    expect(partsOf(plain as ReportDefinition)).toEqual([4, 4]);
    expect(
      partsOf({
        ...plain,
        columns: [{ ...qty, decimals: 2 }],
      } as ReportDefinition)
    ).toEqual([2, 2]);
  });

  test("a sum past what is stored exactly is a refusal; a row past it breaks the contract", () => {
    const big = demoDatabase([
      { ...ITEMS[0]!, id: "1", value: Number.MAX_SAFE_INTEGER },
      { ...ITEMS[0]!, id: "2", value: Number.MAX_SAFE_INTEGER },
    ]);
    const refusalOf = (work: () => unknown): string => {
      try {
        work();
      } catch (error) {
        if (isReportError(error)) return reasonOf(error);
        throw error;
      }
      return "none";
    };
    expect(refusalOf(() => runReport(big, DEMO, {}, COST))).toBe(
      "TOTAL_OVERFLOW"
    );
    // The whole fits, one currency's own sum does not.
    const split = demoDatabase([
      { ...ITEMS[0]!, id: "1", value: Number.MAX_SAFE_INTEGER },
      { ...ITEMS[0]!, id: "2", value: 10 },
      { ...ITEMS[4]!, id: "3", value: -20 },
    ]);
    expect(refusalOf(() => runReport(split, DEMO, {}, COST))).toBe(
      "TOTAL_OVERFLOW"
    );
    expect(
      refusalOf(() =>
        runReport(
          big,
          DEMO,
          {
            grouping: "warehouse",
            cursor: {
              sort: "qty",
              direction: "asc",
              grouping: "warehouse",
              value: 0,
              key: "x",
            },
            sort: { key: "qty", direction: "asc" },
          },
          COST
        )
      )
    ).toBe("TOTAL_OVERFLOW");
    // SQLite's own integers overflow.
    const huge = demoDatabase([]);
    huge.exec(
      "INSERT INTO demo_stock SELECT '1', 'A', 'A', 'a', 'a', 'Ankara', 'a', 'kg', 0, 1, 9223372036854775807, 'TRY', NULL, '2026-11-01T00:00:00.000Z', 1"
    );
    huge.exec(
      "INSERT INTO demo_stock SELECT '2', 'B', 'B', 'b', 'b', 'Ankara', 'a', 'kg', 0, 1, 9223372036854775807, 'TRY', NULL, '2026-11-01T00:00:00.000Z', 1"
    );
    expect(refusalOf(() => readReport(huge, DEMO, {}, COST))).toBe(
      "TOTAL_OVERFLOW"
    );
    expect(
      refusalOf(() =>
        runReport(
          huge,
          DEMO,
          {
            grouping: "warehouse",
            sort: { key: "qty", direction: "asc" },
            cursor: {
              sort: "qty",
              direction: "asc",
              grouping: "warehouse",
              value: 0,
              key: "x",
            },
          },
          COST
        )
      )
    ).toBe("TOTAL_OVERFLOW");
    expect(() =>
      runReport(
        huge,
        DEMO,
        {
          cursor: {
            sort: "name",
            direction: "asc",
            grouping: null,
            value: "",
            key: "0",
          },
        },
        COST
      )
    ).toThrow("a row holds a number past what JavaScript holds exactly");
    // An error of the count alone (not an overflow) passes through too.
    const real = demoDatabase();
    const countFails = {
      prepare: (sql: string) => {
        if (sql.includes("__count")) throw new Error("disk I/O error");
        return real.prepare(sql);
      },
    } as unknown as DatabaseSync;
    expect(() => runReport(countFails, DEMO)).toThrow("disk I/O error");
    const thrown = {
      prepare: () => {
        throw "kapalı" as unknown as Error;
      },
    } as unknown as DatabaseSync;
    expect(() => runReport(thrown, DEMO)).toThrow("kapalı");
    // Another SQL error passes through as it is.
    const gone = demoDatabase();
    gone.exec("DROP TABLE demo_stock");
    expect(() => runReport(gone, DEMO)).toThrow("no such table");
    expect(() =>
      runReport(gone, DEMO, {
        cursor: {
          sort: "name",
          direction: "asc",
          grouping: null,
          value: "",
          key: "0",
        },
      })
    ).toThrow("no such table");
  });

  test("a value the column's kind cannot hold is a definition error naming the column", () => {
    const wrong = (
      sql: string,
      column: ReportDefinition["columns"][number]
    ): ReportDefinition => ({
      id: "w",
      title: "W",
      source: sql,
      rowKey: "id",
      columns: [column],
    });
    const run = (definition: ReportDefinition) => () =>
      runReport(db, definition);
    expect(
      run(
        wrong("SELECT 1 AS id, 1.5 AS v", {
          key: "v",
          label: "V",
          kind: "money",
        })
      )
    ).toThrow('column "v" is money and holds 1.5, not a safe integer');
    expect(
      run(
        wrong("SELECT 1 AS id, 'x' AS v", {
          key: "v",
          label: "V",
          kind: "integer",
        })
      )
    ).toThrow("not a safe integer");
    expect(
      run(
        wrong("SELECT 1 AS id, 5 AS v", { key: "v", label: "V", kind: "date" })
      )
    ).toThrow('column "v" is a date and holds a number, not text');
    expect(
      run(
        wrong("SELECT 1 AS id, x'00' AS v", {
          key: "v",
          label: "V",
          kind: "text",
        })
      )
    ).toThrow('"v" holds a value a report cannot show (object)');
    expect(
      run(
        wrong("SELECT NULL AS id, 'x' AS v", {
          key: "v",
          label: "V",
          kind: "text",
        })
      )
    ).toThrow('a row\'s key "id" is empty');
    const big = new DatabaseSync(":memory:", { readBigInts: true });
    expect(
      runReport(
        big,
        wrong("SELECT 1 AS id, 2 AS v", {
          key: "v",
          label: "V",
          kind: "integer",
        })
      ).rows
    ).toEqual([{ key: "1", values: { v: 2 } }]);
    expect(() =>
      runReport(
        big,
        wrong("SELECT 1 AS id, 9007199254740993 AS v", {
          key: "v",
          label: "V",
          kind: "text",
        })
      )
    ).toThrow("holds a value a report cannot show (bigint)");
  });
});

describe("readReport", () => {
  test("reads every row page by page with the count and totals at once", () => {
    const db = demoDatabase();
    const reading = readReport(
      db,
      DEMO,
      {
        cursor: {
          sort: "x",
          direction: "asc",
          grouping: null,
          value: null,
          key: 1,
        },
        limit: 1,
      },
      { ...COST, pageSize: 2 }
    );
    expect(reading.total).toBe(7);
    expect([...reading.pages()].map((page) => page.length)).toEqual([
      2, 2, 2, 1,
    ]);
    expect([...readReport(demoDatabase([]), DEMO).pages()]).toEqual([]);
  });
});

describe("the package's tables", () => {
  test("one schema step makes only report_ tables, idempotently", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(reportSchemaVersion(db)).toBe(0);
    expect(migrateReportSchema(db)).toEqual({ from: 0, to: 1 });
    expect(migrateReportSchema(db, { transaction: (work) => work() })).toEqual({
      from: 1,
      to: 1,
    });
    expect(reportSchemaVersion(db)).toBe(REPORT_SCHEMA_VERSION);
    expect(REPORT_SCHEMA_VERSION).toBe(1);
    const made = [
      ...REPORT_SCHEMA_V1_SQL.matchAll(
        /CREATE (?:UNIQUE )?(?:TABLE|INDEX) (\w+)/g
      ),
    ].map((match) => match[1]);
    expect(made.every((name) => name?.startsWith("report_"))).toBe(true);
    expect(Object.values(REPORT_TABLES).map((table) => table.name)).toEqual([
      "report_saved_filter",
      "report_scheduled_export",
      "report_schema",
    ]);
    expect(REPORT_SCHEMA_V1_SQL).not.toMatch(/recipients|REAL/);
  });
});
