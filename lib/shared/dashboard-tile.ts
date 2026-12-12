import type {
  ReportColumn,
  ReportSource,
  ReportValueKind,
} from "../types/definition";
import type { ReportRow } from "../types/request";
import { isGranted } from "./columns";
import { checkColumn, checkName, isText } from "./define-report";

/**
 * A dashboard tile's data (catalog Ç6: "pano kutusu verisi `report`, pano düzeni `app-kit`"):
 * one `SELECT` of the engine, like a report's source, and what its rows are.
 *
 * - `value`: one figure (today's collections, overdue debt). Its one numeric column; a row per
 *   currency or unit when the figure has more than one (lira and dollars are never added up).
 * - `list`: the first rows of a short list (sessions today, contracts ending), in the source's
 *   own `ORDER BY`.
 * - `series`: points for a chart, a label column (a day, a month, a name) and a numeric one.
 *
 * A tile is shown whole or not at all: `restricted` guards the tile, never one of its columns.
 */
type DashboardTile = {
  /** The tile's id, unique in a program (`"collection.today"`). */
  readonly id: string;
  /** The title on the tile. */
  readonly title: string;
  /** A sentence under the title. */
  readonly description?: string;
  /** The permission that shows the tile at all (`"finance.read"`). */
  readonly restricted?: string;
  /** What the rows are. */
  readonly kind: "value" | "list" | "series";
  /**
   * The SQL: one `SELECT`, or a function of the dashboard's values (the day, the user, a LAN
   * session's branch) that returns it with its parameters.
   */
  readonly source: ReportSource;
  /** The columns: one numeric for a value, a label and a numeric for a series, any for a list. */
  readonly columns: readonly ReportColumn[];
  /** The result column that tells a list's rows apart (default the row's position). */
  readonly rowKey?: string;
  /** Most rows (default 12 for a value, 5 for a list, 60 for a series; at most 400). */
  readonly limit?: number;
  /** Where the tile leads when clicked: a route or report id the program knows. */
  readonly link?: string;
};

/** A tile's rows as the dashboard reads them. */
type DashboardTileResult =
  | {
      readonly id: string;
      readonly status: "ok";
      /** The rows, each with its key and its values by column (and companion field). */
      readonly rows: readonly ReportRow[];
      /** More rows matched than the tile's limit. */
      readonly more: boolean;
    }
  | {
      readonly id: string;
      readonly status: "failed";
      /** The sentence for the tile (a `ReportError`'s), or the error's message. */
      readonly message: string;
      /** A `ReportError`'s code, when it was one. */
      readonly code?: string;
    };

/** The most rows a tile reads. */
const MAX_TILE_ROWS = 400;

const DEFAULT_TILE_LIMITS = { value: 12, list: 5, series: 60 } as const;

const NUMERIC: ReadonlySet<ReportValueKind> = new Set([
  "integer",
  "money",
  "quantity",
  "price",
  "rate",
  "pct",
  "ppm",
  "scaled",
]);

const LABELS: ReadonlySet<ReportValueKind> = new Set([
  "text",
  "code",
  "date",
  "instant",
]);

const fail = (id: string, problem: string): never => {
  throw new TypeError(`defineDashboardTile(${JSON.stringify(id)}): ${problem}`);
};

/** Runs one of defineReport's checks under the tile's name. */
const asTile = (work: () => void): void => {
  try {
    work();
  } catch (error) {
    throw new TypeError(
      (error as Error).message.replace(/^defineReport/, "defineDashboardTile"),
      { cause: error }
    );
  }
};

/** The rows a tile reads at most. */
const tileLimit = (tile: DashboardTile): number =>
  tile.limit ?? DEFAULT_TILE_LIMITS[tile.kind];

/**
 * Checks a dashboard tile once, where it is declared, and returns it unchanged; a mistake is a
 * `TypeError` naming the tile and the part. The columns are checked as a report's are.
 */
const defineDashboardTile = <Tile extends DashboardTile>(tile: Tile): Tile => {
  if (typeof tile !== "object" || tile === null || !isText(tile.id))
    throw new TypeError("defineDashboardTile: a tile needs an id");
  const { id } = tile;
  if (!isText(tile.title)) fail(id, "a tile needs a title");
  if (!(tile.kind in DEFAULT_TILE_LIMITS))
    fail(id, 'the kind is "value", "list" or "series"');
  if (!isText(tile.source) && typeof tile.source !== "function")
    fail(id, "the source is a SELECT statement or a function that returns one");
  if (tile.restricted !== undefined && !isText(tile.restricted))
    fail(id, "restricted names a permission");
  if (tile.link !== undefined && !isText(tile.link))
    fail(id, "the link names a route");
  if (!Array.isArray(tile.columns) || tile.columns.length === 0)
    fail(id, "a tile needs at least one column");
  const keys = new Set<string>();
  for (const column of tile.columns) {
    asTile(() => checkColumn(id, column));
    if (keys.has(column.key)) fail(id, `two columns are named "${column.key}"`);
    keys.add(column.key);
    if (column.restricted !== undefined)
      fail(
        id,
        `column "${column.key}": a tile is guarded whole (restricted on the tile), not by column`
      );
  }
  const [first, second] = tile.columns as [ReportColumn, ReportColumn];
  if (
    tile.kind === "value" &&
    (tile.columns.length !== 1 || !NUMERIC.has(first.kind))
  )
    fail(id, "a value tile has one numeric column");
  if (
    tile.kind === "series" &&
    (tile.columns.length !== 2 ||
      !LABELS.has(first.kind) ||
      !NUMERIC.has(second.kind))
  )
    fail(id, "a series tile has a label column and a numeric column");
  if (tile.rowKey !== undefined)
    asTile(() => checkName(id, "the row key", tile.rowKey));
  if (
    tile.limit !== undefined &&
    !(
      Number.isInteger(tile.limit) &&
      tile.limit >= 1 &&
      tile.limit <= MAX_TILE_ROWS
    )
  )
    fail(id, `the limit is 1 to ${String(MAX_TILE_ROWS)} rows`);
  return tile;
};

/** The tiles of a dashboard the user may see, in their order. */
const visibleTiles = <Tile extends DashboardTile>(
  tiles: readonly Tile[],
  granted: readonly string[]
): Tile[] => tiles.filter((tile) => isGranted(tile.restricted, granted));

export type { DashboardTile, DashboardTileResult };
export { defineDashboardTile, MAX_TILE_ROWS, tileLimit, visibleTiles };
