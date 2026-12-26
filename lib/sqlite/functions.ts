import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";

import { createZoneDayReader } from "./zone-day";

/** The part of a `node:sqlite` connection that takes SQL functions. */
type FunctionConnection = {
  function(
    name: string,
    options: { readonly deterministic?: boolean },
    fn: (value: unknown) => string | null
  ): void;
};

/**
 * Registers the SQL functions an engine's reports use, once per opened connection (nothing is
 * kept in the file): `report_day(instant)`, the calendar day of an ISO 8601 instant in the
 * company's time zone, null for null. A day cut from the instant's text is the UTC day, a day
 * early for the first hours of a Turkish morning.
 */
const registerReportFunctions = (
  db: FunctionConnection,
  { timeZone = DEFAULT_TIME_ZONE }: { readonly timeZone?: string } = {}
): void => {
  const dayOf = createZoneDayReader(timeZone);
  db.function("report_day", { deterministic: true }, (instant) =>
    instant === null ? null : dayOf(Date.parse(String(instant)))
  );
};

export type { FunctionConnection };
export { registerReportFunctions };
