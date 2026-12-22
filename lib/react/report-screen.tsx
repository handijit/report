import { PatternState, useAppKit } from "@handijitcom/app-kit/react";
import { reportOutputItem } from "@handijitcom/report";
import type {
  OpenedReport,
  ReportOutputItem,
  ReportPage,
  ReportRequest,
} from "@handijitcom/report";
import { Button, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { ReportView } from "./report-view";
import { useReportTexts } from "./texts";
import { sentenceOf, useLoad } from "./use-load";

/** Props of `ReportScreen`. */
type ReportScreenProps = {
  /** The report's id. */
  id: string;
  /** Opens the report (`dashboard.report.get`). */
  load: (id: string) => Promise<OpenedReport>;
  /** Reads a page of it (`dashboard.report.page`). */
  fetchPage: (id: string, request: ReportRequest) => Promise<ReportPage>;
  /**
   * Saves the report as a file through the program's outputs (`outputs.excel`;
   * `item.params.format` is `"xlsx"` or `"csv"`): the file's name, or null when the user gave up.
   * A rejection's sentence is shown as it is.
   */
  onExport?: (
    item: ReportOutputItem
  ) => Promise<string | null | undefined | void> | void;
  /** Prints the report through the program's outputs (`outputs.render`), as `onExport`. */
  onPrint?: (item: ReportOutputItem) => Promise<unknown> | void;
  /** The way back to the list; without it no button is shown (the shell has its own). */
  onBack?: () => void;
  /** `data-testid` of the page. */
  testId?: string;
};

/** One report; a new id is a new screen, so nothing of the last report's filters stays. */
const OpenReport = ({
  id,
  load,
  fetchPage,
  onExport,
  onPrint,
  onBack,
  testId,
}: ReportScreenProps): ReactElement => {
  const texts = useReportTexts();
  const { labels } = useAppKit();
  const { data, error, reload } = useLoad(() => load(id));
  if (data === null)
    return (
      <PatternState isLoading={error === null} error={error} onRetry={reload}>
        {null}
      </PatternState>
    );
  return (
    <ReportView
      definition={data.definition}
      today={data.today}
      timeZone={data.timeZone}
      options={data.options}
      fetchPage={(request) =>
        fetchPage(id, request).catch((cause: unknown) => {
          throw new Error(sentenceOf(cause, labels.errors.unexpected), {
            cause,
          });
        })
      }
      {...(onExport === undefined
        ? {}
        : {
            onExport: (format, state) =>
              onExport(reportOutputItem(id, state, format)),
          })}
      {...(onPrint === undefined
        ? {}
        : { onPrint: (state) => onPrint(reportOutputItem(id, state)) })}
      {...(onBack === undefined
        ? {}
        : {
            actions: (
              <Button
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={onBack}
              >
                {texts.screens.back}
              </Button>
            ),
          })}
      {...(testId === undefined ? {} : { testId })}
    />
  );
};

/**
 * A report on its own page (`ReportView`), opened, paged, printed and saved through the program's
 * calls: the package knows no channel and no Electron. The printout and the file are asked for as
 * the program's `report` output, with every row of the filters on screen.
 */
const ReportScreen = (props: ReportScreenProps): ReactElement => (
  <OpenReport key={props.id} {...props} />
);

export type { ReportScreenProps };
export { ReportScreen };
