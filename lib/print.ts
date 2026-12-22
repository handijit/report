// The A4 printout: a report's text cells and its @handijitcom/doc-template layout in
// @handijitcom/document-theme's look. This file holds no logic.
export {
  renderReportDocument,
  REPORT_TEMPLATE_KEY,
  reportPrintData,
  reportTemplate,
} from "./print/render-report-document";
export type {
  PrintCell,
  PrintFootCell,
  RenderReportOptions,
  ReportPrintData,
} from "./print/render-report-document";
export { reportOutput } from "./print/report-output";
export type { ReportOutput } from "./print/report-output";
export { toReportDocument } from "./print/report-document";
export type {
  DocumentColumn,
  ReportDocument,
  ReportDocumentInput,
  ReportDocumentOptions,
} from "./print/report-document";
