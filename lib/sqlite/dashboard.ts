import type { SqlConnection } from "@handijitcom/data/sqlite";
import {
  companionFields,
  isReportError,
  tileLimit,
  visibleTiles,
} from "@handijitcom/report";
import type {
  DashboardTile,
  DashboardTileResult,
  FilterValues,
  ReportRow,
  ReportValue,
} from "@handijitcom/report";

import { columnValue, scalarOf } from "./run-report";

/** Options of `runDashboardTiles`. */
type DashboardOptions = {
  /** The permissions of the user (or the LAN session) the dashboard is for (default none). */
  granted?: readonly string[];
  /**
   * The values the tiles' sources read: the company's day, the user, a LAN session's branch
   * (`{ today: "2026-11-14", branch: "…" }`).
   */
  values?: FilterValues;
};

/** The SQL and parameters of a tile's source. */
const sourceOf = (
  tile: DashboardTile,
  values: FilterValues
): { sql: string; params: readonly ReportValue[] } => {
  const given =
    typeof tile.source === "string"
      ? { sql: tile.source }
      : tile.source(values);
  const sql: unknown = given.sql;
  const params: unknown = given.params ?? [];
  if (typeof sql !== "string" || sql.trim() === "")
    throw new TypeError(
      `tile ${JSON.stringify(tile.id)}: the source gave no SQL`
    );
  if (
    !Array.isArray(params) ||
    !params.every(
      (param) =>
        param === null || typeof param === "string" || Number.isFinite(param)
    )
  )
    throw new TypeError(
      `tile ${JSON.stringify(tile.id)}: the source's parameters are text, numbers or null`
    );
  return {
    sql: sql.trim().replace(/;\s*$/, ""),
    params: params as ReportValue[],
  };
};

/** Reads one tile's rows: the source's own order, one more than the limit to know of more. */
const readTile = (
  db: SqlConnection,
  tile: DashboardTile,
  values: FilterValues
): { rows: ReportRow[]; more: boolean } => {
  const { sql, params } = sourceOf(tile, values);
  const limit = tileLimit(tile);
  const raw = db
    .prepare(`SELECT * FROM (${sql}) LIMIT ${String(limit + 1)}`)
    .all(...params) as Record<string, unknown>[];
  const fields = [...new Set(tile.columns.flatMap(companionFields))].filter(
    (field) => !tile.columns.some((column) => column.key === field)
  );
  const rows = raw.slice(0, limit).map((item, index): ReportRow => {
    const rowValues: Record<string, ReportValue> = {};
    for (const column of tile.columns)
      rowValues[column.key] = columnValue(tile.id, column, item[column.key]);
    for (const field of fields)
      rowValues[field] = scalarOf(tile.id, field, item[field]);
    const key =
      tile.rowKey === undefined
        ? index
        : scalarOf(tile.id, tile.rowKey, item[tile.rowKey]);
    return { key: String(key), values: rowValues };
  });
  return { rows, more: raw.length > limit };
};

/**
 * The dashboard's tiles for a user or a LAN session (bookkeeping `reports.dashboard.get`,
 * membership `reports.dashboard`): each tile the user may see, read in the data process over
 * the program's connection, in the given order. A tile that fails does not take the dashboard
 * with it: its result says why (a `ReportError`'s code and sentence, or the error's message),
 * the others are read. A tile the user may not see is left out, as the catalogue leaves out a
 * report.
 */
const runDashboardTiles = (
  db: SqlConnection,
  tiles: readonly DashboardTile[],
  { granted = [], values = {} }: DashboardOptions = {}
): DashboardTileResult[] =>
  visibleTiles(tiles, granted).map((tile): DashboardTileResult => {
    try {
      return { id: tile.id, status: "ok", ...readTile(db, tile, values) };
    } catch (error) {
      return {
        id: tile.id,
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
        ...(isReportError(error) ? { code: error.code } : {}),
      };
    }
  });

export type { DashboardOptions };
export { runDashboardTiles };
