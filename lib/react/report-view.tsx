import {
  createFormat,
  DEFAULT_TIME_ZONE,
  fillText,
  todayIso,
} from "@handijitcom/app-kit";
import type { Format } from "@handijitcom/app-kit";
import { hasOpenDialog, Page, TableCard } from "@handijitcom/app-kit/react";
import {
  describeFilters,
  initialValues,
  isGranted,
  visibleColumns,
} from "@handijitcom/report";
import type {
  FilterValues,
  ReportChoice,
  ReportColumn,
  ReportPage,
  ReportProgress,
  ReportRequest,
  ReportRow,
  ReportSort,
  SourcelessReport,
} from "@handijitcom/report";
import {
  Alert,
  Button,
  Checkbox,
  Menu,
  Popover,
  Progress,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import {
  Download,
  FileEarmarkSpreadsheet,
  FiletypeCsv,
  LayoutThreeColumns,
  Printer,
} from "react-bootstrap-icons";

import { ReportFilterBar } from "./report-filter-bar";
import { ReportTable } from "./report-table";
import { useReportTexts } from "./texts";
import { useReportPages } from "./use-report-pages";

/** What the screen shows: the request without a cursor, the columns and the filters in words. */
type ReportViewState = {
  /** The filters, the sort and the grouping, for `readReport` or `runReport`. */
  request: ReportRequest;
  /** The columns the user sees, by key, for a file or a printout. */
  columns: readonly string[];
  /** The filters in words, for a printout's subtitle. */
  filters: readonly string[];
};

/** Props of `ReportView`. */
type ReportViewProps = {
  /** The report. */
  definition: SourcelessReport;
  /** Reads a page in the data process (`runReport` behind the program's bridge). */
  fetchPage: (request: ReportRequest) => Promise<ReportPage>;
  /** The permissions of the user (default none). */
  granted?: readonly string[];
  /** The company's day (default today in `timeZone`). */
  today?: string;
  /** The company's IANA time zone (default `Europe/Istanbul`). */
  timeZone?: string;
  /** The program's formatters (default app-kit's Turkish ones in `timeZone`). */
  format?: Format;
  /** The choices of filters whose options the host loads (warehouses), by filter key. */
  options?: Readonly<Record<string, readonly ReportChoice[]>>;
  /** Values laid over the defaults when the report opens (from a route: a lot number). */
  values?: FilterValues;
  /**
   * The grouping the report opens with: a key, null for one row per source row (default the
   * definition's). With `values` and `columns`, a saved filter applied (`presetRequest`); give
   * the view a new `key` to apply another.
   */
  grouping?: string | null;
  /** The columns the report opens with, by key (default those not marked `hidden`). */
  columns?: readonly string[] | null;
  /** Called with the screen's state whenever it changes (to save it as a filter). */
  onStateChange?: (state: ReportViewState) => void;
  /**
   * A report job's progress (`createReportJobs`): past its slow mark the view shows it with a
   * cancel button.
   */
  progress?: ReportProgress | null;
  /** Cancels the running job. */
  onCancel?: () => void;
  /** Rows per page (default 200). */
  pageSize?: number;
  /** Writes the whole report to a file; a returned path is shown in the notice. ⌘E: Excel. */
  onExport?: (
    format: "xlsx" | "csv",
    state: ReportViewState
  ) => Promise<string | null | undefined | void> | void;
  /** Prints the report. ⌘P. */
  onPrint?: (state: ReportViewState) => Promise<unknown> | void;
  /** Enter or a double click on a row. */
  onOpen?: (row: ReportRow) => void;
  /** A row's tint. */
  rowTone?: (row: ReportRow) => "warning" | "danger" | "muted" | null;
  /** A cell of the program's own; undefined falls back to the formatted text. */
  renderCell?: (column: ReportColumn, row: ReportRow) => ReactNode;
  /** More buttons beside export and print ("Stok ekranında aç"). */
  actions?: ReactNode;
  /** The line under the title (default the report's description). */
  subtitle?: ReactNode;
  /** A back arrow before the title (app-kit 1–5); with app-kit 6 Back is the shell's and this is ignored. */
  hasBack?: boolean;
  /** `data-testid` of the page. */
  testId?: string;
};

/** The first required filter without a value, or undefined. */
const missingRequired = (
  definition: SourcelessReport,
  values: FilterValues,
  granted: readonly string[]
): string | undefined =>
  (definition.filters ?? []).find((filter) => {
    if (filter.required !== true || !isGranted(filter.restricted, granted))
      return false;
    const value = values[filter.key];
    return (
      value === null ||
      value === undefined ||
      value === "" ||
      (typeof value === "object" && value.from === null && value.to === null)
    );
  })?.label;

/** Only the values of filters the user may use, nothing empty: what a request carries. */
const requestValues = (
  definition: SourcelessReport,
  values: FilterValues,
  granted: readonly string[]
): FilterValues => {
  const kept: Record<string, FilterValues[string]> = {};
  for (const filter of definition.filters ?? []) {
    const value = values[filter.key];
    if (
      value === null ||
      value === undefined ||
      !isGranted(filter.restricted, granted)
    )
      continue;
    kept[filter.key] = value;
  }
  return kept;
};

/** A failure's sentence. */
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * A report on one screen, in one card (TASARIM §6): the filter bar, then the rows with their
 * totals on app-kit's `VirtualTable` (keyset pages as the list scrolls), sortable headers, the grouping, a column
 * chooser, the report's note under the table, and the host's export (⌘E Excel, or CSV) and print (⌘P) with the current filters.
 * A report the user may not see shows why; a required filter shows what to enter first.
 */
const ReportView = ({
  definition,
  fetchPage,
  granted = [],
  timeZone = DEFAULT_TIME_ZONE,
  today = todayIso(undefined, timeZone),
  format,
  options = {},
  values: given = {},
  grouping: givenGrouping,
  columns: givenColumns = null,
  onStateChange,
  progress = null,
  onCancel,
  pageSize = 200,
  onExport,
  onPrint,
  onOpen,
  rowTone,
  renderCell,
  actions,
  subtitle,
  hasBack = false,
  testId,
}: ReportViewProps): ReactElement => {
  const texts = useReportTexts();
  const formatter = useMemo(
    () => format ?? createFormat({ timeZone }),
    [format, timeZone]
  );
  const [values, setValues] = useState<FilterValues>(() => ({
    ...initialValues(definition, today),
    ...given,
  }));
  const [grouping, setGrouping] = useState<string | null>(
    givenGrouping === undefined
      ? (definition.defaultGrouping ?? null)
      : givenGrouping
  );
  const [sort, setSort] = useState<ReportSort | null>(null);
  const [selected, setSelected] = useState<readonly string[] | null>(
    givenColumns
  );
  const [isExporting, setExporting] = useState(false);
  const [isPrinting, setPrinting] = useState(false);

  const isAllowed = isGranted(definition.restricted, granted);
  const missing = missingRequired(definition, values, granted);
  const filters = useMemo(
    () => requestValues(definition, values, granted),
    [definition, values, granted]
  );
  const request = useMemo<ReportRequest>(
    () => ({ filters, sort, grouping, limit: pageSize }),
    [filters, sort, grouping, pageSize]
  );
  const pages = useReportPages(
    fetchPage,
    isAllowed && missing === undefined ? request : null,
    texts.errors.INVALID_REQUEST
  );

  const choosable = visibleColumns(definition, {
    granted,
    grouping,
    selected: definition.columns.map((column) => column.key),
  });
  const columns = visibleColumns(definition, { granted, grouping, selected });
  const chosen = columns.map((column) => column.key);

  const state = (): ReportViewState => ({
    request: { filters, sort, grouping },
    columns: visibleColumns(definition, {
      target: "file",
      granted,
      grouping,
      selected,
    }).map((column) => column.key),
    filters: describeFilters(
      definition,
      { values: filters, grouping, options },
      { format: formatter, texts }
    ),
  });
  const isReady = isAllowed && missing === undefined;
  const announce = useEffectEvent(() => {
    onStateChange?.(state());
  });
  useEffect(() => {
    announce();
  }, [filters, sort, grouping, selected]);

  const runExport = async (kind: "xlsx" | "csv"): Promise<void> => {
    if (onExport === undefined || isExporting || !isReady) return;
    setExporting(true);
    try {
      const path = await onExport(kind, state());
      if (typeof path === "string" && path !== "")
        toast.success(texts.view.exported, { description: path });
    } catch (error) {
      toast.error(texts.view.exportFailed, { description: messageOf(error) });
    } finally {
      setExporting(false);
    }
  };

  const runPrint = async (): Promise<void> => {
    if (onPrint === undefined || isPrinting || !isReady) return;
    setPrinting(true);
    try {
      await onPrint(state());
    } catch (error) {
      toast.error(texts.view.printFailed, { description: messageOf(error) });
    } finally {
      setPrinting(false);
    }
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey)
      return;
    if (hasOpenDialog()) return;
    const key = event.key.toLowerCase();
    if (key === "e" && onExport !== undefined) {
      event.preventDefault();
      void runExport("xlsx");
    } else if (key === "p" && onPrint !== undefined) {
      event.preventDefault();
      void runPrint();
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      onKey(event);
    };
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
    };
  }, []);

  const toggle = (key: string, isOn: boolean): void => {
    const next = choosable
      .map((column) => column.key)
      .filter((candidate) =>
        candidate === key ? isOn : chosen.includes(candidate)
      );
    // The last column's box is disabled, so a choice never empties the table.
    setSelected(next);
  };

  // Without a filter or a grouping the card starts with its table, no empty band over it.
  const hasBar =
    (definition.groupings ?? []).length > 0 ||
    (definition.filters ?? []).some((filter) =>
      isGranted(filter.restricted, granted)
    );
  const empty =
    missing === undefined
      ? { title: texts.view.empty, description: texts.view.emptyHint }
      : {
          title: fillText(texts.view.required, { label: missing }),
          description: fillText(texts.view.requiredHint, { label: missing }),
        };

  return (
    <Page
      // Only app-kit 1 to 5 draw it; a later Page has no such prop.
      {...(hasBack ? { hasBack } : {})}
      title={definition.title}
      subtitle={subtitle ?? definition.description}
      {...(testId === undefined ? {} : { testId })}
      actions={
        <>
          {actions}
          {isAllowed && choosable.length > 1 && (
            <Popover
              label={texts.view.columnsTitle}
              align="end"
              trigger={
                <Button
                  type="button"
                  variant={UIVariant.GHOST}
                  size={UISize.SMALL}
                  startIcon={<LayoutThreeColumns aria-hidden />}
                  title={texts.view.columnsTitle}
                >
                  {texts.view.columns}
                </Button>
              }
            >
              <div className="hd-report__chooser">
                {choosable.map((column) => (
                  <Checkbox
                    key={column.key}
                    label={column.label}
                    checked={chosen.includes(column.key)}
                    disabled={
                      chosen.length === 1 && chosen.includes(column.key)
                    }
                    onChange={(event) => {
                      toggle(column.key, event.target.checked);
                    }}
                  />
                ))}
              </div>
            </Popover>
          )}
          {onExport !== undefined && (
            <Menu
              label={texts.view.export}
              align="end"
              items={[
                {
                  id: "xlsx",
                  label: texts.view.excel,
                  icon: <FileEarmarkSpreadsheet aria-hidden />,
                  isDisabled: !isReady,
                  onSelect: () => void runExport("xlsx"),
                },
                {
                  id: "csv",
                  label: texts.view.csv,
                  icon: <FiletypeCsv aria-hidden />,
                  isDisabled: !isReady,
                  onSelect: () => void runExport("csv"),
                },
              ]}
              trigger={
                <Button
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.SMALL}
                  startIcon={<Download aria-hidden />}
                  isLoading={isExporting}
                  disabled={!isReady}
                  title={texts.view.exportTitle}
                >
                  {texts.view.export}
                </Button>
              }
            />
          )}
          {onPrint !== undefined && (
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.SMALL}
              startIcon={<Printer aria-hidden />}
              isLoading={isPrinting}
              disabled={!isReady}
              title={texts.view.printTitle}
              onClick={() => void runPrint()}
            >
              {texts.view.print}
            </Button>
          )}
        </>
      }
    >
      {isAllowed ? (
        <div className="hd-report" data-tour="report-table">
          {progress?.state === "running" && progress.slow && (
            <Alert
              tone="info"
              action={
                onCancel === undefined ? undefined : (
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.SMALL}
                    onClick={onCancel}
                  >
                    {texts.view.cancel}
                  </Button>
                )
              }
            >
              <div className="hd-report__progress" role="status">
                <span>{texts.view.progress}</span>
                <Progress
                  className="hd-report__progress-bar"
                  label={texts.view.progress}
                  {...(progress.total === null
                    ? {}
                    : { value: progress.read, max: progress.total })}
                />
                {progress.total !== null && (
                  <span>
                    {fillText(texts.view.progressCount, {
                      read: formatter.formatScaled(progress.read, 0),
                      total: formatter.formatScaled(progress.total, 0),
                    })}
                  </span>
                )}
              </div>
            </Alert>
          )}
          {pages.error !== null && pages.rows.length > 0 && (
            <Alert
              tone="danger"
              action={
                <Button
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.SMALL}
                  onClick={pages.loadMore}
                >
                  {texts.view.retry}
                </Button>
              }
            >
              {fillText(texts.view.moreFailed, { reason: pages.error })}
            </Alert>
          )}
          <TableCard
            isFill
            {...(hasBar
              ? {
                  toolbar: (
                    <ReportFilterBar
                      definition={definition}
                      values={values}
                      onChange={setValues}
                      today={today}
                      granted={granted}
                      options={options}
                      grouping={grouping}
                      onGroupingChange={(next) => {
                        setGrouping(next);
                        setSort(null);
                        setSelected(null);
                      }}
                    />
                  ),
                }
              : {})}
            {...(pages.note === undefined ? {} : { footer: pages.note })}
          >
            <ReportTable
              label={fillText(texts.view.tableLabel, {
                title: definition.title,
              })}
              columns={columns.length > 0 ? columns : choosable}
              rows={pages.rows}
              {...(pages.total === undefined ? {} : { total: pages.total })}
              {...(pages.totals === undefined ? {} : { totals: pages.totals })}
              hasMore={pages.hasMore}
              isLoading={pages.isLoading}
              error={pages.error}
              onRetry={pages.reload}
              onEndReached={pages.loadMore}
              sort={
                sort ?? (grouping === null ? (definition.sort ?? null) : null)
              }
              onSort={setSort}
              empty={empty}
              {...(onOpen === undefined ? {} : { onOpen })}
              {...(rowTone === undefined ? {} : { rowTone })}
              {...(renderCell === undefined ? {} : { renderCell })}
              format={formatter}
              testId="report-table"
            />
          </TableCard>
        </div>
      ) : (
        <Alert tone="info">{texts.view.restricted}</Alert>
      )}
    </Page>
  );
};

export type { ReportViewProps, ReportViewState };
export { ReportView };
