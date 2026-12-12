import { REPORT_TEXTS, reportError } from "@handijitcom/report";
import type { ReportTexts } from "@handijitcom/report";

/** What `writeReportFile` needs of the file system: Node's `node:fs` fits. */
type ReportFileSystem = {
  readonly writeFileSync: (
    path: string,
    data: Uint8Array,
    options: { flag: "wx" }
  ) => void;
  readonly unlinkSync: (path: string) => void;
};

/** The most names tried before giving up on a folder full of same-named files. */
const MAX_TRIES = 1000;

/** `name`, or `name (n)` before its extension. */
const candidate = (name: string, n: number): string => {
  if (n === 1) return name;
  const dot = name.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  return `${stem} (${String(n)})${extension}`;
};

/** A file in a folder, with the folder's own separator (a Windows drive or share uses "\"). */
const inFolder = (folder: string, name: string): string => {
  const separator = /^([A-Za-z]:\\|\\\\)/.test(folder) ? "\\" : "/";
  return `${folder.replace(/[\\/]+$/, "")}${separator}${name}`;
};

/**
 * Writes an exported report into a folder (a scheduled export's, or one the user picked) under
 * `name` (`exportFileName`), never over a file that is there: the next free "name (2).xlsx" is
 * taken instead. The host hands in the file system (`node:fs`), as it hands in the database. A
 * file cut off by a full disk is removed. A folder that is missing or cannot be written is a
 * `ReportError` (`WRITE_FAILED`) with the system's reason, for the export's last state. Returns
 * the file's path.
 */
const writeReportFile = (
  fs: ReportFileSystem,
  folder: string,
  name: string,
  bytes: Uint8Array,
  texts: ReportTexts = REPORT_TEXTS
): string => {
  for (let n = 1; n <= MAX_TRIES; n += 1) {
    const path = inFolder(folder, candidate(name, n));
    try {
      fs.writeFileSync(path, bytes, { flag: "wx" });
      return path;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code === "EEXIST") continue;
      try {
        // "wx" made the file, so a file there now is this write's own, cut off.
        fs.unlinkSync(path);
      } catch {
        // Nothing was made.
      }
      throw reportError(texts, "WRITE_FAILED", {
        folder,
        reason: typeof code === "string" ? code : "UNKNOWN",
      });
    }
  }
  throw reportError(texts, "WRITE_FAILED", { folder, reason: "EEXIST" });
};

export type { ReportFileSystem };
export { writeReportFile };
