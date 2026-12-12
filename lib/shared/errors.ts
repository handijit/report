import { fillText } from "@handijitcom/app-kit";
import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  ErrorReviver,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { ReportTexts } from "./texts";

/**
 * Why a report was refused (ORTAK §10):
 *
 * - `INVALID`: a request, filter, sort, grouping, cursor, name, schedule, format or folder to
 *   correct (`fields` names the part).
 * - `NOT_FOUND`: the report, the saved filter or the scheduled export does not exist (any more).
 * - `CONFLICT`: another saved filter of the report has the name.
 * - `WRONG_STATUS`: the report job was cancelled before it finished.
 * - `FORBIDDEN`: the user lacks the permission of the report, a column, a filter or a record.
 * - `BLOCKED`: a total is past the largest number that is stored exactly, or the exported file
 *   cannot be written to its folder. (`LIMIT_REACHED` is ORTAK's trial limit, never a report's.)
 *
 * `details.reason` names the refusal (`ReportRefusal`). A stale `version` or a deleted row come
 * through as `@handijitcom/data`'s `VERSION_CONFLICT` and `DELETED`.
 */
type ReportErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "FORBIDDEN"
  | "BLOCKED";

/** The refusal behind an error, in its `details.reason`: a sentence of `texts.errors`. */
type ReportRefusal = keyof ReportTexts["errors"];

/** The code of each refusal that is not `INVALID`. */
const REPORT_REFUSAL_CODES: Readonly<
  Partial<Record<ReportRefusal, Exclude<ReportErrorCode, "INVALID">>>
> = Object.freeze({
  REPORT_NOT_FOUND: "NOT_FOUND",
  NOT_FOUND: "NOT_FOUND",
  NAME_TAKEN: "CONFLICT",
  CANCELLED: "WRONG_STATUS",
  RESTRICTED: "FORBIDDEN",
  TOTAL_OVERFLOW: "BLOCKED",
  WRITE_FAILED: "BLOCKED",
});

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code` (ORTAK §10), the field to correct and `details.reason`: `@handijitcom/data`'s
 * `ServiceError`, so the data process's bridge carries it to a screen with its class, code and
 * details. A mistake in a definition is a `TypeError` instead.
 */
class ReportError extends ServiceError<ReportErrorCode> {
  constructor(
    message: string,
    code: ReportErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "ReportError";
  }
}

/** True for a `ReportError`, also one from another copy of this package or another process. */
const isReportError = (value: unknown): value is ReportError =>
  isServiceError(value, "ReportError");

/**
 * A `ReportError` for a refusal (`reason`, a sentence of `texts.errors`) with its sentence, the
 * refusal's code and `details.reason`; `field` names the filter, sort or input to correct.
 */
const reportError = (
  texts: ReportTexts,
  reason: ReportRefusal,
  values: Readonly<Record<string, string | number>> = {},
  field?: string
): ReportError => {
  const message = fillText(texts.errors[reason], values);
  return new ReportError(message, REPORT_REFUSAL_CODES[reason] ?? "INVALID", {
    fields: field === undefined ? [] : [{ field, message }],
    details: { reason },
  });
};

/**
 * Rebuilds a `ReportError` that crossed a process, for data's service client:
 * `createServiceClient(invoke, { errors: REPORT_ERROR_REVIVERS })`.
 */
const REPORT_ERROR_REVIVERS: Readonly<Record<string, ErrorReviver>> = {
  ReportError: (failure: ServiceFailure): ReportError =>
    new ReportError(failure.message, failure.code as ReportErrorCode, {
      fields: failure.fields,
      details: failure.details,
    }),
};

export type { ReportErrorCode, ReportRefusal };
export {
  isReportError,
  REPORT_ERROR_REVIVERS,
  REPORT_REFUSAL_CODES,
  ReportError,
  reportError,
};
