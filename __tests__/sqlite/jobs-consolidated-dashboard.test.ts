import { mergeTexts } from "@handijitcom/app-kit";
import { describe, expect, test } from "vitest";

import {
  consolidatedDefinition,
  defineDashboardTile,
  defineReport,
  isReportError,
  REPORT_TEXTS,
  reportError,
} from "../../lib/index";
import type { ReportProgress } from "../../lib/index";
import { writeReport } from "../../lib/sheet";
import {
  createReportJobs,
  readConsolidatedReport,
  readReport,
  readReportJob,
  runDashboardTiles,
  SLOW_AFTER_MS,
} from "../../lib/sqlite";
import { DEMO, demoDatabase, ITEMS } from "../support/demo";

const COST = { granted: ["cost"] } as const;

describe("readReportJob", () => {
  test("reads every row page by page, reporting progress after the count and each page", async () => {
    const db = demoDatabase();
    const seen: ReportProgress[] = [];
    let clock = 0;
    const reading = await readReportJob(
      db,
      DEMO,
      {},
      {
        ...COST,
        pageSize: 3,
        now: () => (clock += 4000),
        onProgress: (progress) => seen.push(progress),
      }
    );
    expect(reading.total).toBe(ITEMS.length);
    expect(reading.rows.map((row) => row.key)).toEqual(
      [...readReport(db, DEMO, {}, COST).pages()].flat().map((row) => row.key)
    );
    expect([...reading.pages()].map((page) => page.length)).toEqual([3, 3, 1]);
    expect(reading.totals).toEqual(readReport(db, DEMO, {}, COST).totals);
    expect(
      seen.map(({ state, read, total, slow }) => ({ state, read, total, slow }))
    ).toEqual([
      { state: "running", read: 0, total: 7, slow: false },
      { state: "running", read: 3, total: 7, slow: false },
      // 12 s in: past the 10 s mark.
      { state: "running", read: 6, total: 7, slow: true },
      { state: "running", read: 7, total: 7, slow: true },
      { state: "done", read: 7, total: 7, slow: true },
    ]);
    expect(seen[0]?.elapsedMs).toBe(4000);
    expect(SLOW_AFTER_MS).toBe(10_000);
    // A reading works as writeReport's source.
    expect(
      writeReport(DEMO, reading, { format: "csv", granted: ["cost"] })
        .byteLength
    ).toBeGreaterThan(100);
  });

  test("a signal cancels it before the next page, a refusal fails it", async () => {
    const db = demoDatabase();
    const controller = new AbortController();
    const states: string[] = [];
    const cancelled = readReportJob(
      db,
      DEMO,
      {},
      {
        ...COST,
        pageSize: 2,
        signal: controller.signal,
        onProgress: (progress) => {
          states.push(progress.state);
          if (progress.read === 2) controller.abort();
        },
      }
    );
    await expect(cancelled).rejects.toSatisfy(
      (error) =>
        isReportError(error) &&
        error.code === "WRONG_STATUS" &&
        error.details["reason"] === "CANCELLED"
    );
    expect(states).toEqual(["running", "running", "cancelled"]);

    const before = new AbortController();
    before.abort();
    await expect(
      readReportJob(db, DEMO, {}, { signal: before.signal })
    ).rejects.toThrow("Rapor hazırlanırken iptal edildi.");

    const failed: string[] = [];
    await expect(
      readReportJob(
        db,
        DEMO,
        { filters: { min_qty: "x" } },
        {
          onProgress: (progress) => failed.push(progress.state),
        }
      )
    ).rejects.toSatisfy(
      (error) =>
        isReportError(error) &&
        error.code === "INVALID" &&
        error.details["reason"] === "INVALID_FILTER"
    );
    expect(failed).toEqual(["failed"]);
    // Without a progress listener, and in the program's words.
    await expect(
      readReportJob(
        db,
        DEMO,
        {},
        {
          signal: before.signal,
          texts: mergeTexts(REPORT_TEXTS, { errors: { CANCELLED: "Durdu" } }),
        }
      )
    ).rejects.toThrow("Durdu");
    expect((await readReportJob(db, DEMO)).total).toBe(ITEMS.length);
  });
});

