import { mergeTexts } from "@handijitcom/app-kit";
import type { CalendarRule } from "@handijitcom/recurrence";
import { describe, expect, test, vi } from "vitest";

import { isReportError, REPORT_TEXTS } from "../../lib/index";
import { reasonOf } from "../support/refusal";
import type { ReportDefinition } from "../../lib/index";
import { createSavedFilters, createScheduledExports } from "../../lib/sqlite";
import type { DueExport } from "../../lib/sqlite";
import { ADMIN, AYSE, MEHMET, REGISTRY, setup } from "../support/store";

/** Every day at 08:00 in Istanbul (05:00 UTC). */
const DAILY: CalendarRule = {
  schema: 1,
  frequency: "daily",
  start: "2026-11-01",
  time: "08:00",
};

const make = (start?: number) => {
  const { db, context, clock } = setup(start === undefined ? {} : { start });
  let reports: (id: string) => ReportDefinition | undefined = REGISTRY.get;
  const report = (id: string) => reports(id);
  return {
    db,
    clock,
    exports: createScheduledExports(context, { report }),
    filters: createSavedFilters(context, { report }),
    forget: () => {
      reports = () => undefined;
    },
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

describe("createScheduledExports: the record", () => {
  test("saves a schedule with its next run in the company's time zone", () => {
    const { db, exports } = make();
    const saved = exports.save(
      {
        reportId: "demo.stock",
        rule: DAILY,
        format: "xlsx",
        folder: " /Users/ayse/Raporlar ",
      },
      AYSE
    );
    expect(saved).toMatchObject({
      version: 1,
      reportId: "demo.stock",
      savedFilterId: null,
      rule: DAILY,
      format: "xlsx",
      folder: "/Users/ayse/Raporlar",
      ownerUserId: "ayse",
      // Saved at 09:00 on the 14th: today's 08:00 has passed.
      nextAt: "2026-11-15T05:00:00.000Z",
      lastAt: null,
      lastStatus: null,
      lastError: null,
      lastFile: null,
    });
    expect(exports.get(saved.id, AYSE)).toEqual(saved);
    // The run state is local: setting it moved neither the version nor the update time.
    expect(
      db
        .prepare(
          "SELECT version, created_at = updated_at AS same FROM report_scheduled_export"
        )
        .get()
    ).toEqual({ version: 1, same: 1 });
  });

  test("writes to a folder on every system; mailing is not built in", () => {
    const { exports } = make();
    expect(
      exports.save(
        {
          reportId: "demo.stock",
          rule: DAILY,
          format: "pdf",
          folder: "C:\\Raporlar",
        },
        AYSE
      )
    ).toMatchObject({ folder: "C:\\Raporlar" });
    expect(
      exports.save(
        {
          reportId: "demo.stock",
          rule: DAILY,
          format: "pdf",
          folder: "\\\\sunucu\\paylasim",
        },
        AYSE
      )
    ).not.toHaveProperty("recipients");
    for (const folder of [undefined, null, ""])
      expect(
        refusal(() =>
          exports.save(
            {
              reportId: "demo.stock",
              rule: DAILY,
              format: "csv",
              folder,
            } as never,
            AYSE
          )
        )
      ).toEqual({ code: "FOLDER_REQUIRED", field: "folder" });
  });

  test("refuses a wrong rule, format or folder, naming the field", () => {
    const { exports } = make();
    const save = (patch: Record<string, unknown>) => () =>
      exports.save(
        {
          reportId: "demo.stock",
          rule: DAILY,
          format: "xlsx",
          folder: "/tmp/r",
          ...patch,
        } as never,
        AYSE
      );
    expect(
      refusal(save({ rule: { schema: 1, meter: "km", every: 1000, start: 0 } }))
    ).toEqual({ code: "INVALID_SCHEDULE", field: "rule" });
    expect(refusal(save({ rule: { ...DAILY, interval: 0 } }))).toEqual({
      code: "INVALID_SCHEDULE",
      field: "rule.interval",
    });
    expect(refusal(save({ rule: null }))).toEqual({
      code: "INVALID_SCHEDULE",
      field: "rule",
    });
    expect(refusal(save({ format: "docx" }))).toEqual({
      code: "INVALID_FORMAT",
      field: "format",
    });
    for (const folder of ["Raporlar", "./r", 5, "C:Raporlar"])
      expect(refusal(save({ folder }))).toEqual({
        code: "INVALID_FOLDER",
        field: "folder",
      });
    const sentence = (() => {
      try {
        save({ rule: { ...DAILY, interval: 0 } })();
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    })();
    expect(sentence).toMatch(/^Zamanlama geçerli değil: /);
  });

  test("checks the report and the saved filter against the actor", () => {
    const { exports, filters } = make();
    const base = { rule: DAILY, format: "xlsx", folder: "/tmp/r" } as const;
    expect(
      refusal(() => exports.save({ ...base, reportId: "nope" }, AYSE))
    ).toEqual({ code: "REPORT_NOT_FOUND" });
    expect(
      refusal(() => exports.save({ ...base, reportId: "demo.costs" }, AYSE))
    ).toEqual({ code: "RESTRICTED" });
    const mine = filters.save(
      { reportId: "demo.stock", name: "Benim", filters: {} },
      MEHMET
    );
    const costs = filters.save(
      { reportId: "demo.costs", name: "Ortak", shared: true, filters: {} },
      ADMIN
    );
    expect(
      refusal(() =>
        exports.save(
          { ...base, reportId: "demo.stock", savedFilterId: mine.id },
          AYSE
        )
      )
    ).toEqual({ code: "NOT_FOUND", field: "savedFilterId" });
    expect(
      refusal(() =>
        exports.save(
          { ...base, reportId: "demo.stock", savedFilterId: "missing" },
          AYSE
        )
      )
    ).toEqual({ code: "NOT_FOUND", field: "savedFilterId" });
    expect(
      refusal(() =>
        exports.save(
          { ...base, reportId: "demo.stock", savedFilterId: costs.id },
          AYSE
        )
      )
    ).toEqual({ code: "FILTER_MISMATCH", field: "savedFilterId" });
    expect(
      exports.save(
        { ...base, reportId: "demo.stock", savedFilterId: mine.id },
        MEHMET
      ).savedFilterId
    ).toBe(mine.id);
  });

  test("updates under the optimistic lock; a new rule gives a new next run", () => {
    const { exports, filters } = make();
    const saved = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "xlsx", folder: "/tmp/r" },
      AYSE
    );
    const formatOnly = exports.update(saved.id, 1, { format: "csv" }, AYSE);
    expect(formatOnly).toMatchObject({
      version: 2,
      format: "csv",
      nextAt: saved.nextAt,
    });
    const weekly = exports.update(
      saved.id,
      2,
      {
        rule: {
          schema: 1,
          frequency: "weekly",
          start: "2026-11-02",
          weekdays: [1],
          time: "07:30",
        },
      },
      AYSE
    );
    // The next Monday after Saturday the 14th, 07:30 in Istanbul.
    expect(weekly.nextAt).toBe("2026-11-16T04:30:00.000Z");
    expect(
      refusal(() =>
        exports.update(saved.id, 3, { folder: null as never }, AYSE)
      )
    ).toEqual({ code: "FOLDER_REQUIRED", field: "folder" });
    const moved = exports.update(saved.id, 3, { folder: "/tmp/b" }, AYSE);
    expect(moved).toMatchObject({ folder: "/tmp/b", version: 4 });
    const filter = filters.save(
      { reportId: "demo.stock", name: "Süzgeç", filters: {} },
      AYSE
    );
    const filtered = exports.update(
      saved.id,
      4,
      { savedFilterId: filter.id },
      AYSE
    );
    expect(filtered.savedFilterId).toBe(filter.id);
    expect(
      exports.update(saved.id, 5, { savedFilterId: null }, AYSE).savedFilterId
    ).toBeNull();
  });

  test("an export is changed by its owner or a manager, seen by them alone", () => {
    const { exports } = make();
    const saved = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "xlsx", folder: "/tmp/r" },
      AYSE
    );
    expect(exports.get(saved.id, MEHMET)).toBeUndefined();
    expect(exports.get("missing", AYSE)).toBeUndefined();
    expect(
      refusal(() => exports.update(saved.id, 1, { format: "csv" }, MEHMET))
    ).toEqual({ code: "NOT_FOUND" });
    expect(exports.update(saved.id, 1, { format: "csv" }, ADMIN).version).toBe(
      2
    );
    // In a program without users an export has no owner: everyone sees it, only a manager
    // changes it.
    const shared = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "csv", folder: "/tmp/r" },
      { userId: null, granted: [] }
    );
    expect(exports.get(shared.id, MEHMET)?.ownerUserId).toBeNull();
    expect(refusal(() => exports.remove(shared.id, 1, MEHMET))).toEqual({
      code: "RESTRICTED",
    });
    expect(refusal(() => exports.remove("missing", 1, ADMIN))).toEqual({
      code: "NOT_FOUND",
    });
    exports.remove(saved.id, 2, AYSE);
    expect(exports.get(saved.id, AYSE)).toBeUndefined();
  });

  test("lists what the actor may see, by next run, ended ones last", () => {
    const { exports } = make();
    const late = exports.save(
      {
        reportId: "demo.stock",
        rule: { ...DAILY, time: "23:00" },
        format: "csv",
        folder: "/tmp/r",
      },
      AYSE
    );
    const early = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "csv", folder: "/tmp/r" },
      MEHMET
    );
    const ended = exports.save(
      {
        reportId: "demo.stock",
        rule: { ...DAILY, end: { until: "2026-11-10" } },
        format: "csv",
        folder: "/tmp/r",
      },
      AYSE
    );
    const costs = exports.save(
      { reportId: "demo.costs", rule: DAILY, format: "csv", folder: "/tmp/r" },
      ADMIN
    );
    expect(ended.nextAt).toBeNull();
    expect(exports.list(AYSE).map((each) => each.id)).toEqual([
      late.id,
      ended.id,
    ]);
    // Today's 23:00 comes before tomorrow's 08:00.
    expect(exports.list(ADMIN).map((each) => each.id)).toEqual([
      late.id,
      early.id,
      costs.id,
      ended.id,
    ]);
    expect(exports.list(ADMIN, "demo.costs").map((each) => each.id)).toEqual([
      costs.id,
    ]);
  });
});

