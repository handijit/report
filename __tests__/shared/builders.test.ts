import { DatabaseSync } from "node:sqlite";

import { describe, expect, test } from "vitest";

import {
  defineReport,
  labelSql,
  localizeReport,
  periodDays,
  reportColumn,
  reportFilter,
  reportOutputItem,
} from "../../lib/index";

describe("the column and filter builders", () => {
  test("write the columns a definition takes, anything laid over them", () => {
    expect(reportColumn.money("net", "Matrah")).toEqual({
      key: "net",
      label: "Matrah",
      kind: "money",
      currency: { field: "currency" },
      total: "sum",
      sort: true,
    });
    expect(reportColumn.money("a", "A", { currency: "TRY" }).currency).toBe(
      "TRY"
    );
    expect(reportColumn.text("a", "A", { width: 28 })).toEqual({
      key: "a",
      label: "A",
      kind: "text",
      width: 28,
    });
    expect(reportColumn.integer("a", "A", "sum")).toMatchObject({
      total: "sum",
    });
    expect(reportColumn.integer("a", "A", "min")).toEqual({
      key: "a",
      label: "A",
      kind: "integer",
      sort: true,
      aggregate: "min",
    });
    expect(reportColumn.count("Kayıt").label).toBe("Kayıt");
  });

  test("write the filters, each accepted by defineReport", () => {
    expect(reportFilter.period("day")).toEqual({
      key: "period",
      label: "Dönem",
      type: "dateRange",
      column: "day",
    });
    expect(
      reportFilter.period("day", { label: "Vade", default: "month" })
    ).toMatchObject({ label: "Vade", default: "month" });
    expect(reportFilter.choice("type", "Tür")).toEqual({
      key: "type",
      label: "Tür",
      type: "choice",
    });
    expect(reportFilter.account()).toMatchObject({
      label: "Müşteri",
      column: "account_search",
    });
    // The period and the days a program copied until now (kombi-servis): the same filter.
    expect(reportFilter.sourcePeriod()).toEqual({
      key: "period",
      label: "Dönem",
      type: "dateRange",
      required: true,
      default: "month",
      quickRanges: [
        "today",
        "month",
        "lastMonth",
        "year",
        "lastYear",
        "custom",
      ],
    });
    expect(() =>
      defineReport({
        id: "r",
        title: "R",
        source: "SELECT 1 AS id",
        rowKey: "id",
        columns: [reportColumn.code("id", "No")],
        filters: [
          reportFilter.sourcePeriod(),
          reportFilter.asOf(),
          reportFilter.account(),
        ],
      })
    ).not.toThrow();
  });

  test("periodDays: both days, one open end as that day, no day a TypeError", () => {
    const both = { from: "2026-11-01", to: "2026-11-15" };
    expect(periodDays({ period: both })).toEqual(["2026-11-01", "2026-11-15"]);
    expect(periodDays({ gun: { ...both, to: null } }, "gun")).toEqual([
      "2026-11-01",
      "2026-11-01",
    ]);
    expect(periodDays({ period: { ...both, from: null } })).toEqual([
      "2026-11-15",
      "2026-11-15",
    ]);
    for (const period of [null, "2026-11-01", { from: null, to: null }])
      expect(() => periodDays({ period })).toThrow(/"period" has no day/);
  });

  test("labelSql writes labels, quotes in values and labels doubled, the unknown as it is", () => {
    const sql = labelSql("v", [
      { value: "a", label: "Usta'nın" },
      { value: "b'c", label: "B" },
    ]);
    const db = new DatabaseSync(":memory:");
    const read = db.prepare(`SELECT ${sql} AS label FROM (SELECT ? AS v)`);
    expect(["a", "b'c", "x", null].map((v) => read.get(v)?.["label"])).toEqual([
      "Usta'nın",
      "B",
      "x",
      null,
    ]);
  });
});

describe("localizeReport", () => {
  const base = {
    id: "r",
    title: "{object} listesi",
    rowKey: "id",
    columns: [reportColumn.text("label", "{object}")],
    filters: [
      reportFilter.choice("kind", "Tür", {
        options: [{ value: "a", label: "{object} işi" }],
      }),
    ],
  };
  const source = `SELECT '1' AS id, ${labelSql("'a'", [{ value: "a", label: "{object}" }])} AS label`;

  test("puts the words in titles, labels, choices and the labels the SQL writes", () => {
    // A quote is doubled in the SQL alone, and "$&" is two characters, never a pattern.
    const word = "Usta'nın $& aracı";
    const said = localizeReport({ ...base, source }, { "{object}": word });
    expect(said.title).toBe(`${word} listesi`);
    expect(said.columns[0]?.label).toBe(word);
    expect(said.filters[0]).toMatchObject({
      options: [{ value: "a", label: `${word} işi` }],
    });
    const db = new DatabaseSync(":memory:");
    expect(db.prepare(said.source).get()?.["label"]).toBe(word);
  });

  test("leaves a source function's parameters and other functions alone", () => {
    const normalize = (text: string): string => text;
    const said = localizeReport(
      {
        ...base,
        source: () => ({ sql: source, params: ["{object}"] }),
        filters: [{ key: "t", label: "T", type: "text" as const, normalize }],
      },
      { "{object}": "Araç" }
    );
    expect(said.source()).toEqual({
      sql: source.replaceAll("{object}", "Araç"),
      params: ["{object}"],
    });
    expect(said.filters[0]?.normalize).toBe(normalize);
  });
});

test("reportOutputItem asks for every row, in the format given", () => {
  const cursor = {
    sort: "",
    direction: "asc",
    grouping: null,
    value: null,
    key: "1",
  } as const;
  const state = { request: { filters: {}, cursor }, columns: ["code"] };
  expect(reportOutputItem("shop.r01", state)).toEqual({
    output: "report",
    record: "shop.r01",
    params: { request: { filters: {}, cursor: null }, columns: ["code"] },
  });
  expect(reportOutputItem("shop.r01", state, "csv").params["format"]).toBe(
    "csv"
  );
});
