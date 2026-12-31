import { DatabaseSync } from "node:sqlite";

import { mergeTexts } from "@handijitcom/app-kit";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
  migrateDocTemplateSchema,
} from "@handijitcom/doc-template/sqlite";
import type { OutputProvider } from "@handijitcom/doc-template/sqlite";
import { operationTable } from "@handijitcom/engine-kit/sqlite";
import { describe, expect, test } from "vitest";

import { initialValues, REPORT_TEXTS } from "../../lib/index";
import type {
  CatalogueModule,
  OpenedReport,
  ReportDefinition,
  ReportPage,
} from "../../lib/index";
import { reportOutput } from "../../lib/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "../../lib/sqlite";
import type { ReportOperations } from "../../lib/sqlite";
import { CODES, DAYS, GROUPS, workshop, workshopDb } from "../support/workshop";

/** The operations as an engine's data process answers them, through engine-kit's table. */
const tableOf = ({ operations }: ReportOperations, isOn = true) => {
  const table = operationTable(
    {
      isModuleOn: () => isOn,
      track: (_label, work) => work(),
      transaction: (work) => work(),
    },
    "dashboard",
    operations
  );
  return {
    value: <T>(channel: string, input?: unknown): T => {
      const answer = table[channel]?.(input);
      if (answer?.ok !== true) throw new Error(JSON.stringify(answer));
      return answer.value as T;
    },
    refusal: (channel: string, input?: unknown) => {
      const answer = table[channel]?.(input);
      if (answer?.ok !== false) throw new Error("not refused");
      return answer;
    },
  };
};

const ids = (modules: readonly CatalogueModule[]): string[] =>
  modules.flatMap(({ reports }) => reports.map(({ id }) => id));

describe("registerReportFunctions", () => {
  test("report_day is the day in the company's zone, null for null", () => {
    const dayIn = (timeZone?: string) => {
      const db = new DatabaseSync(":memory:");
      registerReportFunctions(db, timeZone === undefined ? {} : { timeZone });
      return db
        .prepare("SELECT report_day(?) AS day, report_day(NULL) AS none")
        .get("2026-11-14T21:30:00.000Z");
    };
    expect(dayIn()).toEqual({ day: "2026-11-15", none: null });
    expect(dayIn("Europe/London")).toEqual({ day: "2026-11-14", none: null });
  });
});

