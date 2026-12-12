import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext, WriteOptions } from "@handijitcom/data/sqlite";
import { checkPreset, REPORT_TEXTS, reportError } from "@handijitcom/report";
import type {
  ReportDefinition,
  ReportPreset,
  ReportTexts,
  SavedFilterValues,
} from "@handijitcom/report";
import { compareTr } from "@handijitcom/tr";

import { REPORT_TABLES } from "./tables";

/** Who acts: the user (null in a program without users) and the user's permissions. */
type ReportActor = {
  readonly userId: string | null;
  readonly granted: readonly string[];
};

/** A saved filter (`report_saved_filter`). */
type SavedFilter = {
  readonly id: string;
  readonly version: number;
  readonly reportId: string;
  /** What the user called it ("Bu ayın satışları"). */
  readonly name: string;
  /** Its owner, or null when it is everyone's. */
  readonly ownerUserId: string | null;
  /** The filters, columns and grouping it applies. */
  readonly preset: ReportPreset;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** What a new saved filter holds. */
type SavedFilterInput = {
  readonly reportId: string;
  readonly name: string;
  /** Everyone's (needs the manage permission) instead of the actor's own (default false). */
  readonly shared?: boolean;
  readonly filters: SavedFilterValues;
  readonly columns?: readonly string[] | null;
  readonly grouping?: string | null;
};

/** What an update changes; a part left out stays. */
type SavedFilterPatch = Partial<Omit<SavedFilterInput, "reportId">>;

/** Options of `createSavedFilters`. */
type SavedFiltersOptions = {
  /** The program's report by id (`createReportRegistry(...).get`). */
  readonly report: (id: string) => ReportDefinition | undefined;
  /** The permission that saves, changes and removes everyone's filters (`reports.manage`). */
  readonly managePermission?: string;
  /** The program's texts (default `REPORT_TEXTS`). */
  readonly texts?: ReportTexts;
};

/** The saved filters of one file (`createSavedFilters`). */
type SavedFilters = {
  /** Saves a filter; a name the report already has is `NAME_TAKEN`. */
  save: (
    input: SavedFilterInput,
    actor: ReportActor,
    options?: WriteOptions
  ) => SavedFilter;
  /** Renames, re-shares or changes a filter under the optimistic lock (`VERSION_CONFLICT`). */
  update: (
    id: string,
    version: number,
    patch: SavedFilterPatch,
    actor: ReportActor,
    options?: WriteOptions
  ) => SavedFilter;
  /** Soft-deletes a filter (it waits in the bin like any record; data's undo brings it back). */
  remove: (
    id: string,
    version: number,
    actor: ReportActor,
    options?: WriteOptions
  ) => void;
  /** The filter, when the actor may see it: everyone's, or the actor's own. */
  get: (id: string, actor: ReportActor) => SavedFilter | undefined;
  /** The report's filters the actor may see, by name in the Turkish alphabet. */
  list: (reportId: string, actor: ReportActor) => SavedFilter[];
};

type SavedFilterRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  report_id: string;
  name: string;
  owner_user_id: string | null;
  filters_json: string;
  columns_json: string | null;
  grouping_json: string | null;
};

/** The preset a saved filter's row keeps. */
const presetOf = (
  row: Pick<SavedFilterRow, "filters_json" | "columns_json" | "grouping_json">
): ReportPreset => ({
  filters: JSON.parse(row.filters_json) as SavedFilterValues,
  columns:
    row.columns_json === null
      ? null
      : (JSON.parse(row.columns_json) as string[]),
  ...(row.grouping_json === null
    ? {}
    : { grouping: JSON.parse(row.grouping_json) as string | null }),
});

