import { DEFAULT_TIME_ZONE } from "@handijitcom/app-kit";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import {
  createReportRegistry,
  localizeReport,
  planReport,
  REPORT_TEXTS,
  reportError,
} from "@handijitcom/report";
import type {
  CatalogueModule,
  OpenedReport,
  ReportChoice,
  ReportDefinition,
  ReportFilter,
  ReportGroup,
  ReportOutputSource,
  ReportPage,
  ReportRequest,
  ReportTexts,
  SourcelessReport,
} from "@handijitcom/report";

import { readReport, runReport } from "./run-report";

/** An operation's input check in the Standard Schema form engine-kit's `operationTable` reads. */
type ReportInput<Input> = {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) =>
      | { readonly value: Input; readonly issues?: undefined }
      | {
          readonly issues: readonly {
            readonly message: string;
            readonly path: readonly string[];
          }[];
        };
    readonly types?:
      { readonly input: unknown; readonly output: Input } | undefined;
  };
};

/** A read operation: its input's check and its work, which throws a `ReportError` to refuse. */
type ReportOperation<Input, Output> = {
  readonly input: ReportInput<Input>;
  readonly run: (input: Input) => Output;
};

/** Options of `createReportOperations`. */
type ReportOperationsOptions = {
  readonly db: SqlConnection;
  /**
   * The engine's and the sector's reports, read at every call: a report that depends on a setting
   * is left out by the engine. Each one's `group` is its module.
   */
  readonly definitions: () => readonly ReportDefinition[];
  /** The modules in the order the page lists them, under the program's words. */
  readonly groups: readonly ReportGroup[];
  /** Whether a module is on in this program: the reports of one that is off do not exist. */
  readonly isModuleOn: (module: string) => boolean;
  /** The company's day (engine-kit's `createCompanyClock`). */
  readonly today: () => string;
  /** The moment printed on a printout and in a file's name (ISO 8601 UTC). */
  readonly now: () => string;
  /** The company's IANA time zone (default `Europe/Istanbul`). */
  readonly timeZone?: string;
  /** The program's word for each mark the definitions write (`localizeReport`). */
  readonly words?: () => Readonly<Record<string, string>>;
  /** The choices of the `choice` filters whose definition lists none, by filter key. */
  readonly choices?: Readonly<Record<string, () => readonly ReportChoice[]>>;
  /** The program's texts (default `REPORT_TEXTS`). */
  readonly texts?: ReportTexts;
};

