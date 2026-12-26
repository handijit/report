import { DatabaseSync } from "node:sqlite";

import type * as HandijitDate from "@handijitcom/date";
import { instantToZonedTime } from "@handijitcom/date";
import { describe, expect, test, vi } from "vitest";

import { registerReportFunctions } from "../../lib/sqlite/functions";
import {
  createZoneDayReader,
  MAX_REMEMBERED_DAYS,
} from "../../lib/sqlite/zone-day";

vi.mock("@handijitcom/date", async (importOriginal) => {
  const original = await importOriginal<typeof HandijitDate>();
  return {
    ...original,
    instantToZonedTime: vi.fn(original.instantToZonedTime),
  };
});

const SECOND = 1000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The day as `report_day` read it before it remembered anything. */
const askedDay = (instant: number, timeZone: string): string =>
  instantToZonedTime(instant, { timeZone }).date;

/** A repeatable random number from 0 up to 1 (mulberry32). */
const randomFrom = (seed: number) => {
  let state = seed;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/** Every instant between two years at which the zone's clock changed, found to the second. */
const clockChanges = (timeZone: string, from: number, to: number) => {
  const offsetAt = (instant: number) =>
    instantToZonedTime(instant, { timeZone }).offsetSeconds;
  const changes: number[] = [];
  const last = Date.UTC(to, 0, 1);
  let start = Date.UTC(from, 0, 1);
  let offset = offsetAt(start);
  while (start < last) {
    const next = start + 3 * DAY;
    const nextOffset = offsetAt(next);
    if (nextOffset !== offset) {
      let [before, after] = [start, next];
      while (after - before > SECOND) {
        const middle =
          before + Math.floor((after - before) / 2 / SECOND) * SECOND;
        if (offsetAt(middle) === offset) before = middle;
        else after = middle;
      }
      changes.push(after);
    }
    start = next;
    offset = nextOffset;
  }
  return changes;
};

const ZONES = [
  "Europe/Istanbul",
  "Europe/Berlin",
  "Europe/London",
  // Half and three-quarter hours, and a clock that moves by half an hour.
  "Asia/Kolkata",
  "Asia/Kathmandu",
  "Australia/Lord_Howe",
  // Clock changes at one minute past midnight.
  "America/St_Johns",
  // Offsets with seconds, the last until 1972.
  "Africa/Monrovia",
  "Europe/Amsterdam",
  // A calendar day that never was (30 December 2011), and both far ends of the world.
  "Pacific/Apia",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
  "UTC",
];

describe("report_day", () => {
  test.each(ZONES)(
    "remembers no wrong day in %s",
    (timeZone) => {
      const dayOf = createZoneDayReader(timeZone);
      const wrong: string[] = [];
      const compare = (instant: number) => {
        const [day, asked] = [dayOf(instant), askedDay(instant, timeZone)];
        if (day !== asked) {
          wrong.push(
            `${new Date(instant).toISOString()}: ${day}, not ${asked}`
          );
        }
      };

      const random = randomFrom(20_261_227);
      const from = Date.UTC(1870, 0, 1);
      const span = Date.UTC(2060, 0, 1) - from;
      for (let index = 0; index < 20_000; index += 1) {
        // To the millisecond, and every other one to the second.
        const instant = from + Math.floor(random() * span);
        compare(
          index % 2 === 0 ? instant : Math.floor(instant / SECOND) * SECOND
        );
      }

      const changes = clockChanges(timeZone, 1870, 2040);
      if (timeZone !== "UTC") expect(changes.length).toBeGreaterThan(0);
      for (const change of changes) {
        for (const near of [
          -DAY,
          -HOUR,
          -SECOND,
          -1,
          0,
          1,
          SECOND,
          HOUR,
          DAY,
        ]) {
          compare(change + near);
        }
        // Both midnights around the change, where a wrong offset would show as a wrong day.
        for (const { offsetSeconds } of [change - 1, change].map((instant) =>
          instantToZonedTime(instant, { timeZone })
        )) {
          const offset = offsetSeconds * SECOND;
          const midnight = Math.floor((change + offset) / DAY) * DAY - offset;
          for (const at of [midnight, midnight + DAY]) {
            for (const near of [-SECOND, -1, 0, 1, SECOND]) compare(at + near);
          }
        }
      }
      expect(wrong).toEqual([]);
    },
    60_000
  );

  test("reads the first and last years as before", () => {
    const dayOf = createZoneDayReader("Europe/Istanbul");
    for (const text of [
      "0001-01-02T00:00:00.000Z",
      "1148-01-01T23:59:59.999Z",
      "1150-01-01T00:00:00.000Z",
      "2790-12-31T23:59:59.999Z",
      "2792-01-01T00:00:00.000Z",
      "9999-12-30T23:59:59.999Z",
    ]) {
      const instant = Date.parse(text);
      expect(dayOf(instant)).toBe(askedDay(instant, "Europe/Istanbul"));
    }
  });

  test("null stays null; what is no instant fails as before", () => {
    const db = new DatabaseSync(":memory:");
    registerReportFunctions(db);
    const read = db.prepare("SELECT report_day(?) AS day");
    expect(read.get(null)).toEqual({ day: null });
    expect(read.get("1969-12-31T21:59:59.999Z")).toEqual({ day: "1969-12-31" });
    expect(read.get("1969-12-31T22:00:00Z")).toEqual({ day: "1970-01-01" });
    for (const broken of ["", "dün", "2026-13-01T00:00:00.000Z"]) {
      expect(() => read.get(broken)).toThrow(
        "instantToZonedTime: received an invalid date"
      );
    }
    expect(() => read.get("+010000-01-01T00:00:00.000Z")).toThrow(
      "outside the supported years"
    );
  });

  test("a time zone that does not exist fails when a day is read, as before", () => {
    const db = new DatabaseSync(":memory:");
    registerReportFunctions(db, { timeZone: "Europe/Nowhere" });
    expect(() =>
      db.prepare("SELECT report_day('2026-01-01T00:00:00.000Z')").get()
    ).toThrow();
  });

  test("asks once a day, and starts over after the most days it remembers", () => {
    const asked = vi.mocked(instantToZonedTime);
    const dayOf = createZoneDayReader("Europe/Istanbul");
    const start = Date.UTC(2020, 0, 1);
    const readDays = (count: number) => {
      asked.mockClear();
      for (let day = 0; day < count; day += 1) dayOf(start + day * DAY + HOUR);
      return asked.mock.calls.length;
    };
    // The end of a day is the start of the next.
    expect(readDays(100)).toBe(101);
    expect(readDays(100)).toBe(0);
    // Past the limit the earliest days are forgotten and asked again.
    readDays(MAX_REMEMBERED_DAYS + 10);
    expect(readDays(100)).toBeGreaterThan(0);
    expect(dayOf(start)).toBe("2020-01-01");
  });

  test("the day of 500,000 rows of ten years is read within 1.5 s of processor time", () => {
    const db = new DatabaseSync(":memory:");
    registerReportFunctions(db);
    db.exec(`CREATE TABLE entry (at TEXT NOT NULL);
      WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 499999)
      INSERT INTO entry
        SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 1451606400 + (i * 7919) % 315360000, 'unixepoch')
          FROM n;`);
    const read = db.prepare(
      "SELECT count(DISTINCT report_day(at)) AS days FROM entry"
    );
    const before = process.cpuUsage();
    const { days } = read.get() as { days: number };
    const { user, system } = process.cpuUsage(before);
    expect(days).toBeGreaterThan(3_600);
    expect((user + system) / 1000).toBeLessThan(1_500);
  }, 60_000);
});
