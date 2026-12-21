import { DEFAULT_LABELS, ProgramRefusalError } from "@handijitcom/app-kit";
import { AppKitProvider } from "@handijitcom/app-kit/react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { REPORT_TEXTS, reportError } from "../../lib/index";
import type { CatalogueModule, OpenedReport } from "../../lib/index";
import { ReportScreen, ReportsPage } from "../../lib/react";
import type { ReportScreenProps, ReportsPageProps } from "../../lib/react";
import { violationsInBothThemes } from "../support/dom";
import { workshop } from "../support/workshop";

const { operations } = workshop();
const list = (): Promise<readonly CatalogueModule[]> =>
  Promise.resolve(operations["dashboard.report.list"].run({ query: "" }));
/** The report as the page receives it: cloned across the processes. */
const load = (id: string): Promise<OpenedReport> =>
  Promise.resolve(
    structuredClone(operations["dashboard.report.get"].run({ id }))
  );
const fetchPage: ReportScreenProps["fetchPage"] = (id, request) =>
  Promise.resolve(operations["dashboard.report.page"].run({ id, request }));

const Page = (props: Partial<ReportsPageProps>): ReactElement => (
  <AppKitProvider>
    <main>
      <ReportsPage load={list} onOpen={() => undefined} {...props} />
    </main>
  </AppKitProvider>
);
const Screen = (props: Partial<ReportScreenProps>): ReactElement => (
  <AppKitProvider>
    <main>
      <ReportScreen
        id="shop.r01"
        load={load}
        fetchPage={fetchPage}
        {...props}
      />
    </main>
  </AppKitProvider>
);

beforeEach(() => {
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("ReportsPage", () => {
  test("lists the reports by module and opens one", async () => {
    const onOpen = vi.fn();
    render(<Page onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole("button", { name: /Günlük özet/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("shop.r02");
    expect(
      screen.getByRole("heading", { name: "Kasa ve fatura" })
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Raporlar" })).toBeTruthy();
    expect(screen.getByTestId("reports")).toBeTruthy();
    expect(await violationsInBothThemes()).toEqual([]);
  });

  test("says a refusal in its own sentence, a fault in a general one, and tries again", async () => {
    const answers = [
      () => Promise.reject(new Error("SQLITE_CORRUPT: job")),
      () =>
        Promise.reject(
          new ProgramRefusalError({
            ok: false,
            code: "ENGINE_MODULE_OFF",
            message: "Bu bölüm kapalı.",
          })
        ),
      list,
    ];
    render(
      <Page
        title="Dökümler"
        testId="dokum"
        load={() => (answers.shift() as typeof list)()}
      />
    );
    expect(await screen.findByText(DEFAULT_LABELS.states.failed)).toBeTruthy();
    expect(screen.queryByText(/SQLITE/)).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await screen.findByText("Bu bölüm kapalı.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(
      await screen.findByRole("heading", { name: "Dökümler" })
    ).toBeTruthy();
    expect(screen.getByTestId("dokum")).toBeTruthy();
  });

  test("an answer after the page closed changes nothing", async () => {
    let settle: ((ok: boolean) => void) | undefined;
    const late = (): Promise<readonly CatalogueModule[]> =>
      new Promise((resolve, reject) => {
        settle = (ok) => {
          if (ok) resolve([]);
          else reject(new Error("geç"));
        };
      });
    for (const ok of [true, false]) {
      const { unmount, container } = render(<Page load={late} />);
      unmount();
      await act(async () => {
        settle?.(ok);
        await Promise.resolve();
      });
      expect(container.textContent).toBe("");
    }
  });
});

describe("ReportScreen", () => {
  test("opens the report, and asks for its file and printout as the program's output", async () => {
    const onExport = vi.fn(() => Promise.resolve("İş emri listesi.xlsx"));
    const onPrint = vi.fn(() => Promise.resolve());
    const onBack = vi.fn();
    render(
      <Screen
        onExport={onExport}
        onPrint={onPrint}
        onBack={onBack}
        testId="rapor"
      />
    );
    expect(await screen.findByText("İş emri onarımı")).toBeTruthy();
    expect(screen.getByTestId("rapor")).toBeTruthy();
    const params = {
      request: {
        filters: { period: { from: "2026-11-01", to: "2026-11-15" } },
        sort: null,
        grouping: "kind",
        cursor: null,
      },
      columns: ["kind_label", "days", "amount", "count"],
    };
    fireEvent.keyDown(window, { key: "e", ctrlKey: true });
    await waitFor(() => {
      expect(onExport).toHaveBeenCalledExactlyOnceWith({
        output: "report",
        record: "shop.r01",
        params: { ...params, format: "xlsx" },
      });
    });
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    await waitFor(() => {
      expect(onPrint).toHaveBeenCalledExactlyOnceWith({
        output: "report",
        record: "shop.r01",
        params,
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Raporlar" }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(await violationsInBothThemes()).toEqual([]);
  });

  test("another report opens with its own filters; without the props there are no buttons", async () => {
    const asked = vi.fn(fetchPage);
    const { rerender } = render(<Screen fetchPage={asked} />);
    expect(await screen.findByText("İş emri onarımı")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Yazdır|Raporlar/ })
    ).toBeNull();
    rerender(<Screen id="shop.r02" fetchPage={asked} />);
    expect(
      await screen.findByRole("grid", { name: "Günlük özet raporu" })
    ).toBeTruthy();
    await waitFor(() => {
      expect(asked).toHaveBeenLastCalledWith(
        "shop.r02",
        expect.objectContaining({ grouping: null })
      );
    });
  });

  test("a report or a page that cannot be read says why, never the fault's own text", async () => {
    const { unmount } = render(
      <Screen
        load={() =>
          Promise.reject(reportError(REPORT_TEXTS, "REPORT_NOT_FOUND"))
        }
      />
    );
    expect(
      await screen.findByText(REPORT_TEXTS.errors.REPORT_NOT_FOUND)
    ).toBeTruthy();
    unmount();
    render(
      <Screen
        fetchPage={() => Promise.reject(new Error("no such table: job"))}
      />
    );
    // One sentence, the kit's own: the table does not add a general one to it.
    expect((await screen.findByRole("alert")).textContent).toContain(
      DEFAULT_LABELS.table.failed
    );
    expect(screen.queryByText(DEFAULT_LABELS.errors.unexpected)).toBeNull();
    expect(screen.queryByText(/no such table/)).toBeNull();
  });
});
