import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";
import { instantToZonedTime } from "@handijitcom/date";

/** The file formats a report is exported in. */
type ExportFormat = "xlsx" | "csv" | "pdf";

/** The formats, in the order a form offers them. */
const EXPORT_FORMATS: readonly ExportFormat[] = ["xlsx", "csv", "pdf"];

/** The most characters of a file name's title part. */
const MAX_TITLE = 100;

/**
 * The name of an exported report's file: its title, the company's day and minute and the
 * format's extension ("Stok durumu 2026-11-14 0930.xlsx"). Characters Windows or macOS refuse in a
 * file name become "-", so the name is the same on every system; the time is the instant's wall
 * clock in the company's time zone (`@handijitcom/tr`).
 */
const exportFileName = (
  title: string,
  at: string,
  format: ExportFormat,
  timeZone: string = DEFAULT_TIME_ZONE
): string => {
  const clean =
    title
      // eslint-disable-next-line no-control-regex -- control characters are what is removed
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[.\s-]+|[.\s]+$/g, "")
      .slice(0, MAX_TITLE)
      .trim() || "Rapor";
  const { date, time } = instantToZonedTime(Date.parse(at), { timeZone });
  return `${clean} ${date} ${time.slice(0, 2)}${time.slice(3, 5)}.${format}`;
};

export type { ExportFormat };
export { EXPORT_FORMATS, exportFileName };