describe("createReportJobs", () => {
  test("runs a job, keeps its progress by id and forgets it on request", async () => {
    const db = demoDatabase();
    const jobs = createReportJobs();
    const job = jobs.start(db, DEMO, {}, { ...COST, pageSize: 3 });
    expect(jobs.running()).toEqual([job.id]);
    expect(jobs.progress(job.id)).toMatchObject({ state: "running", read: 0 });
    const reading = await job.done;
    expect(reading.rows).toHaveLength(ITEMS.length);
    expect(jobs.progress(job.id)).toMatchObject({
      state: "done",
      read: ITEMS.length,
      total: ITEMS.length,
    });
    expect(jobs.running()).toEqual([]);
    expect(jobs.cancel(job.id)).toBe(false);
    jobs.forget(job.id);
    expect(jobs.progress(job.id)).toBeUndefined();
    expect(jobs.cancel("missing")).toBe(false);
    jobs.forget("missing");
  });

  test("cancels a running job; a running job is never forgotten", async () => {
    const db = demoDatabase();
    let clock = 0;
    const jobs = createReportJobs({ slowAfterMs: 1, now: () => (clock += 1) });
    const job = jobs.start(db, DEMO, {}, { pageSize: 2 });
    jobs.forget(job.id);
    expect(jobs.progress(job.id)?.state).toBe("running");
    expect(jobs.cancel(job.id)).toBe(true);
    await expect(job.done).rejects.toSatisfy(
      (error) =>
        isReportError(error) &&
        error.code === "WRONG_STATUS" &&
        error.details["reason"] === "CANCELLED"
    );
    expect(jobs.progress(job.id)).toMatchObject({
      state: "cancelled",
      slow: true,
    });
    const plain = jobs.start(db, DEMO);
    await plain.done;
  });

  test("keeps the progress of the last hundred finished jobs only", async () => {
    const db = demoDatabase();
    const jobs = createReportJobs();
    const started = Array.from({ length: 102 }, () =>
      jobs.start(db, DEMO, {}, { pageSize: 2000 })
    );
    await Promise.all(started.map((job) => job.done));
    // Each finished job trims when it ends; the last trim keeps a hundred.
    expect(jobs.progress(started[0]?.id as string)).toBeUndefined();
    expect(jobs.progress(started[1]?.id as string)).toBeUndefined();
    expect(jobs.progress(started[101]?.id as string)?.state).toBe("done");
  });
});

