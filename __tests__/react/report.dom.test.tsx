import { AppKitProvider } from "@handijitcom/app-kit/react";
import { toast } from "@handijitcom/ui";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { defineReport, REPORT_TEXTS } from "../../lib/index";
import type {
  ReportDefinition,
  ReportPage,
  ReportRequest,
} from "../../lib/index";
import {
  ReportFilterBar,
  ReportTable,
  ReportTextsProvider,
  ReportView,
  useReportPages,
  useReportTexts,
} from "../../lib/react";
import type { ReportViewProps, ReportViewState } from "../../lib/react";
import { runReport } from "../../lib/sqlite";
import { DEMO, demoDatabase } from "../support/demo";
import { violationsInBothThemes } from "../support/dom";

const db = demoDatabase();
const COST = ["cost"];

/** The data process behind the bridge: `runReport` over the demo file, a promise away. */
const fetchFrom =
  (definition: ReportDefinition = DEMO, granted: readonly string[] = COST) =>
  (request: ReportRequest): Promise<ReportPage> =>
    Promise.resolve(runReport(db, definition, request, { granted }));

const View = (props: Partial<ReportViewProps>): ReactElement => (
  <AppKitProvider>
    <ReportView
      definition={DEMO}
      fetchPage={fetchFrom()}
      granted={COST}
      today="2026-11-14"
      {...props}
    />
  </AppKitProvider>
);

/** Picks `option` in the list named `name`. */
const pick = (name: RegExp, option: string): void => {
  fireEvent.click(screen.getByRole("combobox", { name }));
  fireEvent.click(screen.getByRole("option", { name: option }));
};

