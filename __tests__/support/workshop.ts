import { DatabaseSync } from "node:sqlite";

import { searchText } from "@handijitcom/data";

import {
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "../../lib/index";
import type { ReportDefinition } from "../../lib/index";
import {
  createReportOperations,
  registerReportFunctions,
} from "../../lib/sqlite";
import type { ReportOperationsOptions } from "../../lib/sqlite";

const KINDS = [
  { value: "repair", label: "{order} onarımı" },
  { value: "care", label: "Bakım" },
] as const;

/** Every job, its kind in words: a `labelSql` with a mark, a program-given and a listed choice. */
const JOBS: ReportDefinition = {
  id: "shop.r01",
  title: "{order} listesi",
  description: "Her {order.lower} ve tutarı.",
  keywords: "R01 iş",
  group: "workorder",
  source: `SELECT j.id, j.code, j.type_id, j.amount, 'TRY' AS currency, j.account, j.account_search,
      report_day(j.opened_at) AS day, report_day(j.closed_at) AS closed, j.days, 1 AS count,
      ${labelSql("j.kind", KINDS)} AS kind_label, j.kind
    FROM job j`,
  rowKey: "id",
  columns: [
    reportColumn.code("code", "{order}"),
    reportColumn.day("day", "Gün"),
    reportColumn.day("closed", "Kapanış", { hidden: true }),
    reportColumn.text("account", "Müşteri", { width: 28 }),
    reportColumn.text("kind_label", "Tür"),
    reportColumn.integer("days", "Gün sayısı", "max"),
    reportColumn.money("amount", "Tutar"),
    reportColumn.count(),
  ],
  filters: [
    reportFilter.period("day", { default: "month" }),
    reportFilter.choice("type", "İş türü", { column: "type_id" }),
    reportFilter.choice("kind", "Tür", { column: "kind", options: KINDS }),
    reportFilter.account({ label: "Danışan" }),
    {
      key: "code",
      label: "Kod",
      type: "text",
      column: "code",
      normalize: (input) => input.toLocaleUpperCase("tr"),
    },
  ],
  groupings: [{ key: "kind", label: "Türe göre", columns: ["kind_label"] }],
  defaultGrouping: "kind",
  sort: { key: "code", direction: "asc" },
};

/** A row per day of a period the SQL reads itself. */
const DAYS: ReportDefinition = {
  id: "shop.r02",
  title: "Günlük özet",
  group: "billing",
  source: (values) => ({
    sql: `WITH RECURSIVE days(day) AS (
        SELECT ? UNION ALL SELECT date(day, '+1 day') FROM days WHERE day < ?)
      SELECT day AS id, day,
        (SELECT COUNT(*) FROM job WHERE report_day(opened_at) = day) AS opened FROM days`,
    params: periodDays(values),
  }),
  rowKey: "id",
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.integer("opened", "Kabul", "sum"),
  ],
  filters: [reportFilter.sourcePeriod()],
};

/** A report without filters, as small as one gets. */
const CODES: ReportDefinition = {
  id: "shop.r03",
  title: "Kodlar",
  group: "billing",
  source: "SELECT id, code FROM job",
  rowKey: "id",
  columns: [reportColumn.code("code", "Kod")],
};

const GROUPS = [
  { id: "workorder", label: "İş emri" },
  { id: "billing", label: "Kasa ve fatura" },
] as const;

/** 2026-11-15 00:30 in Istanbul: still the 14th in UTC. */
const AT = "2026-11-14T21:30:00.000Z";

const workshopDb = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  registerReportFunctions(db);
  db.exec(`CREATE TABLE job (id TEXT PRIMARY KEY, code TEXT, type_id TEXT, kind TEXT, account TEXT,
    account_search TEXT, amount INTEGER, days INTEGER, opened_at TEXT, closed_at TEXT)`);
  const add = db.prepare(
    "INSERT INTO job VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const [id, type, kind, account, amount, days, opened, closed] of [
    ["1", "t1", "repair", "Ayşe", 10_000, 1, "2026-11-14T21:30:00.000Z", AT],
    ["2", "t1", "repair", "Şükrü", 20_000, 4, "2026-11-14T08:00:00.000Z", null],
    ["3", "t2", "care", "Ayşe", 5_000, 2, "2026-10-01T08:00:00.000Z", null],
  ] as const)
    add.run(
      id,
      `IS-${id}`,
      type,
      kind,
      account,
      searchText(account),
      amount,
      days,
      opened,
      closed
    );
  return db;
};

const optionsOf = (
  options: Partial<ReportOperationsOptions> = {}
): ReportOperationsOptions => ({
  db: workshopDb(),
  definitions: () => [JOBS, DAYS, CODES],
  groups: GROUPS,
  isModuleOn: () => true,
  today: () => "2026-11-15",
  now: () => AT,
  words: () => ({ "{order}": "İş emri", "{order.lower}": "iş emri" }),
  choices: {
    type: () => [
      { value: "t1", label: "Mekanik" },
      { value: "t2", label: "Elektrik" },
    ],
  },
  ...options,
});

const workshop = (
  options: Partial<ReportOperationsOptions> = {}
): ReturnType<typeof createReportOperations> =>
  createReportOperations(optionsOf(options));

export { CODES, DAYS, GROUPS, workshop, workshopDb };
