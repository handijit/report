# @handijitcom/report

> Formerly `@handijit/report` 0.1.1 (unpublished); see
> [Migrating](#migrating-from-handijitreport).

[![npm version](https://img.shields.io/npm/v/@handijitcom/report.svg)](https://www.npmjs.com/package/@handijitcom/report)
[![npm downloads](https://img.shields.io/npm/dm/@handijitcom/report.svg)](https://www.npmjs.com/package/@handijitcom/report)
[![license](https://img.shields.io/npm/l/@handijitcom/report.svg)](./LICENSE)

Reports for Han Dijit's desktop programs: a report definition (columns, filters, groupings,
totals, permission-guarded columns) over an engine's SQL; a query runner on the program's
`node:sqlite` connection with keyset paging; report jobs with progress and cancel; saved
filters and scheduled exports in the package's own tables; the consolidated report over several
company files; dashboard tile data; Excel and CSV through
[`@handijitcom/data/sheet`][data] that split into sheets instead of dropping rows; an A4 printout
as a [`@handijitcom/doc-template`][doc-template] template in
[`@handijitcom/document-theme`][document-theme]'s corporate look; and a React report view on
[`@handijitcom/app-kit`][app-kit]'s `VirtualTable` with `@handijitcom/ui` 3 components. It is
the service engine's `dashboard` module's base (four tiles, today's plan, the attention list, the
report registry and the Reports screen; reports R01 … with Excel and PDF).

- **The engine writes the SQL, the package does the rest.** A definition's `source` is one
  `SELECT` (or a function of the filters' values that returns it with parameters). The runner
  wraps it: filters become `WHERE` terms, the sort becomes a total order, a grouping becomes a
  `GROUP BY`, the totals a second query over every matching row. Ready-made reports stay in the
  engines (catalog: "Hazır raporlar motordadır").
- **Keyset paging.** A page continues from the last row's sort value and key, never by
  `OFFSET`: page 500 costs what page 1 costs, and a page never repeats or skips a row. Empty
  values sort last, ties break by the row key.
- **Totals that never lie.** Each total is summed in SQL over every row the filter matches, in
  the column's scale. Rows in two currencies or two units are never added up: each has a total
  of its own (`parts`; "1.200,00 TL · 350,00 USD" on screen, a line each in print, a row each in
  a file). Only amounts without a currency leave "Birimler karışık"; a grouping splits its groups by currency and unit. A sum past what
  JavaScript holds exactly, in the totals or in a group, is a `ReportError`
  (`TOTAL_OVERFLOW`), never a rounded number.
- **On ORTAK's rules.** Values are scaled integers (ORTAK §4: `Kurus`, `Qty4`, `Price4`, `Rate6`,
  `Pct2`, `Ppm`) and are refused otherwise; text sorts by a sort key column (`sortKeyTr`), never
  by `COLLATE NOCASE` (§6); search folds Turkish letters with data's `searchWords` (§6); periods
  over instants are read in the company's time zone (§5); Excel cells are real numbers from the
  exact decimal text and a CSV is `;`-separated with decimal commas and a UTF-8 BOM (§4). A
  report's SQL only reads; the package's own two tables (`report_`, §2) are written through
  `@handijitcom/data`'s store.
- **Saved filters and scheduled exports** (`report_saved_filter`, `report_scheduled_export`):
  a filter is the user's own or everyone's (that takes `reports.manage`), checked against its
  report and the user's permissions; a period chosen as "Bu ay" stays "Bu ay". A scheduled
  export runs on a `@handijitcom/recurrence` rule and writes its file to a folder; its run state
  is local to the installation, missed runs are one run, and a failure is kept with its
  sentence. Mailing a report is not built in.
- **Report jobs.** A whole report is read in the data process page by page, giving its other
  requests their turn; progress after every page, `slow` past 10 s (the view then shows a bar
  and a cancel button), cancelled before the next page.
- **Consolidated report** over several company files (ORTAK §1): each file read on
  its own, rows together with a "Firma" column, totals added only where every company's are in
  one currency or unit.
- **Dashboard tiles**: one figure (a row per currency), a short list, or a series, each guarded
  whole; a tile that fails says why and leaves the others be. The package gives the tiles' data
  only: the dashboard's layout (four tiles, today's plan, the attention list) is the engine's
  `dashboard` module's, drawn with `@handijitcom/ui`'s `Stat` and `SummaryCard`; there is no React
  tile component here.
- **No silent caps.** An export reads every row page by page; Excel gets as many sheets as the
  rows need (1 048 575 rows each under the header); a CSV holds everything; a printout of fewer
  rows than the filter matches says so in its footer.
- **Permissions in the data process.** A column, a filter or a whole report may name a
  permission (`restricted: "cost"`). Without it the column is not read, totalled, sorted or
  filtered by: nothing crosses to the screen to hide there. `defineReport` (and `planReport`,
  for a definition that skipped it) refuses every other way in: a guarded column as the row
  key or a `field`, as another column's currency, unit, decimals or sort key unless that column
  needs the same permission, or as a filter's column unless the filter does.
- **Five entries by environment**: `@handijitcom/report` (pure), `/sqlite` (data process),
  `/sheet` (main or the data process), `/print` (anywhere), `/react` (renderer). No entry
  imports Node: the host hands in the connection and, for a file in a folder, `node:fs`.
- **Refusals** are `@handijitcom/data`'s `ServiceError` with ORTAK §10 codes (`INVALID`,
  `NOT_FOUND`, `CONFLICT`, `WRONG_STATUS`, `FORBIDDEN`, `BLOCKED`) and the
  refusal's name in `details.reason`.
- **Turkish texts as defaults**, every one overridable through app-kit's one pattern
  (`ReportTextsProvider`, `mergeTexts`).
- **153 tests, 100 % coverage** of statements, branches, functions and lines; Node 24+,
  Electron's main and utility processes, any evergreen browser for the pure, print and React
  entries.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Definitions](#definitions)
- [Tables](#tables)
- [API reference](#api-reference)
- [Semantics](#semantics)
- [Refusals](#refusals)
- [Migrating from @handijit/report](#migrating-from-handijitreport)
- [Bundle size](#bundle-size)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [License](#license)

## Requirements

- Node.js 24 or later; the data process of an Electron program (`node:sqlite`).
- Peers, by entry:

| Entry     | Peers                                                                                                                                                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.`       | `@handijitcom/data` ^2.1 (search words, `ServiceError`), `date` ^1.0 (day arithmetic, time zones), `decimal` ^1.0 (exact cell numbers), `tr-codes` ^1.0 (a currency's minor unit), `app-kit` ^7.3 or ^8 (formatters, texts) |
| `/sqlite` | those, `@handijitcom/data/sqlite` (the store, the module migration), `recurrence` ^1.0 (a scheduled export's rule), `tr` ^1.1 (`compareTr`)                                                                                 |
| `/sheet`  | `@handijitcom/data/sheet` (the Excel and CSV codec)                                                                                                                                                                         |
| `/print`  | `@handijitcom/doc-template` ^1.0 and `document-theme` ^1.2 (the template, the letterhead, the look)                                                                                                                         |
| `/react`  | `react` 19, `@handijitcom/ui` ^3.20, `app-kit/react`, `react-bootstrap-icons`                                                                                                                                               |

## Installation

```sh
npm install @handijitcom/report
```

## Quick start

Declare a report once, where the engine keeps its reports:

```ts
import { defineReport } from "@handijitcom/report";

const STOCK = defineReport({
  id: "stock.status",
  title: "Stok durumu",
  // One row per balance: the row key is the balance's id, unique even when a product is in two
  // warehouses.
  source: `SELECT b.id, p.code, p.name, p.name_sort, p.search, w.name AS warehouse,
                  w.id AS warehouse_id, u.symbol AS unit, u.decimals, b.qty, b.value, 'TRY' AS currency
             FROM stock_balance b JOIN product_product p ON p.id = b.product_id
             JOIN stock_warehouse w ON w.id = b.warehouse_id JOIN product_unit u ON u.id = p.unit_id`,
  rowKey: "id",
  columns: [
    { key: "code", label: "Kod", kind: "code", sort: true },
    { key: "name", label: "Ürün", kind: "text", sort: "name_sort", width: 36 },
    { key: "warehouse", label: "Depo", kind: "text" },
    {
      key: "qty",
      label: "Miktar",
      kind: "quantity",
      unit: { field: "unit" },
      decimals: { field: "decimals" },
      total: "sum",
      sort: true,
    },
    {
      key: "value",
      label: "Değer",
      kind: "money",
      currency: { field: "currency" },
      total: "sum",
      sort: true,
      restricted: "cost",
    },
  ],
  filters: [
    { key: "query", label: "Ara", type: "search", column: "search" },
    { key: "warehouse", label: "Depo", type: "choice", column: "warehouse_id" },
  ],
  groupings: [
    { key: "warehouse", label: "Depoya göre", columns: ["warehouse"] },
  ],
  sort: { key: "name", direction: "asc" },
});
```

The data process answers pages, files and printouts:

```ts
import { readReport, runReport } from "@handijitcom/report/sqlite";
import { writeReport } from "@handijitcom/report/sheet";
import {
  renderReportDocument,
  toReportDocument,
} from "@handijitcom/report/print";
import { readDocumentCss } from "@handijitcom/print/node";

const page = runReport(
  db,
  STOCK,
  { filters: { query: "şişe" }, limit: 200 },
  { granted }
);
const next = runReport(
  db,
  STOCK,
  { filters: { query: "şişe" }, cursor: page.next },
  { granted }
);

const reading = readReport(db, STOCK, request, { granted });
const xlsx = writeReport(STOCK, reading, {
  format: "xlsx",
  granted,
  selected: columns,
});

const printout = renderReportDocument(
  toReportDocument(
    STOCK,
    {
      rows: [...reading.pages()].flat(),
      total: reading.total,
      totals: reading.totals,
      filters: { values: request.filters ?? {} },
      company,
    },
    { granted }
  ),
  { stylesheet: readDocumentCss() }
); // { html, widthMm, heightMm } → @handijitcom/print/electron printHtmlToPdf / printHtmlSilently
```

The renderer shows it, the program's bridge in between:

```tsx
import { ReportView } from "@handijitcom/report/react";

<ReportView
  definition={STOCK}
  fetchPage={(request) =>
    desktop.invoke("reports:page", { id: STOCK.id, request })
  }
  granted={session.permissions}
  options={{
    warehouse: warehouses.map((w) => ({ value: w.id, label: w.name })),
  }}
  onExport={(format, state) =>
    desktop.invoke("reports:export", { id: STOCK.id, format, ...state })
  }
  onPrint={(state) =>
    desktop.invoke("reports:print", { id: STOCK.id, ...state })
  }
/>;
```

Import the stylesheet once, after ui's and app-kit's: `@handijitcom/report/styles.css`. app-kit's
`program.css` does not hold it, since this package depends on app-kit: an engine's one stylesheet
lists it, or a program's own when it has no engine.

Saved filters, scheduled exports, jobs and tiles, in the data process:

```ts
import * as fs from "node:fs";
import { presetRequest } from "@handijitcom/report";
import { writeReport, writeReportFile } from "@handijitcom/report/sheet";
import {
  createReportJobs,
  createSavedFilters,
  createScheduledExports,
  migrateReportSchema,
  runDashboardTiles,
} from "@handijitcom/report/sqlite";

migrateReportSchema(db); // a step of the host's chain, after migrateDataTables
const report = registry.get; // createReportRegistry([...]).get
const filters = createSavedFilters(context, { report });
const actor = { userId: session.userId, granted: session.permissions };
const saved = filters.save(
  {
    reportId: STOCK.id,
    name: "Bu ay",
    filters: { period: { quick: "month" } },
  },
  actor
);

const jobs = createReportJobs(); // reports.run: progress and cancel across the bridge
const { request, columns } = presetRequest(saved.preset, today);
const job = jobs.start(db, STOCK, request, { granted: actor.granted });
jobs.progress(job.id); // { state, read, total, elapsedMs, slow }

const schedules = createScheduledExports(context, { report });
schedules.save(
  {
    reportId: STOCK.id,
    savedFilterId: saved.id,
    rule: {
      schema: 1,
      frequency: "monthly",
      start: "2026-11-30",
      monthDays: ["last"],
      time: "18:00",
    },
    format: "xlsx",
    folder: "/Users/ayse/Raporlar",
  },
  actor
);
await schedules.runDue({
  run: async (due) => {
    const granted = grantsOf(due.export.ownerUserId);
    const reading = await jobs.start(db, due.definition, due.request, {
      granted,
    }).done;
    const bytes = writeReport(due.definition, reading, {
      format: "xlsx",
      granted,
      selected: due.columns,
    });
    return {
      file: writeReportFile(fs, due.export.folder!, due.fileName, bytes),
    };
  },
});

runDashboardTiles(db, TILES, { granted: actor.granted, values: { today } });
```

For an engine's migration chain, `REPORT_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `report`, layer `infrastructure`, its
tables and steps, nothing before it but `data` and `enginekit`.

### An engine's Raporlar

An engine writes its reports with the shared builders and gets the list, the screen, the printout
and the files from the package:

```ts
import {
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";

const DAY_END = {
  id: "salon.r01",
  title: "Gün sonu",
  description: "Kasaya giren tahsilat, gün gün.",
  group: "billing", // the module
  source: (values) => ({
    sql: `SELECT m.id, report_day(m.at) AS day, ${labelSql("m.method", METHODS)} AS method,
            m.amount, m.currency FROM treasury_movement m WHERE report_day(m.at) BETWEEN ? AND ?`,
    params: periodDays(values),
  }),
  rowKey: "id",
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.text("method", "Ödeme türü"),
    reportColumn.money("amount", "Tutar"),
  ],
  filters: [reportFilter.sourcePeriod()],
};
```

In the data process, once per opened file:

```ts
import { operationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

registerReportFunctions(db, { timeZone });
const reports = createReportOperations({
  db,
  definitions: () => [DAY_END, ...sectorReports],
  groups: modules.map(({ code, label }) => ({ id: code, label })),
  isModuleOn,
  today: clock.today,
  now: clock.now,
  timeZone,
  words: () => ({ "{object}": term("object") }), // the marks the definitions write
  choices: { type: () => workTypes() }, // the lists the definitions leave to the engine
});
const table = operationTable(world, "dashboard", reports.operations);
outputs.register(reportOutput(reports)); // doc-template's createOutputs
```

In the page, over the program's own calls:

```tsx
import { ReportScreen, ReportsPage } from "@handijitcom/report/react";

<ReportsPage
  load={() => call("dashboard.report.list", {})}
  onOpen={openReport}
/>;

<ReportScreen
  id={id}
  load={(id) => call("dashboard.report.get", { id })}
  fetchPage={(id, request) => call("dashboard.report.page", { id, request })}
  onExport={(item) => saveOutput(item)}
  onPrint={(item) => printOutput(item)}
  onBack={openReports}
/>;
```

## Definitions

| Part                                              | What it holds                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `title`, `description`, `group`, `keywords` | The report's name and its place and words in the catalogue (`createReportRegistry`).                                                                                                                                                                                                                                                                |
| `source`                                          | One `SELECT`, or `(values) => ({ sql, params })` for a report that reads a filter itself ("as of" a day). A trailing `;` is dropped.                                                                                                                                                                                                                |
| `rowKey`                                          | The result column that tells rows apart: unique, never empty.                                                                                                                                                                                                                                                                                       |
| `columns`                                         | `key` (the result column), `label`, `kind`, and by kind `currency`, `unit`, `decimals` (a quantity's; a price's fewest, 2–4), `scale`, `grouping` (an integer's; `false` writes a year "2024"); `total: "sum"`, `aggregate`, `sort`, `restricted`, `only` (`screen` or `file`), `hidden`, `neutral` (a number below zero is not coloured), `width`. |
| `fields`                                          | Result columns the rows carry beside the columns (ids to open, a state that tints).                                                                                                                                                                                                                                                                 |
| `filters`                                         | `search` (folded words over a `searchText` column), `text` (whole or by its start, with `normalize`), `choice`, `dateRange` (days or instants, quick periods), `date`, `number`, `boolean`; each with `column`, `required`, `restricted`, a default.                                                                                                |
| `groupings`, `defaultGrouping`                    | The columns a group is made of; the others combine by `aggregate` (a total column sums).                                                                                                                                                                                                                                                            |
| `note`                                            | A sentence under the table, on screen, on paper and in the files, also with no rows: `(values, read) => string \| null`. `read(sql, params)` gives the first row of what it counts ("Onay bekleyen 2 hakediş toplama girmedi.").                                                                                                                    |
| `sort`                                            | The sort the report opens with.                                                                                                                                                                                                                                                                                                                     |

**Kinds.** `text`, `code`, `boolean`, `integer`, `money` (`Kurus` in its currency's minor unit,
`currency` fixed or `{ field }`, default `TRY`), `quantity` (`Qty4`, `unit` and `decimals` fixed
or `{ field }`), `price` (`Price4`), `rate` (`Rate6`), `pct` (`Pct2`), `ppm` (`Ppm`), `scaled`
(an integer at `scale`), `date` (`YYYY-MM-DD`), `instant` (ISO 8601 UTC). `defineReport`
checks every name the runner writes into SQL, every scale and currency, every reference; a
mistake is a `TypeError` at start-up.

**Sorting text.** A `text` column sorts by a sort key column (`sort: "name_sort"`), since
SQLite's order is not Turkish (§8.3). Codes, numbers and days sort by themselves (`sort: true`).

## Tables

A report reads the engine's tables through the definition's `source`: that SQL is `SELECT`
only. The package's own tables (prefix `report_`, ORTAK §2) are made in one step by
`migrateReportSchema` (version in `report_schema`, after `migrateDataTables` in the host's
chain) and written only through `@handijitcom/data`'s store:

| Table                     | Class     | What it holds                                                                                                                                                                                                                                                           |
| ------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `report_saved_filter`     | main      | `report_id`, `name`, `name_key` (unique per report among live rows, Turkish-folded), `owner_user_id` (null: everyone's), `filters_json`, `columns_json` (null: the report's choice), `grouping_json` (null: the report's default; `null` JSON: one row per source row). |
| `report_scheduled_export` | main      | `report_id`, `saved_filter_id`, `rule` (`@handijitcom/recurrence` JSON), `format` (`xlsx`, `csv`, `pdf`), `folder` (required), `owner_user_id`; local (ORTAK §3): `next_at`, `last_at`, `last_status`, `last_error`, `last_file`.                                       |
| `report_schema`           | auxiliary | The tables' version.                                                                                                                                                                                                                                                    |

| Specification name       | Code name                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `report` (paket)         | `@handijitcom/report` (PAKETLER §5, ORTAK §15)                                               |
| rapor tanımı kaydı       | `defineReport`, `createReportRegistry`                                                       |
| sütun yetki anahtarı     | `restricted: "prices.view"` on a column, a filter or a report                                |
| adla kayıtlı süzgeç      | `report_saved_filter`, `createSavedFilters`, `checkPreset`                                   |
| zamanlanmış dışa aktarma | `report_scheduled_export`, `createScheduledExports` (`runDue`)                               |
| sorgu işçisi             | `createReportJobs`, `readReportJob` (ilerleme, iptal)                                        |
| pano kutusu veri tanımı  | `defineDashboardTile`, `runDashboardTiles`                                                   |
| konsolide rapor          | `readConsolidatedReport`, `consolidatedDefinition`                                           |
| süzgeç şeması            | `ReportFilter`                                                                               |
| sütun seçimi ve gruplama | `visibleColumns`, `ReportGrouping`                                                           |
| sayfalı okuma            | `runReport` (keyset), `readReport`                                                           |
| biçimli Excel, CSV       | `toReportTables`, `writeReport`                                                              |
| PDF                      | `toReportDocument`, `reportTemplate`, `renderReportDocument` → `@handijitcom/print/electron` |

## API reference

### `@handijitcom/report` (pure)

| Export                                                                                                               | What it does                                                                                            |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `reportColumn.{money, day, text, code, integer, count}`                                                              | A column as most reports write it; `options` lays anything else over it.                                |
| `reportFilter.{period, sourcePeriod, choice, account, asOf}`                                                         | The filters every engine's reports share; `sourcePeriod` is the period the SQL reads itself.            |
| `periodDays(values, key?)`                                                                                           | That period's first and last day, for the source's parameters; one open end is that one day.            |
| `labelSql(column, options)`                                                                                          | SQL that writes each stored value's label.                                                              |
| `localizeReport(definition, words)`                                                                                  | The program's word for each mark (`"{object}"`), in the texts and in the SQL's string literals.         |
| `reportOutputItem(id, { request, columns }, format?)`, `REPORT_OUTPUT`                                               | A report's screen as the program's `report` output, every row of it.                                    |
| `defineReport(definition)`                                                                                           | Checks a definition and returns it unchanged.                                                           |
| `createReportRegistry(definitions, groups?)`                                                                         | `list()`, `get(id)`, `catalogue(query, granted)` (folded search, ungranted reports left out).           |
| `planReport(definition, request, { granted, texts })`                                                                | A request checked against its definition and permissions; refusals are `ReportError`s naming the field. |
| `initialValues(definition, today)`, `quickRangeDates(range, today)`, `DEFAULT_QUICK_RANGES`, `quickRangesOf(filter)` | The values a report opens with; a quick period's days.                                                  |
| `visibleColumns(definition, { target, granted, grouping, selected })`                                                | The columns a user sees on screen or in a file.                                                         |
| `formatCell(column, values, options)`, `formatTotal(column, total, options)`, `alignOf(column)`                      | Scale-aware text through app-kit's formatters.                                                          |
| `describeFilters(definition, { values, grouping, options })`                                                         | The filters in words for a printout.                                                                    |
| `toReportTables(definition, { pages, totals, note }, options)`, `XLSX_MAX_ROWS`                                      | A report as a file's tables, split into sheets for Excel.                                               |
| `ReportError`, `isReportError`, `reportError`, `REPORT_ERROR_REVIVERS`, `REPORT_REFUSAL_CODES`                       | Refusals that cross a process with their ORTAK §10 code and `details.reason`.                           |
| `REPORT_TEXTS`                                                                                                       | Every Turkish text.                                                                                     |
| `checkPreset(definition, preset, { granted, texts })`                                                                | A saved filter checked against its report and the user's permissions; returns what is kept.             |
| `toPresetFilters(definition, values, today)`, `resolvePresetFilters(filters, today)`                                 | A screen's values as kept (a quick period stays one), and back on the day they are applied.             |
| `presetRequest(preset, today)`                                                                                       | A saved filter as `{ request, columns }` for a reading, a job or a file.                                |
| `defineDashboardTile(tile)`, `visibleTiles(tiles, granted)`, `tileLimit`, `MAX_TILE_ROWS`                            | A tile (`value`, `list`, `series`) checked once; the tiles a user may see.                              |
| `consolidatedDefinition(definition, texts?)`, `COMPANY_COLUMN`, `COMPANY_FIELD`                                      | A report with a first "Firma" column, to show and write a consolidated reading.                         |
| `exportFileName(title, at, format, timeZone?, period?)`, `EXPORT_FORMATS`, `reportPeriod(definition, values)`        | "stok-durumu-2026-11-14.xlsx": the title and the days the report was read for.                          |

### `@handijitcom/report/sqlite` (data process)

| Export                                                                                                                               | What it does                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createReportOperations({ db, definitions, groups, isModuleOn, today, now, timeZone?, words?, choices?, texts? })`                   | `operations`: `dashboard.report.list`, `.get` and `.page` for engine-kit's `operationTable`; `read(id, params)`: the whole report, for `reportOutput`. A module that is off has no reports; a definition with `restricted`, an unknown `group` or a list without choices is a `TypeError`. |
| `registerReportFunctions(db, { timeZone? })`                                                                                         | SQL's `report_day(instant)`: the day in the company's time zone, null for null. Once per connection.                                                                                                                                                                                       |
| `runReport(db, definition, request, { granted, timeZone, texts })`                                                                   | One page; the first page also has `total`, `totals` and the `note`.                                                                                                                                                                                                                        |
| `readReport(db, definition, request, { pageSize, … })`                                                                               | `total`, `totals`, `note` and `pages()`, every row to the last.                                                                                                                                                                                                                            |
| `readReportJob(db, definition, request, { signal, onProgress, slowAfterMs, … })`                                                     | The whole reading as a promise, page by page with the process's other requests between; `WRONG_STATUS` (`CANCELLED`) when the signal stops it.                                                                                                                                             |
| `createReportJobs({ slowAfterMs?, now? })`                                                                                           | `start` (an id and `done`), `progress(id)`, `cancel(id)`, `forget(id)`, `running()`: the jobs a screen follows across the bridge.                                                                                                                                                          |
| `readConsolidatedReport(companies, definition, request, options)`                                                                    | The report over several company files (`{ id, name, db }`), rows tagged with the company, totals per company and combined.                                                                                                                                                                 |
| `runDashboardTiles(db, tiles, { granted, values })`                                                                                  | Each visible tile's rows (`ok`) or why it failed (`failed`).                                                                                                                                                                                                                               |
| `migrateReportSchema(db, { transaction? })`, `reportSchemaVersion`, `REPORT_TABLES`, `REPORT_SCHEMA_V1_SQL`, `REPORT_SCHEMA_VERSION` | The package's tables in one step, for the host's migration chain and data's table registry.                                                                                                                                                                                                |
| `createSavedFilters(context, { report, managePermission?, texts? })`                                                                 | `save`, `update`, `remove`, `get`, `list(reportId, actor)`; each call takes the actor (`{ userId, granted }`).                                                                                                                                                                             |
| `createScheduledExports(context, { report, managePermission?, timeZone?, texts? })`                                                  | `save`, `update`, `remove`, `get`, `list`, `due(now?)`, `runDue({ run, now?, signal? })`.                                                                                                                                                                                                  |

### `@handijitcom/report/sheet` (main or the data process)

`writeReport(definition, reading, { format, granted, selected, grouping, timeZone, maxSheetRows, now })`:
the bytes of an `.xlsx` or `.csv` file.

`writeReportFile(fs, folder, name, bytes)`: the file in the folder through the host's `node:fs`,
never over another (`name (2).xlsx`); a folder that cannot be written is `BLOCKED` (`WRITE_FAILED`).

### `@handijitcom/report/print` (anywhere)

`toReportDocument(definition, input, options)`: the report as text cells, each written as the
screen writes it, with the totals row, the filters in words and a remark when fewer rows are
printed than match. `input.company` is the theme's `DocumentCompany` (`data_company`'s name,
address, tax office and number, logo, …): only the user's company is printed (ORTAK §15).

`reportOutput(reports)`: the reports of `createReportOperations` as an `OutputProvider` of
`@handijitcom/doc-template/sqlite` (1.5 or later), code `report`: the A4 landscape printout, and the
tables of an Excel or CSV file (`params.format`). A report is a list, so a printout is never kept.

`reportTemplate(texts?)`: the layout as a `@handijitcom/doc-template` template (`report.table`,
A4 landscape) to install in the program's template store; `reportPrintData(document)` is its
data. The layout has no look of its own: the theme's letterhead (the title alone without a
company), the line table with its head repeated on every page, the totals row once after the
last row, the row count and the print time, and the company's footer.

`renderReportDocument(document, { stylesheet, paper?, margin?, pageNumbers?, lang?, source? })`:
doc-template's `renderDocument` of that layout (or an installed copy's `source`), a
`RenderedDocument` (`{ html, widthMm, heightMm, missing }`) for `@handijitcom/print/electron`.
`stylesheet` is the theme's (`readDocumentCss()` of `@handijitcom/print/node`).

### `@handijitcom/report/react` (renderer)

`ReportsPage` (the reports by module), `ReportScreen` (one report, opened by its id), `ReportView` (the whole screen), `ReportFilterBar`, `ReportTable`, `useReportPages`,
`ReportTextsProvider`, `useReportTexts`. ⌘E writes Excel and ⌘P prints, unless a dialog is open.
`ReportView` opens with a saved filter's `values`, `grouping` and `columns`, tells the host its
state (`onStateChange`, to save it), and shows a report job's `progress` past its slow mark with
a cancel button (`onCancel`).

## Semantics

- **Request.** `filters` by key (an unknown key is refused; a value of the wrong type is
  refused (`INVALID_FILTER`); an empty one is left out), `sort` (a sortable column the user may
  see), `grouping`, `cursor` (from the previous page; it carries the sort and grouping it belongs
  to, and another one is refused, `INVALID_CURSOR`), `limit` (1–2000, default 200).
- **Row values.** A numeric kind holds a safe integer, a day or an instant holds text; anything
  else (a `REAL`, a blob, a number in a date column) is a `TypeError` naming the column, since
  showing it would be wrong.
- **Formatting.** A quantity shows its unit's decimals (stored as `Qty4` either way); an
  instant shows in the company's time zone; a money cell whose currency column is empty shows
  the empty mark rather than guess the lira.
- **Saved filters.** Only the filters, columns and grouping of the report are kept, each value
  the filter takes; a required filter may be left for the screen to ask. A user's own filter is
  theirs alone; everyone's is changed only with the manage permission.
- **Scheduled exports.** The next run is the rule's first occurrence after now, in the
  company's time zone; `runDue` runs what is due one after another, applies the saved filter on
  the run's day, keeps the outcome and the next run whatever happens, and counts runs missed
  while the program was closed as one. A schedule a sync brought gets its own next run here.
  Whose permissions a run reads with is the owner's (`ownerUserId`); the program grants them.
- **Report jobs.** One statement is never cut: the count and totals are one, each page is at
  most `pageSize` rows. A finished job keeps its progress, never its rows.
- **Consolidated totals.** A company without rows adds nothing; two currencies or units
  have a total each across the companies; a sum past what JavaScript
  holds exactly is `TOTAL_OVERFLOW`.
- **Files.** Text columns stay text (leading zeros survive); a percentage is its fraction with
  a percent format; an instant is the wall clock of the company's zone; the totals row shows
  the one unit or currency of a unit column when every total agrees on it.

## Refusals

Every refusal is a `ReportError` (`@handijitcom/data`'s `ServiceError`): a Turkish sentence
from `REPORT_TEXTS.errors`, an ORTAK §10 `code`, the field to correct in `fields`, and the
refusal's name in `details.reason`. `REPORT_REFUSAL_CODES` maps each name that is not `INVALID`.

| Code           | `details.reason`                                                                                                                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INVALID`      | `INVALID_REQUEST`, `INVALID_FILTER`, `FILTER_REQUIRED`, `INVALID_SORT`, `INVALID_GROUPING`, `INVALID_CURSOR`, `NAME_REQUIRED`, `INVALID_SCHEDULE`, `INVALID_FORMAT`, `FOLDER_REQUIRED`, `INVALID_FOLDER`, `FILTER_MISMATCH` |
| `NOT_FOUND`    | `REPORT_NOT_FOUND`, `NOT_FOUND`                                                                                                                                                                                             |
| `CONFLICT`     | `NAME_TAKEN`                                                                                                                                                                                                                |
| `WRONG_STATUS` | `CANCELLED` (a report job stopped before its next page)                                                                                                                                                                     |
| `FORBIDDEN`    | `RESTRICTED`                                                                                                                                                                                                                |
| `BLOCKED`      | `TOTAL_OVERFLOW`, `WRITE_FAILED`                                                                                                                                                                                            |

A stale `version` and a deleted row come through as data's `VERSION_CONFLICT` and `DELETED`.

## Migrating from @handijit/report

| 0.1.1                                                                      | 1.0.0                                                                                                            |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `@handijit/report`, `@handijit/*` peers                                    | `@handijitcom/report`, `@handijitcom/*` peers (data 2.1, date, ui 3, …)                                          |
| `ReportError` `code`: the refusal's name (`RESTRICTED`, `NAME_TAKEN`, …)   | `code`: ORTAK §10 (`FORBIDDEN`, `CONFLICT`, …); the name in `details.reason`; `REPORT_REFUSAL_CODES`             |
| `ReportErrorCode` (20 names)                                               | `ReportErrorCode` (7 codes) and `ReportRefusal` (the names)                                                      |
| Scheduled export: `recipients`, `INVALID_EMAIL`, `DESTINATION_REQUIRED`    | Removed (reports are not e-mailed); `folder` required, `FOLDER_REQUIRED`                                         |
| `renderReportDocument(document, { paper, margin, lang, letterheadTexts })` | `renderReportDocument(document, { stylesheet, paper, margin, pageNumbers, lang, source })` on `reportTemplate()` |
| The printout's own CSS (`.hd-report__table`, 10 mm margins)                | `@handijitcom/document-theme`'s classes and margins only                                                         |
| `program-tools verify contract`                                            | Dropped                                                                                                          |

The schema is one step under the same table names; there is no migration from 0.1.1's files
(no program used them).

## Bundle size

Measured by `npm run size` on the build (unminified; the program's bundler minifies):

| File               | Gzip     |
| ------------------ | -------- |
| `build/index.mjs`  | 18.63 kB |
| `build/sqlite.mjs` | 18.29 kB |
| `build/sheet.mjs`  | 1.28 kB  |
| `build/print.mjs`  | 2.85 kB  |
| `build/react.mjs`  | 8.69 kB  |
| `build/styles.css` | 0.65 kB  |

## Contributing

`npm install`, then `npm run verify`: lint (ESLint and Prettier), the architecture check, the
type check, the tests with the 100 % coverage gate, the build and its self-check, the size
budget, publint and attw, and the tarball smoke test (ESM and CommonJS).

## Releasing

Add the version's section to `CHANGELOG.md`, raise `version` in `package.json` and push to
`master`. `publish.yml` verifies, publishes with provenance when the version is not on npm yet,
tags `v<version>` and creates the GitHub Release.

## License

MIT © Han Dijit

[data]: https://github.com/handijit/data
[app-kit]: https://github.com/handijit/app-kit
[decimal]: https://github.com/handijit/decimal
[doc-template]: https://github.com/handijit/doc-template
[document-theme]: https://github.com/handijit/document-theme
