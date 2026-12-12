import { mergeTexts } from "@handijitcom/app-kit";
import { isServiceError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { isReportError, REPORT_TEXTS } from "../../lib/index";
import { reasonOf } from "../support/refusal";
import { createSavedFilters } from "../../lib/sqlite";
import { ADMIN, AYSE, MEHMET, REGISTRY, setup } from "../support/store";

const make = (options: { managePermission?: string } = {}) => {
  const { db, context } = setup();
  return {
    db,
    filters: createSavedFilters(context, { report: REGISTRY.get, ...options }),
  };
};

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

describe("createSavedFilters", () => {
  test("saves the actor's own filter, a period kept as its quick period", () => {
    const { db, filters } = make();
    const saved = filters.save(
      {
        reportId: "demo.stock",
        name: "  Bu ayın ankara stoku ",
        filters: { expiry: { quick: "month" }, warehouse: "a" },
        columns: ["code", "name", "qty"],
        grouping: "warehouse",
      },
      AYSE
    );
    expect(saved).toMatchObject({
      version: 1,
      reportId: "demo.stock",
      name: "Bu ayın ankara stoku",
      ownerUserId: "ayse",
      preset: {
        filters: { expiry: { quick: "month" }, warehouse: "a" },
        columns: ["code", "name", "qty"],
        grouping: "warehouse",
      },
    });
    expect(saved.id).toHaveLength(36);
    expect(filters.get(saved.id, AYSE)).toEqual(saved);
    const row = db
      .prepare(
        "SELECT name_key, filters_json, columns_json, grouping_json, search FROM report_saved_filter"
      )
      .get();
    expect(row).toEqual({
      name_key: "BU AYIN ANKARA STOKU",
      filters_json: '{"expiry":{"quick":"month"},"warehouse":"a"}',
      columns_json: '["code","name","qty"]',
      grouping_json: '"warehouse"',
      search: expect.stringContaining("ankara") as string,
    });
  });

  test("keeps 'no grouping' apart from 'the report's default'", () => {
    const { db, filters } = make();
    const flat = filters.save(
      {
        reportId: "demo.stock",
        name: "Satır satır",
        filters: {},
        grouping: null,
      },
      AYSE
    );
    const plain = filters.save(
      { reportId: "demo.stock", name: "Varsayılan", filters: {} },
      AYSE
    );
    expect(flat.preset).toEqual({ filters: {}, columns: null, grouping: null });
    expect(plain.preset).toEqual({ filters: {}, columns: null });
    expect(
      db
        .prepare(
          "SELECT grouping_json, columns_json FROM report_saved_filter ORDER BY name"
        )
        .all()
    ).toEqual([
      { grouping_json: "null", columns_json: null },
      { grouping_json: null, columns_json: null },
    ]);
  });

  test("a name is unique per report, folded the Turkish way; a deleted one is free again", () => {
    const { filters } = make();
    const first = filters.save(
      { reportId: "demo.stock", name: "İstanbul", filters: {} },
      AYSE
    );
    expect(
      refusal(() =>
        filters.save(
          { reportId: "demo.stock", name: "istanbul", filters: {} },
          MEHMET
        )
      )
    ).toEqual({ code: "NAME_TAKEN", field: "name" });
    // Another report may use it.
    expect(
      filters.save(
        { reportId: "demo.costs", name: "İstanbul", filters: {} },
        ADMIN
      ).name
    ).toBe("İstanbul");
    filters.remove(first.id, first.version, AYSE);
    expect(filters.get(first.id, AYSE)).toBeUndefined();
    expect(
      filters.save(
        { reportId: "demo.stock", name: "İSTANBUL", filters: {} },
        AYSE
      ).name
    ).toBe("İSTANBUL");
  });

  test("refuses an empty name, an unknown report and a preset the report does not take", () => {
    const { filters } = make();
    expect(
      refusal(() =>
        filters.save({ reportId: "demo.stock", name: " ", filters: {} }, AYSE)
      )
    ).toEqual({ code: "NAME_REQUIRED", field: "name" });
    expect(
      refusal(() =>
        filters.save(
          { reportId: "demo.stock", name: 5 as unknown as string, filters: {} },
          AYSE
        )
      )
    ).toEqual({ code: "NAME_REQUIRED", field: "name" });
    expect(
      refusal(() =>
        filters.save({ reportId: "nope", name: "x", filters: {} }, AYSE)
      )
    ).toEqual({ code: "REPORT_NOT_FOUND" });
    expect(
      refusal(() =>
        filters.save(
          { reportId: "demo.stock", name: "x", filters: { min_qty: "a" } },
          AYSE
        )
      )
    ).toEqual({ code: "INVALID_FILTER", field: "min_qty" });
    // The cost column is guarded: Ayşe may not save it, the manager may.
    expect(
      refusal(() =>
        filters.save(
          {
            reportId: "demo.stock",
            name: "x",
            filters: {},
            columns: ["value"],
          },
          AYSE
        )
      )
    ).toEqual({ code: "RESTRICTED", field: "columns" });
    expect(
      refusal(() =>
        filters.save({ reportId: "demo.costs", name: "x", filters: {} }, AYSE)
      )
    ).toEqual({ code: "RESTRICTED" });
  });

  test("everyone's filter needs the manage permission, and so does changing it", () => {
    const { filters } = make();
    expect(
      refusal(() =>
        filters.save(
          { reportId: "demo.stock", name: "Ortak", shared: true, filters: {} },
          AYSE
        )
      )
    ).toEqual({ code: "RESTRICTED" });
    const shared = filters.save(
      { reportId: "demo.stock", name: "Ortak", shared: true, filters: {} },
      ADMIN
    );
    expect(shared.ownerUserId).toBeNull();
    // Everyone sees it, nobody without the permission changes or removes it.
    expect(filters.get(shared.id, AYSE)).toEqual(shared);
    expect(
      refusal(() => filters.update(shared.id, 1, { name: "Benim" }, AYSE))
    ).toEqual({ code: "RESTRICTED" });
    expect(refusal(() => filters.remove(shared.id, 1, AYSE))).toEqual({
      code: "RESTRICTED",
    });
    const renamed = filters.update(
      shared.id,
      1,
      { name: "Ortak süzgeç" },
      ADMIN
    );
    expect(renamed).toMatchObject({ version: 2, name: "Ortak süzgeç" });
  });

  test("a user's own filter is theirs alone: others neither see nor change it", () => {
    const { filters } = make();
    const own = filters.save(
      { reportId: "demo.stock", name: "Benim", filters: { warehouse: "i" } },
      AYSE
    );
    expect(filters.get(own.id, MEHMET)).toBeUndefined();
    expect(filters.get("missing", AYSE)).toBeUndefined();
    expect(
      refusal(() => filters.update(own.id, 1, { name: "x" }, MEHMET))
    ).toEqual({
      code: "NOT_FOUND",
    });
    // Even the manager may not change another user's own filter.
    expect(refusal(() => filters.remove(own.id, 1, ADMIN))).toEqual({
      code: "NOT_FOUND",
    });
    expect(refusal(() => filters.remove("missing", 1, AYSE))).toEqual({
      code: "NOT_FOUND",
    });
    // A program without users saves only everyone's filters.
    expect(
      refusal(() =>
        filters.save(
          { reportId: "demo.stock", name: "x", filters: {} },
          { userId: null, granted: [] }
        )
      )
    ).toEqual({ code: "RESTRICTED" });
  });

  test("lists everyone's and the actor's own, in the Turkish alphabet", () => {
    const { filters } = make();
    for (const [name, actor, shared] of [
      ["Zeytin", AYSE, false],
      ["Çay", AYSE, false],
      ["Cam", ADMIN, true],
      ["Ürün", MEHMET, false],
    ] as const)
      filters.save(
        { reportId: "demo.stock", name, shared, filters: {} },
        actor
      );
    expect(filters.list("demo.stock", AYSE).map((each) => each.name)).toEqual([
      "Cam",
      "Çay",
      "Zeytin",
    ]);
    expect(filters.list("demo.stock", MEHMET).map((each) => each.name)).toEqual(
      ["Cam", "Ürün"]
    );
    expect(
      filters
        .list("demo.stock", { userId: null, granted: [] })
        .map((each) => each.name)
    ).toEqual(["Cam"]);
    expect(filters.list("demo.costs", AYSE)).toEqual([]);
  });

  test("updates each part under the optimistic lock, keeping what the patch leaves out", () => {
    const { filters } = make();
    const saved = filters.save(
      {
        reportId: "demo.stock",
        name: "Süzgeç",
        filters: { warehouse: "a" },
        columns: ["code"],
        grouping: "warehouse",
      },
      AYSE
    );
    const same = filters.update(saved.id, 1, {}, AYSE);
    expect(same.version).toBe(1);
    const changed = filters.update(
      saved.id,
      1,
      { filters: { expiry: { quick: "year" } } },
      AYSE
    );
    expect(changed).toMatchObject({
      version: 2,
      preset: {
        filters: { expiry: { quick: "year" } },
        columns: ["code"],
        grouping: "warehouse",
      },
    });
    const ungrouped = filters.update(
      saved.id,
      2,
      { grouping: undefined, columns: null },
      AYSE
    );
    expect(ungrouped.preset).toEqual({
      filters: { expiry: { quick: "year" } },
      columns: null,
    });
    const regrouped = filters.update(
      saved.id,
      3,
      { grouping: null, columns: ["name"] },
      AYSE
    );
    expect(regrouped.preset).toEqual({
      filters: { expiry: { quick: "year" } },
      columns: ["name"],
      grouping: null,
    });
    // Leaving the grouping out keeps "no grouping".
    expect(
      filters.update(saved.id, 4, { name: "Yeni ad" }, AYSE).preset.grouping
    ).toBeNull();
    let conflict: unknown;
    try {
      filters.update(saved.id, 1, { name: "Eski" }, AYSE);
    } catch (error) {
      conflict = error;
    }
    expect(isServiceError(conflict)).toBe(true);
    expect((conflict as { code: string }).code).toBe("VERSION_CONFLICT");
    // A rename onto another filter's name is refused.
    filters.save({ reportId: "demo.stock", name: "Başka", filters: {} }, AYSE);
    expect(
      refusal(() => filters.update(saved.id, 5, { name: "başka" }, AYSE))
    ).toEqual({ code: "NAME_TAKEN", field: "name" });
  });

  test("shares and unshares a filter, with the permission it takes", () => {
    const { filters } = make({ managePermission: "reports.admin" });
    const own = filters.save(
      { reportId: "demo.stock", name: "Benim", filters: {} },
      AYSE
    );
    expect(
      refusal(() => filters.update(own.id, 1, { shared: true }, AYSE))
    ).toEqual({ code: "RESTRICTED" });
    const lead = { userId: "ayse", granted: ["reports.admin"] };
    const shared = filters.update(own.id, 1, { shared: true }, lead);
    expect(shared.ownerUserId).toBeNull();
    const back = filters.update(own.id, 2, { shared: false }, lead);
    expect(back.ownerUserId).toBe("ayse");
  });

  test("speaks the program's words", () => {
    const { context } = setup();
    const filters = createSavedFilters(context, {
      report: REGISTRY.get,
      texts: mergeTexts(REPORT_TEXTS, {
        errors: { NAME_REQUIRED: "Ad gerekli" },
      }),
    });
    expect(() =>
      filters.save({ reportId: "demo.stock", name: "", filters: {} }, AYSE)
    ).toThrow("Ad gerekli");
  });
});
