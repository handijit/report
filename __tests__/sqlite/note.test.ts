import { DatabaseSync } from "node:sqlite";

import { describe, expect, test } from "vitest";

import { defineReport, localizeReport, toReportTables } from "../../lib/index";
import type { ReportDefinition } from "../../lib/index";
import {
  readConsolidatedReport,
  readReport,
  readReportJob,
  runReport,
} from "../../lib/sqlite";

/** Payments of a site: the ones approved are the report, the others are only counted. */
const siteDb = (...pending: string[]): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE payment (id TEXT, site TEXT, amount INT, approved INT)"
  );
  const insert = db.prepare("INSERT INTO payment VALUES (?, ?, ?, ?)");
  insert.run("1", "a", 100_00, 1);
  insert.run("2", "a", 250_00, 1);
  for (const [index, site] of pending.entries())
    insert.run(`p${String(index)}`, site, 1_00, 0);
  return db;
};

const PAYMENTS: ReportDefinition = defineReport({
  id: "site.payments",
  title: "Hakediş özeti",
  source: "SELECT id, site, amount FROM payment WHERE approved = 1",
  rowKey: "id",
  columns: [
    { key: "id", label: "No", kind: "code" },
    { key: "amount", label: "Tutar", kind: "money", total: "sum" },
  ],
  filters: [{ key: "site", label: "Şantiye", type: "text", column: "site" }],
  note: ({ site = null }, read) => {
    const waiting = read(
      "SELECT COUNT(*) AS n FROM payment WHERE approved = 0 AND (?1 IS NULL OR site = ?1)",
      [site as string | null]
    )?.["n"];
    return waiting === 0
      ? null
      : `Onay bekleyen ${String(waiting)} {payment} toplama girmedi.`;
  },
});
const NAMED = localizeReport(PAYMENTS, { "{payment}": "hakediş" });
const TWO = "Onay bekleyen 2 hakediş toplama girmedi.";

describe("a report's note", () => {
  test("comes with the first page, of the filters asked, also when no row matches", () => {
    const db = siteDb("a", "b");
    const first = runReport(db, NAMED, { limit: 1 });
    expect(first.note).toBe(TWO);
    expect(
      runReport(db, NAMED, { limit: 1, cursor: first.next })
    ).not.toHaveProperty("note");
    const empty = runReport(db, NAMED, { filters: { site: "b" } });
    expect(empty.rows).toEqual([]);
    expect(empty.note).toBe("Onay bekleyen 1 hakediş toplama girmedi.");
  });

  test("is left out when there is nothing to say", () => {
    const db = siteDb();
    expect(runReport(db, NAMED)).not.toHaveProperty("note");
    expect(readReport(db, NAMED).note).toBeNull();
    const silent = { ...PAYMENTS, note: () => "" };
    expect(readReport(db, silent).note).toBeNull();
    const none = defineReport({
      ...PAYMENTS,
      note: (_values, read) =>
        read("SELECT 1 AS n WHERE 0") === undefined ? null : "?",
    });
    expect(runReport(db, none)).not.toHaveProperty("note");
  });

  test("goes with the whole reading, a job's and several companies'", async () => {
    const db = siteDb("a", "b");
    expect(readReport(db, NAMED).note).toBe(TWO);
    expect((await readReportJob(db, NAMED)).note).toBe(TWO);
    const companies = [
      { id: "1", name: "Han", db },
      { id: "2", name: "Ada", db: siteDb() },
    ];
    expect(readConsolidatedReport(companies, NAMED).note).toBe(`Han: ${TWO}`);
    expect(readConsolidatedReport(companies.slice(1), NAMED).note).toBeNull();
  });

  test("closes the file, an empty row under the totals", () => {
    const db = siteDb("a", "b");
    const rowsOf = (site?: string) =>
      toReportTables(
        NAMED,
        readReport(db, NAMED, site === undefined ? {} : { filters: { site } }),
        { format: "xlsx" }
      )[0]?.rows;
    expect(rowsOf()?.slice(-3)).toEqual([
      ["Toplam", 350],
      [null, null],
      [TWO, null],
    ]);
    expect(rowsOf("b")).toEqual([
      [null, null],
      ["Onay bekleyen 1 hakediş toplama girmedi.", null],
    ]);
  });

  test("is a function", () => {
    expect(() =>
      defineReport({ ...PAYMENTS, note: "x" as unknown as () => string })
    ).toThrow("the note is a function");
  });
});
