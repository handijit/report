import { addDays } from "@handijitcom/date";

import type { QuickRange } from "../types/definition";

/** The quick periods a date range offers when its definition names none, in order. */
const DEFAULT_QUICK_RANGES: readonly QuickRange[] = [
  "last30",
  "last90",
  "month",
  "year",
  "last365",
  "all",
  "today",
  "last7",
  "custom",
];

/**
 * The days of a quick period that ends on `today` (the company's day, `todayIso` of
 * `@handijitcom/app-kit`); `all` and `custom` leave both ends open. Day arithmetic is
 * `@handijitcom/tr`'s.
 */
const quickRangeDates = (
  range: QuickRange,
  today: string
): { from: string | null; to: string | null } => {
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "last30":
      return { from: addDays(today, -29), to: today };
    case "last90":
      return { from: addDays(today, -89), to: today };
    case "last365":
      return { from: addDays(today, -364), to: today };
    case "month":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return { from: null, to: null };
  }
};

export { DEFAULT_QUICK_RANGES, quickRangeDates };
