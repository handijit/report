import { DatabaseSync } from "node:sqlite";

import {
  migrateDataTables,
  migrateModule,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  REPORT_MODULE,
  REPORT_SCHEMA_VERSION,
  REPORT_TABLES,
} from "../../lib/sqlite";

describe("REPORT_MODULE", () => {
  test("should declare the module an engine's migration chain takes, frozen", () => {
    expect(REPORT_MODULE.name).toBe("report");
    expect(REPORT_MODULE.layer).toBe("infrastructure");
    expect(REPORT_MODULE.after).toEqual([]);
    expect(REPORT_MODULE.tables).toEqual(Object.values(REPORT_TABLES));
    expect(REPORT_MODULE.steps).toHaveLength(REPORT_SCHEMA_VERSION);
    expect(
      REPORT_MODULE.tables.every((table) => table.prefix === "report_")
    ).toBe(true);
    for (const part of [
      REPORT_MODULE,
      REPORT_MODULE.tables,
      REPORT_MODULE.after,
    ])
      expect(Object.isFrozen(part)).toBe(true);
  });

  test("should bring a new file to the package's version with its steps", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(
      migrateModule(db, {
        name: REPORT_MODULE.name,
        steps: REPORT_MODULE.steps,
      })
    ).toEqual({ from: 0, to: REPORT_SCHEMA_VERSION });
    expect(moduleSchemaVersion(db, "report")).toBe(REPORT_SCHEMA_VERSION);
    db.close();
  });
});
