import { DatabaseSync } from "node:sqlite";

import { describe, expect, it, onTestFinished } from "vitest";

import { defineReport } from "../../lib/index";
import type {
  ReportColumn,
  ReportDefinition,
  ReportPage,
  ReportRequest,
} from "../../lib/index";
import { runReport } from "../../lib/sqlite";
import { cpuMs } from "../support/cpu";

/**
 * The first page of a grouped report brings its totals with it. The reading it took the place of
 * (the page, the totals and the count of the groups, each for itself) still answers what the groups
 * cannot; here it answers everything once more, and both must say the same.
 */

type Entry = {
  readonly day: string | null;
  readonly method: string | null;
  readonly currency: string | null;
  readonly unit: string | null;
  readonly amount: number | null;
  readonly qty: number | null;
};

const AMOUNT: ReportColumn = {
  key: "amount",
  label: "Tutar",
  kind: "money",
  currency: { field: "currency" },
  total: "sum",
  sort: true,
};
const COLUMNS: readonly ReportColumn[] = [
  { key: "day", label: "Gün", kind: "date", sort: true },
  { key: "method", label: "Şekil", kind: "text" },
  AMOUNT,
  {
    key: "qty",
    label: "Miktar",
    kind: "quantity",
    unit: { field: "unit" },
    decimals: 2,
    total: "sum",
  },
  { key: "lira", label: "Lira", kind: "money", total: "sum" },
  { key: "count", label: "Adet", kind: "integer", total: "sum" },
];

const reportOf = (
  columns: readonly ReportColumn[] = COLUMNS,
  more: Partial<ReportDefinition> = {}
): ReportDefinition =>
  defineReport({
    id: "entries",
    group: "test",
    title: "Kayıtlar",
    source: `SELECT id, day, method, currency, unit, amount, qty, amount AS lira, 1 AS count,
        3 AS places FROM entry`,
    rowKey: "id",
    columns,
    filters: [
      { key: "period", label: "Gün", type: "dateRange", column: "day" },
      { key: "method", label: "Şekil", type: "text", column: "method" },
    ],
    groupings: [
      { key: "day", label: "Güne göre", columns: ["day"] },
      { key: "both", label: "Gün ve şekil", columns: ["day", "method"] },
    ],
    sort: { key: "day", direction: "desc" },
    ...more,
  });

const open = (entries: readonly Entry[]): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  db.exec(
    "CREATE TABLE entry (id INTEGER PRIMARY KEY, day TEXT, method TEXT, currency TEXT, unit TEXT, amount INTEGER, qty INTEGER)"
  );
  const insert = db.prepare(
    "INSERT INTO entry (day, method, currency, unit, amount, qty) VALUES (?, ?, ?, ?, ?, ?)"
  );
  for (const { amount, currency, day, method, qty, unit } of entries)
    insert.run(day, method, currency, unit, amount, qty);
  return db;
};

/** The statements a connection is asked; `isApart` refuses the one reading, so each is read apart. */
const watched = (db: DatabaseSync, isApart = false) => {
  const asked: string[] = [];
  const prepare = (sql: string) => {
    if (isApart && sql.includes("OVER ()")) throw new Error("integer overflow");
    asked.push(sql);
    return db.prepare(sql);
  };
  return { asked, db: { prepare } as unknown as DatabaseSync };
};

/** The page both ways: the same, or the test fails. */
const both = (
  db: DatabaseSync,
  report: ReportDefinition,
  request: ReportRequest
): { page: ReportPage; together: string[]; apart: string[] } => {
  const one = watched(db);
  const each = watched(db, true);
  const page = runReport(one.db, report, request);
  expect(page).toEqual(runReport(each.db, report, request));
  return { page, together: one.asked, apart: each.asked };
};

/** The same numbers every run. */
const random = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * below);
  };
};

const ROW: Entry = {
  day: "2026-12-01",
  method: "Nakit",
  currency: "TRY",
  unit: "kg",
  amount: 100,
  qty: 5,
};