beforeEach(() => {
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("ReportView", () => {
  test("shows the rows with their totals and passes axe in both themes", async () => {
    // The program's shell gives the page its landmark.
    render(
      <main>
        <View />
      </main>
    );
    expect(await screen.findByText("Çay")).toBeTruthy();
    expect(
      screen.getByRole("grid", { name: "Stok durumu raporu" })
    ).toBeTruthy();
    expect(screen.getByText("CAY-1")).toBeTruthy();
    expect(screen.getByText("45 adet · 23 kg")).toBeTruthy();
    expect(screen.getByText("5.983,10 TL · 12,00 USD")).toBeTruthy();
    expect(await violationsInBothThemes()).toEqual([]);
  });

  test("is one card: the filters in its band, the table under them", async () => {
    const { unmount } = render(<View />);
    await screen.findByText("Çay");
    const card = document.querySelector(".hd-card--table") as HTMLElement;
    // It fills the page, so the table scrolls inside the card and its foot stays in sight.
    expect(card.className).toContain("hd-card--fill");
    expect(
      card.querySelector(".hd-card__head .hd-report-filters")
    ).not.toBeNull();
    expect(card.querySelector("[data-ui-flush] > .hd-table")).not.toBeNull();
    expect(document.querySelectorAll(".hd-report-filters")).toHaveLength(1);
    unmount();
    // Nothing to filter or group by: no empty band over the table.
    render(
      <View
        definition={defineReport({ ...DEMO, filters: [], groupings: [] })}
      />
    );
    await screen.findByText("Çay");
    expect(document.querySelector(".hd-card__head")).toBeNull();
  });

  test("the report's note stands under the table, also when no row matches", async () => {
    const note = "Onay bekleyen 2 hakediş toplama girmedi.";
    render(
      <View
        fetchPage={() =>
          Promise.resolve({ rows: [], next: null, total: 0, totals: {}, note })
        }
      />
    );
    const line = await screen.findByText(note);
    expect(line.closest(".hd-card--table")).not.toBeNull();
    expect(line.closest("[data-ui-flush]")).toBeNull();
    expect(screen.getByText(REPORT_TEXTS.view.empty)).toBeTruthy();
  });

  test("a report the user may not see says why; a required filter says what to enter first", async () => {
    const { unmount } = render(
      <View definition={defineReport({ ...DEMO, restricted: "boss" })} />
    );
    expect(screen.getByText(REPORT_TEXTS.view.restricted)).toBeTruthy();
    expect(screen.queryByRole("grid")).toBeNull();
    unmount();
    const lot = defineReport({
      ...DEMO,
      filters: [
        {
          key: "lot",
          label: "Parti",
          type: "text",
          column: "code",
          required: true,
        },
        {
          key: "period",
          label: "Dönem",
          type: "dateRange",
          column: "expires_on",
          required: true,
        },
        {
          key: "hidden",
          label: "Gizli",
          type: "text",
          column: "code",
          required: true,
          restricted: "boss",
        },
      ],
    });
    const fetchPage = vi.fn(fetchFrom(lot));
    render(
      <View
        definition={lot}
        fetchPage={fetchPage}
        values={{ lot: null, period: { from: null, to: null } }}
      />
    );
    expect(await screen.findByText("Parti girin")).toBeTruthy();
    expect(fetchPage).not.toHaveBeenCalled();
    const input = screen.getByRole("textbox", { name: /^Parti/ });
    fireEvent.change(input, { target: { value: " ELM-1 " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Dönem girin")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Dönem: Başlangıç"), {
      target: { value: "2026-01-01" },
    });
    expect(await screen.findByText("Elma")).toBeTruthy();
    expect(fetchPage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: { lot: "ELM-1", period: { from: "2026-01-01", to: null } },
      })
    );
  });

  test("filters, sorts, groups and chooses columns, telling the host its state", async () => {
    const states: ReportViewState[] = [];
    render(<View onStateChange={(state) => states.push(state)} options={{}} />);
    await screen.findByText("Çay");
    pick(/^Depo/, "İstanbul");
    await waitFor(() => {
      expect(screen.queryByText("Çay")).toBeNull();
    });
    expect(states.at(-1)?.filters).toEqual(["Depo: İstanbul"]);
    // A header sorts.
    fireEvent.click(screen.getByRole("button", { name: "Kod" }));
    await waitFor(() => {
      expect(states.at(-1)?.request.sort).toEqual({
        key: "code",
        direction: "asc",
      });
    });
    // The column chooser: the last column left cannot be taken away.
    fireEvent.click(screen.getByRole("button", { name: "Sütunlar" }));
    const chooser = await screen.findByRole("dialog");
    fireEvent.click(within(chooser).getByRole("checkbox", { name: "Değer" }));
    await waitFor(() => {
      expect(states.at(-1)?.columns).not.toContain("value");
    });
    fireEvent.click(within(chooser).getByRole("checkbox", { name: "Sayım" }));
    await waitFor(() => {
      expect(states.at(-1)?.columns).toContain("counted_at");
    });
    // A grouping resets the sort and the columns.
    pick(/^Gruplama/, "Depoya göre");
    await waitFor(() => {
      expect(states.at(-1)?.request).toMatchObject({
        grouping: "warehouse",
        sort: null,
      });
    });
    const grid = screen.getByRole("grid");
    expect(
      (await within(grid).findAllByText("İstanbul")).length
    ).toBeGreaterThan(0);
    expect(states.at(-1)?.columns).toEqual(["warehouse", "qty", "value"]);
  });

  test("exports with the menu or ⌘E and prints with ⌘P, saying how it went", async () => {
    const success = vi.spyOn(toast, "success").mockImplementation(() => 0);
    const failure = vi.spyOn(toast, "error").mockImplementation(() => 0);
    let answer: () => Promise<string | void> = () =>
      Promise.resolve("/r/Stok.xlsx");
    const onExport = vi.fn<NonNullable<ReportViewProps["onExport"]>>(() =>
      answer()
    );
    let printed: () => Promise<unknown> = () => Promise.resolve();
    const onPrint = vi.fn(() => printed());
    render(<View onExport={onExport} onPrint={onPrint} />);
    await screen.findByText("Çay");
    fireEvent.click(screen.getByRole("button", { name: "Dışa aktar" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
    await waitFor(() => {
      expect(success).toHaveBeenCalledWith("Rapor aktarıldı", {
        description: "/r/Stok.xlsx",
      });
    });
    expect(onExport.mock.calls[0]?.[0]).toBe("csv");
    fireEvent.click(screen.getByRole("button", { name: "Dışa aktar" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excel" }));
    await waitFor(() => {
      expect(onExport).toHaveBeenCalledTimes(2);
    });
    expect(onExport.mock.calls[1]?.[0]).toBe("xlsx");
    answer = () => Promise.resolve();
    fireEvent.keyDown(window, { key: "e", metaKey: true });
    await waitFor(() => {
      expect(onExport).toHaveBeenCalledTimes(3);
    });
    expect(onExport.mock.calls[2]?.[0]).toBe("xlsx");
    expect(success).toHaveBeenCalledTimes(2);
    answer = () => Promise.reject(new Error("Disk dolu"));
    fireEvent.keyDown(window, { key: "E", ctrlKey: true });
    await waitFor(() => {
      expect(failure).toHaveBeenCalledWith("Rapor aktarılamadı", {
        description: "Disk dolu",
      });
    });
    // Other chords, and a chord under an open dialog, do nothing.
    fireEvent.keyDown(window, { key: "e" });
    fireEvent.keyDown(window, { key: "e", metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "x", metaKey: true });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    dialog.remove();
    expect(onPrint).not.toHaveBeenCalled();
    expect(onExport).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole("button", { name: "Yazdır" }));
    await waitFor(() => {
      expect(onPrint).toHaveBeenCalledTimes(1);
    });
    printed = () => Promise.reject("Yazıcı yok");
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    await waitFor(() => {
      expect(failure).toHaveBeenCalledWith("Rapor yazdırılamadı", {
        description: "Yazıcı yok",
      });
    });
    expect(onPrint.mock.calls[0]).toEqual([
      expect.objectContaining({
        columns: ["code", "name", "warehouse", "qty", "value", "expires_on"],
      }),
    ]);
  });

  test("a second export or print waits for the first; nothing runs before the report is ready", async () => {
    let finish: () => void = () => undefined;
    const onExport = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const onPrint = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    render(<View onExport={onExport} onPrint={onPrint} />);
    await screen.findByText("Çay");
    fireEvent.keyDown(window, { key: "e", metaKey: true });
    fireEvent.keyDown(window, { key: "e", metaKey: true });
    expect(onExport).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    expect(onPrint).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    const required = defineReport({
      ...DEMO,
      filters: [
        {
          key: "lot",
          label: "Parti",
          type: "text",
          column: "code",
          required: true,
        },
      ],
    });
    const later = vi.fn();
    render(
      <View
        definition={required}
        onExport={later}
        onPrint={later}
        values={{ lot: "" }}
      />
    );
    fireEvent.keyDown(window, { key: "e", metaKey: true });
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    expect(later).not.toHaveBeenCalled();
  });

  test("a slow job shows its progress and a cancel button; a failed next page offers a retry", async () => {
    const onCancel = vi.fn();
    const { rerender } = render(
      <View
        progress={{
          state: "running",
          read: 1200,
          total: 5000,
          elapsedMs: 11_000,
          slow: true,
        }}
        onCancel={onCancel}
      />
    );
    expect(await screen.findByText("1.200 / 5.000 satır")).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Rapor hazırlanıyor" })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "İptal" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    rerender(
      <View
        progress={{
          state: "running",
          read: 0,
          total: null,
          elapsedMs: 11_000,
          slow: true,
        }}
      />
    );
    expect(screen.queryByText(/ \/ .* satır$/)).toBeNull();
    expect(screen.queryByRole("button", { name: "İptal" })).toBeNull();
    rerender(
      <View
        progress={{
          state: "done",
          read: 7,
          total: 7,
          elapsedMs: 11_000,
          slow: true,
        }}
      />
    );
    expect(screen.queryByRole("progressbar")).toBeNull();

    // The next page fails, then loads on retry.
    let fail = true;
    const fetchPage = vi.fn((request: ReportRequest) =>
      request.cursor !== null && request.cursor !== undefined && fail
        ? Promise.reject(new Error("Bağlantı koptu"))
        : fetchFrom()(request)
    );
    render(<View fetchPage={fetchPage} pageSize={2} />);
    expect(
      await screen.findByText(/Raporun devamı yüklenemedi: Bağlantı koptu/)
    ).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    await waitFor(() => {
      expect(screen.queryByText(/Raporun devamı yüklenemedi/)).toBeNull();
    });
  });

  test("the host's actions, subtitle, opened state and words", async () => {
    const opened = vi.fn();
    render(
      <AppKitProvider>
        <ReportTextsProvider texts={{ view: { columns: "Kolonlar" } }}>
          <ReportView
            definition={DEMO}
            fetchPage={fetchFrom(DEMO, [])}
            timeZone="UTC"
            values={{ warehouse: "a" }}
            grouping={null}
            columns={["code", "name"]}
            actions={<button type="button">Stok ekranı</button>}
            subtitle="Depolar"
            hasBack
            testId="stock-report"
            onOpen={opened}
            rowTone={() => "muted"}
            renderCell={(column, row) =>
              column.key === "name" ? (
                <b>{String(row.values["name"])}!</b>
              ) : undefined
            }
          />
        </ReportTextsProvider>
      </AppKitProvider>
    );
    expect(await screen.findByText("Çay!")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stok ekranı" })).toBeTruthy();
    expect(screen.getByText("Depolar")).toBeTruthy();
    expect(screen.getByTestId("stock-report")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kolonlar" })).toBeTruthy();
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    fireEvent.doubleClick(screen.getByText("Çay!"));
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ key: "02" }));
  });

  test("the chooser keeps one column at least; columns that are gone fall back to every column", async () => {
    const states: ReportViewState[] = [];
    const { unmount } = render(
      <View columns={["code"]} onStateChange={(state) => states.push(state)} />
    );
    await screen.findByText("CAY-1");
    fireEvent.click(screen.getByRole("button", { name: "Sütunlar" }));
    const chooser = await screen.findByRole("dialog");
    expect(
      (
        within(chooser).getByRole("checkbox", {
          name: "Kod",
        }) as HTMLInputElement
      ).disabled
    ).toBe(true);
    fireEvent.click(within(chooser).getByRole("checkbox", { name: "Ürün" }));
    await waitFor(() => {
      expect(states.at(-1)?.columns).toEqual(["code", "name"]);
    });
    unmount();
    render(<View columns={["gone"]} />);
    await screen.findByText("Çay");
    expect(screen.getAllByRole("columnheader")).toHaveLength(7);
  });

  test("an empty report says so; a report of one column has no chooser", async () => {
    const one = defineReport({
      ...DEMO,
      columns: [{ key: "code", label: "Kod", kind: "code", sort: true }],
      sort: undefined,
      groupings: undefined,
      filters: undefined,
      defaultGrouping: undefined,
    });
    render(
      <View
        definition={one}
        fetchPage={() =>
          Promise.resolve({ rows: [], next: null, total: 0, totals: {} })
        }
      />
    );
    expect(await screen.findByText("Bu süzgece uyan kayıt yok")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sütunlar" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Gruplama/ })).toBeNull();
  });

  test("a report that opens grouped", async () => {
    render(
      <View
        definition={defineReport({ ...DEMO, defaultGrouping: "warehouse" })}
      />
    );
    expect(await screen.findByText("Ankara")).toBeTruthy();
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent)
    ).toEqual(["Depo", "Miktar", "Değer"]);
  });
});

describe("ReportFilterBar", () => {
  const Bar = (props: {
    onChange: (values: Record<string, unknown>) => void;
    values?: Record<string, unknown>;
    definition?: ReportDefinition;
    grouping?: string | null;
    onGroupingChange?: (grouping: string | null) => void;
    options?: Record<string, { value: string | number; label: string }[]>;
    granted?: string[];
  }): ReactElement => (
    <AppKitProvider>
      <ReportFilterBar
        definition={props.definition ?? DEMO}
        values={(props.values ?? {}) as never}
        onChange={props.onChange}
        today="2026-11-14"
        {...(props.granted === undefined ? {} : { granted: props.granted })}
        {...(props.options === undefined ? {} : { options: props.options })}
        {...(props.grouping === undefined ? {} : { grouping: props.grouping })}
        {...(props.onGroupingChange === undefined
          ? {}
          : { onGroupingChange: props.onGroupingChange })}
      />
    </AppKitProvider>
  );

  test("every filter and the grouping stand under a visible label", async () => {
    render(
      <main>
        <Bar onChange={vi.fn()} onGroupingChange={vi.fn()} />
      </main>
    );
    const labels = [...document.querySelectorAll(".hd-report-filters label")];
    const filters = (DEMO.filters ?? []).map((filter) => filter.label);
    expect(
      labels.map((label) => label.textContent?.replace("*", "").trim())
    ).toEqual(expect.arrayContaining(filters));
    // Each label names a control of the bar.
    for (const label of labels) {
      const target = document.getElementById(
        (label as HTMLLabelElement).htmlFor
      );
      expect(target).not.toBeNull();
    }
    expect(await violationsInBothThemes()).toEqual([]);
  });

  test("a search applies a moment after typing stops; Escape empties it", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const { rerender } = render(<Bar onChange={onChange} />);
    const search = screen.getByRole("textbox", { name: "Ara" });
    fireEvent.change(search, { target: { value: "elm" } });
    fireEvent.change(search, { target: { value: "elma " } });
    act(() => {
      vi.advanceTimersByTime(260);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({ query: "elma" });
    rerender(<Bar onChange={onChange} values={{ query: "elma" }} />);
    fireEvent.keyDown(search, { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(260);
    });
    expect(onChange).toHaveBeenLastCalledWith({ query: null });
    // Escape on an empty box, and a value from outside, change nothing more.
    rerender(<Bar onChange={onChange} values={{}} />);
    fireEvent.keyDown(search, { key: "Escape" });
    fireEvent.keyDown(search, { key: "a" });
    rerender(<Bar onChange={onChange} values={{ query: "çay" }} />);
    expect((search as HTMLInputElement).value).toBe("çay");
    act(() => {
      vi.advanceTimersByTime(260);
    });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  test("a text or a number applies on Enter or when it loses the focus", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Bar onChange={onChange} />);
    const code = screen.getByRole("textbox", { name: "Kod" });
    fireEvent.change(code, { target: { value: "elm" } });
    fireEvent.keyDown(code, { key: "Tab" });
    fireEvent.blur(code);
    expect(onChange).toHaveBeenLastCalledWith({ code: "elm" });
    rerender(<Bar onChange={onChange} values={{ code: "elm" }} />);
    fireEvent.change(code, { target: { value: "" } });
    fireEvent.keyDown(code, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith({ code: null });
    const min = screen.getByRole("spinbutton", { name: "En az miktar" });
    fireEvent.change(min, { target: { value: "12" } });
    fireEvent.blur(min);
    expect(onChange).toHaveBeenLastCalledWith({ code: "elm", min_qty: 12 });
    rerender(<Bar onChange={onChange} values={{ min_qty: 12 }} />);
    expect((code as HTMLInputElement).value).toBe("");
    expect((min as HTMLInputElement).value).toBe("12");
    fireEvent.change(min, { target: { value: "1.5" } });
    fireEvent.blur(min);
    expect(onChange).toHaveBeenLastCalledWith({ min_qty: null });
    fireEvent.change(min, { target: { value: "" } });
    fireEvent.blur(min);
    expect(onChange).toHaveBeenLastCalledWith({ min_qty: null });
    const count = onChange.mock.calls.length;
    fireEvent.change(min, { target: { value: "12" } });
    fireEvent.blur(min);
    expect(onChange).toHaveBeenCalledTimes(count);
  });

  test("lists, periods, days and yes or no", () => {
    const onChange = vi.fn();
    const dated = defineReport({
      ...DEMO,
      filters: [
        ...(DEMO.filters ?? []),
        { key: "day", label: "Gün", type: "date", column: "expires_on" },
        {
          key: "loaded",
          label: "Yüklenen",
          type: "choice",
          column: "warehouse_id",
        },
        {
          key: "must",
          label: "Zorunlu",
          type: "choice",
          column: "warehouse_id",
          required: true,
          options: [{ value: 1, label: "Bir" }],
        },
        { key: "plain", label: "Düz", type: "dateRange", column: "expires_on" },
        {
          key: "nothing",
          label: "Hiç",
          type: "choice",
          column: "warehouse_id",
        },
      ],
    });
    const { rerender } = render(
      <Bar
        onChange={onChange}
        definition={dated}
        options={{ loaded: [{ value: 7, label: "Yedi" }] }}
      />
    );
    pick(/^Depo/, "Ankara");
    expect(onChange).toHaveBeenLastCalledWith({ warehouse: "a" });
    pick(/^Yüklenen/, "Yedi");
    expect(onChange).toHaveBeenLastCalledWith({ loaded: 7 });
    pick(/^Zorunlu/, "Bir");
    expect(onChange).toHaveBeenLastCalledWith({ must: 1 });
    rerender(
      <Bar
        onChange={onChange}
        definition={dated}
        values={{
          warehouse: "a",
          expiry: { from: "2026-11-01", to: "2026-11-14" },
          counted: { from: "2026-01-01", to: "2026-01-02" },
          active: true,
          day: "2026-11-14",
        }}
      />
    );
    expect(
      screen.getByRole("combobox", { name: /^Son kullanma/ }).textContent
    ).toContain("Bu ay");
    expect(
      screen.getByRole("combobox", { name: /^Sayım/ }).textContent
    ).toContain("Seçilen tarihler");
    expect(
      screen.getByRole("combobox", { name: /^Etkin/ }).textContent
    ).toContain("Evet");
    pick(/^Depo/, "Tümü");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ warehouse: null })
    );
    pick(/^Son kullanma/, "Geçen ay");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        expiry: { from: "2026-10-01", to: "2026-10-31" },
      })
    );
    pick(/^Son kullanma/, "Tümü");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ expiry: null })
    );
    // The same in one press, for each narrowed period.
    fireEvent.click(
      screen.getAllByRole("button", { name: "Tümünü göster" })[1] as HTMLElement
    );
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ counted: null })
    );
    const calls = onChange.mock.calls.length;
    // A named period has no boxes for its days; the user's own days have.
    expect(screen.queryByLabelText("Son kullanma: Bitiş")).toBeNull();
    pick(/^Son kullanma/, "Seçilen tarihler");
    expect(onChange).toHaveBeenCalledTimes(calls);
    fireEvent.change(screen.getByLabelText("Son kullanma: Bitiş"), {
      target: { value: "2026-12-31" },
    });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        expiry: { from: "2026-11-01", to: "2026-12-31" },
      })
    );
    fireEvent.change(screen.getByLabelText("Sayım: Başlangıç"), {
      target: { value: "" },
    });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ counted: { from: null, to: "2026-01-02" } })
    );
    rerender(
      <Bar
        onChange={onChange}
        definition={dated}
        values={{ plain: { from: "2026-01-01", to: null } }}
      />
    );
    fireEvent.change(screen.getByLabelText("Düz: Başlangıç"), {
      target: { value: "" },
    });
    expect(onChange).toHaveBeenLastCalledWith({ plain: null });
    fireEvent.change(screen.getByLabelText("Gün"), {
      target: { value: "2026-11-02" },
    });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ day: "2026-11-02" })
    );
    rerender(
      <Bar
        onChange={onChange}
        definition={dated}
        values={{ day: "2026-11-02" }}
      />
    );
    fireEvent.change(screen.getByLabelText("Gün"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ day: null })
    );
    rerender(
      <Bar onChange={onChange} definition={dated} values={{ active: false }} />
    );
    expect(
      screen.getByRole("combobox", { name: /^Etkin/ }).textContent
    ).toContain("Hayır");
    pick(/^Etkin/, "Hayır");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ active: false })
    );
    pick(/^Etkin/, "Tümü");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ active: null })
    );
    pick(/^Etkin/, "Evet");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ active: true })
    );
  });

  test("guarded filters are left out for a user without the permission; the grouping is offered on request", () => {
    const onChange = vi.fn();
    const onGroupingChange = vi.fn();
    const guarded = defineReport({
      ...DEMO,
      filters: [
        {
          key: "min_value",
          label: "En az değer",
          type: "number",
          column: "value",
          restricted: "cost",
        },
      ],
    });
    const { rerender } = render(
      <Bar onChange={onChange} definition={guarded} />
    );
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Gruplama/ })).toBeNull();
    rerender(
      <Bar
        onChange={onChange}
        definition={guarded}
        granted={["cost"]}
        grouping="warehouse"
        onGroupingChange={onGroupingChange}
      />
    );
    expect(
      screen.getByRole("spinbutton", { name: "En az değer" })
    ).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: /^Gruplama/ }).textContent
    ).toContain("Depoya göre");
    pick(/^Gruplama/, "Satır satır");
    expect(onGroupingChange).toHaveBeenLastCalledWith(null);
    pick(/^Gruplama/, "Depoya göre");
    expect(onGroupingChange).toHaveBeenLastCalledWith("warehouse");
    rerender(
      <Bar
        onChange={onChange}
        definition={{ ...guarded, groupings: undefined, filters: undefined }}
        onGroupingChange={onGroupingChange}
      />
    );
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  });
});

