import { PatternState, ReportsList } from "@handijitcom/app-kit/react";
import type { CatalogueModule } from "@handijitcom/report";
import type { ReactElement } from "react";

import { useLoad } from "./use-load";

/** Props of `ReportsPage`. */
type ReportsPageProps = {
  /** The reports by module (`dashboard.report.list`). */
  load: () => Promise<readonly CatalogueModule[]>;
  /** Opens a report's own page. */
  onOpen: (id: string) => void;
  /** Default app-kit's "Raporlar". */
  title?: string;
  /** `data-testid` of the page. */
  testId?: string;
};

/**
 * Raporlar: the reports of the modules that are on, grouped by module, each a name and one
 * sentence (app-kit's `ReportsList`).
 */
const ReportsPage = ({
  load,
  onOpen,
  title,
  testId = "reports",
}: ReportsPageProps): ReactElement => {
  const { data, error, reload } = useLoad(load);
  if (data === null)
    return (
      <PatternState isLoading={error === null} error={error} onRetry={reload}>
        {null}
      </PatternState>
    );
  return (
    <ReportsList
      {...(title === undefined ? {} : { title })}
      groups={data.map((group) => ({
        id: group.module,
        title: group.label,
        reports: group.reports.map(({ id, title: name, description }) => ({
          id,
          title: name,
          description,
          onOpen: () => {
            onOpen(id);
          },
        })),
      }))}
      testId={testId}
    />
  );
};

export type { ReportsPageProps };
export { ReportsPage };