const toSavedFilter = (row: SavedFilterRow): SavedFilter => ({
  id: row.id,
  version: row.version,
  reportId: row.report_id,
  name: row.name,
  ownerUserId: row.owner_user_id,
  preset: presetOf(row),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** The columns that keep a preset. */
const presetColumns = (
  preset: ReportPreset
): Record<string, string | null> => ({
  filters_json: JSON.stringify(preset.filters),
  columns_json: preset.columns === null ? null : JSON.stringify(preset.columns),
  grouping_json:
    preset.grouping === undefined ? null : JSON.stringify(preset.grouping),
});

/**
 * The saved filters of the report screens (catalog §3, "kayıtlı süzgeç"; bookkeeping
 * `reports.savedFilter.*`): ordinary records of the data contract (`main`, synced,
 * soft-deleted, journaled). A filter is the actor's own, or everyone's when saved shared, which
 * needs the manage permission, as changing or removing one does. Each is checked against its
 * report and the actor's permissions (`checkPreset`), so nothing guarded is saved by someone who
 * may not use it; a period chosen as a quick period is kept as one.
 */
const createSavedFilters = (
  context: DataContext,
  {
    report,
    managePermission = "reports.manage",
    texts = REPORT_TEXTS,
  }: SavedFiltersOptions
): SavedFilters => {
  const store = createStore<SavedFilterRow>(context, REPORT_TABLES.savedFilter);
  const definitionOf = (id: string): ReportDefinition => {
    const found = report(id);
    if (found === undefined) throw reportError(texts, "REPORT_NOT_FOUND");
    return found;
  };
  const nameOf = (name: unknown): string => {
    if (typeof name !== "string" || name.trim() === "")
      throw reportError(texts, "NAME_REQUIRED", {}, "name");
    return name.trim().slice(0, 120);
  };
  const assertFree = (reportId: string, name: string, except = ""): void => {
    const taken = store.count({
      where: "report_id = ? AND name_key = ? AND id <> ?",
      params: [reportId, uniqueKey(name), except],
    });
    if (taken > 0) throw reportError(texts, "NAME_TAKEN", { name }, "name");
  };
  const ownerFor = (shared: boolean, actor: ReportActor): string | null => {
    if (shared ? !actor.granted.includes(managePermission) : !actor.userId)
      throw reportError(texts, "RESTRICTED");
    return shared ? null : actor.userId;
  };
  const visible = (row: SavedFilterRow, actor: ReportActor): boolean =>
    row.owner_user_id === null || row.owner_user_id === actor.userId;
  const mayChange = (row: SavedFilterRow, actor: ReportActor): boolean =>
    row.owner_user_id === null
      ? actor.granted.includes(managePermission)
      : row.owner_user_id === actor.userId;
  const requireOwn = (id: string, actor: ReportActor): SavedFilterRow => {
    const row = store.get(id);
    if (row === undefined || !visible(row, actor))
      throw reportError(texts, "NOT_FOUND");
    if (!mayChange(row, actor)) throw reportError(texts, "RESTRICTED");
    return row;
  };
  return {
    save: (input, actor, options) =>
      context.transaction(() => {
        const definition = definitionOf(input.reportId);
        const name = nameOf(input.name);
        const owner = ownerFor(input.shared === true, actor);
        const preset = checkPreset(
          definition,
          {
            filters: input.filters,
            columns: input.columns ?? null,
            ...(input.grouping === undefined
              ? {}
              : { grouping: input.grouping }),
          },
          { granted: actor.granted, texts }
        );
        assertFree(definition.id, name);
        return toSavedFilter(
          store.insert(
            {
              report_id: definition.id,
              name,
              name_key: uniqueKey(name),
              owner_user_id: owner,
              ...presetColumns(preset),
            },
            options
          )
        );
      }),
    update: (id, version, patch, actor, options) =>
      context.transaction(() => {
        const row = requireOwn(id, actor);
        const definition = definitionOf(row.report_id);
        const current = toSavedFilter(row).preset;
        const values: Record<string, unknown> = {};
        if (patch.name !== undefined) {
          const name = nameOf(patch.name);
          assertFree(row.report_id, name, id);
          values.name = name;
          values.name_key = uniqueKey(name);
        }
        if (patch.shared !== undefined)
          values.owner_user_id = ownerFor(patch.shared, actor);
        const preset = checkPreset(
          definition,
          {
            filters: patch.filters ?? current.filters,
            columns:
              patch.columns === undefined ? current.columns : patch.columns,
            ...("grouping" in patch
              ? { grouping: patch.grouping }
              : current.grouping === undefined
                ? {}
                : { grouping: current.grouping }),
          },
          { granted: actor.granted, texts }
        );
        Object.assign(values, presetColumns(preset));
        return toSavedFilter(store.update(id, version, values, options));
      }),
    remove: (id, version, actor, options) => {
      context.transaction(() => {
        requireOwn(id, actor);
        store.remove(id, version, options);
      });
    },
    get: (id, actor) => {
      const row = store.get(id);
      return row === undefined || !visible(row, actor)
        ? undefined
        : toSavedFilter(row);
    },
    list: (reportId, actor) =>
      store
        .list({
          where:
            "report_id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)",
          params: [reportId, actor.userId ?? ""],
        })
        .map(toSavedFilter)
        .sort((a, b) => compareTr(a.name, b.name)),
  };
};

export type {
  ReportActor,
  SavedFilter,
  SavedFilterInput,
  SavedFilterPatch,
  SavedFilters,
  SavedFiltersOptions,
};
export type { SavedFilterRow };
export { createSavedFilters, presetOf };
