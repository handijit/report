import { searchText, searchWords } from "@handijitcom/data";

import type { ReportDefinition } from "../types/definition";
import { isGranted } from "./columns";
import { defineReport } from "./define-report";

/** A catalogue group: its id (a definition's `group`) and its heading. */
type ReportGroup = { readonly id: string; readonly label: string };

/** A group of the catalogue with the reports it shows. */
type CatalogueGroup = {
  readonly id: string;
  readonly label: string;
  readonly reports: readonly ReportDefinition[];
};

/** The reports of a program, checked once. */
type ReportRegistry = {
  /** Every report, in the order given. */
  readonly list: () => readonly ReportDefinition[];
  /** A report by id, or undefined. */
  readonly get: (id: string) => ReportDefinition | undefined;
  /**
   * The catalogue: the groups in order with the reports a user may see that match what they
   * typed (every word starts a word of the title, description, keywords or group, Turkish
   * letters folded); empty groups left out, reports without a known group last.
   */
  readonly catalogue: (
    query?: string,
    granted?: readonly string[]
  ) => readonly CatalogueGroup[];
};

/**
 * The report registry of a program: every definition through `defineReport`, ids unique, and
 * a catalogue search over them. An engine registers its ready reports here; a sector package
 * adds its own.
 */
const createReportRegistry = (
  definitions: readonly ReportDefinition[],
  groups: readonly ReportGroup[] = []
): ReportRegistry => {
  const byId = new Map<string, ReportDefinition>();
  for (const definition of definitions) {
    defineReport(definition);
    if (byId.has(definition.id))
      throw new TypeError(
        `createReportRegistry: two reports have the id ${JSON.stringify(definition.id)}`
      );
    byId.set(definition.id, definition);
  }
  const known = new Set(groups.map((group) => group.id));
  const list = [...definitions];
  return {
    list: () => list,
    get: (id) => byId.get(id),
    catalogue: (query = "", granted = []) => {
      const words = searchWords(query);
      const matches = (
        definition: ReportDefinition,
        label: string
      ): boolean => {
        const text = ` ${searchText(
          definition.title,
          definition.description,
          definition.keywords,
          label
        )}`;
        return words.every((word) => text.includes(` ${word}`));
      };
      const shown = (definition: ReportDefinition): boolean =>
        isGranted(definition.restricted, granted);
      const result: CatalogueGroup[] = groups.map((group) => ({
        id: group.id,
        label: group.label,
        reports: list.filter(
          (definition) =>
            definition.group === group.id &&
            shown(definition) &&
            matches(definition, group.label)
        ),
      }));
      const others = list.filter(
        (definition) =>
          !known.has(definition.group ?? "") &&
          shown(definition) &&
          matches(definition, "")
      );
      if (others.length > 0)
        result.push({ id: "", label: "", reports: others });
      return result.filter((group) => group.reports.length > 0);
    },
  };
};

export type { CatalogueGroup, ReportGroup, ReportRegistry };
export { createReportRegistry };
