import { mergeTexts } from "@handijitcom/app-kit";
import { describe, expect, test } from "vitest";

import {
  COMPANY_COLUMN,
  COMPANY_FIELD,
  consolidatedDefinition,
  defineDashboardTile,
  defineReport,
  EXPORT_FORMATS,
  exportFileName,
  MAX_TILE_ROWS,
  REPORT_TEXTS,
  tileLimit,
  visibleTiles,
} from "../../lib/index";
import type { DashboardTile } from "../../lib/index";
import { DEMO } from "../support/demo";

const VALUE: DashboardTile = {
  id: "collection.today",
  title: "Bugünkü tahsilat",
  kind: "value",
  source: "SELECT amount, currency FROM t",
  columns: [
    {
      key: "amount",
      label: "Tutar",
      kind: "money",
      currency: { field: "currency" },
    },
  ],
};

const tile = (patch: Record<string, unknown>): DashboardTile =>
  ({ ...VALUE, ...patch }) as DashboardTile;

describe("defineDashboardTile", () => {
  test("returns a tile unchanged and knows each kind's limit", () => {
    expect(defineDashboardTile(VALUE)).toBe(VALUE);
    expect(tileLimit(VALUE)).toBe(12);
    const list = defineDashboardTile({
      id: "sessions.today",
      title: "Bugünkü seanslar",
      kind: "list",
      source: () => ({ sql: "SELECT id, name FROM s" }),
      rowKey: "id",
      columns: [{ key: "name", label: "Seans", kind: "text" }],
      restricted: "schedule.read",
      link: "schedule",
      description: "Saat sırasıyla",
    });
    expect(tileLimit(list)).toBe(5);
    const series = defineDashboardTile({
      id: "sales.month",
      title: "Aylık satış",
      kind: "series",
      source: "SELECT month, total FROM m",
      columns: [
        { key: "month", label: "Ay", kind: "text" },
        { key: "total", label: "Satış", kind: "money" },
      ],
      limit: MAX_TILE_ROWS,
    });
    expect(tileLimit(series)).toBe(400);
    expect(tileLimit(tile({ kind: "series" }))).toBe(60);
  });

  test("names the tile and the part of a mistake", () => {
    const wrong: [Record<string, unknown>, string][] = [
      [{ title: " " }, "a tile needs a title"],
      [{ kind: "chart" }, 'the kind is "value", "list" or "series"'],
      [{ source: "" }, "the source is a SELECT statement"],
      [{ restricted: "" }, "restricted names a permission"],
      [{ link: "" }, "the link names a route"],
      [{ columns: [] }, "a tile needs at least one column"],
      [
        { columns: [{ key: "Amount", label: "x", kind: "money" }] },
        'defineDashboardTile("collection.today"): a column key must be',
      ],
      [
        {
          kind: "list",
          columns: [
            { key: "a", label: "A", kind: "text" },
            { key: "a", label: "B", kind: "text" },
          ],
        },
        'two columns are named "a"',
      ],
      [
        {
          kind: "list",
          columns: [
            { key: "a", label: "A", kind: "money", restricted: "cost" },
          ],
        },
        "a tile is guarded whole",
      ],
      [
        { columns: [{ key: "a", label: "A", kind: "text" }] },
        "a value tile has one numeric column",
      ],
      [
        {
          columns: [
            { key: "a", label: "A", kind: "money" },
            { key: "b", label: "B", kind: "money" },
          ],
        },
        "a value tile has one numeric column",
      ],
      [
        { kind: "series", columns: [{ key: "a", label: "A", kind: "text" }] },
        "a series tile has a label column and a numeric column",
      ],
      [
        {
          kind: "series",
          columns: [
            { key: "a", label: "A", kind: "money" },
            { key: "b", label: "B", kind: "money" },
          ],
        },
        "a series tile has a label column and a numeric column",
      ],
      [
        {
          kind: "series",
          columns: [
            { key: "a", label: "A", kind: "date" },
            { key: "b", label: "B", kind: "text" },
          ],
        },
        "a series tile has a label column and a numeric column",
      ],
      [{ rowKey: "Id" }, "the row key must be"],
      [{ limit: 0 }, "the limit is 1 to 400 rows"],
      [{ limit: 401 }, "the limit is 1 to 400 rows"],
      [{ limit: 2.5 }, "the limit is 1 to 400 rows"],
    ];
    for (const [patch, message] of wrong)
      expect(() => defineDashboardTile(tile(patch))).toThrow(message);
    expect(() => defineDashboardTile(tile({ id: "" }))).toThrow(
      "defineDashboardTile: a tile needs an id"
    );
    expect(() => defineDashboardTile(null as unknown as DashboardTile)).toThrow(
      "a tile needs an id"
    );
    expect(() => defineDashboardTile(tile({ title: "" }))).toThrow(
      'defineDashboardTile("collection.today"): a tile needs a title'
    );
  });

  test("leaves out the tiles the user may not see, keeping the order", () => {
    const guarded = tile({ id: "debt", restricted: "finance.read" });
    const open = tile({ id: "open" });
    expect(visibleTiles([guarded, open], [])).toEqual([open]);
    expect(
      visibleTiles([guarded, open], ["finance.read"]).map((each) => each.id)
    ).toEqual(["debt", "open"]);
  });
});

