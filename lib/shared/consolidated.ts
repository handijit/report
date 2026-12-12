import type { ReportDefinition } from "../types/definition";
import { REPORT_TEXTS } from "./texts";
import type { ReportTexts } from "./texts";

/** The result column of a consolidated report that names the company a row came from. */
const COMPANY_COLUMN = "company_name";

/** The field of a consolidated report's rows that holds the company's id. */
const COMPANY_FIELD = "company_id";

/**
 * A report read over several company files (data contract §6.5) as its rows show: the report
 * with a first "Firma" column (`company_name`) and the company's id as a field, for
 * `visibleColumns`, `toReportTables`, `writeReport`, the printout and the view of the rows
 * `readConsolidatedReport` reads. It describes rows, it is never run: the source is each file's.
 */
const consolidatedDefinition = (
  definition: ReportDefinition,
  texts: ReportTexts = REPORT_TEXTS
): ReportDefinition => {
  const taken = [
    ...definition.columns.map((column) => column.key),
    ...(definition.fields ?? []),
  ];
  if (taken.includes(COMPANY_COLUMN) || taken.includes(COMPANY_FIELD))
    throw new TypeError(
      `report ${JSON.stringify(definition.id)}: "${COMPANY_COLUMN}" and "${COMPANY_FIELD}" are the consolidated report's own`
    );
  return {
    ...definition,
    columns: [
      { key: COMPANY_COLUMN, label: texts.values.company, kind: "text" },
      ...definition.columns,
    ],
    fields: [...(definition.fields ?? []), COMPANY_FIELD],
  };
};

export { COMPANY_COLUMN, COMPANY_FIELD, consolidatedDefinition };
