import { mergeTexts } from "@handijitcom/app-kit";
import { describe, expect, test } from "vitest";

import {
  checkPreset,
  defineReport,
  isReportError,
  presetRequest,
  REPORT_TEXTS,
  resolvePresetFilters,
  toPresetFilters,
} from "../../lib/index";
import { reasonOf } from "../support/refusal";
import type { ReportPreset } from "../../lib/index";
import { DEMO } from "../support/demo";

/** A report with guarded parts: a cost column, a filter and a grouping on it. */
const GUARDED = defineReport({
  id: "guarded",
  title: "Maliyet",
  source: "SELECT id, name, name_sort, cost, supplier FROM t",
  rowKey: "id",
  columns: [
    { key: "name", label: "Ürün", kind: "text", sort: "name_sort" },
    { key: "supplier", label: "Tedarikçi", kind: "text", restricted: "cost" },
    {
      key: "cost",
      label: "Maliyet",
      kind: "money",
      total: "sum",
      restricted: "cost",
    },
  ],
  filters: [
    {
      key: "min_cost",
      label: "En az maliyet",
      type: "number",
      column: "cost",
      restricted: "cost",
    },
  ],
  groupings: [
    { key: "supplier", label: "Tedarikçiye göre", columns: ["supplier"] },
  ],
});

/** The ReportError code (and field) a call refuses with. */
const refusal = (work: () => unknown): { code: string; field?: string } => {
  try {
    work();
  } catch (error) {
    if (!isReportError(error)) throw error;
    const [field] = error.fields;
    return {
      // The refusal's name; its code is the ORTAK §10 one it maps to.
      code: reasonOf(error),
      ...(field === undefined ? {} : { field: field.field }),
    };
  }
  throw new Error("expected a refusal");
};

describe("toPresetFilters", () => {
  test("keeps a period that is a quick period of today as that quick period", () => {
    const today = "2026-11-14";
    expect(
      toPresetFilters(
        DEMO,
        {
          expiry: { from: "2026-11-01", to: today },
          counted: { from: "2026-11-08", to: today },
          warehouse: "a",
          query: "",
          code: null,
        },
        today
      )
    ).toEqual({
      expiry: { quick: "month" },
      counted: { quick: "last7" },
      warehouse: "a",
    });
  });

  test("keeps a period of its own days, and a quick period the filter does not offer, as days", () => {
    const today = "2026-11-14";
    // `counted` offers today, last7, all and custom: a month is its own days there.
    expect(
      toPresetFilters(
        DEMO,
        {
          expiry: { from: "2026-10-02", to: "2026-10-31" },
          counted: { from: "2026-11-01", to: today },
        },
        today
      )
    ).toEqual({
      expiry: { from: "2026-10-02", to: "2026-10-31" },
      counted: { from: "2026-11-01", to: today },
    });
  });

  test("keeps last month as it, and what a filter offered before 1.9 as a period that moves", () => {
    const today = "2026-11-14";
    const kept = (from: string, to: string, key = "expiry") =>
      toPresetFilters(DEMO, { [key]: { from, to } }, today)[key];
    expect(kept("2026-10-01", "2026-10-31")).toEqual({ quick: "lastMonth" });
    expect(kept("2026-10-16", today)).toEqual({ quick: "last30" });
    // `counted` names its periods: thirty days are days there.
    const days = { from: "2026-10-16", to: today };
    expect(kept(days.from, days.to, "counted")).toEqual(days);
  });

  test("never keeps an open period as a quick period: 'all' is no period at all", () => {
    expect(
      toPresetFilters(DEMO, { expiry: { from: null, to: null } }, "2026-11-14")
    ).toEqual({ expiry: { from: null, to: null } });
  });

  test("a report without filters keeps nothing", () => {
    expect(toPresetFilters(GUARDED, { name: "x" }, "2026-11-14")).toEqual({});
    expect(
      toPresetFilters(
        { ...GUARDED, filters: undefined },
        { min_cost: 1 },
        "2026-11-14"
      )
    ).toEqual({});
  });
});

describe("resolvePresetFilters and presetRequest", () => {
  test("works a quick period out on the day it is applied, at month and year ends", () => {
    const filters = {
      expiry: { quick: "month" },
      counted: { quick: "year" },
      warehouse: "i",
    } as const;
    expect(resolvePresetFilters(filters, "2026-12-31")).toEqual({
      expiry: { from: "2026-12-01", to: "2026-12-31" },
      counted: { from: "2026-01-01", to: "2026-12-31" },
      warehouse: "i",
    });
    // The first day of a month: the month so far is that one day.
    expect(resolvePresetFilters(filters, "2027-01-01")).toMatchObject({
      expiry: { from: "2027-01-01", to: "2027-01-01" },
      counted: { from: "2027-01-01", to: "2027-01-01" },
    });
    // A leap day.
    expect(
      resolvePresetFilters({ expiry: { quick: "last7" } }, "2028-02-29")
    ).toEqual({ expiry: { from: "2028-02-23", to: "2028-02-29" } });
  });

  test("gives the request and the columns; the grouping only when the preset names one", () => {
    const preset: ReportPreset = {
      filters: { expiry: { quick: "today" } },
      columns: ["code", "qty"],
      grouping: "warehouse",
    };
    expect(presetRequest(preset, "2026-11-14")).toEqual({
      request: {
        filters: { expiry: { from: "2026-11-14", to: "2026-11-14" } },
        grouping: "warehouse",
      },
      columns: ["code", "qty"],
    });
    expect(
      presetRequest(
        { filters: {}, columns: null, grouping: null },
        "2026-11-14"
      ).request
    ).toEqual({ filters: {}, grouping: null });
    expect(presetRequest({ filters: {}, columns: null }, "2026-11-14")).toEqual(
      { request: { filters: {} }, columns: null }
    );
  });
});

