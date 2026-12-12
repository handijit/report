import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { searchText } from "@handijitcom/data";
import { sortKeyTr } from "@handijitcom/tr";
import { describe, expect, test } from "vitest";

import { defineReport } from "../lib/index";
import { renderReportDocument, toReportDocument } from "../lib/print";
import { writeReport } from "../lib/sheet";
import { readReport, runReport } from "../lib/sqlite";

// The README's quick start, run as written there: its definition is read out of the README.
const README = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const block = README.slice(README.indexOf("const STOCK = defineReport({"));
const code = block.slice("const STOCK = ".length, block.indexOf("});") + 2);

describe("the README", () => {
  test("quick start: a balance per warehouse, paged, totalled, written and printed", () => {
    const STOCK = defineReport(
      new Function("defineReport", `return ${code};`)(
        defineReport
      ) as Parameters<typeof defineReport>[0]
    );
    const db = new DatabaseSync(":memory:");
    db.exec(`
      CREATE TABLE product_unit (id TEXT PRIMARY KEY, symbol TEXT, decimals INTEGER);
      CREATE TABLE product_product (id TEXT PRIMARY KEY, code TEXT, name TEXT, name_sort TEXT, search TEXT, unit_id TEXT);
      CREATE TABLE stock_warehouse (id TEXT PRIMARY KEY, name TEXT);
      CREATE TABLE stock_balance (id TEXT PRIMARY KEY, product_id TEXT, warehouse_id TEXT, qty INTEGER, value INTEGER);
      INSERT INTO product_unit VALUES ('u', 'adet', 0);
      INSERT INTO stock_warehouse VALUES ('w1', 'Merkez'), ('w2', 'Şube');
    `);
    const product = db.prepare(
      "INSERT INTO product_product VALUES (?, ?, ?, ?, ?, 'u')"
    );
    for (const [id, name] of [
      ["p1", "Şişe"],
      ["p2", "Kapak"],
    ] as const)
      product.run(
        id,
        id.toUpperCase(),
        name,
        sortKeyTr(name),
        searchText(id, name)
      );
    db.exec(
      `INSERT INTO stock_balance VALUES ('b1', 'p1', 'w1', 20000, 5000), ('b2', 'p1', 'w2', 10000, 2500), ('b3', 'p2', 'w1', 30000, 900)`
    );
    const granted = ["cost"];
    const page = runReport(
      db,
      STOCK,
      { filters: { query: "şişe" }, limit: 1 },
      { granted }
    );
    const next = runReport(
      db,
      STOCK,
      { filters: { query: "şişe" }, cursor: page.next },
      { granted }
    );
    expect([...page.rows, ...next.rows].map((row) => row.key)).toEqual([
      "b1",
      "b2",
    ]);
    expect(page.totals?.["value"]).toEqual({
      value: 7500,
      mixed: false,
      currency: "TRY",
    });
    const request = { filters: {} };
    const reading = readReport(db, STOCK, request, { granted });
    expect(
      writeReport(STOCK, reading, { format: "xlsx", granted, selected: null })
        .byteLength
    ).toBeGreaterThan(0);
    const printout = renderReportDocument(
      toReportDocument(
        STOCK,
        {
          rows: [...reading.pages()].flat(),
          total: reading.total,
          totals: reading.totals,
          filters: { values: request.filters },
          company: { name: "Han Ticaret" },
        },
        { granted }
      ),
      { stylesheet: "" }
    );
    expect(printout.html).toContain("Şişe");
  });
});
