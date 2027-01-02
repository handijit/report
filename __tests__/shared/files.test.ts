import { mergeTexts } from "@handijitcom/app-kit";
import { readXlsx } from "@handijitcom/data/sheet";
import { describe, expect, test } from "vitest";

import {
  defineReport,
  isReportError,
  REPORT_TEXTS,
  toReportTables,
  XLSX_MAX_ROWS,
} from "../../lib/index";
import type {
  ReportDefinition,
  ReportRow,
  ReportTotals,
} from "../../lib/index";
import { writeReport, writeReportFile } from "../../lib/sheet";
import type { ReportFileSystem } from "../../lib/sheet";
import { DEMO } from "../support/demo";
import { reasonOf } from "../support/refusal";

/** Every kind of cell, one row of each. */
const KINDS: ReportDefinition = defineReport({
  id: "kinds",
  title: "Türler",
  source: "SELECT * FROM t",
  rowKey: "id",
  columns: [
    { key: "text", label: "Metin", kind: "text", width: 20 },
    { key: "code", label: "Kod", kind: "code" },
    { key: "on", label: "Açık", kind: "boolean" },
    { key: "n", label: "Adet", kind: "integer", total: "sum" },
    { key: "lira", label: "Tutar", kind: "money", total: "sum" },
    { key: "yen", label: "Yen", kind: "money", currency: "JPY" },
    { key: "cur", label: "Para", kind: "text" },
    {
      key: "any",
      label: "Döviz",
      kind: "money",
      currency: { field: "cur" },
      total: "sum",
    },
    { key: "qty", label: "Miktar", kind: "quantity", total: "sum" },
    { key: "price", label: "Fiyat", kind: "price" },
    { key: "rate", label: "Kur", kind: "rate" },
    { key: "pct", label: "Oran", kind: "pct" },
    { key: "ppm", label: "Ppm", kind: "ppm" },
    { key: "s", label: "Ölçekli", kind: "scaled", scale: 3, total: "sum" },
    { key: "day", label: "Gün", kind: "date" },
    { key: "at", label: "An", kind: "instant" },
  ],
});

const ROW: ReportRow = {
  key: "1",
  values: {
    text: "Elma",
    code: 42,
    on: 1,
    n: 3,
    lira: 123_456,
    yen: 500,
    cur: "USD",
    any: 1_050,
    qty: 12_345,
    price: 1_234_567,
    rate: 34_123_456,
    pct: 1_850,
    ppm: 2_500,
    s: 1_234_567,
    day: "2026-11-14",
    at: "2026-11-14T06:30:15.250Z",
  },
};

const rowsOf = (rows: readonly ReportRow[]) => ({ pages: () => [rows] });

