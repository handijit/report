import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext, WriteOptions } from "@handijitcom/data/sqlite";
import {
  checkRule,
  nextOccurrence,
  parseRule,
  ruleFromJson,
  ruleToJson,
} from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";
import {
  EXPORT_FORMATS,
  exportFileName,
  reportPeriod,
  isGranted,
  presetRequest,
  REPORT_TEXTS,
  reportError,
} from "@handijitcom/report";
import type {
  ExportFormat,
  ReportDefinition,
  ReportPreset,
  ReportRequest,
  ReportTexts,
} from "@handijitcom/report";
import { instantToZonedTime } from "@handijitcom/date";

import { presetOf } from "./saved-filters";
import type { ReportActor, SavedFilterRow } from "./saved-filters";
import { REPORT_TABLES } from "./tables";

/** A scheduled export (`report_scheduled_export`) with this installation's run state. */
type ScheduledExport = {
  readonly id: string;
  readonly version: number;
  readonly reportId: string;
  /** The saved filter it applies on the day it runs, or null for the report's defaults. */
  readonly savedFilterId: string | null;
  /** When it runs (`@handijitcom/recurrence`). */
  readonly rule: CalendarRule;
  readonly format: ExportFormat;
  /** The folder the file is written to. */
  readonly folder: string;
  /** The user whose permissions a run reads with, or null in a program without users. */
  readonly ownerUserId: string | null;
  /** The next run here, or null when the rule has ended. */
  readonly nextAt: string | null;
  readonly lastAt: string | null;
  readonly lastStatus: "ok" | "failed" | null;
  readonly lastError: string | null;
  /** The file the last run wrote, or null. */
  readonly lastFile: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** What a new scheduled export holds. */
type ScheduledExportInput = {
  readonly reportId: string;
  readonly savedFilterId?: string | null;
  readonly rule: CalendarRule;
  readonly format: ExportFormat;
  readonly folder: string;
};

/** What an update changes; a part left out stays. */
type ScheduledExportPatch = Partial<Omit<ScheduledExportInput, "reportId">>;

/** One due export, as `runDue` hands it to the program's producer. */
type DueExport = {
  readonly export: ScheduledExport;
  readonly definition: ReportDefinition;
  /** The saved filter applied on the run's day (quick periods worked out). */
  readonly request: ReportRequest;
  /** The columns for the file, or null for the report's own choice. */
  readonly columns: readonly string[] | null;
  /** The run's instant and the company's day. */
  readonly at: string;
  readonly today: string;
  /** The file's name (`exportFileName`). */
  readonly fileName: string;
};

/** What the producer answers: the file it wrote, if it wrote one. */
type DueOutcome = { readonly file?: string | null } | void;

/** One run's outcome. */
type ScheduledRun = {
  readonly id: string;
  readonly status: "ok" | "failed";
  readonly file: string | null;
  readonly error: string | null;
  readonly nextAt: string | null;
};

/** Options of `createScheduledExports`. */
type ScheduledExportsOptions = {
  /** The program's report by id (`createReportRegistry(...).get`). */
  readonly report: (id: string) => ReportDefinition | undefined;
  /** The permission that changes another user's scheduled exports (`reports.manage`). */
  readonly managePermission?: string;
  /** The company's IANA time zone (default `Europe/Istanbul`). */
  readonly timeZone?: string;
  /** The program's texts (default `REPORT_TEXTS`). */
  readonly texts?: ReportTexts;
};

/** The scheduled exports of one file (`createScheduledExports`). */
type ScheduledExports = {
  save: (
    input: ScheduledExportInput,
    actor: ReportActor,
    options?: WriteOptions
  ) => ScheduledExport;
  update: (
    id: string,
    version: number,
    patch: ScheduledExportPatch,
    actor: ReportActor,
    options?: WriteOptions
  ) => ScheduledExport;
  remove: (
    id: string,
    version: number,
    actor: ReportActor,
    options?: WriteOptions
  ) => void;
  get: (id: string, actor: ReportActor) => ScheduledExport | undefined;
  /** The actor's own and everyone's (all of them with the manage permission), by next run. */
  list: (actor: ReportActor, reportId?: string) => ScheduledExport[];
  /** The exports due by `now` (default the file's clock). One a sync brought gets its next run. */
  due: (now?: string) => ScheduledExport[];
  /**
   * Runs the exports due by `now`, one after another: each is handed to `run` with its report,
   * its saved filter applied on the day and its file name; the outcome and the next run are kept
   * whatever happens, so one failing export never stops the others or runs again at once. Runs
   * missed while the program was closed are one run. `signal` stops before the next export.
   */
  runDue: (options: {
    run: (due: DueExport) => Promise<DueOutcome> | DueOutcome;
    now?: string;
    signal?: AbortSignal;
  }) => Promise<ScheduledRun[]>;
};

type ExportRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  report_id: string;
  saved_filter_id: string | null;
  rule: string;
  format: ExportFormat;
  folder: string;
  owner_user_id: string | null;
  next_at: string | null;
  last_at: string | null;
  last_status: "ok" | "failed" | null;
  last_error: string | null;
  last_file: string | null;
};

