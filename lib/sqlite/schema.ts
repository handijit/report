import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type { SqlConnection, Transaction } from "@handijitcom/data/sqlite";

import { REPORT_TABLES } from "./tables";

/**
 * The package's tables in one step (ORTAK §2, `report_` prefix; declared in `REPORT_TABLES`).
 *
 * - `report_saved_filter` is a main table. Its name is unique per report among live rows
 *   (`name_key`, Turkish-folded). A row without an owner is everyone's.
 * - `report_scheduled_export` is a main table. It writes a file to a folder; the run state
 *   (`next_at` … `last_file`) is local to the installation.
 */
const REPORT_SCHEMA_V1_SQL = `
CREATE TABLE report_saved_filter (
  ${COMMON_COLUMNS_SQL},
  report_id TEXT NOT NULL CHECK (length(report_id) BETWEEN 1 AND 120),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  name_key TEXT NOT NULL,
  owner_user_id TEXT,
  filters_json TEXT NOT NULL DEFAULT '{}',
  columns_json TEXT,
  grouping_json TEXT,
  ${SEARCH_COLUMN_SQL}
);
CREATE UNIQUE INDEX report_saved_filter_name_idx
  ON report_saved_filter (report_id, name_key) WHERE deleted_at IS NULL;

CREATE TABLE report_scheduled_export (
  ${COMMON_COLUMNS_SQL},
  report_id TEXT NOT NULL CHECK (length(report_id) BETWEEN 1 AND 120),
  saved_filter_id TEXT REFERENCES report_saved_filter (id),
  rule TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('xlsx', 'csv', 'pdf')),
  folder TEXT NOT NULL CHECK (length(folder) BETWEEN 1 AND 1000),
  owner_user_id TEXT,
  next_at TEXT,
  last_at TEXT,
  last_status TEXT CHECK (last_status IN ('ok', 'failed')),
  last_error TEXT,
  last_file TEXT
);
CREATE INDEX report_scheduled_export_report_idx
  ON report_scheduled_export (report_id) WHERE deleted_at IS NULL;
CREATE INDEX report_scheduled_export_next_idx
  ON report_scheduled_export (next_at) WHERE deleted_at IS NULL;
`;

/** The steps, in order: step `n` takes the tables from version `n - 1` to `n`. */
const REPORT_SCHEMA_STEPS: readonly string[] = [REPORT_SCHEMA_V1_SQL];

/** The version this package's stores expect. */
const REPORT_SCHEMA_VERSION = REPORT_SCHEMA_STEPS.length;

/** Options of `migrateReportSchema`. */
type MigrateReportOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the package's tables to `REPORT_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `report_schema`), inside one transaction. Idempotent.
 * Call it from a step of the host's migration chain after `migrateDataTables`. A database newer
 * than this package throws data's `SchemaTooNewError` instead of being changed.
 */
const migrateReportSchema = (
  db: SqlConnection,
  { transaction }: MigrateReportOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "report",
    steps: REPORT_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/** The version of the package's tables in `db` (0: none). Reads only. */
const reportSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "report");

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`, ORTAK §8): every engine declares it from here, so its name, layer, tables
 * and steps never drift between engines. It references no other module's tables (`after` is
 * empty).
 */
const REPORT_MODULE = Object.freeze({
  name: "report",
  layer: "infrastructure",
  tables: Object.freeze(Object.values(REPORT_TABLES)),
  steps: REPORT_SCHEMA_STEPS,
  after: Object.freeze([]),
} as const);

export {
  REPORT_MODULE,
  migrateReportSchema,
  REPORT_SCHEMA_V1_SQL,
  REPORT_SCHEMA_VERSION,
  reportSchemaVersion,
};
export type { MigrateReportOptions };
