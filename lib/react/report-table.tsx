import { createFormat } from "@handijitcom/app-kit";
import type { Format } from "@handijitcom/app-kit";
import { VirtualTable } from "@handijitcom/app-kit/react";
import type { Column } from "@handijitcom/app-kit/react";
import { alignOf, formatCell, formatTotal } from "@handijitcom/report";
import type {
  ReportColumn,
  ReportRow,
  ReportSort,
  ReportTotals,
} from "@handijitcom/report";
import { CodeText } from "@handijitcom/ui";
import { useMemo } from "react";
import type { ReactElement, ReactNode } from "react";

import { useReportTexts } from "./texts";

/** Props of `ReportTable`. */
type ReportTableProps = {
  /** The grid's accessible name. */
  label: string;
  /** The columns shown (`visibleColumns` of the screen). */
  columns: readonly ReportColumn[];
  /** The rows loaded so far. */
  rows: readonly ReportRow[];
  /** Rows (or groups) the filter matches. */
  total?: number;
  /** The totals, shown in the footer. */
  totals?: ReportTotals;
  /** More rows follow. */
  hasMore?: boolean;
  /** The first rows are loading. */
  isLoading?: boolean;
  /** Why the rows could not be loaded. */
  error?: string | null;
  /** "Try again". */
  onRetry?: () => void;
  /** Asks for the next page. */
  onEndReached?: () => void;
  /** The sort. */
  sort?: ReportSort | null;
  /** Called with the next sort when a sortable header is clicked. */
  onSort?: (sort: ReportSort) => void;
  /** The empty state. */
  empty?: { title: string; description?: string };
  /** Enter or a double click on a row. */
  onOpen?: (row: ReportRow) => void;
  /** A row's tint. */
  rowTone?: (row: ReportRow) => "warning" | "danger" | "muted" | null;
  /** A cell of the program's own (a badge); undefined falls back to the formatted text. */
  renderCell?: (column: ReportColumn, row: ReportRow) => ReactNode;
  /** The program's formatters (locale, company zone). */
  format?: Format;
  /** `data-testid` of the table. */
  testId?: string;
};

const DEFAULT_FORMAT = createFormat();

/**
 * A column's grid track on screen, from its kind: the narrowest it starts at, and a share of the
 * room the columns leave. Every track flexes, so free room is shared instead of piling up in one
 * column while a fixed one cuts its header (A03); app-kit's `VirtualTable` raises each minimum to
 * what the header and the cells need, and scrolls the columns that still do not fit.
 */
const trackOf = (column: ReportColumn): string => {
  switch (column.kind) {
    case "money":
    case "quantity":
    case "price":
      return "minmax(112px, 1fr)";
    case "rate":
    case "pct":
    case "ppm":
    case "integer":
    case "scaled":
      return "minmax(96px, 1fr)";
    case "date":
      return "minmax(104px, 1fr)";
    case "instant":
      return "minmax(140px, 1fr)";
    case "code":
      return "minmax(104px, 1fr)";
    case "boolean":
      return "minmax(80px, 1fr)";
    default:
      return (column.width ?? 0) >= 24
        ? "minmax(180px, 3fr)"
        : "minmax(120px, 2fr)";
  }
};

/**
 * A report's rows on app-kit's `VirtualTable`: only the visible rows exist, the next page loads
 * near the end, headers sort where the column allows, and the footer carries the totals.
 * Numbers line up at the end, codes are monospace, negative numbers are marked unless the
 * column is `neutral`, empty cells show the empty mark.
 */
const ReportTable = ({
  label,
  columns,
  rows,
  total,
  totals,
  hasMore,
  isLoading = false,
  error = null,
  onRetry,
  onEndReached,
  sort = null,
  onSort,
  empty,
  onOpen,
  rowTone,
  renderCell,
  format = DEFAULT_FORMAT,
  testId,
}: ReportTableProps): ReactElement => {
  const texts = useReportTexts();
  const tableColumns = useMemo<Column<ReportRow>[]>(
    () =>
      columns.map((column) => ({
        key: column.key,
        label: column.label,
        width: trackOf(column),
        align: alignOf(column),
        ...(column.sort === undefined ? {} : { sortKey: column.key }),
        render: (row: ReportRow): ReactNode => {
          const own = renderCell?.(column, row);
          if (own !== undefined) return own;
          const value = row.values[column.key];
          const text = formatCell(column, row.values, { format, texts });
          if (value === null || value === undefined || value === "")
            return <span className="hd-report__muted">{text}</span>;
          if (column.kind === "code") return <CodeText code={text} />;
          if (
            typeof value === "number" &&
            value < 0 &&
            column.neutral !== true &&
            alignOf(column) === "end"
          )
            return <span className="hd-report__negative">{text}</span>;
          return text;
        },
      })),
    [columns, renderCell, format, texts]
  );
  const summary =
    totals === undefined
      ? []
      : columns.flatMap((column) => {
          const columnTotal = totals[column.key];
          return columnTotal === undefined
            ? []
            : [
                {
                  key: column.key,
                  label: column.label,
                  value: formatTotal(column, columnTotal, { format, texts }),
                },
              ];
        });
  return (
    <VirtualTable<ReportRow>
      label={label}
      columns={tableColumns}
      rows={rows}
      rowKey={(row) => row.key}
      {...(total === undefined ? {} : { total })}
      {...(hasMore === undefined ? {} : { hasMore })}
      isLoading={isLoading}
      error={error}
      {...(onRetry === undefined ? {} : { onRetry })}
      {...(empty === undefined ? {} : { empty })}
      {...(sort === null ? {} : { sort })}
      {...(onSort === undefined ? {} : { onSort })}
      {...(onOpen === undefined ? {} : { onOpen })}
      {...(onEndReached === undefined ? {} : { onEndReached })}
      {...(rowTone === undefined ? {} : { rowTone })}
      footer={
        summary.length === 0 ? undefined : (
          <span className="hd-report__totals">
            <span className="hd-report__totals-label">{texts.view.totals}</span>
            {summary.map((item) => (
              <span key={item.key}>
                {item.label}: <strong>{item.value}</strong>
              </span>
            ))}
          </span>
        )
      }
      {...(testId === undefined ? {} : { testId })}
    />
  );
};

export type { ReportTableProps };
export { ReportTable };