describe("createScheduledExports: the runs", () => {
  test("hands each due export to the producer with its saved filter applied on the day", async () => {
    const { exports, filters } = make();
    const filter = filters.save(
      {
        reportId: "demo.stock",
        name: "Bu ay",
        filters: { expiry: { quick: "month" }, warehouse: "a" },
        columns: ["code", "qty"],
        grouping: null,
      },
      AYSE
    );
    const monthly = exports.save(
      {
        reportId: "demo.stock",
        savedFilterId: filter.id,
        rule: {
          schema: 1,
          frequency: "monthly",
          start: "2026-11-30",
          monthDays: ["last"],
          time: "18:00",
        },
        format: "xlsx",
        folder: "/tmp/r",
      },
      AYSE
    );
    expect(monthly.nextAt).toBe("2026-11-30T15:00:00.000Z");
    expect(exports.due("2026-11-30T14:59:59.999Z")).toEqual([]);
    const seen: DueExport[] = [];
    const runs = await exports.runDue({
      now: "2026-11-30T15:00:00.000Z",
      run: (due) => {
        seen.push(due);
        return { file: `/tmp/r/${due.fileName}` };
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      definition: { id: "demo.stock" },
      request: {
        filters: {
          expiry: { from: "2026-11-01", to: "2026-11-30" },
          warehouse: "a",
        },
        grouping: null,
      },
      columns: ["code", "qty"],
      at: "2026-11-30T15:00:00.000Z",
      today: "2026-11-30",
      fileName: "stok-durumu-2026-11-01-2026-11-30.xlsx",
    });
    expect(runs).toEqual([
      {
        id: monthly.id,
        status: "ok",
        file: "/tmp/r/stok-durumu-2026-11-01-2026-11-30.xlsx",
        error: null,
        // December's last day.
        nextAt: "2026-12-31T15:00:00.000Z",
      },
    ]);
    expect(exports.get(monthly.id, AYSE)).toMatchObject({
      version: 1,
      lastAt: "2026-11-30T15:00:00.000Z",
      lastStatus: "ok",
      lastError: null,
      lastFile: "/tmp/r/stok-durumu-2026-11-01-2026-11-30.xlsx",
      nextAt: "2026-12-31T15:00:00.000Z",
    });
  });

  test("runs missed while the program was closed are one run, and the report's defaults without a filter", async () => {
    const { exports } = make();
    const daily = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "csv", folder: "/tmp/r" },
      AYSE
    );
    const run = vi.fn((due: DueExport) => {
      expect(due.request).toEqual({ filters: {} });
      expect(due.columns).toBeNull();
    });
    // Closed from the 15th to the 20th, opened at 10:00.
    const runs = await exports.runDue({ now: "2026-11-20T07:00:00.000Z", run });
    expect(run).toHaveBeenCalledTimes(1);
    expect(runs[0]).toMatchObject({
      id: daily.id,
      status: "ok",
      file: null,
      nextAt: "2026-11-21T05:00:00.000Z",
    });
    expect(
      await exports.runDue({ now: "2026-11-20T08:00:00.000Z", run })
    ).toEqual([]);
  });

  test("keeps a failure's sentence and goes on with the others; the rule's end stops it", async () => {
    // data's clock never runs back before what the file holds: start the file at 04:00.
    const { exports } = make(Date.parse("2026-11-14T04:00:00.000Z"));
    const failing = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "csv", folder: "/tmp/r" },
      AYSE
    );
    const once = exports.save(
      {
        reportId: "demo.stock",
        rule: { ...DAILY, start: "2026-11-14", end: { count: 1 } },
        format: "csv",
        folder: "/tmp/r",
      },
      AYSE
    );
    const odd = exports.save(
      {
        reportId: "demo.stock",
        rule: { ...DAILY, time: "08:01" },
        format: "csv",
        folder: "/tmp/r",
      },
      AYSE
    );
    const runs = await exports.runDue({
      now: "2026-11-14T06:00:00.000Z",
      run: async (due) => {
        await Promise.resolve();
        if (due.export.id === failing.id) throw new Error("Klasör bulunamadı");
        if (due.export.id === odd.id) throw "kapalı" as unknown as Error;
        return { file: "/tmp/r/x.csv" };
      },
    });
    expect(
      runs.map(({ id, status, error, nextAt }) => ({
        id,
        status,
        error,
        nextAt,
      }))
    ).toEqual([
      {
        id: failing.id,
        status: "failed",
        error: "Klasör bulunamadı",
        nextAt: "2026-11-15T05:00:00.000Z",
      },
      { id: once.id, status: "ok", error: null, nextAt: null },
      {
        id: odd.id,
        status: "failed",
        error: "kapalı",
        nextAt: "2026-11-15T05:01:00.000Z",
      },
    ]);
    expect(exports.get(failing.id, AYSE)).toMatchObject({
      lastStatus: "failed",
      lastError: "Klasör bulunamadı",
      lastFile: null,
    });
    // An ended rule is never due again.
    expect(
      exports.due("2030-01-01T00:00:00.000Z").map((each) => each.id)
    ).not.toContain(once.id);
  });

  test("a removed saved filter or a report the program no longer has fails the run", async () => {
    const { exports, filters, forget } = make();
    const filter = filters.save(
      { reportId: "demo.stock", name: "Gidecek", filters: {} },
      AYSE
    );
    const filtered = exports.save(
      {
        reportId: "demo.stock",
        savedFilterId: filter.id,
        rule: DAILY,
        format: "csv",
        folder: "/tmp/r",
      },
      AYSE
    );
    filters.remove(filter.id, 1, AYSE);
    const run = vi.fn();
    const first = await exports.runDue({
      now: "2026-11-15T05:00:00.000Z",
      run,
    });
    expect(first[0]).toMatchObject({
      id: filtered.id,
      status: "failed",
      error: "Kayıt bulunamadı; silinmiş olabilir.",
    });
    forget();
    const second = await exports.runDue({
      now: "2026-11-16T05:00:00.000Z",
      run,
    });
    expect(second[0]).toMatchObject({
      status: "failed",
      error: "Bu rapor programda yok.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  test("a signal stops before the next export; the file's clock is the default 'now'", async () => {
    const { exports, clock } = make();
    for (const time of ["08:00", "08:05"])
      exports.save(
        {
          reportId: "demo.stock",
          rule: { ...DAILY, time },
          format: "csv",
          folder: "/tmp/r",
        },
        AYSE
      );
    const controller = new AbortController();
    clock.now = Date.parse("2026-11-15T06:00:00.000Z");
    const runs = await exports.runDue({
      signal: controller.signal,
      run: () => {
        controller.abort();
      },
    });
    expect(runs).toHaveLength(1);
    expect(exports.due()).toHaveLength(1);
  });

  test("a schedule a sync brought gets its next run here before anything is due", () => {
    const { db, exports } = make();
    const saved = exports.save(
      { reportId: "demo.stock", rule: DAILY, format: "csv", folder: "/tmp/r" },
      AYSE
    );
    // As a sync package's apply step leaves it: the local columns empty.
    db.prepare("UPDATE report_scheduled_export SET next_at = NULL").run();
    expect(exports.due("2026-11-14T07:00:00.000Z")).toEqual([]);
    expect(exports.get(saved.id, AYSE)?.nextAt).toBe(
      "2026-11-15T05:00:00.000Z"
    );
    // One whose rule has ended stays without a next run.
    const ended = exports.save(
      {
        reportId: "demo.stock",
        rule: { ...DAILY, end: { until: "2026-11-02" } },
        format: "csv",
        folder: "/tmp/r",
      },
      AYSE
    );
    expect(exports.due("2026-11-14T07:00:00.000Z")).toEqual([]);
    expect(exports.get(ended.id, AYSE)?.nextAt).toBeNull();
  });

  test("speaks the program's words and reads the clock of the company's zone", () => {
    // 06:00 UTC: today's 08:00 in UTC is still ahead (in Istanbul it is 09:00, past it).
    const { context } = setup();
    const exports = createScheduledExports(context, {
      report: REGISTRY.get,
      timeZone: "UTC",
      managePermission: "reports.admin",
      texts: mergeTexts(REPORT_TEXTS, {
        schedule: { calendarOnly: "takvim kuralı" },
      }),
    });
    expect(
      exports.save(
        { reportId: "demo.stock", rule: DAILY, format: "csv", folder: "/r" },
        AYSE
      ).nextAt
    ).toBe("2026-11-14T08:00:00.000Z");
    expect(() =>
      exports.save(
        {
          reportId: "demo.stock",
          rule: { schema: 1, meter: "km", every: 1, start: 0 } as never,
          format: "csv",
          folder: "/r",
        },
        AYSE
      )
    ).toThrow("Zamanlama geçerli değil: takvim kuralı");
  });
});
