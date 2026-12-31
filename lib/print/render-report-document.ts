import { renderDocument } from "@handijitcom/doc-template";
import type {
  DocumentOptions,
  RenderedDocument,
  TemplateDefinition,
} from "@handijitcom/doc-template";
import { REPORT_TEXTS } from "@handijitcom/report";
import type { ReportTexts } from "@handijitcom/report";

import type { ReportDocument } from "./report-document";

/** The key the report layout is installed under in the program's template store. */
const REPORT_TEMPLATE_KEY = "report.table";

// A cell of the table: its text, right-aligned for a figure, the mono face for a code.
const CELL =
  '<td{{#if cell.end}} class="num"{{/if}}>{{#if cell.code}}<span class="hd-mono">{{cell.text}}</span>{{else}}{{cell.text}}{{/if}}</td>';

/**
 * The report's printed layout in the template language of `@handijitcom/doc-template`: the
 * company's letterhead with the report's title and filters (the title alone when there is no
 * company), the table with its head repeated on every page, the totals row after the last row
 * (in bold, once), the report's note, the row count and the print time, and the company's footer. Every class is
 * `@handijitcom/document-theme`'s; the report has no look of its own. A user may change an
 * installed copy like any other template.
 */
const REPORT_TEMPLATE_SOURCE = [
  "{{#if company}}{{> letterhead}}{{else}}",
  '<header class="hd-letterhead"><div class="hd-letterhead__document"><div class="hd-letterhead__title">{{document.title}}</div>{{#if document.subtitle}}<div class="hd-letterhead__subtitle">{{document.subtitle}}</div>{{/if}}</div></header>',
  "{{/if}}",
  '<table class="hd-table">',
  '<thead><tr>{{#each columns as column}}<th{{#if column.end}} class="num"{{/if}}>{{column.label}}</th>{{/each}}</tr></thead>',
  `<tbody>{{#each rows as row}}<tr>{{#each row.cells as cell}}${CELL}{{/each}}</tr>{{/each}}</tbody>`,
  '{{#if foot}}<tbody><tr>{{#each foot.cells as cell}}<td{{#if cell.end}} class="num"{{/if}}>{{#each cell.lines as line}}<div><strong>{{line}}</strong></div>{{/each}}</td>{{/each}}</tr></tbody>{{/if}}',
  "</table>",
  "{{#if note}}<p>{{note}}</p>{{/if}}",
  '<div class="hd-summary"><p>{{remark}} · {{printedAt}}</p></div>',
  "{{#if company}}{{> footer}}{{/if}}",
].join("\n");

/**
 * The report layout as a template of `@handijitcom/doc-template` (A4 landscape, for wide
 * tables), to install in the program's template store; `reportPrintData` is its data.
 */
const reportTemplate = (
  texts: ReportTexts = REPORT_TEXTS
): TemplateDefinition => ({
  key: REPORT_TEMPLATE_KEY,
  name: texts.print.templateName,
  kind: "report",
  source: REPORT_TEMPLATE_SOURCE,
  paper: "A4-landscape",
});

/** A cell as the layout reads it. */
type PrintCell = {
  readonly text: string;
  /** A figure: right-aligned in tabular digits. */
  readonly end: boolean;
  /** A code: set in the mono face. */
  readonly code: boolean;
};

/** A totals cell: a line per currency or unit; `text` holds them all. */
type PrintFootCell = PrintCell & { readonly lines: readonly string[] };

/** What the report layout reads (`reportTemplate`). */
type ReportPrintData = {
  /** The letterhead's and footer's company, or null for the title alone. */
  readonly company: ReportDocument["company"];
  /** The title and the filters beside the letterhead. */
  readonly document: { readonly title: string; readonly subtitle: string };
  readonly columns: readonly {
    readonly label: string;
    readonly end: boolean;
  }[];
  readonly rows: readonly { readonly cells: readonly PrintCell[] }[];
  /** The totals row, or null when no column totals. */
  readonly foot: { readonly cells: readonly PrintFootCell[] } | null;
  /** 1.10: the sentence under the table, or null. */
  readonly note: string | null;
  readonly remark: string;
  readonly printedAt: string;
};

/** A printout's content (`toReportDocument`) as the data of the report layout. */
const reportPrintData = (document: ReportDocument): ReportPrintData => {
  const cells = (texts: readonly string[]): PrintCell[] =>
    texts.map((text, index) => {
      const column = document.columns[
        index
      ] as ReportDocument["columns"][number];
      return { text, end: column.align === "end", code: column.isCode };
    });
  return {
    company: document.company,
    document: { title: document.title, subtitle: document.subtitle },
    columns: document.columns.map((column) => ({
      label: column.label,
      end: column.align === "end",
    })),
    rows: document.rows.map((row) => ({ cells: cells(row) })),
    foot:
      document.foot === null
        ? null
        : {
            cells: cells(document.foot).map((cell) => ({
              ...cell,
              lines: cell.text.split("\n"),
            })),
          },
    note: document.note,
    remark: document.remark,
    printedAt: document.printedAt,
  };
};

/** Options of `renderReportDocument`. */
type RenderReportOptions = Pick<
  DocumentOptions,
  "stylesheet" | "lang" | "margin" | "pageNumbers"
> & {
  /** The sheet (default the template's, `A4-landscape`): any paper of the theme. */
  paper?: DocumentOptions["paper"];
  /** The layout's source (default the package's; an installed copy the user changed). */
  source?: string;
};

/**
 * A printout as one printable document of `@handijitcom/doc-template`, ready for
 * `@handijitcom/print/electron` (`printHtmlToPdf`, `printHtmlSilently`): the report layout
 * (`reportTemplate`) rendered with the document's data in the theme's look. `stylesheet` is the
 * theme's (`readDocumentCss()` of `@handijitcom/print/node`).
 */
const renderReportDocument = (
  document: ReportDocument,
  {
    stylesheet,
    paper = "A4-landscape",
    margin,
    lang = "tr",
    pageNumbers,
    source = REPORT_TEMPLATE_SOURCE,
  }: RenderReportOptions
): RenderedDocument =>
  renderDocument(source, reportPrintData(document), {
    title: document.title,
    stylesheet,
    paper,
    lang,
    ...(margin === undefined ? {} : { margin }),
    ...(pageNumbers === undefined ? {} : { pageNumbers }),
  });

export type { PrintCell, PrintFootCell, RenderReportOptions, ReportPrintData };
export {
  renderReportDocument,
  REPORT_TEMPLATE_KEY,
  reportPrintData,
  reportTemplate,
};
