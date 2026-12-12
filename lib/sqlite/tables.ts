import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "report_";

// The package's tables as `@handijitcom/data`'s table registry knows them (ORTAK §2):
// the class of each, its columns with their types and keys. The stores, the sync, the export
// archive and the contract gate read these declarations; `REPORT_SCHEMA_V1_SQL` makes them.

const savedFilter = defineTable({
  name: "report_saved_filter",
  prefix: PREFIX,
  class: "main",
  columns: {
    report_id: { type: "text", specName: "rapor" },
    name: { type: "text", specName: "ad" },
    // Unique per report among live rows: uniqueKey(name), Turkish-folded (§8.4).
    name_key: { type: "text", businessKey: "name" },
    owner_user_id: { type: "text", nullable: true, specName: "sahip" },
    filters_json: { type: "json", specName: "suzgec" },
    columns_json: { type: "json", nullable: true, specName: "sutunlar" },
    grouping_json: { type: "json", nullable: true, specName: "gruplama" },
  },
  search: ["name"],
  description:
    "A saved filter (adla kayıtlı süzgeç) of a report: its filters, quick periods kept as such, the columns and the grouping; its owner's alone, or everyone's when it has none.",
});

const scheduledExport = defineTable({
  name: "report_scheduled_export",
  prefix: PREFIX,
  class: "main",
  columns: {
    report_id: { type: "text", specName: "rapor" },
    saved_filter_id: {
      type: "id",
      nullable: true,
      references: "report_saved_filter",
      specName: "kayitli_suzgec",
    },
    rule: { type: "json", specName: "zamanlama" },
    format: { type: "text", specName: "bicim" },
    folder: { type: "text", specName: "klasor" },
    owner_user_id: { type: "text", nullable: true, specName: "sahip" },
    // This installation's run state (ORTAK §3): every run writes it, so it never moves `version`
    // and never meets another node's in a merge.
    next_at: { type: "instant", nullable: true, local: true },
    last_at: { type: "instant", nullable: true, local: true },
    last_status: { type: "text", nullable: true, local: true },
    last_error: { type: "text", nullable: true, local: true },
    last_file: { type: "text", nullable: true, local: true },
  },
  description:
    "A scheduled export (zamanlanmış dışa aktarma) of a report: its saved filter, its recurrence rule, the format and the folder it writes to; the run state is local.",
});

/** The package's tables, as `@handijitcom/data`'s registry and the contract gate read them. */
const REPORT_TABLES = Object.freeze({
  savedFilter,
  scheduledExport,
  schema: schemaTable(PREFIX),
});

export { REPORT_TABLES };
