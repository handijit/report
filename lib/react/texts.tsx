import { createTextsContext } from "@handijitcom/app-kit/react";
import { REPORT_TEXTS } from "@handijitcom/report";

// The one text pattern of every package (app-kit's `createTextsContext`): a provider lays a
// program's words over the defaults, and the view reads them where it renders.
const { TextsProvider, useTexts } = createTextsContext(REPORT_TEXTS, {
  name: "ReportTextsProvider",
});

/** Gives the report views below it the program's words, laid over the defaults. */
const ReportTextsProvider = TextsProvider;

/** The texts of the nearest `ReportTextsProvider`, or the defaults. */
const useReportTexts = useTexts;

export { ReportTextsProvider, useReportTexts };