describe("readConsolidatedReport", () => {
  const [first, second, third] = [
    demoDatabase(ITEMS.slice(0, 3)),
    demoDatabase(ITEMS.slice(3)),
    demoDatabase([]),
  ];
  const companies = [
    { id: "c1", name: "Merkez A.Ş.", db: first },
    { id: "c2", name: "Şube Ltd.", db: second },
    { id: "c3", name: "Boş Ltd.", db: third },
  ];

  test("reads each file on its own and puts the rows together company after company", () => {
    const reading = readConsolidatedReport(companies, DEMO, {}, COST);
    expect(reading.total).toBe(ITEMS.length);
    const rows = [...reading.pages()].flat();
    expect(rows.map((row) => row.key)).toEqual([
      "c1:02",
      "c1:03",
      "c1:01",
      "c2:06",
      "c2:05",
      "c2:04",
      "c2:07",
    ]);
    expect(rows[0]?.values).toMatchObject({
      name: "Çay",
      company_name: "Merkez A.Ş.",
      company_id: "c1",
    });
    expect(reading.companies.map(({ id, total }) => ({ id, total }))).toEqual([
      { id: "c1", total: 3 },
      { id: "c2", total: 4 },
      { id: "c3", total: 0 },
    ]);
    // Kilograms and pieces, lira and dollars: never one total, but one each across companies.
    expect(reading.totals).toEqual({
      qty: {
        value: null,
        mixed: true,
        parts: [
          { value: 450_000, unit: "adet", decimals: 0 },
          { value: 230_000, unit: "kg", decimals: 3 },
        ],
      },
      value: {
        value: null,
        mixed: true,
        parts: [
          { value: 598_310, currency: "TRY" },
          { value: 1_200, currency: "USD" },
        ],
      },
    });
    // The consolidated definition writes the rows to a file with the company first.
    const csv = new TextDecoder().decode(
      writeReport(consolidatedDefinition(DEMO), reading, {
        format: "csv",
        granted: ["cost"],
        selected: ["company_name", "code", "qty"],
      })
    );
    expect(csv).toContain("Firma");
    expect(csv).toContain("Şube Ltd.");
  });

  test("adds up totals in one currency and unit across companies, at the largest decimals", () => {
    const kg = ITEMS.filter(
      (item) => item.unit === "kg" && item.currency === "TRY"
    );
    const reading = readConsolidatedReport(
      [
        { id: "a", name: "A", db: demoDatabase(kg.slice(0, 1)) },
        { id: "b", name: "B", db: demoDatabase(kg.slice(1)) },
        { id: "e", name: "E", db: demoDatabase([]) },
      ],
      DEMO,
      {},
      COST
    );
    expect(reading.totals).toEqual({
      qty: {
        value: kg.reduce((sum, item) => sum + item.qty, 0),
        mixed: false,
        unit: "kg",
        decimals: 3,
      },
      value: {
        value: kg.reduce((sum, item) => sum + item.value, 0),
        mixed: false,
        currency: "TRY",
      },
    });
    // One company in dollars, the other in lira: a total each.
    const usd = ITEMS.filter((item) => item.currency === "USD");
    expect(
      readConsolidatedReport(
        [
          { id: "a", name: "A", db: demoDatabase(kg) },
          { id: "b", name: "B", db: demoDatabase(usd) },
        ],
        DEMO,
        {},
        COST
      ).totals["value"]
    ).toEqual({
      value: null,
      mixed: true,
      parts: [
        {
          value: kg.reduce((sum, item) => sum + item.value, 0),
          currency: "TRY",
        },
        {
          value: usd.reduce((sum, item) => sum + item.value, 0),
          currency: "USD",
        },
      ],
    });
  });

  test("a total past what JavaScript holds exactly across companies is a ReportError", () => {
    const big = (id: string) => ({
      ...ITEMS[0]!,
      id,
      value: 2 ** 52,
    });
    const reading = () =>
      readConsolidatedReport(
        [
          { id: "a", name: "A", db: demoDatabase([big("1")]) },
          { id: "b", name: "B", db: demoDatabase([big("2")]) },
        ],
        DEMO,
        {},
        COST
      );
    const refusal = expect.objectContaining({
      code: "BLOCKED",
      details: { reason: "TOTAL_OVERFLOW" },
    }) as Error;
    expect(reading).toThrow(refusal);
    // One currency's own sum over the companies overflows beside another.
    const dollar = { ...ITEMS[4]!, id: "9" };
    expect(() =>
      readConsolidatedReport(
        [
          { id: "a", name: "A", db: demoDatabase([big("1"), dollar]) },
          { id: "b", name: "B", db: demoDatabase([big("2")]) },
        ],
        DEMO,
        {},
        COST
      )
    ).toThrow(refusal);
  });

  test("a company whose own total cannot be split leaves the combined one mixed", () => {
    const none = { ...ITEMS[0]!, id: "9", currency: "" as "TRY" };
    const { totals } = readConsolidatedReport(
      [
        { id: "a", name: "A", db: demoDatabase([ITEMS[0]!, none]) },
        { id: "b", name: "B", db: demoDatabase([ITEMS[4]!]) },
      ],
      DEMO,
      {},
      COST
    );
    expect(totals["value"]).toEqual({ value: null, mixed: true });
  });

  test("no companies, only empty ones, and a company given twice", () => {
    expect(readConsolidatedReport([], DEMO)).toMatchObject({
      total: 0,
      totals: {},
      companies: [],
    });
    const empty = readConsolidatedReport(
      [{ id: "e", name: "E", db: third }],
      DEMO,
      {},
      { ...COST, timeZone: "UTC", pageSize: 10 }
    );
    expect(empty.totals["value"]).toEqual({ value: 0, mixed: false });
    expect([...empty.pages()]).toEqual([]);
    expect(() =>
      readConsolidatedReport(
        [companies[0]!, { ...companies[1]!, id: "c1" }],
        DEMO
      )
    ).toThrow("a company is given twice");
  });
});

