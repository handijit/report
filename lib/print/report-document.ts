import { createFormat, fillText } from "@handijitcom/app-kit";
import {
  alignOf,
  describeFilters,
  formatCell,
  formatTotalParts,
  REPORT_TEXTS,
  visibleColumns,
} from "@handijitcom/report";
import type { DocumentCompany } from "@handijitcom/document-theme";
import type {
  FilterState,
  FormatValueOptions,
  ReportDefinition,
  ReportRow,
  ReportTotals,
} from "@handijitcom/report";

/** What a printout shows. */
type ReportDocumentInput = {
  /** The rows to print, in order (`readReport`'s pages, or the rows on screen). */
  rows: readonly ReportRow[];
  /** Rows the filter matches: more than `rows` prints a line saying how many were left out. */
  total?: number;
  /** The totals over every matching row. */
  totals?: ReportTotals;
  /** 1.10: the sentence under the table (`readReport`'s `note`). */
  note?: string | null;
  /** The filters, the grouping and the host's choices, written under the title. */
  filters?: FilterState;
  /** The business at the head of the page: doc-template's letterhead (`data_company`'s fields). */
  company?: DocumentCompany;
  /** When it is printed (an instant; default now), in the company's time zone. */
  printedAt?: string | number | Date;
};

/** Options of `toReportDocument`. */
type ReportDocumentOptions = FormatValueOptions & {
  /** The permissions of the user (default none). */
  granted?: readonly string[];
  /** The columns the user picked, by key (default those not hidden). */
  selected?: readonly string[] | null;
};

/** A column of the printed table. */
type DocumentColumn = {
  readonly key: string;
  readonly label: string;
  readonly align: "start" | "end";
  /** A code: set in a monospace face. */
  readonly isCode: boolean;
};

/** A printout as plain text cells, ready for a template. */
type ReportDocument = {
  readonly title: string;
  readonly company: DocumentCompany | null;
  /** The filters in words, joined. */
  readonly subtitle: string;
  /** "Yazdırılma: 12.11.2026 14:05". */
  readonly printedAt: string;
  readonly columns: readonly DocumentColumn[];
  /** Each row's cells as text, in the columns' order. */
  readonly rows: readonly (readonly string[])[];
  /** The totals row, or null when no column totals. */
  readonly foot: readonly string[] | null;
  /** 1.10: the report's sentence under the table, or null. */
  readonly note: string | null;
  /** "1.250 satır", or the line saying how many of how many were printed. */
  readonly remark: string;
};

const DEFAULT_FORMAT = createFormat();

/**
 * A report as a printout's content: the file's columns the user may see, each cell as the
 * screen writes it, the totals row, the filters under the title. When fewer rows are printed
 * than the filter matches, the remark says so; a printout never drops rows silently.
 */
const toReportDocument = (
  definition: ReportDefinition,
  input: ReportDocumentInput,
  {
    format = DEFAULT_FORMAT,
    texts = REPORT_TEXTS,
    empty = "–",
    granted = [],
    selected = null,
  }: ReportDocumentOptions = {}
): ReportDocument => {
  const grouping = input.filters?.grouping ?? null;
  const columns = visibleColumns(definition, {
    target: "file",
    granted,
    grouping,
    selected,
  });
  const totals = input.totals ?? {};
  const hasTotals = columns.some((column) => totals[column.key] !== undefined);
  const count = (value: number): string => format.formatScaled(value, 0);
  const total = input.total ?? input.rows.length;
  return {
    title: definition.title,
    company: input.company ?? null,
    subtitle:
      input.filters === undefined
        ? ""
        : describeFilters(definition, input.filters, { format, texts }).join(
            " · "
          ),
    printedAt: fillText(texts.print.printedAt, {
      at: format.formatDateTime(input.printedAt ?? new Date()),
    }),
    columns: columns.map((column) => ({
      key: column.key,
      label: column.label,
      align: alignOf(column),
      isCode: column.kind === "code",
    })),
    rows: input.rows.map((row) =>
      columns.map((column) =>
        formatCell(column, row.values, { format, texts, empty })
      )
    ),
    foot: hasTotals
      ? columns.map((column, index) => {
          const text = formatTotalParts(column, totals[column.key], {
            format,
            texts,
          }).join("\n");
          return index === 0 && text === "" ? texts.values.total : text;
        })
      : null,
    note: input.note ?? null,
    remark:
      total > input.rows.length
        ? fillText(texts.print.capped, {
            shown: count(input.rows.length),
            total: count(total),
          })
        : fillText(texts.print.rows, { count: count(input.rows.length) }),
  };
};

export type {
  DocumentColumn,
  ReportDocument,
  ReportDocumentInput,
  ReportDocumentOptions,
};
export { toReportDocument };