describe("the report operations", () => {
  test("list the reports by module in the program's words, and search them", () => {
    const { value } = tableOf(workshop());
    expect(value("dashboard.report.list")).toEqual([
      {
        module: "workorder",
        label: "İş emri",
        reports: [
          {
            id: "shop.r01",
            title: "İş emri listesi",
            description: "Her iş emri ve tutarı.",
          },
        ],
      },
      {
        module: "billing",
        label: "Kasa ve fatura",
        reports: [
          { id: "shop.r02", title: "Günlük özet", description: "" },
          { id: "shop.r03", title: "Kodlar", description: "" },
        ],
      },
    ]);
    expect(ids(value("dashboard.report.list", { query: "ozet" }))).toEqual([
      "shop.r02",
    ]);
  });

  test("an engine without marks or lists to give leaves both out", () => {
    const { value } = tableOf(
      createReportOperations({
        db: workshopDb(),
        definitions: () => [CODES],
        groups: GROUPS,
        isModuleOn: () => true,
        today: () => "2026-11-15",
        now: () => "2026-11-14T21:30:00.000Z",
      })
    );
    expect(ids(value("dashboard.report.list"))).toEqual(["shop.r03"]);
    expect(
      value<ReportPage>("dashboard.report.page", { id: "shop.r03" }).total
    ).toBe(3);
  });

  test("a note does not cross to the page as a function; its sentence comes with the rows and the file", () => {
    const reports = createReportOperations({
      db: workshopDb(),
      definitions: () => [{ ...CODES, note: () => "3 {object} sayılmadı." }],
      groups: GROUPS,
      isModuleOn: () => true,
      today: () => "2026-11-15",
      now: () => "2026-11-14T21:30:00.000Z",
      words: () => ({ "{object}": "araç" }),
    });
    const { value } = tableOf(reports);
    const id = "shop.r03";
    expect(
      value<{ definition: object }>("dashboard.report.get", { id }).definition
    ).not.toHaveProperty("note");
    expect(value<ReportPage>("dashboard.report.page", { id }).note).toBe(
      "3 araç sayılmadı."
    );
    const output = reportOutput(reports);
    expect(output.data(id, { name: "Han" }, {}).note).toBe("3 araç sayılmadı.");
    expect(output.excel(id, {}).tables[0]?.rows.at(-1)?.[0]).toBe(
      "3 araç sayılmadı."
    );
  });

  test("a module that is off has no reports: not listed, not opened, not read, not printed", () => {
    const reports = workshop({ isModuleOn: (module) => module !== "billing" });
    const { value, refusal } = tableOf(reports);
    expect(ids(value("dashboard.report.list"))).toEqual(["shop.r01"]);
    const missing = {
      code: "NOT_FOUND",
      details: { reason: "REPORT_NOT_FOUND" },
    };
    for (const channel of ["dashboard.report.get", "dashboard.report.page"])
      for (const id of ["shop.r02", "yok"])
        expect(refusal(channel, { id })).toMatchObject(missing);
    expect(() => reports.read("shop.r02")).toThrow(
      REPORT_TEXTS.errors.REPORT_NOT_FOUND
    );
    expect(
      tableOf(reports, false).refusal("dashboard.report.list")
    ).toMatchObject({ code: "ENGINE_MODULE_OFF" });
  });

  test("open a report as plain data: no SQL, no function, only its own choices", () => {
    const { value } = tableOf(workshop());
    const opened = value<OpenedReport>("dashboard.report.get", {
      id: "shop.r01",
    });
    // What crosses to the page is cloned: a function in it would throw.
    expect(structuredClone(opened)).toEqual(opened);
    expect(opened.definition).not.toHaveProperty("source");
    expect(opened).toMatchObject({
      today: "2026-11-15",
      timeZone: "Europe/Istanbul",
      definition: { title: "İş emri listesi" },
      options: { type: [{ value: "t1", label: "Mekanik" }, { value: "t2" }] },
    });
    expect(
      value<OpenedReport>("dashboard.report.get", { id: "shop.r03" })
    ).toMatchObject({ options: {}, definition: { title: "Kodlar" } });
  });

  test("read pages with the filters the report opens with, a period the SQL reads among them", () => {
    const { value } = tableOf(workshop());
    const read = (id: string, request?: unknown): ReportPage =>
      value("dashboard.report.page", { id, request });
    const { definition, today } = value<OpenedReport>("dashboard.report.get", {
      id: "shop.r01",
    });
    const page = read("shop.r01", {
      filters: initialValues(definition, today),
      grouping: null,
    });
    // Opened half past midnight on the 15th: that day's job, not the UTC day's.
    expect(page.rows.map(({ values }) => values["day"])).toEqual([
      "2026-11-15",
      "2026-11-14",
    ]);
    expect(page.rows[0]?.values["kind_label"]).toBe("İş emri onarımı");
    // The filter's own normalisation still runs here, where the definition is whole.
    expect(
      read("shop.r01", { filters: { code: "is-3" }, grouping: null }).total
    ).toBe(0);
    expect(
      read("shop.r01", { filters: { account: "sukru" }, grouping: null }).total
    ).toBe(1);
    // Left out, the request reads every row under the definition's grouping.
    expect(read("shop.r01").total).toBe(2);
    const days = read("shop.r02", {
      filters: { period: { from: "2026-11-14", to: "2026-11-15" } },
    });
    expect(days.rows.map(({ values }) => values["opened"])).toEqual([1, 1]);
    expect(
      read("shop.r02", {
        filters: { period: { from: null, to: "2026-11-15" } },
      }).total
    ).toBe(1);
  });

  test("refuse an input that is not one, naming the field", () => {
    const { refusal } = tableOf(workshop());
    for (const [channel, input, field] of [
      ["dashboard.report.list", { query: 1 }, "query"],
      ["dashboard.report.list", "x", ""],
      ["dashboard.report.get", undefined, "id"],
      ["dashboard.report.get", { id: "" }, "id"],
      ["dashboard.report.page", { id: 5 }, "id"],
      ["dashboard.report.page", { id: "" }, "id"],
      ["dashboard.report.page", { id: "shop.r01", request: [] }, "request"],
    ] as const)
      expect(refusal(channel, input)).toMatchObject({
        code: "INVALID",
        fields: [{ field, message: REPORT_TEXTS.errors.INVALID_REQUEST }],
      });
    expect(
      refusal("dashboard.report.page", {
        id: "shop.r01",
        request: { filters: { yok: 1 } },
      })
    ).toMatchObject({
      code: "INVALID",
      details: { reason: "INVALID_REQUEST" },
    });
  });

  test("a definition the pages could not show is a TypeError when they are made", () => {
    const made = (definition: Partial<ReportDefinition>) => () =>
      workshop({ definitions: () => [{ ...CODES, ...definition }] });
    const { id, title, source, rowKey, columns } = CODES;
    const groupless = { id, title, source, rowKey, columns };
    expect(() => workshop({ definitions: () => [groupless] })).toThrow(
      /"shop.r03" has a group that is not one/
    );
    expect(made({ group: "yok" })).toThrow(/group that is not one/);
    expect(made({ restricted: "shop.read" })).toThrow(/names a permission/);
    expect(
      made({ filters: [{ key: "a", label: "A", type: "choice" }] })
    ).toThrow(/filter "a" without choices/);
    expect(() => workshop({ definitions: () => [DAYS, DAYS] })).toThrow(
      /two reports/
    );
  });
});