describe("runDashboardTiles", () => {
  const db = demoDatabase();
  const VALUE = defineDashboardTile({
    id: "stock.value",
    title: "Stok değeri",
    kind: "value",
    restricted: "cost",
    source:
      "SELECT currency, SUM(value) AS value FROM demo_stock GROUP BY currency ORDER BY currency",
    columns: [
      {
        key: "value",
        label: "Değer",
        kind: "money",
        currency: { field: "currency" },
      },
    ],
  });
  const LIST = defineDashboardTile({
    id: "stock.expiring",
    title: "Süresi yaklaşanlar",
    kind: "list",
    source: (values) => ({
      sql: "SELECT id, name, expires_on FROM demo_stock WHERE expires_on <= ? ORDER BY expires_on, id;",
      params: [values["today"] as string],
    }),
    rowKey: "id",
    columns: [
      { key: "name", label: "Ürün", kind: "text" },
      { key: "expires_on", label: "Son gün", kind: "date" },
    ],
    limit: 2,
  });
  const SERIES = defineDashboardTile({
    id: "stock.by-warehouse",
    title: "Depoya göre",
    kind: "series",
    source:
      "SELECT warehouse, COUNT(*) AS items FROM demo_stock GROUP BY warehouse ORDER BY warehouse",
    columns: [
      { key: "warehouse", label: "Depo", kind: "text" },
      { key: "items", label: "Kalem", kind: "integer" },
    ],
  });

  test("reads each tile the user may see, in order, with a row per currency", () => {
    const results = runDashboardTiles(db, [VALUE, LIST, SERIES], {
      granted: ["cost"],
      values: { today: "2026-12-01" },
    });
    expect(results).toEqual([
      {
        id: "stock.value",
        status: "ok",
        rows: [
          { key: "0", values: { value: 598_310, currency: "TRY" } },
          { key: "1", values: { value: 1_200, currency: "USD" } },
        ],
        more: false,
      },
      {
        id: "stock.expiring",
        status: "ok",
        rows: [
          { key: "06", values: { name: "Ekmek", expires_on: "2026-11-13" } },
          { key: "04", values: { name: "ıspanak", expires_on: "2026-11-20" } },
        ],
        more: true,
      },
      {
        id: "stock.by-warehouse",
        status: "ok",
        rows: [
          { key: "0", values: { warehouse: "Ankara", items: 3 } },
          { key: "1", values: { warehouse: "İstanbul", items: 4 } },
        ],
        more: false,
      },
    ]);
    // Without the permission the value tile is left out; without values the list reads none.
    expect(
      runDashboardTiles(db, [VALUE, SERIES]).map((each) => each.id)
    ).toEqual(["stock.by-warehouse"]);
  });

  test("a failing tile says why and leaves the others be", () => {
    const broken = [
      defineDashboardTile({
        ...SERIES,
        id: "sql",
        source: "SELECT nope FROM nowhere",
      }),
      defineDashboardTile({
        ...SERIES,
        id: "empty",
        source: () => ({ sql: " " }),
      }),
      defineDashboardTile({
        ...SERIES,
        id: "params",
        source: () => ({ sql: "SELECT 1", params: [{}] as never }),
      }),
      defineDashboardTile({
        ...SERIES,
        id: "refused",
        source: () => {
          throw reportError(REPORT_TEXTS, "RESTRICTED");
        },
      }),
      defineDashboardTile({
        ...SERIES,
        id: "thrown",
        source: () => {
          throw "kapalı" as unknown as Error;
        },
      }),
      defineDashboardTile({
        ...SERIES,
        id: "kind",
        source: "SELECT 'x' AS warehouse, 1.5 AS items",
      }),
    ];
    const results = runDashboardTiles(db, [...broken, SERIES]);
    expect(results.map((each) => each.status)).toEqual([
      "failed",
      "failed",
      "failed",
      "failed",
      "failed",
      "failed",
      "ok",
    ]);
    expect(results[0]).toMatchObject({
      message: expect.stringContaining("nowhere") as string,
    });
    expect(results[0]).not.toHaveProperty("code");
    expect(results[1]).toMatchObject({
      message: 'tile "empty": the source gave no SQL',
    });
    expect(results[2]).toMatchObject({
      message:
        'tile "params": the source\'s parameters are text, numbers or null',
    });
    expect(results[3]).toMatchObject({
      code: "FORBIDDEN",
      message: "Bu bilgiyi görme yetkiniz yok.",
    });
    expect(results[4]).toMatchObject({ message: "kapalı" });
    expect(results[5]).toMatchObject({
      message: expect.stringContaining("not a safe integer") as string,
    });
  });

  test("a definition-less report shape still runs through the same runner", () => {
    // The tile's own row key, and a source with parameters but none given.
    const tile = defineDashboardTile({
      id: "codes",
      title: "Kodlar",
      kind: "list",
      source: () => ({ sql: "SELECT id, code FROM demo_stock ORDER BY id" }),
      rowKey: "id",
      columns: [{ key: "code", label: "Kod", kind: "code" }],
    });
    const [result] = runDashboardTiles(db, [tile]);
    expect(result).toMatchObject({ status: "ok", more: true });
    expect(defineReport).toBeTypeOf("function");
  });
});
