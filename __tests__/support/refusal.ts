import { expect } from "vitest";

import { REPORT_REFUSAL_CODES } from "../../lib/index";
import type { ReportError, ReportRefusal } from "../../lib/index";

/** A refusal's name (`details.reason`), after checking its ORTAK §10 code. */
const reasonOf = (error: ReportError): ReportRefusal => {
  const reason = error.details["reason"] as ReportRefusal;
  expect(error.code).toBe(REPORT_REFUSAL_CODES[reason] ?? "INVALID");
  return reason;
};

export { reasonOf };