describe("reportOutput", () => {
  const COMPANY = { name: "Han Oto" };
  const setup = (options: Parameters<typeof workshop>[0] = {}) => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateDocTemplateSchema(db);
    const data = createDataContext(db);
    const outputs = createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => COMPANY,
      stylesheet: "",
    });
    const provider: OutputProvider = reportOutput(workshop(options));
    outputs.register(provider);
    outputs.install();
    return { outputs, provider };
  };

  test("prints the report as the screen shows it: words for its choices, the company's time", () => {
    const { outputs, provider } = setup();
    const { html, paper } = outputs.render({
      output: "report",
      record: "shop.r01",
      params: {
        request: { filters: { type: "t1" }, grouping: null },
        columns: ["code", "amount"],
      },
    });
    expect(paper).toBe("A4-landscape");
    expect(html).toContain("Han Oto");
    // Not the type's id; the wall clock of the company's zone.
    expect(html).toContain("İş türü: Mekanik");
    expect(html).toContain("15.11.2026 00:30");
    expect(html).toContain("300,00 TL");
    expect(html).not.toContain("Ayşe");
    // A list is never final: the next printout is the data as it stands.
    expect(provider.frozen).toBeUndefined();
  });

  test("without a request the columns are those of the grouping the rows are read under", () => {
    const { outputs } = setup();
    const { html } = outputs.render({ output: "report", record: "shop.r01" });
    expect(html).toContain("Gruplama: Türe göre");
    expect(html).toContain("İş emri onarımı");
    expect(html).not.toContain(">Müşteri<");
    const { tables } = outputs.excel({ output: "report", record: "shop.r01" });
    expect(tables[0]?.columns.map(({ header }) => header)).toEqual([
      "Tür",
      "Gün sayısı",
      "Tutar",
      "Adet",
    ]);
  });

  test("names its PDF by the report and its days, and the preview by its title", () => {
    const { outputs } = setup();
    expect(
      outputs.render({ output: "report", record: "shop.r03" })
    ).toMatchObject({
      title: "Kodlar",
      fileName: { document: "Kodlar", detail: "2026-11-15" },
    });
  });

  test("names the file by the report and the company's day, Excel or CSV", () => {
    const { outputs } = setup({
      timeZone: "Europe/London",
      texts: mergeTexts(REPORT_TEXTS, { print: { templateName: "Liste" } }),
    });
    const file = (params: Record<string, unknown>) =>
      outputs.excel({ output: "report", record: "shop.r03", params }).fileName;
    expect(file({})).toBe("kodlar-2026-11-14.xlsx");
    expect(file({ format: "csv", columns: null })).toBe(
      "kodlar-2026-11-14.csv"
    );
    for (const columns of ["code", [1]])
      expect(() => file({ columns })).toThrow(
        REPORT_TEXTS.errors.INVALID_REQUEST
      );
  });
});
