import { addDays } from "@handijitcom/date";

import type { DateRangeFilter, QuickRange } from "../types/definition";

/** The quick periods a date range offers when its definition names none: app-kit's `PeriodPicker`'s. */
const DEFAULT_QUICK_RANGES: readonly QuickRange[] = [
  "today",
  "month",
  "lastMonth",
  "year",
  "lastYear",
  "all",
  "custom",
];

/** The quick periods a filter offers; the one it opens with is always among them. */
const quickRangesOf = ({
  quickRanges = DEFAULT_QUICK_RANGES,
  default: opens = "all",
}: Pick<DateRangeFilter, "quickRanges" | "default">): readonly QuickRange[] =>
  quickRanges.includes(opens) ? quickRanges : [opens, ...quickRanges];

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
    case "lastMonth": {
      const to = addDays(`${today.slice(0, 7)}-01`, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
    case "year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "lastYear": {
      const to = addDays(`${today.slice(0, 4)}-01-01`, -1);
      return { from: `${to.slice(0, 4)}-01-01`, to };
    }
    default:
      return { from: null, to: null };
  }
};

export { DEFAULT_QUICK_RANGES, quickRangeDates, quickRangesOf };