describe("ReportTable", () => {
  test("a neutral column keeps the sign and drops the colour, the others stay as they are", () => {
    const { container } = render(
      <AppKitProvider>
        <ReportTable
          label="Tablo"
          columns={[
            { key: "change", label: "Değişim", kind: "integer", neutral: true },
            { key: "n", label: "Adet", kind: "integer" },
          ]}
          rows={[{ key: "1", values: { change: -48, n: -2 } }]}
        />
      </AppKitProvider>
    );
    expect(screen.getByText("-48")).toBeTruthy();
    expect(
      [...container.querySelectorAll(".hd-report__negative")].map(
        ({ textContent }) => textContent
      )
    ).toEqual(["-2"]);
  });

  test("cells: the empty mark, codes, negative numbers and the program's own", () => {
    const columns = [
      { key: "code", label: "Kod", kind: "code" as const },
      { key: "name", label: "Ad", kind: "text" as const, width: 10 },
      {
        key: "money",
        label: "Tutar",
        kind: "money" as const,
        total: "sum" as const,
      },
      { key: "n", label: "Adet", kind: "integer" as const },
      { key: "p", label: "Fiyat", kind: "price" as const },
      { key: "r", label: "Kur", kind: "rate" as const },
      { key: "d", label: "Gün", kind: "date" as const },
      { key: "i", label: "An", kind: "instant" as const },
      { key: "b", label: "Açık", kind: "boolean" as const },
    ];
    const onSort = vi.fn();
    const { container, rerender } = render(
      <AppKitProvider>
        <ReportTable
          label="Tablo"
          columns={columns}
          rows={[
            {
              key: "1",
              values: {
                code: "K1",
                name: "",
                money: -500,
                n: -2,
                p: 1,
                r: 1,
                d: "2026-11-14",
                i: null,
                b: 1,
              },
            },
          ]}
          totals={{ money: { value: -500, mixed: false, currency: "TRY" } }}
          onSort={onSort}
        />
      </AppKitProvider>
    );
    expect(screen.getByText("K1")).toBeTruthy();
    // Every track flexes: free room is shared, never left beside a column that cuts its header.
    expect(
      (container.querySelector(".hd-table__header") as HTMLElement).style
        .gridTemplateColumns
    ).toBe(
      "minmax(104px, 1fr) minmax(72px, 2fr) minmax(112px, 1fr) minmax(96px, 1fr) " +
        "minmax(112px, 1fr) minmax(96px, 1fr) minmax(88px, 1fr) minmax(140px, 1fr) " +
        "minmax(80px, 1fr)"
    );
    expect(container.querySelectorAll(".hd-report__muted")).toHaveLength(2);
    expect(container.querySelectorAll(".hd-report__negative")).toHaveLength(2);
    expect(screen.getByText("Toplamlar")).toBeTruthy();
    expect(screen.getAllByText("-5,00 TL")).toHaveLength(2);
    rerender(
      <AppKitProvider>
        <ReportTable
          label="Tablo"
          columns={columns}
          rows={[]}
          totals={{}}
          isLoading={false}
        />
      </AppKitProvider>
    );
    expect(screen.queryByText("Toplamlar")).toBeNull();
  });
});