const toExport = (row: ExportRow): ScheduledExport => ({
  id: row.id,
  version: row.version,
  reportId: row.report_id,
  savedFilterId: row.saved_filter_id,
  rule: ruleFromJson(row.rule) as CalendarRule,
  format: row.format,
  folder: row.folder,
  ownerUserId: row.owner_user_id,
  nextAt: row.next_at,
  lastAt: row.last_at,
  lastStatus: row.last_status,
  lastError: row.last_error,
  lastFile: row.last_file,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** An absolute path on macOS, Linux or Windows (a drive or a network share). */
const ABSOLUTE = /^(\/|[A-Za-z]:[\\/]|\\\\[^\\])/;

/**
 * The scheduled exports of the reports (catalog §3, "zamanlanmış dışa aktarım"; bookkeeping
 * `reports.scheduledExport.*`, membership `reports.export` with a schedule): ordinary records
 * whose rule is `@handijitcom/recurrence`'s, kept in its own table. The file is written to a
 * folder: `runDue` hands each due export to the program's producer, which reads the report (a
 * report job), writes the file (`writeReport`, or a printout through `renderReportDocument`) and
 * puts it in the folder (`writeReportFile` with `node:fs`). Mailing the file is not built in;
 * the run state is local to the installation (ORTAK §3).
 */
const createScheduledExports = (
  context: DataContext,
  {
    report,
    managePermission = "reports.manage",
    timeZone = DEFAULT_TIME_ZONE,
    texts = REPORT_TEXTS,
  }: ScheduledExportsOptions
): ScheduledExports => {
  const store = createStore<ExportRow>(context, REPORT_TABLES.scheduledExport);
  const filters = createStore<SavedFilterRow>(
    context,
    REPORT_TABLES.savedFilter
  );
  const manages = (actor: ReportActor): boolean =>
    actor.granted.includes(managePermission);
  const visible = (row: ExportRow, actor: ReportActor): boolean =>
    row.owner_user_id === null ||
    row.owner_user_id === actor.userId ||
    manages(actor);
  const definitionFor = (id: string, actor: ReportActor): ReportDefinition => {
    const found = report(id);
    if (found === undefined) throw reportError(texts, "REPORT_NOT_FOUND");
    if (!isGranted(found.restricted, actor.granted))
      throw reportError(texts, "RESTRICTED");
    return found;
  };
  const nextAfter = (rule: CalendarRule, at: string): string | null =>
    nextOccurrence(rule, at, { timeZone })?.at ?? null;

  const checkRuleOf = (rule: unknown): string => {
    if (typeof rule === "object" && rule !== null && "meter" in rule)
      throw reportError(
        texts,
        "INVALID_SCHEDULE",
        { reason: texts.schedule.calendarOnly },
        "rule"
      );
    const [issue] = checkRule(rule);
    if (issue !== undefined)
      throw reportError(
        texts,
        "INVALID_SCHEDULE",
        { reason: issue.message },
        issue.path === "" ? "rule" : `rule.${issue.path}`
      );
    return ruleToJson(parseRule(rule));
  };
  const checkFormat = (format: unknown): ExportFormat => {
    if (!EXPORT_FORMATS.includes(format as ExportFormat))
      throw reportError(texts, "INVALID_FORMAT", {}, "format");
    return format as ExportFormat;
  };
  const checkFolder = (folder: unknown): string => {
    if (folder === null || folder === undefined || folder === "")
      throw reportError(texts, "FOLDER_REQUIRED", {}, "folder");
    if (typeof folder !== "string" || !ABSOLUTE.test(folder.trim()))
      throw reportError(texts, "INVALID_FOLDER", {}, "folder");
    return folder.trim();
  };
  const checkFilter = (
    id: string | null | undefined,
    reportId: string,
    actor: ReportActor
  ): string | null => {
    if (id === null || id === undefined) return null;
    const row = filters.get(id);
    if (
      row === undefined ||
      (row.owner_user_id !== null && row.owner_user_id !== actor.userId)
    )
      throw reportError(texts, "NOT_FOUND", {}, "savedFilterId");
    if (row.report_id !== reportId)
      throw reportError(texts, "FILTER_MISMATCH", {}, "savedFilterId");
    return id;
  };
  const requireOwn = (id: string, actor: ReportActor): ExportRow => {
    const row = store.get(id);
    if (row === undefined || !visible(row, actor))
      throw reportError(texts, "NOT_FOUND");
    if (row.owner_user_id !== actor.userId && !manages(actor))
      throw reportError(texts, "RESTRICTED");
    return row;
  };
  const due = (now: string = context.now()): ScheduledExport[] =>
    context.transaction(() => {
      // A schedule a sync brought, or one older than its run state: its next run from now.
      for (const row of store.list({
        where: "next_at IS NULL AND last_at IS NULL",
      })) {
        const next = nextAfter(toExport(row).rule, now);
        if (next !== null) store.setLocal(row.id, { next_at: next });
      }
      return store
        .list({
          where: "next_at IS NOT NULL AND next_at <= ?",
          params: [now],
          orderBy: "next_at, id",
        })
        .map(toExport);
    });

  return {
    save: (input, actor, options) =>
      context.transaction(() => {
        const definition = definitionFor(input.reportId, actor);
        const rule = checkRuleOf(input.rule);
        const format = checkFormat(input.format);
        const folder = checkFolder(input.folder);
        const savedFilterId = checkFilter(
          input.savedFilterId,
          definition.id,
          actor
        );
        const row = store.insert(
          {
            report_id: definition.id,
            saved_filter_id: savedFilterId,
            rule,
            format,
            folder,
            owner_user_id: actor.userId,
          },
          options
        );
        return toExport(
          store.setLocal(row.id, {
            next_at: nextAfter(toExport(row).rule, context.now()),
          })
        );
      }),
    update: (id, version, patch, actor, options) =>
      context.transaction(() => {
        const row = requireOwn(id, actor);
        definitionFor(row.report_id, actor);
        const values: Record<string, unknown> = {};
        if (patch.rule !== undefined) values.rule = checkRuleOf(patch.rule);
        if (patch.format !== undefined)
          values.format = checkFormat(patch.format);
        if ("folder" in patch) values.folder = checkFolder(patch.folder);
        if ("savedFilterId" in patch)
          values.saved_filter_id = checkFilter(
            patch.savedFilterId,
            row.report_id,
            actor
          );
        const updated = store.update(id, version, values, options);
        if (values.rule === undefined) return toExport(updated);
        return toExport(
          store.setLocal(id, {
            next_at: nextAfter(toExport(updated).rule, context.now()),
          })
        );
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
        : toExport(row);
    },
    list: (actor, reportId) =>
      store
        .list({
          ...(reportId === undefined
            ? {}
            : { where: "report_id = ?", params: [reportId] }),
          orderBy: "next_at IS NULL, next_at, id",
        })
        .filter((row) => visible(row, actor))
        .map(toExport),
    due,
    runDue: async ({ run, now, signal }) => {
      const at = now ?? context.now();
      const today = instantToZonedTime(Date.parse(at), { timeZone }).date;
      const runs: ScheduledRun[] = [];
      for (const item of due(at)) {
        if (signal?.aborted === true) break;
        let file: string | null = null;
        let error: string | null = null;
        try {
          const definition = report(item.reportId);
          if (definition === undefined)
            throw reportError(texts, "REPORT_NOT_FOUND");
          let preset: ReportPreset = { filters: {}, columns: null };
          if (item.savedFilterId !== null) {
            const saved = filters.get(item.savedFilterId);
            if (saved === undefined) throw reportError(texts, "NOT_FOUND");
            preset = presetOf(saved);
          }
          const { request, columns } = presetRequest(preset, today);
          const outcome = await run({
            export: item,
            definition,
            request,
            columns,
            at,
            today,
            fileName: exportFileName(
              definition.title,
              at,
              item.format,
              timeZone,
              reportPeriod(definition, request.filters)
            ),
          });
          file = outcome?.file ?? null;
        } catch (failure) {
          error = failure instanceof Error ? failure.message : String(failure);
        }
        const nextAt = nextAfter(item.rule, at);
        store.setLocal(item.id, {
          next_at: nextAt,
          last_at: at,
          last_status: error === null ? "ok" : "failed",
          last_error: error,
          last_file: file,
        });
        runs.push({
          id: item.id,
          status: error === null ? "ok" : "failed",
          file,
          error,
          nextAt,
        });
      }
      return runs;
    },
  };
};

export type {
  DueExport,
  DueOutcome,
  ScheduledExport,
  ScheduledExportInput,
  ScheduledExportPatch,
  ScheduledExports,
  ScheduledExportsOptions,
  ScheduledRun,
};
export { createScheduledExports };