describe("checkPreset", () => {
  test("returns what is kept: values, quick periods, columns and the grouping", () => {
    expect(
      checkPreset(DEMO, {
        filters: {
          expiry: { quick: "last30" },
          warehouse: "a",
          min_qty: 0,
          active: null,
        },
        columns: ["code", "name"],
        grouping: "warehouse",
      })
    ).toEqual({
      filters: { expiry: { quick: "last30" }, warehouse: "a", min_qty: 0 },
      columns: ["code", "name"],
      grouping: "warehouse",
    });
    expect(checkPreset(DEMO, { filters: {} })).toEqual({
      filters: {},
      columns: null,
    });
    expect(checkPreset(DEMO, { columns: null, grouping: null })).toEqual({
      filters: {},
      columns: null,
      grouping: null,
    });
  });

  test("refuses what is not a preset, an unknown filter and a value the filter does not take", () => {
    expect(refusal(() => checkPreset(DEMO, null))).toEqual({
      code: "INVALID_REQUEST",
    });
    expect(refusal(() => checkPreset(DEMO, { filters: [] }))).toEqual({
      code: "INVALID_REQUEST",
    });
    expect(refusal(() => checkPreset(DEMO, { filters: { nope: 1 } }))).toEqual({
      code: "INVALID_REQUEST",
      field: "nope",
    });
    expect(
      refusal(() => checkPreset(DEMO, { filters: { min_qty: 1.5 } }))
    ).toEqual({ code: "INVALID_FILTER", field: "min_qty" });
    expect(
      refusal(() =>
        checkPreset(DEMO, {
          filters: { expiry: { from: "2026-11-30", to: "2026-11-01" } },
        })
      )
    ).toEqual({ code: "INVALID_FILTER", field: "expiry" });
  });

  test("takes a quick period only on a period, with both ends, and nothing else in it", () => {
    for (const value of [
      { quick: "custom" },
      { quick: "all" },
      { quick: "decade" },
      { quick: "month", from: "2026-11-01" },
    ])
      expect(
        refusal(() => checkPreset(DEMO, { filters: { expiry: value } }))
      ).toEqual({ code: "INVALID_FILTER", field: "expiry" });
    expect(
      refusal(() =>
        checkPreset(DEMO, { filters: { warehouse: { quick: "month" } } })
      )
    ).toEqual({ code: "INVALID_FILTER", field: "warehouse" });
  });

  test("refuses unknown, repeated or no columns, and an unknown grouping", () => {
    for (const columns of [["nope"], ["code", "code"], [], "code"])
      expect(refusal(() => checkPreset(DEMO, { columns }))).toEqual({
        code: "INVALID_REQUEST",
        field: "columns",
      });
    expect(refusal(() => checkPreset(DEMO, { grouping: "nope" }))).toEqual({
      code: "INVALID_GROUPING",
      field: "grouping",
    });
    expect(refusal(() => checkPreset(GUARDED, { grouping: 3 }))).toEqual({
      code: "INVALID_GROUPING",
      field: "grouping",
    });
  });

  test("saves nothing guarded for a user without the permission", () => {
    expect(
      refusal(() => checkPreset(GUARDED, { filters: { min_cost: 100 } }))
    ).toEqual({ code: "RESTRICTED", field: "min_cost" });
    expect(
      refusal(() => checkPreset(GUARDED, { columns: ["name", "cost"] }))
    ).toEqual({ code: "RESTRICTED", field: "columns" });
    expect(
      refusal(() => checkPreset(GUARDED, { grouping: "supplier" }))
    ).toEqual({ code: "RESTRICTED", field: "grouping" });
    const whole = defineReport({ ...GUARDED, restricted: "cost" });
    expect(refusal(() => checkPreset(whole, {}))).toEqual({
      code: "RESTRICTED",
    });
    // With the permission all of it is kept.
    expect(
      checkPreset(
        whole,
        {
          filters: { min_cost: 100 },
          columns: ["name", "cost"],
          grouping: "supplier",
        },
        { granted: ["cost"] }
      )
    ).toEqual({
      filters: { min_cost: 100 },
      columns: ["name", "cost"],
      grouping: "supplier",
    });
    // A guarded filter without a value saves nothing guarded.
    expect(checkPreset(GUARDED, { filters: { min_cost: null } })).toEqual({
      filters: {},
      columns: null,
    });
  });

  test("speaks the program's words", () => {
    const texts = mergeTexts(REPORT_TEXTS, {
      errors: { INVALID_FILTER: "{label} hatalı" },
    });
    expect(() =>
      checkPreset(DEMO, { filters: { min_qty: "x" } }, { texts })
    ).toThrow("En az miktar hatalı");
  });
});