describe("toReportTables", () => {
  test("numbers as numbers from the exact decimal text, days as dates, instants as the company's wall clock", () => {
    const [table] = toReportTables(
      KINDS,
      rowsOf([
        ROW,
        {
          key: "2",
          values: { on: 0, cur: "", any: 5, day: "dün", at: "dün", text: 7 },
        },
      ]),
      {
        format: "xlsx",
        timeZone: "Europe/Istanbul",
      }
    );
    expect(table?.name).toBe("Türler");
    expect(table?.columns.map((column) => column.kind)).toEqual([
      "text",
      "text",
      "text",
      "integer",
      "money",
      "number",
      "text",
      "number",
      "number",
      "number",
      "number",
      "percent",
      "percent",
      "number",
      "date",
      "datetime",
    ]);
    expect(table?.columns[0]).toEqual({
      header: "Metin",
      kind: "text",
      width: 20,
    });
    expect(table?.rows[0]).toEqual([
      "Elma",
      "42",
      "Evet",
      3,
      1234.56,
      500,
      "USD",
      10.5,
      1.2345,
      123.4567,
      34.123456,
      0.185,
      0.0025,
      1234.567,
      new Date("2026-11-14T00:00:00.000Z"),
      new Date("2026-11-14T09:30:15.250Z"),
    ]);
    expect(table?.rows[1]).toEqual([
      "7",
      null,
      "Hayır",
      null,
      null,
      null,
      "",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "dün",
      "dün",
    ]);
  });

  test("a price that rounds is a whole number shown as money", () => {
    const price = { label: "Birim maliyet", kind: "price" } as const;
    const [table] = toReportTables(
      defineReport({
        ...KINDS,
        columns: [
          { ...price, key: "a", rounds: true },
          { ...price, key: "b", rounds: true, currency: "JPY" },
          { ...price, key: "c", rounds: true, decimals: 3 },
          { ...price, key: "d", rounds: true, currency: { field: "cur" } },
          { key: "cur", label: "Para", kind: "text" },
        ],
      }),
      rowsOf([
        {
          key: "1",
          values: {
            a: 8_851_830,
            b: 8_851_830,
            c: 8_851_830,
            d: 8_851_830,
            cur: "TRY",
          },
        },
      ]),
      { format: "xlsx" }
    );
    expect(table?.columns.map(({ kind }) => kind)).toEqual([
      "money",
      "number",
      "number",
      "number",
      "text",
    ]);
    expect(table?.rows[0]?.slice(0, 4)).toEqual([
      885.183, 885.183, 885.183, 885.183,
    ]);
  });

  test("the totals row last: a total as a number, a currency column naming its one currency", () => {
    const totals = {
      n: { value: 3, mixed: false },
      lira: { value: 123_456, mixed: false, currency: "TRY" },
      any: { value: 1_050, mixed: false, currency: "USD" },
      qty: { value: null, mixed: true },
      s: { value: 1_234_567, mixed: false },
    };
    const [table] = toReportTables(
      KINDS,
      { pages: () => [[ROW]], totals },
      { format: "csv" }
    );
    expect(table?.rows.at(-1)).toEqual([
      "Toplam",
      null,
      null,
      3,
      1234.56,
      null,
      "USD",
      10.5,
      null,
      null,
      null,
      null,
      null,
      1234.567,
      null,
      null,
    ]);
    // Two totals on one currency column that disagree leave it empty; the first cell says "Toplam"
    // only when it has no total of its own.
    const two = defineReport({
      ...KINDS,
      columns: [
        { key: "n", label: "Adet", kind: "integer", total: "sum" },
        { key: "cur", label: "Para", kind: "text" },
        {
          key: "a",
          label: "A",
          kind: "money",
          currency: { field: "cur" },
          total: "sum",
        },
        {
          key: "b",
          label: "B",
          kind: "money",
          currency: { field: "cur" },
          total: "sum",
        },
      ],
    });
    const [split] = toReportTables(
      two,
      {
        pages: () => [[{ key: "1", values: { n: 1, cur: "USD", a: 1, b: 1 } }]],
        totals: {
          n: { value: 1, mixed: false },
          a: { value: 1, mixed: false, currency: "USD" },
          b: { value: 1, mixed: false, currency: "EUR" },
        },
      },
      { format: "csv" }
    );
    expect(split?.rows.at(-1)).toEqual([1, null, 0.01, 0.01]);
    // No rows: no totals row; no totals: none either.
    expect(
      toReportTables(KINDS, { pages: () => [], totals }, { format: "csv" })[0]
        ?.rows
    ).toEqual([]);
    expect(
      toReportTables(KINDS, rowsOf([ROW]), { format: "csv" })[0]?.rows
    ).toHaveLength(1);
  });

  test("totals in several currencies or units take a row each, named where they are read", () => {
    const lira = { value: 123_456, currency: "TRY" };
    const usd = { value: 1_050, currency: "USD" };
    const mixed = { value: null, mixed: true };
    const last = (
      columns: ReportDefinition["columns"],
      totals: ReportTotals,
      count: number
    ) =>
      toReportTables(
        defineReport({ ...KINDS, fields: ["cur", "unit"], columns }),
        { pages: () => [[ROW]], totals },
        { format: "csv" }
      )[0]?.rows.slice(-count);
    const text = { key: "text", label: "Metin", kind: "text" } as const;
    const n = { key: "n", label: "n", kind: "integer", total: "sum" } as const;
    const cur = { key: "cur", label: "Para", kind: "text" } as const;
    const any = {
      key: "any",
      label: "Döviz",
      kind: "money",
      currency: { field: "cur" },
      total: "sum",
    } as const;
    const qty = {
      key: "qty",
      label: "Miktar",
      kind: "quantity",
      unit: { field: "unit" },
      total: "sum",
    } as const;
    const three = { value: 3, mixed: false };
    // The currency column names the row; a total in no currency stands once.
    expect(
      last(
        [text, n, cur, any],
        { n: three, any: { ...mixed, parts: [lira, usd] } },
        2
      )
    ).toEqual([
      ["Toplam", 3, "TRY", 1234.56],
      ["Toplam", null, "USD", 10.5],
    ]);
    // Without that column the first cell does; rows without a unit have none to name.
    expect(
      last(
        [text, any, qty],
        {
          any: { ...mixed, parts: [lira, usd] },
          qty: {
            ...mixed,
            parts: [
              { value: 10_000 },
              { value: 20_000, unit: "adet" },
              { value: 30_000, unit: "kg" },
            ],
          },
        },
        3
      )
    ).toEqual([
      ["Toplam (TL)", 1234.56, 1],
      ["Toplam (USD, adet)", 10.5, 2],
      ["Toplam (kg)", null, 3],
    ]);
  });

  test("Excel gets as many sheets as the rows need, each under its header; a CSV holds them all", () => {
    const rows = Array.from({ length: 5 }, (_, index) => ({
      key: String(index),
      values: {
        code: `K${String(index)}`,
        name: "x",
        qty: 1,
        unit: "kg",
        decimals: 0,
      },
    }));
    const source = {
      pages: () => [rows.slice(0, 2), rows.slice(2)],
      totals: { qty: { value: 5, mixed: false, unit: "kg", decimals: 0 } },
    };
    const sheets = toReportTables(DEMO, source, {
      format: "xlsx",
      maxSheetRows: 3,
      title: "Ç".repeat(40),
    });
    expect(sheets.map((sheet) => [sheet.name, sheet.rows.length])).toEqual([
      [`${"Ç".repeat(27)} (1)`, 2],
      [`${"Ç".repeat(27)} (2)`, 2],
      [`${"Ç".repeat(27)} (3)`, 2],
    ]);
    expect(
      toReportTables(DEMO, source, { format: "csv", maxSheetRows: 3 })
    ).toHaveLength(1);
    expect(toReportTables(DEMO, source, { format: "xlsx" })).toHaveLength(1);
    expect(XLSX_MAX_ROWS).toBe(1_048_576);
    expect(() =>
      toReportTables(DEMO, source, { format: "pdf" as "csv" })
    ).toThrow('the format is "xlsx" or "csv", received pdf');
    for (const maxSheetRows of [1, 1.5, XLSX_MAX_ROWS + 1])
      expect(() =>
        toReportTables(DEMO, source, { format: "xlsx", maxSheetRows })
      ).toThrow(RangeError);
  });

  test("only the columns the user may see and picked, under the grouping, in the program's words", () => {
    const [table] = toReportTables(DEMO, rowsOf([]), {
      format: "csv",
      grouping: "warehouse",
      texts: mergeTexts(REPORT_TEXTS, { values: { total: "Genel" } }),
    });
    expect(table?.columns.map((column) => column.header)).toEqual([
      "Depo",
      "Miktar",
    ]);
    const [picked] = toReportTables(DEMO, rowsOf([]), {
      format: "csv",
      granted: ["cost"],
      selected: ["value", "counted_at"],
    });
    expect(picked?.columns.map((column) => column.header)).toEqual([
      "Değer",
      "Sayım",
    ]);
  });
});

