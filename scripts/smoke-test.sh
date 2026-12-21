#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, loads every entry by its
# published name as an ES module and as CommonJS, and runs real work through each: a report paged
# and totalled over node:sqlite with a saved filter in the package's table, a CSV, the A4
# printout through doc-template, and the view drawn on the server. Run it after `npm run build`.
# Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npx --prefix "$ROOT" handijit-smoke-install "$ROOT" --tarball "$TARBALL" @handijitcom/app-kit \
  @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/tr @handijitcom/tr-codes \
  @handijitcom/recurrence @handijitcom/doc-template @handijitcom/document-theme @handijitcom/ui \
  react react-dom react-bootstrap-icons

test -f node_modules/@handijitcom/report/build/styles.css

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { createReportRegistry, defineReport, isReportError } from "@handijitcom/report";
import { createReportOperations, createSavedFilters, migrateReportSchema, registerReportFunctions, runReport } from "@handijitcom/report/sqlite";
import { writeReport } from "@handijitcom/report/sheet";
import { renderReportDocument, reportOutput, toReportDocument } from "@handijitcom/report/print";

const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE t (id TEXT, code TEXT, amount INTEGER); INSERT INTO t VALUES ('1', 'A', 150), ('2', 'B', 250)");
migrateDataTables(db);
migrateReportSchema(db);
const SALES = defineReport({ id: "sales", title: "Satışlar", source: "SELECT id, code, amount FROM t", rowKey: "id",
  columns: [{ key: "code", label: "Kod", kind: "code", sort: true }, { key: "amount", label: "Tutar", kind: "money", total: "sum" }],
  sort: { key: "code", direction: "asc" } });
const page = runReport(db, SALES, { limit: 1 });
if (page.rows[0]?.key !== "1" || page.next === null || page.totals.amount.value !== 400)
  throw new Error("ESM: the sqlite entry is broken");
const filters = createSavedFilters(createDataContext(db), { report: createReportRegistry([SALES]).get });
filters.save({ reportId: "sales", name: "Tümü", filters: {} }, { userId: "u", granted: [] });
try {
  filters.save({ reportId: "sales", name: "TÜMÜ", filters: {} }, { userId: "u", granted: [] });
  throw new Error("ESM: a name was taken twice");
} catch (error) {
  if (!isReportError(error) || error.code !== "CONFLICT" || error.details.reason !== "NAME_TAKEN") throw error;
}
const csv = new TextDecoder().decode(writeReport(SALES, { pages: () => [page.rows] }, { format: "csv" }));
if (!csv.startsWith("Kod;Tutar") || !csv.includes(";1,5")) throw new Error("ESM: the sheet entry is broken");
const printed = renderReportDocument(toReportDocument(SALES, { rows: page.rows, company: { name: "Han Ticaret" } }), { stylesheet: "" });
if (!printed.html.includes("Han Ticaret") || printed.widthMm !== 297) throw new Error("ESM: the print entry is broken");
registerReportFunctions(db);
const reports = createReportOperations({ db, definitions: () => [{ ...SALES, group: "billing" }], groups: [{ id: "billing", label: "Kasa" }],
  isModuleOn: () => true, today: () => "2026-11-15", now: () => "2026-11-14T21:30:00.000Z" });
const [listed] = reports.operations["dashboard.report.list"].run({ query: "" });
const file = reportOutput(reports).excel("sales", {});
if (listed.reports[0].id !== "sales" || file.fileName !== "Satışlar 2026-11-15 0030.xlsx"
  || db.prepare("SELECT report_day('2026-11-14T21:30:00.000Z') AS d").get().d !== "2026-11-15")
  throw new Error("ESM: the report operations are broken");
console.log("@handijitcom/report, /sqlite, /sheet, /print: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { AppKitProvider } = require("@handijitcom/app-kit/react");
const { REPORT_TEXTS, defineReport } = require("@handijitcom/report");
const { REPORT_SCHEMA_VERSION } = require("@handijitcom/report/sqlite");
const { writeReportFile } = require("@handijitcom/report/sheet");
const { reportTemplate } = require("@handijitcom/report/print");
const { ReportsPage, ReportView } = require("@handijitcom/report/react");

if (REPORT_TEXTS.values.total !== "Toplam" || REPORT_SCHEMA_VERSION !== 1 || typeof writeReportFile !== "function"
  || reportTemplate().paper !== "A4-landscape")
  throw new Error("CJS: an entry is broken");
const definition = defineReport({ id: "r", title: "Rapor", source: "SELECT 1 AS id", rowKey: "id",
  columns: [{ key: "id", label: "No", kind: "code" }] });
const html = renderToStaticMarkup(createElement(AppKitProvider, null,
  createElement(ReportView, { definition, today: "2026-11-14", fetchPage: () => new Promise(() => undefined) })));
if (!html.includes("Rapor") || typeof ReportsPage !== "function") throw new Error("CJS: the react entry is broken");
console.log("@handijitcom/report, /sqlite, /sheet, /print, /react: CJS OK");
JS

node esm.mjs
node cjs.cjs
