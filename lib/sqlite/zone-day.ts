import { instantToZonedTime } from "@handijitcom/date";
import type { ZonedTime } from "@handijitcom/date";

const DAY_MS = 86_400_000;
/** The most days remembered (27 years); then it starts over. */
const MAX_REMEMBERED_DAYS = 10_000;

/**
 * Reads the day of an instant as `instantToZonedTime` does, but asks Intl only for both ends of
 * each UTC day. Where their offsets differ the clock changes in between and the instant itself is
 * asked. No zone changes its clock and back within a day: the nearest two are a week apart.
 */
const createZoneDayReader = (
  timeZone: string
): ((instant: number) => string) => {
  const starts = new Map<number, ZonedTime>();
  const startOf = (day: number): ZonedTime => {
    let start = starts.get(day);
    if (start === undefined) {
      start = instantToZonedTime(day * DAY_MS, { timeZone });
      if (starts.size >= MAX_REMEMBERED_DAYS) starts.clear();
      starts.set(day, start);
    }
    return start;
  };
  return (instant) => {
    const day = Math.floor(instant / DAY_MS);
    // The years 1149 to 2791; an invalid date (NaN) is not among them.
    if (Math.abs(day) < 300_000) {
      const from = startOf(day);
      const to = startOf(day + 1);
      const offset = from.offsetSeconds * 1000;
      if (from.offsetSeconds === to.offsetSeconds)
        return Math.floor((instant + offset) / DAY_MS) ===
          Math.floor(day + offset / DAY_MS)
          ? from.date
          : to.date;
    }
    return instantToZonedTime(instant, { timeZone }).date;
  };
};

export { createZoneDayReader, MAX_REMEMBERED_DAYS };