describe("writeReport", () => {
  test("a CSV the way Turkish Excel opens it: BOM, ';' between cells, ',' before decimals", () => {
    const bytes = writeReport(KINDS, rowsOf([ROW]), {
      format: "csv",
      now: new Date(0),
    });
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes.slice(3));
    const [header, row] = text.split(/\r?\n/);
    expect(header?.split(";").slice(0, 4)).toEqual([
      "Metin",
      "Kod",
      "Açık",
      "Adet",
    ]);
    expect(row).toContain(";1234,56;");
    expect(row).not.toContain("1234.56");
  });

  test("an Excel file whose cells read back as numbers", () => {
    const bytes = writeReport(KINDS, rowsOf([ROW]), {
      format: "xlsx",
      now: new Date(0),
    });
    const [sheet] = readXlsx(bytes, 10);
    expect(sheet?.rows[1]?.slice(3, 6)).toEqual([3, 1234.56, 500]);
    // The same rows give the same bytes.
    expect(
      writeReport(KINDS, rowsOf([ROW]), { format: "xlsx", now: new Date(0) })
    ).toEqual(bytes);
    expect(
      writeReport(KINDS, rowsOf([]), { format: "xlsx" }).byteLength
    ).toBeGreaterThan(100);
  });
});

test("a year is a number in the file, without a separator of its own", () => {
  const years = defineReport({
    id: "years",
    title: "Yıllar",
    source: "SELECT * FROM t",
    rowKey: "id",
    columns: [
      { key: "year", label: "Yıl", kind: "integer", grouping: false },
      { key: "n", label: "Adet", kind: "integer" },
    ],
  });
  const source = {
    pages: () => [[{ key: "1", values: { year: 2_024, n: 2_024 } }]],
  };
  const [table] = toReportTables(years, source, { format: "xlsx" });
  expect(table?.columns.map(({ kind }) => kind)).toEqual([
    undefined,
    "integer",
  ]);
  const [sheet] = readXlsx(
    writeReport(years, source, { format: "xlsx", now: new Date(0) }),
    10
  );
  expect(sheet?.rows[1]).toEqual([2_024, 2_024]);
});

