import type { ReportTotalPart } from "@handijitcom/report";

/** What a total is in: its currency or its unit, "" for rows without one. */
const kindOf = ({ currency, unit }: ReportTotalPart): string =>
  currency ?? unit ?? "";

/** Lira first, then by code; a unit by its name in Turkish order. */
const byKind = (a: ReportTotalPart, b: ReportTotalPart): number =>
  Number(b.currency === "TRY") - Number(a.currency === "TRY") ||
  kindOf(a).localeCompare(kindOf(b), "tr-TR");

export { byKind, kindOf };