describe("the first page of a grouped report", () => {
  it("says what the separate readings say, over random rows, groupings, orders, filters and pages", () => {
    const report = reportOf();
    const orders = [
      null,
      { key: "day", direction: "asc" },
      { key: "day", direction: "desc" },
      { key: "amount", direction: "asc" },
      { key: "amount", direction: "desc" },
    ] as const;
    const narrowings: readonly ReportRequest["filters"][] = [
      {},
      { period: { from: "2026-12-03", to: "2026-12-06" } },
      { method: "Kart" },
      { method: "yok" },
    ];
    let compared = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const next = random(seed);
      const pick = <Value>(values: readonly Value[]): Value =>
        values[next(values.length)] as Value;
      // Some files hold one currency and one unit, some several, some none at all.
      const currencies = pick([
        ["TRY"],
        ["USD"],
        ["TRY", "USD"],
        [null],
        ["TRY", null, ""],
      ]);
      const units = pick([["kg"], ["kg", "adet"], [null, "kg"]]);
      const db = open(
        Array.from({ length: next(80) }, () => ({
          day: next(6) === 0 ? null : `2026-12-0${String(1 + next(9))}`,
          method: pick(["Nakit", "Kart", "", null]),
          currency: pick(currencies),
          unit: pick(units),
          amount: next(4) === 0 ? null : next(2_000) - 700,
          qty: next(3) === 0 ? null : next(500),
        }))
      );
      for (const grouping of ["day", "both"])
        for (const sort of orders)
          for (const filters of narrowings)
            for (const limit of [1, 3, 200]) {
              const request = { grouping, sort, filters, limit };
              const { page } = both(db, report, request);
              compared += 1;
              if (page.next === null) continue;
              const second = { ...request, cursor: page.next };
              expect(both(db, report, second).together).toHaveLength(1);
            }
    }
    expect(compared).toBe(12 * 2 * 5 * 4 * 3);
  }, 30_000);

  it("is one reading, more groups than the page or not", () => {
    const db = open([
      ROW,
      { ...ROW, day: "2026-12-02" },
      { ...ROW, day: "2026-12-03" },
    ]);
    const whole = both(db, reportOf(), { grouping: "day" });
    expect([whole.together.length, whole.apart.length]).toEqual([1, 2]);
    const first = both(db, reportOf(), { grouping: "day", limit: 1 });
    expect([first.together.length, first.apart.length]).toEqual([1, 3]);
    expect(first.page.total).toBe(3);
    expect(first.page.totals?.["amount"]).toEqual({
      value: 300,
      mixed: false,
      currency: "TRY",
    });
    // Two currencies are told apart by one statement more, as they were.
    const mixed = both(open([ROW, { ...ROW, currency: "USD" }]), reportOf(), {
      grouping: "day",
    });
    expect(mixed.together).toHaveLength(2);
    expect(mixed.page.totals?.["amount"]).toMatchObject({
      value: null,
      mixed: true,
    });
  });

  it("without a row, with one group and with nothing but empty amounts", () => {
    const request = { grouping: "day" };
    const none = both(open([]), reportOf(), request);
    expect(none.page).toMatchObject({
      total: 0,
      rows: [],
      totals: { amount: { value: 0, mixed: false }, count: { value: 0 } },
    });
    const single = both(open([ROW, ROW]), reportOf(), request);
    expect(single.page).toMatchObject({
      total: 1,
      totals: { amount: { value: 200, currency: "TRY" }, qty: { value: 10 } },
    });
    const empty = both(
      open([{ ...ROW, amount: null, qty: null }]),
      reportOf(),
      request
    );
    expect(empty.page.rows[0]?.values["amount"]).toBeNull();
    expect(empty.page.totals?.["amount"]?.value).toBe(0);
  });

  it.each<[string, readonly ReportColumn[]]>([
    [
      "a lowest value",
      [
        ...COLUMNS,
        { key: "places", label: "En az", kind: "integer", aggregate: "min" },
      ],
    ],
    [
      "a highest value",
      [
        ...COLUMNS,
        { key: "places", label: "En çok", kind: "integer", aggregate: "max" },
      ],
    ],
    [
      "decimals the rows say",
      COLUMNS.map((column) =>
        column.key === "qty"
          ? { ...column, decimals: { field: "places" } }
          : column
      ),
    ],
    [
      "a unit shown for another column",
      [...COLUMNS, { key: "unit", label: "Birim", kind: "text" }],
    ],
    [
      "a grouped column that is totalled itself",
      [
        { key: "day", label: "Gün", kind: "integer", total: "sum", sort: true },
        ...COLUMNS.slice(1),
      ],
    ],
  ])("%s keeps the separate readings", (_, columns) => {
    const db = open([
      { ...ROW, day: "1" },
      { ...ROW, day: "2" },
    ]);
    // The day is a number here where it is added up.
    db.exec(
      "CREATE TEMP TABLE entry AS SELECT id, CAST(day AS INTEGER) AS day, method, currency, unit, amount, qty FROM main.entry"
    );
    const report = reportOf(columns, { filters: [] });
    const shown = columns[0]?.kind === "integer" ? db : open([ROW]);
    const { together, apart } = both(shown, report, { grouping: "day" });
    expect(together).toEqual(apart);
    expect(together.length).toBeGreaterThan(1);
  });

  it("an error that is no overflow passes through", () => {
    const broken = {
      prepare: () => {
        throw new Error("disk I/O error");
      },
    } as unknown as DatabaseSync;
    expect(() => runReport(broken, reportOf(), { grouping: "day" })).toThrow(
      "disk I/O error"
    );
  });

  it("a sum past what a number holds is refused as before", () => {
    const db = open([
      { ...ROW, amount: Number.MAX_SAFE_INTEGER },
      { ...ROW, day: "2026-12-02", amount: Number.MAX_SAFE_INTEGER },
    ]);
    const ask = (isApart: boolean) => () =>
      runReport(watched(db, isApart).db, reportOf(), { grouping: "day" });
    const refusal = expect.objectContaining({
      details: expect.objectContaining({ reason: "TOTAL_OVERFLOW" }),
    });
    expect(ask(true)).toThrow(refusal);
    expect(ask(false)).toThrow(refusal);
  });

  /**
   * Two years of a busy place's payments asked for every day. Written in seconds, so it runs only
   * when asked: `VOLUME=1 npx vitest run __tests__/sqlite/one-reading.test.ts`.
   */
  it.runIf(process.env["VOLUME"] === "1")(
    "730.000 rows of every day are answered in a second",
    { timeout: 120_000 },
    () => {
      const db = open([]);
      db.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 729999)
        INSERT INTO entry (day, method, currency, unit, amount, qty)
        SELECT date('2025-01-01', (i / 1000) || ' days'), CASE i % 3 WHEN 0 THEN 'Nakit' ELSE 'Kart' END,
          'TRY', 'kg', i % 5000, i % 7 FROM n`);
      const timed = (isApart: boolean): number => {
        const taken = Array.from({ length: 5 }, () => {
          const start = cpuMs();
          runReport(watched(db, isApart).db, reportOf(), { grouping: "both" });
          return cpuMs() - start;
        });
        return Math.round(taken.toSorted((a, b) => a - b)[2] as number);
      };
      const together = timed(false);
      process.stderr.write(
        `every day: ${String(together)} ms, read apart ${String(timed(true))} ms\n`
      );
      expect(together).toBeLessThanOrEqual(1_000);
    }
  );
});