describe("consolidatedDefinition", () => {
  test("puts the company first and its id among the fields", () => {
    const definition = consolidatedDefinition(DEMO);
    expect(definition.columns[0]).toEqual({
      key: COMPANY_COLUMN,
      label: "Firma",
      kind: "text",
    });
    expect(definition.columns.slice(1)).toEqual(DEMO.columns);
    expect(definition.fields).toEqual(["warehouse_id", COMPANY_FIELD]);
    const bare = defineReport({
      id: "bare",
      title: "Yalın",
      source: "SELECT id FROM t",
      rowKey: "id",
      columns: [{ key: "id", label: "No", kind: "code" }],
    });
    const texts = mergeTexts(REPORT_TEXTS, { values: { company: "Şirket" } });
    const made = consolidatedDefinition(bare, texts);
    expect(made.columns[0]?.label).toBe("Şirket");
    expect(made.fields).toEqual([COMPANY_FIELD]);
  });

  test("refuses a report that already has the company's names", () => {
    expect(() =>
      consolidatedDefinition(
        defineReport({
          ...DEMO,
          columns: [
            ...DEMO.columns,
            { key: "company_name", label: "F", kind: "text" },
          ],
        })
      )
    ).toThrow('"company_name" and "company_id"');
    expect(() =>
      consolidatedDefinition(defineReport({ ...DEMO, fields: ["company_id"] }))
    ).toThrow("consolidated report's own");
  });
});

describe("exportFileName", () => {
  test("is the title, the company's day and minute and the extension", () => {
    expect(EXPORT_FORMATS).toEqual(["xlsx", "csv", "pdf"]);
    // 06:30 UTC is 09:30 in Istanbul (UTC+3 all year).
    expect(
      exportFileName("Stok durumu", "2026-11-14T06:30:00.000Z", "xlsx")
    ).toBe("Stok durumu 2026-11-14 0930.xlsx");
    // Past midnight in Istanbul, still the previous day in UTC.
    expect(exportFileName("Kasa", "2026-12-31T21:05:59.000Z", "pdf")).toBe(
      "Kasa 2027-01-01 0005.pdf"
    );
    expect(
      exportFileName("Kasa", "2026-12-31T21:05:59.000Z", "csv", "UTC")
    ).toBe("Kasa 2026-12-31 2105.csv");
  });

  test("makes a title safe on every system", () => {
    expect(
      exportFileName(
        '  Alış/Satış: "KDV" <özet>?*|\\\u0007 ',
        "2026-11-14T06:30:00.000Z",
        "csv"
      )
    ).toBe("Alış-Satış- -KDV- -özet------ 2026-11-14 0930.csv");
    expect(exportFileName("...", "2026-11-14T06:30:00.000Z", "csv")).toBe(
      "Rapor 2026-11-14 0930.csv"
    );
    expect(exportFileName("Rapor.", "2026-11-14T06:30:00.000Z", "csv")).toBe(
      "Rapor 2026-11-14 0930.csv"
    );
    const long = exportFileName(
      "a".repeat(300),
      "2026-11-14T06:30:00.000Z",
      "csv"
    );
    expect(long).toBe(`${"a".repeat(100)} 2026-11-14 0930.csv`);
  });
});
