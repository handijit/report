import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import { createReportRegistry, defineReport } from "../../lib/index";
import type { ReportDefinition } from "../../lib/index";
import { migrateReportSchema } from "../../lib/sqlite";
import type { ReportActor } from "../../lib/sqlite";
import { DEMO } from "./demo";

/** 2026-11-14 06:00 UTC (09:00 in Istanbul), the tests' clock start. */
const NOW = Date.parse("2026-11-14T06:00:00.000Z");

/** A report only users with `cost` see. */
const COSTS: ReportDefinition = defineReport({
  id: "demo.costs",
  title: "Maliyetler",
  restricted: "cost",
  source: "SELECT id, code FROM demo_stock",
  rowKey: "id",
  columns: [{ key: "code", label: "Kod", kind: "code", sort: true }],
});

/** The program's reports. */
const REGISTRY = createReportRegistry([DEMO, COSTS]);

/** The users the tests act as. */
const AYSE: ReportActor = { userId: "ayse", granted: ["reports.view"] };
const MEHMET: ReportActor = { userId: "mehmet", granted: ["reports.view"] };
const ADMIN: ReportActor = {
  userId: "admin",
  granted: ["reports.view", "reports.manage", "cost"],
};

/** A file with data's tables and the package's, at `path` (default in memory). */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  migrateDataTables(db);
  migrateReportSchema(db);
  return db;
};

/** A file and its data context, its clock a millisecond on at each read from `start`. */
const setup = ({ start = NOW, path }: { start?: number; path?: string } = {}): {
  db: DatabaseSync;
  context: DataContext;
  clock: { now: number };
} => {
  const db = openDb(path);
  const clock = { now: start };
  const context = createDataContext(db, {
    now: () => (clock.now += 1),
    actor: () => "ayse",
  });
  return { db, context, clock };
};

export { ADMIN, AYSE, COSTS, MEHMET, NOW, openDb, REGISTRY, setup };
