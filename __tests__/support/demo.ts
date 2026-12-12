import { DatabaseSync } from "node:sqlite";

import { searchText } from "@handijitcom/data";
import { sortKeyTr } from "@handijitcom/tr";

import { defineReport } from "../../lib/index";

/** A stock line of the demo program. */
type Item = {
  id: string;
  code: string;
  name: string;
  warehouse: "Ankara" | "İstanbul";
  unit: "kg" | "adet";
  decimals: number;
  qty: number;
  value: number;
  currency: "TRY" | "USD";
  expires_on: string | null;
  counted_at: string;
  active: 0 | 1;
};

/** Seven lines: two warehouses, kilograms and pieces, lira and one dollar line. */
const ITEMS: readonly Item[] = [
  {
    id: "01",
    code: "ELM-1",
    name: "Elma",
    warehouse: "Ankara",
    unit: "kg",
    decimals: 3,
    qty: 125_000,
    value: 140_000,
    currency: "TRY",
    expires_on: "2026-12-10",
    counted_at: "2026-11-13T07:00:00.000Z",
    active: 1,
  },
  {
    id: "02",
    code: "CAY-1",
    name: "Çay",
    warehouse: "Ankara",
    unit: "kg",
    decimals: 2,
    qty: 30_000,
    value: 120_000,
    currency: "TRY",
    expires_on: "2027-03-01",
    counted_at: "2026-11-01T07:00:00.000Z",
    active: 1,
  },
  {
    id: "03",
    code: "DAN-1",
    name: "Dana eti",
    warehouse: "Ankara",
    unit: "kg",
    decimals: 3,
    qty: 45_000,
    value: 300_000,
    currency: "TRY",
    expires_on: "2026-11-25",
    counted_at: "2026-11-14T05:00:00.000Z",
    active: 1,
  },
  {
    id: "04",
    code: "ISP-1",
    name: "ıspanak",
    warehouse: "İstanbul",
    unit: "kg",
    decimals: 3,
    qty: 20_000,
    value: 18_310,
    currency: "TRY",
    expires_on: "2026-11-20",
    counted_at: "2026-10-20T07:00:00.000Z",
    active: 0,
  },
  {
    id: "05",
    code: "FIN-1",
    name: "Fındık",
    warehouse: "İstanbul",
    unit: "kg",
    decimals: 2,
    qty: 10_000,
    value: 1_200,
    currency: "USD",
    expires_on: "2027-06-01",
    counted_at: "2026-11-10T07:00:00.000Z",
    active: 1,
  },
  {
    id: "06",
    code: "EKM-1",
    name: "Ekmek",
    warehouse: "İstanbul",
    unit: "adet",
    decimals: 0,
    qty: 400_000,
    value: 10_000,
    currency: "TRY",
    expires_on: "2026-11-13",
    counted_at: "2026-11-14T06:00:00.000Z",
    active: 1,
  },
  {
    id: "07",
    code: "INC-1",
    name: "İncir",
    warehouse: "İstanbul",
    unit: "adet",
    decimals: 0,
    qty: 50_000,
    value: 10_000,
    currency: "TRY",
    expires_on: null,
    counted_at: "2026-09-01T07:00:00.000Z",
    active: 1,
  },
];

/** The demo stock report: every kind of filter, a grouping and a cost-guarded column. */
const DEMO = defineReport({
  id: "demo.stock",
  title: "Stok durumu",
  group: "stock",
  keywords: "envanter",
  source:
    "SELECT id, code, name, name_sort, search, warehouse, warehouse_id, unit, decimals, qty, value, currency, expires_on, counted_at, active FROM demo_stock",
  rowKey: "id",
  columns: [
    { key: "code", label: "Kod", kind: "code", sort: true },
    { key: "name", label: "Ürün", kind: "text", sort: "name_sort", width: 30 },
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
    { key: "expires_on", label: "Son kullanma", kind: "date", sort: true },
    { key: "counted_at", label: "Sayım", kind: "instant", hidden: true },
  ],
  fields: ["warehouse_id"],
  filters: [
    { key: "query", label: "Ara", type: "search", column: "search" },
    {
      key: "code",
      label: "Kod",
      type: "text",
      column: "code",
      match: "prefix",
      normalize: (input) => input.toLocaleUpperCase("tr"),
    },
    {
      key: "warehouse",
      label: "Depo",
      type: "choice",
      column: "warehouse_id",
      options: [
        { value: "a", label: "Ankara" },
        { value: "i", label: "İstanbul" },
      ],
    },
    {
      key: "min_qty",
      label: "En az miktar",
      type: "number",
      column: "qty",
      op: ">=",
      min: 0,
    },
    {
      key: "expiry",
      label: "Son kullanma",
      type: "dateRange",
      column: "expires_on",
    },
    {
      key: "counted",
      label: "Sayım",
      type: "dateRange",
      column: "counted_at",
      on: "instant",
      quickRanges: ["today", "last7", "all", "custom"],
    },
    { key: "active", label: "Etkin", type: "boolean", column: "active" },
  ],
  groupings: [
    { key: "warehouse", label: "Depoya göre", columns: ["warehouse"] },
  ],
  sort: { key: "name", direction: "asc" },
});

/** An in-memory file with `demo_stock` holding `items` (default `ITEMS`). */
const demoDatabase = (items: readonly Item[] = ITEMS): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE demo_stock (
    id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, name_sort TEXT NOT NULL,
    search TEXT NOT NULL, warehouse TEXT NOT NULL, warehouse_id TEXT NOT NULL, unit TEXT NOT NULL,
    decimals INTEGER NOT NULL, qty INTEGER NOT NULL, value INTEGER, currency TEXT NOT NULL,
    expires_on TEXT, counted_at TEXT NOT NULL, active INTEGER NOT NULL)`);
  const insert = db.prepare(
    "INSERT INTO demo_stock VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const item of items)
    insert.run(
      item.id,
      item.code,
      item.name,
      sortKeyTr(item.name),
      searchText(item.code, item.name, item.warehouse),
      item.warehouse,
      item.warehouse === "Ankara" ? "a" : "i",
      item.unit,
      item.decimals,
      item.qty,
      item.value,
      item.currency,
      item.expires_on,
      item.counted_at,
      item.active
    );
  return db;
};

export type { Item };
export { DEMO, demoDatabase, ITEMS };
