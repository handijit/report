import { DatabaseSync } from "node:sqlite";

import { describe, expect, it, onTestFinished } from "vitest";

import { defineReport } from "../../lib/index";
import type { ReportRequest, ReportRow } from "../../lib/index";
import { runReport } from "../../lib/sqlite";

/** A row of the test: a day and an amount that may be empty, and few enough values to tie often. */
type Entry = {
  readonly id: string;
  readonly day: string | null;
  readonly amount: number | null;
};

const report = defineReport({
  id: "entries",
  group: "test",
  title: "Kayıtlar",
  source: "SELECT e.id AS id, e.day AS day, e.amount AS amount FROM entry e",
  rowKey: "id",
  columns: [
    { key: "day", label: "Tarih", kind: "date", sort: true },
    { key: "amount", label: "Tutar", kind: "money", sort: true, total: "sum" },
  ],
  filters: [
    { key: "period", label: "Tarih", type: "dateRange", column: "day" },
  ],
  groupings: [{ key: "day", label: "Güne göre", columns: ["day"] }],
  sort: { key: "day", direction: "desc" },
});

const open = (entries: readonly Entry[]): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  db.exec(`CREATE TABLE entry (id TEXT PRIMARY KEY, day TEXT, amount INTEGER);
    CREATE INDEX entry_day_idx ON entry (day)`);
  const insert = db.prepare("INSERT INTO entry VALUES (?, ?, ?)");
  for (const { id, day, amount } of entries) insert.run(id, day, amount);
  return db;
};

/** Every row, page by page. */
const read = (
  db: Pick<DatabaseSync, "prepare">,
  request: ReportRequest,
  limit: number
): ReportRow[] => {
  const rows: ReportRow[] = [];
  let cursor: ReportRequest["cursor"] = null;
  do {
    const page = runReport(db as DatabaseSync, report, {
      ...request,
      limit,
      cursor,
    });
    rows.push(...page.rows);
    cursor = page.next;
  } while (cursor !== null);
  return rows;
};
const keys = (rows: readonly ReportRow[]): string =>
  rows.map(({ key }) => key).join(" ");

/** Every row, and those of a few days alone. */
const filtersOf = (
  from: string,
  to: string
): readonly NonNullable<ReportRequest["filters"]>[] => [
  {},
  { period: { from, to } },
];

/** The statements a connection is asked, and the connection with its page order said another way. */
const watched = (
  db: DatabaseSync,
  change: (sql: string) => string = (sql) => sql
) => {
  const asked: string[] = [];
  return {
    asked,
    prepare: (sql: string) => {
      asked.push(change(sql));
      return db.prepare(change(sql));
    },
  };
};
/** The order spelled out: whether it is empty first, then the value. */
const spelledOut = (sql: string): string =>
  sql.replace(
    /ORDER BY ([rg]\."\w+") (ASC|DESC)(?: NULLS LAST)?/,
    "ORDER BY ($1 IS NULL), $1 $2"
  );

/** The same numbers every run. */
const random = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * below);
  };
};

const FEW: readonly Entry[] = [
  { id: "a", day: "2026-12-02", amount: 5 },
  { id: "b", day: null, amount: 7 },
  { id: "c", day: "2026-12-01", amount: null },
  { id: "d", day: "2026-12-02", amount: 7 },
  { id: "e", day: null, amount: null },
  { id: "f", day: null, amount: 5 },
];

describe("a page's order", () => {
  // Pages of one and two rows end between the empty ones and between equal ones too.
  it.each([1, 2, 3, 100])(
    "has the empty values last both ways and equal ones by their key, %i rows a page",
    (limit) => {
      const db = open(FEW);
      const by = (key: string, direction: "asc" | "desc"): string =>
        keys(read(db, { sort: { key, direction } }, limit));
      expect(by("day", "asc")).toBe("c a d b e f");
      expect(by("day", "desc")).toBe("a d c b e f");
      expect(by("amount", "asc")).toBe("a f b d c e");
      expect(by("amount", "desc")).toBe("b d a f c e");
    }
  );

  it("is, page by page, the order spelled out, over random rows", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const next = random(seed);
      const db = open(
        Array.from({ length: 1 + next(60) }, (_, n) => ({
          id: `${String(next(1000)).padStart(3, "0")}-${String(n)}`,
          day:
            next(4) === 0
              ? null
              : `2026-12-${String(1 + next(9)).padStart(2, "0")}`,
          amount: next(4) === 0 ? null : next(8) - 3,
        }))
      );
      const old = watched(db, spelledOut);
      for (const key of ["day", "amount"])
        for (const direction of ["asc", "desc"] as const)
          for (const grouping of [null, "day"])
            for (const filters of filtersOf("2026-12-03", "2026-12-07"))
              for (const limit of [1, 7, 200]) {
                const request = { sort: { key, direction }, grouping, filters };
                expect(read(db, request, limit)).toEqual(
                  read(old, request, limit)
                );
              }
      expect(old.asked.some((sql) => sql.includes("IS NULL), "))).toBe(true);
    }
  });

  it("is read from the source's index, not sorted", () => {
    const db = open(FEW);
    const plan = (sql: string): string =>
      db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...Array.from(sql.matchAll(/\?/g), () => null))
        .map((step) => String(step["detail"]))
        .join("\n");
    for (const direction of ["asc", "desc"] as const)
      for (const filters of filtersOf("2026-12-01", "2026-12-31")) {
        const seen = watched(db);
        read(seen, { sort: { key: "day", direction }, filters }, 100);
        const page = seen.asked.find((sql) => sql.includes("ORDER BY")) ?? "";
        expect(plan(page)).toContain("entry_day_idx");
        // Equal days are put in the order of their keys, a day at a time.
        expect(plan(page)).not.toContain("USE TEMP B-TREE FOR ORDER BY");
        expect(plan(spelledOut(page))).toContain(
          "USE TEMP B-TREE FOR ORDER BY"
        );
      }
  });
});