describe("writeReportFile", () => {
  /** A folder in memory: `fail` is the code the next write fails with. */
  const memory = (taken: string[] = [], fail?: unknown) => {
    const files = new Map<string, Uint8Array>(
      taken.map((path) => [path, new Uint8Array()])
    );
    const fs: ReportFileSystem = {
      writeFileSync: (path, data) => {
        if (fail !== undefined) {
          files.set(path, data);
          throw fail;
        }
        if (files.has(path))
          throw Object.assign(new Error("exists"), { code: "EEXIST" });
        files.set(path, data);
      },
      unlinkSync: (path) => {
        if (!files.delete(path)) throw new Error("ENOENT");
      },
    };
    return { fs, files };
  };
  const bytes = new Uint8Array([1, 2, 3]);

  test("writes under the name, or the next free 'name (n)', with the folder's own separator", () => {
    const { fs, files } = memory(["/r/Stok.csv", "/r/Stok (2).csv"]);
    expect(writeReportFile(fs, "/r/", "Stok.csv", bytes)).toBe(
      "/r/Stok (3).csv"
    );
    expect(files.get("/r/Stok (3).csv")).toBe(bytes);
    expect(
      writeReportFile(memory().fs, "C:\\Raporlar\\", "a.xlsx", bytes)
    ).toBe("C:\\Raporlar\\a.xlsx");
    expect(writeReportFile(memory().fs, "\\\\sunucu\\pay", "a", bytes)).toBe(
      "\\\\sunucu\\pay\\a"
    );
    expect(
      writeReportFile(memory(["/r/.gizli"]).fs, "/r", ".gizli", bytes)
    ).toBe("/r/.gizli (2)");
  });

  test("a folder that cannot be written is a refusal with the system's reason; a cut file is removed", () => {
    const refusal = (work: () => unknown): string => {
      try {
        work();
      } catch (error) {
        if (!isReportError(error)) throw error;
        return `${reasonOf(error)}: ${error.message}`;
      }
      throw new Error("expected a refusal");
    };
    const full = memory(
      [],
      Object.assign(new Error("full"), { code: "ENOSPC" })
    );
    expect(refusal(() => writeReportFile(full.fs, "/r", "a.csv", bytes))).toBe(
      "WRITE_FAILED: Dosya “/r” klasörüne yazılamadı (ENOSPC)."
    );
    expect(full.files.size).toBe(0);
    expect(
      refusal(() =>
        writeReportFile(memory([], "boom").fs, "/r", "a.csv", bytes)
      )
    ).toContain("(UNKNOWN)");
    // Nothing made: the removal finds nothing and the refusal stands.
    const missing: ReportFileSystem = {
      writeFileSync: () => {
        throw Object.assign(new Error("no dir"), { code: "ENOENT" });
      },
      unlinkSync: () => {
        throw new Error("ENOENT");
      },
    };
    expect(
      refusal(() => writeReportFile(missing, "/yok", "a.csv", bytes))
    ).toContain("(ENOENT)");
    const crowded = memory([
      "/r/a.csv",
      ...Array.from(
        { length: 999 },
        (_, index) => `/r/a (${String(index + 2)}).csv`
      ),
    ]);
    expect(
      refusal(() =>
        writeReportFile(
          crowded.fs,
          "/r",
          "a.csv",
          bytes,
          mergeTexts(REPORT_TEXTS, { errors: { WRITE_FAILED: "{reason}" } })
        )
      )
    ).toBe("WRITE_FAILED: EEXIST");
  });
});
