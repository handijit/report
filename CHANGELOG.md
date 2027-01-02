# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.11.0] - 2027-01-02

### Added

- `rounds` on a `price` column: it is written with exactly its `decimals` (default 2) on screen and on paper, "885,18 TL"
  of 885,1830. For a cost that was worked out. The value, the sorting and the number in Excel keep every digit; the Excel
  cell is shown as money is.

## [1.10.0] - 2026-12-31

### Added

- `ReportDefinition.note`: a sentence under the report's table, of the filters' values and what it counts with `read`
  ("Onay bekleyen 2 hakediş toplama girmedi."), or null for none. It comes with the first page (`ReportPage.note`,
  `readReport`'s `note`) and stands under the table on screen, on paper and in the PDF, and in the last row of the Excel
  and CSV file, also when no row matches. A layout of the report the user has changed prints it where it says
  `{{note}}`.

## [1.9.1] - 2026-12-29

### Changed

- A period stands on one line, as app-kit's `PeriodPicker`: its two days are shown only for "Seçilen tarihler", and beside
  them "Tümünü göster" is its sign alone.

### Fixed

- A short text ("TL") starts its column at 72px, not 120px, and a day at 88px, not 104px: the last amount of a report of
  a few columns stays in a 1280px window. What a column's header and cells need still widens it.

## [1.9.0] - 2026-12-28

### Added

- The quick periods `lastMonth` ("Geçen ay") and `lastYear` ("Geçen yıl"); "Tümünü göster" beside a narrowed period
  takes it back to every day in one press.
- `reportOutput` gives the preview the report's title and its PDF the name of the Excel file (doc-template 1.9).
- `grouping: false` on an `integer` column: a number that is no quantity (a year) reads "2024" on screen and on paper, and
  is a number without a separator in Excel. It read "2.024".
- `quickRangesOf(filter)`: what a period offers. `reportPeriod(definition, values)`: the days a report was read for.

### Changed

- A period offers the choices of every other screen (app-kit's `PeriodPicker`): Bugün, Bu ay, Geçen ay, Bu yıl, Geçen yıl,
  Tümü and two days. "Son 7/30/90/365 gün" are no longer offered by default; a definition that names them, a filter that
  opens with one and a saved filter keep them.
- `exportFileName` follows the rule of every output, with the days the report was read for:
  `stok-hareketleri-2026-01-01-2026-12-28.xlsx`, without a period the company's day. It takes the period as its fifth
  argument. Scheduled exports are named the same.
- Peer `@handijitcom/app-kit` is `^8.32.0`.

## [1.8.3] - 2026-12-27

### Fixed

- `report_day` remembers how far the time zone is ahead of UTC instead of asking for every row: a
  report that reads the day of 500,000 rows spent about 3 to 4.6 s on it and spends under a second.
  The days are the same in every time zone, also around clock changes. At most 10,000 days are
  remembered per connection.

## [1.8.2] - 2026-12-26

### Fixed

- The first page of a grouped report reads its rows once: the page, the totals and the count of the
  groups came from three readings of the same rows, and a report of every day of 730,000 rows took
  1.2 s where it takes 0.6 s. The page is the same. A column with a lowest or highest value, or with
  decimals the row names, keeps the separate readings.

## [1.8.1] - 2026-12-26

### Fixed

- A page is read in the order of the source's index when its sort column has one: the first page of
  a period of 46,000 rows took 0.9 s and takes 7 ms. Empty values are still last, both ways, and
  the rows and their order are the same.

## [1.8.0] - 2026-12-23

### Added

- `decimals` on a `price` column: the fewest decimals written (2–4), so with 4 a column of unit costs
  has the same everywhere (57,7000 and 113,8974). No digit is dropped; without it nothing changes.

## [1.7.1] - 2026-12-23

### Fixed

- A printout's row count and print time stand on one line under the table; the time stood higher
  than the count.

## [1.7.0] - 2026-12-23

### Added

- `ReportColumn.neutral`: a number below zero keeps its sign and is not coloured, for a value whose
  fall is no bad news (a change in weight). Without it nothing changes.

## [1.6.4] - 2026-12-22

### Changed

- A grouped report whose groups all fit on the first page is read twice, not three times: the groups
  are not made again to be counted.

## [1.6.3] - 2026-12-22

### Fixed

- A period's two days stay side by side in the filter bar, also beside three other filters at 1280 px.
- A file's totals row names its currency as people read it ("Toplam (TL)", "Toplam (g has)"). Requires
  `@handijitcom/tr-codes` ^1.4.0.

## [1.6.2] - 2026-12-22

### Changed

- `@handijitcom/app-kit` 8 is accepted beside 7: nothing this package uses changed in it.

## [1.6.1] - 2026-12-22

### Fixed

- No button of the package sends the form it stands in by itself: each says its type, and lint
  (`handijit/button-has-type`, `@handijitcom/config` 1.6) refuses one that does not.

## [1.6.0] - 2026-12-22

### Added

- A total over several currencies or units is no longer only "Birimler karışık": `ReportTotal.parts`
  (`ReportTotalPart`) holds one total per currency (lira first) or unit, over one company and over
  several. The screen writes them on one line ("1.200,00 TL · 350,00 USD"), the printout a line
  each, a file a row each, named in its currency column or as "Toplam (USD)". `value` stays null
  and `mixed` true, and lira and dollars are still never added up.
- `formatTotalParts`: a total's texts, one per currency or unit; `PrintFootCell.lines`.

## [1.5.0] - 2026-12-22

### Changed

- `ReportView` is one card (TASARIM §6): the filters stand in the card's band over the table, not
  bare on the page, and the table runs edge to edge. A notice over it keeps the page's rhythm; a
  report without a filter and a grouping has no band.
- Peer: `@handijitcom/app-kit` `^7.3.0`, whose `TableCard` fills the page.

## [1.4.0] - 2026-12-22

The part of the service engine's Raporlar that every engine needs: an engine now writes its
reports, not their list, screen, printout and files.

### Added

- `reportColumn` and `reportFilter`: the columns and filters most reports are made of;
  `labelSql` (a `CASE` with a list's labels), `periodDays` (the days of a period the SQL reads
  itself) and `localizeReport` (the program's words in a definition and its SQL).
- `/sqlite`: `createReportOperations` (`dashboard.report.list`, `.get`, `.page`, and `read` for
  the printout and the file; the reports of a module that is off do not exist, and there are no
  permissions) and `registerReportFunctions` (SQL's `report_day`, an instant's day in the
  company's time zone).
- `/print`: `reportOutput`, the reports as an output of doc-template's `createOutputs`, never a
  final document.
- `/react`: `ReportsPage` and `ReportScreen`; printing and saving are props
  (`reportOutputItem`), so neither knows Electron.
- `SourcelessReport`, a definition without its SQL: `ReportView`, `ReportFilterBar`,
  `initialValues`, `visibleColumns` and `describeFilters` take one.

### Changed

- The oldest `@handijitcom/app-kit` accepted is 1.11 (was 1.4): `ReportsList` and
  `ProgramRefusalError` are not in an older one.

### Fixed

Against the service engine's own code, each with a test:

- A printout's filter line names a choice the program gives ("İş türü: Mekanik") instead of its id.
- A printout's times are in the company's time zone, not always Istanbul's.
- A printout or a file asked for without a request shows the columns of the grouping its rows are
  read under.
- A definition with a `normalize` function reaches the page: the function stays in the data
  process.
- Going from one report to another starts with the new report's filters, not the last one's.
- A `$` in a program's word is written as it is.

## [1.3.5] - 2026-12-19

### Changed

- The scheduled exports' doc and the README no longer call mailing a report an add-on (D43: no
  add-ons); it is simply not built in.

## [1.3.4] - 2026-12-19

### Changed

- Works with `@handijitcom/app-kit` 7 (peer `|| ^7.0.0`): the license-key model (D43) changes only
  a program's start, frame and settings, nothing this package uses.
- The README and a doc comment no longer mention the trial limit (`LIMIT_REACHED`).

## [1.3.3] - 2026-12-18

### Changed

- Works with `@handijitcom/app-kit` 6 (peer `|| ^6.0.0`): Back is now the shell's (owner, 18 Dec 2026, S1), so `ReportView`'s `hasBack` is ignored there.

## [1.3.2] - 2026-12-16

### Changed

- Accepts `@handijitcom/app-kit` 5 (peer `^1.4.0 || ^2.0.0 || ^3.0.0 || ^4.0.0 || ^5.0.0`): 5 changes only the program frame
  (D41: Eklentiler in the menu, the sign-in gate), nothing this package uses.

## [1.3.1] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 4 (peer `^1.4.0 || ^2.0.0 || ^3.0.0 || ^4.0.0`): 4.0 removed only the feature
  switches and the menu limit, which this package never used.

## [1.3.0] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 3 (peer `^1.4.0 || ^2.0.0 || ^3.0.0`); tests run
  against it. The smoke test installs the peers at the lockfile's versions
  (`@handijitcom/config`'s `handijit-smoke-install`).

## [1.2.0] - 2026-12-15

### Changed

- Accepts the new majors; tests and the smoke test run against ui 4 and app-kit 2. Peers:
  `@handijitcom/ui` `^3.23.0 || ^4.0.0` and `@handijitcom/app-kit` `^1.4.0 || ^2.0.0`.

## [1.1.3] - 2026-12-14

### Fixed

- `ReportFilterBar` fills the page's toolbar (`flex: 1`): as a toolbar item it took only its
  content's width, so at 1920px its filters wrapped onto lines of their own beside free room and a
  search or a period did not take the room left.

## [1.1.2] - 2026-12-14

### Fixed

- `ReportFilterBar`: every filter and the grouping stand under a visible label (ui's `Field`),
  which names its control; a list showed only its value ("Tümü", "Satır satır") and a search or
  a text box only its placeholder (audit R1). The bar lines its filters up under their labels.

## [1.1.1] - 2026-12-14

### Fixed

- `ReportTable`: every column's track flexes (`minmax(<narrowest>, 1fr)`), so the room the columns
  leave is shared. Numbers, dates and yes/no had fixed tracks: a long header ("Bekleyen (gün
  sonu)") was cut while the free room piled up beside the one flexible column. With app-kit's
  `VirtualTable` raising each track to its header and cells, nothing is cut while room is left
  (audit A03). Peers: `@handijitcom/app-kit` ^1.4.0, `@handijitcom/ui` ^3.23.0.

## [1.1.0] - 2026-12-13

### Added

- `REPORT_MODULE` from `/sqlite`: the module (`report`) for `@handijitcom/engine-kit`'s migration
  chain, so an engine declares it without an adapter.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/report` 0.1.1, unpublished.
With the archive's refusal names read from `details.reason`, the archive build and this one
answer 35,140 random calls alike (pages through the cursor, totals, whole readings, consolidated
readings, dashboard tiles, plans, cells, totals, filter words, presets, file names, definition
checks, and CSV and Excel bytes), and 40 random SQLite scenarios (814 saved-filter and
scheduled-export operations) alike. [The README's migration
table](./README.md#migrating-from-handijitreport) lists every rename.

### Changed

- **Renamed** to `@handijitcom/report`; the peers are `@handijitcom/*` (data 2.1, date, decimal,
  tr 1.1, tr-codes, recurrence, app-kit 1.0, ui 3.20, doc-template 1.0, document-theme 1.2), and
  the entries import each other by the new name.
- **Refusals** follow ORTAK §10: `ReportError` (data's `ServiceError`) with code `INVALID`,
  `NOT_FOUND`, `CONFLICT`, `WRONG_STATUS` (a cancelled job), `FORBIDDEN` or `BLOCKED` (a total past
  what is stored exactly, or a file that cannot be written), and the refusal's
  name in `details.reason` (`ReportRefusal`, `REPORT_REFUSAL_CODES`).
- **The printout** is a `@handijitcom/doc-template` template (`reportTemplate`, `report.table`,
  A4 landscape) in `@handijitcom/document-theme`'s look only (D29, D30): the package's own print
  CSS and 10 mm margins are gone; `renderReportDocument` takes the theme's `stylesheet`, an
  installed copy's `source` and `pageNumbers`; the totals row prints once, after the last row.
- **The view** on `@handijitcom/ui` 3: a slow job's bar is ui's `Progress`, a code cell ui's
  `CodeText`; the stylesheet keeps layout on ui's tokens.
- **Day arithmetic and time zones** from `@handijitcom/date`; Turkish order from `@handijitcom/tr`'s
  `compareTr`.
- **One schema step**; `report_scheduled_export.folder` is required.

### Removed

- The scheduled export's mail: `recipients`, `INVALID_EMAIL` and `DESTINATION_REQUIRED` (service
  doc Ek A, "dönemsel e-posta raporu"; ORTAK §13: sending is an add-on's). `FOLDER_REQUIRED`
  replaces the last.
- `program-tools verify contract`, `vendor/` tarballs and the unexported `renderReportHtml`
  (the interim printout before doc-template).

### Fixed

- The README's quick start keyed a stock balance by its product, so a product in two warehouses
  repeated a row key and paging could skip a row; it is keyed by the balance now.