describe("useReportPages", () => {
  const page = (
    keys: string[],
    next: string | null,
    extra: Partial<ReportPage> = {}
  ): ReportPage => ({
    rows: keys.map((key) => ({ key, values: {} })),
    next:
      next === null
        ? null
        : {
            sort: "",
            direction: "asc",
            grouping: null,
            value: null,
            key: next,
          },
    ...extra,
  });

  test("loads the first page, the next on request, and drops an answer the screen moved on from", async () => {
    const answers: ((value: ReportPage) => void)[] = [];
    const fetchPage = vi.fn(
      () => new Promise<ReportPage>((resolve) => answers.push(resolve))
    );
    const { result, rerender } = renderHook(
      ({ request }: { request: ReportRequest | null }) =>
        useReportPages(fetchPage, request, "hata"),
      {
        initialProps: {
          request: { filters: { a: 1 } } as ReportRequest | null,
        },
      }
    );
    expect(result.current.isLoading).toBe(true);
    rerender({ request: { filters: { a: 2 } } });
    // The older answer arrives last and is dropped.
    await act(async () => {
      answers[1]?.(page(["b1", "b2"], "b2", { total: 3, totals: {} }));
      answers[0]?.(page(["a1"], null));
      await Promise.resolve();
    });
    expect(result.current.rows.map((row) => row.key)).toEqual(["b1", "b2"]);
    expect(result.current).toMatchObject({
      total: 3,
      hasMore: true,
      isLoading: false,
    });
    act(() => {
      result.current.loadMore();
    });
    expect(result.current.isLoadingMore).toBe(true);
    // A second request for more while one loads asks nothing.
    act(() => {
      result.current.loadMore();
    });
    expect(fetchPage).toHaveBeenCalledTimes(3);
    await act(async () => {
      answers[2]?.(page(["b3"], null));
      await Promise.resolve();
    });
    expect(result.current.rows.map((row) => row.key)).toEqual([
      "b1",
      "b2",
      "b3",
    ]);
    expect(result.current.hasMore).toBe(false);
    act(() => {
      result.current.loadMore();
    });
    expect(fetchPage).toHaveBeenCalledTimes(3);
    // A page for an older request after a change is dropped too.
    act(() => {
      result.current.reload();
    });
    await act(async () => {
      answers[3]?.(page(["c1"], "c1"));
      await Promise.resolve();
    });
    act(() => {
      result.current.loadMore();
    });
    rerender({ request: null });
    await act(async () => {
      answers[4]?.(page(["late"], null));
      await Promise.resolve();
    });
    expect(result.current.rows).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    act(() => {
      result.current.loadMore();
    });
    expect(fetchPage).toHaveBeenCalledTimes(5);
  });

  test("a first page that fails after the screen moved on says nothing", async () => {
    const rejections: ((reason: unknown) => void)[] = [];
    const fetchPage = vi.fn(
      () =>
        new Promise<ReportPage>((_resolve, reject) => rejections.push(reject))
    );
    const { result, rerender } = renderHook(
      ({ request }: { request: ReportRequest }) =>
        useReportPages(fetchPage, request, "f"),
      { initialProps: { request: { limit: 1 } as ReportRequest } }
    );
    rerender({ request: { limit: 2 } });
    await act(async () => {
      rejections[0]?.(new Error("eski"));
      await Promise.resolve();
    });
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(true);
  });

  test("a failure's sentence: its own, a thrown text, or the fallback", async () => {
    let failure: unknown = new Error("Kapalı");
    let more: unknown = "Kopuk";
    const fetchPage = vi.fn((request: ReportRequest) =>
      request.cursor === null ? Promise.reject(failure) : Promise.reject(more)
    );
    const { result, rerender } = renderHook(
      ({ request }: { request: ReportRequest }) =>
        useReportPages(fetchPage, request, "Bilinmeyen hata"),
      { initialProps: { request: { limit: 1 } as ReportRequest } }
    );
    await waitFor(() => {
      expect(result.current.error).toBe("Kapalı");
    });
    failure = new Error("");
    rerender({ request: { limit: 2 } });
    await waitFor(() => {
      expect(result.current.error).toBe("Bilinmeyen hata");
    });
    failure = "";
    rerender({ request: { limit: 3 } });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.error).toBe("Bilinmeyen hata");
    // A next page that fails keeps the rows and says why; a stale one says nothing.
    const ok = vi.fn((request: ReportRequest) =>
      request.cursor === null
        ? Promise.resolve(page(["x"], "x"))
        : Promise.reject(more)
    );
    const second = renderHook(
      ({ request }: { request: ReportRequest }) =>
        useReportPages(ok, request, "f"),
      { initialProps: { request: { limit: 1 } as ReportRequest } }
    );
    await waitFor(() => {
      expect(second.result.current.hasMore).toBe(true);
    });
    act(() => {
      second.result.current.loadMore();
    });
    await waitFor(() => {
      expect(second.result.current.error).toBe("Kopuk");
    });
    expect(second.result.current.rows).toHaveLength(1);
    more = new Error("Geç");
    act(() => {
      second.result.current.loadMore();
    });
    second.rerender({ request: { limit: 2 } });
    await waitFor(() => {
      expect(second.result.current.isLoading).toBe(false);
    });
    expect(second.result.current.error).toBeNull();
  });
});

describe("texts", () => {
  test("a provider lays the program's words over the defaults", () => {
    const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
      <ReportTextsProvider texts={{ view: { print: "Bas" } }}>
        {children}
      </ReportTextsProvider>
    );
    const { result } = renderHook(() => useReportTexts(), { wrapper });
    expect(result.current.view.print).toBe("Bas");
    expect(result.current.view.export).toBe("Dışa aktar");
  });
});