/** What `createReportOperations` makes. */
type ReportOperations = ReportOutputSource & {
  /** The three reads under ORTAK §10's names, for the `dashboard` module's operation table. */
  readonly operations: {
    readonly "dashboard.report.list": ReportOperation<
      { readonly query: string },
      readonly CatalogueModule[]
    >;
    readonly "dashboard.report.get": ReportOperation<
      { readonly id: string },
      OpenedReport
    >;
    readonly "dashboard.report.page": ReportOperation<
      { readonly id: string; readonly request: ReportRequest },
      ReportPage
    >;
  };
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A `choice` filter the program must give the choices of. */
const needsChoices = (filter: ReportFilter): boolean =>
  filter.type === "choice" && filter.options === undefined;

/** Whether a part of a definition names a permission. */
const isRestricted = ({
  restricted,
  columns,
  filters = [],
}: ReportDefinition): boolean =>
  [{ restricted }, ...columns, ...filters].some(
    (part) => part.restricted !== undefined
  );

/** A definition as plain data for the page: no SQL, no function (neither crosses a process). */
const viewOf = (definition: ReportDefinition): SourcelessReport => {
  const without = <T extends object, K extends keyof T>(
    value: T,
    key: K
  ): Omit<T, K> => {
    const copy = { ...value };
    delete copy[key];
    return copy;
  };
  const { filters } = definition;
  return {
    ...without(without(definition, "source"), "note"),
    ...(filters === undefined
      ? {}
      : {
          filters: filters.map((filter) =>
            filter.type === "text" ? without(filter, "normalize") : filter
          ),
        }),
  };
};

/**
 * The Raporlar pages' work in the data process: the reports of the modules that are on, grouped
 * by module; a report to open; a page of it. `read` is the whole report for its printout and its
 * file (`reportOutput` of `/print`). There are no permissions: a program has no users (ORTAK
 * §10), and whoever opened it sees every report. A definition that names one, belongs to no
 * group, or has a list without choices is a `TypeError` when the operations are made.
 */
const createReportOperations = ({
  db,
  definitions,
  groups,
  isModuleOn,
  today,
  now,
  timeZone = DEFAULT_TIME_ZONE,
  words = () => ({}),
  choices = {},
  texts = REPORT_TEXTS,
}: ReportOperationsOptions): ReportOperations => {
  const modules = new Set(groups.map((group) => group.id));
  for (const definition of createReportRegistry(definitions()).list()) {
    const fail = (problem: string): never => {
      throw new TypeError(
        `createReportOperations: report ${JSON.stringify(definition.id)} ${problem}`
      );
    };
    if (definition.group === undefined || !modules.has(definition.group))
      fail("has a group that is not one of the groups given");
    if (isRestricted(definition))
      fail("names a permission (restricted); a program has no users");
    for (const filter of definition.filters ?? [])
      if (needsChoices(filter) && !Object.hasOwn(choices, filter.key))
        fail(`has a filter "${filter.key}" without choices`);
  }

  const shown = (): ReportDefinition[] =>
    definitions().filter(({ group }) => isModuleOn(group as string));

  const definitionOf = (id: string): ReportDefinition => {
    const found = shown().find((definition) => definition.id === id);
    if (found === undefined)
      throw reportError(texts, "REPORT_NOT_FOUND", {}, "id");
    return localizeReport(found, words());
  };

  const choicesOf = (
    definition: ReportDefinition
  ): Record<string, readonly ReportChoice[]> =>
    Object.fromEntries(
      (definition.filters ?? [])
        .filter(needsChoices)
        .map(({ key }) => [
          key,
          (choices[key] as () => readonly ReportChoice[])(),
        ])
    );

  const inputOf = <Input>(
    read: (value: Readonly<Record<string, unknown>>) => Input | string
  ): ReportInput<Input> => ({
    "~standard": {
      version: 1,
      vendor: "handijit-report",
      validate: (value) => {
        // An operation called without an input has an empty one.
        const given = value ?? {};
        const result = isObject(given) ? read(given) : "";
        return typeof result === "string"
          ? {
              issues: [
                {
                  message: texts.errors.INVALID_REQUEST,
                  path: result === "" ? [] : [result],
                },
              ],
            }
          : { value: result };
      },
    },
  });

  const read: ReportOutputSource["read"] = (id, params = {}) => {
    const definition = definitionOf(id);
    const { request = {}, columns = null } = params;
    if (
      columns !== null &&
      !(
        Array.isArray(columns) &&
        columns.every((column) => typeof column === "string")
      )
    )
      throw reportError(texts, "INVALID_REQUEST", {}, "columns");
    const asked = request as ReportRequest;
    const plan = planReport(definition, asked, { texts });
    return {
      definition,
      rows: readReport(db, definition, asked, { timeZone, texts }),
      filters: {
        values: plan.sourceValues,
        // The grouping the rows are read under: the definition's when the request names none.
        grouping: plan.grouping?.key ?? null,
        options: choicesOf(definition),
      },
      selected: columns,
      at: now(),
      timeZone,
    };
  };

  return {
    texts,
    read,
    operations: {
      "dashboard.report.list": {
        input: inputOf(({ query = "" }) =>
          typeof query === "string" ? { query } : "query"
        ),
        run: ({ query }) => {
          const known = words();
          return createReportRegistry(
            shown().map((definition) => localizeReport(definition, known)),
            groups
          )
            .catalogue(query)
            .map(({ id, label, reports }) => ({
              module: id,
              label,
              reports: reports.map((report) => ({
                id: report.id,
                title: report.title,
                description: report.description ?? "",
              })),
            }));
        },
      },
      "dashboard.report.get": {
        input: inputOf(({ id }) =>
          typeof id === "string" && id !== "" ? { id } : "id"
        ),
        run: ({ id }) => {
          const definition = definitionOf(id);
          return {
            definition: viewOf(definition),
            today: today(),
            timeZone,
            options: choicesOf(definition),
          };
        },
      },
      "dashboard.report.page": {
        input: inputOf(({ id, request = {} }) => {
          if (typeof id !== "string" || id === "") return "id";
          // planReport checks what the request asks for.
          return isObject(request)
            ? { id, request: request as ReportRequest }
            : "request";
        }),
        run: ({ id, request }) =>
          runReport(db, definitionOf(id), request, { timeZone, texts }),
      },
    },
  };
};

export type {
  ReportInput,
  ReportOperation,
  ReportOperations,
  ReportOperationsOptions,
};
export { createReportOperations };
