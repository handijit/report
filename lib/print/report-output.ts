import { createFormat } from "@handijitcom/app-kit";
import type { DataTable } from "@handijitcom/data";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { DocumentCompany } from "@handijitcom/document-theme";
import {
  exportFileName,
  REPORT_OUTPUT,
  toReportTables,
} from "@handijitcom/report";
import type { ReportOutputSource } from "@handijitcom/report";

import { reportPrintData, reportTemplate } from "./render-report-document";
import type { ReportPrintData } from "./render-report-document";
import { toReportDocument } from "./report-document";

type Params = Readonly<Record<string, unknown>>;

/** A report as an `OutputProvider` of `@handijitcom/doc-template/sqlite`. */
type ReportOutput = {
  readonly code: string;
  readonly layouts: Readonly<Record<string, TemplateDefinition>>;
  readonly data: (
    record: string,
    company: DocumentCompany,
    params: Params
  ) => ReportPrintData;
  readonly excel: (
    record: string,
    params: Params
  ) => {
    readonly fileName: string;
    readonly tables: readonly DataTable[];
  };
};

/**
 * The reports as a printed output of the program, to register with doc-template's
 * `createOutputs`: the output's record is the report's id, its params the screen's request and
 * columns (`reportOutputItem`). `excel` makes the tables of an Excel file, or of a CSV with
 * `params.format: "csv"`. A report is a list: it is never final, and every printout is the data
 * as it stands.
 */
const reportOutput = ({ read, texts }: ReportOutputSource): ReportOutput => ({
  code: REPORT_OUTPUT,
  layouts: { "A4-landscape": reportTemplate(texts) },
  data: (record, company, params) => {
    const { definition, rows, filters, selected, at, timeZone } = read(
      record,
      params
    );
    return reportPrintData(
      toReportDocument(
        definition,
        {
          rows: [...rows.pages()].flat(),
          total: rows.total,
          totals: rows.totals,
          filters,
          company,
          printedAt: at,
        },
        { selected, texts, format: createFormat({ timeZone }) }
      )
    );
  },
  excel: (record, params) => {
    const { definition, rows, filters, selected, at, timeZone } = read(
      record,
      params
    );
    const format = params["format"] === "csv" ? "csv" : "xlsx";
    return {
      fileName: exportFileName(definition.title, at, format, timeZone),
      tables: toReportTables(definition, rows, {
        format,
        grouping: filters.grouping,
        selected,
        texts,
        timeZone,
      }),
    };
  },
});

export type { ReportOutput };
export { reportOutput };
