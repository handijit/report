import { newId } from "@handijitcom/data";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { REPORT_TEXTS, reportError } from "@handijitcom/report";
import type {
  ReportDefinition,
  ReportProgress,
  ReportRequest,
  ReportRow,
} from "@handijitcom/report";

import { readReport } from "./run-report";
import type { ReadOptions, ReportReading } from "./run-report";

/** Options of a report job. */
type ReportJobOptions = ReadOptions & {
  /** Stops the reading before its next page; the job then fails with `WRONG_STATUS` (`CANCELLED`). */
  signal?: AbortSignal;
  /** Called when the count is known and after every page. */
  onProgress?: (progress: ReportProgress) => void;
  /** After how long a reading counts as slow: the screen shows its progress (default 10 s). */
  slowAfterMs?: number;
  /** The clock in milliseconds (default `Date.now`). */
  now?: () => number;
};

/** A whole report read by a job: its count, totals and every row, page by page. */
type CollectedReading = ReportReading & {
  /** Every row, in order. */
  readonly rows: readonly ReportRow[];
};

/** A report job the data process runs (`createReportJobs`). */
type ReportJob = {
  readonly id: string;
  /** The whole reading, or a `ReportError` (`WRONG_STATUS`, reason `CANCELLED`, when it was cancelled). */
  readonly done: Promise<CollectedReading>;
};

/** The report jobs of the data process (`createReportJobs`). */
type ReportJobs = {
  /** Starts reading a whole report; its progress is read by id while it runs. */
  start: (
    db: SqlConnection,
    definition: ReportDefinition,
    request?: ReportRequest,
    options?: Omit<ReportJobOptions, "signal" | "onProgress">
  ) => ReportJob;
  /** The job's progress, or undefined for an id it does not know (or forgot). */
  progress: (id: string) => ReportProgress | undefined;
  /** Cancels a running job; false when it is not running. */
  cancel: (id: string) => boolean;
  /** Drops a finished job's progress. */
  forget: (id: string) => void;
  /** The ids of the jobs still running. */
  running: () => string[];
};

/** The time a reading runs before the screen shows its progress (membership §6.5: 10 s). */
const SLOW_AFTER_MS = 10_000;

/** The most finished jobs whose progress is kept for a screen to read. */
const KEPT_FINISHED = 100;

/** Lets the data process answer other requests between two pages (a timer's turn). */
const yieldTurn = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Reads a whole report in the data process without holding it (catalog §3, "veri sürecinde
 * sorgu işçisi"): the count and totals first, then the rows page by page through the same
 * keyset paging as the screen, giving the process's other requests their turn between pages.
 * Progress is reported after the count and after every page, `slow` once it runs past
 * `slowAfterMs`; the signal cancels it before its next page (one statement is never cut, and
 * each page is at most `pageSize` rows). The result works as a `ReportReading` for
 * `writeReport` and holds the rows for a printout.
 */
const readReportJob = async (
  db: SqlConnection,
  definition: ReportDefinition,
  request: ReportRequest = {},
  options: ReportJobOptions = {}
): Promise<CollectedReading> => {
  const {
    signal,
    onProgress,
    slowAfterMs = SLOW_AFTER_MS,
    now = Date.now,
    texts = REPORT_TEXTS,
    ...readOptions
  } = options;
  const started = now();
  let rowsRead = 0;
  let total: number | null = null;
  const report = (state: ReportProgress["state"]): void => {
    const elapsedMs = now() - started;
    onProgress?.({
      state,
      read: rowsRead,
      total,
      elapsedMs,
      slow: elapsedMs >= slowAfterMs,
    });
  };
  const check = (): void => {
    if (signal?.aborted === true) {
      report("cancelled");
      throw reportError(texts, "CANCELLED");
    }
  };
  try {
    await yieldTurn();
    check();
    const reading = readReport(db, definition, request, {
      ...readOptions,
      texts,
    });
    total = reading.total;
    report("running");
    const pages: (readonly ReportRow[])[] = [];
    for (const page of reading.pages()) {
      pages.push(page);
      rowsRead += page.length;
      report("running");
      await yieldTurn();
      check();
    }
    report("done");
    return {
      total: reading.total,
      totals: reading.totals,
      note: reading.note,
      rows: pages.flat(),
      pages: function* replay() {
        yield* pages;
      },
    };
  } catch (error) {
    if (!(signal?.aborted === true)) report("failed");
    throw error;
  }
};

/**
 * The report jobs of the data process: each runs `readReportJob` with its own cancel, and its
 * progress is kept by id, so the screen asks for it across the process boundary
 * (`reports.run` and `reports.export` with progress and cancel; bookkeeping "işçide, iptal
 * edilebilir", membership "10 sn üstü ilerleme, iptal"). A finished job keeps only its
 * progress, never its rows; the oldest finished ones are dropped past a hundred.
 */
const createReportJobs = ({
  slowAfterMs = SLOW_AFTER_MS,
  now = Date.now,
}: { slowAfterMs?: number; now?: () => number } = {}): ReportJobs => {
  const jobs = new Map<
    string,
    { controller: AbortController; progress: ReportProgress }
  >();
  const isRunning = (progress: ReportProgress): boolean =>
    progress.state === "running";
  const trim = (): void => {
    const finished = [...jobs].filter(([, job]) => !isRunning(job.progress));
    for (const [id] of finished.slice(
      0,
      Math.max(0, finished.length - KEPT_FINISHED)
    ))
      jobs.delete(id);
  };
  return {
    start: (db, definition, request = {}, options = {}) => {
      const id = newId();
      const controller = new AbortController();
      const job = {
        controller,
        progress: {
          state: "running",
          read: 0,
          total: null,
          elapsedMs: 0,
          slow: false,
        } as ReportProgress,
      };
      jobs.set(id, job);
      const done = readReportJob(db, definition, request, {
        slowAfterMs,
        now,
        ...options,
        signal: controller.signal,
        onProgress: (progress) => {
          job.progress = progress;
        },
      });
      void done.then(trim, trim);
      return { id, done };
    },
    progress: (id) => jobs.get(id)?.progress,
    cancel: (id) => {
      const job = jobs.get(id);
      if (job === undefined || !isRunning(job.progress)) return false;
      job.controller.abort();
      return true;
    },
    forget: (id) => {
      const job = jobs.get(id);
      if (job !== undefined && !isRunning(job.progress)) jobs.delete(id);
    },
    running: () =>
      [...jobs].filter(([, job]) => isRunning(job.progress)).map(([id]) => id),
  };
};

export type { CollectedReading, ReportJob, ReportJobOptions, ReportJobs };
export { createReportJobs, readReportJob, SLOW_AFTER_MS };
